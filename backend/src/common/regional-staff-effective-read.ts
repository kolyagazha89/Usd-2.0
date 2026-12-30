import {isProxy} from 'node:util/types';
import type {PrismaClient} from '../generated/prisma/client';
import {resolveRegionalCanonicalTarget,type RegionalCanonicalTarget} from './regional-canonical-target';
import {regionalStaffPolicyDigest} from './regional-staff-activation';
import {regionalStaffRoleAllows,type RegionalStaffRole} from './regional-staff-role-templates';

/** Internal inspection only: no route, grant, role seed, permission or write.
 * Actual authority requires an independently attested durable activation ledger.
 * This intentionally cannot authorize even a read, irrespective of operator gate. */
export const REGIONAL_READ_GATE='USD_REGIONAL_STAFF_READ_CANDIDATE';
const gateValue='candidate-read-v1';
const deny=()=>({status:'DENIED' as const,readAuthorized:false as const,writeAuthorized:false as const,activationAuthorized:false as const});
const hold=()=>({...deny(),status:'HOLD_MATCHED_UNATTESTED_GRANT' as const,blocker:'MANAGED_ACTIVATION_LEDGER_UNAVAILABLE' as const});
const readOps={
 SEASON:['seasons.view','stages.list','statistics.seriesView'],
 STAGE:['stages.view','statistics.stageView','registrations.view','registrations.availableCars','inspections.view','results.view'],
 REGISTRATION:['registrations.view','inspections.view','results.view'],
 REGISTRATION_CLASS:['inspections.view','results.view'],
 RESULT:['results.view'],
} as const;
const id=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);

/** Reserved key includes the entire canonical digest (no truncated hash), so
 * legacy custom-role creation's 50-character key limit cannot create it. The
 * global Role.permissions JSON must be an empty object, NEVER executable rights.
 * This shape is necessary but not sufficient proof of managed role provenance. */
export function managedRegionalRoleKey(role:RegionalStaffRole,stageId:string|null):string{
 return `usd-regional-staff-v1-${role.toLowerCase()}-${stageId===null?'country':'stage'}-${regionalStaffPolicyDigest(role,stageId)}`;
}
const emptyPermissions=(value:unknown):boolean=>value!==null&&typeof value==='object'&&!isProxy(value)&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value))&&Reflect.ownKeys(value).length===0;
type GrantRow={subjectId:unknown;subjectRole:unknown;subjectActive:unknown;subjectVerified:unknown;subjectMode:unknown;customRoleId:unknown;grantKind:unknown;grantScope:unknown;grantRoleId:unknown;roleKey:unknown;roleSystem:unknown;rolePermissions:unknown;roleHasGlobalUsers:unknown};
function matches(row:GrantRow,target:RegionalCanonicalTarget,userId:string,operation:string):boolean{
 if(!row||row.subjectId!==userId||row.subjectRole!=='PARTICIPANT'||row.subjectActive!==true||row.subjectVerified!==true||row.subjectMode!=='SCOPED'||row.customRoleId!==null||!id(row.grantRoleId)||row.roleSystem!==true||row.roleHasGlobalUsers!==false||!emptyPermissions(row.rolePermissions))return false;
 let role:RegionalStaffRole,stageId:string|null;
 if(row.grantKind==='SERIES'&&row.grantScope===target.seriesCode){
  stageId=null;
  if(row.roleKey===managedRegionalRoleKey('PARTNER',null))role='PARTNER';
  else if(row.roleKey===managedRegionalRoleKey('JUDGE',null))role='JUDGE';
  else return false;
 }else if(row.grantKind==='STAGE'&&id(row.grantScope)&&row.grantScope===target.stageId&&row.roleKey===managedRegionalRoleKey('JUDGE',row.grantScope)){
  stageId=row.grantScope;role='JUDGE';
 }else return false;
 // A judge candidate only reads real operational/historical stages; no draft
 // inspection/registration/results. Partner's narrow planning view may see draft.
 if(role==='JUDGE'&&target.stageId!==null&&target.stageStatus!=='PUBLISHED'&&target.stageStatus!=='COMPLETED')return false;
 return regionalStaffRoleAllows({role,countryCode:target.countryCode,seriesCode:target.seriesCode,stageId},
  {kind:target.kind,countryCode:target.countryCode,seriesCode:target.seriesCode,...(target.stageId===null?{}:{stageId:target.stageId,stageStatus:target.stageStatus,registrationOpen:target.registrationOpen})},operation);
}

/** userId is an internal inspection subject, NOT authentication. No caller
 * scope, role/grant projection, operator gate override or credential claim is
 * accepted. Both canonical lineage and the complete (max 2) aggregate grant
 * inventory come from one repeatable-read read-only transaction. Zero rows
 * (including draft-only), multiple grants, mismatched roles or lineage all deny.
 * DB failures deny; this module exposes no raw data or exception to callers. */
export async function inspectRegionalStaffReadCandidate(db:Pick<PrismaClient,'$transaction'>,userId:unknown,entity:unknown,entityId:unknown,operation:unknown){
 if(process.env[REGIONAL_READ_GATE]!==gateValue||!id(userId)||typeof entity!=='string'||!Object.hasOwn(readOps,entity)||!id(entityId)||typeof operation!=='string'||!(readOps[entity as keyof typeof readOps] as readonly string[]).includes(operation))return deny();
 try{
  return await db.$transaction(async tx=>{
   await tx.$executeRaw`SET TRANSACTION READ ONLY`;
   const target=await resolveRegionalCanonicalTarget(tx,entity,entityId);
   if(target.kind!=='NATIONAL'||target.countryEnabled!==true||target.seriesEnabled!==true)return deny();
   // Deliberately do not filter inventory by selected target or role: that would
   // conceal multiple/legacy grants and accidentally union or select one role.
   const rows=await tx.$queryRaw<GrantRow[]>`
    WITH inventory AS (
     SELECT g."userId",'SERIES'::text AS kind,g."seriesCode" AS scope,g."roleId"
       FROM "UserSeriesRoleGrant" g WHERE g."userId"=${userId}
     UNION ALL
     SELECT g."userId",'STAGE'::text,g."stageId",g."roleId"
       FROM "UserStageRoleGrant" g WHERE g."userId"=${userId}
     LIMIT 2
    )
    SELECT u.id AS "subjectId",u.role::text AS "subjectRole",u."isActive" AS "subjectActive",
      (u."emailVerifiedAt" IS NOT NULL) AS "subjectVerified",u."sportAuthorityMode"::text AS "subjectMode",u."customRoleId",
      i.kind AS "grantKind",i.scope AS "grantScope",i."roleId" AS "grantRoleId",r.key AS "roleKey",r."isSystem" AS "roleSystem",r.permissions AS "rolePermissions",
      EXISTS(SELECT 1 FROM "User" legacy WHERE legacy."customRoleId"=r.id) AS "roleHasGlobalUsers"
    FROM "User" u JOIN inventory i ON i."userId"=u.id LEFT JOIN "Role" r ON r.id=i."roleId"
    WHERE u.id=${userId} LIMIT 2`;
   return Array.isArray(rows)&&rows.length===1&&matches(rows[0],target,userId,operation)?hold():deny();
  },{isolationLevel:'RepeatableRead',maxWait:3000,timeout:10000});
 }catch{return deny();}
}
