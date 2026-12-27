import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomUUID,sign} from 'node:crypto';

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
const originalVariant='Чёрная · M';
const shopVariant=await request('POST',marketAdmin+'/products/'+testProduct.id+'/variants',201,admin,{
 code:'SYNTHETIC-OFFLINE-M',variant:originalVariant,priceMinor:210000,isActive:true});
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
const catalogue=market+'/catalog?category=CLOTHING';
const pointFilter='&point='+marketPoint.id;
const stockOffer=await request('GET',catalogue+pointFilter+'&q='+encodeURIComponent(originalVariant),200);
assert.deepEqual(stockOffer.items.find(row=>row.id===testProduct.id).variants.map(row=>row.id),[shopVariant.id]);
assert.ok(!(await request('GET',catalogue+'&point=synthetic-point-absent&q=SYNTHETIC-OFFLINE-M',200)).items.length);
const localFirst=await offlinePurchase(1),localSecond=await offlinePurchase(2);
assert.ok(!(await request('GET',catalogue+pointFilter+'&q=SYNTHETIC-OFFLINE-M',200)).items.length,'fully reserved stock is not available');
assert.ok((await request('GET',catalogue+'&q=SYNTHETIC-OFFLINE-M',200)).items.some(row=>row.id===testProduct.id),'unfiltered catalogue retains a sold-out article');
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

const preorders=market+'/sandbox/preorders',preorderAdmin=marketAdmin+'/sandbox/preorders';
const preorderCatalog=market+'/sandbox/products/'+testProduct.id+'/preorders';
const futureDay=(days)=>new Date(Date.now()+3*3600000+days*86400000).toISOString().slice(0,10);
const config={skuId:shopVariant.id,limit:1,closesOn:futureDay(3),plannedOn:futureDay(10),isActive:true};
await request('POST',preorderAdmin,403,judge,config);
const offer=await request('POST',preorderAdmin,201,admin,config);
assert.ok((await request('GET',preorderCatalog,200)).items.some(row=>row.id===offer.id&&row.available===1));
const beforeInterest=(await request('GET',market+'/catalog/'+testProduct.id,200)).variants.find(row=>row.id===shopVariant.id).points[0]?.available??0;
const requestInterest=(offerId,n)=>({offerId,quantity:1,requestKey:'9eec7750-c914-4baa-9766-5a38c3257a5'+n});
const interestRace=await Promise.all([[member,requestInterest(offer.id,1)],[judge,requestInterest(offer.id,2)]].map(async([buyer,input])=>{
 const response=await fetch(base+preorders,{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+buyer,'Content-Type':'application/json'},
  body:JSON.stringify(input),signal:AbortSignal.timeout(10000),redirect:'error'});
 return {buyer,input,status:response.status,body:await response.json()};
}));
assert.deepEqual(interestRace.map(row=>row.status).sort(),[201,409],'one interest slot, no stock operation');
const interest=interestRace.find(row=>row.status===201),waitlist=interestRace.find(row=>row.status===409);
assert.equal((await request('POST',preorders,201,interest.buyer,interest.input)).id,interest.body.id);
assert.ok(!(await request('GET',preorderCatalog,200)).items.some(row=>row.id===offer.id));
await request('POST',preorderAdmin,409,admin,{...config,plannedOn:futureDay(11)});
const cancel=preorders+'/me/'+interest.body.id+'/cancel';
await request('PATCH',cancel,404,waitlist.buyer,{});
assert.equal((await request('PATCH',cancel,200,interest.buyer,{})).state,'CANCELLED');
assert.equal((await request('PATCH',cancel,200,interest.buyer,{})).state,'CANCELLED');
const savedInterest=await request('POST',preorders,201,waitlist.buyer,waitlist.input);
assert.equal(savedInterest.state,'REQUESTED');
await request('PATCH',preorderAdmin+'/'+offer.id+'/stop',200,admin,{});
assert.ok(!(await request('GET',preorderCatalog,200)).items.some(row=>row.id===offer.id));
assert.ok((await request('GET',preorders+'/me',200,waitlist.buyer)).items.some(row=>row.id===savedInterest.id&&row.state==='REQUESTED'));
assert.equal((await request('GET',market+'/catalog/'+testProduct.id,200)).variants.find(row=>row.id===shopVariant.id).points[0]?.available??0,beforeInterest);
console.log('Market preorder interest: last slot has one winner, owner can cancel once, dates locked while claimed, no change to physical or reserved stock.');

const variantsCsv=marketAdmin+'/sandbox/products/'+testProduct.id+'/variants.csv';
const header='SKU;Вариант;Штрихкод;Цена_коп;Активен\r\n';
const batchCsv=header+`SYNTHETIC-OFFLINE-M;${originalVariant};;220000;1\r\nSYNTHETIC-BATCH-L;Чёрная L;4006381333931;200000;1\r\n`;
await request('GET',variantsCsv,403,judge);
assert.equal((await request('GET',variantsCsv,200,admin)).rows,1);
await request('POST',variantsCsv+'/preview',400,admin,{csv:batchCsv+'SYNTHETIC-BATCH-L;Duplicate;;200000;1\r\n'});
const invalidIdentityCsv=batchCsv.replace(originalVariant,'Чёрная · XL');
const invalidIdentity=await request('POST',variantsCsv+'/preview',201,admin,{csv:invalidIdentityCsv});
assert.deepEqual(invalidIdentity.summary,{create:1,update:0,unchanged:0,conflicts:1});
await request('POST',variantsCsv+'/import',409,admin,{csv:invalidIdentityCsv,revision:invalidIdentity.revision});
assert.equal((await request('GET',variantsCsv,200,admin)).rows,1,'immutable historical SKU conflict cannot partially create a new SKU');
await request('PATCH',marketAdmin+'/variants/'+shopVariant.id,409,admin,{code:'SYNTHETIC-OFFLINE-M',variant:'Чёрная · XL',priceMinor:215000,isActive:true});
const prepared=await request('POST',variantsCsv+'/preview',201,admin,{csv:batchCsv});
assert.deepEqual(prepared.summary,{create:1,update:1,unchanged:0,conflicts:0});
await request('PATCH',marketAdmin+'/variants/'+shopVariant.id,200,admin,{code:'SYNTHETIC-OFFLINE-M',variant:originalVariant,priceMinor:215000,isActive:true});
await request('POST',variantsCsv+'/import',409,admin,{csv:batchCsv,revision:prepared.revision});
assert.equal((await request('GET',variantsCsv,200,admin)).rows,1,'stale preview cannot partially import a new SKU');
const refreshed=await request('POST',variantsCsv+'/preview',201,admin,{csv:batchCsv});
const csvApply=await request('POST',variantsCsv+'/import',201,admin,{csv:batchCsv,revision:refreshed.revision});
assert.equal(csvApply.summary.create,1);assert.equal(csvApply.summary.update,1);
const publishedVariants=(await request('GET',market+'/catalog/'+testProduct.id,200)).variants;
assert.equal(publishedVariants.find(row=>row.code==='SYNTHETIC-OFFLINE-M').priceMinor,220000);
assert.equal(publishedVariants.find(row=>row.code==='SYNTHETIC-BATCH-L').points.length,0);
assert.equal((await request('GET',market+'/orders/me/'+localFirst.order.id,200,member)).lines[0].priceMinor,210000);
assert.equal((await request('GET',variantsCsv,200,admin)).rows,2);
console.log('Market CSV variants: preview, immutable historical SKU conflict, stale conflict, exact price-only atomic import, unchanged historical quotes and stock.');

// The stage smokes share one database and ADMIN. The stock replay key is
// scoped to that operator, not to the script, warehouse or variant.
const restockInput={...stockInput,delta:1,reason:'Synthetic catalogue filter stock',requestKey:randomUUID()};
const restock=await request('POST',adjustPath,201,admin,restockInput);
assert.equal(restock.inventoryId,refill.inventoryId,'receipt must belong to this point and variant');
assert.notEqual(restock.id,refill.id,'restock must create a new movement');
assert.equal(restock.onHandAfter-restock.reservedAfter,1,'one unit is available besides the paid reserve');
assert.deepEqual(await request('POST',adjustPath,201,admin,restockInput),restock,'that same movement replays once');
const sameSku=await request('GET',catalogue+pointFilter+'&inStock=1&q='+encodeURIComponent(originalVariant),200);
assert.deepEqual(sameSku.items.find(row=>row.id===testProduct.id)?.variants.map(row=>row.id),[shopVariant.id],
 'the in-stock result must include exactly the variant that matched the search');
assert.ok(!(await request('GET',catalogue+pointFilter+'&q=SYNTHETIC-BATCH-L',200)).items.length,
 'stock on another SKU of one product cannot satisfy the filter');
console.log('Market public catalogue: exact variation and active pickup point; fully reserved stock excluded before paging, with no cross-SKU match.');

const orderDesk=marketAdmin+'/sandbox/order-board';
await request('GET',orderDesk,403,judge);
await request('GET',orderDesk+'?q=fixture%40example.invalid',400,admin);
const firstBoard=(await request('GET',orderDesk+'?state=TEST_PAID&method=EVENT&warehouse='+marketPoint.id+'&q='+localFirst.order.id.slice(0,8),200,admin));
assert.equal(firstBoard.total,1);
assert.deepEqual(firstBoard.items[0].fulfillment,{status:'ISSUED',handed:1,total:1});
assert.ok(!['email','userId','customer','pin','pinDigest'].some(key=>key in firstBoard.items[0]));
const secondBoard=(await request('GET',orderDesk+'?state=TEST_PAID&method=EVENT&warehouse='+marketPoint.id+'&q='+localSecond.order.id.slice(0,8),200,admin));
assert.deepEqual(secondBoard.items[0].fulfillment,{status:'AT_POINT',handed:0,total:1});
assert.equal(secondBoard.items[0].grossMinor,210000);
assert.deepEqual(secondBoard.items[0].returns,{pending:0,posted:0,denied:0});
assert.equal((await request('GET',orderDesk+'?state=TEST_PAID&method=COURIER&warehouse='+marketPoint.id,200,admin)).total,0);
console.log('Market order board: exact stage/warehouse and number filters; paid, offline fulfillment and returns remain separate; no customer contacts or PIN.');

const stageBoard=await request('GET',orderDesk+'?event='+stage+'&warehouse='+marketPoint.id,200,admin);
assert.equal(stageBoard.total,2);
assert.ok(stageBoard.events.some(item=>item.id===stage&&item.label));
assert.deepEqual(stageBoard.eventSummary,{paidOrders:2,unissuedOrders:1,orderedUnits:2,issuedUnits:1,remainingUnits:1});
const pendingStage=await request('GET',orderDesk+'?event='+stage+'&warehouse='+marketPoint.id+'&unissued=1',200,admin);
assert.deepEqual(pendingStage.items.map(item=>item.id),[localSecond.order.id]);
assert.deepEqual(pendingStage.eventSummary,{paidOrders:1,unissuedOrders:1,orderedUnits:1,issuedUnits:0,remainingUnits:1});
const sharedPoint=await request('GET',orderDesk+'?event=other-test-stage&warehouse='+marketPoint.id,200,admin);
assert.equal(sharedPoint.total,0,'another stage at the same pickup point must not claim this advance order');
await request('GET',orderDesk+'?unissued=1',400,admin);
console.log('Market event handoff report: exact stage from checkout, issued and outstanding paid units separated, no spill across a shared pickup point.');

const journalPath=marketAdmin+'/sandbox/stock-journal';
const journalScope='?warehouse='+marketPoint.id+'&sku=SYNTHETIC-OFFLINE-M';
await request('GET',journalPath+journalScope,403,judge);
const journal=(await request('GET',journalPath+journalScope,200,admin));
assert.equal(journal.timeZone,'Europe/Moscow');
assert.ok(journal.items.every(row=>row.code==='SYNTHETIC-OFFLINE-M'&&row.warehouse==='Synthetic offline pickup'));
assert.equal(journal.items.filter(row=>row.kind==='ADJUSTMENT').length,2);
assert.equal(journal.items.filter(row=>row.kind==='OFFLINE_ISSUE').length,1);
assert.ok(journal.items.some(row=>row.kind==='RESERVE'&&row.operator===null));
const adjustmentExport=await request('GET',journalPath+'/export'+journalScope+'&kind=ADJUSTMENT',200,admin);
assert.equal(adjustmentExport.rows,2);
assert.match(adjustmentExport.csv,/Synthetic catalogue filter stock/);
assert.doesNotMatch(adjustmentExport.csv,/Synthetic shipping fixture|example\.invalid|OFFLINE_ISSUE/);
console.log('Market movement journal: same warehouse/SKU and operation filters, chronological audit and export, no contact or buyer identity.');
