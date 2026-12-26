// Disposable PG18 only. Actual order/reservation/adapter methods, zero provider network, no route activation.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {LiveYooKassaMerchant} from '../backend/src/market/provider-live/yookassa-live.ts';
import {MarketCommercialOrderService} from '../backend/src/market/market-commercial-order.service.ts';
import {MarketCatalogService} from '../backend/src/market/market-catalog.service.ts';
import {MarketCommercialOperatorService} from '../backend/src/market/market-commercial-operator.service.ts';
import {MarketReceivingService} from '../backend/src/market/market-receiving.service.ts';
const url=new URL(process.env.USD_MARKET_COMMERCIAL_OPERATOR_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.hostname,'127.0.0.1');assert.equal(url.protocol,'postgresql:');
assert.ok(['5432','54962'].includes(url.port));assert.equal(url.pathname,'/usd_market_commercial_operator_test');assert.equal(url.search,'');
Object.assign(process.env,{NODE_ENV:'production',USD_MARKET_COMMERCIAL_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_PILOT_ENABLED:'true',
 USD_VENUE_LAN_MODE:'false',USD_SYNTHETIC_CANDIDATE:'false',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'false',
 USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED:'false',USD_MARKET_SYNTHETIC_OFFLINE_ENABLED:'false',USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'false'});
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const svc=new MarketCommercialOrderService(db,undefined,{load:async(tx,ids,feeMinor)=>({merchant:merchantPolicy,classifications:ids.map(skuId=>({skuId,vatCode:1,marking:'NOT_REQUIRED',fiscalApprovalId:'fixture-fiscal-'+skuId,markingApprovalId:'fixture-mark-'+skuId})),...(feeMinor>0?{deliveryVatCode:2}:{})})}),cat=new MarketCatalogService(db),operator=new MarketCommercialOperatorService(db),receiving=new MarketReceivingService(db);
const admin={sub:'commercial-admin',role:'ADMIN'},a={sub:'commercial-a',role:'PARTICIPANT'},b={sub:'commercial-b',role:'PARTICIPANT'},inactive={sub:'commercial-inactive',role:'ADMIN'},unverified={sub:'commercial-unverified',role:'ADMIN'};
const status=n=>e=>e.getStatus?.()===n,key=()=>randomUUID(),amount=100000;
const policy={catalogTitle:'USD',catalogIntro:'',storefrontPaused:false,reserveMinutes:5,paymentProvider:'YOOKASSA'};
process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY=Buffer.alloc(32,7).toString('base64url');
const merchantPolicy={shopId:'1001000',fiscalProvider:'yoo_receipt',taxSystemCode:1,policyVersion:'approved-v1',returnOrigin:'https://app.usd-russia.ru'};
let selectedSku;
const admission=()=>({requestKey:key()});
function fakeMerchant({initial='pending',lost=false,neverSend=false,noProvider=false,providerId=key()}={}){
 let count=0,current=null,seenBody=null;
 const fetch=async (url,options)=>{
  const path=new URL(url).pathname;
  const json=data=>new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
  if(path==='/v3/me')return json({account_id:merchantPolicy.shopId,status:'enabled',test:false,fiscalization:{enabled:!neverSend,provider:'yoo_receipt'}});
  if(path==='/v3/payments'&&options.method==='POST'){
   count++;seenBody=JSON.parse(options.body);assert.ok(seenBody.metadata.market_quote_digest);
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
const put=(wh,sku,q=1)=>({requestKey:key(),warehouseId:wh,receivingMethod:'PICKUP',items:[{skuId:sku,quantity:q,expectedPriceMinor:amount,expectedColor:'Чёрный',expectedSize:'M'}],quotedTotalMinor:amount*q});

try{
 assert.equal(await db.marketSku.count(),0);assert.equal(await db.marketCommercialOrder.count(),0);
 const core={branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{marketPilot:true}},contacts:{},social:{},seo:{},legal:{},footer:{},registration:{},market:policy};
 await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',...core},update:{navigation:core.navigation,market:policy}});
 await db.user.createMany({data:[admin,a,b,inactive,unverified].map(u=>({id:u.sub,role:u.role,email:u.sub+'@example.invalid',passwordHash:'never-used',name:'PrivateName-'+u.sub,isActive:u!==inactive,emailVerifiedAt:u===unverified?null:new Date()}))});
 const tokenA='a'.repeat(48),tokenB='b'.repeat(48),tokenNext='c'.repeat(48);
 const pa=await db.participant.create({data:{firstName:'PrivateFirstA',lastName:'PrivateLastA',phone:'+79995558881',usdIdToken:tokenA}});
 const pb=await db.participant.create({data:{firstName:'PrivateFirstB',lastName:'PrivateLastB',phone:'+79995558882',usdIdToken:tokenB}});
 await db.user.update({where:{id:a.sub},data:{participantId:pa.id}});await db.user.update({where:{id:b.sub},data:{participantId:pb.id}});
 const from=await cat.addWarehouse(admin,{name:'Основной склад',pickupNote:'',isActive:true});
 const stageWarehouse=await cat.addWarehouse(admin,{name:'Склад этапа',pickupNote:'',isActive:true});
 const season=await db.season.create({data:{name:'Тестовый сезон',year:2027}});
 const stage=await db.stage.create({data:{seasonId:season.id,stageNumber:1,name:'Тестовый этап',date:new Date('2027-01-01'),status:'PUBLISHED'}});
 const livePolicy={...policy,eventPickup:{stageId:stage.id,warehouseId:stageWarehouse.id}};
 await db.siteSettings.update({where:{id:'default'},data:{market:livePolicy}});
 const product=await cat.addProduct(admin,{title:'Футболка',description:'Синтетика',category:'CLOTHING',isActive:true});
 const sku=await cat.addSku(admin,product.id,{code:'OPERATOR-M',variant:'Чёрный · M',color:'Чёрный',size:'M',priceMinor:amount,isActive:true});selectedSku=sku.id;
 const supplier=await receiving.supplier(admin,{name:'Учебный поставщик',isActive:true},undefined,'stock');
 for(const [w,batch] of [[from,'BOARD-1'],[stageWarehouse,'BOARD-2']])await receiving.receiveDocument(admin,{supplierId:supplier.id,warehouseId:w.id,batchCode:batch,receivedOn:'2026-01-01',requestKey:key(),lines:[{skuId:sku.id,quantity:40,unitCostMinor:60000}]},'stock');
 const snapshot=()=>Promise.all([db.marketCommercialOrder.findMany({orderBy:{id:'asc'}}),db.marketCommercialPaymentIntent.findMany({orderBy:{id:'asc'}}),db.marketInventory.findMany({orderBy:{id:'asc'}}),db.marketStockMovement.findMany({orderBy:{id:'asc'}}),db.marketCommercialStockLink.findMany({orderBy:{movementId:'asc'}}),db.auditLog.count()]);
 const expiry=async id=>{await db.$executeRaw`UPDATE "MarketCommercialOrder" SET "expiresAt"="createdAt"+INTERVAL '1 millisecond' WHERE id=${id}`;await new Promise(r=>setTimeout(r,5));};
 const reserve=(owner=a,wh=from.id,qty=1)=>svc.reserve(owner,put(wh,sku.id,qty));
 const prepare=async (order,owner=a)=>svc.preparePayment(owner,order.id,admission());
 const dispatch=async(order,opts={},owner=a)=>{const start=await prepare(order,owner);const fake=fakeMerchant(opts);const result=await svc.dispatchPayment(owner,order.id,start.intent.id,fake.merchant);return {start,fake,result};};
 const normal=await reserve(a,from.id,2);
 const eventOrder=await svc.reserve(b,{...put(stageWarehouse.id,sku.id),receivingMethod:'EVENT',stageId:stage.id});
 const prepared=await reserve();await prepare(prepared);
 const expiredPrepared=await reserve();await prepare(expiredPrepared);
 const unknown=await reserve();const lost=await dispatch(unknown,{lost:true});assert.equal(lost.result.order.paymentIntent.lastOutcome,'UNKNOWN');
 const waiting=await reserve();const pending=await dispatch(waiting);assert.equal(pending.result.order.paymentIntent.lastOutcome,'PENDING');
 const paid=await reserve();const captured=await dispatch(paid,{initial:'succeeded'});assert.equal(captured.result.order.state,'FUNDS_CONFIRMED');
 const late=await reserve();await db.$executeRaw`UPDATE "MarketCommercialOrder" SET "expiresAt"=clock_timestamp()+INTERVAL '1 second' WHERE id=${late.id}`;
 const lateStarted=await dispatch(late);await new Promise(r=>setTimeout(r,1100));
 lateStarted.fake.set({...lateStarted.fake.get(),paid:true,status:'succeeded',captured_at:new Date().toISOString(),refunded_amount:{value:'0.00',currency:'RUB'}});
 assert.equal((await svc.reconcilePayment(late.id,lateStarted.start.intent.id,lateStarted.fake.merchant)).order.paymentIntent.reviewReason,'LATE_SUCCESS');
 const canceled=await reserve();await dispatch(canceled,{initial:'canceled'});
 const contradicted=await reserve();const previouslyUnpaid=await dispatch(contradicted,{initial:'canceled'});
 previouslyUnpaid.fake.set({...previouslyUnpaid.fake.get(),paid:true,status:'succeeded',captured_at:new Date().toISOString(),refunded_amount:{value:'0.00',currency:'RUB'}});
 assert.equal((await svc.reconcilePayment(contradicted.id,previouslyUnpaid.start.intent.id,previouslyUnpaid.fake.merchant)).order.paymentIntent.reviewReason,'CONTRADICTORY_TERMINAL_READ');
 const neverSent=await reserve();const rejected=await dispatch(neverSent,{neverSend:true});assert.equal(rejected.fake.count(),0);
 assert.equal(rejected.result.order.paymentIntent.state,'NOT_SENT');
 const unrecognized=await reserve();const oldTerminal=await dispatch(unrecognized,{initial:'canceled'});
 await db.marketCommercialPaymentIntent.update({where:{id:oldTerminal.start.intent.id},data:{lastOutcome:'FUTURE_UNKNOWN_CODE'}});
 const closed=await reserve();await svc.cancel(a,closed.id);
 const expired=await reserve();await expiry(expired.id);assert.equal((await svc.expireDue()).released,1);
 await expiry(expiredPrepared.id);
 const others=[];for(let i=0;i<14;i++)others.push(await reserve(i%2?a:b));
 assert.ok(await db.marketCommercialOrder.count()>20);
 // A deliberate damage fixture changes a real cancelled order's link, then restores it exactly.
 const badStock=await reserve();await svc.cancel(a,badStock.id);
 const savedLink=await db.marketCommercialStockLink.findFirstOrThrow({where:{line:{orderId:badStock.id},kind:'RELEASE'}});
 await db.marketCommercialStockLink.delete({where:{lineId_kind:{lineId:savedLink.lineId,kind:savedLink.kind}}});
 const codes=row=>row.reconciliation.map(x=>x.code);
 const before=await snapshot();
 const first=await operator.list(admin);assert.equal(first.items.length,20);assert.ok(first.nextCursor);assert.equal(first.total,await db.marketCommercialOrder.count());
 const second=await operator.list(admin,{cursor:first.nextCursor});assert.equal(second.items.length,first.total-20);assert.equal(second.nextCursor,null);
 assert.equal(new Set([...first.items,...second.items].map(x=>x.orderRef)).size,first.total);assert.equal(second.total,first.total);
 const ordered=await db.marketCommercialOrder.findMany({orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true}});
 assert.deepEqual([...first.items,...second.items].map(x=>x.orderRef),ordered.map(x=>x.id));
 const unpaidView=await operator.detail(admin,canceled.id);assert.equal(unpaidView.payment.code,'VERIFIED_UNPAID');assert.equal(unpaidView.stock.code,'RELEASED');assert.deepEqual(codes(unpaidView),[]);
 const disputed=await operator.detail(admin,contradicted.id);assert.equal(disputed.payment.reviewRequired,true);assert.equal(disputed.fiscal.code,'REVIEW');assert.equal(disputed.stock.code,'RELEASED');assert.ok(codes(disputed).includes('FISCAL_UNCONFIRMED'));
 const neverSentView=await operator.detail(admin,neverSent.id);assert.equal(neverSentView.payment.code,'NOT_SENT');assert.deepEqual(codes(neverSentView),[]);
 const heldView=await operator.detail(admin,normal.id);assert.equal(heldView.payment.code,'NOT_STARTED');assert.equal(heldView.stock.reservedUnits,2);assert.equal(heldView.lines[0].quantity,2);assert.equal(heldView.lines[0].skuCode,'OPERATOR-M');assert.equal(heldView.receiving.label,'Самовывоз');assert.deepEqual(codes(heldView),[]);
 const preparedView=await operator.detail(admin,prepared.id);assert.equal(preparedView.payment.code,'PREPARED');assert.deepEqual(codes(preparedView),[]);
 const eventView=await operator.detail(admin,eventOrder.id);assert.equal(eventView.receiving.code,'EVENT');assert.equal(eventView.receiving.locationLabel,'Тестовый этап');assert.equal(eventView.receiving.stageId,stage.id);
 const paidView=await operator.detail(admin,paid.id);assert.equal(paidView.order.code,'FUNDS_CONFIRMED');assert.equal(paidView.payment.code,'VERIFIED_PAID');assert.equal(paidView.fiscal.code,'AWAITING_CONFIRMATION');assert.equal(paidView.stock.code,'RESERVED');assert.equal(paidView.fulfillment.code,'AWAITING_PREPAYMENT');
 const unknownView=await operator.detail(admin,unknown.id);assert.equal(unknownView.payment.code,'AWAITING_EVIDENCE');assert.equal(unknownView.payment.dispatch.code,'CLAIMED');assert.equal(unknownView.payment.outcome.code,'UNKNOWN');assert.equal(unknownView.stock.code,'RESERVED');
 const waitingView=await operator.detail(admin,waiting.id);assert.equal(waitingView.payment.outcome.code,'PENDING');assert.equal(waitingView.stock.code,'RESERVED');assert.ok(codes(waitingView).includes('PAYMENT_UNCONFIRMED'));
 const lateView=await operator.detail(admin,late.id);assert.equal(lateView.payment.code,'VERIFIED_PAID');assert.equal(lateView.order.code,'HELD');assert.ok(codes(lateView).includes('LATE_PAYMENT'));assert.ok(codes(lateView).includes('FISCAL_UNCONFIRMED'));assert.equal(lateView.stock.code,'RESERVED');
 assert.ok(codes(await operator.detail(admin,expiredPrepared.id)).includes('RESERVE_EXPIRED'));assert.equal((await operator.detail(admin,expired.id)).stock.code,'RELEASED');
 const queue=await operator.list(admin,{queue:'RECONCILIATION'});assert.deepEqual(new Set(queue.items.map(x=>x.orderRef)),new Set([unknown.id,waiting.id,paid.id,late.id,expiredPrepared.id,badStock.id,contradicted.id,unrecognized.id]));assert.equal(queue.total,8);
 assert.ok(queue.items.every(row=>row.reconciliation.length));assert.ok(codes(await operator.detail(admin,badStock.id)).includes('STOCK_REVIEW'));
 assert.equal((await operator.list(admin,{warehouseId:stageWarehouse.id,receiving:'EVENT'})).total,1);
 assert.equal((await operator.list(admin,{receiving:'EVENT'})).items[0].orderRef,eventOrder.id);
 assert.equal((await operator.list(admin,{warehouseId:from.id,receiving:'EVENT'})).total,0);
 assert.equal((await operator.list(admin,{state:'FUNDS_CONFIRMED',queue:'RECONCILIATION'})).items[0].orderRef,paid.id);
 assert.deepEqual(new Set((await operator.list(admin,{state:'CANCELLED',queue:'RECONCILIATION'})).items.map(row=>row.orderRef)),new Set([badStock.id,contradicted.id,unrecognized.id]));
 assert.equal((await operator.list(admin,{orderRef:normal.id})).items[0].orderRef,normal.id);
 assert.ok((await operator.list(admin,{orderRef:'#'+normal.id.slice(0,8).toUpperCase()})).items.some(row=>row.orderRef===normal.id));
 assert.equal((await operator.list(admin,{orderRef:normal.id,usdId:tokenB})).total,0);
 assert.equal((await operator.list(admin,{orderRef:normal.id,usdId:tokenA.toUpperCase()})).total,1);
 const ownerBOrders=await db.marketCommercialOrder.count({where:{ownerId:b.sub}});
 assert.equal((await operator.list(admin,{usdId:tokenB})).total,ownerBOrders);
 const response=JSON.stringify({first,second,queue,paidView,heldView,eventView,customerLookup:await operator.list(admin,{usdId:tokenA})});
 for(const privateValue of [pa.id,pb.id,tokenA,tokenB,a.sub,b.sub,admin.sub,pa.phone,pb.phone,pa.firstName,pa.lastName,merchantPolicy.shopId,captured.fake.get().id,captured.start.intent.id,captured.start.intent.snapshotCipher,captured.start.intent.snapshotDigest,captured.start.intent.fiscalPolicyHash,normal.lines[0].id,normal.lines[0].inventoryId,normal.requestKey,'FUTURE_UNKNOWN_CODE'])assert.ok(!response.includes(privateValue),'Private value present in response');
 assert.deepEqual(await snapshot(),before,'Operator list and detail must perform no writes whatsoever');
 console.log('PASS actual reserves, event orders, prepared/claimed states, unknown/late/fiscal/stock reconciliation, status and warehouse filters, immutable detail, keyset paging and redacted DTO; no writes.');
 // Restore the deliberately removed evidence, then let the real expiry path take its next step.
 await db.marketCommercialStockLink.create({data:savedLink});assert.equal((await operator.detail(admin,badStock.id)).stock.code,'RELEASED');
 assert.equal((await svc.expireDue()).released,1);const afterExpiry=await operator.detail(admin,expiredPrepared.id);assert.equal(afterExpiry.payment.code,'NOT_SENT');assert.equal(afterExpiry.stock.code,'RELEASED');assert.deepEqual(codes(afterExpiry),[]);
 for(const actor of [a,b,{...a,role:'ADMIN'},inactive,unverified,{sub:'missing',role:'ADMIN'}]){await assert.rejects(operator.list(actor),status(403));await assert.rejects(operator.detail(actor,normal.id),status(403));}
 for(const filter of [{cursor:'nope'},{cursor:Buffer.from('["not-date","not-uuid"]').toString('base64url')},{orderRef:'xxx'},{orderRef:"%' OR 1=1"},{usdId:'abcd'},{state:'PAID'},{receiving:'PVZ'},{queue:'EVERYTHING'},{unknown:'x'},null])await assert.rejects(operator.list(admin,filter),status(400));
 await assert.rejects(operator.detail(admin,normal.id.slice(0,8)),status(404));await assert.rejects(operator.detail(admin,key()),status(404));
 // Exact current ID only. No historical alias, stale token, inactive owner, or merged-source lookup.
 await db.participant.update({where:{id:pa.id},data:{usdIdToken:tokenNext}});
 assert.equal((await operator.list(admin,{usdId:tokenA})).total,0);assert.ok((await operator.list(admin,{usdId:tokenNext})).total>0);
 await db.user.update({where:{id:b.sub},data:{isActive:false}});assert.equal((await operator.list(admin,{usdId:tokenB})).total,0);await db.user.update({where:{id:b.sub},data:{isActive:true}});
 await db.participantMergeRedirect.create({data:{sourceId:pa.id,targetId:pb.id,mergedByUserId:admin.sub,recovery:{}}});
 assert.equal((await operator.list(admin,{usdId:tokenNext})).total,0);assert.equal((await operator.list(admin,{usdId:tokenB})).total,ownerBOrders);
 assert.equal((await operator.detail(admin,normal.id)).orderRef,normal.id,'Admin can locate old order by its opaque reference');
 // A paused store does not hide payment incidents, but sandbox and offline environments do.
 await db.siteSettings.update({where:{id:'default'},data:{market:{...livePolicy,storefrontPaused:true},navigation:{featureControls:{marketPilot:false}}}});
 Object.assign(process.env,{NODE_ENV:'production',USD_MARKET_COMMERCIAL_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',USD_MARKET_STOCK_OPERATIONS_ENABLED:'false',USD_MARKET_PILOT_ENABLED:'false'});
 assert.ok((await operator.list(admin,{queue:'RECONCILIATION'})).items.some(row=>row.orderRef===paid.id));
 for(const mode of ['USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED']){
  process.env[mode]='true';await assert.rejects(operator.list(admin),status(404));await assert.rejects(operator.detail(admin,normal.id),status(404));process.env[mode]='false';
 }
 console.log('PASS active verified ADMIN only; invalid search rejected; exact current canonical USD ID, rotated/inactive/merged source denied; queue remains available on pause; sandbox and venue modes excluded.');
}finally{await db.$disconnect();}
