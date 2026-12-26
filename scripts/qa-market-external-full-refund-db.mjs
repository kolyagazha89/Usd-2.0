/** Fresh PostgreSQL 18 only. The actual checkout/issue/refund and GET reader receive in-process provider responses. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MarketCommercialOrderService} from '../backend/src/market/market-commercial-order.service.ts';
import {MarketCommercialFulfillmentService} from '../backend/src/market/market-commercial-fulfillment.service.ts';
import {MarketCommercialRefundService} from '../backend/src/market/market-commercial-refund.service.ts';
import {MarketExternalFullRefundAdjudicationService} from '../backend/src/market/market-external-full-refund-adjudication.service.ts';
import {MarketCatalogService} from '../backend/src/market/market-catalog.service.ts';
import {MarketReceivingService} from '../backend/src/market/market-receiving.service.ts';
import {MarketMarkingService} from '../backend/src/market/market-marking.service.ts';
import {LiveYooKassaMerchant} from '../backend/src/market/provider-live/yookassa-live.ts';
import {YooKassaExternalFullRefundReader} from '../backend/src/market/provider-live/yookassa-external-full-refund.ts';

const url=new URL(process.env.USD_MARKET_EXTERNAL_REFUND_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.hostname,'127.0.0.1');assert.equal(url.protocol,'postgresql:');assert.ok(['5432','55268'].includes(url.port));
assert.equal(url.pathname,'/usd_market_external_refund_test');assert.equal(url.search,'');
Object.assign(process.env,{NODE_ENV:'production',USD_MARKET_COMMERCIAL_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',
 USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',
 USD_MARKET_PAYMENT_SNAPSHOT_KEY:Buffer.alloc(32,44).toString('base64url')});
for(const f of ['USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED',
 'USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_CDEK_ORDER_PREVIEW','USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF'])delete process.env[f];
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const admin={sub:'external-refund-admin',role:'ADMIN'},buyer={sub:'external-refund-buyer',role:'PARTICIPANT'};
const merchant={shopId:'1001000',fiscalProvider:'yoo_receipt',taxSystemCode:1,policyVersion:'approved-v1',returnOrigin:'https://app.usd-russia.ru',secret:'live_external_refund_fixture_only'};
const catalog=new MarketCatalogService(db),receiving=new MarketReceivingService(db),marking=new MarketMarkingService(db);
const orders=new MarketCommercialOrderService(db,undefined,{load:async(tx,ids)=>({merchant:{shopId:merchant.shopId,fiscalProvider:merchant.fiscalProvider,taxSystemCode:1,policyVersion:merchant.policyVersion,returnOrigin:merchant.returnOrigin},
 classifications:ids.map(skuId=>({skuId,vatCode:1,marking:'NOT_REQUIRED',fiscalApprovalId:'fixture-fisc-'+skuId,markingApprovalId:'fixture-mark-'+skuId}))})});
const fulfillment=new MarketCommercialFulfillmentService(db),refunds=new MarketCommercialRefundService(db),evidence=new MarketExternalFullRefundAdjudicationService(db);
const status=n=>e=>e.getStatus?.()===n;
const paymentId=randomUUID(),prepayId='rt-'+randomUUID(),settlementId='rt-'+randomUUID(),refundId=randomUUID(),refundReceiptId='rt-'+randomUUID();
let payment,prepay,settlement,refund,refundReceipt,additionalReceipt;
const calls=[];
function rc(id,source,doc,extra){
 return {id,status:'succeeded',registered_at:new Date().toISOString(),items:source.items,fiscal_storage_number:'9288000100115786',
  fiscal_document_number:doc,fiscal_attribute:'302',tax_system_code:1,...extra};
}
const simulate=async(href,init)=>{
 const u=new URL(href),path=u.pathname,method=init.method;
 assert.equal(u.origin,'https://api.yookassa.ru');calls.push({path,method});
 if(path==='/v3/me')return Response.json({account_id:merchant.shopId,test:false,status:'enabled',fiscalization:{enabled:true,provider:'yoo_receipt'}});
 if(path==='/v3/payments'&&method==='POST'){
  const body=JSON.parse(init.body),t=new Date().toISOString();
  payment={id:paymentId,test:false,paid:true,status:'succeeded',amount:body.amount,recipient:{account_id:merchant.shopId},metadata:body.metadata,created_at:t,captured_at:t,refunded_amount:{value:'0.00',currency:'RUB'},refundable:true};
  prepay=rc(prepayId,body.receipt,'101',{type:'payment',payment_id:paymentId,settlements:[{type:'cashless',amount:body.amount}]});
  return Response.json(payment);
 }
 if(path==='/v3/receipts'&&method==='POST'){
  const body=JSON.parse(init.body);
  settlement=rc(settlementId,body,'102',{type:'payment',payment_id:paymentId,settlements:body.settlements});
  return Response.json(settlement);
 }
 if(path==='/v3/payments/'+paymentId&&method==='GET')return Response.json(payment);
 if(path==='/v3/refunds'&&method==='GET'&&u.searchParams.get('payment_id')===paymentId)return Response.json({type:'list',items:refund?[refund]:[]});
 if(path==='/v3/refunds/'+refundId&&method==='GET')return Response.json(refund);
 if(path==='/v3/receipts'&&method==='GET'){
  if(u.searchParams.get('refund_id')===refundId)return Response.json({type:'list',items:[refundReceipt,additionalReceipt].filter(Boolean)});
  if(u.searchParams.get('payment_id')===paymentId)return Response.json({type:'list',items:[prepay,settlement,refundReceipt,additionalReceipt].filter(Boolean)});
 }
 if(path==='/v3/receipts/'+prepayId&&method==='GET')return Response.json(prepay);
 if(path==='/v3/receipts/'+settlementId&&method==='GET')return Response.json(settlement);
 if(path==='/v3/receipts/'+refundReceiptId&&method==='GET')return Response.json(refundReceipt);
 throw Error('Unexpected fixture route: '+method+' '+path);
};
const native=new LiveYooKassaMerchant(merchant,simulate),remote=new YooKassaExternalFullRefundReader({merchant,reference:'separate-approved-ref',
 tender:'cashless',protocol:'USD_EXTERNAL_POST_ISSUE_RETURN_EVIDENCE_V1'},simulate);

try{
 assert.equal(Number((await db.$queryRaw`SHOW server_version_num`)[0].server_version_num)>=180000,true);
 assert.equal(await db.marketSku.count(),0);assert.equal(await db.marketCommercialOrder.count(),0);
 await db.user.createMany({data:[admin,buyer].map(u=>({id:u.sub,role:u.role,email:u.sub+'@example.invalid',passwordHash:'never used',isActive:true,emailVerifiedAt:new Date()}))});
 const w=await catalog.addWarehouse(admin,{name:'Fixture pickup',pickupNote:'',isActive:true});
 const location={warehouseId:w.id,stageId:null},product=await catalog.addProduct(admin,{title:'Крепление',description:'Изолированный образец',category:'ACCESSORIES',isActive:true});
 const sku=await catalog.addSku(admin,product.id,{code:'EXT-REFUND-FIXTURE',variant:'S',priceMinor:150000,isActive:true});
 await marking.approve(admin,{skuId:sku.id,decision:'NOT_REQUIRED',okpd2:'25.99.29',evidenceRef:'qa classification',requestKey:randomUUID()});
 const supplier=await receiving.supplier(admin,{name:'Fixture supplier',isActive:true},undefined,'stock');
 await receiving.receiveDocument(admin,{supplierId:supplier.id,warehouseId:w.id,requestKey:randomUUID(),batchCode:'FIXTURE-EXT',receivedOn:'2026-01-01',
  lines:[{skuId:sku.id,quantity:3,unitCostMinor:40000}]},'stock');
 const catalogSettings={catalogTitle:'USD',catalogIntro:'',storefrontPaused:false,reserveMinutes:5,paymentProvider:'YOOKASSA'};
 const settings={branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{marketPilot:true}},contacts:{},social:{},seo:{},legal:{},footer:{},registration:{},market:catalogSettings};
 await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',...settings},update:{navigation:settings.navigation,market:catalogSettings}});
 const order=await orders.reserve(buyer,{requestKey:randomUUID(),warehouseId:w.id,receivingMethod:'PICKUP',
  items:[{skuId:sku.id,quantity:2,expectedPriceMinor:150000}],quotedTotalMinor:300000});
 const lines=order.lines.map(l=>({lineId:l.id,quantity:l.quantity})),started=await orders.preparePayment(buyer,order.id,{requestKey:randomUUID()});
 assert.equal((await orders.dispatchPayment(buyer,order.id,started.intent.id,native)).order.state,'FUNDS_CONFIRMED');
 assert.equal((await fulfillment.refreshPrepayment(order.id,native)).state,'REGISTERED');await fulfillment.assemble(admin,order.id,location,lines);
 const proof=await fulfillment.mintPickupProof(buyer,location);
 const h=await fulfillment.handover(admin,order.id,location,{requestKey:randomUUID(),proof:proof.proof,lines,physicalHandoverConfirmed:true},native);
 assert.equal((await fulfillment.dispatchSettlement(admin,order.id,h.handoverId,native)).fiscalState,'REGISTERED');
 const returnIntake=await refunds.intake(admin,order.id,{requestKey:randomUUID(),lines,physicalReceived:true,reason:'CUSTOMER_RETURN'});
 assert.equal(returnIntake.state,'EXTERNAL_FISCAL_RECONCILIATION');
 const read=(actor=admin)=>evidence.observe(actor,order.id,returnIntake.id,remote);
 const expected=await db.marketCommercialRefundIntent.findUniqueOrThrow({where:{id:returnIntake.id}});
 const movements=await db.marketStockMovement.count(),fiscal=await db.marketCommercialFiscalReceipt.count(),posts=calls.filter(c=>c.method==='POST').length;
 await assert.rejects(read(buyer),status(403));await assert.rejects(read(),status(503));
 process.env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF=remote.approvalRef;
 assert.equal((await read()).state,'PENDING');
 // No refund POST: simulate independent wallet/cashier evidence appearing outside USD.
 refund={id:refundId,payment_id:paymentId,created_at:new Date().toISOString(),amount:payment.amount,status:'succeeded',receipt_registration:'succeeded'};
 payment.refunded_amount=payment.amount;
 refundReceipt=rc(refundReceiptId,prepay,'103',{type:'refund',refund_id:refundId,settlements:[{type:'cashless',amount:payment.amount}]});
 const wrong=await read();assert.equal(wrong.state,'REVIEW');assert.equal(wrong.reason,'FISCAL_MISMATCH');
 refundReceipt.items=settlement.items;
 const observed=await read();assert.equal(observed.state,'EXACT_EXTERNAL_EVIDENCE');assert.equal(observed.amountMinor,300000);
 assert.ok(!JSON.stringify(observed).includes(refundId)&&!JSON.stringify(observed).includes(refundReceiptId));
 assert.equal(observed.canDispatch,false);assert.equal(observed.canRestock,false);
 assert.equal((await refunds.dispatch(admin,order.id,returnIntake.id,native)).state,'EXTERNAL_FISCAL_RECONCILIATION');
 await assert.rejects(refunds.disposition(admin,order.id,returnIntake.id,lines[0].lineId,{requestKey:randomUUID(),action:'RESTOCK'}),status(409));
 additionalReceipt={...refundReceipt,id:'rt-'+randomUUID()};assert.equal((await read()).state,'REVIEW');additionalReceipt=undefined;
 await db.marketProduct.update({where:{id:product.id},data:{title:'Changed goods facts'}});
 await assert.rejects(read(),status(409)); // current goods classification no longer matches its basis
 assert.deepEqual(await db.marketCommercialRefundIntent.findUniqueOrThrow({where:{id:returnIntake.id}}),expected);
 assert.equal((await db.marketCommercialOrder.findUniqueOrThrow({where:{id:order.id}})).state,'FUNDS_CONFIRMED');
 assert.equal(await db.marketStockMovement.count(),movements);assert.equal(await db.marketCommercialFiscalReceipt.count(),fiscal);
 assert.equal(calls.filter(c=>c.method==='POST').length,posts);assert.equal(calls.filter(c=>c.path==='/v3/refunds'&&c.method==='POST').length,0);
 console.log('External full post-issue evidence verified from complete authenticated GET: native advance refund rejected; matching evidence still leaves refund and quarantine unchanged.');
}finally{await db.$disconnect();}
