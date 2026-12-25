import { PushService } from '../push/push.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { AuditService } from '../common/audit/audit.service';
import { SiteSettingsService } from '../site-settings/site-settings.service';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import type { CreateStageDto, UpdateStageDto } from './dto/stage.dto';
import { EmailNotificationsService } from '../mail/email-notifications.service';
import { criticalStageChanges, criticalStageSnapshot, CRITICAL_STAGE_LABELS, type CriticalStageSnapshot } from './stage-critical-notice';

import { calendarNumbers, numberedStages, stageNumberSelect } from './stage-calendar-number';
import {isBassRaceClass,protectedBassRaceClassIds,isProtectedBassRaceClass} from '../common/bassrace-class';
import {assertProgrammeOfflineFloor,frozenBassRaceProgramme,resetBassRaceProgramme,strictBassRaceProgrammeSnapshot,strictBassRaceProgrammeWriterEnabled,assertBassRaceProgrammeCoversResults,declaredBassRaceProgramme,unexpectedBassRaceResultClasses,lockStageSeason,pendingBassRaceProgramme,publicStageKind,stageDetailRelations,stageKindOf,stageKindSelection,syncStageFinal} from './stage-final-state';

@Injectable()
export class StagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly siteSettings?: SiteSettingsService,
    @Optional() private readonly emailNotifications?: EmailNotificationsService,
    @Optional() private readonly pushNotifications?: PushService,
  ) {}

  private addCalendarNumbers<T extends {id:string;seasonId:string;date:Date;stageNumber:number;status:string;metadata?:{kind:string}|null;isDeleted?:boolean}>(stages:T[]){
    const numbers=calendarNumbers(stages);
    return stages.map(stage=>({...publicStageKind(stage),calendarNumber:numbers.get(stage.id)??null}));
  }

  private async calendarNumberFor(stage:{id:string;seasonId:string;status:string;metadata?:{kind:string}|null}){
    if (!['PUBLISHED','COMPLETED'].includes(stage.status)||stageKindOf(stage)==='WINTER_CUP') return null;
    const siblings=await this.prisma.stage.findMany({where:{...numberedStages,seasonId:stage.seasonId},select:stageNumberSelect});
    return calendarNumbers(siblings).get(stage.id)??null;
  }

  async findAll() {
    return this.addCalendarNumbers(await this.prisma.stage.findMany({
      where: { isDeleted: false },
      orderBy: [{ date: 'desc' }, { stageNumber: 'asc' }],
      include: { season: true,metadata:stageKindSelection },
    }));
  }

  async findPublished() {
    const stages = await this.prisma.stage.findMany({
      where: { isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] } },
      orderBy: [{ date: 'desc' }, { stageNumber: 'asc' }],
      include: { season: true,metadata:stageKindSelection },
    });
    return this.addCalendarNumbers(stages).map(({ rulesSnapshot: _rulesSnapshot, criticalNoticeBaseline: _noticeBaseline,
      criticalNoticeRevision: _noticeRevision, criticalNoticeState: _noticeState,
      criticalNoticeSentAt: _noticeSentAt, ...stage }: any) => stage);
  }

  /** Bounded public calendar view. The existing array endpoint remains compatible
   * for registrations, results and older offline installations. */
  async findPublishedCalendar(query: {season?: string; status?: string; q?: string; cursor?: string; ids?: string; day?: string}) {
    const base: Prisma.StageWhereInput = { isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] } };
    const seasons = (await this.prisma.season.findMany({
      where: { stages: { some: base } }, orderBy: { year: 'desc' }, select: { year: true },
    })).map(season => season.year);
    const season = typeof query.season === 'string' ? query.season : 'LATEST';
    const selected = season === 'LATEST' ? seasons[0] : /^\d{4}$/.test(season) ? Number(season) : undefined;
    if (season !== 'ALL' && (selected === undefined || !seasons.includes(selected))) return {data: [], nextCursor: null, seasons};
    const seasonFilter = selected === undefined ? {} : {season:{year:selected}};
    const where: Prisma.StageWhereInput = {...base, ...seasonFilter};
    // The rank must not change when a search narrows the calendar.
    const numbers = calendarNumbers(await this.prisma.stage.findMany({
      where:{...numberedStages,...seasonFilter},select:stageNumberSelect,
    }));
    if (query.status === 'completed') where.status = 'COMPLETED';
    if (query.status === 'open') {
      where.status = 'PUBLISHED';
      where.registrationOpen = true;
      const today = new Date();
      const rawDay = typeof query.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.day) ? query.day : today.toISOString().slice(0,10);
      const start = new Date(rawDay+'T00:00:00.000Z');
      where.date = {gte: Number.isFinite(start.getTime()) ? start : new Date(today.toISOString().slice(0,10)+'T00:00:00.000Z')};
    }
    if (typeof query.ids === 'string') {
      where.id = {in: [...new Set(query.ids.slice(0,14000).split(',').filter(id => /^[a-z0-9-]{1,64}$/i.test(id)))].slice(0,200)};
    }
    const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
    const terms = normalize(typeof query.q === 'string' ? query.q.slice(0,160) : '').split(/\s+/).filter(Boolean);
    const pageSize = 12;
    const batchSize = terms.length ? 48 : pageSize+1;
    const select = {
      id:true, stageNumber:true, metadata:stageKindSelection, name:true, city:true, date:true, description:true, venue:true, address:true,
      status:true, registrationOpen:true, resultsPublishedAt:true, season:{select:{year:true}},
    } satisfies Prisma.StageSelect;
    const visible: Prisma.StageGetPayload<{select: typeof select}>[] = [];
    let cursor = typeof query.cursor === 'string' && /^[a-z0-9-]{1,64}$/i.test(query.cursor) ? query.cursor : undefined;
    do {
      const rows = await this.prisma.stage.findMany({
        where, orderBy: [{date:'desc'},{stageNumber:'asc'},{id:'asc'}], take:batchSize,
        ...(cursor ? {cursor:{id:cursor},skip:1} : {}), select,
      });
      for (const stage of rows) {
        const haystack = normalize([stage.name,stage.city,stage.venue,stage.address,numbers.get(stage.id)].join(' '));
        if (terms.every(term => haystack.includes(term))) visible.push(stage);
        if (visible.length > pageSize) break;
      }
      cursor = rows.length === batchSize ? rows.at(-1)?.id : undefined;
    } while (cursor && visible.length <= pageSize);
    const data = visible.slice(0,pageSize);
    return {data:data.map(stage=>({...publicStageKind(stage),calendarNumber:numbers.get(stage.id)??null})), nextCursor: visible.length > pageSize ? data.at(-1)?.id ?? null : null, seasons};
  }

  async findPublishedOne(id: string) {
    const stage = await this.prisma.stage.findFirst({
      where: { id, isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] } },
      include: {
        season: true,
        metadata:{select:{kind:true,protectedBassRaceClassIdsV2:true}},
        stageClasses: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
          include: { class: { include: { direction: true } } },
        },
      },
    });
    if (!stage) throw new NotFoundException('Этап не найден или не опубликован');
    const { criticalNoticeBaseline: _noticeBaseline, criticalNoticeRevision: _noticeRevision,
      criticalNoticeState: _noticeState, criticalNoticeSentAt: _noticeSentAt, ...publicStage } = stage;
    return {...publicStageKind(publicStage),stageClasses:stage.stageClasses.map(row=>
      isProtectedBassRaceClass(stage.metadata,row.classId)?{...row,class:{...row.class,frozenBassRace:true}}:row),
      calendarNumber:await this.calendarNumberFor(stage)};
  }

  async setResultsPublication(
    id: string,
    published: boolean,
    confirmed: boolean,
    request: AuthenticatedRequest,
  ) {
    if (confirmed !== true) {
      throw new BadRequestException('Подтвердите изменение публикации результатов');
    }

    const select={id:true,seasonId:true,status:true,resultsPublishedAt:true,
      metadata:{select:{kind:true,publishedBassRaceClasses:true,publishedBassRaceClassesV2:true,protectedBassRaceClassIdsV2:true,programPublishedAt:true}},
      activeSeasonFinal:{select:{seasonId:true}},
    } satisfies Prisma.StageSelect;
    const where={id,isDeleted:false};
    const stage=await this.prisma.stage.findFirst({where,select:{seasonId:true}});
    if(!stage)throw new NotFoundException('Этап не найден');
    type PublicationStage=Prisma.StageGetPayload<{select:typeof select}>;
    const publish=async(tx:Prisma.TransactionClient,current:PublicationStage)=>{
      if(published&&!['PUBLISHED','COMPLETED'].includes(current.status))throw new BadRequestException('Сначала опубликуйте сам этап');
      if(published&&await tx.result.count({where:{registration:{stageId:id}}})<1)
        throw new BadRequestException('Нельзя опубликовать результаты: сначала внесите хотя бы один результат');
      const publishedAt=published?(current.resultsPublishedAt??new Date()):null;
      let programme:string[]|undefined;
      const isActiveFinal=stageKindOf(current)==='FINAL'&&current.activeSeasonFinal?.seasonId===current.seasonId;
      const hasCurrentProgramme=!!current.resultsPublishedAt&&frozenBassRaceProgramme(current.metadata,current.resultsPublishedAt)!=null;
      if(publishedAt&&isActiveFinal&&strictBassRaceProgrammeWriterEnabled()&&!hasCurrentProgramme){
        await assertProgrammeOfflineFloor(tx,id);
        // Capture every class of the declared programme, including classes with no result.
        const assigned=await tx.stageClass.findMany({where:{stageId:id,isActive:true},
          select:{classId:true,class:{select:{name:true,code:true,direction:{select:{name:true}}}}},orderBy:{classId:'asc'}});
        programme=assigned.filter(row=>isBassRaceClass(row.class)).map(row=>row.classId);
        await assertBassRaceProgrammeCoversResults(tx,id,programme,protectedBassRaceClassIds(current.metadata));
        await tx.stageMetadata.update({where:{stageId:id},data:strictBassRaceProgrammeSnapshot(programme,publishedAt,current.metadata)});
      }else if((!published||(!current.resultsPublishedAt&&isActiveFinal&&!strictBassRaceProgrammeWriterEnabled()))&&
        (current.metadata?.publishedBassRaceClasses!=null||current.metadata?.publishedBassRaceClassesV2!=null)){
        // An older rollback writer may withdraw Stage.resultsPublishedAt
        // without knowing V2. A new publication with the V2 writer disabled
        // must never reuse that previous snapshot, even at the same clock tick.
        await tx.stageMetadata.update({where:{stageId:id},data:resetBassRaceProgramme(current.metadata)});
      }
      const updated=await tx.stage.update({where:{id},data:{resultsPublishedAt:publishedAt},
        select:{id:true,status:true,resultsPublishedAt:true}});
      return {updated,programme,previousPublishedAt:current.resultsPublishedAt};
    };
    // Even a regular stage without metadata can become the active final while
    // this request is in flight. Never publish from the pre-lock observation.
    const {updated,programme,previousPublishedAt}=await this.prisma.$transaction(async tx=>{
      await lockStageSeason(tx,stage.seasonId);
      const current=await tx.stage.findFirst({where:{...where,seasonId:stage.seasonId},select});
      if(!current)throw new NotFoundException('Этап не найден');
      return publish(tx,current);
    }, {isolationLevel:'ReadCommitted'});

    if (published && !previousPublishedAt && updated.resultsPublishedAt) {
      if (typeof this.emailNotifications?.resultsPublished === 'function') {
        void Promise.resolve(this.emailNotifications.resultsPublished(id, updated.resultsPublishedAt)).catch(() => undefined);
      }
    }

    await this.audit.log({
      userId: request.user.sub,
      action: published ? 'STAGE_RESULTS_PUBLISHED' : 'STAGE_RESULTS_UNPUBLISHED',
      entity: 'Stage',
      entityId: id,
      ipAddress: request.ip,
      metadata: { published, previousPublishedAt: previousPublishedAt?.toISOString() ?? null,
        ...(programme?{bassRaceProgramme:programme,bassRaceProgrammeVersion:2}:{}), },
    });

    return { success: true, stage: updated };
  }

  async findOne(id: string) {
    const stage = await this.prisma.stage.findFirst({where:{id,isDeleted:false},include:stageDetailRelations});
    if (!stage) throw new NotFoundException('Этап не найден');
    const pending=pendingBassRaceProgramme(stage);
    let reviewRequired:{frozen:boolean;classes:string[];invalidatedClasses?:string[]}|undefined;
    const metadata=stage.metadata;
    if(stage.resultsPublishedAt&&metadata?.kind==='FINAL'&&stage.activeSeasonFinal?.seasonId===stage.seasonId&&
      ['PUBLISHED','COMPLETED'].includes(stage.status)){
      const snapshot=frozenBassRaceProgramme(metadata,stage.resultsPublishedAt);
      const frozen=snapshot!=null;
      const declared=declaredBassRaceProgramme(stage);
      const included=frozen?(Array.isArray(snapshot)?snapshot.filter((id):id is string=>typeof id==='string'):[]):declared.map(row=>row.classId);
      const missing=new Map(declared.filter(row=>!included.includes(row.classId)).map(row=>[row.classId,row.customName?.trim()||row.class.name]));
      for(const row of await unexpectedBassRaceResultClasses(this.prisma,id,included,protectedBassRaceClassIds(metadata))){
        if(!missing.has(row.id))missing.set(row.id,row.name);
      }
      // A frozen programme is historical evidence. Surface any missing class to
      // the operator without replacing the snapshot, publishing mail or touching results.
      const invalidatedClasses:string[]=[];
      if(frozen&&metadata.publishedBassRaceClassesV2!=null&&included.length){
        const enrolled=await this.prisma.class.findMany({where:{id:{in:included}},
          select:{id:true,name:true,code:true,direction:{select:{name:true}}},orderBy:{id:'asc'}});
        const recognized=new Map(enrolled.map(row=>[row.id,row]));
        for(const classId of included){
          const row=recognized.get(classId);
          if(!row||!isBassRaceClass(row))invalidatedClasses.push(row?.name??classId);
        }
      }
      if(missing.size||invalidatedClasses.length)reviewRequired={frozen,classes:[...missing.values()],
        ...(invalidatedClasses.length?{invalidatedClasses}:{}),};
    }
    const {activeSeasonFinal:_pointer,...detail}=stage;
    return {
      ...publicStageKind(detail),calendarNumber:await this.calendarNumberFor(stage),
      ...(pending&&!reviewRequired&&strictBassRaceProgrammeWriterEnabled()?{pendingBassRaceProgramme:{classes:pending.classes,revision:pending.revision}}:{}),
      ...(pending&&!reviewRequired&&!strictBassRaceProgrammeWriterEnabled()?{bassRaceProgrammeWriterDisabled:true}:{}),
      ...(reviewRequired?{bassRaceProgrammeReviewRequired:reviewRequired}:{}),
    };
  }

  /** For historical finals only: no Stage update, publication toggle or mail queue. */
  async confirmFinalProgramme(id:string,revision:string,request:AuthenticatedRequest){
    if(!strictBassRaceProgrammeWriterEnabled())throw new ConflictException('Утверждение новой программы BassRace временно недоступно до завершения обновления.');
    const ref=await this.prisma.stage.findFirst({where:{id,isDeleted:false},select:{seasonId:true}});
    if(!ref)throw new NotFoundException('Этап не найден');
    return this.prisma.$transaction(async tx=>{
      await lockStageSeason(tx,ref.seasonId);
      const stage=await tx.stage.findFirst({where:{id,seasonId:ref.seasonId,isDeleted:false},include:stageDetailRelations});
      const programme=stage&&pendingBassRaceProgramme(stage);
      if(!stage?.resultsPublishedAt||!programme||programme.revision!==revision)
        throw new ConflictException('Протокол или классы изменились. Обновите этап и проверьте состав ещё раз.');
      await assertProgrammeOfflineFloor(tx,id);
      await assertBassRaceProgrammeCoversResults(tx,id,programme.classIds,protectedBassRaceClassIds(stage.metadata));
      await tx.stageMetadata.update({where:{stageId:id},data:
        strictBassRaceProgrammeSnapshot(programme.classIds,stage.resultsPublishedAt,stage.metadata)});
      await tx.auditLog.create({data:{
        userId:request.user.sub,ipAddress:request.ip,entity:'Stage',entityId:id,
        action:'STAGE_BASSRACE_PROGRAMME_CONFIRMED',
        metadata:{classes:programme.classes,resultsPublishedAt:stage.resultsPublishedAt.toISOString(),bassRaceProgrammeVersion:2},
      }});
      return {success:true};
    },{isolationLevel:'ReadCommitted'});
  }

  private async getPublishedRulesSnapshot() {
    if (!this.siteSettings) return null;
    return this.siteSettings.getPublishedRulesSnapshot();
  }

  private validateCoordinates(latitude?: number | null, longitude?: number | null) {
    if (latitude !== undefined && latitude !== null && (latitude < -90 || latitude > 90)) {
      throw new BadRequestException('Широта должна быть в диапазоне от -90 до 90');
    }
    if (longitude !== undefined && longitude !== null && (longitude < -180 || longitude > 180)) {
      throw new BadRequestException('Долгота должна быть в диапазоне от -180 до 180');
    }
  }

  private parseDate(value: string, message: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new BadRequestException(message);
    return date;
  }

  private async resolveSeason(dto: CreateStageDto) {
    if (dto.seasonId) {
      const season = await this.prisma.season.findUnique({ where: { id: dto.seasonId } });
      if (!season) throw new NotFoundException('Сезон не найден');
      return season;
    }

    if (!dto.seasonYear) throw new BadRequestException('Необходимо указать seasonId или seasonYear');

    const season = await this.prisma.season.findUnique({ where: { year: dto.seasonYear } });
    if (!season) {
      throw new NotFoundException('Сезон не найден. Сначала создайте сезон через /seasons');
    }
    return season;
  }

  async create(dto: CreateStageDto, request: AuthenticatedRequest) {
    const date = this.parseDate(dto.date, 'Некорректная дата этапа');
    const season = await this.resolveSeason(dto);

    if (dto.stageNumber!==undefined && dto.stageNumber < 1) throw new BadRequestException('Номер этапа должен быть положительным числом');
    if (dto.registrationOpen && (dto.status ?? 'DRAFT') !== 'PUBLISHED') {
      throw new BadRequestException('Открытая регистрация допустима только для опубликованного этапа');
    }
    if (dto.registrationOpen && !(await this.getPublishedRulesSnapshot())) {
      throw new BadRequestException('Нельзя открыть регистрацию: сначала опубликуйте действующий общий регламент соревнований в разделе «Документы»');
    }
    if ((dto.status ?? 'DRAFT') === 'PUBLISHED' && season.status !== 'ACTIVE') {
      throw new BadRequestException('Нельзя опубликовать этап, пока сезон не активен');
    }
    this.validateCoordinates(dto.latitude, dto.longitude);

    const existing = dto.stageNumber == null ? null : await this.prisma.stage.findUnique({
      where: { seasonId_stageNumber: { seasonId: season.id, stageNumber: dto.stageNumber } },
      include:{metadata:stageKindSelection},
    });
    if (dto.templateStageId && existing) {
      throw new ConflictException('Для копии укажите новый свободный номер этапа; архивные записи не восстанавливаются');
    }
    if (existing && !existing.isDeleted) {
      throw new BadRequestException(`Этап №${dto.stageNumber} уже существует в сезоне ${season.year}`);
    }

    let templateClasses: { classId: string; sortOrder: number; participantLimit: number | null; customName: string | null; description: string | null }[] | undefined;
    if (dto.templateStageId) {
      if ((dto.status ?? 'DRAFT') !== 'DRAFT' || dto.registrationOpen || dto.registrationStartsAt || dto.registrationEndsAt) {
        throw new BadRequestException('Шаблон создаёт только черновик с закрытой регистрацией без старых сроков');
      }
      const source = await this.prisma.stage.findFirst({
        where: { id: dto.templateStageId, isDeleted: false },
        select: { stageClasses: {
          where: { isActive: true, class: { isActive: true, direction: { isActive: true } } },
          select: { classId: true, sortOrder: true, participantLimit: true, customName: true, description: true },
        } },
      });
      if (!source) throw new NotFoundException('Исходный этап не найден');
      if (!source.stageClasses.length) throw new BadRequestException('В шаблоне нет действующих классов');
      templateClasses = source.stageClasses;
    }

    const status = dto.status ?? 'DRAFT';
    const rulesSnapshot = status === 'PUBLISHED' && !existing?.rulesSnapshot ? await this.getPublishedRulesSnapshot() : null;
    const data = {
      ...(rulesSnapshot ? { rulesSnapshot: rulesSnapshot as any } : {}),
      ...(templateClasses ? { stageClasses: { create: templateClasses } } : {}),
      seasonId: season.id,
      name: dto.name.trim(),
      city: dto.city?.trim() || null,
      date,
      startTimeMsk: dto.startTimeMsk ?? '10:00',
      description: dto.description?.trim() || null,
      venue: dto.venue?.trim() || null,
      address: dto.address?.trim() || null,
      latitude: dto.latitude ?? null,
      longitude: dto.longitude ?? null,
      status: dto.status ?? 'DRAFT' as const,
      registrationOpen: dto.registrationOpen ?? false,
      registrationStartsAt: dto.registrationStartsAt ? this.parseDate(dto.registrationStartsAt, 'Некорректная дата начала регистрации') : null,
      registrationEndsAt: dto.registrationEndsAt ? this.parseDate(dto.registrationEndsAt, 'Некорректная дата окончания регистрации') : null,
      isDeleted: false,
      criticalNoticeBaseline: null as any,
      criticalNoticeState: 'IDLE',
      ...(existing ? { criticalNoticeRevision: existing.criticalNoticeRevision + 1 } : {}),
    };
    data.criticalNoticeBaseline = criticalStageSnapshot(data) as any;

    if (data.registrationStartsAt && data.registrationEndsAt && data.registrationStartsAt > data.registrationEndsAt) {
      throw new BadRequestException('Дата начала регистрации не может быть позже даты окончания');
    }

    const requestedNumber=dto.stageNumber;
    const save=(tx:Pick<Prisma.TransactionClient,'stage'>,number:number)=>{
      const payload={...data,stageNumber:number};
      return existing
        ? tx.stage.update({where:{id:existing.id},data:payload,include:{season:true}})
        : tx.stage.create({data:payload,include:{season:true}});
    };
    const stage=await this.stageWrite(async()=>{
      if(requestedNumber!=null&&!dto.stageKind&&!existing?.metadata)
        return {...await save(this.prisma,requestedNumber),stageKind:'REGULAR' as const};
      return this.prisma.$transaction(async tx=>{
        await lockStageSeason(tx,season.id);
        // Keep the legacy internal number stable and never recycle it in new forms.
        const last=requestedNumber==null?await tx.stage.aggregate({where:{seasonId:season.id},_max:{stageNumber:true}}):null;
        const saved=await save(tx,requestedNumber??((last?._max.stageNumber??0)+1));
        return {...saved,stageKind:await syncStageFinal(tx,saved,dto.stageKind)};
      });
    });

    await this.audit.log({
      userId: request.user.sub,
      action: existing ? 'STAGE_RESTORED' : 'STAGE_CREATED',
      entity: 'Stage',
      entityId: stage.id,
      ipAddress: request.ip,
      metadata: { seasonId: season.id, stageNumber: stage.stageNumber, status: stage.status, stageKind:stage.stageKind, ...(dto.templateStageId ? { templateStageId: dto.templateStageId } : {}) },
    });

    if (stage.registrationOpen && !existing?.registrationOpen) {
      void this.emailNotifications?.registrationOpened(stage.id).catch(() => undefined);
      void this.pushNotifications?.registrationOpened(stage.id).catch(() => undefined);
    }

    return stage;
  }


  private async stageWrite<T>(write:()=>Promise<T>) {
    try{return await write()}catch(error){
      if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')
        throw new ConflictException('Номер или финал уже изменены. Обновите календарь и повторите сохранение.');
      throw error;
    }
  }

  /** Persistent state is compared against what entrants last received, not against
   * the immediately preceding edit. Poster/class/name changes never set pending. */
  private async criticalNoticeMutation(previous: any, next: any) {
    const before = criticalStageSnapshot(previous);
    const after = criticalStageSnapshot(next);
    const changed = criticalStageChanges(before, after);
    const eligibilityChanged = previous.status !== next.status
      && (!['PUBLISHED', 'CANCELLED'].includes(next.status));
    if (!changed.length && !eligibilityChanged) return {};
    const active = await this.prisma.registration.count({
      where: { stageId: previous.id, status: 'ACTIVE' },
    });
    const previousBaseline = previous.criticalNoticeBaseline
      ? previous.criticalNoticeBaseline as CriticalStageSnapshot : before;
    const hasPendingChanges = criticalStageChanges(previousBaseline, after).length > 0;
    // A cancelled event that was already announced should not generate
    // another cancellation email merely because its archived address changed.
    const eligible = active > 0 && (next.status === 'PUBLISHED'
      || (next.status === 'CANCELLED' && !previousBaseline.cancelled));
    return {
      criticalNoticeBaseline: (eligible ? previousBaseline : after) as any,
      criticalNoticeRevision: { increment: 1 },
      criticalNoticeState: eligible && hasPendingChanges ? 'PENDING' : 'IDLE',
    };
  }

  private async criticalNoticeRecipients(stageId: string) {
    const registrations = await this.prisma.registration.findMany({
      where: { stageId, status: 'ACTIVE' },
      select: { participant: { select: { user: {
        select: { id: true, email: true, isActive: true, emailVerifiedAt: true },
      } } } },
    });
    const eligible = new Set<string>();
    for (const registration of registrations) {
      const user = registration.participant?.user;
      if (user?.id && user.email && user.isActive && user.emailVerifiedAt) eligible.add(user.id);
    }
    return eligible.size;
  }

  /** ADMIN-only operational notice preview: no email addresses or message content. */
  async criticalNoticeStatus(id: string) {
    const stage = await this.prisma.stage.findFirst({ where: { id, isDeleted: false } });
    if (!stage) throw new NotFoundException('Этап не найден');
    const current = criticalStageSnapshot(stage);
    const baseline = stage.criticalNoticeBaseline
      ? stage.criticalNoticeBaseline as CriticalStageSnapshot : current;
    const changedFields = criticalStageChanges(baseline, current);
    const recipients = changedFields.length && stage.criticalNoticeState !== 'IDLE'
      ? await this.criticalNoticeRecipients(id) : 0;
    // Recover a process killed during an SMTP batch without losing the button.
    // Per-recipient unique event keys still protect previously accepted emails.
    const staleSending = stage.criticalNoticeState === 'SENDING'
      && stage.updatedAt.getTime() < Date.now() - 30 * 60 * 1000;
    const pending = (stage.criticalNoticeState === 'PENDING' || staleSending)
      && ['PUBLISHED', 'CANCELLED'].includes(stage.status)
      && changedFields.length > 0 && recipients > 0;
    const transport = this.emailNotifications?.criticalStageMailReadiness() ?? { ready: false, reason: 'Почтовый сервис не подключён' };
    return {
      pending,
      revision: stage.criticalNoticeRevision,
      changedFields,
      changedLabels: changedFields.map(key => CRITICAL_STAGE_LABELS[key]),
      recipients,
      sending: stage.criticalNoticeState === 'SENDING' && !staleSending,
      mailReady: transport.ready,
      mailNote: transport.reason,
      lastSentAt: stage.criticalNoticeSentAt,
      canSend: pending && transport.ready,
    };
  }

  /** Manual two-step confirmation, version check and atomic claim prevent
   * duplicate button presses or edits during a send. */
  async sendCriticalNotice(id: string, revision: number, confirmed: boolean, request: AuthenticatedRequest) {
    if (!confirmed) throw new BadRequestException('Подтвердите рассылку зарегистрированным участникам');
    if (!Number.isSafeInteger(revision) || revision < 1) throw new BadRequestException('Некорректная версия изменений');
    const preview = await this.criticalNoticeStatus(id);
    if (!preview.pending || preview.revision !== revision) {
      throw new ConflictException('Изменения этапа устарели или уже обработаны. Обновите карточку.');
    }
    if (!preview.mailReady || !this.emailNotifications) {
      throw new ServiceUnavailableException(preview.mailNote || 'Рассылка служебных писем не настроена');
    }
    const claimed = await this.prisma.stage.updateMany({
      where: { id, criticalNoticeRevision: revision, isDeleted: false,
        OR: [{ criticalNoticeState: 'PENDING' },
          { criticalNoticeState: 'SENDING', updatedAt: { lt: new Date(Date.now() - 30 * 60 * 1000) } }] },
      data: { criticalNoticeState: 'SENDING', updatedAt: new Date() },
    });
    if (claimed.count !== 1) throw new ConflictException('Рассылка уже выполняется или данные этапа изменились');
    let completed = false;
    try {
      const stage = await this.prisma.stage.findFirst({ where: { id, isDeleted: false } });
      if (!stage || stage.criticalNoticeRevision !== revision) throw new ConflictException('Изменились данные этапа');
      const baseline = stage.criticalNoticeBaseline as CriticalStageSnapshot | null;
      const current = criticalStageSnapshot(stage);
      const changes = criticalStageChanges(baseline ?? current, current);
      const summary = await this.emailNotifications.sendCriticalStageNotice(stage, changes, revision,
        async () => {
          const state = await this.prisma.stage.findFirst({
            where: { id, isDeleted: false },
            select: { criticalNoticeRevision: true, criticalNoticeState: true },
          });
          return state?.criticalNoticeRevision === revision && state.criticalNoticeState === 'SENDING';
        }, baseline ?? undefined);
      completed = summary.total > 0 && summary.accepted === summary.total && !summary.interrupted;
      const settled = await this.prisma.stage.updateMany({
        where: { id, criticalNoticeRevision: revision, criticalNoticeState: 'SENDING' },
        data: completed ? {
          criticalNoticeState: 'IDLE',
          criticalNoticeBaseline: current as any,
          criticalNoticeSentAt: new Date(),
        } : { criticalNoticeState: 'PENDING' },
      });
      // A newer stage edit invalidates this revision even if all earlier
      // provider requests were accepted. Never report the old version as done.
      if (settled.count !== 1) completed = false;
      await this.audit.log({
        userId: request.user.sub,
        action: completed ? 'STAGE_CRITICAL_NOTICE_ACCEPTED' : 'STAGE_CRITICAL_NOTICE_PARTIAL',
        entity: 'Stage', entityId: id, ipAddress: request.ip,
        metadata: { revision, changedFields: changes, total: summary.total, accepted: summary.accepted,
          failed: summary.failed, interrupted: summary.interrupted },
      });
      return { ...summary, completed, deliveryConfirmed: false };
    } catch (error) {
      await this.prisma.stage.updateMany({
        where: { id, criticalNoticeRevision: revision, criticalNoticeState: 'SENDING' },
        data: { criticalNoticeState: 'PENDING' },
      });
      throw error;
    }
  }

  async update(id: string, dto: UpdateStageDto, request: AuthenticatedRequest) {
    const stage = await this.prisma.stage.findFirst({ where: { id, isDeleted: false },include:{metadata:stageKindSelection} });
    if (!stage) throw new NotFoundException('Этап не найден');

    const hasOperationalFields = ['stageNumber', 'stageKind', 'date', 'startTimeMsk', 'latitude', 'longitude', 'status', 'registrationOpen', 'registrationStartsAt', 'registrationEndsAt']
      .some((key) => Object.prototype.hasOwnProperty.call(dto, key));

    /*
     * ADMIN имеет полный доступ к этапам. Ограничение на изменение
     * операционных полей после завершения/отмены действует только
     * для не-администраторов (например, пользователь с ограниченной ролью).
     */
    const isAdmin = request.user.role === 'ADMIN';

    if (
      !isAdmin &&
      (stage.status === 'COMPLETED' || stage.status === 'CANCELLED') &&
      hasOperationalFields
    ) {
      throw new BadRequestException(
        'Завершённый или отменённый этап можно корректировать только по текстовым полям',
      );
    }

    if (dto.stageNumber != null && dto.stageNumber !== stage.stageNumber) {
      throw new BadRequestException('Технический номер этапа не меняется. Номер в календаре пересчитывается автоматически.');
    }

    const season = await this.prisma.season.findUnique({ where: { id: stage.seasonId } });
    if (!season) throw new NotFoundException('Сезон не найден');

    if (dto.status === 'PUBLISHED' && season.status !== 'ACTIVE') {
      throw new BadRequestException('Нельзя опубликовать этап, пока сезон не активен');
    }
    if (dto.registrationOpen === true && (dto.status ?? stage.status) !== 'PUBLISHED') {
      throw new BadRequestException('Открытая регистрация допустима только для опубликованного этапа');
    }
    if (dto.registrationOpen === true && !(await this.getPublishedRulesSnapshot())) {
      throw new BadRequestException('Нельзя открыть регистрацию: сначала опубликуйте действующий общий регламент соревнований в разделе «Документы»');
    }
    if (dto.status === 'CANCELLED' || dto.status === 'COMPLETED' || dto.status === 'DRAFT') {
      if (dto.registrationOpen === true) throw new BadRequestException('Для этого статуса регистрация должна быть закрыта');
    }

    const parsedDate = dto.date !== undefined ? this.parseDate(dto.date, 'Некорректная дата этапа') : undefined;
    this.validateCoordinates(dto.latitude, dto.longitude);

    const starts = dto.registrationStartsAt === undefined
      ? undefined
      : dto.registrationStartsAt === null
        ? null
        : this.parseDate(dto.registrationStartsAt, 'Некорректная дата начала регистрации');
    const ends = dto.registrationEndsAt === undefined
      ? undefined
      : dto.registrationEndsAt === null
        ? null
        : this.parseDate(dto.registrationEndsAt, 'Некорректная дата окончания регистрации');

    const effectiveStart = starts === undefined ? stage.registrationStartsAt : starts;
    const effectiveEnd = ends === undefined ? stage.registrationEndsAt : ends;
    if (effectiveStart && effectiveEnd && effectiveStart > effectiveEnd) {
      throw new BadRequestException('Дата начала регистрации не может быть позже даты окончания');
    }

    const shouldCaptureRules = (dto.status === 'PUBLISHED' || stage.status === 'PUBLISHED') && !stage.rulesSnapshot;
    const rulesSnapshot = shouldCaptureRules ? await this.getPublishedRulesSnapshot() : null;
    const data: any = {
      ...(rulesSnapshot ? { rulesSnapshot: rulesSnapshot as any } : {}),
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.city !== undefined ? { city: dto.city?.trim() || null } : {}),
      ...(dto.date !== undefined ? { date: parsedDate } : {}),
      ...(dto.startTimeMsk !== undefined ? { startTimeMsk: dto.startTimeMsk } : {}),
      ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
      ...(dto.venue !== undefined ? { venue: dto.venue?.trim() || null } : {}),
      ...(dto.address !== undefined ? { address: dto.address?.trim() || null } : {}),
      ...(dto.latitude !== undefined ? { latitude: dto.latitude } : {}),
      ...(dto.longitude !== undefined ? { longitude: dto.longitude } : {}),
      ...(dto.status !== undefined ? { status: dto.status } : {}),
      ...(dto.registrationOpen !== undefined ? { registrationOpen: dto.registrationOpen } : {}),
      ...(starts !== undefined ? { registrationStartsAt: starts } : {}),
      ...(ends !== undefined ? { registrationEndsAt: ends } : {}),
    };

    if (dto.status === 'CANCELLED' || dto.status === 'COMPLETED' || dto.status === 'DRAFT') {
      data.registrationOpen = false;
    }

    Object.assign(data, await this.criticalNoticeMutation(stage, { ...stage, ...data }));
    const save=(tx:Pick<Prisma.TransactionClient,'stage'>)=>tx.stage.update({where:{id},data,include:{season:true}});
    const updated=await this.stageWrite(async()=>{
      if(!dto.stageKind&&!stage.metadata)return {...await save(this.prisma),stageKind:'REGULAR' as const};
      return this.prisma.$transaction(async tx=>{
        await lockStageSeason(tx,stage.seasonId);
        const saved=await save(tx);
        return {...saved,stageKind:await syncStageFinal(tx,saved,dto.stageKind)};
      });
    });

    if (!stage.registrationOpen && updated.registrationOpen) {
      void this.emailNotifications?.registrationOpened(updated.id).catch(() => undefined);
      void this.pushNotifications?.registrationOpened(updated.id).catch(() => undefined);
    }

    // Sending is a separate ADMIN action in the stage card. No automatic
    // emails on saving, publishing, changing artwork/classes or cancelling.

    const changed = [...Object.keys(data),...(dto.stageKind?['stageKind']:[])];
    const auditable = ['stageKind','name','city','date','startTimeMsk','description','venue','address','latitude','longitude','status','registrationOpen','registrationStartsAt','registrationEndsAt'] as const;
    const before:Record<string,string|number|boolean|null>={},after:Record<string,string|number|boolean|null>={};
    const snapshot=(value:unknown):string|number|boolean|null=>value==null?null:value instanceof Date?value.toISOString():typeof value==='string'||typeof value==='number'||typeof value==='boolean'?value:String(value);
    for(const key of auditable){
      if(!changed.includes(key)||updated[key]===undefined||(key!=='stageKind'&&stage[key]===undefined))continue;
      const previous=snapshot(key==='stageKind'?stageKindOf(stage):stage[key]),next=snapshot(updated[key]);
      if(previous!==next){before[key]=previous;after[key]=next}
    }
    await this.audit.log({
      userId: request.user.sub,
      action: 'STAGE_UPDATED',
      entity: 'Stage',
      entityId: id,
      ipAddress: request.ip,
      metadata: {
        changedFields: changed,
        stageName: updated.name,
        before,after,
      },
    });

    return updated;
  }

  async remove(id: string, request: AuthenticatedRequest) {
    const stage = await this.prisma.stage.findFirst({ where: { id, isDeleted: false },include:{metadata:stageKindSelection} });
    if (!stage) throw new NotFoundException('Этап не найден');

    const data={status:'CANCELLED' as const,registrationOpen:false,isDeleted:false,
      ...await this.criticalNoticeMutation(stage,{...stage,status:'CANCELLED'})};
    const save=(tx:Pick<Prisma.TransactionClient,'stage'>)=>tx.stage.update({where:{id},data,include:{season:true}});
    const updated = stage.metadata ? await this.prisma.$transaction(async tx=>{
      await lockStageSeason(tx,stage.seasonId);
      const saved=await save(tx);
      return {...saved,stageKind:await syncStageFinal(tx,saved)};
    }):{...await save(this.prisma),stageKind:'REGULAR' as const};


    await this.audit.log({
      userId: request.user.sub,
      action: 'STAGE_CANCELLED',
      entity: 'Stage',
      entityId: id,
      ipAddress: request.ip,
      metadata: { previousStatus: stage.status },
    });

    return updated;
  }
}
