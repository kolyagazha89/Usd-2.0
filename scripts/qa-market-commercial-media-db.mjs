// Actual commercial catalogue/media access against a fresh disposable PG18.
// Storage reads are intercepted in-process; no provider, S3 account or real data.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MediaTargetType} from '../backend/src/media/media-target-type.ts';
import {MediaService} from '../backend/src/media/media.service.ts';
import {MediaController} from '../backend/src/media/media.controller.ts';
import {MarketCommercialCatalogService} from '../backend/src/market/market-commercial-catalog.service.ts';
import {MarketCommercialLaunchAuthority,commercialAcceptanceContract} from '../backend/src/market/market-commercial-launch-authority.ts';
import {MarketSkuFiscalService} from '../backend/src/market/market-sku-fiscal.service.ts';
import {MarketMarkingService} from '../backend/src/market/market-marking.service.ts';
import {deliveryEnv} from './qa-market-commercial-delivery-fixture.mjs';
const url=new URL(process.env.USD_MARKET_COMMERCIAL_MEDIA_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');assert.equal(url.hostname,'127.0.0.1');assert.ok(['5432','54963'].includes(url.port));
assert.equal(url.pathname,'/usd_market_commercial_media_test');assert.equal(url.search,'');
const env={...deliveryEnv(),USD_CDEK_LIVE_SHIPMENTS_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',
 USD_YK_LIVE_SHOP_ID:'123456',USD_YK_LIVE_SECRET:'live_fixtureOnlySecret123',USD_YK_LIVE_FISCAL_PROVIDER:'yoo_receipt',
 USD_YK_LIVE_TAX_SYSTEM_CODE:'1',USD_YK_LIVE_POLICY_VERSION:'fixture-approved-v1',USD_YK_LIVE_DELIVERY_VAT_CODE:'2',
 USD_MARKET_PAYMENT_SNAPSHOT_KEY:Buffer.alloc(32,7).toString('base64url'),USD_MARKET_ACCEPTED_CONTRACT:commercialAcceptanceContract,
 USD_MARKET_ACCEPTED_MERCHANT_POLICY:'fixture-approved-v1',USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:'fixture-reader-accepted',USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:'fixture-ledger-accepted',USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:'fixture-approved-v1',USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',USD_MARKET_COMMERCIAL_RECOVERY_ENABLED:'true',USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION:'fixture-approved-v1',USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION:'fixture-approved-v1',USD_CDEK_LIVE_CLIENT_RETURN_POLICY_VERSION:'fixture-approved-v1',USD_CDEK_LIVE_CLIENT_RETURN_TARIFF:'139',USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED:'true',
 USD_VENUE_LAN_MODE:'false',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'false',USD_SYNTHETIC_CANDIDATE:'false',USD_MARKET_SYNTHETIC_OFFLINE_ENABLED:'false',
 USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'false',USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED:'false',USD_CDEK_ORDER_PREVIEW:'false'};
Object.assign(process.env,env);
const require=createRequire(new URL('../backend/package.json',import.meta.url));const {PrismaPg}=require('@prisma/adapter-pg');
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const catalog=new MarketCommercialCatalogService(db,new MarketCommercialLaunchAuthority(db));
const media=new MediaService(db),controller=new MediaController(media),fiscal=new MarketSkuFiscalService(db),marking=new MarketMarkingService(db);
const actor={sub:'media-fixture-admin',role:'ADMIN'},version=env.USD_YK_LIVE_POLICY_VERSION;
const policy={catalogTitle:'USD',catalogIntro:'',storefrontPaused:false,reserveMinutes:5,paymentProvider:'YOOKASSA'};
const status=n=>e=>e.getStatus?.()===n;
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64');
const storageReads=[];media.readStoredMedia=async key=>{storageReads.push(key);return png;};
const create=async title=>db.marketProduct.create({data:{title,description:'Fixture only',category:'ACCESSORIES',isActive:true}});
const sku=async(product,color)=>db.marketSku.create({data:{productId:product.id,code:'PHOTO-'+randomUUID().toUpperCase(),variant:color+' · M',color,size:'M',priceMinor:10000,isActive:true}});
async function approve(s){
 await marking.approve(actor,{skuId:s.id,decision:'NOT_REQUIRED',tnVed:'9999999999',requestKey:randomUUID(),evidenceRef:'Synthetic fixture only'});
 await fiscal.approve(actor,{skuId:s.id,vatCode:1,policyVersion:version,requestKey:randomUUID(),evidenceRef:'Synthetic fixture only'},version);
}
const upload=async(product,options={})=>db.mediaUpload.create({data:{userId:actor.sub,targetType:'SITE_ASSET',targetId:`market-product-${product.id}-${randomUUID()}`,objectKey:'fixture-only-'+randomUUID(),contentType:'image/png',tokenHash:randomUUID(),expiresAt:new Date(Date.now()+60_000),completedAt:new Date(),...options}});
const colorPhoto=async(product,color,asset)=>db.marketProductColorMedia.create({data:{productId:product.id,colorKey:color.toLowerCase(),displayColor:color,photoUploadId:asset.id}});
const cover=(product,asset)=>db.marketProduct.update({where:{id:product.id},data:{coverUploadId:asset?.id??null}});
const get=asset=>media.getPublicMediaFile(MediaTargetType.SITE_ASSET,asset.targetId);
async function unavailable(asset){const before=storageReads.length;await assert.rejects(get(asset),status(404));assert.equal(storageReads.length,before,'unapproved photo must not read storage');}
try{
 const [{version:dbVersion}]=await db.$queryRaw`SELECT version()`;assert.match(dbVersion,/PostgreSQL 18\./);
 assert.equal(await db.marketSku.count(),0);assert.equal(await db.mediaUpload.count(),0);
 const settings={branding:{},homepage:{},stream:{},liveResults:{},navigation:{featureControls:{marketPilot:true}},contacts:{},social:{},seo:{},legal:{},footer:{},registration:{},market:policy};
 await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',...settings},update:settings});
 await db.user.create({data:{id:actor.sub,role:'ADMIN',email:'media@example.invalid',passwordHash:'never-used',emailVerifiedAt:new Date(),isActive:true}});
 const p=await create('Fixture published item'),unapproved=await create('Fixture unapproved item');
 const blue=await sku(p,'Blue'),red=await sku(p,'Red');await sku(unapproved,'Red');await approve(blue);
 const artwork=await upload(p),bluePhoto=await upload(p),redPhoto=await upload(p),hidden=await upload(unapproved),unlinked=await upload(p),draft=await upload(p,{completedAt:null}),wrongMime=await upload(p,{contentType:'text/html'});
 await cover(p,artwork);await colorPhoto(p,'Blue',bluePhoto);await colorPhoto(p,'Red',redPhoto);await cover(unapproved,hidden);
 const product=await catalog.product(p.id);
 assert.deepEqual(product.variants.map(row=>row.id),[blue.id]);assert.equal(product.coverAssetId,artwork.targetId);
 assert.deepEqual(product.colorMedia.map(row=>row.photoAssetId),[bluePhoto.targetId]);
 assert.deepEqual(await get(artwork),{body:png,contentType:'image/png'});assert.deepEqual(await get(bluePhoto),{body:png,contentType:'image/png'});
 for(const a of [redPhoto,hidden,unlinked,draft,wrongMime])await unavailable(a);
 // The public controller must not cache either an admitted image or a withdrawn 404.
 const headers={};let sent=null;const response={setHeader:(name,value)=>headers[name]=value,send:value=>{sent=value}};
 await controller.publicFile(MediaTargetType.SITE_ASSET,bluePhoto.targetId,response);
 assert.equal(headers['Cache-Control'],'no-store');assert.equal(headers['Content-Type'],'image/png');assert.deepEqual(sent,png);
 sent=null;delete headers['Cache-Control'];await assert.rejects(controller.publicFile(MediaTargetType.SITE_ASSET,redPhoto.targetId,response),status(404));
 assert.equal(headers['Cache-Control'],'no-store');assert.equal(sent,null);
 // A linked unfinished or unsupported-content upload must stay private even with an eligible SKU.
 await cover(p,draft);await unavailable(draft);await cover(p,wrongMime);await unavailable(wrongMime);await cover(p,artwork);
 // SKU archival and product/approval changes revoke immediately, not just on catalogue navigation.
 await db.marketSku.update({where:{id:blue.id},data:{isActive:false}});await unavailable(artwork);await unavailable(bluePhoto);
 await db.marketSku.update({where:{id:blue.id},data:{isActive:true}});assert.deepEqual(await get(bluePhoto),{body:png,contentType:'image/png'});
 await db.marketProduct.update({where:{id:p.id},data:{title:'Changed documentary facts'}});await unavailable(artwork);await unavailable(bluePhoto);
 await db.marketProduct.update({where:{id:p.id},data:{title:'Fixture published item'}});
 // Stock-only prep, CMS pause, CDEK/policy admission withdrawal, historic commerce with stock off and synthetic isolation cannot leak media.
 for(const flags of [{USD_MARKET_ACCEPTED_CONTRACT:'usd-commercial-v1'},{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF:''},{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:''},{USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF:env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF},{USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION:'obsolete'},{USD_MARKET_STOCK_OPERATIONS_ENABLED:'false'},{USD_CDEK_LIVE_SHIPMENTS_ENABLED:'false'},{USD_SYNTHETIC_CANDIDATE:'true'}]){
  Object.assign(process.env,flags);await unavailable(artwork);await unavailable(bluePhoto);Object.assign(process.env,env);
 }
 await db.siteSettings.update({where:{id:'default'},data:{market:{...policy,storefrontPaused:true}}});await unavailable(artwork);await unavailable(bluePhoto);
 await db.siteSettings.update({where:{id:'default'},data:{market:policy,navigation:{featureControls:{marketPilot:false}}}});await unavailable(artwork);
 assert.ok(storageReads.every(key=>key===artwork.objectKey||key===bluePhoto.objectKey));assert.ok(storageReads.length>=4);
 console.log('Commercial public media: exact eligible cover and matching-color SKU, no-store, hidden SKU/product, stale documentary facts, unlinked/draft/wrong MIME, CMS/flags and stock-only closure verified against PG18.');
}finally{await db.$disconnect();}
