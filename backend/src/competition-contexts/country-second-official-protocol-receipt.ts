import {createHash} from 'node:crypto';
import {ConflictException,ServiceUnavailableException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';
import {readCountryFirstOfficialProtocolPublication} from './country-first-official-protocol-receipt';
import {isCanonicalStageInstant} from './stage-draft-revision';
type Tx=Prisma.TransactionClient;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const stale=()=>new ConflictException('Нарушена история повторного национального протокола');
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
type SecondResultReceipt={resultId:string;registrationClassId:string;measurementOperationId:string;receiptDigest:string;admissionReceiptDigest:string;place:number;recordId:string|null};
export type RecordTransition={classId:string;kind:'CREATE'|'RETAIN'|'SUPERSEDE';oldRecordId:string|null;oldResultId:string|null;newRecordId:string|null;newResultId:string|null};
export type SecondReceipt={operationId:string;stageId:string;seasonId:string;countryCode:string;seriesCode:string;priorOperationId:string;priorReceiptDigest:string;closeOperationId:string;calendarPublicationOperationId:string;actorId:string;previousRevision:string;revision:string;grantOperationId:string;grantReceiptDigest:string;legalEvidenceDigest:string;policyDigest:string;releaseSha:string;planDigest:string;results:SecondResultReceipt[];transitions:RecordTransition[];receiptDigest:string};
export function secondProtocolReceiptHash(r:Omit<SecondReceipt,'receiptDigest'>){return hash(['usd-country-second-official-protocol-receipt',1,r.operationId,r.stageId,r.seasonId,r.countryCode,r.seriesCode,r.priorOperationId,r.priorReceiptDigest,r.actorId,r.closeOperationId,r.calendarPublicationOperationId,r.previousRevision,r.revision,r.grantOperationId,r.grantReceiptDigest,r.legalEvidenceDigest,r.policyDigest,r.releaseSha,r.planDigest,r.results.map(x=>[x.resultId,x.registrationClassId,x.measurementOperationId,x.receiptDigest,x.admissionReceiptDigest,x.place,x.recordId]),r.transitions.map(x=>[x.classId,x.kind,x.oldRecordId,x.oldResultId,x.newRecordId,x.newResultId])]);}
async function readSecond(tx:Tx,stageId:string,operationId:string|null,requireSchema:boolean){
 const schema=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."CountrySecondOfficialProtocolPublication"') IS NOT NULL AS present`;if(schema.length!==1||typeof schema[0].present!=='boolean')throw stale();if(!schema[0].present){if(requireSchema)throw new ServiceUnavailableException('Second protocol journal missing');return null;}
 const rows=await tx.$queryRaw<SecondReceipt[]>`SELECT "operationId"::text,"stageId","seasonId","countryCode","seriesCode","priorOperationId"::text,"priorReceiptDigest","closeOperationId"::text,"calendarPublicationOperationId"::text,"actorId",to_char("previousRevision" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "previousRevision",to_char(revision AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision,"grantOperationId"::text,"grantReceiptDigest","legalEvidenceDigest","policyDigest","releaseSha","planDigest",results,transitions,"receiptDigest" FROM "CountrySecondOfficialProtocolPublication" WHERE "stageId"=${stageId} OR "operationId"=${operationId}::uuid LIMIT 2`;
 if(rows.length>1)throw stale();const r=rows[0];if(!r)return null;
 if(!validSecondProtocolReceipt(r)||r.stageId!==stageId&&r.operationId!==operationId)throw stale();
 const prior=await tx.$queryRaw<{stageId:string}[]>`SELECT "stageId" FROM "CountryFirstOfficialProtocolPublication" WHERE "operationId"=${r.priorOperationId}::uuid LIMIT 2`;
 if(prior.length!==1||prior[0].stageId===r.stageId)throw stale();
 const first=await readCountryFirstOfficialProtocolPublication(tx,prior[0].stageId);
 if(!first||first.operationId!==r.priorOperationId||first.receiptDigest!==r.priorReceiptDigest||first.countryCode!==r.countryCode||first.seriesCode!==r.seriesCode)throw stale();
 return r;
}
export function readSecondProtocolPublication(tx:Tx,stageId:string,operationId:string|null=null,requireSchema=false){if(!id(stageId)||operationId!==null&&!uuid(operationId))throw stale();return readSecond(tx,stageId,operationId,requireSchema);}

export function validRepeatProtocolReceiptFields(r:SecondReceipt|null):r is SecondReceipt{
 if(!r||![r.operationId,r.priorOperationId,r.closeOperationId,r.calendarPublicationOperationId,r.grantOperationId].every(uuid)||r.operationId===r.priorOperationId||![r.stageId,r.seasonId,r.actorId].every(id)||typeof r.countryCode!=='string'||!/^[A-Z]{2}$/.test(r.countryCode)||r.countryCode==='RU'||typeof r.seriesCode!=='string'||!/^[A-Z][A-Z0-9_-]{1,31}$/.test(r.seriesCode)||['RU','INT'].includes(r.seriesCode)||!isCanonicalStageInstant(r.previousRevision)||!isCanonicalStageInstant(r.revision)||r.revision<=r.previousRevision||![r.priorReceiptDigest,r.grantReceiptDigest,r.legalEvidenceDigest,r.policyDigest,r.planDigest,r.receiptDigest].every(digest)||typeof r.releaseSha!=='string'||!/^[a-f0-9]{40}$/.test(r.releaseSha)||!Array.isArray(r.results)||r.results.length<1||r.results.length>100||!Array.isArray(r.transitions)||r.transitions.length<1||r.transitions.length>100)return false;
 const keys=['resultId','registrationClassId','measurementOperationId','receiptDigest','admissionReceiptDigest','place','recordId'],tkeys=['classId','kind','oldRecordId','oldResultId','newRecordId','newResultId'];
 if(r.results.some(x=>!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k))||!id(x.resultId)||!id(x.registrationClassId)||!uuid(x.measurementOperationId)||!digest(x.receiptDigest)||!digest(x.admissionReceiptDigest)||!Number.isSafeInteger(x.place)||x.place<1||x.place>100||x.recordId!==null&&(!id(x.recordId)||x.place!==1)))return false;
 if(r.transitions.some(x=>!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==tkeys.length||tkeys.some(k=>!Object.hasOwn(x,k))||!id(x.classId)||!['CREATE','RETAIN','SUPERSEDE'].includes(x.kind)||x.kind==='CREATE'&&(x.oldRecordId!==null||x.oldResultId!==null)||x.kind!=='CREATE'&&(!id(x.oldRecordId)||!id(x.oldResultId))||x.kind==='RETAIN'&&(x.newRecordId!==null||x.newResultId!==null)||x.kind!=='RETAIN'&&(!id(x.newRecordId)||!id(x.newResultId)||!r.results.some(y=>y.resultId===x.newResultId&&y.recordId===x.newRecordId&&y.place===1))))return false;
 const uniquePresent=(xs:(string|null)[])=>{const present=xs.filter(x=>x!==null);return new Set(present).size===present.length;};
 if(!uniquePresent(r.results.map(x=>x.recordId))||!uniquePresent(r.transitions.map(x=>x.oldResultId))||!uniquePresent(r.transitions.map(x=>x.oldRecordId))||!uniquePresent(r.transitions.map(x=>x.newResultId))||!uniquePresent(r.transitions.map(x=>x.newRecordId))||r.transitions.some(t=>t.oldResultId!==null&&r.results.some(x=>x.resultId===t.oldResultId)||t.oldRecordId!==null&&r.results.some(x=>x.recordId===t.oldRecordId)))return false;
 return new Set(r.results.map(x=>x.resultId)).size===r.results.length&&new Set(r.results.map(x=>x.registrationClassId)).size===r.results.length&&new Set(r.results.map(x=>x.measurementOperationId)).size===r.results.length&&new Set(r.transitions.map(x=>x.classId)).size===r.transitions.length&&r.results.filter(x=>x.recordId!==null).length===r.transitions.filter(x=>x.kind!=='RETAIN').length;
}
export function validSecondProtocolReceipt(r:SecondReceipt|null):r is SecondReceipt{return validRepeatProtocolReceiptFields(r)&&secondProtocolReceiptHash(r)===r.receiptDigest;}

