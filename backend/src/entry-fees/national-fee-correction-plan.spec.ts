import {nationalFeeSnapshotDigest,planNationalFeeCorrection,type NationalFeeSnapshot,type NationalFeeRequest} from './national-fee-correction-plan';

const scope={registrationId:'reg',stageId:'stage',seasonId:'season',countryCode:'KZ',seriesCode:'KZ'};
const currency={currencyCode:'KZT',currencyExponent:2};
const hash='a'.repeat(64),admission='b'.repeat(64);
const op=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const row=(n:number,kind:'COLLECTION'|'CORRECTION_REVERSAL'|'REFUND',amountMinor:string,tender:'CASH'|'BANK_TRANSFER'|null,originalCollectionId:string|null)=>({
  id:'receipt'+n,operationId:op(n),requestDigest:hash,cycleId:'cycle',assessmentId:'assessment',assessmentRevision:1,kind,amountMinor,tender,
  occurredAt:tender?'2026-12-31T12:00:00.000Z':null,originalCollectionId,originalKind:originalCollectionId?'COLLECTION' as const:null,evidenceRef:'ref'+n,
});
const snapshot=():NationalFeeSnapshot=>({
 stage:{...scope,...currency,hostCountryCode:'KZ',seriesKind:'NATIONAL',status:'PUBLISHED',isDeleted:false,resultsPublishedAt:null},
 registration:{...scope,status:'ACTIVE'},cycle:{...scope,...currency,id:'cycle',status:'ACTIVE',source:'ON_SITE'},
 assessment:{id:'assessment',cycleId:'cycle',revision:1,quoteDigest:hash,totalMinor:'10000'},
 witness:{...scope,safe:true,cycleId:'cycle',assessmentId:'assessment',quoteDigest:hash,receiptDigest:admission,source:'ON_SITE'},
 receipts:[row(1,'COLLECTION','8000','CASH',null),row(2,'COLLECTION','2000','BANK_TRANSFER',null),row(3,'CORRECTION_REVERSAL','1000',null,'receipt1'),row(4,'REFUND','2000','CASH','receipt1')],
 otherOperationIds:[],otherTenderEvidence:[],
});
const request=(s:NationalFeeSnapshot):NationalFeeRequest=>({...scope,...currency,cycleId:'cycle',assessmentId:'assessment',assessmentRevision:1,admissionReceiptDigest:admission,
 expectedSnapshotDigest:nationalFeeSnapshotDigest(s),operationId:op(100),kind:'REFUND',originalCollectionId:'receipt1',amountMinor:'5000',tender:'CASH'});
const result=(s:NationalFeeSnapshot,patch:Partial<NationalFeeRequest>={})=>planNationalFeeCorrection(s,{...request(s),...patch} as NationalFeeRequest);
describe('unmounted national fee plan',()=>{
 it('uses recorded amounts per original, not assessed total; always HOLD',()=>{
   const got=result(snapshot());
   expect(got).toMatchObject({status:'HOLD',reason:'VERSIONED_OPERATION_RECEIPT_REQUIRED',moneyMovementAuthorized:false,mutationAuthorized:false,originalTender:'CASH',maxAdjustableMinor:'5000',requestedMinor:'5000',
    balance:{collectedMinor:'7000',dueMinor:'3000'},balanceIfRecorded:{collectedMinor:'2000',dueMinor:'8000'}});
 });
 it('separates tender and accounting correction',()=>{
   expect(result(snapshot(),{kind:'REFUND',originalCollectionId:'receipt2',tender:'BANK_TRANSFER',amountMinor:'2000'})).toMatchObject({status:'HOLD',originalTender:'BANK_TRANSFER',maxAdjustableMinor:'2000'});
   expect(result(snapshot(),{kind:'CORRECTION_REVERSAL',amountMinor:'2000'})).toMatchObject({status:'HOLD',kind:'CORRECTION_REVERSAL',originalTender:'CASH'});
   expect(result(snapshot(),{kind:'REFUND',tender:'BANK_TRANSFER'})).toMatchObject({status:'DENIED',reason:'TENDER_MISMATCH'});
 });
 it.each(['5001','7000','10000'])('rejects per-collection overadjustment %s',amountMinor=>expect(result(snapshot(),{amountMinor})).toMatchObject({reason:'ADJUSTMENT_EXCEEDS_BALANCE'}));
 it.each(['0','-1','1.2','01','9007199254740992'])('rejects invalid amount %s',amountMinor=>expect(result(snapshot(),{amountMinor})).toMatchObject({status:'DENIED'}));
 it('blocks paid cancellation, holds zero-net cancellation for immutable witness versioning',()=>{
   const s=snapshot();expect(result(s,{kind:'CANCEL'})).toMatchObject({status:'HOLD',reason:'PAID_CANCELLATION_HOLD'});
   s.receipts=[];expect(result(s,{kind:'CANCEL'})).toMatchObject({status:'HOLD',reason:'VERSIONED_CANCELLATION_REQUIRED'});
 });
 it('fails closed outside active published calendar before results',()=>{
   for (const stage of [{status:'COMPLETED' as const},{status:'CANCELLED' as const},{isDeleted:true},{resultsPublishedAt:'2026-12-31T12:00:00.000Z'}]){
     const s=snapshot();Object.assign(s.stage,stage);expect(result(s)).toMatchObject({status:'HOLD',reason:'TERMINAL_HISTORY_HOLD'});
   }
   const s=snapshot();s.registration.status='CANCELLED';expect(result(s)).toMatchObject({status:'HOLD',reason:'TERMINAL_HISTORY_HOLD'});
 });
 it('rejects cross-stage, country, series, currency/exponent, legacy RU and international scope',()=>{
   for(const patch of [{stageId:'other'},{countryCode:'RU'},{seriesCode:'INT'},{currencyCode:'RUB'},{currencyExponent:0}]){
     expect(result(snapshot(),patch)).toMatchObject({status:'DENIED'});
   }
   const s=snapshot();s.stage.countryCode='RU';expect(result(s)).toMatchObject({reason:'SCOPE_MISMATCH'});
   const x=snapshot();x.stage.hostCountryCode='BY';expect(result(x)).toMatchObject({reason:'SCOPE_MISMATCH'});
   const y=snapshot();y.stage.currencyExponent=3;y.cycle.currencyExponent=3;expect(result(y,{currencyExponent:3})).toMatchObject({reason:'CURRENCY_MISMATCH'});
 });
 it('rejects changed witness and assessment, including revision 2',()=>{
   const s=snapshot();s.witness.safe=false;expect(result(s)).toMatchObject({reason:'ADMISSION_EVIDENCE_REQUIRED'});
   s.witness.safe=true;s.assessment.revision=2;expect(result(s)).toMatchObject({reason:'ADMISSION_EVIDENCE_REQUIRED'});
   expect(result(snapshot(),{admissionReceiptDigest:hash})).toMatchObject({reason:'STALE_ASSESSMENT'});
 });
 it('detects changed snapshot and permits row-order-independent digest',()=>{
   const s=snapshot(),q=request(s);s.receipts=[...s.receipts].reverse();expect(nationalFeeSnapshotDigest(s)).toBe(q.expectedSnapshotDigest);
   s.receipts=[...s.receipts,row(5,'REFUND','1','CASH','receipt1')];
   expect(planNationalFeeCorrection(s,q)).toMatchObject({reason:'STALE_SNAPSHOT'});
 });
 it('rejects duplicate operation in current or historical registration cycles',()=>{
   expect(result(snapshot(),{operationId:op(1)})).toMatchObject({reason:'DUPLICATE_OPERATION'});
   const s=snapshot();s.otherOperationIds=[op(100)];expect(result(s)).toMatchObject({reason:'DUPLICATE_OPERATION'});
 });
 it('rejects malformed or mixed receipt ledger',()=>{
   const s=snapshot();s.receipts=[...s.receipts,row(5,'REFUND','5001','CASH','receipt1')];expect(result(s)).toMatchObject({reason:'LEDGER_INCONSISTENT'});
   for(const bad of [{cycleId:'other'},{assessmentId:'other'},{kind:'REFUND' as const,originalCollectionId:'unknown',originalKind:'COLLECTION' as const},
      {kind:'REFUND' as const,originalCollectionId:'receipt1',originalKind:'COLLECTION' as const,tender:'BANK_TRANSFER' as const}]){
     const x=snapshot();x.receipts=[...x.receipts,{...row(5,'COLLECTION','1','CASH',null),...bad}];expect(result(x)).toMatchObject({reason:'LEDGER_INCONSISTENT'});
   }
 });
 it('rejects duplicated normalized tender evidence across cycles',()=>{
   const s=snapshot();s.otherTenderEvidence=[{kind:'COLLECTION',tender:'CASH',evidenceRef:'ＲＥＦ１'}];
   expect(result(s)).toMatchObject({reason:'LEDGER_INCONSISTENT'});
 });
 it('does not use an adjustment receipt as original collection',()=>{
   expect(result(snapshot(),{originalCollectionId:'receipt3'})).toMatchObject({reason:'ORIGINAL_COLLECTION_NOT_FOUND'});
 });
});
