import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {isLegacyRawLockConflict,lockLegacyAuthority} from '../auth/legacy-authority-lock';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {readReleaseInfo} from '../release-info';
import {assertFreshRegionalStaffCredential,currentPartnerCalendarIdentity,readRegionalStaffCredential,withRegionalStaffCentralAdmin} from './regional-staff-active-read';
import {isCanonicalStageInstant} from './stage-draft-revision';

export const COUNTRY_PARTNER_ADMIN_CAPABILITY='OWN_NATIONAL_STAGE_ADMIN_V1' as const;
export const COUNTRY_PARTNER_ADMIN_GATE='USD_PARTNER_NATIONAL_STAGE_ADMIN_RELEASE';
export const COUNTRY_PARTNER_ADMIN_GATE_VALUE='partner-national-stage-admin-v1';
export const COUNTRY_PARTNER_ADMIN_RELEASE_SHA='USD_PARTNER_NATIONAL_STAGE_ADMIN_RELEASE_SHA';
// Historical proposal grants are not reinterpreted. Their positive write
// modes must not run while the new direct-admin mode is selected, even if its
// image pin is wrong. Read-only historical review and explicit revocation stay.
export function countryPartnerAdminModeSelected(){return process.env[COUNTRY_PARTNER_ADMIN_GATE]===COUNTRY_PARTNER_ADMIN_GATE_VALUE;}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const nation=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z]{2}$/.test(v)&&v!=='RU';
const series=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v)&&!['RU','INT'].includes(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const denied=()=>new ForbiddenException('Администрирование страны недоступно');
const invalid=()=>new BadRequestException('Укажите точные данные назначения и версию полномочий');
const stale=()=>new ConflictException('Назначение или версия полномочий изменились. Обновите страницу.');
type Db=Pick<PrismaService,'$transaction'>; type Tx=Prisma.TransactionClient;
export type CountryPartnerAdminCredential=Pick<AuthenticatedRequest,'user'|'authenticatedSessionFamilyId'|'authenticatedAccessExpiresAt'>;
type Identity={calendarOperationId:string;calendarReceiptDigest:string;countryCode:string;seriesCode:string;draftRevision:string};
type Kind='ACTIVE_COUNTRY_ADMIN'|'REVOKED_COUNTRY_ADMIN';
type Input={kind:Kind;operationId:string;expectedGeneration:number;previousOperationId:string|null;previousReceiptDigest:string|null;calendarOperationId:string;calendarReceiptDigest:string;draftRevision:string;policyDigest:string};
type AuthorityRow=Identity&{operationId:string;userId:string;actorId:string|null;generation:number;kind:Kind;previousOperationId:string|null;previousReceiptDigest:string|null;policyDigest:string;activationReleaseSha:string;requestDigest:string;revokedSessionCount:number;receiptDigest:string;createdAtText:string};
export type CountryPartnerAdminScope=Readonly<Identity&{actorId:string;operationId:string;receiptDigest:string;generation:number}>;
type CurrentAuthority='ELIGIBLE'|'STALE'|'REVOKED'|'DISABLED'|'NOT_EVALUATED';
const flags={capability:COUNTRY_PARTNER_ADMIN_CAPABILITY,publishAuthorized:false as const,financialAuthority:false as const,globalAuthority:false as const};
const tuple=(x:Identity)=>[x.calendarOperationId,x.calendarReceiptDigest,x.countryCode,x.seriesCode,x.draftRevision];
const sameIdentity=(a:Identity,b:Identity)=>tuple(a).every((v,i)=>v===tuple(b)[i]);
/** A country administrator role assignment identifies the exact active national
 * scope; it is not a global Role, generic route guard, or automatic grant of
 * every future action. Each mounted operation still has its own policy gate. */
export function countryPartnerAdminPolicyDigest(){return hash(['usd-country-partner-admin-assignment',1,'PARTNER','EXACT_ACTIVE_EXPLICIT_NATIONAL_COUNTRY','NO_GLOBAL_ADMIN_OR_CUSTOM_ROLE','SEPARATE_OPERATION_POLICY','NO_INTERNATIONAL_OR_LEGACY_RU_FALLBACK']);}
function revision(){const r=readReleaseInfo().revision;return process.env.USD_VENUE_LAN_MODE!=='true'&&countryPartnerAdminModeSelected()&&sha(r)&&process.env[COUNTRY_PARTNER_ADMIN_RELEASE_SHA]===r?r:null;}
export function requireCountryPartnerAdminRelease(){if(process.env.USD_VENUE_LAN_MODE==='true')throw denied();const r=revision();if(!r)throw new ServiceUnavailableException({code:'COUNTRY_PARTNER_ADMIN_DISABLED',message:'Региональное администрирование отключено'});return r;}
function exact(raw:unknown,keys:readonly string[]){if(!raw||typeof raw!=='object'||isProxy(raw)||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw invalid();const d=Object.getOwnPropertyDescriptors(raw);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();return Object.fromEntries(keys.map(k=>[k,d[k].value]));}
export function readCountryPartnerAdminInput(raw:unknown):Input{
 const r=exact(raw,['kind','operationId','expectedGeneration','previousOperationId','previousReceiptDigest','calendarOperationId','calendarReceiptDigest','draftRevision','policyDigest']);
 if((r.kind!=='ACTIVE_COUNTRY_ADMIN'&&r.kind!=='REVOKED_COUNTRY_ADMIN')||!uuid(r.operationId)||!uuid(r.calendarOperationId)||!digest(r.calendarReceiptDigest)||!uuid(r.draftRevision)||!digest(r.policyDigest)||!Number.isSafeInteger(r.expectedGeneration)||r.expectedGeneration<0||r.expectedGeneration>=256||r.expectedGeneration===0&&(r.kind!=='ACTIVE_COUNTRY_ADMIN'||r.previousOperationId!==null||r.previousReceiptDigest!==null)||r.expectedGeneration>0&&(!uuid(r.previousOperationId)||r.previousOperationId===r.operationId||!digest(r.previousReceiptDigest)))throw invalid();
 return r as Input;
}
function receiptHash(r:Omit<AuthorityRow,'receiptDigest'>){return hash(['usd-country-partner-admin-receipt',1,r.operationId,r.userId,r.kind,r.generation,r.previousOperationId,r.previousReceiptDigest,tuple(r),r.policyDigest,r.activationReleaseSha,r.requestDigest,r.revokedSessionCount,r.createdAtText]);}
function valid(r:AuthorityRow|null):r is AuthorityRow{return !!r&&uuid(r.operationId)&&id(r.userId)&&(r.actorId===null||id(r.actorId))&&Number.isSafeInteger(r.generation)&&r.generation>=1&&r.generation<=256&&(r.kind==='ACTIVE_COUNTRY_ADMIN'||r.kind==='REVOKED_COUNTRY_ADMIN')&&(r.generation===1?r.kind==='ACTIVE_COUNTRY_ADMIN'&&r.previousOperationId===null&&r.previousReceiptDigest===null:uuid(r.previousOperationId)&&r.previousOperationId!==r.operationId&&digest(r.previousReceiptDigest))&&uuid(r.calendarOperationId)&&digest(r.calendarReceiptDigest)&&uuid(r.draftRevision)&&nation(r.countryCode)&&series(r.seriesCode)&&digest(r.policyDigest)&&digest(r.requestDigest)&&digest(r.receiptDigest)&&sha(r.activationReleaseSha)&&isCanonicalStageInstant(r.createdAtText)&&Number.isSafeInteger(r.revokedSessionCount)&&r.revokedSessionCount>=0&&receiptHash(r)===r.receiptDigest;}
async function authorityHead(tx:Tx,userId:string){
 const rows=await tx.$queryRaw<AuthorityRow[]>`SELECT *,to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAtText" FROM "CountryPartnerAdminAuthority" WHERE "userId"=${userId} ORDER BY generation DESC LIMIT 1`;
 if(rows.length>1||rows[0]&&!valid(rows[0]))throw stale();return rows[0]??null;
}
async function authorityByOperation(tx:Tx,operationId:string){
 const rows=await tx.$queryRaw<AuthorityRow[]>`SELECT *,to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAtText" FROM "CountryPartnerAdminAuthority" WHERE "operationId"=${operationId}::uuid LIMIT 1`;
 if(rows.length>1||rows[0]&&!valid(rows[0]))throw stale();return rows[0]??null;
}
function project(r:AuthorityRow,replayed:boolean,currentAuthority:CurrentAuthority,preparation:(Identity&{policyDigest:string})|null){
 return {status:r.kind,userId:r.userId,operationId:r.operationId,generation:r.generation,previousOperationId:r.previousOperationId,previousReceiptDigest:r.previousReceiptDigest,calendarOperationId:r.calendarOperationId,calendarReceiptDigest:r.calendarReceiptDigest,countryCode:r.countryCode,seriesCode:r.seriesCode,draftRevision:r.draftRevision,policyDigest:r.policyDigest,activationReleaseSha:r.activationReleaseSha,receiptDigest:r.receiptDigest,revokedSessionCount:r.revokedSessionCount,replayed,releaseEnabled:revision()!==null,preparation,currentAuthority,stageCreationAuthorized:currentAuthority==='ELIGIBLE',...flags};
}
function matchesInput(a:Pick<AuthorityRow,'calendarOperationId'|'calendarReceiptDigest'|'draftRevision'|'policyDigest'>,r:Input){return a.calendarOperationId===r.calendarOperationId&&a.calendarReceiptDigest===r.calendarReceiptDigest&&a.draftRevision===r.draftRevision&&a.policyDigest===r.policyDigest;}
async function freshCentral(tx:Tx,c:ReturnType<typeof readRegionalStaffCredential>){
 await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
 if(c.user.customRoleId)throw denied();
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${c.user.sub} AND "customRoleId" IS NULL AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "isActive" AND "emailVerifiedAt" IS NOT NULL`;
 if(rows.length!==1||rows[0].id!==c.user.sub)throw denied();
 await assertFreshRegionalStaffCredential(tx,c);
}
async function prepare(tx:Tx,userId:string){
 if(!revision())return null;
 try{return {...await currentPartnerCalendarIdentity(tx,userId),policyDigest:countryPartnerAdminPolicyDigest()};}catch(e){if(e instanceof ForbiddenException||e instanceof ConflictException||e instanceof ServiceUnavailableException)return null;throw e;}
}
export function readCountryPartnerAdminAuthority(db:Db,req:CountryPartnerAdminCredential,userId:string){
 return withRegionalStaffCentralAdmin(db,req,userId,async(tx,c)=>{
  await freshCentral(tx,c);const current=await authorityHead(tx,userId),releaseEnabled=revision()!==null;
  if(!current)return {status:'NONE' as const,userId,releaseEnabled,preparation:await prepare(tx,userId),currentAuthority:'NOT_EVALUATED' as const,stageCreationAuthorized:false,...flags};
  if(current.kind==='REVOKED_COUNTRY_ADMIN')return project(current,false,'REVOKED',current.generation<255?await prepare(tx,userId):null);
  if(!releaseEnabled)return project(current,false,'DISABLED',null);
  const identity=await prepare(tx,userId);const usable=identity!==null&&current.policyDigest===identity.policyDigest&&sameIdentity(current,identity);
  return project(current,false,usable?'ELIGIBLE':'STALE',null);
 });
}
async function revokeSessions(tx:Tx,userId:string){
 const count=(await tx.refreshSession.updateMany({where:{userId,revokedAt:null},data:{revokedAt:new Date()}})).count;
 if(!Number.isSafeInteger(count)||count<0||await tx.refreshSession.count({where:{userId,revokedAt:null}})!==0)throw stale();return count;
}
export function writeCountryPartnerAdminAuthority(db:Db,req:CountryPartnerAdminCredential,userId:string,raw:unknown){
 const input=readCountryPartnerAdminInput(raw);
 return withRegionalStaffCentralAdmin(db,req,userId,async(tx,c)=>{
  await freshCentral(tx,c);const releaseSha=input.kind==='ACTIVE_COUNTRY_ADMIN'?requireCountryPartnerAdminRelease():null;
  const current=await authorityHead(tx,userId),prior=await authorityByOperation(tx,input.operationId);
  const requestDigest=hash(['usd-country-partner-admin-request',1,c.user.sub,userId,input]);
  if(prior){if(prior.userId!==userId||prior.actorId!==c.user.sub||prior.requestDigest!==requestDigest||current?.receiptDigest!==prior.receiptDigest)throw stale();return project(prior,true,'NOT_EVALUATED',null);}
  if((current?.generation??0)!==input.expectedGeneration||(current?.operationId??null)!==input.previousOperationId||(current?.receiptDigest??null)!==input.previousReceiptDigest||current?.kind===input.kind)throw stale();
  let identity:Identity,activationReleaseSha:string;
  if(input.kind==='ACTIVE_COUNTRY_ADMIN'){
   // Keep one final generation available for subsequent revocation.
   if(input.expectedGeneration>=255||input.policyDigest!==countryPartnerAdminPolicyDigest())throw stale();
   identity=await currentPartnerCalendarIdentity(tx,userId);
   if(!matchesInput({...identity,policyDigest:input.policyDigest},input))throw stale();
   activationReleaseSha=releaseSha!;
  }else{
   if(!current||current.kind!=='ACTIVE_COUNTRY_ADMIN'||!matchesInput(current,input))throw stale();identity=current;activationReleaseSha=current.activationReleaseSha;
  }
  const revokedSessionCount=await revokeSessions(tx,userId),createdAtText=new Date(Math.max(Date.now(),current?Date.parse(current.createdAtText)+1:0)).toISOString();
  const body:Omit<AuthorityRow,'receiptDigest'>={...identity,operationId:input.operationId,userId,actorId:c.user.sub,generation:input.expectedGeneration+1,kind:input.kind,previousOperationId:input.previousOperationId,previousReceiptDigest:input.previousReceiptDigest,policyDigest:input.policyDigest,activationReleaseSha,requestDigest,revokedSessionCount,createdAtText};
  const receiptDigest=receiptHash(body);
  const inserted=await tx.$executeRaw`INSERT INTO "CountryPartnerAdminAuthority" ("operationId","userId","actorId",generation,kind,"previousOperationId","previousReceiptDigest","calendarOperationId","calendarReceiptDigest","countryCode","seriesCode","draftRevision","policyDigest","activationReleaseSha","requestDigest","receiptDigest","revokedSessionCount","createdAt") VALUES (${body.operationId}::uuid,${userId},${c.user.sub},${body.generation},${body.kind},${body.previousOperationId}::uuid,${body.previousReceiptDigest},${body.calendarOperationId}::uuid,${body.calendarReceiptDigest},${body.countryCode},${body.seriesCode},${body.draftRevision}::uuid,${body.policyDigest},${body.activationReleaseSha},${requestDigest},${receiptDigest},${revokedSessionCount},${createdAtText}::timestamptz)`;
  const saved=await authorityHead(tx,userId);
  if(inserted!==1||!saved||saved.operationId!==body.operationId||saved.receiptDigest!==receiptDigest)throw stale();
  await tx.auditLog.create({data:{userId:c.user.sub,action:input.kind==='ACTIVE_COUNTRY_ADMIN'?'COUNTRY_PARTNER_ADMIN_GRANTED':'COUNTRY_PARTNER_ADMIN_REVOKED',entity:'User',entityId:userId,metadata:{operationId:saved.operationId,generation:saved.generation,receiptDigest,revokedSessionCount,countryCode:saved.countryCode,seriesCode:saved.seriesCode,...flags}}});
  return project(saved,false,'NOT_EVALUATED',null);
 });
}
function toScope(grant:AuthorityRow):CountryPartnerAdminScope{return Object.freeze({actorId:grant.userId,operationId:grant.operationId,receiptDigest:grant.receiptDigest,generation:grant.generation,calendarOperationId:grant.calendarOperationId,calendarReceiptDigest:grant.calendarReceiptDigest,countryCode:grant.countryCode,seriesCode:grant.seriesCode,draftRevision:grant.draftRevision});}
function sameScope(a:CountryPartnerAdminScope,b:CountryPartnerAdminScope){return a.actorId===b.actorId&&a.operationId===b.operationId&&a.receiptDigest===b.receiptDigest&&a.generation===b.generation&&sameIdentity(a,b);}
const transactionClaims=new WeakMap<Tx,{scope:CountryPartnerAdminScope;credential:ReturnType<typeof readRegionalStaffCredential>;validated:boolean}>();
async function begin(tx:Tx,req:CountryPartnerAdminCredential,write:boolean){
 requireCountryPartnerAdminRelease();const c=readRegionalStaffCredential(req);
 if(c.user.role!=='PARTICIPANT'||c.user.sportAuthorityMode!=='SCOPED'||c.user.customRoleId)throw denied();
 await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
 if(write)await lockLegacyAuthority(tx);
 const users=write?await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${c.user.sub} AND role='PARTICIPANT' AND "sportAuthorityMode"='SCOPED' AND "customRoleId" IS NULL AND "isActive" AND "emailVerifiedAt" IS NOT NULL FOR NO KEY UPDATE NOWAIT`:await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${c.user.sub} AND role='PARTICIPANT' AND "sportAuthorityMode"='SCOPED' AND "customRoleId" IS NULL AND "isActive" AND "emailVerifiedAt" IS NOT NULL FOR SHARE NOWAIT`;
 if(users.length!==1||users[0].id!==c.user.sub)throw denied();
 await assertFreshRegionalStaffCredential(tx,c);requireCountryPartnerAdminRelease();
 const grant=await authorityHead(tx,c.user.sub);
 if(!grant||grant.kind!=='ACTIVE_COUNTRY_ADMIN'||grant.policyDigest!==countryPartnerAdminPolicyDigest())throw denied();
 const scope=toScope(grant);transactionClaims.set(tx,{scope,credential:c,validated:false});return scope;
}
/** PRELIMINARY scope only. Call at the very start of a write transaction, then
 * obtain domain locks, THEN assertCurrentCountryPartnerAdmin before mutation.
 * Avoid registry SHARE->UPDATE lock upgrade in the tariff writer. */
export async function beginCountryPartnerAdminWrite(tx:Tx,req:CountryPartnerAdminCredential){return begin(tx,req,true);}
/** Same transaction and already-locked actor only. Not a caller-provided
 * authorization token. Caller resolves every canonical target independently. */
export async function assertCurrentCountryPartnerAdmin(tx:Tx,scope:CountryPartnerAdminScope){
 requireCountryPartnerAdminRelease();
 const claim=transactionClaims.get(tx);if(!claim||claim.scope!==scope)throw denied();
 await assertFreshRegionalStaffCredential(tx,claim.credential);
 const current=await authorityHead(tx,scope.actorId);
 if(!current||current.kind!=='ACTIVE_COUNTRY_ADMIN'||current.policyDigest!==countryPartnerAdminPolicyDigest()||!sameScope(scope,toScope(current)))throw denied();
 if(!sameIdentity(await currentPartnerCalendarIdentity(tx,scope.actorId),scope))throw denied();
 claim.validated=true;
}
export async function requireAuthenticatedCountryPartnerAdmin(tx:Tx,req:CountryPartnerAdminCredential){
 const scope=await begin(tx,req,false);await assertCurrentCountryPartnerAdmin(tx,scope);return scope;
}
export function translateCountryPartnerAdminConflict(e:unknown):never{
 if(isPrismaWriteConflict(e)||isLegacyRawLockConflict(e)||!!e&&typeof e==='object'&&'code' in e&&['P2002','P2003','P2028'].includes(String(e.code)))throw stale();throw e;
}
export async function withCountryPartnerAdmin<T>(db:Db,req:CountryPartnerAdminCredential,write:boolean,run:(tx:Tx,scope:CountryPartnerAdminScope)=>Promise<T>){
 try{return await db.$transaction(async tx=>{
  const scope=write?await beginCountryPartnerAdminWrite(tx,req):await requireAuthenticatedCountryPartnerAdmin(tx,req);
  // A write callback must obtain canonical domain locks and explicitly call
  // assertCurrentCountryPartnerAdmin before it mutates. Read callbacks already
  // have current authority and registry locks above.
  const result=await run(tx,scope);if(!transactionClaims.get(tx)?.validated)throw denied();return result;
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:15000});}catch(e){return translateCountryPartnerAdminConflict(e);}
}
