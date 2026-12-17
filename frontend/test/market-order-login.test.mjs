import assert from 'node:assert/strict';
import test from 'node:test';
import {accountLanding} from '../src/navigation/accountAccess.ts';

test('Market sign-in returns to the exact order or the regular history screen',()=>{
 const targets=['/market/orders','/market/orders/order-1_2','/market/orders/'+('a'.repeat(128))];
 for(const role of ['PARTICIPANT','ADMIN']){
  for(const target of targets)assert.equal(accountLanding({role},target),target);
 }
});

test('Market order sign-in does not allow injected, ambiguous or malformed paths',()=>{
 for(const next of [
  '//example.invalid/market/orders/order-1','https://example.invalid/market/orders/order-1',
  '/market/orders/order-1/more','/market/orders/order-1#note','/market/orders/order-1?next=/admin',
  '/market/orders/%2Fadmin','/market/orders/..','/market/orders/','/market/orders/abc\\def',
  '/market/orders/'+('a'.repeat(129)),
 ])assert.equal(accountLanding({role:'PARTICIPANT'},next),'/participant',next);
});
