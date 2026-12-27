import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodePendingWriteoff,lookupWriteoff,matchesWriteoff,writeoffDraft,writeoffRejection} from '../src/market/market-writeoff-model.ts';
const key='12345678-4321-4123-a123-123456789012';
const sku={id:'sku-1',code:'USD-001',title:'Футболка',variant:'Чёрный · M',available:3};
const valid=writeoffDraft('warehouse','  Повреждение  ',[{sku,quantity:'2'}],key);
const receipt={id:'doc-1',warehouseId:'warehouse',warehouseName:'Склад',actorLabel:'Оператор',reason:'Повреждение',createdAt:'2026-12-25T18:00:00.000Z',totalUnits:2,
 lines:[{skuId:sku.id,movementId:'move-1',skuCode:sku.code,title:sku.title,variant:sku.variant,quantity:2,onHandAfter:3,reservedAfter:1}]};
test('new draft accepts only unique whole quantities from selected free stock and a reason',()=>{
 assert.deepEqual(valid,{requestKey:key,warehouseId:'warehouse',reason:'Повреждение',lines:[{skuId:sku.id,quantity:2}]});
 for(const quantity of ['0','4','1.5','2e0','+2','02',''])assert.equal(writeoffDraft('warehouse','Причина',[{sku,quantity}],key),null);
 assert.equal(writeoffDraft('warehouse','  ',[{sku,quantity:'1'}],key),null);
 assert.equal(writeoffDraft('warehouse','Первая\nВторая',[{sku,quantity:'1'}],key),null);
 assert.equal(writeoffDraft('warehouse','Причина',[{sku,quantity:'1'},{sku,quantity:'1'}],key),null);
});
test('restores only a validated exact pending payload, never malformed storage',()=>{
 assert.deepEqual(decodePendingWriteoff(JSON.stringify(valid)),valid);
 assert.equal(decodePendingWriteoff(null),null);
 assert.equal(decodePendingWriteoff('{broken'),'invalid');
 assert.equal(decodePendingWriteoff(JSON.stringify({...valid,requestKey:'bogus'})),'invalid');
 assert.equal(decodePendingWriteoff(JSON.stringify({...valid,lines:[...valid.lines,...valid.lines]})),'invalid');
});
test('requires exact receipt and key; an absent read is not a successful write',()=>{
 assert.equal(matchesWriteoff(valid,receipt),true);
 assert.deepEqual(lookupWriteoff(valid,{requestKey:key,document:receipt}),{state:'posted',document:receipt});
 assert.deepEqual(lookupWriteoff(valid,{requestKey:key,document:null}),{state:'absent'});
 assert.deepEqual(lookupWriteoff(valid,{requestKey:'other',document:null}),{state:'unknown'});
 assert.equal(matchesWriteoff(valid,{...receipt,warehouseId:'other'}),false);
 assert.equal(matchesWriteoff(valid,{...receipt,lines:[{...receipt.lines[0],quantity:3}]}),false);
 assert.equal(matchesWriteoff(valid,{...receipt,lines:[{...receipt.lines[0],reservedAfter:4}]}),false);
});
test('an unrelated 409 does not authorize editing an uncertain submission',()=>{
 const rejection={status:409,responseBody:{code:'MARKET_WRITEOFF_STOCK_UNAVAILABLE',requestKey:key,skuId:sku.id,message:'Недостаточно товара.'}};
 assert.equal(writeoffRejection(valid,rejection),rejection.responseBody.message);
 assert.equal(writeoffRejection(valid,{status:409}),null);
 assert.equal(writeoffRejection(valid,{status:404,responseBody:{code:'MARKET_WRITEOFF_REFERENCE_UNAVAILABLE',requestKey:key,message:'Склад закрыт.'}}),'Склад закрыт.');
 assert.equal(writeoffRejection(valid,{status:404,responseBody:{message:'Склад закрыт.'}}),null);
 assert.equal(writeoffRejection(valid,{...rejection,responseBody:{...rejection.responseBody,requestKey:'other'}}),null);
});
