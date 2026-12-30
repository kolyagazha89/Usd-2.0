import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {assertFreshFeeIdentityMergeAllowed,lockEntryFeeIdentityWrite,hasFeeIdentityHistory,FEE_IDENTITY_MERGE_MESSAGE} from '../entry-fees/entry-fee-identity-lock';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { carMergeConflicts, mergeFingerprint, carMergePhotoPlan, isEmptyImportedConfiguration } from './car-merge-policy';

type Tx=Prisma.TransactionClient;
const ENTITY='CarMergeRequest';
const REQUESTED='CAR_MERGE_REQUESTED';
const APPROVED='CAR_MERGE_APPROVED';
const REJECTED='CAR_MERGE_REJECTED';
const KNOWN_FKS=new Set(['Registration','CarConfiguration','GarageJournalEntry','GarageCarFollow','GarageProjectStep','GarageCalculation']);
type Pair={sourceId:string;targetId:string|null;requestId:string|null};
type RequestInfo={id:string;sourceId:string;targetId:string;sourceLabel:string;targetLabel:string;participantId:string;createdAt:Date;status:'PENDING'|'APPROVED'|'REJECTED'};
function object(value:unknown):Record<string,unknown>{
  return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
}
function id(value:unknown):string{
  if(typeof value!=='string'||!value.trim()||value.length>128||value!==value.trim())throw new BadRequestException('Некорректный идентификатор');
  return value;
}
function pair(value:unknown,requireTarget=false):Pair{
  const b=object(value);
  const sourceId=id(b.sourceId);
  const targetId=b.targetId===null||b.targetId===undefined||b.targetId===''?null:id(b.targetId);
  if(requireTarget&&!targetId)throw new BadRequestException('Выберите автомобиль, который останется');
  if(sourceId===targetId)throw new BadRequestException('Выберите два разных автомобиля');
  return {sourceId,targetId,requestId:b.requestId==null?null:id(b.requestId)};
}
const label=(car:{brand:string;model:string})=>[car.brand,car.model].filter(value=>value&&value.trim().toLowerCase()!=='не указано').join(' ')||'Автомобиль из исторического импорта';
const order={id:'asc' as const};

@Injectable()
export class CarMergeService {
  constructor(private readonly db:PrismaService){}
  private async actor(userId:string,admin:boolean){
    if(process.env.USD_VENUE_LAN_MODE==='true')throw new ForbiddenException('Объединение доступно только на центральном сервере');
    const actor=await this.db.user.findUnique({where:{id:userId},select:{id:true,role:true,isActive:true,participantId:true}});
    if(!actor?.isActive||(admin?actor.role!=='ADMIN':!actor.participantId))throw new ForbiddenException('Недостаточно прав');
    return actor;
  }
  private transaction<T>(callback:(tx:Tx)=>Promise<T>){
    return this.db.$transaction(callback,{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:20000}).catch((error:unknown)=>{
      if(isPrismaWriteConflict(error)||(error instanceof Prisma.PrismaClientKnownRequestError&&['P2002','P2003','P2025'].includes(error.code)))
        throw new ConflictException('Данные изменились или возник конфликт. Обновите проверку; изменения отменены.');
      throw error;
    });
  }
  private async lockCars(tx:Tx,sourceId:string,targetId:string|null){
    const ids=[sourceId,...(targetId?[targetId]:[])].sort();
    await tx.$queryRaw`SELECT id FROM "Car" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
    const cars=await tx.car.findMany({where:{id:{in:ids}},orderBy:order});
    const source=cars.find(c=>c.id===sourceId);
    const target=targetId?cars.find(c=>c.id===targetId):null;
    if(!source||(targetId&&!target))throw new NotFoundException('Один из автомобилей не найден');
    return {source,target:target??null,ids};
  }
  private async requests(tx:Tx|PrismaService,userId?:string):Promise<RequestInfo[]>{
    const rows=await tx.auditLog.findMany({where:{entity:ENTITY,action:REQUESTED,...(userId?{userId}:{})},orderBy:[{createdAt:'desc'},{id:'desc'}]});
    if(!rows.length)return [];
    const decisions=await tx.auditLog.findMany({where:{entity:ENTITY,action:{in:[APPROVED,REJECTED]},entityId:{in:rows.map(r=>r.id)}},orderBy:[{createdAt:'desc'},{id:'desc'}]});
    const decisionMap=new Map<string,string>();
    for(const d of decisions)if(d.entityId&&!decisionMap.has(d.entityId))decisionMap.set(d.entityId,d.action);
    return rows.flatMap<RequestInfo>(row=>{
      const m=object(row.metadata);
      if(!row.entityId||typeof m.targetId!=='string'||typeof m.participantId!=='string'||typeof m.sourceLabel!=='string'||typeof m.targetLabel!=='string')return [];
      const decision=decisionMap.get(row.id);
      return [{id:row.id,sourceId:row.entityId,targetId:m.targetId,participantId:m.participantId,
        sourceLabel:m.sourceLabel,targetLabel:m.targetLabel,createdAt:row.createdAt,
        status:decision===APPROVED?'APPROVED':decision===REJECTED?'REJECTED':'PENDING'}];
    });
  }
  async list(userId:string,admin=false){
    await this.actor(userId,admin);
    const rows=await this.requests(this.db,admin?undefined:userId);
    if(!admin)return rows;
    const pending=rows.filter(r=>r.status==='PENDING');
    const participants=await this.db.participant.findMany({where:{id:{in:[...new Set(pending.map(r=>r.participantId))]}},select:{id:true,firstName:true,lastName:true,middleName:true,team:true}});
    const byId=new Map(participants.map(p=>[p.id,p]));
    return pending.map(r=>({...r,participant:byId.get(r.participantId)??null}));
  }
  async submit(userId:string,value:unknown){
    const actor=await this.actor(userId,false);
    const {sourceId,targetId}=pair(value,true);
    return this.transaction(async tx=>{
      const {source,target,ids}=await this.lockCars(tx,sourceId,targetId);
      if(!target||source.participantId!==actor.participantId||target.participantId!==actor.participantId)
        throw new ForbiddenException('Можно объединять только собственные автомобили');
      if(!target.isActive)throw new BadRequestException('Выберите активный целевой автомобиль');
      const pending=(await this.requests(tx)).filter(r=>r.status==='PENDING'&&(ids.includes(r.sourceId)||ids.includes(r.targetId)));
      const existing=pending.find(r=>r.sourceId===sourceId&&r.targetId===targetId&&r.participantId===actor.participantId);
      if(existing)return {requestId:existing.id,status:existing.status};
      if(pending.length)throw new ConflictException('По одной из машин уже есть заявка на проверке');
      const row=await tx.auditLog.create({data:{userId,entity:ENTITY,action:REQUESTED,entityId:sourceId,metadata:{
        targetId:target.id,participantId:source.participantId,sourceLabel:label(source),targetLabel:label(target),
      }}});
      await tx.adminNotification.create({data:{
        eventKey:'car-merge-request:'+row.id,kind:'CAR_MERGE_REQUEST',sourceId:row.id,
        title:'Запрос на объединение автомобилей',body:'Участник просит перенести историю одной машины в другую. Проверьте обе карточки.',
        path:'/admin/car-merges',
      }});
      return {requestId:row.id,status:'PENDING'};
    });
  }
  private async lockRequest(tx:Tx,requestId:string){
    await tx.$queryRaw`SELECT id FROM "AuditLog" WHERE id=${requestId} FOR UPDATE`;
    const row=(await this.requests(tx)).find(r=>r.id===requestId);
    if(!row)throw new NotFoundException('Заявка не найдена');
    if(row.status!=='PENDING')throw new ConflictException('Заявка уже обработана');
    return row;
  }
  private async decide(tx:Tx,userId:string,requestId:string,action:string){
    await tx.auditLog.create({data:{userId,entity:ENTITY,entityId:requestId,action}});
    await tx.adminNotification.updateMany({where:{eventKey:'car-merge-request:'+requestId},data:{completedAt:new Date(),completedByUserId:userId}});
  }
  async reject(userId:string,requestId:string){
    await this.actor(userId,true);
    return this.transaction(async tx=>{
      await this.lockRequest(tx,id(requestId));
      await this.decide(tx,userId,requestId,REJECTED);
      return {success:true};
    });
  }

  private async plan(tx:Tx,p:Pair){
    // The pending venue grant cutoff, displayed expiry and any subsequent
    // revoke timestamp must refer to exact instants, not the DB session zone.
    // This transaction-local setting also keeps the preview fingerprint stable.
    await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
    const {source,target,ids}=await this.lockCars(tx,p.sourceId,p.targetId);
    const related={carId:{in:ids}};
    const [registrations,configs,records,journal,steps,calculations,follows,media,foreignKeys,requests]=await Promise.all([
      tx.registration.findMany({where:related,orderBy:order,select:{id:true,carId:true,stageId:true,participantId:true,status:true,stage:{select:{status:true}},inspection:{select:{id:true}},_count:{select:{numbers:true,classes:true,results:true}}}}),
      tx.carConfiguration.findMany({where:related,orderBy:order,select:{id:true,carId:true,name:true,isActive:true,updatedAt:true,_count:{select:{versions:true}},
        versions:{orderBy:order,select:{id:true,vibrationIsolation:true,additionalDescription:true,_count:{select:{amplifiers:true,audioComponents:true,batteries:true,generators:true,headUnits:true,historicalConfirmations:true}}}}}}),
      tx.record.findMany({where:related,orderBy:order,select:{id:true,carId:true,participantId:true,stageId:true,updatedAt:true}}),
      tx.garageJournalEntry.findMany({where:related,orderBy:order,select:{id:true,carId:true,ownerParticipantId:true,requestKey:true,status:true,updatedAt:true}}),
      tx.garageProjectStep.findMany({where:related,orderBy:order,select:{id:true,carId:true,ownerParticipantId:true,requestKey:true,updatedAt:true}}),
      tx.garageCalculation.findMany({where:related,orderBy:order,select:{id:true,carId:true,ownerParticipantId:true,ownerUserId:true,requestKey:true}}),
      tx.garageCarFollow.findMany({where:related,orderBy:[{userId:'asc'},{carId:'asc'}]}),
      tx.mediaUpload.findMany({where:{targetType:'CAR_PHOTO',targetId:{in:ids}},orderBy:order,select:{id:true,targetId:true,completedAt:true,expiresAt:true}}),
      tx.$queryRaw<{name:string}[]>`SELECT DISTINCT c.relname AS name FROM pg_constraint fk JOIN pg_class c ON c.oid=fk.conrelid WHERE fk.contype='f' AND fk.confrelid='"Car"'::regclass ORDER BY c.relname`,
      this.requests(tx),
    ]);
    const from=<T extends {carId:string|null}>(rows:T[])=>rows.filter(r=>r.carId===source.id);
    const to=<T extends {carId:string|null}>(rows:T[])=>rows.filter(r=>r.carId===target?.id);
    const sourceRegs=from(registrations),targetRegs=to(registrations);
    const sourceMedia=media.filter(m=>m.targetId===source.id),targetMedia=media.filter(m=>m.targetId===target?.id);
    const photoPlan=target?carMergePhotoPlan(source,target,targetMedia.filter(m=>m.completedAt).length):null;
    const stages=[...new Set([...registrations.map(r=>r.stageId),...records.flatMap(r=>r.stageId?[r.stageId]:[])])].sort();
    // A grant can first be paired by a return that started just before expiration.
    // Keep a conservative grace interval; paired devices and unresolved reviews
    // are never dismissed just because the grant expired.
    const expiryCutoff=new Date(Date.now()-60*60*1000);
    const [pendingVenue,pendingReviews]=stages.length?await Promise.all([
      tx.venueSyncAuthorization.findMany({where:{stageId:{in:stages},revokedAt:null,acceptedAt:null,
        OR:[{expiresAt:{gt:expiryCutoff}},{venueFingerprint:{not:null}},{venuePublicKeyPem:{not:null}},{lastJournalHash:{not:null}}]},
        orderBy:order,select:{id:true,stageId:true,expiresAt:true,venueFingerprint:true,venuePublicKeyPem:true,lastJournalHash:true,stage:{select:{name:true,date:true,status:true}}}}),
      tx.venueReturnReview.findMany({where:{stageId:{in:stages},status:{not:'APPLIED'}},orderBy:order,
        select:{id:true,stageId:true,status:true,version:true,authorization:{select:{stage:{select:{name:true,date:true}}}}}}),
    ]):[[],[]];
    const dateLabel=(date:Date)=>date.toLocaleDateString('ru-RU',{timeZone:'UTC'});
    const stageLabel=(stage:{name:string;date:Date})=>stage.name+' ('+dateLabel(stage.date)+')';
    const closableVenueGrants=pendingVenue.filter(g=>g.stage.status==='COMPLETED'&&!g.venueFingerprint&&!g.venuePublicKeyPem&&!g.lastJournalHash&&!pendingReviews.some(r=>r.stageId===g.stageId))
      .map(g=>({id:g.id,stageId:g.stageId,stageLabel:stageLabel(g.stage),expiresAt:g.expiresAt.toISOString()}));
    const venueDetails=[...new Set([
      ...pendingVenue.map(g=>stageLabel(g.stage)+': '+(g.venueFingerprint||g.venuePublicKeyPem||g.lastJournalHash?'устройство связано, возврат ещё не подтверждён':'действующий офлайн-пакет или недавно истёкший допуск; возврат ещё возможен или выполняется')),
      ...pendingReviews.map(r=>stageLabel(r.authorization.stage)+': возврат '+(r.status==='APPROVED'?'согласован, но не перенесён':r.status==='DEFERRED'?'отложен':'ожидает решения')+' — раздел «Офлайн-сервер»'),
    ])];
    const collisions=<T extends {carId:string|null;requestKey:string}>(rows:T[],owner:(r:T)=>string)=>{
      const keys=new Set(to(rows).map(r=>JSON.stringify([owner(r),r.requestKey])));
      return from(rows).filter(r=>keys.has(JSON.stringify([owner(r),r.requestKey]))).length;
    };
    const pending=requests.filter(r=>r.status==='PENDING'&&(ids.includes(r.sourceId)||ids.includes(r.targetId)));
    if(p.requestId){
      const request=pending.find(r=>r.id===p.requestId);
      if(!request||request.sourceId!==source.id||request.targetId!==target?.id||request.participantId!==source.participantId)
        throw new ConflictException('Заявка изменена или уже обработана');
    }
    const archivedConfigIds=target?from(configs).filter(c=>c.isActive&&isEmptyImportedConfiguration(c)).map(c=>c.id):[];
    const counts={
      archivedEmptyImports:archivedConfigIds.length,
      registrations:sourceRegs.length,results:sourceRegs.reduce((n,r)=>n+r._count.results,0),
      classes:sourceRegs.reduce((n,r)=>n+r._count.classes,0),numbers:sourceRegs.reduce((n,r)=>n+r._count.numbers,0),
      inspections:sourceRegs.filter(r=>r.inspection).length,
      configurations:from(configs).length-archivedConfigIds.length,configurationVersions:from(configs).reduce((n,r)=>n+r._count.versions,0),
      records:from(records).length,journal:from(journal).length,projectSteps:from(steps).length,calculations:from(calculations).length,
      followers:from(follows).length,media:sourceMedia.length,photo:source.photoUrl?1:0,
    };
    const conflicts=carMergeConflicts({
      source,target,sourceStageIds:sourceRegs.map(r=>r.stageId),targetStageIds:targetRegs.map(r=>r.stageId),
      openStages:registrations.filter(r=>['DRAFT','PUBLISHED'].includes(r.stage.status)).map(r=>r.stageId),
      pendingVenue:pendingVenue.length+pendingReviews.length,pendingVenueDetails:venueDetails,pendingUploads:media.filter(m=>!m.completedAt&&m.expiresAt>new Date()).length,
      sourceUploads:sourceMedia.filter(m=>m.completedAt).length,targetUploads:targetMedia.filter(m=>m.completedAt).length,
      sourcePrivateContent:(!source.isPublic||!source.isActive)&&(from(journal).length>0||(!photoPlan?.keepTarget&&(Boolean(source.photoUrl)||sourceMedia.length>0))),
      keyCollisions:collisions(journal,r=>r.ownerParticipantId)+collisions(steps,r=>r.ownerParticipantId)+collisions(calculations,r=>r.ownerUserId),
      foreignRecords:registrations.filter(r=>r.participantId!==source.participantId).length+records.filter(r=>r.participantId&&r.participantId!==source.participantId).length+
        [...journal,...steps,...calculations].filter(r=>r.ownerParticipantId!==source.participantId).length,
      unknownForeignKeys:foreignKeys.map(r=>r.name).filter(name=>!KNOWN_FKS.has(name)),
      otherPendingRequests:pending.filter(r=>r.id!==p.requestId).length,
      sourceDataCount:Object.values(counts).reduce((a,b)=>a+b,0),
    });
    if(await hasFeeIdentityHistory(tx,{carIds:ids}))conflicts.push(FEE_IDENTITY_MERGE_MESSAGE);
    const fingerprint=mergeFingerprint({p,source,target,registrations,configs,records,journal,steps,calculations,follows,media,foreignKeys,conflicts,venueGrants:pendingVenue.map(g=>({id:g.id,expiresAt:g.expiresAt,paired:Boolean(g.venueFingerprint||g.venuePublicKeyPem||g.lastJournalHash),stageStatus:g.stage.status})),closableVenueGrants,venueReviews:pendingReviews.map(r=>({id:r.id,status:r.status,version:r.version})),pending:pending.map(r=>r.id)});
    return {source,target,counts,conflicts,fingerprint,closableVenueGrants,photoPlan,archivedConfigIds,sourceFollows:from(follows),targetFollows:to(follows)};
  }
  private previewResponse(plan:Awaited<ReturnType<CarMergeService['plan']>>){
    return {source:{id:plan.source.id,label:label(plan.source)},target:plan.target?{id:plan.target.id,label:label(plan.target)}:null,counts:plan.counts,conflicts:plan.conflicts,fingerprint:plan.fingerprint,closableVenueGrants:plan.closableVenueGrants};
  }
  async preview(userId:string,value:unknown){
    await this.actor(userId,true);
    const p=pair(value);
    return this.transaction(async tx=>this.previewResponse(await this.plan(tx,p)));
  }
  async closeUnusedVenueGrant(userId:string,value:unknown){
    await this.actor(userId,true);
    const p=pair(value,true),body=object(value),grantId=id(body.grantId);
    if(body.confirmation!=='ЗАКРЫТЬ'||body.noLocalDataConfirmed!==true||typeof body.fingerprint!=='string')
      throw new BadRequestException('Подтвердите отсутствие неотправленных данных на ноутбуке и закрытие офлайн-допуска');
    return this.transaction(async tx=>{
      const plan=await this.plan(tx,p);
      const grant=plan.closableVenueGrants.find(g=>g.id===grantId);
      if(!grant||plan.fingerprint!==body.fingerprint)throw new ConflictException('Допуск или связанные данные изменились. Повторите проверку.');
      // VenueAutoSyncService pins its key with a conditional UPDATE requiring
      // revokedAt=null. The two competing writes cannot both succeed.
      const closed=await tx.venueSyncAuthorization.updateMany({where:{id:grant.id,stageId:grant.stageId,revokedAt:null,acceptedAt:null,venueFingerprint:null,venuePublicKeyPem:null,lastJournalHash:null,stage:{status:'COMPLETED'},reviews:{none:{status:{not:'APPLIED'}}}},data:{revokedAt:new Date()}});
      if(closed.count!==1)throw new ConflictException('Начался офлайн-возврат или допуск изменился. Закрытие отменено.');
      await tx.auditLog.create({data:{userId,entity:'VenueSyncAuthorization',entityId:grant.id,action:'VENUE_UNUSED_GRANT_CLOSED',metadata:{stageId:grant.stageId,sourceId:p.sourceId,targetId:p.targetId,noLocalDataConfirmed:true}}});
      return this.previewResponse(await this.plan(tx,p));
    });
  }
  async commit(userId:string,value:unknown){
    await this.actor(userId,true);
    const p=pair(value),body=object(value);
    if(typeof body.fingerprint!=='string'||body.confirmation!==(p.targetId?'ПЕРЕНЕСТИ':'УДАЛИТЬ'))
      throw new BadRequestException('Требуется подтверждение проверенной операции');
    return this.transaction(async tx=>{
      await lockEntryFeeIdentityWrite(tx);
      const plan=await this.plan(tx,p);
      if(plan.conflicts.length)throw new ConflictException({message:'Операция заблокирована',conflicts:plan.conflicts});
      if(plan.fingerprint!==body.fingerprint)throw new ConflictException('Данные изменились. Выполните проверку повторно.');
      if(p.requestId)await this.lockRequest(tx,p.requestId);
      const {source,target,counts}=plan;
      await assertFreshFeeIdentityMergeAllowed(this.db,tx,{carIds:[source.id,...(target?[target.id]:[])]});
      const where={carId:source.id};
      const photoWhere={targetType:'CAR_PHOTO' as const,targetId:source.id};
      const exact=(actual:number,expected:number)=>{
        if(actual!==expected)throw new ConflictException('Связанные записи изменились. Перенос отменён.');
      };
      if(target){
        const data={carId:target.id};
        // Archived placeholders retain their original version IDs for historical registrations.
        exact((await tx.carConfiguration.updateMany({where:{...where,id:{in:plan.archivedConfigIds}},data:{...data,isActive:false}})).count,counts.archivedEmptyImports);
        exact((await tx.carConfiguration.updateMany({where:{...where,id:{notIn:plan.archivedConfigIds}},data})).count,counts.configurations);
        exact((await tx.registration.updateMany({where,data})).count,counts.registrations);
        exact((await tx.record.updateMany({where,data})).count,counts.records);
        exact((await tx.garageJournalEntry.updateMany({where,data})).count,counts.journal);
        exact((await tx.garageProjectStep.updateMany({where,data})).count,counts.projectSteps);
        exact((await tx.garageCalculation.updateMany({where,data})).count,counts.calculations);
        const existing=new Map(plan.targetFollows.map(f=>[f.userId,f]));
        const duplicate=plan.sourceFollows.filter(f=>existing.has(f.userId));
        for(const f of duplicate){
          const current=existing.get(f.userId)!;
          if(f.createdAt<current.createdAt)await tx.garageCarFollow.update({where:{userId_carId:{userId:f.userId,carId:target.id}},data:{createdAt:f.createdAt}});
        }
        exact((await tx.garageCarFollow.deleteMany({where:{...where,userId:{in:duplicate.map(f=>f.userId)}}})).count,duplicate.length);
        exact((await tx.garageCarFollow.updateMany({where,data})).count,counts.followers-duplicate.length);
        exact((await tx.mediaUpload.updateMany({where:photoWhere,data:{targetId:plan.photoPlan!.uploadTargetId}})).count,counts.media);
      }
      // Never rely on ON DELETE CASCADE to discard garage or sport data.
      const residual=await Promise.all([
        tx.registration.count({where}),tx.carConfiguration.count({where}),tx.record.count({where}),
        tx.garageJournalEntry.count({where}),tx.garageProjectStep.count({where}),tx.garageCalculation.count({where}),
        tx.garageCarFollow.count({where}),tx.mediaUpload.count({where:photoWhere}),
      ]);
      if(residual.some(Boolean))throw new ConflictException('После проверки остались связанные записи. Удаление отменено.');
      await tx.car.delete({where:{id:source.id}});
      if(target)await tx.car.update({where:{id:target.id},data:{
        legacyId:target.legacyId??source.legacyId,photoUrl:plan.photoPlan!.photoUrl,color:target.color??source.color,
      }});
      await tx.auditLog.create({data:{userId,entity:'Car',entityId:target?.id??source.id,
        action:target?'CAR_MERGED':'CAR_PERMANENTLY_DELETED',
        metadata:{sourceId:source.id,targetId:target?.id??null,requestId:p.requestId,counts,archivedConfigIds:plan.archivedConfigIds,
          archivedPhotoTargetId:plan.photoPlan?.keepTarget?plan.photoPlan.uploadTargetId:null,
          archivedSourcePhotoUrl:plan.photoPlan?.keepTarget?source.photoUrl:null},
      }});
      if(p.requestId)await this.decide(tx,userId,p.requestId,APPROVED);
      return {success:true,targetId:target?.id??null,counts};
    });
  }
}
