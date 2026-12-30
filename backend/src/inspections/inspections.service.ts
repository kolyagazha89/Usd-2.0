import {assertSameInspectionEvidence,freshInspectionEvidence,inspectionConflict,inspectionTransactionConflict,lockInspectionMutation,lockInspectionClassTarget,lockClassInspectionRow,setInspectionLockTimeout} from '../common/inspection-concurrency';
import {requireRussianSportScope,russianStageWhere} from '../common/sporting-scope';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import {lockEntryFeeIdentityRead} from '../entry-fees/entry-fee-identity-lock';
import {lockCatalogAdmission} from '../classes/catalog-admission-lock';
import {entryFeeCentralReady} from '../entry-fees/entry-fee-readiness';
import {lockFeeStageContext,prepareFeeClassRevision} from '../registrations/entry-fee-registration';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import {MAX_REGISTRATION_CLASS_IDS,planRegistrationClassNumbers,isBassRaceStageClass} from '../registrations/registration-class-numbering';
import {readSignedVenueDisqualifications} from '../stages/venue-disqualification-snapshot';
import {readVenueUsdId} from '../stages/venue-usd-id-snapshot';
import { EmailNotificationsService } from '../mail/email-notifications.service';
import { redactArchivedRegistration, redactArchivedResult } from '../participants/car-visibility';

type InspectionStatus = 'PASSED' | 'FAILED';
type Actor = {
  userId: string;
  role: 'ADMIN' | 'PARTICIPANT';
  customRoleId?: string;
  ipAddress?: string;
};

const classInspectionInclude = {
  registrationClass: {
    include: {
      class: { include: { direction: true } },
      number: true,
      registration: {
        include: {
          stage: { include: { season: true } },
          participant: { select: { id: true, firstName: true, lastName: true, middleName: true, team: true, city: true, photoUrl: true } },
          car: { select: { id: true, brand: true, model: true, color: true, photoUrl: true, isActive: true, registrationCountry: true, registrationNumber: true } },
        },
      },
    },
  },
} satisfies Prisma.RegistrationClassInspectionInclude;

const participantStageInspectionInclude = {
  participant: { select: { id: true, firstName: true, lastName: true, middleName: true, team: true, city: true, photoUrl: true } },
  stage: { include: { season: true } },
  registrations: { include: { car: { select: { id: true, brand: true, model: true, registrationNumber: true, registrationCountry: true, isActive: true } }, classes: { include: { class: { include: { direction: true } }, number: true, results: { select: { id: true,registrationId:true,registrationClassId:true } } } }, results: { select: { id: true,registrationId:true,registrationClassId:true } } } },
  checkedByUser: { select: { id: true, name: true, role: true } },
  createdByUser: { select: { id: true, name: true, role: true } },
} satisfies Prisma.ParticipantStageInspectionInclude;

const inspectionInclude = {
  registration: {
    include: {
      stage: { include: { season: true } },
      participant: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          middleName: true,
          team: true,
          city: true,
          photoUrl: true,
        },
      },
      car: {
        select: {
          id: true,
          brand: true,
          model: true,
          color: true,
          photoUrl: true,
          isActive: true,
        },
      },
      classes: {
        include: {
          class: { include: { direction: true } },
          number: true,
          inspection: true,
        },
      },
      numbers: { orderBy: { number: 'asc' } },
    },
  },
  checkedByUser: {
    select: { id: true, name: true, role: true },
  },
  createdByUser: {
    select: { id: true, name: true, role: true },
  },
} satisfies Prisma.InspectionInclude;

@Injectable()
export class InspectionsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly emailNotifications?: EmailNotificationsService,
  ) {}

  private async assertActiveVenue(db:Pick<Prisma.TransactionClient,'$queryRaw'>,stageId?:string) {
    if(process.env.USD_VENUE_LAN_MODE!=='true')return;
    const pinned=process.env.VENUE_STAGE_ID;
    if(!pinned||(stageId!==undefined&&stageId!==pinned))throw new NotFoundException('Активный этап не найден');
    const active=await db.$queryRaw<{stageId:string}[]>`SELECT stage_id AS "stageId" FROM venue_private.active_stage WHERE singleton=true`;
    if(active.length!==1||active[0].stageId!==pinned)throw new NotFoundException('Активный этап не найден');
  }
  private stageScope():Prisma.StageWhereInput {
    return {...russianStageWhere(),...(process.env.USD_VENUE_LAN_MODE==='true'?{id:process.env.VENUE_STAGE_ID||{in:[]}}:{})};
  }
  private registrationScope():Prisma.RegistrationWhereInput {return {stage:this.stageScope()}}
  private classScope():Prisma.RegistrationClassWhereInput {
    return {registration:this.registrationScope(),number:{stage:this.stageScope(),registration:this.registrationScope()}};
  }
  private vehicleInspectionScope():Prisma.InspectionWhereInput{return {registration:this.registrationScope()}}
  private sharedInspectionScope():Prisma.ParticipantStageInspectionWhereInput{return {stage:this.stageScope()}}
  private classInspectionScope():Prisma.RegistrationClassInspectionWhereInput{return {registrationClass:this.classScope()}}

  private async lockVehicleMutation(tx:Prisma.TransactionClient,registrationId:string,expectedStageId?:string){
    const identity=await tx.registration.findUnique({where:{id:registrationId,AND:[this.registrationScope()]},select:{id:true,stageId:true}});
    if(!identity){if(expectedStageId!==undefined)throw inspectionConflict();throw new NotFoundException('Регистрация не найдена');}
    if(identity.id!==registrationId||expectedStageId!==undefined&&identity.stageId!==expectedStageId)throw inspectionConflict();
    await lockInspectionMutation(tx,identity.stageId,[identity.id]);
    return identity;
  }
  private async lockSharedMutation(tx:Prisma.TransactionClient,identity:{id:string;stageId:string;participantId:string;registrations:{id:string;stageId:string;participantId:string}[]}){
    this.assertSharedInspectionLinks(identity);
    const ids=identity.registrations.map(r=>r.id);
    if(ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length)throw inspectionConflict();
    await lockInspectionMutation(tx,identity.stageId,ids);
    const rows=await tx.$queryRaw<{id:string}[]>`SELECT i.id FROM "ParticipantStageInspection" i JOIN "Stage" st ON st.id=i."stageId" JOIN "Season" se ON se.id=st."seasonId" WHERE i.id=${identity.id} AND i."stageId"=${identity.stageId} AND i."participantId"=${identity.participantId} AND (se."seriesCode"='RU' OR se."seriesCode" IS NULL) FOR UPDATE OF i`;
    if(rows.length!==1||rows[0].id!==identity.id)throw inspectionConflict();
  }
  private async assertFreshMutation<T>(observed:T,read:(tx:Prisma.TransactionClient)=>Promise<T>){
    assertSameInspectionEvidence(observed,await freshInspectionEvidence(this.prisma,async current=>{await this.assertActiveVenue(current);return read(current);}));
  }

  private async assertScopedStage(stageId:string) {
    await this.assertActiveVenue(this.prisma,stageId);
    if(!await this.prisma.stage.findUnique({where:{id:stageId,AND:[this.stageScope()]},select:{id:true}}))
      throw new NotFoundException('Этап не найден');
  }
  private classLinkIsCoherent(entry:any):boolean {
    const number=entry?.number,registration=entry?.registration;
    return Boolean(number?.id&&registration?.id&&entry.numberId===number.id&&
      entry.registrationId===registration.id&&number.registrationId===registration.id&&number.stageId===registration.stageId);
  }
  private assertClassLink(entry:any) {
    if(!this.classLinkIsCoherent(entry))throw new ConflictException('Стартовый номер не принадлежит регистрации и этапу');
  }
  private redactScopedRegistration<T extends {id?:string;stageId?:string;classes?:any[];numbers?:any[];results?:any[]}>(registration:T):T {
    const result={...registration};
    if(Array.isArray(registration.classes))result.classes=registration.classes.filter(cls=>
      cls.registrationId===registration.id&&cls.number?.id===cls.numberId&&
      cls.number?.registrationId===registration.id&&cls.number?.stageId===registration.stageId).map(cls=>
      Array.isArray(cls.results)?{...cls,results:cls.results.filter((r:any)=>r.registrationId===registration.id&&r.registrationClassId===cls.id).map((r:any)=>({id:r.id}))}:cls);
    if(Array.isArray(registration.results)){
      const ids=new Set((result.classes??[]).map(cls=>cls.id));
      result.results=registration.results.filter(r=>r.registrationId===registration.id&&ids.has(r.registrationClassId)).map(r=>({id:r.id}));
    }
    if(Array.isArray(registration.numbers))result.numbers=registration.numbers.filter(number=>
      number.registrationId===registration.id&&number.stageId===registration.stageId);
    return redactArchivedRegistration(result as any) as T;
  }
  private assertSharedInspectionLinks(shared:{stageId:string;participantId:string;registrations:{stageId:string;participantId:string}[]}) {
    if(shared.registrations.some(row=>row.stageId!==shared.stageId||row.participantId!==shared.participantId))throw new ConflictException('Инспекция связана с другой регистрацией');
  }
  private scopedSharedInspection<T extends {stageId?:string;participantId?:string;registrations?:any[]}>(shared:T):T {
    return {...shared,registrations:(shared.registrations??[]).filter(row=>
      row.stageId===shared.stageId&&row.participantId===shared.participantId).map(row=>this.redactScopedRegistration(row))};
  }
  private scopedVehicleInspection<T extends {registration?:any}>(inspection:T):T {
    if(!inspection.registration)return inspection;
    return redactArchivedResult({...inspection,registration:this.redactScopedRegistration(inspection.registration)} as any) as T;
  }

  private async assertVenuePassAllowed(tx:any,participantId:string,stage:{id:string;seasonId:string},status:InspectionStatus) {
    if(status!=='PASSED'||process.env.USD_VENUE_LAN_MODE!=='true')return;
    const active=await readSignedVenueDisqualifications(tx,participantId,stage.id,stage.seasonId);
    if(active.length)throw new ConflictException({
      code:'VENUE_DISQUALIFIED',
      message:'Участник дисквалифицирован. Инспекция PASSED запрещена.',
      disqualificationId:active[0].id,
    });
  }

  async findOne(id: string, scope?:unknown) {
    requireRussianSportScope(scope);
    await this.assertActiveVenue(this.prisma);
    const vehicleInspection = await this.prisma.inspection.findUnique({ where: { id,AND:[this.vehicleInspectionScope()] }, include: inspectionInclude });
    if (vehicleInspection) return this.scopedVehicleInspection(vehicleInspection);
    const shared = await this.prisma.participantStageInspection.findUnique({ where: { id,AND:[this.sharedInspectionScope()] }, include: participantStageInspectionInclude });
    if (!shared) throw new NotFoundException('Проверка не найдена');
    return this.scopedSharedInspection(shared);
  }

  /** Resolve a scanned permanent USD ID only inside the staff inspection module.
   * This is not a public profile endpoint and never returns contact details.
   * Registration QR lookup remains unchanged.
   */
  async resolveUsdId(token: string, stageId?: string, scope?:unknown) {
    requireRussianSportScope(scope);
    if (!/^[a-f0-9]{48}$/.test(token)) throw new NotFoundException('USD ID не найден');
    if(stageId!==undefined&&typeof stageId!=='string')throw new BadRequestException('Укажите один этап');
    if(stageId!==undefined)await this.assertScopedStage(stageId);
    let venueParticipantId:string|null=null;
    if(process.env.USD_VENUE_LAN_MODE==='true'){
      const active=process.env.VENUE_STAGE_ID;
      if(!active||(stageId&&stageId!==active))throw new NotFoundException('USD ID не найден на активном этапе');
      if(stageId===undefined)await this.assertScopedStage(active);
      stageId=active;
      venueParticipantId=await readVenueUsdId(this.prisma,stageId,token);
      if(!venueParticipantId)throw new NotFoundException('USD ID не найден в актуальном пакете. Найдите участника по номеру или фамилии.');
    }
    const select={
      id: true, firstName: true, lastName: true, middleName: true,
      mergeAsSource: { select: { targetId: true } },
      registrations: {
        where: {
          status: 'ACTIVE' as const,
          stage: { isDeleted: false },
          AND:[this.registrationScope()],
          ...(stageId ? { stageId } : {}),
        },
        orderBy: { registeredAt: 'desc' as const },
        take: 30,
        select: {
          id: true, stageId: true, participantNumber: true,
          inspection: { select: { status: true } },
          stageInspection: { select: { status: true, stageId:true,participantId:true } },
          stage: { select: { id: true, name: true, date: true } },
          car: { select: { brand: true, model: true, registrationNumber: true, isActive: true } },
        },
      },
    } satisfies Prisma.ParticipantSelect;
    const original=await this.prisma.participant.findUnique({
      where:venueParticipantId?{id:venueParticipantId}:{usdIdToken:token},select,
    });
    if (!original||(venueParticipantId&&original.mergeAsSource)) throw new NotFoundException('USD ID не найден или перевыпущен');
    const resolved=original.mergeAsSource?.targetId
      ?await this.prisma.participant.findUnique({where:{id:original.mergeAsSource.targetId},select})
      :original;
    if(!resolved)throw new NotFoundException('Профиль USD ID не найден');
    const {mergeAsSource:_alias,...participant}=resolved;
    // The centrally signed map covers only active registrants. If the
    // registration was cancelled locally, don't offer a new one by this ID.
    if(venueParticipantId&&!participant.registrations?.length)
      throw new NotFoundException('Нет действующей регистрации на активном этапе');
    return { ...participant, registrations: (participant.registrations ?? []).map(row=>{
      const shared=row.stageInspection;
      return redactArchivedRegistration({...row,stageInspection:shared&&shared.stageId===row.stageId&&shared.participantId===participant.id?{status:shared.status}:null});
    }) };
  }

  async findByRegistration(registrationId: string, scope?:unknown) {
    requireRussianSportScope(scope);
    await this.assertActiveVenue(this.prisma);
    const registration = await this.prisma.registration.findUnique({
      where: { id: registrationId,AND:[this.registrationScope()] },
      include: { inspection: { include: inspectionInclude }, stageInspection: { include: participantStageInspectionInclude } },
    });
    if (!registration) throw new NotFoundException('Регистрация не найдена');
    if (registration.inspection) return this.scopedVehicleInspection(registration.inspection);
    if (registration.stageInspection) {
      if(registration.stageInspection.stageId!==registration.stageId||registration.stageInspection.participantId!==registration.participantId)throw new NotFoundException('Инспекция не найдена');
      return this.scopedSharedInspection(registration.stageInspection);
    }
    throw new NotFoundException('Инспекция автомобиля на этом этапе не найдена');
  }

  private isBassRaceClass(className: string, directionName = ''): boolean {
    const normalize = (value: string) => value.trim().toLocaleUpperCase('ru-RU').replace(/\s/g, '').replace(/[_-]/g, '');
    return normalize(className).includes('BASSRACE') || normalize(directionName).includes('BASSRACE');
  }

  private async pendingRegistrationRows(stageId: string) {
    await this.assertScopedStage(stageId);
    return this.prisma.registration.findMany({
      where: { stageId, status: 'ACTIVE',AND:[this.registrationScope()] },
      include: { stageInspection: true, inspection: true, classes: { include: { class: { include: { direction: true } }, inspection: true, results: { select: { id: true } } } } },
      orderBy: { participantNumber: 'asc' },
    });
  }

  private async processPending(stageId: string, status: InspectionStatus, actor: Actor, notes?: string) {
    const registrations = await this.pendingRegistrationRows(stageId);
    let processed = 0;
    for (const registration of registrations as any[]) {
      // Registration is unique per car and stage: inspect each vehicle independently.
      if (registration.inspection || registration.stageInspection) continue;
      await this.create({ registrationId: registration.id, status, notes }, actor);
      processed += 1;
    }
    return processed;
  }

  async failPending(stageId: string, notes: string | undefined, actor: Actor, scope?:unknown) {
    requireRussianSportScope(scope);
    const normalized = notes?.trim() || 'Не прошёл общую техническую проверку перед въездом';
    const processed = await this.processPending(stageId, 'FAILED', actor, normalized);
    return processed ? { success: true, processed, notes: normalized } : { success: true, processed: 0, message: 'Ожидающих проверку регистраций нет' };
  }

  async passPending(stageId: string, actor: Actor, scope?:unknown) {
    requireRussianSportScope(scope);
    const processed = await this.processPending(stageId, 'PASSED', actor);
    return processed ? { success: true, processed } : { success: true, processed: 0, message: 'Ожидающих проверку регистраций нет' };
  }


  async updateRegistrationClasses(registrationId: string, classIds: string[], actor: Actor, scope?:unknown) {
    requireRussianSportScope(scope);
    const requestedIds = [...new Set((classIds ?? []).filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim()))];
    if (!requestedIds.length) throw new BadRequestException('У регистрации должен остаться хотя бы один класс');
    if (requestedIds.length>MAX_REGISTRATION_CLASS_IDS)
      throw new BadRequestException('Превышен технический лимит классов в одной заявке');

    const feeReady=entryFeeCentralReady();
    return this.prisma.$transaction(async (tx) => {
      if(feeReady)await lockEntryFeeIdentityRead(tx);
      await this.assertActiveVenue(tx);
      // Initial lookup identifies the mutex only; mutable classification and
      // fee history are read again under stage -> country -> registration.
      const identity=await tx.registration.findUnique({
        where:{id:registrationId,AND:[this.registrationScope()]},
        select:{stageId:true,...(feeReady?{entryFeeParticipationCycles:{select:{id:true},take:1}}:{})},
      });
      if(!identity)throw new NotFoundException('Регистрация не найдена');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${identity.stageId}))`;
      if(feeReady)await lockCatalogAdmission(tx);
      const feeContext=feeReady&&identity.entryFeeParticipationCycles?.length?await lockFeeStageContext(tx,identity.stageId):undefined;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${registrationId}))`;
      if(feeContext)await tx.$queryRaw`SELECT id FROM "Registration" WHERE id=${registrationId} FOR UPDATE`;

      const registration = await tx.registration.findUnique({
        where: { id: registrationId,AND:[this.registrationScope()] },
        include: {
          stage: true,
          ...(process.env.USD_VENUE_LAN_MODE==='true'?{}:{entryFeeParticipationCycles:{select:{id:true},take:1}}),
          inspection: { select: { status: true } },
          numbers: { orderBy: [{ isPrimary: 'desc' }, { number: 'asc' }] },
          classes: { include: { class: { include: { direction: true } }, number: true, results: { select: { id: true } }, inspection: true } },
        },
      });
      if (!registration||registration.stageId!==identity.stageId) throw new NotFoundException('Регистрация не найдена');
      if (registration.status !== 'ACTIVE') throw new ConflictException('Нельзя менять классы неактивной регистрации');
      const priced=Boolean(registration.entryFeeParticipationCycles?.length);
      // A reopened priced registration appearing during a mutex wait without
      // a previously locked fee context requires a fresh retry, not a bypass.
      if(priced&&!feeContext)throw new ConflictException({code:'FEE_CLASS_EDIT_UNAVAILABLE',message:'Изменение оплачиваемых классов требует пересмотра стоимости участия.'});
      if(priced&&(registration.stage.status!=='PUBLISHED'||feeContext?.seasonStatus!=='ACTIVE'))throw new ConflictException({code:'FEE_STAGE_CLOSED',message:'Нельзя менять стоимость участия после закрытия этапа.'});
      if(priced&&(classIds.length!==requestedIds.length||classIds.some(id=>id!==id.trim())))throw new BadRequestException('Недопустимый выбор классов');
      if (registration.stage.isDeleted || registration.stage.status === 'CANCELLED') throw new ConflictException('Нельзя менять классы на отменённом этапе');

      const existing = registration.classes as any[];
      if(registration.numbers.some(row=>row.registrationId!==registration.id||row.stageId!==registration.stageId)||
        existing.some(row=>row.registrationId!==registration.id||row.number?.id!==row.numberId||row.number?.registrationId!==registration.id||row.number?.stageId!==registration.stageId))
        throw new ConflictException('Стартовые номера не принадлежат данной регистрации и этапу');
      const existingByClassId = new Map(existing.map((item) => [item.classId, item]));
      const requestedSet = new Set(requestedIds);
      const removed = existing.filter((item) => !requestedSet.has(item.classId));

      // Check result protection before validating the requested stage classes, so
      // a class with a recorded result always returns the explicit conflict.
      const resultClass = removed.find((item: any) => item.results?.length);
      if (resultClass) {
        throw new ConflictException('Нельзя убрать класс «' + resultClass.class.name + '»: по нему уже записан результат. Сначала исправьте результат.');
      }

      const stageClasses = await tx.stageClass.findMany({
        where: { stageId: registration.stageId,stage:this.stageScope(),classId: { in: requestedIds }, isActive: true, class: { isActive: true,...(feeReady?{direction:{isActive:true}}:{}) } },
        include: { class: { include: { direction: true } } },
      });
      if (stageClasses.length !== requestedIds.length) {
        throw new BadRequestException('Один или несколько выбранных классов недоступны на этом этапе');
      }
      let numbering:ReturnType<typeof planRegistrationClassNumbers>;
      try{numbering=planRegistrationClassNumbers(requestedIds,stageClasses)}
      catch(error){throw new BadRequestException(error instanceof Error?error.message:'Недопустимый выбор классов')}
      const nonBassDirections=numbering.regularClassIds.map(id=>
        stageClasses.find(item=>item.classId===id)!.class.directionId);
      if(new Set(nonBassDirections).size!==nonBassDirections.length)
        throw new BadRequestException('Нельзя выбрать несколько классов одного направления (кроме BassRace)');
      const added = stageClasses.filter((item: any) => !existingByClassId.has(item.classId));
      if (!registration.numbers.length) throw new ConflictException('У регистрации нет закреплённого номера участника');

      if(feeReady)for(const item of added){
        if(item.participantLimit==null)continue;
        const count=await tx.registrationClass.count({where:{classId:item.classId,registration:{stageId:registration.stageId,...this.registrationScope(),status:'ACTIVE'}}});
        if(count>=item.participantLimit)throw new ConflictException({code:'STAGE_CLASS_PARTICIPANT_LIMIT_REACHED',message:'Лимит участников в выбранном классе уже достигнут'});
      }
      const feeRevision=priced&&feeContext?await prepareFeeClassRevision(tx,feeContext,registration,existing.map(item=>item.classId),requestedIds,stageClasses.map(item=>item.classId),actor):undefined;
      if(feeRevision&&!feeRevision.changed)return {success:true,registrationId,added:[],removed:[],classes:stageClasses.map(item=>({id:item.classId,name:item.class.name,direction:item.class.direction?.name??null})),entryFee:await feeRevision.commit()};

      const numberRows = [...registration.numbers] as any[];
      const primaryNumber = numberRows.find((number: any) => number.isPrimary) ?? numberRows[0];

      // Prefer preserving the existing BassRace class on the primary sticker
      // if primary has room. Never renumber a recorded class silently.
      const oldPrimaryBass=existing.find((item:any)=>
        item.numberId===primaryNumber.id && isBassRaceStageClass(item.class.name,item.class.direction?.name??'')
        && requestedSet.has(item.classId));
      const primaryBassId=numbering.bassOnPrimaryId
        ?oldPrimaryBass?.classId??numbering.bassOnPrimaryId:null;
      const occupiedBassIds=new Set<string>();
      const preservedBassIds=new Set(numbering.bassRaceClassIds.flatMap(id=>{
        const row=existingByClassId.get(id);
        return row?.numberId&&row.numberId!==primaryNumber.id?[row.numberId]:[];
      }));
      let nextStageNumber=1;
      let occupiedStageNumbers:Set<number>|null=null;
      const allocateNewBassRaceNumber=async()=>{
        if(!occupiedStageNumbers){
          await tx.registrationNumber.deleteMany({
            where:{stageId:registration.stageId,registrationId:{not:registrationId},registration:{stageId:registration.stageId,AND:[this.registrationScope()]},
              isPrimary:false,classes:{none:{}}},
          });
          const rows=await tx.registrationNumber.findMany({
            where:{stageId:registration.stageId},select:{number:true},
          });
          occupiedStageNumbers=new Set(rows.map((row:any)=>Number(row.number)));
        }
        while(occupiedStageNumbers.has(nextStageNumber))nextStageNumber++;
        const newNumber=nextStageNumber++;
        occupiedStageNumbers.add(newNumber);
        const created=await tx.registrationNumber.create({
          data:{stageId:registration.stageId,registrationId,number:newNumber,isPrimary:false},
        });
        numberRows.push(created);
        return created;
      };
      const assignClass=async(classId:string,numberId:string)=>{
        const existingClass=existingByClassId.get(classId);
        if(existingClass){
          if(existingClass.numberId===numberId)return;
          if(existingClass.results?.length)
            throw new ConflictException('Нельзя перенести класс с записанным результатом на другой номер. Требуется проверка администратором.');
          await tx.registrationClass.update({where:{ id:existingClass.id,AND:[this.classScope()] },data:{numberId}});
        }else{
          await tx.registrationClass.create({data:{registrationId,classId,numberId}});
        }
      };
      for(const classId of numbering.regularClassIds)await assignClass(classId,primaryNumber.id);
      // Retained BassRace numbers are allocated before new entries so adding
      // a new class cannot steal a sticker from a previously judged class.
      const orderedBass=[...numbering.bassRaceClassIds.filter(id=>existingByClassId.has(id)),
        ...numbering.bassRaceClassIds.filter(id=>!existingByClassId.has(id))];
      for(const classId of orderedBass){
        const oldId=existingByClassId.get(classId)?.numberId;
        let chosenNumber:any;
        if(classId===primaryBassId)chosenNumber=primaryNumber;
        else{
          if(oldId && oldId!==primaryNumber.id && !occupiedBassIds.has(oldId))
            chosenNumber=numberRows.find((row:any)=>row.id===oldId);
          if(!chosenNumber)chosenNumber=numberRows
            .filter((row:any)=>!row.isPrimary&&!occupiedBassIds.has(row.id)&&!preservedBassIds.has(row.id))
            .sort((a:any,b:any)=>Number(a.number)-Number(b.number))[0];
          if(!chosenNumber)chosenNumber=await allocateNewBassRaceNumber();
        }
        occupiedBassIds.add(chosenNumber.id);
        await assignClass(classId,chosenNumber.id);
      }

      if (removed.length) {
        await tx.registrationClass.deleteMany({ where: { id: { in: removed.map((item: any) => item.id) },AND:[this.classScope()] } });
      }

      // Keep only the primary participant number and numbers still attached to
      // a class. Removed BassRace classes must not leave ghost numbers on the
      // inspection card or block allocation for another car.
      await tx.registrationNumber.deleteMany({
        where: { registrationId,stageId:registration.stageId,registration:this.registrationScope(),stage:this.stageScope(),isPrimary: false, classes: { none: {} } },
      });

      const entryFee=feeRevision?await feeRevision.commit():undefined;
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'REGISTRATION_CLASSES_CHANGED',
          entity: 'Registration',
          entityId: registrationId,
          ipAddress: actor.ipAddress ?? null,
          metadata: {
            stageId: registration.stageId,
            participantId: registration.participantId,
            before: existing.map((item: any) => ({ classId: item.classId, className: item.class.name, number: item.number?.number })),
            after: stageClasses.map((item: any) => ({ classId: item.classId, className: item.class.name })),
            added: added.map((item: any) => ({ classId: item.classId, className: item.class.name })),
            removed: removed.map((item: any) => ({ classId: item.classId, className: item.class.name })),
            inspectionStatus: registration.inspection?.status ?? null,
            ...(entryFee?{entryFee}:{}),
          },
        },
      });

      return {
        success: true,
        registrationId,
        ...(entryFee?{entryFee}:{}),
        added: added.map((item: any) => item.class.name),
        removed: removed.map((item: any) => item.class.name),
        classes: stageClasses.map((item: any) => ({ id: item.classId, name: item.class.name, direction: item.class.direction?.name ?? null })),
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async findByRegistrationClass(registrationClassId: string, scope?:unknown) {
    requireRussianSportScope(scope);
    await this.assertActiveVenue(this.prisma);
    const inspection = await this.prisma.registrationClassInspection.findUnique({
      where: { registrationClassId,AND:[this.classInspectionScope()] },
      include: classInspectionInclude,
    });
    if (!inspection) throw new NotFoundException('Проверка класса не найдена');
    this.assertClassLink(inspection.registrationClass);
    return inspection;
  }

  // The preliminary lookup only identifies the lock namespace. All decisions
  // (ownership, admission, results and prior inspection state) use a fresh
  // transactional read. Keep Serializable for cross-table admission checks.
  private async lockClassInspection(
    tx: Prisma.TransactionClient,
    identity: { registrationId: string; registration: { stageId: string } },
  ) {
    await lockInspectionMutation(tx,identity.registration.stageId,[identity.registrationId]);
  }

  private assertClassLockIdentity(
    current: { registrationId: string; registration: { stageId: string } },
    identity: { registrationId: string; registration: { stageId: string } },
  ) {
    if (current.registrationId !== identity.registrationId || current.registration.stageId !== identity.registration.stageId) {
      throw new ConflictException('Регистрация класса изменилась. Повторите проверку.');
    }
  }

  async createClassInspection(
    data: { registrationClassId: string; status: InspectionStatus; notes?: string },
    actor: Actor,
    scope?:unknown,) {
    requireRussianSportScope(scope);
    await this.assertActiveVenue(this.prisma);
    this.validateNotes(data.status, data.notes);
    const identity = await this.prisma.registrationClass.findUnique({
      where: { id: data.registrationClassId,AND:[this.classScope()] },
      select: { registrationId: true, registration: { select: { stageId: true } } },
    });
    if (!identity) throw new NotFoundException('Класс регистрации не найден');
    const saved = await this.prisma.$transaction(async (tx) => {
      await this.assertActiveVenue(tx);
      await this.lockClassInspection(tx, identity);
      const readClass=(db:Prisma.TransactionClient)=>db.registrationClass.findUnique({
        where: { id: data.registrationClassId,AND:[this.classScope()] },
        include: {
          inspection: true,
          class: { include: { direction: true } },
          results: { select: { id: true } },
          registration: { include: { stage: true } },
          number:{select:{id:true,registrationId:true,stageId:true}},
        },
      });
      const registrationClass=await readClass(tx);
      if (!registrationClass) throw new NotFoundException('Класс регистрации не найден');
      this.assertClassLockIdentity(registrationClass, identity);
      this.assertClassLink(registrationClass);
      await lockInspectionClassTarget(tx,registrationClass.id,registrationClass.registrationId,registrationClass.registration.stageId,true);
      await this.assertFreshMutation(registrationClass,readClass);
      if (!this.isBassRaceClass(registrationClass.class.name, registrationClass.class.direction?.name ?? '')) {
        throw new BadRequestException('Отдельная инспекция по классу используется для выступлений BassRace');
      }
      if (registrationClass.registration.status !== 'ACTIVE') throw new ConflictException('Нельзя проверить неактивную регистрацию');
      if (registrationClass.registration.stage.isDeleted || registrationClass.registration.stage.status === 'CANCELLED') {
        throw new ConflictException('Нельзя проверить регистрацию отменённого этапа');
      }
      await this.assertVenuePassAllowed(tx,registrationClass.registration.participantId,
        registrationClass.registration.stage,data.status);
      if (registrationClass.inspection) throw new ConflictException('Для этого выступления BassRace проверка уже существует');
      if (data.status === 'FAILED' && registrationClass.results.length > 0) {
        throw new ConflictException('Нельзя отказать в допуске: по этому классу уже есть результат');
      }
      const created = await tx.registrationClassInspection.create({
        data: {
          registrationClassId: data.registrationClassId,
          status: data.status,
          notes: this.normalizeNotes(data.notes),
          checkedByUserId: actor.userId,
          createdByUserId: actor.userId,
        },
        include: classInspectionInclude,
      });
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'BASSRACE_CLASS_INSPECTION_CREATED',
          entity: 'RegistrationClassInspection',
          entityId: created.id,
          ipAddress: actor.ipAddress ?? null,
          metadata: { registrationClassId: data.registrationClassId, status: created.status, notes: created.notes },
        },
      });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable,timeout:12000,maxWait:3000 }).catch(inspectionTransactionConflict);
    if (typeof this.emailNotifications?.inspectionChanged === 'function') await Promise.resolve(this.emailNotifications.inspectionChanged(saved.registrationClass.registration.id, saved.id, saved.status, saved.notes, saved.registrationClass.class.name, saved.updatedAt)).catch(() => undefined);
    return saved;
  }

  async updateClassInspection(
    id: string,
    data: { status?: InspectionStatus; notes?: string | null },
    actor: Actor,
    scope?:unknown,) {
    requireRussianSportScope(scope);
    await this.assertActiveVenue(this.prisma);
    const target = await this.prisma.registrationClassInspection.findUnique({
      where: { id,AND:[this.classInspectionScope()] },
      select: { registrationClass: { select: { registrationId: true, registration: { select: { stageId: true } } } } },
    });
    if (!target) throw new NotFoundException('Проверка класса не найдена');
    const { saved, previousStatus } = await this.prisma.$transaction(async (tx) => {
      await this.assertActiveVenue(tx);
      await this.lockClassInspection(tx, target.registrationClass);
      const readClassInspection=(db:Prisma.TransactionClient)=>db.registrationClassInspection.findUnique({
        where: { id,AND:[this.classInspectionScope()] },
        include: { registrationClass: { include: { registration: { select: {id:true,stageId: true } },number:{select:{id:true,registrationId:true,stageId:true}}, results: { select: { id: true } } } } },
      });
      const current=await readClassInspection(tx);
      if (!current) throw new NotFoundException('Проверка класса не найдена');
      this.assertClassLockIdentity(current.registrationClass, target.registrationClass);
      this.assertClassLink(current.registrationClass);
      if(current.registrationClass.id!==current.registrationClassId)throw inspectionConflict();
      await lockInspectionClassTarget(tx,current.registrationClassId,current.registrationClass.registrationId,current.registrationClass.registration.stageId,true);
      await lockClassInspectionRow(tx,current.id,current.registrationClassId,true);
      await this.assertFreshMutation(current,readClassInspection);
      this.assertCanEdit(current.createdByUserId ?? current.checkedByUserId, actor);
      const nextStatus = data.status ?? current.status;
      const nextNotes = data.notes === undefined ? current.notes : data.notes;
      this.validateNotes(nextStatus, nextNotes);
      if (nextStatus === 'FAILED' && current.registrationClass.results.length > 0) {
        throw new ConflictException('Нельзя перевести инспекцию в FAILED: по классу уже есть результат');
      }
      if(nextStatus==='PASSED'&&process.env.USD_VENUE_LAN_MODE==='true'){
        const reg=await tx.registration.findUnique({
          where:{ id:current.registrationClass.registrationId,AND:[this.registrationScope()] },
          select:{participantId:true,stage:{select:{id:true,seasonId:true}}},
        });
        if(!reg)throw new NotFoundException('Регистрация не найдена');
        await this.assertVenuePassAllowed(tx,reg.participantId,reg.stage,nextStatus);
      }
      const updated = await tx.registrationClassInspection.update({
        where: { id,AND:[this.classInspectionScope()] },
        data: {
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.notes !== undefined ? { notes: this.normalizeNotes(data.notes ?? undefined) } : {}),
          checkedByUserId: actor.userId,
        },
        include: classInspectionInclude,
      });
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'BASSRACE_CLASS_INSPECTION_UPDATED',
          entity: 'RegistrationClassInspection',
          entityId: id,
          ipAddress: actor.ipAddress ?? null,
          metadata: { registrationClassId: current.registrationClassId ?? null, before: { status: current.status, notes: current.notes }, after: { status: updated.status, notes: updated.notes } },
        },
      });
      return { saved: updated, previousStatus: current.status };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable,timeout:12000,maxWait:3000 }).catch(inspectionTransactionConflict);
    if (previousStatus !== saved.status) {
      await this.emailNotifications?.inspectionChanged(saved.registrationClass.registration.id, saved.id, saved.status, saved.notes, saved.registrationClass.class.name, saved.updatedAt).catch(() => undefined);
    }
    return saved;
  }

  async removeClassInspection(id: string, actor: Actor, scope?:unknown) {
    requireRussianSportScope(scope);
    await this.assertActiveVenue(this.prisma);
    const target = await this.prisma.registrationClassInspection.findUnique({
      where: { id,AND:[this.classInspectionScope()] },
      select: { registrationClass: { select: { registrationId: true, registration: { select: { stageId: true } } } } },
    });
    if (!target) throw new NotFoundException('Проверка класса не найдена');
    await this.prisma.$transaction(async (tx) => {
      await this.assertActiveVenue(tx);
      await this.lockClassInspection(tx, target.registrationClass);
      const readClassInspection=(db:Prisma.TransactionClient)=>db.registrationClassInspection.findUnique({
        where: { id,AND:[this.classInspectionScope()] },
        include: { registrationClass: { include: { registration: { select: {id:true,stageId: true } },number:{select:{id:true,registrationId:true,stageId:true}}, results: { select: { id: true } } } } },
      });
      const current=await readClassInspection(tx);
      if (!current) throw new NotFoundException('Проверка класса не найдена');
      this.assertClassLockIdentity(current.registrationClass, target.registrationClass);
      this.assertClassLink(current.registrationClass);
      if(current.registrationClass.id!==current.registrationClassId)throw inspectionConflict();
      await lockInspectionClassTarget(tx,current.registrationClassId,current.registrationClass.registrationId,current.registrationClass.registration.stageId,true);
      await lockClassInspectionRow(tx,current.id,current.registrationClassId,true);
      await this.assertFreshMutation(current,readClassInspection);
      if (current.registrationClass.results.length > 0) throw new ConflictException('Нельзя удалить инспекцию: по классу уже есть результат');
      await tx.registrationClassInspection.delete({ where: { id,AND:[this.classInspectionScope()] } });
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'BASSRACE_CLASS_INSPECTION_DELETED',
          entity: 'RegistrationClassInspection',
          entityId: id,
          ipAddress: actor.ipAddress ?? null,
          metadata: { registrationClassId: current.registrationClassId, status: current.status, notes: current.notes },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable,timeout:12000,maxWait:3000 }).catch(inspectionTransactionConflict);
    return { success: true, id };
  }

  /**
   * Freeze team identity at the first successful vehicle inspection.
   * Even a missing/unenrolled team is frozen explicitly; subsequent changes
   * cannot transfer yesterday's published performance to a new team.
   */
  private async captureTeamAtFirstPass(
    tx: Prisma.TransactionClient,
    registration: { id: string; stageId: string; participantId: string },
  ) {
    const current = await tx.registration.findUnique({
      where: { id: registration.id,AND:[this.registrationScope()] },
      select: {
        teamAffiliationCapturedAt: true,
        stage: { select: { resultsPublishedAt: true } },
      },
    });
    // No post-publication retroactive attribution: even a late inspection
    // correction must not invent a team for an already published stage.
    if (!current || current.teamAffiliationCapturedAt || current.stage.resultsPublishedAt) return;
    // Unpublishing results clears resultsPublishedAt. The audit trail still
    // records an earlier publication, so never use a temporary unpublish
    // window to fabricate historical team membership.
    const previouslyPublished = await tx.auditLog.findFirst({
      where: {
        entity: 'Stage',
        entityId: registration.stageId,
        action: 'STAGE_RESULTS_PUBLISHED',
      },
      select: { id: true },
    });
    if (previouslyPublished) return;
    // Multiple vehicles of one participant must retain ONE event affiliation.
    // Reuse the earliest frozen registration, even if the participant later
    // joins, leaves or renames a team between vehicle inspections.
    const prior = await tx.registration.findFirst({
      where: {
        stageId: registration.stageId,
        AND:[this.registrationScope()],
        participantId: registration.participantId,
        id: { not: registration.id },
        teamAffiliationCapturedAt: { not: null },
      },
      orderBy: [{ teamAffiliationCapturedAt: 'asc' }, { id: 'asc' }],
      select: {
        teamIdAtInspection: true,
        teamNameAtInspection: true,
        teamAffiliationCapturedAt: true,
      },
    });
    const membership = prior ? null : await tx.teamMembership.findUnique({
      where: { participantId: registration.participantId },
      select: {
        status: true,
        team: { select: { id: true, name: true, isActive: true } },
      },
    });
    const team = membership?.status === 'APPROVED' && membership.team.isActive
      ? membership.team : null;
    await tx.registration.updateMany({
      where: { id: registration.id, teamAffiliationCapturedAt: null,AND:[this.registrationScope()] },
      data: {
        teamIdAtInspection: prior ? prior.teamIdAtInspection : (team?.id ?? null),
        teamNameAtInspection: prior ? prior.teamNameAtInspection : (team?.name ?? null),
        teamAffiliationCapturedAt: prior?.teamAffiliationCapturedAt ?? new Date(),
      },
    });
  }

  async create(
    data: { registrationId: string; status: InspectionStatus; notes?: string },
    actor: Actor,
    scope?:unknown,) {
    requireRussianSportScope(scope);
    this.validateNotes(data.status, data.notes);
    const saved = await this.prisma.$transaction(async (tx) => {
      await this.assertActiveVenue(tx);
      const lockIdentity=await this.lockVehicleMutation(tx,data.registrationId);
      const readRegistration=(db:Prisma.TransactionClient)=>db.registration.findUnique({
        where: { id: data.registrationId,AND:[this.registrationScope()] },
        include: {
          stage: true,
          inspection: true,
          stageInspection: true,
          results: { select: { id: true } },
          classes: { select: { results: { select: { id: true } } } },
        },
      });
      const registration=await readRegistration(tx);
      if(registration&&registration.stageId!==lockIdentity.stageId)throw inspectionConflict();
      await this.assertFreshMutation(registration,readRegistration);
      if (!registration) throw new NotFoundException('Регистрация не найдена');
      if (registration.status !== 'ACTIVE') throw new ConflictException('Нельзя проверить неактивную регистрацию');
      if (registration.stage.isDeleted || registration.stage.status === 'CANCELLED') throw new ConflictException('Нельзя проверить регистрацию отменённого этапа');
      await this.assertVenuePassAllowed(tx,registration.participantId,registration.stage,data.status);
      if (registration.inspection) throw new ConflictException('Для этого автомобиля на этапе инспекция уже существует');
      if (registration.stageInspection) throw new ConflictException('Старая общая инспекция ещё не перенесена на автомобиль. Обновите миграции и повторите попытку.');
      if (data.status === 'FAILED' && (registration.results.length || registration.classes.some((item: any) => item.results.length))) {
        throw new ConflictException('Нельзя отказать в допуске: по этому автомобилю уже есть результат');
      }
      const created = await tx.inspection.create({
        data: {
          registrationId: registration.id,
          status: data.status,
          notes: this.normalizeNotes(data.notes),
          checkedByUserId: actor.userId,
          createdByUserId: actor.userId,
        },
        include: inspectionInclude,
      });
      if (data.status === 'PASSED') await this.captureTeamAtFirstPass(tx, registration);
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'VEHICLE_INSPECTION_CREATED',
          entity: 'Inspection',
          entityId: created.id,
          ipAddress: actor.ipAddress ?? null,
          metadata: { registrationId: registration.id, carId: registration.carId, stageId: registration.stageId, status: created.status, notes: created.notes },
        },
      });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable,timeout:12000,maxWait:3000 }).catch(inspectionTransactionConflict);
    if (typeof this.emailNotifications?.inspectionChanged === 'function') await Promise.resolve(this.emailNotifications.inspectionChanged(saved.registrationId, saved.id, saved.status, saved.notes, null, saved.updatedAt)).catch(() => undefined);
    return this.scopedVehicleInspection(saved);
  }


  /**
   * Explicit, single-operation import of a previously saved offline decision.
   * This endpoint does NOT trust a device's cached permissions or snapshot:
   * registration status, stage, inspection and result constraints are re-read
   * inside the central PostgreSQL transaction.
   *
   * The committed audit row is the durable idempotency receipt. An advisory
   * transaction lock on the UUID serializes retries across API processes,
   * without a new schema or a potentially unsafe production migration.
   */
  async syncOfflineInspection(
    data: {
      operationId: string; stageId: string; registrationId: string;
      actorId: string; createdAt: string; baseInspectionId?: string | null;
      status: InspectionStatus; notes?: string;
    },
    actor: Actor,
    scope?:unknown,) {
    requireRussianSportScope(scope);
    if (data.actorId !== actor.userId) {
      throw new ForbiddenException('Операции другого судьи нельзя отправить из текущей учётной записи');
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.operationId)) {
      throw new BadRequestException('Недопустимый идентификатор офлайн-операции');
    }
    const recordedAt = Date.parse(data.createdAt);
    if (!Number.isFinite(recordedAt) || recordedAt > Date.now() + 5 * 60_000 ||
        recordedAt < Date.now() - 72 * 60 * 60_000) {
      throw new ConflictException('Автономный пакет устарел или время устройства неверно; нужна ручная сверка');
    }
    if (data.baseInspectionId) {
      throw new ConflictException('Изменение уже существующей инспекции из офлайн-пакета запрещено');
    }
    this.validateNotes(data.status, data.notes);
    const notes = data.status === 'FAILED' ? (data.notes ?? '').trim() : '';
    if (notes.length > 2000) throw new BadRequestException('Комментарий превышает 2000 символов');
    const payloadHash = createHash('sha256').update(JSON.stringify([
      data.operationId, data.stageId, data.registrationId, data.actorId,
      data.createdAt, data.status, notes, data.baseInspectionId ?? null,
    ])).digest('hex');

    const result = await this.prisma.$transaction(async (tx) => {
      await this.assertActiveVenue(tx,data.stageId);
      await setInspectionLockTimeout(tx);
      // Serialize concurrent retries for one immutable operation ID.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${data.operationId}))`;
      const lockIdentity=await this.lockVehicleMutation(tx,data.registrationId,data.stageId);
      const readRegistration=(db:Prisma.TransactionClient)=>db.registration.findUnique({
        where: { id: data.registrationId,AND:[this.registrationScope()] },
        include: {
          stage: true, inspection: true, stageInspection: true,
          results: { select: { id: true } },
          classes: { select: { results: { select: { id: true } } } },
        },
      });
      const registration=await readRegistration(tx);
      if(registration&&registration.stageId!==lockIdentity.stageId)throw inspectionConflict();
      await this.assertFreshMutation(registration,readRegistration);
      if (!registration || registration.stageId !== data.stageId) {
        throw new ConflictException('Регистрация не принадлежит этапу из автономного пакета');
      }
      const previous = await tx.auditLog.findFirst({
        where: {
          action: 'OFFLINE_INSPECTION_SYNCED',
          entity: 'OfflineInspectionOperation',
          entityId: data.operationId,
        },
        select: { userId: true, metadata: true },
      });
      if (previous) {
        const metadata = previous.metadata as Record<string, unknown> | null;
        if (previous.userId !== actor.userId || metadata?.payloadHash !== payloadHash ||
            typeof metadata?.inspectionId !== 'string') {
          throw new ConflictException('Этот идентификатор операции уже использован для других данных');
        }
        return {
          success: true, operationId: data.operationId, registrationId: data.registrationId,
          inspectionId: metadata.inspectionId, repeated: true,
        };
      }

      if (registration.status !== 'ACTIVE' || registration.stage.isDeleted ||
          registration.stage.status === 'CANCELLED' || registration.stage.resultsPublishedAt) {
        throw new ConflictException('Регистрация или этап уже закрыты для переноса инспекции');
      }
      if (registration.inspection || registration.stageInspection) {
        throw new ConflictException('На сервере уже существует инспекция; нужна ручная сверка');
      }
      if (data.status === 'FAILED' && (
        registration.results.length ||
        registration.classes.some((item: { results: { id: string }[] }) => item.results.length)
      )) {
        throw new ConflictException('Для отказа уже есть результат; решение требует проверки администратора');
      }
      await this.assertVenuePassAllowed(tx,registration.participantId,registration.stage,data.status);
      const created = await tx.inspection.create({
        data: {
          registrationId: registration.id, status: data.status,
          notes: notes || null, checkedByUserId: actor.userId,
          createdByUserId: actor.userId,
        },
        include: inspectionInclude,
      });
      if (data.status === 'PASSED') await this.captureTeamAtFirstPass(tx, registration);
      await tx.auditLog.create({
        data: {
          userId: actor.userId, action: 'VEHICLE_INSPECTION_CREATED',
          entity: 'Inspection', entityId: created.id, ipAddress: actor.ipAddress ?? null,
          metadata: {
            registrationId: registration.id, carId: registration.carId,
            stageId: registration.stageId, status: data.status,
            notes: notes || null, source: 'OFFLINE_SYNC',
          },
        },
      });
      await tx.auditLog.create({
        data: {
          userId: actor.userId, action: 'OFFLINE_INSPECTION_SYNCED',
          entity: 'OfflineInspectionOperation', entityId: data.operationId,
          ipAddress: actor.ipAddress ?? null,
          metadata: {
            payloadHash, inspectionId: created.id,
            registrationId: registration.id, stageId: registration.stageId,
            deviceRecordedAt: data.createdAt,
          },
        },
      });
      return {
        success: true, operationId: data.operationId, registrationId: data.registrationId,
        inspectionId: created.id, repeated: false,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable,timeout:12000,maxWait:3000 }).catch(inspectionTransactionConflict);
    if (!result.repeated && typeof this.emailNotifications?.inspectionChanged === 'function') {
      await Promise.resolve(this.emailNotifications.inspectionChanged(
        data.registrationId, result.inspectionId, data.status, notes || null, null, new Date(),
      )).catch(() => undefined);
    }
    return result;
  }

  async update(
    id: string,
    data: { status?: InspectionStatus; notes?: string | null },
    actor: Actor,
    scope?:unknown,) {
    requireRussianSportScope(scope);
    await this.assertActiveVenue(this.prisma);
    const vehicleInspection = await this.prisma.inspection.findUnique({
      where: { id,AND:[this.vehicleInspectionScope()] },
      include: { registration: { include: { results: { select: { id: true } }, classes: { select: { results: { select: { id: true } } } } } } },
    });
    if (vehicleInspection) {
      this.assertCanEdit(vehicleInspection.createdByUserId ?? vehicleInspection.checkedByUserId, actor);
      const nextStatus = data.status ?? vehicleInspection.status;
      const nextNotes = data.notes === undefined ? vehicleInspection.notes : data.notes;
      this.validateNotes(nextStatus, nextNotes);
      if (nextStatus === 'FAILED' && (vehicleInspection.registration.results.length || vehicleInspection.registration.classes.some((item: any) => item.results.length))) {
        throw new ConflictException('Нельзя отказать в допуске: по этому автомобилю уже есть результат');
      }
      const expectedRegistrationId=vehicleInspection.registrationId;
      const expectedStageId=vehicleInspection.registration.stageId;
      const saved = await this.prisma.$transaction(async (tx) => {
      await this.assertActiveVenue(tx);
        const lockIdentity=await this.lockVehicleMutation(tx,expectedRegistrationId,expectedStageId);
        // Read the result guard inside SERIALIZABLE isolation as well: a
        // measurement committed after the outer lookup must prevent revocation.
        const readInspection=(db:Prisma.TransactionClient)=>db.inspection.findUnique({
          where: { id,AND:[this.vehicleInspectionScope()] },
          include: { registration: { include: { results: { select: { id: true } }, classes: { select: { results: { select: { id: true } } } } } } },
        });
        const vehicleInspection=await readInspection(tx);
        if (!vehicleInspection) throw new NotFoundException('Инспекция не найдена');
        if(vehicleInspection.registrationId!==lockIdentity.id||vehicleInspection.registration.stageId!==lockIdentity.stageId)throw inspectionConflict();
        const locked=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Inspection" WHERE id=${id} AND "registrationId"=${lockIdentity.id} FOR UPDATE`;
        if(locked.length!==1||locked[0].id!==id)throw inspectionConflict();
        await this.assertFreshMutation(vehicleInspection,readInspection);
        this.assertCanEdit(vehicleInspection.createdByUserId ?? vehicleInspection.checkedByUserId, actor);
        const nextStatus = data.status ?? vehicleInspection.status;
        this.validateNotes(nextStatus, data.notes === undefined ? vehicleInspection.notes : data.notes);
        if (nextStatus === 'FAILED' && (vehicleInspection.registration.results.length || vehicleInspection.registration.classes.some((item: any) => item.results.length))) {
          throw new ConflictException('Нельзя отказать в допуске: по этому автомобилю уже есть результат');
        }
        if(nextStatus==='PASSED'&&process.env.USD_VENUE_LAN_MODE==='true'){
          const stage=await tx.stage.findUnique({
            where:{ id:vehicleInspection.registration.stageId,AND:[this.stageScope()] },select:{id:true,seasonId:true},
          });
          if(!stage)throw new NotFoundException('Этап не найден');
          await this.assertVenuePassAllowed(tx,vehicleInspection.registration.participantId,stage,nextStatus);
        }
        const updated = await tx.inspection.update({
          where: { id,AND:[this.vehicleInspectionScope()] },
          data: {
            ...(data.status !== undefined ? { status: data.status } : {}),
            ...(data.notes !== undefined ? { notes: this.normalizeNotes(data.notes ?? undefined) } : {}),
            checkedByUserId: actor.userId,
          },
          include: inspectionInclude,
        });
        if (vehicleInspection.status !== 'PASSED' && updated.status === 'PASSED')
          await this.captureTeamAtFirstPass(tx, vehicleInspection.registration);
        await tx.auditLog.create({
          data: {
            userId: actor.userId,
            action: 'VEHICLE_INSPECTION_UPDATED',
            entity: 'Inspection',
            entityId: id,
            ipAddress: actor.ipAddress ?? null,
            metadata: { registrationId: vehicleInspection.registrationId ?? null, participantId: vehicleInspection.registration.participantId ?? null, carId: vehicleInspection.registration.carId ?? null, stageId: vehicleInspection.registration.stageId ?? null, before: { status: vehicleInspection.status, notes: vehicleInspection.notes }, after: { status: updated.status, notes: updated.notes } },
          },
        });
        return updated;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable,timeout:12000,maxWait:3000 }).catch(inspectionTransactionConflict);
    if (vehicleInspection.status !== saved.status) {
      await this.emailNotifications?.inspectionChanged(saved.registrationId, saved.id, saved.status, saved.notes, null, saved.updatedAt).catch(() => undefined);
    }
    return this.scopedVehicleInspection(saved);
    }

    // Backward compatibility for historical participant-stage inspection IDs.
    const current = await this.prisma.participantStageInspection.findUnique({
      where: { id,AND:[this.sharedInspectionScope()] },
      include: {
        registrations: {
          select: {
            id:true,stageId:true,participantId:true,
            results: { select: { id: true } },
            classes: { select: { results: { select: { id: true } } } },
          },
        },
      },
    });
    if (!current) throw new NotFoundException('Инспекция не найдена');
    this.assertSharedInspectionLinks(current);
    this.assertCanEdit(current.createdByUserId ?? current.checkedByUserId, actor);
    const nextStatus = data.status ?? current.status;
    const nextNotes = data.notes === undefined ? current.notes : data.notes;
    this.validateNotes(nextStatus, nextNotes);
    if (nextStatus === 'FAILED' && current.registrations.some((item: any) => item.results.length || item.classes.some((cls: any) => cls.results.length))) {
      throw new ConflictException('Нельзя отказать в допуске: у участника уже есть результат на этом этапе');
    }
    const expectedShared=current;
    return this.prisma.$transaction(async (tx) => {
      await this.assertActiveVenue(tx);
      await this.lockSharedMutation(tx,expectedShared);
      const readShared=(db:Prisma.TransactionClient)=>db.participantStageInspection.findUnique({
        where: { id,AND:[this.sharedInspectionScope()] },
        include: { registrations: { select: { id:true,stageId:true,participantId:true,results: { select: { id: true } }, classes: { select: { results: { select: { id: true } } } } } } },
      });
      const current=await readShared(tx);
      if (!current) throw new NotFoundException('Инспекция не найдена');
      this.assertSharedInspectionLinks(current);
      assertSameInspectionEvidence(expectedShared,current);
      await this.assertFreshMutation(current,readShared);
      this.assertCanEdit(current.createdByUserId ?? current.checkedByUserId, actor);
      const nextStatus = data.status ?? current.status;
      this.validateNotes(nextStatus, data.notes === undefined ? current.notes : data.notes);
      if (nextStatus === 'FAILED' && current.registrations.some((item: any) => item.results.length || item.classes.some((cls: any) => cls.results.length))) {
        throw new ConflictException('Нельзя отказать в допуске: у участника уже есть результат на этом этапе');
      }
      if(nextStatus==='PASSED'&&process.env.USD_VENUE_LAN_MODE==='true'){
        const stage=await tx.stage.findUnique({where:{id:current.stageId,AND:[this.stageScope()]},select:{id:true,seasonId:true}});
        if(!stage)throw new NotFoundException('Этап не найден');
        await this.assertVenuePassAllowed(tx,current.participantId,stage,nextStatus);
      }
      const updated = await tx.participantStageInspection.update({
        where: { id,AND:[this.sharedInspectionScope()] },
        data: { ...(data.status !== undefined ? { status: data.status } : {}), ...(data.notes !== undefined ? { notes: this.normalizeNotes(data.notes ?? undefined) } : {}), checkedByUserId: actor.userId },
        include: participantStageInspectionInclude,
      });
      await tx.auditLog.create({
        data: { userId: actor.userId, action: 'PARTICIPANT_STAGE_INSPECTION_UPDATED', entity: 'ParticipantStageInspection', entityId: id, ipAddress: actor.ipAddress ?? null, metadata: { participantId: current.participantId ?? null, stageId: current.stageId ?? null, before: { status: current.status, notes: current.notes }, after: { status: updated.status, notes: updated.notes } } },
      });
      return this.scopedSharedInspection(updated);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable,timeout:12000,maxWait:3000 }).catch(inspectionTransactionConflict);
  }

  async remove(id: string, actor: Actor, scope?:unknown) {
    requireRussianSportScope(scope);
    await this.assertActiveVenue(this.prisma);
    
    const vehicleInspection = await this.prisma.inspection.findUnique({
      where: { id,AND:[this.vehicleInspectionScope()] },
      include: {
        registration: {
          include: {
            results: { select: { id: true } },
            classes: { select: { results: { select: { id: true } } } },
          },
        },
      },
    });
    if (vehicleInspection) {
      if (vehicleInspection.registration.results.length || vehicleInspection.registration.classes.some((item: any) => item.results.length)) {
        throw new ConflictException('Нельзя удалить инспекцию: по этому автомобилю уже есть результат');
      }
      const expectedRegistrationId=vehicleInspection.registrationId;
      const expectedStageId=vehicleInspection.registration.stageId;
      await this.prisma.$transaction(async (tx) => {
      await this.assertActiveVenue(tx);
        const lockIdentity=await this.lockVehicleMutation(tx,expectedRegistrationId,expectedStageId);
        const readInspection=(db:Prisma.TransactionClient)=>db.inspection.findUnique({
          where: { id,AND:[this.vehicleInspectionScope()] },
          include: { registration: { include: { results: { select: { id: true } }, classes: { select: { results: { select: { id: true } } } } } } },
        });
        const vehicleInspection=await readInspection(tx);
        if (!vehicleInspection) throw new NotFoundException('Инспекция не найдена');
        if(vehicleInspection.registrationId!==lockIdentity.id||vehicleInspection.registration.stageId!==lockIdentity.stageId)throw inspectionConflict();
        const locked=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Inspection" WHERE id=${id} AND "registrationId"=${lockIdentity.id} FOR UPDATE`;
        if(locked.length!==1||locked[0].id!==id)throw inspectionConflict();
        await this.assertFreshMutation(vehicleInspection,readInspection);
        if (vehicleInspection.registration.results.length || vehicleInspection.registration.classes.some((item: any) => item.results.length)) {
          throw new ConflictException('Нельзя удалить инспекцию: по этому автомобилю уже есть результат');
        }
        await tx.inspection.delete({ where: { id,AND:[this.vehicleInspectionScope()] } });
        await tx.auditLog.create({
          data: { userId: actor.userId, action: 'VEHICLE_INSPECTION_DELETED', entity: 'Inspection', entityId: id, ipAddress: actor.ipAddress ?? null, metadata: { registrationId: vehicleInspection.registrationId, status: vehicleInspection.status, notes: vehicleInspection.notes } },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable,timeout:12000,maxWait:3000 }).catch(inspectionTransactionConflict);
      return { success: true, id };
    }

    const current = await this.prisma.participantStageInspection.findUnique({
      where: { id,AND:[this.sharedInspectionScope()] },
      include: {
        registrations: {
          select: {
            id:true,stageId:true,participantId:true,
            results: { select: { id: true } },
            classes: { select: { results: { select: { id: true } } } },
          },
        },
      },
    });
    if (!current) throw new NotFoundException('Инспекция не найдена');
    this.assertSharedInspectionLinks(current);
    if (current.registrations.some((item: any) => item.results.length || item.classes.some((cls: any) => cls.results.length))) {
      throw new ConflictException('Нельзя удалить инспекцию: у участника уже есть результат на этом этапе');
    }
    const expectedShared=current;
    return this.prisma.$transaction(async (tx) => {
      await this.assertActiveVenue(tx);
      await this.lockSharedMutation(tx,expectedShared);
      const readShared=(db:Prisma.TransactionClient)=>db.participantStageInspection.findUnique({
        where: { id,AND:[this.sharedInspectionScope()] },
        include: { registrations: { select: { id:true,stageId:true,participantId:true,results: { select: { id: true } }, classes: { select: { results: { select: { id: true } } } } } } },
      });
      const current=await readShared(tx);
      if (!current) throw new NotFoundException('Инспекция не найдена');
      this.assertSharedInspectionLinks(current);
      assertSameInspectionEvidence(expectedShared,current);
      await this.assertFreshMutation(current,readShared);
      if (current.registrations.some((item: any) => item.results.length || item.classes.some((cls: any) => cls.results.length))) {
        throw new ConflictException('Нельзя удалить инспекцию: у участника уже есть результат на этом этапе');
      }
      await tx.participantStageInspection.delete({ where: { id,AND:[this.sharedInspectionScope()] } });
      await tx.auditLog.create({
        data: { userId: actor.userId, action: 'PARTICIPANT_STAGE_INSPECTION_DELETED', entity: 'ParticipantStageInspection', entityId: id, ipAddress: actor.ipAddress ?? null, metadata: { participantId: current.participantId, stageId: current.stageId, status: current.status, notes: current.notes } },
      });
      return { success: true, id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable,timeout:12000,maxWait:3000 }).catch(inspectionTransactionConflict);
  }

  private assertCanEdit(ownerId: string | null, actor: Actor) {
    if (actor.role === 'ADMIN') return;
    if (!actor.customRoleId || ownerId !== actor.userId) {
      throw new ForbiddenException('Пользователь может изменять только собственные проверки');
    }
  }

  private validateNotes(status: InspectionStatus, notes?: string | null) {
    if (status === 'FAILED' && !notes?.trim()) {
      throw new BadRequestException('При непрохождении проверки необходимо указать комментарий');
    }
  }

  private normalizeNotes(notes?: string) {
    const normalized = notes?.trim();
    return normalized ? normalized : null;
  }
}
