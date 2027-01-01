import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';

export const NATIONAL_SANCTION_RECONCILIATION_REQUIRED='NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED';
export function nationalSanctionReconciliationConflict(){
 return new ConflictException({code:NATIONAL_SANCTION_RECONCILIATION_REQUIRED,message:'Дисквалификация затрагивает национальные или международные результаты либо титулы. Сначала требуется отдельная сверка официальных протоколов, мест, рекордов и титулов.'});
}
/** Format scope is global; RU ranking/record recalculation cannot reconcile
 * a national or international result history. Exact canonical provenance
 * follows both result-registration and result-class registration edges;
 * detached records retain their explicit series/season/stage provenance.
 * Previously published titles (including closed editions), results and detached
 * records retain exact non-RU provenance through bounded connected identities.
 * This works before the new SQL migration as a conservative route guard.
 * Post-migration SQL trigger additionally covers old binaries and direct SQL. */
export async function assertNationalFormatSanctionReconciled(tx:Pick<Prisma.TransactionClient,'$queryRaw'>,participantId:string){
 const rows=await tx.$queryRaw<{blocked:boolean}[]>`WITH RECURSIVE title_identity(person) AS (
  SELECT ${participantId}::text UNION
  SELECT CASE WHEN a."sourceId"=r.person THEN a."targetId" ELSE a."sourceId" END
   FROM title_identity r JOIN "ParticipantMergeRedirect" a ON a."sourceId"=r.person OR a."targetId"=r.person
 ), bounded_title_identity AS (SELECT person FROM title_identity LIMIT 257)
 SELECT
  EXISTS(SELECT 1 FROM "Registration" r JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" se ON se.id=st."seasonId"
    WHERE r."participantId" IN (SELECT person FROM bounded_title_identity) AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU'
    AND (EXISTS(SELECT 1 FROM "Result" x WHERE x."registrationId"=r.id)
      OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Result" x ON x."registrationClassId"=rc.id WHERE rc."registrationId"=r.id)
      OR EXISTS(SELECT 1 FROM "Record" rec JOIN "Result" x ON x.id=rec."resultId" WHERE x."registrationId"=r.id)
      OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Result" x ON x."registrationClassId"=rc.id JOIN "Record" rec ON rec."resultId"=x.id WHERE rc."registrationId"=r.id)))
  OR EXISTS(SELECT 1 FROM "Record" rec LEFT JOIN "Stage" rst ON rst.id=rec."stageId" LEFT JOIN "Season" rse ON rse.id=rst."seasonId" LEFT JOIN "Season" direct_se ON direct_se.id=rec."seasonId"
    WHERE rec."participantId" IN (SELECT person FROM bounded_title_identity) AND ((rec."seriesCode" IS NOT NULL AND rec."seriesCode"<>'RU') OR (rse."seriesCode" IS NOT NULL AND rse."seriesCode"<>'RU') OR (direct_se."seriesCode" IS NOT NULL AND direct_se."seriesCode"<>'RU')))
  OR (SELECT count(*) FROM bounded_title_identity)>256
  OR EXISTS(SELECT 1 FROM "SeasonClassificationEntry" e
    JOIN "SeasonClassification" sc ON sc.id=e."classificationId" JOIN "Season" se ON se.id=sc."seasonId"
    WHERE e."participantId" IN (SELECT person FROM bounded_title_identity)
      AND sc."publishedAt" IS NOT NULL AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU') AS blocked`;
 if(rows.length!==1||rows[0].blocked!==false)throw nationalSanctionReconciliationConflict();
}
/** Prisma's ORM and raw adapter can wrap PostgreSQL check failures differently.
 * Match only the exact domain code, never normalize unrelated failures. */
export function isNationalSanctionReconciliationError(error:unknown):boolean{
 if(!error||typeof error!=='object')return false;
 const e=error as {message?:unknown;meta?:{message?:unknown;database_error?:unknown;driverAdapterError?:{cause?:{originalMessage?:unknown}}};cause?:{originalMessage?:unknown}};
 return [e.message,e.meta?.message,e.meta?.database_error,e.meta?.driverAdapterError?.cause?.originalMessage,e.cause?.originalMessage].some(v=>typeof v==='string'&&v.includes(NATIONAL_SANCTION_RECONCILIATION_REQUIRED));
}
