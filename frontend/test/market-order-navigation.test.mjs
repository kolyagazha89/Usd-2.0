import test from 'node:test';
import assert from 'node:assert/strict';
import {marketOrderListPath,marketOrderDetailPath,marketOrderPage} from '../src/market/market-order-path.ts';
import {shopLoginDestination} from '../src/market/market-origin.ts';
import {accountLanding} from '../src/navigation/accountAccess.ts';

test('order link and visible return keep the selected page without changing the order identifier',()=>{
 assert.equal(marketOrderDetailPath('owned-order',3),'/market/orders/owned-order?fromPage=3');
 assert.equal(marketOrderListPath('3'),'/market/orders?page=3');
 assert.equal(marketOrderPage('99'),99);
 assert.equal(marketOrderDetailPath('owned-order',99),'/market/orders/owned-order?fromPage=99');
});

test('direct links, page zero and malformed page labels always return to the canonical route',()=>{
 for(const page of [null,'','0','01','-1','100','1.2','not a page']){
  assert.equal(marketOrderListPath(page),'/market/orders');
 }
 for(const page of [-1,0,100,1.5,NaN])assert.equal(marketOrderDetailPath('owned-order',page),'/market/orders/owned-order');
 assert.equal(marketOrderDetailPath('one/order',1),'/market/orders/one%2Forder?fromPage=1');
});

test('login still targets the canonical order or saved cart under the existing strict allowlist',()=>{
 const exact=marketOrderDetailPath('owned-order');
 assert.equal(shopLoginDestination(exact),exact);
 assert.equal(accountLanding({role:'PARTICIPANT'},exact),exact);
 assert.equal(shopLoginDestination('/market/cart'),'/market/cart');
 assert.equal(accountLanding({role:'PARTICIPANT'},'/market/cart'),'/market/cart');
 assert.equal(shopLoginDestination(marketOrderDetailPath('owned-order',3)),'/market/orders');
});
