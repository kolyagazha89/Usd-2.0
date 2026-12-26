import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../../generated/prisma/client';
import type {SettlementProof} from './sandbox-provider.mjs';

// A known response is not a certified receipt, but it is a sticky scope hint. Never
// certify that same ID under a different payment, operation, or fiscal receipt role.
export async function assertKnownSplitHints(tx:Prisma.TransactionClient,attemptId:string,shopId:string,
 roles:{receiptId:string;kind:string}[],settlements:SettlementProof[]){
 const hints=await tx.marketProviderSplitSettlementHint.findMany({where:{providerId:{in:roles.map(r=>r.receiptId)},intent:{shopId}},
  select:{providerId:true,intent:{select:{attemptId:true,operationKey:true}}}});
 if(hints.some(h=>h.intent.attemptId!==attemptId||!roles.some(r=>r.receiptId===h.providerId&&r.kind==='SETTLEMENT')||
  !settlements.some(s=>s.operationKey===h.intent.operationKey&&s.receiptId===h.providerId)))
  throw new ConflictException('Идентификатор ответа тестового магазина уже относится к другой выдаче или чеку.');
}
