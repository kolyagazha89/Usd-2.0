import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
export type PartnerEventDraftErasureSnapshot={authorities:{operationId:string;userId:string;actorId:string|null;generation:number;receiptDigest:string}[];proposals:{id:string;ownerId:string;revision:string;generation:number;receiptDigest:string}[];operations:{operationId:string;proposalId:string;ownerId:string;generation:number;receiptDigest:string}[]};
const invalid=()=>new ConflictException('Не удалось проверить журнал черновиков партнёра. Удаление не выполнено.');
export async function partnerEventDraftErasureSnapshot(tx:Pick<Prisma.TransactionClient,'$queryRaw'>,userId:string):Promise<PartnerEventDraftErasureSnapshot>{
 const authorities=await tx.$queryRaw<PartnerEventDraftErasureSnapshot['authorities']>`SELECT "operationId"::text,"userId","actorId",generation,"receiptDigest" FROM "PartnerEventDraftAuthority" WHERE "userId"=${userId} OR "actorId"=${userId} ORDER BY "operationId" LIMIT 10001`;
 const proposals=await tx.$queryRaw<PartnerEventDraftErasureSnapshot['proposals']>`SELECT id::text,"ownerId",revision::text,generation,"receiptDigest" FROM "PartnerEventDraftProposal" WHERE "ownerId"=${userId} ORDER BY id LIMIT 129`;
 const operations=await tx.$queryRaw<PartnerEventDraftErasureSnapshot['operations']>`SELECT "operationId"::text,"proposalId"::text,"ownerId",generation,"receiptDigest" FROM "PartnerEventDraftOperation" WHERE "ownerId"=${userId} ORDER BY "operationId" LIMIT 32769`;
 if(!Array.isArray(authorities)||authorities.length>10000||!Array.isArray(proposals)||proposals.length>128||!Array.isArray(operations)||operations.length>32768||authorities.some(r=>!r||r.userId!==userId&&r.actorId!==userId)||proposals.some(r=>!r||r.ownerId!==userId)||operations.some(r=>!r||r.ownerId!==userId)||[...authorities,...proposals,...operations].some(r=>!Number.isSafeInteger(r.generation)||r.generation<1||typeof r.receiptDigest!=='string'||!/^[a-f0-9]{64}$/.test(r.receiptDigest)))throw invalid();
 return {authorities,proposals,operations};
}
