import {NotFoundException} from '@nestjs/common';
import {draftCountryCode} from '../competition-contexts/draft-catalog-validation';
import {regionalStaffRoleAllows} from './regional-staff-role-templates';

/**
 * Internal validation-only provenance reader. No route calls this module and
 * no result here can authorize a write, a staff grant or regional activation.
 * The current Russian runtime resolver remains unchanged. Future effective
 * authority must independently bind fresh credentials, grants, operation
 * locks and business state in the actual mutation transaction.
 */
export type RegionalTargetReader={
 $queryRaw<T=unknown>(strings:TemplateStringsArray,...values:unknown[]):Promise<T>;
};
const operations={
 SEASON:['seasons.view','stages.list','stages.draft.create','statistics.seriesView'],
 STAGE:['stages.view','stages.draft.update','statistics.stageView','registrations.view','registrations.create','registrations.availableCars','inspections.view','results.view'],
 REGISTRATION:['registrations.view','registrations.update','inspections.view','inspections.create','inspections.update','results.view'],
 REGISTRATION_CLASS:['inspections.view','inspections.create','inspections.update','results.view','results.create'],
 RESULT:['results.view'],
} as const;
export type RegionalTargetEntity=keyof typeof operations;
const entityType=(value:unknown):value is RegionalTargetEntity=>typeof value==='string'&&Object.hasOwn(operations,value);
const validId=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const validSeries=(value:unknown):value is string=>typeof value==='string'&&/^[A-Z][A-Z0-9_-]{1,31}$/.test(value);
const validRevision=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
type StageStatus='DRAFT'|'PUBLISHED'|'COMPLETED';
export type RegionalCanonicalTarget={
 entity:RegionalTargetEntity;entityId:string;seasonId:string;kind:'NATIONAL'|'INTERNATIONAL';
 countryCode:string|null;seriesCode:string;seriesEnabled:boolean;countryEnabled:boolean|null;
 stageId:string|null;stageStatus:StageStatus|null;registrationOpen:boolean|null;
};

type Projection={
 targetId:unknown;seasonId:unknown;stageId:unknown;sourceSeriesCode:unknown;seriesCode:unknown;kind:unknown;seriesCountryCode:unknown;registryCountryCode:unknown;seriesEnabled:unknown;countryEnabled:unknown;
 stageStatus:unknown;stageDeleted:unknown;registrationOpen:unknown;
 draftUserId:unknown;draftRole:unknown;draftCountryCode:unknown;draftSeriesCode:unknown;draftStageId:unknown;draftRevision:unknown;
 subjectId:unknown;subjectRole:unknown;subjectActive:unknown;subjectVerified:unknown;
};
const unavailable=()=>new NotFoundException({code:'REGIONAL_TARGET_UNAVAILABLE',message:'Спортивный объект недоступен'});
const denied=()=>({status:'DENIED' as const,activationAuthorized:false as const});

/** One statement obtains lineage + exact registry + optional stored draft
 * under one PG statement snapshot. Every entity branch is keyed by its own
 * primary ID; the selected country, series, season, host or stage is never a
 * caller-provided selector. All placeholders are bound parameters.
 */
async function readTarget(db:RegionalTargetReader,entity:RegionalTargetEntity,entityId:string,userId:string|null):Promise<Projection|null>{
 const rows=await db.$queryRaw<Projection[]>`
 WITH chosen AS (
   SELECT s.id AS "targetId",s.id AS "seasonId",NULL::text AS "stageId"
     FROM "Season" s WHERE ${entity}='SEASON' AND s.id=${entityId}
   UNION ALL
   SELECT st.id,st."seasonId",st.id
     FROM "Stage" st WHERE ${entity}='STAGE' AND st.id=${entityId}
   UNION ALL
   SELECT r.id,st."seasonId",st.id
     FROM "Registration" r JOIN "Stage" st ON st.id=r."stageId"
     WHERE ${entity}='REGISTRATION' AND r.id=${entityId}
   UNION ALL
   SELECT rc.id,st."seasonId",st.id
     FROM "RegistrationClass" rc
     JOIN "Registration" r ON r.id=rc."registrationId"
     JOIN "Stage" st ON st.id=r."stageId"
     JOIN "Class" cl ON cl.id=rc."classId"
     JOIN "RegistrationNumber" rn ON rn.id=rc."numberId"
        AND rn."registrationId"=r.id AND rn."stageId"=r."stageId"
     WHERE ${entity}='REGISTRATION_CLASS' AND rc.id=${entityId}
   UNION ALL
   SELECT rs.id,st."seasonId",st.id
     FROM "Result" rs
     JOIN "Registration" r ON r.id=rs."registrationId"
     JOIN "Stage" st ON st.id=r."stageId"
     JOIN "RegistrationClass" rc ON rc.id=rs."registrationClassId"
        AND rc."registrationId"=rs."registrationId"
     JOIN "Class" cl ON cl.id=rc."classId"
     JOIN "RegistrationNumber" rn ON rn.id=rc."numberId"
        AND rn."registrationId"=r.id AND rn."stageId"=r."stageId"
     WHERE ${entity}='RESULT' AND rs.id=${entityId}
 )
 SELECT t."targetId",t."seasonId",t."stageId",se."seriesCode" AS "sourceSeriesCode",
        cs.code AS "seriesCode",cs.kind::text AS kind,cs."countryCode" AS "seriesCountryCode",
        c.code AS "registryCountryCode",cs."isEnabled" AS "seriesEnabled",c."isEnabled" AS "countryEnabled",
        st.status::text AS "stageStatus",st."isDeleted" AS "stageDeleted",st."registrationOpen",
        d."userId" AS "draftUserId",d.role::text AS "draftRole",d."countryCode" AS "draftCountryCode",
        d."seriesCode" AS "draftSeriesCode",d."stageId" AS "draftStageId",d.revision::text AS "draftRevision",
        u.id AS "subjectId",u.role::text AS "subjectRole",u."isActive" AS "subjectActive",
        (u."emailVerifiedAt" IS NOT NULL) AS "subjectVerified"
   FROM chosen t
   JOIN "Season" se ON se.id=t."seasonId"
   JOIN "CompetitionSeries" cs ON cs.code=COALESCE(se."seriesCode",'RU')
   LEFT JOIN "Country" c ON c.code=cs."countryCode"
   LEFT JOIN "Stage" st ON st.id=t."stageId" AND st."seasonId"=se.id
   LEFT JOIN "RegionalStaffAssignmentDraft" d ON d."userId"=${userId}
   LEFT JOIN "User" u ON u.id=d."userId"
   WHERE (t."stageId" IS NULL OR st.id IS NOT NULL)
   LIMIT 2`;
 return Array.isArray(rows)&&rows.length===1&&rows[0]&&typeof rows[0]==='object'?rows[0]:null;
}

function fromProjection(row:Projection|null,entity:RegionalTargetEntity,entityId:string):RegionalCanonicalTarget|null{
 if(!row||row.targetId!==entityId||!validId(row.seasonId)||!validSeries(row.seriesCode)||typeof row.seriesEnabled!=='boolean')return null;
 const normalized=row.sourceSeriesCode===null?'RU':row.sourceSeriesCode;
 // Undefined/missing/empty provenance never substitutes for SQL NULL.
 if(normalized!==row.seriesCode)return null;
 let kind:RegionalCanonicalTarget['kind'],countryCode:string|null,countryEnabled:boolean|null;
 if(row.kind==='NATIONAL'){
  if(row.seriesCode==='INT'||typeof row.seriesCountryCode!=='string'||row.registryCountryCode!==row.seriesCountryCode||typeof row.countryEnabled!=='boolean'||(row.seriesCode==='RU')!==(row.seriesCountryCode==='RU'))return null;
  try{countryCode=draftCountryCode(row.seriesCountryCode);}catch{return null;}
  kind='NATIONAL';countryEnabled=row.countryEnabled;
 }else if(row.kind==='INTERNATIONAL'&&row.seriesCode==='INT'&&row.seriesCountryCode===null&&row.registryCountryCode===null&&row.countryEnabled===null){
  kind='INTERNATIONAL';countryCode=null;countryEnabled=null;
 }else return null;

 let stageId:string|null,stageStatus:StageStatus|null,registrationOpen:boolean|null;
 if(entity==='SEASON'){
  if(row.seasonId!==entityId||row.stageId!==null||row.stageStatus!==null||row.stageDeleted!==null||row.registrationOpen!==null)return null;
  stageId=null;stageStatus=null;registrationOpen=null;
 }else{
  if(!validId(row.stageId)||(entity==='STAGE'&&row.stageId!==entityId)||row.stageDeleted!==false||
   (row.stageStatus!=='DRAFT'&&row.stageStatus!=='PUBLISHED'&&row.stageStatus!=='COMPLETED')||typeof row.registrationOpen!=='boolean')return null;
  stageId=row.stageId;stageStatus=row.stageStatus;registrationOpen=row.registrationOpen;
 }
 return {entity,entityId,seasonId:row.seasonId,kind,countryCode,seriesCode:row.seriesCode,seriesEnabled:row.seriesEnabled,countryEnabled,stageId,stageStatus,registrationOpen};
}

/** Resolve exact canonical sporting provenance, not an authorized response. */
export async function resolveRegionalCanonicalTarget(db:RegionalTargetReader,entity:unknown,entityId:unknown):Promise<RegionalCanonicalTarget>{
 if(!entityType(entity)||!validId(entityId))throw unavailable();
 const target=fromProjection(await readTarget(db,entity,entityId,null),entity,entityId);
 if(!target)throw unavailable();
 return target;
}

/** Internal evaluator of a stored draft plan; never accepts a caller's
 * assignment/role/country/series or target projection. User ID is only the
 * subject of the planning analysis, NOT proof of a calling identity. No
 * output from this function is an effective grant or route authorization.
 */
export async function planRegionalStaffTarget(db:RegionalTargetReader,userId:unknown,entity:unknown,entityId:unknown,operation:unknown):Promise<{status:'DENIED'|'MATCHED_DRAFT_TEMPLATE';activationAuthorized:false}>{
 if(!validId(userId)||!entityType(entity)||!validId(entityId)||typeof operation!=='string'||!(operations[entity] as readonly string[]).includes(operation))return denied();
 const row=await readTarget(db,entity,entityId,userId),target=fromProjection(row,entity,entityId);
 if(!row||!target||target.kind!=='NATIONAL'||row.draftUserId!==userId||row.subjectId!==userId||row.subjectRole!=='PARTICIPANT'||row.subjectActive!==true||row.subjectVerified!==true||!validRevision(row.draftRevision))return denied();
 const assignment={role:row.draftRole,countryCode:row.draftCountryCode,seriesCode:row.draftSeriesCode,stageId:row.draftStageId};
 const scope={kind:target.kind,countryCode:target.countryCode,seriesCode:target.seriesCode,
  ...(target.stageId!==null?{stageId:target.stageId,stageStatus:target.stageStatus,registrationOpen:target.registrationOpen}:{})};
 return regionalStaffRoleAllows(assignment,scope,operation)?{status:'MATCHED_DRAFT_TEMPLATE',activationAuthorized:false}:denied();
}
