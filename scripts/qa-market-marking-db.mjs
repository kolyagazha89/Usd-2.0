/** Empty isolated PostgreSQL 18 fixture only. No live marked codes, account or provider call. */
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MarketMarkingService} from '../backend/src/market/market-marking.service.ts';
import {MarketReceivingService} from '../backend/src/market/market-receiving.service.ts';
import {MarketMarkedReceiptService} from '../backend/src/market/market-marked-receipt.ts';
import {MarketMarkedTransferService} from '../backend/src/market/market-marked-transfer.ts';
import {MarketTransferDocumentService} from '../backend/src/market/market-transfer-document.service.ts';
import {MarketWriteoffService} from '../backend/src/market/market-writeoff.service.ts';
import {MarketCountService} from '../backend/src/market/market-count.service.ts';
import {assertCommercialMarkingEligibility,assertOrdinaryStockHasNoMarkedUnits,assertProductionMarkedStockReady,parseLightIndustryMark} from '../backend/src/market/market-marking-policy.ts';
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');
const url=new URL(process.env.USD_MARKET_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');assert.equal(url.hostname,'127.0.0.1');assert.ok(['55269','5432'].includes(url.port));
assert.equal(url.pathname,'/usd_market_marking_test');assert.equal(url.search,'');
for(const key of ['USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED'])delete process.env[key];
process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED='true';
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})}),key=randomBytes(32);
const admin={sub:'marking-admin',role:'ADMIN'},other={sub:'marking-other',role:'ADMIN'},buyer={sub:'marking-buyer',role:'PARTICIPANT'};
const status=n=>e=>e.getStatus?.()===n;
// Unissued local numeric fixture and explicitly fake serial/proof, never a production GTIN or mark.
const gtin='00000000000017',gs='\x1d',code=n=>'01'+gtin+'21'+'FIXTURE'+String(n).padStart(6,'0')+gs+'91'+'TEST'+gs+'92'+'x'.repeat(44);
const codes=[code(1),code(2)],approval=(skuId,decision,extra={})=>({skuId,decision,requestKey:randomUUID(),evidenceRef:'SYNTHETIC DOCUMENT',
 tnVed:decision==='REQUIRED'?'6109100000':'6912000000',...(decision==='REQUIRED'?{gtin}:{}),...extra});
const receive=new MarketReceivingService(db),transfer=new MarketTransferDocumentService(db),writeoff=new MarketWriteoffService(db),counts=new MarketCountService(db);
let receiptAccepted=true,receiptReads=0;
const receiptPort={source:'EDO',environment:'FIXTURE',async read({externalDocumentId,scopeHash}){
 receiptReads++;return {externalDocumentId,scopeHash,ownershipTransferAccepted:receiptAccepted,observedAt:new Date()};
}};
const markedReceipt=new MarketMarkedReceiptService(db,key,receiptPort),markedTransfer=new MarketMarkedTransferService(db,key,receiptPort);
const receiptInput=(warehouseId,values,externalDocumentId='external-'+randomUUID(),skuId='shirt')=>({
 receipt:{warehouseId,supplierId:'supplier',batchCode:'BATCH-'+randomUUID().toUpperCase(),receivedOn:'2026-01-01',requestKey:randomUUID(),
 lines:[{skuId,quantity:values.length,unitCostMinor:4000}]},externalDocumentId,markedLines:[{skuId,codes:values}]});
const dispatchInput=(fromId,toId,values)=>({fromId,toId,requestKey:randomUUID(),reason:'Синтетическое перемещение',lines:[{skuId:'shirt',codes:values}]});
const intakeInput=(kind,lineId,values)=>({kind,requestKey:randomUUID(),reason:'Синтетическая приёмка',lines:[{lineId,codes:values}]});
let behavior='ALLOWED',holdKey='',releaseHold,notifyHeld,verifyCount=0;
let holdPromise,entered;
const port={source:'CHZ',environment:'FIXTURE',async verify({markCode,requestKey}){
 verifyCount++;
 const parsed=parseLightIndustryMark(markCode),decision=behavior;
 if(requestKey===holdKey){notifyHeld();await holdPromise}
 if(decision==='THROW')throw new Error('test transport unavailable');
 return {identityHash:decision==='MISMATCH'?'wrong':parsed.identityHash,codeHash:parsed.codeHash,decision:decision==='MISMATCH'?'ALLOWED':decision,
  externalState:decision==='PROHIBITED'?'BLOCKED':'IN_CIRCULATION',reference:'fixture-'+requestKey,observedAt:new Date()};
}};
const service=new MarketMarkingService(db,{encryptionKey:key,verification:port});
const noProvider=new MarketMarkingService(db,{encryptionKey:key});
const eligibility=ids=>db.$transaction(tx=>assertCommercialMarkingEligibility(tx,ids));
const ordinary=ids=>db.$transaction(tx=>assertOrdinaryStockHasNoMarkedUnits(tx,ids));
const snapshot=()=>db.marketInventory.findMany({select:{id:true,skuId:true,warehouseId:true,onHand:true,reserved:true},orderBy:{id:'asc'}});
async function fixtureOrder(inventoryId,warehouseId){
 // This synthetic paid projection exercises inventory custody only. The public
 // coordinator still rejects marked sales; this is intentionally not a usable fiscal snapshot.
 const observedAt=new Date();
 return db.$transaction(async tx=>{
  const stock=await tx.marketInventory.update({where:{id:inventoryId},data:{reserved:{increment:1}}});
  const order=await tx.marketCommercialOrder.create({data:{ownerId:buyer.sub,warehouseId,warehouseLabel:'Fixture',receivingMethod:'PICKUP',locationLabel:'Fixture',
   requestKey:randomUUID(),requestDigest:'0'.repeat(64),state:'FUNDS_CONFIRMED',goodsMinor:10000,feeMinor:0,totalMinor:10000,
   expiresAt:new Date(observedAt.getTime()+3600_000),paidAt:observedAt,lines:{create:{inventoryId,skuCode:'SHIRT',title:'Fixture',variant:'M',priceMinor:10000,quantity:1,subtotalMinor:10000}},
   paymentIntent:{create:{requestKey:randomUUID(),shopId:'0000',fiscalPolicyHash:'0'.repeat(64),snapshotDigest:'0'.repeat(64),snapshotCipher:'invalid-fixture-envelope',
    amountMinor:10000,currency:'RUB',dispatchState:'CLAIMED',dispatchClaimId:randomUUID(),claimedAt:observedAt,providerId:randomUUID(),observedAt,state:'VERIFIED_PAID'}}},select:{id:true,lines:{select:{id:true}}}});
  const movement=await tx.marketStockMovement.create({data:{inventoryId,kind:'RESERVE',reason:'Synthetic isolated reservation',reservedDelta:1,onHandAfter:stock.onHand,reservedAfter:stock.reserved},select:{id:true}});
  const lineId=order.lines[0].id;
  await tx.marketCommercialStockLink.create({data:{lineId,kind:'RESERVE',movementId:movement.id}});
  return lineId;
 });
}
try{
 assert.equal(await db.marketSku.count(),0,'requires an empty, disposable fixture');
 await db.user.createMany({data:[{id:admin.sub,email:'admin@example.invalid',passwordHash:'never-used',role:'ADMIN'},
  {id:other.sub,email:'other@example.invalid',passwordHash:'never-used',role:'ADMIN'},
  {id:buyer.sub,email:'buyer@example.invalid',passwordHash:'never-used',role:'PARTICIPANT'}]});
 await db.marketWarehouse.createMany({data:[{id:'warehouse-a',name:'First fixture',isActive:true},{id:'warehouse-b',name:'Second fixture',isActive:true}]});
 await db.marketSupplier.create({data:{id:'supplier',name:'Synthetic supplier',nameKey:'synthetic supplier',isActive:true}});
 await db.marketProduct.createMany({data:[{id:'clothes',title:'Synthetic T-shirt',category:'CLOTHING',isActive:true},{id:'nonmark',title:'Synthetic unmarked fixture',category:'ACCESSORIES',isActive:true}]});
 await db.marketSku.createMany({data:[{id:'shirt',code:'SHIRT',variant:'M',productId:'clothes',priceMinor:10000,isActive:true},
  {id:'shirt-l',code:'SHIRT-L',variant:'L',productId:'clothes',priceMinor:10000,isActive:true},
  {id:'cup',code:'CUP',variant:'fixture',productId:'nonmark',priceMinor:10000,isActive:true}]});
 await assert.rejects(eligibility(['shirt']),status(409));
 await assert.rejects(service.approve(buyer,approval('shirt','REQUIRED')),status(403));
 await assert.rejects(service.approve(admin,approval('shirt','NOT_REQUIRED',{tnVed:'6109100000'})),status(409));
 const explicit=approval('cup','NOT_REQUIRED');
 assert.deepEqual(await service.approve(admin,explicit),await service.approve(admin,explicit));
 await eligibility(['cup']);
 const classified=approval('shirt','REQUIRED');
 await service.approve(admin,classified);
 await assert.rejects(service.approve(admin,approval('shirt-l','REQUIRED')),status(409));
 await assert.rejects(eligibility(['shirt']),status(409));await assert.rejects(ordinary(['shirt']),status(409));await ordinary(['cup']);
 const firstInput=receiptInput('warehouse-a',codes);
 await assert.rejects(receive.receiveDocument(admin,firstInput.receipt,'stock'),status(409));
 await assert.rejects(markedReceipt.post(buyer,firstInput),status(403));
 receiptAccepted=false;await assert.rejects(markedReceipt.post(admin,firstInput),status(409));
 assert.equal(await db.marketReceiptDocument.count(),0);assert.equal(await db.marketInventory.count(),0);
 receiptAccepted=true;
 await assert.rejects(markedReceipt.post(admin,{...firstInput,markedLines:[{skuId:'shirt',codes:[codes[0]]}]}),status(409));
 await assert.rejects(markedReceipt.post(admin,{...firstInput,markedLines:[{skuId:'shirt',codes:[codes[0],codes[0]]}]}),status(409));
 const secondInput=receiptInput('warehouse-b',[...codes].reverse());
 const receiptRace=await Promise.allSettled([markedReceipt.post(admin,firstInput),markedReceipt.post(other,secondInput)]);
 assert.equal(receiptRace.filter(row=>row.status==='fulfilled').length,1);assert.equal(receiptRace.find(row=>row.status==='rejected').reason.getStatus(),409);
 assert.equal(await db.marketMarkedUnit.count(),2);assert.equal(await db.marketMarkedReceiptProof.count(),1);
 assert.equal(await db.marketReceiptDocument.count(),1);assert.equal(await db.marketInventory.count(),1);assert.equal(await db.marketStockMovement.count(),1);
 const accepted=receiptRace.find(row=>row.status==='fulfilled').value,winning=accepted.warehouseId===firstInput.receipt.warehouseId?firstInput:secondInput;
 let warehouseId=accepted.warehouseId,otherWarehouse=warehouseId==='warehouse-a'?'warehouse-b':'warehouse-a';
 const original=await db.marketInventory.findUnique({where:{skuId_warehouseId:{skuId:'shirt',warehouseId}}});
 assert.equal(original.onHand,2);
 const readsBefore=receiptReads;receiptAccepted=false;
 assert.deepEqual(await markedReceipt.post(admin,{...winning,markedLines:[{skuId:'shirt',codes:[...winning.markedLines[0].codes].reverse()}]}),accepted);
 assert.equal(readsBefore,receiptReads);
 await assert.rejects(markedReceipt.post(admin,{...winning,markedLines:[{skuId:'shirt',codes:[codes[0],codes[1].slice(0,-1)+'y']}]}),status(409));
 receiptAccepted=true;
 const unit=(await service.lookup(admin,codes[0])).id,unit2=(await service.lookup(admin,codes[1])).id;
 assert.equal(await service.lookup(admin,codes[0].slice(0,-1)+'y'),null);
 const found=JSON.stringify(await service.lookup(admin,codes[0]));assert.ok(!found.includes('FIXTURE000001')&&!found.includes('identityHash')&&!found.includes('encryptedCode'));
 assert.ok(!(await db.marketMarkedUnit.findUnique({where:{id:unit}})).encryptedCode.includes('FIXTURE'));
 const beforeBlocked=await snapshot();
 await assert.rejects(writeoff.post(admin,{warehouseId,reason:'Поштучное списание пока закрыто',requestKey:randomUUID(),lines:[{skuId:'shirt',quantity:1}]}),status(404));
 await assert.rejects(counts.record(admin,{inventoryId:original.id,version:original.updatedAt.toISOString(),expectedOnHand:2,expectedReserved:0,countedOnHand:1,reason:'Сверка',requestKey:randomUUID()},'stock'),status(409));
 await assert.rejects(transfer.dispatch(admin,{fromId:warehouseId,toId:otherWarehouse,reason:'Обычное перемещение',requestKey:randomUUID(),lines:[{skuId:'shirt',quantity:1}]},'stock'),status(409));
 assert.deepEqual(await snapshot(),beforeBlocked);
 // The same exact physical unit cannot enter two concurrent transfer documents.
 const sendA=dispatchInput(warehouseId,otherWarehouse,[codes[0]]),sendB=dispatchInput(warehouseId,otherWarehouse,[codes[0]]);
 const transferRace=await Promise.allSettled([markedTransfer.dispatch(admin,sendA),markedTransfer.dispatch(other,sendB)]);
 assert.equal(transferRace.filter(row=>row.status==='fulfilled').length,1);assert.equal(transferRace.find(row=>row.status==='rejected').reason.getStatus(),409);
 const sent=transferRace.find(row=>row.status==='fulfilled').value,sendInput=transferRace[0].status==='fulfilled'?sendA:sendB;
 const transferLine=sent.lines[0].lineId;
 assert.equal((await service.lookup(admin,codes[0])).position.transitLineId,transferLine);
 assert.equal((await service.lookup(admin,codes[0])).position.inventoryId,null);
 assert.deepEqual(await markedTransfer.dispatch(admin,sendInput),sent);
 await assert.rejects(markedTransfer.dispatch(admin,{...sendInput,lines:[{skuId:'shirt',codes:[codes[1]]}]}),status(409));
 await assert.rejects(transfer.postOperation(admin,sent.documentId,{kind:'RECEIVE',reason:'Обычная приёмка',requestKey:randomUUID(),lines:[{lineId:transferLine,quantity:1}]},'stock'),status(409));
 await assert.rejects(markedTransfer.intake(admin,sent.documentId,intakeInput('RECEIVE',transferLine,[codes[1]])),status(409));
 const incoming=intakeInput('RECEIVE',transferLine,[codes[0]]),intake=await markedTransfer.intake(admin,sent.documentId,incoming);
 assert.deepEqual(await markedTransfer.intake(admin,sent.documentId,incoming),intake);
 const destination=(await db.marketInventory.findUnique({where:{skuId_warehouseId:{skuId:'shirt',warehouseId:otherWarehouse}}})).id;
 assert.equal((await service.lookup(admin,codes[0])).position.inventoryId,destination);
 assert.equal((await service.lookup(admin,codes[0])).inventoryId,original.id,'immutable original receipt inventory');
 // A physical return of a transfer goes back to its dispatching location, not the initial receipt lot.
 const back=await markedTransfer.dispatch(admin,dispatchInput(otherWarehouse,warehouseId,[codes[0]]));
 await markedTransfer.intake(admin,back.documentId,intakeInput('RETURN',back.lines[0].lineId,[codes[0]]));
 assert.equal((await service.lookup(admin,codes[0])).position.inventoryId,destination);
 // Move remaining unit to destination; subsequent claim uses current inventory, not initial warehouse.
 const more=await markedTransfer.dispatch(admin,dispatchInput(warehouseId,otherWarehouse,[codes[1]]));
 await markedTransfer.intake(admin,more.documentId,intakeInput('RECEIVE',more.lines[0].lineId,[codes[1]]));
 const inventoryId=destination;warehouseId=otherWarehouse;
 assert.equal((await db.marketInventory.findUnique({where:{id:inventoryId}})).onHand,2);
 await assert.rejects(db.$transaction(tx=>assertProductionMarkedStockReady(tx,{skuId:'shirt',inventoryId,warehouseId,quantity:1})),status(409));
 assert.equal(await db.marketMarkedTransferEvent.count(),6);
 // An ordinary explicitly non-marked SKU still follows the standard receipt/transfer/writeoff paths.
 const cupReceipt={warehouseId:warehouseId==='warehouse-a'?'warehouse-b':'warehouse-a',supplierId:'supplier',batchCode:'CUP-TEST',receivedOn:'2026-01-01',requestKey:randomUUID(),lines:[{skuId:'cup',quantity:3,unitCostMinor:1000}]};
 await receive.receiveDocument(admin,cupReceipt,'stock');
 const cup=await db.marketInventory.findUnique({where:{skuId_warehouseId:{skuId:'cup',warehouseId:cupReceipt.warehouseId}}});
 const normalSend=await transfer.dispatch(admin,{fromId:cupReceipt.warehouseId,toId:warehouseId,reason:'Обычный товар',requestKey:randomUUID(),lines:[{skuId:'cup',quantity:1}]},'stock');
 await transfer.postOperation(admin,normalSend.documentId,{kind:'RECEIVE',reason:'Обычный товар принят',requestKey:randomUUID(),lines:[{lineId:normalSend.lines[0].lineId,quantity:1}]},'stock');
 await writeoff.post(admin,{warehouseId:cupReceipt.warehouseId,reason:'Повреждение',requestKey:randomUUID(),lines:[{skuId:'cup',quantity:1}]});
 await assert.rejects(noProvider.verify(admin,unit,randomUUID()),status(503));
 const first=await service.verify(admin,unit,randomUUID());assert.equal(first.decision,'ALLOWED');assert.equal(first.environment,'FIXTURE');
 const replayKey=randomUUID(),attempt=await service.verify(admin,unit,replayKey),calls=verifyCount;
 assert.deepEqual(await service.verify(admin,unit,replayKey),attempt);assert.equal(verifyCount,calls);
 behavior='MISMATCH';assert.equal((await service.verify(admin,unit,randomUUID())).decision,'UNKNOWN');
 behavior='THROW';assert.equal((await service.verify(admin,unit,randomUUID())).decision,'UNKNOWN');
 const line1=await fixtureOrder(inventoryId,warehouseId),line2=await fixtureOrder(inventoryId,warehouseId);
 const wrongLine=await fixtureOrder(cup.id,cupReceipt.warehouseId);
 behavior='ALLOWED';await service.verify(admin,unit,randomUUID());
 await assert.rejects(service.claim(admin,unit,wrongLine),status(409));
 behavior='THROW';await service.verify(admin,unit,randomUUID());
 await assert.rejects(service.claim(admin,unit,line1),status(409));
 // Older delayed ALLOWED evidence cannot resurrect a unit after newer prohibition.
 behavior='ALLOWED';holdKey=randomUUID();holdPromise=new Promise(r=>releaseHold=r);entered=new Promise(r=>notifyHeld=r);
 const delayed=service.verify(admin,unit,holdKey);
 await entered;
 behavior='PROHIBITED';const prohibited=await service.verify(admin,unit,randomUUID());assert.equal(prohibited.decision,'PROHIBITED');
 releaseHold();assert.equal((await delayed).decision,'ALLOWED');
 await assert.rejects(service.claim(admin,unit,line1),status(409));
 behavior='ALLOWED';await service.verify(admin,unit,randomUUID());await service.verify(admin,unit2,randomUUID());
 const claims=await Promise.allSettled([service.claim(admin,unit,line1),service.claim(other,unit,line2)]);
 assert.equal(claims.filter(row=>row.status==='fulfilled').length,1);assert.equal(claims.find(row=>row.status==='rejected').reason.getStatus(),409);
 const winner=claims.find(row=>row.status==='fulfilled').value;
 assert.deepEqual(await service.claim(admin,unit,winner.lineId),winner);
 await assert.rejects(service.claim(admin,unit2,winner.lineId),status(409));
 const remaining=winner.lineId===line1?line2:line1;
 await service.claim(admin,unit2,remaining);
 const live=new MarketMarkingService(db,{encryptionKey:key,verification:{...port,environment:'PRODUCTION'}});
 await assert.rejects(live.claim(admin,unit,winner.lineId),status(409));
 await assert.rejects(live.verify(admin,unit,randomUUID()),status(409));
 await assert.rejects(markedTransfer.dispatch(admin,dispatchInput(warehouseId,cupReceipt.warehouseId,[codes[0]])),status(409));
 assert.equal(await db.marketMarkedUnitClaim.count(),2);
 const stock=await db.marketInventory.findUnique({where:{id:inventoryId}});assert.equal(stock.onHand,2);assert.equal(stock.reserved,2);
 // Changes to the approved catalogue identity fail closed instead of inheriting stale classifications.
 await db.marketProduct.update({where:{id:'nonmark'},data:{title:'Changed synthetic title'}});
 await assert.rejects(eligibility(['cup']),status(409));await service.approve(admin,approval('cup','NOT_REQUIRED'));await eligibility(['cup']);
 console.log('PG18 marking: atomic verified receipt, duplicate race rollback, exact replay, ordinary writer guards, per-unit transit/intake/return, immutable origin, ordinary SKU regression, moved-unit claim, late evidence suppression and fixture isolation.');
} finally{await db.$disconnect()}
