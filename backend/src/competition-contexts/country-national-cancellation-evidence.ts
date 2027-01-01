import {createHash} from 'node:crypto';
import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';

type Tx=Prisma.TransactionClient;
export type NationalCancellationScope={stageId:string;seasonId:string;countryCode:string;seriesCode:string};
type Row={registrationId:string;operationId:string|null;receiptDigest:string|null;admissionReceiptDigest:string|null;safe:boolean};
const MAX_CANCELLED=128;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const held=()=>new ConflictException({code:'COUNTRY_CANCELLED_ADMISSION_EVIDENCE_REQUIRED',message:'История отменённых регистраций требует полной сверки'});

/** Unmounted historical evidence only. Future publishers must independently
 * authorize the current partner, approved exclusion rules, exact admission
 * graph and bind this complete proof to their own versioned publication.
 * This reader is not approval to omit cancelled registrations. */
export async function readCountryNationalCancellationEvidence(tx:Tx,scope:NationalCancellationScope){
 if(!scope||!id(scope.stageId)||!id(scope.seasonId)||typeof scope.countryCode!=='string'||!/^[A-Z]{2}$/.test(scope.countryCode)||scope.countryCode==='RU'||typeof scope.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(scope.seriesCode)||['RU','INT'].includes(scope.seriesCode))throw held();
 const meta=await tx.$queryRaw<{readOnly:string;isolation:string;schemaReady:boolean}[]>`SELECT current_setting('transaction_read_only') AS "readOnly",current_setting('transaction_isolation') AS isolation,to_regprocedure('public.usd_country_cancelled_admission_safe(text)') IS NOT NULL AS "schemaReady"`;
 if(meta.length!==1||meta[0].readOnly!=='on'||!['repeatable read','serializable'].includes(meta[0].isolation)||meta[0].schemaReady!==true)throw held();
 const stage=await tx.$queryRaw<{id:string}[]>`SELECT st.id FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" AND c.code=st."hostCountryCode" WHERE st.id=${scope.stageId} AND st."seasonId"=${scope.seasonId} AND cs.kind='NATIONAL' AND cs.code=${scope.seriesCode} AND c.code=${scope.countryCode} AND NOT st."isDeleted"`;
 if(stage.length!==1||stage[0].id!==scope.stageId)throw held();
 // Take the union of all three provenance edges BEFORE validating scope.
 // Missing witness/receipt and mismatched stage references cannot disappear
 // from the proof simply because they were filtered out of a safe join.
 const rows=await tx.$queryRaw<Row[]>`
 WITH targets AS (
  (SELECT id FROM "Registration" WHERE "stageId"=${scope.stageId} AND status='CANCELLED' ORDER BY id LIMIT ${MAX_CANCELLED+1})
  UNION (SELECT m."registrationId" AS id FROM "CountryNationalFeeMutation" m WHERE m.kind='CANCEL' AND m."stageId"=${scope.stageId} ORDER BY id LIMIT ${MAX_CANCELLED+1})
  UNION (SELECT r.id FROM "Registration" r JOIN "CountryNationalAdmissionWitness" w ON w."registrationId"=r.id WHERE w."stageId"=${scope.stageId} AND r.status='CANCELLED' ORDER BY r.id LIMIT ${MAX_CANCELLED+1})
  ORDER BY id LIMIT ${MAX_CANCELLED+1}
 )
 SELECT t.id AS "registrationId",m."operationId"::text,m."receiptDigest",w."receiptDigest" AS "admissionReceiptDigest",
 COALESCE(r."stageId"=${scope.stageId} AND w."stageId"=${scope.stageId} AND w."seasonId"=${scope.seasonId} AND w."countryCode"=${scope.countryCode} AND w."seriesCode"=${scope.seriesCode} AND m."stageId"=${scope.stageId} AND m."seasonId"=${scope.seasonId} AND m."countryCode"=${scope.countryCode} AND m."seriesCode"=${scope.seriesCode} AND usd_country_cancelled_admission_safe(t.id),false) AS safe
 FROM targets t LEFT JOIN "Registration" r ON r.id=t.id LEFT JOIN "CountryNationalAdmissionWitness" w ON w."registrationId"=t.id LEFT JOIN "CountryNationalFeeMutation" m ON m."registrationId"=t.id AND m.kind='CANCEL' ORDER BY t.id LIMIT ${MAX_CANCELLED+1}`;
 if(rows.length>MAX_CANCELLED||new Set(rows.map(r=>r.registrationId)).size!==rows.length||rows.some(r=>!id(r.registrationId)||!uuid(r.operationId)||!digest(r.receiptDigest)||!digest(r.admissionReceiptDigest)||r.safe!==true))throw held();
 const receipts=rows.map(r=>({registrationId:r.registrationId,operationId:r.operationId!,receiptDigest:r.receiptDigest!,admissionReceiptDigest:r.admissionReceiptDigest!})).sort((a,b)=>a.registrationId<b.registrationId?-1:a.registrationId>b.registrationId?1:0);
 const proofDigest=createHash('sha256').update(JSON.stringify(['usd-country-cancelled-admission-set',1,scope.stageId,scope.seasonId,scope.countryCode,scope.seriesCode,receipts.map(r=>[r.registrationId,r.operationId,r.receiptDigest,r.admissionReceiptDigest])])).digest('hex');
 return {status:'EVIDENCE_VERIFIED' as const,scope:{stageId:scope.stageId,seasonId:scope.seasonId,countryCode:scope.countryCode,seriesCode:scope.seriesCode},receipts,proofDigest,publicationAuthorized:false as const,exclusionAuthorized:false as const,moneyMovementAuthorized:false as const};
}
