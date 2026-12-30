import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
export type RegionalJudgeInspectionErasureRow={operationId:string;userId:string;actorId:string|null;generation:number;receiptDigest:string};
export async function regionalJudgeInspectionErasureSnapshot(tx:Pick<Prisma.TransactionClient,'$queryRaw'>,userId:string):Promise<RegionalJudgeInspectionErasureRow[]>{
 const rows=await tx.$queryRaw<RegionalJudgeInspectionErasureRow[]>`SELECT "operationId"::text,"userId","actorId","generation","receiptDigest" FROM "RegionalJudgeInspectionAuthority" WHERE "userId"=${userId} OR "actorId"=${userId} ORDER BY "operationId" LIMIT 10001`;
 if(!Array.isArray(rows)||rows.length>10000||rows.some(r=>!r||r.userId!==userId&&r.actorId!==userId||typeof r.operationId!=='string'||typeof r.receiptDigest!=='string'||!Number.isSafeInteger(r.generation)))throw new ConflictException('Не удалось проверить журнал полномочий судьи. Удаление не выполнено.');
 return rows;
}
