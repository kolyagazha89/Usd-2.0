import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { commercialAttemptAction, commercialSettlement, commercialSnapshot, type CommercialPlan } from './market-commercial-policy';
import { marketKey } from './market-reservation.service';
import { lockMarketStorefront, pickupStageStatus, requireMarketStorefrontOpen } from './market-storefront-policy';
import type { MarketYooKassa } from './market-yookassa';

type Db = Prisma.TransactionClient;
const selectOrder = {
  id: true, userId: true, state: true, expiresAt: true, currency: true, totalMinor: true, warehouseId: true,
  warehouse: { select: { name: true, isActive: true } }, checkout: { select: { id: true } },
} as const;

async function lockOrder(tx: Db, orderId: string, buyerId?: string) {
  const locked = buyerId === undefined
    ? await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "MarketOrder" WHERE id=${orderId} FOR UPDATE`
    : await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "MarketOrder" WHERE id=${orderId} AND "userId"=${buyerId} FOR UPDATE`;
  if (!locked.length) throw new NotFoundException('Заказ не найден');
  return tx.marketOrder.findUniqueOrThrow({ where: { id: orderId }, select: selectOrder });
}

function requireCommercialRuntime(test: boolean) {
  const synthetic = process.env.USD_SYNTHETIC_CANDIDATE === 'true';
  if (process.env.USD_VENUE_LAN_MODE === 'true' || test !== synthetic) {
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
  async begin(input: {
    buyerId: string; orderId: string; method: CommercialPlan['method']; eventId: string | null;
    expectedTotalMinor: number; shopId: string; test: boolean;
  }) {
    requireCommercialRuntime(input.test);
    if (!/^\d{1,32}$/.test(input.shopId)) throw new ConflictException('Платёжный магазин не настроен.');
    const orderId = marketKey(input.orderId);
    return this.db.$transaction(async tx => {
      const settings = await lockMarketStorefront(tx);
      requireMarketStorefrontOpen(settings);
      if (settings.paymentProvider !== 'YOOKASSA') throw new ConflictException('Оплата недоступна.');
      const order = await lockOrder(tx, orderId, input.buyerId);
      const now = await transactionClock(tx);
      if (order.state !== 'HELD' || order.expiresAt <= now || !order.warehouse.isActive || order.checkout) {
        throw new ConflictException('Резерв истёк или больше недоступен.');
      }
      const existing = await tx.marketCommercialPayment.findFirst({ where: { orderId, state: { not: 'CANCELED' } } });
      if (existing) {
        if (existing.method !== input.method || existing.eventId !== input.eventId
            || existing.totalMinor !== input.expectedTotalMinor || existing.shopId !== input.shopId
            || existing.test !== input.test) {
          throw new ConflictException('У заказа уже начата оплата. Сначала проверьте её статус.');
        }
        return { attempt: existing, action: commercialAttemptAction(existing, now) };
      }

      let locationLabel = order.warehouse.name;
      if (input.method === 'EVENT') {
        const pickup = settings.eventPickup;
        if (!pickup || pickup.stageId !== input.eventId || pickup.warehouseId !== order.warehouseId) {
          throw new ConflictException('Выдача на выбранном этапе недоступна.');
        }
        const stage = await tx.stage.findFirst({
          where: { id: pickup.stageId, isDeleted: false, status: { in: [...pickupStageStatus] } },
          select: { name: true },
        });
        if (!stage) throw new ConflictException('Выдача на выбранном этапе недоступна.');
        locationLabel = stage.name;
      }
      const snapshot = commercialSnapshot(order, {
        method: input.method, eventId: input.eventId, warehouseId: order.warehouseId, locationLabel, feeMinor: 0,
      });
      if (snapshot.totalMinor !== input.expectedTotalMinor) throw new ConflictException('Сумма изменилась.');
      const attempt = await tx.marketCommercialPayment.create({
        data: { ...snapshot, orderId, shopId: input.shopId, test: input.test, checkoutExpiresAt: order.expiresAt, createdAt: now },
      });
      return { attempt, action: commercialAttemptAction(attempt, now) };
    });
  }

  /** A notification, browser redirect, or caller-supplied status is never payment evidence. */
  async reconcile(attemptId: string, providerPaymentId: string, provider: MarketYooKassa) {
    const attempt = await this.db.marketCommercialPayment.findUnique({ where: { id: marketKey(attemptId) } });
    if (!attempt) throw new NotFoundException('Попытка оплаты не найдена.');
    requireCommercialRuntime(attempt.test);
    if (attempt.providerPaymentId !== null && attempt.providerPaymentId !== providerPaymentId) {
      throw new ConflictException('У попытки уже есть другой платёж.');
    }
    const observed = await provider.read(providerPaymentId, {
      orderId: attempt.orderId, attemptId: attempt.id, amountMinor: attempt.totalMinor, test: attempt.test,
    }, attempt.shopId);
    return this.db.$transaction(async tx => {
      // SET PAID and RELEASE in MarketReservationService serialize on this same row.
      const order = await lockOrder(tx, attempt.orderId);
      const current = await tx.marketCommercialPayment.findUniqueOrThrow({ where: { id: attempt.id } });
      if (current.providerPaymentId && current.providerPaymentId !== providerPaymentId) {
        throw new ConflictException('У попытки уже есть другой платёж.');
      }
      if (current.state === 'SUCCEEDED' || current.state === 'LATE_SUCCESS' || current.state === 'CANCELED') {
        // A fetch can complete out of order. Never downgrade or reapply a terminal state.
        if (observed === 'succeeded' && current.state === 'CANCELED') {
          throw new ConflictException('Статус платежа изменился после отмены. Нужна ручная сверка.');
        }
        return current;
      }
      if (observed === 'pending' && current.state === 'PENDING') return current;
      const now = await transactionClock(tx);
      const cutoff = current.checkoutExpiresAt < order.expiresAt ? current.checkoutExpiresAt : order.expiresAt;
      const state = commercialSettlement(order.state, cutoff, now, observed);
      if (state === 'SUCCEEDED') {
        // No inventory counters are changed here: handoff owns inventory movements.
        await tx.marketOrder.update({ where: { id: order.id }, data: { state: 'PAID' }, select: { id: true } });
      }
      return tx.marketCommercialPayment.update({
        where: { id: current.id }, data: { state, providerPaymentId, verifiedAt: now },
      });
    });
  }
}
