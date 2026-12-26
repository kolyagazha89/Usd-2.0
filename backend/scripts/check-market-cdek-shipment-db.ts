/** Explicit isolated PostgreSQL integration test. No production settings, carrier account, live network, purchases or shipment. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
import { randomUUID } from 'node:crypto';
import {MarketPaidCancellationService,assessCancellation,cancellationOrder} from '../src/market/market-paid-cancellation.service';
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
import {registerHandover,readHandover} from '../src/market/delivery/cdek-test-handover';
import {CdekWaybillWire} from '../src/market/delivery/cdek-waybill-wire';
import {MarketProviderTestRefundService,providerRefundCapability} from '../src/market/provider-sandbox/provider-test-refund.service';
import {fiscalLines} from '../src/market/provider-sandbox/sandbox-provider.mjs';
import type {PrismaService} from '../src/prisma/prisma.service';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';
async function run(mode:'tracking'|'refund'|'conflict'|'preconflict'|'handover'|'handover-race') {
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
      USD_YK_TEST_SHOP_ID: '93421',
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
    const otherShipment=await db.marketCdekSandboxShipment.findFirst({
      where:{providerId:{not:null},trackingNumber:{not:null}},
      select:{providerId:true,trackingNumber:true},
    });
    let posts = 0,
      reads = 0,
      lookups = 0,
      lookupMode: 'exact'|'not-found'|'non-json'|'other-number'|'multiple'|'other-track'|'bound-uuid'|'bound-track' = 'exact',
      body: ShipmentRequest | undefined,
      wrong = false,
      status = 'CREATED',
      time = new Date(Date.now() - 10000),
      lost = true;
    const tracking=String(Date.now())+String(mode==='tracking'?1:mode==='refund'?2:mode==='conflict'?3:mode==='preconflict'?4:mode==='handover'?5:6);
    const carrierHttp:typeof fetch = async (input,opts) => {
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
          assert.equal(await db.marketCdekSandboxShipment.count({where:{orderId:order.id}}), 1);
          if (lost) throw new Error('simulated lost response');
          return Response.json(
            {
              entity: { uuid: providerId },
              requests: [{ type: 'CREATE', state: 'ACCEPTED' }],
            },
            { status: 202 },
          );
        }
        assert.equal(opts?.method,'GET');
        assert.equal(opts?.body,undefined);
        assert(body);
        if (url.pathname==='/v2/orders') {
          lookups++;
          assert.deepEqual([...url.searchParams], [['im_number',body.number]]);
          if (lookupMode==='not-found') return Response.json({requests:[{type:'GET',state:'INVALID',
            errors:[{code:'v2_entity_not_found_im_number'}]}]}, {status:400});
          if (lookupMode==='non-json') return new Response('<html>unavailable</html>');
          const entity={
            uuid:lookupMode==='bound-uuid'?otherShipment?.providerId:providerId,
            number:lookupMode==='other-number'?'OTHER':body.number,
            cdek_number:lookupMode==='other-track'?'999999999999':lookupMode==='bound-track'?otherShipment?.trackingNumber:tracking,
          };
          return Response.json({entity:lookupMode==='multiple'?[entity,entity]:entity,
            requests:[{type:'GET',state:'SUCCESSFUL'}]});
        }
        reads++;
        assert.equal(url.pathname, '/v2/orders/' + providerId);
        assert.equal(url.search,'');
        return Response.json({
          entity: {
            ...body,
            uuid: providerId,
            number: wrong ? 'WRONG' : body.number,
            is_return: false,
            cdek_number: tracking,
            statuses: [{ code: status, date_time: time.toISOString() }],
          },
          requests: [{ type: 'GET', state: 'SUCCESSFUL' }],
        });
      };
    const dispatch = new CdekSandboxDispatch(async () => 'synthetic',carrierHttp);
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
    await db.$executeRaw`INSERT INTO "MarketProviderTestAttempt"(id,"orderId","ownerId","requestKey","checkoutId","quoteVersion","shopId",quote,"fiscalPolicy",state,"fiscalState","providerId","updatedAt") VALUES (${attemptId},${order.id},${user.id},${randomUUID()},${accepted.plan.id},${accepted.plan.version},'93421',${JSON.stringify(attemptQuote)}::jsonb,${JSON.stringify({wire:1,returnOrigin:'https://refund.example.invalid',tax:1,vat:1,email:'qa@example.invalid'})}::jsonb,'SUCCEEDED','REGISTERED',${paidProviderId},clock_timestamp())`;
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
    await db.marketProviderTestRefund.create({data:{id:refundId,attemptId,actorId:admin.id,requestKey:randomUUID(),reason:'Test refund in progress',totalMinor:227010,shopId:'93421',paymentId:paidProviderId}});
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
    assert.equal(await db.marketCdekSandboxShipment.count({where:{orderId:order.id}}), 1);
    assert([first.state, again.state].includes('UNKNOWN'));
    assert.equal((await create()).state, 'UNKNOWN');
    assert.equal(posts, 1);
    assert.equal(
      (await readCdekSandboxShipment(db, order.id, env)).providerId,
      null,
    );
    const recover=(candidate?:string, settings=env, actor=admin.id)=>
      reconcileCdekSandboxShipment(db,dispatch,order.id,candidate,settings,actor);
    await assert.rejects(recover(undefined,{...env,NODE_ENV:'production'}), /HIDDEN/);
    await assert.rejects(recover(undefined,env,user.id), /HIDDEN/);
    await db.user.update({where:{id:admin.id},data:{isActive:false}});
    await assert.rejects(recover(), /HIDDEN/);
    await db.user.update({where:{id:admin.id},data:{isActive:true}});
    assert.deepEqual([posts,lookups,reads],[1,0,0]);

    for(const mode of ['not-found','non-json','other-number','multiple'] as const){
      lookupMode=mode;
      const before=lookups;
      await assert.rejects(recover(), /BINDING|UNAVAILABLE|INVALID_RESPONSE/);
      assert.equal(lookups,before+1);
      assert.equal(reads,0);
      assert.equal((await readCdekSandboxShipment(db,order.id,env)).state,'UNKNOWN');
    }
    if(otherShipment) {
      for(const binding of ['bound-uuid','bound-track'] as const){
        lookupMode=binding;
        await assert.rejects(recover(), /BINDING/);
        assert.equal(reads,0,'a locally owned candidate cannot trigger a cross-order detail read');
      }
    }
    lookupMode='exact';
    await assert.rejects(recover(randomUUID()), /BINDING/);
    assert.equal(reads,0,'legacy candidate is assertion only; no provider read by supplied UUID');

    wrong=true;
    await assert.rejects(recover(), /BINDING/);
    assert.equal(reads,1);
    wrong=false;
    lookupMode='other-track';
    await assert.rejects(recover(), /BINDING/);
    assert.equal(reads,2);
    assert.equal((await readCdekSandboxShipment(db,order.id,env)).providerId,null);
    assert.equal((await create()).state,'UNKNOWN');
    assert.equal(posts,1,'no repeat carrier POST after a failed recovery');
    assert.deepEqual(await db.marketInventory.findUnique({where:{id:stock.id},select:{onHand:true,reserved:true}}),{onHand:5,reserved:2});

    lookupMode='exact';
    if(mode==='tracking'){
      const saved={...process.env}, oldFetch=globalThis.fetch;
      Object.assign(process.env,env);
      globalThis.fetch=carrierHttp;
      try{
        const {Test}=require('@nestjs/testing'),{ValidationPipe}=require('@nestjs/common'),request=require('supertest');
        const {CdekSandboxShipmentController}=require('../dist/market/delivery/cdek-shipment.module.js');
        const {PrismaService:PrismaToken}=require('../dist/prisma/prisma.service.js');
        const module=await Test.createTestingModule({controllers:[CdekSandboxShipmentController],providers:[{provide:PrismaToken,useValue:db}]}).compile();
        const app=module.createNestApplication();
        app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
        app.use((req:any,_res:any,next:any)=>{req.user={sub:req.header('x-fixture-user')??admin.id,role:'ADMIN'};next();});
        await app.init();
        try{
          const http=request(app.getHttpServer()),route='/market/admin/sandbox/cdek/'+order.id+'/reconcile';
          const prior=[lookups,reads];
          await http.post(route).send({sellerReference:body?.number}).expect(400);
          await http.post(route).set('x-fixture-user',user.id).send({}).expect(404);
          assert.deepEqual([lookups,reads],prior);
          lookupMode='non-json';
          await http.post(route).send({}).expect(503);
          assert.equal((await readCdekSandboxShipment(db,order.id,env)).providerId,null);
          lookupMode='exact';
          const replies=await Promise.all([http.post(route).send({}),http.post(route).send({})]);
          for(const res of replies){
            assert.equal(res.status,201,res.text);
            assert.equal(res.headers['cache-control'],'private, no-store');
            assert.equal(res.body.providerId,providerId);
            assert.equal(res.body.trackingNumber,tracking);
          }
          // After the first successful binding, a concurrent request needs only the canonical UUID read.
          assert.deepEqual([lookups,reads],[prior[0]+2,prior[1]+2]);
        }finally{await app.close();}
      }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(env))if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}
    }
    const reconciled=mode==='tracking'
      ? await readCdekSandboxShipment(db,order.id,env)
      : await recover();
    assert.equal(reconciled.providerId,providerId);
    assert.equal(reconciled.trackingNumber,tracking);
    assert.equal(reconciled.carrierState,'REGISTERED');
    assert.equal(posts,1);
    const lookupCount=lookups;
    await recover();
    assert.equal(lookups,lookupCount,'bound UUID uses only exact detail GET');
    const docEnv={...env,USD_CDEK_SANDBOX_DOCUMENTS_ENABLED:'true'},docId=randomUUID(),badId=randomUUID();
    let printPosts=0,deletes=0,destMismatch=false,docGets=0,removeDuringPdf=false;
    const fakePrintHttp:typeof fetch=async (u,o)=>{
      const url=new URL(String(u));
      assert.equal(url.origin,'https://api.edu.cdek.ru');
      if(o?.method==='POST'){
        assert.equal(url.pathname,'/v2/print/orders');
        assert.equal(await db.marketCdekSandboxAction.count({where:{shipment:{orderId:order.id},kind:'WAYBILL'}}),1);
        assert.deepEqual(JSON.parse(String(o.body)),{orders:[{order_uuid:providerId}],copy_count:1});
        printPosts++;throw Error('response lost');
      }
      if(o?.method==='DELETE'){
        assert.equal(url.pathname,'/v2/orders/'+providerId);
        assert.equal(await db.marketCdekSandboxAction.count({where:{shipment:{orderId:order.id},kind:'CANCEL'}}),1);
        deletes++;return new Response(null,{status:404});
      }
      if(url.pathname==='/v2/print/orders/'+docId+'.pdf'){
        docGets++;if(removeDuringPdf)status='REMOVED';return new Response('%PDF-1.4 fixture %%EOF',{headers:{'Content-Type':'application/pdf'}});
      }
      assert.equal(url.pathname,'/v2/print/orders/'+docId);
      return Response.json({entity:{uuid:docId,orders:[{order_uuid:destMismatch?badId:providerId,cdek_number:tracking}]},requests:[{type:'GET',state:'SUCCESSFUL'}]});
    };
    const fakePrint=new CdekWaybillWire(async()=>'synthetic',fakePrintHttp);
    const transport={shipment:dispatch,paper:fakePrint};
    const start=(kind:'WAYBILL'|'CANCEL',e=docEnv,actor=admin.id)=>startAction(db,transport,actor,order.id,kind,true,e);
    await assert.rejects(start('WAYBILL',{...docEnv,NODE_ENV:'production'}),/HIDDEN/);
    await assert.rejects(start('WAYBILL',{...docEnv,USD_CDEK_SANDBOX_DOCUMENTS_ENABLED:'false'}),/HIDDEN/);
    await assert.rejects(start('WAYBILL',docEnv,user.id),/HIDDEN/);
    assert.equal(await db.marketCdekSandboxAction.count({where:{shipment:{orderId:order.id}}}),0);
    // A provider read failure or already removed shipment is a definite preflight refusal, not an ambiguous write.
    status='REMOVED';time=new Date(Date.now());
    await assert.rejects(start('WAYBILL'),/ORDER_CHANGED/);
    await assert.rejects(start('CANCEL'),/ORDER_CHANGED/);
    assert.equal(await db.marketCdekSandboxAction.count({where:{shipment:{orderId:order.id}}}),0,'read-only preflight must not strand an action intent');
    assert.equal(printPosts,0);assert.equal(deletes,0);
    const unavailable={...transport,shipment:{verify:async()=>{throw Error('offline preflight')}}};
    await assert.rejects(startAction(db,unavailable,admin.id,order.id,'CANCEL',true,docEnv),/offline preflight/);
    assert.equal(await db.marketCdekSandboxAction.count({where:{shipment:{orderId:order.id}}}),0);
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
    if(mode==='handover'||mode==='handover-race'){
      const he={...docEnv,USD_CDEK_SANDBOX_HANDOVER_ENABLED:'true'};
      const input={confirmed:true as const,version:accepted.plan.version,trackingNumber:tracking,documentId:docId,requestKey:randomUUID()};
      const send=(i=input,e=he,actor=admin.id)=>registerHandover(db,transport,actor,order.id,i,e);
      const stockNow=()=>db.marketInventory.findUniqueOrThrow({where:{id:stock.id},select:{onHand:true,reserved:true}});
      const state=()=>readHandover(db,admin.id,order.id,he);
      await assert.rejects(send(input,docEnv),/HIDDEN/);
      await assert.rejects(send(input,{...he,NODE_ENV:'production'}),/HIDDEN/);
      await assert.rejects(send(input,he,user.id),/HIDDEN/);
      await assert.rejects(send({...input,documentId:badId}),/ORDER_CHANGED/);
      await assert.rejects(send({...input,trackingNumber:'123456789'}),/ORDER_CHANGED/);
      await assert.rejects(send({...input,version:input.version+1}),/ORDER_CHANGED/);
      wrong=true;await assert.rejects(send(),/BINDING/);wrong=false;
      destMismatch=true;await assert.rejects(send(),/BINDING/);destMismatch=false;
      status='DELIVERED';await assert.rejects(send(),/ORDER_CHANGED/);status='CREATED';
      removeDuringPdf=true;await assert.rejects(send(),/ORDER_CHANGED/);removeDuringPdf=false;status='CREATED';
      await db.marketInventory.update({where:{id:stock.id},data:{reserved:1}});
      await assert.rejects(send(),/ORDER_CHANGED/);
      await db.marketInventory.update({where:{id:stock.id},data:{reserved:2}});
      assert.equal((await state()).handover,null);assert.deepEqual(await stockNow(),{onHand:5,reserved:2});
      if(mode==='handover-race'){
       await Promise.allSettled([start('CANCEL'),send()]);
       const recorded=(await state()).handover, cancellation=(await readActions(db,admin.id,order.id,docEnv)).cancel;
       assert.notEqual(!!recorded,!!cancellation);
       if(recorded){assert.equal(deletes,0);assert.deepEqual(await stockNow(),{onHand:3,reserved:0});}
       else {assert.equal(deletes,1);assert.deepEqual(await stockNow(),{onHand:5,reserved:2});await assert.rejects(send(),/ORDER_CHANGED/);}
       console.log('PASS CDEK simultaneous handover and cancellation: mutually exclusive stock/dispatch effects');return;
      }
      const saved={...process.env}, oldFetch=globalThis.fetch;
      Object.assign(process.env,he);
      globalThis.fetch=async(href,opts)=>{
       assert.equal(opts?.method,'GET','handover uses only mocked read operations');
       return String(href).includes('/print/orders/')?fakePrintHttp(href,opts):carrierHttp(href,opts);
      };
      try{
       const appmod=require('@nestjs/testing'),common=require('@nestjs/common'),request=require('supertest');
       const {CdekSandboxShipmentController}=require('../dist/market/delivery/cdek-shipment.module.js');
       const {PrismaService:PrismaToken}=require('../dist/prisma/prisma.service.js');
       const module=await appmod.Test.createTestingModule({controllers:[CdekSandboxShipmentController],providers:[{provide:PrismaToken,useValue:db}]}).compile();
       const app=module.createNestApplication();app.useGlobalPipes(new common.ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
       app.use((req:any,_res:any,next:any)=>{req.user={sub:req.header('x-fixture-user')??admin.id,role:'ADMIN'};next();});
       await app.init();const http=request(app.getHttpServer()),route='/market/admin/sandbox/cdek/'+order.id+'/handover';
       try{
        await http.get(route).set('x-fixture-user',user.id).expect(404);
        await http.post(route).send({...input,confirmed:false}).expect(400);
        const first=await Promise.all([http.post(route).send(input),http.post(route).send(input)]);
        first.forEach(r=>{assert.equal(r.status,201,r.text);assert.equal(r.body.handover.trackingNumber,tracking);});
        await http.get(route).expect('Cache-Control','private, no-store').expect(200).expect(rs=>assert.equal(rs.body.available,false));
        await http.post(route).send({...input,requestKey:randomUUID()}).expect(409);
       }finally{await app.close();}
      }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(he))if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}
      const h=await db.marketCdekSandboxHandover.findUniqueOrThrow({where:{shipmentId:(await db.marketCdekSandboxShipment.findUniqueOrThrow({where:{orderId:order.id}})).id}});
      assert.equal(h.actorId,admin.id);assert.equal(h.documentId,docId);assert.match(h.documentSha256,/^[a-f0-9]{64}$/);
      assert.equal(await db.marketStockMovement.count({where:{orderId:order.id,kind:'COURIER_SEND'}}),1);
      assert.deepEqual(await stockNow(),{onHand:3,reserved:0});
      assert.equal((await state()).available,false);assert.equal((await readActions(db,admin.id,order.id,docEnv)).canCancel,false);
      await assert.rejects(start('CANCEL'),/ORDER_CHANGED/);assert.equal(deletes,0);
      assert.equal((await db.marketOrderLine.findFirstOrThrow({where:{orderId:order.id}})).issuedQuantity,0);
      // The old release reader cannot make an already moved order cancellable, even if passed positive cancellation evidence.
      const legacyCheck=assessCancellation(await db.marketOrder.findUniqueOrThrow({where:{id:order.id},select:cancellationOrder}),true);
      assert.ok('blocked' in legacyCheck&&legacyCheck.blocked.includes('уже отгружен'));
      await assert.rejects(db.$executeRaw`UPDATE "MarketCdekSandboxHandover" SET version=version+1 WHERE "shipmentId"=${h.shipmentId}`,/immutable CDEK handover/);
      status='DELIVERED';time=new Date(Date.now()+1);
      await reconcileCdekSandboxShipment(db,dispatch,order.id,undefined,env,admin.id);
      assert.equal((await db.marketOrderLine.findFirstOrThrow({where:{orderId:order.id}})).issuedQuantity,0);
      status='REMOVED';time=new Date(time.getTime()+1);
      assert.equal((await reconcileCdekSandboxShipment(db,dispatch,order.id,undefined,env,admin.id)).state,'REVIEW');
      assert.deepEqual(await stockNow(),{onHand:3,reserved:0});assert.equal(await db.marketStockMovement.count({where:{orderId:order.id,kind:'RELEASE'}}),0);
      assert.equal(posts,1);assert.equal(printPosts,1);
      console.log('PASS CDEK checked handover: Nest HTTP, exact transport+PDF, single immutable movement, role/flags, duplicate/cancel, observed delivery/removal never issues or releases goods');return;
    }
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
    if(mode!=='tracking'){
      const savedEnv={...process.env}, oldFetch=globalThis.fetch;
      const fakeEnv={...docEnv,USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED:'true',USD_YK_TEST_SECRET:'test_refund_fixture',USD_YK_TEST_TAX_SYSTEM:'1',USD_YK_TEST_VAT:'1',USD_YK_TEST_RECEIPT_EMAIL:'qa@example.invalid',USD_YK_TEST_RETURN_ORIGIN:'https://refund.example.invalid',CORS_ORIGINS:'https://refund.example.invalid'};
      Object.assign(process.env,fakeEnv);
      const adminActor={sub:admin.id,role:'ADMIN'} as AuthenticatedRequest['user'];
      const serviceDb=db as unknown as PrismaService,legacy=new MarketPaidCancellationService(serviceDb),service=new MarketProviderTestRefundService(serviceDb,legacy);
      const quote=attemptQuote as Parameters<typeof fiscalLines>[0],amount={currency:'RUB',value:'2270.10'};
      let refundPosts=0,carrierReads=0,receipt=false,refund:Record<string,unknown>|null=null;
      const request={requestKey:randomUUID(),confirmed:true,reason:'СДЭК подтвердил отмену',expectedTotalMinor:227010,version:accepted.plan.version};
      const capability=()=>db.$transaction(tx=>providerRefundCapability(tx,adminActor,order.id));
      globalThis.fetch=async(href,opts)=>{
        const u=new URL(String(href));if(u.origin==='https://api.edu.cdek.ru'){assert.notEqual(opts?.method,'POST');assert.notEqual(opts?.method,'DELETE');carrierReads++;if(mode==='preconflict'&&carrierReads===2){status='DELIVERED';time=new Date(Math.max(Date.now(),removedAt.getTime()+1));}return carrierHttp(href,opts);}
        assert.equal(u.origin,'https://api.yookassa.ru');assert.equal(opts?.redirect,'error');
        if(u.pathname==='/v3/me')return Response.json({test:true,account_id:'93421',status:'enabled',fiscalization:{provider:'yoo_receipt',enabled:true}});
        if(u.pathname==='/v3/payments/'+paidProviderId)return Response.json({id:paidProviderId,amount,status:'succeeded',test:true,paid:true,refundable:true,recipient:{account_id:'93421'},metadata:{market_order_id:order.id,market_attempt_id:attemptId}});
        if(u.pathname==='/v3/refunds'&&opts?.method==='POST'){
          refundPosts++;assert.equal(refundPosts,1);const wire=JSON.parse(String(opts.body));assert.deepEqual(wire.amount,amount);assert.equal(wire.payment_id,paidProviderId);
          assert.equal((await db.marketProviderTestRefund.count({where:{attemptId}})),1,'durable intent before POST');
          refund={...wire,id:randomUUID(),status:'succeeded'};throw Error('lost refund response');
        }
        if(u.pathname==='/v3/refunds')return Response.json({type:'list',items:refund?[refund]:[]});
        if(u.pathname.startsWith('/v3/refunds/'))return Response.json(refund);
        if(u.pathname==='/v3/receipts'){
          const isRefund=u.searchParams.has('refund_id');return Response.json({type:'list',items:!isRefund||receipt?[{
            id:isRefund?'refund-receipt-'+attemptId:'payment-receipt-'+attemptId,type:isRefund?'refund':'payment',status:'succeeded',payment_id:paidProviderId,...(isRefund?{refund_id:refund?.id}:{}),tax_system_code:1,
            items:fiscalLines(quote,{shopId:'93421',key:'test_refund_fixture',tax:1,vat:1,email:'qa@example.invalid'}),settlements:[{type:'cashless',amount}],
          }]:[]});
        }
        throw Error('unexpected network request '+u.pathname);
      };
      try{
        assert.equal((await capability())?.available,true,'confirmed carrier cancellation admits full provider refund');
        const conflict=(e:unknown)=>typeof (e as any)?.getStatus==='function'&&(e as any).getStatus()===409;
        await assert.rejects(legacy.cancel(adminActor,order.id,request),conflict);
        await assert.rejects(service.start(adminActor,order.id,{...request,version:request.version+1}),conflict);
        assert.equal(refundPosts,0);
        const startRefund=()=>service.start(adminActor,order.id,request);
        if(mode!=='preconflict'){
          const before=carrierReads;
          time=new Date(removedAt.getTime()-1);await assert.rejects(startRefund(),conflict);assert.ok(carrierReads>before);assert.equal(refundPosts,0);
          assert.equal(await db.marketProviderTestRefund.count({where:{attemptId}}),0);
          time=removedAt;
        }
        if(mode==='preconflict'){
          const r=await startRefund();assert.equal(r.state,'SUBMITTED');assert.equal(refundPosts,0);
          assert.equal((await readCdekSandboxShipment(db,order.id,env)).state,'REVIEW');
          await startRefund();assert.equal(refundPosts,0);
          assert.equal(await db.marketStockMovement.count({where:{orderId:order.id,kind:'RELEASE'}}),0);
          console.log('PASS CDEK contradictory observation after durable refund intent, before sole POST: no money or stock touched');return;
        }
        await Promise.all([startRefund(),startRefund()]);assert.equal(refundPosts,1);
        await startRefund();assert.equal(refundPosts,1);
        const reconcile=()=>service.reconcile(adminActor,order.id),apply=()=>service.apply(adminActor,order.id,true);
        assert.equal((await reconcile()).fiscalState,'AWAITING');await assert.rejects(apply(),conflict);
        receipt=true;assert.equal((await reconcile()).fiscalState,'REGISTERED');
        assert.equal((await db.marketInventory.findUniqueOrThrow({where:{id:stock.id}})).reserved,2);
        // Any new contradictory observation must be preserved, not rolled back with a rejected stock operation.
        if(mode==='conflict'){
          status='DELIVERED';time=new Date(Math.max(Date.now(),removedAt.getTime()+1));
          await assert.rejects(apply(),conflict);
          assert.equal((await readCdekSandboxShipment(db,order.id,env)).state,'REVIEW');
          status='REMOVED';time=new Date(time.getTime()+1);await assert.rejects(apply(),conflict);
          assert.equal((await db.marketInventory.findUniqueOrThrow({where:{id:stock.id}})).reserved,2);assert.equal((await db.marketOrder.findUniqueOrThrow({where:{id:order.id}})).state,'TEST_PAID');
          assert.equal(await db.marketStockMovement.count({where:{orderId:order.id,kind:'RELEASE'}}),0);
        }else{
          await Promise.all([apply(),apply()]);await apply();assert.equal(refundPosts,1);
          assert.equal(await db.marketStockMovement.count({where:{orderId:order.id,kind:'RELEASE'}}),1);
          assert.deepEqual(await db.marketInventory.findUnique({where:{id:stock.id},select:{onHand:true,reserved:true}}),{onHand:5,reserved:0});
          assert.equal((await db.marketOrder.findUniqueOrThrow({where:{id:order.id}})).state,'CANCELLED');
        }
        console.log('PASS CDEK → verified full refund + independent receipt: '+mode);
      }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(fakeEnv))if(savedEnv[k]===undefined)delete process.env[k];else process.env[k]=savedEnv[k];}
      return;
    }
    // Contradictory carrier evidence must not hide the durable cancellation from the operator.
    const flipReview=()=>db.marketCdekSandboxShipment.update({where:{orderId:order.id},data:{state:'REVIEW'}});
    await flipReview();
    const readOnly=await readActions(db,admin.id,order.id,docEnv);
    assert.equal(readOnly.cancel?.state,'CONFIRMED');assert.equal(readOnly.reviewOnly,true);assert.equal(readOnly.canPrint,false);assert.equal(readOnly.canCancel,false);
    await assert.rejects(downloadWaybill(db,transport,admin.id,order.id,docEnv),/HIDDEN/);
    await db.marketCdekSandboxShipment.update({where:{orderId:order.id},data:{state:'TRACKING'}});
    assert.equal(await db.marketCdekSandboxAction.count({where:{shipment:{orderId:order.id}}}),2);assert.equal(printPosts,1);assert.equal(deletes,1);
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
    assert.equal(await db.marketSandboxPaymentEvent.count({where:{checkoutId:accepted.plan.id}}), 1);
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
      'PASS: CDEK persisted unique intent before POST, linked payment & fulfillment, closed/production gates, missing measurement, lost response recovered over exact seller lookup + UUID GET (Nest HTTP), no blind retry, missing/ambiguous/wrong binding rejected, confirmed tracking/late status, immutable identity, order/stock unchanged. Concurrent print/cancel unique, verified one-order PDF, lost 404 stays unknown, same-UUID REMOVED confirmed, stock & payment unchanged. Transport mocked; no CDEK network.',
    );
  } finally {
    await db.$disconnect();
  }
}
(async()=>{for(const mode of ['tracking','refund','conflict','preconflict','handover','handover-race'] as const)await run(mode);})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
