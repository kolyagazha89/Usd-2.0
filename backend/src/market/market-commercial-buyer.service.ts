import {ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketKey,marketPage} from './market-reservation.service';

type Actor=AuthenticatedRequest['user'];
const publicOrderSelect={
 id:true,state:true,receivingMethod:true,locationLabel:true,createdAt:true,expiresAt:true,paidAt:true,closedAt:true,currency:true,goodsMinor:true,feeMinor:true,totalMinor:true,
 lines:{orderBy:{id:'asc' as const},select:{id:true,skuCode:true,title:true,variant:true,color:true,size:true,photoAssetId:true,priceMinor:true,quantity:true,subtotalMinor:true}},
 paymentIntent:{select:{state:true,dispatchState:true,lastOutcome:true,reviewAt:true}},
} satisfies Prisma.MarketCommercialOrderSelect;
type BuyerRow=Prisma.MarketCommercialOrderGetPayload<{select:typeof publicOrderSelect}>;
const hidden=()=>new NotFoundException('Заказ не найден.');
/** Buyer projection never serializes a commercial intent, provider id, private contact,
 * merchant policy or encrypted fiscal snapshot. Read-only and independent of storefront pause.
 */
export function commercialBuyerOrder(row:BuyerRow,now:Date){
 const intent=row.paymentIntent;
 const review=intent?.reviewAt!=null||intent?.lastOutcome==='LATE_SUCCESS'||intent?.lastOutcome==='REVIEW';
 const held=row.state==='HELD';
 const paymentStatus=review?'REVIEW':row.state==='FUNDS_CONFIRMED'&&intent?.state==='VERIFIED_PAID'?'FUNDS_CONFIRMED':
  row.state==='CANCELLED'?'CANCELLED':row.state==='EXPIRED'?'EXPIRED':
  !held?'REVIEW':!intent?'NOT_STARTED':intent.dispatchState==='PREPARED'?'PREPARED':intent.dispatchState==='CLAIMED'?'CHECKING':'REVIEW';
 const canStartPayment=held&&!review&&row.expiresAt>now&&(!intent||intent.dispatchState==='PREPARED');
 const canCancel=held&&!review&&(!intent||intent.dispatchState==='PREPARED');
 return {id:row.id,state:row.state,receivingMethod:row.receivingMethod,locationLabel:row.locationLabel,createdAt:row.createdAt,expiresAt:row.expiresAt,
  paidAt:row.paidAt,closedAt:row.closedAt,currency:row.currency,goodsMinor:row.goodsMinor,feeMinor:row.feeMinor,totalMinor:row.totalMinor,
  paymentStatus,canStartPayment,canCancel,fulfillmentStatus:'NOT_READY' as const,
  lines:row.lines.map(line=>({id:line.id,skuCode:line.skuCode,title:line.title,variant:line.variant,color:line.color,size:line.size,
   photoAssetId:line.photoAssetId,priceMinor:line.priceMinor,quantity:line.quantity,subtotalMinor:line.subtotalMinor}))};
}
async function requireOwnAccount(tx:Prisma.TransactionClient,actor:Actor){
 // The public controller will use a normal authenticated browser session. Keep
 // old real-order history readable through maintenance, but never in a LAN/synthetic context.
 if(['USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED'].some(k=>!!process.env[k]&&process.env[k]!=='false'))throw hidden();
 if(!actor||!['ADMIN','PARTICIPANT'].includes(actor.role)||typeof actor.sub!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(actor.sub))throw new ForbiddenException();
 const [user]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND "isActive"=true AND role::text=${actor.role} AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
 if(!user)throw new ForbiddenException('Для заказов нужен активный подтверждённый аккаунт.');
}
/** Real persisted order reading, currently internal. Mount the actor-authenticated
 * routes only alongside the complete commercial checkout/fulfillment coordinator.
 */
@Injectable()
export class MarketCommercialBuyerService {
 constructor(private readonly db:PrismaService){}
 async detail(actor:Actor,id:string){
  return this.db.$transaction(async tx=>{
   await requireOwnAccount(tx,actor);
   const row=await tx.marketCommercialOrder.findFirst({where:{id:marketKey(id),ownerId:actor.sub},select:publicOrderSelect});
   if(!row)throw hidden();return commercialBuyerOrder(row,new Date());
  });
 }
 async list(actor:Actor,page?:string){
  const position=marketPage(page),limit=20;
  return this.db.$transaction(async tx=>{
   await requireOwnAccount(tx,actor);
   const rows=await tx.marketCommercialOrder.findMany({where:{ownerId:actor.sub},select:publicOrderSelect,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:position*limit,take:limit+1});
   const now=new Date();return {items:rows.slice(0,limit).map(row=>commercialBuyerOrder(row,now)),hasMore:rows.length>limit&&position<99};
  });
 }
}
