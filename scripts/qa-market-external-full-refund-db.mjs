/** Fresh PostgreSQL 18 only. The actual checkout/issue/refund and GET reader receive in-process provider responses. */
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {MarketExternalFullRefundAdjudicationController} from '../backend/src/market/market-external-full-refund-adjudication.controller.ts';
import {JwtAuthGuard} from '../backend/src/auth/jwt-auth.guard.ts';
import {RolesGuard} from '../backend/src/auth/roles.guard.ts';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MarketCommercialOrderService} from '../backend/src/market/market-commercial-order.service.ts';
import {MarketCommercialFulfillmentService} from '../backend/src/market/market-commercial-fulfillment.service.ts';
import {MarketCommercialRefundService} from '../backend/src/market/market-commercial-refund.service.ts';
import {MarketCommercialOperatorActionService} from '../backend/src/market/market-commercial-operator-actions.ts';
import {MarketCommercialOperatorService} from '../backend/src/market/market-commercial-operator.service.ts';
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
 'USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_CDEK_ORDER_PREVIEW','USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF','USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF','USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION'])delete process.env[f];
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');
const {Test}=require('@nestjs/testing'),{JwtService}=require('@nestjs/jwt'),{Reflector}=require('@nestjs/core'),{ValidationPipe}=require('@nestjs/common'),supertest=require('supertest');
const originalFetch=globalThis.fetch;let app;const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const admin={sub:'external-refund-admin',role:'ADMIN'},other={sub:'external-refund-other',role:'ADMIN'},buyer={sub:'external-refund-buyer',role:'PARTICIPANT'};
const merchant={shopId:'1001000',fiscalProvider:'yoo_receipt',taxSystemCode:1,policyVersion:'approved-v1',returnOrigin:'https://usd-russia.ru',secret:'live_external_refund_fixture_only'};
const catalog=new MarketCatalogService(db),receiving=new MarketReceivingService(db),marking=new MarketMarkingService(db);
const orders=new MarketCommercialOrderService(db,undefined,{load:async(tx,ids)=>({merchant:{shopId:merchant.shopId,fiscalProvider:merchant.fiscalProvider,taxSystemCode:1,policyVersion:merchant.policyVersion,returnOrigin:merchant.returnOrigin},
 classifications:ids.map(skuId=>({skuId,vatCode:1,marking:'NOT_REQUIRED',fiscalApprovalId:'fixture-fisc-'+skuId,markingApprovalId:'fixture-mark-'+skuId}))})});
const fulfillment=new MarketCommercialFulfillmentService(db),refunds=new MarketCommercialRefundService(db),evidence=new MarketExternalFullRefundAdjudicationService(db);
const actions=new MarketCommercialOperatorActionService(db,orders,fulfillment,refunds),operator=new MarketCommercialOperatorService(db);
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
 await db.user.createMany({data:[admin,other,buyer].map(u=>({id:u.sub,role:u.role,email:u.sub+'@example.invalid',passwordHash:'never used',isActive:true,emailVerifiedAt:new Date()}))});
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
 const requestKey=randomUUID(),adjudicate=(actor=admin,key=requestKey,reader=remote)=>evidence.adjudicate(actor,order.id,returnIntake.id,key,reader);
 const readback=(actor=admin,key=requestKey)=>evidence.readback(actor,order.id,returnIntake.id,key);
 Object.assign(process.env,{USD_YK_LIVE_SHOP_ID:merchant.shopId,USD_YK_LIVE_SECRET:merchant.secret,USD_YK_LIVE_FISCAL_PROVIDER:merchant.fiscalProvider,
  USD_YK_LIVE_TAX_SYSTEM_CODE:String(merchant.taxSystemCode),USD_YK_LIVE_POLICY_VERSION:merchant.policyVersion});
 const expected=await db.marketCommercialRefundIntent.findUniqueOrThrow({where:{id:returnIntake.id}});
 const movements=await db.marketStockMovement.count(),fiscal=await db.marketCommercialFiscalReceipt.count(),posts=calls.filter(c=>c.method==='POST').length;
 await assert.rejects(read(buyer),status(403));await assert.rejects(read(),status(503));
 process.env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF=remote.approvalRef;
 assert.equal((await read()).state,'PENDING');
 await assert.rejects(adjudicate(),status(503));
 let available=(await actions.actions(admin,order.id)).refunds.find(r=>r.id===returnIntake.id);assert.equal(available.externalEvidence,true);assert.equal(available.externalAdjudicationAvailable,false);
 process.env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF=remote.approvalRef;
 process.env.USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION=merchant.policyVersion;
 await assert.rejects(adjudicate(),status(503));
 process.env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF='separate-approved-ledger-v1';
 process.env.USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION='other';await assert.rejects(adjudicate(),status(503));
 process.env.USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION=merchant.policyVersion;
 await assert.rejects(adjudicate(),status(409));
 await assert.rejects(adjudicate(buyer),status(403));await assert.rejects(readback(),status(404));
 // No refund POST: simulate independent wallet/cashier evidence appearing outside USD.
 refund={id:refundId,payment_id:paymentId,created_at:new Date().toISOString(),amount:payment.amount,status:'succeeded',receipt_registration:'succeeded'};
 payment.refunded_amount=payment.amount;
 refundReceipt=rc(refundReceiptId,prepay,'103',{type:'refund',refund_id:refundId,settlements:[{type:'cashless',amount:payment.amount}]});
 const wrong=await read();assert.equal(wrong.state,'REVIEW');assert.equal(wrong.reason,'FISCAL_MISMATCH');await assert.rejects(adjudicate(),status(409));
 refundReceipt.items=settlement.items;
 const observed=await read();assert.equal(observed.state,'EXACT_EXTERNAL_EVIDENCE');assert.equal(observed.amountMinor,300000);
 assert.ok(!JSON.stringify(observed).includes(refundId)&&!JSON.stringify(observed).includes(refundReceiptId));
 assert.equal(observed.canDispatch,false);assert.equal(observed.canRestock,false);
 available=(await actions.actions(admin,order.id)).refunds.find(r=>r.id===returnIntake.id);assert.equal(available.externalAdjudicationAvailable,true);assert.equal(available.dispatch,false);assert.equal(available.reconcile,false);assert.deepEqual(available.dispositionLineIds,[]);
 assert.equal((await refunds.dispatch(admin,order.id,returnIntake.id,native)).state,'EXTERNAL_FISCAL_RECONCILIATION');
 await assert.rejects(refunds.disposition(admin,order.id,returnIntake.id,lines[0].lineId,{requestKey:randomUUID(),action:'RESTOCK'}),status(409));
 additionalReceipt={...refundReceipt,id:'rt-'+randomUUID()};assert.equal((await read()).state,'REVIEW');await assert.rejects(adjudicate(),status(409));additionalReceipt=undefined;
 await db.marketProduct.update({where:{id:product.id},data:{title:'Changed goods facts'}});
 await assert.rejects(read(),status(409));await assert.rejects(adjudicate(),status(409)); // current goods classification no longer matches its basis
 assert.deepEqual(await db.marketCommercialRefundIntent.findUniqueOrThrow({where:{id:returnIntake.id}}),expected);
 assert.equal((await db.marketCommercialOrder.findUniqueOrThrow({where:{id:order.id}})).state,'FUNDS_CONFIRMED');
 assert.equal(await db.marketStockMovement.count(),movements);assert.equal(await db.marketCommercialFiscalReceipt.count(),fiscal);
 assert.equal(calls.filter(c=>c.method==='POST').length,posts);assert.equal(calls.filter(c=>c.path==='/v3/refunds'&&c.method==='POST').length,0);
 // Restore catalogue facts; a different approval is not manufactured for the historical product.
 await db.marketProduct.update({where:{id:product.id},data:{title:'Крепление'}});
 // A duplicate provider receipt or fiscal document cannot be silently adopted.
 const originalReceipt=await db.marketCommercialFiscalReceipt.findFirstOrThrow({where:{orderId:order.id,kind:'PREPAYMENT'}});
 const {id:ignore,...conflictFields}=originalReceipt;
 const collision=await db.marketCommercialFiscalReceipt.create({data:{...conflictFields,kind:'REFUND',providerReceiptId:refundReceiptId,fiscalDocumentNumber:'103'}});
 await assert.rejects(adjudicate(),status(409));assert.equal(await db.marketCommercialExternalRefundProof.count(),0);
 await db.marketCommercialFiscalReceipt.delete({where:{id:collision.id}});
 // Reconfiguration during the asynchronous GET and stale readbacks fail closed.
 const changedPolicy={approvalRef:remote.approvalRef,read:async scope=>{const r=await remote.read(scope);process.env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF='another-ledger';return r;}};
 await assert.rejects(adjudicate(admin,requestKey,changedPolicy),status(409));process.env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF='separate-approved-ledger-v1';
 const stale={approvalRef:remote.approvalRef,read:async scope=>({...await remote.read(scope),observedAtMs:Date.now()-120_000})};
 await assert.rejects(adjudicate(admin,requestKey,stale),status(409));assert.equal(await db.marketCommercialExternalRefundProof.count(),0);
 // Exercise real Nest HTTP routes and the same JWT/role guards as the application.
 // TSX transpilation lacks design:paramtypes; the testing container supplies
 // the real production service directly instead of constructing a DB client.
 Reflect.defineMetadata('design:paramtypes',[MarketExternalFullRefundAdjudicationService],MarketExternalFullRefundAdjudicationController);
 const module=await Test.createTestingModule({controllers:[MarketExternalFullRefundAdjudicationController],
  providers:[{provide:MarketExternalFullRefundAdjudicationService,useValue:evidence}]}).compile();
 app=module.createNestApplication({logger:false});const jwt=new JwtService({secret:randomBytes(32).toString('base64url')});
 app.useGlobalGuards(new JwtAuthGuard(jwt,new Reflector(),db),new RolesGuard(new Reflector(),db));
 app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
 const headers=new Map();for(const principal of [admin,other,buyer]){const fid=randomUUID();
  await db.refreshSession.create({data:{userId:principal.sub,familyId:fid,tokenHash:randomUUID(),expiresAt:new Date(Date.now()+3600_000)}});
  headers.set(principal.sub,'Bearer '+jwt.sign({sub:principal.sub,fid},{expiresIn:'15m',issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client'}));}
 // Only the intercepted provider URLs may reach fetch. No real network/credentials.
 globalThis.fetch=simulate;
 await app.listen(0,'127.0.0.1');const request=supertest(app.getHttpServer()),route='/market/admin/commercial/orders/'+order.id+'/refunds/'+returnIntake.id+'/external-evidence';
 const post=(principal,key=requestKey)=>request.post(route).set('Authorization',headers.get(principal.sub)).send({requestKey:key});
 await request.post(route).send({requestKey}).expect(401);await post(buyer).expect(403);
 await request.post(route).set('Authorization',headers.get(admin.sub)).send({requestKey,amountMinor:1}).expect(400);
 await request.get(route+'/submitted/'+requestKey).set('Authorization',headers.get(admin.sub)).expect(404);
 const readsBefore=calls.length;
 const [one,two]=await Promise.all([post(admin).expect(200).expect('Cache-Control','private, no-store'),post(admin).expect(200)]).then(rs=>rs.map(r=>r.body));
 assert.ok(calls.length>readsBefore);assert.deepEqual(one,two);
 await post(other).expect(409);await request.get(route+'/submitted/'+requestKey).set('Authorization',headers.get(other.sub)).expect(404);
 const actualReadback=(await request.get(route+'/submitted/'+requestKey).set('Authorization',headers.get(admin.sub)).expect(200).expect('Cache-Control','private, no-store')).body;
 assert.deepEqual(actualReadback,one);

 assert.equal(one.state,'REGISTERED');assert.equal(one.proofKind,'EXTERNAL');assert.equal(one.amountMinor,300000);
 assert.equal(one.canDispatch,false);assert.equal(one.canRestock,false);
 assert.ok(!JSON.stringify(one).includes(refundId)&&!JSON.stringify(one).includes(refundReceiptId));
 assert.equal(await db.marketCommercialExternalRefundProof.count(),1);
 const durable=await db.marketCommercialExternalRefundProof.findUniqueOrThrow({where:{id:returnIntake.id}});
 assert.equal(durable.providerRefundId,refundId);assert.equal(durable.providerReceiptId,refundReceiptId);assert.equal(durable.requestKey,requestKey);
 assert.equal(durable.actorId,admin.sub);assert.equal(durable.ledgerRef,'separate-approved-ledger-v1');
 const final=await db.marketCommercialRefundIntent.findUniqueOrThrow({where:{id:returnIntake.id}});
 for(const field of ['claimedAt','dispatchUntil','fiscalDigest','capturedAt','prepaymentReceiptId','settlementReceiptId','registeredProof'])assert.equal(final[field],null,field);
 assert.equal(final.state,'REGISTERED');assert.equal(final.externalAdjudicationId,final.id);assert.equal(final.providerRefundId,refundId);
 assert.equal((await db.marketCommercialOrder.findUniqueOrThrow({where:{id:order.id}})).state,'REFUNDED');
 assert.equal(await db.marketCommercialFiscalReceipt.count(),fiscal+1);assert.equal(await db.marketStockMovement.count(),movements);
 assert.equal(await db.marketCommercialRefundLine.count({where:{refundId:final.id,disposition:null}}),1);
 available=(await actions.actions(admin,order.id)).refunds.find(r=>r.id===final.id);assert.equal(available.externalAdjudicationAvailable,false);assert.equal(available.externalEvidence,false);assert.deepEqual(available.dispositionLineIds,[lines[0].lineId]);
 const projected=await operator.detail(admin,order.id);assert.equal(projected.refundItems[0].proofKind,'EXTERNAL');assert.equal(projected.refund.code,'FULL_REGISTERED');
 const noNetwork=calls.length;
 delete process.env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF;
 assert.deepEqual(await readback(),one);assert.deepEqual(await adjudicate(admin,requestKey,undefined),one);
 await assert.rejects(readback(admin,randomUUID()),status(404));await assert.rejects(adjudicate(admin,randomUUID()),status(409));
 await assert.rejects(db.marketCommercialExternalRefundProof.update({where:{id:final.id},data:{amountMinor:1}}));
 await assert.rejects(db.marketCommercialFiscalReceipt.update({where:{id:final.refundReceiptId},data:{amountMinor:1}}));
 await assert.rejects(db.marketCommercialRefundIntent.update({where:{id:final.id},data:{amountMinor:1}}));
 await assert.rejects(db.marketCommercialRefundIntent.update({where:{id:final.id},data:{operatorId:other.sub}}));
 await db.marketCommercialRefundIntent.update({where:{id:final.id},data:{operatorId:null}});
 await assert.rejects(db.marketCommercialRefundIntent.update({where:{id:final.id},data:{operatorId:admin.sub}}));
 // A separate physical operator action is the only inventory increment.
 const dispositionKey=randomUUID(),stockBefore=await db.marketInventory.findFirstOrThrow({where:{skuId:sku.id}});
 await refunds.disposition(admin,order.id,returnIntake.id,lines[0].lineId,{requestKey:dispositionKey,action:'RESTOCK'});
 await refunds.disposition(admin,order.id,returnIntake.id,lines[0].lineId,{requestKey:dispositionKey,action:'RESTOCK'});
 const stockAfter=await db.marketInventory.findFirstOrThrow({where:{skuId:sku.id}});assert.equal(stockAfter.onHand,stockBefore.onHand+2);
 assert.equal(await db.marketStockMovement.count(),movements+1);assert.deepEqual(await readback(),one);assert.equal(calls.length,noNetwork);
 assert.equal(calls.filter(c=>c.method==='POST').length,posts);assert.equal(calls.filter(c=>c.path==='/v3/refunds'&&c.method==='POST').length,0);
 console.log('External refund: complete GET proof, durable atomic ledger/receipt, concurrent replay, immutability and separate disposition verified. No provider refund POST.');
}finally{globalThis.fetch=originalFetch;if(app)await app.close();await db.$disconnect();}
