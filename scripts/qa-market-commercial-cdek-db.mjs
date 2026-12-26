// Disposable PostgreSQL 18 only. The actual live adapters use two fixture HTTP functions;
// no listener route, real account, production database or provider network is touched.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MarketCommercialCdekService} from '../backend/src/market/delivery/commercial-cdek.service.ts';
import {CommercialDeliveryDraftService} from '../backend/src/market/delivery/commercial-delivery-draft.ts';
import {MarketCommercialOrderService} from '../backend/src/market/market-commercial-order.service.ts';
import {MarketCommercialFulfillmentService} from '../backend/src/market/market-commercial-fulfillment.service.ts';
import {MarketCommercialRefundService} from '../backend/src/market/market-commercial-refund.service.ts';
import {MarketCommercialBuyerService} from '../backend/src/market/market-commercial-buyer.service.ts';
import {MarketCommercialOperatorService} from '../backend/src/market/market-commercial-operator.service.ts';
import {MarketCommercialOperatorActionService} from '../backend/src/market/market-commercial-operator-actions.ts';
import {MarketCommercialRecoveryWorker} from '../backend/src/market/market-commercial-recovery-worker.ts';
import {markingFacts,markingSkuSelect} from '../backend/src/market/market-marking-policy.ts';
import {LiveYooKassaMerchant} from '../backend/src/market/provider-live/yookassa-live.ts';
import {deliveryEnv,deliveryHttp,pvz} from './qa-market-commercial-delivery-fixture.mjs';

const url=new URL(process.env.USD_MARKET_CDEK_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.hostname,'127.0.0.1');assert.equal(url.protocol,'postgresql:');
assert.ok(['5432','54957'].includes(url.port));assert.equal(url.pathname,'/usd_market_cdek_test');assert.equal(url.search,'');
const env={...deliveryEnv(),USD_CDEK_LIVE_SHIPMENTS_ENABLED:'true',USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',
 USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',USD_CDEK_LIVE_CONTRACT_REVISION:'fixture-approved',
 USD_CDEK_LIVE_SENDER_NAME:'Учебный Продавец',USD_CDEK_LIVE_SENDER_PHONE:'+79990112234',
 USD_CDEK_LIVE_DIVISOR_CM3_PER_KG:'5000',USD_CDEK_LIVE_MAX_CHARGEABLE_GRAMS:'30000',
 USD_MARKET_PAYMENT_SNAPSHOT_KEY:Buffer.alloc(32,44).toString('base64url'),USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION:'fixture-v1',
 USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION:'fixture-v1',USD_YK_LIVE_SHOP_ID:'1001000',
 USD_YK_LIVE_SECRET:'live_cdek_fixture_only',USD_YK_LIVE_FISCAL_PROVIDER:'yoo_receipt',USD_YK_LIVE_TAX_SYSTEM_CODE:'1',USD_YK_LIVE_POLICY_VERSION:'fixture-v1',
 USD_CDEK_LIVE_CLIENT_RETURN_POLICY_VERSION:'fixture-v1',USD_CDEK_LIVE_CLIENT_RETURN_TARIFF:'139'};
Object.assign(process.env,env);
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const status=n=>e=>e.getStatus?.()===n;
const actor=(sub,role='PARTICIPANT')=>({sub,role}),admin=actor('cdek-admin','ADMIN'),otherAdmin=actor('cdek-other-admin','ADMIN'),buyer=actor('cdek-buyer');
const policy={catalogTitle:'USD',catalogIntro:'',storefrontPaused:false,reserveMinutes:5,paymentProvider:'YOOKASSA'};
const merchantPolicy={shopId:'1001000',fiscalProvider:'yoo_receipt',taxSystemCode:1,policyVersion:'fixture-v1',returnOrigin:'https://app.usd-russia.ru'};
const recipient={name:'Учебный Получатель',phone:'+79990112233'};
const fixture=deliveryHttp();
const shipments=new Map(),references=new Map(),reverse=new Map(),documents=new Map(),calls=[];
let nextTrack=1000000000,loseCreate=false,loseDelete=false,loseReturnRequest=false,quoteMinor=48935;
const auth=(type,state)=>({type,state,errors:[]});
function state(row,code){
 const at=new Date(Math.max(Date.now(),row.last+1)).toISOString();
 row.last=Date.parse(at);row.statuses.push({code,date_time:at});return at;
}
const pause=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
const mockCdek=async (input,init={})=>{
 const u=new URL(String(input)),path=u.pathname;
 assert.equal(u.origin,'https://api.cdek.ru');assert.equal(init.redirect,'error');
 const method=init.method;
 calls.push({path,method,query:u.searchParams});
 if(path==='/v2/deliverypoints'&&u.searchParams.get('code')==='ORG1'){
  return Response.json([{code:'ORG1',type:'PVZ',status:'ACTIVE',is_reception:true,location:{country_code:'RU',city_code:255,address:'Учебный склад, 5'}}]);
 }
 if(path==='/v2/calculator/tariff'&&quoteMinor!==48935)
  return Response.json({currency:'RUB',total_sum:quoteMinor/100,errors:[],warnings:[]});
 if(path==='/v2/orders'&&method==='POST'){
  const body=JSON.parse(init.body),id=randomUUID(),tracking=String(++nextTrack);
  assert.ok(!references.has(body.number),'one write per provider seller reference');
  assert.match(body.number,/^USDL-[a-f0-9]{32}$/);
  assert.deepEqual(body.recipient,{name:recipient.name,phones:[{number:recipient.phone}]});
  assert.equal(body.delivery_recipient_cost.value,0);
  assert.ok(body.packages.every(p=>p.items.length===1&&p.items[0].ware_key.length===20&&p.items[0].payment.value===0));
  const row={...body,uuid:id,cdek_number:tracking,is_return:false,is_reverse:false,statuses:[],last:0,related:[]};state(row,'CREATED');
  shipments.set(id,row);references.set(body.number,id);
  if(loseCreate){loseCreate=false;throw new Error('injected lost create response');}
  return Response.json({entity:{uuid:id},requests:[auth('CREATE','ACCEPTED')]},{status:202});
 }
 if(path==='/v2/orders'&&method==='GET'){
  const row=shipments.get(references.get(u.searchParams.get('im_number')));
  if(!row||row.statuses.at(-1).code==='REMOVED')return Response.json({errors:[{code:'not-found'}]},{status:404});
  return Response.json({entity:{uuid:row.uuid,number:row.number,cdek_number:row.cdek_number,is_return:false},requests:[auth('GET','SUCCESSFUL')]});
 }
 if(/^\/v2\/orders\/[a-f0-9-]+\/(refusal|clientReturn)$/.test(path)&&method==='POST'){
  const [id,kind]=path.split('/').slice(-2),row=shipments.get(id);
  assert.ok(row);
  if(kind==='refusal'){assert.equal(init.body,undefined);assert.equal(row.statuses.at(-1).code,'RECEIVED_AT_SHIPMENT_WAREHOUSE');}
  else{assert.deepEqual(JSON.parse(init.body),{tariff_code:139});assert.equal(row.statuses.at(-1).code,'DELIVERED');}
  if(loseReturnRequest){loseReturnRequest=false;throw new Error('injected lost reverse initiation response');}
  return Response.json({entity:{uuid:id},requests:[auth('CREATE','ACCEPTED')]},{status:202});
 }
 if(path.startsWith('/v2/orders/')){
  const id=path.split('/').at(-1),row=shipments.get(id)??reverse.get(id);
  assert.ok(row);
  if(method==='DELETE'){
   assert.equal(row.statuses.at(-1).code,'CREATED');
   if(loseDelete){loseDelete=false;throw new Error('injected lost cancel response');}
   return Response.json({entity:{uuid:id},requests:[auth('DELETE','ACCEPTED')]},{status:202});
  }
  const {related,last,...entity}=row;
  return Response.json({entity,requests:[auth('GET','SUCCESSFUL')],related_entities:related});
 }
 if(/\/v2\/print\/(orders|barcodes)$/.test(path)&&method==='POST'){
  const id=randomUUID(),body=JSON.parse(init.body),order=shipments.get(body.orders[0].order_uuid);
  assert.ok(order);assert.equal(body.orders.length,1);documents.set(id,order);
  return Response.json({entity:{uuid:id},requests:[auth('CREATE','ACCEPTED')]},{status:202});
 }
 if(/\/v2\/print\/(orders|barcodes)\//.test(path)){
  const [id,extension]=path.split('/').at(-1).split('.'),order=documents.get(id);
  assert.ok(order);if(extension==='pdf')return new Response('%PDF-1.6\n%%EOF\n',{headers:{'Content-Type':'application/pdf'}});
  return Response.json({entity:{uuid:id,orders:[{order_uuid:order.uuid,cdek_number:order.cdek_number}],statuses:[{code:'READY',date_time:new Date().toISOString()}]},requests:[auth('GET','SUCCESSFUL')]});
 }
 return fixture.http(input,init);
};
let fiscalCounter=100;
function fakeYoo(){
 const paymentId=randomUUID(),prepayId=randomUUID(),settlementId=randomUUID(),refundId=randomUUID(),refundReceiptId=randomUUID();
 let payment,prepay,settlement,refund,refundReceipt;const writeCalls=[];
 const response=data=>Response.json(data);
 const fetch=async (raw,init)=>{
  const u=new URL(raw),path=u.pathname;assert.equal(u.origin,'https://api.yookassa.ru');
  if(path==='/v3/me')return response({account_id:merchantPolicy.shopId,status:'enabled',test:false,fiscalization:{enabled:true,provider:'yoo_receipt'}});
  if(init.method==='POST')writeCalls.push(path);
  if(path==='/v3/payments'&&init.method==='POST'){
   const body=JSON.parse(init.body),date=new Date().toISOString();
   payment={id:paymentId,test:false,paid:true,status:'succeeded',amount:body.amount,recipient:{account_id:merchantPolicy.shopId},
    metadata:body.metadata,created_at:date,captured_at:date,refunded_amount:{value:'0.00',currency:'RUB'},refundable:true};
   prepay={id:prepayId,type:'payment',payment_id:paymentId,status:'succeeded',registered_at:date,items:body.receipt.items,
    settlements:[{type:'cashless',amount:body.amount}],fiscal_storage_number:'9288000100115786',fiscal_document_number:String(++fiscalCounter),fiscal_attribute:'302',tax_system_code:1};
   return response(payment);
  }
  if(path==='/v3/payments/'+paymentId)return response(payment);
  if(path==='/v3/receipts'&&init.method==='POST'){
   const body=JSON.parse(init.body);assert.deepEqual(body.items,prepay.items.map(x=>({...x,payment_mode:'full_payment'})));
   settlement={...prepay,id:settlementId,registered_at:new Date().toISOString(),items:body.items,settlements:body.settlements,fiscal_document_number:String(++fiscalCounter)};
   return response(settlement);
  }
  if(path==='/v3/receipts'&&u.searchParams.get('payment_id')===paymentId)return response({type:'list',items:[prepay,settlement,refundReceipt].filter(Boolean)});
  if(path==='/v3/receipts'&&u.searchParams.get('refund_id')===refundId)return response({type:'list',items:refundReceipt?[refundReceipt]:[]});
  if(path==='/v3/receipts/'+prepayId)return response(prepay);
  if(path==='/v3/receipts/'+settlementId)return response(settlement);
  if(path==='/v3/receipts/'+refundReceiptId)return response(refundReceipt);
  if(path==='/v3/refunds'&&init.method==='POST'){
   const body=JSON.parse(init.body),date=new Date().toISOString();
   refund={id:refundId,payment_id:paymentId,status:'succeeded',amount:body.amount,metadata:body.metadata,created_at:date,receipt_registration:'succeeded'};
   payment.refunded_amount=body.amount;
   refundReceipt={...prepay,id:refundReceiptId,type:'refund',refund_id:refundId,registered_at:date,items:body.receipt?.items??prepay.items,
    settlements:[{type:'cashless',amount:body.amount}],fiscal_document_number:String(++fiscalCounter)};
   return response(refund);
  }
  if(path==='/v3/refunds'&&u.searchParams.get('payment_id')===paymentId)return response({type:'list',items:refund?[refund]:[]});
  if(path==='/v3/refunds/'+refundId)return response(refund);
  throw Error('Unhandled fixture Yoo route '+path);
 };
 return {adapter:new LiveYooKassaMerchant({...merchantPolicy,secret:'live_cdek_fixture_only'},fetch),writeCalls};
}
const drafts=new CommercialDeliveryDraftService(db,env,mockCdek);
const core=new MarketCommercialOrderService(db,drafts,{load:async(tx,ids,feeMinor)=>({merchant:merchantPolicy,
 classifications:ids.map(skuId=>({skuId,vatCode:1,marking:'NOT_REQUIRED',fiscalApprovalId:'approved-fiscal',markingApprovalId:'approved-marking'})),...(feeMinor>0?{deliveryVatCode:2}:{})})});
const fulfillment=new MarketCommercialFulfillmentService(db),refunds=new MarketCommercialRefundService(db),buyers=new MarketCommercialBuyerService(db);
const cdek=new MarketCommercialCdekService(db,drafts,env,mockCdek);
const restarted=new MarketCommercialCdekService(db,drafts,env,mockCdek);
const operator=new MarketCommercialOperatorService(db),actions=new MarketCommercialOperatorActionService(db,core,fulfillment,refunds,env);
const queueMatches=async(id,expected)=>assert.equal((await operator.list(admin,{orderRef:id,queue:'RECONCILIATION'})).total,expected);


try{
 const [{version}]=await db.$queryRaw`SELECT version()`;assert.match(version,/PostgreSQL 18\./);
 assert.equal(await db.marketCommercialOrder.count(),0);assert.equal(await db.marketCommercialCdekShipment.count(),0);
 await db.user.createMany({data:[admin,otherAdmin,buyer].map(u=>({id:u.sub,role:u.role,email:u.sub+'@example.invalid',passwordHash:'never-used',isActive:true,emailVerifiedAt:new Date()}))});
 const settings={id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{marketPilot:true}},contacts:{},social:{},seo:{},legal:{},footer:{},registration:{},market:policy};
 await db.siteSettings.upsert({where:{id:'default'},create:settings,update:{market:policy,navigation:settings.navigation}});
 const wh=await db.marketWarehouse.create({data:{name:'Склад образцов СДЭК',isActive:true}});
 const product=await db.marketProduct.create({data:{title:'Крепление USD',category:'ACCESSORIES',isActive:true}});
 const sku=await db.marketSku.create({data:{productId:product.id,code:'LONG-SKU-DOCUMENTED-CARRIER-BOUNDARY',variant:'Стандарт',priceMinor:100000,isActive:true}});
 const markedSku=await db.marketSku.findUniqueOrThrow({where:{id:sku.id},select:markingSkuSelect});
 await db.marketSkuMarkingApproval.create({data:{skuId:sku.id,decision:'NOT_REQUIRED',gtin:null,revision:1,tnVed:'8518100000',requestKey:randomUUID(),
  evidenceRef:'Synthetic courier ordinary SKU',factsHash:markingFacts(markedSku),actorUserId:admin.sub}});
 const stock=await db.marketInventory.create({data:{warehouseId:wh.id,skuId:sku.id,onHand:10,reserved:0}});
 await db.marketWarehouseShippingOrigin.create({data:{warehouseId:wh.id,carrier:'CDEK',dispatchMode:'DROP_OFF',cityCode:255,pointCode:'ORG1'}});
 await db.marketSkuShippingProfile.create({data:{skuId:sku.id,packageMode:'SEALED_UNIT',grossWeightGrams:700,lengthCm:21,widthCm:16,heightCm:4}});
 const inventory=()=>db.marketInventory.findUniqueOrThrow({where:{id:stock.id},select:{onHand:true,reserved:true}});
 const packed=(o,netWeightGrams=550)=>({warehouseId:wh.id,lines:o.lines.map(l=>({lineId:l.id,quantity:l.quantity,netWeightGrams}))});
 const create=async(quantity)=>{
  const items=[{skuId:sku.id,quantity,expectedPriceMinor:100000}];
  const d=await drafts.create(buyer,{requestKey:randomUUID(),warehouseId:wh.id,items,quotedGoodsMinor:quantity*100000});
  const q=await drafts.quote(buyer,d.draftId,pvz),selection={draftId:d.draftId,quoteId:q.quoteId,quotedTotalMinor:q.totalMinor};
  await drafts.accept(buyer,{...selection,recipient});
  const order=await core.reserve(buyer,{...selection,requestKey:randomUUID(),receivingMethod:'COURIER'});
  const provider=fakeYoo(),p=await core.preparePayment(buyer,order.id,{requestKey:randomUUID()});
  await core.dispatchPayment(buyer,order.id,p.intent.id,provider.adapter);
  assert.equal((await db.marketCommercialOrder.findUniqueOrThrow({where:{id:order.id}})).state,'FUNDS_CONFIRMED');
  assert.equal((await fulfillment.refreshPrepayment(order.id,provider.adapter)).state,'REGISTERED');
  return {order,provider};
 };
 const forward=(id)=>shipments.get(references.get('USDL-'+id.replace(/-/g,'')));
 const makeReverse=(direct,quantity,kind)=>{
  const reverseId=randomUUID(),reverseTracking=String(++nextTrack), isCustomer=kind==='CUSTOMER_RETURN';
  const evidence={uuid:reverseId,cdek_number:reverseTracking,type:1,is_reverse:false,is_return:!isCustomer,is_client_return:isCustomer,
   delivery_point:'ORG1',statuses:[],last:0,related:[{type:isCustomer?'client_direct_order':'direct_order',uuid:direct.uuid,cdek_number:direct.cdek_number}],
   packages:[{number:'RETURN1',items:direct.packages.slice(0,quantity).map(box=>({ware_key:box.items[0].ware_key,amount:1,return_item_detail:{direct_order_uuid:direct.uuid,direct_package_number:box.number}}))}]};
  state(evidence,'DELIVERED');reverse.set(reverseId,evidence);direct.related.push({type:'return_order',uuid:reverseId,cdek_number:reverseTracking});
  return evidence;
 };
 const shipmentCount=(method)=>calls.filter(i=>i.path==='/v2/orders'&&i.method===method).length;
 const x=await create(2),id=x.order.id;
 assert.deepEqual(await inventory(),{onHand:10,reserved:2});
 assert.equal((await cdek.operatorView(admin,id)).actions.assemble,true);
 await assert.rejects(cdek.assemble(buyer,id,packed(x.order)),status(403));
 await assert.rejects(cdek.assemble(admin,id,packed(x.order,900)),status(409));
 assert.equal((await cdek.assemble(admin,id,packed(x.order))).state,'PACKED');
 await assert.rejects(cdek.assemble(admin,id,packed(x.order,540)),status(409));
 assert.equal((await db.marketCommercialCdekShipment.findUniqueOrThrow({where:{orderId:id}})).bindingCipher.includes(recipient.phone),false);
 quoteMinor=49000;assert.equal((await cdek.submit(admin,id)).reviewCode,'PRICE_CHANGED');
 assert.equal(shipmentCount('POST'),0);quoteMinor=48935;loseCreate=true;
 await cdek.submit(admin,id);
 assert.equal(shipmentCount('POST'),1);assert.equal((await restarted.submit(admin,id)).state,'REGISTERED');
 assert.equal(shipmentCount('POST'),1);assert.equal(await db.marketCommercialHandover.count(),0);
 assert.equal((await cdek.requestDocument(admin,id,'waybill')).waybill,'READY_TO_CHECK');
 assert.equal((await cdek.requestDocument(admin,id,'barcode')).barcode,'READY_TO_CHECK');
 assert.match((await cdek.document(admin,id,'waybill')).toString('ascii'),/^%PDF/);
 const stockReq={warehouseId:wh.id,tracking:forward(id).cdek_number,physicalTransferred:true,requestKey:randomUUID()};
 await assert.rejects(refunds.prepareCancellation(admin,id,{requestKey:randomUUID(),reason:'CUSTOMER_CANCEL'}),status(409));
 await assert.rejects(cdek.confirmDispatch(admin,id,stockReq),status(409));
 assert.deepEqual(await inventory(),{onHand:10,reserved:2});
 await pause(5);state(forward(id),'RECEIVED_AT_SHIPMENT_WAREHOUSE');
 assert.equal((await cdek.confirmDispatch(admin,id,stockReq)).state,'DISPATCHED');
 assert.equal((await restarted.confirmDispatch(admin,id,stockReq)).state,'DISPATCHED');
 assert.equal((await restarted.dispatchReadback(admin,id,stockReq.requestKey)).result,'RECORDED');
 assert.equal((await restarted.dispatchReadback(otherAdmin,id,stockReq.requestKey)).result,'NOT_OBSERVED');
 await assert.rejects(restarted.confirmDispatch(otherAdmin,id,stockReq),status(409));
 assert.equal(await db.marketStockMovement.count({where:{operationKey:id,kind:'COURIER_SEND'}}),1);
 assert.deepEqual(await inventory(),{onHand:8,reserved:0});assert.equal(await db.marketCommercialHandover.count(),0);
 assert.equal((await buyers.detail(buyer,id)).fulfillmentStatus,'IN_DELIVERY');
 const transfer=await operator.detail(admin,id);
 assert.equal(transfer.stock.code,'CARRIER_TRANSFERRED');assert.equal(transfer.stock.reservedUnits,0);
 assert.equal(transfer.stock.carrierTransferredUnits,2);assert.equal(transfer.stock.issuedUnits,0);
 assert.equal(transfer.fulfillment.issuedAt,null);assert.equal((await actions.actions(admin,id)).settlementDispatch,false);
 assert.equal((await actions.actions(admin,id)).cancelBeforeIssue,false);
 await queueMatches(id,0);
 assert.deepEqual(x.provider.writeCalls,['/v3/payments']);
 await pause(5);state(forward(id),'DELIVERED');
 const originalCdekPostCount=shipmentCount('POST'),beforePoll=calls.length;
 assert.deepEqual(await cdek.reconcileDue(),{checked:0,review:0});
 assert.equal(calls.length,beforePoll,'disabled tracking worker makes no calls');
 env.USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED='true';
 const workerEnv={...env,USD_MARKET_COMMERCIAL_RECOVERY_ENABLED:'true',USD_YK_LIVE_SECRET:undefined};
 const workerLeft=new MarketCommercialRecoveryWorker(db,core,fulfillment,refunds,{env:workerEnv,carrier:cdek});
 const workerRight=new MarketCommercialRecoveryWorker(db,core,fulfillment,refunds,{env:workerEnv,carrier:restarted});
 // Physical operator is no longer active; carrier observation works as the
 // internal service without reusing or reconstructing user authority.
 await db.user.update({where:{id:admin.sub},data:{isActive:false}});
 try{
  const polling=await Promise.all([workerLeft.runOnce(),workerRight.runOnce()]);
  assert.equal(polling.reduce((n,r)=>n+r.carrierChecked,0),1,'parallel workers claim the same shipment only once');
  assert.ok(polling.every(r=>r.carrierReview===0&&r.attempted===0),'no financial provider calls or carrier ambiguity');
 }finally{await db.user.update({where:{id:admin.sub},data:{isActive:true}});}
 assert.equal(shipmentCount('POST'),originalCdekPostCount);
 assert.deepEqual(await cdek.reconcileDue(),{checked:0,review:0});
 assert.equal((await cdek.summary(admin,id)).state,'DELIVERED');
 assert.equal((await buyers.detail(buyer,id)).fulfillmentStatus,'DELIVERED');
 const h=await db.marketCommercialHandover.findFirstOrThrow({where:{orderId:id}});
 assert.equal((await operator.detail(admin,id)).stock.code,'ISSUED');
 assert.equal((await actions.actions(admin,id)).settlementDispatch,true);
 await queueMatches(id,1);
 assert.equal((await fulfillment.dispatchSettlement(admin,id,h.id,x.provider.adapter)).fiscalState,'REGISTERED');
 await queueMatches(id,0);
 const delivered=await actions.actions(admin,id);
 assert.equal(delivered.orderLines[0].returnableQuantity,2);assert.equal(delivered.returnIntake,false); // requires dedicated carrier reverse flow
 assert.equal(delivered.settlementDispatch,false);
 assert.deepEqual(x.provider.writeCalls,['/v3/payments','/v3/receipts']);
 assert.equal((await buyers.detail(buyer,id)).settlementStatus,'REGISTERED');
 assert.equal(await db.marketStockMovement.count({where:{operationKey:id,kind:'COURIER_SEND'}}),1);
 console.log('PASS paid+receipt, quote repricing block, lost CREATE recovery, label read, physical shipment exact replay, no premature settlement, duplicate-safe GET-only tracking worker, delivered buyer projection and registered fiscal settlement');

 const y=await create(1),yid=y.order.id;await cdek.assemble(admin,yid,packed(y.order));await cdek.submit(admin,yid);
 loseDelete=true;
 assert.equal((await cdek.cancel(admin,yid)).state,'CANCELLATION_CHECK');
 await assert.rejects(refunds.prepareCancellation(admin,yid,{requestKey:randomUUID(),reason:'CUSTOMER_CANCEL'}),status(409));
 const beforeDelete=calls.filter(c=>c.method==='DELETE').length;
 await pause(10);state(forward(yid),'REMOVED');
 assert.equal((await restarted.cancel(admin,yid)).confirmedRemoval,true);
 assert.equal(calls.filter(c=>c.method==='DELETE').length,beforeDelete);
 const input={requestKey:randomUUID(),reason:'CUSTOMER_CANCEL'};
 const pre=await refunds.prepareCancellation(admin,yid,input);
 assert.equal(pre.state,'PREPARED');assert.equal(pre.amountMinor,148935);
 assert.equal((await refunds.prepareCancellation(admin,yid,input)).id,pre.id);
 assert.deepEqual(await inventory(),{onHand:8,reserved:1});
 console.log('PASS lost DELETE never retried, GET from known UUID after 404 reference, fresh terminal carrier removal required, payment refund intent does not mutate reserved stock');

 await pause(5);const returned=makeReverse(forward(id),1,'CUSTOMER_RETURN');
 const ret={requestKey:randomUUID(),warehouseId:wh.id,reverseTracking:returned.cdek_number,physicalReceived:true,
  reason:'CUSTOMER_RETURN',lines:[{lineId:x.order.lines[0].id,quantity:1}]};
 await assert.rejects(refunds.intakeCourier(admin,id,{...ret,lines:[{...ret.lines[0],quantity:2}]},cdek),status(409));
 assert.equal(await db.marketCommercialCdekReturn.count(),0);
 const refund=await refunds.intakeCourier(admin,id,ret,cdek);
 assert.equal(refund.kind,'POST_ISSUE_RETURN');assert.equal(refund.amountMinor,100000);
 assert.equal((await refunds.intakeCourier(admin,id,ret,restarted)).id,refund.id);
 await assert.rejects(refunds.intakeCourier(admin,id,{...ret,requestKey:randomUUID()},cdek),status(409));
 assert.equal(await db.marketStockMovement.count({where:{operationKey:refund.id,kind:'QUARANTINE'}}),1);
 assert.equal((await actions.actions(admin,id)).refunds.find(r=>r.id===refund.id).dispatch,true);
 assert.equal((await actions.actions(admin,id)).orderLines[0].returnableQuantity,1);
 assert.equal((await refunds.dispatch(admin,id,refund.id,x.provider.adapter)).state,'REGISTERED');
 assert.deepEqual((await actions.actions(admin,id)).refunds.find(r=>r.id===refund.id).dispositionLines,
  [{lineId:ret.lines[0].lineId,skuCode:sku.code,quantity:1}]);
 await queueMatches(id,1);
 assert.equal((await refunds.disposition(admin,id,refund.id,ret.lines[0].lineId,{requestKey:randomUUID(),action:'RESTOCK'})).disposition,'RESTOCK');
 const settledReturn=await operator.detail(admin,id);
 assert.equal(settledReturn.refund.code,'PARTIAL_REGISTERED');
 assert.ok(!JSON.stringify(settledReturn).includes(returned.cdek_number),'reverse tracking leaked in generic order view');
 await queueMatches(id,0);
 assert.deepEqual(await inventory(),{onHand:9,reserved:1});
 console.log('PASS linked reverse tracking, mismatch/reuse/replay guards, exact quarantine, partial refund registered and restock only after fiscal evidence');

 const z=await create(2),zid=z.order.id;await cdek.assemble(admin,zid,packed(z.order));await cdek.submit(admin,zid);
 await pause(5);state(forward(zid),'RECEIVED_AT_SHIPMENT_WAREHOUSE');
 await cdek.confirmDispatch(admin,zid,{warehouseId:wh.id,requestKey:randomUUID(),tracking:forward(zid).cdek_number,physicalTransferred:true});
 loseReturnRequest=true;
 assert.equal((await cdek.requestRefusal(admin,zid)).refusalRequested,true);
 assert.equal((await restarted.requestRefusal(admin,zid)).refusalRequested,true);
 assert.equal(calls.filter(c=>c.method==='POST'&&c.path.endsWith('/refusal')).length,1);
 assert.equal(await db.marketCommercialCdekReturn.count({where:{orderId:zid}}),0);
 await pause(5);state(forward(zid),'NOT_DELIVERED');await cdek.reconcile(admin,zid);
 assert.equal(await db.marketCommercialHandover.count({where:{orderId:zid}}),0);
 assert.equal((await actions.actions(admin,zid)).orderLines[0].returnableQuantity,2);
 assert.ok((await operator.detail(admin,zid)).reconciliation.some(r=>r.code==='CARRIER_REVIEW'));
 await queueMatches(zid,1);
 await assert.rejects(refunds.prepareCancellation(admin,zid,{requestKey:randomUUID(),reason:'CUSTOMER_CANCEL'}),status(409));
 await pause(5);const refusal=makeReverse(forward(zid),2,'REFUSAL_RETURN');
 const received=await refunds.intakeCourier(admin,zid,{requestKey:randomUUID(),warehouseId:wh.id,reverseTracking:refusal.cdek_number,physicalReceived:true,
  reason:'REFUSAL',lines:[{lineId:z.order.lines[0].id,quantity:2}]},cdek);
 assert.equal(received.amountMinor,248935);assert.equal(received.kind,'PRE_ISSUE_FULL');
 assert.equal((await actions.actions(admin,zid)).refunds.find(r=>r.id===received.id).dispatch,true);
 assert.equal((await refunds.dispatch(admin,zid,received.id,z.provider.adapter)).state,'REGISTERED');
 const refused=await operator.detail(admin,zid);
 assert.equal(refused.stock.code,'CARRIER_TRANSFERRED');assert.equal(refused.stock.issuedUnits,0);
 assert.equal(refused.fulfillment.code,'CLOSED');assert.equal(refused.refund.code,'FULL_REGISTERED');
 assert.equal(refused.refund.physical.quarantinedUnits,2);
 assert.deepEqual((await actions.actions(admin,zid)).refunds.find(r=>r.id===received.id).dispositionLineIds,[z.order.lines[0].id]);
 assert.deepEqual(refused.reconciliation.map(r=>r.code),['RETURN_DISPOSITION']);await queueMatches(zid,1);
 assert.deepEqual(await inventory(),{onHand:7,reserved:1});
 assert.equal(await db.marketStockMovement.count({where:{operationKey:received.id,kind:'RELEASE'}}),0);
 assert.equal((await refunds.disposition(admin,zid,received.id,z.order.lines[0].id,{requestKey:randomUUID(),action:'SCRAP'})).disposition,'SCRAP');
 await queueMatches(zid,0);
 assert.deepEqual((await operator.detail(admin,zid)).reconciliation,[]);
 console.log('PASS operator actions and reconciliation queue agree with actual carrier transit, buyer delivery, partial return and refused full return.');
 console.log('PASS refused parcel must be carrier-linked and physically received in full; prepayment refunded once with no second release or fictitious buyer delivery');
 assert.equal((await cdek.summary(admin,zid)).refusalRequested,true);
 const w=await create(1),wid=w.order.id;
 await cdek.assemble(admin,wid,packed(w.order));await cdek.submit(admin,wid);
 await pause(5);state(forward(wid),'RECEIVED_AT_SHIPMENT_WAREHOUSE');
 await cdek.confirmDispatch(admin,wid,{warehouseId:wh.id,requestKey:randomUUID(),tracking:forward(wid).cdek_number,physicalTransferred:true});
 await pause(5);state(forward(wid),'DELIVERED');await cdek.reconcile(admin,wid);
 const whandover=await db.marketCommercialHandover.findFirstOrThrow({where:{orderId:wid}});
 assert.equal((await fulfillment.dispatchSettlement(admin,wid,whandover.id,w.provider.adapter)).fiscalState,'REGISTERED');
 assert.equal((await cdek.operatorView(admin,wid)).actions.requestFullCustomerReturn,true);
 await assert.rejects(cdek.requestFullCustomerReturn(buyer,wid),status(403));
 const externalId=randomUUID();forward(wid).related.push({type:'return_order',uuid:externalId,cdek_number:'9123456789'});
 await assert.rejects(cdek.requestFullCustomerReturn(admin,wid),status(409));
 assert.equal(await db.marketCommercialCdekReturnRequest.count({where:{orderId:wid}}),0);
 forward(wid).related=[];
 assert.equal((await cdek.requestFullCustomerReturn(admin,wid)).clientReturnRequested,true);
 assert.equal((await restarted.requestFullCustomerReturn(admin,wid)).clientReturnRequested,true);
 assert.equal(calls.filter(c=>c.method==='POST'&&c.path.endsWith('/clientReturn')).length,1);
 assert.equal(await db.marketCommercialCdekReturn.count({where:{orderId:wid}}),0);
 console.log('PASS authorized documented refusal/clientReturn POST at most once, approved tariff, existing related return blocks POST, acknowledgement not treated as physical or fiscal proof');

}finally{await db.$disconnect();}
