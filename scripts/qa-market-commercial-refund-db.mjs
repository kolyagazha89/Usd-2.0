// Disposable PG18 only; real live adapter receives deterministic HTTP in process. No real merchant or network.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {LiveYooKassaMerchant} from '../backend/src/market/provider-live/yookassa-live.ts';
import {MarketCommercialOrderService} from '../backend/src/market/market-commercial-order.service.ts';
import {MarketCommercialFulfillmentService} from '../backend/src/market/market-commercial-fulfillment.service.ts';
import {buildCommercialPayment,sealCommercialPayment,fiscalPolicyDigest} from '../backend/src/market/market-commercial-payment-snapshot.ts';
import {MarketCommercialRefundService} from '../backend/src/market/market-commercial-refund.service.ts';
import {MarketCommercialOperatorService} from '../backend/src/market/market-commercial-operator.service.ts';
import {MarketCommercialOperatorController} from '../backend/src/market/market-commercial-operator.controller.ts';
import {MarketCommercialOperatorActionService} from '../backend/src/market/market-commercial-operator-actions.ts';
import {MarketCommercialRecoveryWorker} from '../backend/src/market/market-commercial-recovery-worker.ts';
import {JwtAuthGuard} from '../backend/src/auth/jwt-auth.guard.ts';
import {RolesGuard} from '../backend/src/auth/roles.guard.ts';
import {MarketCatalogService} from '../backend/src/market/market-catalog.service.ts';
import {MarketReceivingService} from '../backend/src/market/market-receiving.service.ts';
import {MarketMarkingService} from '../backend/src/market/market-marking.service.ts';
const url=new URL(process.env.USD_MARKET_REFUND_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.hostname,'127.0.0.1');assert.equal(url.protocol,'postgresql:');assert.ok(['5432','54967'].includes(url.port));assert.equal(url.pathname,'/usd_market_refund_test');assert.equal(url.search,'');
Object.assign(process.env,{NODE_ENV:'production',USD_MARKET_COMMERCIAL_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',
 USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION:'approved-v1',USD_VENUE_LAN_MODE:'false',USD_SYNTHETIC_CANDIDATE:'false',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'false',
 USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED:'false',USD_MARKET_SYNTHETIC_OFFLINE_ENABLED:'false',USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'false',
 USD_MARKET_PAYMENT_SNAPSHOT_KEY:Buffer.alloc(32,9).toString('base64url'),
 USD_CDEK_ORDER_PREVIEW:'false',USD_MARKET_COMMERCIAL_RECOVERY_ENABLED:'true',
 USD_YK_LIVE_SHOP_ID:'1001000',USD_YK_LIVE_SECRET:'live_refund_fixture_only',USD_YK_LIVE_FISCAL_PROVIDER:'yoo_receipt',
 USD_YK_LIVE_TAX_SYSTEM_CODE:'1',USD_YK_LIVE_POLICY_VERSION:'approved-v1'});
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const orders=new MarketCommercialOrderService(db,undefined,{load:async(tx,ids,feeMinor)=>({merchant:merchantPolicy,classifications:ids.map(skuId=>({skuId,vatCode:1,marking:'NOT_REQUIRED',fiscalApprovalId:'fixture-fiscal-'+skuId,markingApprovalId:'fixture-mark-'+skuId})),...(feeMinor>0?{deliveryVatCode:2}:{})})}),operator=new MarketCommercialOperatorService(db),fulfill=new MarketCommercialFulfillmentService(db),svc=new MarketCommercialRefundService(db),catalog=new MarketCatalogService(db),receiving=new MarketReceivingService(db),marks=new MarketMarkingService(db);
const user=(sub,role='PARTICIPANT')=>({sub,role}),admin=user('refund-admin','ADMIN'),otherAdmin=user('refund-second-admin','ADMIN'),buyer=user('refund-buyer');
const policy={catalogTitle:'USD',catalogIntro:'',storefrontPaused:false,reserveMinutes:5,paymentProvider:'YOOKASSA'};
const merchantPolicy={shopId:'1001000',fiscalProvider:'yoo_receipt',taxSystemCode:1,policyVersion:'approved-v1',returnOrigin:'https://app.usd-russia.ru'};
const status=n=>e=>e.getStatus?.()===n;
const amount=48000;
let fiscalDoc=100n;
function provider(){
 const paymentId=randomUUID(),prepayId='rt-'+randomUUID(),settlementId='rt-'+randomUUID(),refunds=[],refundReceipts=[],calls=[];
 let payment,prepay,settlement,behavior='REGISTERED',obstructed=false,afterRefundPost=null;
 const respond=data=>new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
 const money=n=>({value:(n/100).toFixed(2),currency:'RUB'}),minor=a=>Math.round(Number(a.value)*100);
 const registered=(id,doc,extra)=>({id,status:'succeeded',registered_at:new Date().toISOString(),items:doc.items,fiscal_storage_number:'9288000100115786',fiscal_document_number:String(++fiscalDoc),fiscal_attribute:'302',tax_system_code:1,...extra});
 const register=(r,rr)=>{r.status='succeeded';rr.status='succeeded';r.receipt_registration='succeeded';rr.registered_at=new Date().toISOString();payment.refunded_amount=money(refunds.filter(r=>r.status==='succeeded').reduce((n,r)=>n+minor(r.amount),0));};
 const fetch=async (input,init)=>{
  const u=new URL(input),path=u.pathname,method=init.method;
  calls.push({path,method,...(init.body?{body:JSON.parse(init.body)}:{})});
  assert.equal(u.origin,'https://api.yookassa.ru');
  if(path==='/v3/me')return respond({account_id:merchantPolicy.shopId,status:'enabled',test:false,fiscalization:{enabled:true,provider:'yoo_receipt'}});
  if(path==='/v3/payments'&&method==='POST'){
   const body=JSON.parse(init.body),now=new Date().toISOString();
   payment={id:paymentId,test:false,paid:true,status:'succeeded',amount:body.amount,recipient:{account_id:merchantPolicy.shopId},metadata:body.metadata,created_at:now,captured_at:now,refunded_amount:money(0),refundable:true};
   prepay=registered(prepayId,body.receipt,{type:'payment',payment_id:paymentId,settlements:[{type:'cashless',amount:body.amount}]});
   return respond(payment);
  }
  if(path==='/v3/payments/'+paymentId&&method==='GET')return obstructed?new Response('unavailable',{status:503}):respond(payment);
  if(path==='/v3/refunds'&&method==='GET'&&u.searchParams.get('payment_id')===paymentId)return respond({type:'list',items:refunds});
  if(path==='/v3/refunds'&&method==='POST'){
   const body=JSON.parse(init.body);assert.equal(body.payment_id,paymentId);
   const full=minor(body.amount)===minor(payment.amount);
   if(full){assert.equal(body.receipt,undefined);assert.equal(settlement,undefined);}
   else{assert.ok(body.receipt.items.every(i=>i.payment_mode==='full_payment'));}
   const r={id:randomUUID(),payment_id:paymentId,amount:body.amount,metadata:body.metadata,created_at:new Date().toISOString(),status:'pending',receipt_registration:'pending'};
   const rr=registered('rt-'+randomUUID(),full?prepay:body.receipt,{type:'refund',refund_id:r.id,payment_id:paymentId,status:'pending',settlements:[{type:'cashless',amount:body.amount}]});
   refunds.push(r);refundReceipts.push(rr);
   if(behavior!=='PENDING')register(r,rr);
   if(afterRefundPost)await afterRefundPost();
   if(behavior==='LOST')throw Error('response lost after accepted refund');
   return respond(r);
  }
  const knownRefund=refunds.find(r=>path==='/v3/refunds/'+r.id);if(knownRefund)return respond(knownRefund);
  if(path==='/v3/receipts'&&method==='GET'&&u.searchParams.get('payment_id')===paymentId)return respond({type:'list',items:[prepay,...(settlement?[settlement]:[]),...refundReceipts]});
  if(path==='/v3/receipts'&&method==='GET'&&u.searchParams.has('refund_id'))return respond({type:'list',items:refundReceipts.filter(r=>r.refund_id===u.searchParams.get('refund_id'))});
  if(path==='/v3/receipts/'+prepayId)return respond(prepay);
  if(path==='/v3/receipts/'+settlementId)return respond(settlement);
  const knownReceipt=refundReceipts.find(r=>path==='/v3/receipts/'+r.id);if(knownReceipt)return respond(knownReceipt);
  if(path==='/v3/receipts'&&method==='POST'){
   const body=JSON.parse(init.body);assert.equal(body.payment_id,paymentId);assert.equal(body.type,'payment');
   settlement=registered(settlementId,body,{type:'payment',payment_id:paymentId,settlements:body.settlements});
   return respond(settlement);
  }
  throw Error('unexpected fixture route '+path);
 };
 const merchant=new LiveYooKassaMerchant({...merchantPolicy,secret:'live_refund_fixture_only'},fetch);
 function seedLate(snapshot,capturedAt){
  const createdAt=new Date(snapshot.preparedAtMs+100),doc={items:snapshot.lines.map(l=>({description:l.description,quantity:l.quantity.toFixed(3),amount:money(l.unitMinor),vat_code:l.vatCode,payment_subject:l.paymentSubject,payment_mode:'full_prepayment'}))};
  payment={id:paymentId,test:false,paid:true,status:'succeeded',amount:money(snapshot.totalMinor),recipient:{account_id:merchantPolicy.shopId},metadata:{market_order_id:snapshot.orderId,market_attempt_id:snapshot.operationId,market_quote_digest:snapshot.digest},created_at:createdAt.toISOString(),captured_at:capturedAt.toISOString(),refunded_amount:money(0),refundable:true};
  prepay=registered(prepayId,doc,{type:'payment',payment_id:paymentId,registered_at:capturedAt.toISOString(),settlements:[{type:'cashless',amount:payment.amount}]});
  return paymentId;
 }
 return {merchant,calls,refunds,refundReceipts,behavior:v=>behavior=v,obstruct:v=>obstructed=v,register:i=>register(refunds[i],refundReceipts[i]),seedLate,
  afterRefundPost:fn=>afterRefundPost=fn,postCount:()=>calls.filter(c=>c.method==='POST'&&c.path==='/v3/refunds').length};
}
try{
 assert.equal(await db.marketSku.count(),0);assert.equal(await db.marketCommercialOrder.count(),0);
 await db.user.createMany({data:[admin,otherAdmin,buyer].map(u=>({id:u.sub,role:u.role,email:u.sub+'@example.invalid',passwordHash:'never-used',isActive:true,emailVerifiedAt:new Date()}))});
 const warehouse=await catalog.addWarehouse(admin,{name:'Основной склад',pickupNote:'',isActive:true});
 const core={branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{marketPilot:true}},contacts:{},social:{},seo:{},legal:{},footer:{},registration:{},market:policy};
 await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',...core},update:{navigation:core.navigation,market:core.market}});
 const pickup={warehouseId:warehouse.id,stageId:null},product=await catalog.addProduct(admin,{title:'Крепление USD',description:'Изолированный образец',category:'ACCESSORIES',isActive:true});
 const skus=await Promise.all(['A','B'].map(c=>catalog.addSku(admin,product.id,{code:'REFUND-'+c,variant:c,priceMinor:amount,isActive:true})));
 for(const s of skus)await marks.approve(admin,{skuId:s.id,decision:'NOT_REQUIRED',okpd2:'25.99.29',evidenceRef:'qa-classification-only',requestKey:randomUUID()});
 const supplier=await receiving.supplier(admin,{name:'Поставщик образцов',isActive:true},undefined,'stock');
 await receiving.receiveDocument(admin,{supplierId:supplier.id,warehouseId:warehouse.id,batchCode:'REFUND-1',receivedOn:'2026-01-01',requestKey:randomUUID(),lines:skus.map(s=>({skuId:s.id,quantity:50,unitCostMinor:6000}))},'stock');
 const stocks=()=>db.marketInventory.findMany({where:{warehouseId:warehouse.id},orderBy:{skuId:'asc'},select:{id:true,skuId:true,onHand:true,reserved:true}});
 const sum=(rows,k)=>rows.reduce((n,r)=>n+r[k],0);
 async function paid(q=2){
  const fake=provider(),order=await orders.reserve(buyer,{requestKey:randomUUID(),warehouseId:warehouse.id,receivingMethod:'PICKUP',items:skus.map(s=>({skuId:s.id,quantity:q,expectedPriceMinor:amount})),quotedTotalMinor:amount*q*skus.length});
  const prepared=await orders.preparePayment(buyer,order.id,{requestKey:randomUUID()});
  const attempt=await orders.dispatchPayment(buyer,order.id,prepared.intent.id,fake.merchant);assert.equal(attempt.order.state,'FUNDS_CONFIRMED');return {order,fake,lines:order.lines.map(l=>({lineId:l.id,quantity:l.quantity}))};
 }
 async function issued(){
  const x=await paid();assert.equal((await fulfill.refreshPrepayment(x.order.id,x.fake.merchant)).state,'REGISTERED');await fulfill.assemble(admin,x.order.id,pickup,x.lines);
  await db.$executeRaw`UPDATE "MarketCommercialPickupProof" SET "createdAt"=clock_timestamp()-INTERVAL '2 minutes',"expiresAt"=clock_timestamp()-INTERVAL '1 minute' WHERE "ownerId"=${buyer.sub}`;
  const proof=await fulfill.mintPickupProof(buyer,pickup),h=await fulfill.handover(admin,x.order.id,pickup,{requestKey:randomUUID(),proof:proof.proof,lines:x.lines,physicalHandoverConfirmed:true},x.fake.merchant);
  assert.equal((await fulfill.dispatchSettlement(admin,x.order.id,h.handoverId,x.fake.merchant)).fiscalState,'REGISTERED');return x;
 }
 const cancel=()=>({requestKey:randomUUID(),reason:'CUSTOMER_CANCEL'});
 const intake=lines=>({requestKey:randomUUID(),reason:'CUSTOMER_RETURN',physicalReceived:true,lines});
 const refundState=async id=>(await db.marketCommercialRefundIntent.findUniqueOrThrow({where:{id}})).state;
 const inspect=async (order,expected,incident)=>{
  const row=await operator.detail(admin,order.id);assert.equal(row.order.code,expected.order);assert.equal(row.payment.code,'VERIFIED_PAID');assert.equal(row.stock.code,expected.stock);assert.equal(row.refund.code,expected.refund);assert.equal(row.refund.confirmedMinor,expected.minor);
  if(expected.quarantine!==undefined)assert.equal(row.refund.physical.quarantinedUnits,expected.quarantine);
  if(expected.restock!==undefined)assert.equal(row.refund.physical.restockedUnits,expected.restock);
  if(expected.scrap!==undefined)assert.equal(row.refund.physical.scrappedUnits,expected.scrap);
  assert.equal((await operator.list(admin,{queue:'RECONCILIATION',orderRef:order.id})).total,incident?1:0);return row;
 };
 const x=await paid(),before=await stocks(),request=cancel();
 await assert.rejects(svc.prepareCancellation(buyer,x.order.id,request),status(403));
 const cancellation=await svc.prepareCancellation(admin,x.order.id,request);
 await inspect(x.order,{order:'FUNDS_CONFIRMED',stock:'RESERVED',refund:'IN_PROGRESS',minor:0},true);
 assert.equal((await svc.prepareCancellation(admin,x.order.id,request)).id,cancellation.id);
 await assert.rejects(svc.prepareCancellation(otherAdmin,x.order.id,request),status(409));
 assert.deepEqual(await stocks(),before);
 const results=await Promise.all([svc.dispatch(admin,x.order.id,cancellation.id,x.fake.merchant),svc.dispatch(admin,x.order.id,cancellation.id,x.fake.merchant)]);
 assert.ok(results.some(r=>r.state==='REGISTERED'));assert.equal(await refundState(cancellation.id),'REGISTERED');assert.equal(x.fake.postCount(),1);
 assert.equal(sum(await stocks(),'reserved'),sum(before,'reserved')-4);assert.equal(sum(await stocks(),'onHand'),sum(before,'onHand'));
 const closed=await db.marketCommercialOrder.findUniqueOrThrow({where:{id:x.order.id}});assert.equal(closed.state,'REFUNDED');assert.ok(closed.paidAt&&closed.closedAt);
 assert.equal(await db.marketCommercialStockLink.count({where:{line:{orderId:x.order.id},kind:'RELEASE'}}),2);
 const fullView=await inspect(x.order,{order:'REFUNDED',stock:'RELEASED',refund:'FULL_REGISTERED',minor:x.order.totalMinor},false);
 assert.equal(fullView.fiscal.prepayment.code,'REGISTERED');assert.equal(fullView.fulfillment.code,'CLOSED');const redacted=JSON.stringify(fullView);
 for(const privateValue of [cancellation.id,x.fake.refunds[0].id,x.fake.refundReceipts[0].id,request.requestKey,...x.lines.map(l=>l.lineId)])assert.ok(!redacted.includes(privateValue),'refund private reference leaked');
 assert.equal((await svc.reconcile(admin,x.order.id,cancellation.id,x.fake.merchant)).state,'REGISTERED');assert.equal(x.fake.postCount(),1);

 // Provider lost response; keep full reserve until GET-only recovery. Corrupt fiscal receipt blocks release.
 const y=await paid(),ystock=await stocks(),cy=await svc.prepareCancellation(admin,y.order.id,cancel());y.fake.behavior('LOST');
 assert.equal((await svc.dispatch(admin,y.order.id,cy.id,y.fake.merchant)).state,'AWAITING');assert.deepEqual(await stocks(),ystock);
 await inspect(y.order,{order:'FUNDS_CONFIRMED',stock:'RESERVED',refund:'REVIEW',minor:0},true);
 const correctY=y.fake.refundReceipts[0].fiscal_document_number;y.fake.refundReceipts[0].fiscal_document_number=y.fake.refundReceipts[0].fiscal_document_number+'x';
 assert.equal((await svc.reconcile(admin,y.order.id,cy.id,y.fake.merchant)).state,'REVIEW');assert.deepEqual(await stocks(),ystock);assert.equal(y.fake.postCount(),1);
 y.fake.refundReceipts[0].fiscal_document_number=x.fake.refundReceipts[0].fiscal_document_number;
 assert.equal((await svc.reconcile(admin,y.order.id,cy.id,y.fake.merchant)).state,'REVIEW');assert.deepEqual(await stocks(),ystock);assert.equal(y.fake.postCount(),1);
 y.fake.refundReceipts[0].fiscal_document_number=correctY;
 assert.equal((await svc.reconcile(admin,y.order.id,cy.id,y.fake.merchant)).state,'REGISTERED');assert.equal(y.fake.postCount(),1);assert.equal(sum(await stocks(),'reserved'),sum(ystock,'reserved')-4);

 // Pending external result retains reserve; a second dispatch is read-only/no-op.
 const z=await paid(),zstock=await stocks(),cz=await svc.prepareCancellation(admin,z.order.id,cancel());z.fake.behavior('PENDING');
 assert.equal((await svc.dispatch(admin,z.order.id,cz.id,z.fake.merchant)).state,'AWAITING');
 assert.equal((await svc.dispatch(admin,z.order.id,cz.id,z.fake.merchant)).state,'AWAITING');assert.deepEqual(await stocks(),zstock);assert.equal(z.fake.postCount(),1);
 z.fake.register(0);
 // A fresh worker reconstructs a durable recovery claim without a live operator or POST.
 // First run honors the live claim window. Advance only the test worker's scheduler clock
 // to exercise the exact real SQL after the window without rewriting fiscal evidence.
 const schedulerDb={
  $transaction:fn=>db.$transaction(tx=>fn({
   $queryRaw:(query,...params)=>Array.isArray(query)&&query.join('').includes('clock_timestamp() AS "now"')
     ?tx.$queryRaw`SELECT clock_timestamp()+INTERVAL '2 minutes' AS "now"`:tx.$queryRaw(query,...params)
  })),
  $queryRaw:(...args)=>db.$queryRaw(...args),
 };
 const recoveryEnv={...process.env,USD_YK_LIVE_ENABLED:'false',USD_MARKET_COMMERCIAL_ENABLED:'false'};
 const workerBeforeWindow=new MarketCommercialRecoveryWorker(db,orders,fulfill,svc,{env:recoveryEnv,merchantFactory:()=>z.fake.merchant});
 assert.equal((await workerBeforeWindow.runOnce()).attempted,0);
 await db.user.update({where:{id:admin.sub},data:{isActive:false}});
 try{
  const freshWorker=new MarketCommercialRecoveryWorker(schedulerDb,orders,fulfill,svc,{env:recoveryEnv,merchantFactory:()=>z.fake.merchant});
  const recovered=await freshWorker.runOnce();
  assert.equal(recovered.attempted,1);assert.equal(recovered.failed,0);
  assert.equal(await refundState(cz.id),'REGISTERED');assert.equal(z.fake.postCount(),1);
 }finally{await db.user.update({where:{id:admin.sub},data:{isActive:true}});}

 // Seed only a historical claimed attempt on isolated DB (network-free) and let the actual core
 // classify late capture via authenticated GET. Refund must preserve actual capturedAt and release exact retained reserve.
 const lateFake=provider(),lateOrder=await orders.reserve(buyer,{requestKey:randomUUID(),warehouseId:warehouse.id,receivingMethod:'PICKUP',items:skus.map(s=>({skuId:s.id,quantity:1,expectedPriceMinor:amount})),quotedTotalMinor:amount*skus.length});
 const past=Date.now()-120_000,claimedAt=new Date(past),expiry=new Date(past+60_000),capturedAt=new Date(Date.now()-1000),lateOperation=randomUUID();
 const historicalOrder=await db.marketCommercialOrder.update({where:{id:lateOrder.id},data:{createdAt:new Date(past-1000),expiresAt:expiry},include:{lines:{include:{inventory:true}}}});
 const lateSnapshot=buildCommercialPayment(historicalOrder,lateOperation,past,buyer.sub+'@example.invalid',{requestKey:randomUUID(),merchant:merchantPolicy,classifications:skus.map(s=>({skuId:s.id,vatCode:1,marking:'NOT_REQUIRED'}))});
 const lateId=lateFake.seedLate(lateSnapshot,capturedAt);
 await db.marketCommercialPaymentIntent.create({data:{id:lateOperation,orderId:lateOrder.id,requestKey:randomUUID(),shopId:merchantPolicy.shopId,fiscalPolicyHash:fiscalPolicyDigest(lateSnapshot),snapshotDigest:lateSnapshot.digest,snapshotCipher:sealCommercialPayment(lateSnapshot),amountMinor:lateSnapshot.totalMinor,currency:'RUB',dispatchState:'CLAIMED',dispatchClaimId:randomUUID(),claimedAt,providerId:lateId,observedAt:claimedAt}});
 const lateRead=await orders.reconcilePayment(lateOrder.id,lateOperation,lateFake.merchant);assert.equal(lateRead.order.state,'HELD');assert.equal(lateRead.order.paymentIntent.reviewReason,'LATE_SUCCESS');
 const lateBefore=await stocks();await assert.rejects(svc.prepareCancellation(admin,lateOrder.id,cancel()),status(409));
 const lc=await svc.prepareCancellation(admin,lateOrder.id,{requestKey:randomUUID(),reason:'LATE_PAYMENT'});
 assert.equal((await svc.dispatch(admin,lateOrder.id,lc.id,lateFake.merchant)).state,'REGISTERED');assert.equal(lateFake.postCount(),1);
 const lateClosed=await db.marketCommercialOrder.findUniqueOrThrow({where:{id:lateOrder.id}});assert.equal(lateClosed.state,'REFUNDED');assert.equal(lateClosed.paidAt.toISOString(),capturedAt.toISOString());assert.equal(sum(await stocks(),'reserved'),sum(lateBefore,'reserved')-2);
 // Money succeeded but a local stock conflict rolls back the entire projection, including the new fiscal row.
 const fail=await paid(),beforeFail=await stocks(),cf=await svc.prepareCancellation(admin,fail.order.id,cancel());
 const last=beforeFail[beforeFail.length-1];
 fail.fake.afterRefundPost(()=>db.marketInventory.update({where:{id:last.id},data:{reserved:0}}));
 await assert.rejects(svc.dispatch(admin,fail.order.id,cf.id,fail.fake.merchant),status(409));
 assert.equal(await refundState(cf.id),'CLAIMED');assert.equal(fail.fake.postCount(),1);
 assert.equal((await stocks())[0].reserved,beforeFail[0].reserved);
 assert.equal(await db.marketCommercialFiscalReceipt.count({where:{orderId:fail.order.id,kind:'REFUND'}}),0);
 await db.marketInventory.update({where:{id:last.id},data:{reserved:last.reserved}});
 assert.equal((await svc.dispatch(admin,fail.order.id,cf.id,fail.fake.merchant)).state,'CLAIMED');assert.equal(fail.fake.postCount(),1);
 assert.equal((await svc.reconcile(admin,fail.order.id,cf.id,fail.fake.merchant)).state,'CLAIMED');assert.equal(fail.fake.postCount(),1);
 // Confirm that projection rollback does not erase the provider outcome; GET recovery after durable deadline is a separate worker scenario.
 assert.equal(fail.fake.refunds[0].status,'succeeded');
 // Post-issue physical quarantine; monetary proof and disposition are separate.
 const a=await issued(),astock=await stocks();
 await assert.rejects(svc.prepareCancellation(admin,a.order.id,cancel()),status(409));
 const one=intake([{lineId:a.lines[0].lineId,quantity:1}]),ra=await svc.intake(admin,a.order.id,one);
 assert.equal((await svc.intake(admin,a.order.id,one)).id,ra.id);assert.deepEqual(await stocks(),astock);
 assert.equal(await db.marketStockMovement.count({where:{operationKey:ra.id,kind:'QUARANTINE'}}),1);
 await inspect(a.order,{order:'FUNDS_CONFIRMED',stock:'ISSUED',refund:'IN_PROGRESS',minor:0,quarantine:1},true);
 await assert.rejects(svc.intake(admin,a.order.id,intake([{lineId:a.lines[0].lineId,quantity:2}])),status(409));
 const decision={requestKey:randomUUID(),action:'RESTOCK'};
 await assert.rejects(svc.disposition(admin,a.order.id,ra.id,a.lines[0].lineId,decision),status(409));
 process.env.USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION='unapproved';
 await assert.rejects(svc.dispatch(admin,a.order.id,ra.id,a.fake.merchant),status(409));assert.equal(a.fake.postCount(),0);
 process.env.USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION=merchantPolicy.policyVersion;
 assert.equal((await svc.dispatch(admin,a.order.id,ra.id,a.fake.merchant)).state,'REGISTERED');assert.equal(a.fake.postCount(),1);assert.deepEqual(await stocks(),astock);
 const partialView=await inspect(a.order,{order:'FUNDS_CONFIRMED',stock:'ISSUED',refund:'PARTIAL_REGISTERED',minor:amount,quarantine:1},true);assert.ok(partialView.refund.requiresDisposition);assert.ok(partialView.reconciliation.some(r=>r.code==='RETURN_DISPOSITION'));
 await assert.rejects(db.$executeRaw`UPDATE "MarketCommercialRefundIntent" SET "registeredProof"=NULL WHERE id=${ra.id}`);
 await db.marketProduct.update({where:{id:product.id},data:{title:'Классификация изменилась'}});
 await assert.rejects(svc.disposition(admin,a.order.id,ra.id,a.lines[0].lineId,decision),status(409));assert.deepEqual(await stocks(),astock);
 await db.marketProduct.update({where:{id:product.id},data:{title:"Крепление USD"}});
 const restocked=await svc.disposition(admin,a.order.id,ra.id,a.lines[0].lineId,decision);assert.equal(restocked.disposition,'RESTOCK');
 assert.deepEqual(await svc.disposition(admin,a.order.id,ra.id,a.lines[0].lineId,decision),restocked);
 await inspect(a.order,{order:'FUNDS_CONFIRMED',stock:'ISSUED',refund:'PARTIAL_REGISTERED',minor:amount,quarantine:0,restock:1},false);
 assert.equal(sum(await stocks(),'onHand'),sum(astock,'onHand')+1);
 // Exact second remainder, only once, verified full cumulative payment.
 const final=await svc.intake(admin,a.order.id,intake([{lineId:a.lines[0].lineId,quantity:1},a.lines[1]]));
 assert.equal((await svc.dispatch(admin,a.order.id,final.id,a.fake.merchant)).state,'REGISTERED');assert.equal(a.fake.postCount(),2);
 assert.equal((await db.marketCommercialOrder.findUniqueOrThrow({where:{id:a.order.id}})).state,'REFUNDED');
 await inspect(a.order,{order:'REFUNDED',stock:'ISSUED',refund:'FULL_REGISTERED',minor:a.order.totalMinor,quarantine:3,restock:1},true);
 await svc.disposition(admin,a.order.id,final.id,a.lines[0].lineId,{requestKey:randomUUID(),action:'SCRAP'});
 await inspect(a.order,{order:'REFUNDED',stock:'ISSUED',refund:'FULL_REGISTERED',minor:a.order.totalMinor,quarantine:2,scrap:1},true);
 await svc.disposition(admin,a.order.id,final.id,a.lines[1].lineId,{requestKey:randomUUID(),action:'SCRAP'});
 await inspect(a.order,{order:'REFUNDED',stock:'ISSUED',refund:'FULL_REGISTERED',minor:a.order.totalMinor,quarantine:0,restock:1,scrap:3},false);
 assert.equal(sum(await stocks(),'onHand'),sum(astock,'onHand')+1);

 // More physical items can arrive while a prior refund is pending, but their money request waits for the measured ledger.
 const w=await issued(),wstock=await stocks(),w1=await svc.intake(admin,w.order.id,intake([{lineId:w.lines[0].lineId,quantity:1}])),w2=await svc.intake(admin,w.order.id,intake([{lineId:w.lines[0].lineId,quantity:1},w.lines[1]]));
 assert.deepEqual(await stocks(),wstock);
 await assert.rejects(svc.dispatch(admin,w.order.id,w2.id,w.fake.merchant),status(409));assert.equal(w.fake.postCount(),0);
 w.fake.behavior('PENDING');assert.equal((await svc.dispatch(admin,w.order.id,w1.id,w.fake.merchant)).state,'AWAITING');
 await assert.rejects(svc.dispatch(admin,w.order.id,w2.id,w.fake.merchant),status(409));assert.equal(w.fake.postCount(),1);
 w.fake.register(0);assert.equal((await svc.reconcile(admin,w.order.id,w1.id,w.fake.merchant)).state,'REGISTERED');
 w.fake.behavior('REGISTERED');assert.equal((await svc.dispatch(admin,w.order.id,w2.id,w.fake.merchant)).state,'REGISTERED');assert.equal(w.fake.postCount(),2);
 // First full return after issue is recorded in quarantine, not an unsafe native auto receipt.
 const b=await issued(),bstock=await stocks(),rb=await svc.intake(admin,b.order.id,intake(b.lines));
 assert.equal(rb.state,'EXTERNAL_FISCAL_RECONCILIATION');
 const externalView=await inspect(b.order,{order:'FUNDS_CONFIRMED',stock:'ISSUED',refund:'REVIEW',minor:0,quarantine:4},true);assert.ok(externalView.refundItems[0].review.label.includes('фискальная сверка'));
 const bActions=new MarketCommercialOperatorActionService(db,orders,fulfill,svc,process.env,()=>b.fake.merchant);
 assert.equal((await bActions.actions(admin,b.order.id)).refunds[0].externalEvidence,false);
 process.env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF='fixture-external-reader-approved';
 try{
  const offers=(await bActions.actions(admin,b.order.id)).refunds[0];
  assert.equal(offers.externalEvidence,true);assert.equal(offers.dispatch,false);
  assert.deepEqual(offers.dispositionLineIds,[]);
  assert.equal((await bActions.actions(admin,a.order.id)).refunds.some(row=>row.externalEvidence),false);
 }finally{delete process.env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF;}
 assert.equal((await svc.dispatch(admin,b.order.id,rb.id,b.fake.merchant)).state,'EXTERNAL_FISCAL_RECONCILIATION');assert.equal(b.fake.postCount(),0);
 await assert.rejects(svc.disposition(admin,b.order.id,rb.id,b.lines[0].lineId,{requestKey:randomUUID(),action:'RESTOCK'}),status(409));assert.deepEqual(await stocks(),bstock);
 assert.ok((await svc.queue(admin)).some(r=>r.id===rb.id&&r.state==='EXTERNAL_FISCAL_RECONCILIATION'));await assert.rejects(svc.queue(buyer),status(403));
 // Actual Nest HTTP routes and real global JWT/RBAC guards against the isolated database.
 const http=await paid();
 const operations=new MarketCommercialOperatorActionService(db,orders,fulfill,svc,process.env,()=>http.fake.merchant);
 const {Test}=require('@nestjs/testing'),{JwtService}=require('@nestjs/jwt'),{Reflector}=require('@nestjs/core');
 const httpModule=await Test.createTestingModule({controllers:[MarketCommercialOperatorController],providers:[
  {provide:MarketCommercialOperatorService,useValue:operator},{provide:MarketCommercialOperatorActionService,useValue:operations}
 ]}).compile();
 const app=httpModule.createNestApplication({logger:false});
 const jwt=new JwtService({secret:'disposable-market-http-guard-fixture-32-bytes'}),reflector=new Reflector();
 app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));
 const authenticated=async actor=>{
  const fid=randomUUID();
  await db.refreshSession.create({data:{familyId:fid,userId:actor.sub,tokenHash:randomUUID(),expiresAt:new Date(Date.now()+60_000)}});
  return jwt.sign({sub:actor.sub,fid},{expiresIn:'2m',issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client'});
 };
 try{
  await app.listen(0,'127.0.0.1');
  const adminJwt=await authenticated(admin),otherJwt=await authenticated(otherAdmin),buyerJwt=await authenticated(buyer);
  const prefix=(await app.getUrl())+'/market/admin/commercial/orders',order='/'+http.order.id;
  const call=async(path,{token=adminJwt,body,status=200}={})=>{
   const resp=await fetch(prefix+path,{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
   const data=await resp.json();assert.equal(resp.status,status,JSON.stringify({status:resp.status,expected:status,path,data}));
   if(status===200)assert.equal(resp.headers.get('cache-control'),'private, no-store');return data;
  };
  await call('/access',{token:null,status:401});await call('/access',{token:buyerJwt,status:403});
  assert.deepEqual(await call('/access'),{available:true});
  await call(order+'/assemble',{token:buyerJwt,body:{...pickup,lines:http.lines},status:403});
  const before=await call(order+'/actions');
  assert.equal(before.prepaymentRefresh,true);assert.equal(before.assemble,false);assert.equal(before.handover,false);
  assert.deepEqual(before.orderLines.map(line=>line.lineId).sort(),http.lines.map(line=>line.lineId).sort());
  assert.equal((await call(order+'/prepayment/refresh',{body:{}})).state,'REGISTERED');
  assert.equal((await call(order+'/actions')).assemble,true);
  await call(order+'/assemble',{body:{...pickup,lines:http.lines,totalMinor:1},status:400});
  assert.equal((await call(order+'/actions')).assemble,true);
  assert.ok((await call(order+'/assemble',{body:{...pickup,lines:http.lines}})).assembledAt);
  await db.$executeRaw`UPDATE "MarketCommercialPickupProof" SET "createdAt"=clock_timestamp()-INTERVAL '2 minutes',"expiresAt"=clock_timestamp()-INTERVAL '1 minute' WHERE "ownerId"=${buyer.sub}`;
  const live=await fulfill.mintPickupProof(buyer,pickup);
  const preview=await call('/pickup/preview',{body:{...pickup,proof:live.proof}});
  assert.ok(preview.orders.some(row=>row.id===http.order.id));
  assert.ok(!JSON.stringify(preview).includes(live.proof));
  const handRequest=randomUUID();
  const hand=await call(order+'/handover',{body:{...pickup,proof:live.proof,requestKey:handRequest,lines:http.lines,physicalHandoverConfirmed:true}});
  assert.equal(hand.fiscalState,'PREPARED');
  assert.deepEqual(await call(order+'/requests/'+handRequest+'?action=HANDOVER'),{result:'RECORDED'});
  assert.deepEqual(await call(order+'/requests/'+handRequest+'?action=HANDOVER',{token:otherJwt}),{result:'NOT_OBSERVED'});
  assert.deepEqual(await call(order+'/requests/'+handRequest+'?action=RETURN_INTAKE'),{result:'NOT_OBSERVED'});
  assert.equal((await call(order+'/actions')).settlementDispatch,true);
  assert.equal((await call(order+'/settlement/'+hand.handoverId+'/dispatch',{body:{}})).fiscalState,'REGISTERED');
  assert.equal((await call(order+'/actions')).settlementDispatch,false);
  const intakeRequest=intake([{lineId:http.lines[0].lineId,quantity:1}]);
  assert.equal((await call(order+'/actions')).returnIntake,true);
  const returned=await call(order+'/refunds/intake',{body:intakeRequest});
  assert.deepEqual(await call(order+'/requests/'+intakeRequest.requestKey+'?action=RETURN_INTAKE'),{result:'RECORDED'});
  assert.equal((await call(order+'/refunds/'+returned.id+'/dispatch',{body:{}})).state,'REGISTERED');
  const returnFacts=(await call(order+'/actions')).refunds.find(row=>row.id===returned.id);
  assert.equal(returnFacts.dispatch,false);assert.equal(returnFacts.dispositionLines.length,1);
  assert.ok(returnFacts.dispositionLines[0].skuCode.startsWith('REFUND-'));
  assert.equal(returnFacts.dispositionLines[0].quantity,1);
  const line=http.lines[0].lineId,decision={requestKey:randomUUID(),action:'RESTOCK'};
  assert.equal((await call(order+'/refunds/'+returned.id+'/lines/'+line+'/disposition',{body:decision})).disposition,'RESTOCK');
  const query='?action=RESTOCK&refundId='+returned.id+'&lineId='+line;
  assert.deepEqual(await call(order+'/requests/'+decision.requestKey+query),{result:'RECORDED'});
  assert.deepEqual(await call(order+'/requests/'+decision.requestKey+query,{token:otherJwt}),{result:'NOT_OBSERVED'});
  assert.equal(http.fake.postCount(),1);
 }finally{await app.close();}
 console.log('Commercial operator HTTP: active ADMIN guards, exact scope and validation, issue/refund/disposition and actor-bound readback passed. Fresh worker recovered lost feedback by GET without active original operator.');
 console.log('Operator refund read: actual prepared, lost, registered, partial, cumulative, quarantine/restock/scrap, external fiscal review and redaction passed.');
 console.log('Commercial refunds: exact reserve release after money+fiscal evidence, lost/pending recovery, quarantine, disposition, cumulative refund, full-after-issue guard passed.');
}finally{await db.$disconnect();}
