import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException,UnauthorizedException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {assertCentralLegacyAuthority,lockLegacyAuthority,requireLockedLegacyActorAndTarget,isLegacyRawLockConflict} from '../auth/legacy-authority-lock';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {isRegionalStaffRole,type RegionalStaffRole} from '../common/regional-staff-role-templates';
import {regionalStaffPolicyDigest} from '../common/regional-staff-activation';
import {readReleaseInfo} from '../release-info';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {currentPreparedRegionalStaffHold} from './regional-staff-activation-hold';
import {draftCountryCode} from './draft-catalog-validation';

export const REGIONAL_STAFF_READ_GATE='USD_REGIONAL_STAFF_ACTIVE_READ';
export const REGIONAL_STAFF_READ_GATE_VALUE='active-readonly-v1';
export const REGIONAL_STAFF_READ_RELEASE='USD_REGIONAL_STAFF_ACTIVE_READ_RELEASE_SHA';
const capability='NATIONAL_CALENDAR_READ_ONLY_V1' as const;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const release=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const date=(v:unknown):v is Date=>v instanceof Date&&Number.isFinite(v.getTime());
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const denied=()=>new ForbiddenException('Региональный календарь недоступен');const invalid=()=>new BadRequestException('Укажите точную операцию, подготовку и версию полномочий');const stale=()=>new ConflictException('Подготовка или полномочия изменились. Обновите карточку пользователя.');
type Db=Pick<PrismaService,'$transaction'>;type Tx=Prisma.TransactionClient;
type Credential=Pick<AuthenticatedRequest,'user'|'authenticatedSessionFamilyId'|'authenticatedAccessExpiresAt'>;
type Scope={role:RegionalStaffRole;countryCode:string;seriesCode:string;stageId:string|null;draftRevision:string};
type Kind='ACTIVE_READ_ONLY'|'REVOKED_READ_ONLY';
type Input={kind:Kind;operationId:string;expectedGeneration:0|1;previousOperationId:string|null;previousReceiptDigest:string|null;holdOperationId:string;holdReceiptDigest:string;draftRevision:string;readPolicyDigest:string};
type Row=Scope&{kind:Kind;operationId:string;userId:string;actorId:string|null;generation:number;previousOperationId:string|null;previousReceiptDigest:string|null;holdOperationId:string;holdReceiptDigest:string;readPolicyDigest:string;activationReleaseSha:string;requestDigest:string;revokedSessionCount:number;receiptDigest:string;createdAt:Date};
const scopeTuple=(s:Scope)=>[s.role,s.countryCode,s.seriesCode,s.stageId,s.draftRevision];
const sameScope=(a:Scope,b:Scope)=>scopeTuple(a).every((v,i)=>v===scopeTuple(b)[i]);
/** Closed, narrow semantic policy. Do not reuse the much broader planning
 * template: neither partner draft mutations nor judge registration/inspection/
 * results are afforded by this calendar-only grant. */
export function regionalStaffCalendarReadPolicyDigest(role:RegionalStaffRole,stageId:string|null){
 if(!isRegionalStaffRole(role)||stageId!==null&&(!id(stageId)||role!=='JUDGE'))throw invalid();
 return hash(['usd-regional-staff-calendar-read-policy',1,role,stageId===null?'COUNTRY':'EXACT_STAGE',capability,['PUBLISHED','COMPLETED'],['ACTIVE_SEASON','EXPLICIT_NATIONAL_HOST','NO_LEGACY_NULL_SERIES','NO_PERSONAL_OR_FINANCIAL_DATA','NO_WRITE']]);
}
function enabledReleaseRevision():string|null{
 if(process.env.USD_VENUE_LAN_MODE==='true')return null;
 const revision=readReleaseInfo().revision;
 return process.env[REGIONAL_STAFF_READ_GATE]===REGIONAL_STAFF_READ_GATE_VALUE&&release(revision)&&process.env[REGIONAL_STAFF_READ_RELEASE]===revision?revision:null;
}
function operatorGate(){
 if(process.env.USD_VENUE_LAN_MODE==='true')throw denied();
 const revision=enabledReleaseRevision();
 if(!revision)throw new ServiceUnavailableException({code:'REGIONAL_STAFF_ACTIVE_READ_DISABLED',message:'Региональный календарь отключён'});
 return revision;
}
function exact(value:unknown,keys:readonly string[]){if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();const d=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();return Object.fromEntries(keys.map(k=>[k,d[k].value]));}
export function readRegionalStaffCalendarAuthorityInput(value:unknown):Input{
 const r=exact(value,['kind','operationId','expectedGeneration','previousOperationId','previousReceiptDigest','holdOperationId','holdReceiptDigest','draftRevision','readPolicyDigest']);
 if((r.kind!=='ACTIVE_READ_ONLY'&&r.kind!=='REVOKED_READ_ONLY')||!uuid(r.operationId)||!uuid(r.holdOperationId)||!digest(r.holdReceiptDigest)||!uuid(r.draftRevision)||!digest(r.readPolicyDigest)||r.kind==='ACTIVE_READ_ONLY'&&(r.expectedGeneration!==0||r.previousOperationId!==null||r.previousReceiptDigest!==null)||r.kind==='REVOKED_READ_ONLY'&&(r.expectedGeneration!==1||!uuid(r.previousOperationId)||!digest(r.previousReceiptDigest)||r.previousOperationId===r.operationId))throw invalid();
 return r as Input;
}
function credential(req:Credential){const u=req?.user, family=req?.authenticatedSessionFamilyId, expiry=req?.authenticatedAccessExpiresAt;if(!u||!id(u.sub)||!id(family)||!Number.isSafeInteger(expiry)||expiry!<=Date.now())throw new UnauthorizedException('Сеанс недействителен');return {user:u,familyId:family,expiry:expiry!};}
async function freshSession(tx:Tx,c:ReturnType<typeof credential>){
 if(c.expiry<=Date.now())throw new UnauthorizedException('Сеанс завершён');
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "RefreshSession" WHERE "userId"=${c.user.sub} AND "familyId"=${c.familyId} AND "revokedAt" IS NULL AND "expiresAt">${new Date()} ORDER BY id LIMIT 2 FOR SHARE NOWAIT`;
 if(rows.length!==1||!id(rows[0].id))throw new UnauthorizedException('Сеанс завершён');
}
function translate(e:unknown):never{if(isPrismaWriteConflict(e)||isLegacyRawLockConflict(e)||!!e&&typeof e==='object'&&'code' in e&&['P2002','P2003','P2028'].includes(String(e.code)))throw stale();throw e;}
const requestDigest=(actorId:string,userId:string,input:Input)=>hash(['usd-regional-calendar-read-request',1,actorId,userId,input.kind,input.operationId,input.expectedGeneration,input.previousOperationId,input.previousReceiptDigest,input.holdOperationId,input.holdReceiptDigest,input.draftRevision,input.readPolicyDigest]);
const receiptDigest=(r:Omit<Row,'receiptDigest'>)=>hash(['usd-regional-calendar-read-receipt',1,r.userId,r.kind,r.operationId,r.generation,r.previousOperationId,r.previousReceiptDigest,r.holdOperationId,r.holdReceiptDigest,scopeTuple(r),r.readPolicyDigest,r.activationReleaseSha,r.requestDigest,r.revokedSessionCount,r.createdAt.toISOString()]);
function validRow(r:Row|null):r is Row{return !!r&&uuid(r.operationId)&&id(r.userId)&&date(r.createdAt)&&digest(r.receiptDigest)&&digest(r.requestDigest)&&digest(r.readPolicyDigest)&&release(r.activationReleaseSha)&&Number.isSafeInteger(r.revokedSessionCount)&&r.revokedSessionCount>=0&&receiptDigest(r)===r.receiptDigest;}
async function head(tx:Tx,userId:string){const rows=await tx.$queryRaw<Row[]>`SELECT * FROM "RegionalStaffReadAuthority" WHERE "userId"=${userId} ORDER BY "generation" DESC LIMIT 1`;if(rows.length>1||rows[0]&&!validRow(rows[0]))throw stale();return rows[0]??null;}
async function byOperation(tx:Tx,operationId:string){const rows=await tx.$queryRaw<Row[]>`SELECT * FROM "RegionalStaffReadAuthority" WHERE "operationId"=${operationId}::uuid LIMIT 1`;if(rows.length>1||rows[0]&&!validRow(rows[0]))throw stale();return rows[0]??null;}
function project(row:Row,replayed:boolean){return {status:row.kind,operationId:row.operationId,generation:row.generation,previousOperationId:row.previousOperationId,previousReceiptDigest:row.previousReceiptDigest,holdOperationId:row.holdOperationId,holdReceiptDigest:row.holdReceiptDigest,role:row.role,countryCode:row.countryCode,seriesCode:row.seriesCode,stageId:row.stageId,draftRevision:row.draftRevision,readPolicyDigest:row.readPolicyDigest,activationReleaseSha:row.activationReleaseSha,receiptDigest:row.receiptDigest,createdAt:row.createdAt.toISOString(),revokedSessionCount:row.revokedSessionCount,replayed,capability,writeAuthorized:false as const,globalAuthority:false as const};}
async function withAdmin<T>(db:Db,req:Credential,targetId:string,run:(tx:Tx,c:ReturnType<typeof credential>)=>Promise<T>):Promise<T>{
 const c=credential(req);if(c.user.role!=='ADMIN'||c.user.sportAuthorityMode!=='LEGACY_RU'||c.user.sub===targetId)throw denied();assertCentralLegacyAuthority(c.user.sub);if(!id(targetId))throw invalid();
 try{return await db.$transaction(async tx=>{await tx.$executeRaw`SET LOCAL lock_timeout = '3000ms'`;await lockLegacyAuthority(tx);if(!await requireLockedLegacyActorAndTarget(tx,c.user.sub,targetId))throw new NotFoundException('Пользователь не найден');await freshSession(tx,c);return run(tx,c);},{isolationLevel:'ReadCommitted',maxWait:3000,timeout:10000});}catch(e){return translate(e);}
}
async function noGrantInventory(tx:Tx,userId:string){const [row]=await tx.$queryRaw<{granted:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=${userId}) OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=${userId}) AS granted`;if(row?.granted!==false)throw denied();}
async function lockExactRegistry(tx:Tx,s:Scope){
 if(!isRegionalStaffRole(s.role)||draftCountryCode(s.countryCode)!==s.countryCode||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(s.seriesCode)||s.seriesCode==='INT'||(s.seriesCode==='RU')!==(s.countryCode==='RU'))throw denied();
 const country=await tx.$queryRaw<{code:string}[]>`SELECT code FROM "Country" WHERE code=${s.countryCode} AND "isEnabled"=true FOR SHARE NOWAIT`;
 const series=await tx.$queryRaw<{code:string}[]>`SELECT code FROM "CompetitionSeries" WHERE code=${s.seriesCode} AND "countryCode"=${s.countryCode} AND kind='NATIONAL' AND "isEnabled"=true FOR SHARE NOWAIT`;
 if(country.length!==1||series.length!==1)throw denied();
}
async function exactStage(tx:Tx,s:Scope,activation:boolean){if(s.stageId===null)return;const rows=await tx.$queryRaw<{id:string;status:string}[]>`SELECT st.id,st.status::text AS status FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${s.stageId} AND se."seriesCode"=${s.seriesCode} AND se.status='ACTIVE' AND se."isActive"=true AND st."hostCountryCode"=${s.countryCode} AND st."isDeleted"=false AND st.status IN ('PUBLISHED','COMPLETED') FOR SHARE OF st,se NOWAIT`;if(rows.length!==1||rows[0].id!==s.stageId||activation&&rows[0].status!=='PUBLISHED')throw denied();}
async function prepared(tx:Tx,userId:string){const hold=await currentPreparedRegionalStaffHold(tx,userId,true);await lockExactRegistry(tx,hold);await exactStage(tx,hold,true);return {...hold,readPolicyDigest:regionalStaffCalendarReadPolicyDigest(hold.role,hold.stageId)};}
function matchesInput(row:Pick<Row,'holdOperationId'|'holdReceiptDigest'|'draftRevision'|'readPolicyDigest'>,input:Input){return row.holdOperationId===input.holdOperationId&&row.holdReceiptDigest===input.holdReceiptDigest&&row.draftRevision===input.draftRevision&&row.readPolicyDigest===input.readPolicyDigest;}
async function revokeAllRefreshSessions(tx:Tx,userId:string){const result=await tx.refreshSession.updateMany({where:{userId,revokedAt:null},data:{revokedAt:new Date()}});if(!Number.isSafeInteger(result.count)||result.count<0||await tx.refreshSession.count({where:{userId,revokedAt:null}})!==0)throw stale();return result.count;}
async function marker(tx:Tx,userId:string){const rows=await tx.$queryRaw<{marker:string|null}[]>`SELECT "regionalReadAuthorityRevision"::text AS marker FROM "User" WHERE id=${userId}`;if(rows.length!==1)throw stale();return rows[0].marker;}
/** Explicit central administration only. One activation, terminal revoke; no
 * Role row/global permissions/grants are created. No automatic LEGACY restore. */
export function writeRegionalStaffCalendarAuthority(db:Db,req:Credential,userId:string,value:unknown){
 const input=readRegionalStaffCalendarAuthorityInput(value);
 return withAdmin(db,req,userId,async(tx,c)=>{
  const revision=input.kind==='ACTIVE_READ_ONLY'?operatorGate():null;
  const current=await head(tx,userId),prior=await byOperation(tx,input.operationId),reqHash=requestDigest(c.user.sub,userId,input);
  if(prior){if(prior.userId!==userId||prior.actorId!==c.user.sub||prior.requestDigest!==reqHash||current?.receiptDigest!==prior.receiptDigest)throw stale();return {...project(prior,true),currentReadAuthority:'NOT_EVALUATED' as const,releaseEnabled:enabledReleaseRevision()!==null};}
  if((current?.generation??0)!==input.expectedGeneration||(current?.operationId??null)!==input.previousOperationId||(current?.receiptDigest??null)!==input.previousReceiptDigest)throw stale();
  let scope:Scope,activationReleaseSha:string;
  if(input.kind==='ACTIVE_READ_ONLY'){
   if(current||await marker(tx,userId)!==null)throw stale();const hold=await prepared(tx,userId);
   if(!matchesInput({holdOperationId:hold.operationId,holdReceiptDigest:hold.receiptDigest,draftRevision:hold.draftRevision,readPolicyDigest:hold.readPolicyDigest},input))throw stale();scope=hold;activationReleaseSha=revision!;
  }else{if(!current||current.kind!=='ACTIVE_READ_ONLY'||!matchesInput(current,input))throw stale();scope=current;activationReleaseSha=current.activationReleaseSha;}
  const revokedSessionCount=await revokeAllRefreshSessions(tx,userId),now=new Date();
  const receipt:Omit<Row,'receiptDigest'>={kind:input.kind,operationId:input.operationId,userId,actorId:c.user.sub,generation:input.expectedGeneration+1,previousOperationId:input.previousOperationId,previousReceiptDigest:input.previousReceiptDigest,holdOperationId:input.holdOperationId,holdReceiptDigest:input.holdReceiptDigest,role:scope.role,countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageId:scope.stageId,draftRevision:scope.draftRevision,readPolicyDigest:input.readPolicyDigest,activationReleaseSha,requestDigest:reqHash,revokedSessionCount,createdAt:now};
  const receiptHash=receiptDigest(receipt);
  const count=await tx.$executeRaw`INSERT INTO "RegionalStaffReadAuthority" ("operationId","userId","actorId","generation","kind","previousOperationId","previousReceiptDigest","holdOperationId","holdReceiptDigest","role","countryCode","seriesCode","stageId","draftRevision","readPolicyDigest","activationReleaseSha","requestDigest","revokedSessionCount","receiptDigest","createdAt") VALUES (${input.operationId}::uuid,${userId},${c.user.sub},${receipt.generation},${input.kind}::"RegionalStaffReadAuthorityKind",${input.previousOperationId}::uuid,${input.previousReceiptDigest},${input.holdOperationId}::uuid,${input.holdReceiptDigest},${scope.role}::"RegionalStaffDraftRole",${scope.countryCode},${scope.seriesCode},${scope.stageId},${scope.draftRevision}::uuid,${input.readPolicyDigest},${activationReleaseSha},${reqHash},${revokedSessionCount},${receiptHash},${now})`;
  const changed=input.kind==='ACTIVE_READ_ONLY'?await tx.$executeRaw`UPDATE "User" SET "sportAuthorityMode"='SCOPED',"regionalReadAuthorityRevision"=${input.operationId}::uuid,"updatedAt"=${now} WHERE id=${userId} AND "sportAuthorityMode"='LEGACY_RU' AND role='PARTICIPANT' AND "customRoleId" IS NULL AND "regionalReadAuthorityRevision" IS NULL AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL`:await tx.$executeRaw`UPDATE "User" SET "regionalReadAuthorityRevision"=NULL,"updatedAt"=${now} WHERE id=${userId}`;
  const saved=await head(tx,userId);
  if(count!==1||changed!==1||!saved||saved.operationId!==input.operationId||saved.receiptDigest!==receiptHash||await marker(tx,userId)!==(input.kind==='ACTIVE_READ_ONLY'?input.operationId:null))throw stale();
  await tx.auditLog.create({data:{userId:c.user.sub,action:input.kind==='ACTIVE_READ_ONLY'?'REGIONAL_STAFF_READ_AUTHORITY_ACTIVATED':'REGIONAL_STAFF_READ_AUTHORITY_REVOKED',entity:'User',entityId:userId,metadata:{operationId:saved.operationId,generation:saved.generation,receiptDigest:saved.receiptDigest,holdReceiptDigest:saved.holdReceiptDigest,capability,revokedSessionCount,writeAuthorized:false,globalAuthority:false}}});
  return {...project(saved,false),currentReadAuthority:'NOT_EVALUATED' as const,releaseEnabled:enabledReleaseRevision()!==null};
 });
}
async function validateCurrentScope(tx:Tx,userId:string,row:Row){
 if(row.kind!=='ACTIVE_READ_ONLY'||row.generation!==1||await marker(tx,userId)!==row.operationId||regionalStaffCalendarReadPolicyDigest(row.role,row.stageId)!==row.readPolicyDigest)throw denied();
 const hold=await currentPreparedRegionalStaffHold(tx,userId,false);if(hold.operationId!==row.holdOperationId||hold.receiptDigest!==row.holdReceiptDigest||!sameScope(hold,row)||hold.policyDigest!==regionalStaffPolicyDigest(row.role,row.stageId))throw denied();
 const draft=await tx.regionalStaffAssignmentDraft.findUnique({where:{userId},select:{role:true,countryCode:true,seriesCode:true,stageId:true,revision:true}});if(!draft||!sameScope({...draft,draftRevision:draft.revision},row))throw denied();
 await noGrantInventory(tx,userId);await lockExactRegistry(tx,row);await exactStage(tx,row,false);
}
async function evaluateStoredReadEligibility(tx:Tx,userId:string,current:Row):Promise<'ELIGIBLE'|'STALE'|'REVOKED'>{
 if(current.kind==='REVOKED_READ_ONLY')return 'REVOKED';
 const subject=await tx.user.findUnique({where:{id:userId},select:{id:true,role:true,sportAuthorityMode:true,customRoleId:true,isActive:true,emailVerifiedAt:true}});
 if(!subject||subject.role!=='PARTICIPANT'||subject.sportAuthorityMode!=='SCOPED'||subject.customRoleId!==null||subject.isActive!==true||!date(subject.emailVerifiedAt))return 'STALE';
 try{await validateCurrentScope(tx,userId,current);return 'ELIGIBLE';}catch(e){if(e instanceof ConflictException||e instanceof ForbiddenException)return 'STALE';throw e;}
}
export function readRegionalStaffCalendarAuthority(db:Db,req:Credential,userId:string){return withAdmin(db,req,userId,async tx=>{
 const releaseEnabled=enabledReleaseRevision()!==null,current=await head(tx,userId);
 if(current)return {...project(current,false),releaseEnabled,currentReadAuthority:!releaseEnabled&&current.kind==='ACTIVE_READ_ONLY'?'DISABLED' as const:await evaluateStoredReadEligibility(tx,userId,current),preparation:null};
 const empty={status:'NONE' as const,releaseEnabled,preparation:null,writeAuthorized:false as const,globalAuthority:false as const};
 if(!releaseEnabled)return empty;
 try{const hold=await prepared(tx,userId);return {...empty,preparation:{holdOperationId:hold.operationId,holdReceiptDigest:hold.receiptDigest,draftRevision:hold.draftRevision,readPolicyDigest:hold.readPolicyDigest,role:hold.role,countryCode:hold.countryCode,seriesCode:hold.seriesCode,stageId:hold.stageId}};}catch(e){if(e instanceof ConflictException||e instanceof ForbiddenException)return empty;throw e;}
});}
/** Only positive runtime authority in this slice. No client-selected scope.
 * Hold the User/session and registry/target rows; logout/activation/revocation
 * linearize at those locks. Output is bounded and contains no participant,
 * result, registration, fee or private data. */
export async function readAuthorizedRegionalStaffCalendar(db:Db,req:Credential){
 operatorGate();const c=credential(req);if(c.user.role!=='PARTICIPANT'||c.user.sportAuthorityMode!=='SCOPED'||c.user.customRoleId)throw denied();
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout = '3000ms'`;
  const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${c.user.sub} AND role='PARTICIPANT' AND "sportAuthorityMode"='SCOPED' AND "customRoleId" IS NULL AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
  if(rows.length!==1||rows[0].id!==c.user.sub)throw denied();await freshSession(tx,c);
  const current=await head(tx,c.user.sub);if(!current)throw denied();await validateCurrentScope(tx,c.user.sub,current);
  const stages=await tx.$queryRaw<{id:string;seasonId:string;seasonName:string;year:number;stageNumber:number;name:string;city:string|null;date:Date;status:string}[]>`SELECT st.id,se.id AS "seasonId",se.name AS "seasonName",se.year,st."stageNumber",st.name,st.city,st.date,st.status::text AS status FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE se."seriesCode"=${current.seriesCode} AND se.status='ACTIVE' AND se."isActive"=true AND st."hostCountryCode"=${current.countryCode} AND st."isDeleted"=false AND st.status IN ('PUBLISHED','COMPLETED') AND (${current.stageId}::text IS NULL OR st.id=${current.stageId}) ORDER BY st.date ASC,st.id ASC LIMIT 501`;
  if(stages.length>500||current.stageId!==null&&(stages.length!==1||stages[0].id!==current.stageId))throw denied();
  return {capability,role:current.role,countryCode:current.countryCode,seriesCode:current.seriesCode,stageId:current.stageId,readAuthorized:true as const,writeAuthorized:false as const,globalAuthority:false as const,stages:stages.map(st=>({id:st.id,seasonId:st.seasonId,seasonName:st.seasonName,year:st.year,stageNumber:st.stageNumber,name:st.name,city:st.city,date:st.date.toISOString(),status:st.status}))};
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:10000});}catch(e){if(e instanceof UnauthorizedException)throw e;throw denied();}
}

/** Internal composition boundary for a separately gated, explicit operation
 * capability. A calendar receipt alone does not grant any write. The caller
 * must verify its own immutable capability receipt and canonical target in
 * the same transaction. These functions are not mounted as API routes. */
export type RegionalCalendarCredential=Credential;
export type RegionalCalendarAuthorityScope=Scope&{operationId:string;receiptDigest:string};
export function requireRegionalCalendarRelease(){return operatorGate();}
export function withRegionalCalendarAdministrator<T>(db:Db,req:Credential,targetId:string,run:(tx:Tx,c:ReturnType<typeof credential>)=>Promise<T>){return withAdmin(db,req,targetId,run);}
export function revokeRegionalStaffRefreshSessions(tx:Tx,userId:string){return revokeAllRefreshSessions(tx,userId);}
async function currentCalendarScope(tx:Tx,userId:string):Promise<RegionalCalendarAuthorityScope>{
 const current=await head(tx,userId);if(!current)throw denied();await validateCurrentScope(tx,userId,current);
 return {operationId:current.operationId,receiptDigest:current.receiptDigest,role:current.role,countryCode:current.countryCode,seriesCode:current.seriesCode,stageId:current.stageId,draftRevision:current.draftRevision};
}
export async function requireCalendarSubjectForCapabilityAdmin(tx:Tx,userId:string){
 // Caller holds target NO KEY UPDATE under the central authority protocol.
 const row=await tx.user.findUnique({where:{id:userId},select:{id:true,role:true,sportAuthorityMode:true,customRoleId:true,isActive:true,emailVerifiedAt:true}});
 if(!row||row.id!==userId||row.role!=='PARTICIPANT'||row.sportAuthorityMode!=='SCOPED'||row.customRoleId!==null||row.isActive!==true||!date(row.emailVerifiedAt))throw denied();
 return currentCalendarScope(tx,userId);
}
export async function requireAuthenticatedCalendarSubjectForCapability(tx:Tx,req:Credential){
 operatorGate();const c=credential(req);if(c.user.role!=='PARTICIPANT'||c.user.sportAuthorityMode!=='SCOPED'||c.user.customRoleId)throw denied();
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${c.user.sub} AND role='PARTICIPANT' AND "sportAuthorityMode"='SCOPED' AND "customRoleId" IS NULL AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL FOR SHARE NOWAIT`;
 if(rows.length!==1||rows[0].id!==c.user.sub)throw denied();await freshSession(tx,c);
 return {actorId:c.user.sub,authority:await currentCalendarScope(tx,c.user.sub)};
}

/** Shared transaction-bound authentication only. Calendar receipt is an
 * identity prerequisite, never a grant of a different capability. */
export const readRegionalStaffCredential=credential;
export const assertFreshRegionalStaffCredential=freshSession;
export const withRegionalStaffCentralAdmin=withAdmin;
export async function currentPartnerCalendarIdentity(tx:Tx,userId:string){
 operatorGate();
 const subject=await tx.user.findUnique({where:{id:userId},select:{id:true,role:true,sportAuthorityMode:true,customRoleId:true,isActive:true,emailVerifiedAt:true}});
 if(!subject||subject.id!==userId||subject.role!=='PARTICIPANT'||subject.sportAuthorityMode!=='SCOPED'||subject.customRoleId!==null||subject.isActive!==true||!date(subject.emailVerifiedAt))throw denied();
 const current=await head(tx,userId);
 if(!current||current.role!=='PARTNER'||current.stageId!==null||current.seriesCode==='RU'||current.countryCode==='RU')throw denied();
 await validateCurrentScope(tx,userId,current);
 return {calendarOperationId:current.operationId,calendarReceiptDigest:current.receiptDigest,countryCode:current.countryCode,seriesCode:current.seriesCode,draftRevision:current.draftRevision};
}

/** Queue-only central administration, no fake target and no write authority. */
export async function withPartnerProposalCentralRead<T>(db:Db,req:Credential,run:(tx:Tx)=>Promise<T>){
 const c=credential(req);if(c.user.role!=='ADMIN'||c.user.sportAuthorityMode!=='LEGACY_RU'||c.user.customRoleId)throw denied();assertCentralLegacyAuthority(c.user.sub);
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;
  const admin=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${c.user.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "customRoleId" IS NULL AND "isActive" AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
  if(admin.length!==1||admin[0].id!==c.user.sub)throw denied();await freshSession(tx,c);return run(tx);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:10000});
}


export type HistoricalCalendarGrant=Row;
export const validHistoricalCalendarGrant=validRow;
export const historicalCalendarGrantRequestDigest=requestDigest;
