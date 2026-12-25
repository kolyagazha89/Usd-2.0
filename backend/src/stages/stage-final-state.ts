import {createHash} from 'node:crypto';
import {ConflictException} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client';
import {readReleaseInfo} from '../release-info';
import {isBassRaceClass,protectedBassRaceClassIds} from '../common/bassrace-class';

const strictWriterFlag='USD_BASSRACE_FINAL_STRICT_PROGRAMME_WRITER';
// The previous binary and the next release must not inherit a switch that
// was granted to one rehearsed image. This verifies THIS process only; drain
// older API/import workers and rehearse rollback before authorising that SHA.
export function strictBassRaceProgrammeWriterEnabled(){
 if(process.env[strictWriterFlag]!=='true'||process.env.USD_VENUE_LAN_MODE==='true')return false;
 const pin=process.env.USD_BASSRACE_FINAL_STRICT_PROGRAMME_WRITER_SHA;
 return !!pin&&/^[a-f0-9]{40}$/.test(pin)&&readReleaseInfo().revision===pin;
}

/** All supported package issuers already take the season lock. Also fence
 * returns through their post-commit ranking rebuild/ack before examining
 * authority. acceptedAt is only a receipt; a live grant can replay/extend it.
 * Do not revoke anything automatically or freeze on another stage's grant. */
export async function assertProgrammeOfflineFloor(tx:Prisma.TransactionClient,stageId:string){
 const [lease]=await tx.$queryRaw<Array<{clear:boolean}>>`SELECT
  pg_try_advisory_xact_lock(hashtext('usd-venue-programme'),hashtext(${stageId})) AS clear`;
 if(!lease?.clear)throw new ConflictException('На площадке ещё переносится журнал этого этапа. Дождитесь окончания переноса.');
 const blocked=()=>new ConflictException('У этапа есть действующий офлайн-пакет или незавершённый возврат. Завершите сверку до утверждения программы BassRace.');
 if(await tx.venueReturnReview.findFirst({where:{stageId,status:{not:'APPLIED'}},select:{id:true}}))throw blocked();
 // Use exactly the expiry representation consumed by the existing Prisma
 // authority reader, including on legacy non-UTC databases. Comparing the
 // raw timestamptz to SQL now() can disagree with that reader by an hour.
 // Date millisecond precision errs only on the side of keeping a grant.
 const now=Date.now();let after:string|undefined;
 for(;;){
  const grants:Array<{id:string;expiresAt:Date}>=await tx.venueSyncAuthorization.findMany({
   where:{stageId,revokedAt:null,...(after?{id:{gt:after}}:{})},orderBy:{id:'asc'},take:128,select:{id:true,expiresAt:true},
  });
  if(grants.some(row=>!Number.isFinite(row.expiresAt.getTime())||row.expiresAt.getTime()>now))throw blocked();
  if(grants.length<128)break;after=grants[127].id;
 }
}

type FrozenProgrammeMetadata={
 publishedBassRaceClasses:Prisma.JsonValue|null;
 publishedBassRaceClassesV2:Prisma.JsonValue|null;
 protectedBassRaceClassIdsV2:Prisma.JsonValue|null;
 programPublishedAt:Date|null;
};
export function frozenBassRaceProgramme(metadata:FrozenProgrammeMetadata|null|undefined,publishedAt:Date){
 if(metadata?.programPublishedAt?.getTime()!==publishedAt.getTime())return null;
 return metadata.publishedBassRaceClassesV2??metadata.publishedBassRaceClasses??null;
}

/** Preserve a sticky V2 marker when an authorised operator invalidates a
 * programme. A rollback writer must still be unable to recreate a V1 array. */
export function resetBassRaceProgramme(metadata:Pick<FrozenProgrammeMetadata,'publishedBassRaceClassesV2'>|null|undefined){
 return {publishedBassRaceClasses:Prisma.DbNull,
  ...(metadata?.publishedBassRaceClassesV2!=null?{publishedBassRaceClassesV2:[]}:{}),
  programPublishedAt:null,
 };
}

export function strictBassRaceProgrammeSnapshot(classIds:string[],publishedAt:Date,metadata:FrozenProgrammeMetadata|null|undefined){
 return {publishedBassRaceClasses:Prisma.DbNull,publishedBassRaceClassesV2:classIds,
  protectedBassRaceClassIdsV2:[...new Set([...protectedBassRaceClassIds(metadata),...classIds])].sort(),programPublishedAt:publishedAt};
}

export type StageKind='OPENING'|'REGULAR'|'FINAL'|'WINTER_CUP';
type WithKind={metadata?:{kind:string}|null};
type StageContext={id:string;seasonId:string;status:string;isDeleted:boolean};
export const stageKindOf=(stage:WithKind):StageKind=>{
 const kind=stage.metadata?.kind;
 if(kind==='OPENING'||kind==='FINAL'||kind==='WINTER_CUP')return kind;
 return 'REGULAR';
};
export const stageKindSelection={select:{kind:true}} as const;
export function publicStageKind<T extends WithKind>(row:T){
 const {metadata,...stage}=row;
 return {...stage,stageKind:stageKindOf({metadata})};
}
export function lockStageSeason(tx:Prisma.TransactionClient,seasonId:string){
 return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-stage-number'),hashtext(${seasonId}))`;
}
const active=(row:{status:string;isDeleted:boolean})=>!row.isDeleted&&['PUBLISHED','COMPLETED'].includes(row.status);

/** Call under the season lock in the same transaction as the stage write.
 * A rollback image may cancel or restore a Stage without knowing the pointer.
 * Keep exactly one DB-enforced pointer and reclaim only an inactive/mismatched
 * pointer when an authorised replacement is saved. */
export async function syncStageFinal(tx:Prisma.TransactionClient,stage:StageContext,explicit?:StageKind){
 const metadata=await tx.stageMetadata.findUnique({where:{stageId:stage.id},select:{kind:true,publishedBassRaceClassesV2:true}});
 const previous=stageKindOf({metadata}),kind=explicit??previous;
 if(explicit&&((!metadata&&kind!=='REGULAR')||(metadata&&previous!==kind))){
  await tx.stageMetadata.upsert({where:{stageId:stage.id},create:{stageId:stage.id,kind},
   update:{kind,...resetBassRaceProgramme(metadata)}});
 }
 if(kind!=='FINAL'||!active(stage)){
  if(metadata||kind==='FINAL')await tx.seasonActiveFinal.deleteMany({where:{stageId:stage.id,seasonId:stage.seasonId}});
  return kind;
 }
 const current=await tx.seasonActiveFinal.findUnique({where:{seasonId:stage.seasonId},
  select:{stageId:true,stage:{select:{seasonId:true,status:true,isDeleted:true,metadata:stageKindSelection}}}});
 if(current?.stageId===stage.id)return kind;
 if(current){
  if(current.stage.seasonId===stage.seasonId&&stageKindOf(current.stage)==='FINAL'&&active(current.stage)){
   throw new ConflictException('В этом сезоне уже есть опубликованный или завершённый финал. Сначала измените тип или статус прежнего финала.');
  }
  await tx.seasonActiveFinal.delete({where:{seasonId:stage.seasonId}});
 }
 await tx.seasonActiveFinal.create({data:{seasonId:stage.seasonId,stageId:stage.id}});
 return kind;
}

// Only used by the private stage detail and the explicit confirmation command.
export const stageDetailRelations={
 season:true,
 metadata:{select:{kind:true,publishedBassRaceClasses:true,publishedBassRaceClassesV2:true,protectedBassRaceClassIdsV2:true,programPublishedAt:true}},
 activeSeasonFinal:{select:{seasonId:true}},
 stageClasses:{where:{isActive:true},orderBy:[{sortOrder:'asc'},{classId:'asc'}],
  include:{class:{include:{direction:true}}}},
} satisfies Prisma.StageInclude;

/** Require the declared programme to account for every recorded BassRace class.
 * Do not silently add an undeclared class or mutate the results to make it fit. */
export async function unexpectedBassRaceResultClasses(db:Pick<Prisma.TransactionClient,'class'>,stageId:string,programme:readonly string[],protectedIds:readonly string[]=[]){
 const rows=await db.class.findMany({
  where:{id:{notIn:[...programme]},OR:[{registrations:{some:{registration:{stageId,status:'ACTIVE'},results:{some:{}}}}},{stageClasses:{some:{stageId,isActive:true}}}]},
  orderBy:[{sortOrder:'asc'},{id:'asc'}],select:{id:true,name:true,code:true,direction:{select:{name:true}}},
 });
 return rows.filter(row=>isBassRaceClass(row)||protectedIds.includes(row.id)).map(({id,name})=>({id,name}));
}

export async function assertBassRaceProgrammeCoversResults(tx:Prisma.TransactionClient,stageId:string,programme:readonly string[],protectedIds:readonly string[]=[]){
 if((await unexpectedBassRaceResultClasses(tx,stageId,programme,protectedIds)).length){
  throw new ConflictException('В протоколе есть классы BassRace вне программы финала. Проверьте состав классов этапа и протокол перед утверждением.');
 }
}

export function declaredBassRaceProgramme(stage:Prisma.StageGetPayload<{include:typeof stageDetailRelations}>){
 return stage.stageClasses.filter(row=>isBassRaceClass(row.class));
}


export function pendingBassRaceProgramme(stage:Prisma.StageGetPayload<{include:typeof stageDetailRelations}>){
 const meta=stage.metadata;
 if(stage.status!=='COMPLETED'||!stage.resultsPublishedAt||meta?.kind!=='FINAL'||
    stage.activeSeasonFinal?.seasonId!==stage.seasonId)return;
 // An intentionally frozen empty programme is not a missing programme.
 if(frozenBassRaceProgramme(meta,stage.resultsPublishedAt)!=null)return;
 const rows=declaredBassRaceProgramme(stage);
 if(!rows.length)return;
 const classes=rows.map(row=>row.customName?.trim()||row.class.name);
 const classIds=rows.map(row=>row.classId);
 const revision=createHash('sha256').update(JSON.stringify([
  stage.id,stage.seasonId,stage.resultsPublishedAt,stage.updatedAt,classIds,classes,
 ])).digest('hex');
 return {classIds,classes,revision};
}
