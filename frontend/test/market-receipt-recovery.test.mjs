import test from 'node:test';
import assert from 'node:assert/strict';
import {validReceiptIntent, verifiedReceiptRejection, matchesReceipt, lookupOutcome, decodePendingReceipt} from '../src/market/market-receipt-recovery.ts';
const p={requestKey:'a0273317-5e98-4a7b-8c88-8bb934610817',batchCode:'inv-001',receivedOn:'2026-01-03',warehouseId:'wh',supplierId:'sup',lines:[{skuId:'blue',quantity:1,unitCostMinor:400},{skuId:'red',quantity:5,unitCostMinor:2}]};
const r={...p,id:'doc',batchCode:'INV-001',currency:'RUB',totalCostMinor:'410',lineCount:2,totalQuantity:6,lines:[...p.lines].reverse().map(x=>({...x,lotId:'lot-'+x.skuId}))};
test('reload restores only validated bounded receipt data',()=>{
 assert.deepEqual(decodePendingReceipt(JSON.stringify(p)),p);
 assert.equal(decodePendingReceipt(null),null);
 for(const value of ['not json','false','',JSON.stringify({...p,requestKey:'x'}),JSON.stringify({...p,lines:[p.lines[0],p.lines[0]]}),JSON.stringify({...p,lines:[{...p.lines[1],unitCostMinor:-1}]}),JSON.stringify({...p,lines:Array(31).fill(p.lines[0])})]) assert.equal(decodePendingReceipt(value),'invalid');
 assert.equal(validReceiptIntent({...p,receivedOn:'2026-02-31'}),false);
});
test('positive receipt requires exact identity, units and costs on every unique SKU, not only the totals',()=>{
 assert.equal(matchesReceipt(p,r),true);
 for(const patch of [{id:''},{batchCode:'INV-1'},{warehouseId:'other'},{supplierId:'other'},{receivedOn:'2026-01-04'},{currency:'USD'},{totalCostMinor:'411'},{lineCount:1},{totalQuantity:9},{lines:[r.lines[0],r.lines[0]]},{lines:r.lines.map((l,i)=>i?l:{...l,unitCostMinor:3})},{lines:r.lines.map(l=>({...l,lotId:'same'}))}])assert.equal(matchesReceipt(p,{...r,...patch}),false);
});
test('only explicit, key-bound absence permits retry; wrong receipt or unrecognised response remains uncertain',()=>{
 assert.equal(lookupOutcome(p,{requestKey:p.requestKey,document:null}),'absent');
 assert.equal(lookupOutcome(p,{requestKey:p.requestKey,document:r}),'posted');
 for(const v of [{},null,{requestKey:'different',document:null},{requestKey:p.requestKey},{requestKey:p.requestKey,document:{...r,totalQuantity:99}}])assert.equal(lookupOutcome(p,v),'unknown');
});

test('unmarked 404/409 and rejection for an unrelated operation are not a warehouse decision',()=>{
 const body={code:'MARKET_RECEIPT_REJECTED',requestKey:p.requestKey,message:'Склад отключён'};
 for(const status of [404,409]){assert.equal(verifiedReceiptRejection(p,{status,responseBody:body}),'Склад отключён');
  assert.equal(verifiedReceiptRejection(p,{status,responseBody:{message:'Not found'}}),null);
  assert.equal(verifiedReceiptRejection(p,{status,responseBody:{...body,requestKey:'other'}}),null);}
 assert.equal(verifiedReceiptRejection(p,{status:500,responseBody:body}),null);
});
