import {assertOrdinaryStockHasNoMarkedUnits} from './market-marking-policy';
import {realStockEnabled} from './market-stock-access';
import {articlePrefix,articleSequence,lockArticlePrefix} from './market-auto-article';
import {planSizeRun} from './market-size-run';
import {commercialModePresent,getMarketStorefront} from './market-storefront-policy';
import {attachMarketPhoto,marketPhotoContentTypes} from './market-photo-policy';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketCategories,type MarketAdjustDto,type MarketColorMediaDto,type MarketCreateSkuDto,type MarketProductDto,type MarketSizeRunDto,type MarketSizeRunCommitDto,type MarketSkuDto,type MarketWarehouseDto} from './market.dto';
import {marketKey,marketPage,marketPilotEnabled,requireMarketPilot} from './market-reservation.service';
import {availableUnits,inventoryAfterAdjustment,marketCurrency,maxUnitPriceMinor} from './market-stock-policy';
import {assertUniqueSkuAttributes,normalizedSkuOption,skuAttributeChange,skuColorLabel} from './market-sku-attributes';
import {assertSkuIdentityEditable} from './market-sku-identity';

type Actor=AuthenticatedRequest['user'];
type Counts={onHand:number;reserved:number};
export const marketCatalogPageSize=20;
const pageSize=marketCatalogPageSize;
export const colorMediaSelect={colorKey:true,displayColor:true,swatchHex:true,photoUpload:{select:{targetId:true}}} satisfies Prisma.MarketProductColorMediaSelect;
function visibleColorMedia(
 variants:readonly {color:string|null;size:string|null}[],
 media:readonly {colorKey:string;displayColor:string;swatchHex:string|null;photoUpload:{targetId:string}|null}[],
 includeDormant=false,
){
 const names=new Map<string,string>();
 for(const {color,size} of variants)if(color&&size&&!names.has(normalizedSkuOption(color)))names.set(normalizedSkuOption(color),color);
 return media.flatMap(({colorKey,displayColor,swatchHex,photoUpload})=>{
  const currentColor=names.get(colorKey);
  const color=currentColor??(includeDormant?displayColor:undefined);
  const hex=swatchHex&&/^#[a-f0-9]{6}$/i.test(swatchHex)?swatchHex:null;
  return color&&(hex||photoUpload)?[{color,swatchHex:hex,photoAssetId:photoUpload?.targetId??null,...(!currentColor?{dormant:true as const}:{})}]:[];
 });
}
export const publicSelect={
 id:true,title:true,category:true,description:true,coverUpload:{select:{targetId:true}},
 variants:{where:{isActive:true,currency:marketCurrency},select:{id:true,code:true,variant:true,color:true,size:true,priceMinor:true,
  inventory:{where:{warehouse:{isActive:true}},select:{warehouseId:true,onHand:true,reserved:true}},
 },orderBy:[{priceMinor:'asc' as const},{id:'asc' as const}]},
} satisfies Prisma.MarketProductSelect;
type Product=Prisma.MarketProductGetPayload<{select:typeof publicSelect}>;
function publicItem({variants,coverUpload,...product}:Product){
 return {...product,coverAssetId:coverUpload?.targetId??null,variants:variants.map(({inventory,...sku})=>({...sku,
  points:inventory.map(row=>({id:row.warehouseId,available:availableUnits(row)})),
 }))};
}
export function projectMarketCatalogItem({colorMedia,...row}:Product&{colorMedia:Prisma.MarketProductColorMediaGetPayload<{select:typeof colorMediaSelect}>[]}){
 const item=publicItem(row);
 const fallback=visibleColorMedia(row.variants,colorMedia??[]).find(media=>media.photoAssetId)?.photoAssetId??null;
 return {...item,thumbnailAssetId:item.coverAssetId??fallback};
}
export function projectMarketProduct({colorMedia,...item}:Product&{colorMedia:Prisma.MarketProductColorMediaGetPayload<{select:typeof colorMediaSelect}>[]}){
 return {...publicItem(item),colorMedia:visibleColorMedia(item.variants,colorMedia)};
}
async function admin(actor:Actor,db:PrismaService){
 if(actor.role!=='ADMIN')throw new ForbiddenException('Управление магазином доступно только администратору');
 if(realStockEnabled())return;
 if(process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED==='true')throw new NotFoundException('Складской режим недоступен.');
 await requireMarketPilot(db);
}
function plain(value:unknown,label:string,max:number,required=true){
 if(value==null&&!required)return '';
 if(typeof value!=='string')throw new BadRequestException(label);
 const result=value.trim();
 if((!result&&required)||result.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(result))throw new BadRequestException(label);
 return result;
}
/** Shared filter semantics for the legacy and commercial catalogue read models. */
export function marketCatalogFilters(page?:string,category?:string,q?:string,point?:string,inStock?:string){
 const position=marketPage(page),query=plain(q,'Сократите запрос до 100 символов',100,false);
 if(category&&!(marketCategories as readonly string[]).includes(category))throw new BadRequestException('Категория недоступна');
 if(point!==undefined&&(typeof point!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(point)))throw new BadRequestException('Некорректная точка получения');
 if(inStock!==undefined&&inStock!=='1')throw new BadRequestException('Некорректный фильтр наличия');
 return {position,query,category,point,inStock};
}
function productData(input:MarketProductDto){
 if(!marketCategories.includes(input.category))throw new BadRequestException('Категория недоступна');
 return {title:plain(input.title,'Укажите название товара до 120 символов',120),
  description:plain(input.description,'Проверьте описание товара',2400,false),category:input.category,isActive:input.isActive};
}
function skuData(input:MarketSkuDto){
 if(!/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(input.code))throw new BadRequestException('Укажите артикул латиницей и цифрами');
 if(input.barcode&&!/^[0-9]{6,40}$/.test(input.barcode))throw new BadRequestException('Проверьте штрихкод');
 if(!Number.isSafeInteger(input.priceMinor)||input.priceMinor<1||input.priceMinor>maxUnitPriceMinor)throw new BadRequestException('Проверьте цену в копейках');
 return {code:input.code,variant:plain(input.variant,'Укажите вариант товара до 100 символов',100),barcode:input.barcode||null,
  priceMinor:input.priceMinor,currency:marketCurrency,isActive:input.isActive};
}
function uniqueConflict(error:unknown):never{
 if((error as {code?:string})?.code==='P2002')throw new ConflictException('Артикул или штрихкод уже используется');
 throw error;
}

@Injectable()
export class MarketCatalogService{
 constructor(private readonly db:PrismaService){}

 enabled(){return marketPilotEnabled(this.db);}
 commercialMode(){return commercialModePresent(this.db);}
 async storefrontOpen(){
  return await marketPilotEnabled(this.db)&&!(await getMarketStorefront(this.db)).storefrontPaused;
 }

 async catalog(page?:string,category?:string,q?:string,point?:string,inStock?:string){
  if(!(await this.storefrontOpen()))return {enabled:false,items:[],hasMore:false};
  const {position,query}=marketCatalogFilters(page,category,q,point,inStock);
  const inventory:Prisma.MarketInventoryWhereInput|undefined=point||inStock?{
   ...(point?{warehouseId:point}:{}),warehouse:{isActive:true},onHand:{gt:this.db.marketInventory.fields.reserved},
  }:undefined;
  const contains={contains:query,mode:'insensitive' as const};
  const variants:Prisma.MarketSkuWhereInput={isActive:true,currency:marketCurrency,
   ...(query?{OR:[{product:{title:contains}},{code:contains},{variant:contains},{color:contains},{size:contains}]}:{}),
   ...(inventory?{inventory:{some:inventory}}:{})};
  const select={...publicSelect,variants:{...publicSelect.variants,where:variants},
   colorMedia:{where:{photoUploadId:{not:null}},select:colorMediaSelect,orderBy:{colorKey:'asc' as const}}};
  const rows=await this.db.marketProduct.findMany({where:{isActive:true,...(category?{category}:{}),variants:{some:variants}},
   select,orderBy:[{title:'asc'},{id:'asc'}],skip:position*pageSize,take:pageSize+1});
  return {enabled:true,items:rows.slice(0,pageSize).map(projectMarketCatalogItem),hasMore:rows.length>pageSize&&position<99};
 }

 async product(id:string){
  if(!(await this.storefrontOpen()))throw new NotFoundException('Товар недоступен');
  const product=await this.db.marketProduct.findFirst({where:{id:marketKey(id),isActive:true,
   variants:{some:{isActive:true,currency:marketCurrency}}},select:{...publicSelect,colorMedia:{select:colorMediaSelect,orderBy:{colorKey:'asc'}}}});
  if(!product)throw new NotFoundException('Товар недоступен');
  return projectMarketProduct(product);
 }

 async points(){
  if(!(await this.storefrontOpen()))return [];
  return this.db.marketWarehouse.findMany({where:{isActive:true},select:{id:true,name:true,pickupNote:true},
   orderBy:[{name:'asc'},{id:'asc'}],take:50});
 }

 /** A label identifies merchandise, it does not authorize or change a stock operation. */
 async lookupSku(actor:Actor,kind:unknown,value:unknown){
  await admin(actor,this.db);
  if(typeof value!=='string'||value.length>80||(kind!=='sku'&&kind!=='barcode'&&kind!=='manual')){
   throw new BadRequestException('Укажите артикул или штрихкод товара.');
  }
  const input=kind==='manual'?value.trim():value;
  const barcode=/^[0-9]{6,40}$/.test(input);
  const article=(kind==='manual'?/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/:/^[A-Z0-9][A-Z0-9_-]{0,63}$/).test(input);
  if(kind==='barcode'?!barcode:!article)throw new BadRequestException('Проверьте артикул или штрихкод товара.');
  const code=input.toUpperCase();
  // A numeric article on one SKU may equal a supplier barcode on another.
  // A single statement reads a consistent snapshot; OR deduplicates a match on the same row.
  const where:Prisma.MarketSkuWhereInput=kind==='barcode'?{barcode:input}
   :kind==='manual'&&barcode?{OR:[{code},{barcode:input}]}:{code};
  const rows=await this.db.marketSku.findMany({where,take:2,select:{
   id:true,code:true,barcode:true,color:true,size:true,variant:true,isActive:true,priceMinor:true,currency:true,
   product:{select:{id:true,title:true,isActive:true}},
  }});
  if(!rows.length)throw new NotFoundException('Вариант с таким кодом не найден.');
  if(rows.length!==1)throw new ConflictException('Этот номер совпал с артикулом и штрихкодом разных вариантов. Уточните тип кода.');
  const {product,...sku}=rows[0];return {product,sku};
 }

 async manage(actor:Actor,page?:string,product?:string){
  await admin(actor,this.db);
  const position=marketPage(page);
  const [products,points]=await Promise.all([
   this.db.marketProduct.findMany({where:product===undefined?undefined:{id:marketKey(product)},select:{id:true,title:true,category:true,description:true,isActive:true,coverUpload:{select:{targetId:true}},
    colorMedia:{select:colorMediaSelect,orderBy:{colorKey:'asc'}},
    variants:{select:{id:true,code:true,variant:true,color:true,size:true,barcode:true,priceMinor:true,isActive:true,
     inventory:{select:{id:true,warehouseId:true,onHand:true,reserved:true}}},orderBy:{code:'asc'}}},
    orderBy:[{title:'asc'},{id:'asc'}],skip:position*pageSize,take:pageSize+1}),
   this.db.marketWarehouse.findMany({select:{id:true,name:true,pickupNote:true,isActive:true},orderBy:{name:'asc'},take:50}),
  ]);
  return {products:products.slice(0,pageSize).map(({coverUpload,colorMedia,...item})=>({...item,coverAssetId:coverUpload?.targetId??null,colorMedia:visibleColorMedia(item.variants,colorMedia,true)})),points,hasMore:products.length>pageSize&&position<99};
 }

 async addProduct(actor:Actor,input:MarketProductDto){
  await admin(actor,this.db);
  return this.db.marketProduct.create({data:productData(input),select:{id:true}});
 }

 async editProduct(actor:Actor,id:string,input:MarketProductDto){
  await admin(actor,this.db);
  const changed=await this.db.marketProduct.updateMany({where:{id:marketKey(id)},data:productData(input)});
  if(!changed.count)throw new NotFoundException('Товар недоступен');
  return {id};
 }

 async cover(actor:Actor,id:string,assetKey:string|null|undefined){
  await admin(actor,this.db);id=marketKey(id);
  if(assetKey===undefined||assetKey==='')throw new BadRequestException('Укажите новое фото или очистите обложку.');
  return this.db.$transaction(async tx=>{
   let coverUploadId:string|null=null;
   if(assetKey)coverUploadId=await this.resolvePhoto(tx,id,assetKey);
   const changed=await tx.marketProduct.updateMany({where:{id},data:{coverUploadId}});
   if(!changed.count)throw new NotFoundException('Товар недоступен');
   return {id,coverAssetId:assetKey};
  });
 }

 async colorMedia(actor:Actor,id:string,input:MarketColorMediaDto){
  await admin(actor,this.db);id=marketKey(id);
  const inputColor=skuColorLabel(input.color);
  const colorKey=normalizedSkuOption(inputColor);
  const {swatchHex,photoAssetId}=input;
  if(swatchHex!==null&&(typeof swatchHex!=='string'||!/^#[0-9a-f]{6}$/i.test(swatchHex)))throw new BadRequestException('Укажите цвет в формате #RRGGBB или очистите поле.');
  if(photoAssetId!==null&&(typeof photoAssetId!=='string'||!photoAssetId))throw new BadRequestException('Выберите фото товара или очистите поле.');
  return this.db.$transaction(async tx=>{
   // Media deletion and cover writes lock the asset first. SKU/media edits then
   // serialize on the same product row; no inventory or reservation is touched.
   const photoUploadId=photoAssetId?await this.resolvePhoto(tx,id,photoAssetId):null;
   await this.lockSkuProduct(tx,id);
   const variants=await tx.marketSku.findMany({where:{productId:id,color:{not:null},size:{not:null}},select:{color:true},orderBy:{code:'asc'}});
   const color=variants.find(row=>row.color&&normalizedSkuOption(row.color)===colorKey)?.color;
   if(swatchHex===null&&photoUploadId===null){
    const removed=await tx.marketProductColorMedia.deleteMany({where:{productId:id,colorKey}});
    if(!color&&!removed.count)throw new BadRequestException('Настройки цвета не найдены.');
    return {color:color??inputColor,swatchHex:null,photoAssetId:null};
   }
   if(!color)throw new BadRequestException('Сначала добавьте цвет в варианты этого товара.');
   const data={displayColor:color,swatchHex:swatchHex?.toUpperCase()??null,photoUploadId};
   await tx.marketProductColorMedia.upsert({where:{productId_colorKey:{productId:id,colorKey}},update:data,create:{productId:id,colorKey,...data}});
   return {color,swatchHex:data.swatchHex,photoAssetId};
  });
 }

 private async resolvePhoto(tx:Prisma.TransactionClient,productId:string,assetKey:string){
  attachMarketPhoto(productId,assetKey);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'market-cover:'+assetKey}))`;
  const upload=await tx.mediaUpload.findFirst({where:{targetType:'SITE_ASSET',targetId:assetKey,completedAt:{not:null},
   contentType:{in:marketPhotoContentTypes}},select:{id:true},orderBy:{completedAt:'desc'}});
  if(!upload)throw new BadRequestException('Сначала загрузите изображение товара.');
  return upload.id;
 }

 private async lockSkuProduct(tx:Prisma.TransactionClient,productId:string){
  // Also used by CSV: serialize option checks and writes for the same product.
  const product=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketProduct" WHERE id=${productId} FOR UPDATE`;
  if(!product.length)throw new NotFoundException('Товар недоступен');
 }

 async previewSizeRun(actor:Actor,productId:string,input:MarketSizeRunDto){
  await admin(actor,this.db);
  const id=marketKey(productId);
  return this.db.$transaction(tx=>planSizeRun(tx,id,input));
 }

 async addSizeRun(actor:Actor,productId:string,input:MarketSizeRunCommitDto){
  await admin(actor,this.db);
  const id=marketKey(productId);
  try{
   return await this.db.$transaction(async tx=>{
    await this.lockSkuProduct(tx,id);
    if(input.prefix===undefined)await lockArticlePrefix(tx,id);
    const {revision,items,summary}=await planSizeRun(tx,id,input);
    if(revision!==input.revision||!summary.create||items.some(item=>item.action==='conflict')){
     throw new ConflictException('Варианты изменились или уже существуют. Проверьте их ещё раз.');
    }
    const data=items.filter(item=>item.action==='create').map(({row})=>({...row,productId:id,currency:marketCurrency,isActive:true}));
    await tx.marketSku.createMany({data});
    await tx.auditLog.create({data:{userId:actor.sub,action:'MARKET_VARIANTS_ADDED',entity:'MarketProduct',entityId:id,
     metadata:{created:summary.create,updated:0}}});
    return {summary};
   });
  }catch(e){return uniqueConflict(e)}
 }

 async addSku(actor:Actor,productId:string,input:MarketCreateSkuDto){
  await admin(actor,this.db);
  const id=marketKey(productId),attributes=skuAttributeChange(input.color,input.size);
  const automatic=input.code===undefined;
  const requestKey=input.requestKey?.toLowerCase();
  if((automatic||input.requestKey!==undefined)&&!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestKey??'')){
   throw new BadRequestException('Повторите сохранение варианта из редактора.');
  }
  try{
   return await this.db.$transaction(async tx=>{
    await this.lockSkuProduct(tx,id);
    let code=input.code;
    if(requestKey){
     // Persist the form operation key as the new row ID: retries cannot create a second accessory.
     const previous=await tx.marketSku.findUnique({where:{id:requestKey!},select:{
      id:true,productId:true,code:true,variant:true,barcode:true,color:true,size:true,priceMinor:true,isActive:true,currency:true}});
     if(previous){
      const intent=skuData({...input,code:previous.code});
      if(previous.productId!==id||(input.code!==undefined&&previous.code!==input.code)||previous.variant!==intent.variant||previous.barcode!==intent.barcode||
         previous.priceMinor!==intent.priceMinor||previous.currency!==intent.currency||previous.isActive!==intent.isActive||
         previous.color!==(attributes?.color??null)||previous.size!==(attributes?.size??null)){
       throw new ConflictException('Этот вариант уже был сохранён с другими данными. Обновите карточку товара.');
      }
      return {id:previous.id,code:previous.code};
     }
    }
    if(automatic){
     await lockArticlePrefix(tx,id);
     const prefix=articlePrefix(id);
     const codes=await tx.marketSku.findMany({where:{code:{startsWith:prefix}},select:{code:true}});
     code=articleSequence(prefix,codes)();
    }
    const data=skuData({...input,code:code!});
    await assertUniqueSkuAttributes(tx,id,attributes);
    return tx.marketSku.create({data:{...data,...attributes,productId:id,...(requestKey?{id:requestKey}:{})},select:{id:true,code:true}});
   });
  }catch(e){return uniqueConflict(e)}
 }

 async editSku(actor:Actor,skuId:string,input:MarketSkuDto){
  await admin(actor,this.db);
  const id=marketKey(skuId),data=skuData(input),attributes=skuAttributeChange(input.color,input.size);
  try{
   return await this.db.$transaction(async tx=>{
    const sku=await tx.marketSku.findUnique({where:{id},select:{productId:true}});
    if(!sku)throw new NotFoundException('Вариант недоступен');
    await this.lockSkuProduct(tx,sku.productId);
    // Lock before the evidence read. Receipts and transfers take a SKU SHARE
    // lock; older writers creating the first stock row take a foreign-key lock.
    // The following statement at READ COMMITTED observes their committed use.
    const [current]=await tx.$queryRaw<{productId:string;code:string;variant:string;color:string|null;size:string|null}[]>`
     SELECT "productId",code,variant,color,size FROM "MarketSku" WHERE id=${id} AND "productId"=${sku.productId} FOR UPDATE
    `;
    if(!current)throw new NotFoundException('Вариант недоступен');
    // Printed internal labels refer to this permanent article, never to a replacement SKU.
    if(data.code!==current.code)throw new ConflictException('Артикул сохранённого варианта менять нельзя: он используется на этикетках.');
    await assertSkuIdentityEditable(tx,id,current,{...data,...attributes});
    await assertUniqueSkuAttributes(tx,current.productId,attributes,id);
    // An older form or CSV row does not send the newer attributes.
    const changed=await tx.marketSku.updateMany({where:{id,productId:current.productId,code:current.code},data:{...data,...attributes}});
    if(!changed.count)throw new ConflictException('Вариант изменился. Обновите карточку.');
    return {id};
   },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});
  }catch(e){return uniqueConflict(e)}
 }

 async addWarehouse(actor:Actor,input:MarketWarehouseDto){
  await admin(actor,this.db);
  return this.db.marketWarehouse.create({data:{name:plain(input.name,'Укажите название точки получения',120),
   pickupNote:plain(input.pickupNote,'Проверьте описание точки получения',240,false),isActive:input.isActive},select:{id:true}});
 }

 async editWarehouse(actor:Actor,id:string,input:MarketWarehouseDto){
  await admin(actor,this.db);
  const result=await this.db.marketWarehouse.updateMany({where:{id:marketKey(id)},data:{name:plain(input.name,'Укажите название точки получения',120),
   pickupNote:plain(input.pickupNote,'Проверьте описание точки получения',240,false),isActive:input.isActive}});
  if(!result.count)throw new NotFoundException('Точка получения недоступна');
  return {id};
 }

 async adjust(actor:Actor,input:MarketAdjustDto){
  await admin(actor,this.db);
  // Working stock changes only through audited documents, never the pilot's shortcut.
  if(realStockEnabled())throw new NotFoundException('Используйте складские документы.');
  const warehouseId=marketKey(input.warehouseId),skuId=marketKey(input.skuId);
  const reason=plain(input.reason,'Укажите причину движения товара',240);
  if(!Number.isSafeInteger(input.delta)||!input.delta||Math.abs(input.delta)>1_000_000)throw new BadRequestException('Укажите ненулевое целое изменение остатка');
  return this.db.$transaction(async tx=>{
   // Serializes replay with the same operator/request key.
   const account=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND "isActive"=TRUE AND role='ADMIN' FOR UPDATE`;
   if(!account.length)throw new ForbiddenException('Администратор недоступен');
   const movementSelect={id:true,inventoryId:true,onHandAfter:true,reservedAfter:true} as const;
   const existing=await tx.marketStockMovement.findUnique({where:{actorUserId_requestKey:{actorUserId:actor.sub,requestKey:input.requestKey}},
    select:{...movementSelect,kind:true,onHandDelta:true,reason:true,inventory:{select:{skuId:true,warehouseId:true}}}});
   if(existing){
    const {inventory,kind,onHandDelta,reason:postedReason,...receipt}=existing;
    if(kind!=='ADJUSTMENT'||inventory.skuId!==skuId||inventory.warehouseId!==warehouseId||onHandDelta!==input.delta||postedReason!==reason){
     throw new ConflictException('Этот ключ уже использован для другого складского движения. Проверьте историю движений.');
    }
    return receipt;
   }
   const [sku,point]=await Promise.all([
    tx.marketSku.findUnique({where:{id:skuId},select:{id:true}}),tx.marketWarehouse.findUnique({where:{id:warehouseId},select:{id:true}}),
   ]);
   if(!sku||!point)throw new NotFoundException('Точка или вариант недоступны');
   await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id=${skuId} FOR SHARE`;
   await assertOrdinaryStockHasNoMarkedUnits(tx,[skuId]);
   const inventory=await tx.marketInventory.upsert({where:{skuId_warehouseId:{skuId,warehouseId}},create:{skuId,warehouseId},update:{},
    select:{id:true,onHand:true,reserved:true}});
   inventoryAfterAdjustment(inventory,input.delta);
   const stock=await tx.$queryRaw<Counts[]>`
    UPDATE "MarketInventory" SET "onHand"="onHand"+${input.delta},"updatedAt"=CURRENT_TIMESTAMP
    WHERE id=${inventory.id} AND "onHand"+${input.delta}>=reserved AND "onHand"+${input.delta}<=1000000
    RETURNING "onHand",reserved
   `;
   if(!stock[0])throw new ConflictException('Остаток изменился или уже занят резервом. Обновите склад.');
   return tx.marketStockMovement.create({data:{inventoryId:inventory.id,kind:'ADJUSTMENT',actorUserId:actor.sub,
    requestKey:input.requestKey,reason,onHandDelta:input.delta,onHandAfter:stock[0].onHand,reservedAfter:stock[0].reserved},
    select:movementSelect});
  });
 }

 async movements(actor:Actor,inventoryId:string,page?:string){
  await admin(actor,this.db);const position=marketPage(page);
  const items=await this.db.marketStockMovement.findMany({where:{inventoryId:marketKey(inventoryId)},
   select:{id:true,kind:true,reason:true,onHandDelta:true,reservedDelta:true,quarantineDelta:true,onHandAfter:true,reservedAfter:true,createdAt:true,orderId:true,writeoffLine:{select:{documentId:true}}},
   orderBy:[{createdAt:'desc'},{id:'desc'}],skip:position*pageSize,take:pageSize+1});
  return {items:items.slice(0,pageSize).map(({writeoffLine,...row})=>writeoffLine?{...row,writeoffDocumentId:writeoffLine.documentId,label:'Списание со склада'}:row),hasMore:items.length>pageSize&&position<99};
 }
}
