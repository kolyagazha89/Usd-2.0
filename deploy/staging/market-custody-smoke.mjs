import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';

assert.equal(process.env.USD_SYNTHETIC_CANDIDATE, 'true', 'only the isolated candidate lab is supported');
const sha = process.env.USD_EXPECTED_CANDIDATE;
assert.match(sha ?? '', /^[a-f0-9]{40}$/);
const base = 'http://stage-api:3000';
const origin = 'https://usd-staging.invalid';
const stage = '3a3fdd51-9cb8-4dcb-ae07-71afd3bdc645';

async function request(method, path, status, token, body) {
  const response = await fetch(base + path, {
    method,
    headers: {
      Origin: origin,
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
  });
  assert.equal(response.status, status, method + ' ' + path + ' returned an unexpected status');
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function login(type) {
  const password = process.env['USD_CANDIDATE_' + type.toUpperCase() + '_PASSWORD'];
  assert.ok(/^[a-f0-9]{48}$/.test(password ?? ''), 'missing generated smoke credential');
  const session = await request('POST', '/auth/login', 201, null, {
    email: 'candidate-' + type + '@example.invalid', password,
  });
  assert.equal(session.user.id, 'candidate-staff-' + type);
  assert.ok(session.accessToken);
  return session.accessToken;
}


assert.equal((await request('GET','/release',200)).revision,sha);
const admin=await login('admin');
const judge=await login('judge');
const garagePassword=process.env.USD_CANDIDATE_GARAGE_PASSWORD;
assert.match(garagePassword??'',/^[a-f0-9]{48}$/);
const member=(await request('POST','/auth/login',201,null,{email:'rehearsal@example.invalid',password:garagePassword})).accessToken;
assert.ok(member);

const marketAdmin='/market/admin',market='/market';
const testProduct=await request('POST',marketAdmin+'/products',201,admin,{
 title:'Synthetic offline shirt',description:'Fixture only',category:'CLOTHING',isActive:true});
const shopVariant=await request('POST',marketAdmin+'/products/'+testProduct.id+'/variants',201,admin,{
 code:'SYNTHETIC-OFFLINE-M',variant:'Чёрная · M',priceMinor:210000,isActive:true});
const marketPoint=await request('POST',marketAdmin+'/points',201,admin,{name:'Synthetic offline pickup',pickupNote:'Test only',isActive:true});
const adjustPath=marketAdmin+'/adjust';
const stockInput={warehouseId:marketPoint.id,skuId:shopVariant.id};
const simulate='/simulate',approval={status:'APPROVE',confirmed:true,currency:'RUB',requestKey:'2194a2bb-a791-4a0f-8b5d-72c11d964aaa'};

const custodyApi=marketAdmin+'/sandbox/offline-custody';
const offlinePurchase=async(counter)=>{
 const offer=(await request('GET',market+'/catalog/'+testProduct.id,200)).variants.find(item=>item.id===shopVariant.id);
 assert.equal(offer.priceMinor,210000,'reservations are based on the published quote, not the SKU mutation response');
 const order=await request('POST',market+'/orders',201,member,{warehouseId:marketPoint.id,quotedTotalMinor:offer.priceMinor,
  items:[{skuId:shopVariant.id,quantity:1}],requestKey:'9eec7750-c914-4baa-9766-5a38c3257a4'+counter});
 const endpoint=market+'/sandbox/orders/'+order.id;
 const stagePlan=await request('POST',endpoint+'/plan',201,member,{method:'EVENT',expectedTotalMinor:offer.priceMinor});
 await request('POST',endpoint+simulate,201,member,{...approval,totalMinor:stagePlan.totalMinor,version:stagePlan.version});
 return {order,endpoint};
};
const refill=await request('POST',adjustPath,201,admin,{...stockInput,delta:2,
 reason:'Synthetic offline fixture',requestKey:'39700427-68db-4c53-8d81-19e9c2f35d95'});
const localFirst=await offlinePurchase(1),localSecond=await offlinePurchase(2);
const previousPin=(await request('POST',localSecond.endpoint+'/issue-code',201,member,{})).pin;
const terminal=generateKeyPairSync('ed25519');
const signedFor=(domain,value,key)=>sign(null,Buffer.from(domain+'\n'+JSON.stringify(value)),key).toString('base64url');
const digest=(value)=>createHash('sha256').update(value,'utf8').digest('hex');
const draftBatch={stageId:stage,warehouseId:marketPoint.id,terminalId:'synthetic-market-1',
 stationPem:terminal.publicKey.export({format:'pem',type:'spki'}).toString(),
 expiresAt:new Date(Date.now()+15500).toISOString(),orderIds:[localFirst.order.id,localSecond.order.id]};
await request('POST',custodyApi,403,judge,draftBatch);
const created=await request('POST',custodyApi,201,admin,draftBatch);
const manifest=created.manifest.manifest;
assert.equal(manifest.stageId,stage);assert.equal(manifest.orders.length,2);
assert.ok(!/[Cc]redit|[Ee]mail|[Tt]otal[Mm]inor/.test(JSON.stringify(manifest)));
await request('POST',custodyApi,409,admin,{...draftBatch,expiresAt:new Date(Date.now()+22000).toISOString()});
assert.equal((await request('GET',localFirst.endpoint+'/issue',200,member)).offlineCustody,true);
await request('POST',localFirst.endpoint+'/issue-code',409,member,{});
await request('GET',localFirst.endpoint+'/offline-claim',404,judge);
const claimQr=(await request('GET',localFirst.endpoint+'/offline-claim',200,member)).qr;
const match=manifest.orders.find(row=>row.id===localFirst.order.id),secret=claimQr.split('/').at(-1);
assert.ok(secret);assert.ok(!JSON.stringify(manifest).includes(secret));
assert.equal(digest('USD_MARKET_OFFLINE_CLAIM_V1\n'+created.id+'\n'+localFirst.order.id+'\n'+secret),match.digest);
const receipt={leaseId:created.id,stageId:stage,terminalId:draftBatch.terminalId,orderId:match.id,issuedAt:new Date().toISOString(),
 sequence:1,previous:'',lines:match.lines.map(({id,quantity})=>({id,quantity}))};
const entry={receipt,signature:signedFor('USD_MARKET_OFFLINE_RECEIPT_V1',receipt,terminal.privateKey)};
const closureTime=new Date(Date.parse(draftBatch.expiresAt)+10).toISOString();
const closure={leaseId:created.id,stageId:stage,terminalId:draftBatch.terminalId,count:1,
 lastDigest:digest(JSON.stringify([receipt,entry.signature])),closedAt:closureTime};
const seal={closure,signature:signedFor('USD_MARKET_OFFLINE_CLOSURE_V1',closure,terminal.privateKey)};
const finishCustody=custodyApi+'/'+created.id+'/close';
const batchInput={journal:[entry],seal};
await request('PATCH',finishCustody,409,admin,batchInput);
await new Promise(resolve=>setTimeout(resolve,Math.max(0,Date.parse(closureTime)-Date.now()+40)));
await request('POST',localFirst.endpoint+'/issue-code',409,member,{});
await request('PATCH',finishCustody,409,admin,{journal:[],seal});
const syncedCustody=await request('PATCH',finishCustody,200,admin,batchInput);
assert.deepEqual(syncedCustody,{issued:1,released:1,simulation:true});
assert.deepEqual(await request('PATCH',finishCustody,200,admin,batchInput),syncedCustody);
assert.ok((await request('GET',localFirst.endpoint+'/issue',200,member)).issuedAt);
assert.ok((await request('GET',localSecond.endpoint+'/issue',200,member)).eligible);
await request('POST',marketAdmin+'/sandbox/issue/'+localSecond.order.id,409,admin,{pin:previousPin,confirmed:true});
assert.ok((await request('POST',localSecond.endpoint+'/issue-code',201,member,{})).pin);
const custodyOrders=(await request('GET',custodyApi,200,admin)).items.find(row=>row.id===created.id).orders;
assert.deepEqual(custodyOrders.map(row=>row.state).sort(),['ISSUED','RELEASED']);
const fromOffline=(await request('GET',marketAdmin+'/inventory/'+refill.inventoryId,200,admin)).items.filter(row=>row.kind==='OFFLINE_ISSUE');
assert.equal(fromOffline.length,1);assert.equal(fromOffline[0].orderId,localFirst.order.id);
console.log('Market offline custody: central hold survives expiry, other claims denied, signed complete journal deducts once on import, unissued stock returns to central control.');
