import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCommercialSearch,commercialSearchFilter,commercialFilterCount,commercialStatusTone} from '../src/market/market-commercial-operator-ui-model.ts';

test('number and full USD ID use distinct exact validated filters, never echo a private code in errors',()=>{
 assert.deepEqual(parseCommercialSearch('order','# C702B471'),{orderRef:'c702b471'});
 assert.deepEqual(parseCommercialSearch('order','c702b471-3323-4635-be91-fb31a6e2aff2'),{orderRef:'c702b471-3323-4635-be91-fb31a6e2aff2'});
 const token='B'.repeat(48);assert.deepEqual(parseCommercialSearch('usd',token),{usdId:token.toLowerCase()});
 assert.throws(()=>parseCommercialSearch('usd','bad-private-value'),error=>!String(error).includes('bad-private-value'));
 assert.throws(()=>parseCommercialSearch('order','%'));assert.throws(()=>parseCommercialSearch('order','bad'));assert.throws(()=>parseCommercialSearch('usd','a'.repeat(47)));
 assert.deepEqual(parseCommercialSearch('order',''),{});
});
test('fresh search resets both old identifiers and old page, other filters and queue persist',()=>{
 const previous={orderRef:'c702b471',usdId:'a'.repeat(48),cursor:'old',warehouseId:'wh',queue:'RECONCILIATION',state:'HELD'};
 assert.deepEqual(commercialSearchFilter(previous,{orderRef:'beef'}),{warehouseId:'wh',queue:'RECONCILIATION',state:'HELD',orderRef:'beef'});
 assert.deepEqual(commercialSearchFilter(previous,{}),{warehouseId:'wh',queue:'RECONCILIATION',state:'HELD'});
 assert.equal(commercialFilterCount(previous),2);
});
test('visual status is never green for a paid order with conflict or unconfirmed fiscal proof',()=>{
 assert.equal(commercialStatusTone('VERIFIED_PAID',true),'warning');
 assert.equal(commercialStatusTone('AWAITING_CONFIRMATION',false),'warning');
 assert.equal(commercialStatusTone('NOT_CONNECTED',false),'muted');
 assert.equal(commercialStatusTone('VERIFIED_PAID',false),'confirmed');
 assert.equal(commercialStatusTone('UNKNOWN',false),'warning');
});
