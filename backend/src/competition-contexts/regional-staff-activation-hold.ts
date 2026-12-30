import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {assertCentralLegacyAuthority,isLegacyRawLockConflict,lockLegacyAuthority,requireLockedLegacyActorAndTarget} from '../auth/legacy-authority-lock';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {regionalStaffPolicyDigest} from '../common/regional-staff-activation';
import {isRegionalStaffRole,type RegionalStaffRole} from '../common/regional-staff-role-templates';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {draftCountryCode} from './draft-catalog-validation';

// Operator gate permits recording ONLY a non-authorizing HOLD. Never enable
// this as a runtime activation flag. No grant, mode, role or session mutation.
export const REGIONAL_STAFF_HOLD_GATE='USD_REGIONAL_STAFF_DURABLE_HOLD';
export const REGIONAL_STAFF_HOLD_GATE_VALUE='prepare-hold-v1';
type Db=Pick<PrismaService,'$transaction'>;type Tx=Prisma.TransactionClient;type Actor=AuthenticatedRequest['user'];
type Kind='PREPARED_HOLD'|'CANCELLED_HOLD';
type Scope={role:RegionalStaffRole;countryCode:string;seriesCode:string;stageId:string|null;draftRevision:string;policyDigest:string};
type Input=Scope&{kind:Kind;operationId:string;expectedGeneration:number;previousOperationId:string|null;previousReceiptDigest:string|null};
type Observation={sessionObservationDigest:string;observedSessionCount:number;observedFamilyCount:number};
type Row=Scope&Observation&{operationId:string;userId:string;actorId:string|null;generation:number;kind:Kind;previousOperationId:string|null;previousReceiptDigest:string|null;requestDigest:string;receiptDigest:string;createdAt:Date};
const invalid=()=>new BadRequestException('Укажите точную операцию, назначение, версию и предыдущую квитанцию');
const denied=()=>new ForbiddenException('Подготовка регионального назначения доступна только центральному ADMIN');
const stale=()=>new ConflictException('Назначение или его квитанция изменились. Обновите карточку пользователя.');
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const date=(v:unknown):v is Date=>v instanceof Date&&Number.isFinite(v.getTime());
const scopeTuple=(s:Scope)=>[s.role,s.countryCode,s.seriesCode,s.stageId,s.draftRevision,s.policyDigest];
const sameScope=(a:Scope,b:Scope)=>scopeTuple(a).every((v,i)=>v===scopeTuple(b)[i]);
const sameObservation=(a:Observation,b:Observation)=>a.sessionObservationDigest===b.sessionObservationDigest&&a.observedSessionCount===b.observedSessionCount&&a.observedFamilyCount===b.observedFamilyCount;
const noAuthority={activationAuthorized:false as const,readAuthorized:false as const,writeAuthorized:false as const,sessionRevocationPerformed:false as const};
function exact(value:unknown,keys:readonly string[]){
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const d=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 return Object.fromEntries(keys.map(k=>[k,d[k].value]));
}
export function readRegionalStaffHoldInput(value:unknown):Input{
 const r=exact(value,['kind','operationId','expectedGeneration','previousOperationId','previousReceiptDigest','role','countryCode','seriesCode','stageId','draftRevision','policyDigest']);
 if((r.kind!=='PREPARED_HOLD'&&r.kind!=='CANCELLED_HOLD')||!uuid(r.operationId)||typeof r.expectedGeneration!=='number'||!Number.isSafeInteger(r.expectedGeneration)||r.expectedGeneration<0||r.expectedGeneration>=2147483647||!isRegionalStaffRole(r.role)||typeof r.seriesCode!=='string'||! /^[A-Z][A-Z0-9_-]{1,31}$/.test(r.seriesCode)||r.seriesCode==='INT'||r.stageId!==null&&(!id(r.stageId)||r.role!=='JUDGE')||!uuid(r.draftRevision)||!digest(r.policyDigest))throw invalid();
 const countryCode=draftCountryCode(r.countryCode);
 if((r.seriesCode==='RU')!==(countryCode==='RU')||r.expectedGeneration===0&&(r.previousOperationId!==null||r.previousReceiptDigest!==null||r.kind!=='PREPARED_HOLD')||r.expectedGeneration>0&&(!uuid(r.previousOperationId)||!digest(r.previousReceiptDigest)||r.previousOperationId===r.operationId))throw invalid();
 // Cancellation binds frozen historical policy, not the current release matrix.
 if(r.kind==='PREPARED_HOLD'&&r.policyDigest!==regionalStaffPolicyDigest(r.role,r.stageId as string|null))throw invalid();
 return {kind:r.kind,operationId:r.operationId,expectedGeneration:r.expectedGeneration,previousOperationId:r.previousOperationId as string|null,previousReceiptDigest:r.previousReceiptDigest as string|null,role:r.role,countryCode,seriesCode:r.seriesCode,stageId:r.stageId as string|null,draftRevision:r.draftRevision,policyDigest:r.policyDigest};
}
function assertGate(actor:Actor,userId:unknown):asserts userId is string{
 if(!actor||actor.role!=='ADMIN'||actor.sportAuthorityMode!=='LEGACY_RU'||!id(actor.sub)||actor.sub===userId)throw denied();
 assertCentralLegacyAuthority(actor.sub);
 if(process.env[REGIONAL_STAFF_HOLD_GATE]!==REGIONAL_STAFF_HOLD_GATE_VALUE)throw new ServiceUnavailableException({code:'REGIONAL_STAFF_DURABLE_HOLD_DISABLED',message:'Подготовка регионального назначения отключена'});
 if(!id(userId))throw invalid();
}
function requestDigest(actorId:string,userId:string,r:Input){return hash(['usd-regional-staff-hold-request',1,actorId,userId,r.kind,r.operationId,r.expectedGeneration,r.previousOperationId,r.previousReceiptDigest,scopeTuple(r)]);}
function receiptDigest(r:Omit<Row,'receiptDigest'>){return hash(['usd-regional-staff-hold-receipt',1,r.userId,r.kind,r.operationId,r.generation,r.previousOperationId,r.previousReceiptDigest,scopeTuple(r),r.requestDigest,r.sessionObservationDigest,r.observedSessionCount,r.observedFamilyCount,r.createdAt.toISOString()]);}
function validRow(r:Row|null):r is Row{return !!r&&id(r.userId)&&uuid(r.operationId)&&Number.isSafeInteger(r.generation)&&r.generation>0&&date(r.createdAt)&&digest(r.receiptDigest)&&digest(r.requestDigest)&&digest(r.sessionObservationDigest)&&receiptDigest(r)===r.receiptDigest;}
function project(row:Row,replayed:boolean){return {status:row.kind,preparationCandidate:null,operationId:row.operationId,userId:row.userId,generation:row.generation,previousOperationId:row.previousOperationId,previousReceiptDigest:row.previousReceiptDigest,role:row.role,countryCode:row.countryCode,seriesCode:row.seriesCode,stageId:row.stageId,draftRevision:row.draftRevision,policyDigest:row.policyDigest,receiptDigest:row.receiptDigest,createdAt:row.createdAt.toISOString(),observedSessionCount:row.observedSessionCount,observedFamilyCount:row.observedFamilyCount,sessionObservationDigest:row.sessionObservationDigest,replayed,blocker:'EFFECTIVE_ACTIVATION_NOT_INSTALLED' as const,...noAuthority};}
async function head(tx:Tx,userId:string){const rows=await tx.$queryRaw<Row[]>`SELECT * FROM "RegionalStaffActivationHold" WHERE "userId"=${userId} ORDER BY "generation" DESC LIMIT 1`;if(rows.length>1||rows[0]&&!validRow(rows[0]))throw stale();return rows[0]??null;}
async function byOperation(tx:Tx,operationId:string){const rows=await tx.$queryRaw<Row[]>`SELECT * FROM "RegionalStaffActivationHold" WHERE "operationId"=${operationId}::uuid LIMIT 1`;if(rows.length>1||rows[0]&&!validRow(rows[0]))throw stale();return rows[0]??null;}
function translate(e:unknown):never{
 if(isPrismaWriteConflict(e)||isLegacyRawLockConflict(e)||!!e&&typeof e==='object'&&'code' in e&&['P2002','P2003','P2028'].includes(String(e.code)))throw stale();throw e;
}
async function withTarget<T>(db:Db,actor:Actor,userId:string,run:(tx:Tx)=>Promise<T>):Promise<T>{
 assertGate(actor,userId);
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout = '3000ms'`;
  await lockLegacyAuthority(tx);
  if(!await requireLockedLegacyActorAndTarget(tx,actor.sub,userId))throw new NotFoundException('Пользователь не найден');
  return run(tx);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:10000});}catch(e){return translate(e);}
}
async function requireCurrentDraftAndScope(tx:Tx,userId:string,want:Scope){
 const target=await tx.user.findUnique({where:{id:userId},select:{id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true,customRoleId:true}});
 if(!target||target.id!==userId||target.role!=='PARTICIPANT'||target.sportAuthorityMode!=='LEGACY_RU'||target.customRoleId!==null||target.isActive!==true||!date(target.emailVerifiedAt))throw stale();
 const draft=await tx.regionalStaffAssignmentDraft.findUnique({where:{userId},select:{role:true,countryCode:true,seriesCode:true,stageId:true,revision:true}});
 if(!draft||!sameScope({...draft,draftRevision:draft.revision,policyDigest:regionalStaffPolicyDigest(draft.role,draft.stageId)},want))throw stale();
 // Exact target lineage, no INT host inheritance. All scope locks are NOWAIT
 // after the shared authority gate/sorted User locks to avoid lock inversion.
 if(want.stageId!==null){
  const rows=await tx.$queryRaw<{seriesCode:string;isDeleted:boolean;status:string;seasonStatus:string;seasonActive:boolean;hostCountryCode:string|null}[]>`SELECT COALESCE(se."seriesCode",'RU') AS "seriesCode",st."isDeleted",st.status::text AS status,se.status::text AS "seasonStatus",se."isActive" AS "seasonActive",st."hostCountryCode" FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${want.stageId} FOR SHARE OF st,se NOWAIT`;
  if(rows.length!==1||rows[0].seriesCode!==want.seriesCode||rows[0].isDeleted!==false||rows[0].status!=='PUBLISHED'||rows[0].seasonStatus!=='ACTIVE'||rows[0].seasonActive!==true||rows[0].hostCountryCode!==want.countryCode)throw stale();
 }
 const countries=await tx.$queryRaw<{code:string;enabled:boolean}[]>`SELECT code,"isEnabled" AS enabled FROM "Country" WHERE code=${want.countryCode} FOR SHARE NOWAIT`;
 if(countries.length!==1||countries[0].code!==want.countryCode||countries[0].enabled!==true)throw stale();
 const series=await tx.$queryRaw<{code:string;kind:string;countryCode:string|null;enabled:boolean}[]>`SELECT code,kind::text AS kind,"countryCode","isEnabled" AS enabled FROM "CompetitionSeries" WHERE code=${want.seriesCode} FOR SHARE NOWAIT`;
 if(series.length!==1||series[0].code!==want.seriesCode||series[0].countryCode!==want.countryCode||series[0].kind!=='NATIONAL'||series[0].enabled!==true)throw stale();
 const [inventory]=await tx.$queryRaw<{granted:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=${userId}) OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=${userId}) AS granted`;
 if(inventory?.granted!==false)throw stale();
}
async function observeSessions(tx:Tx,userId:string):Promise<Observation>{
 // Issuers take a User SHARE lock first; administrative target NO KEY UPDATE
 // excludes them. NOWAIT here also prevents inversion with family logout.
 // Hash all unrevoked opaque identity/expiry (including expired rows) only; never fetch token hashes or mutate rows.
 const rows=await tx.$queryRaw<{id:string;familyId:string;expiresAt:Date}[]>`SELECT id,"familyId","expiresAt" FROM "RefreshSession" WHERE "userId"=${userId} AND "revokedAt" IS NULL ORDER BY id LIMIT 1001 FOR SHARE NOWAIT`;
 if(rows.length>1000||rows.some(r=>typeof r.id!=='string'||!r.id||typeof r.familyId!=='string'||!r.familyId||!date(r.expiresAt)))throw stale();
 return {sessionObservationDigest:hash(['usd-regional-staff-session-observation',1,userId,rows.map(r=>[r.id,r.familyId,r.expiresAt.toISOString()])]),observedSessionCount:rows.length,observedFamilyCount:new Set(rows.map(r=>r.familyId)).size};
}
/** Durable administrative HOLD transaction; generation is ledger CAS, not an
 * access-token generation. No runtime authorization or session revocation. */
export function writeRegionalStaffActivationHold(db:Db,actor:Actor,userId:string,value:unknown){
 assertGate(actor,userId);const input=readRegionalStaffHoldInput(value);const reqDigest=requestDigest(actor.sub,userId,input);
 return withTarget(db,actor,userId,async tx=>{
  const current=await head(tx,userId),priorOperation=await byOperation(tx,input.operationId);
  if(priorOperation){
   if(priorOperation.userId!==userId||priorOperation.actorId!==actor.sub||priorOperation.requestDigest!==reqDigest||current?.receiptDigest!==priorOperation.receiptDigest)throw stale();
   if(priorOperation.kind==='PREPARED_HOLD'){
    await requireCurrentDraftAndScope(tx,userId,priorOperation);
    if(!sameObservation(priorOperation,await observeSessions(tx,userId)))throw stale();
   }
   return project(priorOperation,true);
  }
  if((current?.generation??0)!==input.expectedGeneration||(current?.operationId??null)!==input.previousOperationId||(current?.receiptDigest??null)!==input.previousReceiptDigest||current?.kind===input.kind)throw stale();
  if(input.kind==='PREPARED_HOLD')await requireCurrentDraftAndScope(tx,userId,input);
  else if(!current||current.kind!=='PREPARED_HOLD'||!sameScope(current,input))throw stale();
  // Cancellation remains available even if the draft/target eligibility or
  // scope changed; it only terminates a historical HOLD, never raises rights.
  // Carry forward frozen preparation observation; cancellation must not be
  // blocked by more than 1000 unrevoked sessions or a busy session family.
  const observation=input.kind==='PREPARED_HOLD'?await observeSessions(tx,userId):{sessionObservationDigest:current!.sessionObservationDigest,observedSessionCount:current!.observedSessionCount,observedFamilyCount:current!.observedFamilyCount};
  const now=new Date();const body={...input,...observation,userId,actorId:actor.sub,generation:input.expectedGeneration+1,requestDigest:reqDigest,createdAt:now};
  const persistedDigest=receiptDigest(body);
  const count=await tx.$executeRaw`INSERT INTO "RegionalStaffActivationHold" ("operationId","userId","actorId","generation","kind","previousOperationId","previousReceiptDigest","role","countryCode","seriesCode","stageId","draftRevision","policyDigest","requestDigest","sessionObservationDigest","observedSessionCount","observedFamilyCount","receiptDigest","createdAt") VALUES (${input.operationId}::uuid,${userId},${actor.sub},${body.generation},${input.kind}::"RegionalStaffActivationHoldKind",${input.previousOperationId}::uuid,${input.previousReceiptDigest},${input.role}::"RegionalStaffDraftRole",${input.countryCode},${input.seriesCode},${input.stageId},${input.draftRevision}::uuid,${input.policyDigest},${reqDigest},${observation.sessionObservationDigest},${observation.observedSessionCount},${observation.observedFamilyCount},${persistedDigest},${now})`;
  const saved=await head(tx,userId);
  if(count!==1||!saved||saved.operationId!==input.operationId||saved.receiptDigest!==persistedDigest)throw stale();
  // Audit + receipt commit together. No raw session identities, no token data.
  await tx.auditLog.create({data:{userId:actor.sub,action:input.kind==='PREPARED_HOLD'?'REGIONAL_STAFF_ACTIVATION_HOLD_PREPARED':'REGIONAL_STAFF_ACTIVATION_HOLD_CANCELLED',entity:'User',entityId:userId,metadata:{operationId:saved.operationId,generation:saved.generation,receiptDigest:saved.receiptDigest,draftRevision:saved.draftRevision,policyDigest:saved.policyDigest,scope:{role:saved.role,countryCode:saved.countryCode,seriesCode:saved.seriesCode,stageId:saved.stageId},...noAuthority}}});
  return project(saved,false);
 });
}
async function preparationCandidate(tx:Tx,userId:string):Promise<Scope|null>{
 const draft=await tx.regionalStaffAssignmentDraft.findUnique({where:{userId},select:{role:true,countryCode:true,seriesCode:true,stageId:true,revision:true}});
 if(!draft)return null;
 const candidate={role:draft.role,countryCode:draft.countryCode,seriesCode:draft.seriesCode,stageId:draft.stageId,draftRevision:draft.revision,policyDigest:regionalStaffPolicyDigest(draft.role,draft.stageId)};
 try{await requireCurrentDraftAndScope(tx,userId,candidate);return candidate;}catch(e){if(e instanceof ConflictException)return null;throw e;}
}
/** Independently re-read current durable head and fresh target/scope/sessions;
 * a stale preparation is never presented as current-ready. Cancelled HOLD
 * receipts remain terminal history, regardless of later unrelated changes. */
export function readCurrentRegionalStaffActivationHold(db:Db,actor:Actor,userId:string){
 return withTarget(db,actor,userId,async tx=>{
  const current=await head(tx,userId);
  if(!current)return {status:'NONE' as const,preparationCandidate:await preparationCandidate(tx,userId),...noAuthority};
  if(current.kind==='PREPARED_HOLD'){
   try{await requireCurrentDraftAndScope(tx,userId,current);if(!sameObservation(current,await observeSessions(tx,userId)))throw stale();}
   catch(e){if(e instanceof ConflictException)return {...project(current,false),status:'STALE_HOLD' as const};throw e;}
  }
  return {...project(current,false),preparationCandidate:current.kind==='CANCELLED_HOLD'?await preparationCandidate(tx,userId):null};
 });
}

/** Internal exact prepared receipt reader for the separately gated calendar
 * authority release. Not an entitlement; caller holds canonical User lock. */
export async function currentPreparedRegionalStaffHold(tx:Tx,userId:string,requireOriginalTarget:boolean){
 const current=await head(tx,userId);
 if(!current||current.kind!=='PREPARED_HOLD')throw stale();
 if(requireOriginalTarget){await requireCurrentDraftAndScope(tx,userId,current);if(!sameObservation(current,await observeSessions(tx,userId)))throw stale();}
 return {operationId:current.operationId,receiptDigest:current.receiptDigest,role:current.role,countryCode:current.countryCode,seriesCode:current.seriesCode,stageId:current.stageId,draftRevision:current.draftRevision,policyDigest:current.policyDigest};
}


export type HistoricalActivationHold=Row;
export const validHistoricalActivationHold=validRow;
export const historicalActivationHoldRequestDigest=requestDigest;
