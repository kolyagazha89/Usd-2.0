import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeMarketPixels} from '../src/market/market-camera-decoder.ts';
import {parseMarketScan} from '../src/market/market-product-scan.ts';

test('current and historical stock labels resolve only exact variant codes',()=>{
 for(const source of ['code_128','manual'])for(const prefix of ['USD:','USD-SKU:']){
  assert.deepEqual(parseMarketScan(prefix+'TSHIRT-BLACK-L',source),{kind:'sku',value:'TSHIRT-BLACK-L'});
  assert.deepEqual(parseMarketScan(prefix+'0000123456789',source),{kind:'sku',value:'0000123456789'});
 }
 for(const source of ['qr_code','manual'])assert.deepEqual(parseMarketScan('USD-MARKET-SKU:TSHIRT-BLACK-M',source),{kind:'sku',value:'TSHIRT-BLACK-M'});
 assert.deepEqual(parseMarketScan('4006381333931','ean_13'),{kind:'barcode',value:'4006381333931'});
 assert.deepEqual(parseMarketScan(' 4006381333931\r\n','manual'),{kind:'manual',value:'4006381333931'});
 assert.deepEqual(parseMarketScan(' shirt-m ','manual'),{kind:'manual',value:'SHIRT-M'});
});
test('camera rejects unrelated symbols, wrong symbology and malformed check digits',()=>{
 for(const [text,source] of [['https://example.test/x','qr_code'],['USD-ORDER:ORDER1','qr_code'],['USD-MARKET-SKU:A/B','qr_code'],['USD-SKU:'+ 'X'.repeat(65),'code_128'],['USD:A','qr_code'],['USD:A/B','code_128'],['USD:A','ean_13'],['SKU:A','code_128'],['SKU:A','manual'],['USD-SKU:A','qr_code'],['USD-MARKET-SKU:A','code_128'],['4006381333930','ean_13'],['123456','code_128'],['https://example.test','manual'],['','manual']]) assert.equal(parseMarketScan(text,source),null);
});

test('Node can import the same fallback decoder bundled for browser camera scans',()=>{
 const width=72,height=72,data=new Uint8ClampedArray(width*height*4).fill(255);
 assert.equal(decodeMarketPixels({data,width,height}),null);
});
