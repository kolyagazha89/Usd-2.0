import {createHash,randomUUID} from 'node:crypto';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {assertExternalRegisteredRefund} from './market-external-full-refund-adjudication.service';
import {realStockEnabled} from './market-stock-access';
import {commercialCdekInclude,requireCdekCancelable,requireCdekBuyerDelivery,requireCdekDispatchLedger,exactCdekMovement} from './delivery/commercial-cdek-custody';
import type {MarketCommercialCdekService,CdekReceivedEvidence} from './delivery/commercial-cdek.service';
import {marketConnectionUsesUtc} from './market-connection-clock';
import {assertCommercialSnapshotOrder,openCommercialPayment} from './market-commercial-payment-snapshot';
import {assertCommercialMarkingEligibility,assertOrdinaryStockHasNoMarkedUnits} from './market-marking-policy';
import {LiveYooKassaError,prepareLiveFiscalOperation,type LiveFiscalOperation,type LiveFiscalObservation,type LiveRecordedReturn,type LiveYooKassaMerchant} from './provider-live/yookassa-live';

type Actor=AuthenticatedRequest['user'];
type Tx=Prisma.TransactionClient;
type Quantity={lineId:string;quantity:number};
type Stock={id:string;skuId:string;onHand:number;reserved:number};
const trx={isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:20_000};
const ref=/^[A-Za-z0-9_-]{1,128}$/;
const uuid4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isRef=(v:unknown):v is string=>typeof v==='string'&&ref.test(v);
const hidden=()=>new NotFoundException('Заказ или возврат не найден.');
const conflict=(message='Возврат требует сверки. Деньги и доступный остаток не менялись.')=>new ConflictException(message);
const unavailable=()=>new ServiceUnavailableException('Коммерческие возвраты недоступны.');
const key=(value:unknown)=>{if(typeof value!=='string'||!uuid4.test(value))throw new BadRequestException('Некорректный номер операции.');return value.toLowerCase();};
const asRef=(value:unknown)=>{if(!isRef(value))throw hidden();return value;};
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const canonical=(n:string)=>n.replace(/^0+(?=\d)/,'');
const digest=(label:string,value:unknown)=>createHash('sha256').update(label+'\0').update(JSON.stringify(value)).digest('hex');
const preflightMs=60_000;
const receiptInclude={lines:{include:{quarantineMovement:true,dispositionMovement:true}},refundReceipt:true,cdekReturn:true} satisfies Prisma.MarketCommercialRefundIntentInclude;
const orderInclude={
 lines:{include:{inventory:true,stockLinks:{include:{movement:true}}}},paymentIntent:true,
 handovers:{include:{lines:{include:{movement:true}},fiscalReceipt:true}},fulfillment:{include:{prepaymentReceipt:true}},
 refundIntents:{include:receiptInclude,orderBy:{sequence:'asc' as const}},
 cdekShipment:{include:commercialCdekInclude},
} satisfies Prisma.MarketCommercialOrderInclude;
type Order=Prisma.MarketCommercialOrderGetPayload<{include:typeof orderInclude}>;
type Refund=Prisma.MarketCommercialRefundIntentGetPayload<{include:typeof receiptInclude}>;
type Receipt=NonNullable<Refund['refundReceipt']>;
type FiscalProof=LiveRecordedReturn['receiptProof'];
type RefundResult=Pick<Refund,'id'|'orderId'|'kind'|'state'|'amountMinor'|'reviewCode'|'createdAt'|'observedAt'>;

function boundary(){
 if(!realStockEnabled()||process.env.USD_MARKET_COMMERCIAL_REFUND_ENABLED!=='true')throw unavailable();
}
function quantities(rows:Quantity[],allowEmpty=false){
 if(!Array.isArray(rows)||(!allowEmpty&&!rows.length)||rows.length>80||rows.some(l=>!l||!isRef(l.lineId)||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>999)||new Set(rows.map(l=>l.lineId)).size!==rows.length)
  throw new BadRequestException('Проверьте состав возврата.');
 return rows.map(({lineId,quantity})=>({lineId,quantity})).sort((a,b)=>compare(a.lineId,b.lineId));
}
async function clock(tx:Tx){
 if(!await marketConnectionUsesUtc(tx))throw unavailable();
 const [row]=await tx.$queryRaw<{now:Date}[]>`SELECT clock_timestamp() AS "now"`;
 if(!row||!Number.isFinite(row.now.getTime()))throw unavailable();return row.now;
}
async function operator(tx:Tx,actor:Actor){
 if(!actor||actor.role!=='ADMIN'||!isRef(actor.sub))throw new ForbiddenException();
 const [row]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${actor.sub} AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL AND role::text='ADMIN' FOR SHARE`;
 if(!row)throw new ForbiddenException();
}
async function locked(tx:Tx,orderId:string){
 const [row]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketCommercialOrder" WHERE id=${orderId} FOR UPDATE`;
 if(!row)throw hidden();return tx.marketCommercialOrder.findUniqueOrThrow({where:{id:orderId},include:orderInclude});
}
function findRefund(order:Order,refundId:string){const r=order.refundIntents.find(x=>x.id===refundId);if(!r)throw hidden();return r;}
function present(r:RefundResult){
 return {id:r.id,orderId:r.orderId,kind:r.kind,state:r.state,amountMinor:r.amountMinor,reviewCode:r.reviewCode,createdAt:r.createdAt,observedAt:r.observedAt};
}
function payment(order:Order,allowHistory=false){
 const p=order.paymentIntent;
 const late=order.state==='HELD'&&p?.reviewReason==='LATE_SUCCESS'&&p.lastOutcome==='LATE_SUCCESS';
 if(!p||p.state!=='VERIFIED_PAID'||p.dispatchState!=='CLAIMED'||!isRef(p.providerId)||
  ((!order.paidAt||order.state!=='FUNDS_CONFIRMED')&&!late&&!(allowHistory&&order.state==='REFUNDED'&&order.paidAt))||
  (!allowHistory&&!late&&(p.reviewAt||p.lastOutcome!=='SUCCEEDED')))
  throw conflict('Подтверждённая оплата требует сверки.');
 const snapshot=openCommercialPayment(p);assertCommercialSnapshotOrder(snapshot,order);
 return {snapshot,paymentId:p.providerId,late};
}
type Payment=ReturnType<typeof payment>;
function sameQuantities(a:Quantity[],b:unknown){
 try{return JSON.stringify(quantities(a))===JSON.stringify(quantities(b as Quantity[]));}catch{return false;}
}
function courierRefundLedger(order:Order,r:Refund){
 const proof=r.cdekReturn;
 if(!proof||proof.orderId!==order.id||proof.refundId!==r.id||proof.receivedAt.getTime()!==r.createdAt.getTime()||
  !sameQuantities(r.lines.map(l=>({lineId:l.orderLineId,quantity:l.quantity})),proof.quantities)||
  proof.deliveredAt>proof.checkedAt||proof.deliveredAt>proof.receivedAt)throw conflict('Физический возврат СДЭК требует сверки.');
 const s=requireCdekDispatchLedger(order.id,order.lines,order.cdekShipment);
 if(s.providerId!==proof.directProviderId||s.bindingDigest!==proof.bindingDigest||s.providerId===proof.reverseProviderId||
   proof.deliveredAt<s.carrierStatusAt!||s.trackingNumber===proof.reverseTracking)throw conflict();
 if(r.kind==='PRE_ISSUE_FULL'&&(proof.kind!=='REFUSAL_RETURN'||s.carrierState!=='NOT_DELIVERED')||
    r.kind==='POST_ISSUE_RETURN'&&(proof.kind!=='CUSTOMER_RETURN'||s.carrierState!=='DELIVERED'))throw conflict();
 return proof;
}
function checkOriginalLines(order:Order){
 if(!order.lines.length||order.lines.reduce((a,l)=>a+l.subtotalMinor,0)!==order.goodsMinor||order.totalMinor!==order.goodsMinor+order.feeMinor)throw conflict();
 for(const l of order.lines){
  const [link]=l.stockLinks;
  if(l.inventory.warehouseId!==order.warehouseId||l.quantity<1||l.priceMinor*l.quantity!==l.subtotalMinor||
   !link||link.kind!=='RESERVE'||link.movement.kind!=='RESERVE'||link.movement.inventoryId!==l.inventoryId||link.movement.reservedDelta!==l.quantity||link.movement.onHandDelta!==0||link.movement.quarantineDelta!==0)
   throw conflict('Исходный резерв требует сверки.');
 }
}
function checkPreIssue(order:Order,freshAt?:Date){
 if(order.receivingMethod==='COURIER'){
  const refund=order.refundIntents.find(r=>r.kind==='PRE_ISSUE_FULL');
  if(refund?.cdekReturn) courierRefundLedger(order,refund);
  else requireCdekCancelable(order.cdekShipment,freshAt);
 }
 checkOriginalLines(order);
 if(order.handovers.length||order.lines.some(l=>l.stockLinks.length!==1))throw conflict('Заказ уже выдан или резерв закрыт.');
 if(order.refundIntents.some(r=>r.kind!=='PRE_ISSUE_FULL')||order.refundIntents.length>1)throw conflict();
}
function checkReceipt(r:Receipt|null|undefined,order:Order,p:Payment,kind:'PREPAYMENT'|'SETTLEMENT'|'REFUND',amount=order.totalMinor){
 if(!r||r.kind!==kind||r.orderId!==order.id||r.paymentId!==p.paymentId||r.shopId!==p.snapshot.merchant.shopId||r.snapshotDigest!==p.snapshot.digest||r.amountMinor!==amount||!isRef(r.providerReceiptId)||r.providerReceiptId===p.paymentId)
  throw conflict('Не найден подтверждённый фискальный документ.');
 return r;
}
function checkPostIssue(order:Order,p:Payment){
 checkOriginalLines(order);
 const carrier=order.receivingMethod==='COURIER'?requireCdekBuyerDelivery(order.id,order.lines,order.cdekShipment):null;
 const [h]=order.handovers;
 if(order.refundIntents.some(r=>r.kind!=='POST_ISSUE_RETURN')||!h||order.handovers.length!==1||h.orderId!==order.id||h.fiscalState!=='REGISTERED'||h.amountMinor!==order.totalMinor||h.lines.length!==order.lines.length)throw conflict('Выдача и чек полного расчёта не подтверждены.');
 const pre=checkReceipt(order.fulfillment?.prepaymentReceipt,order,p,'PREPAYMENT');
 const settlement=checkReceipt(h.fiscalReceipt,order,p,'SETTLEMENT');
 if(order.fulfillment?.prepaymentState!=='REGISTERED'||settlement.providerReceiptId===pre.providerReceiptId||settlement.providerReceiptId!==h.fiscalProviderId||settlement.registeredAt<h.issuedAt||pre.registeredAt>h.issuedAt)throw conflict();
 for(const l of order.lines){
  const issued=h.lines.filter(row=>row.orderLineId===l.id),m=issued[0]?.movement;
  if(issued.length!==1||issued[0].quantity!==l.quantity||l.stockLinks.length!==1||!m||
    (carrier?(!exactCdekMovement(order.id,l,m)||carrier.carrierStatusAt?.getTime()!==h.issuedAt.getTime()||
     !carrier.lines.some(row=>row.orderLineId===l.id&&row.movementId===m.id)):
     (m.kind!=='ISSUE'||m.inventoryId!==l.inventoryId||m.operationKey!==h.id||m.onHandDelta!==-l.quantity||m.reservedDelta!==-l.quantity||m.quarantineDelta!==0)))
   throw conflict('Физическая выдача требует сверки.');
 }
 return {pre,settlement,h};
}
function linesFor(order:Order,rows:Quantity[]){
 const byLine=new Map(order.lines.map(l=>[l.id,l]));
 return rows.map(r=>{const line=byLine.get(r.lineId);if(!line||r.quantity>line.quantity)throw conflict('Возвращаемое количество не соответствует выданному.');return {line,quantity:r.quantity};});
}
function amountFor(order:Order,rows:Quantity[],refundDelivery=false){
 const amount=linesFor(order,rows).reduce((n,r)=>n+r.line.priceMinor*r.quantity,refundDelivery?order.feeMinor:0);
 if(!Number.isSafeInteger(amount)||amount<1||amount>order.totalMinor||(refundDelivery&&order.feeMinor<1))throw conflict('Сумма возврата требует сверки.');
 return amount;
}
function checkReturnLines(order:Order,r:Refund){
 const rows=r.lines.map(l=>({lineId:l.orderLineId,quantity:l.quantity})),actual=linesFor(order,rows);
 if(amountFor(order,rows,r.kind==='PRE_ISSUE_FULL'?order.feeMinor>0:r.refundDelivery)!==r.amountMinor)throw conflict();
 const courier=order.receivingMethod==='COURIER'&&r.cdekReturn?courierRefundLedger(order,r):null;
 if(order.receivingMethod==='COURIER'&&r.kind==='POST_ISSUE_RETURN'&&!courier)throw conflict();
 if(r.kind==='PRE_ISSUE_FULL'&&(rows.length!==order.lines.length||actual.some(x=>x.quantity!==x.line.quantity)||r.refundDelivery))throw conflict();
 if(r.kind==='PRE_ISSUE_FULL'&&!courier){
  if(r.lines.some(l=>l.quarantineMovementId||l.dispositionMovementId))throw conflict();
 }else for(const item of r.lines){
  const l=actual.find(x=>x.line.id===item.orderLineId)!,m=item.quarantineMovement;
  if(!m||m.kind!=='QUARANTINE'||m.inventoryId!==l.line.inventoryId||m.operationKey!==r.id||m.onHandDelta!==0||m.reservedDelta!==0||m.quarantineDelta!==l.quantity)throw conflict('Приём в карантин требует сверки.');
  if(item.disposition){
   const d=item.dispositionMovement;
   if(r.state!=='REGISTERED'||!d||!item.decidedAt||!item.decisionKey||d.inventoryId!==l.line.inventoryId||d.operationKey!==r.id||d.reservedDelta!==0||d.quarantineDelta!==-l.quantity||
    (item.disposition==='RESTOCK'?(d.kind!=='RETURN_RESTOCK'||d.onHandDelta!==l.quantity):(item.disposition!=='SCRAP'||d.kind!=='RETURN_SCRAP'||d.onHandDelta!==0)))throw conflict('Решение по карантину требует сверки.');
  }else if(item.dispositionMovementId)throw conflict('Решение по карантину требует сверки.');
 }
 return actual;
}
function fiscalProof(raw:unknown,p:Payment,earliest:number,latest:number):FiscalProof|null{
 if(!raw||typeof raw!=='object')return null;const v=raw as Partial<FiscalProof>;
 if(typeof v.registeredAtMs!=='number'||!Number.isSafeInteger(v.registeredAtMs)||v.registeredAtMs<earliest-5000||v.registeredAtMs>latest+5000||
  typeof v.fiscalStorageNumber!=='string'||!/^\d{1,32}$/.test(v.fiscalStorageNumber)||typeof v.fiscalDocumentNumber!=='string'||!/^\d{1,20}$/.test(v.fiscalDocumentNumber)||
  typeof v.fiscalAttribute!=='string'||!/^\d{1,20}$/.test(v.fiscalAttribute)||(v.reportedTaxSystemCode!==null&&v.reportedTaxSystemCode!==p.snapshot.merchant.taxSystemCode))return null;
 return {registeredAtMs:v.registeredAtMs,fiscalStorageNumber:v.fiscalStorageNumber,fiscalDocumentNumber:v.fiscalDocumentNumber,fiscalAttribute:v.fiscalAttribute,reportedTaxSystemCode:v.reportedTaxSystemCode};
}
function fiscalData(order:Order,p:Payment,kind:'PREPAYMENT'|'REFUND',providerReceiptId:string,amountMinor:number,proof:FiscalProof){
 return {orderId:order.id,shopId:p.snapshot.merchant.shopId,paymentId:p.paymentId,kind,providerReceiptId,snapshotDigest:p.snapshot.digest,amountMinor,
  registeredAt:new Date(proof.registeredAtMs),fiscalStorageNumber:canonical(proof.fiscalStorageNumber),fiscalDocumentNumber:canonical(proof.fiscalDocumentNumber),fiscalAttribute:proof.fiscalAttribute,reportedTaxSystemCode:proof.reportedTaxSystemCode};
}
type FiscalData=ReturnType<typeof fiscalData>;
function exactReceipt(r:Receipt|null|undefined,data:FiscalData){
 return !!r&&Object.entries(data).every(([k,v])=>{const got=r[k as keyof FiscalData];return v instanceof Date?got instanceof Date&&v.getTime()===got.getTime():v===got;});
}
async function saveReceipt(tx:Tx,data:FiscalData){
 await tx.marketCommercialFiscalReceipt.createMany({data:[data],skipDuplicates:true});
 const r=await tx.marketCommercialFiscalReceipt.findUnique({where:{shopId_providerReceiptId:{shopId:data.shopId,providerReceiptId:data.providerReceiptId}}});
 return r&&exactReceipt(r,data)?r:null;
}
function priorHistory(order:Order,r:Refund,p:Payment){
 const past=order.refundIntents.filter(h=>h.sequence<r.sequence);
 if(past.length!==r.sequence-1)throw conflict();
 const history:LiveRecordedReturn[]=[];
 for(const h of past){
  if(h.kind!=='POST_ISSUE_RETURN'||h.state!=='REGISTERED'||!h.claimedAt||!h.dispatchUntil||!h.fiscalDigest||!isRef(h.providerRefundId)||!h.refundReceipt)throw conflict('Сначала завершите предыдущий возврат.');
  const actual=checkReturnLines(order,h),proof=fiscalProof(h.registeredProof,p,h.claimedAt.getTime(),h.observedAt?.getTime()??0);
  if(!proof||!exactReceipt(h.refundReceipt,fiscalData(order,p,'REFUND',h.refundReceipt.providerReceiptId,h.amountMinor,proof)))throw conflict();
  if(!isRef(h.prepaymentReceiptId)||!isRef(h.settlementReceiptId))throw conflict();
  const entry:LiveRecordedReturn={operationId:h.operationId,sourceId:h.id,sourceAtMs:h.createdAt.getTime(),preparedAtMs:h.claimedAt.getTime(),dispatchUntilMs:h.dispatchUntil.getTime(),
   returnLines:actual.map(l=>({skuId:l.line.inventory.skuId,quantity:l.quantity})),...(h.refundDelivery?{refundDelivery:true as const}:{}),providerId:h.providerRefundId,receiptId:h.refundReceipt.providerReceiptId,receiptProof:proof};
  const operation=prepareLiveFiscalOperation({version:1,kind:'REFUND_PARTIAL_AFTER_ISSUE',operationId:entry.operationId,original:p.snapshot,paymentId:p.paymentId,prepaymentReceiptId:h.prepaymentReceiptId,settlementReceiptId:h.settlementReceiptId,sourceId:entry.sourceId,sourceAtMs:entry.sourceAtMs,preparedAtMs:entry.preparedAtMs,dispatchUntilMs:entry.dispatchUntilMs,
    returnLines:entry.returnLines,approvedReturnMode:'full_payment',...(h.refundDelivery?{refundDelivery:true as const}:{}),...(history.length?{priorReturns:history}:{})});
  if(operation.digest!==h.fiscalDigest||operation.amountMinor!==h.amountMinor)throw conflict('История возвратов не согласована.');
  history.push(entry);
 }
 return history;
}
function operation(order:Order,r:Refund,p:Payment,preId:string,settlementId:string|null,at:Date,until:Date){
 const actual=checkReturnLines(order,r),history=priorHistory(order,r,p);
 const op=prepareLiveFiscalOperation({version:1,kind:r.kind==='PRE_ISSUE_FULL'?'REFUND_FULL_BEFORE_ISSUE':'REFUND_PARTIAL_AFTER_ISSUE',operationId:r.operationId,original:p.snapshot,paymentId:p.paymentId,prepaymentReceiptId:preId,sourceId:r.id,sourceAtMs:r.createdAt.getTime(),preparedAtMs:at.getTime(),dispatchUntilMs:until.getTime(),
  ...(r.kind==='POST_ISSUE_RETURN'?{settlementReceiptId:settlementId!,returnLines:actual.map(l=>({skuId:l.line.inventory.skuId,quantity:l.quantity})),approvedReturnMode:'full_payment' as const,...(r.refundDelivery?{refundDelivery:true as const}:{}),...(history.length?{priorReturns:history}:{})}:{})});
 if(op.amountMinor!==r.amountMinor)throw conflict();return op;
}
async function lockStock(tx:Tx,order:Order,inventoryIds:string[]){
 if(!inventoryIds.length)return new Map<string,Stock>();
 const stocks=await tx.$queryRaw<Stock[]>(Prisma.sql`SELECT id,"skuId","onHand",reserved FROM "MarketInventory" WHERE id IN (${Prisma.join(inventoryIds)}) AND "warehouseId"=${order.warehouseId} ORDER BY "skuId" FOR UPDATE`);
 if(stocks.length!==inventoryIds.length||stocks.some(s=>s.onHand<s.reserved||s.reserved<0))throw conflict('Складской остаток требует сверки.');
 return new Map(stocks.map(s=>[s.id,s]));
}
async function releaseReserve(tx:Tx,order:Order,r:Refund,now:Date){
 checkPreIssue(order);const actual=checkReturnLines(order,r).sort((a,b)=>compare(a.line.inventory.skuId,b.line.inventory.skuId));
 // Carrier refusal has already physically left stock; its return is quarantined,
 // never a second release of this buyer's reserve from unrelated stock.
 if(order.receivingMethod==='COURIER'&&r.cdekReturn)return;
 for(const {line,quantity} of actual){
  const [stock]=await tx.$queryRaw<Stock[]>`UPDATE "MarketInventory" SET reserved=reserved-${quantity},"updatedAt"=GREATEST(clock_timestamp(),"updatedAt"+INTERVAL '1 millisecond') WHERE id=${line.inventoryId} AND "warehouseId"=${order.warehouseId} AND reserved>=${quantity} AND "onHand">=reserved RETURNING id,"skuId","onHand",reserved`;
  if(!stock)throw conflict('Резерв требует сверки. Возврат денег мог завершиться; повторная отправка запрещена.');
  const m=await tx.marketStockMovement.create({data:{inventoryId:stock.id,actorUserId:r.operatorId,kind:'RELEASE',operationKey:r.id,reason:'Сверенный возврат до выдачи: '+order.id,reservedDelta:-quantity,onHandAfter:stock.onHand,reservedAfter:stock.reserved,createdAt:now},select:{id:true}});
  await tx.marketCommercialStockLink.create({data:{lineId:line.id,kind:'RELEASE',movementId:m.id}});
 }

}

function verifyCourierIntake(order:Order,evidence:CdekReceivedEvidence, rows:Quantity[],
 s:NonNullable<Order['cdekShipment']>,tracking:string,refusal:boolean,at:Date){
 if(!evidence||evidence.orderId!==order.id||evidence.warehouseId!==order.warehouseId||evidence.tracking!==tracking||
  s.trackingNumber===tracking||evidence.directProviderId!==s.providerId||evidence.reverseId===s.providerId||
  evidence.bindingDigest!==s.bindingDigest||!sameQuantities(rows,evidence.lines)||
  !Number.isSafeInteger(evidence.deliveredAt)||!Number.isSafeInteger(evidence.checkedAt)||
  evidence.deliveredAt>evidence.checkedAt||evidence.deliveredAt<s.carrierStatusAt!.getTime()||
  evidence.checkedAt>at.getTime()+5000||at.getTime()-evidence.checkedAt>120_000||
  (refusal?evidence.kind!=='REFUSAL_RETURN'||s.carrierState!=='NOT_DELIVERED':
    evidence.kind!=='CUSTOMER_RETURN'||s.carrierState!=='DELIVERED'))throw conflict('Состав или обратная накладная не подтверждены СДЭК.');
}

/** Internal commercial refund ledger. No route/module registration or provider activation here.
 * One durable claim only; a lost response, uncertain or rejected fiscal evidence never permits another POST.
 * Operator requests contain physical facts and quantities only, not payment totals, provider evidence or credentials. */
@Injectable()
export class MarketCommercialRefundService {
 constructor(private readonly db:PrismaService){}

 async prepareCancellation(actor:Actor,rawId:string,input:{requestKey:string;reason:'CUSTOMER_CANCEL'|'LATE_PAYMENT'}){
  boundary();const orderId=asRef(rawId),requestKey=key(input?.requestKey);
  if(input.reason!=='CUSTOMER_CANCEL'&&input.reason!=='LATE_PAYMENT')throw new BadRequestException('Выберите основание отмены.');
  return this.db.$transaction(async tx=>{
   await operator(tx,actor);const order=await locked(tx,orderId),requestDigest=digest('usd-commercial-refund-v1',[orderId,actor.sub,'PRE_ISSUE_FULL',input.reason]);
   const existing=order.refundIntents.find(r=>r.requestKey===requestKey);
   if(existing){if(existing.requestDigest!==requestDigest)throw conflict('Номер операции уже использован.');return present(existing);}
   if(order.refundIntents.length)throw conflict('Отмена или возврат уже запрошены.');
   const p=payment(order);if(p.late!==(input.reason==='LATE_PAYMENT'))throw conflict('Основание не совпадает с оплатой.');
   const now=await clock(tx);checkPreIssue(order,now);
   const r=await tx.marketCommercialRefundIntent.create({data:{orderId,sequence:1,operatorId:actor.sub,kind:'PRE_ISSUE_FULL',requestKey,requestDigest,reason:input.reason,operationId:randomUUID(),amountMinor:order.totalMinor,createdAt:now,
    lines:{create:order.lines.map(l=>({orderLineId:l.id,quantity:l.quantity}))}}});

   return present(r);
  },trx);
 }

 async intake(actor:Actor,rawId:string,input:{requestKey:string;lines:Quantity[];refundDelivery?:boolean;physicalReceived:true;reason:'CUSTOMER_RETURN'|'DAMAGED'}){
  boundary();const orderId=asRef(rawId),requestKey=key(input?.requestKey);
  if(input?.physicalReceived!==true||!['CUSTOMER_RETURN','DAMAGED'].includes(input.reason)||input.refundDelivery!==undefined&&typeof input.refundDelivery!=='boolean')throw new BadRequestException('Подтвердите фактический приём товара.');
  const rows=quantities(input.lines),refundDelivery=input.refundDelivery===true;
  return this.db.$transaction(async tx=>{
   await operator(tx,actor);const order=await locked(tx,orderId),requestDigest=digest('usd-commercial-refund-v1',[orderId,actor.sub,'POST_ISSUE_RETURN',input.reason,rows,refundDelivery]);
   const existing=order.refundIntents.find(r=>r.requestKey===requestKey);
   if(existing){if(existing.requestDigest!==requestDigest)throw conflict('Номер операции уже использован.');return present(existing);}
   if(order.receivingMethod==='COURIER')throw conflict('Отсканируйте обратную накладную СДЭК для приёма посылки.');
   const p=payment(order,true);if(order.state!=='FUNDS_CONFIRMED')throw conflict();checkPostIssue(order,p);
   const actual=linesFor(order,rows).sort((a,b)=>compare(a.line.inventory.skuId,b.line.inventory.skuId)),amountMinor=amountFor(order,rows,refundDelivery);
   if(refundDelivery)throw conflict('Нужно отдельное подтверждённое основание возврата доставки.');
   // All physically received claims count, not only paid/settled returns.
   const claimed=new Map<string,number>();let priorAmount=0;
   for(const r of order.refundIntents){checkReturnLines(order,r);for(const l of r.lines)claimed.set(l.orderLineId,(claimed.get(l.orderLineId)??0)+l.quantity);priorAmount+=r.amountMinor;}
   if(actual.some(x=>(claimed.get(x.line.id)??0)+x.quantity>x.line.quantity)||priorAmount+amountMinor>order.totalMinor)throw conflict('Часть товара уже принята в возврат.');
   const now=await clock(tx),unsupported=amountMinor===order.totalMinor||amountMinor<100||(priorAmount+amountMinor!==order.totalMinor&&order.totalMinor-priorAmount-amountMinor<100)||order.refundIntents.length>30;
   const r=await tx.marketCommercialRefundIntent.create({data:{orderId,sequence:order.refundIntents.length+1,operatorId:actor.sub,kind:'POST_ISSUE_RETURN',requestKey,requestDigest,reason:input.reason,operationId:randomUUID(),amountMinor,refundDelivery,createdAt:now,
    ...(unsupported?{state:'EXTERNAL_FISCAL_RECONCILIATION',reviewCode:amountMinor===order.totalMinor?'FULL_AFTER_ISSUE_UNSUPPORTED':'NATIVE_REFUND_LIMIT'}:{})}});
   const stocks=await lockStock(tx,order,actual.map(l=>l.line.inventoryId));
   for(const {line,quantity} of actual){
    const stock=stocks.get(line.inventoryId)!;
    const movement=await tx.marketStockMovement.create({data:{inventoryId:stock.id,actorUserId:actor.sub,kind:'QUARANTINE',operationKey:r.id,reason:'Коммерческий приём возврата: '+order.id,
     quarantineDelta:quantity,onHandAfter:stock.onHand,reservedAfter:stock.reserved,createdAt:now},select:{id:true}});
    await tx.marketCommercialRefundLine.create({data:{refundId:r.id,orderLineId:line.id,quantity,quarantineMovementId:movement.id}});
   }
   return present(r);
  },trx);
 }

 /** "Returned" at a carrier warehouse is not local intake. Require the exact
  * delivered reverse shipment, receipt by this operator, and matching quantities.
  * Raw provider IDs or status cannot be supplied by an HTTP client. */
 async intakeCourier(actor:Actor,rawId:string,input:{requestKey:string;warehouseId:string;reverseTracking:string;
  lines:Quantity[];physicalReceived:true;reason:'CUSTOMER_RETURN'|'DAMAGED'|'REFUSAL'},
  carrier:Pick<MarketCommercialCdekService,'verifyPhysicalReturn'>){
  boundary();const orderId=asRef(rawId),requestKey=key(input?.requestKey);
  if(!isRef(input.warehouseId)||typeof input.reverseTracking!=='string'||!/^\d{5,24}$/.test(input.reverseTracking)||
   input.physicalReceived!==true||!['CUSTOMER_RETURN','DAMAGED','REFUSAL'].includes(input.reason))throw new BadRequestException('Проверьте накладную и фактически принятые товары.');
  const rows=quantities(input.lines),requestDigest=digest('usd-commercial-refund-cdek-v1',[orderId,actor.sub,input.warehouseId,input.reverseTracking,input.reason,rows]);
  const existing=await this.db.$transaction(async tx=>{
   await operator(tx,actor);const o=await locked(tx,orderId);
   if(o.receivingMethod!=='COURIER'||o.warehouseId!==input.warehouseId)throw hidden();
   const old=o.refundIntents.find(r=>r.requestKey===requestKey);
   if(old&&old.requestDigest!==requestDigest)throw conflict('Номер операции уже использован.');
   return old?present(old):null;
  },trx);
  if(existing)return existing;
  const evidence=await carrier.verifyPhysicalReturn(actor,orderId,input.reverseTracking);
  return this.db.$transaction(async tx=>{
   await operator(tx,actor);const order=await locked(tx,orderId),now=await clock(tx);
   if(order.receivingMethod!=='COURIER'||order.warehouseId!==input.warehouseId)throw hidden();
   const old=order.refundIntents.find(r=>r.requestKey===requestKey);
   if(old){if(old.requestDigest!==requestDigest)throw conflict('Номер операции уже использован.');return present(old);}
   const p=payment(order,true),s=requireCdekDispatchLedger(orderId,order.lines,order.cdekShipment);
   const refusal=input.reason==='REFUSAL';
   verifyCourierIntake(order,evidence,rows,s,input.reverseTracking,refusal,now);
   if(order.state!=='FUNDS_CONFIRMED'||p.snapshot.lines.some(l=>l.kind==='PRODUCT'&&l.marking!=='NOT_REQUIRED'))throw conflict();
   if(refusal){
    if(order.handovers.length||order.refundIntents.length||rows.length!==order.lines.length||
     process.env.USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION!==p.snapshot.merchant.policyVersion)
     throw conflict('Не утверждён полный возврат при невручении по этому договору.');
    checkOriginalLines(order);
   }else checkPostIssue(order,p);
   const actual=linesFor(order,rows).sort((a,b)=>compare(a.line.inventory.skuId,b.line.inventory.skuId));
   if(refusal&&actual.some(x=>x.quantity!==x.line.quantity))throw conflict('Для невручения требуется принять всю посылку.');
   const unmatched=await tx.marketCommercialCdekReturn.findFirst({where:{OR:[{reverseProviderId:evidence.reverseId},{reverseTracking:evidence.tracking}]},select:{refundId:true}});
   if(unmatched)throw conflict('Эта обратная накладная уже принята.');
   const amountMinor=refusal?order.totalMinor:amountFor(order,rows),claimed=new Map<string,number>();let priorAmount=0;
   for(const r of order.refundIntents){checkReturnLines(order,r);for(const l of r.lines)claimed.set(l.orderLineId,(claimed.get(l.orderLineId)??0)+l.quantity);priorAmount+=r.amountMinor;}
   if(actual.some(x=>(claimed.get(x.line.id)??0)+x.quantity>x.line.quantity)||priorAmount+amountMinor>order.totalMinor)throw conflict('Часть товара уже принята в возврат.');
   const unsupported=!refusal&&(amountMinor===order.totalMinor||amountMinor<100||
    (priorAmount+amountMinor!==order.totalMinor&&order.totalMinor-priorAmount-amountMinor<100)||order.refundIntents.length>30);
   const r=await tx.marketCommercialRefundIntent.create({data:{orderId,sequence:order.refundIntents.length+1,operatorId:actor.sub,
    kind:refusal?'PRE_ISSUE_FULL':'POST_ISSUE_RETURN',requestKey,requestDigest,reason:refusal?'CUSTOMER_CANCEL':input.reason,
    operationId:randomUUID(),amountMinor,refundDelivery:false,createdAt:now,
    ...(unsupported?{state:'EXTERNAL_FISCAL_RECONCILIATION',reviewCode:amountMinor===order.totalMinor?'FULL_AFTER_ISSUE_UNSUPPORTED':'NATIVE_REFUND_LIMIT'}:{})}});
   await tx.marketCommercialCdekReturn.create({data:{refundId:r.id,orderId,directProviderId:evidence.directProviderId,bindingDigest:evidence.bindingDigest,
    reverseProviderId:evidence.reverseId,reverseTracking:evidence.tracking,kind:evidence.kind,deliveredAt:new Date(evidence.deliveredAt),
    checkedAt:new Date(evidence.checkedAt),receivedAt:now,quantities:rows}});
   const stocks=await lockStock(tx,order,actual.map(l=>l.line.inventoryId));
   for(const {line,quantity} of actual){
    const stock=stocks.get(line.inventoryId)!;
    const movement=await tx.marketStockMovement.create({data:{inventoryId:stock.id,actorUserId:actor.sub,kind:'QUARANTINE',operationKey:r.id,reason:'Приём посылки СДЭК: '+order.id,
     quarantineDelta:quantity,onHandAfter:stock.onHand,reservedAfter:stock.reserved,createdAt:now},select:{id:true}});
    await tx.marketCommercialRefundLine.create({data:{refundId:r.id,orderLineId:line.id,quantity,quarantineMovementId:movement.id}});
   }
   return present(r);
  },trx);
 }

 async dispatch(actor:Actor,rawId:string,rawRefundId:string,merchant:LiveYooKassaMerchant){
  boundary();const orderId=asRef(rawId),refundId=asRef(rawRefundId);
  const initial=await this.db.$transaction(async tx=>{
   await operator(tx,actor);const order=await locked(tx,orderId),r=findRefund(order,refundId);
   if(r.state!=='PREPARED')return {r};
   const p=payment(order,r.kind==='POST_ISSUE_RETURN');if(r.kind==='PRE_ISSUE_FULL'){
    checkPreIssue(order);
    if(r.cdekReturn?.kind==='REFUSAL_RETURN'&&process.env.USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION!==p.snapshot.merchant.policyVersion)
     throw conflict('Политика возврата при невручении не утверждена.');
   }
   else{
    checkPostIssue(order,p);
    // Server configuration represents the separately accepted merchant policy, never a request flag.
    if(process.env.USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION!==p.snapshot.merchant.policyVersion)throw conflict('Не утверждён протокол частичного возврата для этого магазина.');
    priorHistory(order,r,p);
   }
   return {r,p,at:await clock(tx)};
  },trx);
  if(!initial.p)return present(initial.r);
  const observedPayment=await merchant.readPayment(initial.p.snapshot,initial.p.paymentId);
  const preObserved=initial.r.kind==='PRE_ISSUE_FULL'?await merchant.readPrepaymentReceipt(initial.p.snapshot,initial.p.paymentId):null;
  const claimed=await this.db.$transaction(async tx=>{
   await operator(tx,actor);const order=await locked(tx,orderId),r=findRefund(order,refundId);
   if(r.state!=='PREPARED')return {r};
   const p=payment(order,r.kind==='POST_ISSUE_RETURN'),now=await clock(tx);
   if(p.snapshot.digest!==initial.p!.snapshot.digest||p.paymentId!==initial.p!.paymentId||now.getTime()-initial.at!.getTime()>preflightMs)throw conflict('Проверка устарела.');
   const capture=observedPayment.state!=='UNKNOWN'&&observedPayment.providerId===p.paymentId&&observedPayment.amountMinor===order.totalMinor?observedPayment.capturedAtMs:null;
   if(capture===null||!Number.isSafeInteger(capture)||capture< p.snapshot.preparedAtMs-5000||capture>r.createdAt.getTime()+5000||(r.kind==='POST_ISSUE_RETURN'&&capture>=p.snapshot.expiresAtMs)){
    return {r:await tx.marketCommercialRefundIntent.update({where:{id:r.id},data:{reviewCode:'PAYMENT_REVIEW',observedAt:now},include:receiptInclude})};
   }
   let pre:Receipt,settlementId:string|null=null;
   if(r.kind==='PRE_ISSUE_FULL'){
    checkPreIssue(order);
    if(r.cdekReturn?.kind==='REFUSAL_RETURN'&&process.env.USD_CDEK_LIVE_REFUSAL_REFUND_POLICY_VERSION!==p.snapshot.merchant.policyVersion)
     throw conflict('Политика возврата при невручении не утверждена.');
    if(!['SUCCEEDED','LATE_SUCCESS'].includes(observedPayment.state)||p.late!==(observedPayment.state==='LATE_SUCCESS')||preObserved?.state!=='REGISTERED'||!isRef(preObserved.receiptId)||preObserved.receiptId===p.paymentId){
     return {r:await tx.marketCommercialRefundIntent.update({where:{id:r.id},data:{reviewCode:'PREPAYMENT_REVIEW',observedAt:now},include:receiptInclude})};
    }
    const proof=fiscalProof(preObserved,p,p.snapshot.preparedAtMs,now.getTime()),data=proof&&fiscalData(order,p,'PREPAYMENT',preObserved.receiptId,order.totalMinor,proof),old=order.fulfillment?.prepaymentReceipt;
    const receipt=data&&(!old||exactReceipt(old,data))?await saveReceipt(tx,data):null;
    if(!receipt)return {r:await tx.marketCommercialRefundIntent.update({where:{id:r.id},data:{reviewCode:'PREPAYMENT_CONFLICT',observedAt:now},include:receiptInclude})};
    pre=receipt;
    await tx.marketCommercialFulfillment.upsert({where:{orderId},create:{orderId,prepaymentReceiptId:pre.id,prepaymentState:'REGISTERED',checkedAt:now},update:{prepaymentReceiptId:pre.id,prepaymentState:'REGISTERED',checkedAt:now}});
   }else{
    const h=checkPostIssue(order,p);pre=h.pre;settlementId=h.settlement.providerReceiptId;
    if(process.env.USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION!==p.snapshot.merchant.policyVersion)throw conflict();
   }
   const until=new Date(now.getTime()+preflightMs),op=operation(order,r,p,pre.providerReceiptId,settlementId,now,until);
   const updated=await tx.marketCommercialRefundIntent.update({where:{id:r.id},data:{state:'CLAIMED',claimedAt:now,dispatchUntil:until,fiscalDigest:op.digest,prepaymentReceiptId:pre.providerReceiptId,settlementReceiptId: settlementId,capturedAt:new Date(capture),reviewCode:null},include:receiptInclude});
   return {r:updated,op};
  },trx);
  if(!claimed.op)return present(claimed.r);
  let observed:LiveFiscalObservation|'NOT_SENT';
  try{observed=await merchant.dispatchFiscalOperation(claimed.op);}
  catch(e){if(!(e instanceof LiveYooKassaError&&e.code==='NOT_SENT'))throw e;observed='NOT_SENT';}
  return this.project(orderId,refundId,claimed.op,observed,true);
 }

 async reconcile(actor:Actor,rawId:string,rawRefundId:string,merchant:LiveYooKassaMerchant){
  return this.observeClaimedRefund(actor,rawId,rawRefundId,merchant);
 }
 /** Internal recovery, never a dispatch grant and never a fabricated operator identity.
  * Only an existing durable claim can reach the same read-only verification flow. */
 async recoverClaimedRefund(rawId:string,rawRefundId:string,merchant:LiveYooKassaMerchant){
  if(process.env.USD_MARKET_COMMERCIAL_RECOVERY_ENABLED!=='true')throw unavailable();
  return this.observeClaimedRefund(null,rawId,rawRefundId,merchant);
 }
 private async observeClaimedRefund(actor:Actor|null,rawId:string,rawRefundId:string,merchant:LiveYooKassaMerchant){
  boundary();const orderId=asRef(rawId),refundId=asRef(rawRefundId);
  const initial=await this.db.$transaction(async tx=>{
   if(actor!==null)await operator(tx,actor);
   const order=await locked(tx,orderId),r=findRefund(order,refundId),now=await clock(tx);
   const states=actor===null?['CLAIMED','AWAITING']:['CLAIMED','AWAITING','REVIEW'];
   if(!states.includes(r.state)||!r.claimedAt||!r.dispatchUntil||!isRef(r.prepaymentReceiptId)||(r.state==='CLAIMED'&&now<r.dispatchUntil))return {r};
   const p=payment(order,true),op=operation(order,r,p,r.prepaymentReceiptId,r.settlementReceiptId,r.claimedAt,r.dispatchUntil);
   if(op.digest!==r.fiscalDigest)throw conflict();
   return {r,op};
  },trx);
  if(!initial.op)return present(initial.r);
  const observed=initial.r.providerRefundId?await merchant.readFiscalOperation(initial.op,initial.r.providerRefundId):await merchant.recoverFiscalOperation(initial.op);
  return this.project(orderId,refundId,initial.op,observed,false);
 }

 private async project(orderId:string,refundId:string,sent:LiveFiscalOperation,obs:LiveFiscalObservation|'NOT_SENT',dispatch:boolean){
  return this.db.$transaction(async tx=>{
   const order=await locked(tx,orderId),r=findRefund(order,refundId);
   if(!['CLAIMED','AWAITING','REVIEW'].includes(r.state))return present(r);
   const p=payment(order,true),now=await clock(tx);
   if(!r.claimedAt||!r.dispatchUntil||!r.capturedAt||!isRef(r.prepaymentReceiptId)||r.fiscalDigest!==sent.digest||operation(order,r,p,r.prepaymentReceiptId,r.settlementReceiptId,r.claimedAt,r.dispatchUntil).digest!==sent.digest)throw conflict();
   let providerId=r.providerRefundId,state='REVIEW',reviewCode:string|null='CONFLICTING_EVIDENCE',receiptId:string|null=null,registeredProof:FiscalProof|null=null;
   if(obs==='NOT_SENT'){
    if(dispatch&&r.state==='CLAIMED'&&!providerId){state='NOT_SENT';reviewCode='DISPATCH_NOT_SENT';}
   }else if(obs.amountMinor===r.amountMinor&&(!providerId||!obs.providerId||providerId===obs.providerId)){
    const candidate=isRef(obs.providerId)&&obs.providerId!==p.paymentId&&obs.providerId!==r.prepaymentReceiptId&&obs.providerId!==r.settlementReceiptId?obs.providerId:null;
    const existing=candidate?await tx.marketCommercialRefundIntent.findUnique({where:{providerRefundId:candidate},select:{id:true}}):null;
    if(!existing||existing.id===r.id){
     // Refund metadata in the independent GET binds exact durable snapshot; unlike anonymous receipt discovery, this can recover a lost POST.
     if(candidate&&obs.attribution==='BOUND')providerId=candidate;
     if(obs.state==='UNKNOWN'||obs.state==='PENDING'){state='AWAITING';reviewCode=obs.state==='PENDING'?'PROVIDER_PENDING':'STATUS_UNKNOWN';}
     if(obs.state==='REGISTERED'&&obs.attribution==='BOUND'&&providerId&&candidate===providerId&&isRef(obs.receiptId)&&obs.receiptId!==candidate&&obs.receiptId!==p.paymentId&&obs.receiptId!==r.prepaymentReceiptId&&obs.receiptId!==r.settlementReceiptId){
      const proof=fiscalProof(obs,p,r.claimedAt.getTime(),now.getTime());
      const receipt=proof?await saveReceipt(tx,fiscalData(order,p,'REFUND',obs.receiptId,r.amountMinor,proof)):null;
      if(receipt&&proof){state='REGISTERED';receiptId=receipt.id;registeredProof=proof;reviewCode=null;}
     }
    }
   }
   // The money/receipt/reserve release effects commit as one local projection, or none.
   if(state==='REGISTERED'){
    if(r.kind==='PRE_ISSUE_FULL')await releaseReserve(tx,order,r,now);
    else checkPostIssue(order,p);
    const total=order.refundIntents.filter(x=>x.id!==r.id&&x.state==='REGISTERED').reduce((n,x)=>n+x.amountMinor,r.amountMinor);
    if(total>order.totalMinor)throw conflict();
    if(total===order.totalMinor)await tx.marketCommercialOrder.update({where:{id:orderId},data:{state:'REFUNDED',paidAt:order.paidAt??r.capturedAt,closedAt:now}});
   }
   const updated=await tx.marketCommercialRefundIntent.update({where:{id:r.id},data:{state,reviewCode,observedAt:now,providerRefundId:providerId,refundReceiptId:receiptId,registeredProof:registeredProof??Prisma.DbNull}});
   return present(updated);
  },trx);
 }

 /** A returned item remains outside available stock until financial proof AND a distinct operator disposition. */
 async disposition(actor:Actor,rawId:string,rawRefundId:string,rawLineId:string,input:{requestKey:string;action:'RESTOCK'|'SCRAP'}){
  boundary();const orderId=asRef(rawId),refundId=asRef(rawRefundId),lineId=asRef(rawLineId),decisionKey=key(input?.requestKey);
  if(input?.action!=='RESTOCK'&&input?.action!=='SCRAP')throw new BadRequestException('Выберите решение по товару.');
  return this.db.$transaction(async tx=>{
   await operator(tx,actor);const order=await locked(tx,orderId),r=findRefund(order,refundId),line=r.lines.find(l=>l.orderLineId===lineId);
   const refusal=r.kind==='PRE_ISSUE_FULL'&&r.cdekReturn?.kind==='REFUSAL_RETURN';
   if(!line||r.kind!=='POST_ISSUE_RETURN'&&!refusal)throw hidden();
   const p=payment(order,true),actual=checkReturnLines(order,r).find(l=>l.line.id===lineId)!;
   const hand=refusal?null:checkPostIssue(order,p);
   if(refusal)checkPreIssue(order);
   const pre=hand?.pre??checkReceipt(order.fulfillment?.prepaymentReceipt,order,p,'PREPAYMENT');
   const proof=r.claimedAt&&fiscalProof(r.registeredProof,p,r.claimedAt.getTime(),r.observedAt?.getTime()??0);
   if(r.externalAdjudicationId)await assertExternalRegisteredRefund(tx,orderId,refundId);
   else if(r.state!=='REGISTERED'||!r.refundReceipt||!isRef(r.providerRefundId)||!proof||!exactReceipt(r.refundReceipt,fiscalData(order,p,'REFUND',r.refundReceipt.providerReceiptId,r.amountMinor,proof))||
    !r.claimedAt||!r.dispatchUntil||r.prepaymentReceiptId!==pre.providerReceiptId||r.settlementReceiptId!==(hand?.settlement.providerReceiptId??null)||
    operation(order,r,p,r.prepaymentReceiptId,r.settlementReceiptId,r.claimedAt,r.dispatchUntil).digest!==r.fiscalDigest)throw conflict('Сначала требуется подтверждённый возврат денег и чек.');
   if(line.disposition){if(line.disposition!==input.action||line.decisionKey!==decisionKey||line.decidedById!==actor.sub)throw conflict('Решение уже проведено.');return {lineId,disposition:line.disposition,decidedAt:line.decidedAt};}
   if(input.action==='RESTOCK'){
    // Do not put a now-marked/unknown product into available stock via a quantity-only historical return.
    const sku=actual.line.inventory.skuId;
    await tx.$queryRaw`SELECT p.id FROM "MarketProduct" p JOIN "MarketSku" s ON s."productId"=p.id WHERE s.id=${sku} FOR SHARE OF p`;
    await tx.$queryRaw`SELECT id FROM "MarketSku" WHERE id=${sku} FOR SHARE`;
    await assertCommercialMarkingEligibility(tx,[sku]);await assertOrdinaryStockHasNoMarkedUnits(tx,[sku]);
   }
   const now=await clock(tx),stocks=await lockStock(tx,order,[actual.line.inventoryId]);let stock=stocks.get(actual.line.inventoryId)!;
   if(input.action==='RESTOCK'){
    const [updated]=await tx.$queryRaw<Stock[]>`UPDATE "MarketInventory" SET "onHand"="onHand"+${line.quantity},"updatedAt"=GREATEST(clock_timestamp(),"updatedAt"+INTERVAL '1 millisecond') WHERE id=${stock.id} AND "onHand"<=1000000-${line.quantity} RETURNING id,"skuId","onHand",reserved`;
    if(!updated)throw conflict();stock=updated;
   }
   const movement=await tx.marketStockMovement.create({data:{inventoryId:stock.id,actorUserId:actor.sub,kind:input.action==='RESTOCK'?'RETURN_RESTOCK':'RETURN_SCRAP',operationKey:r.id,reason:'Решение по коммерческому возврату: '+order.id,
    onHandDelta:input.action==='RESTOCK'?line.quantity:0,quarantineDelta:-line.quantity,onHandAfter:stock.onHand,reservedAfter:stock.reserved,createdAt:now},select:{id:true}});
   await tx.marketCommercialRefundLine.update({where:{refundId_orderLineId:{refundId,orderLineId:lineId}},data:{disposition:input.action,decisionKey,decidedById:actor.sub,decidedAt:now,dispositionMovementId:movement.id}});
   return {lineId,disposition:input.action,decidedAt:now};
  },trx);
 }

 /** Redacted operator queue; an external fiscal-reconciliation state never supplies dispatch authorization. */
 async queue(actor:Actor,limit=25){
  boundary();if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new BadRequestException();
  return this.db.$transaction(async tx=>{
   await operator(tx,actor);
   const rows=await tx.marketCommercialRefundIntent.findMany({where:{OR:[{state:{not:'REGISTERED'}},{lines:{some:{quarantineMovementId:{not:null},disposition:null}}}]},orderBy:[{createdAt:'asc'},{id:'asc'}],take:limit,
    select:{id:true,orderId:true,kind:true,state:true,amountMinor:true,reviewCode:true,createdAt:true,observedAt:true,lines:{select:{orderLineId:true,quantity:true,disposition:true}}}});
   return rows;
  },trx);
 }
}
