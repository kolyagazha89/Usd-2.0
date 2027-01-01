import {findRussianSeasonByYear} from '../common/season-year-scope';
import { PushService } from '../push/push.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import {requireSportStageAuthority} from '../common/sport-authority-db';
import { requireRussianSportScope, russianSeasonWhere, russianStageWhere } from '../common/sporting-scope';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { AuditService } from '../common/audit/audit.service';
import { SiteSettingsService } from '../site-settings/site-settings.service';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import type { CreateStageDto, UpdateStageDto } from './dto/stage.dto';
import { EmailNotificationsService } from '../mail/email-notifications.service';
import { criticalStageChanges, criticalStageSnapshot, CRITICAL_STAGE_LABELS, type CriticalStageSnapshot } from './stage-critical-notice';

import {resolveStageSchedule,type StageScheduleInput} from './stage-schedule';
import {assertLegacyScheduleWritable,legacyScheduleWhere,legacyScheduleWrite} from './stage-legacy-schedule-guard';
import { calendarNumbers, numberedStages, stageNumberSelect } from './stage-calendar-number';
import {lockStageSeason,pendingBassRaceProgramme,publicStageKind,stageDetailRelations,stageKindOf,stageKindSelection,syncStageFinal} from './stage-final-state';
import {isBassRaceClass} from '../common/bassrace-class';

@Injectable()
export class StagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly siteSettings?: SiteSettingsService,
    @Optional() private readonly emailNotifications?: EmailNotificationsService,
    @Optional() private readonly pushNotifications?: PushService,
  ) {}

  private addCalendarNumbers<T extends {id:string;seasonId:string;date:Date;stageNumber:number;status:string;metadata?:{kind:string}|null;isDeleted?:boolean}&StageScheduleInput>(stages:T[]){
    const numbers=calendarNumbers(stages);
    return stages.map(stage=>({...publicStageKind(stage),calendarNumber:numbers.get(stage.id)??null,schedule:resolveStageSchedule(stage)}));
  }

  private async calendarNumberFor(stage:{id:string;seasonId:string;status:string;metadata?:{kind:string}|null},db:PrismaService|Prisma.TransactionClient=this.prisma){
    if (!['PUBLISHED','COMPLETED'].includes(stage.status)||stageKindOf(stage)==='WINTER_CUP') return null;
    const siblings=await db.stage.findMany({where:{...numberedStages,seasonId:stage.seasonId},select:stageNumberSelect});
    return calendarNumbers(siblings).get(stage.id)??null;
  }

  async findAll(scope?: unknown) {
    requireRussianSportScope(scope);
    return this.addCalendarNumbers(await this.prisma.stage.findMany({
      where: { ...russianStageWhere(), isDeleted: false },
      orderBy: [{ date: 'desc' }, { stageNumber: 'asc' }],
      include: { season: true,metadata:stageKindSelection },
    }));
  }

  async findPublished(scope?: unknown) {
    requireRussianSportScope(scope);
    const stages = await this.prisma.stage.findMany({
      where: { ...russianStageWhere(), isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] } },
      orderBy: [{ date: 'desc' }, { stageNumber: 'asc' }],
      include: { season: true,metadata:stageKindSelection },
    });
    return this.addCalendarNumbers(stages).map(({ rulesSnapshot: _rulesSnapshot, criticalNoticeBaseline: _noticeBaseline,
      criticalNoticeRevision: _noticeRevision, criticalNoticeState: _noticeState,
      criticalNoticeSentAt: _noticeSentAt, ...stage }: any) => stage);
  }

  /** Bounded public calendar view. The existing array endpoint remains compatible
   * for registrations, results and older offline installations. */
  async findPublishedCalendar(query: {scope?:unknown;seasonId?:unknown;season?:unknown;status?:string;q?:string;cursor?:string;ids?:string;day?:string}) {
    requireRussianSportScope(query.scope);
    if(query.season!==undefined&&typeof query.season!=='string')throw new BadRequestException('Укажите сезон только один раз');
    const exactId=query.seasonId;
    if(exactId!==undefined&&(typeof exactId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(exactId)))throw new BadRequestException('Некорректный идентификатор сезона');
    const base:Prisma.StageWhereInput={isDeleted:false,status:{in:['PUBLISHED','COMPLETED']}};
    const available=await this.prisma.season.findMany({where:{...russianSeasonWhere(),stages:{some:base}},orderBy:{year:'desc'},select:{id:true,year:true}});
    const seasons=available.map(row=>row.year);
    const season=typeof query.season==='string'?query.season:'LATEST';
    const exact=exactId===undefined?undefined:available.find(row=>row.id===exactId);
    if(exactId!==undefined&&!exact)return {data:[],nextCursor:null,seasons};
    if(exact&&query.season!==undefined&&!['LATEST','ALL',String(exact.year)].includes(season))throw new BadRequestException('Идентификатор и год сезона не совпадают');
    const selected=exact?.year??(season==='LATEST'?seasons[0]:/^\d{4}$/.test(season)?Number(season):undefined);
    if(!exact&&season!=='ALL'&&(selected===undefined||!seasons.includes(selected)))return {data:[],nextCursor:null,seasons};
    const seasonFilter:Prisma.StageWhereInput={season:{...russianSeasonWhere(),...(exact?{id:exact.id}:selected===undefined?{}:{year:selected})}};
    const where:Prisma.StageWhereInput={...base,...seasonFilter};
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
      id:true, stageNumber:true, metadata:stageKindSelection, name:true, city:true, date:true, startTimeMsk:true,hostCountryCode:true,eventTimeZone:true,startsAt:true,description:true, venue:true, address:true,
      status:true, registrationOpen:true, resultsPublishedAt:true, season:{select:{year:true,seriesCode:true}},
    } satisfies Prisma.StageSelect;
    const visible: Prisma.StageGetPayload<{select: typeof select}>[] = [];
    let cursor = typeof query.cursor === 'string' && /^[a-z0-9-]{1,64}$/i.test(query.cursor) ? query.cursor : undefined;
    if(query.cursor!==undefined&&(!cursor||!await this.prisma.stage.findFirst({where:{AND:[where,{id:cursor}]},select:{id:true}})))
      throw new BadRequestException({code:'SPORT_CURSOR_INVALID',message:'Страница календаря устарела. Обновите список'});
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
    return {data:data.map(stage=>({...publicStageKind(stage),calendarNumber:numbers.get(stage.id)??null,schedule:resolveStageSchedule(stage)})), nextCursor: visible.length > pageSize ? data.at(-1)?.id ?? null : null, seasons};
  }

  async findPublishedOne(id: string, scope?: unknown) {
    requireRussianSportScope(scope);
    const stage = await this.prisma.stage.findFirst({
      where: { id, ...russianStageWhere(), isDeleted: false, status: { in: ['PUBLISHED', 'COMPLETED'] } },
      include: {
        season: true,
        metadata:stageKindSelection,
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
    return {...publicStageKind(publicStage),calendarNumber:await this.calendarNumberFor(stage),schedule:resolveStageSchedule(stage)};
  }

  async setResultsPublication(
    id: string,
    published: boolean,
    confirmed: boolean,
    request: AuthenticatedRequest,
    scope?: unknown,
  ) {
    requireRussianSportScope(scope);
    if (confirmed !== true) {
      throw new BadRequestException('Подтвердите изменение публикации результатов');
    }

    const select={id:true,seasonId:true,status:true,resultsPublishedAt:true,
      metadata:{select:{kind:true,publishedBassRaceClasses:true,programPublishedAt:true}},
      activeSeasonFinal:{select:{seasonId:true}},
    } satisfies Prisma.StageSelect;
    const where={id,isDeleted:false,...russianStageWhere()};
    const stage=await this.prisma.stage.findFirst({where,select});
    if(!stage)throw new NotFoundException('Этап не найден');
    type PublicationStage=Prisma.StageGetPayload<{select:typeof select}>;
    const publish=async(tx:Prisma.TransactionClient,current:PublicationStage)=>{
      if(published&&!['PUBLISHED','COMPLETED'].includes(current.status))throw new BadRequestException('Сначала опубликуйте сам этап');
      if(published&&await tx.result.count({where:{registration:{stageId:id}}})<1)
        throw new BadRequestException('Нельзя опубликовать результаты: сначала внесите хотя бы один результат');
      const publishedAt=published?(current.resultsPublishedAt??new Date()):null;
      let programme:string[]|undefined;
      const isActiveFinal=stageKindOf(current)==='FINAL'&&current.activeSeasonFinal?.seasonId===current.seasonId;
      if(publishedAt&&isActiveFinal&&(current.metadata?.publishedBassRaceClasses==null||
        current.metadata.programPublishedAt?.getTime()!==publishedAt.getTime())){
        // Capture every class of the declared programme, including classes with no result.
        const assigned=await tx.stageClass.findMany({where:{stageId:id,isActive:true},
          select:{classId:true,class:{select:{name:true,code:true,direction:{select:{name:true}}}}},orderBy:{classId:'asc'}});
        programme=assigned.filter(row=>isBassRaceClass(row.class)).map(row=>row.classId);
        await tx.stageMetadata.update({where:{stageId:id},data:{publishedBassRaceClasses:programme,programPublishedAt:publishedAt}});
      }else if(!published&&current.metadata?.publishedBassRaceClasses!=null){
        await tx.stageMetadata.update({where:{stageId:id},data:{publishedBassRaceClasses:Prisma.DbNull,programPublishedAt:null}});
      }
      const updated=await tx.stage.update({where:{id,AND:[russianStageWhere()]},data:{resultsPublishedAt:publishedAt},
        select:{id:true,status:true,resultsPublishedAt:true}});
      return {updated,programme};
    };
    const {updated,programme}=stage.metadata?await this.prisma.$transaction(async tx=>{
      await lockStageSeason(tx,stage.seasonId);
      const current=await tx.stage.findFirst({where,select});
      if(!current)throw new NotFoundException('Этап не найден');
      return publish(tx,current);
    }):await publish(this.prisma,stage);

    if (published && !stage.resultsPublishedAt && updated.resultsPublishedAt) {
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
      metadata: { published, previousPublishedAt: stage.resultsPublishedAt?.toISOString() ?? null,
        ...(programme?{bassRaceProgramme:programme}:{}), },
    });

    return { success: true, stage: updated };
  }

  async findOne(id: string, scope?: unknown) {
    requireRussianSportScope(scope);
    return this.readStageDetail(this.prisma,id);
  }

  /** First explicit scoped read. The grant, actual target and returned stage
   * come from one PostgreSQL snapshot; no global role fallback or all-stage list.
   * Existing LAN path policy remains in force and no assignments are enabled. */
  async findScopedOne(id:string,actorId:string,scope?:unknown){
    requireRussianSportScope(scope);
    if(process.env.USD_VENUE_LAN_MODE==='true')throw new NotFoundException('Спортивный объект недоступен');
    return this.prisma.$transaction(async tx=>{
      await requireSportStageAuthority(tx,actorId,id,'stages.view');
      return this.readStageDetail(tx,id);
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  private async readStageDetail(db:PrismaService|Prisma.TransactionClient,id:string){
    const stage = await db.stage.findFirst({where:{id,isDeleted:false,...russianStageWhere()},include:stageDetailRelations});
    if (!stage) throw new NotFoundException('Этап не найден');
    const pending=pendingBassRaceProgramme(stage);
    const {activeSeasonFinal:_pointer,...detail}=stage;
    return {
      ...publicStageKind(detail),calendarNumber:await this.calendarNumberFor(stage,db),schedule:resolveStageSchedule(stage),
      ...(pending?{pendingBassRaceProgramme:{classes:pending.classes,revision:pending.revision}}:{}),
    };
  }

  /** For historical finals only: no Stage update, publication toggle or mail queue. */
  async confirmFinalProgramme(id:string,revision:string,request:AuthenticatedRequest, scope?: unknown){
    requireRussianSportScope(scope);
    const ref=await this.prisma.stage.findFirst({where:{id,isDeleted:false,...russianStageWhere()},select:{seasonId:true}});
    if(!ref)throw new NotFoundException('Этап не найден');
    return this.prisma.$transaction(async tx=>{
      await lockStageSeason(tx,ref.seasonId);
      const stage=await tx.stage.findFirst({where:{id,seasonId:ref.seasonId,isDeleted:false,...russianStageWhere()},include:stageDetailRelations});
      const programme=stage&&pendingBassRaceProgramme(stage);
      if(!stage?.resultsPublishedAt||!programme||programme.revision!==revision)
        throw new ConflictException('Протокол или классы изменились. Обновите этап и проверьте состав ещё раз.');
      await tx.stageMetadata.update({where:{stageId:id},data:{
        publishedBassRaceClasses:programme.classIds,programPublishedAt:stage.resultsPublishedAt,
      }});
      await tx.auditLog.create({data:{
        userId:request.user.sub,ipAddress:request.ip,entity:'Stage',entityId:id,
        action:'STAGE_BASSRACE_PROGRAMME_CONFIRMED',
        metadata:{classes:programme.classes,resultsPublishedAt:stage.resultsPublishedAt.toISOString()},
      }});
      return {success:true};
    });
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
      const season = await this.prisma.season.findUnique({ where: { id: dto.seasonId, AND: [russianSeasonWhere()] } });
      if (!season) throw new NotFoundException('Сезон не найден');
      if(dto.seasonYear!==undefined&&dto.seasonYear!==season.year)throw new BadRequestException('Идентификатор и год сезона не совпадают');
      return season;
    }

    if (!dto.seasonYear) throw new BadRequestException('Необходимо указать seasonId или seasonYear');

    const season = await findRussianSeasonByYear(this.prisma,dto.seasonYear);
    if (!season) {
      throw new NotFoundException('Сезон не найден. Сначала создайте сезон через /seasons');
    }
    return season;
  }

  async create(dto: CreateStageDto, request: AuthenticatedRequest, scope?: unknown) {
    requireRussianSportScope(scope,dto.scope);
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
    if(existing)assertLegacyScheduleWritable(existing);

    let templateClasses: { classId: string; sortOrder: number; participantLimit: number | null; customName: string | null; description: string | null }[] | undefined;
    if (dto.templateStageId) {
      if ((dto.status ?? 'DRAFT') !== 'DRAFT' || dto.registrationOpen || dto.registrationStartsAt || dto.registrationEndsAt) {
        throw new BadRequestException('Шаблон создаёт только черновик с закрытой регистрацией без старых сроков');
      }
      const source = await this.prisma.stage.findFirst({
        where: { id: dto.templateStageId, isDeleted: false, ...russianStageWhere() },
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
        ? legacyScheduleWrite(()=>tx.stage.update({where:{id:existing.id, AND:[russianStageWhere()],...legacyScheduleWhere},data:payload,include:{season:true}}))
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
  async criticalNoticeStatus(id: string, scope?: unknown) {
    requireRussianSportScope(scope);
    const stage = await this.prisma.stage.findFirst({ where: { id, isDeleted: false, ...russianStageWhere() } });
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
  async sendCriticalNotice(id: string, revision: number, confirmed: boolean, request: AuthenticatedRequest, scope?: unknown) {
    requireRussianSportScope(scope);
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
      where: { id, criticalNoticeRevision: revision, isDeleted: false, ...russianStageWhere(),
        OR: [{ criticalNoticeState: 'PENDING' },
          { criticalNoticeState: 'SENDING', updatedAt: { lt: new Date(Date.now() - 30 * 60 * 1000) } }] },
      data: { criticalNoticeState: 'SENDING', updatedAt: new Date() },
    });
    if (claimed.count !== 1) throw new ConflictException('Рассылка уже выполняется или данные этапа изменились');
    let completed = false;
    try {
      const stage = await this.prisma.stage.findFirst({ where: { id, isDeleted: false, ...russianStageWhere() } });
      if (!stage || stage.criticalNoticeRevision !== revision) throw new ConflictException('Изменились данные этапа');
      const baseline = stage.criticalNoticeBaseline as CriticalStageSnapshot | null;
      const current = criticalStageSnapshot(stage);
      const changes = criticalStageChanges(baseline ?? current, current);
      const summary = await this.emailNotifications.sendCriticalStageNotice(stage, changes, revision,
        async () => {
          const state = await this.prisma.stage.findFirst({
            where: { id, isDeleted: false, ...russianStageWhere() },
            select: { criticalNoticeRevision: true, criticalNoticeState: true },
          });
          return state?.criticalNoticeRevision === revision && state.criticalNoticeState === 'SENDING';
        }, baseline ?? undefined);
      completed = summary.total > 0 && summary.accepted === summary.total && !summary.interrupted;
      const settled = await this.prisma.stage.updateMany({
        where: { id, criticalNoticeRevision: revision, criticalNoticeState: 'SENDING', ...russianStageWhere() },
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
        where: { id, criticalNoticeRevision: revision, criticalNoticeState: 'SENDING', ...russianStageWhere() },
        data: { criticalNoticeState: 'PENDING' },
      });
      throw error;
    }
  }

  async update(id: string, dto: UpdateStageDto, request: AuthenticatedRequest, scope?: unknown) {
    requireRussianSportScope(scope,dto.scope);
    const stage = await this.prisma.stage.findFirst({ where: { id, isDeleted: false, ...russianStageWhere() },include:{metadata:stageKindSelection} });
    if (!stage) throw new NotFoundException('Этап не найден');

    const editsLegacyClock=[dto.date,dto.startTimeMsk,dto.registrationStartsAt,dto.registrationEndsAt].some(value=>value!==undefined);
    if(editsLegacyClock)assertLegacyScheduleWritable(stage);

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

    const season = await this.prisma.season.findUnique({ where: { id: stage.seasonId, AND: [russianSeasonWhere()] } });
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
    const save=(tx:Pick<Prisma.TransactionClient,'stage'>)=>{
      const write=()=>tx.stage.update({where:{id,AND:[russianStageWhere()],...(editsLegacyClock?legacyScheduleWhere:{})},data,include:{season:true}});
      return editsLegacyClock?legacyScheduleWrite(write):write();
    };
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

  async remove(id: string, request: AuthenticatedRequest, scope?: unknown) {
    requireRussianSportScope(scope);
    const stage = await this.prisma.stage.findFirst({ where: { id, isDeleted: false, ...russianStageWhere() },include:{metadata:stageKindSelection} });
    if (!stage) throw new NotFoundException('Этап не найден');

    const data={status:'CANCELLED' as const,registrationOpen:false,isDeleted:false,
      ...await this.criticalNoticeMutation(stage,{...stage,status:'CANCELLED'})};
    const save=(tx:Pick<Prisma.TransactionClient,'stage'>)=>tx.stage.update({where:{id,AND:[russianStageWhere()]},data,include:{season:true}});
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
