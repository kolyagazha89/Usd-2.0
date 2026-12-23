import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {readMarketPickupProof,makeMarketPickupQr,marketPickupExpires,pickupRemintCooldown,checkedPickupLines} from '../src/market/market-pickup-proof-model.ts';
import {parseInspectionQr} from '../src/participant/usd-id.ts';
const origin='https://app.usd.example',profile='a'.repeat(48),key='A'.repeat(43),identity=origin+'/usd-id/'+profile;
test('one live buyer QR also works at inspection without changing the public link',()=>{
 const combined=makeMarketPickupQr(key,identity);
 assert.equal(readMarketPickupProof(combined,origin),key);
 assert.deepEqual(parseInspectionQr(combined,origin),{kind:'usd-id',token:profile});
 assert.equal(readMarketPickupProof(identity,origin),null);
 assert.equal(readMarketPickupProof(combined,origin+'-foreign'),null);
});
test('spectator proof is exact, with no identity, order number, PIN or untrusted URL',()=>{
 const code=makeMarketPickupQr(key);
 assert.equal(readMarketPickupProof(code,origin),key);
 assert.throws(()=>parseInspectionQr(code,origin));
 for(const raw of [identity+'?market-pickup='+key,identity+'#market-pickup='+key+'&foo=x','https://foreign.test/usd-id/'+profile+'#market-pickup='+key,'USD-MARKET-PICKUP:'+key+'!', 'USD-MARKET/1/ord/1234567890','USD:TEST-SHIRT','/usd-id/'+profile+'#market-pickup='+key]){
  assert.equal(readMarketPickupProof(raw,origin),null);
 }
});
test('expiry is bounded and scanning alone cannot prepare lines for issuance',()=>{
 const now=Date.parse('2026-12-21T07:00:00Z');
 assert.equal(marketPickupExpires('abc',now),0);
 assert.equal(marketPickupExpires('2026-12-21T06:59:59Z',now),0);
 assert.equal(marketPickupExpires('2026-12-21T07:01:00Z',now),60_000);
 assert.equal(marketPickupExpires('2026-12-21T07:05:00Z',now),120_000);
 const order={items:[{id:'one',quantity:2,issuedQuantity:1},{id:'two',quantity:2,issuedQuantity:0}]};
 assert.deepEqual(checkedPickupLines(order,{}),[]);
 assert.deepEqual(checkedPickupLines(order,{one:2,two:1,other:1}),[{lineId:'two',quantity:1}]);
});

test('public bootstrap removes only a valid pickup fragment before React or any old-host redirect',async()=>{
 const source=await readFile(new URL('../public/usd-legacy-redirect.js',import.meta.url),'utf8');
 const index=await readFile(new URL('../index.html',import.meta.url),'utf8');
 assert.ok(index.indexOf('<script src="/usd-legacy-redirect.js"></script>')<index.indexOf('src="/src/main.tsx"'));
 function navigate(url,{historyFails=false}={}){
  const parsed=new URL(url),writes=[],redirects=[];
  const location={get pathname(){return parsed.pathname},get search(){return parsed.search},get hash(){return parsed.hash},
   get protocol(){return parsed.protocol},get hostname(){return parsed.hostname},replace(path){redirects.push(path)}};
  const state={previous:0};
  const history={state,replaceState(prev,title,path){assert.equal(prev,state);if(historyFails)throw Error('blocked');writes.push(path);parsed.hash=''}};
  runInNewContext(source,{window:{location,history}});return {writes,redirects};
 }
 assert.deepEqual(navigate(identity+'?public=1#market-pickup='+key),{writes:['/usd-id/'+profile+'?public=1'],redirects:[]});
 assert.deepEqual(navigate(identity+'#market-pickup='+key,{historyFails:true}),{writes:[],redirects:['/usd-id/'+profile]});
 assert.deepEqual(navigate('https://app.usd-russia.ru/usd-id/'+profile+'#market-pickup='+key),
  {writes:['/usd-id/'+profile],redirects:['https://usd-russia.ru/usd-id/'+profile]});
 for(const url of [identity,identity+'#photos',identity+'#market-pickup=short',identity+'#market-pickup='+key+'&foo=bar',origin+'/market#market-pickup='+key]){
  assert.deepEqual(navigate(url),{writes:[],redirects:[]});
 }
});

test('remint cooldown trusts only a scoped receipt and bounds display time',()=>{
 const date='2026-12-21T07:01:00.000Z';
 assert.equal(pickupRemintCooldown({status:404}),null);
 assert.deepEqual(pickupRemintCooldown({status:429}),{activeExpiresAt:null,retryMs:5000});
 const responseBody={code:'MARKET_PICKUP_REMINT_COOLDOWN',activeExpiresAt:date,retryAfterMs:1471};
 assert.deepEqual(pickupRemintCooldown({status:429,responseBody}),{activeExpiresAt:date,retryMs:1471});
 assert.deepEqual(pickupRemintCooldown({status:429,responseBody:{...responseBody,activeExpiresAt:null,retryAfterMs:999_999}}),
  {activeExpiresAt:null,retryMs:5000});
});
