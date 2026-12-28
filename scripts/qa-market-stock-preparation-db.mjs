// Local, disposable DB only. Exercises real-mode authorization without enabling the shop or any provider.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MediaService} from '../backend/src/media/media.service.ts';
import {MarketReservationService} from '../backend/src/market/market-reservation.service.ts';
import {MarketController} from '../backend/src/market/market.controller.ts';
import {SiteSettingsService} from '../backend/src/site-settings/site-settings.service.ts';
import {MarketCatalogService} from '../backend/src/market/market-catalog.service.ts';
import {MarketReceivingService} from '../backend/src/market/market-receiving.service.ts';
import {MarketTransferDocumentService} from '../backend/src/market/market-transfer-document.service.ts';
import {MarketCountService} from '../backend/src/market/market-count.service.ts';
import {MarketReportService} from '../backend/src/market/market-report.service.ts';
import {MarketVariantImportService} from '../backend/src/market/market-variant-import.service.ts';
import {MarketStockAdminController} from '../backend/src/market/market-stock-admin.controller.ts';
import {requireMarketSandbox} from '../backend/src/market/market-sandbox.service.ts';
const url=new URL(process.env.USD_MARKET_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.hostname,'127.0.0.1');assert.equal(url.protocol,'postgresql:');assert.ok(['5432','54932'].includes(url.port));assert.equal(url.pathname,'/usd_market_stock_preparation_test');assert.equal(url.search,'');
Object.assign(process.env,{USD_MARKET_PILOT_ENABLED:'false',USD_VENUE_LAN_MODE:'false',USD_SYNTHETIC_CANDIDATE:'false',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'false',USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED:'false',USD_MARKET_SYNTHETIC_OFFLINE_ENABLED:'false',USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'false'});
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const cat=new MarketCatalogService(db),receipt=new MarketReceivingService(db),transfer=new MarketTransferDocumentService(db),counts=new MarketCountService(db),report=new MarketReportService(db),imports=new MarketVariantImportService(db);
const ctrl=new MarketStockAdminController(receipt,counts,transfer,report,imports);
const admin={sub:'stock-prep-operator',role:'ADMIN'},req={user:admin},buyer={user:{sub:'fixture-buyer',role:'PARTICIPANT'}},status=n=>e=>e.getStatus?.()===n;
try{
 assert.equal(await db.marketSku.count(),0,'fixture must start empty');
 const settings={branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{marketPilot:false}},contacts:{},social:{},seo:{},legal:{},footer:{},registration:{}};
 await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',...settings},update:{navigation:settings.navigation}});
 await db.user.create({data:{id:admin.sub,role:'ADMIN',email:'stock-prep@example.invalid',passwordHash:'never-used'}});
 delete process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED;
 await assert.rejects(ctrl.receiptQueue(req),status(404));await assert.rejects(cat.manage(admin),status(404));
 process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED='true';
 assert.equal(await cat.enabled(),false);assert.throws(requireMarketSandbox,status(404));
 await assert.rejects(ctrl.receiptQueue(buyer),status(403));await assert.rejects(cat.manage(buyer.user),status(403));
 const from=await cat.addWarehouse(admin,{name:'Склад A',pickupNote:'',isActive:true}),to=await cat.addWarehouse(admin,{name:'Склад B',pickupNote:'',isActive:true});
 const {id:productId}=await cat.addProduct(admin,{title:'Футболка',description:'Цвет и размер',category:'CLOTHING',isActive:true});
 // Private photo reads are tested on actual DB metadata without contacting any object store.
 const media=new MediaService(db),photo='market-product-'+productId+'-'+randomUUID();
 await db.mediaUpload.create({data:{userId:admin.sub,targetType:'SITE_ASSET',targetId:photo,objectKey:'fixture/stock/photo',contentType:'image/jpeg',tokenHash:randomUUID(),expiresAt:new Date(),completedAt:new Date()}});
 const reads=[];media.readStoredMedia=async key=>{reads.push(key);return Buffer.from('local fixture')};
 await cat.cover(admin,productId,photo);
 assert.equal((await media.getPrivateMediaFile(admin.sub,'ADMIN','SITE_ASSET',photo)).body.toString(),'local fixture');
 await assert.rejects(media.getPrivateMediaFile(buyer.user.sub,'PARTICIPANT','SITE_ASSET',photo),status(403));
 await assert.rejects(media.getPublicMediaFile('SITE_ASSET',photo),status(404));
 assert.deepEqual(reads,['fixture/stock/photo']);
 const {id:supplierId}=await ctrl.createSupplier(req,{name:'Поставщик',isActive:true});
 const csv='SKU;Вариант;Штрихкод;Цена_коп;Активен\nPREP-A;Белый M;;150000;1';
 const plan=await ctrl.previewVariantCsv(req,productId,{csv});
 await ctrl.commitVariantCsv(req,productId,{csv,revision:plan.revision,appendOnly:true});assert.match((await ctrl.exportVariantCsv(req,productId)).csv,/PREP-A/);
 const item=(await cat.manage(admin,undefined,productId)).products[0];const skuId=item.variants[0].id;
 await assert.rejects(cat.adjust(admin,{warehouseId:from.id,skuId,delta:1,reason:'legacy',requestKey:randomUUID()}),status(404));
 const doc={supplierId,warehouseId:from.id,batchCode:'СТ-001',receivedOn:'2026-01-01',requestKey:randomUUID(),lines:[{skuId,quantity:8,unitCostMinor:60000}]};
 const first=await ctrl.postReceiptDocument(req,doc);assert.equal(first.totalQuantity,8);
 assert.equal((await ctrl.submittedReceiptDocument(req,doc.requestKey)).document.id,first.id);assert.equal((await ctrl.postReceiptDocument(req,doc)).id,first.id);
 await assert.rejects(receipt.receiveDocument(admin,doc),status(404));await assert.rejects(transfer.queue(admin),status(404));await assert.rejects(counts.load(admin,skuId,from.id),status(404));
 const sent=await ctrl.dispatchTransferDocument(req,{requestKey:randomUUID(),reason:'Пополнение B',fromId:from.id,toId:to.id,lines:[{skuId,quantity:3}]});
 const arrived=await ctrl.postTransferDocumentOperation(req,sent.documentId,{requestKey:randomUUID(),kind:'RECEIVE',reason:'Принято на B',lines:[{lineId:sent.lines[0].lineId,quantity:3}]});
 assert.equal(arrived.lines[0].remainingAfter,0);assert.equal((await ctrl.transferDocumentDetail(req,sent.documentId)).state,'CLOSED');
 const {stock}=await ctrl.countSheet(req,to.id,skuId);
 assert.equal(stock.onHand,3);const count={inventoryId:stock.id,version:stock.version,expectedOnHand:3,expectedReserved:0,countedOnHand:2,requestKey:randomUUID(),reason:'Недостача после пересчёта'};
 await ctrl.recordCount(req,count);await ctrl.recordCount(req,count);
 assert.equal((await ctrl.countSheet(req,from.id,skuId)).stock.onHand,5);assert.equal((await ctrl.countSheet(req,to.id,skuId)).stock.onHand,2);
 assert.equal((await ctrl.stockReport(req)).simulation,false);assert.equal((await ctrl.stockJournal(req)).simulation,false);
 assert.equal((await db.marketStockMovement.findFirst({where:{kind:'LOT_RECEIVE'}})).reason,'Приход партии СТ-001');
 assert.equal(await db.marketOrder.count(),0);assert.deepEqual(await cat.catalog(),{enabled:false,items:[],hasMore:false});await assert.rejects(cat.product(productId),status(404));
 // Two genuinely committed old holds: one will expire, the other stays open for its owner.
 // ON/OFF transitions here only affect this disposable process and its own loopback database.
 delete process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED;
 const cmsPilot=enabled=>db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{marketPilot:enabled}}}});
 await cmsPilot(true);
 await db.user.create({data:{id:buyer.user.sub,role:'PARTICIPANT',email:'buyer@example.invalid',passwordHash:'never-used'}});
 const svc=new MarketReservationService(db),publicApi=new MarketController(cat,svc),cms=new SiteSettingsService(db);
 const order=key=>({warehouseId:from.id,requestKey:key,items:[{skuId,quantity:1}],quotedTotalMinor:150000,receivingMethod:'PICKUP'});
 const firstOrder=order(randomUUID()),legacy=await svc.reserve(buyer.user,firstOrder),expire=await svc.reserve(buyer.user,order(randomUUID()));
 assert.equal(legacy.state,'HELD');assert.equal(expire.state,'HELD');
 await cmsPilot(false);
 process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED='true';
 await cmsPilot(true); // Simulate an operator enabling the pilot after private prep has started.
 const snapshot=async()=>({orders:await db.marketOrder.count(),ledger:await db.marketStockMovement.count(),stock:(await ctrl.countSheet(req,from.id,skuId)).stock});
 const before=await snapshot();assert.equal(before.orders,2);assert.equal(before.stock.reserved,2);assert.equal(before.stock.onHand,5);
 await assert.rejects(svc.reserve(buyer.user,order(randomUUID())),status(409));
 assert.deepEqual(await snapshot(),before,'denied new reserve must not create an order, change balances or journal');
 assert.deepEqual(await publicApi.status(),{enabled:true,stockOperations:true,storefrontOpen:false,sandbox:false});
 assert.equal((await cms.getPublic('site')).settings.market.storefrontPaused,true);
 assert.deepEqual(await cat.catalog(),{enabled:false,items:[],hasMore:false});
 await assert.rejects(cat.product(productId),status(404));assert.deepEqual(await cat.points(),[]);
 await assert.rejects(svc.receivingOptions(skuId+':1'),status(409));
 await assert.rejects(media.getPublicMediaFile('SITE_ASSET',photo),status(404));
 assert.equal((await cat.manage(admin,undefined,productId)).products[0].id,productId);
 assert.equal((await ctrl.submittedReceiptDocument(req,doc.requestKey)).document.id,first.id);
 assert.equal((await svc.reserve(buyer.user,firstOrder)).id,legacy.id); // read-only retry
 assert.equal((await svc.detail(buyer.user,legacy.id)).state,'HELD');await assert.rejects(svc.detail(admin,legacy.id),status(404));
 assert.deepEqual(await snapshot(),before,'receipt replay and private readback must not create or alter legacy reservations');
 await db.marketOrder.update({where:{id:expire.id},data:{expiresAt:new Date(Date.now()-60_000)}});
 await svc.expireDue();await svc.expireDue();
 assert.equal((await svc.detail(buyer.user,expire.id)).state,'EXPIRED');assert.equal((await svc.detail(buyer.user,legacy.id)).state,'HELD');
 assert.equal((await ctrl.countSheet(req,from.id,skuId)).stock.reserved,1);
 assert.equal((await svc.cancel(buyer.user,legacy.id)).state,'CANCELLED');
 assert.equal((await ctrl.countSheet(req,from.id,skuId)).stock.reserved,0);
 assert.equal(await db.marketStockMovement.count({where:{kind:'RELEASE'}}),2);
 assert.equal((await snapshot()).stock.onHand,5);assert.equal(await db.marketOrder.count(),2);
 // A label cannot silently refer to different merchandise after warehouse use.
 const usedEdit={code:'PREP-A',variant:'Белый M',barcode:null,priceMinor:150000,isActive:true};
 const beforeEdit=await snapshot();
 const identityLocked=e=>e.getStatus?.()===409&&e.getResponse?.().code==='MARKET_SKU_IDENTITY_LOCKED';
 await assert.rejects(cat.editSku(admin,skuId,{...usedEdit,variant:'Белый XL'}),identityLocked);
 await cat.editSku(admin,skuId,{...usedEdit,variant:'белый   Ｍ',priceMinor:151000});
 assert.equal((await cat.lookupSku(admin,'sku','PREP-A')).sku.priceMinor,151000);
 assert.deepEqual(await snapshot(),beforeEdit,'SKU edit must not change reserve, journal or inventory version');

 const race=await cat.addSku(admin,productId,{code:'PREP-RACE',variant:'Чёрный · M',color:'Чёрный',size:'M',priceMinor:150000,isActive:true});
 const raceCsv='SKU;Вариант;Штрихкод;Цена_коп;Активен\nPREP-NEW;Белый S;;150000;1\nPREP-RACE;Чёрный · XL;;150000;1';
 const racePreview=await ctrl.previewVariantCsv(req,productId,{csv:raceCsv});
 assert.equal(racePreview.summary.update,1);
 let announce,release;
 const receiptWritten=new Promise(resolve=>{announce=resolve});
 const commitReceipt=new Promise(resolve=>{release=resolve});
 const heldReceiver=new MarketReceivingService({$transaction:(run,options)=>db.$transaction(async tx=>{
  const result=await run(tx);
  announce();
  await commitReceipt;
  return result;
 },options)});
 const receiving=heldReceiver.receiveDocument(admin,{...doc,batchCode:'СТ-RACE',requestKey:randomUUID(),
  lines:[{skuId:race.id,quantity:8,unitCostMinor:60000}]},'stock');
 let importResult;
 try{
  await Promise.race([receiptWritten,receiving.then(()=>{throw Error('receipt committed before race was armed')})]);
  importResult=ctrl.commitVariantCsv(req,productId,{csv:raceCsv,revision:racePreview.revision}).then(value=>({value}),error=>({error}));
  let blocked=false;
  for(let tries=0;tries<100;tries++){
   const [probe]=await db.$queryRaw`SELECT EXISTS (SELECT 1 FROM pg_stat_activity
    WHERE pid<>pg_backend_pid() AND datname=current_database() AND wait_event_type='Lock'
    AND query LIKE '%FROM "MarketSku"%' AND query LIKE '%FOR UPDATE%') AS blocked`;
   if(probe.blocked){blocked=true;break;}
   await new Promise(resolve=>setTimeout(resolve,20));
  }
  assert.ok(blocked,'SKU import must wait for the real first-receipt transaction');
 }finally{
  release();
  await receiving;
 }
 const importOutcome=await importResult;
 assert.ok(identityLocked(importOutcome.error),'stale preview cannot rename a just-received SKU');
 assert.equal((await ctrl.previewVariantCsv(req,productId,{csv:raceCsv})).summary.conflicts,1);
 assert.equal(await db.marketSku.count({where:{code:'PREP-NEW'}}),0,'conflicting import must be fully atomic');
 assert.equal((await cat.lookupSku(admin,'sku',race.code)).sku.size,'M');
 assert.equal((await ctrl.countSheet(req,from.id,race.id)).stock.onHand,8);
 await assert.rejects(cat.editSku(admin,race.id,{code:race.code,variant:'Чёрный · XL',color:'Чёрный',size:'XL',priceMinor:150000,isActive:true}),identityLocked);
 const priceCsv='SKU;Вариант;Штрихкод;Цена_коп;Активен\nPREP-RACE;Чёрный · M;;155000;1';
 const pricePreview=await ctrl.previewVariantCsv(req,productId,{csv:priceCsv});
 assert.equal(pricePreview.summary.update,1);
 await ctrl.commitVariantCsv(req,productId,{csv:priceCsv,revision:pricePreview.revision});
 assert.equal((await cat.lookupSku(admin,'sku',race.code)).sku.priceMinor,155000);
 console.log('PASS: used SKU identity survives edit, count, transfer and concurrent first receipt + CSV; valid display/price updates remain available.');
 process.env.USD_SYNTHETIC_CANDIDATE='true';process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='true';process.env.USD_MARKET_PILOT_ENABLED='true';
 await assert.rejects(ctrl.receiptQueue(req),status(404));await assert.rejects(receipt.queue(admin),status(404));assert.throws(requireMarketSandbox,status(404));
 assert.deepEqual(await cat.catalog(),{enabled:false,items:[],hasMore:false});await assert.rejects(svc.reserve(buyer.user,order(randomUUID())),status(409));
 process.env.USD_VENUE_LAN_MODE='true';await assert.rejects(ctrl.stockReport(req),status(404));assert.equal(await db.marketOrder.count(),2);
 console.log('PASS: closed storefront + ADMIN stock route: CSV, receipt/replay, transfer/delivery, counted shortage, report/journal; 5+2 units left. CMS pilot on cannot open catalog, media, receiving or new holds. Old holds replay/readback/expiry/cancel preserved. Public, sandbox, buyer, mixed mode, LAN denied.');
}finally{await db.$disconnect();}
