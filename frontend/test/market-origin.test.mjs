import test from 'node:test';
import assert from 'node:assert/strict';
import {configuredMarketHosts,isMarketPath,shopHostPath,shopLoginDestination,marketSportsHref} from '../src/market/market-origin.ts';
test('exact opt-in HTTPS pairs; production unaffected by default',()=>{
 assert.equal(configuredMarketHosts(),null);
 const market='https://market.usd-russia.ru',sport='https://app.usd-russia.ru';
 assert.deepEqual(configuredMarketHosts(market,sport),{market,sport});
 const apex='https://usd-russia.ru';
 assert.deepEqual(configuredMarketHosts(market,apex),{market,sport:apex});
 assert.equal(marketSportsHref(configuredMarketHosts(market,apex),market,'/'),apex+'/');
 assert.equal(marketSportsHref(configuredMarketHosts(market,apex),apex,'/'),'/');
 for(const [m,s] of [[market,undefined],[undefined,apex],[apex,market],[market,market],
  [market+':443',apex],[market,apex+'/'],['http://market.usd-russia.ru',apex],
  ['https://other.usd-russia.ru',apex],[market,'https://api.usd-russia.ru'],[market,apex+'?q=1']]){
  assert.equal(configuredMarketHosts(m,s),null);
 }
 assert.equal(configuredMarketHosts(market+'/',sport),null);
 assert.equal(configuredMarketHosts('https://market.usd.test:55443','https://sports.usd.test:55443'),null);
 assert.ok(configuredMarketHosts('https://market.usd.test:55443','https://sports.usd.test:55443',true));
 assert.equal(marketSportsHref({market,sport},sport,'/'),'/');
 assert.equal(marketSportsHref({market,sport},market,'/'),sport+'/');
 assert.equal(marketSportsHref({market,sport},market,'/admin/market'),sport+'/admin/market');
 assert.equal(marketSportsHref(null,sport,'/participant/usd-id'),'/participant/usd-id');
 assert.equal(marketSportsHref({market,sport},market,'/participant/usd-id'),sport+'/participant/usd-id');
 for(const path of ['/participant','/participant/usd-id#secret','/participant/usd-id?next=1','//external.test/participant/usd-id']){
  assert.equal(marketSportsHref({market,sport},market,path),null);
 }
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
