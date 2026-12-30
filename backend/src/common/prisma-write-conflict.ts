/** Prisma may surface Serializable commit failures either as P2034 or as the
 * adapter-pg DriverAdapterError for SQLSTATE 40001 / 40P01, before the runtime
 * converts it to a known request error, or as P2010 for raw locks/queries.
 * Match the exact discriminant or SQLSTATE rather
 * than an error message, and do not classify unrelated DB failures as retries. */
export function isPrismaWriteConflict(error:unknown):boolean {
  if(typeof error!=='object'||error===null)return false;
  if('code' in error&&error.code==='P2034')return true;
  const isState=(code:unknown)=>code==='40001'||code==='40P01';
  if('code' in error&&error.code==='P2010'&&'meta' in error&&typeof error.meta==='object'&&error.meta!==null){
    const meta=error.meta;
    if('code' in meta&&isState(meta.code))return true;
    if('driverAdapterError' in meta&&typeof meta.driverAdapterError==='object'&&meta.driverAdapterError!==null&&'cause' in meta.driverAdapterError){
      const cause=meta.driverAdapterError.cause;
      if(typeof cause==='object'&&cause!==null&&'originalCode' in cause&&isState(cause.originalCode))return true;
    }
  }
  if(!(error instanceof Error)||error.name!=='DriverAdapterError')return false;
  const cause=error.cause;
  return typeof cause==='object'&&cause!==null&&'kind' in cause&&cause.kind==='TransactionWriteConflict';
}
