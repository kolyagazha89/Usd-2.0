import {BadRequestException,ForbiddenException,Injectable} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';
import {requireMarketSandbox} from './market-sandbox.service';
import {orderBoardPrefix,orderBoardProgress,returnBoardTotals} from './market-order-board-policy';

type Actor=AuthenticatedRequest['user'];
type States='HELD'|'TEST_PAID'|'CANCELLED'|'EXPIRED';
type Methods='PICKUP'|'EVENT'|'COURIER';
const states=['HELD','TEST_PAID','CANCELLED','EXPIRED'];
const methods=['PICKUP','EVENT','COURIER'];

@Injectable()
export class MarketOrderBoardService{
 constructor(private readonly db:PrismaService){}
 async list(actor:Actor,input:{q?:string;state?:string;method?:string;warehouse?:string;event?:string;unissued?:string;page?:string}){
  requireMarketSandbox();
  if(actor.role!=='ADMIN')throw new ForbiddenException();
  const q=orderBoardPrefix(input.q),cursor=marketPage(input.page),limit=12;
  if(input.state&&!states.includes(input.state))throw new BadRequestException('Неизвестный статус заказа.');
  if(input.method&&!methods.includes(input.method)&&input.method!=='NONE')throw new BadRequestException('Неизвестный способ получения.');
  const event=input.event?marketKey(input.event):undefined,unissued=input.unissued==='1';
  if(input.unissued!==undefined&&!unissued)throw new BadRequestException('Некорректный фильтр выдачи.');
  if(event&&input.method&&input.method!=='EVENT')throw new BadRequestException('Для этапа выберите выдачу на этапе.');
  if(unissued&&(!event||(input.state&&input.state!=='TEST_PAID'))){
   throw new BadRequestException('Невыданные заказы относятся к оплаченным заказам выбранного этапа.');
  }
  const outstanding:Prisma.MarketOrderWhereInput={
   lines:{some:{issuedQuantity:{lt:this.db.marketOrderLine.fields.quantity}}},
  };
  const where:Prisma.MarketOrderWhereInput={
   ...(q?{id:{startsWith:q}}:{}),
   ...(unissued?{state:'TEST_PAID'}:input.state?{state:input.state as States}:{}),
   ...(event?(unissued||input.state==='TEST_PAID'?{checkout:{method:'EVENT',eventId:event}}:{OR:[
    {checkout:{method:'EVENT',eventId:event}},{checkout:null,receivingMethod:'EVENT',receivingStageId:event}]}):
    input.method?(input.method==='NONE'?{checkout:null,receivingMethod:null}:{OR:[{checkout:{method:input.method as Methods}},{checkout:null,receivingMethod:input.method}]}):{}),
   ...(input.warehouse?{warehouseId:marketKey(input.warehouse)}:{}),
   ...(unissued?outstanding:{}),
  };
  return this.db.$transaction(async tx=>{
   const [rows,total,events]=await Promise.all([
    tx.marketOrder.findMany({where,skip:cursor*limit,take:limit+1,orderBy:[{createdAt:'desc'},{id:'desc'}],
     select:{id:true,state:true,currency:true,totalMinor:true,createdAt:true,expiresAt:true,receivingMethod:true,receivingStageId:true,
      checkout:{select:{totalMinor:true,method:true,locationLabel:true,eventId:true,destination:true}},providerTestAttempt:{select:{id:true}},cdekSandboxShipment:{select:{id:true,handover:{select:{createdAt:true}}}},warehouse:{select:{name:true}},
      paidCancellation:{select:{approval:{select:{totalMinor:true}},createdAt:true}},shipment:{select:{state:true}},sandboxIssue:{select:{issuedAt:true}},
      offlineLocks:{where:{state:'HELD'},select:{batchId:true},take:1},
      lines:{select:{id:true,title:true,variant:true,quantity:true,issuedQuantity:true}},
     }}),
    tx.marketOrder.count({where}),
    tx.$queryRaw<{id:string;label:string;date:Date|null}[]>`
     SELECT recent."eventId" AS id, recent."locationLabel" AS label, stage.date
     FROM (
      SELECT DISTINCT ON ("eventId") "eventId","locationLabel","updatedAt" FROM (
       SELECT id,"eventId","locationLabel","updatedAt" FROM "MarketSandboxCheckout" WHERE "eventId" IS NOT NULL AND method='EVENT'
       UNION ALL
       SELECT o.id,o."receivingStageId",g.name,o."createdAt" FROM "MarketOrder" o JOIN "Stage" g ON g.id=o."receivingStageId" AND NOT g."isDeleted"
       WHERE o."receivingMethod"='EVENT' AND NOT EXISTS(SELECT 1 FROM "MarketSandboxCheckout" c WHERE c."orderId"=o.id)
      ) relevant ORDER BY "eventId","updatedAt" DESC,id DESC
     ) recent LEFT JOIN "Stage" stage ON stage.id=recent."eventId" AND NOT stage."isDeleted"
     ORDER BY recent."updatedAt" DESC,recent."eventId" ASC LIMIT 50
    `,
   ]);
   const emptySummary={paidOrders:0,unissuedOrders:0,orderedUnits:0,issuedUnits:0,remainingUnits:0};
   let eventSummary=event?emptySummary:null;
   if(event&&(!input.state||input.state==='TEST_PAID')){
    const paidWhere:Prisma.MarketOrderWhereInput={...where,state:'TEST_PAID',checkout:{method:'EVENT',eventId:event}};
    const [paidOrders,unissuedOrders,units]=await Promise.all([
     unissued?total:tx.marketOrder.count({where:paidWhere}),
     unissued?total:tx.marketOrder.count({where:{...paidWhere,...outstanding}}),
     tx.marketOrderLine.aggregate({where:{order:paidWhere},_sum:{quantity:true,issuedQuantity:true}}),
    ]);
    const orderedUnits=units._sum.quantity??0,issuedUnits=units._sum.issuedQuantity??0;
    eventSummary={paidOrders,unissuedOrders,orderedUnits,issuedUnits,remainingUnits:Math.max(0,orderedUnits-issuedUnits)};
   }
   const ids=rows.slice(0,limit).map(row=>row.id);
   const statuses=ids.length?await tx.marketSandboxReturn.groupBy({by:['orderId','state'],where:{orderId:{in:ids}},_count:{_all:true}}):[];
   const items=rows.slice(0,limit).map(row=>{
    const method=row.checkout?.method??(row.receivingMethod&&methods.includes(row.receivingMethod)?row.receivingMethod as Methods:null);
    const eventId=row.checkout?.eventId??(method==='EVENT'?row.receivingStageId??null:null);
    const pointLabel=row.checkout?.locationLabel??(method==='PICKUP'?row.warehouse.name:method==='EVENT'?events.find(e=>e.id===eventId)?.label??null:null);
    return {id:row.id,state:row.state,currency:row.currency,createdAt:row.createdAt,
    paidCancellation:row.paidCancellation?{createdAt:row.paidCancellation.createdAt,totalMinor:row.paidCancellation.approval.totalMinor}:null,expiresAt:row.state==='HELD'?row.expiresAt:null,grossMinor:row.checkout?.totalMinor??row.totalMinor,
    providerOrder:!!row.providerTestAttempt,cdekOrder:row.checkout?.destination==='CDEK'||!!row.cdekSandboxShipment,
    warehouse:row.warehouse.name,pointLabel,method,eventId,items:row.lines,
    fulfillment:orderBoardProgress({state:row.state,method,shipment:row.cdekSandboxShipment?.handover?'SENT':row.shipment?.state??null,
     localHold:Boolean(row.offlineLocks.length),issued:Boolean(row.sandboxIssue?.issuedAt),lines:row.lines}),
    returns:returnBoardTotals(statuses.filter(item=>item.orderId===row.id).map(item=>({state:item.state,count:item._count._all}))),
   };});
   return {items,total,events,eventSummary,hasMore:rows.length>limit&&cursor<99,simulation:true};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
