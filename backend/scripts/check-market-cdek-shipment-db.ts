/** Explicit isolated PostgreSQL integration test. No production settings, carrier account, live network, purchases or shipment. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {assessCancellation,cancellationOrder} from '../src/market/market-paid-cancellation.service';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { acceptCdekPreview } from '../src/market/delivery/accepted-delivery';
import {
  createCdekSandboxShipment,
  reconcileCdekSandboxShipment,
  readCdekSandboxShipment,
  assertNoCdekDispatch,
} from '../src/market/delivery/cdek-shipment';
import {
  CdekSandboxDispatch,
  type ShipmentRequest,
} from '../src/market/delivery/cdek-shipment-wire';
import { createOrderPreview } from '../src/market/delivery/order-preview.module';
import {readActions,startAction,downloadWaybill,bindWaybill,reconcileRemoval} from '../src/market/delivery/cdek-shipment-actions';
import {CdekWaybillWire} from '../src/market/delivery/cdek-waybill-wire';
async function run() {
  const value = process.env.USD_MARKET_CDEK_SHIPMENT_TEST_DATABASE_URL;
  if (!value) throw new Error('Temporary test DB required');
  const url = new URL(value);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['127.0.0.1', 'localhost'].includes(url.hostname) ||
    url.pathname !== '/usd_market_cdek_shipment_test' ||
    url.search ||
    url.hash
  )
    throw new Error('Refusing non-local or non-test DB');
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url.toString() }),
  });
  try {
    await db.siteSettings.upsert({
      where: { id: 'default' },
      create: {
        id: 'default',
        branding: {},
        homepage: {},
        stream: {},
        liveResults: {},
        navigation: { featureControls: { marketPilot: true } },
        contacts: {},
        social: {},
        seo: {},
        legal: {},
        footer: {},
        registration: {},
        market: { storefrontPaused: false, paymentProvider: 'YOOKASSA' },
      },
      update: {
        navigation: { featureControls: { marketPilot: true } },
        market: { storefrontPaused: false, paymentProvider: 'YOOKASSA' },
      },
    });
    const id = randomUUID();
    const user = await db.user.create({
      data: {
        email: `delivery-${id}@example.invalid`,
        passwordHash: 'not-a-login',
      },
    });
    const wh = await db.marketWarehouse.create({
      data: { name: 'Synthetic delivery warehouse', isActive: true },
    });
    const product = await db.marketProduct.create({
      data: { title: 'Test garment', category: 'CLOTHING', isActive: true },
    });
    const sku = await db.marketSku.create({
      data: {
        code: `TEST-${id}`,
        productId: product.id,
        variant: 'Blue / M',
        priceMinor: 90000,
        isActive: true,
      },
    });
    const stock = await db.marketInventory.create({
      data: { warehouseId: wh.id, skuId: sku.id, onHand: 5, reserved: 2 },
    });
    const order = await db.marketOrder.create({
      data: {
        warehouseId: wh.id,
        userId: user.id,
        receivingMethod: 'COURIER',
        requestKey: randomUUID(),
        currency: 'RUB',
        totalMinor: 180000,
        expiresAt: new Date(Date.now() + 480000),
        lines: {
          create: {
            inventoryId: stock.id,
            skuCode: sku.code,
            title: product.title,
            variant: sku.variant,
            priceMinor: sku.priceMinor,
            quantity: 2,
            subtotalMinor: 180000,
          },
        },
      },
    });
    await db.marketStockMovement.create({
      data: {
        inventoryId: stock.id,
        orderId: order.id,
        actorUserId: user.id,
        kind: 'RESERVE',
        reason: 'Synthetic shipment reserve',
        reservedDelta: 2,
        onHandAfter: 5,
        reservedAfter: 2,
      },
    });
    const env = {
      NODE_ENV: 'test',
      USD_MARKET_YOOKASSA_TEST_ENABLED: 'true',
      USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED: 'true',
      USD_CDEK_SANDBOX_SHIPMENT_ENABLED: 'true',
      USD_YK_TEST_SHOP_ID: 'fixture-shop',
      USD_CDEK_SANDBOX_SHIPMENT_FIXTURES: JSON.stringify({
        originPoints: { [wh.id]: { code: 'TEST-ORIGIN', city: 255 } },
        netGramsBySku: { [sku.id]: 600 },
      }),

      USD_CDEK_ORDER_PREVIEW: 'true',
      USD_MARKET_PILOT_ENABLED: 'true',
      USD_MARKET_SANDBOX_CHECKOUT_ENABLED: 'true',
      USD_SYNTHETIC_CANDIDATE: 'true',
      USD_CDEK_SANDBOX_TOKEN: 'synthetic-fixture-only',
      USD_CDEK_ORDER_PREVIEW_CONFIG: JSON.stringify({
        orderIds: [order.id],
        originCities: { [wh.id]: 255 },
        packagesBySku: {
          [sku.id]: {
            mode: 'SEALED_UNIT',
            grams: 777,
            lengthCm: 24,
            widthCm: 16,
            heightCm: 7,
          },
        },
        tariffs: { COURIER: 137, PICKUP_POINT: 136 },
        destinationCity: 44,
        syntheticStreet: 'Тестовая улица, 4',
      }),
    };

    const quoteReader = createOrderPreview(db, env, async (input) =>
      String(input).includes('/deliverypoints')
        ? Response.json([
            {
              code: 'TEST',
              type: 'PVZ',
              location: {
                country_code: 'RU',
                city_code: 44,
                address: 'Тестовый пункт',
              },
            },
          ])
        : Response.json({
            currency: 'RUB',
            period_min: 2,
            period_max: 4,
            total_sum: 470.1,
          }),
    );
    const quote = await quoteReader.create(user.id, order.id, {
      kind: 'PICKUP_POINT',
      pointCode: 'TEST',
    });
    const accepted = await acceptCdekPreview(
      db,
      quoteReader,
      user.id,
      order.id,
      {
        quoteId: quote.quoteId,
        expectedVersion: 0,
        expectedTotalMinor: quote.totalMinor,
      },
      env,
    );
    const admin = await db.user.create({
      data: {
        email: `dispatch-${id}@example.invalid`,
        role:'ADMIN',
        passwordHash: 'not-a-login',
      },
    });
    const attemptId = randomUUID(),
      providerId = randomUUID(),
      paidProviderId = randomUUID();
    let posts = 0,
      reads = 0,
      body: ShipmentRequest | undefined,
      wrong = false,
      status = 'CREATED',
      time = new Date(Date.now() - 10000),
      lost = true;
    const dispatch = new CdekSandboxDispatch(
      async () => 'synthetic',
      async (input, opts) => {
        const url = new URL(String(input));
        assert.equal(url.origin, 'https://api.edu.cdek.ru');
        if (opts?.method === 'POST') {
          posts++;
          assert.equal(url.pathname, '/v2/orders');
          body = JSON.parse(String(opts.body));
          assert(body);
          assert.match(body.number, /^USDT-/);
          assert.equal(body.delivery_recipient_cost.value, 0);
          assert.equal(body.recipient.phones[0].number, '+70000000000');
          assert.equal(body.packages.length, 2);
          assert.equal(body.packages[0].weight, 777);
          assert.equal(body.packages[0].items[0].weight, 600);
          assert(
            body.packages.every(
              (p) => p.items[0].cost === 900 && p.items[0].payment.value === 0,
            ),
          );
          assert(!JSON.stringify(body).includes(user.email));
          // Durable row must already exist when the provider sees the sole POST.
          assert.equal(await db.marketCdekSandboxShipment.count(), 1);
          if (lost) throw new Error('simulated lost response');
          return Response.json(
            {
              entity: { uuid: providerId },
              requests: [{ type: 'CREATE', state: 'ACCEPTED' }],
            },
            { status: 202 },
          );
        }
        reads++;
        assert.equal(url.pathname, '/v2/orders/' + providerId);
        assert(body);
        return Response.json({
          entity: {
            ...body,
            uuid: providerId,
            number: wrong ? 'WRONG' : body.number,
            is_return: false,
            cdek_number: '1234567890',
            statuses: [{ code: status, date_time: time.toISOString() }],
          },
          requests: [{ type: 'GET', state: 'SUCCESSFUL' }],
        });
      },
    );
    const create = (settings = env) =>
      createCdekSandboxShipment(
        db,
        dispatch,
        admin.id,
        order.id,
        accepted.plan.version,
        true,
        settings,
      );
    await assert.rejects(create(), /ORDER_CHANGED/);
    const attemptQuote = {
      orderId: order.id,
      warehouseId: order.warehouseId,
      version: accepted.plan.version,
      expiresAt: Date.parse(accepted.expiresAt),
      lines: [{ skuId: sku.id, qty: 2, unitMinor: 90000 }],
      method: 'COURIER',
      destination: 'CDEK',
      eventId: null,
      goodsMinor: 180000,
      feeMinor: 47010,
      totalMinor: 227010,
      currency: 'RUB',
      locationLabel: accepted.plan.locationLabel,
    };
    await db.$executeRaw`INSERT INTO "MarketProviderTestAttempt"(id,"orderId","ownerId","requestKey","checkoutId","quoteVersion","shopId",quote,"fiscalPolicy",state,"fiscalState","providerId","updatedAt") VALUES (${attemptId},${order.id},${user.id},${randomUUID()},${accepted.plan.id},${accepted.plan.version},'fixture-shop',${JSON.stringify(attemptQuote)}::jsonb,'{}'::jsonb,'SUCCEEDED','REGISTERED',${paidProviderId},clock_timestamp())`;
    await db.marketOrder.update({
      where: { id: order.id },
      data: { state: 'TEST_PAID' },
    });
    await assert.rejects(create(), /ORDER_CHANGED/); // verified attempt without linked fulfillment is insufficient
    const event = await db.marketSandboxPaymentEvent.create({
      data: {
        checkoutId: accepted.plan.id,
        requestKey: attemptId,
        outcome: 'APPROVED',
        totalMinor: 227010,
        currency: 'RUB',
      },
    });
    await db.$executeRaw`INSERT INTO "MarketProviderTestFulfillment"("attemptId","eventId") VALUES (${attemptId},${event.id})`;
    // A persisted refund intent blocks any carrier POST, even before refund evidence is known.
    const refundId=randomUUID();
    await db.marketProviderTestRefund.create({data:{id:refundId,attemptId,actorId:admin.id,requestKey:randomUUID(),reason:'Test refund in progress',totalMinor:227010,shopId:'fixture-shop',paymentId:paidProviderId}});
    await assert.rejects(create(), /ORDER_CHANGED/);
    assert.equal(posts,0);
    // Reset only the synthetic pre-dispatch fixture to exercise the mutually exclusive carrier branch.
    await db.marketProviderTestRefund.delete({where:{id:refundId}});
    await db.user.update({where:{id:admin.id},data:{isActive:false}});
    await assert.rejects(create(), /HIDDEN/);
    assert.equal(posts,0);
    await db.user.update({where:{id:admin.id},data:{isActive:true}});
    // Existing fulfillment evidence is necessary but an independently damaged stock reserve must still block dispatch.
    await db.marketInventory.update({
      where: { id: stock.id },
      data: { reserved: 1 },
    });
    await assert.rejects(create(), /ORDER_CHANGED/);
    await db.marketInventory.update({
      where: { id: stock.id },
      data: { reserved: 2 },
    });
    await db.siteSettings.update({
      where: { id: 'default' },
      data: { market: { storefrontPaused: true, paymentProvider: 'YOOKASSA' } },
    });
    await assert.rejects(create(), /PAUSED/);
    await db.siteSettings.update({
      where: { id: 'default' },
      data: {
        market: { storefrontPaused: false, paymentProvider: 'YOOKASSA' },
      },
    });
    await assert.rejects(create({ ...env, NODE_ENV: 'production' }), /HIDDEN/);
    await assert.rejects(
      create({
        ...env,
        USD_CDEK_SANDBOX_SHIPMENT_FIXTURES: JSON.stringify({
          originPoints: { [wh.id]: { code: 'TEST-ORIGIN', city: 255 } },
          netGramsBySku: {},
        }),
      }),
      /INPUT/,
    );
    const [first, again] = await Promise.all([create(), create()]);
    assert.equal(posts, 1);
    assert.equal(await db.marketCdekSandboxShipment.count(), 1);
    assert([first.state, again.state].includes('UNKNOWN'));
    assert.equal((await create()).state, 'UNKNOWN');
    assert.equal(posts, 1);
    assert.equal(
      (await readCdekSandboxShipment(db, order.id, env)).providerId,
      null,
    );
    await assert.rejects(
      reconcileCdekSandboxShipment(db, dispatch, order.id, undefined, env, admin.id),
      /HIDDEN/,
    );
    wrong = true;
    await assert.rejects(
      reconcileCdekSandboxShipment(db, dispatch, order.id, providerId, env, admin.id),
      /BINDING/,
    );
    assert.equal(
      (await readCdekSandboxShipment(db, order.id, env)).providerId,
      null,
    );
    wrong = false;
    const reconciled = await reconcileCdekSandboxShipment(
      db,
      dispatch,
      order.id,
      providerId,
      env,
      admin.id,
    );
    assert.equal(reconciled.providerId, providerId);
    assert.equal(reconciled.trackingNumber, '1234567890');
    assert.equal(reconciled.carrierState, 'REGISTERED');
    const docEnv={...env,USD_CDEK_SANDBOX_DOCUMENTS_ENABLED:'true'},docId=randomUUID(),badId=randomUUID();
    let printPosts=0,deletes=0,destMismatch=false,docGets=0;
    const fakePrint:CdekWaybillWire = new CdekWaybillWire(async()=>'synthetic',async (u,o)=>{
      const url=new URL(String(u));
      assert.equal(url.origin,'https://api.edu.cdek.ru');
      if(o?.method==='POST'){
        assert.equal(url.pathname,'/v2/print/orders');
        assert.equal(await db.marketCdekSandboxAction.count({where:{kind:'WAYBILL'}}),1);
        assert.deepEqual(JSON.parse(String(o.body)),{orders:[{order_uuid:providerId}],copy_count:1});
        printPosts++;throw Error('response lost');
      }
      if(o?.method==='DELETE'){
        assert.equal(url.pathname,'/v2/orders/'+providerId);
        assert.equal(await db.marketCdekSandboxAction.count({where:{kind:'CANCEL'}}),1);
        deletes++;return new Response(null,{status:404});
      }
      if(url.pathname==='/v2/print/orders/'+docId+'.pdf'){
        docGets++;return new Response('%PDF-1.4 fixture %%EOF',{headers:{'Content-Type':'application/pdf'}});
      }
      assert.equal(url.pathname,'/v2/print/orders/'+docId);
      return Response.json({entity:{uuid:docId,orders:[{order_uuid:destMismatch?badId:providerId,cdek_number:'1234567890'}]},requests:[{type:'GET',state:'SUCCESSFUL'}]});
    });
    const transport={shipment:dispatch,paper:fakePrint};
    const start=(kind:'WAYBILL'|'CANCEL',e=docEnv,actor=admin.id)=>startAction(db,transport,actor,order.id,kind,true,e);
    await assert.rejects(start('WAYBILL',{...docEnv,NODE_ENV:'production'}),/HIDDEN/);
    await assert.rejects(start('WAYBILL',{...docEnv,USD_CDEK_SANDBOX_DOCUMENTS_ENABLED:'false'}),/HIDDEN/);
    await assert.rejects(start('WAYBILL',docEnv,user.id),/HIDDEN/);
    assert.equal(await db.marketCdekSandboxAction.count(),0);
    // A provider read failure or already removed shipment is a definite preflight refusal, not an ambiguous write.
    status='REMOVED';time=new Date(Date.now());
    await assert.rejects(start('WAYBILL'),/ORDER_CHANGED/);
    await assert.rejects(start('CANCEL'),/ORDER_CHANGED/);
    assert.equal(await db.marketCdekSandboxAction.count(),0,'read-only preflight must not strand an action intent');
    assert.equal(printPosts,0);assert.equal(deletes,0);
    const unavailable={...transport,shipment:{verify:async()=>{throw Error('offline preflight')}}};
    await assert.rejects(startAction(db,unavailable,admin.id,order.id,'CANCEL',true,docEnv),/offline preflight/);
    assert.equal(await db.marketCdekSandboxAction.count(),0);
    status='CREATED';time=new Date(Date.now());
    await Promise.all([start('WAYBILL'),start('WAYBILL')]);
    assert.equal(printPosts,1);assert.equal((await start('WAYBILL')).waybill?.state,'UNKNOWN');
    destMismatch=true;
    await assert.rejects(bindWaybill(db,transport,admin.id,order.id,docId,docEnv),/BINDING/);
    assert.equal((await readActions(db,admin.id,order.id,docEnv)).waybill?.documentId,null);assert.equal(docGets,0);
    destMismatch=false;
    await bindWaybill(db,transport,admin.id,order.id,docId,docEnv);
    assert.match((await downloadWaybill(db,transport,admin.id,order.id,docEnv)).toString(),/^%PDF/);
    assert.equal(docGets,1);
    // External cabinet removed the shipment after our last REGISTERED snapshot. A still-bound PDF is stale.
    status='REMOVED';time=new Date(Date.now());
    await assert.rejects(downloadWaybill(db,transport,admin.id,order.id,docEnv),/ORDER_CHANGED/);
    await assert.rejects(downloadWaybill(db,{...transport,shipment:{verify:async()=>{throw Error('404')}}},admin.id,order.id,docEnv),/404/);
    assert.equal(docGets,1);
    status='CREATED';time=new Date(Date.now());
    await assert.rejects(bindWaybill(db,transport,admin.id,order.id,badId,docEnv),/ORDER_CHANGED/);
    await Promise.all([start('CANCEL'),start('CANCEL')]);assert.equal(deletes,1);
    assert.equal((await start('CANCEL')).cancel?.state,'UNKNOWN');assert.equal(deletes,1);
    await assert.rejects(downloadWaybill(db,transport,admin.id,order.id,docEnv),/ORDER_CHANGED/);
    assert.equal((await reconcileRemoval(db,transport,admin.id,order.id,docEnv)).cancel?.state,'UNKNOWN');
    await assert.rejects(reconcileRemoval(db,{...transport,shipment:{verify:async()=>{throw Error('404')}}},admin.id,order.id,docEnv),/404/);
    assert.equal((await readActions(db,admin.id,order.id,docEnv)).cancel?.state,'UNKNOWN');
    // Old REMOVED predating the fresh preflight is not a cancellation receipt.
    status='REMOVED';time=new Date(Date.now()-5000);
    assert.equal((await reconcileRemoval(db,transport,admin.id,order.id,docEnv)).cancel?.state,'UNKNOWN');
    time=new Date(Date.now());
    assert.equal((await reconcileRemoval(db,transport,admin.id,order.id,docEnv)).cancel?.state,'CONFIRMED');
    assert.equal((await reconcileRemoval(db,transport,admin.id,order.id,docEnv)).cancel?.state,'CONFIRMED');
    const removedAt=time;
    assert.equal((await readCdekSandboxShipment(db,order.id,env)).carrierStatus,'REMOVED');
    assert.equal((await readCdekSandboxShipment(db,order.id,env)).observedAt,removedAt.toISOString());
    await assert.rejects(db.$executeRaw`UPDATE "MarketCdekSandboxAction" SET state='UNKNOWN' WHERE kind='CANCEL'`,/immutable CDEK action identity/);
    // Contradictory carrier evidence must not hide the durable cancellation from the operator.
    const flipReview=()=>db.marketCdekSandboxShipment.update({where:{orderId:order.id},data:{state:'REVIEW'}});
    await flipReview();
    const readOnly=await readActions(db,admin.id,order.id,docEnv);
    assert.equal(readOnly.cancel?.state,'CONFIRMED');assert.equal(readOnly.reviewOnly,true);assert.equal(readOnly.canPrint,false);assert.equal(readOnly.canCancel,false);
    await assert.rejects(downloadWaybill(db,transport,admin.id,order.id,docEnv),/HIDDEN/);
    await db.marketCdekSandboxShipment.update({where:{orderId:order.id},data:{state:'TRACKING'}});
    assert.equal(await db.marketCdekSandboxAction.count(),2);assert.equal(printPosts,1);assert.equal(deletes,1);
    status = 'DELIVERED';
    time = new Date(Math.max(Date.now(),removedAt.getTime()+1));
    const delivered = await reconcileCdekSandboxShipment(
      db,
      dispatch,
      order.id,
      undefined,
      env,
      admin.id,
    );
    assert.equal(delivered.carrierState, 'DELIVERED');
    assert.equal(delivered.state, 'REVIEW', 'new delivered evidence contradicts an immutable confirmed carrier cancellation');
    status = 'CREATED';
    time = new Date(Date.now() - 5000);
    assert.equal(
      (
        await reconcileCdekSandboxShipment(
          db,
          dispatch,
          order.id,
          undefined,
          env,
          admin.id,
        )
      ).carrierState,
      'DELIVERED',
    );
    // Replayed old deletion evidence must not hide a newer conflict. Even a new positive observation cannot self-clear REVIEW.
    status='REMOVED';time=removedAt;
    let checked=await reconcileCdekSandboxShipment(db,dispatch,order.id,undefined,env,admin.id);
    assert.equal(checked.state,'REVIEW');assert.equal(checked.carrierState,'DELIVERED');
    assert.equal((await readActions(db,admin.id,order.id,docEnv)).cancel?.state,'CONFIRMED');
    status='CREATED';time=new Date(Date.now()+1);
    checked=await reconcileCdekSandboxShipment(db,dispatch,order.id,undefined,env,admin.id);
    assert.equal(checked.state,'REVIEW');
    assert.equal((await readActions(db,admin.id,order.id,docEnv)).reviewOnly,true);
    await assert.rejects(start('CANCEL'),/HIDDEN/);
    await assert.rejects(downloadWaybill(db,transport,admin.id,order.id,docEnv),/HIDDEN/);
    assert.equal(deletes,1);assert.equal(printPosts,1);
    await assert.rejects(
      db.$transaction((tx) => assertNoCdekDispatch(tx, order.id)),
      /ORDER_CHANGED/,
    );
    const cancellation=assessCancellation(await db.marketOrder.findUniqueOrThrow({where:{id:order.id},select:cancellationOrder}));
    assert.ok('blocked' in cancellation&&cancellation.blocked.includes('СДЭК'));
    await assert.rejects(
      db.marketCdekSandboxShipment.update({
        where: { orderId: order.id },
        data: { sellerReference: 'fake' },
      }),
      /immutable CDEK shipment intent/,
    );
    assert.equal(await db.marketSandboxPaymentEvent.count(), 1);
    assert.equal(
      await db.marketStockMovement.count({ where: { inventoryId: stock.id } }),
      1,
    );
    assert.deepEqual(
      await db.marketInventory.findUnique({
        where: { id: stock.id },
        select: { onHand: true, reserved: true },
      }),
      { onHand: 5, reserved: 2 },
    );
    assert.equal(
      await db.marketOrder.count({
        where: { id: order.id, state: 'TEST_PAID' },
      }),
      1,
    );
    assert.equal(posts, 1);
    assert(reads >= 4);
    console.log(
      'PASS: CDEK persisted unique intent before POST, linked payment & fulfillment, closed/production gates, missing measurement, lost response no blind retry, wrong provider binding rejected, confirmed tracking/late status, immutable identity, order/stock unchanged. Concurrent print/cancel unique, verified one-order PDF, lost 404 stays unknown, same-UUID REMOVED confirmed, stock & payment unchanged. Transport mocked; no CDEK network.',
    );
  } finally {
    await db.$disconnect();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
