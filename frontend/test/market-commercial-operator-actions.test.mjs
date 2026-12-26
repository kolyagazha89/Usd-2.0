import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readCommercialActionState,selectCommercialReturnLines,custodyReadbackPath,isRecordedCustody,isCustodyAttempt,marketCommercialAdminAvailable} from '../src/market/market-commercial-operator-actions-model.ts';
import {readCommercialPickupQr,makeCommercialPickupQr,readMarketPickupProof} from '../src/market/market-pickup-proof-model.ts';
import {venueEntryCode} from '../src/admin/venue-entry-code.ts';
const orderRef='a3f9f11d-3323-4635-be91-fb31a6e2aff2',requestKey='a3f9f12d-3323-4635-be91-fb31a6e2aff2';
const actions={paymentReconcile:false,prepaymentRefresh:false,assemble:false,handover:false,settlementDispatch:false,settlementReconcile:false,cancelBeforeIssue:false,returnIntake:true,handoverId:null,orderLines:[{lineId:'a',skuCode:'SKU-A',quantity:2,returnableQuantity:1}],refunds:[{id:'ref',sequence:1,dispatch:false,reconcile:false,dispositionLineIds:['a']}]};
test('operator availability comes from the explicit commercial read boundary, never the legacy sandbox',()=>{
 assert.equal(marketCommercialAdminAvailable(true,false,{available:true}),true);
 assert.equal(marketCommercialAdminAvailable(true,true,{available:true}),false);
 assert.equal(marketCommercialAdminAvailable(false,false,{available:true}),false);
 assert.equal(marketCommercialAdminAvailable(true,false,{available:1}),false);
});
test('validate server actions and return quantities instead of granting rights from read-side labels',()=>{
 assert.deepEqual(readCommercialActionState(actions),actions);
 assert.equal(readCommercialActionState({...actions,returnIntake:'yes'}),null);
 assert.equal(readCommercialActionState({...actions,orderLines:[...actions.orderLines,...actions.orderLines]}),null);
 assert.equal(readCommercialActionState({...actions,orderLines:[{...actions.orderLines[0],returnableQuantity:3}]}),null);
 assert.equal(selectCommercialReturnLines(actions.orderLines,{a:'2'}),null);
 assert.equal(selectCommercialReturnLines(actions.orderLines,{a:'1',unknown:'1'}),null);
 assert.equal(selectCommercialReturnLines(actions.orderLines,{a:'1.0'}),null);
 assert.deepEqual(selectCommercialReturnLines(actions.orderLines,{a:'1'}),[{lineId:'a',quantity:1}]);
});
test('readback binds exact family, order, original UUID and quarantine line; absence never proves no write',()=>{
 assert.equal(custodyReadbackPath({orderRef,requestKey,action:'RETURN_INTAKE'}),`/market/admin/commercial/orders/${orderRef}/requests/${requestKey}?action=RETURN_INTAKE`);
 assert.equal(custodyReadbackPath({orderRef,requestKey,action:'SCRAP',refundId:'r-1',lineId:'l-2'}),`/market/admin/commercial/orders/${orderRef}/requests/${requestKey}?action=SCRAP&refundId=r-1&lineId=l-2`);
 assert.equal(isRecordedCustody({result:'RECORDED'}),true);
 for(const body of [null,undefined,{result:'NOT_OBSERVED'},{result:true},{}])assert.equal(isRecordedCustody(body),false);
});
test('unified commercial live QR binds sport token but never falls through to the sandbox protocol',()=>{
 const origin='https://app.usd-russia.ru',token='a'.repeat(48),proof='a'.repeat(43),sports=origin+'/usd-id/'+token;
 const live=makeCommercialPickupQr(proof,sports);
 assert.equal(live,sports+'#market-live-pickup='+proof);
 assert.deepEqual(readCommercialPickupQr(live,origin),{proof,sportsToken:token});
 assert.deepEqual(readCommercialPickupQr(makeCommercialPickupQr(proof),origin),{proof});
 assert.deepEqual(venueEntryCode(live,origin),{sportsToken:token,commercialProof:proof});
 assert.deepEqual(venueEntryCode(makeCommercialPickupQr(proof),origin),{commercialProof:proof});
 assert.equal(readMarketPickupProof(live,origin),null);
 assert.equal(readCommercialPickupQr(sports+'#market-pickup='+proof,origin),null);
 assert.equal(readCommercialPickupQr(live.replace(origin,'https://evil.invalid'),origin),null);
 assert.equal(readCommercialPickupQr(sports+'?x=1#market-live-pickup='+proof,origin),null);
 assert.deepEqual(venueEntryCode(sports,origin),{sportsToken:token});
});

test('external refund diagnostic is explicitly advertised as a read-only action, never together with dispatch or disposition',()=>{
 const fixture={...actions,returnIntake:false,refunds:[{id:'ref',sequence:1,dispatch:false,reconcile:false,externalEvidence:true,dispositionLineIds:[]}]};
 assert.deepEqual(readCommercialActionState(fixture),fixture);
 for(const fields of [{dispatch:true},{reconcile:true},{dispositionLineIds:['a']},{externalEvidence:'true'}])
  assert.equal(readCommercialActionState({...fixture,refunds:[{...fixture.refunds[0],...fields}]}),null);
});

test('external ledger action requires a separate affirmative server flag and cannot overlap custody/dispatch',()=>{
 const external={id:'ref',sequence:1,dispatch:false,reconcile:false,externalEvidence:true,externalAdjudicationAvailable:true,dispositionLineIds:[]};
 assert.ok(readCommercialActionState({...actions,refunds:[external]}));
 for(const change of [{externalEvidence:false},{externalEvidence:undefined},{externalAdjudicationAvailable:'yes'},{dispatch:true},{reconcile:true},{dispositionLineIds:['a']}])
  assert.equal(readCommercialActionState({...actions,refunds:[{...external,...change}]}),null);
 assert.ok(readCommercialActionState({...actions,refunds:[{...external,externalAdjudicationAvailable:undefined}]}));
});
test('external adjudication journal only holds scoped identifiers, amount for readback, and the original UUIDv4',()=>{
 const attempt={orderRef,requestKey,action:'EXTERNAL_REFUND_ADJUDICATION',refundId:'refund-1',amountMinor:22500};
 assert.ok(isCustodyAttempt(attempt));
 assert.equal(custodyReadbackPath(attempt),`/market/admin/commercial/orders/${orderRef}/refunds/refund-1/external-evidence/submitted/${requestKey}`);
 for(const change of [{requestKey:'no'},{refundId:undefined},{lineId:'a'},{amountMinor:0},{amountMinor:'22500'},{providerReceiptId:'secret'}])
  assert.ok(!isCustodyAttempt({...attempt,...change}));
});
