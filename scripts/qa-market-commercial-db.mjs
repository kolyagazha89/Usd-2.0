import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { MarketCommercialPaymentService } from '../backend/src/market/market-commercial-payment.service.ts';
import { MarketProviderPreviewService,marketProviderPreviewEnabled } from '../backend/src/market/market-provider-preview.service.ts';
import { MarketDeliveryPreviewService } from '../backend/src/market/market-delivery-preview.service.ts';
import { MarketFiscalQueueService } from '../backend/src/market/market-fiscal-queue.service.ts';
import { MarketYooKassa } from '../backend/src/market/market-yookassa.ts';
import { PrismaClient } from '../backend/src/generated/prisma/client.ts';

const require = createRequire(new URL('../backend/package.json', import.meta.url));
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');
// Run only against a disposable PostgreSQL instance; never use DATABASE_URL.
const connectionString = process.env.USD_MARKET_TEST_DATABASE_URL;
const url = new URL(connectionString ?? 'postgresql://invalid/');
assert.equal(url.protocol, 'postgresql:');
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/usd_market_test');
assert.equal(url.search, '');
const schema = 'market_qa_' + randomUUID().replaceAll('-', '');
const admin = new Pool({ connectionString, max: 1 });
await admin.query(`CREATE SCHEMA "${schema}"`);
const pool = new Pool({ connectionString, options: `-c search_path=${schema}`, max: 4 });
const db = new PrismaClient({ adapter: new PrismaPg(pool, { schema }) });
process.env.USD_SYNTHETIC_CANDIDATE = 'true';
try {
await pool.query(`
CREATE TYPE "MarketOrderState" AS ENUM ('HELD', 'CANCELLED', 'EXPIRED', 'TEST_PAID');
CREATE TABLE "User" (id text PRIMARY KEY, email text, "emailVerifiedAt" timestamptz, "updatedAt" timestamp NOT NULL DEFAULT now());
CREATE TABLE "MarketOrderLine" (id text PRIMARY KEY, "orderId" text, "skuCode" text, title text, variant text, "priceMinor" int, quantity int, "issuedQuantity" int);
INSERT INTO "User" VALUES ('buyer','buyer@example.test',now());
CREATE TABLE "MarketWarehouse" (id text PRIMARY KEY, name text NOT NULL, "isActive" boolean NOT NULL);
CREATE TABLE "MarketOrder" (id text PRIMARY KEY, "userId" text, "warehouseId" text, state "MarketOrderState", currency text, "totalMinor" int, "expiresAt" timestamptz);
CREATE TABLE "MarketSandboxCheckout" (id text PRIMARY KEY, "orderId" text);
CREATE TABLE "SiteSettings" (id text PRIMARY KEY, market jsonb, navigation jsonb DEFAULT '{}', "updatedAt" timestamp NOT NULL DEFAULT now());
INSERT INTO "MarketWarehouse" VALUES ('warehouse', 'Склад', true);
INSERT INTO "SiteSettings" (id,market) VALUES ('default', '{"paymentProvider":"YOOKASSA"}');
INSERT INTO "MarketOrder" SELECT id,'buyer','warehouse',state::"MarketOrderState",'RUB',175000,now()+interval '10 minutes'
FROM (VALUES ('valid','HELD'), ('late','HELD'), ('cancel','HELD'), ('synthetic','TEST_PAID'), ('closed','HELD'), ('checkout-flow','HELD'), ('retry-flow','HELD'), ('pause-flow','HELD'), ('fiscal-flow','HELD'), ('provider-preview','HELD'), ('provider-late','HELD'), ('delivery-preview','HELD')) d(id,state);
INSERT INTO "MarketOrderLine" VALUES ('fiscal-line','fiscal-flow','FISCAL-M','Футболка','M',87500,2,2),
  ('preview-line','provider-preview','FISCAL-M','Футболка','M',175000,1,0),
  ('preview-late-line','provider-late','FISCAL-M','Футболка','M',175000,1,0),
  ('delivery-line','delivery-preview','FISCAL-M','Футболка','M',175000,1,0);
`);
await pool.query(await readFile(new URL('../backend/prisma/migrations/20261215054000_market_commercial_payment_attempts/migration.sql', import.meta.url), 'utf8'));
await pool.query(await readFile(new URL('../backend/prisma/migrations/20261215063500_market_fiscal_registration/migration.sql', import.meta.url), 'utf8'));
await pool.query(await readFile(new URL('../backend/prisma/migrations/20261215070500_market_fiscal_outbox/migration.sql', import.meta.url), 'utf8'));
await pool.query(await readFile(new URL('../backend/prisma/migrations/20261215083500_market_delivery_preview/migration.sql', import.meta.url), 'utf8'));
const service = new MarketCommercialPaymentService(db);
const start = (orderId, patch = {}) => service.begin({orderId,buyerId:'buyer',method:'PICKUP',eventId:null,expectedTotalMinor:175000,shopId:'42',test:true,...patch});
const provider = (attempt, id, status='succeeded', patch={}) => new MarketYooKassa('42','fake','https://app.usd-russia.ru',async () =>
  Response.json({ id,status,paid:status==='succeeded',test:true,amount:{value:'1750.00',currency:'RUB'},recipient:{account_id:'42'},
    metadata:{market_order_id:attempt.orderId,market_attempt_id:attempt.id},...patch }));
  const checkoutInput = (orderId) => ({
    orderId, buyerId:'buyer', method:'PICKUP', eventId:null, expectedTotalMinor:175000, shopId:'42', test:true,
  });
  const calls = [];
  let finalStatus = 'pending';
  let attemptId;
  let orderId;
  const setPause = (paused) => db.siteSettings.update({
    where:{id:'default'}, data:{market:{paymentProvider:'YOOKASSA',storefrontPaused:paused}}, select:{id:true},
  });
  const paymentUrl = 'https://yoomoney.ru/api-pages/v2/payment-confirm/epl?order=market-qa';
  const client = new MarketYooKassa('42','fake','https://app.usd-russia.ru',async (url, request) => {
    const key = new Headers(request.headers).get('Idempotence-Key');
    calls.push({ method:request.method, key, url, body:request.body });
    if (request.method==='POST') {
      const metadata = JSON.parse(String(request.body)).metadata;
      attemptId = metadata.market_attempt_id;
      orderId = metadata.market_order_id;
      assert.equal(key,attemptId);
      assert.equal((await db.marketCommercialPayment.findUnique({where:{id:attemptId}})).state,'OPEN');
      if (orderId==='retry-flow' && calls.filter(call=>call.key===key).length===1) throw Error('lost response');
      if (orderId==='pause-flow') await setPause(true);
    }
    return Response.json({ id:orderId+'-provider', status:finalStatus, paid:finalStatus==='succeeded', test:true,
      amount:{value:'1750.00',currency:'RUB'}, recipient:{account_id:'42'},
      metadata:{market_order_id:orderId,market_attempt_id:attemptId},
      ...(finalStatus==='pending'?{confirmation:{type:'redirect',confirmation_url:paymentUrl}}:{}),
    });
  });
  await assert.rejects(service.checkout(checkoutInput('retry-flow'),client));
  const resumed = await service.checkout(checkoutInput('retry-flow'),client);
  assert.equal(resumed.confirmationUrl,paymentUrl);
  assert.equal(calls[0].key,calls[1].key); assert.equal(calls[0].body,calls[1].body);
  const retryPending = await service.checkout(checkoutInput('retry-flow'),client);
  assert.equal(retryPending.confirmationUrl,paymentUrl);
  assert.equal(calls.at(-1).method,'GET');
  const first = await service.checkout(checkoutInput('checkout-flow'),client);
  assert.equal(first.state,'PENDING'); assert.equal(first.confirmationUrl,paymentUrl);
  finalStatus = 'succeeded';
  const settled = await service.checkout(checkoutInput('checkout-flow'),client);
  assert.equal(settled.state,'SUCCEEDED'); assert.equal(settled.confirmationUrl,null);
  const requestsAtSettlement = calls.length;
  assert.equal((await service.checkout(checkoutInput('checkout-flow'),client)).state,'SUCCEEDED');
  assert.equal(calls.length,requestsAtSettlement);
  finalStatus = 'pending';
  const pausedDuringRequest = await service.checkout(checkoutInput('pause-flow'),client);
  assert.equal(pausedDuringRequest.state,'PENDING');
  assert.equal(pausedDuringRequest.confirmationUrl,null);
  await assert.rejects(service.checkout(checkoutInput('pause-flow'),client),{status:409});
  await setPause(false);
  assert.equal((await service.checkout(checkoutInput('pause-flow'),client)).confirmationUrl,paymentUrl);

  const fiscalQueue = new MarketFiscalQueueService(db);
  const fiscalInput = { ...checkoutInput('fiscal-flow'), fiscalProfile: { 'FISCAL-M': { vatCode: 1, marking: 'UNMARKED' } } };
  const frozen = (await service.begin(fiscalInput)).attempt;
  await db.user.update({where:{id:'buyer'},data:{email:'other@example.test'},select:{id:true}});
  let sentReceipt;
  const fiscalClient = new MarketYooKassa('42','fake','https://app.usd-russia.ru',async (_url, request) => {
    sentReceipt = JSON.parse(String(request.body)).receipt;
    return Response.json({ id:'fiscal-pay',status:'succeeded',paid:true,test:true,amount:{value:'1750.00',currency:'RUB'},
      recipient:{account_id:'42'},metadata:{market_order_id:'fiscal-flow',market_attempt_id:frozen.id},
      receipt_registration:'succeeded' });
  });
  assert.equal((await service.checkout(fiscalInput,fiscalClient)).state,'SUCCEEDED');
  assert.equal(sentReceipt.customer.email,'buyer@example.test');
  assert.equal(sentReceipt.items[0].quantity,2);
  assert.deepEqual(sentReceipt.items[0].amount,{value:'875.00',currency:'RUB'});

  const issue = { attemptId:frozen.id, handoffKey:'issue-1', lines:[{lineId:'fiscal-line',quantity:1}], expectedMinor:87500 };
  const [queued, queueReplay] = await Promise.all([fiscalQueue.enqueueHandoff(issue),fiscalQueue.enqueueHandoff(issue)]);
  assert.equal(queued.id,queueReplay.id);
  const [one,two] = await Promise.all([fiscalQueue.claim(),fiscalQueue.claim()]);
  const claim = one ?? two; assert.ok(claim); assert.ok(one===null||two===null);
  assert.equal(claim.id,queued.id); assert.equal(claim.action,'CREATE');
  await pool.query(`UPDATE "MarketFiscalOutbox" SET "leaseUntil"=now()-interval '1 sec' WHERE id=$1`,[queued.id]);
  const recovered=await fiscalQueue.claim();
  assert.equal(recovered.id,queued.id); assert.notEqual(recovered.leaseToken,claim.leaseToken);
  assert.deepEqual(recovered.payload,claim.payload);
  assert.equal(await fiscalQueue.finish(claim.id,claim.leaseToken,{status:'REGISTERED',receiptId:'fiscal-receipt'}),false);
  assert.equal(await fiscalQueue.finish(recovered.id,recovered.leaseToken,{status:'REGISTERED',receiptId:'fiscal-receipt'}),true);
  const second = await fiscalQueue.enqueueHandoff({...issue,handoffKey:'issue-2'});
  await assert.rejects(fiscalQueue.enqueueHandoff({...issue,handoffKey:'issue-3'}),{status:409});
  assert.equal(await db.marketFiscalOutbox.count(),2);
  const fiscalCalls = [];
  const receiptClient = new MarketYooKassa('42','fake','https://app.usd-russia.ru',async (url, request) => {
    fiscalCalls.push(request.method);
    if (request.method==='POST') {
      assert.equal(url,'https://api.yookassa.ru/v3/receipts');
      assert.equal(new Headers(request.headers).get('Idempotence-Key'),second.id);
      assert.equal(JSON.parse(String(request.body)).customer.email,'buyer@example.test');
    } else assert.equal(url,'https://api.yookassa.ru/v3/receipts/second-receipt');
    return Response.json({ id:'second-receipt',type:'payment',payment_id:'fiscal-pay',
      status:request.method==='POST'?'pending':'succeeded' });
  });
  assert.equal(await fiscalQueue.processOne(receiptClient),true);
  assert.equal(await fiscalQueue.processOne(receiptClient),false);
  await pool.query(`UPDATE "MarketFiscalOutbox" SET "availableAt"=now()-interval '1 sec' WHERE id=$1`,[second.id]);
  assert.equal(await fiscalQueue.processOne(receiptClient),true);
  assert.equal((await db.marketFiscalOutbox.findUnique({where:{id:second.id}})).state,'REGISTERED');
  assert.equal(await fiscalQueue.processOne(receiptClient),false);
  assert.deepEqual(fiscalCalls,['POST','GET']);

  const [a,replay] = await Promise.all([start('valid'), start('valid')]);
  assert.equal(a.action,'CREATE'); assert.equal(a.attempt.id,replay.attempt.id);
  assert.equal(await db.marketCommercialPayment.count({where:{orderId:'valid'}}),1);
  await assert.rejects(start('valid',{buyerId:'different'}),{status:404});
  await assert.rejects(start('valid',{test:false}),{status:404});
  const requestsBeforeOutsideLabAttempt = calls.length;
  delete process.env.USD_SYNTHETIC_CANDIDATE;
  try {
    await assert.rejects(service.checkout({ ...checkoutInput('retry-flow'), test:false },client),{status:404});
    assert.equal(calls.length,requestsBeforeOutsideLabAttempt);
  } finally { process.env.USD_SYNTHETIC_CANDIDATE = 'true'; }
  await assert.rejects(start('valid',{expectedTotalMinor:1}),{status:409});
  await assert.rejects(start('synthetic'),{status:409});
  await assert.rejects(db.marketCommercialPayment.create({ data:{ ...a.attempt, id:'would-duplicate' } }), {code:'P2002'});
  const pending = await service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay','pending'));
  assert.equal(pending.state,'PENDING'); assert.equal((await start('valid')).action,'READ');
  await assert.rejects(service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay','succeeded',{amount:{value:'1.00',currency:'RUB'}})));
  const [paid, repeated] = await Promise.all([
    service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay')),
    service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay')),
  ]);
  assert.deepEqual(repeated.verifiedAt,paid.verifiedAt);
  assert.equal(paid.state,'SUCCEEDED');
  assert.equal(paid.receiptRegistration,null);
  const fiscalPending = await service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay','succeeded',{receipt_registration:'pending'}));
  assert.equal(fiscalPending.receiptRegistration,'PENDING');
  const fiscalDone = await service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay','succeeded',{receipt_registration:'succeeded'}));
  assert.equal(fiscalDone.receiptRegistration,'REGISTERED');
  const stale = await service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay','pending'));
  assert.equal(stale.state,'SUCCEEDED'); assert.equal(stale.receiptRegistration,'REGISTERED'); assert.deepEqual(stale.verifiedAt,paid.verifiedAt);
  assert.equal((await db.marketOrder.findUnique({where:{id:'valid'},select:{state:true}})).state,'PAID');
  const late = (await start('late')).attempt;
  await db.marketOrder.update({where:{id:'late'},data:{state:'EXPIRED'},select:{id:true}});
  assert.equal((await service.reconcile(late.id,'late-pay',provider(late,'late-pay'))).state,'LATE_SUCCESS');
  assert.equal((await db.marketOrder.findUnique({where:{id:'late'},select:{state:true}})).state,'EXPIRED');
  const aborted = (await start('cancel')).attempt;
  await service.reconcile(aborted.id,'aborted-pay',provider(aborted,'aborted-pay','canceled'));
  assert.notEqual((await start('cancel')).attempt.id,aborted.id);
  await db.siteSettings.update({where:{id:'default'},data:{market:{paymentProvider:'YOOKASSA',storefrontPaused:true}},select:{id:true}});
  await assert.rejects(start('closed'),{status:409});
  assert.equal((await service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay'))).state,'SUCCEEDED');
  assert.equal((await db.marketOrder.findUnique({where:{id:'synthetic'},select:{state:true}})).state,'TEST_PAID');
  await setPause(false);
  const preview = new MarketProviderPreviewService(db,service);
  const actor = {sub:'buyer',role:'PARTICIPANT'};
  const previewInput = {method:'PICKUP',eventId:null,expectedTotalMinor:175000};
  await assert.rejects(preview.view(actor,'provider-preview'),{status:404});
  process.env.USD_MARKET_PROVIDER_PREVIEW='true';
  process.env.USD_MARKET_PILOT_ENABLED='true';
  process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='true';
  assert.equal(marketProviderPreviewEnabled(),true);
  assert.equal(marketProviderPreviewEnabled({...process.env,USD_VENUE_LAN_MODE:'true'}),false);
  await assert.rejects(preview.view({...actor,sub:'foreign'},'provider-preview'),{status:404});
  await assert.rejects(preview.start(actor,'provider-preview',{...previewInput,expectedTotalMinor:1}),{status:409});
  assert.equal((await preview.view(actor,'provider-preview')).state,'NOT_STARTED');
  const pendingPreview = await preview.start(actor,'provider-preview',previewInput);
  assert.equal(pendingPreview.state,'PENDING');
  assert.equal(pendingPreview.canResolve,true);
  assert.equal(JSON.stringify(pendingPreview).includes('http'),false);
  assert.equal((await preview.resolve(actor,'provider-preview','DECLINE')).state,'CANCELED');
  assert.equal((await preview.start(actor,'provider-preview',previewInput)).state,'PENDING');
  const confirmedPreview = await preview.resolve(actor,'provider-preview','APPROVE');
  assert.equal(confirmedPreview.state,'SUCCEEDED');
  assert.equal(confirmedPreview.receipt,'REGISTERED');
  assert.deepEqual(await preview.view(actor,'provider-preview'),confirmedPreview);
  await preview.start(actor,'provider-late',previewInput);
  await db.marketOrder.update({where:{id:'provider-late'},data:{state:'EXPIRED'},select:{id:true}});
  const latePreview = await preview.resolve(actor,'provider-late','APPROVE');
  assert.equal(latePreview.state,'LATE_SUCCESS');
  assert.equal(latePreview.orderState,'EXPIRED');
  const delivery = new MarketDeliveryPreviewService(db);
  const deliverySetup={originCityCode:270,packages:[{skuCode:'FISCAL-M',weightGrams:650,lengthCm:30,widthCm:20,heightCm:10}]};
  const storeDelivery = (extra={})=>db.siteSettings.update({where:{id:'default'},data:{market:{deliverySetup,paymentProvider:'YOOKASSA',...extra}},select:{id:true}});
  await assert.rejects(delivery.view(actor,'delivery-preview'),{status:404});
  process.env.USD_MARKET_DELIVERY_PREVIEW='true';
  await storeDelivery();
  await assert.rejects(delivery.view({...actor,sub:'foreign'},'delivery-preview'),{status:404});
  const options = await delivery.view(actor,'delivery-preview');
  assert.equal(options.quote,null);
  await Promise.all(options.points.map(({pointCode})=>delivery.select(actor,'delivery-preview',pointCode)));
  assert.equal(await db.marketDeliveryPreview.count({where:{orderId:'delivery-preview'}}),1);
  const saved = await delivery.view(actor,'delivery-preview');
  assert.ok([207000,219000].includes(saved.quote.totalMinor));
  assert.equal(saved.quote.goodsMinor,175000);
  assert.equal((await db.marketOrder.findUnique({where:{id:'delivery-preview'},select:{state:true,totalMinor:true}})).totalMinor,175000);
  assert.equal(await db.marketCommercialPayment.count({where:{orderId:'delivery-preview'}}),0);
  await assert.rejects(delivery.confirm(actor,'delivery-preview','outdated',saved.quote.totalMinor),{status:409});
  await assert.rejects(delivery.confirm(actor,'delivery-preview',saved.quote.revision,saved.quote.totalMinor-1),{status:409});
  const confirmation=await delivery.confirm(actor,'delivery-preview',saved.quote.revision,saved.quote.totalMinor);
  assert.equal(confirmation.selection.confirmed,true);
  assert.deepEqual((await delivery.view(actor,'delivery-preview')).selection,confirmation.selection);
  assert.equal((await preview.view(actor,'delivery-preview')).canStart,false);
  await assert.rejects(preview.start(actor,'delivery-preview',previewInput),{status:409});
  assert.equal(await db.marketCommercialPayment.count({where:{orderId:'delivery-preview'}}),0);
  assert.equal((await delivery.clear(actor,'delivery-preview',saved.quote.revision)).selection,null);
  assert.equal((await preview.view(actor,'delivery-preview')).canStart,true);
  await delivery.select(actor,'delivery-preview',saved.quote.pointCode);
  const priorFetch=globalThis.fetch;
  try {
    Object.assign(process.env,{USD_MARKET_CDEK_EDU_PREVIEW:'true',USD_MARKET_CDEK_EDU_ACCOUNT:'fixture',USD_MARKET_CDEK_EDU_SECRET:'fixture'});
    const configured={...deliverySetup,cdekTariffCode:136,cdekEduPoint:{cityCode:44,pointCode:'PVZ-44'}};
    await storeDelivery({deliverySetup:configured});
    const seen=[];
    globalThis.fetch=async (url,req)=>{
      if(!url.startsWith('https://api.edu.cdek.ru/v2/'))throw new Error('Unplanned carrier host');
      const path=new URL(url).pathname;
      seen.push(path);
      if(path.endsWith('/oauth/token'))return Response.json({access_token:'fixture-token'});
      if(path.endsWith('/deliverypoints'))return Response.json([{code:'PVZ-44',type:'PVZ',is_handout:true,
       location:{city_code:44,country_code:'RU',address_full:'Учебный адрес'}}]);
      assert.equal(path,'/v2/calculator/tariff');
      const body=JSON.parse(req.body);
      assert.deepEqual(Object.keys(body),['type','lang','tariff_code','from_location','to_location','packages']);
      await storeDelivery({deliverySetup:{...configured,cdekTariffCode:137}});
      return Response.json({currency:'RUB',delivery_sum:425,total_sum:510,calendar_min:8,calendar_max:14});
    };
    await assert.rejects(delivery.select(actor,'delivery-preview','PREVIEW-CDEK'),{status:409});
    assert.equal(seen.length,3);
    globalThis.fetch=async (url)=>{
      const path=new URL(url).pathname;
      if(path.endsWith('/oauth/token'))return Response.json({access_token:'fixture-token'});
      if(path.endsWith('/deliverypoints'))return Response.json([{code:'PVZ-44',type:'PVZ',is_handout:true,
       location:{city_code:44,country_code:'RU',address_full:'Учебный адрес'}}]);
      assert.equal(path,'/v2/calculator/tariff');
      return Response.json({currency:'RUB',delivery_sum:425,total_sum:510,calendar_min:8,calendar_max:14});
    };
    const eduQuote=(await delivery.select(actor,'delivery-preview','PREVIEW-CDEK')).quote;
    assert.equal(eduQuote.source,'CDEK_EDU');
    const edu=(await delivery.confirm(actor,'delivery-preview',eduQuote.revision,eduQuote.totalMinor)).selection;
    assert.equal(edu.feeMinor,51000);
    assert.deepEqual((await delivery.view(actor,'delivery-preview')).selection,edu);
    await delivery.clear(actor,'delivery-preview',edu.revision);
    console.log('CDEK EDU checkout PostgreSQL smoke passed: mocked transport outside database lock, changed tariff rejected, quote and confirmation preserved.');
  } finally {
    globalThis.fetch=priorFetch;
    for(const k of ['USD_MARKET_CDEK_EDU_PREVIEW','USD_MARKET_CDEK_EDU_ACCOUNT','USD_MARKET_CDEK_EDU_SECRET'])delete process.env[k];
  }
  await storeDelivery({storefrontPaused:true});
  assert.equal((await delivery.view(actor,'delivery-preview')).quote,null);
  await assert.rejects(delivery.select(actor,'delivery-preview',options.points[0].pointCode),{status:409});
  await storeDelivery();
  await db.marketOrder.update({where:{id:'delivery-preview'},data:{expiresAt:new Date(0)},select:{id:true}});
  assert.equal((await delivery.view(actor,'delivery-preview')).quote,null);
  console.log('Delivery preview PostgreSQL smoke passed: one private quote under parallel writes, exact revision and total, block pickup payment until clearing, pause and expiry, unchanged order and no payments.');
  console.log('Commercial PostgreSQL smoke passed: ownership, concurrent retries and confirmations, uniqueness, mismatch, expiry, stale response, canceled retry, pause, synthetic isolation.');
} finally {
  await db.$disconnect();
  if (!pool.ended) await pool.end();
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  await admin.end();
}
