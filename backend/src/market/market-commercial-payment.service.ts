import {requireNoDeliveryPreviewConfirmation} from './market-delivery-preview-choice';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { commercialAttemptAction, commercialSettlement, commercialSnapshot, type CommercialPlan, type ObservedProviderState } from './market-commercial-policy';
import { marketKey } from './market-reservation.service';
import { lockMarketStorefront, eventPickupOnWarehouse, readMarketEventStage, requireMarketStorefrontOpen } from './market-storefront-policy';
import { mergeFiscalRegistration, prepaymentReceipt, readFiscalSnapshot, type FiscalRegistration, type FiscalSnapshot } from './market-fiscal-policy';
import type { MarketYooKassa } from './market-yookassa';

type Db = Prisma.TransactionClient;
type StartPayment = {
  buyerId: string; orderId: string; method: CommercialPlan['method']; eventId: string | null;
  expectedTotalMinor: number; shopId: string; test: boolean;
  // Trusted catalog classifications from a server-side controller, not buyer input.
  fiscalProfile?: Readonly<Record<string, { vatCode: number; marking: string }>>;
};
type PaymentAttempt = Prisma.MarketCommercialPaymentGetPayload<object>;
const expectedPayment = (attempt: PaymentAttempt) => ({
  orderId: attempt.orderId, attemptId: attempt.id, amountMinor: attempt.totalMinor, test: attempt.test,
});
const selectOrder = {
  id: true, userId: true, state: true, expiresAt: true, currency: true, totalMinor: true, warehouseId: true,
  warehouse: { select: { name: true, isActive: true } }, checkout: { select: { id: true } }, deliveryPreview: {select: {snapshot:true}},
} as const;

async function lockOrder(tx: Db, orderId: string, buyerId?: string) {
  const locked = buyerId === undefined
    ? await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "MarketOrder" WHERE id=${orderId} FOR UPDATE`
    : await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "MarketOrder" WHERE id=${orderId} AND "userId"=${buyerId} FOR UPDATE`;
  if (!locked.length) throw new NotFoundException('Заказ не найден');
  return tx.marketOrder.findUniqueOrThrow({ where: { id: orderId }, select: selectOrder });
}

export function requireCommercialRuntime(test: boolean) {
  // No live creation or settlement while fiscalization and launch approval are not wired.
  const synthetic = process.env.USD_SYNTHETIC_CANDIDATE === 'true';
  if (process.env.USD_VENUE_LAN_MODE === 'true' || !test || !synthetic) {
    throw new NotFoundException('Оплата недоступна в этой среде.');
  }
}

async function transactionClock(tx: Db) {
  const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS "now"`;
  return now;
}

@Injectable()
export class MarketCommercialPaymentService {
  constructor(private readonly db: PrismaService) {}

  /**
   * Internal building block only. There is deliberately no buyer/admin endpoint:
   * launch needs fiscalization, provider credentials and an independent go-live gate.
   */
  async begin(input: StartPayment) {
    requireCommercialRuntime(input.test);
    if (!/^\d{1,32}$/.test(input.shopId)) throw new ConflictException('Платёжный магазин не настроен.');
    const orderId = marketKey(input.orderId);
    return this.db.$transaction(async tx => {
      const settings = await lockMarketStorefront(tx);
      requireMarketStorefrontOpen(settings);
      if (settings.paymentProvider !== 'YOOKASSA') throw new ConflictException('Оплата недоступна.');
      const order = await lockOrder(tx, orderId, input.buyerId);
      requireNoDeliveryPreviewConfirmation(order.deliveryPreview?.snapshot);
      const now = await transactionClock(tx);
      const eligible = order.state === 'HELD' && order.expiresAt > now && order.warehouse.isActive && !order.checkout;
      const existing = await tx.marketCommercialPayment.findFirst({ where: { orderId, state: { not: 'CANCELED' } } });
      if (existing) {
        if (existing.method !== input.method || existing.eventId !== input.eventId
            || existing.totalMinor !== input.expectedTotalMinor || existing.shopId !== input.shopId
            || existing.test !== input.test) {
          throw new ConflictException('У заказа уже начата оплата. Сначала проверьте её статус.');
        }
        if (input.fiscalProfile && !existing.fiscalSnapshot) {
          throw new ConflictException('Нельзя менять данные чека у уже начатой попытки.');
        }
        const action = commercialAttemptAction(existing, now);
        const eventAllowed = action!=='CREATE'||input.method!=='EVENT'
          ||Boolean(input.eventId&&eventPickupOnWarehouse(settings,order.warehouseId,input.eventId)
            && await readMarketEventStage(tx,input.eventId));
        return { attempt: existing, action: action === 'CREATE' && (!eligible||!eventAllowed) ? 'REVIEW' as const : action };
      }
      if (!eligible) throw new ConflictException('Резерв истёк или больше недоступен.');

      let locationLabel = order.warehouse.name;
      if (input.method === 'EVENT') {
        const pickup = eventPickupOnWarehouse(settings,order.warehouseId,input.eventId);
        const stage = pickup ? await readMarketEventStage(tx,pickup.stageId) : null;
        if (!stage) throw new ConflictException('Выдача на выбранном этапе недоступна.');
        locationLabel = stage.name;
      }
      const snapshot = commercialSnapshot(order, {
        method: input.method, eventId: input.eventId, warehouseId: order.warehouseId, locationLabel, feeMinor: 0,
      });
      if (snapshot.totalMinor !== input.expectedTotalMinor) throw new ConflictException('Сумма изменилась.');
      const fiscalSnapshot = input.fiscalProfile
        ? await this.captureFiscalSnapshot(tx, order, input.buyerId, input.fiscalProfile)
        : undefined;
      const attempt = await tx.marketCommercialPayment.create({
        data: { ...snapshot, orderId, shopId: input.shopId, test: input.test, checkoutExpiresAt: order.expiresAt, createdAt: now,
          ...(fiscalSnapshot ? { fiscalSnapshot } : {}) },
      });
      return { attempt, action: commercialAttemptAction(attempt, now) };
    });
  }

  private async captureFiscalSnapshot(tx: Db, order: { id: string; currency: string; totalMinor: number },
    buyerId: string, profile: NonNullable<StartPayment['fiscalProfile']>): Promise<FiscalSnapshot> {
    const buyer = await tx.user.findUnique({ where: { id: buyerId }, select: { email: true, emailVerifiedAt: true } });
    if (!buyer?.emailVerifiedAt) throw new ConflictException('Подтвердите электронную почту для чека.');
    const lines = await tx.marketOrderLine.findMany({ where: { orderId: order.id }, orderBy: { id: 'asc' }, select: {
      id: true, skuCode: true, title: true, variant: true, quantity: true, priceMinor: true,
    } });
    const snapshot: FiscalSnapshot = { email: buyer.email, currency: order.currency, totalMinor: order.totalMinor,
      lines: lines.map(row => {
        if (!Object.hasOwn(profile, row.skuCode)) throw new ConflictException('Товар не настроен для чека.');
        const classification = profile[row.skuCode];
        return { id: row.id, name: [row.title, row.variant].filter(Boolean).join(' / '),
          quantity: row.quantity, priceMinor: row.priceMinor, vatCode: classification.vatCode, marking: classification.marking };
      }),
    };
    return readFiscalSnapshot(snapshot);
  }

  /**
   * Internal only. Calls use a persisted key and an immutable amount. No external
   * request is made while holding a database transaction or lock.
   */
  async checkout(input: StartPayment, provider: MarketYooKassa) {
    const { attempt, action } = await this.begin(input);
    if (action === 'DONE' || action === 'REVIEW') {
      return { state: action === 'REVIEW' ? 'REVIEW' as const : attempt.state, confirmationUrl: null };
    }
    const expected = expectedPayment(attempt);
    const observed = action === 'CREATE'
      ? await provider.create(expected, attempt.shopId,
        attempt.fiscalSnapshot ? prepaymentReceipt(readFiscalSnapshot(attempt.fiscalSnapshot)) : undefined)
      : await provider.checkoutStatus(attempt.providerPaymentId!, expected, attempt.shopId);
    const { payment, canRedirect } = await this.applyVerified(attempt, observed.id, observed);
    return { state: payment.state, confirmationUrl: canRedirect ? observed.confirmationUrl : null };
  }

  /** A notification, browser redirect, or caller-supplied status is never payment evidence. */
  async reconcile(attemptId: string, providerPaymentId: string, provider: MarketYooKassa) {
    const attempt = await this.db.marketCommercialPayment.findUnique({ where: { id: marketKey(attemptId) } });
    if (!attempt) throw new NotFoundException('Попытка оплаты не найдена.');
    requireCommercialRuntime(attempt.test);
    if (attempt.providerPaymentId !== null && attempt.providerPaymentId !== providerPaymentId) {
      throw new ConflictException('У попытки уже есть другой платёж.');
    }
    const observed = await provider.observation(providerPaymentId, expectedPayment(attempt), attempt.shopId);
    return (await this.applyVerified(attempt, providerPaymentId, observed)).payment;
  }

  private async applyVerified(attempt: PaymentAttempt, providerPaymentId: string, observation: {
    status: ObservedProviderState; receiptRegistration: FiscalRegistration;
  }) {
    const observed = observation.status;
    return this.db.$transaction(async tx => {
      // Settings lock must be acquired before the order lock, as in begin().
      const settings = await lockMarketStorefront(tx);
      // SET PAID and RELEASE in MarketReservationService serialize on this same row.
      const order = await lockOrder(tx, attempt.orderId);
      const current = await tx.marketCommercialPayment.findUniqueOrThrow({ where: { id: attempt.id } });
      if (current.providerPaymentId && current.providerPaymentId !== providerPaymentId) {
        throw new ConflictException('У попытки уже есть другой платёж.');
      }
      // Receipts can register asynchronously after payment settlement.
      const receiptRegistration = mergeFiscalRegistration(current.receiptRegistration, observation.receiptRegistration);
      if (current.state === 'SUCCEEDED' || current.state === 'LATE_SUCCESS' || current.state === 'CANCELED') {
        // A fetch can complete out of order. Never downgrade or reapply a terminal state.
        if (observed === 'succeeded' && current.state === 'CANCELED') {
          throw new ConflictException('Статус платежа изменился после отмены. Нужна ручная сверка.');
        }
        const payment = receiptRegistration === current.receiptRegistration ? current
          : await tx.marketCommercialPayment.update({ where: { id: current.id }, data: { receiptRegistration } });
        return { payment, canRedirect: false };
      }
      const now = await transactionClock(tx);
      const cutoff = current.checkoutExpiresAt < order.expiresAt ? current.checkoutExpiresAt : order.expiresAt;
      const state = commercialSettlement(order.state, cutoff, now, observed);
      const canRedirect = state === 'PENDING' && order.state === 'HELD' && order.warehouse.isActive && now < cutoff
        && !settings.storefrontPaused && settings.paymentProvider === 'YOOKASSA';
      if (observed === 'pending' && current.state === 'PENDING' && receiptRegistration === current.receiptRegistration) {
        return { payment: current, canRedirect };
      }

      if (state === 'SUCCEEDED') {
        // No inventory counters are changed here: handoff owns inventory movements.
        await tx.marketOrder.update({ where: { id: order.id }, data: { state: 'PAID' }, select: { id: true } });
      }
      const payment = await tx.marketCommercialPayment.update({
        where: { id: current.id }, data: { state, providerPaymentId, verifiedAt: now, receiptRegistration },
      });
      return { payment, canRedirect };
    });
  }
}
