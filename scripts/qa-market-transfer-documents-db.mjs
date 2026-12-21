/** Run only on an empty migrated loopback fixture; no production credentials or networked services. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MarketTransferDocumentService} from '../backend/src/market/market-transfer-document.service.ts';
import {MarketTransferService} from '../backend/src/market/market-transfer.service.ts';
import {MarketReportService} from '../backend/src/market/market-report.service.ts';
import {MarketReservationService} from '../backend/src/market/market-reservation.service.ts';
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');
const url=new URL(process.env.USD_MARKET_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');
assert.equal(url.hostname,'127.0.0.1');
assert.ok(['54933','5432'].includes(url.port));
assert.equal(url.pathname,'/usd_market_transfer_documents_test');
assert.equal(url.search,'');
Object.assign(process.env,{USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true'});
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const svc=new MarketTransferDocumentService(db),legacy=new MarketTransferService(db),reports=new MarketReportService(db);
const sales=new MarketReservationService(db);
const actor={sub:'transfer-qa-admin',role:'ADMIN'}, buyer={sub:'transfer-qa-buyer',role:'PARTICIPANT'};
const fromId='transfer-source',toId='transfer-dest';
const status=n=>e=>e.getStatus?.()===n;
const dispatch=(lines)=>({fromId,toId,requestKey:randomUUID(),reason:'На точку выдачи',lines});
const op=(kind,lines)=>({kind,requestKey:randomUUID(),reason:kind==='RECEIVE'?'Товар прибыл':'Товар вернули отправителю',lines});
const row=(skuId,quantity)=>({skuId,quantity}),receive=(lineId,quantity)=>({lineId,quantity});
const stock=async(skuId,warehouseId)=>db.marketInventory.findUnique({
 where:{skuId_warehouseId:{skuId,warehouseId}},select:{onHand:true,reserved:true}});
const counts=async()=>[await db.marketTransferDocument.count(),await db.marketTransferDocumentLine.count(),
 await db.marketTransferOperation.count(),await db.marketTransferOperationLine.count(),await db.marketStockMovement.count(),
 await db.marketInventory.findMany({select:{skuId:true,warehouseId:true,onHand:true,reserved:true},orderBy:[{skuId:'asc'},{warehouseId:'asc'}]})];
const incoming=async(skuId)=> (await reports.report(actor,toId)).items.find(x=>x.skuId===skuId);
const totals=async id=>(await svc.detail(actor,id)).totals;
try {
 assert.equal(await db.marketSku.count(),0,'requires an empty, disposable fixture');
 assert.equal(await db.marketTransferDocument.count(),0);
 await db.user.createMany({data:[{id:actor.sub,email:'operator@example.test',passwordHash:'never-used',role:'ADMIN'},
  {id:buyer.sub,email:'customer@example.test',passwordHash:'never-used',role:'PARTICIPANT'}]});
 await db.marketWarehouse.createMany({data:[{id:fromId,name:'Склад',isActive:true},{id:toId,name:'Точка',isActive:true}]});
 await db.marketProduct.create({data:{id:'qa-product',title:'Тестовая футболка',category:'CLOTHING',isActive:true}});
 for(const skuId of ['A','B','C','D','E']){
  await db.marketSku.create({data:{id:skuId,code:skuId,variant:'XL',productId:'qa-product',priceMinor:100000}});
  await db.marketInventory.create({data:{skuId,warehouseId:fromId,onHand:skuId==='D'?1:10,reserved:skuId==='A'?3:skuId==='B'?2:0}});
 }
 await db.$executeRaw`INSERT INTO "SiteSettings" (id,branding,homepage,stream,"liveResults",navigation,contacts,social,seo,legal,footer,registration,market,"updatedAt")
  VALUES ('default','{}','{}','{}','{}','{"featureControls":{"marketPilot":true}}','{}','{}','{}','{}','{}','{}','{}',now())
  ON CONFLICT (id) DO UPDATE SET navigation=EXCLUDED.navigation`;
 const first=dispatch([row('B',3),row('A',4)]);
 delete process.env.USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED;
 assert.equal((await svc.queue(actor)).dispatchEnabled,false);
 assert.equal((await legacy.queue(actor)).transferDocuments,undefined);
 await assert.rejects(svc.dispatch(actor,first),status(404));
 process.env.USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED='true';
 assert.deepEqual((await legacy.queue(actor)).transferDocuments,{available:true,dispatchEnabled:true});
 await assert.rejects(svc.dispatch(buyer,first),status(403));
 await assert.rejects(svc.queue(buyer),status(403));
 await assert.rejects(svc.queue(actor,'0','invalid'),status(400));
 const before=await counts();
 await assert.rejects(svc.dispatch(actor,dispatch([row('A',1),row('B',9)])),status(409));
 await assert.rejects(svc.dispatch(actor,dispatch([row('A',1),row('A',1)])),status(400));
 await assert.rejects(svc.dispatch(actor,{...first,fromId:toId}),status(400));
 assert.deepEqual(await counts(),before);
 const [sent,replay]=await Promise.all([svc.dispatch(actor,first),svc.dispatch(actor,{...first,lines:[...first.lines].reverse()})]);
 const id=sent.documentId;
 assert.deepEqual(sent,replay);assert.equal(sent.sequence,0);
 const a=sent.lines.find(l=>l.skuId==='A').lineId,b=sent.lines.find(l=>l.skuId==='B').lineId;
 assert.deepEqual(await stock('A',fromId),{onHand:6,reserved:3});
 assert.equal(await stock('A',toId),null);
 assert.deepEqual(await totals(id),{sent:7,received:0,returned:0,remaining:7});
 assert.equal((await svc.queue(actor,'0','1')).items[0].id,id);
 assert.equal((await incoming('B')).incoming,3);
 const old=await legacy.dispatch(actor,{...dispatch([]),skuId:'B',quantity:2});
 assert.equal((await incoming('B')).incoming,5);
 assert.equal((await incoming('B')).available,0);
 assert.match((await reports.export(actor,toId)).csv,/"?B"?;.*;5\r\n/);
 await legacy.close(actor,old.id,{action:'RECEIVE',reason:'Принято на точке'});
 assert.equal((await incoming('B')).incoming,3);
 assert.deepEqual(await stock('B',toId),{onHand:2,reserved:0});
 // Trigger a rollback at the second stock write; the first destination balance did not exist.
 await db.marketInventory.update({where:{skuId_warehouseId:{skuId:'B',warehouseId:toId}},data:{onHand:1_000_000}});
 const intake=op('RECEIVE',[receive(a,2),receive(b,1)]);
 const preIntake=await counts();
 await assert.rejects(svc.postOperation(actor,id,intake),status(409));
 assert.deepEqual(await counts(),preIntake);
 assert.equal(await stock('A',toId),null);
 await db.marketInventory.update({where:{skuId_warehouseId:{skuId:'B',warehouseId:toId}},data:{onHand:2}});
 const firstIntake=await svc.postOperation(actor,id,intake);
 assert.equal(firstIntake.sequence,1);
 assert.equal(firstIntake.lines.find(l=>l.lineId===a).remainingAfter,2);
 assert.deepEqual(await stock('A',toId),{onHand:2,reserved:0});
 assert.deepEqual(await totals(id),{sent:7,received:3,returned:0,remaining:4});
 const unrelated=await svc.dispatch(actor,dispatch([row('C',1)]));
 await assert.rejects(svc.postOperation(actor,id,op('RETURN',[receive(unrelated.lines[0].lineId,1)])),status(400));
 await assert.rejects(svc.postOperation(actor,unrelated.documentId,intake),status(409));
 await assert.rejects(db.marketTransferOperationLine.update({
  where:{operationId_lineId:{operationId:firstIntake.id,lineId:a}},data:{lineId:unrelated.lines[0].lineId},
 }),error=>error.code==='P2003');
 const race=await Promise.allSettled([
  svc.postOperation(actor,id,op('RECEIVE',[receive(b,2)])),
  svc.postOperation(actor,id,op('RETURN',[receive(b,2)])),
 ]);
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(race.find(r=>r.status==='rejected').reason.getStatus(),409);
 assert.equal((await incoming('B')).incoming,0);
 assert.equal((await incoming('A')).incoming,2);
 await assert.rejects(svc.postOperation(actor,id,op('RECEIVE',[receive(a,1),receive(a,1)])),status(400));
 await assert.rejects(svc.postOperation(actor,id,op('RECEIVE',[receive(a,10)])),status(409));
 // Flag-off never hides in-transit or prevents physical closure; no restock for anything unconfirmed.
 process.env.USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED='false';
 assert.deepEqual((await legacy.queue(actor)).transferDocuments,{available:true,dispatchEnabled:false});
 await assert.rejects(svc.dispatch(actor,dispatch([row('C',1)])),status(404));
 assert.deepEqual(await svc.dispatch(actor,first),sent);
 assert.equal((await incoming('A')).incoming,2);
 await db.marketWarehouse.update({where:{id:fromId},data:{isActive:false}});
 const finish=op('RETURN',[receive(a,2)]);
 const returned=await svc.postOperation(actor,id,finish);
 assert.deepEqual(await svc.postOperation(actor,id,finish),returned);
 assert.deepEqual(await svc.postOperation(actor,id,{...intake,lines:[...intake.lines].reverse()}),firstIntake);
 const done=await svc.detail(actor,id);
 assert.equal(done.state,'CLOSED');assert.equal(done.outcome,'MIXED');assert.equal(done.totals.remaining,0);
 assert.deepEqual(done.operations.map(item=>item.sequence),[3,2,1,0]);
 assert.equal((await svc.queue(actor,'0','1')).items.some(d=>d.id===id),false);
 assert.equal((await incoming('A')).incoming,0);
 await assert.rejects(svc.postOperation(actor,id,{...finish,requestKey:randomUUID()}),status(409));
 assert.deepEqual(await stock('A',fromId),{onHand:8,reserved:3});
 const journal=await reports.journal(actor,{warehouse:toId});
 assert.ok(journal.items.some(x=>x.transferDocumentId===id&&x.transferOperationId===firstIntake.id));
 // Race an actual order reservation for the final good unit against dispatch.
 process.env.USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED='true';
 await db.marketWarehouse.update({where:{id:fromId},data:{isActive:true}});
 const finalRace=await Promise.allSettled([
  sales.reserve(buyer,{warehouseId:fromId,requestKey:randomUUID(),quotedTotalMinor:100000,items:[row('D',1)]}),
  svc.dispatch(actor,dispatch([row('D',1)])),
 ]);
 assert.equal(finalRace.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(finalRace.find(r=>r.status==='rejected').reason.getStatus(),409);
 const d=await stock('D',fromId);assert.equal(d.onHand-d.reserved,0);
 // Ensure two separate documents with opposite input row order leave a replayable inventory/ledger trail.
 const [one,two]=await Promise.all([
  svc.dispatch(actor,dispatch([row('C',2),row('E',1)])),svc.dispatch(actor,dispatch([row('E',3),row('C',4)])),
 ]);
 assert.notEqual(one.documentId,two.documentId);
 assert.deepEqual(await stock('C',fromId),{onHand:3,reserved:0});
 assert.deepEqual(await stock('E',fromId),{onHand:6,reserved:0});
 const [unitSum]=await db.$queryRaw`SELECT SUM("onHand")::int AS units FROM "MarketInventory"`;
 assert.equal(unitSum.units+(await reports.report(actor)).summary.incoming,41);
 assert.equal(await db.marketSandboxCheckout.count(),0);
 assert.equal(await db.marketStockMovement.count({where:{transferId:id}}),0);
 process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='false';
 await assert.rejects(svc.detail(actor,id),status(404));
 await assert.rejects(svc.postOperation(actor,id,finish),status(404));
 console.log('PASS: V2/lifecycle, guard and flag, immutable retries, cross-document FK, late-row rollback, races, live report+CSV and legacy coexistence; no external payment or service calls.');
}finally{await db.$disconnect();}
