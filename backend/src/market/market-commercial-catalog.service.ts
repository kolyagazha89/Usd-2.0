import {russianStageWhere} from '../common/sporting-scope';
import {BadRequestException,ConflictException,ForbiddenException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import type {PrismaService} from '../prisma/prisma.service';
import {commercialAdmissionAllowed,readLiveMerchantConfig} from './market-commercial-config';
import {commercialStorefrontNavigationOpen,hasCommercialOperatorAcceptance,MarketCommercialLaunchAuthority} from './market-commercial-launch-authority';
import {assertOrdinaryStockHasNoMarkedUnits} from './market-marking-policy';
import {loadCommercialFiscalClassifications} from './market-sku-fiscal.service';
import {commercialBasketDetails} from './market-commercial-order.service';
import {assertExpectedSkuAttributes,frozenSkuVariant,normalizedSkuOption} from './market-sku-attributes';
import {marketCurrency,maxUnitPriceMinor,orderPriceSnapshot} from './market-stock-policy';
import {marketKey,marketPilotEnabled} from './market-reservation.service';
import {commercialModePresent,readMarketStorefront,type MarketStorefront} from './market-storefront-policy';
import {colorMediaSelect,marketCatalogFilters,marketCatalogPageSize,projectMarketCatalogItem,projectMarketProduct,publicSelect} from './market-catalog.service';
import {commercialDeliverySourceReady} from './delivery/commercial-delivery-draft';
import {marketPhotoContentTypes,marketPhotoProduct} from './market-photo-policy';

type Tx=Prisma.TransactionClient;type Actor=AuthenticatedRequest['user'];
type Env=Readonly<Record<string,string|undefined>>;
type Filters=ReturnType<typeof marketCatalogFilters>;
type Point={id:string;name:string;pickupNote:string};
const unavailable=()=>new ServiceUnavailableException('Коммерческий магазин пока закрыт.');
const changed=()=>new ConflictException('Корзина изменилась. Проверьте товары и цены заново.');
const hidden=()=>new NotFoundException('Товар недоступен.');
const validId=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const maxPublicPoints=50,maxVariantsPerProduct=500,maxColorMedia=500;
const readScope={isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:15_000};
const closedCatalog={enabled:false,items:[],hasMore:false};
const isClosed=(error:unknown)=>error instanceof ServiceUnavailableException||error instanceof ConflictException;

/** PostgreSQL JSON text for the exact array hashed by markingFacts (not jsonb pretty printing).
 * Every member is a text field or SQL NULL. to_json(text) uses the same JSON escaping
 * as JSON.stringify for valid PostgreSQL UTF-8 strings. PG18 fixture proves byte parity.
 * Used only for paginating the eligible read model; actual trusted JS loader rechecks
 * every returned SKU before projection. No client data is interpolated as SQL text.
 */
export const commercialSkuFactsSql=Prisma.sql`encode(sha256(convert_to('[' || concat_ws(',',
 COALESCE(to_json(s.id)::text,'null'),COALESCE(to_json(s.code)::text,'null'),COALESCE(to_json(s.variant)::text,'null'),
 COALESCE(to_json(s.color)::text,'null'),COALESCE(to_json(s.size)::text,'null'),COALESCE(to_json(s."productId")::text,'null'),
 COALESCE(to_json(p.title)::text,'null'),COALESCE(to_json(p.category)::text,'null')) || ']','UTF8')),'hex')`;

/** Exact latest approved marking + fiscal revision, merchant policy and facts hash.
 * Keep in agreement with approvedFiscalClassifications and historical marked guard.
 * NOT MATERIALIZED allows PostgreSQL to apply the selected-product/search predicates
 * before resolving latest approvals, instead of loading the entire SKU catalogue.
 */
function eligible(policyVersion:string){return Prisma.sql`
 WITH eligible AS NOT MATERIALIZED (
  SELECT s.id,s."productId",s.code,s.variant,s.color,s.size,p.title,p.category
  FROM "MarketSku" s JOIN "MarketProduct" p ON p.id=s."productId"
  JOIN LATERAL (SELECT id,decision,"factsHash" FROM "MarketSkuMarkingApproval"
   WHERE "skuId"=s.id ORDER BY revision DESC LIMIT 1) m ON true
  JOIN LATERAL (SELECT "policyVersion","vatCode","markingApprovalId","factsHash" FROM "MarketSkuFiscalApproval"
   WHERE "skuId"=s.id ORDER BY revision DESC LIMIT 1) f ON true
  WHERE s."isActive" AND p."isActive" AND s.currency=${marketCurrency}
   AND s."priceMinor" BETWEEN 1 AND ${maxUnitPriceMinor}
   AND m.decision='NOT_REQUIRED' AND m."factsHash"=${commercialSkuFactsSql}
   AND f."policyVersion"=${policyVersion} AND f."vatCode" BETWEEN 1 AND 12
   AND f."markingApprovalId"=m.id AND f."factsHash"=m."factsHash"
   AND NOT EXISTS(SELECT 1 FROM "MarketSkuMarkingApproval" historical WHERE historical."skuId"=s.id AND historical.decision='REQUIRED')
 )`;}
const readyStock=Prisma.sql`i."onHand" BETWEEN 0 AND 1000000 AND i.reserved>=0 AND i."onHand">=i.reserved`;
function filterWhere(f:Filters,points:readonly Point[]){
 const matches=f.query?Prisma.sql`AND (e.title ILIKE ${'%'+f.query+'%'} OR e.code ILIKE ${'%'+f.query+'%'} OR e.variant ILIKE ${'%'+f.query+'%'} OR e.color ILIKE ${'%'+f.query+'%'} OR e.size ILIKE ${'%'+f.query+'%'})`:Prisma.empty;
 const category=f.category?Prisma.sql`AND e.category=${f.category}`:Prisma.empty;
 const pointIds=f.point?points.filter(p=>p.id===f.point).map(p=>p.id):points.map(p=>p.id);
 const inventory=(f.point||f.inStock)?(pointIds.length?Prisma.sql`AND EXISTS(SELECT 1 FROM "MarketInventory" i WHERE i."skuId"=e.id AND i."warehouseId" IN (${Prisma.join(pointIds)})
   AND ${readyStock} AND i."onHand">i.reserved)`:Prisma.sql`AND false`):Prisma.empty;
 return Prisma.sql`${matches} ${category} ${inventory}`;
}
async function publicPoints(tx:Tx,version:string){
 return tx.$queryRaw<Point[]>(Prisma.sql`${eligible(version)}
  SELECT w.id,w.name,w."pickupNote" FROM "MarketWarehouse" w WHERE w."isActive"
   AND EXISTS(SELECT 1 FROM "MarketInventory" i JOIN eligible e ON e.id=i."skuId"
    WHERE i."warehouseId"=w.id AND ${readyStock} AND i."onHand">i.reserved)
  ORDER BY w.name,w.id LIMIT ${maxPublicPoints}`);
}
async function recheckHeldApprovals(tx:Tx,ids:readonly string[],version:string){
 if(!ids.length)return;
 await assertOrdinaryStockHasNoMarkedUnits(tx,ids);
 const result=await loadCommercialFiscalClassifications(tx,ids,version);
 if(result.some(row=>row.marking!=='NOT_REQUIRED'))throw changed();
}
async function eligibleSkuIds(tx:Tx,version:string,productIds:readonly string[],filter:Prisma.Sql=Prisma.empty){
 if(!productIds.length)return [];
 // Cap the result rather than silently hide a variant in a huge product.
 // Legacy product editor already limits one CSV run to 200 rows.
 const limit=Math.min(productIds.length*maxVariantsPerProduct,2000)+1;
 const ids=await tx.$queryRaw<{id:string;productId:string}[]>(Prisma.sql`${eligible(version)}
  SELECT e.id,e."productId" FROM eligible e WHERE e."productId" IN (${Prisma.join(productIds)}) ${filter}
  ORDER BY e."productId",e.id LIMIT ${limit}`);
 const counts=new Map<string,number>();for(const row of ids)counts.set(row.productId,(counts.get(row.productId)??0)+1);
 if(ids.length===limit||[...counts.values()].some(n=>n>maxVariantsPerProduct))throw new ServiceUnavailableException('Для слишком большого каталога требуется настройка вариантов товара.');
 const skuIds=ids.map(row=>row.id);await recheckHeldApprovals(tx,skuIds,version);return skuIds;
}
function projection(ids:string[],points:readonly Point[],list:boolean){
 return {...publicSelect,variants:{...publicSelect.variants,where:{id:{in:ids}},take:maxVariantsPerProduct+1,
  select:{...publicSelect.variants.select,inventory:{...publicSelect.variants.select.inventory,
   where:{warehouseId:{in:points.map(p=>p.id)},warehouse:{isActive:true}},take:maxPublicPoints}}},
  colorMedia:{...(list?{where:{photoUploadId:{not:null}}}:{}),select:colorMediaSelect,orderBy:{colorKey:'asc' as const},take:maxColorMedia+1}};
}
function boundedMedia(rows:readonly {colorMedia:readonly unknown[]}[]){
 if(rows.some(row=>row.colorMedia.length>maxColorMedia))throw new ServiceUnavailableException('Для слишком большого каталога требуется настройка фотографий товара.');
}
function optionsInput(value:unknown){
 const input=value as {items?:unknown;quotedGoodsMinor?:unknown}|null;
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==2||!Object.hasOwn(input,'items')||!Object.hasOwn(input,'quotedGoodsMinor')||
  typeof input.quotedGoodsMinor!=='number'||!Number.isSafeInteger(input.quotedGoodsMinor)||input.quotedGoodsMinor<1||input.quotedGoodsMinor>100000000||
  !Array.isArray(input.items)||input.items.length<1||input.items.length>60||input.items.some(row=>!row||typeof row!=='object'||Array.isArray(row)||
   Object.keys(row).some(k=>!['skuId','quantity','expectedPriceMinor','expectedColor','expectedSize'].includes(k))))
  throw new BadRequestException('Проверьте состав корзины.');
 return {...commercialBasketDetails(input.items),quotedGoodsMinor:input.quotedGoodsMinor};
}
type Basket=ReturnType<typeof optionsInput>['basket'];
async function wholeWarehouses(tx:Tx,basket:Basket,eventWarehouse?:string){
 const wanted=Prisma.join(basket.map(i=>Prisma.sql`(${i.skuId}::text,${i.quantity}::int)`));
 // No combining stock across warehouses. Include a configured event only if that exact
 // warehouse can serve the entire basket, even when it sorts beyond the typical 50.
 const eligibleWarehouses=Prisma.sql`w."isActive" AND NOT EXISTS(SELECT 1 FROM (VALUES ${wanted}) AS required("skuId",quantity)
  WHERE NOT EXISTS(SELECT 1 FROM "MarketInventory" i WHERE i."warehouseId"=w.id AND i."skuId"=required."skuId"
   AND ${readyStock} AND i."onHand"-i.reserved>=required.quantity))`;
 const rows=await tx.$queryRaw<{id:string;name:string}[]>(Prisma.sql`SELECT w.id,w.name FROM "MarketWarehouse" w
  WHERE ${eligibleWarehouses} ORDER BY w.name,w.id LIMIT ${maxPublicPoints}`);
 if(eventWarehouse&&!rows.some(row=>row.id===eventWarehouse)){
  const [event]=await tx.$queryRaw<{id:string;name:string}[]>(Prisma.sql`SELECT w.id,w.name FROM "MarketWarehouse" w
   WHERE w.id=${eventWarehouse} AND ${eligibleWarehouses} LIMIT 1`);
  if(event)rows.push(event);
 }
 return rows;
}

/** Separate real read-side; never mounted into legacy sandbox storefront. All
 * reads are advisory snapshots, not promises of stock, carrier tariffs or payment.
 */
export class MarketCommercialCatalogService{
 constructor(private readonly db:PrismaService,private readonly authority:MarketCommercialLaunchAuthority,private readonly env:Env=process.env){}
 private async scoped<T>(closed:T,work:(tx:Tx,version:string,storefront:MarketStorefront)=>Promise<T>):Promise<T>{
  const merchant=readLiveMerchantConfig(this.env);
  if(!merchant||!commercialAdmissionAllowed(this.env)||!hasCommercialOperatorAcceptance(this.env))return closed;
  try{await this.authority.assertAcceptedForNewSales();}catch(error){if(isClosed(error))return closed;throw error;}
  return this.db.$transaction(async tx=>{
   await tx.$executeRaw`SET TRANSACTION READ ONLY`;
   // Recheck the raw CMS switch (never the stock-preparation-era legacy gate).
   await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-site-settings'))`;
   const pilot=await marketPilotEnabled(tx);
   const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{market:true}});
   const storefront=readMarketStorefront(settings?.market);
   if(!commercialStorefrontNavigationOpen(pilot,storefront,this.env))return closed;
   return work(tx,merchant.policyVersion,storefront);
  },readScope);
 }
 /** Distinguish an installed but unused commercial module from a maintenance
  * storefront with existing real orders. No historic order reference leaves the DB. */
 async commercialModePresent(){
  return commercialModePresent(this.db,this.env);
 }
 async status(){
  const enabled=await this.scoped(false,async()=>true);
  return {enabled,storefrontOpen:enabled,commercial:true as const,sandbox:false as const};
 }
 async catalog(page?:string,category?:string,q?:string,point?:string,inStock?:string){
  const filters=marketCatalogFilters(page,category,q,point,inStock);
  return this.scoped(closedCatalog as {enabled:boolean;items:ReturnType<typeof projectMarketCatalogItem>[];hasMore:boolean},async(tx,version)=>{
   const points=await publicPoints(tx,version),where=filterWhere(filters,points);
   const ids=await tx.$queryRaw<{id:string}[]>(Prisma.sql`${eligible(version)}
    SELECT p.id FROM "MarketProduct" p WHERE EXISTS(SELECT 1 FROM eligible e WHERE e."productId"=p.id ${where})
    ORDER BY p.title,p.id OFFSET ${filters.position*marketCatalogPageSize} LIMIT ${marketCatalogPageSize+1}`);
   const productIds=ids.slice(0,marketCatalogPageSize).map(row=>row.id);
   if(!productIds.length)return {enabled:true,items:[],hasMore:false};
   const skuIds=await eligibleSkuIds(tx,version,productIds,where);
   const rows=await tx.marketProduct.findMany({where:{id:{in:productIds}},select:projection(skuIds,points,true),orderBy:[{title:'asc'},{id:'asc'}]});
   boundedMedia(rows);
   return {enabled:true,items:rows.map(projectMarketCatalogItem),hasMore:ids.length>marketCatalogPageSize&&filters.position<99};
  });
 }
 async product(id:string){
  const key=marketKey(id);
  const item=await this.scoped<ReturnType<typeof projectMarketProduct>|null>(null,async(tx,version)=>{
   const skuIds=await eligibleSkuIds(tx,version,[key]);
   if(!skuIds.length)return null;
   const points=await publicPoints(tx,version),row=await tx.marketProduct.findUnique({where:{id:key},select:projection(skuIds,points,false)});
   if(!row)return null;boundedMedia([row]);return projectMarketProduct(row);
  });
  if(!item)throw hidden();return item;
 }
 /** Internal byte-source grant for the existing public media controller, never a DTO.
  * Use the same admission, documentary and eligible SKU snapshot as product(). A
  * photo attached only to an inactive/non-admitted color must not become public. */
 async publicPhoto(targetId:string):Promise<{objectKey:string;contentType:string}|null>{
  const key=marketPhotoProduct(targetId);
  if(!key)return null;
  try{return await this.scoped<{objectKey:string;contentType:string}|null>(null,async(tx,version)=>{
   const ids=await eligibleSkuIds(tx,version,[key]);
   if(!ids.length)return null;
   const asset={targetId,targetType:'SITE_ASSET' as const,completedAt:{not:null},contentType:{in:marketPhotoContentTypes}};
   const file={targetId:true,targetType:true,completedAt:true,objectKey:true,contentType:true} as const;
   const product=await tx.marketProduct.findUnique({where:{id:key},select:{
    coverUpload:{select:file},colorMedia:{where:{photoUpload:asset},select:{colorKey:true,photoUpload:{select:file}}},
    variants:{where:{id:{in:ids}},select:{color:true,size:true}},
   }});
   if(!product)return null;
   const colors=new Set(product.variants.flatMap(({color,size})=>color&&size?[normalizedSkuOption(color)]:[]));
   const usable=(upload:typeof product.coverUpload)=>upload?.targetId===targetId&&upload.targetType==='SITE_ASSET'&&upload.completedAt&&marketPhotoContentTypes.includes(upload.contentType);
   const upload=usable(product.coverUpload)?product.coverUpload:product.colorMedia.find(row=>colors.has(row.colorKey)&&usable(row.photoUpload))?.photoUpload;
   return upload?{objectKey:upload.objectKey,contentType:upload.contentType}:null;
  });}catch(error){if(error instanceof ConflictException)return null;throw error;}
 }
 points(){return this.scoped<Point[]>([],publicPoints);}
 async receivingOptions(actor:Actor,input:unknown){
  if(!actor||!validId(actor.sub)||actor.role!=='PARTICIPANT'&&actor.role!=='ADMIN')throw new ForbiddenException();
  const request=optionsInput(input);
  const options=await this.scoped<{localOptions:{method:'PICKUP'|'EVENT';warehouseId:string;stageId?:string;label:string}[];deliveryWarehouses:{warehouseId:string;label:string}[]}|null>(null,async(tx,version,storefront)=>{
   const owner=await tx.user.findFirst({where:{id:actor.sub,role:actor.role,isActive:true,emailVerifiedAt:{not:null}},select:{id:true}});
   if(!owner)throw new ForbiddenException('Для заказов нужен активный подтверждённый аккаунт.');
   const ids=request.basket.map(row=>row.skuId);
   const rows=await tx.marketSku.findMany({where:{id:{in:ids}},select:{id:true,code:true,color:true,size:true,variant:true,priceMinor:true,
    currency:true,isActive:true,product:{select:{title:true,isActive:true}}}});
   if(rows.length!==ids.length)throw changed();
   await recheckHeldApprovals(tx,ids,version);
   for(const row of rows){const pair=request.attributes.get(row.id);
    if(row.priceMinor!==request.prices.get(row.id)||((row.color!==null||row.size!==null)&&!pair))throw changed();
    if(pair)assertExpectedSkuAttributes(row,pair);
   }
   const order=orderPriceSnapshot(request.basket,rows.map(row=>({id:row.id,sku:row.code,title:row.product.title,variant:frozenSkuVariant(row),
    currency:row.currency,priceMinor:row.priceMinor,active:row.isActive&&row.product.isActive})));
   if(order.totalMinor!==request.quotedGoodsMinor)throw changed();
   const event=storefront.eventPickup,stage=event?await tx.stage.findFirst({where:{id:event.stageId,...russianStageWhere(),isDeleted:false,status:'PUBLISHED'},select:{id:true,name:true}}):null;
   const warehouses=await wholeWarehouses(tx,request.basket,stage?event?.warehouseId:undefined);
   const localOptions:{method:'PICKUP'|'EVENT';warehouseId:string;stageId?:string;label:string}[]=warehouses.map(w=>({method:'PICKUP',warehouseId:w.id,label:w.name}));
   if(event&&stage&&warehouses.some(w=>w.id===event.warehouseId))localOptions.push({method:'EVENT',warehouseId:event.warehouseId,stageId:stage.id,label:stage.name});
   const warehouseIds=warehouses.map(w=>w.id);
   const origins=await tx.marketWarehouseShippingOrigin.findMany({where:{warehouseId:{in:warehouseIds}},take:maxPublicPoints+1});
   const profiles=await tx.marketSkuShippingProfile.findMany({where:{skuId:{in:ids}},take:ids.length});
   const byOrigin=new Map(origins.map(origin=>[origin.warehouseId,origin]));
   const deliveryWarehouses=warehouses.filter(warehouse=>commercialDeliverySourceReady(this.env,byOrigin.get(warehouse.id),profiles,request.basket))
    .map(warehouse=>({warehouseId:warehouse.id,label:warehouse.name}));
   return {localOptions,deliveryWarehouses};
  });
  if(!options)throw unavailable();return options;
 }
}

/** The MediaModule does not register sales routes. Construct its read-only
 * catalogue authorization through the same production launch predicate. */
export function readCommercialPublicMarketPhoto(db:PrismaService,targetId:string,env:Env=process.env){
 return new MarketCommercialCatalogService(db,new MarketCommercialLaunchAuthority(db,env),env).publicPhoto(targetId);
}
