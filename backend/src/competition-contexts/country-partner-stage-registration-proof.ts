import {ConflictException} from '@nestjs/common';
import {readSubsequentProtocolPublication} from './country-subsequent-official-protocol-receipt';
import {readSecondProtocolPublication} from './country-second-official-protocol-receipt';
import {readCountryFirstOfficialProtocolPublication} from './country-first-official-protocol-receipt';
import type {Prisma} from '../generated/prisma/client';
type Tx=Prisma.TransactionClient;
/** Database-owned exact operational projection; neither a registrationOpen bit
 * alone nor historical publication receipt is sufficient to admit a participant. */
export async function countryStageRegistrationProof(tx:Tx,stageId:string){
 const rows=await tx.$queryRaw<{action:'OPEN'|'CLOSE';revision:string;publicationOperationId:string;registrationStartsAt:string;registrationEndsAt:string;classes:unknown;safe:boolean}[]>`SELECT o.action,to_char(o.revision AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision,o."publicationOperationId"::text,to_char(o."registrationStartsAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "registrationStartsAt",to_char(o."registrationEndsAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "registrationEndsAt",o.classes,
 (s.status='PUBLISHED' AND NOT s."isDeleted" AND s."resultsPublishedAt" IS NULL AND s."registrationOpen"=(o.action='OPEN') AND s."rulesSnapshot"=o."rulesSnapshot" AND s."registrationStartsAt"=o."registrationStartsAt" AND s."registrationEndsAt"=o."registrationEndsAt" AND usd_country_stage_registration_catalog(s.id)=o.classes AND (SELECT count(*) FROM "StageClass" c WHERE c."stageId"=s.id)=jsonb_array_length(o.classes) AND (s."seasonId",s."hostCountryCode",s."stageNumber",s.name,s.city,s.date,s."eventTimeZone",s."startsAt") IS NOT DISTINCT FROM (p."seasonId",p."countryCode",p."stageNumber",p.name,p.city,p."calendarDate"::timestamp+interval '12 hours',p."timeZone",p."startsAt") AND s."updatedAt"=o.revision) AS safe
 FROM "CountryPartnerStageRegistrationOperation" o JOIN "Stage" s ON s.id=o."stageId" JOIN "CountryPartnerStageCalendarPublication" p ON p."operationId"=o."publicationOperationId" AND p."stageId"=s.id WHERE o."stageId"=${stageId} ORDER BY CASE o.action WHEN 'CLOSE' THEN 2 ELSE 1 END DESC LIMIT 1`;
 return rows[0]??null;
}
export async function assertCountryStageIntakeConfigured(tx:Tx,stageId:string){const p=await countryStageRegistrationProof(tx,stageId);if(!p||p.safe!==true)throw new ConflictException('Этап не подготовлен для национальной регистрации');return p;}
export async function assertCountryStageIntakeOpen(tx:Tx,stageId:string){const p=await assertCountryStageIntakeConfigured(tx,stageId);if(p.action!=='OPEN')throw new ConflictException('Регистрация закрыта');return p;}

export type CountryStageConfiguredClass={classId:string;participantLimit:number|null};
export function readCountryStageConfiguredClasses(value:unknown):CountryStageConfiguredClass[]{
 if(!Array.isArray(value)||value.length<1||value.length>128)throw new ConflictException('Состав этапа требует сверки');
 const seen=new Set<string>();
 return value.map(row=>{
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==2||typeof row.classId!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/.test(row.classId))||seen.has(row.classId)||row.participantLimit!==null&&(!Number.isSafeInteger(row.participantLimit)||row.participantLimit<1||row.participantLimit>10000))throw new ConflictException('Состав этапа требует сверки');
  seen.add(row.classId);return {classId:row.classId,participantLimit:row.participantLimit};
 });
}
/**
 * Historical reader ONLY. The operational admission/payment proof above
 * remains false for completed stages. A last-write timestamp or mutable audit
 * event is never enough to prove a terminal transition.
 *
 * The exact immutable first-publication receipt binds the previous CLOSE
 * receipt, immutable calendar identity and the final stage revision. Historical
 * actor erasure and later authorised result retention do not change this
 * calendar identity; current Result, User and Record rows are not its source.
 */
export async function countryStageTerminalProof(tx:Tx,stageId:string){
 const receipt=await readCountryFirstOfficialProtocolPublication(tx,stageId)??await readSecondProtocolPublication(tx,stageId)??await readSubsequentProtocolPublication(tx,stageId);
 if(!receipt)return null;
 const rows=await tx.$queryRaw<{revision:string;publicationOperationId:string;registrationStartsAt:string;registrationEndsAt:string;classes:unknown}[]>`SELECT to_char(s."updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision,p."operationId"::text AS "publicationOperationId",to_char(c."registrationStartsAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "registrationStartsAt",to_char(c."registrationEndsAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "registrationEndsAt",c.classes
 FROM "Stage" s
 JOIN "Season" se ON se.id=s."seasonId"
 JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode"
 JOIN "Country" co ON co.code=cs."countryCode"
 JOIN "CountryPartnerStageCalendarPublication" p ON p."stageId"=s.id
 JOIN "CountryPartnerStageRegistrationOperation" c ON c."stageId"=s.id AND c.action='CLOSE' AND c."publicationOperationId"=p."operationId"
 JOIN "CountryPartnerStageRegistrationOperation" o ON o."stageId"=s.id AND o.action='OPEN' AND o."publicationOperationId"=p."operationId"
 WHERE s.id=${stageId} AND s."seasonId"=${receipt.seasonId} AND cs.kind='NATIONAL' AND cs.code=${receipt.seriesCode} AND co.code=${receipt.countryCode} AND co.code=s."hostCountryCode" AND co.code=p."countryCode" AND cs.code=p."seriesCode"
 AND s.status='COMPLETED' AND NOT s."isDeleted" AND NOT s."registrationOpen" AND s."resultsPublishedAt"=${receipt.revision}::timestamptz AND s."updatedAt"=${receipt.revision}::timestamptz
 AND p."operationId"=${receipt.calendarPublicationOperationId}::uuid AND c."operationId"=${receipt.closeOperationId}::uuid AND c.revision=${receipt.previousRevision}::timestamptz AND c."legalEvidenceDigest"=${receipt.legalEvidenceDigest} AND c."previousRevision"=o.revision AND o."previousRevision"=p.revision
 AND (c."rulesSnapshot",c.classes,c."registrationStartsAt",c."registrationEndsAt",c."legalEvidenceDigest") IS NOT DISTINCT FROM (o."rulesSnapshot",o.classes,o."registrationStartsAt",o."registrationEndsAt",o."legalEvidenceDigest")
 AND s."rulesSnapshot"=c."rulesSnapshot" AND s."registrationStartsAt"=c."registrationStartsAt" AND s."registrationEndsAt"=c."registrationEndsAt"
 AND usd_country_stage_registration_catalog(s.id)=c.classes AND (SELECT count(*) FROM "StageClass" sc WHERE sc."stageId"=s.id)=jsonb_array_length(c.classes)
 AND (s."seasonId",s."hostCountryCode",s."stageNumber",s.name,s.city,s.date,s."eventTimeZone",s."startsAt") IS NOT DISTINCT FROM (p."seasonId",p."countryCode",p."stageNumber",p.name,p.city,p."calendarDate"::timestamp+interval '12 hours',p."timeZone",p."startsAt")
 AND NOT EXISTS(SELECT 1 FROM "CountryPartnerStageCalendarWithdrawal" w WHERE w."stageId"=s.id) LIMIT 2`;
 if(rows.length!==1||rows[0].revision!==receipt.revision||rows[0].publicationOperationId!==receipt.calendarPublicationOperationId)return null;
 const row=rows[0];return {...row,classes:readCountryStageConfiguredClasses(row.classes),publicationReceiptDigest:receipt.receiptDigest,officialProtocolPublishedAt:receipt.revision,action:'CLOSE' as const,safe:true as const};
}
