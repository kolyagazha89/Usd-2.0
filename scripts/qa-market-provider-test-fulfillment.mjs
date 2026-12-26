// Scenario in qa-market-provider-test-db.mjs: a fresh loopback PostgreSQL, actual Nest HTTP, fake provider transport only.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../backend/package.json',import.meta.url));
export async function testProviderFulfillment({http,db,sql,reservation,actor,paid,receipts,calls,items}){
 const {MarketSandboxService}=require('./dist/market/market-sandbox.service.js');
 const {MarketShipmentService}=require('./dist/market/market-shipment.service.js');
 const {MarketIssueService}=require('./dist/market/market-issue.service.js');
 const {MarketReturnService}=require('./dist/market/market-return.service.js');
 const shipments=new MarketShipmentService(db),sandbox=new MarketSandboxService(db),issue=new MarketIssueService(db),returns=new MarketReturnService(db);
 await sql.query(`UPDATE "MarketInventory" SET "onHand"=100 WHERE id='inv'; UPDATE "MarketSku" SET "isActive"=true WHERE id='sku';
  INSERT INTO "User"(id,email,"passwordHash","updatedAt") VALUES ('qa-staff','provider-staff@example.test','fixture',now());`);
 const as=(q,who='buyer')=>q.set('x-fixture-user',who);
 const base=id=>'/market/sandbox/orders/'+id+'/provider-attempt';
 const confirm=(id,body={version:1,confirmed:true},user='buyer')=>as(http.post(base(id)+'/confirm-fulfillment'),user).send(body);
 async function reserve(method='PICKUP',quantity=1){
  const made=await reservation.reserve(actor,{warehouseId:'wh',requestKey:randomUUID(),items:[{skuId:'sku',quantity}],
   receivingMethod:method,receivingStageId:method==='EVENT'?'qa-stage':undefined,quotedTotalMinor:quantity*10000});
  await sandbox.plan(actor,made.id,{method,expectedTotalMinor:quantity*10000+(method==='COURIER'?29000:0),destination:method==='COURIER'?'DEMO_CITY':undefined,expectedEventId:method==='EVENT'?'qa-stage':undefined});
  return made;
 }
 async function start(id){const r=await as(http.post(base(id))).send({version:1,requestKey:randomUUID()});assert.equal(r.status,201,JSON.stringify(r.body));}
 async function observe(id,receipt=true){
  paid.add(id);if(receipt)receipts.add(id);
  await as(http.post(base(id)+'/reconcile')).expect(201).expect(r=>assert.equal(r.body.fiscalState,receipt?'REGISTERED':'AWAITING'));
 }
 async function verified(method='PICKUP',quantity=1){
  const o=await reserve(method,quantity);await start(o.id);await observe(o.id);return o;
 }
 async function noEvent(id){
  const [o,n]=await Promise.all([db.marketOrder.findUnique({where:{id},select:{state:true}}),
   db.marketSandboxPaymentEvent.count({where:{checkout:{orderId:id}}})]);
  assert.equal(o.state,'HELD');assert.equal(n,0);
 }
 const [{zone}]=await db.$queryRawUnsafe("SELECT current_setting('TimeZone') AS zone");
 if(!['UTC','Etc/UTC','GMT','Etc/GMT','UCT','Etc/UCT','Universal','Zulu'].includes(zone)){
  // This fixture was already provider-verified with SQL-created real clock timestamps.
  // Never reinterpret Prisma-created dates in a non-UTC connection for fulfillment.
  process.env.USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED='true';
  await confirm('two').expect(503).expect(r=>assert.equal(r.body.code,'MARKET_FULFILLMENT_CLOCK_UNAVAILABLE'));await noEvent('two');
  const counts=()=>Promise.all([db.marketOrder.count(),db.marketStockMovement.count(),db.marketInventory.findUnique({where:{id:'inv'},select:{reserved:true,onHand:true}})]);
  const before=await counts();
  await assert.rejects(reserve(),e=>e.getStatus()===503&&e.getResponse().code==='MARKET_RESERVATION_CLOCK_UNAVAILABLE');
  assert.deepEqual(await counts(),before);
  console.log('PASS actual non-UTC PostgreSQL: new reserve and fulfillment both fail closed with no order, stock or ledger changes.');return;
 }
 const first=await reserve(),id=first.id;
 assert.equal(first.providerAttemptExists,false);await start(id);
 process.env.USD_MARKET_YOOKASSA_TEST_ENABLED='false';
 const ownerReceipt=await reservation.detail(actor,id);
 assert.equal(ownerReceipt.providerAttemptExists,true);assert.ok(!('providerTestAttempt' in ownerReceipt));assert.ok(!('providerId' in ownerReceipt));
 const history=await reservation.list(actor);assert.equal(history.items.find(o=>o.id===id).providerAttemptExists,true);
 await assert.rejects(reservation.detail({...actor,sub:'qa-staff'},id),e=>e.getStatus()===404);
 process.env.USD_MARKET_YOOKASSA_TEST_ENABLED='true';
 delete process.env.USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED;
 await confirm(id).expect(404);
 process.env.USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED='true';
 for(const [key,val] of [['USD_SYNTHETIC_CANDIDATE','false'],['NODE_ENV','production'],['USD_VENUE_LAN_MODE','true'],['USD_MARKET_YOOKASSA_TEST_ENABLED','false']]){
  const old=process.env[key];process.env[key]=val;await confirm(id).expect(404);
  if(old===undefined)delete process.env[key];else process.env[key]=old;
 }
 await confirm(id,{version:1,confirmed:true},'other').expect(404);
 await confirm(id,{version:1,confirmed:false}).expect(400);
 await confirm(id,{version:1,confirmed:true,amount:100,status:'succeeded'}).expect(400);
 const pre=calls.length;await confirm(id).expect(409);assert.equal(calls.length,pre);await noEvent(id);
 await observe(id,false);await confirm(id).expect(409);await noEvent(id);await observe(id);
 await confirm(id,{confirmed:true,version:2}).expect(409);
 const shop=process.env.USD_YK_TEST_SHOP_ID;process.env.USD_YK_TEST_SHOP_ID='222';await confirm(id).expect(409);process.env.USD_YK_TEST_SHOP_ID=shop;
 await sql.query(`UPDATE "SiteSettings" SET market=market || '{"storefrontPaused":true}'::jsonb WHERE id='default'`);await confirm(id).expect(409);await noEvent(id);
 await sql.query(`UPDATE "SiteSettings" SET market=market || '{"storefrontPaused":false}'::jsonb WHERE id='default'`);
 // Retries create exactly one test receipt and do not consume the stock.
 const stock=()=>db.marketInventory.findUnique({where:{id:'inv'},select:{reserved:true,onHand:true}});
 const before=await stock(),beforeCalls=calls.length;
 const pay=await Promise.all([confirm(id).expect(200),confirm(id).expect(200),confirm(id).expect(200)]);
 assert.equal(new Set(pay.map(r=>r.body.eventId)).size,1);assert.equal(pay.filter(r=>!r.body.replay).length,1);assert.equal(pay[0].body.state,'TEST_PAID');
 assert.deepEqual(await stock(),before);assert.equal(calls.length,beforeCalls);
 const a=await db.marketProviderTestAttempt.findUniqueOrThrow({where:{orderId:id},include:{fulfillment:{include:{event:true}}}});
 assert.equal(a.fulfillment.eventId,pay[0].body.eventId);assert.equal(a.fulfillment.attemptId,a.id);assert.equal(a.fulfillment.event.outcome,'APPROVED');assert.equal(a.fulfillment.event.totalMinor,10000);assert.equal(a.fulfillment.event.requestKey,a.id);
 const otherAttempt=(await db.marketProviderTestAttempt.findUniqueOrThrow({where:{orderId:'two'}})).id;
 await assert.rejects(sql.query(`INSERT INTO "MarketProviderTestFulfillment" ("attemptId","eventId") VALUES ($1,$2)`,[otherAttempt,a.fulfillment.eventId]),e=>e.code==='23505');
 await assert.rejects(sql.query(`DELETE FROM "MarketSandboxPaymentEvent" WHERE id=$1`,[a.fulfillment.eventId]),e=>e.code==='23001'&&e.constraint==='MarketProviderTestFulfillment_eventId_fkey');
 await assert.rejects(sql.query(`DELETE FROM "MarketProviderTestAttempt" WHERE id=$1`,[a.id]),e=>e.code==='23001'&&e.constraint==='MarketProviderTestFulfillment_attemptId_fkey');
 const code=await issue.issueCode(actor,id),staff={sub:'qa-staff',role:'ADMIN'};
 await issue.redeem(staff,id,{pin:code.pin,confirmed:true});await assert.rejects(issue.redeem(staff,id,{pin:code.pin,confirmed:true}),e=>e.getStatus()===409);
 const line=await db.marketOrderLine.findFirstOrThrow({where:{orderId:id}});
 // The old stock-return simulator cannot claim a bank refund for a provider-linked order.
 await assert.rejects(returns.request(actor,id,{requestKey:randomUUID(),lineId:line.id,quantity:1,reason:'Проверка возврата на стенде'}),e=>e.getStatus()===409);
 await confirm(id).expect(200).expect(r=>assert.equal(r.body.replay,true));
 assert.deepEqual(await stock(),{onHand:before.onHand-1,reserved:before.reserved-1});assert.equal(calls.length,beforeCalls);
 // In a fresh transaction the provider can report contradictory fiscal evidence.
 // Keep history readable; no new code, stock posting or shipment dispatch using the stale event.
 const markReview=orderId=>sql.query(`UPDATE "MarketProviderTestAttempt" SET "fiscalState"='REVIEW' WHERE "orderId"=$1`,[orderId]);
 const flagged=await verified();await confirm(flagged.id).expect(200);
 const pin=await issue.issueCode(actor,flagged.id),beforeFlag=await stock();
 await markReview(flagged.id);
 assert.equal((await issue.status(actor,flagged.id)).eligible,false);
 await assert.rejects(issue.issueCode(actor,flagged.id),e=>e.getStatus()===409);
 await assert.rejects(issue.redeem(staff,flagged.id,{pin:pin.pin,confirmed:true}),e=>e.getStatus()===409);
 assert.deepEqual(await stock(),beforeFlag);
 const shipmentStep=(id,action,revision,requestKey=randomUUID())=>shipments.change(staff,id,{action,revision,requestKey});
 const cannotPack=await verified('COURIER');await confirm(cannotPack.id).expect(200);await markReview(cannotPack.id);
 await assert.rejects(shipmentStep(cannotPack.id,'PACK',0),e=>e.getStatus()===409);
 assert.equal(await db.marketSandboxShipment.count({where:{orderId:cannotPack.id}}),0);
 const cannotSend=await verified('COURIER');await confirm(cannotSend.id).expect(200);
 const packKey=randomUUID();await shipmentStep(cannotSend.id,'PACK',0,packKey);
 const reservedBeforeSend=await stock();await markReview(cannotSend.id);
 assert.equal((await shipmentStep(cannotSend.id,'PACK',0,packKey)).shipment.state,'PACKED','replay acknowledges the earlier committed operation');
 await assert.rejects(shipmentStep(cannotSend.id,'SEND',1),e=>e.getStatus()===409);
 assert.deepEqual(await stock(),reservedBeforeSend);assert.equal((await shipments.mine(actor,cannotSend.id)).shipment.state,'PACKED');
 // The order was valid when confirm began, then expired while waiting for the inventory lock.
 const exp=await reserve();
 await sql.query(`UPDATE "MarketOrder" SET "expiresAt"=clock_timestamp()+interval '3 seconds' WHERE id=$1`,[exp.id]);
 await start(exp.id);await observe(exp.id);
 const {Client}=require('pg');const locker=new Client({connectionString:process.env.DATABASE_URL});await locker.connect();
 let projection;
 try {
  await locker.query('BEGIN');await locker.query(`SELECT id FROM "MarketInventory" WHERE id='inv' FOR UPDATE`);
  projection=confirm(exp.id).then(r=>r.status);
  const deadline=Date.now()+2500;let waiting=false;
  do {
   const r=await sql.query(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FOR SHARE OF i,l%') AS yes`);
   waiting=r.rows[0].yes;if(!waiting)await new Promise(r=>setTimeout(r,10));
  }while(!waiting&&Date.now()<deadline);
  assert.equal(waiting,true,'confirmation must wait for the frozen inventory');
  await sql.query(`SELECT pg_sleep(greatest(0,extract(epoch from "expiresAt"-clock_timestamp())+0.03)) FROM "MarketOrder" WHERE id=$1`,[exp.id]);
  await locker.query('COMMIT');assert.equal(await projection,409);await noEvent(exp.id);
 }finally {await locker.query('ROLLBACK');await locker.end();if(projection)await projection;}
 const changed=await verified();await sql.query(`UPDATE "MarketSandboxCheckout" SET "locationLabel"='Подменено' WHERE "orderId"=$1`,[changed.id]);await confirm(changed.id).expect(409);await noEvent(changed.id);
 const wrong=await verified();
 await assert.rejects(sql.query(`UPDATE "MarketSandboxCheckout" SET currency='USD' WHERE "orderId"=$1`,[wrong.id]),e=>e.code==='23514');
 await sql.query(`UPDATE "MarketSandboxCheckout" SET "goodsMinor"="goodsMinor"+1,"totalMinor"="totalMinor"+1 WHERE "orderId"=$1`,[wrong.id]);
 await confirm(wrong.id).expect(409);await noEvent(wrong.id);
 const badMovement=await verified();
 await sql.query(`UPDATE "MarketStockMovement" SET "onHandDelta"=1 WHERE "orderId"=$1 AND kind='RESERVE'`,[badMovement.id]);
 await confirm(badMovement.id).expect(409);await noEvent(badMovement.id);
 await sql.query(`UPDATE "MarketStockMovement" SET "onHandDelta"=0,"reservedAfter"=0 WHERE "orderId"=$1 AND kind='RESERVE'`,[badMovement.id]);
 await confirm(badMovement.id).expect(409);await noEvent(badMovement.id);
 // The earlier direct-SQL fixture has a provider receipt but no order-specific reservation movement.
 await sql.query(`UPDATE "MarketOrder" SET "receivingMethod"='PICKUP' WHERE id='two'`);await confirm('two').expect(409);await noEvent('two');
 const late=await reserve();await start(late.id);await sql.query(`UPDATE "MarketOrder" SET "expiresAt"=clock_timestamp()-interval '1 second' WHERE id=$1`,[late.id]);await observe(late.id);
 assert.equal((await db.marketProviderTestAttempt.findUniqueOrThrow({where:{orderId:late.id}})).state,'LATE_SUCCESS');
 await confirm(late.id).expect(409);await noEvent(late.id);
 const moved=await verified();await sql.query(`UPDATE "MarketOrder" SET "userId"='qa-staff' WHERE id=$1`,[moved.id]);await confirm(moved.id).expect(404);await confirm(moved.id,{version:1,confirmed:true},'qa-staff').expect(404);await noEvent(moved.id);
 const review=await verified();await sql.query(`UPDATE "MarketProviderTestAttempt" SET "fiscalState"='REVIEW' WHERE "orderId"=$1`,[review.id]);await confirm(review.id).expect(409);await noEvent(review.id);
 const missing=await verified();await sql.query(`UPDATE "MarketOrder" SET state='CANCELLED' WHERE id=$1`,[missing.id]);await confirm(missing.id).expect(409);assert.equal(await db.marketSandboxPaymentEvent.count({where:{checkout:{orderId:missing.id}}}),0);
 await sql.query(`UPDATE "SiteSettings" SET market=market || '{"eventPickup":{"stageId":"qa-stage","warehouseId":"wh"}}'::jsonb WHERE id='default'`);
 // The online USD ID cannot hand out stock after later contradictory evidence, even using a still-unexpired proof.
 process.env.USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED='true';
 await sql.query(`UPDATE "User" SET role='ADMIN',"emailVerifiedAt"=now() WHERE id='qa-staff';
  UPDATE "User" SET "emailVerifiedAt"=now() WHERE id='buyer'`);
 const {MarketEventPickupService}=require('./dist/market/market-event-pickup.service.js');
 const desk=new MarketEventPickupService(db),scope={stageId:'qa-stage',warehouseId:'wh'};
 await (await import('./qa-market-provider-test-refund.mjs')).testProviderRefund({http,db,sql,reservation,actor,staff,issue,items,verified,confirm});
 await (await import('./qa-market-provider-return-intake.mjs')).testProviderReturnIntake({http,db,sql,actor,staff,issue,verified,confirm});
 await (await import('./qa-market-provider-test-post-issue.mjs')).testPostIssue({http,db,sql,actor,staff,issue,items,verified,confirm});
 await (await import('./qa-market-provider-test-post-issue-write.mjs')).testPostIssueWrite({http,db,sql,actor,staff,issue,items,verified,confirm});
 await (await import("./qa-market-provider-test-split-write.mjs")).testSplitWrite({http,db,sql,actor,staff,issue,items,verified,confirm});
 const eventForDesk=await verified('EVENT');await confirm(eventForDesk.id).expect(200);
 await desk.markReady(staff,eventForDesk.id,{...scope,confirmed:true});
 const live=await desk.mint(actor);
 const picked=await db.marketOrderLine.findFirstOrThrow({where:{orderId:eventForDesk.id}});
 assert.ok((await desk.preview(staff,{...scope,proof:live.proof})).orders.some(row=>row.id===eventForDesk.id));
 const {MarketCustodyService}=require('./dist/market/market-custody.service.js');
 process.env.USD_MARKET_SYNTHETIC_OFFLINE_ENABLED='true';
 assert.ok(!(await new MarketCustodyService(db).options(staff,'wh')).items.some(row=>row.id===eventForDesk.id));
 delete process.env.USD_MARKET_SYNTHETIC_OFFLINE_ENABLED;
 const unissued=await stock();await markReview(eventForDesk.id);
 await assert.rejects(desk.redeem(staff,{...scope,proof:live.proof,orderId:eventForDesk.id,confirmed:true,items:[{lineId:picked.id,quantity:1}]}),e=>e.getStatus()===404);
 assert.deepEqual(await stock(),unissued);assert.equal(await db.marketEventPickupProof.count({where:{userId:'buyer'}}),1);
 assert.equal(await db.marketEventPickupReady.count({where:{orderId:eventForDesk.id}}),1);
 const noPrep=await verified('EVENT');await confirm(noPrep.id).expect(200);await markReview(noPrep.id);
 await assert.rejects(desk.markReady(staff,noPrep.id,{...scope,confirmed:true}),e=>e.getStatus()===404);
 assert.equal(await db.marketEventPickupReady.count({where:{orderId:noPrep.id}}),0);
 const event=await verified('EVENT');await sql.query(`UPDATE "Stage" SET status='COMPLETED' WHERE id='qa-stage'`);await confirm(event.id).expect(409);await noEvent(event.id);
 console.log('PASS provider→fulfillment: explicit owner HTTP, default/production/LAN gates; pending/missing/REVIEW receipt; no money or stock mutation on confirm; durable replay, verified test payment→pickup, post-issue simulated refund blocked, stale plan/currency/reserve/owner/order/event/late evidence.');
}
