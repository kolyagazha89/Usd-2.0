import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyCart,marketCartAdd} from '../src/market/market-model.ts';
import {draftPayload,parseCartDraft,verifiedDraftCart,draftStorageKey,cartForBuyer} from '../src/market/market-cart-draft.ts';

const now=1700000000000;
const sku={id:'shirt-red-l',code:'RED-L',variant:'Красный · L',color:'Красный',size:'L',priceMinor:210000,points:[{id:'one',available:3}]};
const product={id:'shirt',title:'Футболка USD',description:'',category:'CLOTHING',variants:[sku],coverAssetId:'common',
 colorMedia:[{color:'Красный',swatchHex:'#800000',photoAssetId:'real-red'}]};
const pickup={method:'PICKUP',warehouseId:'one',label:'Новый склад'};
const stage={method:'EVENT',warehouseId:'one',stageId:'valid',label:'Новый этап'};
const draftCart={...marketCartAdd(emptyCart(),product,sku,2,'stale-photo'),receiving:{...stage,label:'Старый этап'}};
const draft=()=>draftPayload(draftCart,now);
const load=async()=>product;
const options=async()=>({options:[pickup,stage]});

test('serializes only the opted-in non-personal editable basket, never local request or quote',()=>{
 const raw=draftPayload({...draftCart,receiving:{method:'COURIER',warehouseId:'one',label:'Address',
  delivery:{destination:'DEMO_REGION',feeMinor:49000,totalMinor:469000}},requestOwner:'previous-owner',email:'private@example.invalid'},now);
 assert.deepEqual(raw,{expiresAt:now+172800000,items:[{productId:product.id,skuId:sku.id,quantity:2,priceMinor:210000,color:'Красный',size:'L'}]});
 assert.equal(draftPayload({...draftCart,requestKey:'uncertain',requestOwner:'actor'},now),null);
 assert.equal(draftPayload({...draftCart,lines:draftCart.lines.map(({productId,...row})=>row)},now),null);
 assert.notEqual(draftStorageKey('buyer_a'),draftStorageKey('buyer_b'));
 assert.equal(draftStorageKey('user@example.test'),null);
 assert.equal(draftStorageKey(''),null);
 assert.equal(parseCartDraft(JSON.stringify(raw),now+172800001),null);
 assert.equal(parseCartDraft(JSON.stringify({...raw,requestKey:'no'}),now),null);
 assert.equal(parseCartDraft(JSON.stringify({...raw,items:[raw.items[0],raw.items[0]]}),now),null);
 assert.equal(parseCartDraft(JSON.stringify({...raw,items:[{...raw.items[0],productId:'../../orders'}]}),now),null);
 assert.equal(parseCartDraft(JSON.stringify({...raw,items:[{...raw.items[0],color:undefined}]}),now),null);
});

test('active recovered basket is visible only to its own account; legacy same-tab flow remains',()=>{
 const saved={...draftCart,savedFor:'buyer_a'};
 assert.equal(cartForBuyer(saved,'buyer_a'),saved);
 assert.deepEqual(cartForBuyer(saved,'buyer_b'),emptyCart());
 assert.deepEqual(cartForBuyer(saved,undefined),emptyCart());
 assert.equal(cartForBuyer(draftCart,'buyer_b'),draftCart);
});

test('only current product and exact eligible stage are used; no title, image, price or label is trusted from disk',async()=>{
 const restored=await verifiedDraftCart(draft(),load,options);
 assert.equal(restored.cart.lines[0].coverAssetId,'real-red');
 assert.equal(restored.cart.lines[0].variant,'Красный · L');
 assert.equal(restored.cart.lines[0].quantity,2);
 assert.equal(restored.cart.lines[0].priceMinor,210000);
 assert.equal(restored.cart.requestKey,null);
 assert.deepEqual(restored.cart.receiving,stage);
 const changed=await verifiedDraftCart(draft(),load,async()=>({options:[pickup,{...stage,stageId:'different'}]}));
 assert.equal(changed.cart.receiving,undefined);
 assert.ok(changed.receivingChanged);
 assert.equal(changed.cart.lines.length,1);
});

test('no cart restoration on stale price, deleted product, reused SKU, unavailable size or incompatible warehouse quantities',async()=>{
 const outcomes=[
  [async()=>({...product,id:'another'}),options,/товар.*недоступен/i],
  [async()=>({...product,variants:[{...sku,size:'M'}]}),options,/вариант.*изменился/i],
  [async()=>({...product,variants:[{...sku,priceMinor:230000}]}),options,/цена.*изменилась/i],
  [async()=>({...product,variants:[{...sku,points:[{id:'one',available:1}]}]}),options,/остаток|наличии/i],
  [load,async()=>({options:[]}),/получить.*вместе/i],
 ];
 for(const [get,receiving,error] of outcomes)await assert.rejects(verifiedDraftCart(draft(),get,receiving),error);
});
