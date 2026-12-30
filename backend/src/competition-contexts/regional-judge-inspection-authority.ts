import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {withRegionalCalendarAdministrator,requireCalendarSubjectForCapabilityAdmin,requireRegionalCalendarRelease,revokeRegionalStaffRefreshSessions,requireAuthenticatedCalendarSubjectForCapability,type RegionalCalendarCredential,type RegionalCalendarAuthorityScope} from './regional-staff-active-read';
import {requireJudgeInspectionRelease,requireJudgeInspectionPolicy,judgeInspectionPolicyDigest,judgeInspectionReleaseRevision,INSPECTION_CAPABILITY,type JudgeInspectionPolicy} from './regional-judge-inspection-policy';

type Db=Pick<PrismaService,'$transaction'>;type Tx=Prisma.TransactionClient;
type Kind='ACTIVE_INSPECTION_CREATE'|'REVOKED_INSPECTION_CREATE';
type Input={kind:Kind;operationId:string;expectedGeneration:0|1;previousOperationId:string|null;previousReceiptDigest:string|null;calendarOperationId:string;calendarReceiptDigest:string;draftRevision:string;policyDigest:string};
export type JudgeScope={countryCode:string;seriesCode:string;stageId:string;draftRevision:string};
type Row=JudgeScope&{kind:Kind;operationId:string;userId:string;actorId:string|null;generation:number;previousOperationId:string|null;previousReceiptDigest:string|null;calendarOperationId:string;calendarReceiptDigest:string;policyDigest:string;activationReleaseSha:string;requestDigest:string;revokedSessionCount:number;receiptDigest:string;createdAt:Date};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const invalid=()=>new BadRequestException('Укажите точную операцию и версию полномочий');
const stale=()=>new ConflictException({code:'REGIONAL_JUDGE_INSPECTION_AUTHORITY_CHANGED',message:'Полномочия изменились. Обновите карточку.'});
export const judgeInspectionDenied=()=>new ForbiddenException({code:'REGIONAL_JUDGE_INSPECTION_DENIED',message:'Инспекция недоступна'});
const exact=(value:unknown,keys:readonly string[])=>{if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();const d=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();return Object.fromEntries(keys.map(k=>[k,d[k].value]));};
export function readJudgeInspectionAuthorityInput(value:unknown):Input{
 const r=exact(value,['kind','operationId','expectedGeneration','previousOperationId','previousReceiptDigest','calendarOperationId','calendarReceiptDigest','draftRevision','policyDigest']);
 if((r.kind!=='ACTIVE_INSPECTION_CREATE'&&r.kind!=='REVOKED_INSPECTION_CREATE')||!uuid(r.operationId)||!uuid(r.calendarOperationId)||!digest(r.calendarReceiptDigest)||!uuid(r.draftRevision)||!digest(r.policyDigest)||r.kind==='ACTIVE_INSPECTION_CREATE'&&(r.expectedGeneration!==0||r.previousOperationId!==null||r.previousReceiptDigest!==null)||r.kind==='REVOKED_INSPECTION_CREATE'&&(r.expectedGeneration!==1||!uuid(r.previousOperationId)||!digest(r.previousReceiptDigest)||r.previousOperationId===r.operationId))throw invalid();return r as Input;
}
const scopeTuple=(s:JudgeScope)=>[s.countryCode,s.seriesCode,s.stageId,s.draftRevision];
const requestDigest=(actorId:string,userId:string,r:Input)=>hash(['usd-regional-judge-inspection-authority-request',1,actorId,userId,r.kind,r.operationId,r.expectedGeneration,r.previousOperationId,r.previousReceiptDigest,r.calendarOperationId,r.calendarReceiptDigest,r.draftRevision,r.policyDigest]);
const receiptDigest=(r:Omit<Row,'receiptDigest'>)=>hash(['usd-regional-judge-inspection-authority-receipt',1,r.userId,r.kind,r.operationId,r.generation,r.previousOperationId,r.previousReceiptDigest,r.calendarOperationId,r.calendarReceiptDigest,scopeTuple(r),r.policyDigest,r.activationReleaseSha,r.requestDigest,r.revokedSessionCount,r.createdAt.toISOString()]);
function validRow(r:Row|null):r is Row{return !!r&&uuid(r.operationId)&&id(r.userId)&&id(r.stageId)&&digest(r.receiptDigest)&&digest(r.requestDigest)&&digest(r.policyDigest)&&r.createdAt instanceof Date&&Number.isFinite(r.createdAt.getTime())&&receiptDigest(r)===r.receiptDigest;}
async function head(tx:Tx,userId:string){const rows=await tx.$queryRaw<Row[]>`SELECT * FROM "RegionalJudgeInspectionAuthority" WHERE "userId"=${userId} ORDER BY "generation" DESC LIMIT 1`;if(rows.length>1||rows[0]&&!validRow(rows[0]))throw stale();return rows[0]??null;}
async function byOperation(tx:Tx,operationId:string){const rows=await tx.$queryRaw<Row[]>`SELECT * FROM "RegionalJudgeInspectionAuthority" WHERE "operationId"=${operationId}::uuid LIMIT 1`;if(rows.length>1||rows[0]&&!validRow(rows[0]))throw stale();return rows[0]??null;}
function releaseEnabled(){try{requireRegionalCalendarRelease();return judgeInspectionReleaseRevision()!==null;}catch{return false;}}
function project(row:Row,replayed:boolean){return {status:row.kind,operationId:row.operationId,generation:row.generation,previousOperationId:row.previousOperationId,previousReceiptDigest:row.previousReceiptDigest,calendarOperationId:row.calendarOperationId,calendarReceiptDigest:row.calendarReceiptDigest,countryCode:row.countryCode,seriesCode:row.seriesCode,stageId:row.stageId,draftRevision:row.draftRevision,policyDigest:row.policyDigest,activationReleaseSha:row.activationReleaseSha,receiptDigest:row.receiptDigest,createdAt:row.createdAt.toISOString(),revokedSessionCount:row.revokedSessionCount,replayed,capability:INSPECTION_CAPABILITY,globalAuthority:false as const,resultWriteAuthorized:false as const,currentInspectionAuthority:'NOT_EVALUATED' as const,releaseEnabled:releaseEnabled()};}
function permittedScope(a:RegionalCalendarAuthorityScope):JudgeScope{if(a.role!=='JUDGE'||!id(a.stageId)||a.countryCode==='RU'||['RU','INT'].includes(a.seriesCode))throw judgeInspectionDenied();return {countryCode:a.countryCode,seriesCode:a.seriesCode,stageId:a.stageId,draftRevision:a.draftRevision};}
function matchesCalendar(row:Row,a:RegionalCalendarAuthorityScope,s:JudgeScope){return row.calendarOperationId===a.operationId&&row.calendarReceiptDigest===a.receiptDigest&&scopeTuple(row).every((v,i)=>v===scopeTuple(s)[i]);}
function matchesInput(row:Pick<Row,'calendarOperationId'|'calendarReceiptDigest'|'draftRevision'|'policyDigest'>,r:Input){return row.calendarOperationId===r.calendarOperationId&&row.calendarReceiptDigest===r.calendarReceiptDigest&&row.draftRevision===r.draftRevision&&row.policyDigest===r.policyDigest;}
async function ensurePublishedStage(tx:Tx,s:JudgeScope){const rows=await tx.$queryRaw<{id:string}[]>`SELECT st.id FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${s.stageId} AND se."seriesCode"=${s.seriesCode} AND se.status='ACTIVE' AND se."isActive"=true AND st."hostCountryCode"=${s.countryCode} AND st."isDeleted"=false AND st.status='PUBLISHED' AND st."resultsPublishedAt" IS NULL FOR SHARE OF st,se NOWAIT`;if(rows.length!==1||rows[0].id!==s.stageId)throw judgeInspectionDenied();}
async function eligible(tx:Tx,userId:string){requireRegionalCalendarRelease();const revision=requireJudgeInspectionRelease();const calendar=await requireCalendarSubjectForCapabilityAdmin(tx,userId),scope=permittedScope(calendar);await ensurePublishedStage(tx,scope);const policy=requireJudgeInspectionPolicy(scope.countryCode,scope.seriesCode,revision);return {...scope,calendarOperationId:calendar.operationId,calendarReceiptDigest:calendar.receiptDigest,policyDigest:judgeInspectionPolicyDigest(policy),activationReleaseSha:revision};}
export function writeJudgeInspectionAuthority(db:Db,req:RegionalCalendarCredential,userId:string,value:unknown){
 const input=readJudgeInspectionAuthorityInput(value);
 return withRegionalCalendarAdministrator(db,req,userId,async(tx,c)=>{
  const current=await head(tx,userId),prior=await byOperation(tx,input.operationId),reqHash=requestDigest(c.user.sub,userId,input);
  if(input.kind==='ACTIVE_INSPECTION_CREATE')requireJudgeInspectionRelease();
  if(prior){if(prior.userId!==userId||prior.actorId!==c.user.sub||prior.requestDigest!==reqHash||current?.receiptDigest!==prior.receiptDigest)throw stale();return project(prior,true);}
  if((current?.generation??0)!==input.expectedGeneration||(current?.operationId??null)!==input.previousOperationId||(current?.receiptDigest??null)!==input.previousReceiptDigest)throw stale();
  let scope:JudgeScope,activationReleaseSha:string;
  if(input.kind==='ACTIVE_INSPECTION_CREATE'){if(current)throw stale();const e=await eligible(tx,userId);if(!matchesInput(e,input))throw stale();scope=e;activationReleaseSha=e.activationReleaseSha;}
  else{if(!current||current.kind!=='ACTIVE_INSPECTION_CREATE'||!matchesInput(current,input))throw stale();scope=current;activationReleaseSha=current.activationReleaseSha;}
  const revokedSessionCount=await revokeRegionalStaffRefreshSessions(tx,userId),createdAt=new Date();
  const row:Omit<Row,'receiptDigest'>={kind:input.kind,operationId:input.operationId,userId,actorId:c.user.sub,generation:input.expectedGeneration+1,previousOperationId:input.previousOperationId,previousReceiptDigest:input.previousReceiptDigest,calendarOperationId:input.calendarOperationId,calendarReceiptDigest:input.calendarReceiptDigest,countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageId:scope.stageId,draftRevision:scope.draftRevision,policyDigest:input.policyDigest,activationReleaseSha,requestDigest:reqHash,revokedSessionCount,createdAt};
  const receiptHash=receiptDigest(row);
  const count=await tx.$executeRaw`INSERT INTO "RegionalJudgeInspectionAuthority" ("operationId","userId","actorId","generation","kind","previousOperationId","previousReceiptDigest","calendarOperationId","calendarReceiptDigest","countryCode","seriesCode","stageId","draftRevision","policyDigest","activationReleaseSha","requestDigest","revokedSessionCount","receiptDigest","createdAt") VALUES (${row.operationId}::uuid,${row.userId},${row.actorId},${row.generation},${row.kind}::"RegionalJudgeInspectionAuthorityKind",${row.previousOperationId}::uuid,${row.previousReceiptDigest},${row.calendarOperationId}::uuid,${row.calendarReceiptDigest},${row.countryCode},${row.seriesCode},${row.stageId},${row.draftRevision}::uuid,${row.policyDigest},${row.activationReleaseSha},${row.requestDigest},${row.revokedSessionCount},${receiptHash},${row.createdAt})`;
  const saved=await head(tx,userId);if(count!==1||!saved||saved.operationId!==row.operationId||saved.receiptDigest!==receiptHash)throw stale();
  await tx.auditLog.create({data:{userId:c.user.sub,action:input.kind==='ACTIVE_INSPECTION_CREATE'?'REGIONAL_JUDGE_INSPECTION_AUTHORITY_ACTIVATED':'REGIONAL_JUDGE_INSPECTION_AUTHORITY_REVOKED',entity:'User',entityId:userId,metadata:{operationId:saved.operationId,generation:saved.generation,receiptDigest:saved.receiptDigest,calendarReceiptDigest:saved.calendarReceiptDigest,capability:INSPECTION_CAPABILITY,revokedSessionCount,globalAuthority:false,resultWriteAuthorized:false}}});
  return project(saved,false);
 });
}
async function evaluateCurrent(tx:Tx,userId:string,current:Row):Promise<'ELIGIBLE'|'STALE'|'DISABLED'|'REVOKED'>{
 if(current.kind==='REVOKED_INSPECTION_CREATE')return 'REVOKED';if(!releaseEnabled())return 'DISABLED';
 try{const x=await eligible(tx,userId);return matchesInput(current,{calendarOperationId:x.calendarOperationId,calendarReceiptDigest:x.calendarReceiptDigest,draftRevision:x.draftRevision,policyDigest:x.policyDigest} as Input)&&scopeTuple(current).every((v,i)=>v===scopeTuple(x)[i])?'ELIGIBLE':'STALE';}catch(e){if(e instanceof ForbiddenException||e instanceof ConflictException)return 'STALE';throw e;}
}
export function readJudgeInspectionAuthority(db:Db,req:RegionalCalendarCredential,userId:string){return withRegionalCalendarAdministrator(db,req,userId,async tx=>{const current=await head(tx,userId);if(current)return {...project(current,false),currentInspectionAuthority:await evaluateCurrent(tx,userId,current),preparation:null};const empty={status:'NONE' as const,releaseEnabled:releaseEnabled(),preparation:null,globalAuthority:false as const,resultWriteAuthorized:false as const};if(!empty.releaseEnabled)return empty;try{return {...empty,preparation:await eligible(tx,userId)};}catch(e){if(e instanceof ForbiddenException||e instanceof ConflictException||typeof e==='object'&&e!==null&&'getStatus' in e&&typeof e.getStatus==='function'&&e.getStatus()===503)return empty;throw e;}});}
/** No arbitrary registration or stage is accepted by the early lookup: scope
 * derives only from the user's current own receipt and live calendar marker.
 * This read is merely a lock-routing hint; runtime rechecks under locks. */
export async function inspectionStageLockHint(db:Db,req:RegionalCalendarCredential){
 requireRegionalCalendarRelease();requireJudgeInspectionRelease();const user=req?.user;if(!user||user.role!=='PARTICIPANT'||user.sportAuthorityMode!=='SCOPED'||user.customRoleId||!id(user.sub)||!id(req.authenticatedSessionFamilyId))throw judgeInspectionDenied();
 return db.$transaction(async tx=>{const row=await head(tx,user.sub);if(!row||row.kind!=='ACTIVE_INSPECTION_CREATE')throw judgeInspectionDenied();const marker=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${user.sub} AND "regionalReadAuthorityRevision"=${row.calendarOperationId}::uuid AND role='PARTICIPANT' AND "sportAuthorityMode"='SCOPED' AND "customRoleId" IS NULL AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL`;if(marker.length!==1)throw judgeInspectionDenied();return {actorId:user.sub,stageId:row.stageId};},{isolationLevel:'ReadCommitted',maxWait:3000,timeout:5000});
}
/** Actual operation uses this only INSIDE its own mutation transaction, after
 * acquiring the trusted stage mutex. 4U receipt alone never authorizes write. */
export async function requireJudgeInspectionOperationAuthority(tx:Tx,req:RegionalCalendarCredential,stageHint:string):Promise<{actorId:string;row:Row;policy:JudgeInspectionPolicy}>{
 const revision=requireJudgeInspectionRelease(),{actorId,authority:calendar}=await requireAuthenticatedCalendarSubjectForCapability(tx,req),scope=permittedScope(calendar),row=await head(tx,actorId);
 if(!row||row.kind!=='ACTIVE_INSPECTION_CREATE'||row.generation!==1||row.stageId!==stageHint||!matchesCalendar(row,calendar,scope))throw judgeInspectionDenied();
 const policy=requireJudgeInspectionPolicy(scope.countryCode,scope.seriesCode,revision);if(judgeInspectionPolicyDigest(policy)!==row.policyDigest)throw judgeInspectionDenied();await ensurePublishedStage(tx,scope);return {actorId,row,policy};
}

/** Current sole 165 grant, for a different central capability's prerequisite. */
export async function requireCurrentJudgeInspectionIdentityForAdmin(tx:Tx,userId:string){const current=await head(tx,userId),e=await eligible(tx,userId);if(!current||current.kind!=='ACTIVE_INSPECTION_CREATE'||current.generation!==1||!matchesInput(current,{calendarOperationId:e.calendarOperationId,calendarReceiptDigest:e.calendarReceiptDigest,draftRevision:e.draftRevision,policyDigest:e.policyDigest} as Input)||scopeTuple(current).some((v,i)=>v!==scopeTuple(e)[i]))throw judgeInspectionDenied();return {inspectionOperationId:current.operationId,inspectionReceiptDigest:current.receiptDigest,inspectionPolicyDigest:current.policyDigest,countryCode:current.countryCode,seriesCode:current.seriesCode,stageId:current.stageId,draftRevision:current.draftRevision};}


export type HistoricalInspectionGrant=Row;
export const validHistoricalInspectionGrant=validRow;
export const historicalInspectionGrantRequestDigest=requestDigest;
