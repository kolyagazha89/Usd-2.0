import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import type {SecondNationalProtocolEvidence} from './country-repeat-official-protocol';
import {countryStageTerminalProof} from './country-partner-stage-registration-proof';
import {readCountryFirstOfficialProtocolPublication} from './country-first-official-protocol-receipt';
import {readCountryJudgeMeasurementReceipt} from './country-judge-measurement-v2';
import {readCountryNationalAdmissionWitness} from './country-national-admission-witness';
import {readCountryJudgeAssignmentWitness} from './country-judge-assignment-v2';
import {assertCurrentCountryPartnerAdmin,type CountryPartnerAdminScope} from './country-partner-admin-authority';

type Tx=Prisma.TransactionClient;
type Scope=SecondNationalProtocolEvidence['scope'];
type PriorEvidence=Pick<SecondNationalProtocolEvidence,'priorStage'|'priorReceipt'|'priorPublicationCount'|'priorResults'|'priorMeasurements'|'records'>;
const MAX=100;
const hold=()=>new ConflictException({code:'COUNTRY_REPEAT_PRIOR_HISTORY_RECONCILIATION_REQUIRED',message:'Предыдущий национальный протокол и рекорды требуют сверки'});
const numericUnit=(u:unknown):u is 'DB'|'MPS'=>u==='DB'||u==='MPS';

/**
 * Unmounted repository-side history reader. It accepts a *server-resolved*
 * national series, not a credential and not an authorization. The future
 * entrypoint must verify current partner grant, release and repeat policy
 * before reading this or the candidate stage in the same read-only snapshot.
 * Exact first receipt and full ledger only; cannot reconstruct erased graphs,
 * manufacture prior history, or use legacy results as national evidence.
 */
async function readPrior(tx:Tx,scope:Scope,locked:boolean):Promise<PriorEvidence>{
 if(!scope||typeof scope.countryCode!=='string'||!/^[A-Z]{2}$/.test(scope.countryCode)||scope.countryCode==='RU'||typeof scope.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(scope.seriesCode)||['RU','INT'].includes(scope.seriesCode))throw hold();
 const runtime=await tx.$queryRaw<{readOnly:string;isolation:string;schemaReady:boolean}[]>`SELECT current_setting('transaction_read_only') AS "readOnly",current_setting('transaction_isolation') AS isolation,to_regclass('public."CountryFirstOfficialProtocolPublication"') IS NOT NULL AND to_regprocedure('public.usd_country_first_official_protocol_graph("CountryFirstOfficialProtocolPublication")') IS NOT NULL AS "schemaReady"`;
 if(runtime.length!==1||(locked?(runtime[0].readOnly!=='off'||runtime[0].isolation!=='read committed'):(runtime[0].readOnly!=='on'||!['repeatable read','serializable'].includes(runtime[0].isolation)))||runtime[0].schemaReady!==true)throw hold();
 // Broad scope: explicit series, linked stage and detached season evidence.
 // A malformed second receipt must not be hidden by filtering to safe rows.
 const prior=await tx.$queryRaw<{stageId:string}[]>`SELECT p."stageId" FROM "CountryFirstOfficialProtocolPublication" p LEFT JOIN "Stage" st ON st.id=p."stageId" LEFT JOIN "Season" s ON s.id=st."seasonId" LEFT JOIN "Season" direct ON direct.id=p."seasonId" WHERE p."seriesCode"=${scope.seriesCode} OR s."seriesCode"=${scope.seriesCode} OR direct."seriesCode"=${scope.seriesCode} ORDER BY p."stageId" LIMIT 2`;
 if(prior.length!==1)throw hold();
 const receipt=await readCountryFirstOfficialProtocolPublication(tx,prior[0].stageId);
 if(!receipt||receipt.countryCode!==scope.countryCode||receipt.seriesCode!==scope.seriesCode)throw hold();
 const terminal=await countryStageTerminalProof(tx,receipt.stageId);
 if(!terminal?.safe||terminal.action!=='CLOSE'||terminal.revision!==receipt.revision||terminal.publicationOperationId!==receipt.calendarPublicationOperationId)throw hold();
 const stageRows=await tx.$queryRaw<{stageId:string;seasonId:string;hostCountryCode:string;countryCode:string;seriesCode:string;kind:string;revision:string}[]>`
 SELECT st.id AS "stageId",st."seasonId",st."hostCountryCode",cs."countryCode",cs.code AS "seriesCode",COALESCE(m.kind::text,'REGULAR') AS kind,to_char(st."updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision
 FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" LEFT JOIN "StageMetadata" m ON m."stageId"=st.id
 WHERE st.id=${receipt.stageId} AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND cs.code=${scope.seriesCode} AND c.code=${scope.countryCode} AND st."hostCountryCode"=c.code AND st."seasonId"=${receipt.seasonId} AND NOT EXISTS(SELECT 1 FROM "SeasonActiveFinal" f WHERE f."stageId"=st.id)`;
 const stage=stageRows[0];
 if(stageRows.length!==1||stage.kind!=='REGULAR'||stage.revision!==receipt.revision)throw hold();
 const otherPublication=await tx.$queryRaw<{found:boolean}[]>`
 SELECT EXISTS(SELECT 1 FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId" WHERE s."seriesCode"=${scope.seriesCode} AND st.id<>${receipt.stageId} AND (st."resultsPublishedAt" IS NOT NULL OR EXISTS(SELECT 1 FROM "AuditLog" a WHERE a.entity='Stage' AND a."entityId"=st.id AND a.action IN ('STAGE_RESULTS_PUBLISHED','COUNTRY_FIRST_OFFICIAL_PROTOCOL_PUBLISHED')))) AS found`;
 if(otherPublication.length!==1||otherPublication[0].found!==false)throw hold();
 const graph=await tx.$queryRaw<{safe:boolean}[]>`SELECT usd_country_first_official_protocol_graph(p) AS safe FROM "CountryFirstOfficialProtocolPublication" p WHERE p."operationId"=${receipt.operationId}::uuid`;
 if(graph.length!==1||graph[0].safe!==true)throw hold();
 // The graph above proves computed rank, active registrations, class, number,
 // fee ledger, inspection, sanctions and exact receipt membership. Also scan
 // BOTH result lineage edges to expose contradictory edges the graph's direct
 // registration count cannot see.
 const rows=await tx.$queryRaw<{resultId:string;registrationId:string;registrationClassId:string;directStageId:string;classStageId:string;directSeasonId:string;classSeasonId:string;directSeries:string;classSeries:string;classId:string;value:string;unit:string;place:number;isBest:boolean}[]>`
 SELECT z.id AS "resultId",r.id AS "registrationId",rc.id AS "registrationClassId",st.id AS "directStageId",st2.id AS "classStageId",s.id AS "directSeasonId",s2.id AS "classSeasonId",s."seriesCode" AS "directSeries",s2."seriesCode" AS "classSeries",rc."classId",z.value::text AS value,z.unit::text AS unit,z.place,z."isBest"
 FROM "Result" z JOIN "Registration" r ON r.id=z."registrationId" JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" s ON s.id=st."seasonId"
 JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" JOIN "Registration" r2 ON r2.id=rc."registrationId" JOIN "Stage" st2 ON st2.id=r2."stageId" JOIN "Season" s2 ON s2.id=st2."seasonId"
 WHERE s."seriesCode"=${scope.seriesCode} OR s2."seriesCode"=${scope.seriesCode} ORDER BY z.id LIMIT ${MAX+1}`;
 if(rows.length!==receipt.results.length||rows.length>MAX)throw hold();
 const priorResults:PriorEvidence['priorResults']=[],priorMeasurements:PriorEvidence['priorMeasurements']=[];
 for(const z of rows){
  const entry=receipt.results.find(x=>x.resultId===z.resultId);
  if(!entry||entry.registrationClassId!==z.registrationClassId||entry.place!==z.place||z.directStageId!==stage.stageId||z.classStageId!==stage.stageId||z.directSeasonId!==stage.seasonId||z.classSeasonId!==stage.seasonId||z.directSeries!==scope.seriesCode||z.classSeries!==scope.seriesCode||!numericUnit(z.unit))throw hold();
  // Verify immutable source hash *independently* of the mutable Result/Record.
  const measurement=await readCountryJudgeMeasurementReceipt(tx,entry.measurementOperationId);
  if(!measurement||measurement.receiptDigest!==entry.receiptDigest||measurement.stageId!==stage.stageId||measurement.countryCode!==scope.countryCode||measurement.seriesCode!==scope.seriesCode||measurement.registrationId!==z.registrationId||measurement.registrationClassId!==z.registrationClassId||measurement.classId!==z.classId||measurement.value!==z.value||measurement.unit!==z.unit)throw hold();
  const admission=await readCountryNationalAdmissionWitness(tx,z.registrationId);
  if(!admission?.safe||admission.receiptDigest!==entry.admissionReceiptDigest||admission.registrationId!==z.registrationId||admission.stageId!==stage.stageId||admission.seasonId!==stage.seasonId||admission.countryCode!==scope.countryCode||admission.seriesCode!==scope.seriesCode)throw hold();
  const witness=await readCountryJudgeAssignmentWitness(tx,measurement.authorityOperationId);
  if(witness.assignmentId!==measurement.assignmentId||witness.receiptDigest!==measurement.authorityReceiptDigest||witness.userId!==measurement.actorId||witness.countryCode!==scope.countryCode||witness.seriesCode!==scope.seriesCode||witness.stageId!==null&&witness.stageId!==stage.stageId||witness.createdAtText>measurement.createdAtText)throw hold();
  const proof=await tx.$queryRaw<{safe:boolean}[]>`SELECT (SELECT count(*) FROM "AuditLog" a WHERE a.action='COUNTRY_JUDGE_V2_PRIVATE_MEASUREMENT_CAPTURED' AND a.entity='CountryJudgeMeasurementCandidateV2' AND a."entityId"=${measurement.operationId} AND a."userId"=${measurement.actorId} AND a.metadata->>'receiptDigest'=${measurement.receiptDigest} AND a.metadata->>'operationId'=${measurement.operationId})=1 AND NOT EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" a WHERE a."assignmentId"=${measurement.assignmentId}::uuid AND a.generation>${witness.generation} AND a."createdAt"<=${measurement.createdAtText}::timestamptz) AS safe`;
  if(proof.length!==1||proof[0].safe!==true)throw hold();
  const m={stageId:stage.stageId,seasonId:stage.seasonId,hostCountryCode:stage.hostCountryCode,seriesCode:stage.seriesCode,classId:z.classId,registrationClassId:z.registrationClassId,registrationId:z.registrationId,receiptDigest:measurement.receiptDigest,admissionReceiptDigest:admission.receiptDigest,measurementOperationId:measurement.operationId,value:measurement.value,unit:z.unit,verified:true,eligible:true};
  priorMeasurements.push(m);
  priorResults.push({...m,resultId:z.resultId,place:z.place,isBest:z.isBest,recordId:entry.recordId});
 }
 // Include every record with any series provenance edge, including detached,
 // manual or non-current rows: no "only current" filtering hides conflicts.
 const records=await tx.$queryRaw<PriorEvidence['records']>`
 SELECT rec.id AS "recordId",rec."resultId",rec."stageId",rec."seasonId",rec."seriesCode",rec."classId",rec.value::text AS value,rec.unit::text AS unit,rec."isCurrent",rec."isManualOverride"
 FROM "Record" rec LEFT JOIN "Stage" st ON st.id=rec."stageId" LEFT JOIN "Season" s ON s.id=st."seasonId" LEFT JOIN "Season" direct ON direct.id=rec."seasonId"
 LEFT JOIN "Result" z ON z.id=rec."resultId" LEFT JOIN "Registration" r ON r.id=z."registrationId" LEFT JOIN "Stage" st2 ON st2.id=r."stageId" LEFT JOIN "Season" s2 ON s2.id=st2."seasonId"
 LEFT JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" LEFT JOIN "Registration" r2 ON r2.id=rc."registrationId" LEFT JOIN "Stage" st3 ON st3.id=r2."stageId" LEFT JOIN "Season" s3 ON s3.id=st3."seasonId"
 WHERE rec."seriesCode"=${scope.seriesCode} OR s."seriesCode"=${scope.seriesCode} OR direct."seriesCode"=${scope.seriesCode} OR s2."seriesCode"=${scope.seriesCode} OR s3."seriesCode"=${scope.seriesCode} ORDER BY rec.id LIMIT ${MAX+1}`;
 const winners=priorResults.filter(z=>z.place===1);
 if(records.length!==winners.length||records.length>MAX||records.some(r=>{const z=winners.find(w=>w.recordId===r.recordId);return !z||r.resultId!==z.resultId||r.stageId!==z.stageId||r.seasonId!==z.seasonId||r.seriesCode!==z.seriesCode||r.classId!==z.classId||r.value!==z.value||r.unit!==z.unit||r.isCurrent!==true||r.isManualOverride!==false;}))throw hold();
 return {priorStage:{...stage,kind:'REGULAR'},priorReceipt:receipt,priorPublicationCount:1,priorResults,priorMeasurements,records};
}

/** Historical inspection with no authorization: requires a read-only snapshot. */
export function readSecondNationalPriorEvidence(tx:Tx,scope:Scope):Promise<PriorEvidence>{return readPrior(tx,scope,false);}
/**
 * Deliberately internal preparation under an actual, current transaction claim.
 * Until scoped graph fences exist, use bounded NOWAIT table locks to prove the
 * complete prior graph is unchanged across read-committed statements. Never
 * expose this operation via runtime routes or silently retry these locks.
 */
export async function lockSecondNationalHistory(tx:Tx,scope:CountryPartnerAdminScope){
 await assertCurrentCountryPartnerAdmin(tx,scope);
 const runtime=await tx.$queryRaw<{readOnly:string;isolation:string}[]>`SELECT current_setting('transaction_read_only') AS "readOnly",current_setting('transaction_isolation') AS isolation`;
 if(runtime.length!==1||runtime[0].readOnly!=='off'||runtime[0].isolation!=='read committed')throw hold();
 // Retention protects first receipts and attached graph. These additional
 // locks also cover detached/cross-stage rows, mutable audits and stages,
 // class catalogs and current registry; conflict instead of blocking users.
 await tx.$executeRaw`LOCK TABLE "Stage","StageMetadata","SeasonActiveFinal","Season","CompetitionSeries","Country","Result","Record","Registration","RegistrationClass","RegistrationNumber","StageClass","Class","Direction","AuditLog","CountryJudgeAssignmentOperation","CountryFirstOfficialProtocolPublication" IN SHARE ROW EXCLUSIVE MODE NOWAIT`;
}
export async function readLockedSecondNationalPriorEvidence(tx:Tx,scope:CountryPartnerAdminScope):Promise<PriorEvidence>{await lockSecondNationalHistory(tx,scope);return readPrior(tx,scope,true);}
