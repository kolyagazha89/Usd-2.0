import test from 'node:test';
import assert from 'node:assert/strict';
import {quoteSelection,parseOnSiteQuote,feeSubmission,parseInspectionSummary,buildInspectionOperation,inspectionConfirmationKey,receiptMatchesOperation} from '../src/admin/inspection-entry-fee-model.ts';
const input={stageId:'s',carId:'car',participantId:'p',classIds:['b','a']};
const quote={version:1,digest:'a'.repeat(64),stageId:'s',seasonId:'season',carId:'car',seriesCode:'RU',hostCountryCode:'RU',currency:{code:'RUB',exponent:2},classIds:['a','b'],lines:[{kind:'BASE',quantity:1,unitMinor:'200000',totalMinor:'200000'},{kind:'ADDITIONAL_CLASS',quantity:1,unitMinor:'100000',totalMinor:'100000'}],totalMinor:'300000',status:'PAYMENT_REQUIRED'};
test('quote is bound to participant/car/stage/classes, no old confirmation for changed input',()=>{
 const key=quoteSelection(input);assert.equal(key,quoteSelection({...input,classIds:['a','b']}));
 assert.notEqual(key,quoteSelection({...input,participantId:'other'}));assert.equal(quoteSelection({...input,classIds:['a','a']}),null);
 const result=parseOnSiteQuote({status:'QUOTED',quote},input);assert.equal(result?.status,'QUOTED');
 assert.equal(feeSubmission(result,false),null);assert.deepEqual(feeSubmission(result,true),{feeQuoteDigest:quote.digest});
 assert.deepEqual(feeSubmission(parseOnSiteQuote({status:'DISABLED'},input),false),{});
 for(const q of [{...quote,classIds:['a']},{...quote,carId:'x'},{...quote,totalMinor:'300001'},{...quote,currency:{code:'RUB',exponent:5}},{...quote,digest:''},{...quote,lines:[{...quote.lines[0],totalMinor:'1'}]}])assert.equal(parseOnSiteQuote({status:'QUOTED',quote:q},input),null);
 assert.equal(parseOnSiteQuote([],input),null);
});
const fee={status:'UNPAID',cycleId:'cy',assessmentId:'ass',revision:2,cycleStatus:'ACTIVE',currencyCode:'RUB',currencyExponent:2,assessedMinor:'300000',collectedMinor:'0',dueMinor:'300000',creditMinor:'0'};
const draft={confirmed:true,evidenceRef:'receipt-42',tender:'CASH',occurredAt:'2026-12-30T12:00:00.000Z'};
test('collect exact due only; confirm actual tender/time/evidence; no inspection change',()=>{
 const summary=parseInspectionSummary(fee);assert.ok(summary);
 const body=buildInspectionOperation(summary,'op','collect',draft);
 assert.deepEqual(body,{operationId:'op',cycleId:'cy',assessmentId:'ass',revision:2,currencyCode:'RUB',currencyExponent:2,amountMinor:'300000',evidenceRef:'receipt-42',confirmed:true,tender:'CASH',occurredAt:'2026-12-30T12:00:00.000Z'});
 assert.equal(buildInspectionOperation(summary,'op','collect',{...draft,confirmed:false}),null);
 assert.equal(buildInspectionOperation(summary,'op','collect',{...draft,evidenceRef:'1234 9999'}),null);
 assert.equal(buildInspectionOperation(summary,'op','collect',{...draft,occurredAt:'2026-12-30'}),null);
 assert.equal(buildInspectionOperation({...summary,cycleStatus:'CLOSED'},'op','collect',draft),null);
 assert.equal(parseInspectionSummary({...fee,dueMinor:'300001'}),null);
 assert.deepEqual(parseInspectionSummary({status:'UNKNOWN'}),{status:'UNKNOWN'});
 assert.equal(buildInspectionOperation({status:'UNKNOWN'},'op','collect',draft),null);
});
test('correction vs refund require original, reason and bounded explicit adjustment',()=>{
 const summary=parseInspectionSummary({...fee,status:'PAID',collectedMinor:'300000',dueMinor:'0',cycleStatus:'CLOSED'});
 const collection={id:'rec-1',kind:'COLLECTION',cycleId:'cy',remainingAdjustableMinor:'100000',currencyCode:'RUB',currencyExponent:2};
 const input={...draft,amount:'500,00',originalCollection:collection,reason:'Duplicate cash entry'};
 assert.deepEqual(buildInspectionOperation(summary,'op','correction-reversal',input),{operationId:'op',cycleId:'cy',assessmentId:'ass',revision:2,currencyCode:'RUB',currencyExponent:2,amountMinor:'50000',evidenceRef:'receipt-42',confirmed:true,originalCollectionId:'rec-1',reason:'Duplicate cash entry'});
 const refund=buildInspectionOperation(summary,'op','refund',input);assert.equal(refund?.tender,'CASH');assert.equal(refund?.occurredAt,draft.occurredAt);
 assert.equal(buildInspectionOperation(summary,'op','refund',{...input,amount:'1000,01'}),null);
 assert.equal(buildInspectionOperation(summary,'op','refund',{...input,originalCollection:{...collection,cycleId:'other'}}),null);
});

test('confirmation is invalidated on refreshed amount, assessment, cycle, input, and source receipt changes',()=>{
 const summary=parseInspectionSummary(fee);
 const key=inspectionConfirmationKey(summary,'collect',draft,'read1');
 assert.ok(key);
 assert.equal(inspectionConfirmationKey(summary,'collect',{...draft,confirmed:false},'read1'),key);
 assert.notEqual(inspectionConfirmationKey(summary,'collect',draft,'read2'),key);
 assert.notEqual(inspectionConfirmationKey({...summary,dueMinor:'400000',assessedMinor:'400000',revision:3,assessmentId:'new'},'collect',draft,'read1'),key);
 assert.notEqual(inspectionConfirmationKey({...summary,cycleId:'cy-new'},'collect',draft,'read1'),key);
 assert.notEqual(inspectionConfirmationKey(summary,'collect',{...draft,tender:'CARD'},'read1'),key);
 const paid=parseInspectionSummary({...fee,status:'PAID',collectedMinor:'300000',dueMinor:'0'});
 const originalCollection={id:'rec-1',kind:'COLLECTION',cycleId:'cy',remainingAdjustableMinor:'100000',currencyCode:'RUB',currencyExponent:2};
 const adjust={...draft,amount:'500',reason:'Correction',originalCollection};
 const adjustKey=inspectionConfirmationKey(paid,'refund',adjust,'read1');
 assert.ok(adjustKey);
 assert.notEqual(inspectionConfirmationKey(paid,'refund',{...adjust,originalCollection:{...originalCollection,remainingAdjustableMinor:'80000'}},'read1'),adjustKey);
});

test('read-back only confirms exact frozen receipt rather than matching operation UUID alone',()=>{
 const summary=parseInspectionSummary(fee),body=buildInspectionOperation(summary,'op','collect',draft);
 const receipt={...body,id:'receipt',kind:'COLLECTION',assessmentRevision:body.revision};
 assert.equal(receiptMatchesOperation(receipt,'collect',body),true);
 assert.equal(receiptMatchesOperation({...receipt,amountMinor:'300001'},'collect',body),false);
 assert.equal(receiptMatchesOperation({...receipt,evidenceRef:'receipt-43'},'collect',body),false);
 assert.equal(receiptMatchesOperation({...receipt,assessmentId:'old'},'collect',body),false);
});

test('offline journal collection block and quote conflicts receive actionable messages',async()=>{
 const {inspectionConflictMessage,collectionBlockMessage,onsiteQuoteConflictMessage}=await import('../src/admin/inspection-entry-fee-model.ts');
 const reconciliation='Есть незавершённый офлайн-журнал. Завершите сверку до фиксации оплаты.';
 assert.equal(collectionBlockMessage('FEE_VENUE_RECONCILIATION_REQUIRED'),reconciliation);
 assert.equal(inspectionConflictMessage({status:409,responseBody:{code:'FEE_VENUE_RECONCILIATION_REQUIRED'}}),reconciliation);
 assert.equal(inspectionConflictMessage({status:409,responseBody:{message:'VENUE_V1_FEE_STAGE'}}),reconciliation);
 assert.equal(inspectionConflictMessage({status:409,message:'ENTRY_FEE_EVIDENCE_ALREADY_RECORDED'}).includes('не создавайте новый номер'),true);
 assert.equal(onsiteQuoteConflictMessage({status:409,responseBody:{code:'FEE_QUOTE_REQUIRED'}}).includes('подтвердите'),true);
 assert.equal(onsiteQuoteConflictMessage({status:409,message:'FEE_TARIFF_UNAVAILABLE'}).toLowerCase().includes('тариф'),true);
 assert.match(onsiteQuoteConflictMessage({status:409,responseBody:{code:'FEE_VENUE_RECONCILIATION_REQUIRED'}}),/офлайн/i);
 assert.equal(onsiteQuoteConflictMessage({status:409,responseBody:{code:'OTHER'}}),'');
});

test('unknown nonempty server collection blocker is also fail closed',async()=>{
 const {collectionBlockMessage}=await import('../src/admin/inspection-entry-fee-model.ts');
 assert.ok(collectionBlockMessage('FUTURE_BLOCKER'));
 assert.equal(collectionBlockMessage(undefined),'');
 assert.equal(collectionBlockMessage(null),'');
});
