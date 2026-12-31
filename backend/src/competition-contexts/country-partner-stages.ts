import {createHash,randomUUID} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {PrismaService} from '../prisma/prisma.service';
import {Prisma} from '../generated/prisma/client';
import {countryAdminPolicyAllows} from '../common/regional-country-admin-policy';
import {lockStageSeason} from '../stages/stage-final-state';
import {stageCalendarDate} from '../stages/stage-schedule';
import {isCanonicalStageInstant,readScopedStageStamp} from './stage-draft-revision';
import {inspectScopedSeasonYearWriteContract,isScopedSeasonLockUnavailable,requireScopedSeasonYearContract,scopedSeasonDraftReleaseEnabled} from './scoped-season-draft';
import {assertCurrentCountryPartnerAdmin,COUNTRY_PARTNER_ADMIN_CAPABILITY,type CountryPartnerAdminCredential,type CountryPartnerAdminScope,withCountryPartnerAdmin} from './country-partner-admin-authority';

type Db=Pick<PrismaService,'$transaction'>;type Tx=Prisma.TransactionClient;
type Fields={name:string;city:string|null;calendarDate:string};
type Input=Fields&{operationId:string;seasonId:string|null;expectedRevision:string|null};
type Receipt=Fields&{operationId:string;stageId:string;actorId:string|null;grantOperationId:string;grantReceiptDigest:string;seasonId:string;countryCode:string;seriesCode:string;stageNumber:number;generation:number;kind:'CREATE'|'EDIT';previousRevision:string|null;previousReceiptDigest:string|null;revision:string;requestDigest:string;receiptDigest:string};
type StageStatus='DRAFT'|'PUBLISHED'|'COMPLETED'|'CANCELLED';
type SeasonStatus='DRAFT'|'ACTIVE'|'ARCHIVED';
type StageRow=Fields&{id:string;seasonId:string;stageNumber:number;status:StageStatus;revision:string;dateText:string;year:number;seasonStatus:SeasonStatus;seasonActive:boolean;clean:boolean;receipt:unknown};
type Stage=Fields&{id:string;seasonId:string;stageNumber:number;status:StageStatus;revision:string;editable:boolean};
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const invalid=()=>new BadRequestException('Укажите точные данные этапа и идентификатор операции');
const stale=()=>new ConflictException('Этап или его версия изменились. Обновите календарь.');
const missing=()=>new NotFoundException('Этап не найден');
const stageContractDisabled=()=>new ServiceUnavailableException({code:'COUNTRY_PARTNER_STAGE_CONTRACT_DISABLED',message:'Управление этапами отключено до завершения перехода на ключ серии и года'});
const editableConflict=()=>new ConflictException({code:'COUNTRY_PARTNER_STAGE_NOT_EDITABLE',message:'Черновик имеет связанную или неподтверждённую историю. Изменение пока недоступно.'});
const flags={capability:COUNTRY_PARTNER_ADMIN_CAPABILITY,globalAuthority:false as const,publishAuthorized:false as const,limit:500};
const statuses=['DRAFT','PUBLISHED','COMPLETED','CANCELLED'] as const;
const seasonStatuses=['DRAFT','ACTIVE','ARCHIVED'] as const;
function exact(value:unknown,keys:readonly string[]){
 if(!value||typeof value!=='object'||isProxy(value)||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();const d=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 return Object.fromEntries(keys.map(k=>[k,d[k].value]));
}
function fieldText(v:unknown,max:number){if(typeof v!=='string'||/[\p{Cc}\p{Bidi_Control}]/u.test(v))throw invalid();const s=v.trim().normalize('NFC');if(!s||s.length>max)throw invalid();return s;}
function calendarDate(v:unknown):v is string{return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&stageCalendarDate(v)===v&&Number(v.slice(0,4))>=2000&&Number(v.slice(0,4))<=3000;}
function fields(raw:Record<string,unknown>):Fields{if(!calendarDate(raw.calendarDate))throw invalid();return {name:fieldText(raw.name,160),city:raw.city===null?null:fieldText(raw.city,120),calendarDate:raw.calendarDate};}
export function readCountryPartnerStageInput(value:unknown,editing:boolean):Input{
 const r=exact(value,editing?['operationId','expectedRevision','name','city','calendarDate']:['operationId','seasonId','name','city','calendarDate']);
 if(!uuid(r.operationId)||editing&&!isCanonicalStageInstant(r.expectedRevision)||!editing&&!id(r.seasonId))throw invalid();
 return {operationId:r.operationId,seasonId:editing?null:r.seasonId as string,expectedRevision:editing?r.expectedRevision as string:null,...fields(r)};
}
const sameFields=(a:Fields,b:Fields)=>a.name===b.name&&a.city===b.city&&a.calendarDate===b.calendarDate;
function receiptHash(r:Omit<Receipt,'receiptDigest'>){return hash(['usd-country-partner-stage-command',1,r.operationId,r.stageId,r.grantOperationId,r.grantReceiptDigest,r.seasonId,r.countryCode,r.seriesCode,r.stageNumber,r.generation,r.kind,r.previousRevision,r.previousReceiptDigest,r.revision,r.name,r.city,r.calendarDate,r.requestDigest]);}
function validReceipt(raw:unknown):raw is Receipt{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return false;
 const r=raw as Receipt;
 try{return uuid(r.operationId)&&uuid(r.stageId)&&(r.actorId===null||id(r.actorId))&&uuid(r.grantOperationId)&&digest(r.grantReceiptDigest)&&id(r.seasonId)&&/^[A-Z]{2}$/.test(r.countryCode)&&r.countryCode!=='RU'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(r.seriesCode)&&!['RU','INT'].includes(r.seriesCode)&&Number.isSafeInteger(r.stageNumber)&&r.stageNumber>=1&&r.stageNumber<=999&&Number.isSafeInteger(r.generation)&&r.generation>=1&&r.generation<=256&&(r.generation===1?r.kind==='CREATE'&&r.previousRevision===null&&r.previousReceiptDigest===null:r.kind==='EDIT'&&isCanonicalStageInstant(r.previousRevision)&&r.previousRevision<r.revision&&digest(r.previousReceiptDigest))&&isCanonicalStageInstant(r.revision)&&sameFields(r,fields(r))&&digest(r.requestDigest)&&digest(r.receiptDigest)&&receiptHash(r)===r.receiptDigest;}catch{return false;}
}
const receiptMatches=(r:Receipt,s:StageRow,scope:CountryPartnerAdminScope)=>r.stageId===s.id&&r.seasonId===s.seasonId&&r.countryCode===scope.countryCode&&r.seriesCode===scope.seriesCode&&r.stageNumber===s.stageNumber&&r.revision===s.revision&&sameFields(r,s)&&s.dateText===r.calendarDate+'T12:00:00.000Z';
const projectionEditable=(s:StageRow,scope:CountryPartnerAdminScope)=>s.status==='DRAFT'&&s.seasonStatus==='ACTIVE'&&s.seasonActive===true&&s.clean===true&&Number(s.calendarDate.slice(0,4))===s.year&&validReceipt(s.receipt)&&s.receipt.generation<256&&receiptMatches(s.receipt,s,scope);
function project(s:StageRow,scope:CountryPartnerAdminScope):Stage{
 if(!id(s.id)||!id(s.seasonId)||!Number.isSafeInteger(s.stageNumber)||s.stageNumber<1||!statuses.includes(s.status)||!seasonStatuses.includes(s.seasonStatus)||!isCanonicalStageInstant(s.revision)||!calendarDate(s.calendarDate)||!isCanonicalStageInstant(s.dateText)||s.dateText.slice(0,10)!==s.calendarDate||typeof s.name!=='string'||!s.name.trim()||s.name.length>250||/[\p{Cc}\p{Bidi_Control}]/u.test(s.name)||s.city!==null&&(typeof s.city!=='string'||!s.city.trim()||s.city.length>200||/[\p{Cc}\p{Bidi_Control}]/u.test(s.city)))throw stale();
 return {id:s.id,seasonId:s.seasonId,stageNumber:s.stageNumber,name:s.name,city:s.city,calendarDate:s.calendarDate,status:s.status,revision:s.revision,editable:projectionEditable(s,scope)};
}
/** Read and write preflight use exactly the same protected-state/dependency
 * expression. The write also holds the Stage row, season/Stage table locks
 * and the existing per-stage admission mutex before this observation. */
const clean=Prisma.sql`(st.status='DRAFT' AND st."isDeleted"=false AND st."registrationOpen"=false
 AND st."registrationStartsAt" IS NULL AND st."registrationEndsAt" IS NULL AND st."resultsPublishedAt" IS NULL
 AND st."startTimeMsk" IS NULL AND st."eventTimeZone" IS NULL AND st."startsAt" IS NULL
 AND st."rulesSnapshot" IS NULL AND st."criticalNoticeBaseline" IS NULL AND st."criticalNoticeRevision"=0 AND st."criticalNoticeState"='IDLE' AND st."criticalNoticeSentAt" IS NULL AND st."legacyId" IS NULL
 AND st.description IS NULL AND st.venue IS NULL AND st.address IS NULL AND st.latitude IS NULL AND st.longitude IS NULL
 AND NOT EXISTS(SELECT 1 FROM "StageMetadata" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "SeasonActiveFinal" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "StageClass" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "Registration" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "RegistrationNumber" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "ParticipantStageInspection" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "Record" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "ImportJob" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "Disqualification" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "EntryFeeParticipationCycle" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "StageEntryFeeTariffVersion" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "StageEntryFeeTariffCurrent" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "EntryFeeTariffOperation" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "VenueSyncAuthorization" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "MarketOfflineBatch" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "MarketOrder" x WHERE x."receivingStageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "MarketCommercialOrder" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "MarketEventPickupProof" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "MarketSandboxCheckout" x WHERE x."eventId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "MarketCommercialPickupProof" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "MarketIssueGrant" x WHERE x.method='EVENT' AND x."eventRef"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "UserStageRoleGrant" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "EmailNotificationLog" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "PushMessage" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "VenueReturnReview" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "PartnerEventDraftReview" x WHERE x."stageId"=st.id)
 AND NOT EXISTS(SELECT 1 FROM "CountryPartnerStageCalendarPublication" x WHERE x."stageId"=st.id))`;
const receiptJson=Prisma.sql`json_build_object('operationId',op."operationId"::text,'stageId',op."stageId",'actorId',op."actorId",'grantOperationId',op."grantOperationId"::text,'grantReceiptDigest',op."grantReceiptDigest",'seasonId',op."seasonId",'countryCode',op."countryCode",'seriesCode',op."seriesCode",'stageNumber',op."stageNumber",'generation',op.generation,'kind',op.kind,'previousRevision',to_char(op."previousRevision" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'previousReceiptDigest',op."previousReceiptDigest",'revision',to_char(op.revision AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'name',op.name,'city',op.city,'calendarDate',to_char(op."calendarDate",'YYYY-MM-DD'),'requestDigest',op."requestDigest",'receiptDigest',op."receiptDigest")`;
async function rows(tx:Tx,scope:CountryPartnerAdminScope,stageId:string|null){
 return tx.$queryRaw<StageRow[]>`SELECT st.id,st."seasonId",st."stageNumber",st.name,st.city,to_char(st.date,'YYYY-MM-DD') AS "calendarDate",to_char(st.date,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "dateText",to_char(st."updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision,st.status::text AS status,se.year,se.status::text AS "seasonStatus",se."isActive" AS "seasonActive",CASE WHEN op."operationId" IS NOT NULL THEN ${clean} ELSE false END AS clean,CASE WHEN op."operationId" IS NOT NULL THEN ${receiptJson} ELSE NULL END AS receipt
 FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode"
 LEFT JOIN LATERAL(SELECT * FROM "CountryPartnerStageOperation" x WHERE x."stageId"=st.id ORDER BY generation DESC LIMIT 1) op ON true
 WHERE se."seriesCode"=${scope.seriesCode} AND st."hostCountryCode"=${scope.countryCode} AND cs.kind='NATIONAL' AND c.code=${scope.countryCode} AND c."isEnabled" AND cs."isEnabled" AND st."isDeleted"=false AND (${stageId}::text IS NULL OR st.id=${stageId})
 ORDER BY st.date ASC,st.id ASC LIMIT 501`;
}
async function one(tx:Tx,scope:CountryPartnerAdminScope,stageId:string){const result=await rows(tx,scope,stageId);if(result.length!==1||result[0].id!==stageId)throw missing();return result[0];}
function assertStagePolicy(scope:CountryPartnerAdminScope,operation:'stages.list'|'stages.create'|'stages.view'|'stages.update'|'stages.publish'|'stages.cancel',seasonId?:string,stageId?:string){
 const a={role:'PARTNER',countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageId:null};
 const base={kind:'NATIONAL',countryCode:scope.countryCode,seriesCode:scope.seriesCode};
 const target=operation==='stages.list'?base:operation==='stages.create'?{...base,seasonId}:{...base,seasonId,stageId,hostCountryCode:scope.countryCode};
 if(!countryAdminPolicyAllows(a,target,operation))throw new ForbiddenException('Действие недоступно для назначения');
}
function requireStageContractMode(){if(!scopedSeasonDraftReleaseEnabled())throw stageContractDisabled();}
export function listCountryPartnerStages(db:Db,req:CountryPartnerAdminCredential){return withCountryPartnerAdmin(db,req,false,async(tx,scope)=>{
 assertStagePolicy(scope,'stages.list');requireStageContractMode();await inspectScopedSeasonYearWriteContract(tx);
 const seasons=await tx.$queryRaw<{id:string;year:number;name:string;status:SeasonStatus;isActive:boolean}[]>`SELECT id,year,name,status::text AS status,"isActive" FROM "Season" WHERE "seriesCode"=${scope.seriesCode} ORDER BY year DESC,id LIMIT 129`;
 if(seasons.length>128||seasons.some(s=>!id(s.id)||!Number.isSafeInteger(s.year)||s.year<2000||s.year>3000||typeof s.name!=='string'||!s.name.trim()||s.name.length>160||!seasonStatuses.includes(s.status)||typeof s.isActive!=='boolean'))throw stale();
 const stages=await rows(tx,scope,null);if(stages.length>500)throw stale();
 const seasonIds=new Set(seasons.map(s=>s.id));if(stages.some(s=>!seasonIds.has(s.seasonId)))throw stale();
 return {countryCode:scope.countryCode,seriesCode:scope.seriesCode,seasons,stages:stages.map(s=>project(s,scope)),...flags};
});}
export function readCountryPartnerStage(db:Db,req:CountryPartnerAdminCredential,stageId:unknown){
 if(!id(stageId))throw invalid();
 return withCountryPartnerAdmin(db,req,false,async(tx,scope)=>{requireStageContractMode();await inspectScopedSeasonYearWriteContract(tx);const row=await one(tx,scope,stageId);assertStagePolicy(scope,'stages.view',row.seasonId,row.id);return project(row,scope);});
}
async function byOperation(tx:Tx,operationId:string){
 const rows=await tx.$queryRaw<{receipt:unknown}[]>`SELECT ${receiptJson} AS receipt FROM "CountryPartnerStageOperation" op WHERE op."operationId"=${operationId}::uuid LIMIT 1`;
 if(rows.length>1||rows[0]&&!validReceipt(rows[0].receipt))throw stale();
 return (rows[0]?.receipt as Receipt|undefined)??null;
}
async function lockSeason(tx:Tx,scope:CountryPartnerAdminScope,seasonId:string,date:string){
 await lockStageSeason(tx,seasonId);
 const seasons=await tx.$queryRaw<{id:string;year:number}[]>`SELECT se.id,se.year FROM "Season" se WHERE se.id=${seasonId} AND se."seriesCode"=${scope.seriesCode} AND se.status='ACTIVE' AND se."isActive" FOR SHARE`;
 if(seasons.length!==1||seasons[0].id!==seasonId)throw missing();if(seasons[0].year!==Number(date.slice(0,4)))throw invalid();
}
async function exactStageIndex(tx:Tx){
 const [index]=await tx.$queryRaw<{safe:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class x ON x.oid=i.indexrelid JOIN pg_catalog.pg_am am ON am.oid=x.relam WHERE i.indrelid='public."Stage"'::regclass AND x.relname='Stage_seasonId_stageNumber_key' AND i.indisunique AND i.indisvalid AND i.indisready AND i.indimmediate AND NOT i.indisexclusion AND NOT i.indnullsnotdistinct AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnkeyatts=2 AND i.indnatts=2 AND am.amname='btree' AND pg_get_indexdef(i.indexrelid,1,true)='"seasonId"' AND pg_get_indexdef(i.indexrelid,2,true)='"stageNumber"') AS safe`;
 if(index?.safe!==true)throw stale();
}
async function lockStage(tx:Tx,scope:CountryPartnerAdminScope,stageId:string,seasonId:string){
 await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${stageId}))`;
 const locked=await tx.$queryRaw<{id:string}[]>`SELECT st.id FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${stageId} AND st."seasonId"=${seasonId} AND st."hostCountryCode"=${scope.countryCode} AND se."seriesCode"=${scope.seriesCode} AND st."isDeleted"=false FOR UPDATE OF st`;
 if(locked.length!==1||locked[0].id!==stageId)throw missing();
}
async function naturalDuplicate(tx:Tx,scope:CountryPartnerAdminScope,seasonId:string,input:Fields,exclude:string|null){
 const duplicate=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Stage" WHERE "seasonId"=${seasonId} AND "hostCountryCode"=${scope.countryCode} AND name=${input.name} AND city IS NOT DISTINCT FROM ${input.city}::text AND date>=${input.calendarDate}::date::timestamp AND date<(${input.calendarDate}::date+1)::timestamp AND (${exclude}::text IS NULL OR id<>${exclude}) LIMIT 1`;
 if(duplicate.length)throw new ConflictException('Этап с таким названием, городом и датой уже существует в сезоне');
}
/** Internal calendar-publication composition, not a second API authorization
 * shortcut. Each route still authenticates the exact country-admin session and
 * checks its separate release/policy pin. */
export async function readCountryPartnerCalendarStage(tx:Tx,scope:CountryPartnerAdminScope,stageId:string,operation:'stages.publish'|'stages.cancel'='stages.publish'){
 requireStageContractMode();await inspectScopedSeasonYearWriteContract(tx);
 const s=await one(tx,scope,stageId);assertStagePolicy(scope,operation,s.seasonId,s.id);return s;
}
export async function lockCountryPartnerCalendarStage(tx:Tx,scope:CountryPartnerAdminScope,stageId:string,operation:'stages.publish'|'stages.cancel'='stages.publish'){
 requireStageContractMode();await requireScopedSeasonYearContract(tx);
 await tx.$executeRaw`LOCK TABLE public."Stage" IN SHARE UPDATE EXCLUSIVE MODE`;
 await exactStageIndex(tx);
 const hint=await tx.$queryRaw<{seasonId:string;calendarDate:string}[]>`SELECT st."seasonId",to_char(st.date,'YYYY-MM-DD') AS "calendarDate" FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${stageId} AND st."hostCountryCode"=${scope.countryCode} AND se."seriesCode"=${scope.seriesCode} AND st."isDeleted"=false`;
 if(hint.length!==1||!id(hint[0].seasonId)||!calendarDate(hint[0].calendarDate))throw missing();
 await lockSeason(tx,scope,hint[0].seasonId,hint[0].calendarDate);
 await lockStage(tx,scope,stageId,hint[0].seasonId);
 await assertCurrentCountryPartnerAdmin(tx,scope);
 const s=await one(tx,scope,stageId);assertStagePolicy(scope,operation,s.seasonId,s.id);return s;
}
export function countryPartnerCalendarDraftSource(row:StageRow,scope:CountryPartnerAdminScope){
 if(!projectionEditable(row,scope)||!validReceipt(row.receipt))return null;
 return row.receipt;
}
export function countryPartnerCalendarHistoricalSource(row:StageRow){
 return validReceipt(row.receipt)?row.receipt:null;
}
/** Only direct, unpublished, never-operated national Stage drafts. No central
 * proposal, approval or owner-of-draft restriction. Any separately authorised
 * administrator of the exact country may edit the same safe direct draft.
 * Existing historical/central stages remain read-only pending adoption proof.
 */
export async function writeCountryPartnerStage(db:Db,req:CountryPartnerAdminCredential,stageId:unknown,raw:unknown){
 const editing=stageId!==null;if(editing&&!id(stageId))throw invalid();const input=readCountryPartnerStageInput(raw,editing);
 try{return await withCountryPartnerAdmin(db,req,true,async(tx,scope)=>{
  requireStageContractMode();
  await requireScopedSeasonYearContract(tx);
  await tx.$executeRaw`LOCK TABLE public."Stage" IN SHARE UPDATE EXCLUSIVE MODE`;
  await exactStageIndex(tx);
  // Serialize operation UUID reuse across partners and their exact countries.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-country-partner-stage-op'),hashtext(${input.operationId}))`;
  const requestDigest=hash(['usd-country-partner-stage-command-request',1,scope.actorId,scope.operationId,scope.receiptDigest,editing?'EDIT':'CREATE',stageId,input]);
  const prior=await byOperation(tx,input.operationId);
  let targetId:string|null=editing?stageId as string:null,seasonId=input.seasonId;
  if(prior){
   if(prior.actorId!==scope.actorId||prior.grantOperationId!==scope.operationId||prior.grantReceiptDigest!==scope.receiptDigest||prior.countryCode!==scope.countryCode||prior.seriesCode!==scope.seriesCode||prior.requestDigest!==requestDigest||prior.kind!==(editing?'EDIT':'CREATE')||editing&&prior.stageId!==stageId)throw stale();
   targetId=prior.stageId;seasonId=prior.seasonId;
  }else if(editing){
   // Scope-filtered preflight only. Never fetch a foreign stage by ID.
   const hint=await tx.$queryRaw<{seasonId:string}[]>`SELECT st."seasonId" FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${stageId as string} AND st."hostCountryCode"=${scope.countryCode} AND se."seriesCode"=${scope.seriesCode} AND st."isDeleted"=false`;
   if(hint.length!==1||!id(hint[0].seasonId))throw missing();seasonId=hint[0].seasonId;
  }
  if(!id(seasonId))throw invalid();
  await lockSeason(tx,scope,seasonId,input.calendarDate);
  if(targetId!==null)await lockStage(tx,scope,targetId,seasonId);
  // Canonical domain locks now held. Only this second authority check
  // (not the preliminary scope or JWT) authorizes the following mutation.
  await assertCurrentCountryPartnerAdmin(tx,scope);
  assertStagePolicy(scope,editing?'stages.update':'stages.create',seasonId,editing?targetId??undefined:undefined);
  const current=targetId!==null?await one(tx,scope,targetId):null;
  if(prior){
   if(!current||!validReceipt(current.receipt)||current.receipt.receiptDigest!==prior.receiptDigest||current.receipt.operationId!==prior.operationId||!receiptMatches(prior,current,scope)||current.clean!==true||current.status!=='DRAFT')throw stale();
   return {...project(current,scope),operationId:prior.operationId,replayed:true};
  }
  if(current&&(!projectionEditable(current,scope)||!validReceipt(current.receipt)))throw editableConflict();
  if(current&&(current.revision!==input.expectedRevision||sameFields(current,input)))throw stale();
  await naturalDuplicate(tx,scope,seasonId,input,targetId);
  let stageNumber=current?.stageNumber;
  if(stageNumber===undefined){const max=(await tx.stage.aggregate({where:{seasonId},_max:{stageNumber:true}}))._max.stageNumber;if(max!==null&&(!Number.isSafeInteger(max)||max<1||max>=999))throw stale();stageNumber=(max??0)+1;}
  const receipt=current?.receipt;if(current&&!validReceipt(receipt))throw stale();
  const previous=current&&validReceipt(receipt)?receipt:null;
  const revision=new Date(Math.max(Date.now(),current?Date.parse(current.revision)+1:0)).toISOString();
  const outId=targetId??randomUUID(),generation=(previous?.generation??0)+1;
  const body:Omit<Receipt,'receiptDigest'>={operationId:input.operationId,stageId:outId,actorId:scope.actorId,grantOperationId:scope.operationId,grantReceiptDigest:scope.receiptDigest,seasonId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageNumber,generation,kind:editing?'EDIT':'CREATE',previousRevision:previous?.revision??null,previousReceiptDigest:previous?.receiptDigest??null,revision,name:input.name,city:input.city,calendarDate:input.calendarDate,requestDigest};
  const receiptDigest=receiptHash(body);
  const inserted=await tx.$executeRaw`INSERT INTO "CountryPartnerStageOperation" ("operationId","stageId","actorId","grantOperationId","grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber",generation,kind,"previousRevision","previousReceiptDigest",revision,name,city,"calendarDate","requestDigest","receiptDigest") VALUES (${body.operationId}::uuid,${outId},${scope.actorId},${scope.operationId}::uuid,${scope.receiptDigest},${seasonId},${scope.countryCode},${scope.seriesCode},${stageNumber},${generation},${body.kind},${body.previousRevision}::timestamptz,${body.previousReceiptDigest},${revision}::timestamptz,${input.name},${input.city}::text,${input.calendarDate}::date,${requestDigest},${receiptDigest})`;
  if(inserted!==1)throw stale();
  const changed=current?await tx.$executeRaw`UPDATE "Stage" SET name=${input.name},city=${input.city}::text,date=${input.calendarDate}::date::timestamp+interval '12 hours',"updatedAt"=${revision}::timestamptz WHERE id=${outId} AND "seasonId"=${seasonId} AND "hostCountryCode"=${scope.countryCode} AND "stageNumber"=${stageNumber} AND "updatedAt"=${current.revision}::timestamptz AND date=${current.dateText.slice(0,-1)}::timestamp AND name=${current.name} AND city IS NOT DISTINCT FROM ${current.city}::text AND status='DRAFT' AND "isDeleted"=false AND "registrationOpen"=false`:
   await tx.$executeRaw`INSERT INTO "Stage" (id,"seasonId","stageNumber",name,city,date,"hostCountryCode",status,"isDeleted","registrationOpen","updatedAt") VALUES (${outId},${seasonId},${stageNumber},${input.name},${input.city}::text,${input.calendarDate}::date::timestamp+interval '12 hours',${scope.countryCode},'DRAFT',false,false,${revision}::timestamptz)`;
  const stamp=await readScopedStageStamp(tx,outId),saved=await one(tx,scope,outId);
  if(changed!==1||!stamp||stamp.dateText!==input.calendarDate+'T12:00:00.000Z'||stamp.updatedAtText!==revision||!validReceipt(saved.receipt)||saved.receipt.receiptDigest!==receiptDigest||!receiptMatches(saved.receipt,saved,scope)||saved.clean!==true||saved.status!=='DRAFT')throw stale();
  // Durable command receipt retains anonymous operational lineage even if an
  // actor/audit log is later erased; the ordinary user audit is supplementary.
  await tx.auditLog.create({data:{userId:scope.actorId,action:editing?'COUNTRY_PARTNER_STAGE_EDITED':'COUNTRY_PARTNER_STAGE_CREATED',entity:'Stage',entityId:outId,metadata:{operationId:body.operationId,receiptDigest,grantOperationId:scope.operationId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,seasonId,stageNumber,revision,previousRevision:body.previousRevision,status:'DRAFT'}}});
  return {...project(saved,scope),operationId:input.operationId,replayed:false};
 });}catch(e){if(isScopedSeasonLockUnavailable(e))throw stale();throw e;}
}
