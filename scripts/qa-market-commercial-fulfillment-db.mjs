// Disposable PG18 only. The real live adapter receives deterministic HTTP responses in-process; no provider credentials or network.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {LiveYooKassaMerchant} from '../backend/src/market/provider-live/yookassa-live.ts';
import {MarketCommercialOrderService} from '../backend/src/market/market-commercial-order.service.ts';
import {MarketCommercialFulfillmentService} from '../backend/src/market/market-commercial-fulfillment.service.ts';
import {MarketPartialIssuePlanController} from '../backend/src/market/market-partial-issue-plan.controller.ts';
import {markingFacts,markingSkuSelect} from '../backend/src/market/market-marking-policy.ts';
import {MarketCommercialPickupController} from '../backend/src/market/market-commercial-pickup.controller.ts';
import {MarketCatalogService} from '../backend/src/market/market-catalog.service.ts';
import {MarketReceivingService} from '../backend/src/market/market-receiving.service.ts';
const url=new URL(process.env.USD_MARKET_FULFILLMENT_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.hostname,'127.0.0.1');assert.equal(url.protocol,'postgresql:');assert.ok(['5432','54958'].includes(url.port));
assert.equal(url.pathname,'/usd_market_fulfillment_test');assert.equal(url.search,'');
Object.assign(process.env,{NODE_ENV:'production',USD_MARKET_COMMERCIAL_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_PILOT_ENABLED:'true',
 USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',USD_VENUE_LAN_MODE:'false',USD_SYNTHETIC_CANDIDATE:'false',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'false',
 USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED:'false',USD_MARKET_SYNTHETIC_OFFLINE_ENABLED:'false',USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'false',
 USD_MARKET_PAYMENT_SNAPSHOT_KEY:Buffer.alloc(32,9).toString('base64url')});
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const svc=new MarketCommercialFulfillmentService(db),pickupController=new MarketCommercialPickupController(svc),catalog=new MarketCatalogService(db),receiving=new MarketReceivingService(db);
const user=(sub,role='PARTICIPANT')=>({sub,role});
const admin=user('fulfillment-admin','ADMIN'),otherAdmin=user('fulfillment-second-admin','ADMIN'),buyer=user('fulfillment-buyer'),other=user('fulfillment-other-buyer');
const policy={catalogTitle:'USD',catalogIntro:'',storefrontPaused:false,reserveMinutes:5,paymentProvider:'YOOKASSA'};
const merchantPolicy={shopId:'1001000',fiscalProvider:'yoo_receipt',taxSystemCode:1,policyVersion:'approved-v1',returnOrigin:'https://usd-russia.ru'};
const orders=new MarketCommercialOrderService(db,undefined,{load:async(tx,ids,feeMinor)=>({merchant:merchantPolicy,
 classifications:ids.map(skuId=>({skuId,vatCode:1,marking:'NOT_REQUIRED',fiscalApprovalId:'fixture-fiscal-'+skuId,markingApprovalId:'fixture-mark-'+skuId})),...(feeMinor>0?{deliveryVatCode:2}:{})})});
const status=n=>e=>e.getStatus?.()===n;
const amount=48000;
let fixtureNo=0;
function provider(){
 const no=++fixtureNo,paymentId=randomUUID(),prepayId='rt-'+randomUUID(),settlementId='rt-'+randomUUID();
 const calls=[];let payment,prepay,settlement,settlementBehavior='REGISTERED',obstructed=false,meEnabled=true,refundPending=false,readHook=null;
 const respond=data=>new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
 const fetch=async (input,init)=>{
  const u=new URL(input),path=u.pathname;
  calls.push({path,method:init.method,headers:new Headers(init.headers),...(init.body?{body:JSON.parse(init.body)}:{})});
  assert.equal(u.origin,'https://api.yookassa.ru');
  if(path==='/v3/me')return respond({account_id:merchantPolicy.shopId,status:'enabled',test:false,fiscalization:{enabled:meEnabled,provider:'yoo_receipt'}});
  if(path==='/v3/payments'&&init.method==='POST'){
   const body=JSON.parse(init.body),now=new Date().toISOString();
   payment={id:paymentId,test:false,paid:true,status:'succeeded',amount:body.amount,recipient:{account_id:merchantPolicy.shopId},
    metadata:body.metadata,created_at:now,captured_at:now,refunded_amount:{value:'0.00',currency:'RUB'},refundable:true};
   prepay={id:prepayId,type:'payment',payment_id:paymentId,status:'succeeded',registered_at:now,items:body.receipt.items,
    settlements:[{type:'cashless',amount:body.amount}],fiscal_storage_number:'9288000100115786',fiscal_document_number:String(no*2+10),fiscal_attribute:'302',tax_system_code:1};
   return respond(payment);
  }
  if(path==='/v3/payments/'+paymentId&&init.method==='GET'){
   if(readHook){const hook=readHook;readHook=null;await hook();}
   if(obstructed)return new Response('temporarily unavailable',{status:503});
   return respond(payment);
  }
  if(path==='/v3/refunds'&&init.method==='GET'&&u.searchParams.get('payment_id')===paymentId)return respond({type:'list',items:refundPending?[{id:'pending_external',payment_id:paymentId,status:'pending'}]:[]});
  if(path==='/v3/receipts'&&init.method==='GET'&&u.searchParams.get('payment_id')===paymentId)return respond({type:'list',items:settlement?[prepay,settlement]:[prepay]});
  if(path==='/v3/receipts/'+prepayId)return respond(prepay);
  if(path==='/v3/receipts/'+settlementId)return respond(settlement);
  if(path==='/v3/receipts'&&init.method==='POST'){
   const body=JSON.parse(init.body);
   assert.equal(body.payment_id,paymentId);assert.equal(body.type,'payment');assert.equal(body.send,true);
   assert.deepEqual(body.items,prepay.items.map(item=>({...item,payment_mode:'full_payment'})));
   assert.deepEqual(body.settlements,[{type:'prepayment',amount:payment.amount}]);
   settlement={...prepay,id:settlementId,registered_at:new Date().toISOString(),items:body.items,settlements:body.settlements,
    fiscal_document_number:String(no*2+11),fiscal_attribute:'303',status:settlementBehavior==='PENDING'?'pending':'succeeded'};
   if(settlementBehavior==='LOST')throw Error('response lost after observed side effect');
   return respond(settlement);
  }
  throw Error('unexpected fixture route '+path);
 };
 const merchant=new LiveYooKassaMerchant({...merchantPolicy,secret:'live_fulfillment_fixture_only'},fetch);
 return {merchant,calls,settlementId,getPrepay:()=>prepay,changePrepay:(value)=>Object.assign(prepay,value),
  obstruct:(value)=>{obstructed=value;},behavior:(value)=>{settlementBehavior=value;},canWrite:(value)=>{meEnabled=value;},refundPending:(value)=>{refundPending=value;},onPaymentRead:(hook)=>{readHook=hook;},
  register:()=>{settlement.status='succeeded';settlement.registered_at=new Date().toISOString();}};
}

try{
 assert.equal(await db.marketSku.count(),0);assert.equal(await db.marketCommercialOrder.count(),0);
 await db.user.createMany({data:[admin,otherAdmin,buyer,other].map(u=>({id:u.sub,role:u.role,email:u.sub+'@example.invalid',passwordHash:'never-used',isActive:true,emailVerifiedAt:new Date()}))});
 const warehouse=await catalog.addWarehouse(admin,{name:'Основной склад',pickupNote:'',isActive:true});
 const wrong=await catalog.addWarehouse(admin,{name:'Другой склад',pickupNote:'',isActive:true});
 const season=await db.season.create({data:{name:'Тестовый сезон',year:2050}});
 const stage=await db.stage.create({data:{seasonId:season.id,stageNumber:1,name:'Тестовый этап',date:new Date('2050-06-01T00:00:00Z'),status:'PUBLISHED'}});
 const nextStage=await db.stage.create({data:{seasonId:season.id,stageNumber:2,name:'Другой этап',date:new Date('2050-07-01T00:00:00Z'),status:'PUBLISHED'}});
 const core={branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{marketPilot:true}},contacts:{},social:{},seo:{},legal:{},footer:{},registration:{},
  market:{...policy,eventPickup:{stageId:stage.id,warehouseId:warehouse.id}}};
 await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',...core},update:{navigation:core.navigation,market:core.market}});
 const pickup={warehouseId:warehouse.id,stageId:null},event={...pickup,stageId:stage.id};
 const product=await catalog.addProduct(admin,{title:'Крепление USD',description:'Изолированный образец',category:'ACCESSORIES',isActive:true});
 const skus=await Promise.all(['A','B'].map(c=>catalog.addSku(admin,product.id,{code:'FIXTURE-'+c,variant:c,priceMinor:amount,isActive:true})));
 const sortedSkuIds=skus.map(s=>s.id).sort();
 const supplier=await receiving.supplier(admin,{name:'Поставщик образцов',isActive:true},undefined,'stock');
 await receiving.receiveDocument(admin,{supplierId:supplier.id,warehouseId:warehouse.id,batchCode:'FUL-1',receivedOn:'2026-01-01',requestKey:randomUUID(),
  lines:skus.map(s=>({skuId:s.id,quantity:30,unitCostMinor:6000}))},'stock');
 const stocks=()=>db.marketInventory.findMany({where:{warehouseId:warehouse.id},orderBy:{skuId:'asc'},select:{id:true,skuId:true,onHand:true,reserved:true}});
 const scope=(method)=>method==='EVENT'?event:pickup;
 async function paid(method='PICKUP',q=2,owner=buyer){
  const fake=provider();
  const order=await orders.reserve(owner,{requestKey:randomUUID(),warehouseId:warehouse.id,receivingMethod:method,
   ...(method==='EVENT'?{stageId:stage.id}:{}),items:skus.map(s=>({skuId:s.id,quantity:q,expectedPriceMinor:amount})),quotedTotalMinor:amount*q*skus.length});
  const prepared=await orders.preparePayment(owner,order.id,{requestKey:randomUUID()});
  const attempt=await orders.dispatchPayment(owner,order.id,prepared.intent.id,fake.merchant);
  assert.equal(attempt.order.state,'FUNDS_CONFIRMED');
  return {order,fake,lines:order.lines.map(l=>({lineId:l.id,quantity:l.quantity})),desk:scope(method),owner};
 }
 const request=(proof,lines)=>({proof,lines,physicalHandoverConfirmed:true,requestKey:randomUUID()});
 async function pack(x){
  assert.equal((await svc.refreshPrepayment(x.order.id,x.fake.merchant)).state,'REGISTERED');
  await svc.assemble(admin,x.order.id,x.desk,x.lines);
 }
 const expireProof=owner=>db.$executeRaw`UPDATE "MarketCommercialPickupProof" SET "createdAt"=clock_timestamp()-INTERVAL '2 minutes',
  "expiresAt"=clock_timestamp()-INTERVAL '1 minute' WHERE "ownerId"=${owner.sub}`;
 async function ready(x){
  await pack(x);await expireProof(x.owner);
  return request((await svc.mintPickupProof(x.owner,x.desk)).proof,x.lines);
 }

 const x=await paid('EVENT');
 assert.deepEqual(await pickupController.status({user:buyer}),{enabled:true,scopes:[]});
 assert.deepEqual(await pickupController.status({user:other}),{enabled:true,scopes:[]});
 await assert.rejects(pickupController.mint({user:buyer},{...event,ownerId:other.sub}),status(400));
 await assert.rejects(svc.assemble(admin,x.order.id,x.desk,x.lines),status(409));
 assert.equal((await svc.refreshPrepayment(x.order.id,x.fake.merchant)).state,'REGISTERED');
 assert.equal((await svc.refreshPrepayment(x.order.id,x.fake.merchant)).state,'REGISTERED');
 await assert.rejects(svc.assemble(buyer,x.order.id,x.desk,x.lines),status(403));
 await assert.rejects(svc.assemble({...buyer,role:'ADMIN'},x.order.id,x.desk,x.lines),status(403));
 await assert.rejects(svc.assemble(admin,x.order.id,{...x.desk,warehouseId:wrong.id},x.lines),status(404));
 await assert.rejects(svc.assemble(admin,x.order.id,pickup,x.lines),status(404));
 await assert.rejects(svc.assemble(admin,x.order.id,x.desk,[x.lines[0]]),status(409));
 const assembled=await svc.assemble(admin,x.order.id,x.desk,x.lines);
 assert.deepEqual(await svc.assemble(admin,x.order.id,x.desk,[...x.lines].reverse()),assembled);
 await assert.rejects(svc.mintPickupProof(other,x.desk),status(404));
 assert.deepEqual(await pickupController.status({user:buyer}),{enabled:true,scopes:[{...event,label:stage.name}]});
 assert.deepEqual(await pickupController.status({user:other}),{enabled:true,scopes:[]});
 await assert.rejects(pickupController.mint({user:other},event),status(404));
 const claim=await pickupController.mint({user:buyer},x.desk);
 assert.notEqual((await db.marketCommercialPickupProof.findUniqueOrThrow({where:{ownerId:buyer.sub}})).digest,claim.proof);
 await assert.rejects(svc.mintPickupProof(buyer,x.desk),status(429));
 const payload=request(claim.proof,x.lines);
 const diagnostic=new MarketPartialIssuePlanController(svc),input={...x.desk,proof:claim.proof,lines:[{lineId:x.lines[0].lineId,quantity:1}]};
 const beforePlan=await stocks(),callsBeforePlan=x.fake.calls.length;
 const beforeMovementCount=await db.marketStockMovement.count(),beforeFulfillment=await db.marketCommercialFulfillment.findUniqueOrThrow({where:{orderId:x.order.id}});
 const beforeClaim=await db.marketCommercialPickupProof.findUniqueOrThrow({where:{ownerId:buyer.sub}});
 delete process.env.USD_MARKET_PARTIAL_ISSUE_PLANNING_ENABLED;
 await assert.rejects(diagnostic.plan({user:admin},x.order.id,input),status(503));
 process.env.USD_MARKET_PARTIAL_ISSUE_PLANNING_ENABLED='true';
 await assert.rejects(diagnostic.plan({user:buyer},x.order.id,input),status(403));
 await assert.rejects(diagnostic.plan({user:{...buyer,role:'ADMIN'}},x.order.id,input),status(403));
 await assert.rejects(diagnostic.plan({user:admin},x.order.id,{...input,warehouseId:wrong.id}),status(404));
 await assert.rejects(diagnostic.plan({user:admin},x.order.id,{...input,proof:'x'.repeat(43)}),status(403));
 await assert.rejects(async()=>diagnostic.plan({user:admin},x.order.id,{...input,amountMinor:1}),status(400));
 await assert.rejects(diagnostic.plan({user:admin},x.order.id,input),status(409)); // Unclassified stock is closed.
 for(const sku of skus){
  const markedSku=await db.marketSku.findUniqueOrThrow({where:{id:sku.id},select:markingSkuSelect});
  await db.marketSkuMarkingApproval.create({data:{skuId:sku.id,decision:'NOT_REQUIRED',gtin:null,revision:1,tnVed:'8518100000',requestKey:randomUUID(),
   evidenceRef:'Synthetic partial package ordinary SKU',factsHash:markingFacts(markedSku),actorUserId:admin.sub}});
 }
 const proposed=await diagnostic.plan({user:admin},x.order.id,input);
 assert.equal(proposed.canIssue,false);assert.equal(proposed.providerVerified,false);assert.equal(proposed.reason,'PARTIAL_SETTLEMENT_PROTOCOL_NOT_ACCEPTED');
 assert.equal(proposed.scope,'LOCAL_READ_ONLY');assert.equal(proposed.proposedPackageMinor,amount);
 assert.equal(proposed.remainingPrepaymentMinor,amount*3);assert.equal(proposed.paidTotalMinor,amount*4);
 assert.equal(proposed.lines.find(line=>line.lineId===x.lines[0].lineId).proposedQuantity,1);
 assert.equal(proposed.lines.find(line=>line.lineId===x.lines[0].lineId).remainingQuantity,1);
 assert.equal(proposed.lines.find(line=>line.lineId===x.lines[1].lineId).proposedQuantity,0);
 const concurrent=await Promise.all([diagnostic.plan({user:admin},x.order.id,input),diagnostic.plan({user:otherAdmin},x.order.id,input)]);
 assert.deepEqual(concurrent.map(v=>v.lines),[proposed.lines,proposed.lines]);
 await assert.rejects(diagnostic.plan({user:admin},x.order.id,{...input,lines:x.lines}),status(409));
 await assert.rejects(diagnostic.plan({user:admin},x.order.id,{...input,lines:[{...input.lines[0],quantity:3}]}),status(409));
 await assert.rejects(diagnostic.plan({user:admin},x.order.id,{...input,lines:[{lineId:randomUUID(),quantity:1}]}),status(409));
 assert.deepEqual(await stocks(),beforePlan);assert.equal(await db.marketStockMovement.count(),beforeMovementCount);
 assert.equal(await db.marketCommercialHandover.count({where:{orderId:x.order.id}}),0);
 assert.deepEqual(await db.marketCommercialFulfillment.findUniqueOrThrow({where:{orderId:x.order.id}}),beforeFulfillment);
 assert.deepEqual(await db.marketCommercialPickupProof.findUniqueOrThrow({where:{ownerId:buyer.sub}}),beforeClaim);
 assert.equal(x.fake.calls.length,callsBeforePlan);
 delete process.env.USD_MARKET_PARTIAL_ISSUE_PLANNING_ENABLED;
 console.log('PASS read-only partial-package allocation, independent ADMIN/claim/stock gates, no provider or ledger effects');
 const preview=await svc.previewPickupProof(admin,x.desk,claim.proof);
 assert.equal(preview.orders[0].id,x.order.id);
 assert.deepEqual(Object.keys(preview).sort(),['expiresAt','orders']);
 assert.deepEqual(preview.orders[0].items.map(({id,quantity})=>[id,quantity]).sort(),x.lines.map(({lineId,quantity})=>[lineId,quantity]).sort());
 await assert.rejects(svc.previewPickupProof(admin,pickup,claim.proof),status(404));
 await assert.rejects(svc.previewPickupProof(buyer,x.desk,claim.proof),status(403));
 await assert.rejects(svc.previewPickupProof(admin,x.desk,buyer.sub),status(404));
 const before=await stocks(),calls=x.fake.calls.length;
 await assert.rejects(svc.handover(admin,x.order.id,x.desk,{...payload,physicalHandoverConfirmed:false},x.fake.merchant),status(400));
 await assert.rejects(svc.handover(admin,x.order.id,x.desk,{...payload,lines:[x.lines[0]]},x.fake.merchant),status(409));
 await assert.rejects(svc.handover(admin,x.order.id,x.desk,{...payload,proof:'x'.repeat(43)},x.fake.merchant),status(403));
 assert.equal(x.fake.calls.length,calls);
 await db.user.update({where:{id:buyer.sub},data:{isActive:false}});
 await assert.rejects(svc.handover(admin,x.order.id,x.desk,payload,x.fake.merchant),status(403));
 await db.user.update({where:{id:buyer.sub},data:{isActive:true}});
 await expireProof(buyer);
 await assert.rejects(svc.handover(admin,x.order.id,x.desk,payload,x.fake.merchant),status(403));
 await assert.rejects(svc.previewPickupProof(admin,x.desk,payload.proof),status(404));
 payload.proof=(await svc.mintPickupProof(buyer,x.desk)).proof;
 x.fake.obstruct(true);
 await assert.rejects(svc.handover(admin,x.order.id,x.desk,payload,x.fake.merchant),status(409));
 assert.equal((await db.marketCommercialFulfillment.findUniqueOrThrow({where:{orderId:x.order.id}})).prepaymentState,'AWAITING');
 x.fake.obstruct(false);
 assert.equal((await svc.refreshPrepayment(x.order.id,x.fake.merchant)).state,'REGISTERED');
 x.fake.refundPending(true);
 await assert.rejects(svc.handover(admin,x.order.id,x.desk,payload,x.fake.merchant),status(409));
 assert.equal((await db.marketCommercialFulfillment.findUniqueOrThrow({where:{orderId:x.order.id}})).prepaymentState,'REVIEW');
 x.fake.refundPending(false);
 assert.equal((await svc.refreshPrepayment(x.order.id,x.fake.merchant)).state,'REGISTERED');
 x.fake.canWrite(false);
 await assert.rejects(svc.handover(admin,x.order.id,x.desk,payload,x.fake.merchant),status(409));
 x.fake.canWrite(true);
 assert.equal((await svc.refreshPrepayment(x.order.id,x.fake.merchant)).state,'REGISTERED');
 const end=before.find(s=>s.skuId===sortedSkuIds[1]);
 await db.marketInventory.update({where:{id:end.id},data:{reserved:0}});
 await assert.rejects(svc.handover(admin,x.order.id,x.desk,payload,x.fake.merchant),status(409));
 assert.equal((await stocks())[0].reserved,before[0].reserved);
 assert.equal((await stocks())[0].onHand,before[0].onHand);
 assert.equal(await db.marketCommercialPickupProof.count({where:{ownerId:buyer.sub}}),1);
 assert.equal(await db.marketCommercialHandover.count(),0);
 await db.marketInventory.update({where:{id:end.id},data:{reserved:end.reserved}});
 // Future checkout settings are not permission to move an already-paid customer's collection desk.
 await db.siteSettings.update({where:{id:'default'},data:{market:{...policy,eventPickup:null,storefrontPaused:true}}});
 assert.deepEqual(await pickupController.status({user:buyer}),{enabled:true,scopes:[{...event,label:stage.name}]});
 process.env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED='false';
 assert.deepEqual(await pickupController.status({user:buyer}),{enabled:false,scopes:[]});
 await assert.rejects(pickupController.mint({user:buyer},event),status(503));
 process.env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED='true';
 const [one,two,three]=await Promise.allSettled([
  svc.handover(admin,x.order.id,x.desk,payload,x.fake.merchant),
  svc.handover(admin,x.order.id,x.desk,{...payload,lines:[...x.lines].reverse()},x.fake.merchant),
  svc.handover(admin,x.order.id,x.desk,{...payload,requestKey:randomUUID()},x.fake.merchant),
 ]);
 // All allow exactly one operation; if the competing different key wins, its two losers cannot debit stock.
 assert.ok([one,two,three].some(v=>v.status==='fulfilled'));
 const handover=await db.marketCommercialHandover.findFirstOrThrow({where:{orderId:x.order.id}});
 assert.ok([one,two,three].filter(v=>v.status==='fulfilled').every(v=>v.value.handoverId===handover.id));
 assert.equal(await db.marketCommercialHandover.count(),1);
 assert.deepEqual(await pickupController.status({user:buyer}),{enabled:true,scopes:[]});
 assert.equal(await db.marketCommercialPickupProof.count({where:{ownerId:buyer.sub}}),1);
 await assert.rejects(svc.previewPickupProof(admin,x.desk,payload.proof),status(404));
 await assert.rejects(svc.handover(otherAdmin,x.order.id,x.desk,{...payload,requestKey:handover.requestKey},x.fake.merchant),status(409));
 assert.deepEqual(await stocks(),before.map(s=>({...s,onHand:s.onHand-2,reserved:s.reserved-2})));
 const links=await db.marketCommercialHandoverLine.findMany({where:{handoverId:handover.id},include:{movement:true}});
 assert.equal(links.length,2);
 assert.ok(links.every(l=>l.quantity===2&&l.movement.kind==='ISSUE'&&l.movement.reservedDelta===-2&&l.movement.onHandDelta===-2));
 assert.equal(await db.marketCommercialFiscalReceipt.count(),1);
 assert.equal(x.fake.calls.filter(c=>c.method==='POST'&&c.path==='/v3/receipts').length,0);
 console.log('PASS independently verified prepayment, exact full package, operator and buyer boundaries, event/warehouse, expiry, out-of-stock rollback, once-only physical movement.');
 const [settled,repeat]=await Promise.all([svc.dispatchSettlement(admin,x.order.id,handover.id,x.fake.merchant),svc.dispatchSettlement(admin,x.order.id,handover.id,x.fake.merchant)]);
 assert.ok([settled,repeat].some(v=>v.fiscalState==='REGISTERED'));
 const posts=x.fake.calls.filter(c=>c.path==='/v3/receipts'&&c.method==='POST');assert.equal(posts.length,1);
 assert.equal(posts[0].headers.get('idempotence-key'),handover.fiscalOperationId);
 assert.equal((await svc.dispatchSettlement(admin,x.order.id,handover.id,x.fake.merchant)).fiscalState,'REGISTERED');
 assert.equal((await svc.unsettled()).length,0);
 assert.equal(await db.marketCommercialFiscalReceipt.count(),2);
 console.log('PASS one native full-settlement POST, exact prepayment tender and independently verified fiscal evidence.');

 await db.siteSettings.update({where:{id:'default'},data:{market:core.market}});
 // One sports+market USD ID shows all ready orders for this buyer, never another buyer or another scope.
 const sportsToken='a'.repeat(48),profile=await db.participant.create({data:{firstName:'Покупатель',lastName:'Тестовый',usdIdToken:sportsToken}});
 await db.user.update({where:{id:buyer.sub},data:{participantId:profile.id}});
 const a=await paid('EVENT',1),b=await paid('EVENT',1),c=await paid('EVENT',1),foreign=await paid('EVENT',1,other),
  wrongDesk=await paid('PICKUP',1),late=await paid('EVENT',1),refundRace=await paid('EVENT',1);
 for(const o of [a,b,c,foreign,wrongDesk,refundRace])await pack(o);
 await expireProof(buyer);
 const visit=await svc.mintPickupProof(buyer,a.desk),view=await svc.previewPickupProof(admin,a.desk,visit.proof,sportsToken);
 assert.deepEqual(view.orders.map(o=>o.id).sort(),[a.order.id,b.order.id,c.order.id,refundRace.order.id].sort());
 await assert.rejects(svc.previewPickupProof(admin,pickup,visit.proof,sportsToken),status(404));
 await assert.rejects(svc.previewPickupProof(admin,{warehouseId:wrong.id,stageId:stage.id},visit.proof,sportsToken),status(404));
 await assert.rejects(svc.previewPickupProof(admin,{warehouseId:warehouse.id,stageId:nextStage.id},visit.proof,sportsToken),status(404));
 await assert.rejects(svc.previewPickupProof(admin,a.desk,visit.proof,'b'.repeat(48)),status(404));
 const scan=o=>({...request(visit.proof,o.lines),sportsToken});
 await assert.rejects(svc.handover(admin,foreign.order.id,foreign.desk,request(visit.proof,foreign.lines),foreign.fake.merchant),status(403));
 await assert.rejects(svc.handover(admin,wrongDesk.order.id,wrongDesk.desk,scan(wrongDesk),wrongDesk.fake.merchant),status(403));
 await assert.rejects(svc.handover(admin,b.order.id,b.desk,{...scan(b),sportsToken:'b'.repeat(48)},b.fake.merchant),status(404));
 await pack(late);
 await assert.rejects(svc.handover(admin,late.order.id,late.desk,scan(late),late.fake.merchant),status(403));
 // A foreign spectator can use their own market-only USD ID without a sports profile.
 const viewer=await svc.mintPickupProof(other,foreign.desk);
 assert.deepEqual((await svc.previewPickupProof(admin,foreign.desk,viewer.proof)).orders.map(o=>o.id),[foreign.order.id]);
 await assert.rejects(svc.previewPickupProof(admin,foreign.desk,viewer.proof,sportsToken),status(404));

 const aIssued=await svc.handover(admin,a.order.id,a.desk,scan(a),a.fake.merchant);
 assert.deepEqual((await svc.previewPickupProof(admin,a.desk,visit.proof,sportsToken)).orders.map(o=>o.id).sort(),
  [b.order.id,c.order.id,refundRace.order.id].sort());
 assert.equal(await db.marketCommercialPickupProof.count({where:{ownerId:buyer.sub}}),1);
 const bInput=scan(b),cInput=scan(c);
 const issued=await Promise.all([
  svc.handover(admin,b.order.id,b.desk,bInput,b.fake.merchant),
  svc.handover(admin,b.order.id,b.desk,bInput,b.fake.merchant),
  svc.handover(admin,c.order.id,c.desk,cInput,c.fake.merchant),
 ]);
 assert.equal(issued[0].handoverId,issued[1].handoverId);
 assert.notEqual(issued[0].handoverId,issued[2].handoverId);
 assert.deepEqual((await svc.previewPickupProof(admin,a.desk,visit.proof,sportsToken)).orders.map(o=>o.id),[refundRace.order.id]);
 for(const [o,h] of [[a,aIssued],[b,issued[0]],[c,issued[2]]])assert.equal((await svc.dispatchSettlement(admin,o.order.id,h.handoverId,o.fake.merchant)).fiscalState,'REGISTERED');

 // Emulate the other commercial ledger's PRE_ISSUE_FULL admission under its identical row lock.
 // Start cancellation while physical gate is reading provider evidence, then assert final lock re-check.
 const beforeRace=await stocks();
 let cancellationId;
 refundRace.fake.onPaymentRead(async()=>{
  cancellationId=await db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM "MarketCommercialOrder" WHERE id=${refundRace.order.id} FOR UPDATE`;
   return (await tx.marketCommercialRefundIntent.create({data:{orderId:refundRace.order.id,sequence:1,operatorId:admin.sub,
    kind:'PRE_ISSUE_FULL',requestKey:randomUUID(),requestDigest:'0'.repeat(64),reason:'BUYER_REQUEST',operationId:randomUUID(),
    amountMinor:refundRace.order.totalMinor,createdAt:new Date()}})).id;
  });
 });
 await assert.rejects(svc.handover(admin,refundRace.order.id,refundRace.desk,scan(refundRace),refundRace.fake.merchant),status(409));
 assert.ok(cancellationId);assert.deepEqual(await stocks(),beforeRace);
 assert.equal(await db.marketCommercialHandover.count({where:{orderId:refundRace.order.id}}),0);
 await assert.rejects(svc.refreshPrepayment(refundRace.order.id,refundRace.fake.merchant),status(409));
 await assert.rejects(svc.assemble(admin,refundRace.order.id,refundRace.desk,refundRace.lines),status(409));
 await assert.rejects(svc.previewPickupProof(admin,refundRace.desk,visit.proof,sportsToken),status(404));
 const claimedAt=new Date(Date.now()+1),fiscalDigest='aa'.repeat(32);
 await db.marketCommercialRefundIntent.update({where:{id:cancellationId},data:{state:'NOT_SENT',claimedAt,
  dispatchUntil:new Date(claimedAt.getTime()+60000),fiscalDigest,prepaymentReceiptId:refundRace.fake.getPrepay().id,capturedAt:claimedAt}});
 // A new visit can include the newly assembled order, but no cancellation state reauthorizes the refunded one.
 await expireProof(buyer);
 const refreshed=await svc.mintPickupProof(buyer,a.desk);
 assert.deepEqual((await svc.previewPickupProof(admin,a.desk,refreshed.proof,sportsToken)).orders.map(o=>o.id),[late.order.id]);
 await assert.rejects(svc.handover(admin,refundRace.order.id,refundRace.desk,request(refreshed.proof,refundRace.lines),refundRace.fake.merchant),status(409));
 await expireProof(buyer);
 const warehouseVisit=await svc.mintPickupProof(buyer,wrongDesk.desk);
 assert.deepEqual((await svc.previewPickupProof(admin,pickup,warehouseVisit.proof,sportsToken)).orders.map(o=>o.id),[wrongDesk.order.id]);
 await assert.rejects(svc.previewPickupProof(admin,a.desk,refreshed.proof,sportsToken),status(404));
 console.log('PASS unified live USD ID covers multiple scoped orders and survives concurrent different deliveries; no foreign buyer/stage, invalid sports token, newly prepared or refunding order can be issued.');

 const lost=await paid();
 const collision=x.fake.getPrepay();
 const safe={...lost.fake.getPrepay()};
 lost.fake.changePrepay({fiscal_storage_number:'0'+collision.fiscal_storage_number,fiscal_document_number:'0'+collision.fiscal_document_number});
 assert.equal((await svc.refreshPrepayment(lost.order.id,lost.fake.merchant)).state,'REVIEW');
 lost.fake.changePrepay(safe);
 const lostInput=await ready(lost);
 const lostH=await svc.handover(admin,lost.order.id,lost.desk,lostInput,lost.fake.merchant);
 lost.fake.behavior('LOST');
 assert.equal((await svc.dispatchSettlement(admin,lost.order.id,lostH.handoverId,lost.fake.merchant)).fiscalState,'AWAITING');
 assert.equal((await svc.reconcileSettlement(lost.order.id,lostH.handoverId,lost.fake.merchant)).fiscalState,'REVIEW');
 assert.equal((await svc.dispatchSettlement(admin,lost.order.id,lostH.handoverId,lost.fake.merchant)).fiscalState,'REVIEW');
 const unresolved=(await svc.unsettled())[0];
 assert.equal(unresolved.fiscalProviderId,null);assert.equal(unresolved.fiscalObservedProviderId,lost.fake.settlementId);
 assert.equal(unresolved.fiscalReviewCode,'UNATTRIBUTED_RECEIPT');
 assert.equal(lost.fake.calls.filter(c=>c.path==='/v3/receipts'&&c.method==='POST').length,1);
 assert.equal(await db.marketCommercialFiscalReceipt.count({where:{orderId:lost.order.id,kind:'SETTLEMENT'}}),0);
 console.log('PASS canonical fiscal uniqueness across orders; post-response loss recover GET-only without binding an observed receipt.');

 const pending=await paid();
 const pendingH=await svc.handover(admin,pending.order.id,pending.desk,await ready(pending),pending.fake.merchant);
 pending.fake.behavior('PENDING');
 assert.equal((await svc.dispatchSettlement(admin,pending.order.id,pendingH.handoverId,pending.fake.merchant)).fiscalState,'AWAITING');
 pending.fake.register();
 assert.equal((await svc.reconcileSettlement(pending.order.id,pendingH.handoverId,pending.fake.merchant)).fiscalState,'REGISTERED');
 assert.equal(pending.fake.calls.filter(c=>c.path==='/v3/receipts'&&c.method==='POST').length,1);
 const stopped=await paid();
 const stoppedH=await svc.handover(admin,stopped.order.id,stopped.desk,await ready(stopped),stopped.fake.merchant);
 stopped.fake.canWrite(false);
 assert.equal((await svc.dispatchSettlement(admin,stopped.order.id,stoppedH.handoverId,stopped.fake.merchant)).fiscalState,'NOT_SENT');
 assert.equal((await svc.dispatchSettlement(admin,stopped.order.id,stoppedH.handoverId,stopped.fake.merchant)).fiscalState,'NOT_SENT');
 assert.equal(stopped.fake.calls.filter(c=>c.path==='/v3/receipts'&&c.method==='POST').length,0);
 console.log('PASS bound pending receipt reconciles through GET; rejected provider settings persist NOT_SENT without retrying.');
 process.env.USD_VENUE_LAN_MODE='true';await assert.rejects(svc.unsettled(),status(503));
 process.env.USD_VENUE_LAN_MODE='false';delete process.env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED;await assert.rejects(svc.unsettled(),status(503));
 console.log('PASS explicit activation and no LAN or synthetic operation.');
}finally{await db.$disconnect();}
