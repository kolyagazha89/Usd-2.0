import {BadRequestException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import type {RegionalCalendarCredential} from './regional-staff-active-read';
import {inspectionStageLockHint} from './regional-judge-inspection-authority';
import {lockRegionalMeasurementStage,readLockedMeasurementTarget} from './regional-judge-vehicle-inspection';
import {requireMeasurementAuthority,exactMeasurementInput,measurementConflict,measurementUuid,measurementId,measurementHash,measurementFlags} from './regional-judge-measurement-authority';
import {requireMeasurementRelease} from './regional-judge-measurement-policy';
import {inspectionTransactionConflict} from '../common/inspection-concurrency';
import {isBassRaceClass} from '../common/bassrace-class';
type Db=Pick<PrismaService,'$transaction'>;type Tx=Prisma.TransactionClient;
type Input={operationId:string;registrationId:string;registrationClassId:string;value:string;confirmed:true};
const invalid=()=>new BadRequestException('Укажите подтверждённый замер с точностью до 0,001');
export function canonicalMeasurementValue(v:unknown){if(typeof v!=='string'||!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(v))return null;const [whole,fraction='']=v.split('.');return whole+'.'+fraction.padEnd(3,'0');}
export function readMeasurementInput(raw:unknown):Input{const x=exactMeasurementInput(raw,['operationId','registrationId','registrationClassId','value','confirmed']);const value=canonicalMeasurementValue(x.value);if(!measurementUuid(x.operationId)||!measurementId(x.registrationId)||!measurementId(x.registrationClassId)||value===null||x.confirmed!==true)throw invalid();return {operationId:x.operationId,registrationId:x.registrationId,registrationClassId:x.registrationClassId,value,confirmed:true};}
type Target=Awaited<ReturnType<typeof readLockedMeasurementTarget>>;
type Row=Omit<Target,'classCode'|'className'|'directionName'>&{operationId:string;authorityOperationId:string;authorityReceiptDigest:string;actorId:string;value:string;requestDigest:string;receiptDigest:string;createdAtText:string};
const receipt=(x:Omit<Row,'receiptDigest'>)=>measurementHash(['usd-private-measurement-candidate',1,x.operationId,x.authorityOperationId,x.authorityReceiptDigest,x.actorId,x.subjectUserId,x.participantId,x.registrationId,x.registrationClassId,x.classId,x.numberId,x.inspectionId,x.inspectionOperationId,x.stageId,x.countryCode,x.seriesCode,x.value,x.unit,x.requestDigest,x.createdAtText]);
function matchingTarget(r:Row,t:Target){return r.registrationId===t.registrationId&&r.registrationClassId===t.registrationClassId&&r.classId===t.classId&&r.numberId===t.numberId&&r.inspectionId===t.inspectionId&&r.inspectionOperationId===t.inspectionOperationId&&r.subjectUserId===t.subjectUserId&&r.participantId===t.participantId&&r.unit===t.unit&&r.stageId===t.stageId&&r.countryCode===t.countryCode&&r.seriesCode===t.seriesCode;}
async function existing(tx:Tx,operationId:string,classId:string){const rows=await tx.$queryRaw<Row[]>`SELECT *,value::text AS value,to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAtText" FROM "RegionalJudgeMeasurementCandidate" WHERE "operationId"=${operationId}::uuid OR "registrationClassId"=${classId} LIMIT 2`;if(rows.length>1||rows[0]&&receipt(rows[0])!==rows[0].receiptDigest)throw measurementConflict();return rows[0]??null;}
function project(r:Row,replayed:boolean){return {status:'PENDING_MEASUREMENT' as const,operationId:r.operationId,registrationId:r.registrationId,registrationClassId:r.registrationClassId,stageId:r.stageId,value:r.value,unit:r.unit,createdAt:r.createdAtText,receiptDigest:r.receiptDigest,replayed,...measurementFlags};}
export async function writeMeasurementCandidate(db:Db,req:RegionalCalendarCredential,raw:unknown){const input=readMeasurementInput(raw);requireMeasurementRelease();const hint=await inspectionStageLockHint(db,req);
 try{return await db.$transaction(async tx=>{
  const inspection=await lockRegionalMeasurementStage(tx,req,hint,input.operationId),grant=await requireMeasurementAuthority(tx,inspection);
  const target=await readLockedMeasurementTarget(tx,inspection,input.registrationId,input.registrationClassId);
  if(isBassRaceClass({name:target.className,code:target.classCode,direction:{name:target.directionName}}))throw measurementConflict();
  const requestDigest=privateMeasurementRequestDigest(inspection.actorId,grant.receiptDigest,input);
  const prior=await existing(tx,input.operationId,input.registrationClassId);
  if(prior){if(prior.operationId!==input.operationId||prior.actorId!==inspection.actorId||prior.requestDigest!==requestDigest||prior.authorityOperationId!==grant.operationId||prior.authorityReceiptDigest!==grant.receiptDigest||!matchingTarget(prior,target))throw measurementConflict();return project(prior,true);}
  const row:Omit<Row,'receiptDigest'>={...target,operationId:input.operationId,authorityOperationId:grant.operationId,authorityReceiptDigest:grant.receiptDigest,actorId:inspection.actorId,value:input.value,requestDigest,createdAtText:new Date().toISOString()};
  const receiptDigest=receipt(row);
  await tx.$executeRaw`INSERT INTO "RegionalJudgeMeasurementCandidate" ("operationId","authorityOperationId","authorityReceiptDigest","actorId","subjectUserId","participantId","registrationId","registrationClassId","classId","numberId","inspectionId","inspectionOperationId","stageId","countryCode","seriesCode",value,unit,"requestDigest","receiptDigest","createdAt") VALUES (${row.operationId}::uuid,${row.authorityOperationId}::uuid,${row.authorityReceiptDigest},${row.actorId},${row.subjectUserId},${row.participantId},${row.registrationId},${row.registrationClassId},${row.classId},${row.numberId},${row.inspectionId},${row.inspectionOperationId}::uuid,${row.stageId},${row.countryCode},${row.seriesCode},${row.value}::decimal,${row.unit}::"ResultUnit",${requestDigest},${receiptDigest},${row.createdAtText}::timestamptz)`;
  const saved=await existing(tx,input.operationId,input.registrationClassId);if(!saved||saved.receiptDigest!==receiptDigest)throw measurementConflict();
  await tx.auditLog.create({data:{userId:row.actorId,action:'REGIONAL_JUDGE_PRIVATE_MEASUREMENT_CAPTURED',entity:'RegionalJudgeMeasurementCandidate',entityId:row.operationId,metadata:{operationId:row.operationId,receiptDigest,...measurementFlags}}});return project(saved,false);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:12000});}catch(e){if(typeof e==='object'&&e!==null&&'code' in e&&['P2002','P2003'].includes(String(e.code)))throw measurementConflict();return inspectionTransactionConflict(e);}
}

/** Same in-transaction authority and bounded sticker/receipt proof as capture.
 * GETs take only locks; they never create or modify any domain row. */
import {judgeInspectionReadLimiter} from './regional-judge-inspection-read-limit';
import {readLockedMeasurementSticker} from './regional-judge-vehicle-inspection';
import {readExactSticker} from './regional-judge-vehicle-inspection';
async function readOperation<T>(db:Db,req:RegionalCalendarCredential,op:string|null,fn:(tx:Tx,inspection:Awaited<ReturnType<typeof lockRegionalMeasurementStage>>,grant:Awaited<ReturnType<typeof requireMeasurementAuthority>>)=>Promise<T>){
 requireMeasurementRelease();const hint=await inspectionStageLockHint(db,req);judgeInspectionReadLimiter.consume(hint.actorId);
 try{return await db.$transaction(async tx=>{const inspection=await lockRegionalMeasurementStage(tx,req,hint,op,true),grant=await requireMeasurementAuthority(tx,inspection);return fn(tx,inspection,grant);},{isolationLevel:'ReadCommitted',maxWait:3000,timeout:12000});}catch(e){return inspectionTransactionConflict(e);}
}
export function readMeasurementCapability(db:Db,req:RegionalCalendarCredential){return readOperation(db,req,null,async(_tx,_inspection,grant)=>({...measurementFlags,countryCode:grant.countryCode,seriesCode:grant.seriesCode,stageId:grant.stageId,role:'JUDGE' as const,measurementCaptureCapability:true as const,requiresExactTarget:true as const}));}
async function candidateForClass(tx:Tx,classId:string){const rows=await tx.$queryRaw<Row[]>`SELECT *,value::text AS value,to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAtText" FROM "RegionalJudgeMeasurementCandidate" WHERE "registrationClassId"=${classId} LIMIT 2`;if(rows.length>1||rows[0]&&receipt(rows[0])!==rows[0].receiptDigest)throw measurementConflict();return rows[0]??null;}
export function readMeasurementSticker(db:Db,req:RegionalCalendarCredential,raw:unknown){const number=readExactSticker(raw);return readOperation(db,req,null,async(tx,inspection,grant)=>{
 const target=await readLockedMeasurementSticker(tx,inspection,number),classes=[];
 for(const t of target.classes){
  if(!['DB','MPS'].includes(t.unit)||isBassRaceClass({name:t.className,code:t.classCode,direction:{name:t.directionName}}))continue;
  const prior=await candidateForClass(tx,t.registrationClassId),own=prior?.actorId===inspection.actorId&&prior.authorityOperationId===grant.operationId&&prior.authorityReceiptDigest===grant.receiptDigest&&matchingTarget(prior,t);
  const blocker=t.blocked?'REGIONAL_JUDGE_MEASUREMENT_CLASS_UNSUPPORTED':prior?'REGIONAL_JUDGE_MEASUREMENT_ALREADY_CAPTURED':null;
  classes.push({registrationClassId:t.registrationClassId,classId:t.classId,className:t.className,unit:t.unit,canCapture:blocker===null,blockedReason:blocker,measurement:own&&!t.blocked?project(prior!,true):null});
 }
 return {...measurementFlags,stageId:target.stageId,registrationId:target.registrationId,matchedNumber:number,classes,snapshotOnly:true as const};
 });}
export function readMeasurementOperationReceipt(db:Db,req:RegionalCalendarCredential,raw:unknown){if(!measurementUuid(raw))throw invalid();return readOperation(db,req,raw,async(tx,inspection,grant)=>{
 const rows=await tx.$queryRaw<Row[]>`SELECT *,value::text AS value,to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAtText" FROM "RegionalJudgeMeasurementCandidate" WHERE "operationId"=${raw}::uuid LIMIT 2`;
 if(rows.length>1)throw measurementConflict();const r=rows[0];
 if(!r||r.actorId!==inspection.actorId)return {status:'NOT_FOUND' as const,operationId:raw,...measurementFlags};
 if(receipt(r)!==r.receiptDigest||r.authorityOperationId!==grant.operationId||r.authorityReceiptDigest!==grant.receiptDigest)throw measurementConflict();
 const target=await readLockedMeasurementTarget(tx,inspection,r.registrationId,r.registrationClassId);
 if(!matchingTarget(r,target)||isBassRaceClass({name:target.className,code:target.classCode,direction:{name:target.directionName}}))throw measurementConflict();
 return {status:'COMMITTED' as const,operationId:raw,measurement:project(r,true),...measurementFlags};
 });}

export const privateMeasurementReceiptDigest=receipt;
export const privateMeasurementRequestDigest=(actorId:string,grantReceiptDigest:string,input:Input)=>measurementHash(['usd-private-measurement-request',1,actorId,grantReceiptDigest,input]);
export type HistoricalMeasurementCandidate=Row;
