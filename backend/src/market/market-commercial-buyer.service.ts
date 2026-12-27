import {ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {commercialHistoryAllowed} from './market-commercial-config';
import {marketKey,marketPage} from './market-reservation.service';

type Actor=AuthenticatedRequest['user'];
const publicOrderSelect={
 id:true,state:true,receivingMethod:true,locationLabel:true,createdAt:true,expiresAt:true,paidAt:true,closedAt:true,currency:true,goodsMinor:true,feeMinor:true,totalMinor:true,
 lines:{orderBy:{id:'asc' as const},select:{id:true,inventoryId:true,skuCode:true,title:true,variant:true,color:true,size:true,photoAssetId:true,priceMinor:true,quantity:true,subtotalMinor:true}},
 refundIntents:{select:{state:true,amountMinor:true,refundReceipt:{select:{kind:true,orderId:true,amountMinor:true}}}},
 paymentIntent:{select:{state:true,dispatchState:true,lastOutcome:true,reviewAt:true}},
 fulfillment:{select:{prepaymentState:true,assembledAt:true,prepaymentReceipt:{select:{kind:true,orderId:true,amountMinor:true}}}},
 handovers:{select:{issuedAt:true,amountMinor:true,fiscalState:true,fiscalReceipt:{select:{kind:true,orderId:true,amountMinor:true}},lines:{select:{orderLineId:true,quantity:true,movement:{select:{id:true,kind:true,inventoryId:true,operationKey:true,onHandDelta:true,reservedDelta:true}}}}}},
 cdekShipment:{select:{trackingNumber:true,carrierState:true,carrierStatusAt:true,carrierCheckedAt:true,createClaimedAt:true,cancelClaimedAt:true,dispatchedAt:true,reviewCode:true,
  lines:{select:{orderLineId:true,quantity:true,movementId:true}}}},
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
 const refunds=row.refundIntents??[];
 const validRefunds=refunds.filter(r=>r.state==='REGISTERED'&&r.refundReceipt?.kind==='REFUND'&&r.refundReceipt.orderId===row.id&&r.refundReceipt.amountMinor===r.amountMinor&&Number.isSafeInteger(r.amountMinor)&&r.amountMinor>0);
 const refundedMinor=validRefunds.reduce((sum,r)=>sum+r.amountMinor,0);
 const refundReview=validRefunds.length!==refunds.filter(r=>r.state==='REGISTERED').length||refundedMinor>row.totalMinor||row.state==='REFUNDED'&&refundedMinor!==row.totalMinor;
 const refundStatus=refundReview?'REVIEW':row.state==='REFUNDED'?'REFUNDED':refunds.some(r=>r.state!=='REGISTERED')?'CHECKING':refundedMinor>0?'PARTIAL':'NONE';
 const paymentStatus=refundReview?'REVIEW':row.state==='REFUNDED'?'REFUNDED':review?'REVIEW':row.state==='FUNDS_CONFIRMED'&&intent?.state==='VERIFIED_PAID'?'FUNDS_CONFIRMED':
  row.state==='CANCELLED'?'CANCELLED':row.state==='EXPIRED'?'EXPIRED':
  !held?'REVIEW':!intent?'NOT_STARTED':intent.dispatchState==='PREPARED'?'PREPARED':intent.dispatchState==='CLAIMED'?'CHECKING':'REVIEW';
 const canStartPayment=held&&!review&&row.expiresAt>now&&(!intent||intent.dispatchState==='PREPARED');
 const canCancel=held&&!review&&(!intent||intent.dispatchState==='PREPARED');
 const carrier=row.receivingMethod==='COURIER'?row.cdekShipment:null;
 const handovers=row.handovers??[],fulfillment=row.fulfillment;
 const byLine=new Map(row.lines.map(line=>[line.id,line])),issued=new Map<string,number>();
 let validHandovers=true;
 for(const h of handovers)for(const line of h.lines){
  const ordered=byLine.get(line.orderLineId),move=line.movement;
  const verified=carrier?carrier.carrierState==='DELIVERED'&&carrier.dispatchedAt!==null&&
    carrier.carrierStatusAt?.getTime()===h.issuedAt.getTime()&&move.kind==='COURIER_SEND'&&move.operationKey===row.id&&
    carrier.lines.some(x=>x.orderLineId===line.orderLineId&&x.quantity===line.quantity&&x.movementId===move.id):
    row.receivingMethod!=='COURIER'&&move.kind==='ISSUE';
  if(!verified||!ordered||!Number.isSafeInteger(line.quantity)||line.quantity<1||move.inventoryId!==ordered.inventoryId||move.onHandDelta!==-line.quantity||move.reservedDelta!==-line.quantity){validHandovers=false;continue;}
  const n=(issued.get(line.orderLineId)??0)+line.quantity;issued.set(line.orderLineId,n);if(n>ordered.quantity)validHandovers=false;
 }
 const orderedUnits=row.lines.reduce((a,line)=>a+line.quantity,0),issuedUnits=validHandovers?[...issued.values()].reduce((a,n)=>a+n,0):null;
 const prepayment=fulfillment?.prepaymentReceipt;
 const prepaymentStatus=fulfillment?.prepaymentState==='REGISTERED'?(prepayment?.kind==='PREPAYMENT'&&prepayment.orderId===row.id&&prepayment.amountMinor===row.totalMinor?'REGISTERED':'REVIEW'):
  fulfillment?.prepaymentState==='REVIEW'?'REVIEW':row.state==='FUNDS_CONFIRMED'?'AWAITING':'NOT_STARTED';
 const settlementStatus=!handovers.length?'NOT_STARTED':handovers.some(h=>h.fiscalState==='REVIEW'||h.fiscalState==='NOT_SENT'||h.fiscalState==='REGISTERED'&&(!h.fiscalReceipt||h.fiscalReceipt.orderId!==row.id||h.fiscalReceipt.kind!=='SETTLEMENT'||h.fiscalReceipt.amountMinor!==h.amountMinor))?'REVIEW':
  handovers.every(h=>h.fiscalState==='REGISTERED')?'REGISTERED':'AWAITING';
 const deliveryStatus=carrier&&row.state==='FUNDS_CONFIRMED' ?
  carrier.carrierState==='REMOVED'?'DELIVERY_CANCELLED':carrier.cancelClaimedAt?'DELIVERY_CHECKING':
  carrier.carrierState==='NOT_DELIVERED'?'DELIVERY_REFUSED':
  carrier.carrierState==='DELIVERED'&&issuedUnits===orderedUnits&&orderedUnits>0?'DELIVERED':
  carrier.reviewCode||!validHandovers||carrier.carrierState==='DELIVERED'?'DELIVERY_CHECKING':
  carrier.dispatchedAt&&carrier.carrierState==='AT_PICKUP'?'AT_CDEK_POINT':
  carrier.dispatchedAt?'IN_DELIVERY':carrier.createClaimedAt?'DELIVERY_PREPARING':'PACKED':null;
 const deliveryTracking=carrier?.carrierCheckedAt&&carrier.dispatchedAt&&!carrier.cancelClaimedAt&&
  /^\d{5,24}$/.test(carrier.trackingNumber??'')?carrier.trackingNumber:null;
 const fulfillmentStatus=!validHandovers?'REVIEW':deliveryStatus??(issuedUnits===orderedUnits&&orderedUnits>0?'ISSUED':issuedUnits&&issuedUnits>0?'PARTIAL':
  !review&&row.state==='FUNDS_CONFIRMED'&&prepaymentStatus==='REGISTERED'&&fulfillment?.assembledAt?(row.receivingMethod==='COURIER'?'PACKED':'READY_FOR_PICKUP'):'NOT_READY');
 return {id:row.id,state:row.state,receivingMethod:row.receivingMethod,locationLabel:row.locationLabel,createdAt:row.createdAt,expiresAt:row.expiresAt,
  paidAt:row.paidAt,closedAt:row.closedAt,currency:row.currency,goodsMinor:row.goodsMinor,feeMinor:row.feeMinor,totalMinor:row.totalMinor,
  paymentStatus,refundStatus,refundedMinor:refundReview?null:refundedMinor,canStartPayment,canCancel,fulfillmentStatus,prepaymentStatus,settlementStatus,issuedUnits,orderedUnits,deliveryTracking,
  lines:row.lines.map(line=>({id:line.id,skuCode:line.skuCode,title:line.title,variant:line.variant,color:line.color,size:line.size,
   photoAssetId:line.photoAssetId,priceMinor:line.priceMinor,quantity:line.quantity,subtotalMinor:line.subtotalMinor}))};
}
async function requireOwnAccount(tx:Prisma.TransactionClient,actor:Actor){
 // The public controller will use a normal authenticated browser session. Keep
 // old real-order history readable through maintenance, but never in a LAN/synthetic context.
 if(!commercialHistoryAllowed())throw hidden();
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
 /** Readback after an unknown reserve response. Never replays a reservation or touches stock. */
 async recover(actor:Actor,requestKey:string){
  if(typeof requestKey!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestKey))throw hidden();
  return this.db.$transaction(async tx=>{
   await requireOwnAccount(tx,actor);
   const row=await tx.marketCommercialOrder.findUnique({where:{ownerId_requestKey:{ownerId:actor.sub,requestKey:requestKey.toLowerCase()}},select:publicOrderSelect});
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
