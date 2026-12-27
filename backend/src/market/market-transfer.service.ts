import {assertOrdinaryStockHasNoMarkedUnits} from './market-marking-policy';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {requireMarketSandbox} from './market-sandbox.service';
import {canDispatchDocument} from './market-transfer-document.service';
import {canDispatch,transferClose} from './market-transfer-policy';
import type {MarketTransferDecisionDto,MarketTransferDto} from './market-transfer.dto';

type Actor=AuthenticatedRequest['user'];
type Counts={id:string;onHand:number;reserved:number};
const select={id:true,skuId:true,fromId:true,toId:true,quantity:true,state:true,reason:true,closedReason:true,createdAt:true,closedAt:true,
 sku:{select:{code:true,variant:true,product:{select:{title:true}}}},from:{select:{name:true}},to:{select:{name:true}}} as const;
function admin(actor:Actor){requireMarketSandbox();if(actor.role!=='ADMIN')throw new ForbiddenException();}
function note(value:string){
 const text=typeof value==='string'?value.trim():'';
 if(!text||text.length>240||/[\x00-\x1f\x7f]/.test(text))throw new BadRequestException('Укажите короткую причину перемещения.');
 return text;
}

@Injectable()
export class MarketTransferService{
 constructor(private readonly db:PrismaService){}
 async queue(actor:Actor,page?:string){
  admin(actor); const at=marketPage(page),limit=12;
  const rows=await this.db.marketTransfer.findMany({select,orderBy:[{state:'asc'},{createdAt:'desc'},{id:'desc'}],
   take:limit+1,skip:at*limit});
  const dispatchEnabled=canDispatchDocument();
  const available=dispatchEnabled||!!await this.db.marketTransferDocument.findFirst({select:{id:true}});
  return {items:rows.slice(0,limit),hasMore:rows.length>limit&&at<99,
   ...(available?{transferDocuments:{available:true,dispatchEnabled}}:{})};
 }
 async dispatch(actor:Actor,input:MarketTransferDto){
  admin(actor);
  const skuId=marketKey(input.skuId),fromId=marketKey(input.fromId),toId=marketKey(input.toId),reason=note(input.reason);
  if(fromId===toId)throw new BadRequestException('Выберите разные точки отправки и получения.');
  return this.db.$transaction(async tx=>{
   // Serialise request keys even if a repeated submission names another source.
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'market-transfer:'+input.requestKey}))`;
   const old=await tx.marketTransfer.findUnique({where:{requestKey:input.requestKey},select});
   if(old){
    if(old.skuId===skuId&&old.fromId===fromId&&old.toId===toId&&old.quantity===input.quantity&&old.reason===reason)return old;
    throw new ConflictException('Ключ заявки уже использован для другого перемещения.');
   }
   const activePoints=await tx.marketWarehouse.count({where:{id:{in:[fromId,toId]},isActive:true}});
   if(activePoints!==2)throw new NotFoundException('Обе точки должны быть активны.');
   await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id=${skuId} FOR SHARE`;
   await assertOrdinaryStockHasNoMarkedUnits(tx,[skuId]);
   const rows=await tx.$queryRaw<Counts[]>`SELECT id,"onHand",reserved FROM "MarketInventory" WHERE "skuId"=${skuId}
    AND "warehouseId"=${fromId} FOR UPDATE`;
   const before=rows[0];
   if(!before||!canDispatch(before,input.quantity))throw new ConflictException('Доступного остатка не хватает. Резервы заказов не тронуты.');
   const reduced=await tx.marketInventory.update({where:{id:before.id},data:{onHand:{decrement:input.quantity}},select:{id:true,onHand:true,reserved:true}});
   const transfer=await tx.marketTransfer.create({data:{skuId,fromId,toId,quantity:input.quantity,reason,requestKey:input.requestKey},select});
   await tx.marketStockMovement.create({data:{inventoryId:reduced.id,actorUserId:actor.sub,transferId:transfer.id,kind:'TRANSFER_OUT',
    reason,onHandDelta:-input.quantity,onHandAfter:reduced.onHand,reservedAfter:reduced.reserved}});
   return transfer;
  });
 }
 async close(actor:Actor,id:string,input:MarketTransferDecisionDto){
  admin(actor);id=marketKey(id);const reason=note(input.reason);
  return this.db.$transaction(async tx=>{
   const found=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketTransfer" WHERE id=${id} FOR UPDATE`;
   if(!found.length)throw new NotFoundException('Перемещение не найдено.');
   const order=await tx.marketTransfer.findUniqueOrThrow({where:{id},select});
   if(order.state==='RECEIVED'&&input.action==='RECEIVE'||order.state==='RETURNED'&&input.action==='RETURN')return order;
   const action=transferClose(order.state,input.action,order.fromId,order.toId);
   await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id=${order.skuId} FOR SHARE`;
   await assertOrdinaryStockHasNoMarkedUnits(tx,[order.skuId]);
   const coords={skuId:order.skuId,warehouseId:action.warehouseId};
   const row=await tx.marketInventory.upsert({where:{skuId_warehouseId:coords},create:coords,update:{},select:{id:true}});
   const updated=await tx.marketInventory.updateMany({where:{id:row.id,onHand:{lte:1_000_000-order.quantity}},
    data:{onHand:{increment:order.quantity}}});
   if(!updated.count)throw new ConflictException('Лимит хранения превышен. Товар остался в пути.');
   const stock=await tx.marketInventory.findUniqueOrThrow({where:{id:row.id},select:{onHand:true,reserved:true}});
   await tx.marketStockMovement.create({data:{inventoryId:row.id,actorUserId:actor.sub,transferId:id,kind:action.kind,
    reason,onHandDelta:order.quantity,onHandAfter:stock.onHand,reservedAfter:stock.reserved}});
   return tx.marketTransfer.update({where:{id},data:{state:action.state,closedAt:new Date(),closedReason:reason},select});
  },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});
 }
}
