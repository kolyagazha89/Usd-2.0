import {randomUUID} from 'node:crypto';
import {isUUID} from 'class-validator';
import {BadRequestException,ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {warehouseAdmin,type WarehouseMode} from './market-stock-access';
import {batchReference,supplierLabel} from './market-receiving-policy';
import {documentInput,documentSelect,documentView,sameDocument} from './market-receipt-document';
import {assertOrdinaryStockHasNoMarkedUnits} from './market-marking-policy';
import type {MarketLotDto,MarketReceiptDocumentDto,MarketSupplierDto} from './market-receiving.dto';

type Actor=AuthenticatedRequest['user'];
const supplierSelect={id:true,name:true,isActive:true} as const;
const select={id:true,skuId:true,warehouseId:true,supplierId:true,batchCode:true,quantity:true,unitCostMinor:true,receivedOn:true,
 sku:{select:{code:true,variant:true,product:{select:{title:true}}}},warehouse:{select:{name:true}},supplier:{select:{name:true}}} as const;

// Internal collaborator only; controllers never construct a marked receipt writer.
export type MarkedReceiptWriter={
 begin(tx:Prisma.TransactionClient):Promise<void>;
 before(tx:Prisma.TransactionClient):Promise<void>;
 open(tx:Prisma.TransactionClient,documentId:string):Promise<void>;
 lot(tx:Prisma.TransactionClient,lot:{id:string;skuId:string;warehouseId:string;quantity:number}):Promise<void>;
 replay(tx:Prisma.TransactionClient,documentId:string):Promise<void>;
};

@Injectable()
export class MarketReceivingService{
 constructor(private readonly db:PrismaService){}
 async queue(actor:Actor,page?:string,mode:WarehouseMode='sandbox'){
  warehouseAdmin(actor,mode);const at=marketPage(page),limit=12;
  const [lots,suppliers]=await Promise.all([
   this.db.marketReceivingLot.findMany({select,orderBy:[{receivedOn:'desc'},{createdAt:'desc'},{id:'desc'}],take:limit+1,skip:at*limit}),
   this.db.marketSupplier.findMany({select:supplierSelect,orderBy:[{isActive:'desc'},{name:'asc'}],take:100}),
  ]);
  return {receiptDocuments:true,lots:lots.slice(0,limit),suppliers,hasMore:lots.length>limit&&at<99};
 }
 async supplier(actor:Actor,input:MarketSupplierDto,id?:string,mode:WarehouseMode='sandbox'){
  warehouseAdmin(actor,mode);const data={...supplierLabel(input.name),isActive:input.isActive};
  try{
   if(!id)return await this.db.marketSupplier.create({data,select:supplierSelect});
   const item=await this.db.marketSupplier.updateMany({where:{id:marketKey(id)},data});
   if(!item.count)throw new NotFoundException('Поставщик не найден.');
   return {id};
  }catch(error){
   if((error as {code?:string})?.code==='P2002')throw new ConflictException('Поставщик с таким названием уже есть.');
   throw error;
  }
 }
 async receive(actor:Actor,input:MarketLotDto){
  warehouseAdmin(actor);
  const scene={skuId:marketKey(input.skuId),warehouseId:marketKey(input.warehouseId),supplierId:marketKey(input.supplierId)};
  const identity={...scene,...batchReference(input.batchCode,input.receivedOn)};
  return this.db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'market-lot:'+input.requestKey}))`;
   const old=await tx.marketReceivingLot.findUnique({where:{requestKey:input.requestKey},select});
   if(old){
    if(old.skuId===identity.skuId&&old.warehouseId===identity.warehouseId&&old.supplierId===identity.supplierId&&
     old.batchCode===identity.batchCode&&old.receivedOn===identity.receivedOn&&old.quantity===input.quantity&&old.unitCostMinor===input.unitCostMinor)return old;
    throw new ConflictException('Этот ключ прихода уже использован для другой партии.');
   }
   await this.lockReference(tx,identity);
   if(await tx.marketReceiptDocument.findFirst({where:{supplierId:identity.supplierId,warehouseId:identity.warehouseId,batchCode:identity.batchCode},select:{id:true}}))
    throw new ConflictException('Документ уже проведён; добавление отдельных позиций запрещено.');
   const sku=await tx.marketSku.findUnique({where:{id:scene.skuId},select:{id:true}});
   const point=await tx.marketWarehouse.findFirst({where:{id:scene.warehouseId,isActive:true},select:{id:true}});
   const supplier=await tx.marketSupplier.findFirst({where:{id:scene.supplierId,isActive:true},select:{id:true}});
   if(!sku||!point||!supplier)throw new NotFoundException('Товар, склад или поставщик недоступен.');
   await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id=${scene.skuId} FOR SHARE`;
   await assertOrdinaryStockHasNoMarkedUnits(tx,[scene.skuId]);
   return this.postLot(tx,actor,identity,input);
  });
 }

 private lockReference(tx:Prisma.TransactionClient, identity:{supplierId:string;warehouseId:string;batchCode:string}) {
  // Shared by document and legacy single-lot writers. The business reference is independent of requestKey.
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(18041,hashtext(${JSON.stringify([identity.supplierId,identity.warehouseId,identity.batchCode])}))`;
 }

 private async postLot(tx:Prisma.TransactionClient, actor:Actor,
   identity:{skuId:string;warehouseId:string;supplierId:string;batchCode:string;receivedOn:string},
   input:{quantity:number;unitCostMinor:number;requestKey:string},mode:WarehouseMode='sandbox'){
   const {skuId,warehouseId}=identity;
   const stock = await tx.$queryRaw<{id:string;onHand:number;reserved:number}[]>`
     INSERT INTO "MarketInventory" ("id","skuId","warehouseId","onHand","reserved","updatedAt")
     VALUES (${randomUUID()},${skuId},${warehouseId},${input.quantity},0,CURRENT_TIMESTAMP)
     ON CONFLICT ("skuId","warehouseId") DO UPDATE SET
       "onHand"="MarketInventory"."onHand"+EXCLUDED."onHand",
       "updatedAt"=GREATEST(clock_timestamp(),"MarketInventory"."updatedAt"+INTERVAL '1 millisecond')
     WHERE "MarketInventory"."onHand" <= 1000000-EXCLUDED."onHand"
     RETURNING "id","onHand","reserved"`;
   if(!stock[0])throw new ConflictException('Превышен допустимый остаток на точке. Приход не записан.');
   const after=stock[0];
   let lot:Prisma.MarketReceivingLotGetPayload<{select:typeof select}>;
   try{
    lot=await tx.marketReceivingLot.create({data:{...identity,quantity:input.quantity,unitCostMinor:input.unitCostMinor,requestKey:input.requestKey},select});
   }catch(error){
    if((error as {code?:string})?.code==='P2002')throw new ConflictException('Такая партия на этой точке уже зарегистрирована.');
    throw error;
   }
   await tx.marketStockMovement.create({data:{inventoryId:after.id,actorUserId:actor.sub,receivingLotId:lot.id,
    kind:'LOT_RECEIVE',reason:(mode==='stock'?'Приход партии ':'Тестовый приход партии ')+identity.batchCode,onHandDelta:input.quantity,
    onHandAfter:after.onHand,reservedAfter:after.reserved}});
   return lot;
 }

 async skus(actor:Actor,q?:string,mode:WarehouseMode='sandbox') {
  warehouseAdmin(actor,mode);
  if(q!==undefined && (typeof q!=='string'||q.length>100)) throw new BadRequestException('Сократите запрос до 100 символов.');
  const search=(q??'').trim();
  // LIKE metacharacters are literal SKU/name text in this operator search.
  const part={contains:search.replace(/[\\%_]/g,'\\$&'),mode:'insensitive' as const};
  const items=await this.db.marketSku.findMany({
   where:{isActive:true,currency:'RUB',...(search?{OR:[{code:part},{variant:part},{product:{title:part}}]}:{})},
   select:{id:true,code:true,variant:true,product:{select:{title:true}}},orderBy:[{code:'asc'},{id:'asc'}],take:30,
  });
  return {items:items.map(({product,...sku})=>({...sku,title:product.title}))};
 }

 async submittedDocument(actor:Actor,requestKey:string,mode:WarehouseMode='sandbox'){
  warehouseAdmin(actor,mode);
  if(!isUUID(requestKey,'4'))throw new BadRequestException('Некорректный номер операции.');
  // Absence is an observation, not permission to generate a new key: the original POST may still be in flight.
  const doc=await this.db.marketReceiptDocument.findUnique({where:{requestKey},select:documentSelect});
  return {requestKey,document:doc?documentView(doc):null};
 }
 async documents(actor:Actor,page?:string,mode:WarehouseMode='sandbox') {
  warehouseAdmin(actor,mode);
  const at=marketPage(page),limit=12;
  const result=await this.db.marketReceiptDocument.findMany({select:documentSelect,
   orderBy:[{receivedOn:'desc'},{createdAt:'desc'},{id:'desc'}],skip:at*limit,take:limit+1});
  return {items:result.slice(0,limit).map(documentView),hasMore:result.length>limit&&at<99};
 }

 async receiveDocument(actor:Actor,input:MarketReceiptDocumentDto,mode:WarehouseMode='sandbox',marked?:MarkedReceiptWriter) {
  warehouseAdmin(actor,mode);
  if(marked&&mode!=='stock')throw new NotFoundException('Поштучный приход доступен только на рабочем складе.');
  const normalized=documentInput(input),{identity,lines}=normalized;
  const {supplierId,warehouseId,batchCode}=identity;
  return this.db.$transaction(async tx=>{
   if(marked)await marked.begin(tx);
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(18042,hashtext(${input.requestKey}))`;
   const old=await tx.marketReceiptDocument.findUnique({where:{requestKey:input.requestKey},select:documentSelect});
   if(old) {
    if(!sameDocument(old,normalized)) throw new ConflictException('Этот запрос уже проведён с другими данными.');
    if(marked)await marked.replay(tx,old.id);
    else if(await tx.marketMarkedReceiptProof.findUnique({where:{documentId:old.id},select:{id:true}}))
     throw new ConflictException('Для повтора используйте поштучную накладную.');
    return documentView(old);
   }
   await this.lockReference(tx,identity);
   if(await tx.marketReceivingLot.findFirst({where:{supplierId,warehouseId,batchCode},select:{id:true}}))
    throw new ConflictException({code:'MARKET_RECEIPT_REJECTED',requestKey:input.requestKey,message:'Такой номер уже проведён для поставщика на этом складе. Проверьте журнал.'});
   // Keep the selected supplier, location and SKU active through commit; not the public storefront flag.
   const supplier=await tx.$queryRaw<{id:string}[]>`SELECT "id" FROM "MarketSupplier" WHERE "id"=${supplierId} AND "isActive" FOR SHARE`;
   const warehouse=await tx.$queryRaw<{id:string}[]>`SELECT "id" FROM "MarketWarehouse" WHERE "id"=${warehouseId} AND "isActive" FOR SHARE`;
   if(marked){
    const products=await tx.marketSku.findMany({where:{id:{in:lines.map(l=>l.skuId)}},select:{productId:true}});
    const ids=[...new Set(products.map(row=>row.productId))].sort();
    if(ids.length)await tx.$queryRaw`SELECT id FROM "MarketProduct" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE`;
   }
   const skus=await tx.$queryRaw<{id:string}[]>`SELECT "id" FROM "MarketSku" WHERE "id" IN (${Prisma.join(lines.map(l=>l.skuId))})
      AND "isActive" AND "currency"='RUB' ORDER BY "id" FOR SHARE`;
   if(!supplier.length||!warehouse.length||skus.length!==lines.length) throw new NotFoundException({code:'MARKET_RECEIPT_REJECTED',requestKey:input.requestKey,message:'Товар, склад или поставщик недоступен для этого прихода.'});
   if(marked)await marked.before(tx);
   else try{await assertOrdinaryStockHasNoMarkedUnits(tx,lines.map(l=>l.skuId))}
    catch(e){if(e instanceof ConflictException)throw new ConflictException({code:'MARKET_RECEIPT_REJECTED',requestKey:input.requestKey,
      message:'Маркированный товар требует поштучной накладной.'});throw e;}
   const doc=await tx.marketReceiptDocument.create({data:{...identity,requestKey:input.requestKey},select:{id:true}});
   if(marked)await marked.open(tx,doc.id);
   // Acquire balance rows in a deterministic order, while preserving the operator's display order.
   const sorted=[...lines].sort((a,b)=>a.skuId<b.skuId?-1:1);
   const links:{documentId:string;lotId:string;position:number}[]=[];
   for(const {skuId,quantity,unitCostMinor,position} of sorted) {
    const lot=await this.postLot(tx,actor,{...identity,skuId},{quantity,unitCostMinor,requestKey:randomUUID()},mode).catch((error:unknown)=>{
     if(error instanceof ConflictException)throw new ConflictException({code:'MARKET_RECEIPT_REJECTED',requestKey:input.requestKey,message:error.message});
     throw error;
    });
    if(marked)await marked.lot(tx,lot);
    links.push({documentId:doc.id,lotId:lot.id,position});
   }
   await tx.marketReceiptDocumentLine.createMany({data:links});
   return documentView(await tx.marketReceiptDocument.findUniqueOrThrow({where:{id:doc.id},select:documentSelect}));
  },{timeout:20_000});
 }
}
