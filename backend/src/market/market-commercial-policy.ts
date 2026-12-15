import { ConflictException } from '@nestjs/common';

export type CommercialPlan = {
  method: 'PICKUP' | 'EVENT';
  warehouseId: string;
  eventId: string | null;
  locationLabel: string;
  feeMinor: number;
};
export type CommercialState = 'OPEN' | 'PENDING' | 'SUCCEEDED' | 'CANCELED' | 'LATE_SUCCESS';
export type ObservedProviderState = 'pending' | 'succeeded' | 'canceled';

export function commercialSnapshot(
  order: { warehouseId: string; totalMinor: number; currency: string }, plan: CommercialPlan,
) {
  const validId = (id: string | null) => typeof id === 'string' && /^[a-z0-9_-]{1,128}$/i.test(id);
  if (!validId(order.warehouseId) || order.warehouseId !== plan.warehouseId
      || order.currency !== 'RUB' || !Number.isInteger(order.totalMinor)
      || order.totalMinor < 1 || order.totalMinor > 100_000_000
      || plan.feeMinor !== 0 || !plan.locationLabel.trim() || plan.locationLabel.length > 160
      || !(plan.method === 'PICKUP' && plan.eventId === null || plan.method === 'EVENT' && validId(plan.eventId))) {
    throw new ConflictException('Условия заказа изменились. Подтвердите получение и сумму заново.');
  }
  return {
    method: plan.method, warehouseId: plan.warehouseId, eventId: plan.eventId, locationLabel: plan.locationLabel,
    feeMinor: plan.feeMinor, goodsMinor: order.totalMinor, totalMinor: order.totalMinor, currency: 'RUB',
  };
}

export function commercialAttemptAction(
  attempt: { state: CommercialState; createdAt: Date; checkoutExpiresAt: Date; providerPaymentId: string | null },
  now: Date,
) {
  if (attempt.state !== 'OPEN' && attempt.state !== 'PENDING') return 'DONE';
  if (attempt.providerPaymentId) return 'READ';
  // This is an upper bound on retries, not a guarantee of acceptance by the provider.
  if (now >= attempt.checkoutExpiresAt || now.getTime() - attempt.createdAt.getTime() >= 23 * 3600_000) return 'REVIEW';
  return 'CREATE';
}

export function commercialSettlement(
  orderState: string, expiry: Date, now: Date, provider: ObservedProviderState,
): Exclude<CommercialState, 'OPEN'> {
  if (provider === 'pending') return 'PENDING';
  if (provider === 'canceled') return 'CANCELED';
  return orderState === 'HELD' && now < expiry ? 'SUCCEEDED' : 'LATE_SUCCESS';
}
