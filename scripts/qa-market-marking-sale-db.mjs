/** Disposable migrated PG18 only. Never real marks, credentials, data or network. */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MarketMarkingService} from '../backend/src/market/market-marking.service.ts';
import {MarketMarkedReceiptService} from '../backend/src/market/market-marked-receipt.ts';
import {MarketMarkedSaleCheckService} from '../backend/src/market/market-marked-sale-check.service.ts';
import {MarketSkuFiscalService} from '../backend/src/market/market-sku-fiscal.service.ts';
import {AtolMarkedCashRegister} from '../backend/src/market/provider-live/yookassa-marking.ts';
import {parseLightIndustryMark,assertCommercialMarkingEligibility} from '../backend/src/market/market-marking-policy.ts';

const url=new URL(process.env.USD_MARKET_MARKED_SALE_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');assert.equal(url.hostname,'127.0.0.1');assert.ok(['5432','55268'].includes(url.port));
assert.equal(url.pathname,'/usd_market_marking_sale_test');assert.equal(url.search,'');
Object.assign(process.env,{NODE_ENV:'production',USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_COMMERCIAL_ENABLED:'true',USD_YK_LIVE_ENABLED:'true'});
for(const key of ['USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED','USD_CDEK_ORDER_PREVIEW'])delete process.env[key];
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg'),db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const key=randomBytes(32),admin={sub:'mark-sale-admin',role:'ADMIN'},other={sub:'mark-sale-other',role:'ADMIN'},buyer={sub:'mark-sale-buyer',role:'PARTICIPANT'};
const warehouseId='mark-sale-warehouse',skuId='mark-sale-shirt',gtin='00000000000017',unitMinor=159900;
const code=n=>'01'+gtin+'21'+'FIXTURE'+String(n).padStart(6,'0')+'\x1d91TEST\x1d92'+'x'.repeat(44);
const codes=[1,2,3,4,5,6,7,8,9].map(code);
const config={shopId:'1001000',secret:'live_fixture_mark_sale_unused',provider:'atol',env:'PRODUCTION',protocol:'USD_ATOL_TS_PIOT_FFD12_V1',policyVersion:'approved-v1',
 registeredFfd:'1.2',mode:'payment_then_receipt',registerRef:'fixture-doc-registered',piotRef:'fixture-piot-review',acceptanceRef:'fixture-acceptance',
 warehouseId,sellerInn:'7707083893',fiscalStorageNumber:'9288000100115785',taxSystemCode:1,timezone:4};
let behavior='ALLOWED',owner=true,providerDelay,sharedId,piotIdByCode=new Map();
const calls=[];
const register=new AtolMarkedCashRegister(config,async(href,init)=>{
 assert.equal(new URL(href).origin,'https://api.yookassa.ru');
 if(href.endsWith('/me'))return Response.json({account_id:config.shopId,itn:config.sellerInn,status:'enabled',test:false,fiscalization:{enabled:true,provider:'atol'}});
 assert.ok(href.endsWith('/mark_code_verifications'));assert.equal(init.method,'POST');
 const id=init.headers['Idempotence-Key'],wire=JSON.parse(init.body),item=wire.items[0];
 calls.push({id,wire:JSON.stringify(wire)});
 if(providerDelay)await providerDelay();
 if(behavior==='LOST')return Response.json({message:'Internal Server Error'},{status:500});
 const now=Date.now(),decoded=Buffer.from(item.mark_code_info.gs_1m,'base64').toString('ascii');
 if(!piotIdByCode.has(decoded))piotIdByCode.set(decoded,randomUUID());
 return Response.json({id:sharedId??'mcc-'+randomUUID(),status:'succeeded',created_at:new Date(now).toISOString(),
  items:[{...item,result:behavior==='PROHIBITED'?{decision:'prohibited',error:'mark_code_not_found'}:
   {decision:'allowed',verification_details:{request_id:piotIdByCode.get(decoded),request_timestamp:String(now)}}}]});
});
const ownership={source:'CHZ',environment:'PRODUCTION',matchesOwner:inn=>inn===config.sellerInn,
 async readStockStatus(raw){const mark=parseLightIndustryMark(raw);return {identityHash:mark.identityHash,codeHash:mark.codeHash,externalState:'IN_CIRCULATION',
  cryptoChecked:true,cryptoVerified:true,ownedByParticipant:owner,observedAt:new Date(),reference:'fixture'};}};
const svc=new MarketMarkedSaleCheckService(db,{register,ownership,storageKey:key});
const marking=new MarketMarkingService(db,{encryptionKey:key});
const fiscal=new MarketSkuFiscalService(db);
const status=n=>e=>e.getStatus?.()===n;
const noIssue=()=>db.$transaction(async tx=>({
 stock:await tx.marketInventory.findMany({select:{onHand:true,reserved:true}}),
 movements:await tx.marketStockMovement.count(),handovers:await tx.marketCommercialHandover.count(),
 claims:await tx.marketMarkedUnitClaim.count(),receipts:await tx.marketCommercialFiscalReceipt.count(),
}));
async function paid(inventoryId,changes={},quantity=1){
 return db.$transaction(async tx=>{
  const now=new Date(),paymentId=randomUUID(),snapshotDigest='e'.repeat(64),total=unitMinor*quantity;
  const stock=await tx.marketInventory.update({where:{id:inventoryId},data:{reserved:{increment:quantity}}});
  const order=await tx.marketCommercialOrder.create({data:{ownerId:buyer.sub,warehouseId,warehouseLabel:'Fixture',receivingMethod:'PICKUP',locationLabel:'Fixture',
   requestKey:randomUUID(),requestDigest:'0'.repeat(64),state:'FUNDS_CONFIRMED',goodsMinor:total,feeMinor:0,totalMinor:total,createdAt:now,
   expiresAt:new Date(now.getTime()+3600_000),paidAt:now,lines:{create:{inventoryId,skuCode:'SHIRT',title:'Fixture shirt',variant:'M',priceMinor:unitMinor,quantity,subtotalMinor:total}},
   paymentIntent:{create:{requestKey:randomUUID(),shopId:config.shopId,fiscalPolicyHash:register.policyHash,
    snapshotDigest,snapshotCipher:'NOT_A_CHARGED_ORDER_FIXTURE',amountMinor:total,currency:'RUB',providerId:paymentId,
    dispatchState:'CLAIMED',dispatchClaimId:randomUUID(),claimedAt:now,observedAt:now,state:'VERIFIED_PAID',...changes}}},include:{lines:true}});
  const receipt=await tx.marketCommercialFiscalReceipt.create({data:{orderId:order.id,kind:'PREPAYMENT',shopId:config.shopId,paymentId,providerReceiptId:'rt-'+randomUUID(),
   snapshotDigest,amountMinor:total,registeredAt:now,fiscalStorageNumber:config.fiscalStorageNumber,
   fiscalDocumentNumber:String(await tx.marketCommercialOrder.count()),fiscalAttribute:'1234567890',reportedTaxSystemCode:1}});
  await tx.marketCommercialFulfillment.create({data:{orderId:order.id,checkedAt:now,prepaymentState:'REGISTERED',prepaymentReceiptId:receipt.id}});
  const movement=await tx.marketStockMovement.create({data:{inventoryId,kind:'RESERVE',reason:'Isolated prepaid marked order fixture',
   reservedDelta:quantity,onHandAfter:stock.onHand,reservedAfter:stock.reserved}});
  await tx.marketCommercialStockLink.create({data:{lineId:order.lines[0].id,kind:'RESERVE',movementId:movement.id}});
  return order;
 });
}
try{
 assert.equal(Number((await db.$queryRaw`SHOW server_version_num`)[0].server_version_num)>=180000,true);
 assert.equal(await db.marketSku.count(),0);assert.equal(await db.marketMarkedSaleCheck.count(),0);
 await db.user.createMany({data:[admin,other,buyer].map(u=>({id:u.sub,role:u.role,email:u.sub+'@example.invalid',passwordHash:'never-used',isActive:true,emailVerifiedAt:new Date()}))});
 await db.marketWarehouse.create({data:{id:warehouseId,name:'Fixture warehouse',isActive:true}});
 await db.marketSupplier.create({data:{id:'fixture-supplier',name:'Fixture supplier',nameKey:'fixture supplier',isActive:true}});
 await db.marketProduct.create({data:{id:'mark-sale-product',title:'Fixture shirt',category:'CLOTHING',isActive:true}});
 await db.marketSku.create({data:{id:skuId,code:'SHIRT',variant:'M',productId:'mark-sale-product',priceMinor:unitMinor,isActive:true}});
 await marking.approve(admin,{skuId,decision:'REQUIRED',tnVed:'6109100000',gtin,evidenceRef:'Fixture classification',requestKey:randomUUID()});
 await fiscal.approve(admin,{skuId,vatCode:1,policyVersion:config.policyVersion,evidenceRef:'Fixture VAT',requestKey:randomUUID()},config.policyVersion);
 const receiptPort={source:'CHZ',environment:'PRODUCTION',read:async({externalDocumentId,scopeHash})=>({externalDocumentId,scopeHash,ownershipTransferAccepted:true,observedAt:new Date()})};
 await new MarketMarkedReceiptService(db,key,receiptPort).post(admin,{receipt:{warehouseId,supplierId:'fixture-supplier',receivedOn:'2026-12-26',batchCode:'FIXTURE-SALE',
  requestKey:randomUUID(),lines:[{skuId,quantity:codes.length,unitCostMinor:49000}]},externalDocumentId:'fixture-accepted-upd',markedLines:[{skuId,codes}]});
 const [{inventoryId}]=await db.marketMarkedUnit.findMany();
 const [first,second,third,wrongMerchant]=[
  await paid(inventoryId),await paid(inventoryId),await paid(inventoryId),await paid(inventoryId,{fiscalPolicyHash:'1'.repeat(64)})
 ];
 const [u0,u1,u2,u3,u4,u5,u6,u7,u8]=await Promise.all(codes.map(raw=>marking.lookup(admin,raw)));
 const check=(order,unit,markCode)=>({lineId:order.lines[0].id,unitId:unit.id,markCode,requestKey:randomUUID()});
 const a=check(first,u0,codes[0]),b=check(second,u1,codes[1]),c=check(third,u2,codes[2]);
 await assert.rejects(svc.verify(admin,a),status(503));assert.equal(calls.length,0);
 process.env.USD_MARKET_ACCEPTED_MARKED_POLICY_HASH=register.policyHash;
 await assert.rejects(svc.verify(buyer,a),status(403));
 await assert.rejects(svc.verify(admin,check(wrongMerchant,u4,codes[4])),status(409));
 await assert.rejects(svc.verify(admin,{...a,markCode:codes[3]}),status(409));
 assert.equal(calls.length,0);
 const start=await noIssue();
 let inFlight,release;
 const notify=new Promise(r=>{inFlight=r;}),hold=new Promise(r=>{release=r;});
 providerDelay=async()=>{inFlight();await hold;};
 const kickoff=svc.verify(admin,a);await notify;
 const pending=await svc.verify(admin,a);assert.equal(pending.state,'PENDING');assert.equal(pending.canRetry,false);
 await assert.rejects(svc.verify(admin,check(first,u3,codes[3])),status(409)); // exact one unit quantity
 await assert.rejects(svc.verify(admin,{...a,requestKey:randomUUID(),lineId:second.lines[0].id}),status(409)); // cannot double-authorize a physical unit
 assert.equal(calls.length,1);release();providerDelay=undefined;
 const allowed=await kickoff;assert.equal(allowed.state,'ALLOWED');assert.deepEqual(await svc.verify(admin,a),allowed);
 await assert.rejects(svc.reconcile(other,a.requestKey),status(404));
 assert.equal(calls.length,1);
 const sealed=await db.$transaction(tx=>svc.privateReceiptItem(tx,admin,a.requestKey));
 assert.equal(sealed.payment_subject,'marked');assert.equal(sealed.payment_mode,'full_payment');assert.equal(sealed.quantity,1);
 assert.equal(sealed.mark_code_info.gs_1m,Buffer.from(codes[0]).toString('base64'));
 assert.match(sealed.payment_subject_industry_details[0].value,/^UUID=[a-f0-9-]+&Time=\d{13}$/);
 assert.ok(!JSON.stringify(allowed).includes(codes[0])&&!JSON.stringify(allowed).includes('piot'));
 // Planning remains a distinct closed boundary even with an ALLOWED check.
 const planInput={requestKey:randomUUID(),orderId:first.id,checkKeys:[a.requestKey]};
 delete process.env.USD_MARKET_ACCEPTED_MARKED_SETTLEMENT_PLAN_POLICY_HASH;
 await assert.rejects(svc.prepareSettlementPlan(admin,planInput),status(503));
 process.env.USD_MARKET_ACCEPTED_MARKED_SETTLEMENT_PLAN_POLICY_HASH=register.policyHash;
 await assert.rejects(svc.prepareSettlementPlan(buyer,planInput),status(403));
 const plan=await svc.prepareSettlementPlan(admin,planInput);
 assert.equal(plan.state,'PLAN_READY');assert.equal(plan.canDispatch,false);assert.equal(plan.canIssue,false);
 assert.equal(plan.unitCount,1);assert.equal(plan.totalMinor,unitMinor);assert.equal(plan.orderId,first.id);
 assert.ok(!JSON.stringify(plan).includes(codes[0])&&!JSON.stringify(plan).includes('piot')&&!JSON.stringify(plan).includes('mcc-'));
 assert.deepEqual(await svc.prepareSettlementPlan(admin,planInput),plan);
 await assert.rejects(svc.prepareSettlementPlan(other,planInput),status(404));
 await assert.rejects(svc.prepareSettlementPlan(admin,{...planInput,requestKey:randomUUID()}),status(409));
 await assert.rejects(svc.prepareSettlementPlan(admin,{...planInput,checkKeys:[]}),status(400));
 assert.equal(calls.length,1);
 const persisted=await db.marketMarkedSaleCheck.findUnique({where:{requestKey:a.requestKey}});
 assert.ok(!JSON.stringify(persisted).includes('FIXTURE')&&!JSON.stringify(persisted).includes(config.secret));
 assert.equal(persisted.state,'ALLOWED');
 // No database update can mark an incomplete response ALLOWED.
 await assert.rejects(db.marketMarkedSaleCheck.update({where:{requestKey:a.requestKey},data:{piotRequestId:null}}));
 behavior='LOST';
 const lost=await svc.verify(admin,b);assert.equal(lost.state,'RETRY');assert.equal(lost.canRetry,false);assert.equal((await svc.reconcile(admin,b.requestKey)).canRetry,false);
 assert.equal(calls.length,2);
 // Age only disposable clock evidence. Same provider operation, order, mark and price on recovery.
 const now=Date.now(),offset=new Date(now-32_000);
 await db.marketMarkedSaleCheck.update({where:{requestKey:b.requestKey},data:{createdAt:offset,attemptedAt:offset}});
 behavior='ALLOWED';
 const lostRetry=await svc.reconcile(admin,b.requestKey);assert.equal(lostRetry.state,'ALLOWED');
 assert.deepEqual(calls[2],calls[1]);assert.equal((await db.marketMarkedSaleCheck.findUnique({where:{requestKey:b.requestKey}})).attempts,2);
 sharedId=persisted.providerId;
 assert.equal((await svc.verify(admin,c)).state,'REVIEW'); // a provider ID can never be reused for a different mark
 assert.equal(calls.length,4);sharedId=undefined;
 const denied=check(third,u3,codes[3]);owner=false;
 assert.equal((await svc.verify(admin,denied)).state,'REVIEW');assert.equal(calls.length,4); // no POST when ownership is contradictory
 await assert.rejects(db.$transaction(tx=>svc.privateReceiptItem(tx,admin,denied.requestKey)),status(409));
 // A changed physical position revision invalidates even authenticated former evidence.
 await db.marketMarkedUnitPosition.update({where:{unitId:u0.id},data:{revision:{increment:1}}});
 await assert.rejects(db.$transaction(tx=>svc.privateReceiptItem(tx,admin,a.requestKey)),status(409));
 assert.equal((await svc.prepareSettlementPlan(admin,planInput)).state,'REVIEW');
 await assert.rejects(db.$transaction(tx=>assertCommercialMarkingEligibility(tx,[skuId])),status(409));
 assert.deepEqual(await noIssue(),start);
 // A two-unit order cannot be sealed with a subset, duplicate or wrong-order check.
 const multi=await paid(inventoryId,{},2);owner=true;
 const m1=check(multi,u5,codes[5]),m2=check(multi,u6,codes[6]);
 assert.equal((await svc.verify(admin,m1)).state,'ALLOWED');
 assert.equal((await svc.verify(admin,m2)).state,'ALLOWED');
 const multiInput={requestKey:randomUUID(),orderId:multi.id,checkKeys:[m2.requestKey,m1.requestKey]};
 await assert.rejects(svc.prepareSettlementPlan(admin,{...multiInput,checkKeys:[m1.requestKey]}),status(409));
 await assert.rejects(svc.prepareSettlementPlan(admin,{...multiInput,checkKeys:[m1.requestKey,m1.requestKey]}),status(400));
 await assert.rejects(svc.prepareSettlementPlan(admin,{...multiInput,checkKeys:[m1.requestKey,b.requestKey]}),status(409));
 const beforeMulti=await noIssue(),callCount=calls.length;
 const [winner,repeat]=await Promise.all([svc.prepareSettlementPlan(admin,multiInput),svc.prepareSettlementPlan(admin,{...multiInput,checkKeys:[m1.requestKey,m2.requestKey]})]);
 assert.deepEqual(winner,repeat);assert.equal(winner.state,'PLAN_READY');assert.equal(winner.unitCount,2);assert.equal(winner.totalMinor,unitMinor*2);
 const alternate={...multiInput,requestKey:randomUUID()};
 await assert.rejects(svc.prepareSettlementPlan(admin,alternate),status(409));
 const stored=await db.marketMarkedSettlementPlan.findUniqueOrThrow({where:{requestKey:multiInput.requestKey},include:{units:true}});
 assert.equal(stored.units.length,2);assert.ok(!JSON.stringify(stored).includes(codes[5])&&!JSON.stringify(stored).includes(codes[6]));
 assert.deepEqual(await noIssue(),beforeMulti); assert.equal(calls.length,callCount);
 // The unique link survives expiry. The remaining validity window is the earliest proof, not another sixty seconds from planning.
 const nearExpiry=new Date(Date.now()-58_000);
 await db.marketMarkedSaleCheck.update({where:{requestKey:b.requestKey},data:{createdAt:nearExpiry,attemptedAt:nearExpiry,
  observedAt:nearExpiry,piotRequestTimestamp:nearExpiry}});
 const expiring={requestKey:randomUUID(),orderId:second.id,checkKeys:[b.requestKey]};
 const expiringPlan=await svc.prepareSettlementPlan(admin,expiring);
 assert.equal(expiringPlan.state,'PLAN_READY');assert.ok(new Date(expiringPlan.expiresAt).getTime()-Date.now()<2500);
 await assert.rejects(db.marketMarkedSettlementPlanUnit.create({data:{checkKey:b.requestKey,planKey:multiInput.requestKey}}));
 await new Promise(resolve=>setTimeout(resolve,2200));
 assert.equal((await svc.prepareSettlementPlan(admin,expiring)).state,'EXPIRED');
 await assert.rejects(svc.prepareSettlementPlan(admin,{...expiring,requestKey:randomUUID()}),status(409));
 assert.deepEqual(await noIssue(),beforeMulti);assert.equal(calls.length,callCount);
 await db.user.update({where:{id:admin.sub},data:{isActive:false}});
 await assert.rejects(svc.prepareSettlementPlan(admin,multiInput),status(403));
 console.log('Market retail marking: exact evidence, actor, stock, price, fiscal and provider custody; lost check reply safely replayed with same key; no charges, stock release or fiscal write');
}finally{await db.$disconnect();}
