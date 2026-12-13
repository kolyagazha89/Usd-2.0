import assert from 'node:assert/strict';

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
const productPayload={title:'Synthetic USD shirt',description:'Isolated test item, not an offer',category:'CLOTHING',isActive:true};
await request('POST',marketAdmin+'/products',403,member,productPayload);
const marketProduct=await request('POST',marketAdmin+'/products',201,admin,productPayload);
const initialSku={code:'SYNTHETIC-SHIRT-M',variant:'Чёрная · M',priceMinor:170000,isActive:true};
const marketSku=await request('POST',marketAdmin+'/products/'+marketProduct.id+'/variants',201,admin,initialSku);
const marketPoint=await request('POST',marketAdmin+'/points',201,admin,{name:'Synthetic pickup',pickupNote:'Test location only',isActive:true});
const adjustPath=marketAdmin+'/adjust',stockInput={warehouseId:marketPoint.id,skuId:marketSku.id,delta:1,reason:'Synthetic opening balance',
 requestKey:'39700427-68db-4c53-8d81-19e9c2f35d8e'};
const registeredStock=await request('POST',adjustPath,201,admin,stockInput);
assert.equal((await request('POST',adjustPath,201,admin,stockInput)).id,registeredStock.id);
const productPath=market+'/catalog/'+marketProduct.id;
assert.equal((await request('GET',productPath,200)).variants[0].points[0].available,1);
const marketOrder={warehouseId:marketPoint.id,quotedTotalMinor:170000,items:[{skuId:marketSku.id,quantity:1}],
 requestKey:'9eec7750-c914-4baa-9766-5a38c3257a30'};
await request('POST',market+'/orders',401,null,marketOrder);
await request('POST',market+'/orders',409,member,{...marketOrder,quotedTotalMinor:1});
async function competingReservation(token,input){
 const response=await fetch(base+market+'/orders',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify(input),signal:AbortSignal.timeout(10000),redirect:'error'});
 return {token,input,status:response.status,body:await response.json()};
}
const race=await Promise.all([competingReservation(member,marketOrder),competingReservation(judge,{
 ...marketOrder,requestKey:'9eec7750-c914-4baa-9766-5a38c3257a31',
})]);
assert.deepEqual(race.map(entry=>entry.status).sort(),[201,409],'exactly one buyer holds the last synthetic unit');
const winner=race.find(entry=>entry.status===201),loser=race.find(entry=>entry.status===409);
const orderUrl=market+'/orders/me/'+winner.body.id;
assert.equal(winner.body.payment,'TEST_DISABLED');
assert.equal((await request('POST',market+'/orders',201,winner.token,winner.input)).id,winner.body.id);
assert.equal((await request('GET',productPath,200)).variants[0].points[0].available,0);
await request('GET',orderUrl,404,loser.token);
await request('POST',adjustPath,409,admin,{...stockInput,delta:-1,requestKey:'39700427-68db-4c53-8d81-19e9c2f35d8f'});
await request('PATCH',marketAdmin+'/variants/'+marketSku.id,200,admin,{...initialSku,priceMinor:190000});
const frozen=await request('GET',orderUrl,200,winner.token);
assert.equal(frozen.totalMinor,170000);
assert.equal(frozen.lines[0].priceMinor,170000);
await request('PATCH',orderUrl+'/cancel',404,loser.token,{});
assert.equal((await request('PATCH',orderUrl+'/cancel',200,winner.token,{})).state,'CANCELLED');
assert.equal((await request('PATCH',orderUrl+'/cancel',200,winner.token,{})).state,'CANCELLED');
assert.equal((await request('GET',productPath,200)).variants[0].points[0].available,1);
const ledger=(await request('GET',marketAdmin+'/inventory/'+registeredStock.inventoryId,200,admin)).items;
assert.deepEqual(ledger.map(item=>item.kind).sort(),['ADJUSTMENT','RELEASE','RESERVE']);

const secondary=await request('POST',marketAdmin+'/products/'+marketProduct.id+'/variants',201,admin,{
 ...initialSku,code:'SYNTHETIC-SHIRT-L',variant:'Чёрная · L',priceMinor:200000});
const pair=[marketSku.id,secondary.id].sort();
if(pair[0]===secondary.id){
 await request('POST',adjustPath,201,admin,{...stockInput,skuId:secondary.id,requestKey:'39700427-68db-4c53-8d81-19e9c2f35d90'});
 await request('POST',adjustPath,201,admin,{...stockInput,delta:-1,requestKey:'39700427-68db-4c53-8d81-19e9c2f35d91'});
}
await request('POST',market+'/orders',409,member,{warehouseId:marketPoint.id,quotedTotalMinor:390000,
 items:pair.map(skuId=>({skuId,quantity:1})),requestKey:'9eec7750-c914-4baa-9766-5a38c3257a32'});
const afterRollback=(await request('GET',productPath,200)).variants;
assert.equal(afterRollback.find(item=>item.id===pair[0]).points[0].available,1,'failed second SKU rolls back the first inventory write');
console.log('Market pilot: isolated catalog and receiving, one winner for last stock, immutable quote, account isolation, idempotent release and multi-SKU rollback; payment disabled.');

const shopVariant=afterRollback.find(item=>item.id===pair[0]);
const sandboxOrder=await request('POST',market+'/orders',201,member,{warehouseId:marketPoint.id,quotedTotalMinor:shopVariant.priceMinor,
 items:[{skuId:shopVariant.id,quantity:1}],requestKey:'9eec7750-c914-4baa-9766-5a38c3257a33'});
const sandbox=market+'/sandbox/orders/'+sandboxOrder.id;
await request('GET',sandbox,401);
await request('GET',sandbox,404,judge);
const options=(await request('GET',sandbox,200,member)).options;
assert.deepEqual(options.map(row=>row.method),['PICKUP','EVENT','COURIER','COURIER']);
assert.ok(options.some(row=>row.method==='EVENT'&&row.eventId===stage));
const pickupPlan=await request('POST',sandbox+'/plan',201,member,{method:'PICKUP',expectedTotalMinor:shopVariant.priceMinor});
await request('POST',sandbox+'/plan',400,member,{method:'COURIER',destination:'unexpected-address',expectedTotalMinor:12345});
const courierOption=options.find(row=>row.destination==='DEMO_CITY');
const courierPlan=await request('POST',sandbox+'/plan',201,member,{method:'COURIER',destination:'DEMO_CITY',expectedTotalMinor:courierOption.totalMinor});
assert.equal(courierPlan.feeMinor,29000);
const simulate='/simulate';
const approval={confirmed:true,status:'APPROVE',currency:'RUB',totalMinor:courierPlan.totalMinor,version:courierPlan.version,
 requestKey:'2194a2bb-a791-4a0f-8b5d-72c11d964aa7'};
await request('POST',sandbox+simulate,401,null,approval);
await request('POST',sandbox+simulate,404,judge,approval);
await request('POST',sandbox+simulate,409,member,{...approval,version:pickupPlan.version});
await request('POST',sandbox+simulate,409,member,{...approval,totalMinor:1});
assert.equal((await request('POST',sandbox+simulate,201,member,{...approval,status:'DECLINE',
 requestKey:'2194a2bb-a791-4a0f-8b5d-72c11d964aa6'})).outcome,'DECLINED');
assert.equal((await request('GET',market+'/orders/me/'+sandboxOrder.id,200,member)).state,'HELD');
const approvalReceipt=await request('POST',sandbox+simulate,201,member,approval);
assert.equal(approvalReceipt.outcome,'APPROVED');assert.equal(approvalReceipt.simulation,true);
assert.equal((await request('POST',sandbox+simulate,201,member,approval)).id,approvalReceipt.id,'same event does not pay or reserve twice');
const testPaid=await request('GET',market+'/orders/me/'+sandboxOrder.id,200,member);
assert.equal(testPaid.payment,'SIMULATED');assert.equal(testPaid.state,'TEST_PAID');
assert.equal((await request('PATCH',market+'/orders/me/'+sandboxOrder.id+'/cancel',200,member,{})).state,'TEST_PAID');
assert.equal((await request('GET',productPath,200)).variants.find(item=>item.id===shopVariant.id).points[0].available,0);
console.log('Market checkout simulation: choices including synthetic stage, explicit totals, decline, approve once, no real provider or release of paid hold.');

assert.equal((await request('GET',sandbox+'/issue',200,member)).eligible,false,'courier order has no pickup code');
await request('POST',sandbox+'/issue-code',409,member,{});
const refill=await request('POST',adjustPath,201,admin,{...stockInput,skuId:shopVariant.id,
 reason:'Synthetic pickup fixture',requestKey:'39700427-68db-4c53-8d81-19e9c2f35d92'});
const stageOrder=await request('POST',market+'/orders',201,member,{warehouseId:marketPoint.id,quotedTotalMinor:shopVariant.priceMinor,
 items:[{skuId:shopVariant.id,quantity:1}],requestKey:'9eec7750-c914-4baa-9766-5a38c3257a34'});
const pickup=market+'/sandbox/orders/'+stageOrder.id,desk=marketAdmin+'/sandbox/issue/'+stageOrder.id;
await request('POST',pickup+'/issue-code',409,member,{});
const stagePlan=await request('POST',pickup+'/plan',201,member,{method:'EVENT',expectedTotalMinor:shopVariant.priceMinor});
await request('POST',pickup+simulate,201,member,{...approval,totalMinor:stagePlan.totalMinor,version:stagePlan.version});
await request('POST',pickup+'/issue-code',404,judge,{});
await request('GET',desk,403,member);
const operatorDesk=market+'/sandbox/desk',operatorOrder=operatorDesk+'/'+stageOrder.id;
const grants=marketAdmin+'/sandbox/issue-grants';
const grantInput={email:'candidate-judge@example.invalid',warehouseId:marketPoint.id,method:'PICKUP'};
await request('GET',operatorDesk,401);
assert.deepEqual(await request('GET',operatorDesk,200,judge),{enabled:false});
await request('GET',operatorOrder,404,judge);
await request('POST',grants,403,judge,grantInput);
const unrelated=await request('POST',grants,201,admin,grantInput);
assert.equal(unrelated.method,'PICKUP');
assert.deepEqual(await request('GET',operatorDesk,200,judge),{enabled:true});
await request('GET',operatorOrder,404,judge);
const matching=await request('POST',grants,201,admin,{...grantInput,method:'EVENT'});
const restricted=await request('GET',operatorOrder,200,judge);
assert.equal(restricted.method,'EVENT');
assert.ok(!['totalMinor','userId','warehouseId','email','pin','pinDigest'].some(key=>key in restricted));
await request('GET',marketAdmin+'/sandbox/stock-report',403,judge);
const preview=await request('GET',desk,200,admin);
assert.equal(preview.method,'EVENT');
assert.equal(preview.items[0].quantity,1);
assert.ok(!('pin' in preview)&&!('userId' in preview));
const oldPin=(await request('POST',pickup+'/issue-code',201,member,{})).pin;
const token=await request('POST',pickup+'/issue-code',201,member,{});
assert.match(token.pin,/^\d{10}$/);
const wrong=oldPin===token.pin?(token.pin[0]==='0'?'1':'0')+token.pin.slice(1):oldPin;
await request('POST',desk,400,admin,{pin:'USD-ID',confirmed:true});
await request('POST',desk,409,admin,{pin:wrong,confirmed:true});
assert.equal((await request('GET',desk,200,admin)).issuedAt,null);
const both=await Promise.all([[desk,admin],[operatorOrder,judge]].map(async([path,bearer])=>await fetch(base+path,{method:'POST',
 headers:{Origin:origin,Authorization:'Bearer '+bearer,'Content-Type':'application/json'},
 body:JSON.stringify({pin:token.pin,confirmed:true}),signal:AbortSignal.timeout(10000),redirect:'error'})));
assert.deepEqual(both.map(response=>response.status).sort(),[201,409]);
assert.ok((await request('GET',pickup+'/issue',200,member)).issuedAt);
assert.ok((await request('GET',market+'/orders/me/'+stageOrder.id,200,member)).issuedAt);
const issueLedger=(await request('GET',marketAdmin+'/inventory/'+refill.inventoryId,200,admin)).items.filter(row=>row.kind==='ISSUE');
assert.equal(issueLedger.length,1);
assert.equal(issueLedger[0].onHandDelta,-1);assert.equal(issueLedger[0].reservedDelta,-1);
await request('POST',pickup+'/issue-code',409,member,{});
await request('PATCH',grants+'/'+matching.id+'/revoke',200,admin,{});
await request('GET',operatorOrder,404,judge);
await request('POST',operatorOrder,404,judge,{pin:token.pin,confirmed:true});
await request('PATCH',grants+'/'+unrelated.id+'/revoke',200,admin,{});
assert.deepEqual(await request('GET',operatorDesk,200,judge),{enabled:false});
console.log('Market desk: explicit point/fulfillment grant, stripped operator view, no stock report access, immediate revoke, shared issue lock.');
console.log('Market pickup simulation: stage-only eligibility, private owner QR/PIN, rotation, double-confirmation race with exactly one stock deduction, no sports mutation.');

const extra=await request('POST',adjustPath,201,admin,{...stockInput,skuId:shopVariant.id,delta:2,
 reason:'Synthetic partial pickup fixture',requestKey:'39700427-68db-4c53-8d81-19e9c2f35d93'});
const partOrder=await request('POST',market+'/orders',201,member,{warehouseId:marketPoint.id,quotedTotalMinor:shopVariant.priceMinor*2,
 items:[{skuId:shopVariant.id,quantity:2}],requestKey:'9eec7750-c914-4baa-9766-5a38c3257a35'});
const part=market+'/sandbox/orders/'+partOrder.id,partDesk=marketAdmin+'/sandbox/issue/'+partOrder.id;
const partPlan=await request('POST',part+'/plan',201,member,{method:'PICKUP',expectedTotalMinor:partOrder.totalMinor});
await request('POST',part+simulate,201,member,{...approval,totalMinor:partPlan.totalMinor,version:partPlan.version});
const partRows=(await request('GET',partDesk,200,admin)).items;
const partCode=await request('POST',part+'/issue-code',201,member,{});
const selection={pin:partCode.pin,confirmed:true,items:[{lineId:partRows[0].id,quantity:1}]};
await request('POST',partDesk,409,admin,{...selection,items:[{lineId:partRows[0].id,quantity:3}]});
const firstIssue=await request('POST',partDesk,201,admin,selection);
assert.deepEqual(firstIssue,{issuedAt:null,partial:true,simulation:true});
await request('POST',partDesk,409,admin,selection);
assert.equal((await request('GET',partDesk,200,admin)).items[0].issuedQuantity,1);
assert.equal((await request('GET',part+'/issue',200,member)).partial,true);
const firstLedger=(await request('GET',marketAdmin+'/inventory/'+extra.inventoryId,200,admin)).items.filter(row=>row.kind==='ISSUE'&&row.orderId===partOrder.id);
assert.equal(firstLedger.length,1);assert.equal(firstLedger[0].reservedAfter,2,'other paid courier reserve and unissued pickup each hold one unit');
const freshPartCode=await request('POST',part+'/issue-code',201,member,{});
const lastIssue=await request('POST',partDesk,201,admin,{pin:freshPartCode.pin,confirmed:true});
assert.ok(lastIssue.issuedAt);assert.equal(lastIssue.partial,false);
const finalLedger=(await request('GET',marketAdmin+'/inventory/'+extra.inventoryId,200,admin)).items.filter(row=>row.kind==='ISSUE'&&row.orderId===partOrder.id);
assert.equal(finalLedger.length,2);
assert.ok(finalLedger.every(row=>row.onHandDelta===-1&&row.reservedDelta===-1));
console.log('Market partial issue: exact quantities, consumed codes require rotation, unissued units remain reserved, separate stock records.');

const returnsPath=part+'/returns',returnAdmin=marketAdmin+'/sandbox/returns';
const returnInput={lineId:partRows[0].id,quantity:1,reason:'Synthetic partial return',
 requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055401'};
await request('POST',returnsPath,404,judge,returnInput);
const preReturn=(await request('GET',productPath,200)).variants.find(item=>item.id===shopVariant.id).points[0].available;
const returned=await request('POST',returnsPath,201,member,returnInput);
assert.equal(returned.creditMinor,shopVariant.priceMinor);
assert.equal((await request('POST',returnsPath,201,member,returnInput)).id,returned.id);
await request('POST',returnsPath,409,member,{...returnInput,quantity:2,
 requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055402'});
const work=returnAdmin+'/'+returned.id;
await request('PATCH',work,403,member,{action:'RECEIVE',revision:returned.revision});
await request('PATCH',work,409,admin,{action:'RESTOCK',revision:returned.revision});
const quarantined=await request('PATCH',work,200,admin,{action:'RECEIVE',revision:returned.revision});
assert.equal(quarantined.state,'QUARANTINED');
const quarantineMovement=(await request('GET',marketAdmin+'/inventory/'+extra.inventoryId,200,admin)).items.find(row=>row.kind==='QUARANTINE');
assert.equal(quarantineMovement.quarantineDelta,1);assert.equal(quarantineMovement.onHandDelta,0);

assert.equal((await request('GET',productPath,200)).variants.find(item=>item.id===shopVariant.id).points[0].available,preReturn);
const refunded=await request('PATCH',work,200,admin,{action:'RESTOCK',revision:quarantined.revision});
assert.equal(refunded.state,'TEST_REFUNDED');
const gradingMovement=(await request('GET',marketAdmin+'/inventory/'+extra.inventoryId,200,admin)).items.find(row=>row.kind==='RETURN_RESTOCK');
assert.equal(gradingMovement.quarantineDelta,-1);assert.equal(gradingMovement.onHandDelta,1);
await request('PATCH',work,409,admin,{action:'RESTOCK',revision:quarantined.revision});
assert.equal((await request('GET',productPath,200)).variants.find(item=>item.id===shopVariant.id).points[0].available,preReturn+1);
const scraps=await request('POST',returnsPath,201,member,{...returnInput,requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055403'});
const damaged=await request('PATCH',returnAdmin+'/'+scraps.id,200,admin,{action:'RECEIVE',revision:scraps.revision});
const scrap=await request('PATCH',returnAdmin+'/'+scraps.id,200,admin,{action:'SCRAP',revision:damaged.revision,reason:'Synthetic defect'});
assert.equal(scrap.disposition,'SCRAP');
assert.equal((await request('GET',productPath,200)).variants.find(item=>item.id===shopVariant.id).points[0].available,preReturn+1);
assert.deepEqual((await request('GET',returnsPath,200,member)).sandboxReturns.map(row=>row.state),['TEST_REFUNDED','TEST_REFUNDED']);
console.log('Market returns: partial credit from frozen sale price, quarantine excluded from available stock, restock once or scrap, no real provider.');

const extraPoint=await request('POST',marketAdmin+'/points',201,admin,{name:'Synthetic second stock point',pickupNote:'Test only',isActive:true});
await request('POST',adjustPath,201,admin,{...stockInput,skuId:shopVariant.id,delta:3,
 reason:'Synthetic transfer stock',requestKey:'39700427-68db-4c53-8d81-19e9c2f35d94'});
const transferDesk=marketAdmin+'/sandbox/transfers';
const transferInput={skuId:shopVariant.id,fromId:marketPoint.id,toId:extraPoint.id,quantity:2,
 reason:'Synthetic warehouse dispatch',requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055404'};
const stockAt=async pointId=>(await request('GET',productPath,200)).variants.find(item=>item.id===shopVariant.id).points.find(row=>row.id===pointId)?.available??0;
const sourceBefore=await stockAt(marketPoint.id);
await request('POST',transferDesk,403,member,transferInput);
await request('POST',transferDesk,409,admin,{...transferInput,quantity:100,requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055405'});
const sent=await request('POST',transferDesk,201,admin,transferInput);
assert.equal(sent.state,'IN_TRANSIT');
assert.equal((await request('POST',transferDesk,201,admin,transferInput)).id,sent.id);
assert.equal(await stockAt(marketPoint.id),sourceBefore-2);
assert.equal(await stockAt(extraPoint.id),0);
const accepted=await request('PATCH',transferDesk+'/'+sent.id,200,admin,{action:'RECEIVE',reason:'Synthetic counted stock'});
await request('PATCH',transferDesk+'/'+sent.id,200,admin,{action:'RECEIVE',reason:'Retry only'});
await request('PATCH',transferDesk+'/'+sent.id,409,admin,{action:'RETURN',reason:'Invalid second direction'});
assert.equal(accepted.state,'RECEIVED');
assert.equal(await stockAt(extraPoint.id),2);
const secondTransfer=await request('POST',transferDesk,201,admin,{...transferInput,quantity:1,requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055406'});
assert.equal(await stockAt(marketPoint.id),sourceBefore-3);
await request('PATCH',transferDesk+'/'+secondTransfer.id,200,admin,{action:'RETURN',reason:'Synthetic undelivered return'});
assert.equal(await stockAt(marketPoint.id),sourceBefore-2);
assert.equal(await stockAt(extraPoint.id),2);
console.log('Market transfers: reserved units stay held, in-transit units not sellable, receipt and return recorded once.');

const coverKey='market-product-'+marketProduct.id+'-6a5294f8-18c0-4191-9d1e-d8d712a7df28';
const coverPath=marketAdmin+'/products/'+marketProduct.id+'/cover';
const photoRoute='/media/public-file/SITE_ASSET/'+coverKey;
const coverInput={targetType:'SITE_ASSET',targetId:coverKey,contentType:'image/png'};
await request('POST','/media/prepare',403,member,coverInput);
const draftCover=await request('POST','/media/prepare',201,admin,coverInput);
assert.ok(draftCover.uploadToken);
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC','base64');
const upload=await fetch(base+'/media/upload',{method:'PUT',headers:{Origin:origin,Authorization:'Bearer '+admin,
 'Content-Type':'image/png','X-Upload-Token':draftCover.uploadToken},body:pixel,signal:AbortSignal.timeout(10000)});
assert.equal(upload.status,200);
await request('GET',photoRoute,404);
await request('GET','/media/public/SITE_ASSET/'+coverKey,403);
const photo=async(path,status,token)=>{
 const res=await fetch(base+path,{headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{})},signal:AbortSignal.timeout(10000)});
 assert.equal(res.status,status,path);
 if(status===200){assert.equal(res.headers.get('content-type'),'image/png');assert.match(res.headers.get('cache-control')??'',/no-store/);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()),pixel);}
};
await photo('/media/private-file/SITE_ASSET/'+coverKey,200,admin);
await request('PATCH',coverPath,200,admin,{assetKey:coverKey});
assert.equal((await request('GET',productPath,200)).coverAssetId,coverKey);
await photo(photoRoute,200);
await request('PATCH',marketAdmin+'/products/'+marketProduct.id,200,admin,{...productPayload,isActive:false});
await request('GET',photoRoute,404);
await request('PATCH',marketAdmin+'/products/'+marketProduct.id,200,admin,productPayload);
await request('PATCH',coverPath,200,admin,{assetKey:null});
await request('GET',photoRoute,404);
console.log('Market product cover: image-only upload, admin preview, published item bound to one exact asset, hidden and removed covers unavailable.');

const reportPath=marketAdmin+'/sandbox/stock-report';
await request('GET',reportPath,403,member);
const warehouseOnly=(await request('GET',reportPath+'?warehouse='+extraPoint.id,200,admin));
assert.equal(warehouseOnly.summary.rows,1);
assert.equal(warehouseOnly.summary.available,2);
assert.equal(warehouseOnly.items[0].warehouse,'Synthetic second stock point');
assert.equal((await request('GET',reportPath+'?warehouse='+extraPoint.id+'&lowAt=0',200,admin)).summary.rows,0);
const stockCsv=await request('GET',reportPath+'/export?warehouse='+extraPoint.id,200,admin);
assert.equal(stockCsv.rows,1);assert.equal(stockCsv.truncated,false);
assert.match(stockCsv.csv,/"Synthetic second stock point"/);
assert.match(stockCsv.csv,/"В карантине"/);
console.log('Market reports: warehouse filters, available stock independent of reserves, low threshold and scoped CSV.');

const supplierUrl=marketAdmin+'/sandbox/suppliers',receiptUrl=marketAdmin+'/sandbox/receiving';
const supplies=await request('POST',supplierUrl,201,admin,{name:'Synthetic supplier',isActive:true});
const lotData={skuId:shopVariant.id,warehouseId:extraPoint.id,supplierId:supplies.id,batchCode:'SYNTHETIC-LOT-1',
 receivedOn:'2026-12-13',quantity:2,unitCostMinor:60000,requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055407'};
await request('POST',receiptUrl,403,member,lotData);
const beforeReceiving=await stockAt(extraPoint.id);
const lot=await request('POST',receiptUrl,201,admin,lotData);
assert.equal(lot.unitCostMinor,60000);
assert.equal(await stockAt(extraPoint.id),beforeReceiving+2);
assert.equal((await request('POST',receiptUrl,201,admin,lotData)).id,lot.id);
await request('POST',receiptUrl,409,admin,{...lotData,requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055408'});
assert.equal(await stockAt(extraPoint.id),beforeReceiving+2,'repeated physical receipt never doubles stock');
assert.ok(!(JSON.stringify(await request('GET',productPath,200))).includes('unitCostMinor'));
await request('PATCH',supplierUrl+'/'+supplies.id,200,admin,{name:'Synthetic supplier',isActive:false});
await request('POST',receiptUrl,404,admin,{...lotData,batchCode:'SYNTHETIC-LOT-2',requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055409'});
console.log('Market lots: supplier, batch, frozen acquisition cost, idempotent receiving, rollback on duplicate, cost never public.');

const countDesk=marketAdmin+'/sandbox/counts';
const countSheet=countDesk+'/'+extraPoint.id+'/'+shopVariant.id;
await request('GET',countSheet,403,member);
const snapshot=(await request('GET',countSheet,200,admin)).stock;
assert.equal(snapshot.onHand,beforeReceiving+2);
const countInput={inventoryId:snapshot.id,version:snapshot.version,expectedOnHand:snapshot.onHand,
 expectedReserved:snapshot.reserved,countedOnHand:snapshot.onHand-1,reason:'Synthetic counted stock variance',
 requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055410'};
await request('POST',countDesk,403,member,countInput);
const counted=await request('POST',countDesk,201,admin,countInput);
assert.equal((await request('POST',countDesk,201,admin,countInput)).id,counted.id);
await request('POST',countDesk,409,admin,{...countInput,requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055411'});
const synced=await request('GET',countSheet,200,admin);
assert.equal(synced.stock.onHand,snapshot.onHand-1);
assert.equal(synced.stock.reserved,snapshot.reserved);
assert.equal(synced.counts.length,1);
await request('POST',countDesk,201,admin,{...countInput,version:synced.stock.version,
 expectedOnHand:synced.stock.onHand,countedOnHand:synced.stock.onHand,requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055412'});
const agreed=await request('GET',countSheet,200,admin);
assert.equal(agreed.counts.length,2);
assert.ok(agreed.counts.some(row=>row.countedOnHand===row.expectedOnHand));
assert.equal((await request('GET',marketAdmin+'/inventory/'+snapshot.id,200,admin)).items.filter(row=>row.kind==='CYCLE_COUNT').length,1);
const competingCounts=await Promise.all([0,1].map(offset=>fetch(base+countDesk,{
 method:'POST',headers:{Origin:origin,Authorization:'Bearer '+admin,'Content-Type':'application/json'},
 body:JSON.stringify({...countInput,version:agreed.stock.version,expectedOnHand:agreed.stock.onHand,
  countedOnHand:agreed.stock.onHand+1+offset,requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa05541'+(3+offset)}),
 signal:AbortSignal.timeout(10000),redirect:'error',
})));
assert.deepEqual(competingCounts.map(response=>response.status).sort(),[201,409],'same snapshot may only be reconciled once');
const afterRace=await request('GET',countSheet,200,admin);
assert.equal(afterRace.stock.reserved,snapshot.reserved);
assert.equal(afterRace.counts.length,3);
assert.equal((await request('GET',marketAdmin+'/inventory/'+snapshot.id,200,admin)).items.filter(row=>row.kind==='CYCLE_COUNT').length,2);
console.log('Market cycle count: parallel updates serialize, stale counts conflict, retries replay, zero variance leaves no movement, reserve unchanged.');

const courierDesk=marketAdmin+'/sandbox/shipments',courierWork=courierDesk+'/'+sandboxOrder.id;
const courierMine=sandbox+'/shipment';
await request('GET',courierDesk+'?state=AWAITING',403,judge);
await request('GET',courierMine,404,judge);
const waiting=await request('GET',courierMine,200,member);
assert.equal(waiting.courier,true);assert.equal(waiting.shipment,null);
const beforeSend=(await request('GET',reportPath+'?warehouse='+marketPoint.id,200,admin)).items.find(row=>row.skuId===shopVariant.id);
const initialPresent=(await request('GET',courierDesk+'?state=AWAITING',200,admin)).items.find(row=>row.id===sandboxOrder.id);
assert.ok(initialPresent);
assert.ok(!['email','address','userId','totalMinor'].some(key=>key in initialPresent));
const courierAction=(action,revision,suffix)=>({action,revision,requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa05542'+suffix});
await request('PATCH',courierWork,409,admin,courierAction('SEND',0,1));
const pack=(await request('PATCH',courierWork,200,admin,courierAction('PACK',0,2))).shipment;
assert.equal(pack.state,'PACKED');
assert.match(pack.trackingCode,/^USD-TST-[A-F0-9]{12}$/);
assert.equal((await request('GET',courierMine,200,member)).shipment.trackingCode,pack.trackingCode);
const send=courierAction('SEND',1,3);
assert.equal((await request('PATCH',courierWork,200,admin,send)).shipment.state,'SENT');
assert.equal((await request('PATCH',courierWork,200,admin,send)).shipment.state,'SENT');
await request('PATCH',courierWork,409,admin,courierAction('SEND',1,4));
const afterSend=(await request('GET',reportPath+'?warehouse='+marketPoint.id,200,admin)).items.find(row=>row.skuId===shopVariant.id);
assert.equal(afterSend.onHand,beforeSend.onHand-1);
assert.equal(afterSend.reserved,beforeSend.reserved-1);
assert.equal(afterSend.available,beforeSend.available);
const courierLine=(await request('GET',sandbox+'/returns',200,member)).lines[0];
assert.equal(courierLine.issuedQuantity,0,'a dispatched parcel is not delivered yet');
const claim={lineId:courierLine.id,quantity:1,reason:'Synthetic delivered parcel return',requestKey:'0c82669f-e7ca-43d3-83ea-0a6efa055425'};
await request('POST',sandbox+'/returns',409,member,claim);
assert.equal((await request('PATCH',courierWork,200,admin,courierAction('DELIVER',2,6))).shipment.state,'DELIVERED');
assert.ok((await request('GET',market+'/orders/me/'+sandboxOrder.id,200,member)).deliveredAt);
assert.equal((await request('POST',sandbox+'/returns',201,member,claim)).state,'REQUESTED');
const courierLedger=(await request('GET',marketAdmin+'/inventory/'+refill.inventoryId,200,admin)).items.filter(row=>row.kind==='COURIER_SEND');
assert.equal(courierLedger.length,1);assert.equal(courierLedger[0].onHandDelta,-1);assert.equal(courierLedger[0].reservedDelta,-1);
console.log('Market courier simulation: pack holds reserve, dispatch books once with stable synthetic tracking, delivery unlocks return, no address or provider.');

const settlementDesk=marketAdmin+'/sandbox/settlement';
await request('GET',settlementDesk,403,judge);
const financial=await request('GET',settlementDesk,200,admin);
assert.equal(financial.simulation,true);
assert.equal(financial.timeZone,'Europe/Moscow');
assert.ok(financial.totals.approved>=3);
assert.equal(financial.totals.declined,1);
assert.equal(financial.totals.refunds,2,'a merely requested refund is not a reconciliation event');
assert.equal(financial.totals.netTestMinor,financial.totals.grossMinor-financial.totals.refundMinor);
assert.equal(financial.totals.grossMinor,financial.daily.reduce((sum,row)=>sum+row.grossMinor,0));
assert.ok(!JSON.stringify(financial).includes('example.invalid'));
const settledCsv=await request('GET',settlementDesk+'/export?from='+financial.from+'&to='+financial.to,200,admin);
assert.equal(settledCsv.rows,financial.daily.length);
assert.match(settledCsv.csv,/Одобрено \(тест\)/);
await request('GET',settlementDesk+'?from=2026-02-31&to='+financial.to,400,admin);
console.log('Market synthetic reconciliation: approved payments, declines and posted returns remain distinct; requested returns and sport payments are excluded.');
