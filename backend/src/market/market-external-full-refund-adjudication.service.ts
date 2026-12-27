import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {marketConnectionUsesUtc} from './market-connection-clock';
import {assertCommercialSnapshotOrder,openCommercialPayment} from './market-commercial-payment-snapshot';
import {assertCommercialMarkingEligibility,assertOrdinaryStockHasNoMarkedUnits,markingSkuSelect,currentMarkingDecision} from './market-marking-policy';
import {realStockEnabled} from './market-stock-access';
import {commercialHistoryAllowed,readLiveMerchantConfig} from './market-commercial-config';
import {sameLiveMerchantPolicyForEvidence} from './provider-live/yookassa-live';
import {YooKassaExternalFullRefundReader,type ExternalPinnedReceipt,type ExternalRefundScope,type ExternalRefundObservation} from './provider-live/yookassa-external-full-refund';

type Actor=AuthenticatedRequest['user'];
type Tx=Prisma.TransactionClient;
const txPolicy={isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:15_000};
const ref=/^[A-Za-z0-9_-]{1,128}$/;
const isRef=(v:unknown):v is string=>typeof v==='string'&&ref.test(v);
const uuid4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const canonical=(n:string)=>n.replace(/^0+(?=\d)/,'');
const hidden=()=>new NotFoundException('Возврат не найден.');
const review=()=>new ConflictException('Нужна точная сверка выдачи, оплаты и фактического приёма в карантин.');
const unavailable=()=>new ServiceUnavailableException('Независимая сверка возврата пока не подключена.');
type Env=Readonly<Record<string,string|undefined>>;
function historyBoundary(env:Env=process.env){return commercialHistoryAllowed(env)&&realStockEnabled(env)&&env.USD_MARKET_COMMERCIAL_REFUND_ENABLED==='true';}
export function externalAdjudicationRequestKey(value:unknown){
 if(typeof value!=='string'||!uuid4.test(value))throw new BadRequestException('Некорректный номер операции.');return value.toLowerCase();
}
export function parseExternalAdjudication(input:unknown){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||!Object.hasOwn(input,'requestKey'))throw new BadRequestException('Некорректные данные операции.');
 return {requestKey:externalAdjudicationRequestKey((input as {requestKey:unknown}).requestKey)};
}
function configuredEvidence(env:Env){
 const reference=env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF,merchant=readLiveMerchantConfig(env);
 if(!historyBoundary(env)||!isRef(reference)||!merchant)return null;
 return {reference,merchant};
}
// Redacted no-I/O eligibility prerequisite. It does NOT prove that external cash/fiscal evidence exists.
export function externalFullRefundEvidenceConfigured(env:Env=process.env){return configuredEvidence(env)!==null;}
function configuredLedger(env:Env=process.env){
 const approved=configuredEvidence(env),ledgerRef=env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_LEDGER_REF;
 if(!approved||!isRef(ledgerRef)||ledgerRef===approved.reference||env.USD_MARKET_EXTERNAL_REFUND_LEDGER_POLICY_VERSION!==approved.merchant.policyVersion)return null;
 return {...approved,ledgerRef};
}
// Separate documented action authority. The read-only evidence flag never authorizes ledger writes.
export function externalFullRefundLedgerConfigured(env:Env=process.env){return configuredLedger(env)!==null;}
const serverEvidenceReader=()=>{
 const enabled=configuredEvidence(process.env);
 return enabled?new YooKassaExternalFullRefundReader({...enabled,protocol:'USD_EXTERNAL_POST_ISSUE_RETURN_EVIDENCE_V1',tender:'cashless'}):undefined;
};
const include={
 paymentIntent:true,fulfillment:{include:{prepaymentReceipt:true}},
 handovers:{take:2,include:{fiscalReceipt:true,lines:{include:{movement:true}}}},
 lines:{include:{inventory:true,stockLinks:{include:{movement:true}}}},
 cdekShipment:{select:{orderId:true}},
 refundIntents:{take:2,include:{refundReceipt:true,externalAdjudication:true,cdekReturn:true,lines:{include:{quarantineMovement:true,dispositionMovement:true}}}},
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
 // A concurrent reclassification that is still NOT_REQUIRED must invalidate the
 // fresh readback rather than silently accepting changed SKU authority.
 const facts=await t.marketSku.findMany({where:{id:{in:skuIds}},select:markingSkuSelect,orderBy:{id:'asc'}});
 return createHash('sha256').update(JSON.stringify(facts.map(s=>[s.id,currentMarkingDecision(s)?.id,currentMarkingDecision(s)?.revision,currentMarkingDecision(s)?.factsHash]))).digest('hex');
}
function details(receipt:NonNullable<Order['fulfillment']>['prepaymentReceipt'],kind:'PREPAYMENT'|'SETTLEMENT',scopeBase:{orderId:string;shopId:string;paymentId:string;snapshotDigest:string;totalMinor:number}):ExternalPinnedReceipt{
 if(!receipt||receipt.kind!==kind||receipt.orderId!==scopeBase.orderId||receipt.shopId!==scopeBase.shopId||receipt.paymentId!==scopeBase.paymentId||
  receipt.snapshotDigest!==scopeBase.snapshotDigest||receipt.amountMinor!==scopeBase.totalMinor||!isRef(receipt.providerReceiptId))throw review();
 return {providerReceiptId:receipt.providerReceiptId,registeredAtMs:receipt.registeredAt.getTime(),reportedTaxSystemCode:receipt.reportedTaxSystemCode,
  fiscalStorageNumber:receipt.fiscalStorageNumber,fiscalDocumentNumber:receipt.fiscalDocumentNumber,fiscalAttribute:receipt.fiscalAttribute};
}
async function loadLockedOrder(tx:Tx,orderId:string){
 const [locked]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "MarketCommercialOrder" WHERE id=${orderId} FOR UPDATE`;
 if(!locked)throw hidden();
 return tx.marketCommercialOrder.findUniqueOrThrow({where:{id:orderId},include});
}
async function anchor(tx:Tx,order:Order,refundId:string,registered=false){
 const orderId=order.id,r=order.refundIntents.find(row=>row.id===refundId);
 if(!r)throw hidden();
 const phase=registered?r.state==='REGISTERED'&&r.reviewCode===null&&r.externalAdjudicationId===r.id&&!!r.externalAdjudication&&!!r.refundReceipt&&
  !!r.providerRefundId&&!!r.observedAt&&order.state==='REFUNDED'&&!!order.closedAt:
  r.state==='EXTERNAL_FISCAL_RECONCILIATION'&&r.reviewCode==='FULL_AFTER_ISSUE_UNSUPPORTED'&&!r.externalAdjudicationId&&!r.externalAdjudication&&
  !r.providerRefundId&&!r.refundReceiptId&&!r.observedAt&&order.state==='FUNDS_CONFIRMED'&&!order.closedAt;
 if(!phase||r.kind!=='POST_ISSUE_RETURN'||r.sequence!==1||r.refundDelivery||r.amountMinor!==order.totalMinor||r.claimedAt||r.dispatchUntil||r.fiscalDigest||
  r.capturedAt||r.prepaymentReceiptId||r.settlementReceiptId||r.registeredProof!==null||r.cdekReturn||order.cdekShipment||
  order.refundIntents.length!==1||!order.paidAt||order.currency!=='RUB'||order.feeMinor!==0||
  !['PICKUP','EVENT'].includes(order.receivingMethod)||!order.lines.length||order.lines.length!==r.lines.length||order.lines.reduce((a,l)=>a+l.subtotalMinor,0)!==order.totalMinor)
  throw review();
 const [h]=order.handovers,predecessor=order.fulfillment,p=order.paymentIntent;
 if(!p||p.state!=='VERIFIED_PAID'||p.dispatchState!=='CLAIMED'||!isRef(p.providerId)||!p.observedAt||p.reviewAt||p.reviewReason||p.lastOutcome!=='SUCCEEDED'||order.handovers.length!==1||
  !h||h.orderId!==orderId||h.fiscalState!=='REGISTERED'||h.lines.length!==order.lines.length||h.amountMinor!==order.totalMinor||
  !predecessor||predecessor.prepaymentState!=='REGISTERED'||h.issuedAt>r.createdAt)throw review();
 const original=openCommercialPayment(p);assertCommercialSnapshotOrder(original,order);
 if(original.lines.some(l=>l.kind!=='PRODUCT'||l.marking!=='NOT_REQUIRED'))throw review();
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
   !entered||entered.quantity!==q||!c||c.operationKey!==r.id||c.kind!=='QUARANTINE'||
   c.inventoryId!==l.inventoryId||c.onHandDelta!==0||c.reservedDelta!==0||c.quarantineDelta!==q||c.createdAt.getTime()!==r.createdAt.getTime())throw review();
  const d=entered.dispositionMovement;
  if(entered.disposition){
   if(!registered||!d||!entered.decidedAt||!entered.decisionKey||d.inventoryId!==l.inventoryId||d.operationKey!==r.id||d.reservedDelta!==0||d.quarantineDelta!==-q||
    (entered.disposition==='RESTOCK'?(d.kind!=='RETURN_RESTOCK'||d.onHandDelta!==q):(entered.disposition!=='SCRAP'||d.kind!=='RETURN_SCRAP'||d.onHandDelta!==0)))throw review();
  }else if(d||entered.dispositionMovementId||entered.decidedAt||entered.decisionKey||entered.decidedById)throw review();
  anchors.push([l.id,l.inventoryId,l.inventory.skuId,q,l.subtotalMinor,a.id,b.id,c.id]);
 }
 const classification=registered?null:await lockOrdinary(tx,order);
 const binding=createHash('sha256').update(JSON.stringify([orderId,refundId,r.requestDigest,r.operationId,h.id,h.issuedAt,r.createdAt,order.paidAt,
  original.digest,p.providerId,anchors,prepayment,settlement])).digest('hex');
 const scope:ExternalRefundScope={paymentId:p.providerId,original,intakeAtMs:r.createdAt.getTime(),localPaidAtMs:order.paidAt.getTime(),prepayment,settlement};
 return {scope,binding,classification,checked:await now(tx),order,refund:r};
}

type ExactObservation=Extract<ExternalRefundObservation,{state:'EXACT_EXTERNAL_EVIDENCE'}>;
type ProofInput=Omit<Prisma.MarketCommercialExternalRefundProofUncheckedCreateInput,'evidenceDigest'>;
type Anchor=Awaited<ReturnType<typeof anchor>>;
const hex=/^[0-9a-f]{64}$/;
const timestamp=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<=8.64e15;
function evidenceDigest(p:ProofInput){
 return createHash('sha256').update('usd-external-full-refund-ledger-v1\0').update(JSON.stringify([
  p.id,p.orderId,p.requestKey,p.actorId,p.bindingDigest,p.classificationDigest,p.observationRef,p.ledgerRef,p.policyVersion,p.providerRefundId,p.receiptId,p.providerReceiptId,p.amountMinor,
  p.providerCreatedAt,p.registeredAt,p.observedAt,p.confirmedAt,p.fiscalStorageNumber,p.fiscalDocumentNumber,p.fiscalAttribute,p.reportedTaxSystemCode,
 ])).digest('hex');
}
function proofFieldsMatch(p:ProofInput,a:Anchor){
 const s=a.scope,oldFiscal=[s.prepayment,s.settlement];
 const created=new Date(p.providerCreatedAt).getTime(),registered=new Date(p.registeredAt).getTime(),observed=new Date(p.observedAt).getTime(),confirmed=new Date(p.confirmedAt).getTime();
 const refs=[s.paymentId,s.prepayment.providerReceiptId,s.settlement.providerReceiptId,p.providerRefundId,p.providerReceiptId];
 return p.id===a.refund.id&&p.orderId===a.order.id&&p.bindingDigest===a.binding&&hex.test(p.bindingDigest)&&hex.test(p.classificationDigest)&&(!a.classification||a.classification===p.classificationDigest)&&
  uuid4.test(p.requestKey)&&isRef(p.actorId)&&isRef(p.observationRef)&&isRef(p.ledgerRef)&&p.observationRef!==p.ledgerRef&&
  p.policyVersion===s.original.merchant.policyVersion&&refs.every(isRef)&&new Set(refs).size===refs.length&&
  p.amountMinor===s.original.totalMinor&&p.reportedTaxSystemCode===s.original.merchant.taxSystemCode&&
  [created,registered,observed,confirmed].every(timestamp)&&created>=s.intakeAtMs&&created>=s.settlement.registeredAtMs&&registered>=created&&registered<=observed+5000&&
  confirmed>=observed-5000&&confirmed<=observed+60_000&&confirmed>=s.intakeAtMs&&
  /^(?:0|[1-9]\d{0,31})$/.test(p.fiscalStorageNumber)&&/^(?:0|[1-9]\d{0,19})$/.test(p.fiscalDocumentNumber)&&/^\d{1,20}$/.test(p.fiscalAttribute)&&
  oldFiscal.every(f=>canonical(f.fiscalStorageNumber)!==p.fiscalStorageNumber||canonical(f.fiscalDocumentNumber)!==p.fiscalDocumentNumber);
}
function receiptData(p:ProofInput,a:Anchor){
 return {orderId:a.order.id,kind:'REFUND',shopId:a.scope.original.merchant.shopId,paymentId:a.scope.paymentId,
  providerReceiptId:p.providerReceiptId,snapshotDigest:a.scope.original.digest,amountMinor:p.amountMinor,registeredAt:new Date(p.registeredAt),
  fiscalStorageNumber:p.fiscalStorageNumber,fiscalDocumentNumber:p.fiscalDocumentNumber,fiscalAttribute:p.fiscalAttribute,reportedTaxSystemCode:p.reportedTaxSystemCode};
}
function presentProof(p:ProofInput){
 return {orderId:p.orderId,refundId:p.id,state:'REGISTERED',proofKind:'EXTERNAL',amountMinor:p.amountMinor,registeredAt:new Date(p.registeredAt).toISOString(),
  confirmedAt:new Date(p.confirmedAt).toISOString(),canDispatch:false,canRestock:false} as const;
}
async function registeredProof(tx:Tx,order:Order,refundId:string){
 const a=await anchor(tx,order,refundId,true),r=a.refund,p=r.externalAdjudication,f=r.refundReceipt;
 if(!p||!f||!proofFieldsMatch(p,a)||p.evidenceDigest!==evidenceDigest(p)||r.providerRefundId!==p.providerRefundId||r.refundReceiptId!==p.receiptId||f.id!==p.receiptId||
  r.observedAt?.getTime()!==p.confirmedAt.getTime()||order.closedAt?.getTime()!==p.confirmedAt.getTime()||
  !Object.entries(receiptData(p,a)).every(([k,v])=>isDeepStrictEqual(f[k as keyof typeof f],v)))throw review();
 return p;
}
// Financial proof verification for a distinct physical disposition. No provider
// I/O and no current sale/ledger-admission credentials required for history.
export async function assertExternalRegisteredRefund(tx:Tx,orderId:string,refundId:string){
 await registeredProof(tx,await loadLockedOrder(tx,orderId),refundId);
}
async function absentConflicts(tx:Tx,a:Anchor,o:ExactObservation){
 const conflicts=await tx.marketCommercialRefundIntent.findUnique({where:{providerRefundId:o.refundId},select:{id:true}});
 const receipt=await tx.marketCommercialFiscalReceipt.findFirst({where:{OR:[
  {shopId:a.scope.original.merchant.shopId,providerReceiptId:o.receiptId},
  {fiscalStorageNumber:o.fiscalStorageNumber,fiscalDocumentNumber:o.fiscalDocumentNumber},
 ]},select:{id:true}});
 return !conflicts&&!receipt;
}
export function externalLedgerMatchesSnapshot(original:ExternalRefundScope['original']['merchant'],env:Env=process.env){
 const accepted=configuredLedger(env);if(!accepted)return false;
 const {secret,...merchant}=accepted.merchant;
 return sameLiveMerchantPolicyForEvidence(original,merchant);
}
function approvedLedger(scope:ExternalRefundScope,reader?:YooKassaExternalFullRefundReader){
 const accepted=configuredLedger();if(!accepted||!reader||accepted.reference!==reader.approvalRef||!externalLedgerMatchesSnapshot(scope.original.merchant))throw unavailable();
 return accepted;
}
function alreadyRecorded(){return new ConflictException('Номер операции или внешний возврат уже учтён.');}

/** Independent, ephemeral warehouse / cashier diagnosis. It MUST NOT update the
 * commercial refund state, record a made-up dispatch claim, alter custody, or
 * function as authority to refund or restock. The explicit adjudication method
 * independently repeats GET readback under a different accepted ledger policy.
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
  const ready=()=>historyBoundary()&&!!external&&
   process.env.USD_MARKET_ACCEPTED_EXTERNAL_REFUND_EVIDENCE_REF===external.approvalRef;
  const gate=async(tx:Tx)=>{
   await authorize(tx,actor);
   if(!ready())throw unavailable();
   if(!isRef(orderId)||!isRef(refundId))throw hidden();
   return anchor(tx,await loadLockedOrder(tx,orderId),refundId);
  };
  const source=await this.db.$transaction(gate,txPolicy),observed=await external!.read(source.scope);
  return this.db.$transaction(async tx=>{
   const fields={orderId,refundId,ledgerState:'EXTERNAL_FISCAL_RECONCILIATION',canDispatch:false,canRestock:false} as const;
   try{
    const current=await gate(tx),checkedAt=current.checked.toISOString();
    if(current.binding!==source.binding||current.classification!==source.classification||current.checked.getTime()<source.checked.getTime()||current.checked.getTime()-source.checked.getTime()>60_000||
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
 /** Explicit local bookkeeping of already completed external money AND fiscal evidence. */
 async adjudicateConfigured(actor:Actor,orderId:string,refundId:string,requestKey:string){
  return this.adjudicate(actor,orderId,refundId,requestKey,serverEvidenceReader());
 }
 async adjudicate(actor:Actor,orderId:string,refundId:string,rawKey:string,external?:YooKassaExternalFullRefundReader){
  if(!actor||actor.role!=='ADMIN')throw new ForbiddenException();
  const requestKey=externalAdjudicationRequestKey(rawKey);
  if(!isRef(orderId)||!isRef(refundId))throw hidden();
  const get=async(tx:Tx)=>{
   await authorize(tx,actor);if(!historyBoundary())throw unavailable();
   const order=await loadLockedOrder(tx,orderId),r=order.refundIntents.find(x=>x.id===refundId);
   if(!r)throw hidden();
   if(r.externalAdjudicationId){
    const proof=await registeredProof(tx,order,refundId);
    if(proof.requestKey!==requestKey||proof.actorId!==actor.sub)throw alreadyRecorded();
    return {replay:presentProof(proof)} as const;
   }
   if(await tx.marketCommercialExternalRefundProof.findUnique({where:{requestKey},select:{id:true}}))throw alreadyRecorded();
   const source=await anchor(tx,order,refundId),policy=approvedLedger(source.scope,external);
   return {source,policy} as const;
  };
  const initial=await this.db.$transaction(get,txPolicy);
  if('replay' in initial)return initial.replay;
  // New independently obtained GET readback, not a result supplied by the UI or
  // a prior GET observation. No provider write or dispatch recovery path.
  const observed=await external!.read(initial.source.scope);
  try{
   return await this.db.$transaction(async tx=>{
    const result=await get(tx);if('replay' in result)return result.replay;
    if(observed.state!=='EXACT_EXTERNAL_EVIDENCE')throw review();
    const {source:a,policy}=result,at=a.checked.getTime(),started=initial.source.checked.getTime();
    if(!isDeepStrictEqual(initial.policy,policy)||a.binding!==initial.source.binding||a.classification!==initial.source.classification||
     at<started||at-started>60_000||!timestamp(observed.observedAtMs)||observed.observedAtMs<started-5000||
     observed.observedAtMs>at+5000||at-observed.observedAtMs>60_000||
     !timestamp(observed.refundCreatedAtMs)||!timestamp(observed.registerAtMs)||
     typeof observed.fiscalStorageNumber!=='string'||typeof observed.fiscalDocumentNumber!=='string')throw review();
    if(!a.classification)throw review();
    const candidate:ProofInput={id:refundId,orderId,requestKey,actorId:actor.sub,bindingDigest:a.binding,classificationDigest:a.classification,
     observationRef:policy.reference,ledgerRef:policy.ledgerRef,policyVersion:policy.merchant.policyVersion,
     providerRefundId:observed.refundId,receiptId:'',providerReceiptId:observed.receiptId,amountMinor:observed.amountMinor,
     providerCreatedAt:new Date(observed.refundCreatedAtMs),registeredAt:new Date(observed.registerAtMs),observedAt:new Date(observed.observedAtMs),confirmedAt:a.checked,
     fiscalStorageNumber:observed.fiscalStorageNumber,fiscalDocumentNumber:observed.fiscalDocumentNumber,fiscalAttribute:observed.fiscalAttribute,
     reportedTaxSystemCode:policy.merchant.taxSystemCode};
    if(!proofFieldsMatch(candidate,a)||!await absentConflicts(tx,a,observed))throw review();
    // Unique fiscal document/provider IDs and order lock protect concurrent
    // same-order and cross-order confirmations. Never adopt an existing receipt.
    const receipt=await tx.marketCommercialFiscalReceipt.create({data:receiptData(candidate,a)});
    const fields={...candidate,receiptId:receipt.id};
    const proof=await tx.marketCommercialExternalRefundProof.create({data:{...fields,evidenceDigest:evidenceDigest(fields)}});
    await tx.marketCommercialRefundIntent.update({where:{id:refundId},data:{state:'REGISTERED',reviewCode:null,observedAt:a.checked,
     providerRefundId:proof.providerRefundId,refundReceiptId:receipt.id,externalAdjudicationId:proof.id}});
    await tx.marketCommercialOrder.update({where:{id:orderId},data:{state:'REFUNDED',closedAt:a.checked}});
    // No claim, dispatch time, native proof, stock movements, dispositions or
    // changes to the original payment. The DB checks the bound proof atomically.
    return presentProof(proof);
   },txPolicy);
  }catch(error){if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')throw alreadyRecorded();throw error;}
 }
 async readback(actor:Actor,orderId:string,refundId:string,rawKey:string){
  if(!actor||actor.role!=='ADMIN')throw new ForbiddenException();
  const requestKey=externalAdjudicationRequestKey(rawKey);
  if(!isRef(orderId)||!isRef(refundId))throw hidden();
  return this.db.$transaction(async tx=>{
   await authorize(tx,actor);if(!historyBoundary())throw unavailable();
   const order=await loadLockedOrder(tx,orderId),r=order.refundIntents.find(x=>x.id===refundId);
   if(!r?.externalAdjudication||r.externalAdjudication.requestKey!==requestKey||r.externalAdjudication.actorId!==actor.sub)throw hidden();
   return presentProof(await registeredProof(tx,order,refundId));
  },txPolicy);
 }

}
