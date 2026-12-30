import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';

type Tx=Prisma.TransactionClient;
export const FEE_IDENTITY_MERGE_MESSAGE='Объединение затрагивает сохранённую историю стоимости участия. Требуется отдельная финансовая сверка.';
/** Acquired BEFORE stage/catalog/actor/registration/Car/participant locks.
 * Normal central financial operations are concurrent shared readers. A rare
 * owner/vehicle merge obtains exclusive lock and must never take stage locks.
 * Two-int namespace is distinct from one-int stage/registration and catalog. */
export function lockEntryFeeIdentityRead(tx:Tx){
 return tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-entry-fee-identity-v1'),1)`;
}
export function lockEntryFeeIdentityWrite(tx:Tx){
 return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-entry-fee-identity-v1'),1)`;
}

type FeeIdentityTarget={carIds:readonly string[]}|{participantIds:readonly string[]};
export async function hasFeeIdentityHistory(db:Pick<Tx,'entryFeeParticipationCycle'>,target:FeeIdentityTarget):Promise<boolean>{
 if(process.env.USD_VENUE_LAN_MODE==='true')return false;
 const where:Prisma.EntryFeeParticipationCycleWhereInput='carIds' in target?
  {carId:{in:[...target.carIds]}}:
  {OR:[{registration:{participantId:{in:[...target.participantIds]}}},{registration:{car:{participantId:{in:[...target.participantIds]}}}}]};
 return Boolean(await db.entryFeeParticipationCycle.findFirst({where,select:{id:true}}));
}
/** Merge caller already holds exclusive identity mutex (no stage locks).
 * SERIALIZABLE can retain a snapshot from before its mutex wait; use fresh
 * independent read only, do not attempt to re-acquire the lock in it. */
export async function assertFreshFeeIdentityMergeAllowed(
 db:{$transaction:<T>(fn:(tx:Tx)=>Promise<T>,options:{isolationLevel:'ReadCommitted';timeout:number;maxWait:number})=>Promise<T>},
 tx:Tx,target:FeeIdentityTarget,
){
 if(process.env.USD_VENUE_LAN_MODE==='true')return;
 if(await hasFeeIdentityHistory(tx,target))throw new ConflictException({code:'FEE_IDENTITY_MERGE_PROTECTED',message:FEE_IDENTITY_MERGE_MESSAGE});
 const found=await db.$transaction(async fresh=>{
  await fresh.$executeRaw`SET TRANSACTION READ ONLY`;
  await fresh.$executeRaw`SET LOCAL statement_timeout = '3000ms'`;
  return hasFeeIdentityHistory(fresh,target);
 },{isolationLevel:'ReadCommitted',timeout:5000,maxWait:3000});
 if(found)throw new ConflictException({code:'FEE_IDENTITY_MERGE_PROTECTED',message:FEE_IDENTITY_MERGE_MESSAGE});
}
