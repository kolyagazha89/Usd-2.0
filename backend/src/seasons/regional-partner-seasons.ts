import {createHash,randomUUID} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {isLegacyRawLockConflict} from '../auth/legacy-authority-lock';
import {isPrismaWriteConflict} from '../common/prisma-write-conflict';
import {countryAdminPolicyAllows} from '../common/regional-country-admin-policy';
import {beginCountryPartnerAdminWrite,assertCurrentCountryPartnerAdmin,withCountryPartnerAdmin,type CountryPartnerAdminScope} from '../competition-contexts/country-partner-admin-authority';
import {requireScopedSeasonYearContract,inspectScopedSeasonYearWriteContract,isScopedSeasonLockUnavailable,scopedSeasonDraftReleaseEnabled} from '../competition-contexts/scoped-season-draft';
import {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {readReleaseInfo} from '../release-info';

type Db=Pick<PrismaService,'$transaction'>;
type Tx=Prisma.TransactionClient;
type Scope=CountryPartnerAdminScope;
type State='DRAFT'|'ACTIVE'|'ARCHIVED';
type Row={id:string;seriesCode:string;year:number;name:string;description:string|null;status:State;isActive:boolean;updatedAtText:string;historyEmpty:boolean};
type Fields={name:string;description:string|null};
type Operation='CREATE'|'UPDATE'|'ACTIVATE'|'CLOSE';
type Input={operationId:string;expectedRevision:string|null;year:number|null;fields:Fields|null};

export const PARTNER_SEASON_OPERATIONS_GATE='USD_COUNTRY_PARTNER_SEASONS_RELEASE';
export const PARTNER_SEASON_OPERATIONS_VALUE='POST_CONTRACT_DIRECT_SEASON_OPERATIONS_V1';
export const PARTNER_SEASON_OPERATIONS_SHA='USD_COUNTRY_PARTNER_SEASONS_RELEASE_SHA';
export const PARTNER_SEASON_ACTIVATION_GATE='USD_COUNTRY_PARTNER_SEASONS_ACTIVATION_RELEASE_SHA';

const invalid=()=>new BadRequestException({code:'COUNTRY_PARTNER_SEASON_INVALID',message:'Проверьте параметры сезона'});
const denied=()=>new ForbiddenException('Управление сезоном недоступно');
const missing=()=>new NotFoundException('Сезон не найден');
const conflict=(code='COUNTRY_PARTNER_SEASON_CHANGED',message='Сезон изменился. Обновите данные и повторите.')=>new ConflictException({code,message});
const held=()=>conflict('COUNTRY_PARTNER_SEASON_HISTORY_HOLD','Сезон содержит спортивную историю. Завершение требует проверки всех результатов, регистраций и оплат.');
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const year=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=2000&&v<=3000;
const timestamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const state=(v:unknown):v is State=>v==='DRAFT'||v==='ACTIVE'||v==='ARCHIVED';
function exact(value:unknown,keys:readonly string[]){
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();
 const d=Object.getOwnPropertyDescriptors(value);
 if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 return Object.fromEntries(keys.map(k=>[k,d[k].value])) as Record<string,unknown>;
}
function fields(r:Record<string,unknown>):Fields{
 if(typeof r.name!=='string'||/[\p{Cc}\p{Bidi_Control}]/u.test(r.name))throw invalid();
 const name=r.name.trim().normalize('NFC');if(!name||name.length>160)throw invalid();
 if(r.description!==null&&typeof r.description!=='string')throw invalid();
 const description=typeof r.description==='string'?r.description.trim().normalize('NFC').replace(/\r\n?/g,'\n')||null:null;
 if(description!==null&&(description.length>2000||/[\p{Bidi_Control}]/u.test(description)||/[\p{Cc}]/u.test(description.replace(/[\n\t]/g,''))))throw invalid();
 return {name,description};
}
export function readPartnerSeasonInput(operation:Operation,raw:unknown):Input{
 const r=exact(raw,operation==='CREATE'?['operationId','year','name','description']:operation==='UPDATE'?['operationId','expectedRevision','name','description']:['operationId','expectedRevision']);
 if(!uuid(r.operationId)||operation==='CREATE'&&!year(r.year)||operation!=='CREATE'&&!digest(r.expectedRevision))throw invalid();
 return {operationId:r.operationId,year:operation==='CREATE'?r.year as number:null,expectedRevision:operation==='CREATE'?null:r.expectedRevision as string,
 fields:operation==='CREATE'||operation==='UPDATE'?fields(r):null};
}
export function requireEmptyPartnerSeasonQuery(raw:unknown){exact(raw,[]);}
function operationsRevision(){
 const r=readReleaseInfo().revision;
 return process.env.USD_VENUE_LAN_MODE!=='true'&&scopedSeasonDraftReleaseEnabled()&&/^[a-f0-9]{40}$/.test(r)&&process.env[PARTNER_SEASON_OPERATIONS_GATE]===PARTNER_SEASON_OPERATIONS_VALUE&&process.env[PARTNER_SEASON_OPERATIONS_SHA]===r?r:null;
}
function gate(operation:Operation){
 const r=operationsRevision();
 if(!r)throw new ServiceUnavailableException({code:'COUNTRY_PARTNER_SEASONS_DISABLED',message:'Изменение сезонов пока отключено'});
 if(operation==='ACTIVATE'&&process.env[PARTNER_SEASON_ACTIVATION_GATE]!==r)throw new ServiceUnavailableException({code:'COUNTRY_PARTNER_SEASON_ACTIVATION_DISABLED',message:'Активация сезона пока отключена'});
 return r;
}
function checkPolicy(scope:Scope,operation:string,seasonId?:string){
 const a={role:'PARTNER',countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageId:null};
 const base={kind:'NATIONAL',countryCode:scope.countryCode,seriesCode:scope.seriesCode};
 if(!countryAdminPolicyAllows(a,seasonId===undefined?base:{...base,seasonId},operation))throw denied();
}
function validRow(r:Row,scope:Scope){
 return id(r.id)&&r.seriesCode===scope.seriesCode&&year(r.year)&&typeof r.name==='string'&&r.name.length>0&&r.name.length<=160&&
 (r.description===null||typeof r.description==='string')&&state(r.status)&&r.isActive===(r.status==='ACTIVE')&&timestamp(r.updatedAtText)&&typeof r.historyEmpty==='boolean';
}
function revision(r:Row){
 return hash(['usd-country-partner-season-v1',r.id,r.seriesCode,r.year,r.name,r.description,r.status,r.isActive,r.updatedAtText]);
}
function availability(schemaContractObserved:boolean){
 const rls=operationsRevision();
 return {schemaContractObserved,operationsEnabled:rls!==null&&schemaContractObserved,activationReleaseEnabled:rls!==null&&schemaContractObserved&&process.env[PARTNER_SEASON_ACTIVATION_GATE]===rls,
  activationRequiresEmptySeason:true as const,closureRequiresEmptySeason:true as const};
}
async function observeSchemaContract(tx:Tx){
 // Observation only, NOT authorization: no write lock on a read path. The
 // mutation repeats the strict catalog evidence under its real table lock.
 try{await inspectScopedSeasonYearWriteContract(tx);return true;}
 catch(e){if(e instanceof ConflictException||e instanceof ServiceUnavailableException)return false;throw e;}
}
function result(r:Row,scope:Scope,replayed=false,schemaContractObserved=true,operationId?:string){
 const available=availability(schemaContractObserved);
 return {id:r.id,countryCode:scope.countryCode,seriesCode:r.seriesCode,year:r.year,name:r.name,description:r.description,status:r.status,isActive:r.isActive,
  updatedAt:r.updatedAtText,revision:revision(r),replayed,...(operationId===undefined?{}:{operationId}),...available,historyEmpty:r.historyEmpty,canEdit:available.operationsEnabled&&r.status!=='ARCHIVED',canActivate:available.activationReleaseEnabled&&r.status==='DRAFT'&&r.historyEmpty,canClose:available.operationsEnabled&&r.status!=='ARCHIVED'&&r.historyEmpty,
  registrationAuthorized:false as const,resultsAuthorized:false as const,globalAuthority:false as const};
}
const emptyHistory = Prisma.sql`NOT (
   EXISTS(SELECT 1 FROM public."Stage" WHERE "seasonId"=se.id)
   OR EXISTS(SELECT 1 FROM public."SeasonClassification" WHERE "seasonId"=se.id)
   OR EXISTS(SELECT 1 FROM public."SeasonActiveFinal" WHERE "seasonId"=se.id)
   OR EXISTS(SELECT 1 FROM public."SeasonEligibleCountry" WHERE "seasonId"=se.id)
   OR EXISTS(SELECT 1 FROM public."Disqualification" WHERE "seasonId"=se.id)
   OR EXISTS(SELECT 1 FROM public."EntryFeeParticipationCycle" WHERE "seasonId"=se.id)
   OR EXISTS(SELECT 1 FROM public."PartnerEventDraftProposal" WHERE "seasonId"=se.id)
  )`;
async function seasonRows(tx:Tx,scope:Scope,seasonId?:string,locked=false){
 // Country/series identity is from the actual authority receipt. An identifier
 // from another country can never select a row, not even by "year" fallback.
 const rows=locked?await tx.$queryRaw<Row[]>`
  SELECT se.id,se."seriesCode",se.year,se.name,se.description,se.status::text AS status,se."isActive",to_char(se."updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "updatedAtText",${emptyHistory} AS "historyEmpty"
  FROM public."Season" se WHERE se."seriesCode"=${scope.seriesCode} AND se.id=${seasonId!} FOR UPDATE OF se NOWAIT`:await tx.$queryRaw<Row[]>`
  SELECT se.id,se."seriesCode",se.year,se.name,se.description,se.status::text AS status,se."isActive",to_char(se."updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "updatedAtText",${emptyHistory} AS "historyEmpty"
  FROM public."Season" se WHERE se."seriesCode"=${scope.seriesCode} AND (${seasonId??null}::text IS NULL OR se.id=${seasonId??null}) ORDER BY se.year DESC,se.id LIMIT 1002`;
 if(rows.length>(seasonId?1:1001)||rows.some(r=>!validRow(r,scope)||seasonId!==undefined&&r.id!==seasonId)||new Set(rows.map(r=>r.year)).size!==rows.length)throw conflict();
 return rows;
}
async function one(tx:Tx,scope:Scope,seasonId:string,locked=false){
 const rows=await seasonRows(tx,scope,seasonId,locked);
 if(rows.length!==1)throw missing();
 return rows[0];
}
function readWithScope<T>(db:Db,req:AuthenticatedRequest,run:(tx:Tx,scope:Scope)=>Promise<T>){
 // Only the shared V2 grant may reach these routes; existing read-only or
 // proposal authority is not silently promoted to administration.
 return withCountryPartnerAdmin(db,req,false,run);
}
export function listRegionalPartnerSeasons(db:Db,req:AuthenticatedRequest,query:unknown={}){
 requireEmptyPartnerSeasonQuery(query);
 return readWithScope(db,req,async(tx,scope)=>{
  checkPolicy(scope,'seasons.list');const schema=await observeSchemaContract(tx);return {countryCode:scope.countryCode,seriesCode:scope.seriesCode,...availability(schema),items:(await seasonRows(tx,scope)).map(r=>result(r,scope,false,schema))};
 });
}
export function readRegionalPartnerSeason(db:Db,req:AuthenticatedRequest,seasonId:unknown,query:unknown={}){
 requireEmptyPartnerSeasonQuery(query);if(!id(seasonId))throw invalid();
 return readWithScope(db,req,async(tx,scope)=>{checkPolicy(scope,'seasons.view',seasonId);return result(await one(tx,scope,seasonId),scope,false,await observeSchemaContract(tx));});
}
const actions:Record<Operation,string>={CREATE:'COUNTRY_PARTNER_SEASON_CREATED',UPDATE:'COUNTRY_PARTNER_SEASON_UPDATED',ACTIVATE:'COUNTRY_PARTNER_SEASON_ACTIVATED',CLOSE:'COUNTRY_PARTNER_SEASON_CLOSED'};
function operationHash(scope:Scope,operation:Operation,seasonId:string|null,input:Input){
 return hash(['usd-country-partner-season-request-v1',scope.actorId,scope.operationId,scope.receiptDigest,scope.countryCode,scope.seriesCode,operation,seasonId,input]);
}
type Audit={id:string;userId:string|null;entityId:string|null;action:string;metadata:unknown};
async function readOperation(tx:Tx,scope:Scope,operation:Operation,seasonId:string|null,input:Input){
 const rows=await tx.$queryRaw<Audit[]>`
  SELECT id,"userId","entityId",action,metadata FROM public."AuditLog"
  WHERE entity='Season' AND action IN ('COUNTRY_PARTNER_SEASON_CREATED','COUNTRY_PARTNER_SEASON_UPDATED','COUNTRY_PARTNER_SEASON_ACTIVATED','COUNTRY_PARTNER_SEASON_CLOSED')
   AND metadata->>'operationId'=${input.operationId} LIMIT 2 FOR SHARE`;
 if(!rows.length)return null;
 if(rows.length!==1)throw conflict();
 const audit=rows[0],meta=audit.metadata;
 if(!meta||typeof meta!=='object'||Array.isArray(meta))throw conflict();
 const m=meta as Record<string,unknown>;
 if(audit.userId!==scope.actorId||audit.action!==actions[operation]||!id(audit.entityId)||seasonId!==null&&audit.entityId!==seasonId||
 m.operationId!==input.operationId||m.countryCode!==scope.countryCode||m.seriesCode!==scope.seriesCode||m.authorityOperationId!==scope.operationId||
 m.requestDigest!==operationHash(scope,operation,seasonId,input)||!digest(m.resultRevision))throw conflict();
 // Replay never re-applies old commands or resurrects an older revision.
 const current=await one(tx,scope,audit.entityId,true);
 if(revision(current)!==m.resultRevision)throw conflict();
 return result(current,scope,true,true,input.operationId);
}
async function requireEmptyHistory(tx:Tx,seasonId:string){
 // No official national final/registration/fee reconciliation exists yet.
 // Only completely empty seasons can be activated or closed in this slice.
 // Season FOR UPDATE + Stage SHARE (NOWAIT) + stage-season mutex exclude
 // concurrent child writers; check *all* links, even deleted stages.
 const rows=await tx.$queryRaw<{empty:boolean}[]>`SELECT ${emptyHistory} AS empty FROM public."Season" se WHERE se.id=${seasonId}`;
 if(rows.length!==1||rows[0].empty!==true)throw held();
}
async function save(tx:Tx,scope:Scope,operation:Operation,seasonId:string|null,input:Input){
 if(operation==='CREATE'){
  const same=await tx.$queryRaw<{id:string}[]>`SELECT id FROM public."Season" WHERE "seriesCode"=${scope.seriesCode} AND year=${input.year!} LIMIT 2`;
  if(same.length)throw conflict('COUNTRY_PARTNER_SEASON_YEAR_EXISTS','Сезон этой спортивной серии уже существует');
  const newId=randomUUID(),f=input.fields!;
  const rows=await tx.$queryRaw<{id:string}[]>`
   INSERT INTO public."Season" (id,"seriesCode",year,name,description,status,"isActive","updatedAt")
   VALUES (${newId},${scope.seriesCode},${input.year!},${f.name},${f.description},'DRAFT',false,clock_timestamp()) RETURNING id`;
  if(rows.length!==1||rows[0].id!==newId)throw conflict();
  const created=await one(tx,scope,newId);
  if(created.year!==input.year||created.name!==f.name||created.description!==f.description||created.status!=='DRAFT'||created.isActive)throw conflict();
  return {before:null,after:created};
 }
 const previous=await one(tx,scope,seasonId!,true);
 if(revision(previous)!==input.expectedRevision||previous.status==='ARCHIVED')throw conflict();
 let nextState:State=previous.status;
 let nextFields:Fields={name:previous.name,description:previous.description};
 if(operation==='UPDATE'){
  nextFields=input.fields!;
  if(previous.name===nextFields.name&&previous.description===nextFields.description)throw conflict('COUNTRY_PARTNER_SEASON_NO_CHANGES','Нет изменений для сохранения');
 }else if(operation==='ACTIVATE'){
  if(previous.status!=='DRAFT')throw conflict();
  await requireEmptyHistory(tx,previous.id);nextState='ACTIVE';
 }else{await requireEmptyHistory(tx,previous.id);nextState='ARCHIVED';}
 const updated=await tx.$queryRaw<{id:string}[]>`
  UPDATE public."Season" SET name=${nextFields.name},description=${nextFields.description},status=${nextState}::"SeasonStatus","isActive"=${nextState==='ACTIVE'},
   "updatedAt"=GREATEST(clock_timestamp(),"updatedAt"+interval '1 millisecond')
  WHERE id=${previous.id} AND "seriesCode"=${scope.seriesCode}
   AND year=${previous.year} AND status=${previous.status}::"SeasonStatus" AND "isActive"=${previous.isActive} AND "updatedAt"=${previous.updatedAtText}::timestamptz RETURNING id`;
 if(updated.length!==1||updated[0].id!==previous.id)throw conflict();
 const after=await one(tx,scope,previous.id);
 if(after.year!==previous.year||after.name!==nextFields.name||after.description!==nextFields.description||after.status!==nextState||after.updatedAtText<=previous.updatedAtText)throw conflict();
 return {before:previous,after};
}
export async function writeRegionalPartnerSeason(db:Db,req:AuthenticatedRequest,operation:Operation,seasonId:unknown,raw:unknown){
 if(!Object.hasOwn(actions,operation)||operation==='CREATE'&&seasonId!==null||operation!=='CREATE'&&!id(seasonId))throw invalid();
 const target=seasonId as string|null,input=readPartnerSeasonInput(operation,raw);gate(operation);
 try{return await db.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL lock_timeout='3000ms'`;
  const scope=await beginCountryPartnerAdminWrite(tx,req);
  checkPolicy(scope,operation==='CREATE'?'seasons.create':operation==='CLOSE'?'seasons.close':'seasons.update',target??undefined);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-country-partner-season-op-v1'),hashtext(${input.operationId}))`;
  // Refuse the expand-only 167 schema even if year is currently unused.
  await requireScopedSeasonYearContract(tx);
  if(operation==='ACTIVATE'||operation==='CLOSE'){
   await tx.$executeRaw`LOCK TABLE public."Stage" IN SHARE MODE NOWAIT`;
   const acquired=await tx.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(hashtext('usd-stage-number'),hashtext(${target!})) AS locked`;
   if(acquired.length!==1||acquired[0].locked!==true)throw conflict();
  }
  await assertCurrentCountryPartnerAdmin(tx,scope);
  const releaseSha=gate(operation);
  const replay=await readOperation(tx,scope,operation,target,input);
  if(replay)return replay;
  const {before,after}=await save(tx,scope,operation,target,input);
  await tx.auditLog.create({data:{userId:scope.actorId,entity:'Season',entityId:after.id,action:actions[operation],
   metadata:{operationId:input.operationId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,authorityOperationId:scope.operationId,authorityReceiptDigest:scope.receiptDigest,
    requestDigest:operationHash(scope,operation,target,input),releaseSha,beforeRevision:before?revision(before):null,resultRevision:revision(after),
    year:after.year,previousStatus:before?.status??null,status:after.status}}});
  return result(after,scope,false,true,input.operationId);
 },{isolationLevel:'ReadCommitted',maxWait:3000,timeout:14000});}catch(e){
  if(isLegacyRawLockConflict(e)||isScopedSeasonLockUnavailable(e)||isPrismaWriteConflict(e)||!!e&&typeof e==='object'&&'code' in e&&['P2002','P2003','P2028'].includes(String(e.code)))throw conflict();
  throw e;
 }
}
