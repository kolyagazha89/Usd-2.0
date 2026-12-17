import test from 'node:test';
import assert from 'node:assert/strict';
import {configuredMarketHosts,isMarketPath,shopHostPath,shopLoginDestination,marketSportsHref} from '../src/market/market-origin.ts';
test('exact opt-in HTTPS pairs; production unaffected by default',()=>{
 assert.equal(configuredMarketHosts(),null);
 const market='https://market.usd-russia.ru',sport='https://app.usd-russia.ru';
 assert.deepEqual(configuredMarketHosts(market,sport),{market,sport});
 assert.equal(configuredMarketHosts(market,'https://usd-russia.ru'),null);
 assert.equal(configuredMarketHosts(market+'/',sport),null);
 assert.equal(configuredMarketHosts('https://market.usd.test:55443','https://sports.usd.test:55443'),null);
 assert.ok(configuredMarketHosts('https://market.usd.test:55443','https://sports.usd.test:55443',true));
 assert.equal(marketSportsHref({market,sport},sport,'/'),'/');
 assert.equal(marketSportsHref({market,sport},market,'/'),sport+'/');
 assert.equal(marketSportsHref({market,sport},market,'/admin/market'),sport+'/admin/market');
});
test('shop route and login containment',()=>{
 assert.equal(shopHostPath('/'),'/market');
 assert.equal(shopHostPath('/market/product/shirt?q=XL'),'/market/product/shirt?q=XL');
 assert.equal(isMarketPath('/market/orders/id-7'),true);
 for(const path of ['/records','/admin/market','/participant','/market/product/%2f..','/market/cart/../admin','//invalid.test','/market\\cart']){
  assert.equal(shopHostPath(path),'/market');
 }
 assert.equal(shopHostPath('/login?next=%2Fmarket%2Forders%2Fid-7'),'/login?next=%2Fmarket%2Forders%2Fid-7');
 assert.equal(shopLoginDestination('//outside.invalid'),'/market/orders');
 assert.equal(shopHostPath('/login?next=%2Fadmin'),'/login?next=%2Fmarket%2Forders');
});
