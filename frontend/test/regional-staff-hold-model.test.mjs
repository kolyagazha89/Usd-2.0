import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHoldProjection,holdRequest,confirmsHoldReadback,confirmsHoldWrite,isHoldUnavailable} from '../src/admin/regional-staff-hold-model.ts';
const id='00112233-4455-4677-8899-aabbccddeeff',next='00112233-4455-4677-8899-aabbccddee01',digest='a'.repeat(64),policy='b'.repeat(64),observation='c'.repeat(64);
const guard={activationAuthorized:false,readAuthorized:false,writeAuthorized:false,sessionRevocationPerformed:false};
const scope={role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by',draftRevision:id,policyDigest:policy};
const assignment={role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by',revision:id};
const none={status:'NONE',preparationCandidate:scope,...guard};
const receipt={status:'PREPARED_HOLD',operationId:id,userId:'u1',generation:1,previousOperationId:null,previousReceiptDigest:null,...scope,receiptDigest:digest,createdAt:'2026-12-30T21:40:00.000Z',observedSessionCount:2,observedFamilyCount:1,sessionObservationDigest:observation,replayed:false,blocker:'EFFECTIVE_ACTIVATION_NOT_INSTALLED',preparationCandidate:null,...guard};
const parse=v=>parseHoldProjection(v,'u1');

test('strictly fail closed against any affirmative authority or wrong target/scope/receipt',()=>{
 assert.ok(parse(none));assert.ok(parse(receipt));assert.ok(parse({...receipt,status:'STALE_HOLD'}));
 for(const field of Object.keys(guard))assert.equal(parse({...receipt,[field]:true}),null);
 for(const mutation of [{status:'ACTIVE'},{userId:'other'},{countryCode:'RU'},{seriesCode:'INT'},{role:'PARTNER'},{stageId:undefined},{generation:0},{previousOperationId:id},{receiptDigest:'bad'},{policyDigest:'bad'},{createdAt:'tomorrow'},{observedFamilyCount:3},{observedSessionCount:-1},{replayed:'false'},{blocker:'READY'},{preparationCandidate:scope}]) assert.equal(parse({...receipt,...mutation}),null);
 assert.equal(parse({...none,preparationCandidate:{...scope,stageId:undefined}}),null);
});
test('prepare only after exact authoritative candidate + matching saved draft; initial CAS',()=>{
 const parsed=parse(none);
 const body=holdRequest(parsed,assignment,'PREPARED_HOLD',next);
 assert.deepEqual(body,{kind:'PREPARED_HOLD',operationId:next,expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,...scope});
 for(const mutation of [{countryCode:'KZ'},{stageId:null},{revision:next},{role:'PARTNER'}])assert.equal(holdRequest(parsed,{...assignment,...mutation},'PREPARED_HOLD',next),null);
 assert.equal(holdRequest(parsed,null,'PREPARED_HOLD',next),null);
 assert.equal(holdRequest(parse({...none,preparationCandidate:null}),assignment,'PREPARED_HOLD',next),null);
 assert.equal(holdRequest(parse(receipt),assignment,'PREPARED_HOLD',next),null);
});
test('cancel prepared/stale receipt freezes exact history even when draft absent or changed',()=>{
 const body={kind:'CANCELLED_HOLD',operationId:next,expectedGeneration:1,previousOperationId:id,previousReceiptDigest:digest,...scope};
 assert.deepEqual(holdRequest(parse(receipt),null,'CANCELLED_HOLD',next),body);
 assert.deepEqual(holdRequest(parse({...receipt,status:'STALE_HOLD'}),{...assignment,stageId:null,revision:next},'CANCELLED_HOLD',next),body);
 assert.equal(holdRequest(parse(none),assignment,'CANCELLED_HOLD',next),null);
});
test('cancelled durable receipt can begin another generation, no activation',()=>{
 const cancelled={...receipt,status:'CANCELLED_HOLD',operationId:next,generation:2,previousOperationId:id,previousReceiptDigest:digest,receiptDigest:'d'.repeat(64),preparationCandidate:scope};
 const parsed=parse(cancelled);
 assert.ok(parsed);
 assert.deepEqual(holdRequest(parsed,assignment,'PREPARED_HOLD','00112233-4455-4677-8899-aabbccddee02'),{kind:'PREPARED_HOLD',operationId:'00112233-4455-4677-8899-aabbccddee02',expectedGeneration:2,previousOperationId:next,previousReceiptDigest:'d'.repeat(64),...scope});
 assert.equal(holdRequest(parsed,assignment,'CANCELLED_HOLD',id),null);
});
test('write response is bound to exact new operation, increment and prior chain',()=>{
 const requested=holdRequest(parse(none),assignment,'PREPARED_HOLD',id);
 assert.equal(confirmsHoldWrite(parse(receipt),requested),true);assert.equal(confirmsHoldReadback(parse({...receipt,status:'STALE_HOLD'}),requested),true);assert.equal(confirmsHoldReadback(parse({...receipt,stageId:null}),requested),false);
 for(const item of [{...receipt,operationId:next},{...receipt,status:'STALE_HOLD'},{...receipt,stageId:null},{...receipt,replayed:true}])assert.equal(confirmsHoldWrite(parse(item),requested),false);
});
test('only known disabled and 404 hide; arbitrary server failure stays visible',()=>{
 assert.equal(isHoldUnavailable({status:503,responseBody:{code:'REGIONAL_STAFF_DURABLE_HOLD_DISABLED'}}),true);
 assert.equal(isHoldUnavailable({status:404}),true);
 assert.equal(isHoldUnavailable({status:503,responseBody:{code:'OTHER'}}),false);
 assert.equal(isHoldUnavailable({status:401}),false);
});
