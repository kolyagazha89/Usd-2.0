/** Internal read-only native comparison for the signed national candidate.
 * Only called by venue-national-fee-return-evidence-v2 after actual signed
 * wire validation. The caller supplies its trusted pg Client in an existing
 * bounded UTC repeatable-read/serializable READ ONLY transaction. This is not
 * a stage authority lock, legal/eligibility check, exporter or apply writer.
 */
import {Client} from 'pg';
import {isProxy} from 'node:util/types';
const MAX_ROWS=25000;
const BR='(?:^|[^[:alnum:]])(?:bass[^[:alnum:]]*race|басс?[^[:alnum:]]*рейс)(?![[:alpha:]])';
export const NATIVE_NATIONAL_FEE_MAX_ROWS=MAX_ROWS;
export const NATIVE_NATIONAL_FEE_BASS_PATTERN=BR;
export const NATIVE_NATIONAL_FEE_QUERIES=Object.freeze({
 stage:`
 SELECT cs.kind::text AS "seriesKind",COALESCE(sm.kind,'REGULAR') AS "stageKind",s.status::text AS "stageStatus",se.status::text AS "seasonStatus",se."isActive" AS "seasonActive",s."isDeleted" AS "stageDeleted",
 NULL::text AS "officialProtocolReceiptDigest",to_char(s."updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision,
 p."operationId"::text AS "publicationOperationId",o."operationId"::text AS "registrationOperationId",o.action AS "registrationAction",
 op."operationId"::text AS "openOperationId",op."requestDigest"::text AS "openRequestDigest",
 to_char(p."calendarDate",'YYYY-MM-DD') AS "calendarDate",p."localTime",p."timeZone",to_char(p."startsAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "startsAt",
 s."rulesSnapshot"->>'revisionId' AS "admissionRulesVersion"
 FROM "Stage" s JOIN "Season" se ON se.id=s."seasonId" JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode"
 JOIN "Country" co ON co.code=cs."countryCode" AND co.code=s."hostCountryCode"
 JOIN "CountryPartnerStageCalendarPublication" p ON p."stageId"=s.id
 JOIN "CountryPartnerStageRegistrationOperation" op ON op."stageId"=s.id AND op.action='OPEN' AND op."publicationOperationId"=p."operationId"
 JOIN LATERAL (SELECT q.* FROM "CountryPartnerStageRegistrationOperation" q WHERE q."stageId"=s.id ORDER BY CASE q.action WHEN 'CLOSE' THEN 2 ELSE 1 END DESC LIMIT 1) o ON o."publicationOperationId"=p."operationId"
 LEFT JOIN "StageMetadata" sm ON sm."stageId"=s.id
 WHERE s.id=$1 AND se.id=$2 AND cs.code=$3 AND co.code=$4 AND co."currencyCode"=$5 AND co."currencyExponent"=$6 AND cs.kind='NATIONAL' AND cs."isEnabled" AND co."isEnabled" AND s.status='PUBLISHED' AND NOT s."isDeleted" AND se.status='ACTIVE' AND se."isActive"
 AND COALESCE(sm.kind,'REGULAR')='REGULAR' AND NOT EXISTS(SELECT 1 FROM "SeasonActiveFinal" f WHERE f."stageId"=s.id)
 AND s."resultsPublishedAt" IS NULL AND s."registrationOpen"=(o.action='OPEN') AND s."updatedAt"=o.revision
 AND s."rulesSnapshot"=o."rulesSnapshot" AND s."registrationStartsAt"=o."registrationStartsAt" AND s."registrationEndsAt"=o."registrationEndsAt"
 AND op."previousRevision"=p.revision AND (o.action='OPEN' OR (o.action='CLOSE' AND o."previousRevision"=op.revision AND (o."rulesSnapshot",o.classes,o."registrationStartsAt",o."registrationEndsAt",o."legalEvidenceDigest") IS NOT DISTINCT FROM (op."rulesSnapshot",op.classes,op."registrationStartsAt",op."registrationEndsAt",op."legalEvidenceDigest")))
 AND usd_country_stage_registration_catalog(s.id)=o.classes AND (SELECT count(*) FROM "StageClass" c WHERE c."stageId"=s.id)=jsonb_array_length(o.classes)
 AND (s."seasonId",s."hostCountryCode",s."stageNumber",s.name,s.city,s.date,s."eventTimeZone",s."startsAt") IS NOT DISTINCT FROM (p."seasonId",p."countryCode",p."stageNumber",p.name,p.city,p."calendarDate"::timestamp+interval '12 hours',p."timeZone",p."startsAt")
 AND NOT EXISTS(SELECT 1 FROM "CountryPartnerStageCalendarWithdrawal" w WHERE w."stageId"=s.id)
 AND NOT EXISTS(SELECT 1 FROM "AuditLog" a WHERE a.action='STAGE_RESULTS_PUBLISHED' AND a.entity='Stage' AND a."entityId"=s.id)
 AND NOT EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" x WHERE x."stageId"=s.id)
 AND NOT EXISTS(SELECT 1 FROM "CountrySecondOfficialProtocolPublication" x WHERE x."stageId"=s.id)
 AND NOT EXISTS(SELECT 1 FROM "CountrySubsequentOfficialProtocolPublication" x WHERE x."stageId"=s.id)
 AND NOT EXISTS(SELECT 1 FROM "Result" x LEFT JOIN "Registration" r ON r.id=x."registrationId" LEFT JOIN "RegistrationClass" rc ON rc.id=x."registrationClassId" LEFT JOIN "Registration" rr ON rr.id=rc."registrationId" WHERE r."stageId"=s.id OR rr."stageId"=s.id)
 AND NOT EXISTS(SELECT 1 FROM "Record" rec LEFT JOIN "Result" x ON x.id=rec."resultId" LEFT JOIN "Registration" r ON r.id=x."registrationId" LEFT JOIN "RegistrationClass" rc ON rc.id=x."registrationClassId" LEFT JOIN "Registration" rr ON rr.id=rc."registrationId" WHERE rec."stageId"=s.id OR r."stageId"=s.id OR rr."stageId"=s.id)
 LIMIT 2`,
 catalogue:`
 SELECT sc."classId",d.id AS "directionId", (COALESCE(d.name COLLATE "pg_c_utf8" ~* $2,FALSE) OR COALESCE(c.name COLLATE "pg_c_utf8" ~* $2,FALSE) OR COALESCE(c.code COLLATE "pg_c_utf8" ~* $2,FALSE)) AS "isBassRace"
 FROM "StageClass" sc JOIN "Class" c ON c.id=sc."classId" JOIN "Direction" d ON d.id=c."directionId"
 WHERE sc."stageId"=$1 AND sc."isActive" AND c."isActive" AND d."isActive" ORDER BY sc."classId" COLLATE "C" LIMIT $3`,
 registrations:`
 SELECT r.id AS "registrationId",r."carId",r.status::text AS status,r."participantNumber",
 (EXISTS(SELECT 1 FROM "Inspection" i WHERE i."registrationId"=r.id)
 OR EXISTS(SELECT 1 FROM "ParticipantStageInspection" i WHERE i."participantId"=r."participantId" AND i."stageId"=r."stageId")
 OR EXISTS(SELECT 1 FROM "RegistrationClassInspection" i JOIN "RegistrationClass" c ON c.id=i."registrationClassId" WHERE c."registrationId"=r.id)
 OR EXISTS(SELECT 1 FROM "CountryJudgeMeasurementCandidateV2" m WHERE m."registrationId"=r.id)) AS "inspectionStarted",
 (SELECT count(*)::int FROM "CountryNationalFeeMutation" x WHERE x."registrationId"=r.id) AS "feeMutationCount",
 COALESCE(usd_country_national_admission_safe(w),false) AS safe,to_jsonb(w) AS witness
 FROM "Registration" r LEFT JOIN "CountryNationalAdmissionWitness" w ON w."registrationId"=r.id WHERE r."stageId"=$1 ORDER BY r.id COLLATE "C" LIMIT $2`,
 numbers:`
 SELECT n.id AS "numberId",n.number,n."isPrimary",n."registrationId",n."stageId",r."stageId" AS "registrationStage"
 FROM "RegistrationNumber" n LEFT JOIN "Registration" r ON r.id=n."registrationId"
 WHERE n."stageId"=$1 OR r."stageId"=$1 ORDER BY n.id COLLATE "C" LIMIT $2`,
 classes:`
 SELECT c."registrationId",c."classId",c."numberId",r."stageId" AS "registrationStage",n."stageId" AS "numberStage",n."registrationId" AS "numberOwner"
 FROM "RegistrationClass" c JOIN "Registration" r ON r.id=c."registrationId" LEFT JOIN "RegistrationNumber" n ON n.id=c."numberId"
 WHERE r."stageId"=$1 OR n."stageId"=$1 ORDER BY c."classId" COLLATE "C",c.id COLLATE "C" LIMIT $2`,
 tariff:`
 SELECT * FROM (SELECT p."versionId",v.revision,'STAGE'::text AS source,v."stageId",v."countryCode" AS "hostCountryCode",v."currencyCode",v."currencyExponent",v.enabled,v."baseMinor"::text,v."additionalClassMinor"::text
 FROM "StageEntryFeeTariffCurrent" p JOIN "StageEntryFeeTariffVersion" v ON v.id=p."versionId" WHERE p."stageId"=$1
 UNION ALL SELECT p."versionId",v.revision,'COUNTRY'::text AS source,NULL::text AS "stageId",v."countryCode" AS "hostCountryCode",v."currencyCode",v."currencyExponent",v.enabled,v."baseMinor"::text,v."additionalClassMinor"::text
 FROM "CountryEntryFeeTariffCurrent" p JOIN "CountryEntryFeeTariffVersion" v ON v.id=p."versionId" WHERE p."countryCode"=$2 AND NOT EXISTS(SELECT 1 FROM "StageEntryFeeTariffCurrent" x WHERE x."stageId"=$1)) t LIMIT 2`,
 cycles:`
 SELECT cy.id AS "cycleId",cy."registrationId",cy."carId",cy."cycleNumber",cy."stageId",cy."seasonId",cy."countryCode",cy."seriesCode",cy."currencyCode",cy."currencyExponent",
 to_char(cy."createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",st.status::text AS "cycleStatus",st."currentAssessmentId",st."currentRevision",
 cy."policySource"::text AS source,COALESCE(vs.id,vc.id) AS "versionId",COALESCE(vs.revision,vc.revision) AS revision,
 vs."stageId" AS "tariffStageId",COALESCE(vs."countryCode",vc."countryCode") AS "tariffCountryCode",
 COALESCE(vs."currencyCode",vc."currencyCode") AS "tariffCurrencyCode",COALESCE(vs."currencyExponent",vc."currencyExponent") AS "tariffCurrencyExponent",COALESCE(vs.enabled,vc.enabled) AS enabled,
 COALESCE(vs."baseMinor",vc."baseMinor")::text AS "baseMinor",COALESCE(vs."additionalClassMinor",vc."additionalClassMinor")::text AS "additionalClassMinor"
 FROM "EntryFeeParticipationCycle" cy JOIN "Registration" r ON r.id=cy."registrationId" LEFT JOIN "EntryFeeCycleState" st ON st."cycleId"=cy.id
 LEFT JOIN "StageEntryFeeTariffVersion" vs ON vs.id=cy."stageTariffVersionId" LEFT JOIN "CountryEntryFeeTariffVersion" vc ON vc.id=cy."countryTariffVersionId"
 WHERE cy."stageId"=$1 OR r."stageId"=$1 ORDER BY cy."registrationId" COLLATE "C",cy.id COLLATE "C" LIMIT $2`,
 assessments:`
 SELECT a.id AS "assessmentId",a."cycleId",a.revision,a.source::text,a."quoteVersion",a."quoteDigest",a."classIds",a."baseMinor"::text,a."additionalClassMinor"::text,a."totalMinor"::text,
 to_char(a."createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"
 FROM "EntryFeeAssessment" a JOIN "EntryFeeParticipationCycle" cy ON cy.id=a."cycleId" JOIN "Registration" r ON r.id=cy."registrationId"
 WHERE cy."stageId"=$1 OR r."stageId"=$1 ORDER BY a."cycleId" COLLATE "C",a.revision LIMIT $2`,
 receipts:`
 SELECT e."cycleId",e.id AS "receiptId",e."requestDigest",e."operationId",e."assessmentId",e."assessmentRevision",e.kind::text AS kind,e."amountMinor"::text,e.tender::text AS tender,e."evidenceRef",
 to_char(e."occurredAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "occurredAt",to_char(e."recordedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "recordedAt"
 FROM "EntryFeeReceipt" e JOIN "EntryFeeParticipationCycle" cy ON cy.id=e."cycleId" JOIN "Registration" r ON r.id=cy."registrationId"
 WHERE cy."stageId"=$1 OR r."stageId"=$1 ORDER BY e."cycleId" COLLATE "C",e."assessmentRevision",e."operationId" COLLATE "C" LIMIT $2`,
 grants:`
 SELECT g."operationId"::text,g."userId",g.kind,g.generation,g."previousOperationId"::text,g."previousReceiptDigest"::text,g."calendarOperationId"::text,g."calendarReceiptDigest"::text,g."countryCode",g."seriesCode",g."draftRevision"::text,g."policyDigest"::text,g."activationReleaseSha"::text,g."requestDigest"::text,g."revokedSessionCount",to_char(g."createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAtText",g."receiptDigest"::text
 FROM "CountryPartnerAdminAuthority" g JOIN "User" u ON u.id=g."userId" AND u.role='PARTICIPANT' AND u."sportAuthorityMode"='SCOPED' AND u."customRoleId" IS NULL AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL
 WHERE g."userId"=ANY($1::text[]) AND NOT EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" later WHERE later."userId"=g."userId" AND later.generation>g.generation)
 ORDER BY g."operationId" LIMIT $2`,
 collision:`SELECT EXISTS(SELECT 1 FROM "EntryFeeReceipt" r WHERE lower(r."operationId")=ANY($1::text[])) OR EXISTS(SELECT 1 FROM "CountryNationalFeeMutation" m WHERE m."operationId"=ANY($1::uuid[])) AS collision`,
});
const fail=()=>{throw new Error('NATIONAL_NATIVE_SNAPSHOT_MISMATCH');};
const same=(a,b,keys)=>keys.every(k=>Object.is(a[k],b[k]));
function canonical(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';}
const equal=(a,b)=>canonical(a)===canonical(b);
const sort=(a,b)=>a<b?-1:a>b?1:0;
const pick=(v,k)=>Object.fromEntries(k.map(x=>[x,v[x]]));
function one(rows){if(rows.length!==1)fail();return rows[0];}
function bounded(rows,max=MAX_ROWS){if(rows.length>max)fail();return rows;}
function lookupBy(rows,field){const map=new Map();for(const r of rows){if(map.has(r[field]))fail();map.set(r[field],r);}return map;}
function groupBy(rows,field){const map=new Map();for(const r of rows){const xs=map.get(r[field])??[];xs.push(r);map.set(r[field],xs);}return map;}
const tariffKeys=['versionId','revision','source','stageId','hostCountryCode','currencyCode','currencyExponent','enabled','baseMinor','additionalClassMinor'];
const witnessKeys=['registrationId','stageId','seasonId','countryCode','seriesCode','openOperationId','openRequestDigest','cycleId','assessmentId','quoteDigest','source','grantOperationId','grantReceiptDigest','requestDigest','registrationDigest','receiptDigest','releaseSha'];
const grantKeys=['operationId','userId','kind','generation','previousOperationId','previousReceiptDigest','calendarOperationId','calendarReceiptDigest','countryCode','seriesCode','draftRevision','policyDigest','activationReleaseSha','requestDigest','revokedSessionCount','createdAtText','receiptDigest'];
/** Shared internal transaction guard. Server-owned Client only. */
export async function openVenueNationalFeeNativeRead(client){
 if(!client||isProxy(client)||Object.getPrototypeOf(client)!==Client.prototype)fail();
 const active=()=>{if(Client.prototype.getTransactionStatus.call(client)!=='T')fail();};
 const query=async(text,params=[])=>{active();const out=await Promise.resolve(Client.prototype.query.call(client,text,params));active();if(!Array.isArray(out?.rows))fail();return out.rows;};
 const context=one(await query("SELECT current_setting('transaction_read_only') AS readonly,current_setting('transaction_isolation') AS isolation,current_setting('TimeZone') AS zone,current_setting('server_version_num') AS version,(SELECT setting::int FROM pg_settings WHERE name='statement_timeout') AS timeout,pg_backend_pid() AS pid,transaction_timestamp()::text AS started"));
 // pg_settings.setting for statement_timeout is canonical milliseconds.
 if(context.readonly!=='on'||!['repeatable read','serializable'].includes(context.isolation)||context.zone!=='UTC'||typeof context.version!=='string'||!context.version.startsWith('18')||!Number.isInteger(context.timeout)||context.timeout<1||context.timeout>5000)fail();
 const checkFence=async()=>{
 const end=one(await query("SELECT pg_backend_pid() AS pid,transaction_timestamp()::text AS started,current_setting('transaction_read_only') AS readonly,current_setting('transaction_isolation') AS isolation"));
 if(!same(end,context,['pid','started','readonly','isolation']))fail();
 };
 return {query,checkFence};
}
/** INTERNAL. Evidence must be the private result of the signed verifier, not
 * arbitrary caller JSON. Never exposed from a route or used as permission.
 */
export async function compareVenueNationalFeeNativeSnapshotV2(client,{stage:m,rawRoster,rawGrants,baseline,events}){
 // An idle client with default READ ONLY / REPEATABLE READ settings is
 // not a transaction snapshot: separate statements would auto-commit.
 // pg's actual ReadyForQuery 'T' status is required, not just setting strings.
 // A Pool or arbitrary query-like object can never prove a single connection.
 const {query,checkFence}=await openVenueNationalFeeNativeRead(client);
 const sid=m.stageId,scope=[sid,m.seasonId,m.seriesCode,m.hostCountryCode,m.currencyCode,m.currencyExponent];
 // Same canonical operational stage receipt invariants as the online
 // countryStageRegistrationProof; compare actual OPEN/CLOSE and calendar.
 const s=one(await query(NATIVE_NATIONAL_FEE_QUERIES.stage,scope));
 if(!same(s,m.schedule,['calendarDate','localTime','timeZone','startsAt'])||s.admissionRulesVersion!==m.admissionRulesVersion||!equal(pick(s,Object.keys(rawRoster.stage)),rawRoster.stage))fail();
 const catalogue=bounded(await query(NATIVE_NATIONAL_FEE_QUERIES.catalogue,[sid,BR,MAX_ROWS+1]));
 if(!equal(catalogue.map(x=>pick(x,['classId','isBassRace'])),baseline.catalog))fail();
 const byClass=lookupBy(catalogue,'classId');
 // Compare actual ALL registrations, not merely those a signed document
 // chooses to include. Cancelled or unknown legacy rows HOLD this profile.
 const rows=bounded(await query(NATIVE_NATIONAL_FEE_QUERIES.registrations,[sid,MAX_ROWS+1]));
 if(rows.length!==rawRoster.registrations.length)fail();
 const expectedByRegistration=new Map(rawRoster.registrations.map(r=>[r.subject.registrationId,r]));
 for(const row of rows){
  const wanted=expectedByRegistration.get(row.registrationId);
  if(!wanted||row.safe!==true||!same(row,wanted,['status','participantNumber','inspectionStarted','feeMutationCount'])||row.carId!==wanted.subject.carId||!row.witness||!equal(pick(row.witness,witnessKeys),wanted.admissionWitness))fail();
 }
 // Reverse edges from both number-side and registration-side: foreign
 // unused stickers/attached cross-stage classes cannot disappear by joins.
 const numbers=bounded(await query(NATIVE_NATIONAL_FEE_QUERIES.numbers,[sid,MAX_ROWS+1]));
 const numberGroups=groupBy(numbers,'registrationId');
 for(const n of numbers)if(n.stageId!==sid||n.registrationStage!==sid||!expectedByRegistration.has(n.registrationId))fail();
 const classRows=bounded(await query(NATIVE_NATIONAL_FEE_QUERIES.classes,[sid,MAX_ROWS+1]));
 const classGroups=groupBy(classRows,'registrationId');
 for(const c of classRows)if(c.registrationStage!==sid||c.numberStage!==sid||c.numberOwner!==c.registrationId||!expectedByRegistration.has(c.registrationId))fail();
 for(const r of rawRoster.registrations){
  if(!equal((numberGroups.get(r.subject.registrationId)??[]).map(x=>pick(x,['numberId','number','isPrimary'])),r.numbers)||!equal((classGroups.get(r.subject.registrationId)??[]).map(x=>pick(x,['classId','numberId'])),r.classNumbers))fail();
  const regular=r.classNumbers.map(c=>byClass.get(c.classId)).filter(c=>c&&!c.isBassRace).map(c=>c.directionId);
  if(new Set(regular).size!==regular.length)fail();
 }
 // Current stage tariff precedence is actual pointer, not caller choice;
 // immutable historical cycle tariffs are separately compared below. The
 // proposed tariffDigest string still needs approved export semantics.
 const current=one(await query(NATIVE_NATIONAL_FEE_QUERIES.tariff,[sid,m.hostCountryCode]));
 if(!same(current,m.tariff,tariffKeys))fail();
 const cycles=bounded(await query(NATIVE_NATIONAL_FEE_QUERIES.cycles,[sid,MAX_ROWS+1]));
 if(cycles.length!==baseline.cycles.length)fail();
 const byCycle=lookupBy(cycles,'cycleId');
 for(const b of baseline.cycles){
  const cy=byCycle.get(b.subject.cycleId);
  if(!cy||!same(cy,b.subject,['cycleId','registrationId','carId'])||!same(cy,b,['cycleNumber','createdAt','cycleStatus','currentAssessmentId','currentRevision'])||!same(cy,m,['stageId','seasonId','seriesCode','currencyCode','currencyExponent'])||cy.countryCode!==m.hostCountryCode)fail();
  const tariff={...pick(cy,['versionId','revision','source','enabled','baseMinor','additionalClassMinor']),stageId:cy.tariffStageId,hostCountryCode:cy.tariffCountryCode,currencyCode:cy.tariffCurrencyCode,currencyExponent:cy.tariffCurrencyExponent};
  if(!same(tariff,b.tariff,tariffKeys))fail();
 }
 // A full assessment/receipt scan for the narrow immutable first-cycle
 // profile; no adjustment, extra revision, cross-edge or hidden history.
 const asses=bounded(await query(NATIVE_NATIONAL_FEE_QUERIES.assessments,[sid,MAX_ROWS+1]));
 if(asses.length!==cycles.length)fail();const byAssessment=lookupBy(asses,'assessmentId');
 for(const b of baseline.cycles){const d=b.assessments[0],a=byAssessment.get(d.assessmentId);
  if(!a||a.cycleId!==b.subject.cycleId||a.source!=='REGISTRATION'||a.quoteVersion!==1||!same(a,d,['assessmentId','revision','quoteDigest','totalMinor','createdAt'])||!equal([...a.classIds].sort(sort),d.classIds)||!same(a,b.tariff,['baseMinor','additionalClassMinor']))fail();
 }
 const receipts=bounded(await query(NATIVE_NATIONAL_FEE_QUERIES.receipts,[sid,MAX_ROWS+1]));
 const receiptGroups=groupBy(receipts,'cycleId');
 if(receipts.some(x=>!byCycle.has(x.cycleId)))fail();
 for(const b of baseline.cycles){
  const actual=receiptGroups.get(b.subject.cycleId)??[],r=expectedByRegistration.get(b.subject.registrationId);
  if(!equal(actual.map(e=>pick(e,['operationId','assessmentId','assessmentRevision','kind','amountMinor','tender','evidenceRef','occurredAt','recordedAt'])),b.collections))fail();
  if(!equal(actual.map(e=>pick(e,['operationId','receiptId','requestDigest'])).sort((a,b)=>sort(a.operationId,b.operationId)),r.receiptWitnesses))fail();
 }
 // Signed actor receipt must still match actual most recent national grant
 // head for that same user. This does NOT establish actor/session possession,
 // current calendar/admission/approved offline policy or permission to apply.
 const grantUsers=rawGrants.grants.map(g=>g.userId);
 const heads=bounded(await query(NATIVE_NATIONAL_FEE_QUERIES.grants,[grantUsers,257]),256);
 if(heads.length!==rawGrants.grants.length)fail();
 const byGrant=lookupBy(heads,'operationId');
 for(const g of rawGrants.grants)if(!equal(byGrant.get(g.operationId),pick(g,grantKeys)))fail();
 // No preexisting global operation UUID (including exact replay): this path
 // cannot infer apply or ACK from an already-recorded receipt.
 const eventIds=events.map(e=>e.operationId);
 if(eventIds.length){const colliding=one(await query(NATIVE_NATIONAL_FEE_QUERIES.collision,[eventIds]));if(colliding.collision!==false)fail();}
 await checkFence();
 return {nativeStageRosterLedgerCompared:true,nativeGrantHeadCompared:true,nativeOperationIdSnapshotCompared:true};
}
