import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveMarketFulfillment,marketCartAdd,emptyCart} from '../src/market/market-model.ts';

const north={id:'north',name:'Тюмень',pickupNote:'Со двора'};
const south={id:'south',name:'Екатеринбург',pickupNote:''};
const event={stageId:'final',warehouseId:'south',name:'Финал',city:'Екатеринбург',date:'2026-12-30'};
const product={id:'shirt',title:'Футболка',description:'',category:'CLOTHING',variants:[]};
const sku={id:'s',variant:'S',priceMinor:90000,points:[{id:'north',available:3},{id:'south',available:0}]};
const ready={delivery:true,events:[event]};
test('самовывоз подбирается для выбранного варианта, а этап не подменяется складом',()=>{
 assert.deepEqual(resolveMarketFulfillment('PICKUP','',ready,[south,north],sku,'south'),{point:north,available:3});
 assert.deepEqual(resolveMarketFulfillment('EVENT','final',ready,[south,north],sku,'north'),{point:south,available:0});
 assert.deepEqual(resolveMarketFulfillment('EVENT','deleted',ready,[south,north],sku,'north'),{point:null,available:0});
});
test('доставка не превращается в самовывоз, если выключена или API не ответил',()=>{
 assert.deepEqual(resolveMarketFulfillment('DELIVERY','',undefined,[north],sku,''),{point:null,available:0});
 assert.deepEqual(resolveMarketFulfillment('DELIVERY','',ready,[north],sku,''),{point:north,available:3});
});
test('корзина сохраняет способ и этап; смешивание способов или этапов не сбрасывает заказ',()=>{
 const stock={...sku,points:[{id:'south',available:3}]};
 const cart=marketCartAdd(emptyCart(),product,stock,south,1,{method:'EVENT',eventId:'final',label:'Финал'});
 assert.deepEqual(cart.fulfillment,{method:'EVENT',eventId:'final',label:'Финал'});
 assert.throws(()=>marketCartAdd(cart,product,stock,south,1,{method:'PICKUP'}),/другой способ/);
 assert.throws(()=>marketCartAdd(cart,product,stock,south,1,{method:'EVENT',eventId:'next',label:'Ещё этап'}),/другой способ/);
 assert.equal(marketCartAdd(cart,product,stock,south,1,cart.fulfillment).lines[0].quantity,2);
});
