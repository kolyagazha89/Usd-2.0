import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyCart,marketCartAdd} from '../src/market/market-model.ts';
import {accountLanding} from '../src/navigation/accountAccess.ts';
const place={id:'wh',name:'Тестовая точка',pickupNote:''};
const sku={id:'shirt',code:'SHIRT',variant:'Чёрная · M',priceMinor:170000,points:[{id:'wh',available:2}]};
const product={id:'product',title:'Футболка USD',description:'',category:'CLOTHING',variants:[sku]};

test('cart keeps one pickup point, merges variant counts and rejects impossible quantities',()=>{
 const first=marketCartAdd(emptyCart(),product,sku,place,1);
 assert.equal(first.lines[0].quantity,1);
 const second=marketCartAdd(first,product,sku,place,1);
 assert.equal(second.lines[0].quantity,2);
 assert.equal(second.lines.length,1);
 assert.equal(first.lines[0].quantity,1);
 assert.throws(()=>marketCartAdd(second,product,sku,place,1),/нет/);
 assert.throws(()=>marketCartAdd(first,product,sku,{...place,id:'other'},1),/другая точка/);
 assert.throws(()=>marketCartAdd(emptyCart(),product,sku,place,-2),/нет/);
});

test('return from login keeps known market paths but not arbitrary redirects',()=>{
 const user={role:'PARTICIPANT'};
 assert.equal(accountLanding(user,'/market/cart'),'/market/cart');
 assert.equal(accountLanding(user,'/market/orders'),'/market/orders');
 assert.equal(accountLanding(user,'/market/cart?next=//elsewhere.test'),'/participant');
});
