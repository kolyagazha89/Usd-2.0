import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey} from './market-reservation.service';
import {verifyCdekRefundCancellation} from './delivery/cdek-refund-proof';
import {requireMarketSandbox} from './market-sandbox.service';

type Actor=AuthenticatedRequest['user'];
type Input={requestKey:string;confirmed:boolean;reason:string;expectedTotalMinor:number};
const stored={orderId:true,feeMinor:true,additionalUnits:true,createdAt:true,reason:true,actor:{select:{id:true,name:true}},
 approval:{select:{totalMinor:true,currency:true}}} as const;
type Stored=Prisma.MarketSandboxPaidCancellationGetPayload<{select:typeof stored}>;
export const cancellationOrder={
 providerTestAttempt:{select:{id:true,shopId:true,ownerId:true,providerId:true,state:true,fiscalState:true,fulfillment:{select:{eventId:true}},refund:true}},userId:true,
 id:true,state:true,currency:true,totalMinor:true,warehouseId:true,
 checkout:{select:{version:true,currency:true,goodsMinor:true,feeMinor:true,totalMinor:true,warehouseId:true,
  events:{where:{outcome:'APPROVED'},take:2,select:{id:true,totalMinor:true,currency:true}}}},
 shipment:{select:{state:true}}, cdekSandboxShipment:{select:{id:true}}, sandboxIssue:{select:{issuedAt:true,consumedAt:true}},
 offlineLocks:{where:{state:{in:['HELD','ISSUED']}},take:1,select:{state:true}},
 sandboxReturns:{take:1,select:{id:true}},
 lines:{orderBy:{inventory:{skuId:'asc'}},select:{inventoryId:true,quantity:true,issuedQuantity:true,priceMinor:true,subtotalMinor:true}},
 movements:{where:{kind:{in:['RESERVE','RELEASE','ISSUE','COURIER_SEND','OFFLINE_ISSUE']}},select:{kind:true,inventoryId:true,reservedDelta:true,onHandDelta:true}},
 paidCancellation:{select:{...stored,reason:true,requestKey:true,actorUserId:true}},
} satisfies Prisma.MarketOrderSelect;
type Order=Prisma.MarketOrderGetPayload<{select:typeof cancellationOrder}>;
function scope(actor:Actor){requireMarketSandbox();if(actor.role!=='ADMIN')throw new ForbiddenException();}
export async function activeCancellationAdmin(tx:Prisma.TransactionClient,actor:Actor){
 if(!(await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "isActive" FOR SHARE`).length)throw new ForbiddenException();
}
export function assessCancellation(order:Order,verifiedCarrierCancellation=false){
 const checkout=order.checkout,approval=checkout?.events[0];
 if(order.state!=='TEST_PAID')return {blocked:'Заказ не находится в статусе тестовой оплаты.'} as const;
 if(order.cdekSandboxShipment&&!verifiedCarrierCancellation)return {blocked:'Тестовое отправление СДЭК уже зарегистрировано. Сначала нужна сверка и подтверждённая отмена отправления.'} as const;
 if(order.offlineLocks.length)return {blocked:'Заказ закреплён за локальной выдачей или уже выдан на этапе.'} as const;
 if(order.shipment&&order.shipment.state!=='PACKED'||order.sandboxIssue?.issuedAt||order.sandboxIssue?.consumedAt||order.movements.some(m=>['ISSUE','COURIER_SEND','OFFLINE_ISSUE'].includes(m.kind))||
  order.lines.some(l=>l.issuedQuantity!==0)||order.sandboxReturns.length)return {blocked:'Товар уже отгружен или получен. Для полученного товара оформите возврат.'} as const;
 if(!checkout||!approval||checkout.events.length!==1||checkout.warehouseId!==order.warehouseId||order.currency!=='RUB'||
  checkout.currency!==order.currency||approval.currency!==checkout.currency||approval.totalMinor!==checkout.totalMinor||
  checkout.goodsMinor!==order.totalMinor||checkout.feeMinor<0||checkout.goodsMinor+checkout.feeMinor!==checkout.totalMinor||
  !order.lines.length||order.lines.some(l=>l.quantity<=0||l.priceMinor<=0||l.subtotalMinor!==l.quantity*l.priceMinor)||
  order.lines.reduce((a,l)=>a+l.subtotalMinor,0)!==checkout.goodsMinor)return {blocked:'Не сходятся состав заказа и подтверждение оплаты. Отмена не проведена.'} as const;
 // The aggregate SKU reserve can include other buyers. Require an untouched reservation for every line of this order.
 const held=new Map(order.movements.filter(m=>m.kind==='RESERVE'&&m.onHandDelta===0).map(m=>[m.inventoryId,m.reservedDelta]));
 if(order.movements.length!==order.lines.length||held.size!==order.lines.length||order.lines.some(l=>held.get(l.inventoryId)!==l.quantity)){
  return {blocked:'Журнал резерва не совпадает с заказом. Остатки не изменены.'} as const;
 }
 return {approvalId:approval.id,goodsMinor:checkout.goodsMinor,feeMinor:checkout.feeMinor,totalMinor:checkout.totalMinor,
  currency:checkout.currency,units:order.lines.reduce((a,l)=>a+l.quantity,0)} as const;
}
// Operator-only. Shopper and board read separate projections; never serialize a key or email.
function adminReceipt(r:Stored){
 const {totalMinor,currency}=r.approval;
 return {orderId:r.orderId,goodsMinor:totalMinor-r.feeMinor,feeMinor:r.feeMinor,totalMinor,currency,
  units:r.additionalUnits+1,createdAt:r.createdAt,reason:r.reason,operator:r.actor};
}
@Injectable()
export class MarketPaidCancellationService{
 constructor(private readonly db:PrismaService){}
 async read(actor:Actor,id:string){
  scope(actor);id=marketKey(id);
  return this.db.$transaction(async tx=>{
   await activeCancellationAdmin(tx,actor);
   const row=await tx.marketOrder.findUnique({where:{id},select:cancellationOrder});
   if(!row)throw new NotFoundException('Заказ не найден.');
   if(row.paidCancellation)return {simulation:true,receipt:adminReceipt(row.paidCancellation),quote:null,blocked:null};
   if(row.providerTestAttempt)return {simulation:true,receipt:null,quote:null,blocked:'Этот заказ оплачен через тестовую ЮKassa. Используйте возврат через провайдера.'};
   const q=assessCancellation(row);
   if('blocked' in q)return {simulation:true,receipt:null,quote:null,blocked:q.blocked};
   const {approvalId:_,...quote}=q;return {simulation:true,receipt:null,quote,blocked:null};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
 async cancel(actor:Actor,id:string,input:Input,providerRefundId?:string){
  scope(actor);id=marketKey(id);
  const reason=typeof input.reason==='string'?input.reason.trim():'';
  if(input.confirmed!==true||!Number.isSafeInteger(input.expectedTotalMinor)||input.expectedTotalMinor<1||
   !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.requestKey)||
   reason.length<3||reason.length>240)throw new BadRequestException('Укажите причину и подтвердите полную отмену.');
  const requestKey=input.requestKey.toLowerCase();
  try{const result=await this.db.$transaction(async tx=>{
   await activeCancellationAdmin(tx,actor);
   if(!(await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketOrder" WHERE id=${id} FOR UPDATE`).length)throw new NotFoundException('Заказ не найден.');
   const row=await tx.marketOrder.findUniqueOrThrow({where:{id},select:cancellationOrder});
   const a=row.providerTestAttempt,r=a?.refund;
   if(a || providerRefundId) {
    if(!a || !providerRefundId || !r || r.id!==providerRefundId || r.state!=='SUCCEEDED' || r.fiscalState!=='REGISTERED' || !r.receiptId ||
      !r.providerId || r.paymentId!==a.providerId || r.shopId!==a.shopId ||
      r.id!==requestKey || r.reason!==reason || r.totalMinor!==input.expectedTotalMinor ||
      a.ownerId!==row.userId || a.state!=='SUCCEEDED' || a.fiscalState!=='REGISTERED' ||
      !a.fulfillment?.eventId || a.fulfillment.eventId!==row.checkout?.events[0]?.id)
     throw new ConflictException('Для этого заказа нужен отдельный подтверждённый возврат ЮKassa и его чек.');
   }
   if(row.paidCancellation){
    const r=row.paidCancellation;
    if((providerRefundId||r.actorUserId===actor.sub)&&r.requestKey===requestKey&&r.reason===reason&&r.approval.totalMinor===input.expectedTotalMinor)return adminReceipt(r);
    throw new ConflictException('Заказ уже отменён. Обновите его состояние.');
   }
   const carrier=row.cdekSandboxShipment&&providerRefundId&&row.checkout?await verifyCdekRefundCancellation(tx,id,row.checkout.version):false;
   if(row.cdekSandboxShipment&&!carrier)return null; // persist a contradictory carrier observation before refusing release
   const q=assessCancellation(row,carrier);if('blocked' in q)throw new ConflictException(q.blocked);
   if(q.totalMinor!==input.expectedTotalMinor)throw new ConflictException('Сумма изменилась. Проверьте заказ повторно.');
   for(const line of row.lines){
    const n=line.quantity;
    const updated=await tx.marketInventory.updateMany({where:{id:line.inventoryId,warehouseId:row.warehouseId,reserved:{gte:n}},data:{reserved:{decrement:n}}});
    if(updated.count!==1)throw new ConflictException('Резерв не совпадает. Заказ и остатки не изменены.');
    const after=await tx.marketInventory.findUniqueOrThrow({where:{id:line.inventoryId},select:{onHand:true,reserved:true}});
    await tx.marketStockMovement.create({data:{inventoryId:line.inventoryId,orderId:id,actorUserId:actor.sub,kind:'RELEASE',reason:providerRefundId?'Полный тестовый возврат ЮKassa до отгрузки':'Полная отмена до отгрузки (песочница)',
     operationKey:'sandbox-paid-cancel',onHandDelta:0,reservedDelta:-n,onHandAfter:after.onHand,reservedAfter:after.reserved}});
   }
   const now=new Date();
   await tx.marketOrder.update({where:{id,state:'TEST_PAID'},data:{state:'CANCELLED',closedAt:now}});
   return adminReceipt(await tx.marketSandboxPaidCancellation.create({data:{orderId:id,approvalId:q.approvalId,feeMinor:q.feeMinor,additionalUnits:q.units-1,
    actorUserId:actor.sub,requestKey,reason,createdAt:now},select:stored}));
  },{timeout:30000});if(!result)throw new ConflictException('СДЭК не подтвердил отмену отправления. Резерв не освобождён.');return result;}catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw new ConflictException('Операция уже зарегистрирована. Обновите заказ.');throw e;}
 }
}
