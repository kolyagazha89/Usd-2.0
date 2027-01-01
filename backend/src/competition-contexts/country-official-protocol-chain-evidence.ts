import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {countryStageTerminalProof} from './country-partner-stage-registration-proof';
import {readCountryFirstOfficialProtocolPublication} from './country-first-official-protocol-receipt';
import {readSecondProtocolPublication} from './country-second-official-protocol-receipt';
import {readCountryJudgeMeasurementReceipt} from './country-judge-measurement-v2';
import {readCountryNationalAdmissionWitness} from './country-national-admission-witness';
import {readCountryJudgeAssignmentWitness} from './country-judge-assignment-v2';
import {lockSecondNationalHistory} from './country-repeat-official-prior-evidence';
import {assertCurrentCountryPartnerAdmin,type CountryPartnerAdminScope} from './country-partner-admin-authority';
import {verifyNationalOfficialChain,type NationalProtocolScope,type NationalProtocolStage,type HistoricalProtocolEvidence,type NationalProtocolHistoryEvidence,type HistoricalProtocolResult,type HistoricalNationalRecord,type ProtocolChainReceipt} from './country-official-protocol-chain';
import {MAX_NATIONAL_CHAIN_ENTRIES,MAX_PROTOCOL_ENTRIES,MAX_NATIONAL_PROTOCOLS,readSubsequentProtocolPublication,subsequentProtocolSchemaPresent} from './country-subsequent-official-protocol-receipt';
import {isBassRaceClass} from '../common/bassrace-class';

type Tx=Prisma.TransactionClient;
const hold=()=>new ConflictException({code:'COUNTRY_OFFICIAL_CHAIN_HISTORY_RECONCILIATION_REQUIRED',message:'История национальных протоколов требует сверки'});
const numeric=(u:unknown):u is 'DB'|'MPS'=>u==='DB'||u==='MPS';

/**
 * Concrete bounded adapter: exact 181 two-receipt compatibility or the
 * subsequent journal with full native chain proof. Never reinterpret legacy
 * results or silently omit additional/detached history.
 * Use a consistent read-only snapshot for historical evidence, or explicit
 * current claim and NOWAIT fences in the internal prepare transaction.
 */
async function readHistory(tx:Tx,scope:NationalProtocolScope,locked:boolean):Promise<NationalProtocolHistoryEvidence>{
 if(!scope||typeof scope.countryCode!=='string'||!/^[A-Z]{2}$/.test(scope.countryCode)||scope.countryCode==='RU'||typeof scope.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(scope.seriesCode)||['RU','INT'].includes(scope.seriesCode))throw hold();
 const runtime=await tx.$queryRaw<{readOnly:string;isolation:string;schemaReady:boolean}[]>`SELECT current_setting('transaction_read_only') AS "readOnly",current_setting('transaction_isolation') AS isolation,to_regclass('public."CountryFirstOfficialProtocolPublication"') IS NOT NULL AND to_regclass('public."CountrySecondOfficialProtocolPublication"') IS NOT NULL AND to_regprocedure('public.usd_country_second_official_protocol_graph("CountrySecondOfficialProtocolPublication")') IS NOT NULL AS "schemaReady"`;
 if(runtime.length!==1||runtime[0].schemaReady!==true||(locked?(runtime[0].readOnly!=='off'||runtime[0].isolation!=='read committed'):(runtime[0].readOnly!=='on'||!['repeatable read','serializable'].includes(runtime[0].isolation))))throw hold();
 // Both receipt provenance edges included; never filter malformed links away
 // by joining only a registry-good stage.
 const firstRows=await tx.$queryRaw<{stageId:string}[]>`SELECT p."stageId" FROM "CountryFirstOfficialProtocolPublication" p LEFT JOIN "Stage" st ON st.id=p."stageId" LEFT JOIN "Season" s ON s.id=st."seasonId" LEFT JOIN "Season" direct ON direct.id=p."seasonId" WHERE p."seriesCode"=${scope.seriesCode} OR s."seriesCode"=${scope.seriesCode} OR direct."seriesCode"=${scope.seriesCode} ORDER BY p."stageId" LIMIT 2`;
 const secondRows=await tx.$queryRaw<{stageId:string}[]>`SELECT p."stageId" FROM "CountrySecondOfficialProtocolPublication" p LEFT JOIN "Stage" st ON st.id=p."stageId" LEFT JOIN "Season" s ON s.id=st."seasonId" LEFT JOIN "Season" direct ON direct.id=p."seasonId" WHERE p."seriesCode"=${scope.seriesCode} OR s."seriesCode"=${scope.seriesCode} OR direct."seriesCode"=${scope.seriesCode} ORDER BY p."stageId" LIMIT 2`;
 if(firstRows.length!==1||secondRows.length!==1||firstRows[0].stageId===secondRows[0].stageId)throw hold();
 const first=await readCountryFirstOfficialProtocolPublication(tx,firstRows[0].stageId),second=await readSecondProtocolPublication(tx,secondRows[0].stageId,null,true);
 if(!first||!second||first.countryCode!==scope.countryCode||first.seriesCode!==scope.seriesCode||second.countryCode!==scope.countryCode||second.seriesCode!==scope.seriesCode||second.priorOperationId!==first.operationId||second.priorReceiptDigest!==first.receiptDigest)throw hold();
 const hasSubsequent=await subsequentProtocolSchemaPresent(tx);
 const receipts:ProtocolChainReceipt[]=[{version:'FIRST',ordinal:1,receipt:first},{version:'SECOND',ordinal:2,receipt:second}];
 if(hasSubsequent){
  const graph=await tx.$queryRaw<{safe:boolean}[]>`SELECT usd_country_official_chain_graph(${scope.countryCode},${scope.seriesCode},false) AS safe`;
  if(graph.length!==1||graph[0].safe!==true)throw hold();
  const nextRows=await tx.$queryRaw<{stageId:string;ordinal:number}[]>`SELECT p."stageId",p.ordinal FROM "CountrySubsequentOfficialProtocolPublication" p LEFT JOIN "Stage" st ON st.id=p."stageId" LEFT JOIN "Season" s ON s.id=st."seasonId" LEFT JOIN "Season" direct ON direct.id=p."seasonId" WHERE p."seriesCode"=${scope.seriesCode} OR s."seriesCode"=${scope.seriesCode} OR direct."seriesCode"=${scope.seriesCode} ORDER BY p.ordinal,p."stageId" LIMIT ${MAX_NATIONAL_PROTOCOLS-1}`;
  if(nextRows.length>MAX_NATIONAL_PROTOCOLS-2)throw hold();
  for(const [index,row] of nextRows.entries()){
   const next=await readSubsequentProtocolPublication(tx,row.stageId,null,true);
   if(!next||row.ordinal!==index+3||next.ordinal!==row.ordinal||next.countryCode!==scope.countryCode||next.seriesCode!==scope.seriesCode)throw hold();
   receipts.push({version:'SUBSEQUENT',ordinal:next.ordinal,receipt:next});
  }
 }else{
  const graph=await tx.$queryRaw<{safe:boolean}[]>`SELECT usd_country_second_official_protocol_graph(p) AS safe FROM "CountrySecondOfficialProtocolPublication" p WHERE p."operationId"=${second.operationId}::uuid`;
  if(graph.length!==1||graph[0].safe!==true)throw hold();
 }
 const stages=new Map<string,NationalProtocolStage>();
 for(const {receipt} of receipts){
  const terminal=await countryStageTerminalProof(tx,receipt.stageId);
  if(!terminal?.safe||terminal.revision!==receipt.revision||terminal.publicationOperationId!==receipt.calendarPublicationOperationId)throw hold();
  const rows=await tx.$queryRaw<NationalProtocolStage[]>`SELECT st.id AS "stageId",st."seasonId",st."hostCountryCode",cs."countryCode",cs.code AS "seriesCode",COALESCE(m.kind::text,'REGULAR') AS kind,to_char(st."updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision,to_char(st."startsAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "startsAt" FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" LEFT JOIN "StageMetadata" m ON m."stageId"=st.id WHERE st.id=${receipt.stageId} AND st."seasonId"=${receipt.seasonId} AND NOT st."isDeleted" AND st.status='COMPLETED' AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND cs.code=${scope.seriesCode} AND c.code=${scope.countryCode} AND st."hostCountryCode"=c.code AND NOT EXISTS(SELECT 1 FROM "SeasonActiveFinal" f WHERE f."stageId"=st.id)`;
  if(rows.length!==1||rows[0].kind!=='REGULAR'||rows[0].revision!==receipt.revision)throw hold();
  stages.set(receipt.stageId,rows[0]);
 }
 const allStageIds=[...stages.keys()];
 const other=await tx.$queryRaw<{found:boolean}[]>`SELECT EXISTS(SELECT 1 FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId" WHERE s."seriesCode"=${scope.seriesCode} AND NOT(st.id=ANY(${allStageIds}::text[])) AND (st."resultsPublishedAt" IS NOT NULL OR st.status='COMPLETED' OR EXISTS(SELECT 1 FROM "AuditLog" a WHERE a.entity='Stage' AND a."entityId"=st.id AND a.action IN ('STAGE_RESULTS_PUBLISHED','COUNTRY_FIRST_OFFICIAL_PROTOCOL_PUBLISHED','COUNTRY_SECOND_OFFICIAL_PROTOCOL_PUBLISHED','COUNTRY_SUBSEQUENT_OFFICIAL_PROTOCOL_PUBLISHED')))) AS found`;
 if(other.length!==1||other[0].found!==false)throw hold();
 type ResultRow={resultId:string;registrationId:string;classRegistrationId:string;registrationClassId:string;directStageId:string;classStageId:string;directSeasonId:string;classSeasonId:string;directSeries:string;classSeries:string;classId:string;participantId:string;carId:string;value:string;unit:string;place:number;isBest:boolean};
 const rows=await tx.$queryRaw<ResultRow[]>`SELECT z.id AS "resultId",r.id AS "registrationId",r2.id AS "classRegistrationId",rc.id AS "registrationClassId",st.id AS "directStageId",st2.id AS "classStageId",s.id AS "directSeasonId",s2.id AS "classSeasonId",s."seriesCode" AS "directSeries",s2."seriesCode" AS "classSeries",rc."classId",r."participantId",r."carId",z.value::text AS value,z.unit::text AS unit,z.place,z."isBest" FROM "Result" z JOIN "Registration" r ON r.id=z."registrationId" JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" s ON s.id=st."seasonId" JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" JOIN "Registration" r2 ON r2.id=rc."registrationId" JOIN "Stage" st2 ON st2.id=r2."stageId" JOIN "Season" s2 ON s2.id=st2."seasonId" WHERE s."seriesCode"=${scope.seriesCode} OR s2."seriesCode"=${scope.seriesCode} ORDER BY z.id LIMIT ${MAX_NATIONAL_CHAIN_ENTRIES+1}`;
 if(rows.length!==receipts.reduce((n,p)=>n+p.receipt.results.length,0)||rows.length>MAX_NATIONAL_CHAIN_ENTRIES||new Set(rows.map(r=>r.resultId)).size!==rows.length)throw hold();
 const resultById=new Map(rows.map(r=>[r.resultId,r]));
 const publications:HistoricalProtocolEvidence[]=[];
 for(const p of receipts){
  const stage=stages.get(p.receipt.stageId)!;
  const results:HistoricalProtocolResult[]=[],measurements:HistoricalProtocolEvidence['measurements']=[];
  for(const entry of p.receipt.results){
   const z=resultById.get(entry.resultId);
   if(!z||z.registrationClassId!==entry.registrationClassId||z.classRegistrationId!==z.registrationId||z.directStageId!==stage.stageId||z.classStageId!==stage.stageId||z.directSeasonId!==stage.seasonId||z.classSeasonId!==stage.seasonId||z.directSeries!==scope.seriesCode||z.classSeries!==scope.seriesCode||z.place!==entry.place||!numeric(z.unit))throw hold();
   // Verify independent immutable receipt hashes, not trusting mutable Result.
   const m=await readCountryJudgeMeasurementReceipt(tx,entry.measurementOperationId);
   if(!m||m.receiptDigest!==entry.receiptDigest||m.stageId!==stage.stageId||m.countryCode!==scope.countryCode||m.seriesCode!==scope.seriesCode||m.registrationId!==z.registrationId||m.registrationClassId!==z.registrationClassId||m.classId!==z.classId||m.participantId!==z.participantId||m.value!==z.value||m.unit!==z.unit)throw hold();
   const ad=await readCountryNationalAdmissionWitness(tx,z.registrationId);
   if(!ad?.safe||ad.receiptDigest!==entry.admissionReceiptDigest||ad.registrationId!==z.registrationId||ad.stageId!==stage.stageId||ad.seasonId!==stage.seasonId||ad.countryCode!==scope.countryCode||ad.seriesCode!==scope.seriesCode)throw hold();
   const witness=await readCountryJudgeAssignmentWitness(tx,m.authorityOperationId);
   if(witness.assignmentId!==m.assignmentId||witness.receiptDigest!==m.authorityReceiptDigest||witness.userId!==m.actorId||witness.countryCode!==scope.countryCode||witness.seriesCode!==scope.seriesCode||witness.stageId!==null&&witness.stageId!==stage.stageId||witness.createdAtText>m.createdAtText)throw hold();
   const proof=await tx.$queryRaw<{safe:boolean}[]>`SELECT (SELECT count(*) FROM "AuditLog" a WHERE a.action='COUNTRY_JUDGE_V2_PRIVATE_MEASUREMENT_CAPTURED' AND a.entity='CountryJudgeMeasurementCandidateV2' AND a."entityId"=${m.operationId} AND a."userId"=${m.actorId} AND a.metadata->>'receiptDigest'=${m.receiptDigest} AND a.metadata->>'operationId'=${m.operationId})=1 AND NOT EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" a WHERE a."assignmentId"=${m.assignmentId}::uuid AND a.generation>${witness.generation} AND a."createdAt"<=${m.createdAtText}::timestamptz) AS safe`;
   if(proof.length!==1||proof[0].safe!==true)throw hold();
   const measurement={stageId:stage.stageId,seasonId:stage.seasonId,hostCountryCode:stage.hostCountryCode,seriesCode:stage.seriesCode,classId:z.classId,registrationClassId:z.registrationClassId,registrationId:z.registrationId,receiptDigest:m.receiptDigest,admissionReceiptDigest:ad.receiptDigest,measurementOperationId:m.operationId,value:m.value,unit:z.unit,verified:true,eligible:true};
   measurements.push(measurement);results.push({...measurement,resultId:z.resultId,place:z.place,isBest:z.isBest,recordId:entry.recordId,participantId:z.participantId,carId:z.carId});
  }
  publications.push({...p,stage,results,measurements});
 }
 // Include detached records and every series provenance edge. Current-only
 // scans would hide superseded or manual records and break historical proof.
 const records=await tx.$queryRaw<HistoricalNationalRecord[]>`SELECT rec.id AS "recordId",rec."resultId",rec."stageId",rec."seasonId",rec."seriesCode",rec."classId",rec."participantId",rec."carId",rec.value::text AS value,rec.unit::text AS unit,rec."isCurrent",rec."isManualOverride" FROM "Record" rec LEFT JOIN "Stage" st ON st.id=rec."stageId" LEFT JOIN "Season" s ON s.id=st."seasonId" LEFT JOIN "Season" direct ON direct.id=rec."seasonId" LEFT JOIN "Result" z ON z.id=rec."resultId" LEFT JOIN "Registration" r ON r.id=z."registrationId" LEFT JOIN "Stage" st2 ON st2.id=r."stageId" LEFT JOIN "Season" s2 ON s2.id=st2."seasonId" LEFT JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" LEFT JOIN "Registration" r2 ON r2.id=rc."registrationId" LEFT JOIN "Stage" st3 ON st3.id=r2."stageId" LEFT JOIN "Season" s3 ON s3.id=st3."seasonId" WHERE rec."seriesCode"=${scope.seriesCode} OR s."seriesCode"=${scope.seriesCode} OR direct."seriesCode"=${scope.seriesCode} OR s2."seriesCode"=${scope.seriesCode} OR s3."seriesCode"=${scope.seriesCode} ORDER BY rec.id LIMIT ${MAX_NATIONAL_CHAIN_ENTRIES+1}`;
 if(records.length>MAX_NATIONAL_CHAIN_ENTRIES)throw hold();
 const classIds=[...new Set(rows.map(r=>r.classId))].sort();
 if(classIds.length<1||classIds.length>MAX_PROTOCOL_ENTRIES)throw hold();
 const catalog=await tx.class.findMany({where:{id:{in:classIds}},select:{id:true,name:true,code:true,unit:true,isActive:true,direction:{select:{name:true,isActive:true}}},orderBy:{id:'asc'},take:MAX_PROTOCOL_ENTRIES+1});
 if(catalog.length!==classIds.length||catalog.some(c=>!c.isActive||!c.direction.isActive||!numeric(c.unit)||isBassRaceClass(c)))throw hold();
 const classes=catalog.map(c=>({classId:c.id,name:c.name,code:c.code,directionName:c.direction.name,unit:c.unit as 'DB'|'MPS',approved:true}));
 const evidence={scope,publications,publicationCount:receipts.length,records,classes};
 verifyNationalOfficialChain(evidence);
 return evidence;
}
export function readNationalOfficialChainEvidence(tx:Tx,scope:NationalProtocolScope){return readHistory(tx,scope,false);}
export async function readLockedNationalOfficialChainEvidence(tx:Tx,scope:CountryPartnerAdminScope){
 await assertCurrentCountryPartnerAdmin(tx,scope);
 await lockSecondNationalHistory(tx,scope);
 await tx.$executeRaw`LOCK TABLE "CountrySecondOfficialProtocolPublication" IN SHARE ROW EXCLUSIVE MODE NOWAIT`;
 if(await subsequentProtocolSchemaPresent(tx))await tx.$executeRaw`LOCK TABLE "CountrySubsequentOfficialProtocolPublication" IN SHARE ROW EXCLUSIVE MODE NOWAIT`;
 return readHistory(tx,scope,true);
}
