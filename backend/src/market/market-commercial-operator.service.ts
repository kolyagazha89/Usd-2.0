import {BadRequestException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma,MarketCommercialOrderState,MarketCommercialReceivingMethod} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketConnectionUsesUtc} from './market-connection-clock';
import {commercialHistoryAllowed} from './market-commercial-config';
import {operatorCourierDispatched,operatorCourierLineReview,operatorCourierRefused,operatorCourierRefundReview,
 operatorCourierStockReview,operatorIssueMovement,operatorPhysicalRefund} from './market-commercial-operator-courier-queue';
import {projectCommercialOperatorOrder,projectCommercialOperatorDetail,type CommercialOperatorOrderRow,type CommercialOperatorOrderDetail} from './market-commercial-operator-model';

type Actor=AuthenticatedRequest['user'];
type Tx=Prisma.TransactionClient;
export type CommercialOperatorFilter={orderRef?:string;usdId?:string;state?:string;warehouseId?:string;receiving?:string;queue?:'ALL'|'RECONCILIATION';cursor?:string};
export type CommercialOperatorPage={items:CommercialOperatorOrderRow[];total:number;nextCursor:string|null};
const limit=20;
const txOptions={isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead,timeout:15_000};
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
const notFound=()=>new NotFoundException('Заказ не найден.');
// Allowlist. Only provider reference presence is projected; no owner, session, provider ID, checkout snapshot, hash or credentials are returned.
const receiptSelect={orderId:true,kind:true,shopId:true,paymentId:true,providerReceiptId:true,snapshotDigest:true,amountMinor:true,registeredAt:true} as const;
const movementSelect={inventoryId:true,kind:true,reservedDelta:true,onHandDelta:true,quarantineDelta:true,operationKey:true} as const;
export const commercialOperatorOrderSelect={id:true,state:true,currency:true,goodsMinor:true,feeMinor:true,totalMinor:true,warehouseId:true,warehouseLabel:true,
 receivingMethod:true,stageId:true,locationLabel:true,createdAt:true,expiresAt:true,paidAt:true,closedAt:true,
 lines:{orderBy:[{skuCode:'asc'},{id:'asc'}],select:{id:true,inventoryId:true,skuCode:true,title:true,variant:true,color:true,size:true,priceMinor:true,quantity:true,subtotalMinor:true,
  stockLinks:{select:{kind:true,movement:{select:movementSelect}}}}},
 paymentIntent:{select:{state:true,amountMinor:true,currency:true,providerId:true,shopId:true,snapshotDigest:true,dispatchState:true,claimedAt:true,notSentAt:true,lastOutcome:true,observedAt:true,reviewAt:true,reviewReason:true}},
 fulfillment:{select:{prepaymentState:true,checkedAt:true,assembledAt:true,prepaymentReceipt:{select:receiptSelect}}},
 handovers:{select:{id:true,requestKey:true,amountMinor:true,issuedAt:true,fiscalState:true,fiscalProviderId:true,fiscalObservedProviderId:true,fiscalReviewCode:true,
  fiscalReceipt:{select:receiptSelect},lines:{select:{orderLineId:true,quantity:true,movementId:true,movement:{select:movementSelect}}}}},
 cdekShipment:{select:{orderId:true,bindingDigest:true,providerId:true,trackingNumber:true,createClaimedAt:true,cancelClaimedAt:true,
  carrierState:true,carrierStatus:true,carrierStatusAt:true,carrierCheckedAt:true,dispatchedAt:true,dispatchRequestKey:true,reviewCode:true,
  lines:{select:{orderId:true,orderLineId:true,quantity:true,movementId:true,movement:{select:movementSelect}}}}},
 refundIntents:{orderBy:{sequence:'asc'},select:{id:true,sequence:true,kind:true,state:true,amountMinor:true,refundDelivery:true,createdAt:true,observedAt:true,reviewCode:true,providerRefundId:true,refundReceipt:{select:receiptSelect},
  externalAdjudicationId:true,externalAdjudication:{select:{id:true,orderId:true,providerRefundId:true,providerReceiptId:true,amountMinor:true,registeredAt:true,confirmedAt:true}},
  cdekReturn:{select:{refundId:true,orderId:true,directProviderId:true,bindingDigest:true,reverseProviderId:true,reverseTracking:true,kind:true,deliveredAt:true,checkedAt:true,receivedAt:true,quantities:true}},
  lines:{select:{orderLineId:true,quantity:true,disposition:true,decidedAt:true,quarantineMovement:{select:movementSelect},dispositionMovement:{select:movementSelect}}}}},
} satisfies Prisma.MarketCommercialOrderSelect;

function optional(input:Record<string,unknown>,key:string){
 const value=input[key];if(value===undefined)return '';
 if(typeof value!=='string'||value.length>240)throw new BadRequestException('Некорректный фильтр заказов.');
 return value.trim();
}
function readCursor(raw:string){
 if(!raw)return null;
 if(!/^[A-Za-z0-9_-]{1,160}$/.test(raw))throw new BadRequestException('Некорректная страница заказов.');
 try{
  const data=Buffer.from(raw,'base64url');if(data.toString('base64url')!==raw)throw Error();
  const tuple=JSON.parse(data.toString('utf8'));
  if(!Array.isArray(tuple)||tuple.length!==2||typeof tuple[0]!=='string'||!uuid(tuple[1]))throw Error();
  const createdAt=new Date(tuple[0]);if(createdAt.toISOString()!==tuple[0])throw Error();
  return {createdAt,id:tuple[1].toLowerCase()};
 }catch{throw new BadRequestException('Некорректная страница заказов.');}
}
function cursorOf(row:{createdAt:Date;id:string}){return Buffer.from(JSON.stringify([row.createdAt.toISOString(),row.id]),'utf8').toString('base64url');}
export function readCommercialOperatorFilter(input:unknown){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new BadRequestException('Некорректный фильтр заказов.');
 const value=input as Record<string,unknown>;
 if(Object.keys(value).some(key=>!['orderRef','usdId','state','warehouseId','receiving','queue','cursor'].includes(key)))throw new BadRequestException('Некорректный фильтр заказов.');
 const orderRef=optional(value,'orderRef').replace(/^[№#]\s*/,'').toLowerCase(),usdId=optional(value,'usdId').toLowerCase(),
  state=optional(value,'state'),warehouseId=optional(value,'warehouseId'),receiving=optional(value,'receiving'),queue=optional(value,'queue')||'ALL';
 if(orderRef&&!/^[a-f0-9][a-f0-9-]{3,35}$/.test(orderRef))throw new BadRequestException('Укажите минимум четыре символа номера заказа.');
 if(usdId&&!/^[a-f0-9]{48}$/.test(usdId))throw new BadRequestException('Нужен полный USD ID.');
 if(state&&!Object.hasOwn(MarketCommercialOrderState,state))throw new BadRequestException('Неизвестный статус заказа.');
 if(receiving&&!Object.hasOwn(MarketCommercialReceivingMethod,receiving))throw new BadRequestException('Неизвестный способ получения.');
 if(warehouseId&&!/^[a-z0-9_-]{1,128}$/i.test(warehouseId))throw new BadRequestException('Некорректный склад.');
 if(queue!=='ALL'&&queue!=='RECONCILIATION')throw new BadRequestException('Неизвестная очередь заказов.');
 return {orderRef,usdId,state,warehouseId,receiving,queue,cursor:readCursor(optional(value,'cursor'))};
}
async function requireOperator(tx:Tx,actor:Actor){
 if(!commercialHistoryAllowed())throw notFound();
 if(actor?.role!=='ADMIN'||typeof actor.sub!=='string'||!await tx.user.findFirst({where:{id:actor.sub,role:'ADMIN',isActive:true,emailVerifiedAt:{not:null}},select:{id:true}}))throw new ForbiddenException('Коммерческие заказы доступны только активному администратору.');
 if(!await marketConnectionUsesUtc(tx))throw new ServiceUnavailableException('Складскому подключению требуется UTC.');
}

/**
 * Dormant read-side only. No controller registration, provider requests, fulfillment grants,
 * or reliance on the public store/stock admission switches. A closed storefront still needs reconciliation.
 */
@Injectable()
export class MarketCommercialOperatorService{
 constructor(private readonly db:PrismaService){}
 async list(actor:Actor,input:CommercialOperatorFilter={}):Promise<CommercialOperatorPage>{
  return this.db.$transaction(async tx=>{
   await requireOperator(tx,actor);
   const f=readCommercialOperatorFilter(input),[{now}]=await tx.$queryRaw<{now:Date}[]>`SELECT transaction_timestamp() AS now`;
   const clauses:Prisma.Sql[]=[Prisma.sql`TRUE`];
   if(f.orderRef)clauses.push(Prisma.sql`o.id LIKE ${f.orderRef+'%'}`);
   if(f.state)clauses.push(Prisma.sql`o.state::text=${f.state}`);
   if(f.warehouseId)clauses.push(Prisma.sql`o."warehouseId"=${f.warehouseId}`);
   if(f.receiving)clauses.push(Prisma.sql`o."receivingMethod"::text=${f.receiving}`);
   // Exact current canonical USD ID may locate orders, but is never a pickup proof or permission.
   // Do not return or log the token, buyer, contact fields, historical redirects or raw customer IDs.
   if(f.usdId)clauses.push(Prisma.sql`EXISTS(SELECT 1 FROM "User" u JOIN "Participant" p ON p.id=u."participantId"
    WHERE u.id=o."ownerId" AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL AND p."usdIdToken"=${f.usdId}
      AND NOT EXISTS(SELECT 1 FROM "ParticipantMergeRedirect" m WHERE m."sourceId"=p.id))`);
   // SQL filtering covers all matching orders (not just one page), mirroring the conservative read projection.
   // Keep the predicate in sync with projected review codes; the actual PG fixture tests both.
   if(f.queue==='RECONCILIATION')clauses.push(Prisma.sql`(
    (o.state::text IN ('FUNDS_CONFIRMED','REFUNDED') AND i.state::text IS DISTINCT FROM 'VERIFIED_PAID')
    OR (o.state::text='REFUNDED' AND NOT COALESCE((SELECT sum(r."amountMinor") FROM "MarketCommercialRefundIntent" r WHERE r."orderId"=o.id AND r.state='REGISTERED')=o."totalMinor",FALSE))
    OR (o.state::text<>'REFUNDED' AND COALESCE((SELECT sum(r."amountMinor") FROM "MarketCommercialRefundIntent" r WHERE r."orderId"=o.id AND r.state='REGISTERED'),0)>=o."totalMinor")
    OR (SELECT COALESCE(sum(r."amountMinor"),0) FROM "MarketCommercialRefundIntent" r WHERE r."orderId"=o.id)>o."totalMinor"
    OR EXISTS(SELECT 1 FROM "MarketCommercialRefundIntent" r LEFT JOIN "MarketCommercialFiscalReceipt" rr ON rr.id=r."refundReceiptId"
     LEFT JOIN "MarketCommercialCdekReturn" cr ON cr."refundId"=r.id WHERE r."orderId"=o.id AND (
     r.state<>'REGISTERED' OR i.state::text IS DISTINCT FROM 'VERIFIED_PAID' OR r."reviewCode" IS NOT NULL OR r."providerRefundId" IS NULL OR r."observedAt" IS NULL OR r.kind NOT IN ('PRE_ISSUE_FULL','POST_ISSUE_RETURN')
     OR NOT COALESCE(rr.kind='REFUND' AND rr."orderId"=o.id AND rr."paymentId"=i."providerId" AND rr."shopId"=i."shopId" AND rr."snapshotDigest"=i."snapshotDigest" AND rr."amountMinor"=r."amountMinor" AND rr."providerReceiptId"<>i."providerId" AND rr."providerReceiptId"<>r."providerRefundId",FALSE)
     OR NOT EXISTS(SELECT 1 FROM "MarketCommercialRefundLine" rl WHERE rl."refundId"=r.id)
     OR r."amountMinor"<>(CASE WHEN r.kind='PRE_ISSUE_FULL' OR r."refundDelivery" THEN o."feeMinor" ELSE 0 END)+(SELECT COALESCE(sum(rl.quantity::bigint*l."priceMinor"),0) FROM "MarketCommercialRefundLine" rl JOIN "MarketCommercialOrderLine" l ON l.id=rl."orderLineId" WHERE rl."refundId"=r.id)
     OR (r.kind='PRE_ISSUE_FULL' AND (h.id IS NOT NULL OR r."amountMinor"<>o."totalMinor" OR (SELECT count(*) FROM "MarketCommercialRefundLine" rl WHERE rl."refundId"=r.id)<>(SELECT count(*) FROM "MarketCommercialOrderLine" l WHERE l."orderId"=o.id)))
     OR (r.kind='POST_ISSUE_RETURN' AND h.id IS NULL)
     OR ${operatorCourierRefundReview}
     OR EXISTS(SELECT 1 FROM "MarketCommercialRefundLine" rl JOIN "MarketCommercialOrderLine" l ON l.id=rl."orderLineId" LEFT JOIN "MarketStockMovement" q ON q.id=rl."quarantineMovementId" LEFT JOIN "MarketStockMovement" d ON d.id=rl."dispositionMovementId"
      WHERE rl."refundId"=r.id AND (l."orderId"<>o.id OR rl.quantity<1 OR rl.quantity>l.quantity
       OR (r.kind='PRE_ISSUE_FULL' AND NOT ${operatorCourierRefused} AND (rl.quantity<>l.quantity OR q.id IS NOT NULL OR d.id IS NOT NULL OR rl.disposition IS NOT NULL OR NOT EXISTS(SELECT 1 FROM "MarketCommercialStockLink" sl JOIN "MarketStockMovement" m ON m.id=sl."movementId" WHERE sl."lineId"=l.id AND sl.kind='RELEASE' AND m."operationKey"=r.id)))
       OR (${operatorCourierRefused} AND rl.quantity<>l.quantity)
       OR (${operatorPhysicalRefund} AND (NOT COALESCE(q.kind='QUARANTINE' AND q."operationKey"=r.id AND q."inventoryId"=l."inventoryId" AND q."onHandDelta"=0 AND q."reservedDelta"=0 AND q."quarantineDelta"=rl.quantity,FALSE)
         OR (SELECT COALESCE(sum(rrl.quantity),0) FROM "MarketCommercialRefundLine" rrl JOIN "MarketCommercialRefundIntent" rr2 ON rr2.id=rrl."refundId"
           LEFT JOIN "MarketCommercialCdekReturn" rc2 ON rc2."refundId"=rr2.id WHERE rr2."orderId"=o.id
           AND (rr2.kind='POST_ISSUE_RETURN' OR rc2.kind='REFUSAL_RETURN') AND rrl."orderLineId"=l.id)>l.quantity
         OR rl.disposition IS NULL OR NOT COALESCE(d."operationKey"=r.id AND d."inventoryId"=l."inventoryId" AND d."reservedDelta"=0 AND d."quarantineDelta"=-rl.quantity AND rl."decidedAt" IS NOT NULL
          AND ((rl.disposition='RESTOCK' AND d.kind='RETURN_RESTOCK' AND d."onHandDelta"=rl.quantity) OR (rl.disposition='SCRAP' AND d.kind='RETURN_SCRAP' AND d."onHandDelta"=0)),FALSE)
       ))
      ))
    ))
    OR (o.state='HELD' AND o."expiresAt"<=${now}) OR o."paidAt">o."expiresAt"
    OR (i.id IS NOT NULL AND (
     i."reviewAt" IS NOT NULL OR i."reviewReason" IS NOT NULL OR i."lastOutcome" IN ('REVIEW','LATE_SUCCESS')
     OR i.state::text NOT IN ('AWAITING_EVIDENCE','VERIFIED_UNPAID','VERIFIED_PAID','NOT_SENT')
     OR (i.state='VERIFIED_PAID' AND o.state::text NOT IN ('FUNDS_CONFIRMED','REFUNDED'))
     OR (i.state='AWAITING_EVIDENCE' AND i."dispatchState"::text<>'PREPARED')
     OR (i.state::text IN ('VERIFIED_UNPAID','NOT_SENT') AND o.state::text NOT IN ('CANCELLED','EXPIRED'))
     OR i."amountMinor"<>o."totalMinor" OR i.currency<>o.currency
     OR (i.state::text IN ('VERIFIED_PAID','VERIFIED_UNPAID') AND (i."providerId" IS NULL OR i."observedAt" IS NULL))
     OR i."dispatchState"::text NOT IN ('PREPARED','CLAIMED','NOT_SENT')
     OR (i."lastOutcome" IS NOT NULL AND i."lastOutcome" NOT IN ('UNKNOWN','PENDING','SUCCEEDED','LATE_SUCCESS','CANCELED','REVIEW','NOT_SENT'))
     OR (i."dispatchState"::text='PREPARED' AND i.state<>'AWAITING_EVIDENCE')
     OR (i.state::text='NOT_SENT' AND i."dispatchState"::text<>'NOT_SENT')
     OR (i."dispatchState"::text='NOT_SENT' AND i.state::text<>'NOT_SENT')
    ))
    OR ((i.state='VERIFIED_PAID' OR o.state='FUNDS_CONFIRMED') AND NOT COALESCE(f."prepaymentState"='REGISTERED' AND i.state='VERIFIED_PAID' AND pr.kind='PREPAYMENT'
      AND pr."orderId"=o.id AND pr."paymentId"=i."providerId" AND pr."shopId"=i."shopId" AND pr."snapshotDigest"=i."snapshotDigest"
      AND pr."amountMinor"=o."totalMinor" AND pr."providerReceiptId"<>i."providerId",FALSE))
    OR (f."prepaymentState" NOT IN ('REGISTERED','AWAITING') OR (f."prepaymentState"='REGISTERED' AND NOT COALESCE(i.state='VERIFIED_PAID' AND pr.kind='PREPAYMENT'
      AND pr."orderId"=o.id AND pr."paymentId"=i."providerId" AND pr."shopId"=i."shopId" AND pr."snapshotDigest"=i."snapshotDigest"
      AND pr."amountMinor"=o."totalMinor" AND pr."providerReceiptId"<>i."providerId",FALSE)))
    OR (h.id IS NULL AND f."assembledAt" IS NOT NULL AND o.state::text NOT IN ('CANCELLED','EXPIRED','REFUNDED')
      AND NOT COALESCE(i.state='VERIFIED_PAID' AND f."prepaymentState"='REGISTERED' AND i."reviewAt" IS NULL AND i."reviewReason" IS NULL,FALSE))
    OR (h.id IS NOT NULL AND NOT COALESCE(h."fiscalState"='REGISTERED' AND i.state='VERIFIED_PAID' AND sr.kind='SETTLEMENT' AND sr."orderId"=o.id
      AND sr."paymentId"=i."providerId" AND sr."shopId"=i."shopId" AND sr."snapshotDigest"=i."snapshotDigest" AND sr."amountMinor"=o."totalMinor"
      AND sr."providerReceiptId"<>i."providerId" AND sr."providerReceiptId"=h."fiscalProviderId" AND sr."providerReceiptId" IS DISTINCT FROM pr."providerReceiptId",FALSE))
    OR o.state::text NOT IN ('HELD','FUNDS_CONFIRMED','CANCELLED','EXPIRED','REFUNDED')
    OR o."goodsMinor"+o."feeMinor"<>o."totalMinor"
    OR NOT EXISTS(SELECT 1 FROM "MarketCommercialOrderLine" l WHERE l."orderId"=o.id)
    OR o."goodsMinor"<>(SELECT COALESCE(sum(l."subtotalMinor"),0) FROM "MarketCommercialOrderLine" l WHERE l."orderId"=o.id)
    OR (h.id IS NOT NULL AND (o.state::text NOT IN ('FUNDS_CONFIRMED','REFUNDED') OR h."amountMinor"<>o."totalMinor"
      OR (SELECT count(*) FROM "MarketCommercialHandover" hh WHERE hh."orderId"=o.id)<>1
      OR (SELECT count(*) FROM "MarketCommercialHandoverLine" hl WHERE hl."handoverId"=h.id)<>(SELECT count(*) FROM "MarketCommercialOrderLine" l WHERE l."orderId"=o.id)))
    OR ${operatorCourierStockReview}
    OR EXISTS(SELECT 1 FROM "MarketCommercialOrderLine" l WHERE l."orderId"=o.id AND (
     l.quantity<1 OR l.quantity::bigint*l."priceMinor"<>l."subtotalMinor"
     OR NOT EXISTS(SELECT 1 FROM "MarketCommercialStockLink" link JOIN "MarketStockMovement" m ON m.id=link."movementId"
      WHERE link."lineId"=l.id AND link.kind='RESERVE' AND m.kind='RESERVE' AND m."inventoryId"=l."inventoryId" AND m."onHandDelta"=0 AND m."quarantineDelta"=0 AND m."reservedDelta"=l.quantity)
     OR EXISTS(SELECT 1 FROM "MarketCommercialStockLink" link WHERE link."lineId"=l.id AND link.kind::text NOT IN ('RESERVE','RELEASE'))
     OR (h.id IS NULL AND NOT ${operatorCourierDispatched} AND o.state::text IN ('CANCELLED','EXPIRED','REFUNDED') AND NOT EXISTS(SELECT 1 FROM "MarketCommercialStockLink" link JOIN "MarketStockMovement" m ON m.id=link."movementId"
      WHERE link."lineId"=l.id AND link.kind='RELEASE' AND m.kind='RELEASE' AND m."inventoryId"=l."inventoryId" AND m."onHandDelta"=0 AND m."quarantineDelta"=0 AND m."reservedDelta"=-l.quantity))
     OR ((h.id IS NOT NULL OR ${operatorCourierDispatched} OR o.state::text NOT IN ('CANCELLED','EXPIRED','REFUNDED')) AND EXISTS(SELECT 1 FROM "MarketCommercialStockLink" link WHERE link."lineId"=l.id AND link.kind='RELEASE'))
     OR ${operatorCourierLineReview}
     OR (h.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "MarketCommercialHandoverLine" hl JOIN "MarketStockMovement" m ON m.id=hl."movementId"
      WHERE hl."handoverId"=h.id AND hl."orderLineId"=l.id AND hl."quantity"=l.quantity AND ${operatorIssueMovement} AND m."inventoryId"=l."inventoryId"
       AND m."onHandDelta"=-l.quantity AND m."reservedDelta"=-l.quantity AND m."quarantineDelta"=0))
    )) )`);
   const source=Prisma.sql`FROM "MarketCommercialOrder" o LEFT JOIN "MarketCommercialPaymentIntent" i ON i."orderId"=o.id
     LEFT JOIN "MarketCommercialCdekShipment" cs ON cs."orderId"=o.id
     LEFT JOIN "MarketCommercialFulfillment" f ON f."orderId"=o.id LEFT JOIN "MarketCommercialFiscalReceipt" pr ON pr.id=f."prepaymentReceiptId"
     LEFT JOIN LATERAL(SELECT hh.* FROM "MarketCommercialHandover" hh WHERE hh."orderId"=o.id ORDER BY hh.id LIMIT 1) h ON TRUE
     LEFT JOIN "MarketCommercialFiscalReceipt" sr ON sr.id=h."fiscalReceiptId" WHERE ${Prisma.join(clauses,' AND ')}`;
   const count=await tx.$queryRaw<{total:bigint}[]>(Prisma.sql`SELECT count(*) AS total ${source}`);
   const keys=await tx.$queryRaw<{id:string;createdAt:Date}[]>(Prisma.sql`SELECT o.id,o."createdAt" ${source}
       ${f.cursor?Prisma.sql`AND (o."createdAt",o.id)<(${f.cursor.createdAt},${f.cursor.id})`:Prisma.empty}
       ORDER BY o."createdAt" DESC,o.id DESC LIMIT ${limit+1}`);
   const visible=keys.slice(0,limit),ids=visible.map(row=>row.id),total=Number(count[0].total);
   const rows=ids.length?await tx.marketCommercialOrder.findMany({where:{id:{in:ids}},select:commercialOperatorOrderSelect}):[];
   const byId=new Map(rows.map(row=>[row.id,row]));
   return {items:visible.map(key=>{const row=byId.get(key.id);if(!row)throw new ServiceUnavailableException('Список заказов не подтверждён.');return projectCommercialOperatorOrder(row,now);}),
    total,nextCursor:keys.length>limit?cursorOf(visible[visible.length-1]):null};
  },txOptions);
 }
 async detail(actor:Actor,orderRef:string):Promise<CommercialOperatorOrderDetail>{
  return this.db.$transaction(async tx=>{
   await requireOperator(tx,actor);
   if(!uuid(orderRef))throw notFound();
   const [{now}]=await tx.$queryRaw<{now:Date}[]>`SELECT transaction_timestamp() AS now`;
   const row=await tx.marketCommercialOrder.findUnique({where:{id:orderRef.toLowerCase()},select:commercialOperatorOrderSelect});
   if(!row)throw notFound();
   return projectCommercialOperatorDetail(row,now);
  },txOptions);
 }
}
