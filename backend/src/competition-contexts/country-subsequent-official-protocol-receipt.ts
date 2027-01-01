import {createHash} from 'node:crypto';
import {validRepeatProtocolReceiptFields,type SecondReceipt} from './country-second-official-protocol-receipt';

/** Separate immutable domain for third through bounded next regular protocols.
 * It never changes or re-hashes the first or second receipt domains. */
export const MAX_NATIONAL_PROTOCOLS=32;
export const MAX_PROTOCOL_ENTRIES=100;
export const MAX_NATIONAL_CHAIN_ENTRIES=1000;
export type SubsequentProtocolReceipt=SecondReceipt&{ordinal:number;priorHistoryDigest:string};
export function subsequentProtocolReceiptHash(r:Omit<SubsequentProtocolReceipt,'receiptDigest'>){
 return createHash('sha256').update(JSON.stringify(['usd-country-subsequent-official-protocol-receipt',1,r.ordinal,r.operationId,r.stageId,r.seasonId,r.countryCode,r.seriesCode,r.priorOperationId,r.priorReceiptDigest,r.priorHistoryDigest,r.actorId,r.closeOperationId,r.calendarPublicationOperationId,r.previousRevision,r.revision,r.grantOperationId,r.grantReceiptDigest,r.legalEvidenceDigest,r.policyDigest,r.releaseSha,r.planDigest,r.results.map(x=>[x.resultId,x.registrationClassId,x.measurementOperationId,x.receiptDigest,x.admissionReceiptDigest,x.place,x.recordId]),r.transitions.map(x=>[x.classId,x.kind,x.oldRecordId,x.oldResultId,x.newRecordId,x.newResultId])])).digest('hex');
}
export function validSubsequentProtocolReceipt(r:SubsequentProtocolReceipt|null):r is SubsequentProtocolReceipt{
 return !!r&&Number.isSafeInteger(r.ordinal)&&r.ordinal>=3&&r.ordinal<=MAX_NATIONAL_PROTOCOLS&&typeof r.priorHistoryDigest==='string'&&/^[a-f0-9]{64}$/.test(r.priorHistoryDigest)&&validRepeatProtocolReceiptFields(r)&&subsequentProtocolReceiptHash(r)===r.receiptDigest;
}

import {ConflictException,ServiceUnavailableException} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client';
import {readSecondProtocolPublication} from './country-second-official-protocol-receipt';
type Tx=Prisma.TransactionClient;
const hold=()=>new ConflictException('Нарушена история последующего национального протокола');
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
export async function subsequentProtocolSchemaPresent(tx:Tx){
 const rows=await tx.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."CountrySubsequentOfficialProtocolPublication"') IS NOT NULL AS present`;
 if(rows.length!==1||typeof rows[0].present!=='boolean')throw hold();return rows[0].present;
}
const fields=Prisma.sql`ordinal,"operationId"::text,"stageId","seasonId","countryCode","seriesCode","priorOperationId"::text,"priorReceiptDigest","priorHistoryDigest","closeOperationId"::text,"calendarPublicationOperationId"::text,"actorId",to_char("previousRevision" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "previousRevision",to_char(revision AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS revision,"grantOperationId"::text,"grantReceiptDigest","legalEvidenceDigest","policyDigest","releaseSha","planDigest",results,transitions,"receiptDigest"`;
// These SQL identifiers are static source constants; all user-derived
// identifiers remain separately bound parameters.
async function oneByOperation(tx:Tx,operationId:string){
 const rows=await tx.$queryRaw<SubsequentProtocolReceipt[]>`SELECT ${fields} FROM "CountrySubsequentOfficialProtocolPublication" WHERE "operationId"=${operationId}::uuid LIMIT 2`;
 if(rows.length>1||rows[0]&&!validSubsequentProtocolReceipt(rows[0]))throw hold();return rows[0]??null;
}
export async function readSubsequentProtocolPublication(tx:Tx,stageId:string,operationId:string|null=null,requireSchema=false){
 if(!id(stageId)||operationId!==null&&!uuid(operationId))throw hold();
 if(!await subsequentProtocolSchemaPresent(tx)){if(requireSchema)throw new ServiceUnavailableException('Последующий журнал протоколов недоступен');return null;}
 const rows=await tx.$queryRaw<SubsequentProtocolReceipt[]>`SELECT ${fields} FROM "CountrySubsequentOfficialProtocolPublication" WHERE "stageId"=${stageId} OR "operationId"=${operationId}::uuid LIMIT 2`;
 if(rows.length>1)throw hold();const receipt=rows[0];if(!receipt)return null;
 if(!validSubsequentProtocolReceipt(receipt)||receipt.stageId!==stageId&&receipt.operationId!==operationId)throw hold();
 let current=receipt;
 // Bounded immutable predecessor walk only. Terminal stage identity does not
 // depend on mutable current Record flags or an old graph being still current.
 while(current.ordinal>3){
  const prior=await oneByOperation(tx,current.priorOperationId);
  if(!prior||prior.ordinal!==current.ordinal-1||prior.stageId===current.stageId||prior.countryCode!==receipt.countryCode||prior.seriesCode!==receipt.seriesCode||prior.receiptDigest!==current.priorReceiptDigest||prior.revision>=current.revision)throw hold();current=prior;
 }
 const secondRows=await tx.$queryRaw<{stageId:string}[]>`SELECT "stageId" FROM "CountrySecondOfficialProtocolPublication" WHERE "operationId"=${current.priorOperationId}::uuid LIMIT 2`;
 if(secondRows.length!==1||secondRows[0].stageId===current.stageId)throw hold();
 const second=await readSecondProtocolPublication(tx,secondRows[0].stageId,current.priorOperationId,true);
 if(!second||second.operationId!==current.priorOperationId||second.receiptDigest!==current.priorReceiptDigest||second.countryCode!==receipt.countryCode||second.seriesCode!==receipt.seriesCode||second.revision>=current.revision)throw hold();
 return receipt;
}
