import {ValidationPipe,type INestApplication} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import {randomUUID} from 'node:crypto';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../src/generated/prisma/client';
import request from 'supertest';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {InspectionsModule} from '../src/inspections/inspections.module';
import {RegistrationsModule} from '../src/registrations/registrations.module';
import {MarketModule} from '../src/market/market.module';
import {PrismaModule} from '../src/prisma/prisma.module';
import {PrismaService} from '../src/prisma/prisma.service';
import {pickupProofDigest,requirePickupUtcConnection} from '../src/market/market-event-pickup.policy';

const suite=process.env.USD_MARKET_EVENT_PICKUP_TEST==='1'?describe:describe.skip;
suite('online Market USD ID pickup on disposable PostgreSQL 18',()=>{
 const buyer='visitor-without-athlete',operator='fixture-operator',outsider='fixture-other-clerk',other='fixture-other-buyer',admin='fixture-admin';
 const issuer='fixture-issue-only';
 const stage='pickup-stage',point='pickup-point',alien='alien-point',wrongStage='alien-stage';
 const scope={stageId:stage,warehouseId:point};
 const fromBuyer='/market/sandbox/pickup-proof',fromDesk='/market/sandbox/desk/pickup-proof';
 const flags={USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true',
  USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'true',USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID:stage,USD_VENUE_LAN_MODE:'false',MAIL_ACCOUNT_ONLY:'true'};
 const previous=Object.fromEntries(Object.keys(flags).map(key=>[key,process.env[key]]));
 let db:PrismaService,app:INestApplication,nonUtcFixture:PrismaClient|undefined;
 const tokens:Record<string,string>={};
 const jwt=new JwtService({secret:'disposable-fixture-signing-key-only'});
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgres:','postgresql:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
   url.pathname!=='/usd_market_event_pickup_test'||url.search||url.hash)throw new Error('Empty loopback usd_market_event_pickup_test database required');
  Object.assign(process.env,flags);
  const builder=Test.createTestingModule({imports:[PrismaModule,MarketModule,InspectionsModule,RegistrationsModule]});
  // The actual production service pins UTC. Inject an intentionally unpinned
  // test-only dependency for the existing incompatibility/503 HTTP checks.
  // This is not a production bypass flag or a weakened clock guard.
  if(process.env.USD_PICKUP_EXPECT_NON_UTC==='1'){
   nonUtcFixture=new PrismaClient({adapter:new PrismaPg({connectionString:url.toString()})});
   builder.overrideProvider(PrismaService).useValue(nonUtcFixture);
  }
  const mod=await builder.compile();
  db=mod.get(PrismaService);app=mod.createNestApplication();
  await db.$connect();
  const [version]=await db.$queryRaw<{number:string}[]>`SELECT current_setting('server_version_num') AS number`;
  if(Number(version.number)<180000||Number(version.number)>=190000||await db.user.count()||await db.marketOrder.count())
   throw new Error('Empty PostgreSQL 18 fixture required');

  const reflector=mod.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.init();
  const judge=await db.role.create({data:{key:'fixture-judge',name:'Fixture judge',permissions:{stages:['view'],inspections:['view']}}});
  for(const id of [buyer,operator,outsider,other,admin,issuer]){
   await db.user.create({data:{id,email:id+'@example.invalid',passwordHash:'synthetic-fixture',emailVerifiedAt:new Date(),
    role:id===admin?'ADMIN':'PARTICIPANT',customRoleId:id===operator||id===buyer?judge.id:null}});
   const fid='family-'+id;
   await db.refreshSession.create({data:{familyId:fid,userId:id,tokenHash:'fixture-'+id,expiresAt:new Date(Date.now()+900000)}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',
    audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
  const season=await db.season.create({data:{name:'Synthetic fixture',year:2288}});
  for(const [stageNumber,id] of [[1,stage],[2,wrongStage]] as const)await db.stage.create({data:{id,seasonId:season.id,
   stageNumber,name:'Тестовый этап '+stageNumber,date:new Date(),status:'PUBLISHED'}});
  for(const id of [point,alien])await db.marketWarehouse.create({data:{id,name:'Тестовая точка '+id,isActive:true}});
  const expiresAt=new Date(Date.now()+600000);
  await db.marketIssueGrant.create({data:{userId:operator,warehouseId:point,method:'EVENT',eventRef:stage,expiresAt}});
  await db.marketIssueGrant.create({data:{userId:issuer,warehouseId:point,method:'EVENT',eventRef:stage,expiresAt}});
  await db.marketIssueGrant.create({data:{userId:outsider,warehouseId:alien,method:'EVENT',eventRef:stage,expiresAt}});
  const nav={featureControls:{marketPilot:true}},market={eventPickup:scope};
  await db.siteSettings.upsert({where:{id:'default'},update:{navigation:nav,market},create:
   {id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:nav,contacts:{},social:{},seo:{},legal:{},footer:{},registration:{},market}});
 },40000);
 afterAll(async()=>{
  if(app)await app.close();
  await nonUtcFixture?.$disconnect();
  for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
 });
 async function makeOrder(label:string,opts:{userId?:string;warehouseId?:string;eventId?:string;
  method?:'EVENT'|'PICKUP';state?:'HELD'|'TEST_PAID';approvedAmount?:number;ready?:boolean}={}){
  const warehouseId=opts.warehouseId??point,userId=opts.userId??buyer,method=opts.method??'EVENT';
  const product=await db.marketProduct.create({data:{title:'Товар '+label,category:'CLOTHING',isActive:true}});
  const sku=await db.marketSku.create({data:{productId:product.id,code:'UNIT-'+label.toUpperCase(),variant:'Чёрный · M',priceMinor:900}});
  const inv=await db.marketInventory.create({data:{warehouseId,skuId:sku.id,onHand:10,reserved:2}});
  const order=await db.marketOrder.create({data:{userId,warehouseId,requestKey:randomUUID(),state:opts.state??'TEST_PAID',
   expiresAt:new Date(Date.now()+600000),currency:'RUB',totalMinor:1800,lines:{create:{inventoryId:inv.id,skuCode:sku.code,
    title:product.title,variant:sku.variant,priceMinor:900,quantity:2,subtotalMinor:1800}},
   checkout:{create:{method,eventId:method==='EVENT'?(opts.eventId??stage):null,warehouseId,locationLabel:'Тестовая выдача',
    goodsMinor:1800,feeMinor:0,totalMinor:1800,currency:'RUB',events:{create:{
     requestKey:randomUUID(),outcome:'APPROVED',totalMinor:opts.approvedAmount??1800,currency:'RUB',
    }}}},
   ...(opts.ready?{eventPickupReady:{create:{preparedAt:new Date(),preparedById:operator}}}:{}),
  },include:{lines:true}});
  return {id:order.id,lineId:order.lines[0].id,inventoryId:inv.id};
 }
 it('releases only the scoped ready, paid order; protects partials, double scans, expiry, authorization and old PIN fallback',async()=>{
  const http=request(app.getHttpServer());
  const post=(path:string,who:string,body:object={})=>http.post(path).set('Authorization',tokens[who]).send(body);
  const get=(path:string,who:string)=>http.get(path).set('Authorization',tokens[who]);
  const checkBuyer=(expected:boolean)=>get(fromBuyer+'/status',buyer).expect(200,{eligible:expected});
  const ready=(id:string,who=operator,override={})=>post(fromDesk+'/orders/'+id+'/ready',who,{...scope,confirmed:true,...override});
  const mint=(who=buyer)=>post(fromBuyer,who);
  const scan=(proof:string,who=operator,override={})=>post(fromDesk+'/preview',who,{proof,...scope,...override});
  const issue=(proof:string,o:{id:string;lineId:string},quantity:number,who=operator,override={})=>
   post(fromDesk+'/issue',who,{proof,...scope,orderId:o.id,confirmed:true,items:[{lineId:o.lineId,quantity}],...override});
  await http.post(fromBuyer).expect(401);
  await get(fromDesk+'/context',outsider).expect(404);
  await get(fromDesk+'/context',operator).expect(200,{...scope,stageName:'Тестовый этап 1',warehouseName:'Тестовая точка '+point});
  await get(fromDesk+'/context',admin).expect(200);
  expect((await http.get('/market/status').expect(200)).body.eventPickupProof).toBe(true);
  await checkBuyer(false);await mint().expect(404);
  const order=await makeOrder('main'),another=await makeOrder('second'),unpaid=await makeOrder('unpaid',{state:'HELD'}),
   wrongPayment=await makeOrder('wrongpay',{approvedAmount:1799}),wrongPoint=await makeOrder('wrongpoint',{warehouseId:alien,ready:true}),
   wrongEvent=await makeOrder('wrongevent',{eventId:wrongStage,ready:true}),different=await makeOrder('different',{userId:other,ready:true}),
   oldPickup=await makeOrder('oldpickup',{method:'PICKUP',ready:true}),offline=await makeOrder('heldlocal',{ready:true});
  const batch=await db.marketOfflineBatch.create({data:{stageId:stage,warehouseId:point,terminalId:'local-fixture',
   centrePem:'fixture inert, not used as key',manifest:{},startsAt:new Date(Date.now()-60000),expiresAt:new Date(Date.now()-1000),
   orders:{create:{orderId:offline.id}}}});
  await ready(unpaid.id).expect(404);await ready(wrongPayment.id).expect(404);await ready(order.id,outsider).expect(404);
  await ready(order.id,operator,{warehouseId:alien}).expect(404);
  await get('/market/sandbox/orders/'+order.id+'/issue',buyer).expect(200).expect(res=>{
   expect(res.body).toMatchObject({readyAt:null,eventPickupProof:true});
  });
  await ready(order.id).expect(200);await ready(order.id).expect(200);
  await ready(another.id,admin).expect(200);
  await checkBuyer(true);
  expect(await db.participant.count()).toBe(0);
  const minted=(await mint().expect(201).expect('Cache-Control','private, no-store')).body;
  expect(minted.proof).toMatch(/^[a-zA-Z0-9_-]{43}$/);
  expect(await db.marketEventPickupProof.findUnique({where:{userId:buyer}})).toMatchObject({digest:pickupProofDigest(minted.proof)});
  await mint().expect(429).expect(res=>{
   expect(res.body).toMatchObject({code:'MARKET_PICKUP_REMINT_COOLDOWN',activeExpiresAt:minted.expiresAt});
   expect(res.body.retryAfterMs).toBeGreaterThan(0);expect(res.body.retryAfterMs).toBeLessThanOrEqual(5000);
   expect(res.body).not.toHaveProperty('proof');
  });
  await db.marketEventPickupProof.update({where:{userId:buyer},data:{warehouseId:alien}});
  await mint().expect(429).expect(res=>expect(res.body.activeExpiresAt).toBeNull());
  await db.marketEventPickupProof.update({where:{userId:buyer},data:{warehouseId:point}});
  await scan(minted.proof,outsider).expect(404);
  await scan(minted.proof,operator,{stageId:wrongStage}).expect(404);
  await scan('https://app.usd-russia.ru/usd-id/public').expect(400);
  const data=(await scan(minted.proof).expect(200).expect('Cache-Control','private, no-store')).body;
  expect(data.orders.map((o:{id:string})=>o.id).sort()).toEqual([order.id,another.id].sort());
  expect(data.orders[0]).not.toHaveProperty('userId');
  expect(data.orders[0]).not.toHaveProperty('totalMinor');
  const secret=minted.proof;
  for(const blocked of [unpaid,wrongPayment,wrongPoint,wrongEvent,different,oldPickup,offline])await issue(secret,blocked,1).expect(404);
  await issue(secret,order,3).expect(409);
  expect(await db.marketStockMovement.count()).toBe(0);
  // A rollback on mismatched inventory must leave the same live QR available.
  await db.marketInventory.update({where:{id:order.inventoryId},data:{reserved:0}});
  await issue(secret,order,1).expect(409);
  await scan(secret).expect(200);
  await db.marketInventory.update({where:{id:order.inventoryId},data:{reserved:2}});

  const grant=(await db.marketIssueGrant.findFirstOrThrow({where:{userId:operator}})).id;
  await db.marketIssueGrant.update({where:{id:grant},data:{revokedAt:new Date()}});
  await issue(secret,order,1).expect(404);
  await db.marketIssueGrant.update({where:{id:grant},data:{revokedAt:null}});
  await db.user.update({where:{id:buyer},data:{isActive:false}});
  await issue(secret,order,1).expect(404);
  await db.user.update({where:{id:buyer},data:{isActive:true}});
  const raced=await Promise.all([issue(secret,order,1),issue(secret,order,1)]);
  expect(raced.map(r=>r.status).sort((a,b)=>a-b)).toEqual([200,409]);
  expect(raced.find(r=>r.status===200)?.body).toEqual({partial:true,issuedAt:null,simulation:true});
  await issue(secret,another,1).expect(409);
  await scan(secret).expect(404);
  expect(await db.marketOrderLine.findUnique({where:{id:order.lineId}})).toMatchObject({issuedQuantity:1});
  expect(await db.marketInventory.findUnique({where:{id:order.inventoryId}})).toMatchObject({onHand:9,reserved:1});
  const readback=await get('/market/sandbox/desk/'+order.id,operator).expect(200);
  expect(readback.body).toMatchObject({partial:true,items:[{issuedQuantity:1}]});

  const rotating=(await mint().expect(201)).body.proof;
  const shiftedStart=Date.now()-6000;
  await db.marketEventPickupProof.update({where:{userId:buyer},data:{createdAt:new Date(shiftedStart),expiresAt:new Date(shiftedStart+120000)}});
  const rotated=(await mint().expect(201)).body.proof;
  await issue(rotating,order,1).expect(409);
  // Malformed rows that still look unexpired cannot be used to issue goods.
  const instant=Date.now();
  for(const [start,expiry] of [[instant+60_000,instant+30_000],[instant+60_000,instant+90_000],[instant-300_000,instant+10_000]]){
   await db.marketEventPickupProof.update({where:{userId:buyer},data:{createdAt:new Date(start),expiresAt:new Date(expiry)}});
   await scan(rotated).expect(404);
   await issue(rotated,order,1).expect(409);
  }
  expect(await db.marketInventory.findUnique({where:{id:order.inventoryId}})).toMatchObject({onHand:9,reserved:1});
  await db.marketEventPickupProof.update({where:{userId:buyer},data:{createdAt:new Date(Date.now()-121000),expiresAt:new Date(Date.now()-1000)}});
  await issue(rotated,order,1).expect(409);
  const finalProof=(await mint().expect(201)).body.proof;
  await issue(finalProof,order,1).expect(200).expect(res=>{expect(res.body).toMatchObject({partial:false,issuedAt:expect.any(String)})});
  expect(await db.marketInventory.findUnique({where:{id:order.inventoryId}})).toMatchObject({onHand:8,reserved:0});
  expect(await db.marketStockMovement.count({where:{orderId:order.id,kind:'ISSUE'}})).toBe(2);
  const audited=await db.auditLog.findMany({where:{entityId:order.id,action:'MARKET_EVENT_PICKUP_USD_ID'}});
  expect(audited).toHaveLength(2);expect(JSON.stringify(audited)).not.toContain(finalProof);
  expect(await db.marketOfflineOrder.findFirst({where:{batchId:batch.id,orderId:offline.id}})).toMatchObject({state:'HELD'});
  const unaffected=await makeOrder('unaffected',{ready:true});
  const preHandoff=(await mint().expect(201)).body.proof;
  await scan(preHandoff).expect(200).expect(res=>{expect(res.body.orders.map((o:{id:string})=>o.id)).not.toContain(offline.id);});
  // Set the same recorded custody-release state as a successful reconciliation,
  // under the locked order. This fixture does not exercise terminal signatures.
  await db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM "MarketOrder" WHERE id=${offline.id} FOR UPDATE`;
   await tx.marketOfflineOrder.update({where:{batchId_orderId:{batchId:batch.id,orderId:offline.id}},data:{state:'RELEASED'}});
   const [clock]=await tx.$queryRaw<{nowMs:bigint}[]>`SELECT (EXTRACT(EPOCH FROM clock_timestamp())*1000)::bigint AS "nowMs"`;
   await tx.marketOfflineBatch.update({where:{id:batch.id},data:{closedAt:new Date(Number(clock.nowMs)),closureDigest:'f'.repeat(64)}});
  });
  await scan(preHandoff).expect(200).expect(res=>{
   const ids=res.body.orders.map((o:{id:string})=>o.id);
   expect(ids).toContain(unaffected.id);expect(ids).not.toContain(offline.id);
  });
  await issue(preHandoff,offline,1).expect(404);
  await issue(preHandoff,unaffected,1).expect(200);
  const postHandoff=(await mint().expect(201)).body.proof;
  await scan(postHandoff).expect(200).expect(res=>{expect(res.body.orders.map((o:{id:string})=>o.id)).toContain(offline.id);});
  await issue(postHandoff,offline,1).expect(200);


  const buyerLegacy=(id:string)=>'/market/sandbox/orders/'+id;
  const eventStatus=(id:string,expected:boolean)=>get(buyerLegacy(id)+'/issue',buyer).expect(200)
   .expect(res=>{expect(res.body.eventPickupProof).toBe(expected)});
  const mintPin=(id:string)=>post(buyerLegacy(id)+'/issue-code',buyer);
  await eventStatus(another.id,true);
  await mintPin(another.id).expect(409);
  await eventStatus(wrongPoint.id,false);
  const otherPointPin=(await mintPin(wrongPoint.id).expect(201)).body.pin;
  await post('/market/sandbox/desk/'+wrongPoint.id,outsider,{pin:otherPointPin,confirmed:true}).expect(201);

  // The new feature may be switched on at process level but not usable in the CMS.
  // Leave the previous online method intact, then fence the old already-issued PIN
  // immediately when the configured stage/warehouse comes back.
  await db.siteSettings.update({where:{id:'default'},data:{market:{}}});
  await eventStatus(another.id,false);
  await get(fromDesk+'/context',operator).expect(404);
  const oldEventPin=(await mintPin(another.id).expect(201)).body.pin;
  let concurrentPin:Promise<{status:number}>|undefined;
  await db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('usd-site-settings'))`;
   concurrentPin=mintPin(another.id).then(result=>result);
   // Observe that the HTTP mutation is waiting on the same lock as the CMS,
   // rather than racing the enable save against an obsolete snapshot.
   const deadline=Date.now()+2000;
   let waiting=false;
   while(!waiting&&Date.now()<deadline){
    const [row]=await tx.$queryRaw<{waiting:boolean}[]>`SELECT EXISTS (
     SELECT 1 FROM pg_locks WHERE locktype='advisory' AND mode='ShareLock' AND NOT granted
    ) AS waiting`;
    waiting=row.waiting;
    if(!waiting)await new Promise(resolve=>setTimeout(resolve,10));
   }
   expect(waiting).toBe(true);
   await tx.siteSettings.update({where:{id:'default'},data:{market:{eventPickup:scope}}});
  });
  expect((await concurrentPin)!.status).toBe(409);
  await eventStatus(another.id,true);
  await post('/market/sandbox/desk/'+another.id,operator,{pin:oldEventPin,confirmed:true}).expect(409);

  const completed=await makeOrder('completed',{ready:true});
  await db.stage.update({where:{id:stage},data:{status:'COMPLETED'}});
  await eventStatus(completed.id,false);
  await get(fromDesk+'/context',operator).expect(404);
  const completedPin=(await mintPin(completed.id).expect(201)).body.pin;
  await post('/market/sandbox/desk/'+completed.id,operator,{pin:completedPin,confirmed:true}).expect(201);
  await db.stage.update({where:{id:stage},data:{status:'PUBLISHED'}});
  await eventStatus(another.id,true);

  const old=(await post('/market/sandbox/orders/'+oldPickup.id+'/issue-code',buyer).expect(201)).body;
  await post('/market/admin/sandbox/issue/'+oldPickup.id,admin,{pin:old.pin,confirmed:true}).expect(201);
  process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED='false';
  await checkBuyer(false);await mint().expect(404);
  const rollback=(await post('/market/sandbox/orders/'+another.id+'/issue-code',buyer).expect(201)).body;
  await post('/market/sandbox/desk/'+another.id,operator,{pin:rollback.pin,confirmed:true}).expect(201);
 });
 it('carries one auto-SKU through receipt, transfer, reservation, pickup, quarantine, refund and resale via HTTP',async()=>{
  const http=request(app.getHttpServer());
  const post=(path:string,who:string,body:object={})=>http.post('/market/'+path).set('Authorization',tokens[who]).send(body);
  const oldTransfer=process.env.USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED;
  const oldProof=process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED;
  process.env.USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED='true';
  process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED='true';
  try {
   // No direct writes to products, stock, orders, grants or ledger in this journey.
   const product=(await post('admin/products',admin,{title:'Футболка этапа',category:'CLOTHING',isActive:true}).expect(201)).body;
   const sku=(await post('admin/products/'+product.id+'/variants',admin,{requestKey:randomUUID(),
    variant:'Чёрный · M',color:'Чёрный',size:'M',priceMinor:900,isActive:true}).expect(201)).body;
   expect(sku.code).toEqual(expect.any(String));
   const supplier=(await post('admin/sandbox/suppliers',admin,{name:'Тестовый поставщик этапа',isActive:true}).expect(201)).body;
   const receiptInput={warehouseId:alien,supplierId:supplier.id,batchCode:'USD-END-TO-END',receivedOn:'2026-01-01',
    requestKey:randomUUID(),lines:[{skuId:sku.id,quantity:8,unitCostMinor:400}]};
   const receiving='admin/sandbox/receiving/documents';
   const receipt=(await post(receiving,admin,receiptInput).expect(201)).body;
   expect(receipt.totalQuantity).toBe(8);expect((await post(receiving,admin,receiptInput).expect(201)).body.id).toBe(receipt.id);
   const transfer='admin/sandbox/transfer-documents';
   const sent=(await post(transfer,admin,{requestKey:randomUUID(),fromId:alien,toId:point,reason:'На выдачу',
    lines:[{skuId:sku.id,quantity:5}]}).expect(201)).body;
   await post(transfer+'/'+sent.documentId+'/operations',admin,{kind:'RECEIVE',requestKey:randomUUID(),reason:'Принято',
    lines:[{lineId:sent.lines[0].lineId,quantity:5}]}).expect(201);
   const balance=(warehouseId:string)=>db.marketInventory.findFirstOrThrow({where:{skuId:sku.id,warehouseId}});
   expect(await balance(alien)).toMatchObject({onHand:3,reserved:0});
   expect(await balance(point)).toMatchObject({onHand:5,reserved:0});
   const held=(await post('orders',other,{requestKey:randomUUID(),warehouseId:point,receivingMethod:'EVENT',
    receivingStageId:stage,quotedTotalMinor:1800,items:[{skuId:sku.id,quantity:2,expectedColor:'Чёрный',expectedSize:'M'}]}).expect(201)).body;
   expect(held.state).toBe('HELD');expect(await balance(point)).toMatchObject({onHand:5,reserved:2});
   const path='sandbox/orders/'+held.id,lineId=held.lines[0].id;
   const plan=(await post(path+'/plan',other,{method:'EVENT',expectedTotalMinor:1800,expectedEventId:stage}).expect(201)).body;
   const payment=(await post(path+'/simulate',other,{requestKey:randomUUID(),version:plan.version,status:'APPROVE',
     confirmed:true,totalMinor:1800,currency:'RUB'}).expect(201)).body;
   expect(payment.simulation).toBe(true);
   const desk='sandbox/desk/pickup-proof/';
   await post(desk+'orders/'+held.id+'/ready',operator,{...scope,confirmed:true}).expect(200);
   const issued=(await post('sandbox/pickup-proof',other).expect(201)).body;
   await post(desk+'preview',operator,{...scope,proof:issued.proof}).expect(200);
   expect(await balance(point)).toMatchObject({onHand:5,reserved:2});
   await post(desk+'issue',operator,{...scope,proof:issued.proof,orderId:held.id,confirmed:true,items:[{lineId,quantity:2}]}).expect(200);
   expect(await balance(point)).toMatchObject({onHand:3,reserved:0});
   const claimed=(await post(path+'/returns',other,{requestKey:randomUUID(),lineId,quantity:1,reason:'Размер не подошёл'}).expect(201)).body;
   const quarantine=await http.patch('/market/admin/sandbox/returns/'+claimed.id).set('Authorization',tokens[admin])
    .send({action:'RECEIVE',revision:claimed.revision}).expect(200);
   expect(quarantine.body.state).toBe('QUARANTINED');expect(await balance(point)).toMatchObject({onHand:3,reserved:0});
   const orderAgain={requestKey:randomUUID(),warehouseId:point,receivingMethod:'EVENT',receivingStageId:stage,
    quotedTotalMinor:3600,items:[{skuId:sku.id,quantity:4,expectedColor:'Чёрный',expectedSize:'M'}]};
   // The quarantined return has not restored sellable stock. A second buyer cannot reserve it.
   await post('orders',buyer,orderAgain).expect(409);
   const settlement=async()=>(await http.get('/market/admin/sandbox/settlement').set('Authorization',tokens[admin]).expect(200)).body.totals;
   const beforeRefund=await settlement();
   const refundPath='/market/admin/sandbox/returns/'+claimed.id;
   const restock=()=>http.patch(refundPath).set('Authorization',tokens[admin]).send({action:'RESTOCK',revision:quarantine.body.revision});
   const decisions=await Promise.all([restock(),restock()]);
   expect(decisions.map(r=>r.status).sort()).toEqual([200,409]);
   expect(decisions.find(r=>r.status===200)?.body).toMatchObject({state:'TEST_REFUNDED',creditMinor:900});
   expect(await balance(point)).toMatchObject({onHand:4,reserved:0});
   const afterRefund=await settlement();
   expect(afterRefund.refunds-beforeRefund.refunds).toBe(1);
   expect(afterRefund.refundMinor-beforeRefund.refundMinor).toBe(900);
   expect(afterRefund.grossMinor).toBe(beforeRefund.grossMinor);
   // The now-available returned item can be sold, but not a fifth one.
   const replay=(await post('orders',buyer,orderAgain).expect(201)).body;
   expect(replay.state).toBe('HELD');expect(await balance(point)).toMatchObject({onHand:4,reserved:4});
   await post('orders',buyer,{...orderAgain,requestKey:randomUUID(),quotedTotalMinor:900,items:[{...orderAgain.items[0],quantity:1}]}).expect(409);
   const cancel=()=>http.patch('/market/orders/me/'+replay.id+'/cancel').set('Authorization',tokens[buyer]).send({});
   await cancel().expect(200);await cancel().expect(200);
   expect(await balance(point)).toMatchObject({onHand:4,reserved:0});
   expect(await balance(alien)).toMatchObject({onHand:3,reserved:0});
   const ledger=await db.marketStockMovement.findMany({where:{inventory:{skuId:sku.id}},select:{kind:true,quarantineDelta:true}});
   expect(ledger.map(l=>l.kind).sort()).toEqual(['LOT_RECEIVE','TRANSFER_OUT','TRANSFER_IN','RESERVE','ISSUE','QUARANTINE','RETURN_RESTOCK','RESERVE','RELEASE'].sort());
   expect(ledger.reduce((sum,l)=>sum+l.quarantineDelta,0)).toBe(0);
  } finally {
   if(oldTransfer===undefined)delete process.env.USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED;
   else process.env.USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED=oldTransfer;
   if(oldProof===undefined)delete process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED;
   else process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED=oldProof;
  }
 },30000);
 it('binds the current sports identity to the pickup buyer without requiring a sports account for standalone handoff',async()=>{
  const http=request(app.getHttpServer());
  const post=(path:string,who:string,body:object={})=>http.post(path).set('Authorization',tokens[who]).send(body);
  const sportsToken='a'.repeat(48),differentToken='b'.repeat(48),aliasToken='c'.repeat(48),rotatedToken='d'.repeat(48);
  const [profile,offProfile,mergedProfile]=await Promise.all([
   db.participant.create({data:{firstName:'Тест',lastName:'Покупатель',usdIdToken:sportsToken}}),
   db.participant.create({data:{firstName:'Тест',lastName:'Другой участник',usdIdToken:differentToken}}),
   db.participant.create({data:{firstName:'Тест',lastName:'Старый профиль',usdIdToken:aliasToken,isPublic:false}}),
  ]);
  await db.participantMergeRedirect.create({data:{sourceId:mergedProfile.id,targetId:profile.id,mergedByUserId:admin,recovery:{}}});
  await db.user.update({where:{id:other},data:{participantId:profile.id}});
  await db.marketEventPickupProof.deleteMany({where:{userId:other}});
  const order=await makeOrder('bound',{userId:other,ready:true});
  const spectatorOrder=await makeOrder('spectatorbound',{userId:buyer,ready:true});
  const movementBefore=await db.marketStockMovement.count();
  const flag=process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED;
  process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED='true';
  try{
   const proof=(await post(fromBuyer,other).expect(201)).body.proof;
   const lookup={...scope,proof,sportsToken};
   const handoff={...lookup,orderId:order.id,confirmed:true,items:[{lineId:order.lineId,quantity:2}]};
   await post(fromDesk+'/preview',operator,lookup).expect(200).expect(res=>{
    expect(res.body.orders.map((o:{id:string})=>o.id)).toContain(order.id);
    expect(res.body.orders.map((o:{id:string})=>o.id)).not.toContain(spectatorOrder.id);
    expect(JSON.stringify(res.body)).not.toContain(sportsToken);
    expect(JSON.stringify(res.body)).not.toContain(proof);
    expect(JSON.stringify(res.body)).not.toContain(profile.id);
   });
   const sportsLookup='/inspections/usd-id/'+sportsToken+'?stageId='+stage;
   const lookupWith=(staff:string)=>http.get(sportsLookup).set('Authorization',tokens[staff]);
   await lookupWith(operator).expect(200).expect(res=>expect(res.body.id).toBe(profile.id));
   await lookupWith(buyer).expect(200); // inspection-only judge
   await lookupWith(issuer).expect(403); // a Market grant never confers sports rights
   await post(fromDesk+'/preview',issuer,lookup).expect(200);
   await post(fromDesk+'/preview',buyer,lookup).expect(404);
   await post(fromDesk+'/issue',buyer,handoff).expect(404);
   await post(fromDesk+'/preview',outsider,lookup).expect(404); // other point's clerk
   await post(fromDesk+'/preview',operator,{...lookup,stageId:wrongStage}).expect(404);
   await post(fromDesk+'/preview',operator,{...lookup,sportsToken:'B'.repeat(48)}).expect(400);
   await post(fromDesk+'/preview',operator,{...lookup,sportsToken:null}).expect(400);
   for(const unmatched of [differentToken,aliasToken]){
    await post(fromDesk+'/preview',operator,{...lookup,sportsToken:unmatched}).expect(404);
    await post(fromDesk+'/issue',operator,{...handoff,sportsToken:unmatched}).expect(404);
   }
   await post(fromDesk+'/issue',operator,{...handoff,confirmed:false}).expect(400);
   expect(await db.marketStockMovement.count()).toBe(movementBefore);
   expect(await db.marketInventory.findUnique({where:{id:order.inventoryId}})).toMatchObject({onHand:10,reserved:2});

   // Existing receipts do not make a public USD ID still valid after rotation.
   await db.participant.update({where:{id:profile.id},data:{usdIdToken:rotatedToken}});
   await post(fromDesk+'/issue',operator,handoff).expect(404);
   await post(fromDesk+'/preview',operator,lookup).expect(404);
   expect(await db.marketEventPickupProof.findUnique({where:{userId:other}})).toMatchObject({digest:pickupProofDigest(proof)});
   expect(await db.marketStockMovement.count()).toBe(movementBefore);
   // Even the same currently linked passport cannot match after account linkage changes.
   await db.user.update({where:{id:other},data:{participantId:offProfile.id}});
   await post(fromDesk+'/preview',operator,{...lookup,sportsToken:rotatedToken}).expect(404);
   await post(fromDesk+'/issue',operator,{...handoff,sportsToken:rotatedToken}).expect(404);
   await db.user.update({where:{id:other},data:{participantId:profile.id}});

   await post(fromDesk+'/preview',operator,{...lookup,sportsToken:rotatedToken}).expect(200);
   await post(fromDesk+'/issue',operator,{...handoff,sportsToken:rotatedToken}).expect(200).expect(res=>{
    expect(res.body).toMatchObject({partial:false,issuedAt:expect.any(String),simulation:true});
   });
   await post(fromDesk+'/issue',operator,{...handoff,sportsToken:rotatedToken}).expect(409);
   await makeOrder('boundnext',{userId:other,ready:true});
   const freshProof=(await post(fromBuyer,other).expect(201)).body.proof;
   await post(fromDesk+'/preview',operator,{...lookup,proof:freshProof,sportsToken:rotatedToken}).expect(200).expect(res=>{
    expect(res.body.orders.map((o:{id:string})=>o.id)).not.toContain(order.id);
   });
   await post(fromDesk+'/issue',operator,{...handoff,proof:freshProof,sportsToken:rotatedToken}).expect(404);
   const audit=await db.auditLog.findMany({where:{entityId:order.id,action:'MARKET_EVENT_PICKUP_USD_ID'}});
   expect(audit).toHaveLength(1);
   for(const secret of [proof,sportsToken,rotatedToken])expect(JSON.stringify(audit)).not.toContain(secret);
   expect(await db.marketInventory.findUnique({where:{id:order.inventoryId}})).toMatchObject({onHand:8,reserved:0});
   await db.marketEventPickupProof.deleteMany({where:{userId:buyer}});
   const spectatorProof=(await post(fromBuyer,buyer).expect(201)).body.proof;
   await post(fromDesk+'/preview',operator,{...scope,proof:spectatorProof,sportsToken:rotatedToken}).expect(404);
   await post(fromDesk+'/preview',operator,{...scope,proof:spectatorProof}).expect(200).expect(res=>{
    expect(res.body.orders.map((o:{id:string})=>o.id)).toContain(spectatorOrder.id);
   });
   process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED='false';
   await post(fromDesk+'/preview',operator,{...lookup,proof:freshProof,sportsToken:rotatedToken}).expect(404);
   await post(fromDesk+'/issue',operator,{...handoff,proof:freshProof,sportsToken:rotatedToken}).expect(404);
   await http.get('/inspections/usd-id/'+rotatedToken+'?stageId='+stage).set('Authorization',tokens[operator]).expect(200);
  }finally{
   if(flag===undefined)delete process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED;
   else process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED=flag;
  }
 },30000);
 it('blocks Market handoff on the LAN even with a valid paired QR, ready stock and an active operator grant',async()=>{
  const http=request(app.getHttpServer());
  const get=(path:string,who:string)=>http.get(path).set('Authorization',tokens[who]);
  const post=(path:string,who:string,body:object={})=>http.post(path).set('Authorization',tokens[who]).send(body);
  const sportsToken='5'.repeat(48);
  const profile=await db.participant.create({data:{firstName:'Тест',lastName:'Только спорт на LAN',usdIdToken:sportsToken}});
  const existingBuyer=await db.user.findUniqueOrThrow({where:{id:buyer},select:{participantId:true}});
  const order=await makeOrder('lan-guard-valid',{ready:true});
  const previous={mode:process.env.USD_VENUE_LAN_MODE,proof:process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED};
  process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED='true';
  try{
   await db.user.update({where:{id:buyer},data:{participantId:profile.id}});
   await db.marketEventPickupProof.deleteMany({where:{userId:buyer}});
   const {body:{proof}}=await post(fromBuyer,buyer).expect(201);
   const preview={...scope,proof,sportsToken};
   const issue={...preview,confirmed:true,orderId:order.id,items:[{lineId:order.lineId,quantity:1}]};
   await get(fromDesk+'/context',operator).expect(200);
   await post(fromDesk+'/preview',operator,preview).expect(200).expect(res=>{
    expect(res.body.orders.map((o:{id:string})=>o.id)).toContain(order.id);
   });
   const untouchedProof=await db.marketEventPickupProof.findUnique({where:{userId:buyer}});
   expect(untouchedProof?.digest).toBe(pickupProofDigest(proof));
   const previousMovements=await db.marketStockMovement.count();

   process.env.USD_VENUE_LAN_MODE='true';
   await get(fromBuyer+'/status',buyer).expect(200,{eligible:false});
   await get(fromDesk+'/context',operator).expect(404);
   await post(fromDesk+'/preview',operator,preview).expect(403);
   await post(fromDesk+'/issue',operator,issue).expect(403);
   await post(fromDesk+'/issue',admin,issue).expect(403);
   await post(fromBuyer,buyer).expect(403);
   expect(await db.marketOrderLine.findUnique({where:{id:order.lineId}})).toMatchObject({issuedQuantity:0});
   expect(await db.marketInventory.findUnique({where:{id:order.inventoryId}})).toMatchObject({onHand:10,reserved:2});
   expect(await db.marketEventPickupProof.findUnique({where:{userId:buyer}})).toEqual(untouchedProof);
   expect(await db.marketStockMovement.count()).toBe(previousMovements);
  }finally{
   if(previous.mode===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=previous.mode;
   if(previous.proof===undefined)delete process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED;
   else process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED=previous.proof;
   await db.marketEventPickupProof.deleteMany({where:{userId:buyer}});
   await db.user.update({where:{id:buyer},data:{participantId:existingBuyer.participantId}});
  }
 });
 it('offers only the second available car in the active visit and registers a partial existing configuration once',async()=>{
  const http=request(app.getHttpServer());
  const post=(path:string,who:string,body:object={})=>http.post(path).set('Authorization',tokens[who]).send(body);
  const allow='/registrations/on-site/available-cars';
  const season=await db.season.create({data:{name:'Second car fixture',year:2289,status:'ACTIVE'}});
  const fixtureStage=await db.stage.create({data:{seasonId:season.id,stageNumber:1,name:'Тестовый въезд',
   date:new Date(),status:'PUBLISHED',registrationOpen:false}});
  const profile=await db.participant.create({data:{firstName:'Тест',lastName:'Две машины'}});
  const alienProfile=await db.participant.create({data:{firstName:'Тест',lastName:'Другой визит'}});
  const [first,second,archived,foreign]=await Promise.all([
   ['Т001ЕС77',profile.id,true],['Т002ЕС77',profile.id,true],['Т003ЕС77',profile.id,false],['Т004ЕС77',alienProfile.id,true],
  ].map(([label,participantId,isActive])=>db.car.create({data:{registrationNumber:label as string,participantId:participantId as string,
   isActive:isActive as boolean,brand:'Lada',model:'Тестовая'}})));
  const dirSub=await db.direction.create({data:{name:'SPL'}}),dirFront=await db.direction.create({data:{name:'BFSPL'}});
  const clsSub=await db.class.create({data:{name:'SPL Тест',code:'FIXTURE_SECOND_CAR_SPL',directionId:dirSub.id}});
  const clsFront=await db.class.create({data:{name:'BFSPL Тест',code:'FIXTURE_SECOND_CAR_FRONT',directionId:dirFront.id}});
  await db.stageClass.createMany({data:[clsSub.id,clsFront.id].map(classId=>({stageId:fixtureStage.id,classId}))});
  const equipment={brand:'Тест',model:'SUB',type:'SUBWOOFER' as const,direction:'SUB' as const};
  const realVersion=(carId:string)=>db.carConfiguration.create({
   data:{carId,name:'Существующая конфигурация',versions:{create:{version:1,audioComponents:{create:equipment}}}},
   include:{versions:true},
  });
  const firstVersion=(await realVersion(first.id)).versions[0],secondVersion=(await realVersion(second.id)).versions[0];
  const cancelled=await db.registration.create({data:{
   stageId:fixtureStage.id,participantId:profile.id,carId:second.id,configurationVersionId:secondVersion.id,
   configurationSnapshot:{},participantNumber:-1,status:'CANCELLED',source:'PRE_REGISTRATION',
  }});
  const authStaff=async(key:string,permissions:Record<string,string[]>)=>{
   const role=await db.role.create({data:{key,name:key,permissions}});
   const staff=await db.user.create({data:{email:key+'@example.invalid',passwordHash:'fixture-only',emailVerifiedAt:new Date(),role:'PARTICIPANT',customRoleId:role.id}});
   const fid=randomUUID();
   await db.refreshSession.create({data:{familyId:fid,userId:staff.id,tokenHash:'fixture-'+key,expiresAt:new Date(Date.now()+900000)}});
   tokens[key]='Bearer '+jwt.sign({sub:staff.id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',
    audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
   return key;
  };
  const full=await authStaff('gate-second-car-full',{registrations:['create'],inspections:['view'],participants:['view']});
  const noGarage=await authStaff('gate-second-car-no-garage',{registrations:['create'],inspections:['view']});
  const noInspection=await authStaff('gate-second-car-no-inspection',{registrations:['create'],participants:['view']});
  const legalBefore=await db.siteSettings.findUniqueOrThrow({where:{id:'default'},select:{legal:true,contacts:true}});
  const beforeLan=process.env.USD_VENUE_LAN_MODE,beforePin=process.env.VENUE_STAGE_ID;
  await db.siteSettings.update({where:{id:'default'},data:{
   contacts:{email:'fixture@example.invalid'},
   legal:{legalApproved:true,legalVersion:'fixture-v1',ipName:'Организатор',privacyText:'Политика',consentText:'Согласие',
    termsText:'Условия',documents:{officialProtocolConsent:{targetId:'legal-document-officialProtocolConsent-fixture',url:'https://example.invalid/fixture.docx'}}},
  }});
  try{
   const visit={stageId:fixtureStage.id,participantId:profile.id};
   const submitted={...visit,source:'ON_SITE',rulesAccepted:true,privacyConsent:true,termsAccepted:true,protocolConsent:true};
   await post(allow,full,visit).expect(404); // no current first vehicle; no garage enumeration
   const firstRegistration=await post('/registrations',full,{...submitted,carId:first.id,
    configurationVersionId:firstVersion.id,classIds:[clsSub.id]}).expect(201);
   await post(allow,full,visit).expect(200,{carIds:[second.id]}).expect('Cache-Control','private, no-store');
   await post(allow,admin,visit).expect(200,{carIds:[second.id]});
   await post(allow,noGarage,visit).expect(403);
   await post(allow,noInspection,visit).expect(403);
   await post(allow,operator,visit).expect(403); // market grant and inspection/view do not grant registration/create
   await post(allow,buyer,visit).expect(403);
   await http.post(allow).send(visit).expect(401);
   await post(allow,full,{...visit,participantId:alienProfile.id}).expect(404);
   await post(allow,full,{...visit,unexpected:'do not accept'}).expect(400);
   await db.stage.update({where:{id:fixtureStage.id},data:{status:'COMPLETED'}});
   await post(allow,full,visit).expect(409);
   await db.stage.update({where:{id:fixtureStage.id},data:{status:'PUBLISHED'}});
   process.env.USD_VENUE_LAN_MODE='true';process.env.VENUE_STAGE_ID=randomUUID();
   await post(allow,full,visit).expect(404);
   process.env.USD_VENUE_LAN_MODE='false';

   const before=await db.carConfiguration.count({where:{carId:second.id}});
   const secondWrite={...submitted,carId:second.id,configurationVersionId:secondVersion.id,
    classIds:[clsSub.id,clsFront.id],deferredEquipmentClassIds:[clsFront.id]};
   const race=await Promise.all([post('/registrations',full,secondWrite),post('/registrations',full,secondWrite)]);
   expect(race.map(r=>r.status).sort((a,b)=>a-b)).toEqual([201,409]);
   const success=race.find(r=>r.status===201)!;
   expect(success.body).toMatchObject({id:cancelled.id,status:'ACTIVE',carId:second.id,
    configurationVersionId:secondVersion.id,configurationSnapshot:{configurationPending:true,
     deferredEquipmentClassIds:[clsFront.id],deferredEquipmentZones:['FRONT']}});
   expect(success.body.participantNumber).not.toBe(firstRegistration.body.participantNumber);
   await post('/registrations',full,secondWrite).expect(409);
   expect(await db.registration.count({where:{stageId:fixtureStage.id,carId:second.id}})).toBe(1);
   expect(await db.registration.count({where:{stageId:fixtureStage.id,participantId:profile.id,status:'ACTIVE'}})).toBe(2);
   expect(await db.carConfiguration.count({where:{carId:second.id}})).toBe(before);
   expect(await db.carConfigurationVersion.count({where:{configuration:{carId:second.id}}})).toBe(1);
   await post(allow,full,visit).expect(200,{carIds:[]});
   expect(await db.car.findUniqueOrThrow({where:{id:archived.id}})).toMatchObject({isActive:false});
   expect(await db.registration.count({where:{stageId:fixtureStage.id,carId:foreign.id}})).toBe(0);
  }finally{
   if(beforeLan===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=beforeLan;
   if(beforePin===undefined)delete process.env.VENUE_STAGE_ID;else process.env.VENUE_STAGE_ID=beforePin;
   await db.siteSettings.update({where:{id:'default'},data:{legal:legalBefore.legal!,contacts:legalBefore.contacts!}});
  }
 },30000);
 it('enforces the actual connection clock on desk and buyer HTTP endpoints',async()=>{
  const http=request(app.getHttpServer());
  const get=(path:string,who:string)=>http.get(path).set('Authorization',tokens[who]);
  const nonUtc=process.env.USD_PICKUP_EXPECT_NON_UTC==='1';
  const [clock]=await db.$queryRaw<{zone:string}[]>`SELECT current_setting('TimeZone') AS zone`;
  const previous=process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED;
  process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED='true';
  try {
   if(!nonUtc){
    await get(fromDesk+'/context',admin).expect(200);
    return;
   }
   expect(clock.zone).toBe('Europe/Berlin');
   const stockBefore=await db.marketStockMovement.count(),proofBefore=await db.marketEventPickupProof.count();
   for(const [path,who] of [[fromDesk+'/context',admin],[fromDesk+'/context',operator],[fromBuyer+'/status',buyer]]){
    const res=await get(path,who).expect(503);expect(res.body.code).toBe('MARKET_PICKUP_CLOCK_UNAVAILABLE');
   }
   await http.post(fromBuyer).set('Authorization',tokens[buyer]).send({}).expect(503);
   expect(await db.marketStockMovement.count()).toBe(stockBefore);
   expect(await db.marketEventPickupProof.count()).toBe(proofBefore);
   process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED='false';
   await get(fromBuyer+'/status',buyer).expect(200,{eligible:false});
  } finally {
   if(previous===undefined)delete process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED;
   else process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED=previous;
  }
 });
 it('refuses non-UTC database sessions before issuing or consuming a pickup QR',async()=>{
  for(const zone of ['UTC','Europe/Berlin','America/New_York']){
   await db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT set_config('TimeZone',${zone},true)`;
    if(zone==='UTC')await expect(requirePickupUtcConnection(tx)).resolves.toBeUndefined();
    else await expect(requirePickupUtcConnection(tx)).rejects.toMatchObject({status:503,
      response:{code:'MARKET_PICKUP_CLOCK_UNAVAILABLE'}});
   });
  }
 });

});
