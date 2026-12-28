import test from 'node:test';
import assert from 'node:assert/strict';
import {providerAvailability,providerAttempt,providerConfirmationUrl,providerCaption} from '../src/market/market-provider-test-model.ts';
const sample={test:true,orderId:'demo-1',version:2,state:'PENDING',fiscalState:'UNVERIFIED',confirmationUrl:'https://yookassa.ru/checkout/example'};
test('provider capability must be an explicit, mutually exclusive boolean contract',()=>{
 assert.deepEqual(providerAvailability({available:true,existing:false}),{available:true,existing:false});
 for(const a of [{},{available:true},{available:'true',existing:false},{available:true,existing:true},null])assert.equal(providerAvailability(a),null);
});
test('provider payment belongs to the exact order, version and sandbox',()=>{
 assert.deepEqual(providerAttempt(sample,'demo-1',2),sample);
 for(const a of [{...sample,test:false},{...sample,orderId:'another'},{...sample,version:0},{...sample,version:3},{...sample,state:'PAID'},{...sample,fiscalState:'FISCALIZED'},{},null])assert.equal(providerAttempt(a,'demo-1',2),null);
});
test('only an explicitly returned trusted HTTPS pending checkout link is usable',()=>{
 for(const u of ['http://yookassa.ru/checkout/a','https://yookassa.ru.evil.com/checkout/a','https://user@yoomoney.ru/checkout/a','https://yookassa.ru:444/checkout/a','https://yookassa.ru/account','javascript:alert(1)'])assert.equal(providerConfirmationUrl(u),null);
 assert.equal(providerAttempt({...sample,confirmationUrl:'https://evil.invalid'},'demo-1').confirmationUrl,undefined);
 for(const state of ['SUBMITTED','SUCCEEDED','CANCELED','REVIEW','LATE_SUCCESS'])assert.equal(providerAttempt({...sample,state},'demo-1').confirmationUrl,undefined);
 assert.match(providerCaption(providerAttempt({...sample,state:'SUCCEEDED'},'demo-1')),/остатки не изменены/);
});
import {checkoutChoices,checkoutPlan} from '../src/market/market-provider-test-model.ts';
const quote={method:'PICKUP',destination:null,locationLabel:'Склад',goodsMinor:1800,feeMinor:0,totalMinor:1800,currency:'RUB'};
const choices={enabled:true,options:[quote],plan:{...quote,id:'plan',version:1},state:'HELD',providerTest:true};
test('malformed checkout payloads must not crash or downgrade to synthetic payment',()=>{
 assert.equal(checkoutChoices(choices).providerTest,true);
 assert.equal(checkoutChoices({...choices,providerTest:'true'}),null);
 for(const a of [{...choices,options:[null]},{...choices,options:[{}]},{...choices,plan:{}},{...choices,options:[{...quote,totalMinor:1}]},{...choices,options:[{...quote,method:'EVENT'}]}])assert.equal(checkoutChoices(a),null);
 assert.equal(checkoutChoices({...choices,providerTest:undefined}),null);
 const {providerTest,...legacy}=choices;assert.ok(checkoutChoices(legacy));assert.equal(checkoutChoices(legacy,true),null);assert.equal(checkoutChoices({...choices,providerTest:false},true),null);
 assert.equal(checkoutPlan({id:'plan',version:1}),null);
});

import {confirmedProviderFulfillment} from '../src/market/market-provider-test-model.ts';
test('explicit fulfillment action requires registered fiscal evidence and exact owner order result',()=>{
 const paid={...sample,state:'SUCCEEDED',fiscalState:'REGISTERED',fulfillmentAvailable:true};
 assert.equal(providerAttempt(paid,'demo-1').fulfillmentAvailable,true);
 assert.equal(providerAttempt({...paid,fiscalState:'AWAITING'},'demo-1').fulfillmentAvailable,undefined);
 assert.equal(providerAttempt({...paid,state:'PENDING'},'demo-1').fulfillmentAvailable,undefined);
 const receipt={test:true,orderId:'demo-1',eventId:'event',state:'TEST_PAID',replay:false};
 assert.equal(confirmedProviderFulfillment(receipt,'demo-1'),true);
 for(const bad of [{...receipt,test:false},{...receipt,orderId:'other'},{...receipt,state:'HELD'},{...receipt,eventId:''},{...receipt,replay:undefined}])assert.equal(confirmedProviderFulfillment(bad,'demo-1'),false);
});
