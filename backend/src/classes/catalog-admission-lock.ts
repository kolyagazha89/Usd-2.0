import type {Prisma} from '../generated/prisma/client';

// Dedicated two-int PostgreSQL advisory namespace, disjoint from the existing
// one-bigint stage/registration mutex. Global catalog writers never take stage
// or registration locks; concurrent admission readers share the catalog lock.
export function lockCatalogAdmission(tx:Prisma.TransactionClient){
  return tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-catalog-admission-v1'), 1)`;
}
export function lockCatalogMutation(tx:Prisma.TransactionClient){
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-catalog-admission-v1'), 1)`;
}
export async function lockStageCatalogMutation(tx:Prisma.TransactionClient,stageId:string){
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${stageId}))`;
  await lockCatalogAdmission(tx);
}
