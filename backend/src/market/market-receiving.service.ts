import {ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {requireMarketSandbox} from './market-sandbox.service';
import {batchReference,supplierLabel} from './market-receiving-policy';
import type {MarketLotDto,MarketSupplierDto} from './market-receiving.dto';

type Actor=AuthenticatedRequest['user'];
function admin(actor:Actor){requireMarketSandbox();if(actor.role!=='ADMIN')throw new ForbiddenException();}
const supplierSelect={id:true,name:true,isActive:true} as const;
const select={id:true,skuId:true,warehouseId:true,supplierId:true,batchCode:true,quantity:true,unitCostMinor:true,receivedOn:true,
 sku:{select:{code:true,variant:true,product:{select:{title:true}}}},warehouse:{select:{name:true}},supplier:{select:{name:true}}} as const;

@Injectable()
export class MarketReceivingService{
 constructor(private readonly db:PrismaService){}
 async queue(actor:Actor,page?:string){
  admin(actor);const at=marketPage(page),limit=12;
  const [lots,suppliers]=await Promise.all([
   this.db.marketReceivingLot.findMany({select,orderBy:[{receivedOn:'desc'},{createdAt:'desc'},{id:'desc'}],take:limit+1,skip:at*limit}),
   this.db.marketSupplier.findMany({select:supplierSelect,orderBy:[{isActive:'desc'},{name:'asc'}],take:100}),
  ]);
  return {lots:lots.slice(0,limit),suppliers,hasMore:lots.length>limit&&at<99};
 }
 async supplier(actor:Actor,input:MarketSupplierDto,id?:string){
  admin(actor);const data={...supplierLabel(input.name),isActive:input.isActive};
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
  admin(actor);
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
   const [sku,point,supplier]=await Promise.all([
    tx.marketSku.findUnique({where:{id:scene.skuId},select:{id:true}}),
    tx.marketWarehouse.findFirst({where:{id:scene.warehouseId,isActive:true},select:{id:true}}),
    tx.marketSupplier.findFirst({where:{id:scene.supplierId,isActive:true},select:{id:true}}),
   ]);
   if(!sku||!point||!supplier)throw new NotFoundException('Товар, склад или поставщик недоступен.');
   const {skuId,warehouseId}=scene;
   const stock=await tx.marketInventory.upsert({
    where:{skuId_warehouseId:{skuId,warehouseId}},create:{skuId,warehouseId},update:{},select:{id:true},
   });
   const adjusted=await tx.marketInventory.updateMany({where:{id:stock.id,onHand:{lte:1_000_000-input.quantity}},
    data:{onHand:{increment:input.quantity}}});
   if(!adjusted.count)throw new ConflictException('Превышен допустимый остаток на точке. Приход не записан.');
   const after=await tx.marketInventory.findUniqueOrThrow({where:{id:stock.id},select:{onHand:true,reserved:true}});
   let lot:Prisma.MarketReceivingLotGetPayload<{select:typeof select}>;
   try{
    lot=await tx.marketReceivingLot.create({data:{...identity,quantity:input.quantity,unitCostMinor:input.unitCostMinor,requestKey:input.requestKey},select});
   }catch(error){
    if((error as {code?:string})?.code==='P2002')throw new ConflictException('Такая партия на этой точке уже зарегистрирована.');
    throw error;
   }
   await tx.marketStockMovement.create({data:{inventoryId:stock.id,actorUserId:actor.sub,receivingLotId:lot.id,
    kind:'LOT_RECEIVE',reason:'Тестовый приход партии '+identity.batchCode,onHandDelta:input.quantity,
    onHandAfter:after.onHand,reservedAfter:after.reserved}});
   return lot;
  });
 }
}
