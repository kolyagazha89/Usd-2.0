import {ForbiddenException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';

type Tx=Prisma.TransactionClient;
export const legacyEligibleAdminWhere={role:'ADMIN',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:{not:null}} as const satisfies Prisma.UserWhereInput;

/** First lock in central legacy role/account authority mutations. No draft or
 * operative regional grant is written here. A transaction-scoped lock is
 * automatically released on upstream commit/rollback. New writer paths must
 * join this protocol, and actual draft writes remain disabled. */
export async function lockLegacyAuthority(tx:Pick<Tx,'$queryRaw'>){
 await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('USD_LEGACY_AUTHORITY_V1'),hashtext('GLOBAL'))::text AS locked`;
}
const selectAuthority={id:true,role:true,sportAuthorityMode:true,isActive:true,emailVerifiedAt:true} as const satisfies Prisma.UserSelect;
type AuthorityRow=Prisma.UserGetPayload<{select:typeof selectAuthority}>;
export function isEligibleLegacyAdmin(row:AuthorityRow|null|undefined):boolean{
 return !!row&&row.role==='ADMIN'&&row.sportAuthorityMode==='LEGACY_RU'&&row.isActive===true&&row.emailVerifiedAt instanceof Date&&Number.isFinite(row.emailVerifiedAt.getTime());
}
export function assertCentralLegacyAuthority(actorId:string){
 if(process.env.USD_VENUE_LAN_MODE==='true'||typeof actorId!=='string'||!actorId||actorId.trim()!==actorId)throw new ForbiddenException('Управление пользователями и ролями доступно только центральному ADMIN');
}
export async function readFreshLegacyAdmin(reader:Pick<Tx,'user'>,actorId:string){
 assertCentralLegacyAuthority(actorId);
 const actor=await reader.user.findUnique({where:{id:actorId},select:selectAuthority});
 if(!actor||actor.id!==actorId||!isEligibleLegacyAdmin(actor))throw new ForbiddenException('Управление пользователями и ролями доступно только активному подтверждённому ADMIN');
 return actor;
}
/** Caller holds the authority gate. In READ COMMITTED, a fresh select AFTER
 * waiting on the row lock can no longer use a stale controller/JWT role. A
 * serializable caller must additionally prove fresh authority outside its old
 * snapshot, as the permanent deletion service does. */
export async function requireLockedLegacyAdmin(tx:Pick<Tx,'$queryRaw'|'user'>,actorId:string){
 assertCentralLegacyAuthority(actorId);
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actorId} FOR SHARE`;
 if(rows.length!==1||rows[0].id!==actorId)throw new ForbiddenException('Управление пользователями и ролями доступно только активному подтверждённому ADMIN');
 return readFreshLegacyAdmin(tx,actorId);
}
/** Wiki/studio paths lock multiple User rows in SQL id order. Do not lock
 * actor first and target second: that would invert those existing row locks.
 * Take the final lock mode up front, including when actor and target coincide. */
export async function requireLockedLegacyActorAndTarget(tx:Pick<Tx,'$queryRaw'|'user'>,actorId:string,targetId:string){
 assertCentralLegacyAuthority(actorId);
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id IN (${actorId},${targetId}) ORDER BY id FOR NO KEY UPDATE`;
 if(!rows.some(row=>row.id===actorId))throw new ForbiddenException('Управление пользователями и ролями доступно только активному подтверждённому ADMIN');
 await readFreshLegacyAdmin(tx,actorId);
 return rows.some(row=>row.id===targetId);
}
/** Session issuers lock User before acquiring any family mutex or inserting a
 * session. Bulk revocation's User NO KEY UPDATE excludes this SHARE lock. */
export async function lockSessionIssuingUser(tx:Pick<Tx,'$queryRaw'>,userId:string){
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${userId} FOR SHARE`;
 return rows.length===1&&rows[0].id===userId;
}
/** Narrow SQLSTATE mapping for Prisma 7 adapter raw-query conflicts. */
export function isLegacyRawLockConflict(error:unknown):boolean{
 if(!error||typeof error!=='object'||!('code' in error)||error.code!=='P2010')return false;
 const meta=(error as {meta?:{code?:unknown;driverAdapterError?:{cause?:{originalCode?:unknown}}}}).meta;
 return ['55P03','40P01','40001'].some(code=>meta?.code===code||meta?.driverAdapterError?.cause?.originalCode===code);
}
export async function lockLegacyTargetUser(tx:Pick<Tx,'$queryRaw'>,targetId:string){
 // A non-key update lock is compatible with ordinary User FK readers; it
 // serializes target authority changes without blocking refresh-token inserts
 // at their FK merely because this service is reviewing the account.
 const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${targetId} FOR NO KEY UPDATE`;
 return rows.length===1&&rows[0].id===targetId;
}
export async function lockLegacyRole(tx:Pick<Tx,'$queryRaw'>,roleId:string,mode:'EDIT_OR_DELETE'|'ASSIGN'){
 // FOR UPDATE blocks the FK KEY SHARE from any concurrent assignment until
 // the subsequent fresh count/delete commits. ASSIGN takes KEY SHARE before
 // locking its target; it cannot race the role's deletion after lookup.
 const rows=mode==='EDIT_OR_DELETE'
  ?await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Role" WHERE id=${roleId} FOR UPDATE`
  :await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Role" WHERE id=${roleId} FOR KEY SHARE`;
 return rows.length===1&&rows[0].id===roleId;
}
