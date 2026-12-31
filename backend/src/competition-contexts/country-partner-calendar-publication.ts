import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,HttpException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {validateZonedStageStart,resolveScopedStageSchedule,stageCalendarDate} from '../stages/stage-schedule';
import {isCanonicalStageInstant} from './stage-draft-revision';
import {type CountryPartnerAdminCredential,type CountryPartnerAdminScope,withCountryPartnerAdmin} from './country-partner-admin-authority';
import {countryPartnerCalendarDraftSource,countryPartnerCalendarHistoricalSource,lockCountryPartnerCalendarStage,readCountryPartnerCalendarStage} from './country-partner-stages';
import {countryCalendarPublicationRevision,countryCalendarZonePolicyHead,knownCountryCalendarZone,lockCountryCalendarZonePolicy,requireCountryCalendarPublicationRelease} from './country-partner-calendar-zone-policy';
import {isScopedSeasonLockUnavailable} from './scoped-season-draft';
import {countryStageRegistrationProof,countryStageTerminalProof} from './country-partner-stage-registration-proof';
import {countryCalendarWithdrawalReceipt,matchesCalendarWithdrawal} from './country-partner-calendar-withdrawal-proof';

type Tx=Prisma.TransactionClient;type Db=Pick<PrismaService,'$transaction'>;
type Stage=Awaited<ReturnType<typeof readCountryPartnerCalendarStage>>;
type Input={operationId:string;expectedRevision:string;zonePolicyRevision:string;timeZone:string;localTime:string;startsAt:string};
type OptionsInput=Pick<Input,'expectedRevision'|'zonePolicyRevision'|'timeZone'|'localTime'>;
export type CalendarTimeOption={startsAt:string;utcInstant:string;utcOffsetSeconds:number};
export type CountryCalendarPublication={operationId:string;stageId:string;actorId:string|null;grantOperationId:string;grantReceiptDigest:string;seasonId:string;countryCode:string;seriesCode:string;stageNumber:number;sourceStageOperationId:string;sourceStageReceiptDigest:string;zonePolicyOperationId:string;zonePolicyReceiptDigest:string;previousRevision:string;revision:string;name:string;city:string|null;calendarDate:string;localTime:string;timeZone:string;startsAt:string;releaseSha:string;requestDigest:string;receiptDigest:string};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const minute=(v:unknown):v is string=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&stageCalendarDate(v)===v;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const invalid=()=>new BadRequestException('Укажите точную версию, утверждённый часовой пояс, местное время и смещение');
const stale=()=>new ConflictException('Этап или утверждённая политика часовых поясов изменилась. Обновите календарь.');
const flags={calendarOnly:true as const,registrationAuthorized:false as const,resultsAuthorized:false as const,financialAuthority:false as const,globalAuthority:false as const};
function exact(raw:unknown,keys:readonly string[]){
 if(!raw||typeof raw!=='object'||isProxy(raw)||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw invalid();const d=Object.getOwnPropertyDescriptors(raw);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 return Object.fromEntries(keys.map(k=>[k,d[k].value]));
}
export function readCountryCalendarPublicationInput(raw:unknown):Input{
 const r=exact(raw,['operationId','expectedRevision','zonePolicyRevision','timeZone','localTime','startsAt']);
 if(!uuid(r.operationId)||!isCanonicalStageInstant(r.expectedRevision)||!uuid(r.zonePolicyRevision)||!knownCountryCalendarZone(r.timeZone)||!minute(r.localTime)||typeof r.startsAt!=='string'||r.startsAt.length>25)throw invalid();
 return r as Input;
}
export function readCountryCalendarOptionsInput(raw:unknown):OptionsInput {
 const r=exact(raw,['expectedRevision','zonePolicyRevision','timeZone','localTime']);
 if(!isCanonicalStageInstant(r.expectedRevision)||!uuid(r.zonePolicyRevision)||!knownCountryCalendarZone(r.timeZone)||!minute(r.localTime))throw invalid();
 return r as OptionsInput;
}
/** Browser tzdb may be stale (Almaty was +6 on an old WebKit build).
 * Enumerate every offset-bearing UTC minute in [-14h,+14h] using one Intl
 * formatter, then compare the complete candidate set to PostgreSQL. DST folds
 * produce two explicit choices, gaps produce none. No silent guessed offset. */
export function intlCountryCalendarTimeOptions(calendarDate:string,timeZone:string,localTime:string):CalendarTimeOption[]{
 if(!date(calendarDate)||!knownCountryCalendarZone(timeZone)||!minute(localTime))throw invalid();
 const naive=Date.parse(calendarDate+'T'+localTime+':00Z');
 const fmt=new Intl.DateTimeFormat('en-GB-u-nu-latn',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 const matches:CalendarTimeOption[]=[];
 for(let offset=14*60;offset>=-14*60;offset--){
  const instant=new Date(naive-offset*60000),parts=fmt.formatToParts(instant);
  const get=(key:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===key)?.value;
  if(get('year')+'-'+get('month')+'-'+get('day')!==calendarDate||get('hour')+':'+get('minute')!==localTime||get('second')!=='00')continue;
  const magnitude=Math.abs(offset),suffix=offset===0?'Z':(offset<0?'-':'+')+String(Math.floor(magnitude/60)).padStart(2,'0')+':'+String(magnitude%60).padStart(2,'0');
  const startsAt=calendarDate+'T'+localTime+':00'+suffix;
  matches.push({startsAt,utcInstant:instant.toISOString(),utcOffsetSeconds:offset*60});
 }
 if(matches.length>2)throw stale();
 return matches;
}
const optionBuckets=new Map<string,{count:number;until:number}>();
function limitCalendarOptions(actorId:string){
 const key=hash(['usd-country-calendar-options',actorId]),now=Date.now();
 for(const [k,v] of optionBuckets)if(v.until<=now)optionBuckets.delete(k);
 let bucket=optionBuckets.get(key);
 if(!bucket){if(optionBuckets.size>=4096)throw new HttpException('Слишком много запросов времени. Повторите позже.',429);bucket={count:0,until:now+60000};optionBuckets.set(key,bucket);}
 if(bucket.count>=30)throw new HttpException('Слишком много запросов времени. Повторите позже.',429);bucket.count++;
}
export function readCountryCalendarTimeOptions(db:Db,req:CountryPartnerAdminCredential,stageId:unknown,raw:unknown){
 if(!id(stageId))throw invalid();
 const input=readCountryCalendarOptionsInput(raw);requireCountryCalendarPublicationRelease();
 return withCountryPartnerAdmin(db,req,false,async(tx,scope)=>{
  requireCountryCalendarPublicationRelease();limitCalendarOptions(scope.actorId);
  const rows=await tx.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('usd-country-calendar-options'),hashtext(${scope.actorId})) AS locked`;
  if(rows.length!==1||rows[0].locked!==true)throw new HttpException('Слишком много запросов времени. Повторите позже.',429);
  const stage=await readCountryPartnerCalendarStage(tx,scope,stageId),policy=await countryCalendarZonePolicyHead(tx,scope);
  if(!policy?.zones.length)throw new ServiceUnavailableException({code:'COUNTRY_ZONE_POLICY_UNAVAILABLE',message:'Для страны ещё не утверждены часовые пояса'});
  if(stage.revision!==input.expectedRevision||!countryPartnerCalendarDraftSource(stage,scope)||policy.operationId!==input.zonePolicyRevision||!policy.zones.includes(input.timeZone))throw stale();
  const options=intlCountryCalendarTimeOptions(stage.calendarDate,input.timeZone,input.localTime),wall=stage.calendarDate+'T'+input.localTime+':00';
  const sql=await tx.$queryRaw<{utcInstant:string}[]>`SELECT to_char(x AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "utcInstant"
   FROM generate_series((${wall}::timestamp AT TIME ZONE 'UTC')-interval '14 hours',(${wall}::timestamp AT TIME ZONE 'UTC')+interval '14 hours',interval '1 minute') AS g(x)
   WHERE (x AT TIME ZONE ${input.timeZone})=${wall}::timestamp ORDER BY x LIMIT 3`;
  if(sql.length!==options.length||sql.some((r,i)=>r.utcInstant!==options[i].utcInstant))throw new ConflictException({code:'COUNTRY_CALENDAR_TZDB_MISMATCH',message:'Серверные правила часовых поясов не совпадают. Публикация недоступна.'});
  return {stageId:stage.id,revision:stage.revision,zonePolicyRevision:policy.operationId,timeZone:input.timeZone,calendarDate:stage.calendarDate,localTime:input.localTime,options,...flags};
 });
}
/** An explicit numeric offset selects one DST fold. A nonexistent civil
 * minute cannot round-trip. No fallback to Moscow, browser or server TZ. */
export function resolveCountryCalendarPublicationSchedule(calendarDate:string,input:Pick<Input,'timeZone'|'localTime'|'startsAt'>){
 if(!date(calendarDate)||!knownCountryCalendarZone(input.timeZone)||!minute(input.localTime)||typeof input.startsAt!=='string')throw invalid();
 const prefix=calendarDate+'T'+input.localTime+':00';
 if(!input.startsAt.startsWith(prefix)||!/^(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(input.startsAt.slice(prefix.length))||input.startsAt.endsWith('-00:00')||!validateZonedStageStart({calendarDate,...input}))throw invalid();
 const schedule=resolveScopedStageSchedule({date:calendarDate,eventTimeZone:input.timeZone,startsAt:input.startsAt,startTimeMsk:null});
 if(schedule.status!=='ZONED'||schedule.calendarDate!==calendarDate||schedule.localTime!==input.localTime)throw invalid();
 return schedule;
}
function receiptHash(r:Omit<CountryCalendarPublication,'receiptDigest'>){return hash(['usd-country-calendar-publication',1,r.operationId,r.stageId,r.grantOperationId,r.grantReceiptDigest,r.seasonId,r.countryCode,r.seriesCode,r.stageNumber,r.sourceStageOperationId,r.sourceStageReceiptDigest,r.zonePolicyOperationId,r.zonePolicyReceiptDigest,r.previousRevision,r.revision,r.name,r.city,r.calendarDate,r.localTime,r.timeZone,r.startsAt,r.releaseSha,r.requestDigest]);}
function valid(r:CountryCalendarPublication|null):r is CountryCalendarPublication{
 if(!r)return false;try{
  return uuid(r.operationId)&&uuid(r.stageId)&&(r.actorId===null||id(r.actorId))&&uuid(r.grantOperationId)&&digest(r.grantReceiptDigest)&&id(r.seasonId)&&/^[A-Z]{2}$/.test(r.countryCode)&&r.countryCode!=='RU'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(r.seriesCode)&&!['RU','INT'].includes(r.seriesCode)&&Number.isSafeInteger(r.stageNumber)&&r.stageNumber>=1&&r.stageNumber<=999&&uuid(r.sourceStageOperationId)&&digest(r.sourceStageReceiptDigest)&&uuid(r.zonePolicyOperationId)&&digest(r.zonePolicyReceiptDigest)&&isCanonicalStageInstant(r.previousRevision)&&isCanonicalStageInstant(r.revision)&&r.revision>r.previousRevision&&typeof r.name==='string'&&r.name.length>0&&r.name.length<=160&&(r.city===null||typeof r.city==='string'&&r.city.length>0&&r.city.length<=120)&&date(r.calendarDate)&&minute(r.localTime)&&typeof r.timeZone==='string'&&r.timeZone.length<=64&&(r.timeZone==='UTC'||/^[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+){1,2}$/.test(r.timeZone))&&isCanonicalStageInstant(r.startsAt)&&Math.abs(Date.parse(r.calendarDate+'T'+r.localTime+':00Z')-Date.parse(r.startsAt))<=14*3600000&&(Date.parse(r.calendarDate+'T'+r.localTime+':00Z')-Date.parse(r.startsAt))%60000===0&&sha(r.releaseSha)&&digest(r.requestDigest)&&digest(r.receiptDigest)&&receiptHash(r)===r.receiptDigest;
 }catch{return false;}
}
export async function countryCalendarPublicationReceipt(tx:Tx,stageId:string,operationId:string|null=null){
 const rows=await tx.$queryRaw<CountryCalendarPublication[]>`SELECT "operationId"::text,"stageId","actorId","grantOperationId"::text,"grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber","sourceStageOperationId"::text,"sourceStageReceiptDigest","zonePolicyOperationId"::text,"zonePolicyReceiptDigest",to_char("previousRevision" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "previousRevision",to_char(revision AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision,name,city,to_char("calendarDate",'YYYY-MM-DD') AS "calendarDate","localTime","timeZone",to_char("startsAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "startsAt","releaseSha","requestDigest","receiptDigest" FROM "CountryPartnerStageCalendarPublication" WHERE "stageId"=${stageId} OR "operationId"=${operationId}::uuid LIMIT 2`;
 if(rows.length>1||rows[0]&&!valid(rows[0]))throw stale();return rows[0]??null;
}
function projection(r:CountryCalendarPublication,replayed:boolean){return {stageId:r.stageId,operationId:r.operationId,revision:r.revision,status:'PUBLISHED' as const,calendarDate:r.calendarDate,localTime:r.localTime,timeZone:r.timeZone,startsAt:r.startsAt,zonePolicyRevision:r.zonePolicyOperationId,receiptDigest:r.receiptDigest,replayed,registrationOpen:false as const,...flags};}
export async function matchesCountryCalendarPublication(tx:Tx,scope:CountryPartnerAdminScope,s:Stage,r:CountryCalendarPublication){
 const source=countryPartnerCalendarHistoricalSource(s);
 if(!source||source.operationId!==r.sourceStageOperationId||source.receiptDigest!==r.sourceStageReceiptDigest||source.revision!==r.previousRevision||source.stageId!==r.stageId||source.countryCode!==scope.countryCode||source.seriesCode!==scope.seriesCode||source.seasonId!==r.seasonId||source.stageNumber!==r.stageNumber||source.name!==r.name||source.city!==r.city||source.calendarDate!==r.calendarDate||r.stageId!==s.id||r.countryCode!==scope.countryCode||r.seriesCode!==scope.seriesCode||r.seasonId!==s.seasonId||r.stageNumber!==s.stageNumber||r.name!==s.name||r.city!==s.city||r.calendarDate!==s.calendarDate||r.revision!==s.revision||s.status!=='PUBLISHED')return false;
 const rows=await tx.$queryRaw<{safe:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "Stage" WHERE id=${s.id} AND status='PUBLISHED' AND NOT "isDeleted" AND NOT "registrationOpen" AND "registrationStartsAt" IS NULL AND "registrationEndsAt" IS NULL AND "resultsPublishedAt" IS NULL AND "startTimeMsk" IS NULL AND "rulesSnapshot" IS NULL AND "eventTimeZone"=${r.timeZone} AND "startsAt"=${r.startsAt}::timestamptz AND date=${r.calendarDate}::date::timestamp+interval '12 hours' AND "updatedAt"=${r.revision}::timestamptz) AS safe`;
 return rows.length===1&&rows[0].safe===true;
}
/** Availability is diagnostic only. The exact publication command checks
 * current country assignment, stage and zone policy again under locks. */
export function readCountryCalendarPublication(db:Db,req:CountryPartnerAdminCredential,stageId:unknown){
 if(!id(stageId))throw invalid();
 return withCountryPartnerAdmin(db,req,false,async(tx,scope)=>{
  const stage=await readCountryPartnerCalendarStage(tx,scope,stageId);
  const prior=await countryCalendarPublicationReceipt(tx,stageId),policy=await countryCalendarZonePolicyHead(tx,scope);
  let withdrawn=false,registrationConfigured=false,registrationOpen=false,officialProtocolPublished=false,officialProtocolPublishedAt:string|null=null;
  if(prior){
   const withdrawal=await countryCalendarWithdrawalReceipt(tx,stageId,null,true);
   if(withdrawal){
    if(!await matchesCalendarWithdrawal(tx,scope,stage,prior,withdrawal))throw stale();
    withdrawn=true;
   }else if(stage.status==='COMPLETED'){
    const terminal=await countryStageTerminalProof(tx,stageId);
    if(!terminal||terminal.revision!==stage.revision||terminal.publicationOperationId!==prior.operationId)throw stale();
    registrationConfigured=true;officialProtocolPublished=true;officialProtocolPublishedAt=terminal.officialProtocolPublishedAt;
   }else if(!await matchesCountryCalendarPublication(tx,scope,stage,prior)){const operational=await countryStageRegistrationProof(tx,stageId);if(!operational||operational.safe!==true||operational.publicationOperationId!==prior.operationId)throw stale();registrationConfigured=true;registrationOpen=operational.action==='OPEN';}
  }
  const blocker=withdrawn?'ALREADY_WITHDRAWN':prior?'ALREADY_PUBLISHED':!countryCalendarPublicationRevision()?'RELEASE_DISABLED':!countryPartnerCalendarDraftSource(stage,scope)?'STAGE_HISTORY_PROTECTED':!policy?.zones.length?'COUNTRY_ZONE_POLICY_UNAVAILABLE':null;
  return {stageId:stage.id,status:stage.status,revision:stage.revision,calendarDate:stage.calendarDate,zonePolicyRevision:policy?.operationId??null,zones:policy?.zones??[],publishAuthorized:blocker===null,blocker,publication:prior?projection(prior,false):null,registrationConfigured,registrationOpen,officialProtocolPublished,officialProtocolPublishedAt,...flags};
 });
}
/** One calendar-only transition. A country-level zone policy is independent
 * of event approval. No classes, rules snapshot, registration, financial
 * collection, official results, LIVE or venue authorization are created. */
export async function publishCountryCalendarStage(db:Db,req:CountryPartnerAdminCredential,stageId:unknown,raw:unknown){
 if(!id(stageId))throw invalid();const input=readCountryCalendarPublicationInput(raw);requireCountryCalendarPublicationRelease();
 try{return await withCountryPartnerAdmin(db,req,true,async(tx,scope)=>{
  const stage=await lockCountryPartnerCalendarStage(tx,scope,stageId);
  const releaseSha=requireCountryCalendarPublicationRelease();
  await lockCountryCalendarZonePolicy(tx,scope.countryCode);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-country-calendar-publish-op'),hashtext(${input.operationId}))`;
  const policy=await countryCalendarZonePolicyHead(tx,scope);
  if(!policy?.zones.length)throw new ServiceUnavailableException({code:'COUNTRY_ZONE_POLICY_UNAVAILABLE',message:'Для страны ещё не утверждены часовые пояса'});
  if(policy.operationId!==input.zonePolicyRevision||!policy.zones.includes(input.timeZone))throw stale();
  const requestDigest=hash(['usd-country-calendar-publication-request',1,scope.actorId,scope.operationId,scope.receiptDigest,stageId,input]);
  const prior=await countryCalendarPublicationReceipt(tx,stageId,input.operationId);
  if(prior){
   if(prior.stageId!==stageId||prior.operationId!==input.operationId||prior.actorId!==scope.actorId||prior.grantOperationId!==scope.operationId||prior.grantReceiptDigest!==scope.receiptDigest||prior.zonePolicyOperationId!==policy.operationId||prior.zonePolicyReceiptDigest!==policy.receiptDigest||prior.requestDigest!==requestDigest||!await matchesCountryCalendarPublication(tx,scope,stage,prior))throw stale();
   return projection(prior,true);
  }
  const source=countryPartnerCalendarDraftSource(stage,scope);
  if(!source||stage.revision!==input.expectedRevision||stage.status!=='DRAFT')throw stale();
  const schedule=resolveCountryCalendarPublicationSchedule(stage.calendarDate,input);
  // PostgreSQL independently round-trips the exact civil minute. Runtime
  // and DB tzdb disagreement fails closed rather than changing the date.
  const [check]=await tx.$queryRaw<{safe:boolean}[]>`SELECT (${schedule.startsAt}::timestamptz AT TIME ZONE ${input.timeZone})=(${stage.calendarDate}::date+${input.localTime}::time) AS safe`;
  if(check?.safe!==true)throw stale();
  const revision=new Date(Math.max(Date.now(),Date.parse(stage.revision)+1)).toISOString();
  const body:Omit<CountryCalendarPublication,'receiptDigest'>={operationId:input.operationId,stageId,actorId:scope.actorId,grantOperationId:scope.operationId,grantReceiptDigest:scope.receiptDigest,seasonId:stage.seasonId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageNumber:stage.stageNumber,sourceStageOperationId:source.operationId,sourceStageReceiptDigest:source.receiptDigest,zonePolicyOperationId:policy.operationId,zonePolicyReceiptDigest:policy.receiptDigest,previousRevision:stage.revision,revision,name:stage.name,city:stage.city,calendarDate:stage.calendarDate,localTime:input.localTime,timeZone:input.timeZone,startsAt:schedule.startsAt,releaseSha,requestDigest};
  const receiptDigest=receiptHash(body);
  const added=await tx.$executeRaw`INSERT INTO "CountryPartnerStageCalendarPublication" ("operationId","stageId","actorId","grantOperationId","grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber","sourceStageOperationId","sourceStageReceiptDigest","zonePolicyOperationId","zonePolicyReceiptDigest","previousRevision",revision,name,city,"calendarDate","localTime","timeZone","startsAt","releaseSha","requestDigest","receiptDigest") VALUES (${body.operationId}::uuid,${stageId},${scope.actorId},${scope.operationId}::uuid,${scope.receiptDigest},${stage.seasonId},${scope.countryCode},${scope.seriesCode},${stage.stageNumber},${source.operationId}::uuid,${source.receiptDigest},${policy.operationId}::uuid,${policy.receiptDigest},${stage.revision}::timestamptz,${revision}::timestamptz,${stage.name},${stage.city}::text,${stage.calendarDate}::date,${input.localTime},${input.timeZone},${schedule.startsAt}::timestamptz,${releaseSha},${requestDigest},${receiptDigest})`;
  const changed=await tx.$executeRaw`UPDATE "Stage" SET status='PUBLISHED',"eventTimeZone"=${input.timeZone},"startsAt"=${schedule.startsAt}::timestamptz,"updatedAt"=${revision}::timestamptz WHERE id=${stageId} AND "seasonId"=${stage.seasonId} AND "hostCountryCode"=${scope.countryCode} AND "stageNumber"=${stage.stageNumber} AND "updatedAt"=${stage.revision}::timestamptz AND date=${stage.calendarDate}::date::timestamp+interval '12 hours' AND name=${stage.name} AND city IS NOT DISTINCT FROM ${stage.city}::text AND status='DRAFT' AND NOT "isDeleted" AND NOT "registrationOpen" AND "registrationStartsAt" IS NULL AND "registrationEndsAt" IS NULL AND "resultsPublishedAt" IS NULL AND "startTimeMsk" IS NULL AND "eventTimeZone" IS NULL AND "startsAt" IS NULL AND "rulesSnapshot" IS NULL`;
  const saved=await countryCalendarPublicationReceipt(tx,stageId,input.operationId),published=await readCountryPartnerCalendarStage(tx,scope,stageId);
  if(added!==1||changed!==1||!saved||saved.operationId!==input.operationId||saved.receiptDigest!==receiptDigest||!await matchesCountryCalendarPublication(tx,scope,published,saved))throw stale();
  await tx.auditLog.create({data:{userId:scope.actorId,action:'COUNTRY_PARTNER_CALENDAR_PUBLISHED',entity:'Stage',entityId:stageId,metadata:{operationId:body.operationId,receiptDigest,zonePolicyOperationId:policy.operationId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,revision,calendarDate:body.calendarDate,timeZone:body.timeZone,localTime:body.localTime,startsAt:body.startsAt,...flags}}});
  return projection(saved,false);
 });}catch(e){if(isScopedSeasonLockUnavailable(e))throw stale();throw e;}
}
