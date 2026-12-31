import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {withCountryPartnerAdmin,type CountryPartnerAdminCredential} from './country-partner-admin-authority';
import {lockCountryPartnerCalendarStage,readCountryPartnerCalendarStage} from './country-partner-stages';
import {countryCalendarPublicationReceipt,matchesCountryCalendarPublication} from './country-partner-calendar-publication';
import {countryCalendarWithdrawalReceipt,countryCalendarWithdrawalRevision,matchesCalendarWithdrawal,normalizedWithdrawalReason,requireCountryCalendarWithdrawalRelease,type CalendarWithdrawal,withdrawalProjection,withdrawalReceiptHash,withdrawalFlags} from './country-partner-calendar-withdrawal-proof';
import {isCanonicalStageInstant} from './stage-draft-revision';
import {isScopedSeasonLockUnavailable} from './scoped-season-draft';

type Tx=Prisma.TransactionClient;type Db=Pick<PrismaService,'$transaction'>;
type Input={operationId:string;expectedRevision:string;publicationReceiptDigest:string;reason:string};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const invalid=()=>new BadRequestException('Укажите точную версию публикации и причину отмены');
const stale=()=>new ConflictException('Календарный этап или его версия изменилась');
const protectedStage=()=>new ConflictException({code:'COUNTRY_CALENDAR_WITHDRAWAL_HISTORY_PROTECTED',message:'У этапа есть связанные данные. Требуется отдельный процесс отмены соревнования.'});
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function readCountryCalendarWithdrawalInput(raw:unknown):Input{
 const keys=['operationId','expectedRevision','publicationReceiptDigest','reason'];
 if(!raw||typeof raw!=='object'||isProxy(raw)||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw invalid();const d=Object.getOwnPropertyDescriptors(raw);if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 const r=Object.fromEntries(keys.map(k=>[k,d[k].value])),reason=normalizedWithdrawalReason(r.reason);
 if(!uuid(r.operationId)||!isCanonicalStageInstant(r.expectedRevision)||!digest(r.publicationReceiptDigest)||reason===null)throw invalid();
 return {operationId:r.operationId,expectedRevision:r.expectedRevision,publicationReceiptDigest:r.publicationReceiptDigest,reason};
}
/** The narrow withdrawal route is intentionally unavailable once a
 * calendar-only event has any competitive, registration, finance, judge,
 * notice, venue or market history. Ordinary cancellation needs a different
 * workflow for those cases. This check is repeated by the append trigger. */
async function noWithdrawalHistory(tx:Tx,stageId:string){
 const rows=await tx.$queryRaw<{safe:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${stageId} AND se.status='ACTIVE' AND se."isActive" AND st.status='PUBLISHED' AND NOT st."isDeleted" AND NOT st."registrationOpen" AND st."registrationStartsAt" IS NULL AND st."registrationEndsAt" IS NULL AND st."resultsPublishedAt" IS NULL AND st."startTimeMsk" IS NULL AND st."rulesSnapshot" IS NULL AND st."criticalNoticeBaseline" IS NULL AND st."criticalNoticeRevision"=0 AND st."criticalNoticeState"='IDLE' AND st."criticalNoticeSentAt" IS NULL AND st."legacyId" IS NULL AND st.description IS NULL AND st.venue IS NULL AND st.address IS NULL AND st.latitude IS NULL AND st.longitude IS NULL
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
 AND NOT EXISTS(SELECT 1 FROM "CountryPartnerStageCalendarWithdrawal" x WHERE x."stageId"=st.id)) AS safe`;
 return rows.length===1&&rows[0].safe===true;
}
/** Diagnostic only. Existing terminal receipt remains inspectable with the
 * withdrawal write gate off; no authority or state is changed by a GET. */
export function readCountryCalendarWithdrawal(db:Db,req:CountryPartnerAdminCredential,stageId:unknown){
 if(!id(stageId))throw invalid();
 return withCountryPartnerAdmin(db,req,false,async(tx,scope)=>{
  const stage=await readCountryPartnerCalendarStage(tx,scope,stageId,'stages.cancel');
  const publication=await countryCalendarPublicationReceipt(tx,stageId),prior=await countryCalendarWithdrawalReceipt(tx,stageId,null,true);
  if(prior&&(!publication||!await matchesCalendarWithdrawal(tx,scope,stage,publication,prior)))throw stale();
  const blocker=prior?'ALREADY_WITHDRAWN':!countryCalendarWithdrawalRevision()?'RELEASE_DISABLED':!publication||!await matchesCountryCalendarPublication(tx,scope,stage,publication)||!await noWithdrawalHistory(tx,stageId)?'STAGE_HISTORY_PROTECTED':null;
  return {stageId:stage.id,status:stage.status,revision:stage.revision,publicationReceiptDigest:publication?.receiptDigest??null,withdrawAuthorized:blocker===null,blocker,withdrawal:prior?withdrawalProjection(prior,false):null,...withdrawalFlags};
 });
}
/** Terminal, local-country cancellation of a calendar-only event. No soft
 * delete, result revocation, fee reversal, notice sending or DRAFT reversion. */
export async function withdrawCountryCalendarStage(db:Db,req:CountryPartnerAdminCredential,stageId:unknown,raw:unknown){
 if(!id(stageId))throw invalid();const input=readCountryCalendarWithdrawalInput(raw);requireCountryCalendarWithdrawalRelease();
 try{return await withCountryPartnerAdmin(db,req,true,async(tx,scope)=>{
  const stage=await lockCountryPartnerCalendarStage(tx,scope,stageId,'stages.cancel'),releaseSha=requireCountryCalendarWithdrawalRelease();
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-country-calendar-withdraw-op'),hashtext(${input.operationId}))`;
  const publication=await countryCalendarPublicationReceipt(tx,stageId);
  if(!publication||publication.receiptDigest!==input.publicationReceiptDigest)throw stale();
  const requestDigest=hash(['usd-country-calendar-withdrawal-request',1,scope.actorId,scope.operationId,scope.receiptDigest,stageId,input]);
  const prior=await countryCalendarWithdrawalReceipt(tx,stageId,input.operationId);
  if(prior){
   if(prior.stageId!==stageId||prior.operationId!==input.operationId||prior.actorId!==scope.actorId||prior.grantOperationId!==scope.operationId||prior.grantReceiptDigest!==scope.receiptDigest||prior.requestDigest!==requestDigest||!await matchesCalendarWithdrawal(tx,scope,stage,publication,prior))throw stale();
   return withdrawalProjection(prior,true);
  }
  if(stage.revision!==input.expectedRevision||!await matchesCountryCalendarPublication(tx,scope,stage,publication))throw stale();
  if(!await noWithdrawalHistory(tx,stageId))throw protectedStage();
  const revision=new Date(Math.max(Date.now(),Date.parse(stage.revision)+1)).toISOString();
  const body:Omit<CalendarWithdrawal,'receiptDigest'>={operationId:input.operationId,stageId,actorId:scope.actorId,grantOperationId:scope.operationId,grantReceiptDigest:scope.receiptDigest,seasonId:stage.seasonId,countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageNumber:stage.stageNumber,publicationOperationId:publication.operationId,publicationReceiptDigest:publication.receiptDigest,previousRevision:stage.revision,revision,reason:input.reason,releaseSha,requestDigest};
  const receiptDigest=withdrawalReceiptHash(body);
  const added=await tx.$executeRaw`INSERT INTO "CountryPartnerStageCalendarWithdrawal" ("operationId","stageId","actorId","grantOperationId","grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber","publicationOperationId","publicationReceiptDigest","previousRevision",revision,reason,"releaseSha","requestDigest","receiptDigest") VALUES (${body.operationId}::uuid,${stageId},${scope.actorId},${scope.operationId}::uuid,${scope.receiptDigest},${stage.seasonId},${scope.countryCode},${scope.seriesCode},${stage.stageNumber},${publication.operationId}::uuid,${publication.receiptDigest},${stage.revision}::timestamptz,${revision}::timestamptz,${input.reason},${releaseSha},${requestDigest},${receiptDigest})`;
  const changed=await tx.$executeRaw`UPDATE "Stage" SET status='CANCELLED',"updatedAt"=${revision}::timestamptz WHERE id=${stageId} AND "seasonId"=${stage.seasonId} AND "hostCountryCode"=${scope.countryCode} AND "stageNumber"=${stage.stageNumber} AND "updatedAt"=${stage.revision}::timestamptz AND date=${publication.calendarDate}::date::timestamp+interval '12 hours' AND name=${publication.name} AND city IS NOT DISTINCT FROM ${publication.city}::text AND "eventTimeZone"=${publication.timeZone} AND "startsAt"=${publication.startsAt}::timestamptz AND status='PUBLISHED' AND NOT "isDeleted" AND NOT "registrationOpen" AND "registrationStartsAt" IS NULL AND "registrationEndsAt" IS NULL AND "resultsPublishedAt" IS NULL AND "startTimeMsk" IS NULL AND "rulesSnapshot" IS NULL`;
  const saved=await countryCalendarWithdrawalReceipt(tx,stageId,input.operationId),cancelled=await readCountryPartnerCalendarStage(tx,scope,stageId,'stages.cancel');
  if(added!==1||changed!==1||!saved||saved.operationId!==input.operationId||saved.receiptDigest!==receiptDigest||!await matchesCalendarWithdrawal(tx,scope,cancelled,publication,saved))throw stale();
  await tx.auditLog.create({data:{userId:scope.actorId,action:'COUNTRY_PARTNER_CALENDAR_WITHDRAWN',entity:'Stage',entityId:stageId,metadata:{operationId:body.operationId,receiptDigest,publicationReceiptDigest:publication.receiptDigest,countryCode:scope.countryCode,seriesCode:scope.seriesCode,revision,reason:input.reason,...withdrawalFlags}}});
  return withdrawalProjection(saved,false);
 });}catch(e){if(isScopedSeasonLockUnavailable(e))throw stale();throw e;}
}
