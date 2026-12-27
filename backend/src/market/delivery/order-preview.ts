import { createHash, randomUUID } from 'node:crypto';
import {
  clean,
  DeliveryError,
  integer,
  snapshot,
  validateStoredQuote,
  type DeliveryQuote,
  type DeliveryReader,
  type Destination,
  type Parcel,
} from './delivery-contract';

// Deliberately minimal projections of real MarketOrder/MarketOrderLine + MarketInventory/MarketSku.
export type HeldOrder = Readonly<{
  id: string;
  userId: string | null;
  state: string;
  receivingMethod: string | null;
  warehouseId: string;
  warehouse: { isActive: boolean };
  currency: string;
  totalMinor: number;
  expiresAt: Date;
  lines: readonly {
    inventoryId: string;
    quantity: number;
    issuedQuantity: number;
    priceMinor: number;
    subtotalMinor: number;
    inventory: {
      skuId: string;
      warehouseId: string;
      sku: {
        isActive: boolean;
        currency: string;
        product: { isActive: boolean };
      };
    };
  }[];
}>;
export type OrderPort = {
  requireOpen(): Promise<void>;
  owned(userId: string, orderId: string): Promise<HeldOrder | null>;
};
export type PreviewSettings = Readonly<{
  orderIds: readonly string[];
  originCities: Readonly<Record<string, number>>;
  packagesBySku: Readonly<Record<string, Parcel & { mode: 'SEALED_UNIT' }>>;
  tariffs: Readonly<{ PICKUP_POINT: number; COURIER: number }>;
  destinationCity: number;
  syntheticStreet: string;
}>;
export type Selection = Readonly<
  { kind: 'PICKUP_POINT'; pointCode: string } | { kind: 'COURIER' }
>;
const scope = Object.freeze({
  carrier: 'CDEK',
  environment: 'sandbox',
} as const);
export class PreviewError extends Error {
  constructor(
    readonly reason:
      | 'HIDDEN'
      | 'PAUSED'
      | 'ORDER_CHANGED'
      | 'MISSING_PACKING'
      | 'EXPIRED'
      | 'BUSY',
  ) {
    super(reason);
  }
}
function identifier(v: unknown): v is string {
  return typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
}
function own<V>(map: Readonly<Record<string, V>>, key: string): V | undefined {
  return map && Object.hasOwn(map, key) ? map[key] : undefined;
}
export function frozenParcel(
  p: (Parcel & { mode: 'SEALED_UNIT' }) | undefined,
): Parcel {
  if (
    !p ||
    p.mode !== 'SEALED_UNIT' ||
    !integer(p.grams, 1, 2_000_000) ||
    ![p.lengthCm, p.widthCm, p.heightCm].every((x) => integer(x, 1, 3000))
  )
    throw new PreviewError('MISSING_PACKING');
  return Object.freeze({
    grams: p.grams,
    lengthCm: p.lengthCm,
    widthCm: p.widthCm,
    heightCm: p.heightCm,
  });
}
function orderSource(
  order: HeldOrder,
  actor: string,
  orderId: string,
  cfg: PreviewSettings,
  now: number,
) {
  if (order.userId !== actor || order.id !== orderId)
    throw new PreviewError('HIDDEN');
  const until = order.expiresAt.getTime();
  if (
    order.state !== 'HELD' ||
    order.receivingMethod !== 'COURIER' ||
    !order.warehouse.isActive ||
    order.currency !== 'RUB' ||
    !integer(order.totalMinor, 1, 100_000_000) ||
    !Number.isFinite(until) ||
    until <= now ||
    !order.lines.length ||
    order.lines.length > 30
  )
    throw new PreviewError('ORDER_CHANGED');
  const origin = own(cfg.originCities, order.warehouseId);
  if (!integer(origin, 1, 2147483647))
    throw new PreviewError('MISSING_PACKING');
  const summaries: Array<readonly [string, string, number, number]> = [];
  const parcels: Parcel[] = [];
  let total = 0;
  const skuIds = new Set<string>();
  // Stable order across PostgreSQL plans; one measured carton per unit. Packing must be measured, never inferred from price/size.
  for (const l of [...order.lines].sort((a, b) =>
    a.inventoryId < b.inventoryId ? -1 : 1,
  )) {
    const { skuId, warehouseId, sku } = l.inventory;
    if (
      !identifier(l.inventoryId) ||
      !identifier(skuId) ||
      warehouseId !== order.warehouseId ||
      skuIds.has(skuId) ||
      !sku.isActive ||
      !sku.product.isActive ||
      sku.currency !== 'RUB' ||
      !integer(l.quantity, 1, 25) ||
      l.issuedQuantity !== 0 ||
      !integer(l.priceMinor, 1, 10_000_000) ||
      l.subtotalMinor !== l.quantity * l.priceMinor
    )
      throw new PreviewError('ORDER_CHANGED');
    const p = frozenParcel(own(cfg.packagesBySku, skuId));
    skuIds.add(skuId);
    total += l.subtotalMinor;
    if (parcels.length + l.quantity > 100)
      throw new PreviewError('MISSING_PACKING');
    summaries.push([l.inventoryId, skuId, l.quantity, l.priceMinor]);
    for (let i = 0; i < l.quantity; i++) parcels.push(p);
  }
  if (order.totalMinor !== total) throw new PreviewError('ORDER_CHANGED');
  const checkoutRevision = createHash('sha256')
    .update(
      JSON.stringify([
        'USD-market-sandbox-v1',
        order.id,
        actor,
        order.warehouseId,
        until,
        order.totalMinor,
        summaries,
      ]),
    )
    .digest('hex');
  return { checkoutRevision, origin, total, parcels, until };
}
export function buildDeliveryRequest(
  order: HeldOrder,
  actor: string,
  orderId: string,
  cfg: PreviewSettings,
  choice: Selection,
  now: number,
) {
  const { checkoutRevision, origin, total, parcels, until } = orderSource(
    order,
    actor,
    orderId,
    cfg,
    now,
  );
  let destination: Destination;
  if (choice.kind === 'PICKUP_POINT' && clean(choice.pointCode, 50))
    destination = {
      kind: 'PICKUP_POINT',
      city: cfg.destinationCity,
      pointCode: choice.pointCode,
    };
  else if (choice.kind === 'COURIER' && clean(cfg.syntheticStreet, 250))
    destination = {
      kind: 'COURIER',
      city: cfg.destinationCity,
      address: cfg.syntheticStreet,
    };
  else throw new DeliveryError('INPUT');
  const request = snapshot({
    checkoutRevision,
    originCity: origin,
    tariffCode: cfg.tariffs[choice.kind],
    destination,
    parcels,
  });
  return { request, goodsMinor: total, until };
}
export type QuoteCard = Readonly<{
  quoteId: string;
  environment: 'sandbox';
  goodsMinor: number;
  deliveryMinor: number;
  totalMinor: number;
  currency: 'RUB';
  workingDays: DeliveryQuote['workingDays'];
  point?: DeliveryQuote['point'];
  expiresAt: string;
}>;
/** Non-financial preview only. Process restart -> obtain a new quote; never use this cache for payment or shipment. */
export class OrderDeliveryPreview {
  private readonly cache = new Map<
    string,
    {
      actor: string;
      orderId: string;
      selection: Selection;
      quote: DeliveryQuote;
      card: QuoteCard;
      until: number;
    }
  >();
  // A bounded gate per order prevents rapid parallel carrier lookups and stale concurrent UI quotes.
  private readonly inFlight = new Set<string>();
  constructor(
    private readonly orders: OrderPort,
    private readonly settings: () => PreviewSettings | null,
    private readonly carrier: DeliveryReader,
    private readonly clock: () => number = Date.now,
  ) {}
  private async context(actor: string, id: string) {
    const cfg = this.settings();
    if (
      !cfg ||
      !identifier(actor) ||
      !identifier(id) ||
      !Array.isArray(cfg.orderIds) ||
      !cfg.orderIds.includes(id)
    )
      throw new PreviewError('HIDDEN');
    await this.orders.requireOpen();
    const order = await this.orders.owned(actor, id);
    if (!order || order.id !== id || order.userId !== actor)
      throw new PreviewError('HIDDEN');
    return { order, cfg };
  }
  private async current(actor: string, id: string, choice: Selection) {
    const { order, cfg } = await this.context(actor, id);
    return buildDeliveryRequest(order, actor, id, cfg, choice, this.clock());
  }
  // Read only: keep payment, shipment booking and contacts out of the capability probe.
  private async eligible(actor: string, id: string) {
    const { cfg, order } = await this.context(actor, id);
    await this.orders.requireOpen();
    const source = orderSource(order, actor, id, cfg, this.clock());
    return { source, city: cfg.destinationCity };
  }
  async availability(actor: string, id: string) {
    const { source } = await this.eligible(actor, id);
    return {
      environment: 'sandbox' as const,
      modes: ['PICKUP_POINT', 'COURIER'] as const,
      expiresAt: new Date(source.until).toISOString(),
    };
  }
  async points(actor: string, id: string, page = 0) {
    const before = await this.eligible(actor, id);
    const points = await this.carrier.pickupPoints(before.city, page);
    // A hold can expire, be cancelled, switch warehouse or be edited during the carrier request.
    // Never present a late list as belonging to the buyer's current checkout.
    const after = await this.eligible(actor, id);
    if (
      after.source.checkoutRevision !== before.source.checkoutRevision ||
      after.source.origin !== before.source.origin ||
      after.city !== before.city
    ) {
      throw new PreviewError('ORDER_CHANGED');
    }
    return points;
  }
  async create(
    actor: string,
    id: string,
    choice: Selection,
  ): Promise<QuoteCard> {
    const { request } = await this.current(actor, id, choice);
    if (this.inFlight.has(id) || this.inFlight.size >= 32)
      throw new PreviewError('BUSY');
    this.inFlight.add(id);
    try {
      await this.orders.requireOpen();
      const quote = await this.carrier.quote(request);
      const current = await this.current(actor, id, choice);
      await this.orders.requireOpen();
      const now = this.clock();
      validateStoredQuote(quote, current.request, scope, now);
      if (
        !integer(quote.workingDays?.min, 0, 365) ||
        !integer(quote.workingDays.max, quote.workingDays.min, 365) ||
        (choice.kind === 'PICKUP_POINT' &&
          (quote.point?.code !== choice.pointCode ||
            quote.point?.city !== current.request.destination.city)) ||
        (choice.kind === 'COURIER' && quote.point != null)
      )
        throw new DeliveryError('INVALID_RESPONSE');
      const until = Math.min(quote.expiresAt, current.until);
      if (until <= now) throw new PreviewError('EXPIRED');
      if (!Number.isSafeInteger(current.goodsMinor + quote.totalKopecks))
        throw new DeliveryError('INVALID_RESPONSE');
      const token = randomUUID();
      const card: QuoteCard = Object.freeze({
        quoteId: token,
        environment: 'sandbox',
        goodsMinor: current.goodsMinor,
        deliveryMinor: quote.totalKopecks,
        totalMinor: current.goodsMinor + quote.totalKopecks,
        currency: 'RUB',
        workingDays: quote.workingDays,
        ...(quote.point ? { point: quote.point } : {}),
        expiresAt: new Date(until).toISOString(),
      });
      for (const [key, entry] of this.cache)
        if (entry.until <= now || entry.orderId === id) this.cache.delete(key);
      if (this.cache.size >= 256) throw new PreviewError('BUSY');
      this.cache.set(token, {
        actor,
        orderId: id,
        selection: Object.freeze({ ...choice }),
        quote,
        card,
        until,
      });
      return card;
    } finally {
      this.inFlight.delete(id);
    }
  }
  async whileAccepting<T>(
    actor: string,
    id: string,
    token: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    const entry = this.cache.get(token);
    if (!entry || entry.actor !== actor || entry.orderId !== id)
      throw new PreviewError('HIDDEN');
    if (this.clock() >= entry.until) throw new PreviewError('EXPIRED');

    if (this.inFlight.has(id) || this.inFlight.size >= 32)
      throw new PreviewError('BUSY');
    this.inFlight.add(id);
    try {
      return await operation();
    } finally {
      this.inFlight.delete(id);
    }
  }
  /** Called after the order and packing rows are locked by the acceptance transaction. No provider I/O. */
  forAcceptance(
    actor: string,
    id: string,
    token: string,
    order: HeldOrder,
    now: number,
  ) {
    const entry = this.cache.get(token);
    const cfg = this.settings();
    if (
      !entry ||
      entry.actor !== actor ||
      entry.orderId !== id ||
      !cfg?.orderIds.includes(id)
    )
      throw new PreviewError('HIDDEN');
    if (now >= entry.until) throw new PreviewError('EXPIRED');
    const current = buildDeliveryRequest(
      order,
      actor,
      id,
      cfg,
      entry.selection,
      now,
    );
    validateStoredQuote(entry.quote, current.request, scope, now);
    const until = Math.min(entry.until, current.until);
    if (until <= now) throw new PreviewError('EXPIRED');
    return { quote: entry.quote, card: entry.card, until };
  }
  async review(actor: string, id: string, token: string): Promise<QuoteCard> {
    const entry = this.cache.get(token);
    if (!entry || entry.actor !== actor || entry.orderId !== id)
      throw new PreviewError('HIDDEN');
    if (this.clock() >= entry.until) {
      this.cache.delete(token);
      throw new PreviewError('EXPIRED');
    }
    const current = await this.current(actor, id, entry.selection);
    await this.orders.requireOpen();
    const now = this.clock();
    if (this.cache.get(token) !== entry) throw new PreviewError('HIDDEN');
    if (now >= entry.until || now >= current.until) {
      this.cache.delete(token);
      throw new PreviewError('EXPIRED');
    }
    validateStoredQuote(entry.quote, current.request, scope, now);
    return entry.card;
  }
}
