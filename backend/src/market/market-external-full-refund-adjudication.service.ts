import {createHash} from 'node:crypto';
import {ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketConnectionUsesUtc} from './market-connection-clock';
import {assertCommercialSnapshotOrder,openCommercialPayment} from './market-commercial-payment-snapshot';
import {assertCommercialMarkingEligibility,assertOrdinaryStockHasNoMarkedUnits} from './market-marking-policy';
import {realStockEnabled} from './market-stock-access';
import {readLiveMerchantConfig} from './market-commercial-config';
import {YooKassaExternalFullRefundReader,type ExternalPinnedReceipt,type ExternalRefundScope} from './provider-live/yookassa-external-full-refund';

type Actor=AuthenticatedRequest['user'];
type Tx=Prisma.TransactionClient;
const txPolicy={isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:15_000};
const ref=/^[A-Za-z0-9_-]{1,128}$/;
const isRef=(v:unknown):v is string=>typeof v==='string'&&ref.test(v);
const hidden=()=>new NotFoundException('Возврат не найден.');
const review=()=>new ConflictException('Нужна точная сверка выдачи, оплаты и фактического приёма в карантин.');
const unavailable=()=>new ServiceUnavailableException('Независимая сверка возврата пока не подключена.');
type Env=Readonly<Record<string,string|undefined>>;
function configuredEvidence(env:Env){
 const reference=env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF,merchant=readLiveMerchantConfig(env);
 if(env.NODE_ENV!=='production'||!realStockEnabled(env)||env.USD_MARKET_COMMERCIAL_REFUND_ENABLED!=='true'||!isRef(reference)||!merchant)return null;
 return {reference,merchant};
}
// Redacted no-I/O eligibility prerequisite. It does NOT prove that external cash/fiscal evidence exists.
export function externalFullRefundEvidenceConfigured(env:Env=process.env){return configuredEvidence(env)!==null;}
const serverEvidenceReader=()=>{
 const enabled=configuredEvidence(process.env);
 return enabled?new YooKassaExternalFullRefundReader({...enabled,protocol:'USD_EXTERNAL_POST_ISSUE_RETURN_EVIDENCE_V1',tender:'cashless'}):undefined;
};
const include={
 paymentIntent:true,fulfillment:{include:{prepaymentReceipt:true}},
 handovers:{take:2,include:{fiscalReceipt:true,lines:{include:{movement:true}}}},
 lines:{include:{inventory:true,stockLinks:{include:{movement:true}}}},
 refundIntents:{take:2,include:{lines:{include:{quarantineMovement:true}}}},
} as const satisfies Prisma.MarketCommercialOrderInclude;
type Order=Prisma.MarketCommercialOrderGetPayload<{include:typeof include}>;

async function now(tx:Tx){
 if(!await marketConnectionUsesUtc(tx))throw unavailable();
 const [value]=await tx.$queryRaw<{now:Date}[]>`SELECT clock_timestamp() AS "now"`;
 if(!value||!Number.isFinite(value.now.getTime()))throw unavailable();return value.now;
}
async function authorize(tx:Tx,actor:Actor){
 if(!actor||actor.role!=='ADMIN'||!isRef(actor.sub))throw new ForbiddenException();
 const [user]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND role='ADMIN' AND "isActive" AND "emailVerifiedAt" IS NOT NULL FOR SHARE`;
 if(!user)throw new ForbiddenException();
}
async function lockOrdinary(t:Tx,order:Order){
 const skuIds=[...new Set(order.lines.map(l=>l.inventory.skuId))].sort();
 if(!skuIds.length)throw review();
 const rows=await t.marketSku.findMany({where:{id:{in:skuIds}},select:{id:true,productId:true}});
 const products=[...new Set(rows.map(r=>r.productId))].sort();if(rows.length!==skuIds.length||!products.length)throw review();
 await t.$queryRaw`SELECT id FROM "MarketProduct" WHERE id IN (${Prisma.join(products)}) ORDER BY id FOR SHARE`;
 await t.$queryRaw`SELECT id FROM "MarketSku" WHERE id IN (${Prisma.join(skuIds)}) ORDER BY id FOR SHARE`;
 await assertCommercialMarkingEligibility(t,skuIds);
 await assertOrdinaryStockHasNoMarkedUnits(t,skuIds);
}
function details(receipt:NonNullable<Order['fulfillment']>['prepaymentReceipt'],kind:'PREPAYMENT'|'SETTLEMENT',scopeBase:{orderId:string;shopId:string;paymentId:string;snapshotDigest:string;totalMinor:number}):ExternalPinnedReceipt{
 if(!receipt||receipt.kind!==kind||receipt.orderId!==scopeBase.orderId||receipt.shopId!==scopeBase.shopId||receipt.paymentId!==scopeBase.paymentId||
  receipt.snapshotDigest!==scopeBase.snapshotDigest||receipt.amountMinor!==scopeBase.totalMinor||!isRef(receipt.providerReceiptId))throw review();
 return {providerReceiptId:receipt.providerReceiptId,registeredAtMs:receipt.registeredAt.getTime(),reportedTaxSystemCode:receipt.reportedTaxSystemCode,
  fiscalStorageNumber:receipt.fiscalStorageNumber,fiscalDocumentNumber:receipt.fiscalDocumentNumber,fiscalAttribute:receipt.fiscalAttribute};
}
async function anchor(tx:Tx,orderId:string,refundId:string){
 const [locked]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketCommercialOrder" WHERE id=${orderId} FOR UPDATE`;
 if(!locked)throw hidden();
 const order=await tx.marketCommercialOrder.findUniqueOrThrow({where:{id:orderId},include}),r=order.refundIntents.find(row=>row.id===refundId);
 if(!r)throw hidden();
 if(r.kind!=='POST_ISSUE_RETURN'||r.state!=='EXTERNAL_FISCAL_RECONCILIATION'||r.reviewCode!=='FULL_AFTER_ISSUE_UNSUPPORTED'||
  r.sequence!==1||r.refundDelivery||r.amountMinor!==order.totalMinor||r.claimedAt||r.dispatchUntil||r.providerRefundId||r.fiscalDigest||r.refundReceiptId||
  order.refundIntents.length!==1||order.state!=='FUNDS_CONFIRMED'||!order.paidAt||order.closedAt||order.currency!=='RUB'||order.feeMinor!==0||
  !['PICKUP','EVENT'].includes(order.receivingMethod)||!order.lines.length||order.lines.length!==r.lines.length||order.lines.reduce((a,l)=>a+l.subtotalMinor,0)!==order.totalMinor)
  throw review();
 const [h]=order.handovers,predecessor=order.fulfillment,p=order.paymentIntent;
 if(!p||p.state!=='VERIFIED_PAID'||p.dispatchState!=='CLAIMED'||!isRef(p.providerId)||!p.observedAt||order.handovers.length!==1||
  !h||h.orderId!==orderId||h.fiscalState!=='REGISTERED'||h.lines.length!==order.lines.length||h.amountMinor!==order.totalMinor||
  !predecessor||predecessor.prepaymentState!=='REGISTERED'||h.issuedAt>r.createdAt)throw review();
 const original=openCommercialPayment(p);assertCommercialSnapshotOrder(original,order);
 const base={orderId,shopId:original.merchant.shopId,paymentId:p.providerId,snapshotDigest:original.digest,totalMinor:order.totalMinor};
 const prepayment=details(predecessor.prepaymentReceipt,'PREPAYMENT',base),settlement=details(h.fiscalReceipt,'SETTLEMENT',base);
 if(settlement.providerReceiptId!==h.fiscalProviderId||prepayment.providerReceiptId===settlement.providerReceiptId||
  prepayment.registeredAtMs>h.issuedAt.getTime()||settlement.registeredAtMs<h.issuedAt.getTime()||settlement.registeredAtMs>r.createdAt.getTime())throw review();
 const anchors:unknown[][]=[];
 for(const l of [...order.lines].sort((a,b)=>a.id<b.id?-1:1)){
  const [reservation]=l.stockLinks,entered=r.lines.find(x=>x.orderLineId===l.id),issued=h.lines.find(x=>x.orderLineId===l.id);
  const a=reservation?.movement,b=issued?.movement,c=entered?.quarantineMovement,q=l.quantity;
  if(l.stockLinks.length!==1||reservation.kind!=='RESERVE'||l.inventory.warehouseId!==order.warehouseId||q<1||l.subtotalMinor!==l.priceMinor*q||
   !a||(a.operationKey!==''&&a.operationKey!==orderId)||a.kind!=='RESERVE'||a.inventoryId!==l.inventoryId||a.onHandDelta!==0||a.reservedDelta!==q||a.quarantineDelta!==0||
   !issued||issued.quantity!==q||!b||b.operationKey!==h.id||b.kind!=='ISSUE'||b.inventoryId!==l.inventoryId||b.onHandDelta!==-q||b.reservedDelta!==-q||b.quarantineDelta!==0||
   !entered||entered.quantity!==q||entered.disposition||entered.dispositionMovementId||!c||c.operationKey!==r.id||c.kind!=='QUARANTINE'||
   c.inventoryId!==l.inventoryId||c.onHandDelta!==0||c.reservedDelta!==0||c.quarantineDelta!==q||c.createdAt.getTime()!==r.createdAt.getTime())throw review();
  anchors.push([l.id,l.inventoryId,l.inventory.skuId,q,l.subtotalMinor,a.id,b.id,c.id]);
 }
 await lockOrdinary(tx,order);
 const binding=createHash('sha256').update(JSON.stringify([orderId,refundId,r.requestDigest,r.operationId,h.id,h.issuedAt,r.createdAt,order.paidAt,
  original.digest,p.providerId,anchors,prepayment,settlement])).digest('hex');
 const scope:ExternalRefundScope={paymentId:p.providerId,original,intakeAtMs:r.createdAt.getTime(),localPaidAtMs:order.paidAt.getTime(),prepayment,settlement};
 return {scope,binding,checked:await now(tx)};
}

/** Independent, ephemeral warehouse / cashier diagnosis. It MUST NOT update the
 * commercial refund state, record a made-up dispatch claim, alter custody, or
 * function as authority to refund or restock. Keeps the original quarantine.
 */
@Injectable()
export class MarketExternalFullRefundAdjudicationService {
 constructor(private readonly db:PrismaService){}
 // The controller never supplies credentials, amount, evidence reference or fiscal fields from the caller.
 async observeConfigured(actor:Actor,orderId:string,refundId:string){
  return this.observe(actor,orderId,refundId,serverEvidenceReader());
 }
 async observe(actor:Actor,orderId:string,refundId:string,external?:YooKassaExternalFullRefundReader){
  if(!actor||actor.role!=='ADMIN')throw new ForbiddenException();
  const ready=()=>process.env.NODE_ENV==='production'&&realStockEnabled()&&process.env.USD_MARKET_COMMERCIAL_REFUND_ENABLED==='true'&&!!external&&
   process.env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF===external.approvalRef;
  const gate=async(tx:Tx)=>{
   await authorize(tx,actor);
   if(!ready())throw unavailable();
   if(!isRef(orderId)||!isRef(refundId))throw hidden();
   return anchor(tx,orderId,refundId);
  };
  const source=await this.db.$transaction(gate,txPolicy),observed=await external!.read(source.scope);
  return this.db.$transaction(async tx=>{
   const fields={orderId,refundId,ledgerState:'EXTERNAL_FISCAL_RECONCILIATION',canDispatch:false,canRestock:false} as const;
   try{
    const current=await gate(tx),checkedAt=current.checked.toISOString();
    if(current.binding!==source.binding||current.checked.getTime()-source.checked.getTime()>60_000||
     Math.abs(observed.observedAtMs-current.checked.getTime())>60_000)return {...fields,checkedAt,state:'REVIEW',reason:'LOCAL_SCOPE_CHANGED'} as const;
    if(observed.state!=='EXACT_EXTERNAL_EVIDENCE')return {...fields,checkedAt,state:observed.state,reason:observed.reason};
    const conflicts=await tx.marketCommercialRefundIntent.findUnique({where:{providerRefundId:observed.refundId},select:{id:true}});
    const conflictingReceipt=await tx.marketCommercialFiscalReceipt.findFirst({where:{OR:[
     {shopId:current.scope.original.merchant.shopId,providerReceiptId:observed.receiptId},
     {fiscalStorageNumber:observed.fiscalStorageNumber,fiscalDocumentNumber:observed.fiscalDocumentNumber},
    ]},select:{id:true}});
    if(conflicts||conflictingReceipt||observed.amountMinor!==current.scope.original.totalMinor)return {...fields,checkedAt,state:'REVIEW',reason:'LOCAL_EVIDENCE_CONFLICT'} as const;
    return {...fields,checkedAt,state:'EXACT_EXTERNAL_EVIDENCE',amountMinor:observed.amountMinor,
     receiptRegisteredAt:new Date(observed.registerAtMs).toISOString()} as const;
   }catch(e){if(e instanceof ConflictException)return {...fields,state:'REVIEW',reason:'LOCAL_SCOPE_CHANGED'} as const;throw e;}
  },txPolicy);
 }
}
