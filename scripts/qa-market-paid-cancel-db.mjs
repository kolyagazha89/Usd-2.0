/** Loopback-only disposable fixture. Exercises real reservation/payment/warehouse services, never a provider. */
import assert from 'node:assert/strict';
import {randomUUID as key} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MarketReservationService} from '../backend/src/market/market-reservation.service.ts';
import {MarketSandboxService} from '../backend/src/market/market-sandbox.service.ts';
import {MarketShipmentService} from '../backend/src/market/market-shipment.service.ts';
import {MarketIssueService} from '../backend/src/market/market-issue.service.ts';
import {MarketPaidCancellationService} from '../backend/src/market/market-paid-cancellation.service.ts';
import {MarketSettlementService} from '../backend/src/market/market-settlement.service.ts';
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');
const url=new URL(process.env.USD_MARKET_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');assert.equal(url.hostname,'127.0.0.1');assert.ok(['5432','54931'].includes(url.port));
assert.equal(url.pathname,'/usd_market_paid_cancel_test');assert.equal(url.search,'');
Object.assign(process.env,{USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true',USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID:'stage'});
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const reserve=new MarketReservationService(db),pay=new MarketSandboxService(db),ship=new MarketShipmentService(db),issue=new MarketIssueService(db);
const cancel=new MarketPaidCancellationService(db),settlement=new MarketSettlementService(db),warehouseId='where';
const buyer={sub:'buyer',role:'PARTICIPANT'},admin={sub:'admin',role:'ADMIN'};
const fails=status=>e=>e.getStatus?.()===status;
const intent=total=>({requestKey:key(),reason:'Согласовано с покупателем',confirmed:true,expectedTotalMinor:total});
const inventory=()=>db.marketInventory.findMany({select:{onHand:true,reserved:true},orderBy:{skuId:'asc'}});
async function paid(method='PICKUP',items=[{skuId:'a',quantity:1}]){
 const goods=items.reduce((sum,l)=>sum+l.quantity*50000,0),total=goods+(method==='COURIER'?29000:0);
 const order=await reserve.reserve(buyer,{warehouseId,requestKey:key(),quotedTotalMinor:goods,items,receivingMethod:method,...(method==='EVENT'?{receivingStageId:'stage'}:{})});
 const quote=await pay.plan(buyer,order.id,{method,...(method==='COURIER'?{destination:'DEMO_CITY'}:{}),expectedTotalMinor:total});
 const approval=await pay.simulate(buyer,order.id,{requestKey:key(),confirmed:true,status:'APPROVE',currency:'RUB',version:quote.version,totalMinor:total});
 return {id:order.id,approvedId:approval.id,total};
}
async function state(id){return (await db.marketOrder.findUniqueOrThrow({where:{id},select:{state:true}})).state;}
const stockOps=(id,kind)=>db.marketStockMovement.count({where:{orderId:id,kind}});
try{
 assert.equal(await db.marketOrder.count(),0);assert.equal(await db.marketProduct.count(),0);
 await db.user.createMany({data:[buyer,admin].map(a=>({id:a.sub,email:a.sub+'@example.invalid',role:a.role,passwordHash:'unused'}))});
 await db.season.create({data:{id:'season',name:'Fixture',year:2094}});
 await db.stage.create({data:{id:'stage',seasonId:'season',stageNumber:1,name:'Fixture',date:new Date(),status:'PUBLISHED'}});
 await db.marketWarehouse.create({data:{id:warehouseId,name:'Тестовый склад',isActive:true}});
 await db.marketProduct.create({data:{id:'shirt',title:'Футболка',category:'CLOTHING',isActive:true}});
 await db.marketSku.createMany({data:['a','b'].map(id=>({id,productId:'shirt',variant:id,code:'TEST-'+id,priceMinor:50000,isActive:true}))});
 await db.marketInventory.createMany({data:['a','b'].map(id=>({id,skuId:id,warehouseId,onHand:100}))});
 await db.$executeRaw`INSERT INTO "SiteSettings" (id,branding,homepage,stream,"liveResults",navigation,contacts,social,seo,legal,footer,registration,market,"updatedAt")
  VALUES ('default','{}','{}','{}','{}','{"featureControls":{"marketPilot":true}}','{}','{}','{}','{}','{}','{}','{"eventPickup":{"stageId":"stage","warehouseId":"where"}}',now())
  ON CONFLICT(id) DO UPDATE SET navigation=EXCLUDED.navigation,market=EXCLUDED.market`;
 const row=await paid('COURIER',[{skuId:'a',quantity:2},{skuId:'b',quantity:1}]),keyed=intent(row.total);
 await ship.change(admin,row.id,{revision:0,action:'PACK',requestKey:key()});
 const before=await inventory();assert.deepEqual(before,[{onHand:100,reserved:2},{onHand:100,reserved:1}]);
 assert.equal((await cancel.read(admin,row.id)).quote.totalMinor,179000);
 await assert.rejects(cancel.cancel(buyer,row.id,keyed),fails(403));
 await assert.rejects(cancel.read({...buyer,role:'ADMIN'},row.id),fails(403));
 await db.user.update({where:{id:'admin'},data:{isActive:false}});
 await assert.rejects(cancel.cancel(admin,row.id,keyed),fails(403));
 await db.user.update({where:{id:'admin'},data:{isActive:true}});
 process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='false';
 await assert.rejects(cancel.cancel(admin,row.id,keyed),fails(404));process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='true';
 await assert.rejects(cancel.cancel(admin,row.id,{...keyed,expectedTotalMinor:150000}),fails(409));
 await assert.rejects(cancel.cancel(admin,row.id,{...keyed,confirmed:false}),fails(400));
 assert.deepEqual(await inventory(),before);
 const [first,again]=await Promise.all([cancel.cancel(admin,row.id,keyed),cancel.cancel(admin,row.id,{...keyed,reason:' '+keyed.reason+' '})]);
 assert.deepEqual(first,again);assert.equal(first.units,3);assert.equal(first.feeMinor,29000);assert.equal(first.totalMinor,179000);
 assert.deepEqual((await cancel.read(admin,row.id)).receipt,first);
 assert.equal(first.reason,keyed.reason);assert.deepEqual(first.operator,{id:admin.sub,name:null});
 assert.equal(JSON.stringify(first).includes(keyed.requestKey),false);assert.equal(JSON.stringify(first).includes('@'),false);
 await assert.rejects(cancel.read(buyer,row.id),fails(403));
 assert.equal(await state(row.id),'CANCELLED');
 assert.deepEqual(await inventory(),[{onHand:100,reserved:0},{onHand:100,reserved:0}]);assert.equal(await stockOps(row.id,'RELEASE'),2);
 for(const payload of [{...keyed,reason:'Другая причина'},{...keyed,requestKey:key()},{...keyed,expectedTotalMinor:10}])await assert.rejects(cancel.cancel(admin,row.id,payload),fails(409));
 assert.equal((await db.marketSandboxShipment.findUnique({where:{orderId:row.id}})).state,'PACKED');
 await assert.rejects(ship.change(admin,row.id,{revision:1,action:'SEND',requestKey:key()}),fails(404));
 const hist=await reserve.detail(buyer,row.id);assert.deepEqual(Object.keys(hist.paidCancellation).sort(),['createdAt','totalMinor']);assert.equal(JSON.stringify(hist).includes(keyed.reason),false);assert.equal(hist.payment,'SIMULATED');assert.equal(hist.testPayment.totalMinor,first.totalMinor);assert.equal(hist.paidCancellation.totalMinor,first.totalMinor);
 await assert.rejects(reserve.detail({...buyer,sub:'other'},row.id),fails(404));
 assert.equal((await db.marketSandboxPaymentEvent.findUnique({where:{id:row.approvedId}})).outcome,'APPROVED');
 const totals=(await settlement.report(admin)).totals;assert.equal(totals.grossMinor,179000);assert.equal(totals.cancelMinor,179000);assert.equal(totals.cancellations,1);assert.equal(totals.refunds,0);assert.equal(totals.netTestMinor,0);
 assert.match((await settlement.export(admin)).csv,/Отмены до отгрузки/);
 const second=await paid(),secondBefore=await inventory();
 await assert.rejects(cancel.cancel(admin,second.id,{...intent(second.total),requestKey:keyed.requestKey}),fails(409));
 assert.equal(await state(second.id),'TEST_PAID');assert.equal(await stockOps(second.id,'RELEASE'),0);assert.deepEqual(await inventory(),secondBefore);
 // A matching aggregate can belong to a DIFFERENT order. Never release based only on the SKU balance.
 const withoutOwnHold=await paid(),heldRow=await db.marketStockMovement.findFirstOrThrow({where:{orderId:withoutOwnHold.id,kind:'RESERVE'}});
 await db.marketStockMovement.update({where:{id:heldRow.id},data:{orderId:null}});
 const outsideStock=await inventory();assert.ok(outsideStock[0].reserved>=2);
 await assert.rejects(cancel.cancel(admin,withoutOwnHold.id,intent(withoutOwnHold.total)),fails(409),'must match the order’s original reserve movement even when the shared SKU still has enough held units');
 assert.deepEqual(await inventory(),outsideStock);assert.equal(await stockOps(withoutOwnHold.id,'RELEASE'),0);
 await db.marketStockMovement.update({where:{id:heldRow.id},data:{orderId:withoutOwnHold.id}});
 const broken=await paid('PICKUP',[{skuId:'a',quantity:2},{skuId:'b',quantity:2}]);
 await db.marketInventory.update({where:{id:'b'},data:{reserved:0}});
 const badBefore=await inventory();await assert.rejects(cancel.cancel(admin,broken.id,intent(broken.total)),fails(409));
 assert.equal(await stockOps(broken.id,'RELEASE'),0);assert.deepEqual(await inventory(),badBefore);assert.equal(await state(broken.id),'TEST_PAID');
 await db.marketInventory.update({where:{id:'b'},data:{reserved:2}});
 const partial=await paid('PICKUP',[{skuId:'a',quantity:3}]);
 const {pin}=await issue.issueCode(buyer,partial.id),line=(await reserve.detail(buyer,partial.id)).lines[0];
 await issue.redeem(admin,partial.id,{pin,confirmed:true,items:[{lineId:line.id,quantity:1}]});
 await assert.rejects(cancel.cancel(admin,partial.id,intent(partial.total)),fails(409));assert.equal(await stockOps(partial.id,'RELEASE'),0);
 assert.equal((await reserve.detail(buyer,partial.id)).lines[0].issuedQuantity,1);
 const event=await paid('EVENT');
 await db.marketOfflineBatch.create({data:{id:'batch',stageId:'stage',warehouseId,terminalId:'local',centrePem:'synthetic-fixture',manifest:{},startsAt:new Date(),expiresAt:new Date(Date.now()+65000)}});
 await db.marketOfflineOrder.create({data:{orderId:event.id,batchId:'batch',state:'HELD'}});
 await assert.rejects(cancel.cancel(admin,event.id,intent(event.total)),fails(409));assert.equal(await stockOps(event.id,'RELEASE'),0);
 await db.marketOfflineOrder.update({where:{batchId_orderId:{batchId:'batch',orderId:event.id}},data:{state:'RELEASED'}});
 assert.equal((await cancel.cancel(admin,event.id,intent(event.total))).units,1);
 for(const method of ['PICKUP','COURIER']){
  const race=await paid(method);
  let deliver;
  if(method==='COURIER'){await ship.change(admin,race.id,{revision:0,action:'PACK',requestKey:key()});deliver=()=>ship.change(admin,race.id,{revision:1,action:'SEND',requestKey:key()});}
  else {const code=await issue.issueCode(buyer,race.id);deliver=()=>issue.redeem(admin,race.id,{pin:code.pin,confirmed:true});}
  const actions=await Promise.allSettled([deliver(),cancel.cancel(admin,race.id,intent(race.total))]);assert.equal(actions.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(await stockOps(race.id,'RELEASE')+await stockOps(race.id,method==='COURIER'?'COURIER_SEND':'ISSUE'),1);
  assert.equal(await state(race.id),actions[1].status==='fulfilled'?'CANCELLED':'TEST_PAID');
 }
 const sent=await paid('COURIER');
 await ship.change(admin,sent.id,{revision:0,action:'PACK',requestKey:key()});await ship.change(admin,sent.id,{revision:1,action:'SEND',requestKey:key()});
 for(const step of ['sent','delivered']){
  if(step==='delivered')await ship.change(admin,sent.id,{revision:2,action:'DELIVER',requestKey:key()});
  await assert.rejects(cancel.cancel(admin,sent.id,intent(sent.total)),fails(409));assert.equal(await stockOps(sent.id,'RELEASE'),0);
 }
 console.log('PASS actual reserve → simulated approval → pack/cancel, SKU+fee, replay across concurrent callers, changed intent/order rollback, partial/delivery/active offline custody rejection, cancel vs issue/send, shopper history, admin-only, sandbox-off, separate reconciliation.');
}finally{await db.$disconnect();}
