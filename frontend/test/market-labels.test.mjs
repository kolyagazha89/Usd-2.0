import assert from 'node:assert/strict';
import test from 'node:test';
import {ean13Pattern,marketStockQr,marketManufacturerLabel,labelQuantity} from '../src/market/market-label-model.ts';

test('prints exact EAN-13 modules and rejects missing or invalid check digits',()=>{
 const pattern=ean13Pattern('4006381333931');
 assert.equal(pattern?.length,95);
 assert.equal(pattern?.slice(0,3),'101');
 assert.equal(pattern?.slice(45,50),'01010');
 assert.equal(pattern?.slice(-3),'101');
 assert.equal(pattern?.slice(3,10),'0001101');
 assert.equal(pattern?.slice(10,17),'0100111');
 assert.equal(pattern?.slice(17,24),'0101111');
 assert.equal(pattern?.slice(50,57),'1000010');
 assert.equal(ean13Pattern('4006381333932'),null);
 assert.equal(ean13Pattern('400638133393'),null);
 assert.equal(ean13Pattern('4006381a33931'),null);
 assert.equal(ean13Pattern(null),null);
});
test('internal label carries only the chosen SKU code, never checkout tokens or a guessed EAN',()=>{
 assert.deepEqual(marketStockQr('CAP-M'),{format:'QR',data:'USD-MARKET-SKU:CAP-M'});
 assert.equal(marketStockQr('USD= SENSITIVE'),null);
});
test('manufacturer labels require their own explicit EAN-13',()=>{
 assert.deepEqual(marketManufacturerLabel('4006381333931'),{format:'EAN13',data:'4006381333931'});
 assert.equal(marketManufacturerLabel('1234567890123'),null);
 assert.equal(marketManufacturerLabel(null),null);
});
test('print sheet caps the number of copies',()=>{
 for(const value of ['0','00','01','25','-1','1.5','2e1',''])assert.equal(labelQuantity(value),null);
 assert.equal(labelQuantity('1'),1);
 assert.equal(labelQuantity('24'),24);
});
