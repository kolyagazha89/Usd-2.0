import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {assertCentralLegacyAuthority,lockLegacyAuthority,requireLockedLegacyActorAndTarget} from '../auth/legacy-authority-lock';
import {countryAdminPolicyAllows} from '../common/regional-country-admin-policy';
import {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {publicationVersion} from '../participants/publication-consent';
import {publicIdentityConsent} from '../sport-achievements/sport-publication';
import {enabledCountryJudgeV2Revision,requireCountryJudgeV2Release as gate} from './country-judge-assignment-v2-gate';
export {COUNTRY_JUDGE_V2_GATE,COUNTRY_JUDGE_V2_GATE_VALUE,COUNTRY_JUDGE_V2_RELEASE_SHA} from './country-judge-assignment-v2-gate';
import {assertFreshRegionalStaffCredential,readRegionalStaffCredential,revokeRegionalStaffRefreshSessions} from './regional-staff-active-read';
import {assertCurrentCountryPartnerAdmin,translateCountryPartnerAdminConflict,withCountryPartnerAdmin,type CountryPartnerAdminScope} from './country-partner-admin-authority';
import {isCanonicalStageInstant} from './stage-draft-revision';

const capability='JUDGE_ASSIGNMENT_CALENDAR_V2' as const;
const flags=(read:boolean)=>({capability,calendarReadAuthorized:read,inspectionAuthorized:false as const,resultWriteAuthorized:false as const,globalAuthority:false as const});
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const country=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z]{2}$/.test(v)&&v!=='RU';
const series=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v)&&!['RU','INT'].includes(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const denied=()=>new ForbiddenException('Региональные назначения судей недоступны');
const missing=()=>new NotFoundException('Назначение или доступный участник не найдены');
const invalid=()=>new BadRequestException('Укажите точные данные назначения судьи');
const stale=()=>new ConflictException({code:'COUNTRY_JUDGE_ASSIGNMENT_CHANGED',message:'Назначение изменилось. Обновите список.'});
type Db=Pick<PrismaService,'$transaction'>;type Tx=Prisma.TransactionClient;
type Credential=Pick<AuthenticatedRequest,'user'|'authenticatedSessionFamilyId'|'authenticatedAccessExpiresAt'>;
type Scope={countryCode:string;seriesCode:string;seasonId:string|null;stageId:string|null};
type Cas={operationId:string;expectedGeneration:number;previousOperationId:string|null;previousReceiptDigest:string|null};
type GrantInput=Cas&{participantId:string;stageId:string|null};
type Kind='ACTIVE_JUDGE_CALENDAR'|'REVOKED_JUDGE_CALENDAR';
type Actor={actorKind:'PARTNER'|'CENTRAL';actorId:string;partnerGrantOperationId:string|null;partnerGrantReceiptDigest:string|null};
type Row=Scope&{operationId:string;assignmentId:string;userId:string;actorId:string|null;actorKind:Actor['actorKind'];generation:number;kind:Kind;previousOperationId:string|null;previousReceiptDigest:string|null;partnerGrantOperationId:string|null;partnerGrantReceiptDigest:string|null;policyDigest:string;activationReleaseSha:string;requestDigest:string;receiptDigest:string;revokedSessionCount:number;createdAtText:string};
type Candidate={userId:string;participantId:string;displayName:string;sportAuthorityMode:'LEGACY_RU'|'SCOPED'};

function exact(raw:unknown,keys:readonly string[]){
 if(!raw||typeof raw!=='object'||isProxy(raw)||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw invalid();
 const d=Object.getOwnPropertyDescriptors(raw);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 return Object.fromEntries(keys.map(k=>[k,d[k].value]));
}
const casKeys=['operationId','expectedGeneration','previousOperationId','previousReceiptDigest'];
function readCas(o:Record<string,unknown>,grant:boolean):Cas{
 const n=o.expectedGeneration;
 if(!uuid(o.operationId)||!Number.isSafeInteger(n)||typeof n!=='number'||n<0||n>=(grant?255:256)||!grant&&n===0||
   n===0&&(o.previousOperationId!==null||o.previousReceiptDigest!==null)||n>0&&(!uuid(o.previousOperationId)||o.previousOperationId===o.operationId||!digest(o.previousReceiptDigest)))throw invalid();
 return {operationId:o.operationId,expectedGeneration:n,previousOperationId:o.previousOperationId as string|null,previousReceiptDigest:o.previousReceiptDigest as string|null};
}
export function readJudgeGrantInput(raw:unknown):GrantInput{const o=exact(raw,[...casKeys,'participantId','stageId']);if(!id(o.participantId)||o.stageId!==null&&!id(o.stageId))throw invalid();return {...readCas(o,true),participantId:o.participantId,stageId:o.stageId};}
export function readJudgeRevokeInput(raw:unknown):Cas{return readCas(exact(raw,casKeys),false);}
export const countryJudgeV2PolicyDigest=()=>hash(['usd-country-judge-assignment-v2',1,capability,'ACTIVE_EXPLICIT_NON_RU_NATIONAL_SCOPE','EXACT_ASSIGNMENT_SELECTION','CALENDAR_ONLY','NO_V1_OR_GLOBAL_AUTHORITY','NO_INSPECTION_OR_RESULT_WRITES']);
const scopeTuple=(s:Scope)=>[s.countryCode,s.seriesCode,s.seasonId,s.stageId];
const sameScope=(a:Scope,b:Scope)=>scopeTuple(a).every((v,i)=>v===scopeTuple(b)[i]);
function receiptHash(r:Omit<Row,'receiptDigest'>){return hash(['usd-country-judge-assignment-v2-receipt',1,r.operationId,r.assignmentId,r.userId,r.actorKind,r.generation,r.kind,r.previousOperationId,r.previousReceiptDigest,scopeTuple(r),r.partnerGrantOperationId,r.partnerGrantReceiptDigest,r.policyDigest,r.activationReleaseSha,r.requestDigest,r.revokedSessionCount,r.createdAtText]);}
function validRow(r:Row|null|undefined):r is Row{
 return !!r&&uuid(r.operationId)&&uuid(r.assignmentId)&&id(r.userId)&&(r.actorId===null||id(r.actorId)&&r.actorId!==r.userId)&&
  (r.actorKind==='PARTNER'&&uuid(r.partnerGrantOperationId)&&digest(r.partnerGrantReceiptDigest)||r.actorKind==='CENTRAL'&&r.kind==='REVOKED_JUDGE_CALENDAR'&&r.partnerGrantOperationId===null&&r.partnerGrantReceiptDigest===null)&&
  Number.isSafeInteger(r.generation)&&r.generation>=1&&r.generation<=256&&(r.kind==='ACTIVE_JUDGE_CALENDAR'||r.kind==='REVOKED_JUDGE_CALENDAR')&&
  (r.generation===1?r.kind==='ACTIVE_JUDGE_CALENDAR'&&r.assignmentId===r.operationId&&r.previousOperationId===null&&r.previousReceiptDigest===null:uuid(r.previousOperationId)&&r.previousOperationId!==r.operationId&&digest(r.previousReceiptDigest))&&
  country(r.countryCode)&&series(r.seriesCode)&&((r.seasonId===null&&r.stageId===null)||(id(r.seasonId)&&id(r.stageId)))&&
  digest(r.policyDigest)&&sha(r.activationReleaseSha)&&digest(r.requestDigest)&&digest(r.receiptDigest)&&Number.isSafeInteger(r.revokedSessionCount)&&r.revokedSessionCount>=0&&isCanonicalStageInstant(r.createdAtText)&&receiptHash(r)===r.receiptDigest;
}
const timestamp=Prisma.sql`to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAtText"`;
function only(rows:Row[]){if(rows.length>1||rows.some(r=>!validRow(r)))throw stale();return rows[0]??null;}
async function byAssignment(tx:Tx,assignmentId:string){return only(await tx.$queryRaw<Row[]>`SELECT *,${timestamp} FROM "CountryJudgeAssignmentOperation" WHERE "assignmentId"=${assignmentId}::uuid ORDER BY generation DESC LIMIT 1`);}
async function byOperation(tx:Tx,operationId:string){return only(await tx.$queryRaw<Row[]>`SELECT *,${timestamp} FROM "CountryJudgeAssignmentOperation" WHERE "operationId"=${operationId}::uuid LIMIT 1`);}
async function byScope(tx:Tx,userId:string,s:Scope){return only(await tx.$queryRaw<Row[]>`SELECT *,${timestamp} FROM "CountryJudgeAssignmentOperation" WHERE "userId"=${userId} AND "countryCode"=${s.countryCode} AND "seriesCode"=${s.seriesCode} AND "seasonId" IS NOT DISTINCT FROM ${s.seasonId}::text AND "stageId" IS NOT DISTINCT FROM ${s.stageId}::text ORDER BY generation DESC LIMIT 1`);}
function project(r:Row,replayed=false){return {assignmentId:r.assignmentId,operationId:r.operationId,generation:r.generation,receiptDigest:r.receiptDigest,countryCode:r.countryCode,seriesCode:r.seriesCode,seasonId:r.seasonId,stageId:r.stageId,status:r.kind,createdAt:r.createdAtText,replayed,...flags(false)};}
async function tableAvailable(tx:Tx){const rows=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."CountryJudgeAssignmentOperation"') IS NOT NULL AS present`;if(rows.length!==1||rows[0].present!==true)throw new ServiceUnavailableException('Журнал назначений судей недоступен');}
const noLegacy=(userExpression:Prisma.Sql)=>Prisma.sql`NOT EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=${userExpression}) AND NOT EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=${userExpression})
 AND NOT EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" WHERE "userId"=${userExpression}) AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" WHERE "userId"=${userExpression})
 AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" WHERE "userId"=${userExpression}) AND NOT EXISTS(SELECT 1 FROM "RegionalJudgeInspectionAuthority" WHERE "userId"=${userExpression})
 AND NOT EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" WHERE "userId"=${userExpression}) AND NOT EXISTS(SELECT 1 FROM "PartnerEventDraftAuthority" WHERE "userId"=${userExpression})`;
async function currentPublicationVersion(tx:Tx){
 const rows=await tx.$queryRaw<{legal:unknown}[]>`SELECT legal FROM "SiteSettings" WHERE id='default' FOR SHARE NOWAIT`;
 return rows.length===1?publicationVersion(rows[0].legal):null;
}
async function candidate(tx:Tx,participantId:string,version:string|null,lockProfile:boolean){
 const rows=await tx.$queryRaw<Candidate[]>`SELECT u.id AS "userId",p.id AS "participantId",concat_ws(' ',p."firstName",p."lastName") AS "displayName",u."sportAuthorityMode"::text
 FROM "Participant" p JOIN "User" u ON u."participantId"=p.id
 WHERE p.id=${participantId} AND ${publicIdentityConsent(version)} AND isfinite(p."publicationConsentAt") AND p."publicationConsentAt"<=CURRENT_TIMESTAMP AND NOT EXISTS(SELECT 1 FROM "ParticipantMergeRedirect" m WHERE m."sourceId"=p.id)
 AND u.role='PARTICIPANT' AND u."customRoleId" IS NULL AND u."regionalReadAuthorityRevision" IS NULL AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL
 AND ${noLegacy(Prisma.sql`u.id`)}
 AND ((u."sportAuthorityMode"='LEGACY_RU' AND NOT EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" j WHERE j."userId"=u.id))
   OR (u."sportAuthorityMode"='SCOPED' AND EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" j WHERE j."userId"=u.id)))
 ${lockProfile?Prisma.sql`FOR SHARE OF p NOWAIT`:Prisma.empty}`;
 if(rows.length!==1||!id(rows[0].userId)||rows[0].participantId!==participantId||typeof rows[0].displayName!=='string'||!rows[0].displayName.trim())throw missing();
 return rows[0];
}
function partnerActor(scope:CountryPartnerAdminScope):Actor{return {actorKind:'PARTNER',actorId:scope.actorId,partnerGrantOperationId:scope.operationId,partnerGrantReceiptDigest:scope.receiptDigest};}
function membership(authority:CountryPartnerAdminScope,scope:Scope,grant:boolean){
 const a={role:'PARTNER',countryCode:authority.countryCode,seriesCode:authority.seriesCode,stageId:null};
 const s={kind:'NATIONAL',countryCode:scope.countryCode,seriesCode:scope.seriesCode};
 const t=scope.stageId===null?s:{...s,seasonId:scope.seasonId,stageId:scope.stageId,hostCountryCode:scope.countryCode};
 // For revoke this is the immutable historic assignment's target, not a
 // broader live permission when the stage is removed or moved.
 if(!countryAdminPolicyAllows(a,t,grant?(scope.stageId===null?'judges.assign':'judges.assignStage'):(scope.stageId===null?'judges.revoke':'judges.revokeStage')))throw denied();
}
async function resolveGrantScope(tx:Tx,authority:CountryPartnerAdminScope,stageId:string|null):Promise<Scope>{
 if(stageId===null)return {countryCode:authority.countryCode,seriesCode:authority.seriesCode,seasonId:null,stageId:null};
 const rows=await tx.$queryRaw<{seasonId:string;stageId:string}[]>`SELECT se.id AS "seasonId",st.id AS "stageId" FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId"
 WHERE st.id=${stageId} AND st."hostCountryCode"=${authority.countryCode} AND se."seriesCode"=${authority.seriesCode} AND se.status='ACTIVE' AND se."isActive" AND NOT st."isDeleted" AND st.status IN ('DRAFT','PUBLISHED') FOR SHARE OF st,se NOWAIT`;
 if(rows.length!==1||rows[0].stageId!==stageId||!id(rows[0].seasonId))throw missing();return {countryCode:authority.countryCode,seriesCode:authority.seriesCode,...rows[0]};
}
async function lockTarget(tx:Tx,userId:string){
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${userId} FOR NO KEY UPDATE NOWAIT`;if(rows.length!==1||rows[0].id!==userId)throw missing();
}
async function append(tx:Tx,actor:Actor,scope:Scope,userId:string,input:Cas,kind:Kind,current:Row|null,release:string,participantId:string|null){
 const assignmentId=current?.assignmentId??input.operationId;
 const requestDigest=hash(['usd-country-judge-assignment-v2-request',1,actor.actorId,actor.actorKind,actor.partnerGrantOperationId,actor.partnerGrantReceiptDigest,assignmentId,userId,scopeTuple(scope),participantId,kind,input]);
 const prior=await byOperation(tx,input.operationId);
 if(prior){
  if(prior.actorId!==actor.actorId||prior.requestDigest!==requestDigest||prior.kind!==kind||prior.assignmentId!==assignmentId||prior.userId!==userId||current?.receiptDigest!==prior.receiptDigest)throw stale();
  return project(prior,true);
 }
 if((current?.generation??0)!==input.expectedGeneration||(current?.operationId??null)!==input.previousOperationId||(current?.receiptDigest??null)!==input.previousReceiptDigest||current?.kind===kind||current&&!sameScope(current,scope))throw stale();
 if(kind==='ACTIVE_JUDGE_CALENDAR'){
  const [inventory]=await tx.$queryRaw<{count:number;total:number}[]>`SELECT count(*)::int AS count,(SELECT count(*)::int FROM "CountryJudgeAssignmentOperation" WHERE "userId"=${userId}) AS total FROM (SELECT DISTINCT ON ("assignmentId") kind FROM "CountryJudgeAssignmentOperation" WHERE "userId"=${userId} ORDER BY "assignmentId",generation DESC) heads WHERE kind='ACTIVE_JUDGE_CALENDAR'`;
  if(!inventory||!Number.isSafeInteger(inventory.count)||inventory.count<0||inventory.count>=64||!Number.isSafeInteger(inventory.total)||inventory.total<inventory.count||inventory.total+inventory.count+2>10000)throw stale();
  // Only an ordinary account with no old authority enters the new scoped
  // lifecycle; subsequent grants retain SCOPED. Last revoke never restores RU.
  const changed=await tx.$executeRaw`UPDATE "User" SET "sportAuthorityMode"='SCOPED',"updatedAt"=CURRENT_TIMESTAMP
   WHERE id=${userId} AND role='PARTICIPANT' AND "customRoleId" IS NULL AND "regionalReadAuthorityRevision" IS NULL AND "isActive" AND "emailVerifiedAt" IS NOT NULL AND ${noLegacy(Prisma.sql`"User".id`)}`;
  if(changed!==1)throw stale();
 }else if(!current||current.kind!=='ACTIVE_JUDGE_CALENDAR')throw stale();
 const revokedSessionCount=await revokeRegionalStaffRefreshSessions(tx,userId),createdAtText=new Date(Math.max(Date.now(),current?Date.parse(current.createdAtText)+1:0)).toISOString();
 const r:Omit<Row,'receiptDigest'>={...scope,...actor,operationId:input.operationId,assignmentId,userId,generation:input.expectedGeneration+1,kind,previousOperationId:input.previousOperationId,previousReceiptDigest:input.previousReceiptDigest,policyDigest:kind==='ACTIVE_JUDGE_CALENDAR'?countryJudgeV2PolicyDigest():current!.policyDigest,activationReleaseSha:release,requestDigest,revokedSessionCount,createdAtText};
 const receiptDigest=receiptHash(r);
 const inserted=await tx.$executeRaw`INSERT INTO "CountryJudgeAssignmentOperation" ("operationId","assignmentId","userId","actorId","actorKind",generation,kind,"previousOperationId","previousReceiptDigest","countryCode","seriesCode","seasonId","stageId","partnerGrantOperationId","partnerGrantReceiptDigest","policyDigest","activationReleaseSha","requestDigest","receiptDigest","revokedSessionCount","createdAt")
 VALUES (${r.operationId}::uuid,${assignmentId}::uuid,${userId},${actor.actorId},${actor.actorKind},${r.generation},${kind},${r.previousOperationId}::uuid,${r.previousReceiptDigest},${scope.countryCode},${scope.seriesCode},${scope.seasonId},${scope.stageId},${actor.partnerGrantOperationId}::uuid,${actor.partnerGrantReceiptDigest},${r.policyDigest},${release},${requestDigest},${receiptDigest},${revokedSessionCount},${createdAtText}::timestamptz)`;
 const saved=await byAssignment(tx,assignmentId);if(inserted!==1||!saved||saved.operationId!==r.operationId||saved.receiptDigest!==receiptDigest)throw stale();
 await tx.auditLog.create({data:{userId:actor.actorId,action:kind==='ACTIVE_JUDGE_CALENDAR'?'COUNTRY_JUDGE_V2_GRANTED':'COUNTRY_JUDGE_V2_REVOKED',entity:'JudgeAssignment',entityId:assignmentId,metadata:{operationId:saved.operationId,generation:saved.generation,receiptDigest,countryCode:scope.countryCode,seriesCode:scope.seriesCode,seasonId:scope.seasonId,stageId:scope.stageId,revokedSessionCount,...flags(false)}}});
 return project(saved);
}
export function readPartnerJudgeCandidate(db:Db,req:Credential,participantId:unknown){
 gate();if(!id(participantId))throw invalid();
 return withCountryPartnerAdmin(db,req,false,async(tx,scope)=>{
  gate();await tableAvailable(tx);const version=await currentPublicationVersion(tx),c=await candidate(tx,participantId,version,false);if(c.userId===scope.actorId)throw missing();
  return {participantId:c.participantId,displayName:c.displayName};
 });
}
export function grantPartnerJudge(db:Db,req:Credential,raw:unknown){
 gate();const input=readJudgeGrantInput(raw);
 return withCountryPartnerAdmin(db,req,true,async(tx,authority)=>{
  gate();await tableAvailable(tx);const version=await currentPublicationVersion(tx),initial=await candidate(tx,input.participantId,version,false);if(initial.userId===authority.actorId)throw missing();
  await lockTarget(tx,initial.userId);
  const c=await candidate(tx,input.participantId,version,true);if(c.userId!==initial.userId||c.sportAuthorityMode!==initial.sportAuthorityMode)throw stale();
  const scope=await resolveGrantScope(tx,authority,input.stageId);await assertCurrentCountryPartnerAdmin(tx,authority);membership(authority,scope,true);
  const current=await byScope(tx,c.userId,scope),release=gate();
  return append(tx,partnerActor(authority),scope,c.userId,input,'ACTIVE_JUDGE_CALENDAR',current,release,c.participantId);
 });
}
export function revokePartnerJudge(db:Db,req:Credential,assignmentId:unknown,raw:unknown){
 if(!uuid(assignmentId))throw invalid();const input=readJudgeRevokeInput(raw);
 return withCountryPartnerAdmin(db,req,true,async(tx,authority)=>{
  // Revocation remains available while new judge runtime gate is off.
  await tableAvailable(tx);const hint=await byAssignment(tx,assignmentId);if(!hint||hint.countryCode!==authority.countryCode||hint.seriesCode!==authority.seriesCode)throw missing();
  await lockTarget(tx,hint.userId);const current=await byAssignment(tx,assignmentId);if(!current||current.userId!==hint.userId||!sameScope(current,hint))throw stale();
  await assertCurrentCountryPartnerAdmin(tx,authority);membership(authority,current,false);
  return append(tx,partnerActor(authority),current,current.userId,input,'REVOKED_JUDGE_CALENDAR',current,current.activationReleaseSha,null);
 });
}
export function revokeCentralJudge(db:Db,req:Credential,assignmentId:unknown,raw:unknown){
 if(!uuid(assignmentId))throw invalid();const input=readJudgeRevokeInput(raw),actor=readRegionalStaffCredential(req);
 if(actor.user.role!=='ADMIN'||actor.user.sportAuthorityMode!=='LEGACY_RU'||actor.user.customRoleId)throw denied();assertCentralLegacyAuthority(actor.user.sub);
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;await lockLegacyAuthority(tx);await tableAvailable(tx);
  const hint=await byAssignment(tx,assignmentId);if(!hint||hint.userId===actor.user.sub)throw missing();
  if(!await requireLockedLegacyActorAndTarget(tx,actor.user.sub,hint.userId))throw missing();
  const admin=await tx.user.findUnique({where:{id:actor.user.sub},select:{customRoleId:true}});if(!admin||admin.customRoleId!==null)throw denied();await assertFreshRegionalStaffCredential(tx,actor);
  const current=await byAssignment(tx,assignmentId);if(!current||current.userId!==hint.userId||!sameScope(current,hint))throw stale();
  return append(tx,{actorKind:'CENTRAL',actorId:actor.user.sub,partnerGrantOperationId:null,partnerGrantReceiptDigest:null},current,current.userId,input,'REVOKED_JUDGE_CALENDAR',current,current.activationReleaseSha,null);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:15000}).catch(translateCountryPartnerAdminConflict);
}
async function loadRoster(tx:Tx,scope:Pick<Scope,'countryCode'|'seriesCode'>,cursor:string|undefined,view:string|null){
  const rows=await tx.$queryRaw<Row[]>`SELECT DISTINCT ON ("assignmentId") *,${timestamp} FROM "CountryJudgeAssignmentOperation"
  WHERE "countryCode"=${scope.countryCode} AND "seriesCode"=${scope.seriesCode} AND (${cursor??null}::uuid IS NULL OR "assignmentId">${cursor??null}::uuid) ORDER BY "assignmentId",generation DESC LIMIT 129`;
  if(rows.some(r=>!validRow(r)||r.countryCode!==scope.countryCode||r.seriesCode!==scope.seriesCode))throw stale();
  const page=rows.slice(0,128),version=await currentPublicationVersion(tx),userIds=[...new Set(page.map(r=>r.userId))];
  const names=userIds.length?await tx.$queryRaw<{userId:string;participantId:string;displayName:string}[]>`SELECT u.id AS "userId",p.id AS "participantId",concat_ws(' ',p."firstName",p."lastName") AS "displayName" FROM "User" u JOIN "Participant" p ON p.id=u."participantId" WHERE u.id IN (${Prisma.join(userIds)}) AND ${publicIdentityConsent(version)} AND isfinite(p."publicationConsentAt") AND p."publicationConsentAt"<=CURRENT_TIMESTAMP AND NOT EXISTS(SELECT 1 FROM "ParticipantMergeRedirect" m WHERE m."sourceId"=p.id) FOR SHARE OF p NOWAIT`:[];
  const byUser=new Map(names.filter(n=>id(n.participantId)&&typeof n.displayName==='string'&&n.displayName.trim()).map(n=>[n.userId,n]));
  const stages=await tx.$queryRaw<{id:string;seasonId:string;name:string;status:string}[]>`SELECT st.id,st."seasonId",st.name,st.status::text FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st."hostCountryCode"=${scope.countryCode} AND se."seriesCode"=${scope.seriesCode} AND se.status='ACTIVE' AND se."isActive" AND NOT st."isDeleted" AND st.status IN ('DRAFT','PUBLISHED') ORDER BY st.date,st.id LIMIT 129`;
  if(stages.length>128)throw stale();
  return {countryCode:scope.countryCode,seriesCode:scope.seriesCode,items:page.map(r=>({...project(r),participantId:byUser.get(r.userId)?.participantId??null,displayName:byUser.get(r.userId)?.displayName??null,stageName:stages.find(s=>s.id===r.stageId&&s.seasonId===r.seasonId)?.name??null,editable:true})),stages,limit:128,nextCursor:rows.length>128?page[page.length-1].assignmentId:null,release:view,...flags(false)};
}
export function readPartnerJudgeRoster(db:Db,req:Credential,cursor?:unknown){
 if(cursor!==undefined&&!uuid(cursor))throw invalid();
 return withCountryPartnerAdmin(db,req,false,async(tx,authority)=>{
  await tableAvailable(tx);const view=gate();
  return loadRoster(tx,authority,cursor,view);
 });
}
/** Central emergency roster/revoke remains readable with the judge or
 * partner release disabled, but never confers a regional judge operation. */
export function readCentralJudgeRoster(db:Db,req:Credential,countryCode:unknown,cursor?:unknown){
 if(!country(countryCode)||cursor!==undefined&&!uuid(cursor))throw invalid();
 const actor=readRegionalStaffCredential(req);
 if(actor.user.role!=='ADMIN'||actor.user.sportAuthorityMode!=='LEGACY_RU'||actor.user.customRoleId)throw denied();assertCentralLegacyAuthority(actor.user.sub);
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;await tableAvailable(tx);
  const admins=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.user.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "customRoleId" IS NULL AND "isActive" AND "emailVerifiedAt" IS NOT NULL FOR SHARE NOWAIT`;
  if(admins.length!==1||admins[0].id!==actor.user.sub)throw denied();await assertFreshRegionalStaffCredential(tx,actor);
  const rows=await tx.$queryRaw<{countryCode:string;seriesCode:string}[]>`SELECT c.code AS "countryCode",s.code AS "seriesCode" FROM "Country" c JOIN "CompetitionSeries" s ON s."countryCode"=c.code AND s.kind='NATIONAL' WHERE c.code=${countryCode} FOR SHARE OF c,s NOWAIT`;
  if(rows.length!==1||rows[0].countryCode!==countryCode||!series(rows[0].seriesCode))throw missing();
  return loadRoster(tx,rows[0],cursor,enabledCountryJudgeV2Revision());
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:15000}).catch(translateCountryPartnerAdminConflict);
}
async function judgeActor(tx:Tx,req:Credential){
 gate();const actor=readRegionalStaffCredential(req);if(actor.user.role!=='PARTICIPANT'||actor.user.sportAuthorityMode!=='SCOPED'||actor.user.customRoleId)throw denied();
 await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;await tableAvailable(tx);
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.user.sub} AND role='PARTICIPANT' AND "sportAuthorityMode"='SCOPED' AND "customRoleId" IS NULL AND "regionalReadAuthorityRevision" IS NULL AND "isActive" AND "emailVerifiedAt" IS NOT NULL AND ${noLegacy(Prisma.sql`"User".id`)} AND EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" j WHERE j."userId"="User".id) FOR SHARE NOWAIT`;
 if(rows.length!==1||rows[0].id!==actor.user.sub)throw denied();await assertFreshRegionalStaffCredential(tx,actor);return actor;
}
async function currentJudgeScope(tx:Tx,r:Row){
 if(r.kind!=='ACTIVE_JUDGE_CALENDAR'||r.policyDigest!==countryJudgeV2PolicyDigest())return null;
 const registry=await tx.$queryRaw<{countryName:string}[]>`SELECT c.name AS "countryName" FROM "Country" c JOIN "CompetitionSeries" s ON s."countryCode"=c.code WHERE c.code=${r.countryCode} AND c."isEnabled" AND s.code=${r.seriesCode} AND s."isEnabled" AND s.kind='NATIONAL' FOR SHARE OF c,s NOWAIT`;
 if(registry.length!==1)return null;
 if(r.stageId===null)return {countryName:registry[0].countryName,stageName:null};
 const stage=await tx.$queryRaw<{stageName:string}[]>`SELECT st.name AS "stageName" FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${r.stageId} AND se.id=${r.seasonId} AND se."seriesCode"=${r.seriesCode} AND se.status='ACTIVE' AND se."isActive" AND st."hostCountryCode"=${r.countryCode} AND NOT st."isDeleted" AND st.status IN ('DRAFT','PUBLISHED','COMPLETED') FOR SHARE OF st,se NOWAIT`;
 return stage.length===1?{countryName:registry[0].countryName,stageName:stage[0].stageName}:null;
}
function withJudge<T>(db:Db,req:Credential,run:(tx:Tx,userId:string)=>Promise<T>){
 return db.$transaction(async tx=>{const actor=await judgeActor(tx,req);return run(tx,actor.user.sub);},{isolationLevel:'ReadCommitted',maxWait:3000,timeout:15000}).catch(translateCountryPartnerAdminConflict);
}
export function readOwnJudgeAssignments(db:Db,req:Credential){
 return withJudge(db,req,async(tx,userId)=>{
  const rows=await tx.$queryRaw<Row[]>`SELECT * FROM (SELECT DISTINCT ON ("assignmentId") *,${timestamp} FROM "CountryJudgeAssignmentOperation" WHERE "userId"=${userId} ORDER BY "assignmentId",generation DESC) heads WHERE kind='ACTIVE_JUDGE_CALENDAR' ORDER BY "countryCode","seriesCode","stageId" NULLS FIRST,"assignmentId" LIMIT 65`;
  if(rows.length>64||rows.some(r=>!validRow(r)||r.userId!==userId))throw stale();const items=[];
  for(const row of rows){const current=await currentJudgeScope(tx,row);if(current)items.push({...project(row),...current,...flags(true)});}
  return {items,...flags(true)};
 });
}
export function readOwnJudgeCalendar(db:Db,req:Credential,assignmentId:unknown){
 if(!uuid(assignmentId))throw invalid();
 return withJudge(db,req,async(tx,userId)=>{
  const row=await byAssignment(tx,assignmentId);if(!row||row.userId!==userId)throw missing();
  const current=await currentJudgeScope(tx,row);if(!current)throw denied();
  // Selection is the verified assignment UUID, never a country supplied by
  // the client nor an aggregation of separate grants into a broader scope.
  const stages=await tx.$queryRaw<{id:string;seasonId:string;seasonName:string;year:number;stageNumber:number;name:string;city:string|null;date:string;status:string}[]>`SELECT st.id,se.id AS "seasonId",se.name AS "seasonName",se.year,st."stageNumber",st.name,st.city,to_char(st.date,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS date,st.status::text
   FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE se."seriesCode"=${row.seriesCode} AND se.status='ACTIVE' AND se."isActive" AND st."hostCountryCode"=${row.countryCode} AND NOT st."isDeleted" AND st.status IN ('PUBLISHED','COMPLETED')
   AND (${row.stageId}::text IS NULL OR (st.id=${row.stageId} AND se.id=${row.seasonId})) ORDER BY st.date,st.id LIMIT 501`;
  if(stages.length>500||stages.some(s=>!isCanonicalStageInstant(s.date)))throw stale();
  return {assignmentId:row.assignmentId,countryCode:row.countryCode,seriesCode:row.seriesCode,stageId:row.stageId,stages,...flags(true)};
 });
}

/** Operational capability: caller already holds stage/registration advisory lock; shared User row prevents concurrent revocation. */
export async function requireCountryJudgeStageAssignment(tx:Tx,req:Credential,assignmentId:unknown,stageId:unknown){
 if(!uuid(assignmentId)||!id(stageId))throw invalid();
 const actor=await judgeActor(tx,req),row=await byAssignment(tx,assignmentId);
 if(!row||row.userId!==actor.user.sub||row.kind!=='ACTIVE_JUDGE_CALENDAR'||row.policyDigest!==countryJudgeV2PolicyDigest()||row.stageId!==null&&row.stageId!==stageId)throw denied();
 const current=await currentJudgeScope(tx,row);if(!current)throw denied();
 const stages=await tx.$queryRaw<{id:string}[]>`SELECT st.id FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${stageId} AND se."seriesCode"=${row.seriesCode} AND se.status='ACTIVE' AND se."isActive" AND st."hostCountryCode"=${row.countryCode} AND st."isDeleted"=false AND st.status='PUBLISHED' AND st."resultsPublishedAt" IS NULL AND (${row.seasonId}::text IS NULL OR se.id=${row.seasonId}) FOR SHARE OF st,se NOWAIT`;
 if(stages.length!==1)throw denied();
 return {actorId:actor.user.sub,assignmentId:row.assignmentId,operationId:row.operationId,receiptDigest:row.receiptDigest,countryCode:row.countryCode,seriesCode:row.seriesCode,stageId};
}
/** Historical exact witness, not a current grant or session. For an independently
 * authorized publication transaction only; revocation never rewrites history. */
export async function readCountryJudgeAssignmentWitness(tx:Tx,operationId:string){
 if(!uuid(operationId))throw invalid();const row=await byOperation(tx,operationId);
 if(!row||row.kind!=='ACTIVE_JUDGE_CALENDAR'||row.policyDigest!==countryJudgeV2PolicyDigest())throw denied();
 return row;
}
