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
 async list(actor:Actor,input:{q?:string;state?:string;method?:string;warehouse?:string;page?:string}){
  requireMarketSandbox();
  if(actor.role!=='ADMIN')throw new ForbiddenException();
  const q=orderBoardPrefix(input.q),cursor=marketPage(input.page),limit=12;
  if(input.state&&!states.includes(input.state))throw new BadRequestException('Неизвестный статус заказа.');
  if(input.method&&!methods.includes(input.method)&&input.method!=='NONE')throw new BadRequestException('Неизвестный способ получения.');
  const where:Prisma.MarketOrderWhereInput={
   ...(q?{id:{startsWith:q}}:{}),
   ...(input.state?{state:input.state as States}:{}),
   ...(input.method?{checkout:input.method==='NONE'?null:{method:input.method as Methods}}:{}),
   ...(input.warehouse?{warehouseId:marketKey(input.warehouse)}:{}),
  };
  return this.db.$transaction(async tx=>{
   const [rows,total]=await Promise.all([
    tx.marketOrder.findMany({where,skip:cursor*limit,take:limit+1,orderBy:[{createdAt:'desc'},{id:'desc'}],
     select:{id:true,state:true,currency:true,totalMinor:true,createdAt:true,expiresAt:true,
      checkout:{select:{totalMinor:true,method:true,locationLabel:true}},warehouse:{select:{name:true}},
      shipment:{select:{state:true}},sandboxIssue:{select:{issuedAt:true}},
      offlineLocks:{where:{state:'HELD'},select:{batchId:true},take:1},
      lines:{select:{id:true,title:true,variant:true,quantity:true,issuedQuantity:true}},
     }}),
    tx.marketOrder.count({where}),
   ]);
   const ids=rows.slice(0,limit).map(row=>row.id);
   const statuses=ids.length?await tx.marketSandboxReturn.groupBy({by:['orderId','state'],where:{orderId:{in:ids}},_count:{_all:true}}):[];
   const items=rows.slice(0,limit).map(row=>({id:row.id,state:row.state,currency:row.currency,createdAt:row.createdAt,
    expiresAt:row.state==='HELD'?row.expiresAt:null,grossMinor:row.checkout?.totalMinor??row.totalMinor,
    warehouse:row.warehouse.name,pointLabel:row.checkout?.locationLabel??null,method:row.checkout?.method??null,items:row.lines,
    fulfillment:orderBoardProgress({state:row.state,method:row.checkout?.method??null,shipment:row.shipment?.state??null,
     localHold:Boolean(row.offlineLocks.length),issued:Boolean(row.sandboxIssue?.issuedAt),lines:row.lines}),
    returns:returnBoardTotals(statuses.filter(item=>item.orderId===row.id).map(item=>({state:item.state,count:item._count._all}))),
   }));
   return {items,total,hasMore:rows.length>limit&&cursor<99,simulation:true};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }
}
