import {handoffEvidence,handoffPlan,providerHandoffAllowed} from './provider-sandbox/provider-test-handoff';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {requireMarketSandbox} from './market-sandbox.service';
import {canSimulateShipment,shipmentTransition,syntheticTracking} from './market-shipment-policy';
import type {MarketShipmentDto} from './market-shipment.dto';

type Actor=AuthenticatedRequest['user'];
function admin(actor:Actor){requireMarketSandbox();if(actor.role!=='ADMIN')throw new ForbiddenException();}
const shipment={state:true,revision:true,trackingCode:true,packedAt:true,sentAt:true,deliveredAt:true} as const;
const order={...handoffEvidence,id:true,createdAt:true,state:true,warehouseId:true,warehouse:{select:{name:true,isActive:true}},
 checkout:{select:{...handoffPlan,warehouseId:true,method:true,destination:true,locationLabel:true}},shipment:{select:shipment},
 lines:{select:{id:true,inventoryId:true,title:true,variant:true,quantity:true,issuedQuantity:true,inventory:{select:{skuId:true}}}}} as const;
function isCourier(row:{state:string;warehouseId:string;checkout:{warehouseId:string;method:string;destination:string|null}|null}){
 const plan=row.checkout;
 return Boolean(plan&&canSimulateShipment(row.state,plan.method,row.warehouseId,plan.warehouseId,plan.destination));
}
const actionAt=['PACK','SEND','DELIVER'] as const;

@Injectable()
export class MarketShipmentService{
 constructor(private readonly db:PrismaService){}
 async mine(actor:Actor,id:string){
  requireMarketSandbox();
  const row=await this.db.marketOrder.findFirst({where:{id:marketKey(id),userId:actor.sub},select:{
   state:true,warehouseId:true,checkout:{select:{warehouseId:true,method:true,destination:true,locationLabel:true}},shipment:{select:shipment},
  }});
  if(!row)throw new NotFoundException('Тестовый заказ не найден');
  if(!isCourier(row))return {courier:false,shipment:null,simulation:true};
  return {courier:true,location:row.checkout?.locationLabel,shipment:row.shipment,simulation:true};
 }
 async queue(actor:Actor,state?:string,page?:string,orderId?:string){
  admin(actor);const at=marketPage(page),limit=12;
  const filter=state??'AWAITING';
  if(!['AWAITING','PACKED','SENT','DELIVERED'].includes(filter))throw new BadRequestException('Неизвестный статус доставки.');
  const rows=await this.db.marketOrder.findMany({where:{state:'TEST_PAID',
   checkout:{method:'COURIER',destination:{in:['DEMO_CITY','DEMO_REGION']}},
   ...(orderId===undefined?{}:{id:marketKey(orderId)}),
   ...(orderId!==undefined&&state===undefined?{}:{shipment:filter==='AWAITING'?null:{state:filter as 'PACKED'|'SENT'|'DELIVERED'}})},
   select:order,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:at*limit,take:limit+1});
  return {items:rows.slice(0,limit).filter(isCourier).map(row=>({id:row.id,createdAt:row.createdAt,
   warehouse:row.warehouse.name,location:row.checkout?.locationLabel,shipment:row.shipment,
   items:row.lines.map(({id,title,variant,quantity})=>({id,title,variant,quantity}))})),hasMore:rows.length>limit&&at<99,simulation:true};
 }
 async change(actor:Actor,id:string,input:MarketShipmentDto){
  admin(actor);id=marketKey(id);
  return this.db.$transaction(async tx=>{
   if(!(await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOrder" WHERE id=${id} FOR UPDATE`).length){
    throw new NotFoundException('Тестовый заказ не найден');
   }
   const row=await tx.marketOrder.findUniqueOrThrow({where:{id},select:order});
   if(!isCourier(row)||!row.lines.length)throw new NotFoundException('Заказ не доступен для тестовой доставки.');
   const receipt=await tx.marketSandboxShipmentEvent.findUnique({where:{orderId_requestKey:{orderId:id,requestKey:input.requestKey}},
    select:{state:true,revision:true}});
   if(receipt){
    if(receipt.revision!==input.revision+1||actionAt[input.revision]!==input.action)throw new ConflictException('Этот ключ уже использован для другого действия.');
    return {shipment:row.shipment,simulation:true};
   }
   if(!providerHandoffAllowed(row))throw new ConflictException('Тестовое подтверждение платежа требует сверки. Отправление не изменено.');
   const prev=row.shipment;
   if((prev?.revision??0)!==input.revision||row.lines.some(line=>line.issuedQuantity!==0))throw new ConflictException('Тестовый статус доставки изменился.');
   const step=shipmentTransition(prev?.state??null,input.action);
   const now=new Date(Math.max(Date.now(),prev?.sentAt?.getTime()??0,prev?.packedAt.getTime()??0));
   if(step.removeStock){
    if(!row.warehouse.isActive)throw new ConflictException('Точка закрыта. Товар остался зарезервирован.');
    const ordered=[...row.lines].sort((a,b)=>a.inventory.skuId<b.inventory.skuId?-1:a.inventory.skuId>b.inventory.skuId?1:0);
    for(const line of ordered){
     const n=line.quantity;
     const moved=await tx.marketInventory.updateMany({where:{id:line.inventoryId,warehouseId:row.warehouseId,onHand:{gte:n},reserved:{gte:n}},
      data:{onHand:{decrement:n},reserved:{decrement:n}}});
     if(!moved.count)throw new ConflictException('Остаток не совпадает. Отправка не завершена.');
     const after=await tx.marketInventory.findUniqueOrThrow({where:{id:line.inventoryId},select:{onHand:true,reserved:true}});
     await tx.marketStockMovement.create({data:{inventoryId:line.inventoryId,orderId:id,actorUserId:actor.sub,
      kind:'COURIER_SEND',operationKey:'test-courier',reason:'Отправка тестовой посылки',onHandDelta:-n,reservedDelta:-n,
      onHandAfter:after.onHand,reservedAfter:after.reserved}});
    }
   }
   if(step.allowReturn){
    for(const line of row.lines)await tx.marketOrderLine.update({where:{id:line.id},data:{issuedQuantity:line.quantity}});
   }
   const revision=input.revision+1;
   const next=prev?await tx.marketSandboxShipment.update({where:{orderId:id},data:{
    state:step.next,revision,...(step.removeStock?{sentAt:now}:{deliveredAt:now})},select:shipment}):
    await tx.marketSandboxShipment.create({data:{orderId:id,state:step.next,revision,packedAt:now,trackingCode:syntheticTracking(id)},select:shipment});
   await tx.marketSandboxShipmentEvent.create({data:{orderId:id,actorUserId:actor.sub,requestKey:input.requestKey,state:step.next,revision}});
   return {shipment:next,simulation:true};
  });
 }
}
