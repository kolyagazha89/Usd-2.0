import test from 'node:test';
import assert from 'node:assert/strict';
import {code128Modules,marketPrintSymbol,printRun,labelFormatWidth,labelModuleMm} from '../src/market/market-print-symbol.ts';

test('Code 128 Set B: measured bars, standard modulo-103 check and 10X quiet zones',()=>{
 const sample=code128Modules('A');
 assert.equal(sample,'0000000000'+'11010010000'+'10100011000'+'10001011000'+'1100011101011'+'0000000000');
 assert.equal(code128Modules('а'),null);assert.equal(code128Modules(''),null);
});
test('manufacturer EAN is preserved; internal linear label falls back to original QR instead of shrinking',()=>{
 assert.deepEqual(marketPrintSymbol('STOCK-M','4006381333931','roll'),{format:'EAN13',data:'4006381333931'});
 assert.deepEqual(marketPrintSymbol('A','1234567890123','roll'),{format:'CODE128',data:'USD:A'});
 const auto='USD-CM123456-001';
 assert.deepEqual(marketPrintSymbol(auto,null,'a4'),{format:'CODE128',data:'USD:'+auto});
 assert.deepEqual(marketPrintSymbol(auto,null,'wide'),{format:'CODE128',data:'USD:'+auto});
 assert.deepEqual(marketPrintSymbol(auto,null,'roll'),{format:'QR',data:'USD-MARKET-SKU:'+auto});
 for(const format of ['roll','wide','a4'])for(let n=1;n<=64;n++){
  const sku='A'.repeat(n),symbol=marketPrintSymbol(sku,null,format);
  if(symbol.format==='CODE128')assert.ok(code128Modules(symbol.data).length*labelModuleMm[format]<=labelFormatWidth[format]);
  else assert.equal(symbol.data,'USD-MARKET-SKU:'+sku);
 }
 assert.equal(marketPrintSymbol('BAD CODE',null,'roll'),null);
});
test('a print run preserves order and variant identity; invalid and stale quantities never silently print',()=>{
 const list=[{id:'m',copies:3}];
 assert.deepEqual(printRun(list,{id:'l',copies:2}),[{id:'m',copies:3},{id:'l',copies:2}]);
 assert.deepEqual(printRun(list,{id:'m',copies:1}),[{id:'m',copies:4}]);
 assert.deepEqual(list,[{id:'m',copies:3}]);
 for(const copies of [0,1.3,25,NaN])assert.equal(printRun(list,{id:'l',copies}),null);
 assert.equal(printRun(list,{id:'l',copies:22}),null);assert.equal(printRun([]),null);
});
