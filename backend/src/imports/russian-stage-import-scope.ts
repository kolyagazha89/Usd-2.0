import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';

const unproven=()=>new ConflictException({code:'RU_IMPORT_GRAPH_UNPROVEN',message:'Связи спортивных данных этапа не подтверждены или изменяются. Импорт отменён; требуется повторная проверка.'});
function isLockConflict(error:unknown):boolean {
 if(!error||typeof error!=='object')return false;
 const candidate=error as {code?:unknown;meta?:{code?:unknown;driverAdapterError?:{cause?:{originalCode?:unknown;code?:unknown}}}};
 return candidate.code==='55P03'||candidate.code==='P2010'&&(candidate.meta?.code==='55P03'||
  candidate.meta?.driverAdapterError?.cause?.originalCode==='55P03'||candidate.meta?.driverAdapterError?.cause?.code==='55P03');
}

/** A mixed import can resolve/reassign any sticker or registration in this
 * stage and recalculate stage results. Prove the whole actual stage graph,
 * in both directions, before the first write; do not repair split history.
 * Other stages aren't audited. The rare privileged import temporarily fences
 * concurrent raw graph writers which don't honor its stage/record mutexes;
 * NOWAIT fails closed rather than waiting on a potentially conflicting writer.
 * This function is called in the existing fresh READ COMMITTED transaction.
 */
export async function assertRussianImportStageGraph(tx:Prisma.TransactionClient,stageId:string):Promise<void>{
 try{
  // Match archive-identity lock order. No row changes have occurred yet.
  await tx.$executeRaw`LOCK TABLE "Car","Registration","RegistrationClass","RegistrationNumber","Result","Record","Stage","Season" IN SHARE ROW EXCLUSIVE MODE NOWAIT`;
 }catch(error){if(isLockConflict(error))throw unproven();throw error;}
 const proof=await tx.$queryRaw<{safe:boolean}[]>`
  WITH usd_ru_import_scope AS (
    SELECT st.id,st."seasonId" FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId"
    WHERE st.id=${stageId} AND (se."seriesCode" IS NULL OR se."seriesCode"='RU')
  ), target_registrations AS (
    SELECT r.id,r."stageId",r."participantId",r."carId" FROM "Registration" r JOIN usd_ru_import_scope t ON r."stageId"=t.id
  ), target_numbers AS (
    SELECT n.id FROM "RegistrationNumber" n JOIN usd_ru_import_scope t ON n."stageId"=t.id
    UNION SELECT n.id FROM "RegistrationNumber" n JOIN target_registrations r ON n."registrationId"=r.id
  ), target_classes AS (
    SELECT rc.id FROM "RegistrationClass" rc JOIN target_registrations r ON rc."registrationId"=r.id
    UNION SELECT rc.id FROM "RegistrationClass" rc JOIN target_numbers n ON rc."numberId"=n.id
  ), target_results AS (
    SELECT x.id FROM "Result" x JOIN target_registrations r ON x."registrationId"=r.id
    UNION SELECT x.id FROM "Result" x JOIN target_classes rc ON x."registrationClassId"=rc.id
  ) SELECT (
    EXISTS(SELECT 1 FROM usd_ru_import_scope)
    AND NOT EXISTS(SELECT 1 FROM target_registrations r LEFT JOIN "Car" c ON c.id=r."carId"
      WHERE c.id IS NULL OR c."participantId" IS DISTINCT FROM r."participantId")
    AND NOT EXISTS(SELECT 1 FROM target_numbers q JOIN "RegistrationNumber" n ON n.id=q.id
      LEFT JOIN "Registration" r ON r.id=n."registrationId"
      WHERE r.id IS NULL OR r."stageId" IS DISTINCT FROM n."stageId")
    AND NOT EXISTS(SELECT 1 FROM target_classes q JOIN "RegistrationClass" rc ON rc.id=q.id
      LEFT JOIN "Registration" r ON r.id=rc."registrationId" LEFT JOIN "RegistrationNumber" n ON n.id=rc."numberId"
      WHERE r.id IS NULL OR n.id IS NULL OR n."registrationId" IS DISTINCT FROM rc."registrationId"
        OR n."stageId" IS DISTINCT FROM r."stageId")
    AND NOT EXISTS(SELECT 1 FROM target_results q JOIN "Result" x ON x.id=q.id
      LEFT JOIN "RegistrationClass" rc ON rc.id=x."registrationClassId"
      WHERE rc.id IS NULL OR x."registrationId" IS DISTINCT FROM rc."registrationId")
    AND NOT EXISTS(SELECT 1 FROM target_results q JOIN "Result" x ON x.id=q.id
      JOIN "RegistrationClass" rc ON rc.id=x."registrationClassId"
      JOIN "Registration" r ON r.id=x."registrationId" JOIN "Stage" st ON st.id=r."stageId"
      JOIN "Record" rec ON rec."resultId"=x.id
      WHERE (rec."seriesCode" IS NOT NULL AND rec."seriesCode"<>'RU')
        OR rec."classId" IS DISTINCT FROM rc."classId"
        OR (rec."stageId" IS NOT NULL AND rec."stageId" IS DISTINCT FROM r."stageId")
        OR (rec."seasonId" IS NOT NULL AND rec."seasonId" IS DISTINCT FROM st."seasonId")
        OR (rec."participantId" IS NOT NULL AND rec."participantId" IS DISTINCT FROM r."participantId")
        OR (rec."carId" IS NOT NULL AND rec."carId" IS DISTINCT FROM r."carId"))
  ) AS safe`;
 if(proof.length!==1||proof[0].safe!==true)throw unproven();
}
