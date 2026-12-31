import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {lockLegacyAuthority} from '../auth/legacy-authority-lock';
import {readReleaseInfo} from '../release-info';
import {assertFreshRegionalStaffCredential,readRegionalStaffCredential} from './regional-staff-active-read';
import {type CountryPartnerAdminCredential,translateCountryPartnerAdminConflict} from './country-partner-admin-authority';
import {isCanonicalStageInstant} from './stage-draft-revision';

export const COUNTRY_ZONE_POLICY_GATE='USD_PARTNER_CALENDAR_ZONE_POLICY_RELEASE';
export const COUNTRY_ZONE_POLICY_VALUE='partner-calendar-zone-policy-v1';
export const COUNTRY_ZONE_POLICY_SHA='USD_PARTNER_CALENDAR_ZONE_POLICY_RELEASE_SHA';
export const COUNTRY_CALENDAR_PUBLICATION_GATE='USD_PARTNER_CALENDAR_PUBLISH_RELEASE';
export const COUNTRY_CALENDAR_PUBLICATION_VALUE='partner-calendar-publish-v1';
export const COUNTRY_CALENDAR_PUBLICATION_SHA='USD_PARTNER_CALENDAR_PUBLISH_RELEASE_SHA';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const country=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z]{2}$/.test(v)&&v!=='RU';
const series=(v:unknown):v is string=>typeof v==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(v)&&!['RU','INT'].includes(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const denied=()=>new ForbiddenException('Управление часовыми поясами стран доступно только центральному администратору');
const invalid=()=>new BadRequestException('Укажите точную страну, версию политики и список часовых поясов');
const stale=()=>new ConflictException('Политика часовых поясов изменилась. Обновите страницу.');
type Tx=Prisma.TransactionClient;type Db=Pick<PrismaService,'$transaction'>;
type Input={operationId:string;expectedRevision:string|null;expectedReceiptDigest:string|null;zones:string[]};
export type CountryCalendarZonePolicy={operationId:string;actorId:string|null;countryCode:string;seriesCode:string;generation:number;previousOperationId:string|null;previousReceiptDigest:string|null;zones:string[];releaseSha:string;requestDigest:string;receiptDigest:string;createdAtText:string};
type Scope={countryCode:string;seriesCode:string};
function release(key:string,value:string,pin:string){const r=readReleaseInfo().revision;return process.env.USD_VENUE_LAN_MODE!=='true'&&process.env[key]===value&&sha(r)&&process.env[pin]===r?r:null;}
export const countryCalendarPublicationRevision=()=>release(COUNTRY_CALENDAR_PUBLICATION_GATE,COUNTRY_CALENDAR_PUBLICATION_VALUE,COUNTRY_CALENDAR_PUBLICATION_SHA);
const zoneRevision=()=>release(COUNTRY_ZONE_POLICY_GATE,COUNTRY_ZONE_POLICY_VALUE,COUNTRY_ZONE_POLICY_SHA);
export function requireCountryCalendarPublicationRelease(){
 const active=countryCalendarPublicationRevision();if(!active)throw new ServiceUnavailableException({code:'COUNTRY_CALENDAR_PUBLICATION_DISABLED',message:'Публикация национального календаря отключена'});
 return active;
}
export function knownCountryCalendarZone(v:unknown):v is string{
 if(typeof v!=='string'||v.length>64||!(v==='UTC'||/^[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+){1,2}$/.test(v)))return false;
 try{new Intl.DateTimeFormat('en-GB',{timeZone:v});return true;}catch{return false;}
}
function normalizeZones(raw:unknown):string[]{
 if(!Array.isArray(raw)||isProxy(raw)||Object.getPrototypeOf(raw)!==Array.prototype)throw invalid();
 const d=Object.getOwnPropertyDescriptors(raw),len=Object.getOwnPropertyDescriptor(raw,'length')?.value;
 if(!Number.isSafeInteger(len)||len<0||len>64||Reflect.ownKeys(raw).length!==len+1)throw invalid();
 const list:string[]=[];for(let i=0;i<len;i++){const field=d[String(i)];if(!field||!field.enumerable||!Object.hasOwn(field,'value')||!knownCountryCalendarZone(field.value))throw invalid();list.push(field.value);}
 if(new Set(list).size!==list.length)throw invalid();
 return list.sort();
}
function exact(raw:unknown,keys:readonly string[]){
 if(!raw||typeof raw!=='object'||isProxy(raw)||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw invalid();const d=Object.getOwnPropertyDescriptors(raw);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 return Object.fromEntries(keys.map(k=>[k,d[k].value]));
}
export function readCountryCalendarZoneInput(raw:unknown):Input{
 const r=exact(raw,['operationId','expectedRevision','expectedReceiptDigest','zones']);
 if(!uuid(r.operationId)||r.expectedRevision===null&&r.expectedReceiptDigest!==null||r.expectedRevision!==null&&(!uuid(r.expectedRevision)||r.expectedRevision===r.operationId||!digest(r.expectedReceiptDigest)))throw invalid();
 return {operationId:r.operationId,expectedRevision:r.expectedRevision as string|null,expectedReceiptDigest:r.expectedReceiptDigest as string|null,zones:normalizeZones(r.zones)};
}
function receiptHash(r:Omit<CountryCalendarZonePolicy,'receiptDigest'>){return hash(['usd-country-calendar-zone-policy',1,r.operationId,r.countryCode,r.seriesCode,r.generation,r.previousOperationId,r.previousReceiptDigest,r.zones,r.releaseSha,r.requestDigest,r.createdAtText]);}
function valid(r:CountryCalendarZonePolicy|null):r is CountryCalendarZonePolicy{
 if(!r)return false;try{return uuid(r.operationId)&&(r.actorId===null||id(r.actorId))&&country(r.countryCode)&&series(r.seriesCode)&&Number.isSafeInteger(r.generation)&&r.generation>=1&&r.generation<=256&&(r.generation===1?r.previousOperationId===null&&r.previousReceiptDigest===null:uuid(r.previousOperationId)&&r.previousOperationId!==r.operationId&&digest(r.previousReceiptDigest))&&JSON.stringify(normalizeZones(r.zones))===JSON.stringify(r.zones)&&sha(r.releaseSha)&&digest(r.requestDigest)&&digest(r.receiptDigest)&&isCanonicalStageInstant(r.createdAtText)&&receiptHash(r)===r.receiptDigest;}catch{return false;}
}
export async function countryCalendarZonePolicyHead(tx:Tx,scope:Scope){
 const rows=await tx.$queryRaw<CountryCalendarZonePolicy[]>`SELECT *,to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAtText" FROM "CountryPartnerCalendarZonePolicy" WHERE "countryCode"=${scope.countryCode} ORDER BY generation DESC LIMIT 1`;
 if(rows.length>1||rows[0]&&(!valid(rows[0])||rows[0].countryCode!==scope.countryCode||rows[0].seriesCode!==scope.seriesCode))throw stale();
 return rows[0]??null;
}
async function byOperation(tx:Tx,operationId:string){
 const rows=await tx.$queryRaw<CountryCalendarZonePolicy[]>`SELECT *,to_char("createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAtText" FROM "CountryPartnerCalendarZonePolicy" WHERE "operationId"=${operationId}::uuid LIMIT 1`;
 if(rows.length>1||rows[0]&&!valid(rows[0]))throw stale();return rows[0]??null;
}
export async function lockCountryCalendarZonePolicy(tx:Tx,countryCode:string){
 if(!country(countryCode))throw invalid();
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-country-calendar-zone-policy'),hashtext(${countryCode}))`;
}
async function withCentralPolicy<T>(db:Db,req:CountryPartnerAdminCredential,countryCode:unknown,write:boolean,run:(tx:Tx,scope:Scope,actorId:string)=>Promise<T>){
 if(!country(countryCode))throw invalid();const c=readRegionalStaffCredential(req);
 if(process.env.USD_VENUE_LAN_MODE==='true'||c.user.role!=='ADMIN'||c.user.sportAuthorityMode!=='LEGACY_RU'||c.user.customRoleId)throw denied();
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  if(write)await lockLegacyAuthority(tx);
  const admin=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${c.user.sub} AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "customRoleId" IS NULL AND "isActive" AND "emailVerifiedAt" IS NOT NULL FOR SHARE NOWAIT`;
  if(admin.length!==1||admin[0].id!==c.user.sub)throw denied();await assertFreshRegionalStaffCredential(tx,c);
  const rows=await tx.$queryRaw<Scope[]>`SELECT c.code AS "countryCode",cs.code AS "seriesCode" FROM "Country" c JOIN "CompetitionSeries" cs ON cs."countryCode"=c.code WHERE c.code=${countryCode} AND cs.kind='NATIONAL' AND c."isEnabled"=cs."isEnabled" FOR SHARE OF c,cs NOWAIT`;
  if(rows.length!==1||rows[0].countryCode!==countryCode||!series(rows[0].seriesCode))throw new NotFoundException('Национальная страна не найдена');
  if(write)await lockCountryCalendarZonePolicy(tx,countryCode);
  return run(tx,rows[0],c.user.sub);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:12000});}catch(e){return translateCountryPartnerAdminConflict(e);}
}
function projection(scope:Scope,r:CountryCalendarZonePolicy|null,replayed:boolean){
 return {countryCode:scope.countryCode,seriesCode:scope.seriesCode,revision:r?.operationId??null,receiptDigest:r?.receiptDigest??null,generation:r?.generation??0,zones:r?.zones??[],releaseEnabled:zoneRevision()!==null,calendarPublicationEnabled:countryCalendarPublicationRevision()!==null,replayed};
}
export function readCountryCalendarZonePolicy(db:Db,req:CountryPartnerAdminCredential,countryCode:unknown){
 return withCentralPolicy(db,req,countryCode,false,async(tx,scope)=>projection(scope,await countryCalendarZonePolicyHead(tx,scope),false));
}
export function writeCountryCalendarZonePolicy(db:Db,req:CountryPartnerAdminCredential,countryCode:unknown,raw:unknown){
 const input=readCountryCalendarZoneInput(raw);
 return withCentralPolicy(db,req,countryCode,true,async(tx,scope,actorId)=>{
  const releaseSha=zoneRevision();if(!releaseSha)throw new ServiceUnavailableException({code:'COUNTRY_ZONE_POLICY_DISABLED',message:'Настройка часовых поясов отключена'});
  const current=await countryCalendarZonePolicyHead(tx,scope),previous=await byOperation(tx,input.operationId);
  const requestDigest=hash(['usd-country-calendar-zone-policy-request',1,actorId,scope.countryCode,scope.seriesCode,input]);
  if(previous){if(previous.actorId!==actorId||previous.countryCode!==scope.countryCode||previous.seriesCode!==scope.seriesCode||previous.requestDigest!==requestDigest||current?.receiptDigest!==previous.receiptDigest)throw stale();return projection(scope,previous,true);}
  if((current?.operationId??null)!==input.expectedRevision||(current?.receiptDigest??null)!==input.expectedReceiptDigest||(current?.generation??0)>=256||current&&JSON.stringify(current.zones)===JSON.stringify(input.zones))throw stale();
  // Both independent tzdb implementations must know the named zone. A
  // country may intentionally disable publication by storing an empty policy.
  const check=await tx.$queryRaw<{count:number}[]>`SELECT count(DISTINCT name)::int AS count FROM pg_timezone_names WHERE name=ANY(${input.zones}::text[])`;
  if(check.length!==1||check[0].count!==input.zones.length)throw invalid();
  const createdAtText=new Date(Math.max(Date.now(),current?Date.parse(current.createdAtText)+1:0)).toISOString();
  const body:Omit<CountryCalendarZonePolicy,'receiptDigest'>={operationId:input.operationId,actorId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,generation:(current?.generation??0)+1,previousOperationId:current?.operationId??null,previousReceiptDigest:current?.receiptDigest??null,zones:input.zones,releaseSha,requestDigest,createdAtText};
  const receiptDigest=receiptHash(body);
  const inserted=await tx.$executeRaw`INSERT INTO "CountryPartnerCalendarZonePolicy" ("operationId","actorId","countryCode","seriesCode",generation,"previousOperationId","previousReceiptDigest",zones,"releaseSha","requestDigest","receiptDigest","createdAt") VALUES (${body.operationId}::uuid,${actorId},${scope.countryCode},${scope.seriesCode},${body.generation},${body.previousOperationId}::uuid,${body.previousReceiptDigest},${body.zones}::text[],${releaseSha},${requestDigest},${receiptDigest},${createdAtText}::timestamptz)`;
  const saved=await countryCalendarZonePolicyHead(tx,scope);
  if(inserted!==1||!saved||saved.operationId!==body.operationId||saved.receiptDigest!==receiptDigest)throw stale();
  await tx.auditLog.create({data:{userId:actorId,action:'COUNTRY_CALENDAR_ZONE_POLICY_CHANGED',entity:'Country',entityId:scope.countryCode,metadata:{operationId:body.operationId,receiptDigest,generation:body.generation,seriesCode:scope.seriesCode,zones:body.zones}}});
  return projection(scope,saved,false);
 });
}
