import { jest } from "@jest/globals";
import { MarketYooKassa, rubAmount, verifyMarketPayment } from './market-yookassa';

const expected = { orderId: 'order-1', attemptId: 'attempt-1', amountMinor: 12345, test: true };
const payment = {
  id: 'payment-1', status: 'succeeded', paid: true, test: true,
  amount: { value: '123.45', currency: 'RUB' }, recipient: { account_id: '42' },
  metadata: { market_order_id: 'order-1', market_attempt_id: 'attempt-1' },
};

describe('ЮKassa for USD Market', () => {
  it('formats integer kopecks exactly and rejects fractional or zero amounts', () => {
    expect([1, 100, 10001].map(rubAmount)).toEqual(['0.01', '1.00', '100.01']);
    for (const amount of [0, -1, 1.1, NaN, Number.MAX_SAFE_INTEGER + 1]) expect(() => rubAmount(amount)).toThrow();
  });

  it('accepts success only for the exact provider payment, account and order attempt', () => {
    expect(verifyMarketPayment(payment, 'payment-1', '42', expected)).toBe('succeeded');
    for (const patch of [
      { id: 'other' }, { paid: false }, { test: false }, { test: undefined }, { recipient: { account_id: '99' } },
      { amount: { value: '123.44', currency: 'RUB' } }, { amount: { value: '123.45', currency: 'USD' } },
      { metadata: { market_order_id: 'order-1', market_attempt_id: 'attempt-2' } }, { status: 'unknown' },
    ]) expect(() => verifyMarketPayment({ ...payment, ...patch }, 'payment-1', '42', expected)).toThrow();
  });

  it('never counts a pending or canceled payment as success', () => {
    for (const status of ['pending', 'canceled'] as const) {
      expect(verifyMarketPayment({ ...payment, status, paid: false }, 'payment-1', '42', expected)).toBe(status);
    }
  });

  it('re-reads each reported payment from the fixed authenticated provider URL', async () => {
    const transport = jest.fn<typeof fetch>().mockResolvedValue(Response.json(payment));
    const api = new MarketYooKassa('42', 'synthetic-only', 'https://app.usd-russia.ru', transport);
    await expect(api.read('payment-1', expected)).resolves.toBe('succeeded');
    await expect(api.read('../refunds', expected)).rejects.toThrow();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledWith('https://api.yookassa.ru/v3/payments/payment-1',
      expect.objectContaining({ method: 'GET', redirect: 'error' }));
  });

  it('uses the same persisted attempt key on retry and never follows a redirect with credentials', async () => {
    const url = 'https://yoomoney.ru/api-pages/v2/payment-confirm/epl?order=1';
    const transport = jest.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({}, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ ...payment, status: 'pending', paid: false, confirmation: { type: 'redirect', confirmation_url: url } }));
    const api = new MarketYooKassa('42', 'synthetic-only', 'https://app.usd-russia.ru', transport);
    await expect(api.create(expected)).rejects.toThrow(/недоступна/);
    await expect(api.create(expected)).resolves.toEqual({ id: 'payment-1', status: 'pending', confirmationUrl: url, receiptRegistration: 'UNKNOWN' });
    const [request, retry] = transport.mock.calls.map(([, options]) => options!);
    expect(request.body).toBe(retry.body);
    expect(new Headers(request.headers).get('Idempotence-Key')).toBe('attempt-1');
    expect(request.redirect).toBe('error');
    expect(JSON.parse(String(request.body))).toEqual({
      amount: { value: '123.45', currency: 'RUB' }, capture: true,
      confirmation: { type: 'redirect', return_url: 'https://app.usd-russia.ru/market/orders/order-1' },
      metadata: { market_order_id: 'order-1', market_attempt_id: 'attempt-1' },
    });
  });

  it('does not send credentials or create payment requests for a different frozen shop', async () => {
    const transport = jest.fn<typeof fetch>();
    const api = new MarketYooKassa('42', 'synthetic-only', 'https://app.usd-russia.ru', transport);
    await expect(api.create(expected, '99')).rejects.toThrow();
    await expect(api.checkoutStatus('payment-1', expected, '99')).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });

  it('does not invent a redirect URL for an existing pending payment', async () => {
    const transport = jest.fn<typeof fetch>().mockResolvedValue(Response.json({
      ...payment, status: 'pending', paid: false,
    }));
    const api = new MarketYooKassa('42', 'synthetic-only', 'https://app.usd-russia.ru', transport);
    await expect(api.checkoutStatus('payment-1', expected, '42')).resolves.toEqual({
      id: 'payment-1', status: 'pending', confirmationUrl: null, receiptRegistration: 'UNKNOWN',
    });
  });

  it('refuses a confirmation URL outside the provider or an invalid configured site origin', async () => {
    const transport = jest.fn<typeof fetch>().mockResolvedValue(Response.json({
      ...payment, status: 'pending', paid: false,
      confirmation: { type: 'redirect', confirmation_url: 'https://yoomoney.ru.example.com/pay' },
    }));
    const api = new MarketYooKassa('42', 'synthetic-only', 'https://app.usd-russia.ru', transport);
    await expect(api.create(expected)).rejects.toThrow();
    expect(() => new MarketYooKassa('42', 'synthetic-only', 'http://app.usd-russia.ru', transport)).toThrow();
  });
});

test('receipt transport refuses a provider response attached to a different payment', async () => {
  const transport = jest.fn<typeof fetch>().mockResolvedValue(Response.json({
    id: 'existing-receipt', payment_id: 'other-payment', type: 'payment', status: 'succeeded',
  }));
  const gateway = new MarketYooKassa('42', 'synthetic-only', 'https://app.usd-russia.ru', transport);
  await expect(gateway.handoffReceipt({ key:'outbox-record', shopId:'42', paymentId:'payment-1',
    receiptId:'existing-receipt', payload:{payment_id:'payment-1',type:'payment'} })).rejects.toThrow();
  expect(transport).toHaveBeenCalledWith('https://api.yookassa.ru/v3/receipts/existing-receipt',
    expect.objectContaining({method:'GET'}));
});
