// Disposable PG18 only; no provider HTTP, no live database or mutations by the read model.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient,Prisma} from '../backend/src/generated/prisma/client.ts';
import {MarketCommercialCatalogService,commercialSkuFactsSql} from '../backend/src/market/market-commercial-catalog.service.ts';
import {MarketCommercialLaunchAuthority,commercialAcceptanceContract} from '../backend/src/market/market-commercial-launch-authority.ts';
import {MarketCatalogService} from '../backend/src/market/market-catalog.service.ts';
import {MarketSkuFiscalService} from '../backend/src/market/market-sku-fiscal.service.ts';
import {MarketMarkingService} from '../backend/src/market/market-marking.service.ts';
import {markingFacts,markingSkuSelect} from '../backend/src/market/market-marking-policy.ts';
import {deliveryEnv} from './qa-market-commercial-delivery-fixture.mjs';

const url=new URL(process.env.USD_MARKET_COMMERCIAL_CATALOG_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.hostname,'127.0.0.1');assert.ok(['5432','54945'].includes(url.port));assert.equal(url.pathname,'/usd_market_commercial_catalog_test');assert.equal(url.search,'');
const env={...deliveryEnv(),USD_CDEK_LIVE_SHIPMENTS_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',
 USD_YK_LIVE_SHOP_ID:'123456',USD_YK_LIVE_SECRET:'live_fixtureOnlySecret123',USD_YK_LIVE_FISCAL_PROVIDER:'yoo_receipt',
 USD_YK_LIVE_TAX_SYSTEM_CODE:'1',USD_YK_LIVE_POLICY_VERSION:'fixture-approved-v1',USD_YK_LIVE_DELIVERY_VAT_CODE:'2',
 USD_MARKET_PAYMENT_SNAPSHOT_KEY:Buffer.alloc(32,7).toString('base64url'),USD_MARKET_ACCEPTED_CONTRACT:commercialAcceptanceContract,
 USD_MARKET_ACCEPTED_MERCHANT_POLICY:'fixture-approved-v1',USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:'fixture-reader-accepted',USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:'fixture-ledger-accepted',USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:'fixture-approved-v1',USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',USD_MARKET_COMMERCIAL_RECOVERY_ENABLED:'true',USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION:'fixture-approved-v1',USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION:'fixture-approved-v1',USD_CDEK_LIVE_CLIENT_RETURN_POLICY_VERSION:'fixture-approved-v1',USD_CDEK_LIVE_CLIENT_RETURN_TARIFF:'139',USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED:'true',USD_VENUE_LAN_MODE:'false',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'false',USD_SYNTHETIC_CANDIDATE:'false'};
Object.assign(process.env,env);
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const authority=new MarketCommercialLaunchAuthority(db,env),service=new MarketCommercialCatalogService(db,authority,env);
const legacy=new MarketCatalogService(db),fiscal=new MarketSkuFiscalService(db),marking=new MarketMarkingService(db);
const admin={sub:'catalog-admin',role:'ADMIN'},buyer={sub:'catalog-buyer',role:'PARTICIPANT'},inactive={sub:'catalog-inactive',role:'PARTICIPANT'};
const key=()=>randomUUID(),status=n=>error=>error.getStatus?.()===n;
const version=env.USD_YK_LIVE_POLICY_VERSION,basePolicy={catalogTitle:'USD',catalogIntro:'',storefrontPaused:false,reserveMinutes:5,paymentProvider:'YOOKASSA'};
const create=async(title,code,{variant='Standard',color=null,size=null,price=10000,category='ACCESSORIES'}={})=>{
 const product=await db.marketProduct.create({data:{title,category,description:'Synthetic fixture',isActive:true}});
 const sku=await db.marketSku.create({data:{productId:product.id,code,variant,color,size,priceMinor:price,isActive:true}});
 return {product,sku};
};
const approve=async skuId=>{
 const m=await marking.approve(admin,{skuId,decision:'NOT_REQUIRED',tnVed:'9999999999',requestKey:key(),evidenceRef:'Disposable fixture only'});
 const f=await fiscal.approve(admin,{skuId,requestKey:key(),vatCode:1,policyVersion:version,evidenceRef:'Disposable fixture only'},version);
 return {m,f};
};
const inventory=(sku,warehouse,onHand,reserved=0)=>db.marketInventory.create({data:{skuId:sku.id,warehouseId:warehouse.id,onHand,reserved}});
const profile=sku=>db.marketSkuShippingProfile.create({data:{skuId:sku.id,packageMode:'SEALED_UNIT',grossWeightGrams:700,lengthCm:21,widthCm:16,heightCm:4}});
const item=sku=>({skuId:sku.id,quantity:1,expectedPriceMinor:sku.priceMinor,...(sku.color?{expectedColor:sku.color,expectedSize:sku.size}:{})});
try{
 assert.equal(await db.marketSku.count(),0);
 await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{marketPilot:true}},contacts:{},social:{},seo:{},legal:{},footer:{},registration:{},market:basePolicy},
 update:{navigation:{featureControls:{marketPilot:true}},market:basePolicy}});
 await db.user.createMany({data:[admin,buyer,inactive].map(actor=>({id:actor.sub,role:actor.role,email:actor.sub+'@example.invalid',passwordHash:'never-used',emailVerifiedAt:new Date(),isActive:actor!==inactive}))});
 const [one,two,whole,privateOrigin,disabled]=await Promise.all(['A','B','C','D','Z'].map((name,index)=>db.marketWarehouse.create({data:{name,pickupNote:name+' pickup',isActive:index!==4}})));
 await db.marketWarehouseShippingOrigin.create({data:{warehouseId:whole.id,carrier:'CDEK',dispatchMode:'DROP_OFF',cityCode:255,pointCode:'ORG1'}});
 await db.marketWarehouseShippingOrigin.create({data:{warehouseId:privateOrigin.id,carrier:'CDEK',dispatchMode:'COURIER_PICKUP',cityCode:255,originAddress:'Private warehouse street, 42'}});
 const accent=await create('Ёлка «кавычки» \\ slash \n\t пробел  💙 \u2028\u2029','FISCAL-UNICODE',{variant:'тест "цитата" \\ \n\t\b\f\u0001'});
 const structured=await create('Красный аксессуар', 'FISCAL-RED',{variant:'红色 · M',color:'Красный "яркий"',size:'M'});
 const stale=await create('A stale','STALE');const unknown=await create('A unclassified','UNKNOWN');const old=await create('A wrong version','WRONG-VERSION');
 const archived=await create('A archived','ARCHIVED');
 await approve(accent.sku.id);await approve(structured.sku.id);await approve(stale.sku.id);await approve(old.sku.id);await approve(archived.sku.id);
 await db.marketProduct.update({where:{id:stale.product.id},data:{title:'A stale edited'}});
 await fiscal.approve(admin,{skuId:old.sku.id,requestKey:key(),vatCode:1,policyVersion:'obsolete-policy',evidenceRef:'Fixture old policy'},'obsolete-policy');
 await db.marketSku.update({where:{id:archived.sku.id},data:{isActive:false}});
 const marked=await create('A historically marked','MARKED');
 const sku=await db.marketSku.findUniqueOrThrow({where:{id:marked.sku.id},select:markingSkuSelect});
 // Simulate historical REQUIRED followed by a newer syntactically valid non-required
 // approval on a disposable DB, regardless of higher-level admin protection.
 await db.marketSkuMarkingApproval.create({data:{skuId:sku.id,decision:'REQUIRED',tnVed:'6109100000',gtin:'04601234567893',requestKey:key(),
  evidenceRef:'Synthetic historical fixture',factsHash:markingFacts(sku),revision:1,actorUserId:admin.sub}});
 const nonRequired=await db.marketSkuMarkingApproval.create({data:{skuId:sku.id,decision:'NOT_REQUIRED',tnVed:'9999999999',requestKey:key(),
  evidenceRef:'Synthetic replacement fixture',factsHash:markingFacts(sku),revision:2,actorUserId:admin.sub}});
 await fiscal.approve(admin,{skuId:sku.id,requestKey:key(),vatCode:1,policyVersion:version,evidenceRef:'Fixture'},version);
 assert.ok(nonRequired.id);
 for(const x of [stale,unknown,old,archived,marked])await inventory(x.sku,disabled,2);
 for(const x of [accent,structured]){
  await inventory(x.sku,whole,2);await inventory(x.sku,privateOrigin,2);await inventory(x.sku,disabled,10);
 }
 await inventory(accent.sku,one,3);await inventory(structured.sku,two,3);
 // Postgres and JS canonical documentary facts hash must be byte-identical,
 // including valid Unicode, JSON escapes, control characters, empty and null fields.
 const parity=await db.$queryRaw(Prisma.sql`SELECT s.id,${commercialSkuFactsSql} AS hash FROM "MarketSku" s JOIN "MarketProduct" p ON p.id=s."productId"`);
 for(const row of parity){const s=await db.marketSku.findUniqueOrThrow({where:{id:row.id},select:markingSkuSelect});assert.equal(row.hash,markingFacts(s));}
 assert.deepEqual(await service.status(),{enabled:true,storefrontOpen:true,commercial:true,sandbox:false});
 assert.deepEqual(await legacy.catalog(),{enabled:false,items:[],hasMore:false});
 for(const x of [stale,unknown,old,archived,marked])await assert.rejects(service.product(x.product.id),status(404));
 const before=await service.catalog();assert.equal(before.items.length,2);
 assert.ok(!JSON.stringify(before).match(/factsHash|vatCode|marker|markingApproval|evidenceRef|fiscalApproval|private.*address/i));
 const unicodeProduct=await service.product(accent.product.id);
 assert.equal(unicodeProduct.variants[0].id,accent.sku.id);
 assert.deepEqual(unicodeProduct.variants[0].points.map(x=>x.id).sort(),[one.id,whole.id,privateOrigin.id].sort());
 assert.deepEqual((await service.catalog('0','ACCESSORIES','FISCAL-UNICODE',one.id,'1')).items.map(x=>x.id),[accent.product.id]);
 assert.equal((await service.catalog('0','ACCESSORIES','FISCAL-UNICODE',two.id,'1')).items.length,0);
 assert.equal((await service.catalog('0','CLOTHING')).items.length,0);
 assert.deepEqual((await service.points()).map(x=>x.id).sort(),[one.id,two.id,whole.id,privateOrigin.id].sort());
 console.log('PASS documentary canonical SQL/JS parity (Unicode, escaping, whitespace, control, null); only eligible public SKU/points projection; legacy stock-preparation gate stays closed.');
 // Pagination must skip ineligible rows before slicing, not leave sparse/inaccurate pages.
 for(let index=0;index<23;index++){
  const x=await create('P '+String(index).padStart(2,'0'),'PAG-'+index);await approve(x.sku.id);
 }
 for(let index=0;index<5;index++)await create('AAA '+index,'HIDDEN-'+index);
 const first=await service.catalog('0'),second=await service.catalog('1');
 assert.equal(first.items.length,20);assert.equal(first.hasMore,true);
 assert.equal(second.items.length,5);assert.equal(second.hasMore,false);
 assert.equal(new Set([...first.items,...second.items].map(x=>x.id)).size,25);
 assert.equal((await service.catalog('0',undefined,undefined,undefined,'1')).items.length,2);
 console.log('PASS bounded exact eligible page/hasMore; ineligible variants cannot consume page slots.');
 const season=await db.season.create({data:{name:'Fixture',year:2900}});
 const stage=await db.stage.create({data:{seasonId:season.id,stageNumber:1,name:'Fixture event',date:new Date('2099-12-01T10:00:00Z'),status:'PUBLISHED'}});
 await db.siteSettings.update({where:{id:'default'},data:{market:{...basePolicy,eventPickup:{stageId:stage.id,warehouseId:whole.id}}}});
 const basket={items:[item(accent.sku),item(structured.sku)],quotedGoodsMinor:20000};
 const counters=async()=>({inventory:await db.marketInventory.findMany({orderBy:{id:'asc'}}),orders:await db.marketCommercialOrder.count(),movement:await db.marketStockMovement.count()});
 const start=await counters();
 let choices=await service.receivingOptions(buyer,basket);
 assert.deepEqual(choices.localOptions.filter(x=>x.method==='PICKUP').map(x=>x.warehouseId).sort(),[whole.id,privateOrigin.id].sort());
 assert.deepEqual(choices.localOptions.filter(x=>x.method==='EVENT'),[{method:'EVENT',warehouseId:whole.id,stageId:stage.id,label:stage.name}]);
 assert.deepEqual(choices.deliveryWarehouses,[]);
 await profile(accent.sku);await profile(structured.sku);
 choices=await service.receivingOptions(buyer,basket);
 assert.deepEqual(choices.deliveryWarehouses.map(x=>x.warehouseId),[whole.id]);
 assert.ok(!JSON.stringify(choices).includes('Private warehouse'));
 const withoutKey=new MarketCommercialCatalogService(db,authority,{...env,USD_CDEK_LIVE_DRAFT_ENCRYPTION_KEY:undefined});
 await assert.rejects(withoutKey.receivingOptions(buyer,basket),status(503));
 const withoutTariff=new MarketCommercialCatalogService(db,authority,{...env,USD_CDEK_LIVE_DROP_OFF_PVZ_TARIFF:undefined});
 await assert.rejects(withoutTariff.receivingOptions(buyer,basket),status(503));
 await assert.rejects(service.receivingOptions(buyer,{...basket,quotedGoodsMinor:19999}),status(409));
 await assert.rejects(service.receivingOptions(buyer,{...basket,items:[{...item(accent.sku),expectedPriceMinor:1},item(structured.sku)]}),status(409));
 await assert.rejects(service.receivingOptions(buyer,{...basket,items:[item(accent.sku),{...item(structured.sku),expectedColor:'Other'}]}),status(409));
 await assert.rejects(service.receivingOptions(buyer,{...basket,warehouseId:whole.id}),status(400));
 await assert.rejects(service.receivingOptions(inactive,basket),status(403));
 await assert.rejects(service.receivingOptions({...buyer,role:'ADMIN'},basket),status(403));
 const insufficient=await service.receivingOptions(buyer,{items:[{...item(accent.sku),quantity:3},item(structured.sku)],quotedGoodsMinor:40000});
 assert.deepEqual(insufficient,{localOptions:[],deliveryWarehouses:[]}); // stock cannot be combined between A and B
 await db.stage.update({where:{id:stage.id},data:{isDeleted:true}});
 assert.equal((await service.receivingOptions(buyer,basket)).localOptions.some(option=>option.method==='EVENT'),false);
 assert.deepEqual(await counters(),start);
 console.log('PASS whole-basket stock/price/size, exact event, measured CDEK package with server origin/tariffs/key, no private address or inventory/movement/hold mutation.');
 for(const flags of [
  {USD_MARKET_ACCEPTED_CONTRACT:'usd-commercial-v1'},
  {USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:undefined},
  {USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:undefined},
  {USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF},
  {USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:'obsolete'},
 ]){
  const unacceptedEnv={...env,...flags};
  const unaccepted=new MarketCommercialCatalogService(db,new MarketCommercialLaunchAuthority(db,unacceptedEnv),unacceptedEnv);
  assert.equal((await unaccepted.status()).enabled,false);assert.equal((await unaccepted.catalog()).enabled,false);
  assert.deepEqual(await unaccepted.points(),[]);await assert.rejects(unaccepted.product(accent.product.id),status(404));
  await assert.rejects(unaccepted.receivingOptions(buyer,basket),status(503));
 }
 assert.deepEqual(await counters(),start,'setup rejection must not change existing inventory, orders or movements');
 await db.siteSettings.update({where:{id:'default'},data:{market:{...basePolicy,storefrontPaused:true}}});
 assert.equal((await service.status()).enabled,false);
 assert.deepEqual(await service.points(),[]);assert.equal((await service.catalog()).enabled,false);
 await assert.rejects(service.receivingOptions(buyer,basket),status(503));
 console.log('PASS exact launch authority and actual CMS pause; public reads closed, buyer options denied.');
}finally{await db.$disconnect();}
