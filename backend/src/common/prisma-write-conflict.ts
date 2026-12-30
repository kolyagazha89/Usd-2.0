/** Prisma may surface Serializable commit failures either as P2034 or as the
 * adapter-pg DriverAdapterError for SQLSTATE 40001 / 40P01, before the runtime
 * converts it to a known request error. Match the exact discriminant rather
 * than an error message, and do not classify unrelated DB failures as retries. */
export function isPrismaWriteConflict(error:unknown):boolean {
  if(typeof error!=='object'||error===null)return false;
  if('code' in error&&error.code==='P2034')return true;
  if(!(error instanceof Error)||error.name!=='DriverAdapterError')return false;
  const cause=error.cause;
  return typeof cause==='object'&&cause!==null&&'kind' in cause&&cause.kind==='TransactionWriteConflict';
}
