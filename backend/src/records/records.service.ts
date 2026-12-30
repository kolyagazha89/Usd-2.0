import { requireRussianSportScope, russianResultWhere } from '../common/sporting-scope';
import { recordWriterSeriesOfResult, recordWriterSeriesOfSeason, requireRecordWriterSeries } from './record-writer-scope';
import { isProvenRussianRecord, isRussianAdminRecord, russianAdminRecordWhere, russianPublicRecordWhere } from './record-series-provenance';
import { publishSportLinks } from '../participants/public-sport-links';
import { isRecordClassExcluded, recordClassVisibility } from './record-publication';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedRequest } from '../auth/authenticated-request';

// Public cards need stage metadata, never a full regulation document per row.
// Keep stored snapshots and the authenticated admin projection untouched.
const publicRecordStageSelect = {
  id: true, seasonId: true, stageNumber: true, name: true, city: true,
  date: true, status: true, resultsPublishedAt: true,
  season: { select: { id: true, name: true, year: true, status: true, seriesCode:true } },
} satisfies Prisma.StageSelect;

@Injectable()
export class RecordsService {
  private readonly logger = new Logger(RecordsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Keep official records visible while redacting private participant and car details. */
  private sanitizePublicRecord<T extends { result?: { registration?: { car?: any; participant?: any } | null;registrationClass?:any } | null }>(record: T): T {
    record=this.stripNumberProof(record);
    const car = record.result?.registration?.car;
    const participant = record.result?.registration?.participant;
    const hideCar = Boolean(car && (car.isPublic === false || car.isActive === false || participant?.isPublic === false));
    const hideParticipant = Boolean(participant && participant.isPublic === false);
    if (!hideCar && !hideParticipant) return record;
    return {
      ...record,
      result: {
        ...record.result,
        registration: {
          ...record.result?.registration,
          ...(hideCar ? {
            car: { ...car, brand: 'Автомобиль скрыт', model: '', color: null, photoUrl: null },
          } : {}),
          ...(hideParticipant ? {
            participant: {
              ...participant,
              // The official protocol still displays the athlete's full name.
              // Privacy controls hide other profile details, not the event result.
              team: null,
              city: null,
              photoUrl: null,
            },
          } : {}),
        },
      },
    } as T;
  }

  private stripNumberProof<T extends {result?:{registrationClass?:any}|null}>(record:T):T {
    const entry=record.result?.registrationClass;
    if(!entry||!('number' in entry))return record;
    const {number:_,...original}=entry;
    return {...record,result:{...record.result,registrationClass:original}} as T;
  }

  private async filterPublicRecordVisibility<T extends { class?: any; result?: any }>(records: T[]): Promise<T[]> {
    const row = await this.prisma.siteSettings.findUnique({
      where: { id: 'default' },
      select: { catalogs: true },
    });
    const visibility = recordClassVisibility(row?.catalogs);
    const published = records.filter((record) => {
      const classItem = record.class ?? record.result?.registrationClass?.class;
      if (!classItem?.id) return false;
      if (isRecordClassExcluded(classItem)) return false;
      const visible = visibility[classItem.id];
      return typeof visible === 'boolean' ? visible : true;
    });
    await publishSportLinks(this.prisma, published.map(record => record.result?.registration));
    return published;
  }

  private readonly publicInclude = {
    class: {
      include: {
        direction: true,
      },
    },
    stage: { select: publicRecordStageSelect },
    result: {
      include: {
        registration: {
          select: {
            id: true,
            participantNumber: true,
            rulesVersion: true,
            source: true,
            participant: {
              select: {
                id: true,
                lastName: true,
                firstName: true,
                middleName: true,
                team: true,
                city: true,
                photoUrl: true,
                isPublic: true,
              },
            },
            car: {
              select: {
                id: true,
                brand: true,
                model: true,
                color: true,
                photoUrl: true,
                isPublic: true,
                isActive: true,
              },
            },
            stage: { select: publicRecordStageSelect },
          },
        },
        registrationClass: {
          include: {
            number:{select:{id:true,registrationId:true,stageId:true}},
            class: {
              include: {
                direction: true,
              },
            },
          },
        },
      },
    },
  } satisfies Prisma.RecordInclude;

  private readonly adminInclude = {
    class: {
      include: {
        direction: true,
      },
    },
    stage: {
      include: {
        season: true,
      },
    },
    result: {
      include: {
        registration: {
          include: {
            participant: {
              select: {
                id: true,
                lastName: true,
                firstName: true,
                middleName: true,
                team: true,
                city: true,
                photoUrl: true,
                isPublic: true,
              },
            },
            car: true,
            stage: {
              include: {
                season: true,
              },
            },
          },
        },
        registrationClass: {
          include: {
            number:{select:{id:true,registrationId:true,stageId:true}},
            class: {
              include: {
                direction: true,
              },
            },
          },
        },
      },
    },
  } satisfies Prisma.RecordInclude;

  private async isResultDisqualified(
    tx: any,
    participantId: string,
    stageId: string,
    seasonId: string,
  ): Promise<boolean> {
    const disqualification = await tx.disqualification.findFirst({
      where: {
        participantId,
        status: 'ACTIVE',
        OR: [
          { scope: 'FORMAT' },
          { scope: 'SEASON', seasonId },
          { scope: 'STAGE', stageId },
        ],
      },
      select: { id: true },
    });

    return Boolean(disqualification);
  }

  private readonly writerResultInclude = {
    registration:{include:{stage:{include:{season:true}}}},
    registrationClass:{include:{class:{include:{direction:true}},number:{select:{id:true,registrationId:true,stageId:true}}}},
  } satisfies Prisma.ResultInclude;
  private readonly writerRecordInclude = {
    stage:{select:{id:true,seasonId:true,season:{select:{id:true,seriesCode:true}}}},
    result:{include:this.writerResultInclude},
  } satisfies Prisma.RecordInclude;

  private async getResultContext(tx:any,resultId:string) {
    const result=await tx.result.findUnique({where:{id:resultId,AND:[russianResultWhere()]},include:this.writerResultInclude});
    if(!result)throw new NotFoundException('Результат не найден');
    recordWriterSeriesOfResult(result);
    return result;
  }

  /** Dedicated two-key namespace, shared by every record mutation. */
  async lockRecordPair(tx:any,series:unknown,classId:string) {
    const scope=requireRecordWriterSeries(series);
    if(!classId)throw new ConflictException('Не указан класс рекорда');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-record:'+scope}),hashtext(${classId}))`;
  }

  private async provenDetachedRussianRecord(tx:any,row:any):Promise<boolean>{
    if(row.resultId!==null||row.result!==null||row.seriesCode!==null&&row.seriesCode!=='RU')return false;
    let proven=row.seriesCode==='RU';
    if(row.stageId!==null){
      if(row.stage?.id!==row.stageId||row.stage.seasonId!==row.stage.season?.id||
        (row.seasonId!==null&&row.seasonId!==row.stage.seasonId))throw new ConflictException('Противоречивая принадлежность архивного рекорда');
      recordWriterSeriesOfSeason(row.stage.season);proven=true;
    }else if(row.seasonId!==null){
      const season=await tx.season.findUnique({where:{id:row.seasonId},select:{id:true,seriesCode:true}});
      recordWriterSeriesOfSeason(season);proven=true;
    }
    return proven;
  }

  /** Preflight destructive record/result sets without guessing legacy scope.
   * Noncurrent detached legacy history may be removed by the independently
   * confirmed deletion workflow; unknown CURRENT records require audit.
   */
  async assertRussianDestructivePlan(tx:any,resultIds:readonly string[],recordIds:readonly string[]=[]):Promise<string[]> {
    const classes=new Set<string>();
    const uniqueResults=[...new Set(resultIds)],uniqueRecords=[...new Set(recordIds)];
    for(let i=0;i<uniqueResults.length;i+=1000){
      const ids=uniqueResults.slice(i,i+1000);
      const rows=await tx.result.findMany({where:{id:{in:ids}},include:this.writerResultInclude});
      if(rows.length!==ids.length)throw new ConflictException('Состав удаляемых результатов изменился');
      for(const row of rows){recordWriterSeriesOfResult(row);classes.add(row.registrationClass.classId)}
    }
    const seen=new Set<string>();
    const verifyRecords=async(rows:any[])=>{
      for(const row of rows){
        if(seen.has(row.id))continue;seen.add(row.id);
        if(row.seriesCode!==null&&row.seriesCode!=='RU')throw new ConflictException('Удаление затрагивает другую спортивную серию');
        if(row.resultId!==null){
          if(!this.isWritableRecord(row))throw new ConflictException('Удаление затрагивает рекорд с противоречивой принадлежностью');
          classes.add(row.classId);continue;
        }
        const proven=await this.provenDetachedRussianRecord(tx,row);
        if(row.isCurrent&&!proven)throw new ConflictException('Текущий архивный рекорд не имеет подтверждённой серии');
        if(proven)classes.add(row.classId);
      }
    };
    for(let i=0;i<uniqueRecords.length;i+=1000){
      const ids=uniqueRecords.slice(i,i+1000),rows=await tx.record.findMany({where:{id:{in:ids}},include:this.writerRecordInclude});
      if(rows.length!==ids.length)throw new ConflictException('Состав удаляемых рекордов изменился');
      await verifyRecords(rows);
    }
    for(let i=0;i<uniqueResults.length;i+=1000){
      await verifyRecords(await tx.record.findMany({where:{resultId:{in:uniqueResults.slice(i,i+1000)}},include:this.writerRecordInclude}));
    }
    return [...classes].sort();
  }

  /** Called by result deletion inside its transaction, before deleting source. */
  async detachRecordForResult(tx:any,series:unknown,classId:string,resultId:string) {
    const scope=requireRecordWriterSeries(series);
    await this.lockRecordPair(tx,scope,classId);
    const record=await tx.record.findUnique({where:{resultId},include:this.writerRecordInclude});
    if(!record)return;
    if(record.classId!==classId||!this.isWritableRecord(record))
      throw new ConflictException('Нельзя удалить результат с противоречивой принадлежностью рекорда');
    await tx.record.update({where:{id:record.id},data:{seriesCode:scope,resultId:null,isCurrent:false,isManualOverride:false}});
  }

  private isWritableRecord(record:any):boolean {
    if(!isProvenRussianRecord(record))return false;
    try{return recordWriterSeriesOfResult(record.result)==='RU'}
    catch(error){if(error instanceof ConflictException)return false;throw error}
  }

  private async loadRecordPair(tx:any,classId:string):Promise<{coherentResults:any[];currentRecords:any[]}> {
    const candidates=await tx.result.findMany({
      where:{AND:[russianResultWhere(),{registrationClass:{classId}}]},
      include:this.writerResultInclude,
      orderBy:[{value:'desc'},{registration:{stage:{date:'asc'}}},{createdAt:'asc'},{id:'asc'}],
    });
    const coherentResults=candidates.filter((result:any)=>{
      try{return recordWriterSeriesOfResult(result)==='RU'&&result.registrationClass.classId===classId}
      catch(error){if(error instanceof ConflictException)return false;throw error}
    });
    const current=await tx.record.findMany({
      where:{classId,isCurrent:true,AND:[
        {OR:[{seriesCode:'RU'},{seriesCode:null}]},
        {OR:[{result:{is:russianResultWhere()}},{resultId:null}]},
      ]},
      include:this.writerRecordInclude,
    });
    const currentRecords:any[]=[];
    for(const record of current){
      if(record.classId!==classId)continue;
      let proven=this.isWritableRecord(record);
      if(!proven&&record.resultId===null){
        try{proven=await this.provenDetachedRussianRecord(tx,record)}
        catch(error){if(!(error instanceof ConflictException))throw error}
      }
      if(proven)currentRecords.push(record);
      else this.logger.warn('Unproven current record excluded from RU pair: '+record.id);
    }
    return {coherentResults,currentRecords};
  }

  private async clearRecordPair(tx:any,pair:{coherentResults:any[];currentRecords:any[]}) {
    const recordIds=pair.currentRecords.map(row=>row.id),resultIds=pair.coherentResults.map(row=>row.id);
    // Bound parameter count and never clear flags on unknown/foreign source rows.
    for(let i=0;i<recordIds.length;i+=1000)await tx.record.updateMany({
      where:{id:{in:recordIds.slice(i,i+1000)},isCurrent:true},data:{isCurrent:false,isManualOverride:false},
    });
    for(let i=0;i<resultIds.length;i+=1000)await tx.result.updateMany({
      where:{id:{in:resultIds.slice(i,i+1000)},isBest:true},data:{isBest:false},
    });
  }

  private canonicalRecordData(series:'RU',classId:string,result:any) {
    return {seriesCode:series,classId,seasonId:result.registration.stage.seasonId,
      stageId:result.registration.stageId,participantId:result.registration.participantId,
      carId:result.registration.carId,value:result.value,unit:result.unit,
      achievedAt:result.registration.stage.date,isCurrent:true};
  }

  /** All-time record within a sporting series and class, never by venue country. */
  async recalculateCurrentRecordForClass(tx:any,series:unknown,classId:string) {
    const scope=requireRecordWriterSeries(series);
    await this.lockRecordPair(tx,scope,classId);
    const classItem=await tx.class.findUnique({where:{id:classId},include:{direction:true}});
    if(!classItem)throw new NotFoundException('Класс не найден');
    const pair=await this.loadRecordPair(tx,classId);
    if(isRecordClassExcluded(classItem)){
      await this.clearRecordPair(tx,pair);
      return [];
    }
    const manualRows=pair.currentRecords.filter(row=>row.isManualOverride===true&&row.result!==null);
    if(manualRows.length>1)throw new ConflictException('Обнаружено несколько ручных рекордов одной серии и класса');
    const manual=manualRows[0];
    const eligible:any[]=[];
    for(const result of pair.coherentResults){
      if(result.registration.status!=='ACTIVE'||
        (result.isHistorical&&result.verificationStatus!=='VERIFIED'))continue;
      if(!await this.isResultDisqualified(tx,result.registration.participantId,
        result.registration.stageId,result.registration.stage.seasonId))eligible.push(result);
    }
    const manualWinner=manual&&eligible.find(result=>result.id===manual.resultId);
    if(manual&&!manualWinner)await tx.record.update({where:{id:manual.id},data:{isCurrent:false,isManualOverride:false}});
    const winner=manualWinner??eligible[0];
    // Validate the existing source record before clearing any flags.
    const existing=winner?await tx.record.findUnique({where:{resultId:winner.id},include:this.writerRecordInclude}):null;
    if(existing&&!this.isWritableRecord(existing))throw new ConflictException('Противоречивая принадлежность сохранённого рекорда');
    await this.clearRecordPair(tx,pair);
    if(!winner)return [];
    await tx.result.update({where:{id:winner.id},data:{isBest:true}});
    const data={...this.canonicalRecordData(scope,classId,winner),
      ...(manualWinner?{isManualOverride:true,notes:manual.notes}:{isManualOverride:false,notes:winner.notes})};
    if(existing)return [this.stripNumberProof(await tx.record.update({where:{id:existing.id},data,include:this.publicInclude}))];
    return [this.stripNumberProof(await tx.record.create({data:{...data,resultId:winner.id},include:this.publicInclude}))];
  }

  async findManualCandidates(classId: string, scope?:unknown) {
    requireRussianSportScope(scope);
    const classItem = await this.prisma.class.findUnique({
      where: { id: classId },
      include: { direction: true },
    });
    if (!classItem) throw new NotFoundException('Класс не найден');
    if (isRecordClassExcluded(classItem)) {
      throw new ConflictException('Для BassRace официальные рекорды не ведутся');
    }

    const results = await this.prisma.result.findMany({
      where: {
        AND:[russianResultWhere()],
        registrationClass: { classId },
        registration: { status: 'ACTIVE' },
        OR: [
          { isHistorical: false },
          { isHistorical: true, verificationStatus: 'VERIFIED' },
        ],
      },
      include: {
        registration: {
          include: {
            participant: true,
            car: true,
            stage: { include: { season: true } },
          },
        },
        registrationClass: { include: { class: { include: { direction: true } }, number:{select:{id:true,registrationId:true,stageId:true}} } },
      },
      orderBy: [
        { registration: { stage: { date: 'desc' } } },
        { value: 'desc' },
        { createdAt: 'asc' },
      ],
    });

    const candidates = [];
    for (const result of results) {
      try{recordWriterSeriesOfResult(result)}catch(error){if(error instanceof ConflictException)continue;throw error}
      if (await this.isResultDisqualified(
        this.prisma,
        result.registration.participantId,
        result.registration.stageId,
        result.registration.stage.seasonId,
      )) continue;
      candidates.push(result);
    }
    return candidates;
  }

  async updateManualRecord(id:string,resultId:string,notes:string|null|undefined,request:AuthenticatedRequest,scope?:unknown) {
    requireRussianSportScope(scope);
    if(request.user.role!=='ADMIN')throw new ConflictException('Изменять рекорды может только администратор');
    const ref=await this.prisma.record.findUnique({where:{id},select:{id:true,classId:true,seriesCode:true}});
    if(!ref)throw new NotFoundException('Рекорд не найден');
    if(ref.seriesCode!==null&&ref.seriesCode!=='RU')throw new ConflictException('Спортивная серия недоступна для записи рекордов');
    return this.prisma.$transaction(async(tx)=>{
      await this.lockRecordPair(tx,'RU',ref.classId);
      const record=await tx.record.findUnique({where:{id},include:this.writerRecordInclude});
      if(!record||record.classId!==ref.classId||!this.isWritableRecord(record))
        throw new ConflictException('Не подтверждена принадлежность редактируемого рекорда');
      const result=await this.getResultContext(tx,resultId);
      if(result.registrationClass.classId!==record.classId)throw new ConflictException('Нельзя назначить рекорд результату из другого класса');
      if(isRecordClassExcluded(result.registrationClass.class))throw new ConflictException('Для BassRace официальные рекорды не ведутся');
      if(result.registration.status!=='ACTIVE')throw new ConflictException('Нельзя назначить рекорд отменённой регистрации');
      if(result.isHistorical&&result.verificationStatus!=='VERIFIED')throw new ConflictException('Сначала подтвердите исторический результат');
      if(await this.isResultDisqualified(tx,result.registration.participantId,result.registration.stageId,result.registration.stage.seasonId))
        throw new ConflictException('Дисквалифицированный результат не может стать рекордом');
      if(result.id!==record.resultId&&result.place!==1&&Number(result.value)<=Number(record.value))
        throw new ConflictException('Для подтверждения рекорда на финале нужно занять 1-е место в этом классе или превысить действующее значение рекорда');
      const pair=await this.loadRecordPair(tx,record.classId);
      const existing=await tx.record.findUnique({where:{resultId:result.id},include:this.writerRecordInclude});
      if(existing&&!this.isWritableRecord(existing))throw new ConflictException('Противоречивая принадлежность сохранённого рекорда');
      await this.clearRecordPair(tx,pair);
      if(!existing||existing.id!==record.id){
        await tx.record.update({where:{id},data:{isCurrent:false,isManualOverride:false}});
      }
      const data={...this.canonicalRecordData('RU',record.classId,result),isManualOverride:true,notes:notes?.trim()||result.notes||null};
      const saved=existing
        ?await tx.record.update({where:{id:existing.id},data,include:this.adminInclude})
        :await tx.record.create({data:{...data,resultId:result.id},include:this.adminInclude});
      await tx.result.update({where:{id:result.id},data:{isBest:true}});
      await tx.auditLog.create({data:{userId:request.user.sub,action:'RECORD_MANUALLY_ASSIGNED',entity:'Record',entityId:saved.id,ipAddress:request.ip,
        metadata:{seriesCode:'RU',classId:record.classId,resultId:result.id,stageId:result.registration.stageId,participantId:result.registration.participantId,value:result.value.toString()}}});
      return this.stripNumberProof(saved);
    },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});
  }

  async findAll(scope?:unknown) {
    requireRussianSportScope(scope);
    return this.prisma.record.findMany({
      where: {
        ...russianPublicRecordWhere(),
      },
      include: this.publicInclude,
      orderBy: [
        { class: { direction: { sortOrder: 'asc' } } },
        { class: { sortOrder: 'asc' } },
        { achievedAt: 'desc' },
        { createdAt: 'desc' },
      ],
    }).then(async (records) => (await this.filterPublicRecordVisibility(records.filter(record=>isProvenRussianRecord(record)))).map((record) => this.sanitizePublicRecord(record)));
  }

  async findCurrent(classId?: string, scope?:unknown) {
    requireRussianSportScope(scope);
    const startedAt = Date.now();
    return this.prisma.record.findMany({
      where: {
        isCurrent: true,
        ...(classId ? {classId} : {}),
        ...russianPublicRecordWhere(),
      },
      include: this.publicInclude,
      orderBy: [
        { class: { direction: { sortOrder: 'asc' } } },
        { class: { sortOrder: 'asc' } },
      ],
    }).then(async (records) => (await this.filterPublicRecordVisibility(records.filter(record=>isProvenRussianRecord(record)))).map((record) => this.sanitizePublicRecord(record)))
      .finally(() => {
        const elapsed = Date.now() - startedAt;
        if (elapsed > 2500) this.logger.warn('Public records/current DB read was slow: ' + elapsed + 'ms');
      });
  }

  async findByClass(classId: string, scope?:unknown) {
    requireRussianSportScope(scope);
    const classItem = await this.prisma.class.findUnique({
      where: { id: classId },
      select: { id: true },
    });

    if (!classItem) {
      throw new NotFoundException('Класс не найден');
    }

    return this.prisma.record.findMany({
      where: {
        classId,
        ...russianPublicRecordWhere(),
      },
      include: this.publicInclude,
      orderBy: [
        { isCurrent: 'desc' },
        { achievedAt: 'desc' },
        { createdAt: 'desc' },
      ],
    }).then(async (records) => (await this.filterPublicRecordVisibility(records.filter(record=>isProvenRussianRecord(record)))).map((record) => this.sanitizePublicRecord(record)));
  }

  async findBySeason(seasonId: string, scope?:unknown) {
    requireRussianSportScope(scope);
    return this.prisma.record.findMany({
      where: {
        seasonId,
        ...russianPublicRecordWhere(seasonId),
      },
      include: this.publicInclude,
      orderBy: [
        { class: { direction: { sortOrder: 'asc' } } },
        { class: { sortOrder: 'asc' } },
        { achievedAt: 'desc' },
        { createdAt: 'desc' },
      ],
    }).then(async (records) => (await this.filterPublicRecordVisibility(records.filter(record=>isProvenRussianRecord(record,seasonId)))).map((record) => this.sanitizePublicRecord(record)));
  }

  async findOne(id: string, scope?:unknown) {
    requireRussianSportScope(scope);
    const record = await this.prisma.record.findUnique({
      where: {
        id,
        AND:[russianPublicRecordWhere()],
      },
      include: this.publicInclude,
    });

    if (!record || !isProvenRussianRecord(record)) {
      throw new NotFoundException('Рекорд не найден');
    }

    const [visible] = await this.filterPublicRecordVisibility([record]);
    if (!visible) throw new NotFoundException('Рекорд не найден');
    return this.sanitizePublicRecord(visible);
  }

  async findCurrentAdmin(scope?:unknown) {
    requireRussianSportScope(scope);
    return this.prisma.record.findMany({
      where: { isCurrent: true,...russianAdminRecordWhere() },
      include: this.adminInclude,
      orderBy: [
        { class: { direction: { sortOrder: 'asc' } } },
        { class: { sortOrder: 'asc' } },
      ],
    }).then(rows=>rows.filter(isRussianAdminRecord).map(row=>this.stripNumberProof(row)));
  }

  async findAllAdmin(scope?:unknown) {
    requireRussianSportScope(scope);
    return this.prisma.record.findMany({
      where:russianAdminRecordWhere(),
      include: this.adminInclude,
      orderBy: [
        { class: { direction: { sortOrder: 'asc' } } },
        { class: { sortOrder: 'asc' } },
        { achievedAt: 'desc' },
        { createdAt: 'desc' },
      ],
    }).then(rows=>rows.filter(isRussianAdminRecord).map(row=>this.stripNumberProof(row)));
  }

  // Explicit read-only permanent ADMIN forensic route. No assignment or deletion;
  // preserve unknown provenance and other series for central reconciliation.
  async findForensicAdmin(request:AuthenticatedRequest) {
    if(request.user.role!=='ADMIN'||process.env.USD_VENUE_LAN_MODE==='true')throw new ForbiddenException('Только центральный администратор');
    return this.prisma.$transaction(async tx=>{
      const actor=await tx.user.findUnique({where:{id:request.user.sub},select:{role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true}});
      if(actor?.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||!actor.isActive||!actor.emailVerifiedAt)
        throw new ForbiddenException('Только центральный администратор');
      return tx.record.findMany({include:this.writerRecordInclude,orderBy:[{achievedAt:'desc'},{id:'asc'}]});
    },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  }

  private async recalculateForResult(resultId:string) {
    const ref=await this.getResultContext(this.prisma,resultId);
    const series=recordWriterSeriesOfResult(ref),classId=ref.registrationClass.classId;
    return this.prisma.$transaction(async(tx)=>{
      await this.lockRecordPair(tx,series,classId);
      const current=await this.getResultContext(tx,resultId);
      if(recordWriterSeriesOfResult(current)!==series||current.registrationClass.classId!==classId)
        throw new ConflictException('Принадлежность результата изменилась. Повторите операцию.');
      return this.recalculateCurrentRecordForClass(tx,series,classId);
    },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});
  }

  async createFromResultIfEligible(resultId:string) {
    const records=await this.recalculateForResult(resultId);
    const record=records.find((item:any)=>item.resultId===resultId);
    return {created:Boolean(record),record:record??null,reason:record?null:'Результат не является текущим рекордом'};
  }

  async createFromResult(resultId:string) {
    const result=await this.createFromResultIfEligible(resultId);
    if(!result.created||!result.record)throw new ConflictException(result.reason??'Рекорд для данного результата не создан');
    return result.record;
  }

  async syncAfterResultUpdate(resultId:string) {
    return this.recalculateForResult(resultId);
  }

  async recalculateCurrentRecord(series:'RU',classId:string) {
    requireRecordWriterSeries(series);
    return this.prisma.$transaction(tx=>this.recalculateCurrentRecordForClass(tx,series,classId),
      {isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});
  }
}
