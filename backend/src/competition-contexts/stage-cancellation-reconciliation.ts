import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {BadRequestException,ConflictException,NotFoundException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {draftCountryCode} from './draft-catalog-validation';
import {readCountryNationalCancellationEvidence} from './country-national-cancellation-evidence';

const MAX_TARGETS=128; // exact bound in the versioned cancellation reader
const idPattern=/^[A-Za-z0-9_-]{1,128}$/;
const seriesPattern=/^[A-Z][A-Z0-9_-]{1,31}$/;
const hold=()=>new ConflictException('Точный контекст отменённых регистраций требует сверки');
const invalid=()=>new BadRequestException('Укажите точный этап, сезон, серию и страну проведения');
function strictScope(input:unknown){
 const keys=['stageId','seasonId','seriesCode','year','countryCode','hostCountryCode'];
 if(!input||typeof input!=='object'||isProxy(input)||Array.isArray(input)||![Object.prototype,null].includes(Object.getPrototypeOf(input)))throw invalid();
 const d=Object.getOwnPropertyDescriptors(input);
 if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!d[k].enumerable||!Object.hasOwn(d[k],'value')))throw invalid();
 const {stageId,seasonId,seriesCode,year,hostCountryCode:host,countryCode:country}=Object.fromEntries(keys.map(k=>[k,d[k].value])) as Record<string,unknown>;
 if(typeof stageId!=='string'||!idPattern.test(stageId)||typeof seasonId!=='string'||!idPattern.test(seasonId)||typeof seriesCode!=='string'||!seriesPattern.test(seriesCode)||
  typeof year!=='number'||!Number.isInteger(year)||year<2000||year>3000)throw invalid();
 const countryCode=country===null?null:draftCountryCode(country),hostCountryCode=draftCountryCode(host);
 if((seriesCode==='INT')!==(countryCode===null)||(seriesCode==='RU')!==(countryCode==='RU')||(countryCode!==null&&countryCode!==hostCountryCode))throw invalid();
 return {stageId,seasonId,seriesCode,year,countryCode,hostCountryCode};
}

type Target={registrationId:string;registrationStageId:string|null;status:string|null;participantNumber:number|null;witnessStageId:string|null;witnessSeasonId:string|null;witnessCountryCode:string|null;witnessSeriesCode:string|null;admissionReceiptDigest:string|null;mutationStageId:string|null;mutationSeasonId:string|null;mutationCountryCode:string|null;mutationSeriesCode:string|null;operationId:string|null;mutationReceiptDigest:string|null};
export type CancellationReconciliationStatus='NO_CANCELLED_EVIDENCE_IN_SNAPSHOT'|'VERIFIED_VERSIONED_NATIONAL_CANCELLATIONS'|'HOLD_UNSUPPORTED_SCOPE'|'HOLD_UNPROVEN_CANCELLATIONS';

/** Internal snapshot, NOT cancellation/exclusion authority. Scope and all
 * reverse provenance edges are re-bound to actual Stage/Season rows; only
 * the #183 native reader can prove a complete versioned cancellation. The
 * original result contains digests/identities so only its aggregate/digest
 * is projected here. Never expose the private context digest publicly. */
export async function readStageCancellationReconciliation(tx:Prisma.TransactionClient,input:unknown){
 const scope=strictScope(input);
 const meta=await tx.$queryRaw<{readOnly:string;isolation:string;schemaReady:boolean}[]>`SELECT current_setting('transaction_read_only') AS "readOnly",current_setting('transaction_isolation') AS isolation,to_regprocedure('public.usd_country_cancelled_admission_safe(text)') IS NOT NULL AS "schemaReady"`;
 if(meta.length!==1||meta[0].readOnly!=='on'||!['repeatable read','serializable'].includes(meta[0].isolation)||!meta[0].schemaReady)throw hold();
 const stage=await tx.stage.findUnique({where:{id:scope.stageId},select:{id:true,seasonId:true,hostCountryCode:true,isDeleted:true,status:true,updatedAt:true,hostCountry:{select:{code:true,nationalSeries:{select:{code:true,kind:true,countryCode:true}}}},season:{select:{id:true,year:true,seriesCode:true,series:{select:{code:true,kind:true,countryCode:true}}}}}});
 if(!stage)throw new NotFoundException('Этап не найден');
 const s=stage.season,series=s.series,host=stage.hostCountry;
 if(stage.isDeleted||stage.seasonId!==scope.seasonId||s.id!==scope.seasonId||s.year!==scope.year||s.seriesCode!==scope.seriesCode||stage.hostCountryCode!==scope.hostCountryCode||host?.code!==scope.hostCountryCode||
  series?.code!==scope.seriesCode||series.countryCode!==scope.countryCode||series.kind!==(scope.countryCode===null?'INTERNATIONAL':'NATIONAL')||
  (scope.countryCode!==null&&(host.nationalSeries?.code!==scope.seriesCode||host.nationalSeries.kind!=='NATIONAL'||host.nationalSeries.countryCode!==scope.countryCode)))throw hold();
 // The same three target edges as #183, without assuming local registration
 // rows are enough. Keep all scoped IDs internally to detect false emptiness.
 const rows=await tx.$queryRaw<Target[]>`
 WITH targets AS (
  (SELECT id FROM "Registration" WHERE "stageId"=${scope.stageId} AND status='CANCELLED' ORDER BY id LIMIT ${MAX_TARGETS+1})
  UNION (SELECT m."registrationId" AS id FROM "CountryNationalFeeMutation" m WHERE m.kind='CANCEL' AND m."stageId"=${scope.stageId} ORDER BY id LIMIT ${MAX_TARGETS+1})
  UNION (SELECT r.id FROM "Registration" r JOIN "CountryNationalAdmissionWitness" w ON w."registrationId"=r.id WHERE w."stageId"=${scope.stageId} AND r.status='CANCELLED' ORDER BY r.id LIMIT ${MAX_TARGETS+1})
  ORDER BY id LIMIT ${MAX_TARGETS+1}
 )
 SELECT t.id AS "registrationId",r."stageId" AS "registrationStageId",r.status::text AS status,r."participantNumber",w."stageId" AS "witnessStageId",w."seasonId" AS "witnessSeasonId",w."countryCode" AS "witnessCountryCode",w."seriesCode" AS "witnessSeriesCode",w."receiptDigest" AS "admissionReceiptDigest",
 m."stageId" AS "mutationStageId",m."seasonId" AS "mutationSeasonId",m."countryCode" AS "mutationCountryCode",m."seriesCode" AS "mutationSeriesCode",m."operationId"::text,m."receiptDigest" AS "mutationReceiptDigest"
 FROM targets t LEFT JOIN "Registration" r ON r.id=t.id LEFT JOIN "CountryNationalAdmissionWitness" w ON w."registrationId"=t.id LEFT JOIN "CountryNationalFeeMutation" m ON m."registrationId"=t.id AND m.kind='CANCEL' ORDER BY t.id,m."operationId" LIMIT ${MAX_TARGETS+1}`;
 if(rows.length>MAX_TARGETS||new Set(rows.map(r=>r.registrationId)).size!==rows.length||rows.some(r=>!idPattern.test(r.registrationId)))throw hold();
 const local=rows.filter(r=>r.registrationStageId===scope.stageId&&r.status==='CANCELLED');
 const unexpected=rows.length-local.length;
 const isNativeNational=scope.countryCode!==null&&scope.countryCode!=='RU'&&scope.seriesCode!=='RU';
 let status:CancellationReconciliationStatus='NO_CANCELLED_EVIDENCE_IN_SNAPSHOT';
 let verifiedCancelledCount=0,nativeProofDigest:string|null=null;
 if(rows.length){
  status=isNativeNational?'HOLD_UNPROVEN_CANCELLATIONS':'HOLD_UNSUPPORTED_SCOPE';
  if(isNativeNational&&unexpected===0){
   try{
    const proof=await readCountryNationalCancellationEvidence(tx,{stageId:scope.stageId,seasonId:scope.seasonId,countryCode:scope.countryCode!,seriesCode:scope.seriesCode});
    const expected=local.map(r=>r.registrationId).sort();
    const observed=proof.receipts.map(r=>r.registrationId).sort();
    if(expected.length!==observed.length||expected.some((id,i)=>id!==observed[i]))throw hold();
    status='VERIFIED_VERSIONED_NATIONAL_CANCELLATIONS';verifiedCancelledCount=observed.length;nativeProofDigest=proof.proofDigest;
   }catch(e){
    if(!(e instanceof ConflictException)||typeof e.getResponse()!=='object'||!(e.getResponse() as {code?:string}).code||((e.getResponse() as {code?:string}).code!=='COUNTRY_CANCELLED_ADMISSION_EVIDENCE_REQUIRED'))throw e;
    // Known evidence conflict only; unexpected SQL/runtime errors propagate.
   }
  }
 }
 const contextDigest=createHash('sha256').update(JSON.stringify(['USD_STAGE_CANCELLATION_RECONCILIATION',1,scope,[stage.status,stage.updatedAt],rows,status,nativeProofDigest])).digest('hex');
 return {version:1,capability:'INTERNAL_STAGE_CANCELLATION_RECONCILIATION' as const,scope,contextDigest,status,localCancelledCount:local.length,provenanceTargetCount:rows.length,unexpectedProvenanceTargets:unexpected,verifiedCancelledCount,
  nativeProofDigest,exclusionPolicyApproved:false as const,publicationAuthorized:false as const,exclusionAuthorized:false as const,moneyMovementAuthorized:false as const};
}
