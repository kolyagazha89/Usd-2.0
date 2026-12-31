import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {countryAdminPolicyAllows} from '../common/regional-country-admin-policy';
import {countryStageRegistrationProof} from './country-partner-stage-registration-proof';
import {readReleaseInfo} from '../release-info';
import {entryFeeBalance} from '../entry-fees/entry-fee-balance';
import {isBassRaceClass} from '../common/bassrace-class';
import {withCountryPartnerAdmin,type CountryPartnerAdminCredential,type CountryPartnerAdminScope} from './country-partner-admin-authority';

export const OFFICIAL_PROTOCOL_READINESS_GATE='USD_COUNTRY_OFFICIAL_PROTOCOL_READINESS';
export const OFFICIAL_PROTOCOL_READINESS_VALUE='national-protocol-readiness-v1';
export const OFFICIAL_PROTOCOL_READINESS_SHA='USD_COUNTRY_OFFICIAL_PROTOCOL_READINESS_SHA';
const MAX_ROWS=2000;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const missing=()=>new NotFoundException('Национальный этап недоступен');
const conflict=()=>new ConflictException('Данные протокола требуют сверки');
export function requireCountryOfficialProtocolReadinessRelease(){const r=readReleaseInfo().revision;if(process.env.USD_VENUE_LAN_MODE==='true'||process.env[OFFICIAL_PROTOCOL_READINESS_GATE]!==OFFICIAL_PROTOCOL_READINESS_VALUE||!/^[a-f0-9]{40}$/.test(r)||process.env[OFFICIAL_PROTOCOL_READINESS_SHA]!==r)throw new ServiceUnavailableException({code:'COUNTRY_OFFICIAL_PROTOCOL_READINESS_DISABLED',message:'Проверка национального протокола отключена'});return r;}

type Tx=Prisma.TransactionClient;
type Stage={id:string;seasonId:string;countryCode:string;seriesCode:string;status:string;seasonStatus:string;seasonActive:boolean;registrationOpen:boolean;closeReceiptVerified?:boolean;resultsPublishedAt:Date|null;hasRules:boolean;hasPublishedHistory:boolean;hasResultHistory:boolean;hasOfflineHistory:boolean;hasProgramme:boolean;hasActiveRegistrationWithoutClasses:boolean;hasBrokenLineage:boolean;revision:string};
type Entry={registrationId:string;registrationClassId:string;classId:string;name:string;code:string;directionName:string;unit:string;classAvailable:boolean;numberValid:boolean;inspectionPassed:boolean;sanctioned:boolean;configurationPending:boolean;feeCycleCount:number;feeClassSetMatches:boolean;assessedMinor:string|null;netMinor:string|null;unsupportedTender:boolean};
const flags={snapshotOnly:true as const,officialProtocol:false as const,publicationAuthorized:false as const,resultWriteAuthorized:false as const,recordWriteAuthorized:false as const,rankingAuthorized:false as const,globalAuthority:false as const};

/** A bounded registration/financial inventory, never rank or publish raw or
 * unverified measurements. Missing data is an explicit blocker, not zero. */
export function evaluateProtocolInventory(s:Stage,rows:Entry[]){
 const blockers=new Set<string>();
 if(s.status!=='PUBLISHED'||s.seasonStatus!=='ACTIVE'||!s.seasonActive||s.registrationOpen||s.resultsPublishedAt!==null)blockers.add('STAGE_NOT_CLOSED_FOR_PROTOCOL');
 if(s.closeReceiptVerified!==true)blockers.add('STAGE_CLOSE_RECEIPT_UNVERIFIED');
 if(s.hasPublishedHistory||s.hasResultHistory)blockers.add('EXISTING_OFFICIAL_HISTORY');
 if(s.hasOfflineHistory)blockers.add('OFFLINE_HISTORY_REQUIRES_RECONCILIATION');
 if(!s.hasRules)blockers.add('RULES_SNAPSHOT_MISSING');
 if(!s.hasProgramme)blockers.add('CLASS_PROGRAMME_MISSING');
 if(s.hasActiveRegistrationWithoutClasses||s.hasBrokenLineage)blockers.add('REGISTRATION_LINEAGE_INVALID');
 if(rows.length===0)blockers.add('NO_ACTIVE_CLASSES');
 if(rows.length>MAX_ROWS)throw new ConflictException('Слишком много строк для безопасной проверки протокола');
 const registrations=new Set<string>(),classIds=new Set<string>(),regClasses=new Set<string>();
 let unsupported=0,unpaid=0,uninspected=0,sanctioned=0;
 for(const row of rows){
  if(!id(row.registrationId)||!id(row.registrationClassId)||!id(row.classId)||regClasses.has(row.registrationClassId)||![row.name,row.code,row.directionName].every(v=>typeof v==='string'&&v.trim()&&v.length<=250))throw conflict();
  regClasses.add(row.registrationClassId);registrations.add(row.registrationId);classIds.add(row.classId);
  if(!row.numberValid||!row.classAvailable)blockers.add('REGISTRATION_LINEAGE_INVALID');
  if(!row.inspectionPassed){uninspected++;blockers.add('INSPECTION_UNRESOLVED');}
  if(row.sanctioned){sanctioned++;blockers.add('SANCTION_REQUIRES_OFFICIAL_DISPOSITION');}
  if(row.configurationPending)blockers.add('CONFIGURATION_UNRESOLVED');
  if(isBassRaceClass({name:row.name,code:row.code,direction:{name:row.directionName}})||!['DB','MPS'].includes(row.unit)){unsupported++;blockers.add('UNSUPPORTED_CLASS_REQUIRES_OFFICIAL_DISPOSITION');}
  let paid=false;
  if(row.feeCycleCount===1&&row.feeClassSetMatches&&!row.unsupportedTender&&typeof row.assessedMinor==='string'&&typeof row.netMinor==='string'&&/^\d+$/.test(row.assessedMinor)&&/^\d+$/.test(row.netMinor)){
   try{const b=entryFeeBalance(BigInt(row.assessedMinor),BigInt(row.netMinor));paid=b.status==='PAID'||b.status==='NO_PAYMENT_REQUIRED';}catch{/* inconsistent evidence */}
  }
  if(!paid){unpaid++;blockers.add('FEE_EVIDENCE_UNRESOLVED');}
 }
 // Integration evidence is NOT inferred from existence of old V1 candidate
 // rows or from an administrator grant. A subsequent exact release must
 // validate V2 signed receipts, prospective rank/record reconciliation and
 // reviewed legal/official-class rules before exposing a publication action.
 blockers.add('V2_INSPECTION_AND_MEASUREMENT_RECEIPTS_NOT_RECONCILED');
 blockers.add('V2_MEASUREMENT_RECEIPTS_NOT_RECONCILED');
 blockers.add('OFFICIAL_PUBLICATION_POLICY_NOT_ACTIVATED');
 return {stageId:s.id,seasonId:s.seasonId,countryCode:s.countryCode,seriesCode:s.seriesCode,revision:s.revision,registrationCount:registrations.size,registrationClassCount:rows.length,classCount:classIds.size,issues:{unsupportedClassEntries:unsupported,unpaidClassEntries:unpaid,uninspectedClassEntries:uninspected,sanctionedClassEntries:sanctioned},blockers:[...blockers],...flags};
}

/** Pure ranking calculation for a future *verified* review transaction. Do
 * not infer ties from insertion timestamps or rank unsupported class units.
 * Identifiers/digests come from persisted, independently verified receipts,
 * never client-supplied scores. This is not a public route. */
export type VerifiedProtocolMeasurement={registrationClassId:string;classId:string;value:string;unit:'DB'|'MPS';receiptDigest:string};
export function planExactNonTiedProtocolRanks(rows:readonly VerifiedProtocolMeasurement[]){
 if(rows.length<1||rows.length>MAX_ROWS)throw conflict();
 const entries=new Set<string>(),receipts=new Set<string>(),byClass=new Map<string,VerifiedProtocolMeasurement[]>();
 for(const r of rows){if(!id(r.registrationClassId)||!id(r.classId)||!digest(r.receiptDigest)||entries.has(r.registrationClassId)||receipts.has(r.receiptDigest)||!['DB','MPS'].includes(r.unit)||typeof r.value!=='string'||!/^(?:0|[1-9]\d{0,6})\.\d{3}$/.test(r.value))throw conflict();entries.add(r.registrationClassId);receipts.add(r.receiptDigest);const group=byClass.get(r.classId)??[];group.push(r);byClass.set(r.classId,group);}
 const amount=(x:VerifiedProtocolMeasurement)=>BigInt(x.value.replace('.',''));
 const result:{registrationClassId:string;classId:string;receiptDigest:string;place:number}[]=[];
 for(const [classId,group] of [...byClass].sort(([a],[b])=>a<b?-1:a>b?1:0)){
  if(new Set(group.map(x=>x.unit)).size!==1||new Set(group.map(x=>x.value)).size!==group.length)throw new ConflictException('Единицы или равные результаты требуют утвержденных правил зачёта');
  group.sort((a,b)=>amount(a)>amount(b)?-1:1);
  group.forEach((v,i)=>result.push({registrationClassId:v.registrationClassId,classId,receiptDigest:v.receiptDigest,place:i+1}));
 }
 return result;
}

/** Exact national-stage scope is checked from the database, never from
 * submitted country or series. One statement yields the domain snapshot;
 * no domain row is mutated and no athlete identity is returned. */
async function snapshot(tx:Tx,scope:CountryPartnerAdminScope,stageId:string){
 const rows=await tx.$queryRaw<{stage:Stage;entries:Entry[]}[]>`WITH stage AS (
  SELECT st.id,st."seasonId",cs."countryCode",cs.code AS "seriesCode",st.status::text AS status,se.status::text AS "seasonStatus",se."isActive" AS "seasonActive",st."registrationOpen",st."resultsPublishedAt",to_char(st."updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision,
   (jsonb_typeof(st."rulesSnapshot")='object' AND jsonb_typeof(st."rulesSnapshot"->'blocks')='array' AND st."rulesSnapshot"->'blocks'<>'[]'::jsonb) IS TRUE AS "hasRules",
   EXISTS(SELECT 1 FROM "AuditLog" a WHERE a.entity='Stage' AND a."entityId"=st.id AND a.action='STAGE_RESULTS_PUBLISHED') AS "hasPublishedHistory",
   (EXISTS(SELECT 1 FROM "Result" z JOIN "Registration" r ON r.id=z."registrationId" WHERE r."stageId"=st.id) OR EXISTS(SELECT 1 FROM "Result" z JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" JOIN "Registration" r ON r.id=rc."registrationId" WHERE r."stageId"=st.id) OR EXISTS(SELECT 1 FROM "Record" z WHERE z."stageId"=st.id)) AS "hasResultHistory",
   (EXISTS(SELECT 1 FROM "VenueSyncAuthorization" z WHERE z."stageId"=st.id) OR EXISTS(SELECT 1 FROM "VenueReturnReview" z WHERE z."stageId"=st.id)) AS "hasOfflineHistory",
   EXISTS(SELECT 1 FROM "StageClass" z WHERE z."stageId"=st.id AND z."isActive") AS "hasProgramme",
   EXISTS(SELECT 1 FROM "Registration" r WHERE r."stageId"=st.id AND r.status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM "RegistrationClass" rc WHERE rc."registrationId"=r.id)) AS "hasActiveRegistrationWithoutClasses",
   EXISTS(SELECT 1 FROM "RegistrationNumber" n JOIN "Registration" r ON r.id=n."registrationId" WHERE (n."stageId"=st.id OR r."stageId"=st.id) AND n."stageId"<>r."stageId") AS "hasBrokenLineage"
  FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" AND c.code=st."hostCountryCode"
  WHERE st.id=${stageId} AND NOT st."isDeleted" AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND c.code=${scope.countryCode} AND cs.code=${scope.seriesCode} AND c.code<>'RU' AND cs.code NOT IN ('RU','INT')
 ), target AS (
  SELECT r.id AS "registrationId",rc.id AS "registrationClassId",rc."classId",c.name,c.code,d.name AS "directionName",c.unit::text AS unit,
   COALESCE(sc."isActive" AND c."isActive" AND d."isActive",false) AS "classAvailable",
   (n."registrationId"=r.id AND n."stageId"=s.id AND n.number>0 AND r."participantNumber">0 AND (SELECT count(*) FROM "RegistrationNumber" pn WHERE pn."registrationId"=r.id AND pn."isPrimary")=1 AND EXISTS(SELECT 1 FROM "RegistrationNumber" pn WHERE pn."registrationId"=r.id AND pn."stageId"=s.id AND pn."isPrimary" AND pn.number=r."participantNumber")) IS TRUE AS "numberValid",
   (i.status='PASSED' AND r."participantStageInspectionId" IS NULL AND i."checkedByUserId"=i."createdByUserId" AND r."teamAffiliationCapturedAt" IS NOT NULL AND (SELECT count(*) FROM "AuditLog" a WHERE a.action='COUNTRY_JUDGE_V2_VEHICLE_INSPECTION_CREATED' AND a.entity='Inspection' AND a."entityId"=i.id AND a."userId"=i."checkedByUserId" AND a.metadata->>'registrationId'=r.id AND a.metadata->>'stageId'=s.id AND a.metadata->>'countryCode'=s."countryCode" AND a.metadata->>'seriesCode'=s."seriesCode" AND a.metadata->>'inspectionId'=i.id AND a.metadata->>'status'='PASSED' AND a.metadata->>'authorityReceiptDigest'~'^[a-f0-9]{64}$')=1) IS TRUE AS "inspectionPassed",
   EXISTS(SELECT 1 FROM "Disqualification" dq WHERE dq."participantId"=r."participantId" AND dq.status='ACTIVE' AND (dq.scope='FORMAT' OR dq.scope='SEASON' AND dq."seasonId"=s."seasonId" OR dq.scope='STAGE' AND dq."stageId"=s.id)) AS sanctioned,
   (jsonb_typeof(r."configurationSnapshot")<>'object' OR r."configurationSnapshot" IS NULL OR r."configurationSnapshot"->'configurationPending'='true'::jsonb) IS TRUE AS "configurationPending",
   fee.n AS "feeCycleCount",COALESCE(fee.matches,false) AS "feeClassSetMatches",fee.assessed AS "assessedMinor",fee.net AS "netMinor",COALESCE(fee.unsupported,false) AS "unsupportedTender"
  FROM stage s JOIN "Registration" r ON r."stageId"=s.id AND r.status='ACTIVE' JOIN "RegistrationClass" rc ON rc."registrationId"=r.id JOIN "Class" c ON c.id=rc."classId" JOIN "Direction" d ON d.id=c."directionId"
  LEFT JOIN "StageClass" sc ON sc."stageId"=s.id AND sc."classId"=c.id LEFT JOIN "RegistrationNumber" n ON n.id=rc."numberId"
  LEFT JOIN "Inspection" i ON i."registrationId"=r.id
  LEFT JOIN LATERAL (SELECT count(*)::int AS n,min(a."totalMinor")::text AS assessed,min(b.net)::text AS net,bool_and(cardinality(a."classIds")=(SELECT count(*) FROM "RegistrationClass" rc2 WHERE rc2."registrationId"=r.id) AND a."classIds" @> ARRAY(SELECT rc2."classId" FROM "RegistrationClass" rc2 WHERE rc2."registrationId"=r.id)) AS matches,bool_or(b.unsupported) AS unsupported
    FROM "EntryFeeParticipationCycle" fc JOIN "EntryFeeCycleState" fs ON fs."cycleId"=fc.id AND fs."registrationId"=r.id AND fs.status='ACTIVE'
    JOIN "EntryFeeAssessment" a ON a.id=fs."currentAssessmentId" AND a."cycleId"=fc.id AND a.revision=fs."currentRevision"
    CROSS JOIN LATERAL (SELECT coalesce(sum(CASE WHEN er.kind='COLLECTION' THEN er."amountMinor" ELSE -er."amountMinor" END),0) AS net,coalesce(bool_or(er.kind='COLLECTION' AND (er.tender IS NULL OR er.tender NOT IN ('CASH','BANK_TRANSFER'))),false) AS unsupported FROM "EntryFeeReceipt" er WHERE er."cycleId"=fc.id) b
    WHERE fc."registrationId"=r.id AND fc."stageId"=s.id AND fc."seasonId"=s."seasonId" AND fc."carId"=r."carId" AND fc."seriesCode"=s."seriesCode" AND fc."countryCode"=s."countryCode"
  ) fee ON true
  ORDER BY rc.id LIMIT ${MAX_ROWS+1}
 ) SELECT row_to_json(s) AS stage,COALESCE((SELECT json_agg(t) FROM target t),'[]'::json) AS entries FROM stage s`;
 if(rows.length!==1||rows[0].stage.id!==stageId)throw missing();const {stage,entries}=rows[0];
 if(stage.countryCode!==scope.countryCode||stage.seriesCode!==scope.seriesCode||!countryAdminPolicyAllows({role:'PARTNER',countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageId:null},{kind:'NATIONAL',countryCode:stage.countryCode,seriesCode:stage.seriesCode,hostCountryCode:stage.countryCode,seasonId:stage.seasonId,stageId},'results.publish'))throw new ForbiddenException('Протокол недоступен для этого назначения');
 // JSON timestamp is a string when populated; the planner merely checks
 // non-null, never calculates a timestamp from it.
 const schema=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."CountryPartnerStageRegistrationOperation"') IS NOT NULL AS present`;
 if(schema.length!==1)throw conflict();
 if(schema[0].present){const proof=await countryStageRegistrationProof(tx,stageId);stage.closeReceiptVerified=proof?.safe===true&&proof.action==='CLOSE'&&proof.revision===stage.revision;}
 return evaluateProtocolInventory(stage,entries);
}
export function readCountryOfficialProtocolReadiness(db:Pick<PrismaService,'$transaction'>,req:CountryPartnerAdminCredential,stageId:unknown){
 if(!id(stageId))throw new BadRequestException('Укажите точный этап');const release=requireCountryOfficialProtocolReadinessRelease();
 return withCountryPartnerAdmin(db,req,false,async(tx,scope)=>{await tx.$executeRaw`SET LOCAL statement_timeout='3000ms'`;if(requireCountryOfficialProtocolReadinessRelease()!==release)throw conflict();return snapshot(tx,scope,stageId);});
}
