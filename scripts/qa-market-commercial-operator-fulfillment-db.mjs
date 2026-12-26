// Disposable PG18 only. The real live adapter receives deterministic HTTP responses in-process; no provider credentials or network.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {LiveYooKassaMerchant} from '../backend/src/market/provider-live/yookassa-live.ts';
import {MarketCommercialOrderService} from '../backend/src/market/market-commercial-order.service.ts';
import {MarketCommercialFulfillmentService} from '../backend/src/market/market-commercial-fulfillment.service.ts';
import {MarketCommercialOperatorService} from '../backend/src/market/market-commercial-operator.service.ts';
import {MarketCatalogService} from '../backend/src/market/market-catalog.service.ts';
import {MarketReceivingService} from '../backend/src/market/market-receiving.service.ts';
const url=new URL(process.env.USD_MARKET_OPERATOR_FULFILLMENT_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.hostname,'127.0.0.1');assert.equal(url.protocol,'postgresql:');assert.ok(['5432','54962'].includes(url.port));
assert.equal(url.pathname,'/usd_market_operator_fulfillment_test');assert.equal(url.search,'');
Object.assign(process.env,{NODE_ENV:'production',USD_MARKET_COMMERCIAL_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_PILOT_ENABLED:'true',
 USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',USD_VENUE_LAN_MODE:'false',USD_SYNTHETIC_CANDIDATE:'false',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'false',
 USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED:'false',USD_MARKET_SYNTHETIC_OFFLINE_ENABLED:'false',USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'false',
 USD_MARKET_PAYMENT_SNAPSHOT_KEY:Buffer.alloc(32,9).toString('base64url')});
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const orders=new MarketCommercialOrderService(db,undefined,{load:async(tx,ids,feeMinor)=>({merchant:merchantPolicy,classifications:ids.map(skuId=>({skuId,vatCode:1,marking:'NOT_REQUIRED',fiscalApprovalId:'fixture-fiscal-'+skuId,markingApprovalId:'fixture-mark-'+skuId})),...(feeMinor>0?{deliveryVatCode:2}:{})})}),svc=new MarketCommercialFulfillmentService(db),operator=new MarketCommercialOperatorService(db),catalog=new MarketCatalogService(db),receiving=new MarketReceivingService(db);
const user=(sub,role='PARTICIPANT')=>({sub,role});
const admin=user('fulfillment-admin','ADMIN'),otherAdmin=user('fulfillment-second-admin','ADMIN'),buyer=user('fulfillment-buyer'),other=user('fulfillment-other-buyer');
const policy={catalogTitle:'USD',catalogIntro:'',storefrontPaused:false,reserveMinutes:5,paymentProvider:'YOOKASSA'};
const merchantPolicy={shopId:'1001000',fiscalProvider:'yoo_receipt',taxSystemCode:1,policyVersion:'approved-v1',returnOrigin:'https://app.usd-russia.ru'};
const status=n=>e=>e.getStatus?.()===n;
const amount=48000;
let fixtureNo=0;
function provider(){
 const no=++fixtureNo,paymentId=randomUUID(),prepayId='rt-'+randomUUID(),settlementId='rt-'+randomUUID();
 const calls=[];let payment,prepay,settlement,settlementBehavior='REGISTERED',obstructed=false,meEnabled=true,refundPending=false;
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
  obstruct:(value)=>{obstructed=value;},behavior:(value)=>{settlementBehavior=value;},canWrite:(value)=>{meEnabled=value;},refundPending:(value)=>{refundPending=value;},
  register:()=>{settlement.status='succeeded';settlement.registered_at=new Date().toISOString();}};
}

try{
 assert.equal(await db.marketSku.count(),0);assert.equal(await db.marketCommercialOrder.count(),0);
 await db.user.createMany({data:[admin,otherAdmin,buyer,other].map(u=>({id:u.sub,role:u.role,email:u.sub+'@example.invalid',passwordHash:'never-used',isActive:true,emailVerifiedAt:new Date()}))});
 const warehouse=await catalog.addWarehouse(admin,{name:'Основной склад',pickupNote:'',isActive:true});
 const wrong=await catalog.addWarehouse(admin,{name:'Другой склад',pickupNote:'',isActive:true});
 const season=await db.season.create({data:{name:'Тестовый сезон',year:2050}});
 const stage=await db.stage.create({data:{seasonId:season.id,stageNumber:1,name:'Тестовый этап',date:new Date('2050-06-01T00:00:00Z'),status:'PUBLISHED'}});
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
 async function paid(method='PICKUP',q=2){
  const fake=provider();
  const order=await orders.reserve(buyer,{requestKey:randomUUID(),warehouseId:warehouse.id,receivingMethod:method,
   ...(method==='EVENT'?{stageId:stage.id}:{}),items:skus.map(s=>({skuId:s.id,quantity:q,expectedPriceMinor:amount})),quotedTotalMinor:amount*q*skus.length});
  const prepared=await orders.preparePayment(buyer,order.id,{requestKey:randomUUID()});
  const attempt=await orders.dispatchPayment(buyer,order.id,prepared.intent.id,fake.merchant);
  assert.equal(attempt.order.state,'FUNDS_CONFIRMED');
  return {order,fake,lines:order.lines.map(l=>({lineId:l.id,quantity:l.quantity})),desk:scope(method)};
 }
 const request=(proof,lines)=>({proof,lines,physicalHandoverConfirmed:true,requestKey:randomUUID()});
 async function ready(x){
  assert.equal((await svc.refreshPrepayment(x.order.id,x.fake.merchant)).state,'REGISTERED');
  await svc.assemble(admin,x.order.id,x.desk,x.lines);
  return request((await svc.mintPickupProof(buyer,x.desk)).proof,x.lines);
 }

 const x=await paid('EVENT');
 const queue=async()=>new Set((await operator.list(admin,{queue:'RECONCILIATION'})).items.map(row=>row.orderRef));
 const detail=()=>operator.detail(admin,x.order.id);
 let row=await detail();assert.equal(row.payment.code,'VERIFIED_PAID');assert.equal(row.fiscal.code,'AWAITING_CONFIRMATION');assert.equal(row.fulfillment.code,'AWAITING_PREPAYMENT');assert.equal(row.stock.code,'RESERVED');assert.ok((await queue()).has(x.order.id));
 assert.equal((await svc.refreshPrepayment(x.order.id,x.fake.merchant)).state,'REGISTERED');row=await detail();assert.equal(row.fiscal.code,'PREPAYMENT_REGISTERED');assert.equal(row.fiscal.prepayment.code,'REGISTERED');assert.equal(row.fulfillment.code,'WAITING_ASSEMBLY');assert.ok(!(await queue()).has(x.order.id));
 await svc.assemble(admin,x.order.id,x.desk,x.lines);row=await detail();assert.equal(row.fulfillment.code,'ASSEMBLED');assert.ok(row.fulfillment.assembledAt);assert.equal(row.fulfillment.issuedAt,null);assert.ok(!(await queue()).has(x.order.id));
 const claim=await svc.mintPickupProof(buyer,x.desk);const payload=request(claim.proof,x.lines);
 x.fake.obstruct(true);await assert.rejects(svc.handover(admin,x.order.id,x.desk,payload,x.fake.merchant),status(409));
 row=await detail();assert.equal(row.fulfillment.code,'REVIEW');assert.equal(row.fiscal.prepayment.code,'AWAITING');assert.equal(row.fiscal.prepayment.registeredAt,null);assert.ok(row.fulfillment.assembledAt);assert.ok((await queue()).has(x.order.id));
 x.fake.obstruct(false);assert.equal((await svc.refreshPrepayment(x.order.id,x.fake.merchant)).state,'REGISTERED');assert.ok(!(await queue()).has(x.order.id));
 const h=await svc.handover(admin,x.order.id,x.desk,payload,x.fake.merchant);
 row=await detail();assert.equal(row.stock.code,'ISSUED');assert.equal(row.stock.reservedUnits,0);assert.equal(row.stock.issuedUnits,4);assert.equal(row.stock.releasedUnits,0);assert.equal(row.fulfillment.code,'ISSUED');assert.ok(row.fulfillment.issuedAt);assert.equal(row.fiscal.code,'SETTLEMENT_PENDING');assert.equal(row.fiscal.settlement.code,'PREPARED');assert.ok((await queue()).has(x.order.id));
 const hState=await svc.dispatchSettlement(admin,x.order.id,h.handoverId,x.fake.merchant);assert.equal(hState.fiscalState,'REGISTERED');
 row=await detail();assert.equal(row.stock.code,'ISSUED');assert.equal(row.fiscal.code,'REGISTERED');assert.equal(row.fiscal.settlement.code,'REGISTERED');assert.ok(row.fiscal.settlement.registeredAt);assert.equal(row.fulfillment.code,'ISSUED');assert.ok(!(await queue()).has(x.order.id));
 const privateValues=[claim.proof,h.handoverId,...x.lines.map(l=>l.lineId),x.fake.getPrepay().id,x.fake.settlementId,merchantPolicy.shopId];
 const response=JSON.stringify(row);for(const value of privateValues)assert.ok(!response.includes(value),'private identifier in operator projection');
 const savedLink=await db.marketCommercialHandoverLine.findFirstOrThrow({where:{handoverId:h.handoverId}});
 await db.marketCommercialHandoverLine.delete({where:{handoverId_orderLineId:{handoverId:savedLink.handoverId,orderLineId:savedLink.orderLineId}}});
 row=await detail();assert.equal(row.stock.code,'REVIEW');assert.equal(row.fulfillment.code,'REVIEW');assert.ok((await queue()).has(x.order.id));assert.ok(row.reconciliation.some(reason=>reason.code==='STOCK_REVIEW'));
 await db.marketCommercialHandoverLine.create({data:savedLink});assert.ok(!(await queue()).has(x.order.id));
 console.log('PASS real payment, independently verified prepayment, assembly, stale prepayment evidence, exact physical issue movement, unsettled/registered receipt and damaged-then-restored link; queue membership follows evidence; private values absent.');
}finally{await db.$disconnect();}
