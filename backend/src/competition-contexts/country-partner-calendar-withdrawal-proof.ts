import {createHash} from 'node:crypto';
import {ConflictException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {CountryPartnerAdminScope} from './country-partner-admin-authority';
import {isCanonicalStageInstant} from './stage-draft-revision';
import {readReleaseInfo} from '../release-info';
import {countryPartnerCalendarHistoricalSource,type readCountryPartnerCalendarStage} from './country-partner-stages';

export const COUNTRY_CALENDAR_WITHDRAWAL_GATE='USD_PARTNER_CALENDAR_WITHDRAW_RELEASE';
export const COUNTRY_CALENDAR_WITHDRAWAL_VALUE='partner-calendar-withdraw-v1';
export const COUNTRY_CALENDAR_WITHDRAWAL_SHA='USD_PARTNER_CALENDAR_WITHDRAW_RELEASE_SHA';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const stale=()=>new ConflictException('Календарный этап или квитанция отмены изменилась');
type Tx=Prisma.TransactionClient;
export type CalendarWithdrawal={operationId:string;stageId:string;actorId:string|null;grantOperationId:string;grantReceiptDigest:string;seasonId:string;countryCode:string;seriesCode:string;stageNumber:number;publicationOperationId:string;publicationReceiptDigest:string;previousRevision:string;revision:string;reason:string;releaseSha:string;requestDigest:string;receiptDigest:string};
type PublicationLink={operationId:string;stageId:string;countryCode:string;seriesCode:string;seasonId:string;stageNumber:number;name:string;city:string|null;calendarDate:string;timeZone:string;startsAt:string;revision:string;receiptDigest:string;sourceStageOperationId:string;sourceStageReceiptDigest:string;previousRevision:string};
type StageLink=Awaited<ReturnType<typeof readCountryPartnerCalendarStage>>;
export const withdrawalFlags={calendarOnly:true as const,registrationAuthorized:false as const,resultsAuthorized:false as const,financialAuthority:false as const,globalAuthority:false as const};
export function countryCalendarWithdrawalRevision(){const r=readReleaseInfo().revision;return process.env.USD_VENUE_LAN_MODE!=='true'&&process.env[COUNTRY_CALENDAR_WITHDRAWAL_GATE]===COUNTRY_CALENDAR_WITHDRAWAL_VALUE&&sha(r)&&process.env[COUNTRY_CALENDAR_WITHDRAWAL_SHA]===r?r:null;}
export function requireCountryCalendarWithdrawalRelease(){const r=countryCalendarWithdrawalRevision();if(!r)throw new ServiceUnavailableException({code:'COUNTRY_CALENDAR_WITHDRAWAL_DISABLED',message:'Отмена календарного этапа отключена'});return r;}
export function withdrawalReceiptHash(r:Omit<CalendarWithdrawal,'receiptDigest'>){return hash(['usd-country-calendar-withdrawal',1,r.operationId,r.stageId,r.grantOperationId,r.grantReceiptDigest,r.seasonId,r.countryCode,r.seriesCode,r.stageNumber,r.publicationOperationId,r.publicationReceiptDigest,r.previousRevision,r.revision,r.reason,r.releaseSha,r.requestDigest]);}
export function normalizedWithdrawalReason(v:unknown):string|null{
 if(typeof v!=='string'||/[\p{Cc}\p{Bidi_Control}]/u.test(v))return null;
 const n=v.trim().normalize('NFC');return n&&n.length<=240?n:null;
}
export function validCalendarWithdrawal(r:CalendarWithdrawal|null):r is CalendarWithdrawal{
 return !!r&&uuid(r.operationId)&&uuid(r.stageId)&&(r.actorId===null||id(r.actorId))&&uuid(r.grantOperationId)&&digest(r.grantReceiptDigest)&&id(r.seasonId)&&/^[A-Z]{2}$/.test(r.countryCode)&&r.countryCode!=='RU'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(r.seriesCode)&&!['RU','INT'].includes(r.seriesCode)&&Number.isSafeInteger(r.stageNumber)&&r.stageNumber>=1&&r.stageNumber<=999&&uuid(r.publicationOperationId)&&digest(r.publicationReceiptDigest)&&isCanonicalStageInstant(r.previousRevision)&&isCanonicalStageInstant(r.revision)&&r.revision>r.previousRevision&&typeof r.reason==='string'&&normalizedWithdrawalReason(r.reason)===r.reason&&sha(r.releaseSha)&&digest(r.requestDigest)&&digest(r.receiptDigest)&&withdrawalReceiptHash(r)===r.receiptDigest;
}
/** Only the cancelled path needs optional historical lookup when an old
 * 111-schema source replay is performed. If 112 feature selected, absence
 * must fail closed. No gate skip if the immutable table actually exists. */
export async function countryCalendarWithdrawalReceipt(tx:Tx,stageId:string,operationId:string|null=null,allowMissingSchema=false){
 if(allowMissingSchema){
  const check=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."CountryPartnerStageCalendarWithdrawal"') IS NOT NULL AS present`;
  if(check.length!==1||typeof check[0].present!=='boolean')throw stale();
  if(!check[0].present){if(process.env[COUNTRY_CALENDAR_WITHDRAWAL_GATE]===COUNTRY_CALENDAR_WITHDRAWAL_VALUE)throw stale();return null;}
 }
 const rows=await tx.$queryRaw<CalendarWithdrawal[]>`SELECT "operationId"::text,"stageId","actorId","grantOperationId"::text,"grantReceiptDigest","seasonId","countryCode","seriesCode","stageNumber","publicationOperationId"::text,"publicationReceiptDigest",to_char("previousRevision" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "previousRevision",to_char(revision AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision,reason,"releaseSha","requestDigest","receiptDigest" FROM "CountryPartnerStageCalendarWithdrawal" WHERE "stageId"=${stageId} OR "operationId"=${operationId}::uuid LIMIT 2`;
 if(rows.length>1||rows[0]&&!validCalendarWithdrawal(rows[0]))throw stale();return rows[0]??null;
}
export function withdrawalProjection(r:CalendarWithdrawal,replayed:boolean){return {stageId:r.stageId,operationId:r.operationId,revision:r.revision,status:'CANCELLED' as const,publicationReceiptDigest:r.publicationReceiptDigest,reason:r.reason,receiptDigest:r.receiptDigest,replayed,registrationOpen:false as const,...withdrawalFlags};}
/** Validate terminal state against the original independent publication proof.
 * No comparison to the *current* zone policy or offset law: a cancellation
 * does not change the stored historical physical instant. */
export async function matchesCalendarWithdrawal(tx:Tx,scope:CountryPartnerAdminScope,stage:StageLink,publication:PublicationLink,r:CalendarWithdrawal){
 const source=countryPartnerCalendarHistoricalSource(stage);
 if(!source||source.operationId!==publication.sourceStageOperationId||source.receiptDigest!==publication.sourceStageReceiptDigest||source.revision!==publication.previousRevision||source.stageId!==publication.stageId||source.countryCode!==scope.countryCode||source.seriesCode!==scope.seriesCode||source.seasonId!==publication.seasonId||source.stageNumber!==publication.stageNumber||source.name!==publication.name||source.city!==publication.city||source.calendarDate!==publication.calendarDate)return false;
 if(r.stageId!==stage.id||r.stageId!==publication.stageId||r.seasonId!==stage.seasonId||r.seasonId!==publication.seasonId||r.countryCode!==scope.countryCode||r.countryCode!==publication.countryCode||r.seriesCode!==scope.seriesCode||r.seriesCode!==publication.seriesCode||r.stageNumber!==stage.stageNumber||r.stageNumber!==publication.stageNumber||r.publicationOperationId!==publication.operationId||r.publicationReceiptDigest!==publication.receiptDigest||r.previousRevision!==publication.revision||r.revision!==stage.revision||stage.status!=='CANCELLED'||stage.name!==publication.name||stage.city!==publication.city||stage.calendarDate!==publication.calendarDate)return false;
 const rows=await tx.$queryRaw<{safe:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "Stage" WHERE id=${stage.id} AND status='CANCELLED' AND NOT "isDeleted" AND NOT "registrationOpen" AND "registrationStartsAt" IS NULL AND "registrationEndsAt" IS NULL AND "resultsPublishedAt" IS NULL AND "startTimeMsk" IS NULL AND "rulesSnapshot" IS NULL AND "eventTimeZone"=${publication.timeZone} AND "startsAt"=${publication.startsAt}::timestamptz AND date=${publication.calendarDate}::date::timestamp+interval '12 hours' AND "updatedAt"=${r.revision}::timestamptz) AS safe`;
 return rows.length===1&&rows[0].safe===true;
}
