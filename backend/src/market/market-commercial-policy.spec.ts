import { commercialAttemptAction, commercialSettlement, commercialSnapshot } from './market-commercial-policy';

const now = new Date('2026-12-15T05:30:00Z');
const end = new Date(now.getTime() + 15 * 60_000);

describe('USD Market commercial payment rules', () => {
  it('only takes immutable RUB checkout amounts and coherent fulfillment choices', () => {
    const plan = { method: 'EVENT' as const, eventId: 'event-1', warehouseId: 'main', locationLabel: 'Тюмень', feeMinor: 0 };
    const order = { warehouseId: 'main', totalMinor: 175000, currency: 'RUB' };
    expect(commercialSnapshot(order, plan)).toEqual({ ...plan, goodsMinor: 175000, totalMinor: 175000, currency: 'RUB' });
    for (const change of [{ warehouseId: 'other' }, { feeMinor: 1 }, { eventId: null }, { locationLabel: '' }, { method: 'COURIER' }])
      expect(() => commercialSnapshot(order, { ...plan, ...change } as typeof plan)).toThrow();
    expect(() => commercialSnapshot({ ...order, currency: 'USD' }, plan)).toThrow();
  });

  it('stops creating retries at the reserve deadline or within a safety margin of the provider window', () => {
    expect(commercialAttemptAction({ state: 'OPEN', createdAt: now, checkoutExpiresAt: end, providerPaymentId: null }, now)).toBe('CREATE');
    expect(commercialAttemptAction({ state: 'OPEN', createdAt: now, checkoutExpiresAt: end, providerPaymentId: null }, end)).toBe('REVIEW');
    const later = new Date(now.getTime() + 23 * 3600_000);
    expect(commercialAttemptAction({ state: 'OPEN', createdAt: now, checkoutExpiresAt: new Date(later.getTime() + 1000), providerPaymentId: null }, later)).toBe('REVIEW');
    expect(commercialAttemptAction({ state: 'PENDING', createdAt: now, checkoutExpiresAt: end, providerPaymentId: 'abc' }, end)).toBe('READ');
  });

  it('never sends a second request after settlement or cancellation', () => {
    for (const state of ['SUCCEEDED', 'LATE_SUCCESS', 'CANCELED'] as const) {
      expect(commercialAttemptAction({ state, createdAt: now, checkoutExpiresAt: end, providerPaymentId: 'abc' }, now)).toBe('DONE');
    }
  });

  it('settles only against a live reserve; late or canceled orders require reconciliation', () => {
    expect(commercialSettlement('HELD', end, now, 'succeeded')).toBe('SUCCEEDED');
    expect(commercialSettlement('HELD', end, end, 'succeeded')).toBe('LATE_SUCCESS');
    for (const state of ['CANCELLED', 'EXPIRED', 'TEST_PAID', 'PAID'])
      expect(commercialSettlement(state, end, now, 'succeeded')).toBe('LATE_SUCCESS');
    expect(commercialSettlement('HELD', end, now, 'pending')).toBe('PENDING');
    expect(commercialSettlement('HELD', end, now, 'canceled')).toBe('CANCELED');
  });
});
