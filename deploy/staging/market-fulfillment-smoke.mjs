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
const merchandise=await request('POST',marketAdmin+'/products',201,admin,{
 title:'Synthetic courier merch',description:'Fixture only',category:'CLOTHING',isActive:true});
const shopVariant=await request('POST',marketAdmin+'/products/'+merchandise.id+'/variants',201,admin,{
 code:'SYNTHETIC-COURIER-ONLY',variant:'Чёрная · M',priceMinor:180000,isActive:true});
const marketPoint=await request('POST',marketAdmin+'/points',201,admin,{name:'Synthetic courier stock',pickupNote:'Test only',isActive:true});
const refill=await request('POST',marketAdmin+'/adjust',201,admin,{warehouseId:marketPoint.id,skuId:shopVariant.id,
 delta:2,reason:'Synthetic shipping fixture',requestKey:'39700427-68db-4c53-8d81-19e9c2f35d96'});
const offer=(await request('GET',market+'/catalog/'+merchandise.id,200)).variants.find(item=>item.id===shopVariant.id);
assert.equal(offer.priceMinor,180000,'a SKU mutation returns only its id, so use the published quote');
const sandboxOrder=await request('POST',market+'/orders',201,member,{warehouseId:marketPoint.id,quotedTotalMinor:offer.priceMinor,
 items:[{skuId:shopVariant.id,quantity:1}],requestKey:'9eec7750-c914-4baa-9766-5a38c3257a43'});
const sandbox=market+'/sandbox/orders/'+sandboxOrder.id;
const quote=(await request('GET',sandbox,200,member)).options.find(item=>item.method==='COURIER'&&item.destination==='DEMO_CITY');
const plan=await request('POST',sandbox+'/plan',201,member,{method:'COURIER',destination:'DEMO_CITY',expectedTotalMinor:quote.totalMinor});
const approved=await request('POST',sandbox+'/simulate',201,member,{status:'APPROVE',confirmed:true,currency:'RUB',totalMinor:plan.totalMinor,
 version:plan.version,requestKey:'2194a2bb-a791-4a0f-8b5d-72c11d964aab'});
const reportPath=marketAdmin+'/sandbox/stock-report';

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
const ownerOrderPath=market+'/orders/me/'+sandboxOrder.id;
const ownerOrder=await request('GET',ownerOrderPath,200,member);
assert.ok(ownerOrder.deliveredAt);
assert.equal(ownerOrder.totalMinor,offer.priceMinor,'frozen goods still match the reserved lines');
assert.deepEqual(ownerOrder.testPayment,{method:'COURIER',locationLabel:plan.locationLabel,goodsMinor:offer.priceMinor,
 feeMinor:plan.feeMinor,totalMinor:approved.totalMinor,currency:approved.currency,approvedAt:approved.createdAt});
assert.ok(ownerOrder.testPayment.feeMinor>0);
assert.ok(!['checkout','userId','customerEmail','events'].some(key=>key in ownerOrder));
await request('GET',ownerOrderPath,404,judge);
console.log('Market buyer history: owner sees frozen goods plus approved simulated delivery fee and timestamp after reload; no internal payment ids and no access from another user.');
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

const demandPath=settlementDesk+'/demand';
await request('GET',demandPath,403,judge);
const demand=await request('GET',demandPath+'?from='+financial.from+'&to='+financial.to,200,admin);
assert.equal(demand.simulation,true);
assert.equal(demand.timeZone,'Europe/Moscow');
assert.equal(demand.paidOrders,financial.totals.approved,'test payments count once, declines do not count');
assert.ok(demand.knownBuyers>=1&&demand.knownBuyers<=demand.paidOrders);
assert.ok(demand.repeatBuyers>=1&&demand.repeatBuyers<=demand.knownBuyers);
assert.ok(demand.converted>0&&demand.reservations>=demand.converted+demand.awaiting);
assert.equal(demand.conversionPct,Math.round(demand.converted*1000/demand.reservations)/10);
assert.ok(!/userId|checkoutId|example\.invalid/.test(JSON.stringify(demand)));
const absent=await request('GET',demandPath+'?from=2020-01-01&to=2020-01-01',200,admin);
assert.equal(absent.reservations,0);
assert.equal(absent.conversionPct,null);assert.equal(absent.repeatPct,null);
console.log('Market demand report: reserve-to-approval cohort, repeat purchasing accounts, anonymous aggregates and empty-period rates.');
