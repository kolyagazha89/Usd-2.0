import { fiscalRegistration, type prepaymentReceipt } from './market-fiscal-policy';
import { rubAmount } from './market-money';
export { rubAmount } from './market-money';

const api = 'https://api.yookassa.ru/v3';
const identifier = /^[a-zA-Z0-9_-]{1,64}$/;

type ExpectedPayment = Readonly<{
  orderId: string;
  // Generated and persisted before calling the provider, never accepted from a buyer.
  attemptId: string;
  amountMinor: number;
  test: boolean;
}>;
type ProviderStatus = 'pending' | 'succeeded' | 'canceled';

export class MarketYooKassaError extends Error {
  constructor(public readonly kind: 'unavailable' | 'rejected' | 'mismatch') {
    super(kind === 'unavailable' ? 'Платёжная система временно недоступна'
      : kind === 'rejected' ? 'Платёжная система не приняла запрос'
        : 'Платёж не прошёл сверку');
    this.name = 'MarketYooKassaError';
  }
}

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

export function verifyMarketPayment(
  value: unknown, paymentId: string, shopId: string, expected: ExpectedPayment,
): ProviderStatus {
  const payment = object(value), amount = object(payment.amount), metadata = object(payment.metadata);
  const status = payment.status;
  if (!identifier.test(paymentId) || payment.id !== paymentId || object(payment.recipient).account_id !== shopId
      || amount.value !== rubAmount(expected.amountMinor) || amount.currency !== 'RUB'
      || metadata.market_order_id !== expected.orderId || metadata.market_attempt_id !== expected.attemptId
      || payment.test !== expected.test
      || (status !== 'pending' && status !== 'succeeded' && status !== 'canceled')
      || payment.paid !== (status === 'succeeded')) {
    throw new MarketYooKassaError('mismatch');
  }
  return status;
}

function httpsUrl(value: unknown): URL {
  if (typeof value !== 'string' || value.length > 4096) throw new MarketYooKassaError('mismatch');
  let url: URL;
  try { url = new URL(value); } catch { throw new MarketYooKassaError('mismatch'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new MarketYooKassaError('mismatch');
  return url;
}

/**
 * Provider transport only: never settles orders, creates receipts, or handles
 * public callbacks. The payment orchestrator must persist the idempotency key and
 * the immutable checkout first, and commit settlement in a separate transaction.
 */
export class MarketYooKassa {
  private readonly site: URL;
  private readonly authorization: string;

  constructor(private readonly shopId: string, secret: string, siteOrigin: string,
    private readonly transport: typeof fetch = fetch) {
    this.site = httpsUrl(siteOrigin);
    if (!/^\d{1,32}$/.test(shopId) || !secret || this.site.pathname !== '/'
        || this.site.search || this.site.hash) throw new MarketYooKassaError('mismatch');
    this.authorization = 'Basic ' + Buffer.from(`${shopId}:${secret}`).toString('base64');
  }

  private async request(path: string, method: 'GET' | 'POST', payload?: object, key?: string): Promise<unknown> {
    let response: Response;
    try {
      response = await this.transport(api + path, {
        method, redirect: 'error', signal: AbortSignal.timeout(8_000),
        headers: {
          Authorization: this.authorization, Accept: 'application/json',
          ...(key ? { 'Idempotence-Key': key, 'Content-Type': 'application/json' } : {}),
        },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      });
    } catch { throw new MarketYooKassaError('unavailable'); }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new MarketYooKassaError(response.status >= 500 || response.status === 429 ? 'unavailable' : 'rejected');
    }
    try { return await response.json(); } catch { throw new MarketYooKassaError('unavailable'); }
  }

  private confirmationUrl(payment: Record<string, unknown>, required: boolean) {
    if (payment.confirmation == null && !required) return null;
    const confirmation = object(payment.confirmation);
    const url = httpsUrl(confirmation.confirmation_url);
    if (confirmation.type !== 'redirect' || !['yookassa.ru', 'yoomoney.ru'].some(
      domain => url.hostname === domain || url.hostname.endsWith('.' + domain),
    )) throw new MarketYooKassaError('mismatch');
    return url.href;
  }

  async create(expected: ExpectedPayment, expectedShopId: string = this.shopId, receipt?: ReturnType<typeof prepaymentReceipt>) {
    if (this.shopId !== expectedShopId || !identifier.test(expected.orderId) || !identifier.test(expected.attemptId)) throw new MarketYooKassaError('mismatch');
    const payment = object(await this.request('/payments', 'POST', {
      amount: { value: rubAmount(expected.amountMinor), currency: 'RUB' },
      capture: true,
      confirmation: { type: 'redirect', return_url: new URL(`/market/orders/${expected.orderId}`, this.site).href },
      metadata: { market_order_id: expected.orderId, market_attempt_id: expected.attemptId },
      ...(receipt ? { receipt } : {}),
    }, expected.attemptId));
    if (typeof payment.id !== 'string') throw new MarketYooKassaError('mismatch');
    const status = verifyMarketPayment(payment, payment.id, this.shopId, expected);
    return { id: payment.id, status, confirmationUrl: status === 'pending' ? this.confirmationUrl(payment, true) : null,
      receiptRegistration: fiscalRegistration(payment.receipt_registration) };
  }

  private async get(id: string, expected: ExpectedPayment, expectedShopId: string) {
    if (this.shopId !== expectedShopId || !identifier.test(id)) throw new MarketYooKassaError('mismatch');
    const payment = object(await this.request('/payments/' + id, 'GET'));
    const status = verifyMarketPayment(payment, id, this.shopId, expected);
    return { payment, status };
  }

  async checkoutStatus(id: string, expected: ExpectedPayment, expectedShopId: string) {
    const { payment, status } = await this.get(id, expected, expectedShopId);
    return { id, status, confirmationUrl: status === 'pending' ? this.confirmationUrl(payment, false) : null,
      receiptRegistration: fiscalRegistration(payment.receipt_registration) };
  }

  async observation(id: string, expected: ExpectedPayment, expectedShopId: string) {
    const { payment, status } = await this.get(id, expected, expectedShopId);
    return { status, receiptRegistration: fiscalRegistration(payment.receipt_registration) };
  }

  async handoffReceipt(input: {
    key: string; shopId: string; paymentId: string; receiptId: string | null;
    payload: Readonly<Record<string, unknown>>;
  }) {
    if (this.shopId !== input.shopId || !identifier.test(input.key) || !identifier.test(input.paymentId)
        || (input.receiptId !== null && !identifier.test(input.receiptId))
        || input.payload.payment_id !== input.paymentId || input.payload.type !== 'payment') {
      throw new MarketYooKassaError('mismatch');
    }
    const result = object(input.receiptId === null
      ? await this.request('/receipts', 'POST', input.payload, input.key)
      : await this.request('/receipts/' + input.receiptId, 'GET'));
    const status = fiscalRegistration(result.status);
    if (result.type !== 'payment' || result.payment_id !== input.paymentId
        || typeof result.id !== 'string' || !identifier.test(result.id)
        || (input.receiptId !== null && result.id !== input.receiptId) || status === 'UNKNOWN') {
      throw new MarketYooKassaError('mismatch');
    }
    return { status, receiptId: result.id };
  }

  async read(id: string, expected: ExpectedPayment, expectedShopId: string = this.shopId) {
    return (await this.observation(id, expected, expectedShopId)).status;
  }
}
