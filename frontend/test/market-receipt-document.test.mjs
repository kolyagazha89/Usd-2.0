import test from 'node:test';
import assert from 'node:assert/strict';
import {receiptLines,receiptUnitCost,maxReceiptLines} from '../src/market/market-receipt-document.ts';
const catalog=new Set(['s','m']);
test('warehouse receipt totals are calculated once, in integer kopecks, per SKU',()=>{
 const actual=receiptLines([{skuId:'s',quantity:'3',price:'12,51'},{skuId:'m',quantity:'2',price:'99.99'}],catalog);
 assert.deepEqual(actual,{error:'',lines:[{skuId:'s',quantity:3,unitCostMinor:1251},{skuId:'m',quantity:2,unitCostMinor:9999}],totalQuantity:5,totalMinor:23751});
 assert.equal(receiptUnitCost('0'),0);
 assert.equal(receiptUnitCost('100000,01'),null);
});
test('unknown or repeated SKUs, fractions, negatives and oversize receipts cannot be posted',()=>{
 for(const bad of [{skuId:'s',quantity:'1',price:'2.00'},{skuId:'z',quantity:'1',price:'2.00'},{skuId:'m',quantity:'1.5',price:'2.00'},{skuId:'m',quantity:'1',price:'-2'},{skuId:'m',quantity:'1',price:'2.019'}]){
  assert.ok(receiptLines([{skuId:'s',quantity:'1',price:'2'},bad],catalog).error);
 }
 assert.ok(receiptLines(Array.from({length:maxReceiptLines+1},()=>({skuId:'s',quantity:'1',price:'0'})),catalog).error);
});
