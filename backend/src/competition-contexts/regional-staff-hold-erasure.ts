import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
/** Private fingerprint evidence only: user target receipts will cascade;
 * receipts authored for others retain their frozen scope and null actor ID. */
export type RegionalStaffHoldErasureRow={operationId:string;userId:string;actorId:string|null;generation:number;receiptDigest:string};
export async function regionalStaffHoldErasureSnapshot(tx:Pick<Prisma.TransactionClient,'$queryRaw'>,userId:string):Promise<RegionalStaffHoldErasureRow[]>{
 const rows=await tx.$queryRaw<RegionalStaffHoldErasureRow[]>`SELECT "operationId"::text,"userId","actorId","generation","receiptDigest" FROM "RegionalStaffActivationHold" WHERE "userId"=${userId} OR "actorId"=${userId} ORDER BY "operationId" LIMIT 10001`;
 if(!Array.isArray(rows)||rows.length>10000||rows.some(r=>!r||r.userId!==userId&&r.actorId!==userId||typeof r.operationId!=='string'||typeof r.receiptDigest!=='string'||!Number.isSafeInteger(r.generation)))throw new ConflictException('Не удалось проверить журнал региональных назначений. Удаление не выполнено.');
 return rows;
}
