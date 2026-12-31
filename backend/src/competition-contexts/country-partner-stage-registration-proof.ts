import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
type Tx=Prisma.TransactionClient;
/** Database-owned exact operational projection; neither a registrationOpen bit
 * alone nor historical publication receipt is sufficient to admit a participant. */
export async function countryStageRegistrationProof(tx:Tx,stageId:string){
 const rows=await tx.$queryRaw<{action:'OPEN'|'CLOSE';revision:string;publicationOperationId:string;registrationStartsAt:string;registrationEndsAt:string;safe:boolean}[]>`SELECT o.action,to_char(o.revision AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision,o."publicationOperationId"::text,to_char(o."registrationStartsAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "registrationStartsAt",to_char(o."registrationEndsAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "registrationEndsAt",
 (s.status='PUBLISHED' AND NOT s."isDeleted" AND s."resultsPublishedAt" IS NULL AND s."registrationOpen"=(o.action='OPEN') AND s."rulesSnapshot"=o."rulesSnapshot" AND s."registrationStartsAt"=o."registrationStartsAt" AND s."registrationEndsAt"=o."registrationEndsAt" AND usd_country_stage_registration_catalog(s.id)=o.classes AND (SELECT count(*) FROM "StageClass" c WHERE c."stageId"=s.id)=jsonb_array_length(o.classes) AND (s."seasonId",s."hostCountryCode",s."stageNumber",s.name,s.city,s.date,s."eventTimeZone",s."startsAt") IS NOT DISTINCT FROM (p."seasonId",p."countryCode",p."stageNumber",p.name,p.city,p."calendarDate"::timestamp+interval '12 hours',p."timeZone",p."startsAt") AND s."updatedAt"=o.revision) AS safe
 FROM "CountryPartnerStageRegistrationOperation" o JOIN "Stage" s ON s.id=o."stageId" JOIN "CountryPartnerStageCalendarPublication" p ON p."operationId"=o."publicationOperationId" AND p."stageId"=s.id WHERE o."stageId"=${stageId} ORDER BY CASE o.action WHEN 'CLOSE' THEN 2 ELSE 1 END DESC LIMIT 1`;
 return rows[0]??null;
}
export async function assertCountryStageIntakeConfigured(tx:Tx,stageId:string){const p=await countryStageRegistrationProof(tx,stageId);if(!p||p.safe!==true)throw new ConflictException('Этап не подготовлен для национальной регистрации');return p;}
export async function assertCountryStageIntakeOpen(tx:Tx,stageId:string){const p=await assertCountryStageIntakeConfigured(tx,stageId);if(p.action!=='OPEN')throw new ConflictException('Регистрация закрыта');return p;}
