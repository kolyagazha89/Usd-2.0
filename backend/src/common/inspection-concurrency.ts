import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {isPrismaWriteConflict} from './prisma-write-conflict';

export const inspectionConflict=()=>new ConflictException({code:'INSPECTION_STATE_CHANGED',retryable:true,message:'Данные инспекции или результатов изменились. Обновите страницу и повторите операцию.'});
export function inspectionTransactionConflict(error:unknown):never {
 // Lock timeout is positively identified by SQLSTATE, never a generic
 // interactive-transaction error (which can carry ambiguous context).
 const raw=error as {code?:unknown;meta?:{code?:unknown;driverAdapterError?:{cause?:{originalCode?:unknown}}};cause?:{originalCode?:unknown}}|null;
 const lockTimeout=raw?.code==='55P03'||raw?.code==='P2010'&&(raw.meta?.code==='55P03'||raw.meta?.driverAdapterError?.cause?.originalCode==='55P03')||error instanceof Error&&error.name==='DriverAdapterError'&&raw?.cause?.originalCode==='55P03';
 if(isPrismaWriteConflict(error)||lockTimeout)throw inspectionConflict();
 throw error;
}
/** An advisory-lock acquisition can establish a Serializable snapshot before
 * it waits. Obtain bounded fresh READ COMMITTED evidence on another connection
 * while the outer transaction holds all authority mutexes and has not written.
 * This read must never acquire a row/advisory lock held by the outer transaction. */
export async function freshInspectionEvidence<T>(db:Pick<PrismaService,'$transaction'>,read:(tx:Prisma.TransactionClient)=>Promise<T>):Promise<T>{
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  await tx.$executeRaw`SET LOCAL statement_timeout = '3000ms'`;
  return read(tx);
 },{isolationLevel:'ReadCommitted',timeout:5000,maxWait:3000});}catch{throw inspectionConflict();}
}
/** Same ordering as BassRace import, then normal stage registration allocator.
 * No caller-derived region; the caller must establish the exact scoped stage
 * and registration identities first and recheck them inside the transaction. */
export async function setInspectionLockTimeout(tx:Prisma.TransactionClient){await tx.$executeRaw`SET LOCAL lock_timeout = '3000ms'`;}
export async function lockInspectionMutation(tx:Prisma.TransactionClient,stageId:string,registrationIds:readonly string[]){
 await setInspectionLockTimeout(tx);
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bassrace-import:'+stageId}))`;
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${stageId}))`;
 for(const registrationId of [...new Set(registrationIds)].sort()){
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${registrationId}))`;
  const rows=await tx.$queryRaw<{id:string}[]>`SELECT r.id FROM "Registration" r JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" se ON se.id=st."seasonId" WHERE r.id=${registrationId} AND st.id=${stageId} AND (se."seriesCode"='RU' OR se."seriesCode" IS NULL) FOR UPDATE OF r`;
  if(rows.length!==1||rows[0].id!==registrationId)throw inspectionConflict();
 }
}
/** Canonical state comparison excludes equipment/PII and ignores unordered
 * result/class arrays; any result is sufficient to block failure/removal. */
export function inspectionMutationEvidence(row:any):unknown{
 if(!row)return null;
 const resultPresent=(r:any)=>Boolean(r?.results?.length||r?.classes?.some((c:any)=>c.results?.length));
 const inspection=(i:any)=>i?[i.id??null,i.status??null,i.notes??null,i.createdByUserId??null,i.checkedByUserId??null]:null;
 const registration=(r:any)=>r?[r.id??null,r.stageId??null,r.participantId??null,r.status??null,r.carId??null,resultPresent(r),r.stage?[r.stage.id??null,r.stage.seasonId??null,r.stage.status,r.stage.isDeleted,r.stage.resultsPublishedAt??null]:null,inspection(r.inspection),inspection(r.stageInspection),r.participantStageInspectionId??null]:null;
 const classEvidence=(c:any)=>c?[c.id??null,c.registrationId??null,c.classId??null,c.numberId??null,c.number?[c.number.id,c.number.registrationId,c.number.stageId]:null,registration(c.registration),resultPresent(c),inspection(c.inspection),c.class?[c.class.id??null,c.class.name??null,c.class.isActive??null,c.class.direction?.name??null]:null]:null;
 if(row.registrationClass)return [inspection(row),row.registrationClassId,classEvidence(row.registrationClass)];
 if(row.numberId!==undefined&&row.registrationId!==undefined)return classEvidence(row);
 if(Array.isArray(row.registrations))return [inspection(row),row.stageId,row.participantId,row.registrations.map(registration).sort((a:any,b:any)=>String(a[0]).localeCompare(String(b[0])))];
 if(row.registration)return [inspection(row),row.registrationId,registration(row.registration)];
 return registration(row);
}
export function assertSameInspectionEvidence(first:unknown,second:unknown){
 if(JSON.stringify(inspectionMutationEvidence(first))!==JSON.stringify(inspectionMutationEvidence(second)))throw inspectionConflict();
}
/** Lock the exact governing inspection observed by result creation; a stale
 * Serializable snapshot after a waiting registration lock must not accept an
 * old PASSED row. Preserve legacy shared-over-vehicle precedence and prove
 * the shared participant/stage relation. PostgreSQL rejects a changed/deleted
 * locked row in Serializable rather than silently accepting old evidence. */
export async function lockPassedResultInspection(tx:Prisma.TransactionClient,registrationId:string,stageId:string,shared:boolean){
 const rows=shared?await tx.$queryRaw<{id:string;status:string}[]>`SELECT i.id,i.status::text AS status FROM "Registration" r JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" se ON se.id=st."seasonId" JOIN "ParticipantStageInspection" i ON i.id=r."participantStageInspectionId" AND i."stageId"=r."stageId" AND i."participantId"=r."participantId" WHERE r.id=${registrationId} AND st.id=${stageId} AND (se."seriesCode"='RU' OR se."seriesCode" IS NULL) FOR SHARE OF r,i`:await tx.$queryRaw<{id:string;status:string}[]>`SELECT i.id,i.status::text AS status FROM "Registration" r JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" se ON se.id=st."seasonId" JOIN "Inspection" i ON i."registrationId"=r.id WHERE r.id=${registrationId} AND st.id=${stageId} AND r."participantStageInspectionId" IS NULL AND (se."seriesCode"='RU' OR se."seriesCode" IS NULL) FOR SHARE OF r,i`;
 if(rows.length!==1||rows[0].status!=='PASSED')throw inspectionConflict();
}

/** Exact registration/class/number lineage, including same-stage RU proof.
 * Mutation locks the class/number rows; the initial result locks them only
 * after acquiring the record-pair mutex to preserve destructive lock order. */
export async function lockInspectionClassTarget(tx:Prisma.TransactionClient,classId:string,registrationId:string,stageId:string,write:boolean){
 const rows=write?await tx.$queryRaw<{id:string}[]>`SELECT rc.id FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" JOIN "RegistrationNumber" rn ON rn.id=rc."numberId" AND rn."registrationId"=r.id AND rn."stageId"=r."stageId" JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" se ON se.id=st."seasonId" WHERE rc.id=${classId} AND r.id=${registrationId} AND st.id=${stageId} AND (se."seriesCode"='RU' OR se."seriesCode" IS NULL) FOR UPDATE OF rc,rn`:await tx.$queryRaw<{id:string}[]>`SELECT rc.id FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" JOIN "RegistrationNumber" rn ON rn.id=rc."numberId" AND rn."registrationId"=r.id AND rn."stageId"=r."stageId" JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" se ON se.id=st."seasonId" WHERE rc.id=${classId} AND r.id=${registrationId} AND st.id=${stageId} AND (se."seriesCode"='RU' OR se."seriesCode" IS NULL) FOR SHARE OF rc,rn`;
 if(rows.length!==1||rows[0].id!==classId)throw inspectionConflict();
}
export async function lockClassInspectionRow(tx:Prisma.TransactionClient,id:string,classId:string,write:boolean){
 const rows=write?await tx.$queryRaw<{id:string;status:string}[]>`SELECT id,status::text AS status FROM "RegistrationClassInspection" WHERE id=${id} AND "registrationClassId"=${classId} FOR UPDATE`:await tx.$queryRaw<{id:string;status:string}[]>`SELECT id,status::text AS status FROM "RegistrationClassInspection" WHERE id=${id} AND "registrationClassId"=${classId} FOR SHARE`;
 if(rows.length!==1||rows[0].id!==id||(!write&&rows[0].status!=='PASSED'))throw inspectionConflict();
}
