// Disposable PG18 only. No HTTP, no provider account, no production order activation.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {LiveYooKassaMerchant,LEGACY_MARKET_RETURN_ORIGIN,prepareLivePayment} from '../backend/src/market/provider-live/yookassa-live.ts';
import {openCommercialPayment,openCommercialPaymentBound,sealCommercialPayment,fiscalPolicyDigest} from '../backend/src/market/market-commercial-payment-snapshot.ts';
import {createCommercialFiscalAdmissionPort} from '../backend/src/market/market-commercial-fiscal-admission.ts';
import {MarketMarkingService} from '../backend/src/market/market-marking.service.ts';
import {MarketSkuFiscalService} from '../backend/src/market/market-sku-fiscal.service.ts';
import {CommercialDeliveryDraftService} from '../backend/src/market/delivery/commercial-delivery-draft.ts';
import {deliveryEnv,deliveryHttp,pvz,courier} from './qa-market-commercial-delivery-fixture.mjs';
import {MarketCommercialBuyerService} from '../backend/src/market/market-commercial-buyer.service.ts';
import {MarketCommercialOrderService} from '../backend/src/market/market-commercial-order.service.ts';
import {MarketCatalogService} from '../backend/src/market/market-catalog.service.ts';
import {MarketReservationService} from '../backend/src/market/market-reservation.service.ts';
import {MarketReceivingService} from '../backend/src/market/market-receiving.service.ts';
const url=new URL(process.env.USD_MARKET_COMMERCIAL_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.hostname,'127.0.0.1');assert.equal(url.protocol,'postgresql:');
assert.ok(['5432','54942'].includes(url.port));assert.equal(url.pathname,'/usd_market_commercial_core_test');assert.equal(url.search,'');
Object.assign(process.env,{NODE_ENV:'production',USD_MARKET_COMMERCIAL_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',
 USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',
 USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_PILOT_ENABLED:'true',
 USD_VENUE_LAN_MODE:'false',USD_SYNTHETIC_CANDIDATE:'false',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'false',
 USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED:'false',USD_MARKET_SYNTHETIC_OFFLINE_ENABLED:'false',USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'false'});
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const fiscalPort=createCommercialFiscalAdmissionPort(),svc=new MarketCommercialOrderService(db,undefined,fiscalPort),cat=new MarketCatalogService(db),legacy=new MarketReservationService(db),receiving=new MarketReceivingService(db);
const admin={sub:'commercial-admin',role:'ADMIN'},a={sub:'commercial-a',role:'PARTICIPANT'},b={sub:'commercial-b',role:'PARTICIPANT'},inactive={sub:'commercial-inactive',role:'PARTICIPANT'},unverified={sub:'commercial-unverified',role:'PARTICIPANT'};
const status=n=>e=>e.getStatus?.()===n,key=()=>randomUUID(),amount=100000;
const policy={catalogTitle:'USD',catalogIntro:'',storefrontPaused:false,reserveMinutes:5,paymentProvider:'YOOKASSA'};
process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY=Buffer.alloc(32,7).toString('base64url');
const merchantPolicy={shopId:'1001000',fiscalProvider:'yoo_receipt',taxSystemCode:1,policyVersion:'approved-v1',returnOrigin:'https://usd-russia.ru'};
Object.assign(process.env,{USD_YK_LIVE_SHOP_ID:merchantPolicy.shopId,USD_YK_LIVE_SECRET:'live_fixtureonlyABC123',
 USD_YK_LIVE_FISCAL_PROVIDER:merchantPolicy.fiscalProvider,USD_YK_LIVE_TAX_SYSTEM_CODE:String(merchantPolicy.taxSystemCode),
 USD_YK_LIVE_POLICY_VERSION:merchantPolicy.policyVersion,USD_YK_LIVE_DELIVERY_VAT_CODE:'2'});
const marking=new MarketMarkingService(db),fiscal=new MarketSkuFiscalService(db);
const approveVat=(skuId,vatCode=1,policyVersion=merchantPolicy.policyVersion)=>fiscal.approve(admin,{skuId,vatCode,policyVersion,evidenceRef:'Disposable QA evidence',requestKey:key()},policyVersion);
const approveNonMarked=async skuId=>{
 await marking.approve(admin,{skuId,decision:'NOT_REQUIRED',tnVed:'9999999999',evidenceRef:'Synthetic fixture only; not a legal classification',requestKey:key()});
 return approveVat(skuId);
};
const admission=()=>({requestKey:key()});
function fakeMerchant({initial='pending',lost=false,neverSend=false,noProvider=false,providerId=key()}={}){
 let count=0,current=null,seenBody=null;
 const fetch=async (url,options)=>{
  const path=new URL(url).pathname;
  const json=data=>new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
  if(path==='/v3/me')return json({account_id:merchantPolicy.shopId,status:'enabled',test:false,fiscalization:{enabled:!neverSend,provider:'yoo_receipt'}});
  if(path==='/v3/payments'&&options.method==='POST'){
   count++;seenBody=JSON.parse(options.body);assert.ok(seenBody.metadata.market_quote_digest);
   assert.equal(seenBody.confirmation.return_url,'https://usd-russia.ru/market/orders/'+encodeURIComponent(seenBody.metadata.market_order_id));
   if(noProvider)throw Error('network before any known provider record');
   const now=new Date().toISOString();
   current={id:providerId,test:false,paid:false,status:'pending',amount:seenBody.amount,recipient:{account_id:merchantPolicy.shopId},
    metadata:seenBody.metadata,created_at:now,confirmation:{type:'redirect',confirmation_url:'https://yookassa.ru/confirm/fixture'}};
   if(initial==='succeeded')Object.assign(current,{status:'succeeded',paid:true,captured_at:now,refunded_amount:{value:'0.00',currency:'RUB'}});
   if(initial==='canceled')Object.assign(current,{status:'canceled',paid:false});
   if(lost)throw Error('response lost after provider created payment');
   return json(current);
  }
  if(path==='/v3/payments'&&options.method==='GET')return json({type:'list',items:current?[current]:[]});
  if(path==='/v3/payments/'+providerId&&options.method==='GET')return json(current);
  throw Error('unexpected network route');
 };
 const merchant=new LiveYooKassaMerchant({...merchantPolicy,secret:'live_fixtureonlyABC123'},fetch);
 return {merchant,count:()=>count,body:()=>seenBody,get:()=>current,set:(value)=>{current=value;}};
}
const fixtureRecipient={name:'Учебный Получатель',phone:'+79990112233'};
const put=(wh,sku,q=1)=>({requestKey:key(),warehouseId:wh,receivingMethod:'PICKUP',items:[{skuId:sku,quantity:q,expectedPriceMinor:amount,expectedColor:'Чёрный',expectedSize:'M'}],quotedTotalMinor:amount*q});

try{
 assert.equal(await db.marketSku.count(),0);assert.equal(await db.marketCommercialOrder.count(),0);
 const core={branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{marketPilot:true}},contacts:{},social:{},seo:{},legal:{},footer:{},registration:{},market:policy};
 await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',...core},update:{navigation:core.navigation,market:policy}});
 await db.user.createMany({data:[admin,a,b,inactive,unverified].map(u=>({id:u.sub,role:u.role,email:u.sub+'@example.invalid',passwordHash:'never-used',isActive:u!==inactive,emailVerifiedAt:u===unverified?null:new Date()}))});
 const from=await cat.addWarehouse(admin,{name:'Основной склад',pickupNote:'',isActive:true});
 const wrong=await cat.addWarehouse(admin,{name:'Без остатков',pickupNote:'',isActive:true});
 const product=await cat.addProduct(admin,{title:'Учебный аксессуар',description:'Синтетика',category:'CLOTHING',isActive:true});
 const data={code:'COMMERCE-M',variant:'Чёрный · M',color:'Чёрный',size:'M',priceMinor:amount,isActive:true};
 const sku=await cat.addSku(admin,product.id,data);
 const supplier=await receiving.supplier(admin,{name:'Учебный поставщик',isActive:true},undefined,'stock');
 await receiving.receiveDocument(admin,{supplierId:supplier.id,warehouseId:from.id,batchCode:'CORE-1',receivedOn:'2026-01-01',requestKey:key(),lines:[{skuId:sku.id,quantity:1,unitCostMinor:60000}]},'stock');
 const stock=()=>db.marketInventory.findUniqueOrThrow({where:{skuId_warehouseId:{skuId:sku.id,warehouseId:from.id}}});
 const expiry=async id=>{await db.$executeRaw`UPDATE "MarketCommercialOrder" SET "expiresAt"="createdAt"+INTERVAL '1 millisecond' WHERE id=${id}`;await new Promise(r=>setTimeout(r,5))};
 const base=put(from.id,sku.id);
 // No approved marking + fiscal revision means the quantity ledger cannot be touched.
 await assert.rejects(svc.reserve(a,base),status(409));
 assert.equal((await stock()).reserved,0);
 await approveNonMarked(sku.id);
 await assert.rejects(new MarketCommercialOrderService(db).reserve(a,base),status(503));
 process.env.USD_MARKET_COMMERCIAL_ENABLED='false';
 await assert.rejects(svc.reserve(a,base),status(503));process.env.USD_MARKET_COMMERCIAL_ENABLED='true';
 process.env.USD_SYNTHETIC_CANDIDATE='true';
 await assert.rejects(svc.reserve(a,base),status(404));process.env.USD_SYNTHETIC_CANDIDATE='false';
 const marked=await cat.addSku(admin,product.id,{...data,code:'COMMERCE-MARKED',color:'Маркированный',variant:'Маркированный · M'});
 await marking.approve(admin,{skuId:marked.id,decision:'REQUIRED',tnVed:'6109100000',gtin:'04601234567893',evidenceRef:'Synthetic fixture only',requestKey:key()});
 await approveVat(marked.id);
 await assert.rejects(svc.reserve(a,{...put(from.id,marked.id),items:[{...put(from.id,marked.id).items[0],expectedColor:'Маркированный'}]}),e=>e.getStatus?.()===409&&e.message.includes('поштучный'));

 await assert.rejects(svc.reserve(inactive,base),status(403));await assert.rejects(svc.reserve(unverified,base),status(403));
 await assert.rejects(svc.reserve({...a,role:'ADMIN'},base),status(403));
 await assert.rejects(svc.reserve(a,{...base,warehouseId:wrong.id}),status(409));
 await assert.rejects(svc.reserve(a,{...base,items:[{...base.items[0],expectedPriceMinor:1}]}),status(409));
 await assert.rejects(svc.reserve(a,{...base,items:[{...base.items[0],expectedSize:'XL'}]}),status(409));
 await assert.rejects(svc.reserve(a,{...base,receivingMethod:'COURIER'}),status(400));
 assert.equal((await stock()).reserved,0);
 const results=await Promise.allSettled([svc.reserve(a,base),svc.reserve(b,put(from.id,sku.id))]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);const winnerIndex=results.findIndex(r=>r.status==='fulfilled');
 const winner=winnerIndex===0?a:b,other=winnerIndex===0?b:a,order=results[winnerIndex].value;
 const buyerReads=new MarketCommercialBuyerService(db);
 process.env.USD_MARKET_COMMERCIAL_ENABLED='false';
 await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{marketPilot:false}}}});
 assert.equal((await buyerReads.recover(winner,order.requestKey.toUpperCase())).id,order.id);
 assert.equal((await buyerReads.list(winner)).items[0].id,order.id);
 await assert.rejects(buyerReads.recover(other,order.requestKey),status(404));
 await assert.rejects(buyerReads.recover(winner,key()),status(404));
 process.env.USD_MARKET_SYNTHETIC_OFFLINE_ENABLED='true';await assert.rejects(buyerReads.recover(winner,order.requestKey),status(404));process.env.USD_MARKET_SYNTHETIC_OFFLINE_ENABLED='false';
 await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{marketPilot:true}}}});
 process.env.USD_MARKET_COMMERCIAL_ENABLED='true';
 const replayInput={...base,requestKey:order.requestKey};
 assert.equal((await svc.reserve(winner,replayInput)).id,order.id);
 await assert.rejects(svc.reserve(winner,{...replayInput,quotedTotalMinor:2}),status(409));
 assert.equal((await stock()).reserved,1);
 assert.equal(await db.marketCommercialStockLink.count({where:{line:{orderId:order.id},kind:'RESERVE'}}),1);
 await assert.rejects(svc.cancel(other,order.id),status(404));
 await cat.editProduct(admin,product.id,{title:'Учебный аксессуар новый',description:'Синтетика',category:'CLOTHING',isActive:true});
 const edited=await Promise.allSettled([cat.editSku(admin,sku.id,{...data,size:'XL',variant:'Чёрный · XL'}),svc.reserve(winner,replayInput)]);
 assert.equal(edited[0].status,'rejected');assert.equal(edited[0].reason.getStatus(),409);assert.equal(edited[1].value.lines[0].size,'M');
 assert.equal(edited[1].value.lines[0].title,'Учебный аксессуар');
 // Catalog facts edit invalidates existing marking+VAT until documentation is renewed.
 await assert.rejects(svc.reserve(a,put(from.id,sku.id)),e=>e.getStatus?.()===409&&e.message.includes('фискальные'));
 await svc.cancel(winner,order.id);await svc.cancel(winner,order.id);
 await approveNonMarked(sku.id);
 assert.equal((await stock()).reserved,0);assert.equal(await db.marketCommercialStockLink.count({where:{line:{orderId:order.id},kind:'RELEASE'}}),1);
 console.log('PASS last-unit concurrency, owner+role, warehouse+per-line price+variant validation, snapshots, duplicate reserve/cancel, SKU immutability.');

 const retryInput=put(from.id,sku.id);
 const concurrentRetry=await Promise.all([svc.reserve(a,retryInput),svc.reserve(a,retryInput)]);
 assert.equal(concurrentRetry[0].id,concurrentRetry[1].id);assert.equal((await stock()).reserved,1);
 await svc.cancel(a,concurrentRetry[0].id);
 const timeout=await svc.reserve(a,put(from.id,sku.id));
 await expiry(timeout.id);
 assert.equal((await svc.expireDue()).released,1);
 assert.equal((await stock()).reserved,0);
 await assert.rejects(svc.preparePayment(a,timeout.id,admission()),status(409));
 const preparedOnly=await svc.reserve(a,put(from.id,sku.id));const pendingPrepare=await svc.preparePayment(a,preparedOnly.id,admission());
 assert.equal(pendingPrepare.intent.dispatchState,'PREPARED');
 await expiry(preparedOnly.id);assert.equal((await svc.expireDue()).released,1);
 assert.equal((await db.marketCommercialPaymentIntent.findUniqueOrThrow({where:{id:pendingPrepare.intent.id}})).state,'NOT_SENT');
 assert.equal((await stock()).reserved,0);
 const paymentOrder=await svc.reserve(a,put(from.id,sku.id));const start=admission();
 await assert.rejects(svc.preparePayment(b,paymentOrder.id,start),status(404));
 // No buyer can supply a merchant or tax/marking classification, even in an internal call.
 await assert.rejects(svc.preparePayment(a,paymentOrder.id,{...start,classifications:[{skuId:sku.id,vatCode:1,marking:'REQUIRED'}]}),status(400));
 await assert.rejects(svc.preparePayment(a,paymentOrder.id,{...start,merchant:merchantPolicy}),status(400));
 const attempts=await Promise.all([svc.preparePayment(a,paymentOrder.id,start),svc.preparePayment(a,paymentOrder.id,start)]);
 assert.deepEqual(attempts.map(x=>x.prepared).sort(),[false,true]);
 assert.equal(attempts[0].intent.id,attempts[1].intent.id);
 const intent=attempts[0].intent;await assert.rejects(svc.preparePayment(a,paymentOrder.id,admission()),status(409));
 assert.ok(!intent.snapshotCipher.includes(a.sub+'@example.invalid'));
 assert.ok(intent.snapshotCipher.startsWith('v2.'));
 assert.match(openCommercialPaymentBound(intent).approvalRevision,/^[a-f0-9]{64}$/);
 const frozen=openCommercialPayment(intent);
 assert.equal(frozen.digest,intent.snapshotDigest);assert.equal(frozen.customer.email,a.sub+'@example.invalid');
 assert.equal(frozen.lines[0].unitMinor,amount);
 assert.throws(()=>openCommercialPayment({...intent,snapshotDigest:'a'.repeat(64)}));
 const paidPort=fakeMerchant({initial:'succeeded'});
 const outcomes=await Promise.all([svc.dispatchPayment(a,paymentOrder.id,intent.id,paidPort.merchant),svc.dispatchPayment(a,paymentOrder.id,intent.id,paidPort.merchant)]);
 assert.equal(outcomes.filter(x=>x.dispatched).length,1);assert.equal(paidPort.count(),1);
 assert.equal(paidPort.body().metadata.market_quote_digest,intent.snapshotDigest);
 assert.equal((await db.marketCommercialOrder.findUniqueOrThrow({where:{id:paymentOrder.id}})).state,'FUNDS_CONFIRMED');
 const paidProof=paidPort.get();
 paidPort.set({...paidProof,metadata:{...paidProof.metadata,market_quote_digest:'b'.repeat(64)}});
 assert.equal((await svc.reconcilePayment(paymentOrder.id,intent.id,paidPort.merchant)).order.state,'FUNDS_CONFIRMED');
 paidPort.set({...paidProof,status:'pending',paid:false,captured_at:undefined,refunded_amount:undefined});
 assert.equal((await svc.reconcilePayment(paymentOrder.id,intent.id,paidPort.merchant)).order.state,'FUNDS_CONFIRMED');
 paidPort.set({...paidProof,status:'canceled',paid:false,captured_at:undefined,refunded_amount:undefined});
 const contradicted=(await svc.reconcilePayment(paymentOrder.id,intent.id,paidPort.merchant)).order;
 assert.ok(contradicted.paymentIntent.reviewAt);assert.equal(contradicted.paymentIntent.reviewReason,'CONTRADICTORY_TERMINAL_READ');
 await legacy.expireDue();assert.equal((await svc.expireDue()).released,0);assert.equal((await stock()).reserved,1);
 assert.equal((await svc.cancel(a,paymentOrder.id)).state,'FUNDS_CONFIRMED');
 console.log('PASS PREPARED expiry with audit, frozen encrypted server intent, one actual adapter POST; matching digest, stale/malformed/contradictory terminal proof cannot release paid hold.');

 await receiving.receiveDocument(admin,{supplierId:supplier.id,warehouseId:from.id,batchCode:'CORE-2',receivedOn:'2026-01-01',requestKey:key(),lines:[{skuId:sku.id,quantity:8,unitCostMinor:60000}]},'stock');
 // Exactly the approved fiscal revision is required at the irreversible claim boundary.
 const revisionOrder=await svc.reserve(a,put(from.id,sku.id)),revisionStart=admission();
 const revisionIntent=await svc.preparePayment(a,revisionOrder.id,revisionStart);
 const revisionPort=fakeMerchant();
 let releaseApproval,approvalReady;const lockedApproval=new Promise(r=>{approvalReady=r}),approvalContinue=new Promise(r=>{releaseApproval=r});
 const approvalWriter=db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id=${sku.id} FOR UPDATE`;
  approvalReady();await approvalContinue;
  const previous=await tx.marketSkuFiscalApproval.findFirstOrThrow({where:{skuId:sku.id},orderBy:{revision:'desc'}});
  await tx.marketSkuFiscalApproval.create({data:{...previous,id:key(),requestKey:key(),revision:previous.revision+1}});
 },{timeout:10000});
 let blockedDispatch;
 try{
  await lockedApproval;
  blockedDispatch=svc.dispatchPayment(a,revisionOrder.id,revisionIntent.intent.id,revisionPort.merchant).then(value=>({value}),error=>({error}));
  let blocked=false;
  for(let tries=0;tries<50;tries++){
   const [probe]=await db.$queryRaw`SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE pid<>pg_backend_pid()
    AND datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM "MarketSku"%' AND query LIKE '%FOR SHARE%') AS blocked`;
   if(probe.blocked){blocked=true;break;}await new Promise(r=>setTimeout(r,20));
  }
  assert.ok(blocked,'dispatch waits on documentary revision writer');
 }finally{releaseApproval();await approvalWriter;}
 assert.equal((await blockedDispatch).error?.getStatus(),409);
 assert.equal(revisionPort.count(),0);
 assert.equal((await db.marketCommercialPaymentIntent.findUniqueOrThrow({where:{id:revisionIntent.intent.id}})).dispatchState,'PREPARED');
 await assert.rejects(svc.preparePayment(a,revisionOrder.id,revisionStart),status(409));
 await svc.cancel(a,revisionOrder.id);
 // Current fiscal approval must match the merchant's exact version at reserve and prepare.
 const historicalPrepared=await svc.reserve(a,put(from.id,sku.id));
 const historicalIntent=await svc.preparePayment(a,historicalPrepared.id,admission()),historicSnapshot=openCommercialPayment(historicalIntent.intent);
 // Simulate an existing pre-upgrade v1 PREPARED snapshot in the disposable DB.
 await db.marketCommercialPaymentIntent.update({where:{id:historicalIntent.intent.id},data:{snapshotCipher:sealCommercialPayment(historicSnapshot),
  fiscalPolicyHash:fiscalPolicyDigest(historicSnapshot)}});
 const oldAttempt=fakeMerchant();await assert.rejects(svc.dispatchPayment(a,historicalPrepared.id,historicalIntent.intent.id,oldAttempt.merchant),status(409));
 assert.equal(oldAttempt.count(),0);await svc.cancel(a,historicalPrepared.id);
 // Even if a historical authenticated PREPARED v2 record exists, the
 // previous app return origin cannot acquire today's first-dispatch claim.
 const oldOriginOrder=await svc.reserve(a,put(from.id,sku.id)),oldOriginKey=admission();
 const oldOriginPrepared=await svc.preparePayment(a,oldOriginOrder.id,oldOriginKey),oldOriginBound=openCommercialPaymentBound(oldOriginPrepared.intent);
 const oldOriginSnapshot=prepareLivePayment({...oldOriginBound.intent,merchant:{...oldOriginBound.intent.merchant,returnOrigin:LEGACY_MARKET_RETURN_ORIGIN}});
 // Synthetic isolated fixture only: reproduce an authenticated historical snapshot, not a production rewrite.
 await db.marketCommercialPaymentIntent.update({where:{id:oldOriginPrepared.intent.id},data:{snapshotDigest:oldOriginSnapshot.digest,
  snapshotCipher:sealCommercialPayment(oldOriginSnapshot,oldOriginBound.approvalRevision),fiscalPolicyHash:fiscalPolicyDigest(oldOriginSnapshot,oldOriginBound.approvalRevision)}});
 const oldOriginPort=fakeMerchant();await assert.rejects(svc.preparePayment(a,oldOriginOrder.id,oldOriginKey),status(409));
 await assert.rejects(svc.dispatchPayment(a,oldOriginOrder.id,oldOriginPrepared.intent.id,oldOriginPort.merchant),status(409));
 const stillOld=await db.marketCommercialPaymentIntent.findUniqueOrThrow({where:{id:oldOriginPrepared.intent.id}});
 assert.equal(stillOld.dispatchState,'PREPARED');assert.equal(stillOld.snapshotDigest,oldOriginSnapshot.digest);assert.equal(oldOriginPort.count(),0);
 await svc.cancel(a,oldOriginOrder.id);
 const policyOrder=await svc.reserve(a,put(from.id,sku.id));
 process.env.USD_YK_LIVE_POLICY_VERSION='approved-v2';
 await assert.rejects(svc.reserve(a,put(from.id,sku.id)),status(409));
 await assert.rejects(svc.preparePayment(a,policyOrder.id,admission()),status(409));
 // Historic paid reconciliation is still tied to the original intent even in a changed regime.
 paidPort.set(paidProof);const historicPaid=await svc.reconcilePayment(paymentOrder.id,intent.id,paidPort.merchant);
 assert.equal(historicPaid.order.state,'FUNDS_CONFIRMED');

 process.env.USD_YK_LIVE_POLICY_VERSION=merchantPolicy.policyVersion;
 await svc.cancel(a,policyOrder.id);
 assert.equal((await stock()).reserved,1);
 console.log('PASS actual documentary approvals: unclassified/required blocked, no caller fiscal input, new-sale flags, exact revision race, changed policy and no POST when rejected.');
 const beforePost=await svc.reserve(a,put(from.id,sku.id));const noStart=await svc.preparePayment(a,beforePost.id,admission()),noPost=fakeMerchant({neverSend:true});
 const proven=await svc.dispatchPayment(a,beforePost.id,noStart.intent.id,noPost.merchant);
 assert.equal(noPost.count(),0);assert.equal(proven.order.paymentIntent.state,'NOT_SENT');assert.equal(proven.order.state,'CANCELLED');
 assert.equal(await db.auditLog.count({where:{entityId:noStart.intent.id,action:'MARKET_COMMERCIAL_PAYMENT_NOT_SENT'}}),1);
 const unknown=await svc.reserve(a,put(from.id,sku.id));
 await db.$executeRaw`UPDATE "MarketCommercialOrder" SET "expiresAt"=clock_timestamp()+INTERVAL '1 second' WHERE id=${unknown.id}`;
 const unknownStart=await svc.preparePayment(a,unknown.id,admission()),lost=fakeMerchant({lost:true});
 assert.equal((await svc.dispatchPayment(a,unknown.id,unknownStart.intent.id,lost.merchant)).order.paymentIntent.lastOutcome,'UNKNOWN');
 assert.equal(lost.count(),1);await new Promise(r=>setTimeout(r,1100));
 await assert.rejects(svc.cancel(a,unknown.id),status(409));assert.equal((await svc.expireDue()).released,0);
 assert.equal((await svc.unresolvedPayments()).items.some(row=>row.id===unknownStart.intent.id),true);
 await svc.dispatchPayment(a,unknown.id,unknownStart.intent.id,lost.merchant);assert.equal(lost.count(),1);
 lost.set({...lost.get(),status:'canceled',paid:false});
 const recovered=await svc.reconcilePayment(unknown.id,unknownStart.intent.id,lost.merchant);
 assert.equal(recovered.order.state,'CANCELLED');assert.equal((await stock()).reserved,1);
 const unseen=await svc.reserve(b,put(from.id,sku.id));
 await db.$executeRaw`UPDATE "MarketCommercialOrder" SET "expiresAt"=clock_timestamp()+INTERVAL '1 second' WHERE id=${unseen.id}`;
 const unseenStart=await svc.preparePayment(b,unseen.id,admission()),none=fakeMerchant({noProvider:true});
 await svc.dispatchPayment(b,unseen.id,unseenStart.intent.id,none.merchant);await new Promise(r=>setTimeout(r,1100));
 assert.equal((await svc.reconcilePayment(unseen.id,unseenStart.intent.id,none.merchant)).order.paymentIntent.lastReason,'NO_MATCH');
 assert.equal((await svc.expireDue()).released,0);assert.equal((await stock()).reserved,2);
 // A provider id globally reused for different bound metadata cannot release a second order.
 const unpaid=await svc.reserve(b,put(from.id,sku.id));const started=await svc.preparePayment(b,unpaid.id,admission());
 const canceledPort=fakeMerchant({initial:'canceled'});
 const canceled=await svc.dispatchPayment(b,unpaid.id,started.intent.id,canceledPort.merchant);
 assert.equal(canceled.order.state,'CANCELLED');assert.equal((await stock()).reserved,2);
 await svc.reconcilePayment(unpaid.id,started.intent.id,canceledPort.merchant);assert.equal((await stock()).reserved,2);
 const lateWire={...canceledPort.get(),status:'succeeded',paid:true,captured_at:new Date().toISOString(),refunded_amount:{value:'0.00',currency:'RUB'}};
 canceledPort.set(lateWire);
 const late=(await svc.reconcilePayment(unpaid.id,started.intent.id,canceledPort.merchant)).order;
 assert.equal(late.state,'CANCELLED');assert.ok(late.paymentIntent.reviewAt);assert.equal((await stock()).reserved,2);
 // True late capture from the provider's classified observation preserves stock but marks review.
 const lateOrder=await svc.reserve(a,put(from.id,sku.id));
 await db.$executeRaw`UPDATE "MarketCommercialOrder" SET "expiresAt"=clock_timestamp()+INTERVAL '1 second' WHERE id=${lateOrder.id}`;
 const lateStart=await svc.preparePayment(a,lateOrder.id,admission()),latePort=fakeMerchant();
 await svc.dispatchPayment(a,lateOrder.id,lateStart.intent.id,latePort.merchant);
 await new Promise(r=>setTimeout(r,1100));
 latePort.set({...latePort.get(),paid:true,status:'succeeded',captured_at:new Date().toISOString(),refunded_amount:{value:'0.00',currency:'RUB'}});
 const latePaid=(await svc.reconcilePayment(lateOrder.id,lateStart.intent.id,latePort.merchant)).order;
 assert.equal(latePaid.state,'HELD');assert.equal(latePaid.paymentIntent.state,'VERIFIED_PAID');assert.equal(latePaid.paymentIntent.reviewReason,'LATE_SUCCESS');
 assert.equal((await stock()).reserved,3);await legacy.expireDue();assert.equal((await svc.expireDue()).released,0);
 console.log('PASS adapter NOT_SENT before POST audited; UNKNOWN after lost response recovered by GET only; NO_MATCH keeps hold; duplicate cancel/late paid classified review preserve stock.');
 const concurrentOrder=await Promise.allSettled([
  svc.reserve(a,put(from.id,sku.id)),
  cat.editSku(admin,sku.id,{...data,size:'XL',variant:'Чёрный · XL'})
 ]);
 assert.equal(concurrentOrder[0].status,'fulfilled');assert.equal(concurrentOrder[0].value.lines[0].size,'M');
 assert.equal(concurrentOrder[1].status,'rejected');assert.equal(concurrentOrder[1].reason.getStatus(),409);
 await svc.cancel(a,concurrentOrder[0].value.id);
 const cancelRace=await svc.reserve(a,put(from.id,sku.id));const startRace=admission();
 const finishedRace=await Promise.allSettled([svc.preparePayment(a,cancelRace.id,startRace),svc.cancel(a,cancelRace.id)]);
 assert.equal(finishedRace[1].status,'fulfilled');
 assert.equal(finishedRace[1].value.state,'CANCELLED');
 if(finishedRace[0].status==='fulfilled')assert.equal((await db.marketCommercialPaymentIntent.findUniqueOrThrow({where:{id:finishedRace[0].value.intent.id}})).state,'NOT_SENT');
 else assert.equal(await db.marketCommercialPaymentIntent.count({where:{orderId:cancelRace.id}}),0);
 assert.equal((await stock()).reserved,3);
 // Payment must not be admitted if it waited on the stock lock beyond the actual deadline.
 const timed=await svc.reserve(a,put(from.id,sku.id));let releaseLock,lockReady;
 const lockEntered=new Promise(r=>{lockReady=r}),unlock=new Promise(r=>{releaseLock=r});
 const holding=db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM "MarketInventory" WHERE id=${timed.lines[0].inventoryId} FOR UPDATE`;
  lockReady();await unlock;
 },{timeout:10000});
 let blockedStart;
 try{
  await lockEntered;
  await db.$executeRaw`UPDATE "MarketCommercialOrder" SET "expiresAt"=clock_timestamp()+INTERVAL '1 second' WHERE id=${timed.id}`;
  blockedStart=svc.preparePayment(a,timed.id,admission()).then(value=>({value}),error=>({error}));
  let blocked=false;
  for(let tries=0;tries<40;tries++){
   const [probe]=await db.$queryRaw`SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE pid<>pg_backend_pid()
    AND datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM "MarketInventory"%' AND query LIKE '%FOR SHARE%') AS blocked`;
   if(probe.blocked){blocked=true;break;}
   await new Promise(r=>setTimeout(r,20));
  }
  assert.ok(blocked,'payment admission must wait for real stock validation');
  await new Promise(r=>setTimeout(r,1100));
 }finally{releaseLock();await holding;}
 assert.equal((await blockedStart).error?.getStatus(),409);
 assert.equal(await db.marketCommercialPaymentIntent.count({where:{orderId:timed.id}}),0);
 await svc.expireDue();assert.equal((await stock()).reserved,3);
 const season=await db.season.create({data:{name:'Коммерческий этап',year:2900}});
 const stage=await db.stage.create({data:{seasonId:season.id,stageNumber:1,name:'Соревнования',date:new Date('2099-12-01T00:00:00Z'),status:'PUBLISHED'}});
 await db.siteSettings.update({where:{id:'default'},data:{market:{...policy,eventPickup:{stageId:stage.id,warehouseId:from.id}}}});
 const event=await svc.reserve(a,{...put(from.id,sku.id,2),receivingMethod:'EVENT',stageId:stage.id});assert.equal(event.locationLabel,stage.name);
 await db.stage.update({where:{id:stage.id},data:{isDeleted:true}});
 await assert.rejects(svc.preparePayment(a,event.id,admission()),status(409));
 await svc.cancel(a,event.id);assert.equal((await stock()).reserved,3);
 // A legacy order may use the same inventory, but its expiry must release only its own quantity.
 delete process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED;
 // A real deployment must never admit a new legacy order after commercial history.
 await assert.rejects(legacy.reserve(b,{...put(from.id,sku.id,2),receivingMethod:'PICKUP'}),status(409));
 delete process.env.USD_MARKET_COMMERCIAL_ENABLED;delete process.env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED;delete process.env.USD_MARKET_COMMERCIAL_REFUND_ENABLED;
 await assert.rejects(legacy.reserve(b,{...put(from.id,sku.id,2),receivingMethod:'PICKUP'}),status(409));
 // Isolated fixture only: create a pre-existing legacy hold via the real old service in
 // a synthetic runtime, then restore exact live-mode flags before running expiry.
 process.env.NODE_ENV='test';
 const older=await legacy.reserve(b,{...put(from.id,sku.id,2),receivingMethod:'PICKUP'});
 process.env.NODE_ENV='production';process.env.USD_MARKET_COMMERCIAL_ENABLED='true';process.env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED='true';process.env.USD_MARKET_COMMERCIAL_REFUND_ENABLED='true';
 assert.equal(older.state,'HELD');assert.equal((await stock()).reserved,5);
 await db.marketOrder.update({where:{id:older.id},data:{expiresAt:new Date(Date.now()-1000)}});
 process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED='true';
 await legacy.expireDue();assert.equal((await stock()).reserved,3);
 assert.equal((await db.marketCommercialOrder.findUniqueOrThrow({where:{id:paymentOrder.id}})).state,'FUNDS_CONFIRMED');
 // Deliberate synthetic corruption shows failing old lines do not starve valid deadlines.
 const broken=await svc.reserve(a,put(from.id,sku.id)),healthy=await svc.reserve(b,put(from.id,sku.id));
 const missing=await db.marketCommercialStockLink.findUniqueOrThrow({where:{lineId_kind:{lineId:broken.lines[0].id,kind:'RESERVE'}}});
 await db.marketCommercialStockLink.delete({where:{lineId_kind:{lineId:broken.lines[0].id,kind:'RESERVE'}}});
 await expiry(broken.id);await expiry(healthy.id);
 assert.deepEqual((await svc.expireDue(1)).needsReview,[broken.id]);
 assert.equal((await svc.expireDue(1)).released,1);
 assert.equal((await stock()).reserved,4);
 await db.marketCommercialStockLink.create({data:missing});
 assert.equal((await svc.expireDue(1)).released,1);
 assert.equal((await stock()).reserved,3);
 const colliding=await svc.reserve(a,put(from.id,sku.id));const collisionStart=await svc.preparePayment(a,colliding.id,admission());
 const sameExternal=fakeMerchant({initial:'canceled',providerId:paidProof.id});
 await assert.rejects(svc.dispatchPayment(a,colliding.id,collisionStart.intent.id,sameExternal.merchant),status(409));
 assert.equal((await stock()).reserved,4);
 assert.equal((await db.marketCommercialOrder.findUniqueOrThrow({where:{id:colliding.id}})).state,'HELD');
 // Real persisted precheckout integration: quote from a draft, not from an already-held order.
 const carrierEnv=deliveryEnv(),carrier=deliveryHttp(),drafts=new CommercialDeliveryDraftService(db,carrierEnv,carrier.http);
 const courierCore=new MarketCommercialOrderService(db,drafts,fiscalPort);
 await db.marketWarehouseShippingOrigin.create({data:{warehouseId:from.id,carrier:'CDEK',dispatchMode:'DROP_OFF',cityCode:255,pointCode:'ORG1'}});
 await db.marketSkuShippingProfile.create({data:{skuId:sku.id,packageMode:'SEALED_UNIT',grossWeightGrams:700,lengthCm:21,widthCm:16,heightCm:4}});
 const draftInput=(variant=sku.id)=>({requestKey:key(),warehouseId:from.id,items:[{skuId:variant,quantity:1,expectedPriceMinor:amount,expectedColor:'Чёрный',expectedSize:'M'}],quotedGoodsMinor:amount});
 const selectQuote=async (buyer,variant=sku.id,destination=courier)=>{
  const d=await drafts.create(buyer,draftInput(variant)),q=await drafts.quote(buyer,d.draftId,destination);
  assert.equal(q.totalMinor,148935);assert.equal(q.proof,'ESTIMATE_ONLY');
  return {draftId:d.draftId,quoteId:q.quoteId,quotedTotalMinor:q.totalMinor};
 };
 const reserveQuote=selection=>({requestKey:key(),receivingMethod:'COURIER',...selection});
 const staleChoice=await selectQuote(a),staleRequest=reserveQuote(staleChoice);
 const initialCourierStock=(await stock()).reserved;
 await assert.rejects(courierCore.reserve(a,staleRequest),status(409)); // estimate alone lacks durable acceptance
 await assert.rejects(svc.reserve(a,staleRequest),status(503)); // no CDEK boundary wired
 await drafts.accept(a,{...staleChoice,recipient:fixtureRecipient});
 await db.marketSkuShippingProfile.update({where:{skuId:sku.id},data:{revision:{increment:1}}});
 await assert.rejects(courierCore.reserve(a,staleRequest),status(409)); // accepted packaging is stale
 assert.equal((await stock()).reserved,initialCourierStock);
 const choice=await selectQuote(a);await drafts.accept(a,{...choice,recipient:fixtureRecipient});
 const request=reserveQuote(choice);
 await assert.rejects(courierCore.reserve(b,request),status(404));
 await assert.rejects(courierCore.reserve(a,{...request,quotedTotalMinor:1}),status(409));
 assert.equal((await stock()).reserved,initialCourierStock);
 const carrierCalls=carrier.calls.length;
 const competing=[request,{...request,requestKey:key()}];
 const holds=await Promise.allSettled(competing.map(input=>courierCore.reserve(a,input)));
 assert.equal(holds.filter(r=>r.status==='fulfilled').length,1);
 const which=holds.findIndex(r=>r.status==='fulfilled'),courierOrder=holds[which].value;
 assert.equal((await courierCore.reserve(a,competing[which])).id,courierOrder.id);
 assert.equal(holds[1-which].reason.getStatus(),409);
 assert.equal(courierOrder.receivingMethod,'COURIER');assert.equal(courierOrder.deliveryQuoteId,choice.quoteId);
 assert.ok(courierOrder.expiresAt<=courierOrder.deliveryQuoteExpiresAt);
 assert.equal(courierOrder.goodsMinor,amount);assert.equal(courierOrder.feeMinor,48935);assert.equal(courierOrder.totalMinor,148935);
 assert.ok(!JSON.stringify(courierOrder).includes(courier.address));
 const consumed=await db.marketCommercialDeliveryDraft.findUniqueOrThrow({where:{id:choice.draftId}});
 assert.equal(consumed.orderId,courierOrder.id);assert.ok(!JSON.stringify(consumed).includes(courier.address));
 assert.equal(await db.marketCommercialStockLink.count({where:{line:{orderId:courierOrder.id},kind:'RESERVE'}}),1);
 assert.equal((await stock()).reserved,initialCourierStock+1);
 assert.equal(carrier.calls.length,carrierCalls,'reserve and binding must not call the carrier');
 delete process.env.USD_YK_LIVE_DELIVERY_VAT_CODE;
 await assert.rejects(courierCore.preparePayment(a,courierOrder.id,admission()),status(503));
 process.env.USD_YK_LIVE_DELIVERY_VAT_CODE='2';
 const paymentInput=admission(),deliveryPayment=await courierCore.preparePayment(a,courierOrder.id,paymentInput);
 process.env.USD_YK_LIVE_DELIVERY_VAT_CODE='3';
 const incorrectTaxPort=fakeMerchant();
 await assert.rejects(courierCore.dispatchPayment(a,courierOrder.id,deliveryPayment.intent.id,incorrectTaxPort.merchant),status(409));
 assert.equal(incorrectTaxPort.count(),0);
 process.env.USD_YK_LIVE_DELIVERY_VAT_CODE='2';
 const frozenDelivery=openCommercialPayment(deliveryPayment.intent);
 assert.deepEqual(frozenDelivery.receiving,{method:'COURIER',warehouseId:from.id,deliveryQuoteId:choice.quoteId});
 assert.equal(frozenDelivery.feeMinor,48935);assert.equal(frozenDelivery.totalMinor,148935);
 assert.equal(frozenDelivery.lines.find(l=>l.kind==='DELIVERY').unitMinor,48935);
 // An order/quote mismatch is refused again at the actual charge boundary, before any provider I/O.
 await db.marketCommercialOrder.update({where:{id:courierOrder.id},data:{feeMinor:48936,totalMinor:148936}});
 const deliveryPort=fakeMerchant({initial:'canceled'});
 await assert.rejects(courierCore.dispatchPayment(a,courierOrder.id,deliveryPayment.intent.id,deliveryPort.merchant),status(409));
 assert.equal(deliveryPort.count(),0);
 await db.marketCommercialOrder.update({where:{id:courierOrder.id},data:{feeMinor:48935,totalMinor:148935}});
 const deliveryCanceled=await courierCore.dispatchPayment(a,courierOrder.id,deliveryPayment.intent.id,deliveryPort.merchant);
 assert.equal(deliveryCanceled.order.state,'CANCELLED');
 assert.equal(deliveryPort.body().amount.value,'1489.35');
 assert.ok(deliveryPort.body().receipt.items.some(item=>item.payment_subject==='service'&&item.amount.value==='489.35'));
 assert.ok(!JSON.stringify(deliveryPort.body()).includes(courier.address));
 assert.equal((await stock()).reserved,initialCourierStock);
 assert.equal(carrier.calls.length,carrierCalls,'payment admission must not re-price or expose address to YooKassa');
 // A quote may shorten the reservation below the general CMS period; stale quotes cannot charge.
 // Seed a synthetic short-lived draft with real source fields from create(); no UPDATE
 // of an immutable draft source. This avoids a five-minute test wall clock wait.
 const shortFixture=async()=>{
  const existing=await drafts.create(a,draftInput());
  const row=await db.marketCommercialDeliveryDraft.findUniqueOrThrow({where:{id:existing.draftId}}),now=new Date();
  const seeded=await db.marketCommercialDeliveryDraft.create({data:{ownerId:row.ownerId,warehouseId:row.warehouseId,requestKey:key(),
   requestDigest:row.requestDigest,sourceRevision:row.sourceRevision,basket:row.basket,goodsMinor:row.goodsMinor,
   createdAt:now,expiresAt:new Date(now.getTime()+2500)}});
  return {draftId:seeded.id};
 };
 const shortDraft=await shortFixture();
 const shortQuote=await drafts.quote(a,shortDraft.draftId,courier),shortChoice={draftId:shortDraft.draftId,quoteId:shortQuote.quoteId,quotedTotalMinor:shortQuote.totalMinor};
 await drafts.accept(a,{...shortChoice,recipient:fixtureRecipient});
 const shortOrder=await courierCore.reserve(a,reserveQuote(shortChoice));assert.equal(shortOrder.expiresAt.toISOString(),shortQuote.quoteExpiresAt);
 const shortIntent=await courierCore.preparePayment(a,shortOrder.id,admission());
 await new Promise(resolve=>setTimeout(resolve,Math.max(0,shortOrder.expiresAt.getTime()-Date.now())+30));
 const neverCharge=fakeMerchant();
 await assert.rejects(courierCore.dispatchPayment(a,shortOrder.id,shortIntent.intent.id,neverCharge.merchant),status(409));
 assert.equal(neverCharge.count(),0);await courierCore.expireDue();
 assert.equal((await db.marketCommercialPaymentIntent.findUniqueOrThrow({where:{id:shortIntent.intent.id}})).state,'NOT_SENT');
 assert.equal((await stock()).reserved,initialCourierStock);
 // If expiry occurs during the stock transaction before binding the accepted draft, ALL writes roll back.
 const expiringDraft=await shortFixture();
 const expiringQuote=await drafts.quote(a,expiringDraft.draftId,courier),expiringChoice={draftId:expiringDraft.draftId,quoteId:expiringQuote.quoteId,quotedTotalMinor:expiringQuote.totalMinor};
 await drafts.accept(a,{...expiringChoice,recipient:fixtureRecipient});
 const beforeFailedBinding=await db.marketCommercialOrder.count();
 const slowBinding={claimForReserve:drafts.claimForReserve.bind(drafts),requireReservedDelivery:drafts.requireReservedDelivery.bind(drafts),
  bindReserved:async(tx,actor,claim,id)=>{
   await new Promise(resolve=>setTimeout(resolve,Math.max(0,claim.expiresAt.getTime()-Date.now())+30));
   return drafts.bindReserved(tx,actor,claim,id); // actual quote-expiry validation, not a fake result
  }};
 await assert.rejects(new MarketCommercialOrderService(db,slowBinding,fiscalPort).reserve(a,reserveQuote(expiringChoice)),status(409));
 assert.equal(await db.marketCommercialOrder.count(),beforeFailedBinding);
 assert.equal((await db.marketCommercialDeliveryDraft.findUniqueOrThrow({where:{id:expiringDraft.draftId}})).orderId,null);
 assert.equal((await stock()).reserved,initialCourierStock);
 // Two distinct accepted carrier drafts do not manufacture a second reservation of a last unit.
 const raceSku=await cat.addSku(admin,product.id,{...data,code:'COMMERCE-M-RACE',color:'Чёрный 2',variant:'Чёрный 2 · M'});
 await approveNonMarked(raceSku.id);
 await receiving.receiveDocument(admin,{supplierId:supplier.id,warehouseId:from.id,batchCode:'CORE-COURIER-RACE',receivedOn:'2026-01-01',requestKey:key(),lines:[{skuId:raceSku.id,quantity:1,unitCostMinor:60000}]},'stock');
 await db.marketSkuShippingProfile.create({data:{skuId:raceSku.id,packageMode:'SEALED_UNIT',grossWeightGrams:700,lengthCm:21,widthCm:16,heightCm:4}});
 const two=[];
 for(const buyer of [a,b]){
  const d=await drafts.create(buyer,{...draftInput(raceSku.id),items:[{...draftInput(raceSku.id).items[0],expectedColor:'Чёрный 2'}]}),q=await drafts.quote(buyer,d.draftId,pvz);
  const c={draftId:d.draftId,quoteId:q.quoteId,quotedTotalMinor:q.totalMinor};await drafts.accept(buyer,{...c,recipient:fixtureRecipient});two.push({buyer,input:reserveQuote(c)});
 }
 const winners=await Promise.allSettled(two.map(x=>courierCore.reserve(x.buyer,x.input)));
 assert.equal(winners.filter(x=>x.status==='fulfilled').length,1);
 const won=winners.findIndex(x=>x.status==='fulfilled');
 assert.equal((await db.marketCommercialDeliveryDraft.findUniqueOrThrow({where:{id:two[1-won].input.draftId}})).orderId,null);
 assert.equal((await db.marketInventory.findUniqueOrThrow({where:{skuId_warehouseId:{skuId:raceSku.id,warehouseId:from.id}}})).reserved,1);
 await courierCore.cancel(two[won].buyer,winners[won].value.id);
 assert.equal((await db.marketInventory.findUniqueOrThrow({where:{skuId_warehouseId:{skuId:raceSku.id,warehouseId:from.id}}})).reserved,0);
 console.log('PASS actual CDEK quote/accept→reserve→bound fee/lines→frozen receipt→YooKassa cancel; stale estimate/packing/total/owner/fee, duplicate quote, quote expiry before payment/binding and two buyer last-unit race reject atomically; private address not exposed.');
 await db.siteSettings.update({where:{id:'default'},data:{market:{...policy,paymentProvider:'NONE'}}});
 const ordersBeforeProviderDisabled=await db.marketCommercialOrder.count();
 await assert.rejects(svc.reserve(a,put(from.id,sku.id)),status(409));
 assert.equal(await db.marketCommercialOrder.count(),ordersBeforeProviderDisabled);
 await db.siteSettings.update({where:{id:'default'},data:{market:{...policy,storefrontPaused:true}}});
 await assert.rejects(svc.reserve(a,put(from.id,sku.id)),status(409));
 process.env.USD_VENUE_LAN_MODE='true';await assert.rejects(svc.expireDue(),status(404));
 console.log('PASS event snapshot and stale event block, genuine legacy expiry releases only the synthetic order’s units, pause/LAN gates, fair retry after broken hold, concurrent payment/cancel and SKU edit; waiting payment cannot pass its deadline.');
}finally{await db.$disconnect();}
