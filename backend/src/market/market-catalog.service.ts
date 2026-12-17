import {getMarketStorefront,marketEventPickups,pickupStageStatus} from './market-storefront-policy';
import {attachMarketPhoto} from './market-photo-policy';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketCategories,type MarketAdjustDto,type MarketProductDto,type MarketSkuDto,type MarketWarehouseDto} from './market.dto';
import {marketKey,marketPage,marketPilotEnabled,requireMarketPilot} from './market-reservation.service';
import {availableUnits,inventoryAfterAdjustment,marketCurrency,maxUnitPriceMinor} from './market-stock-policy';

type Actor=AuthenticatedRequest['user'];
type Counts={onHand:number;reserved:number};
const pageSize=20;
const publicSelect={
 id:true,title:true,category:true,description:true,coverUpload:{select:{targetId:true}},
 variants:{where:{isActive:true,currency:marketCurrency},select:{id:true,code:true,variant:true,priceMinor:true,
  inventory:{where:{warehouse:{isActive:true}},select:{warehouseId:true,onHand:true,reserved:true}},
 },orderBy:[{priceMinor:'asc' as const},{id:'asc' as const}]},
} satisfies Prisma.MarketProductSelect;
type Product=Prisma.MarketProductGetPayload<{select:typeof publicSelect}>;
function publicItem({variants,coverUpload,...product}:Product){
 return {...product,coverAssetId:coverUpload?.targetId??null,variants:variants.map(({inventory,...sku})=>({...sku,
  points:inventory.map(row=>({id:row.warehouseId,available:availableUnits(row)})),
 }))};
}
async function admin(actor:Actor,db:PrismaService){
 if(actor.role!=='ADMIN')throw new ForbiddenException('Управление магазином доступно только администратору');
 await requireMarketPilot(db);
}
function plain(value:unknown,label:string,max:number,required=true){
 if(value==null&&!required)return '';
 if(typeof value!=='string')throw new BadRequestException(label);
 const result=value.trim();
 if((!result&&required)||result.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(result))throw new BadRequestException(label);
 return result;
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
 async storefrontOpen(){
  return await marketPilotEnabled(this.db)&&!(await getMarketStorefront(this.db)).storefrontPaused;
 }

 /** Only active, explicitly assigned public events may appear on the storefront. */
 async fulfillment(delivery:boolean){
  return this.db.$transaction(async tx=>{
   if(!(await marketPilotEnabled(tx)))return {delivery:false,events:[]};
   const settings=await getMarketStorefront(tx);
   if(settings.storefrontPaused)return {delivery:false,events:[]};
   const pickups=marketEventPickups(settings);
   if(!pickups.length)return {delivery,events:[]};
   const [stages,warehouses]=await Promise.all([
    tx.stage.findMany({where:{id:{in:pickups.map(row=>row.stageId)},isDeleted:false,status:{in:[...pickupStageStatus]}},
     select:{id:true,name:true,city:true,date:true}}),
    tx.marketWarehouse.findMany({where:{id:{in:[...new Set(pickups.map(row=>row.warehouseId))]},isActive:true},select:{id:true}}),
   ]);
   const active=new Set(warehouses.map(row=>row.id)), stageById=new Map(stages.map(stage=>[stage.id,stage]));
   return {delivery,events:pickups.flatMap(({stageId,warehouseId})=>{
    const stage=stageById.get(stageId);
    return stage&&active.has(warehouseId)?[{stageId,warehouseId,name:stage.name,city:stage.city??'',date:stage.date.toISOString()}]:[];
   })};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async catalog(page?:string,category?:string,q?:string,point?:string,inStock?:string){
  if(!(await this.storefrontOpen()))return {enabled:false,items:[],hasMore:false};
  const position=marketPage(page),query=plain(q,'Сократите запрос до 100 символов',100,false);
  if(category&&!(marketCategories as readonly string[]).includes(category))throw new BadRequestException('Категория недоступна');
  if(point!==undefined&&(typeof point!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(point)))throw new BadRequestException('Некорректная точка получения');
  if(inStock!==undefined&&inStock!=='1')throw new BadRequestException('Некорректный фильтр наличия');
  const inventory:Prisma.MarketInventoryWhereInput|undefined=point||inStock?{
   ...(point?{warehouseId:point}:{}),warehouse:{isActive:true},onHand:{gt:this.db.marketInventory.fields.reserved},
  }:undefined;
  const contains={contains:query,mode:'insensitive' as const};
  const variants:Prisma.MarketSkuWhereInput={isActive:true,currency:marketCurrency,
   ...(query?{OR:[{product:{title:contains}},{code:contains},{variant:contains}]}:{}),
   ...(inventory?{inventory:{some:inventory}}:{})};
  const select={...publicSelect,variants:{...publicSelect.variants,where:variants}};
  const rows=await this.db.marketProduct.findMany({where:{isActive:true,...(category?{category}:{}),variants:{some:variants}},
   select,orderBy:[{title:'asc'},{id:'asc'}],skip:position*pageSize,take:pageSize+1});
  return {enabled:true,items:rows.slice(0,pageSize).map(publicItem),hasMore:rows.length>pageSize&&position<99};
 }

 async product(id:string){
  if(!(await this.storefrontOpen()))throw new NotFoundException('Товар недоступен');
  const product=await this.db.marketProduct.findFirst({where:{id:marketKey(id),isActive:true,
   variants:{some:{isActive:true,currency:marketCurrency}}},select:publicSelect});
  if(!product)throw new NotFoundException('Товар недоступен');
  return publicItem(product);
 }

 async points(){
  if(!(await this.storefrontOpen()))return [];
  return this.db.marketWarehouse.findMany({where:{isActive:true},select:{id:true,name:true,pickupNote:true},
   orderBy:[{name:'asc'},{id:'asc'}],take:50});
 }

 async manage(actor:Actor,page?:string,product?:string){
  await admin(actor,this.db);
  const position=marketPage(page);
  const [products,points]=await Promise.all([
   this.db.marketProduct.findMany({where:product===undefined?undefined:{id:marketKey(product)},select:{id:true,title:true,category:true,description:true,isActive:true,coverUpload:{select:{targetId:true}},
    variants:{select:{id:true,code:true,variant:true,barcode:true,priceMinor:true,isActive:true,
     inventory:{select:{id:true,warehouseId:true,onHand:true,reserved:true}}},orderBy:{code:'asc'}}},
    orderBy:[{title:'asc'},{id:'asc'}],skip:position*pageSize,take:pageSize+1}),
   this.db.marketWarehouse.findMany({select:{id:true,name:true,pickupNote:true,isActive:true},orderBy:{name:'asc'},take:50}),
  ]);
  return {products:products.slice(0,pageSize).map(({coverUpload,...item})=>({...item,coverAssetId:coverUpload?.targetId??null})),points,hasMore:products.length>pageSize&&position<99};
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
   if(assetKey){
    attachMarketPhoto(id,assetKey);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'market-cover:'+assetKey}))`;
    const upload=await tx.mediaUpload.findFirst({where:{targetType:'SITE_ASSET',targetId:assetKey,completedAt:{not:null},
     contentType:{in:['image/jpeg','image/png','image/webp']}},select:{id:true},orderBy:{completedAt:'desc'}});
    if(!upload)throw new BadRequestException('Сначала загрузите изображение товара.');
    coverUploadId=upload.id;
   }
   const changed=await tx.marketProduct.updateMany({where:{id},data:{coverUploadId}});
   if(!changed.count)throw new NotFoundException('Товар недоступен');
   return {id,coverAssetId:assetKey};
  });
 }

 async addSku(actor:Actor,productId:string,input:MarketSkuDto){
  await admin(actor,this.db);
  const product=await this.db.marketProduct.findUnique({where:{id:marketKey(productId)},select:{id:true}});
  if(!product)throw new NotFoundException('Товар недоступен');
  try{return await this.db.marketSku.create({data:{...skuData(input),productId},select:{id:true}})}
  catch(e){return uniqueConflict(e)}
 }

 async editSku(actor:Actor,skuId:string,input:MarketSkuDto){
  await admin(actor,this.db);
  try{
   const changed=await this.db.marketSku.updateMany({where:{id:marketKey(skuId)},data:skuData(input)});
   if(!changed.count)throw new NotFoundException('Вариант недоступен');
   return {id:skuId};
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
  const warehouseId=marketKey(input.warehouseId),skuId=marketKey(input.skuId);
  const reason=plain(input.reason,'Укажите причину движения товара',240);
  if(!Number.isSafeInteger(input.delta)||!input.delta||Math.abs(input.delta)>1_000_000)throw new BadRequestException('Укажите ненулевое целое изменение остатка');
  return this.db.$transaction(async tx=>{
   // Serializes replay with the same operator/request key.
   const account=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND "isActive"=TRUE AND role='ADMIN' FOR UPDATE`;
   if(!account.length)throw new ForbiddenException('Администратор недоступен');
   const movementSelect={id:true,inventoryId:true,onHandAfter:true,reservedAfter:true} as const;
   const existing=await tx.marketStockMovement.findUnique({where:{actorUserId_requestKey:{actorUserId:actor.sub,requestKey:input.requestKey}},
    select:movementSelect});
   if(existing)return existing;
   const [sku,point]=await Promise.all([
    tx.marketSku.findUnique({where:{id:skuId},select:{id:true}}),tx.marketWarehouse.findUnique({where:{id:warehouseId},select:{id:true}}),
   ]);
   if(!sku||!point)throw new NotFoundException('Точка или вариант недоступны');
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
   select:{id:true,kind:true,reason:true,onHandDelta:true,reservedDelta:true,quarantineDelta:true,onHandAfter:true,reservedAfter:true,createdAt:true,orderId:true},
   orderBy:[{createdAt:'desc'},{id:'desc'}],skip:position*pageSize,take:pageSize+1});
  return {items:items.slice(0,pageSize),hasMore:items.length>pageSize&&position<99};
 }
}
