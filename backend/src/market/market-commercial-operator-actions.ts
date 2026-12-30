import {russianStageWhere} from '../common/sporting-scope';
import { ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { commercialHistoryAllowed, readLiveMerchantConfig } from './market-commercial-config';
import type { MarketCommercialFulfillmentService } from './market-commercial-fulfillment.service';
import {
  commercialOperatorId, commercialOperatorNotFound, commercialOperatorRef,
  parseOperatorAssemble, parseOperatorCancel, parseOperatorDisposition, parseOperatorEmpty,
  parseOperatorHandover, parseOperatorIntake, parseOperatorPreview, parseOperatorReadback,
} from './market-commercial-operator-input';
import { commercialOperatorOrderSelect } from './market-commercial-operator.service';
import { commercialOperatorCourierCancelable, commercialOperatorCourierReturnMatches, projectCommercialOperatorDetail } from './market-commercial-operator-model';
import type { MarketCommercialOrderService } from './market-commercial-order.service';
import type { MarketCommercialRefundService } from './market-commercial-refund.service';
import { marketConnectionUsesUtc } from './market-connection-clock';
import {openCommercialPayment,assertCommercialSnapshotOrder} from './market-commercial-payment-snapshot';
import { externalFullRefundEvidenceConfigured, externalLedgerMatchesSnapshot } from './market-external-full-refund-adjudication.service';
import { assertCommercialMarkingEligibility, assertOrdinaryStockHasNoMarkedUnits } from './market-marking-policy';
import { realStockEnabled } from './market-stock-access';
import { readMarketStorefront } from './market-storefront-policy';
import { LiveYooKassaMerchant, type LiveMerchantConfig } from './provider-live/yookassa-live';

type Actor = AuthenticatedRequest['user'];
type Env = Readonly<Record<string, string | undefined>>;
const trx = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15_000 };
const unavailable = () => new ServiceUnavailableException('Коммерческая операция недоступна.');
const forbidden = () => new ForbiddenException('Коммерческие операции доступны только активному администратору.');
const ref = /^[a-z0-9_-]{1,128}$/i;

export function commercialOperatorPolicy(env: Env = process.env) {
  // Not tied to public admissions or CMS pause: already-held money/stock must still be reconciled.
  const available = commercialHistoryAllowed(env);
  const stock = available && realStockEnabled(env);
  const merchant = stock ? readLiveMerchantConfig(env) : null;
  const paymentReconcile = merchant !== null;
  return {
    available,
    paymentReconcile,
    fulfillment: stock && env.USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED === 'true',
    refund: stock && env.USD_MARKET_COMMERCIAL_REFUND_ENABLED === 'true',
    providerWrite: paymentReconcile && env.USD_YK_LIVE_ENABLED === 'true',
    partialReturnApproved: !!merchant && env.USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION === merchant.policyVersion,
  };
}
async function requireActiveAdmin(tx: Prisma.TransactionClient, actor: Actor) {
  if (actor?.role !== 'ADMIN' || typeof actor.sub !== 'string' || !ref.test(actor.sub) ||
      !await tx.user.findFirst({where:{id:actor.sub,role:'ADMIN',isActive:true,emailVerifiedAt:{not:null}},select:{id:true}})) throw forbidden();
}
const activeState = (state: string) => ['CLAIMED', 'AWAITING'].includes(state);

const actionSelect = {
  ...commercialOperatorOrderSelect,
  warehouse: { select: { isActive: true } },
  deliveryQuoteId:true,deliveryQuoteExpiresAt:true,
  paymentIntent:{select:{...commercialOperatorOrderSelect.paymentIntent.select,id:true,orderId:true,snapshotCipher:true,fiscalPolicyHash:true}},
  lines:{ ...commercialOperatorOrderSelect.lines,select:{...commercialOperatorOrderSelect.lines.select,inventory:{select:{skuId:true}}} },
  handovers: { select: { ...commercialOperatorOrderSelect.handovers.select, dispatchUntil: true } },
  refundIntents: { ...commercialOperatorOrderSelect.refundIntents, select: { ...commercialOperatorOrderSelect.refundIntents.select, claimedAt:true,dispatchUntil:true,
    fiscalDigest:true,refundReceiptId:true,prepaymentReceiptId:true,settlementReceiptId:true,capturedAt:true,
    lines: { select: { ...commercialOperatorOrderSelect.refundIntents.select.lines.select, quarantineMovementId: true } } } },
} satisfies Prisma.MarketCommercialOrderSelect;

/**
 * HTTP-facing commercial operator facade. No client-supplied scope authorizes a
 * handover: verified account, exact order, real stock and a short-lived USD ID
 * claim are revalidated in the transaction that consumes custody. Existing
 * services own every durable state transition, including unknown POST recovery.
 */
export class MarketCommercialOperatorActionService {
  constructor(
    private readonly db: PrismaService,
    private readonly orders: MarketCommercialOrderService,
    private readonly fulfillment: MarketCommercialFulfillmentService,
    private readonly refunds: MarketCommercialRefundService,
    private readonly env: Env = process.env,
    private readonly merchantFactory: (config: LiveMerchantConfig) => LiveYooKassaMerchant = config => new LiveYooKassaMerchant(config),
  ) {}

  async access(actor: Actor) {
    return this.db.$transaction(async tx => {
      await requireActiveAdmin(tx, actor);
      const {available} = commercialOperatorPolicy(this.env);
      if (available && !await marketConnectionUsesUtc(tx)) throw unavailable();
      return { available };
    }, trx);
  }

  private async authorize(actor: Actor, gate?: (policy: ReturnType<typeof commercialOperatorPolicy>) => boolean) {
    const {available} = await this.access(actor);
    const policy = commercialOperatorPolicy(this.env);
    if (!available || (gate && !gate(policy))) throw unavailable();
    return policy;
  }
  private merchant() {
    const config = readLiveMerchantConfig(this.env);
    if (!config) throw unavailable();
    return this.merchantFactory(config);
  }

  async pickupContext(actor: Actor, rawStageId: unknown) {
    const stageId = commercialOperatorRef(rawStageId);
    await this.authorize(actor, p => p.fulfillment && p.providerWrite);
    return this.db.$transaction(async tx => {
      await requireActiveAdmin(tx, actor);
      const stage = await tx.stage.findFirst({where:{id:stageId,...russianStageWhere(),isDeleted:false,status:'PUBLISHED'},select:{name:true}});
      if (!stage) throw commercialOperatorNotFound();
      const configured = readMarketStorefront((await tx.siteSettings.findUnique({where:{id:'default'},select:{market:true}}))?.market).eventPickup;
      // A settings change cannot move existing orders. Include historical
      // unsettled pins and reject ambiguity instead of picking an arbitrary desk.
      const pinned = await tx.marketCommercialOrder.groupBy({
        by:['warehouseId'], where:{stageId,receivingMethod:'EVENT',state:'FUNDS_CONFIRMED',handovers:{none:{}},refundIntents:{none:{kind:'PRE_ISSUE_FULL'}}},
        orderBy:{warehouseId:'asc'},take:2,
      });
      const ids = new Set(pinned.map(row => row.warehouseId));
      if (configured?.stageId === stageId) ids.add(configured.warehouseId);
      if (!ids.size) throw commercialOperatorNotFound();
      if (ids.size !== 1) throw new ConflictException('Для этапа найдены разные точки выдачи. Откройте заказ в Market и проверьте точку.');
      const [warehouseId] = ids;
      const warehouse = await tx.marketWarehouse.findFirst({where:{id:warehouseId,isActive:true},select:{name:true}});
      if (!warehouse) throw commercialOperatorNotFound();
      return {stageId,stageName:stage.name,warehouseId,warehouseName:warehouse.name};
    }, trx);
  }

  async actions(actor: Actor, rawId: unknown) {
    const id = commercialOperatorId(rawId);
    const {order,now,stage,policy,externalScope,externalLedgerScope} = await this.db.$transaction(async tx => {
      await requireActiveAdmin(tx,actor);
      const policy = commercialOperatorPolicy(this.env);
      if (!policy.available || !await marketConnectionUsesUtc(tx)) throw unavailable();
      const order = await tx.marketCommercialOrder.findUnique({where:{id},select:actionSelect});
      if (!order) throw commercialOperatorNotFound();
      const [clock] = await tx.$queryRaw<{now:Date}[]>`SELECT transaction_timestamp() AS "now"`;
      if (!clock || !Number.isFinite(clock.now.getTime())) throw unavailable();
      const stage = order.receivingMethod === 'EVENT' && order.stageId
        ? await tx.stage.findFirst({where:{id:order.stageId,...russianStageWhere(),isDeleted:false,status:'PUBLISHED'},select:{id:true}}) : null;
      let externalScope=false,externalLedgerScope=false;
      const [refund]=order.refundIntents;
      if(policy.refund&&externalFullRefundEvidenceConfigured(this.env)&&
       (order.receivingMethod==='PICKUP'||order.receivingMethod==='EVENT')&&order.feeMinor===0&&!order.closedAt&&
       order.refundIntents.length===1&&refund?.kind==='POST_ISSUE_RETURN'&&refund.state==='EXTERNAL_FISCAL_RECONCILIATION'&&
       refund.reviewCode==='FULL_AFTER_ISSUE_UNSUPPORTED'&&refund.sequence===1&&refund.amountMinor===order.totalMinor&&!refund.refundDelivery&&
       !refund.claimedAt&&!refund.dispatchUntil&&!refund.fiscalDigest&&!refund.providerRefundId&&!refund.refundReceiptId&&
       !refund.prepaymentReceiptId&&!refund.settlementReceiptId&&!refund.capturedAt&&!refund.cdekReturn){
        // Presentation only; the GET-only adjudicator still revalidates the
        // exact frozen receipt/movement and marked-unit authority itself.
        const skuIds=[...new Set(order.lines.map(line=>line.inventory.skuId))];
        if(skuIds.length)try{
          await assertCommercialMarkingEligibility(tx,skuIds);
          await assertOrdinaryStockHasNoMarkedUnits(tx,skuIds);
          externalScope=true;
          if(order.paymentIntent){
            const snapshot=openCommercialPayment(order.paymentIntent);assertCommercialSnapshotOrder(snapshot,order);
            externalLedgerScope=externalLedgerMatchesSnapshot(snapshot.merchant,this.env)&&snapshot.lines.every(l=>l.kind==='PRODUCT'&&l.marking==='NOT_REQUIRED');
          }
        }catch(error){
          if(!(error instanceof ConflictException||error instanceof ServiceUnavailableException))throw error;
        }
      }
      return {order,now:clock.now,stage,policy,externalScope,externalLedgerScope};
    }, trx);
    // This is a conservative presentation hint, not a grant. Movement and
    // external proof are always checked in the action's own transaction.
    const detail = projectCommercialOperatorDetail(order,now);
    const intent = order.paymentIntent;
    const hand = order.handovers.length === 1 ? order.handovers[0] : null;
    const local = order.receivingMethod === 'PICKUP' || order.receivingMethod === 'EVENT';
    const courier = order.receivingMethod === 'COURIER';
    const activeDesk = local && order.warehouse.isActive && (order.receivingMethod === 'EVENT'
      ? !!stage
      : order.stageId === null);
    const late = order.state === 'HELD' && intent?.state === 'VERIFIED_PAID' && intent.lastOutcome === 'LATE_SUCCESS' && intent.reviewReason === 'LATE_SUCCESS';
    const paid = order.state === 'FUNDS_CONFIRMED' && !!order.paidAt && intent?.state === 'VERIFIED_PAID' &&
      intent.lastOutcome === 'SUCCEEDED' && !intent.reviewAt && !intent.reviewReason && detail.payment.code === 'VERIFIED_PAID' && !detail.payment.reviewRequired;
    const noPreIssueRefund = !order.refundIntents.some(row => row.kind === 'PRE_ISSUE_FULL');
    const beforeIssue = (local||courier) && order.handovers.length === 0 && detail.stock.code === 'RESERVED';
    const canCancel = beforeIssue && commercialOperatorCourierCancelable(order,now);
    const canAssemble = policy.fulfillment && activeDesk && paid && beforeIssue && noPreIssueRefund && detail.fiscal.prepayment.code === 'REGISTERED';
    const issued = !!hand && detail.stock.code === 'ISSUED' && detail.fiscal.settlement.code === 'REGISTERED';
    const carrierRefused = courier && !hand && order.cdekShipment?.carrierState==='NOT_DELIVERED' && detail.stock.code==='CARRIER_TRANSFERRED';
    const canAcceptReturn = policy.refund && paid && (issued || carrierRefused);
    const returned = new Map<string, number>();
    for (const refund of order.refundIntents) {
      if (refund.kind === 'POST_ISSUE_RETURN' || refund.cdekReturn?.kind === 'REFUSAL_RETURN') for (const line of refund.lines)
        returned.set(line.orderLineId,(returned.get(line.orderLineId)??0)+line.quantity);
    }
    const orderLines=order.lines.map(line=>({lineId:line.id,skuCode:line.skuCode,quantity:line.quantity,
      returnableQuantity:canAcceptReturn?Math.max(0,line.quantity-(returned.get(line.id)??0)):0}));
    return {
      paymentReconcile: policy.paymentReconcile && intent?.dispatchState === 'CLAIMED' &&
        (intent.state === 'AWAITING_EVIDENCE' || !!intent.reviewAt) && (!!intent.observedAt || !!intent.claimedAt && now.getTime() >= intent.claimedAt.getTime()+60_000),
      prepaymentRefresh: policy.fulfillment && policy.paymentReconcile && paid && beforeIssue && noPreIssueRefund && detail.fiscal.prepayment.code !== 'REGISTERED',
      assemble: canAssemble && detail.fulfillment.code === 'WAITING_ASSEMBLY',
      handover: policy.providerWrite && canAssemble && detail.fulfillment.code === 'ASSEMBLED',
      handoverId: hand?.id ?? null,
      settlementDispatch: policy.fulfillment && policy.providerWrite && (local||courier) && paid && !!hand && detail.stock.code === 'ISSUED' &&
        hand.fiscalState === 'PREPARED' && detail.fiscal.settlement.code === 'PREPARED',
      settlementReconcile: policy.fulfillment && policy.paymentReconcile && (local||courier) && !!hand && detail.stock.code === 'ISSUED' &&
        activeState(hand.fiscalState) && (hand.fiscalState !== 'CLAIMED' || !!hand.dispatchUntil && hand.dispatchUntil <= now),
      cancelBeforeIssue: policy.refund && (paid || late) && canCancel && order.refundIntents.length === 0,
      returnIntake: local && canAcceptReturn && orderLines.some(line => line.returnableQuantity > 0),
      orderLines,
      refunds: order.refundIntents.map(r => {
        const projected = detail.refundItems.find(item => item.sequence === r.sequence);
        const linkedReturn = courier && commercialOperatorCourierReturnMatches(order,r);
        const refusedReturn = carrierRefused && linkedReturn && r.cdekReturn?.kind==='REFUSAL_RETURN';
        const postReturn = issued && r.kind==='POST_ISSUE_RETURN' && (local || linkedReturn);
        const dispositionLines=policy.refund && (refusedReturn || postReturn) &&
          projected?.state.code==='REGISTERED' && detail.refund.physical.quarantinedUnits!==null
          ? r.lines.flatMap(line=>{
              const source=order.lines.find(item=>item.id===line.orderLineId);
              return source && line.quarantineMovementId && !line.disposition
                ? [{lineId:line.orderLineId,skuCode:source.skuCode,quantity:line.quantity}] : [];
            }) : [];
        const confirmedPrepayment=order.fulfillment?.prepaymentReceipt?.registeredAt;
        const confirmedSettlement=hand?.fiscalReceipt?.registeredAt;
        const externalEvidence=externalScope&&local&&paid&&issued&&postReturn&&!!hand&&
          !!confirmedPrepayment&&!!confirmedSettlement&&confirmedPrepayment<=hand.issuedAt&&confirmedSettlement>=hand.issuedAt&&
          confirmedSettlement<=r.createdAt&&projected?.state.code==='EXTERNAL_FISCAL_RECONCILIATION'&&
          r.lines.length===order.lines.length&&detail.refund.physical.quarantinedUnits===detail.stock.orderedUnits&&
          detail.refund.physical.restockedUnits===0&&detail.refund.physical.scrappedUnits===0&&
          r.lines.every(line=>line.quarantineMovementId&&!line.disposition&&order.lines.some(orderLine=>orderLine.id===line.orderLineId&&orderLine.quantity===line.quantity));
        return {
          id:r.id,sequence:r.sequence,externalEvidence,externalAdjudicationAvailable:externalEvidence&&externalLedgerScope,
          dispatch:policy.refund && policy.providerWrite && r.state==='PREPARED' && projected?.state.code==='PREPARED' &&
            (r.kind==='PRE_ISSUE_FULL'?canCancel&&(paid||late)||refusedReturn&&paid:postReturn&&paid&&policy.partialReturnApproved),
          reconcile:policy.refund && policy.paymentReconcile && (local||courier) && ['CLAIMED','AWAITING','REVIEW'].includes(r.state) &&
            (r.state!=='CLAIMED'||!!r.dispatchUntil&&r.dispatchUntil<=now),
          dispositionLineIds:dispositionLines.map(line=>line.lineId),
          dispositionLines,
        };
      }),
    };
  }

  async readback(actor: Actor, rawOrder: unknown, rawKey: unknown, rawAction: unknown) {
    const orderId = commercialOperatorId(rawOrder), requestKey = commercialOperatorId(rawKey);
    const action = parseOperatorReadback(rawAction);
    await this.authorize(actor);
    const result = await this.db.$transaction(async tx => {
      await requireActiveAdmin(tx, actor);
      if (action.action === 'HANDOVER')
        return tx.marketCommercialHandover.findFirst({where:{orderId,requestKey,operatorId:actor.sub},select:{id:true}});
      if (action.action === 'CANCEL_BEFORE_ISSUE' || action.action === 'RETURN_INTAKE')
        return tx.marketCommercialRefundIntent.findFirst({where:{orderId,requestKey,operatorId:actor.sub,
          kind:action.action === 'CANCEL_BEFORE_ISSUE'?'PRE_ISSUE_FULL':'POST_ISSUE_RETURN'},select:{id:true}});
      return tx.marketCommercialRefundLine.findFirst({where:{
        refundId:action.refundId,orderLineId:action.lineId,decisionKey:requestKey,
        disposition:action.action,decidedById:actor.sub,refund:{orderId},
      },select:{orderLineId:true}});
    },trx);
    // NOT_OBSERVED does not grant permission to retry a physical operation.
    return {result:result?'RECORDED':'NOT_OBSERVED'} as const;
  }

  async reconcilePayment(actor: Actor, rawId: unknown, input?: unknown) {
    parseOperatorEmpty(input);
    const id = commercialOperatorId(rawId);
    await this.authorize(actor,p=>p.paymentReconcile);
    const intent = await this.db.marketCommercialPaymentIntent.findUnique({where:{orderId:id},select:{id:true}});
    if (!intent) throw commercialOperatorNotFound();
    const {order} = await this.orders.reconcilePayment(id,intent.id,this.merchant());
    return {orderState:order.state,paymentState:order.paymentIntent?.state??null,observedAt:order.paymentIntent?.observedAt??null};
  }
  async refreshPrepayment(actor: Actor, rawId: unknown, input?: unknown) {
    parseOperatorEmpty(input);
    const id = commercialOperatorId(rawId);
    await this.authorize(actor,p=>p.fulfillment&&p.paymentReconcile);
    return this.fulfillment.refreshPrepayment(id,this.merchant());
  }
  async assemble(actor: Actor, rawId: unknown, input: unknown) {
    const id = commercialOperatorId(rawId), {scope,lines} = parseOperatorAssemble(input);
    await this.authorize(actor,p=>p.fulfillment);
    return this.fulfillment.assemble(actor,id,scope,lines);
  }
  async previewPickup(actor: Actor, input: unknown) {
    const {scope,proof,sportsToken} = parseOperatorPreview(input);
    await this.authorize(actor,p=>p.fulfillment&&p.providerWrite);
    return this.fulfillment.previewPickupProof(actor,scope,proof,sportsToken);
  }
  async handover(actor: Actor, rawId: unknown, input: unknown) {
    const id = commercialOperatorId(rawId), {scope,request} = parseOperatorHandover(input);
    await this.authorize(actor,p=>p.fulfillment&&p.providerWrite);
    return this.fulfillment.handover(actor,id,scope,request,this.merchant());
  }
  async dispatchSettlement(actor: Actor, rawId: unknown, rawHandover: unknown, input?: unknown) {
    parseOperatorEmpty(input);
    const id = commercialOperatorId(rawId), handover = commercialOperatorId(rawHandover);
    await this.authorize(actor,p=>p.fulfillment&&p.providerWrite);
    return this.fulfillment.dispatchSettlement(actor,id,handover,this.merchant());
  }
  async reconcileSettlement(actor: Actor, rawId: unknown, rawHandover: unknown, input?: unknown) {
    parseOperatorEmpty(input);
    const id = commercialOperatorId(rawId), handover = commercialOperatorId(rawHandover);
    await this.authorize(actor,p=>p.fulfillment&&p.paymentReconcile);
    return this.fulfillment.reconcileSettlement(id,handover,this.merchant());
  }
  async cancelBeforeIssue(actor: Actor, rawId: unknown, input: unknown) {
    const id = commercialOperatorId(rawId), body = parseOperatorCancel(input);
    await this.authorize(actor,p=>p.refund);
    return this.refunds.prepareCancellation(actor,id,body);
  }
  async intakeReturn(actor: Actor, rawId: unknown, input: unknown) {
    const id = commercialOperatorId(rawId), body = parseOperatorIntake(input);
    await this.authorize(actor,p=>p.refund);
    return this.refunds.intake(actor,id,body);
  }
  async dispatchRefund(actor: Actor, rawId: unknown, rawRefund: unknown, input?: unknown) {
    parseOperatorEmpty(input);
    const id = commercialOperatorId(rawId), refund = commercialOperatorId(rawRefund);
    await this.authorize(actor,p=>p.refund&&p.providerWrite);
    return this.refunds.dispatch(actor,id,refund,this.merchant());
  }
  async reconcileRefund(actor: Actor, rawId: unknown, rawRefund: unknown, input?: unknown) {
    parseOperatorEmpty(input);
    const id = commercialOperatorId(rawId), refund = commercialOperatorId(rawRefund);
    await this.authorize(actor,p=>p.refund&&p.paymentReconcile);
    return this.refunds.reconcile(actor,id,refund,this.merchant());
  }
  async disposition(actor: Actor, rawId: unknown, rawRefund: unknown, rawLine: unknown, input: unknown) {
    const id = commercialOperatorId(rawId), refund = commercialOperatorId(rawRefund), line = commercialOperatorId(rawLine);
    const body = parseOperatorDisposition(input);
    await this.authorize(actor,p=>p.refund);
    return this.refunds.disposition(actor,id,refund,line,body);
  }
}
