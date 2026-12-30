import {ConflictException,NotFoundException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {entryFeeCentralReady} from './entry-fee-readiness';
import {lockCatalogAdmission} from '../classes/catalog-admission-lock';

type Tx=Prisma.TransactionClient;
/** Match normal admission's stage mutex. All multi-stage callers must acquire
 * the complete sorted set before any stage/country/registration row locks. */
export async function lockRawMutationStages(tx:Tx,stageIds:readonly string[]){
 for(const id of [...new Set(stageIds)].sort())await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
 if(stageIds.length&&entryFeeCentralReady())await lockCatalogAdmission(tx);
}

/** Called only under the stage mutex, in a fresh READ COMMITTED transaction.
 * History exists independently of the flag or active pointer. Never infer
 * historic debt or permit raw mutation of a fee-backed stage.
 * LAN v1 uses a separate database contract without these relations. */
export async function rawMutationFeeProtected(tx:Tx,stageId:string,locksHeld=false):Promise<boolean>{
 if(process.env.USD_VENUE_LAN_MODE==='true')return false;
 if(await tx.entryFeeParticipationCycle.findFirst({where:{stageId},select:{id:true}}))return true;
 if(!entryFeeCentralReady())return false;
 const rows=locksHeld?await tx.$queryRaw<{status:string;seasonStatus:string;hostCountryCode:string|null}[]>`SELECT st.status::text AS status,se.status::text AS "seasonStatus",st."hostCountryCode" FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${stageId}`:await tx.$queryRaw<{status:string;seasonStatus:string;hostCountryCode:string|null}[]>`SELECT st.status::text AS status,se.status::text AS "seasonStatus",st."hostCountryCode"
 FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=${stageId} FOR SHARE OF st,se`;
 const [stage]=rows;
 if(!stage)throw new NotFoundException('Этап не найден');
 if(stage.status!=='PUBLISHED'||stage.seasonStatus!=='ACTIVE')return false;
 // A tariff edit and a raw import must not pass each other. Stage overrides
 // share the stage mutex; country defaults share the actual country row.
 if(stage.hostCountryCode&&!locksHeld)await tx.$queryRaw`SELECT code FROM "Country" WHERE code=${stage.hostCountryCode} FOR SHARE`;
 if(await tx.stageEntryFeeTariffCurrent.findUnique({where:{stageId},select:{stageId:true}}))return true;
 return Boolean(stage.hostCountryCode&&await tx.countryEntryFeeTariffCurrent.findUnique({where:{countryCode:stage.hostCountryCode},select:{countryCode:true}}));
}
export function refuseRawFeeMutation():never{
 throw new ConflictException({code:'FEE_STAGE_MUTATION_PROTECTED',message:'Этап связан со стоимостью участия. Используйте обычную регистрацию, инспекцию или отдельную финансовую сверку.'});
}
export async function assertRawStageMutationAllowed(tx:Tx,stageId:string){
 if(await rawMutationFeeProtected(tx,stageId))refuseRawFeeMutation();
}

/** Existing destructive paths retain SERIALIZABLE for their graph/identity
 * invariants. A snapshot can predate an advisory mutex wait, so supplement
 * their locked outer check with a fresh independent READ COMMITTED read.
 * Caller must hold every target stage mutex and must not have written rows.
 * The outer shared Stage/Country rows (when applicable) remain locked through
 * commit; the inner transaction never takes the stage advisory mutex. */
export async function freshRawMutationFeeProtected(
 db:{$transaction: <T>(fn:(tx:Tx)=>Promise<T>,options:{isolationLevel:'ReadCommitted';timeout:number;maxWait:number})=>Promise<T>},
 tx:Tx,stageId:string,
){
 if(await rawMutationFeeProtected(tx,stageId))return true;
 if(process.env.USD_VENUE_LAN_MODE==='true')return false;
 return db.$transaction(async fresh=>{
  await fresh.$executeRaw`SET TRANSACTION READ ONLY`;
  await fresh.$executeRaw`SET LOCAL statement_timeout = '3000ms'`;
  return rawMutationFeeProtected(fresh,stageId,true);
 },{isolationLevel:'ReadCommitted',timeout:5000,maxWait:3000});
}

export async function assertFreshRawStageMutationAllowed(db:Parameters<typeof freshRawMutationFeeProtected>[0],tx:Tx,stageId:string){
 if(await freshRawMutationFeeProtected(db,tx,stageId))refuseRawFeeMutation();
}
