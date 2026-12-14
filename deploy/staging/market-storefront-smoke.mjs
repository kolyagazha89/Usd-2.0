import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

assert.equal(process.env.USD_SYNTHETIC_CANDIDATE,'true','only the isolated candidate lab is supported');
const sha=process.env.USD_EXPECTED_CANDIDATE;
assert.match(sha??'',/^[a-f0-9]{40}$/);
const base='http://stage-api:3000',origin='https://usd-staging.invalid';
async function request(method,path,status,token,body){
 const response=await fetch(base+path,{method,headers:{Origin:origin,
  ...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
  body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000),redirect:'error'});
 assert.equal(response.status,status,method+' '+path+' returned an unexpected status');
 const text=await response.text();
 return text?JSON.parse(text):null;
}
async function auth(email,password){
 assert.match(password??'',/^[a-f0-9]{48}$/,'missing generated smoke credential');
 const {accessToken}=await request('POST','/auth/login',201,null,{email,password});
 assert.ok(accessToken);
 return accessToken;
}
assert.equal((await request('GET','/release',200)).revision,sha);
const admin=await auth('candidate-admin@example.invalid',process.env.USD_CANDIDATE_ADMIN_PASSWORD);
const buyer=await auth('rehearsal@example.invalid',process.env.USD_CANDIDATE_GARAGE_PASSWORD);
const settingsPath='/site-settings',m='/market/admin',priceMinor=180000;
const before=(await request('GET',settingsPath,200,admin)).settings;
const product=await request('POST',m+'/products',201,admin,{title:'Synthetic storefront item',description:'Rehearsal only',category:'CLOTHING',isActive:true});
const sku=await request('POST',m+'/products/'+product.id+'/variants',201,admin,{code:'STOREFRONT-FIXTURE',variant:'Тест',priceMinor,isActive:true});
const point=await request('POST',m+'/points',201,admin,{name:'Synthetic storefront point',pickupNote:'Test only',isActive:true});
await request('POST',m+'/adjust',201,admin,{skuId:sku.id,warehouseId:point.id,delta:2,reason:'Synthetic opening stock',requestKey:randomUUID()});
const initial={warehouseId:point.id,quotedTotalMinor:priceMinor,items:[{skuId:sku.id,quantity:1}],requestKey:randomUUID()};
const held=await request('POST','/market/orders',201,buyer,initial);
const life=order=>Date.parse(order.expiresAt)-Date.parse(order.createdAt);
assert.ok(Math.abs(life(held)-15*60_000)<10_000,'existing default remains fifteen minutes');
const updated={catalogTitle:'Тестовая коллекция USD',catalogIntro:'Вымышленная витрина',reserveMinutes:25};
const patch={market:updated,_marketRevision:before._marketRevision};
await request('PATCH',settingsPath,403,buyer,patch);
await request('PATCH',settingsPath,400,admin,{...patch,market:{...updated,reserveMinutes:61}});
const saved=(await request('PATCH',settingsPath,200,admin,patch)).settings;
assert.deepEqual(saved.market,updated);
await request('PATCH',settingsPath,409,admin,patch);
const site=(await request('GET',settingsPath+'/public?view=site',200)).settings;
assert.deepEqual(site.market,{catalogTitle:updated.catalogTitle,catalogIntro:updated.catalogIntro});
assert.equal(site._marketRevision,undefined);
assert.equal((await request('POST','/market/orders',201,buyer,initial)).expiresAt,held.expiresAt);
const next=await request('POST','/market/orders',201,buyer,{...initial,requestKey:randomUUID()});
assert.notEqual(next.id,held.id);
assert.ok(Math.abs(life(next)-25*60_000)<10_000,'new reserve uses the changed duration');
for(const order of [held,next])await request('PATCH','/market/orders/me/'+order.id+'/cancel',200,buyer,{});
await request('PATCH',settingsPath,200,admin,{market:before.market,_marketRevision:saved._marketRevision});
console.log('Market storefront settings: admin-only CMS save, conflict handling, public copy, and new-order duration without moving existing expiry.');
