// Fresh, migrated local PostgreSQL only. No provider network, credentials, legacy data or real sites.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const{Client}=require('pg');const {PrismaService}=require('./dist/prisma/prisma.service.js');const {MarketReservationService}=require('./dist/market/market-reservation.service.js');const {MarketProviderTestService}=require('./dist/market/provider-sandbox/provider-test.service.js');
const uri=new URL(process.env.USD_MARKET_PROVIDER_TEST_DB??'postgresql://invalid/');
assert.equal(uri.protocol,'postgresql:');assert.equal(uri.hostname,'127.0.0.1');assert.equal(uri.pathname,'/usd_provider_test');assert.equal(uri.search,'');
process.env.DATABASE_URL=uri.href;Object.assign(process.env,{USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true',USD_MARKET_YOOKASSA_TEST_ENABLED:'true',USD_YK_TEST_SHOP_ID:'93421',USD_YK_TEST_SECRET:'test_offline_fixture',USD_YK_TEST_VAT:'1',USD_YK_TEST_TAX_SYSTEM:'1',USD_YK_TEST_RECEIPT_EMAIL:'qa@example.org',NODE_ENV:'test',USD_YK_TEST_RETURN_ORIGIN:'https://usd-qa.example.test',CORS_ORIGINS:'https://usd-qa.example.test'});
const db=new PrismaService(),s=new MarketProviderTestService(db),reservation=new MarketReservationService(db),actor={sub:'buyer',role:'PARTICIPANT'},sql=new Client({connectionString:uri.href});await sql.connect();
const items=new Map(),paid=new Set(),receipts=new Set(),lost=new Set();let post=0;const calls=[];
let app;const old=globalThis.fetch;globalThis.fetch=async(href,opt)=>{
 const u=new URL(href),path=u.pathname;assert.equal(u.origin,'https://api.yookassa.ru');assert.equal(opt.redirect,'error');calls.push([opt.method,path]);
 if(path==='/v3/me')return Response.json({account_id:'93421',test:true,status:'enabled',fiscalization:{provider:'yoo_receipt',enabled:true}});
 if(path==='/v3/payments'&&opt.method==='POST'){
  const body=JSON.parse(opt.body),oid=body.metadata.market_order_id,id=randomUUID();post++;assert.equal(body.confirmation.return_url,'https://usd-qa.example.test/market/orders/'+oid);assert.ok(!items.has(oid));items.set(oid,{id,body});if(lost.has(oid))throw Error('response lost');return Response.json({id,status:'succeeded'});
 }
 const obj=([oid,r])=>({id:r.id,amount:r.body.amount,metadata:r.body.metadata,recipient:{account_id:'93421'},test:true,paid:paid.has(oid),status:paid.has(oid)?'succeeded':'pending',confirmation:{type:'redirect',confirmation_url:'https://yoomoney.ru/checkout/payments/test'}});
 if(path==='/v3/payments'&&opt.method==='GET'){assert.ok(u.searchParams.has('created_at.gte'));return Response.json({type:'list',items:[...items].map(obj)});}
 if(path.startsWith('/v3/payments/')){const e=[...items].find(([,v])=>v.id===path.split('/').pop());return Response.json(obj(e));}
 if(path==='/v3/receipts'){const [oid,r]=[...items].find(([,v])=>v.id===u.searchParams.get('payment_id'));return Response.json({type:'list',items:receipts.has(oid)?[{id:'receipt_'+r.id,payment_id:r.id,type:'payment',status:'succeeded',tax_system_code:1,items:r.body.receipt.items,settlements:[{type:'cashless',amount:r.body.amount}]}]:[]});}
 throw Error('unexpected provider path');
};
try{
 assert.equal((await sql.query('SELECT count(*)::int AS n FROM "MarketOrder"')).rows[0].n,0,'fresh fixture DB only');
 await sql.query(`INSERT INTO "User" (id,email,"passwordHash","updatedAt") VALUES ('buyer','provider-qa@example.test','fixture',now());
 INSERT INTO "MarketWarehouse" (id,name,"isActive","updatedAt") VALUES ('wh','Тестовый склад',true,now());
 INSERT INTO "MarketProduct" (id,title,category,"isActive","updatedAt") VALUES ('test-tag','Тест','CLOTHING',true,now());
 INSERT INTO "MarketSku" (id,"productId",code,variant,"priceMinor","updatedAt") VALUES ('sku','test-tag','QA-SKU','M',10000,now());
 INSERT INTO "MarketInventory" (id,"skuId","warehouseId","onHand",reserved,"updatedAt") VALUES ('inv','sku','wh',4,4,now());
 INSERT INTO "SiteSettings" (id,branding,homepage,stream,"liveResults",navigation,contacts,social,seo,legal,footer,registration,market,"updatedAt") VALUES ('default','{}','{}','{}','{}','{"featureControls":{"marketPilot":true}}','{}','{}','{}','{}','{}','{}','{"paymentProvider":"YOOKASSA"}',now()) ON CONFLICT(id) DO UPDATE SET market=excluded.market,navigation=excluded.navigation;`);
 async function make(id){await sql.query(`INSERT INTO "MarketOrder"(id,"userId","warehouseId","requestKey","totalMinor","currency","expiresAt","receivingMethod","receivingStageId") VALUES ($1,'buyer','wh',$2,10000,'RUB',now()+interval '30 min','PICKUP',NULL)`,[id,randomUUID()]);await sql.query(`INSERT INTO "MarketOrderLine"(id,"orderId","inventoryId","skuCode",title,variant,"priceMinor",quantity,"subtotalMinor") VALUES ($1,$2,'inv','QA-SKU','Тест','M',10000,1,10000)`,[randomUUID(),id]);await sql.query(`INSERT INTO "MarketSandboxCheckout"(id,"orderId",method,"warehouseId","locationLabel","goodsMinor","feeMinor","totalMinor","currency","updatedAt") VALUES ($1,$2,'PICKUP','wh','Тест',10000,0,10000,'RUB',now())`,[randomUUID(),id]);}
 await make('one');await make('two');await make('three');const key=randomUUID();
 // Actual Nest routing and DTO validation; identities below are injected fixture identities, not a production JWT smoke.
 const {Test}=require('@nestjs/testing'),{ValidationPipe}=require('@nestjs/common'),supertest=require('supertest');
 const {PrismaModule}=require('./dist/prisma/prisma.module.js');
 const {MarketModule}=require('./dist/market/market.module.js');
 const tm=await Test.createTestingModule({imports:[PrismaModule,MarketModule]}).overrideProvider(PrismaService).useValue(db).compile();app=tm.createNestApplication({logger:false});app.use((req,_res,next)=>{req.user={sub:req.headers['x-fixture-user'],role:['qa-staff','qa-refund-second','qa-onboarding'].includes(req.headers['x-fixture-user'])?'ADMIN':'PARTICIPANT'};next();});app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.listen(0,'127.0.0.1');const http=supertest(app.getHttpServer()),base='/market/sandbox/orders/one/provider-attempt';
 // Isolated DB and real HTTP routing: no provider request, secret values or mutations through this screen.
 const desk='/market/admin/sandbox/provider-onboarding', asAdmin=()=>http.get(desk).set('x-fixture-user','qa-onboarding'),beforeCalls=calls.length;
 await sql.query(`INSERT INTO "User" (id,email,"passwordHash",role,"isActive","updatedAt") VALUES ('qa-onboarding','onboarding@example.test','fixture','ADMIN',false,now())`);
 await http.get(desk).set('x-fixture-user','buyer').expect(403);
 await asAdmin().expect(403);await sql.query(`UPDATE "User" SET "isActive"=true WHERE id='qa-onboarding'`);
 await asAdmin().expect(200).expect('Cache-Control','private, no-store').expect(r=>{
   assert.equal(r.body.checks.shop,'READY');assert.equal(r.body.checks.redirect,'READY');assert.equal(r.body.checks.carrier,'DISABLED');
   assert.equal(r.body.externalVerified,false);assert.equal(r.body.commercialReady,false);assert.ok(!r.text.includes('USD_'));assert.ok(!r.text.includes(process.env.USD_YK_TEST_SECRET));
 });
 await http.post(desk).set('x-fixture-user','qa-onboarding').expect(404);
 for(const [name,value] of [['NODE_ENV','production'],['USD_MARKET_STOCK_OPERATIONS_ENABLED','true'],['USD_VENUE_LAN_MODE','true']]){
   const prior=process.env[name];try{process.env[name]=value;await asAdmin().expect(404);}finally{if(prior===undefined)delete process.env[name];else process.env[name]=prior;}
 }assert.equal(calls.length,beforeCalls,'offline report must not contact a provider');
 await http.get(base+'/availability').set('x-fixture-user','other').expect(404);await http.get(base+'/availability').set('x-fixture-user','buyer').expect(200,{available:true,existing:false});await http.get(base).set('x-fixture-user','buyer').expect(404);await http.post(base).set('x-fixture-user','buyer').send({version:1,requestKey:'bad',amount:'1.00'}).expect(400);

 await assert.rejects(s.start('other','one',1,key),e=>e.getStatus()===404);assert.equal(calls.length,0);
 process.env.USD_MARKET_YOOKASSA_TEST_ENABLED='false';await assert.rejects(s.start('buyer','one',1,key));assert.equal(calls.length,0);process.env.USD_MARKET_YOOKASSA_TEST_ENABLED='true';
 await assert.rejects(s.availability('other','one'));assert.deepEqual(await s.availability('buyer','one'),{available:true,existing:false});assert.equal(calls.length,0);const origin=process.env.USD_YK_TEST_RETURN_ORIGIN;process.env.USD_YK_TEST_RETURN_ORIGIN='https://app.usd-russia.ru';assert.equal((await s.availability('buyer','one')).available,false);process.env.USD_YK_TEST_RETURN_ORIGIN=origin;
 // The old imported/warehouse-only order could carry a mutable checkout
 // without an approved receiving intent. Both HTTP admission routes must
 // reject it before attestation or attempt creation; restore the fixture
 // afterwards so every original positive scenario tests a valid reservation.
 const intentState=async id=>({
  order:await db.marketOrder.findUniqueOrThrow({where:{id},select:{state:true,receivingMethod:true,receivingStageId:true,checkout:{select:{method:true,eventId:true,version:true}}}}),
  attempts:await db.marketProviderTestAttempt.count({where:{orderId:id}}),
  events:await db.marketSandboxPaymentEvent.count({where:{checkout:{orderId:id}}}),
  movements:await db.marketStockMovement.count(),
  stock:await db.marketInventory.findUniqueOrThrow({where:{id:'inv'},select:{onHand:true,reserved:true}}),
 });
 const negativeBase='/market/sandbox/orders/three/provider-attempt';
 for(const method of [null,'COURIER']){
  await sql.query(`UPDATE "MarketOrder" SET "receivingMethod"=$1,"receivingStageId"=NULL WHERE id='three'`,[method]);
  const before=await intentState('three'),beforeCalls=calls.length,beforePost=post;
  assert.equal(before.attempts,0);
  await http.get(negativeBase+'/availability').set('x-fixture-user','buyer').expect(200,{available:false,existing:false});
  await http.post(negativeBase).set('x-fixture-user','buyer').send({version:1,requestKey:randomUUID()}).expect(409);
  assert.equal(calls.length,beforeCalls,'invalid receiving intent must not contact test provider');assert.equal(post,beforePost);
  assert.ok(!items.has('three'));assert.deepEqual(await intentState('three'),before,'no attempt, order, stock or ledger mutation');
 }
 await sql.query(`UPDATE "MarketOrder" SET "receivingMethod"='PICKUP',"receivingStageId"=NULL WHERE id='three'`);
 await http.get(negativeBase+'/availability').set('x-fixture-user','buyer').expect(200,{available:true,existing:false});assert.equal(calls.length,0);
 await assert.rejects(s.start('buyer','one',2,key));assert.equal(post,0);
 let result=await Promise.all([s.start('buyer','one',1,key),s.start('buyer','one',1,key)]);assert.equal(post,1);assert.ok(result.some(r=>r.state==='PENDING'&&r.confirmationUrl));assert.equal((await s.status('buyer','one')).state,'PENDING');
 await sql.query(`UPDATE "SiteSettings" SET market=market || '{"storefrontPaused":true}'::jsonb WHERE id='default'`);assert.deepEqual(await s.availability('buyer','one'),{available:false,existing:true});assert.equal((await s.availability('buyer','two')).available,false);await sql.query(`UPDATE "SiteSettings" SET market=market || '{"storefrontPaused":false}'::jsonb WHERE id='default'`);
 await assert.rejects(s.start('buyer','one',1,randomUUID()));await assert.rejects(s.start('buyer','two',1,key));assert.equal(post,1);
 lost.add('two');const key2=randomUUID();assert.equal((await s.start('buyer','two',1,key2)).state,'SUBMITTED');const afterLost=post;
 assert.equal((await new MarketProviderTestService(db).start('buyer','two',1,key2)).state,'SUBMITTED');paid.add('two');result=await s.reconcile('buyer','two');assert.equal(result.state,'SUCCEEDED');assert.equal(result.fiscalState,'AWAITING');receipts.add('two');result=await s.reconcile('buyer','two');assert.equal(result.fiscalState,'REGISTERED');assert.equal(post,afterLost);await assert.rejects(reservation.cancel(actor,'two'),e=>e.getStatus()===409);
 await assert.rejects(s.status('other','two'));await assert.rejects(s.reconcile('other','two'));
 await sql.query(`UPDATE "MarketOrder" SET "expiresAt"=$1 WHERE id='one'`,[new Date(Date.now()-60000)]);assert.ok((await sql.query(`select "expiresAt"<clock_timestamp() as expired from "MarketOrder" where id='one'`)).rows[0].expired);paid.add('one');assert.equal((await s.reconcile('buyer','one')).state,'LATE_SUCCESS');
 await assert.rejects(sql.query(`UPDATE "MarketProviderTestAttempt" SET "quoteVersion"=4 WHERE "orderId"='two'`),/immutable/);
 assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "MarketOrder" WHERE state='HELD'`)).rows[0].n,3);assert.equal((await sql.query('SELECT count(*)::int AS n FROM "MarketStockMovement"')).rows[0].n,0);assert.deepEqual((await sql.query('SELECT "onHand",reserved FROM "MarketInventory" WHERE id=\'inv\'')).rows[0],{onHand:4,reserved:4});
 await make('race');const [start,cancel]=await Promise.allSettled([s.start('buyer','race',1,randomUUID()),reservation.cancel(actor,'race')]);const orderAfter=await db.marketOrder.findUnique({where:{id:'race'},select:{state:true,providerTestAttempt:{select:{id:true}}}});
 if(orderAfter.providerTestAttempt){assert.equal(orderAfter.state,'HELD');assert.equal(start.status,'fulfilled');assert.equal(cancel.status,'rejected');assert.equal(cancel.reason.getStatus(),409);}else{assert.equal(orderAfter.state,'CANCELLED');assert.equal(start.status,'rejected');assert.equal(cancel.status,'fulfilled');assert.ok(!items.has('race'));}
 await http.get(base).set('x-fixture-user','buyer').expect('Cache-Control','private, no-store').expect(200).expect(r=>assert.equal(r.body.state,'LATE_SUCCESS'));
 // A held EVENT quote is not a permanent entitlement to pay. Use real CMS /
 // stage / warehouse rows and the actual HTTP routes; the provider stays mocked.
 await sql.query(`INSERT INTO "Season"(id,name,year,"updatedAt") VALUES ('qa-season','QA',2040,now());
  INSERT INTO "Stage"(id,"seasonId","stageNumber",name,date,status,"updatedAt") VALUES
  ('qa-stage','qa-season',1,'QA',now(),'PUBLISHED',now()),('qa-next','qa-season',2,'Следующий',now(),'PUBLISHED',now());`);
 const eventBase='/market/sandbox/orders/held-event/provider-attempt',eventCfg={stageId:'qa-stage',warehouseId:'wh'};
 const setPickup=async pickup=>sql.query(`UPDATE "SiteSettings" SET market=(market-'eventPickup') || $1::jsonb WHERE id='default'`,[JSON.stringify(pickup===undefined?{}:{eventPickup:pickup})]);
 process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID='qa-stage';
 await make('held-event');await sql.query(`UPDATE "MarketOrder" SET "receivingMethod"='EVENT',"receivingStageId"='qa-stage' WHERE id='held-event'; UPDATE "MarketSandboxCheckout" SET method='EVENT',"eventId"='qa-stage' WHERE "orderId"='held-event'`);
 const ready=available=>http.get(eventBase+'/availability').set('x-fixture-user','buyer').expect(200,{available,existing:false});
 const attemptCount=async()=>Number((await sql.query(`SELECT count(*) FROM "MarketProviderTestAttempt" WHERE "orderId"='held-event'`)).rows[0].count);
 async function denied(reason){
  const before=calls.length,beforePost=post,beforeState=await intentState('held-event');await ready(false);
  await http.post(eventBase).set('x-fixture-user','buyer').send({version:1,requestKey:randomUUID()}).expect(409);
  assert.equal(calls.length,before,'ineligible EVENT must not contact provider: '+reason);assert.equal(post,beforePost);assert.equal(await attemptCount(),0,reason);assert.deepEqual(await intentState('held-event'),beforeState,'no order, stock or ledger mutation: '+reason);
 }
 for(const config of [null,undefined,{stageId:'qa-next',warehouseId:'wh'},{stageId:'qa-stage',warehouseId:'elsewhere'}]){
  await setPickup(config);await denied('CMS '+JSON.stringify(config));
 }
 await setPickup(eventCfg);await ready(true);
 await sql.query(`UPDATE "MarketOrder" SET "receivingStageId"='qa-next' WHERE id='held-event'`);await denied('reservation stage differs from checkout');
 await sql.query(`UPDATE "MarketOrder" SET "receivingStageId"='qa-stage' WHERE id='held-event'`);await ready(true);
 process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID='qa-next';await denied('sandbox stage no longer enabled');process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID='qa-stage';
 for(const status of ['DRAFT','COMPLETED','CANCELLED']){
  await sql.query(`UPDATE "Stage" SET status=$1::"StageStatus" WHERE id='qa-stage'`,[status]);await denied(status);
 }
 await sql.query(`UPDATE "Stage" SET status='PUBLISHED',"isDeleted"=true WHERE id='qa-stage'`);await denied('deleted stage');
 await sql.query(`UPDATE "Stage" SET "isDeleted"=false WHERE id='qa-stage'`);await sql.query(`UPDATE "MarketWarehouse" SET "isActive"=false WHERE id='wh'`);await denied('inactive warehouse');
 await sql.query(`UPDATE "MarketWarehouse" SET "isActive"=true WHERE id='wh'`);await ready(true);
 // Uncommitted stage closure is invisible to preview, but payment admission
 // must wait for that exact row, then observe the committed new status.
 const writer=new Client({connectionString:uri.href});await writer.connect();const preRacePost=post;
 const writerPid=(await writer.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
 let raced;
 try{
  await writer.query('BEGIN');await writer.query(`UPDATE "Stage" SET status='COMPLETED' WHERE id='qa-stage'`);
  await ready(true);
  raced=http.post(eventBase).set('x-fixture-user','buyer').send({version:1,requestKey:randomUUID()}).then(r=>r.status);
  const deadline=Date.now()+3500;let waiting=false;
  do{
   const r=await sql.query(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND $1::int=ANY(pg_blocking_pids(pid)) AND query LIKE '%FOR SHARE OF g,w%') AS yes`,[writerPid]);
   waiting=r.rows[0].yes;if(!waiting)await new Promise(r=>setTimeout(r,10));
  }while(!waiting&&Date.now()<deadline);
  assert.equal(waiting,true,'attempt waits for the concurrent stage decision');
  await writer.query('COMMIT');assert.equal(await raced,409);assert.equal(post,preRacePost);assert.equal(await attemptCount(),0);
 }finally{await writer.query('ROLLBACK');await writer.end();if(raced)await raced;}
 await ready(false);await sql.query(`UPDATE "Stage" SET status='PUBLISHED' WHERE id='qa-stage'`);await ready(true);
 const eventKey=randomUUID();await http.post(eventBase).set('x-fixture-user','buyer').send({version:1,requestKey:eventKey}).expect(201);
 assert.equal(post,preRacePost+1);assert.equal(await attemptCount(),1);await setPickup(null);
 assert.deepEqual(await s.availability('buyer','held-event'),{available:false,existing:true});
 assert.equal((await s.reconcile('buyer','held-event')).state,'PENDING');assert.equal(post,preRacePost+1);
 await (await import('./qa-market-provider-test-fulfillment.mjs')).testProviderFulfillment({http,db,sql,reservation,actor,paid,receipts,calls,items});
 console.log('PASS receiving intent: legacy NULL, wrong method and wrong event rejected without provider, order, stock or ledger mutation.');
 console.log('PASS EVENT: CMS off/unset/remapped stage or warehouse, sandbox pin, draft/completed/cancelled/deleted stage, inactive warehouse, stage closure race, positive EVENT and read-only recovery.');
 console.log('PASS PostgreSQL + HTTP: owner/synthetic gate, snapshot version, concurrent/replayed attempts, cross-order key, lost POST read-only recovery after restart, separate fiscal verification, late payment, immutable identity, no order/stock mutations.');
}finally{globalThis.fetch=old;await app?.close();await db.$disconnect();await sql.end();}
