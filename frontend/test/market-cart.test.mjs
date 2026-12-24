import test from 'node:test';
import assert from 'node:assert/strict';
import {cartWithReceivingLine,emptyCart,marketCartAdd,marketVariantMatrix,cartSkuAvailable,receivingBasketParam} from '../src/market/market-model.ts';
import {accountLanding} from '../src/navigation/accountAccess.ts';
const sku={id:'shirt',code:'SHIRT',variant:'Чёрная · M',priceMinor:170000,points:[{id:'one',available:2},{id:'two',available:1}]};
const product={id:'product',title:'Футболка USD',description:'',category:'CLOTHING',variants:[sku]};

test('adding needs no receiving choice and respects the largest available per-location quantity',()=>{
 const first=marketCartAdd(emptyCart(),product,sku,1);
 assert.equal(first.lines[0].quantity,1);
 assert.equal(first.point,null);assert.equal(first.receiving,undefined);
 const second=marketCartAdd(first,product,sku,1);
 assert.equal(second.lines[0].quantity,2);assert.equal(second.lines.length,1);
 assert.equal(first.lines[0].quantity,1);
 assert.throws(()=>marketCartAdd(second,product,sku,1),/нет/);
 assert.throws(()=>marketCartAdd(emptyCart(),product,sku,-2),/нет/);
});

test('adding never substitutes the previously selected receiving intent or abandons a pending reserve',()=>{
 const event={method:'EVENT',warehouseId:'one',stageId:'stage',label:'Этап USD'};
 const cart=marketCartAdd({...emptyCart(),receiving:event},product,sku,1);
 assert.deepEqual(cart.receiving,event);
 assert.equal(receivingBasketParam(cartWithReceivingLine(cart,sku.id,1)),'shirt:2');
 const pending={...cart,requestKey:'in-flight',requestOwner:'first-buyer'};
 assert.throws(()=>marketCartAdd(pending,product,sku,1),/неподтверждённый резерв/);
 assert.equal(receivingBasketParam(cartWithReceivingLine(cart,sku.id,25)),null);
});

test('return from login keeps known market paths but not arbitrary redirects',()=>{
 const user={role:'PARTICIPANT'};
 assert.equal(accountLanding(user,'/market/cart'),'/market/cart');
 assert.equal(accountLanding(user,'/market/orders'),'/market/orders');
 assert.equal(accountLanding(user,'/market/cart?next=//elsewhere.test'),'/participant');
});

test('structured variants include only unique explicit pairs and freeze exact SKU labels in the cart',()=>{
 const black={...sku,color:'Чёрный',size:'M'},red={...sku,id:'red',color:'Красный',size:'L',priceMinor:220000};
 const variants=[black,red];
 assert.equal(marketVariantMatrix(variants).rows.get('красный').get('l').id,'red');
 assert.equal(marketVariantMatrix([black,{...sku,id:'duplicate',color:' ЧЁРНЫЙ ',size:' m '}]),null);
 assert.equal(marketVariantMatrix([black,sku]),null);
 assert.equal(cartSkuAvailable(black),2);
 const first=marketCartAdd(emptyCart(),{...product,variants},red,1);
 assert.deepEqual(first.lines[0],{productId:product.id,skuId:'red',title:product.title,variant:'Красный · L',color:'Красный',size:'L',priceMinor:220000,quantity:1,available:2});
 assert.throws(()=>marketCartAdd(first,{...product,variants},{...red,size:'XL'},1),/изменился/);
});

test('cart keeps each exact color photo and an explicit common fallback without merging different SKUs',()=>{
 const black={...sku,color:'Чёрный',size:'M'},red={...sku,id:'red',color:'Красный',size:'M',priceMinor:220000};
 const design={...product,coverAssetId:'common',variants:[black,red]};
 const one=marketCartAdd(emptyCart(),design,black,1,'photo-black');
 const two=marketCartAdd(one,design,red,1,'photo-red');
 const three=marketCartAdd(two,design,red,1,'photo-red');
 assert.deepEqual(three.lines.map(row=>[row.skuId,row.quantity,row.priceMinor,row.coverAssetId,row.fallbackCoverAssetId]),[
  [black.id,1,black.priceMinor,'photo-black','common'],[red.id,2,red.priceMinor,'photo-red','common'],
 ]);
});

test('buyer sees a stable size run even when the API sorts same-price SKUs by random id',()=>{
 const rows=['3XL','L','XXS','XL','M','XS','XXL','S','4XL','2XL','custom'].map((size,i)=>({...sku,id:String(i),color:'Кофе',size}));
 const sizes=variants=>[...marketVariantMatrix(variants).sizes.values()];
 assert.deepEqual(sizes(rows),['XXS','XS','S','M','L','XL','2XL','XXL','3XL','4XL','custom']);
 assert.deepEqual(sizes([...rows].reverse()),sizes(rows));
 assert.deepEqual(sizes(['122','110','98'].map(size=>({...sku,color:'Белый',size}))),['98','110','122']);
});
