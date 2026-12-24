import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  featureEnabled,
  featureControlsFromNavigation,
} from '../../site-settings/feature-controls';
import {
  getMarketStorefront,
  lockMarketStorefront,
} from '../market-storefront-policy';
import {
  DeliveryError,
  integer,
  snapshot,
  validateStoredQuote,
  type DeliveryQuote,
  type Point,
} from './delivery-contract';
import {
  buildDeliveryRequest,
  OrderDeliveryPreview,
  PreviewError,
  type Selection,
} from './order-preview';
import { previewConfig } from './preview-settings';
import { readOwnedHeldOrder } from './owned-held-order';

type Db = Prisma.TransactionClient;
type Env = Record<string, string | undefined>;
export const CDEK_DESTINATION = 'CDEK';
const scope = { carrier: 'CDEK', environment: 'sandbox' } as const;
const safeId = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
type Plan = {
  id: string;
  version: number;
  method: string;
  warehouseId: string;
  eventId: string | null;
  destination: string | null;
  locationLabel: string;
  goodsMinor: number;
  feeMinor: number;
  totalMinor: number;
  currency: string;
};
const selectPlan = {
  id: true,
  version: true,
  method: true,
  warehouseId: true,
  eventId: true,
  destination: true,
  locationLabel: true,
  goodsMinor: true,
  feeMinor: true,
  totalMinor: true,
  currency: true,
} as const;
const labelFor = (d: DeliveryQuote['binding']['destination']) =>
  d.kind === 'PICKUP_POINT' ? 'СДЭК · ПВЗ ' + d.pointCode : 'СДЭК · Курьер';
const toJson = (value: unknown) => value as Prisma.InputJsonValue;

async function configIn(tx: Db, orderId: string, env: Env, write: boolean) {
  const cfg = previewConfig(env);
  if (!cfg?.orderIds.includes(orderId)) throw new PreviewError('HIDDEN');
  const storefront = write
    ? await lockMarketStorefront(tx)
    : await getMarketStorefront(tx);
  const settings = await tx.siteSettings.findUnique({
    where: { id: 'default' },
    select: { navigation: true },
  });
  if (
    !settings ||
    !featureEnabled(
      'marketPilot',
      featureControlsFromNavigation(settings.navigation),
      env,
    )
  )
    throw new PreviewError('HIDDEN');
  if (storefront.storefrontPaused) throw new PreviewError('PAUSED');
  return cfg;
}

/** Order lock precedes every mutable checkout operation; shared row locks freeze warehouse, SKU, product and quantities. */
async function lockSources(tx: Db, ownerId: string, orderId: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "MarketOrder" WHERE id=${orderId} AND "userId"=${ownerId} FOR UPDATE`;
  if (!rows.length) throw new PreviewError('HIDDEN');
  await tx.$queryRaw`SELECT w.id FROM "MarketWarehouse" w JOIN "MarketOrder" o ON o."warehouseId"=w.id WHERE o.id=${orderId} FOR SHARE OF w`;
  await tx.$queryRaw`SELECT l.id FROM "MarketOrderLine" l JOIN "MarketInventory" i ON l."inventoryId"=i.id JOIN "MarketSku" s ON i."skuId"=s.id JOIN "MarketProduct" p ON s."productId"=p.id WHERE l."orderId"=${orderId} ORDER BY p.id,s.id,i.id,l.id FOR SHARE OF p,s,i,l`;
}

async function databaseTime(tx: Db) {
  const [clock] = await tx.$queryRaw<
    { ms: bigint }[]
  >`SELECT floor(extract(epoch from clock_timestamp())*1000)::bigint AS ms`;
  const now = Number(clock?.ms);
  if (!integer(now, 1, Number.MAX_SAFE_INTEGER))
    throw new PreviewError('ORDER_CHANGED');
  return now;
}

export type AcceptedDelivery = Readonly<{
  quoteId: string;
  expiresAt: string;
  point?: Point;
  workingDays: { min: number; max: number };
  plan: Plan;
}>;
type AcceptedInput = {
  quoteId: string;
  expectedVersion: number;
  expectedTotalMinor: number;
};

/** Used by choices/read and by provider payment under the CMS+order lock. No provider calls and no trust in browser amounts. */
export async function acceptedCdekForCheckout(
  tx: Db,
  ownerId: string,
  orderId: string,
  plan: Plan,
  env: Env = process.env,
  lock = false,
): Promise<AcceptedDelivery | null> {
  if (
    plan.method !== 'COURIER' ||
    plan.destination !== CDEK_DESTINATION ||
    !safeId(ownerId) ||
    !safeId(orderId)
  )
    return null;
  try {
    const cfg = await configIn(tx, orderId, env, false);
    // Payment MUST already hold the order lock; this additionally fences mutable catalog rows.
    if (lock) await lockSources(tx, ownerId, orderId);
    const currentPlan = await tx.marketSandboxCheckout.findUnique({
      where: { orderId },
      select: selectPlan,
    });
    if (
      !currentPlan ||
      Object.keys(selectPlan).some(
        (k) => currentPlan[k as keyof Plan] !== plan[k as keyof Plan],
      )
    )
      return null;
    const row = await tx.marketAcceptedDeliveryQuote.findUnique({
      where: {
        checkoutId_checkoutVersion: {
          checkoutId: plan.id,
          checkoutVersion: plan.version,
        },
      },
    });
    if (
      !row ||
      row.orderId !== orderId ||
      row.goodsMinor !== plan.goodsMinor ||
      row.feeMinor !== plan.feeMinor ||
      row.totalMinor !== plan.totalMinor ||
      row.currency !== plan.currency ||
      plan.eventId !== null ||
      row.carrier !== 'CDEK' ||
      row.environment !== 'sandbox'
    )
      return null;
    const order = await readOwnedHeldOrder(tx, ownerId, orderId);
    if (!order || order.warehouseId !== plan.warehouseId) return null;
    const now = await databaseTime(tx);
    const binding = snapshot(
      row.binding as unknown as DeliveryQuote['binding'],
    );
    const d = binding.destination;
    const choice: Selection =
      d.kind === 'COURIER'
        ? { kind: 'COURIER' }
        : { kind: 'PICKUP_POINT', pointCode: d.pointCode };
    const point = row.point as unknown as Point | null;
    if (
      plan.locationLabel !== labelFor(d) ||
      row.goodsMinor !== order.totalMinor ||
      (d.kind === 'PICKUP_POINT' &&
        (point?.city !== d.city || point.code !== d.pointCode)) ||
      (d.kind === 'COURIER' && point !== null)
    )
      return null;
    const stored: DeliveryQuote = {
      binding,
      scope,
      ...(point ? { point } : {}),
      totalKopecks: row.feeMinor,
      currency: 'RUB',
      obtainedAt: row.obtainedAt.getTime(),
      expiresAt: row.expiresAt.getTime(),
      workingDays: { min: row.minWorkingDays, max: row.maxWorkingDays },
    };
    const current = buildDeliveryRequest(
      order,
      ownerId,
      orderId,
      cfg,
      choice,
      now,
    );
    validateStoredQuote(stored, current.request, scope, now);
    if (stored.expiresAt > current.until) return null;
    return {
      quoteId: row.quoteId,
      expiresAt: row.expiresAt.toISOString(),
      ...(point ? { point } : {}),
      workingDays: stored.workingDays,
      plan,
    };
  } catch (e) {
    if (e instanceof PreviewError || e instanceof DeliveryError) return null;
    throw e;
  }
}

/** Explicit acceptance of an already generated server-owned preview. Never sends a carrier request, pays or reserves anything. */
export async function acceptCdekPreview(
  db: Pick<PrismaService, '$transaction'>,
  preview: OrderDeliveryPreview,
  ownerId: string,
  orderId: string,
  input: AcceptedInput,
  env: Env = process.env,
): Promise<AcceptedDelivery> {
  if (!safeId(ownerId) || !safeId(orderId) || !safeId(input.quoteId))
    throw new PreviewError('HIDDEN');
  if (
    !integer(input.expectedVersion, 0, 2147483646) ||
    !integer(input.expectedTotalMinor, 1, 100100000)
  )
    throw new DeliveryError('INPUT');
  return preview.whileAccepting(ownerId, orderId, input.quoteId, () =>
    db.$transaction(async (tx) => {
      const cfg = await configIn(tx, orderId, env, true);
      await lockSources(tx, ownerId, orderId);
      const order = await readOwnedHeldOrder(tx, ownerId, orderId);
      if (!order) throw new PreviewError('ORDER_CHANGED');
      const previous = await tx.marketSandboxCheckout.findUnique({
        where: { orderId },
        select: {
          id: true,
          version: true,
          events: { select: { id: true }, take: 1 },
        },
      });
      if (
        (previous?.version ?? 0) !== input.expectedVersion ||
        previous?.events.length
      )
        throw new PreviewError('ORDER_CHANGED');
      // Required dependency: isolated provider attempt migration. Fail closed if only the delivery module was deployed.
      const [capability] = await tx.$queryRaw<
        { present: boolean }[]
      >`SELECT to_regclass('"MarketProviderTestAttempt"') IS NOT NULL AS present`;
      if (!capability?.present) throw new PreviewError('HIDDEN');
      const pending = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM "MarketProviderTestAttempt" WHERE "orderId"=${orderId} LIMIT 1`;
      if (pending.length) throw new PreviewError('ORDER_CHANGED');
      if (
        await tx.marketAcceptedDeliveryQuote.findUnique({
          where: { quoteId: input.quoteId },
          select: { quoteId: true },
        })
      )
        throw new PreviewError('ORDER_CHANGED');
      const now = await databaseTime(tx);
      const { quote, card, until } = preview.forAcceptance(
        ownerId,
        orderId,
        input.quoteId,
        order,
        now,
      );
      const d = quote.binding.destination;
      const selection: Selection =
        d.kind === 'COURIER'
          ? { kind: 'COURIER' }
          : { kind: 'PICKUP_POINT', pointCode: d.pointCode };
      validateStoredQuote(
        quote,
        buildDeliveryRequest(order, ownerId, orderId, cfg, selection, now)
          .request,
        scope,
        now,
      );
      if (
        card.totalMinor !== input.expectedTotalMinor ||
        !integer(card.deliveryMinor, 0, 100000)
      )
        throw new PreviewError('ORDER_CHANGED');
      const quotePlan = {
        method: 'COURIER' as const,
        destination: CDEK_DESTINATION,
        warehouseId: order.warehouseId,
        eventId: null,
        locationLabel: labelFor(quote.binding.destination),
        goodsMinor: card.goodsMinor,
        feeMinor: card.deliveryMinor,
        totalMinor: card.totalMinor,
        currency: 'RUB',
      };
      const plan = await tx.marketSandboxCheckout.upsert({
        where: { orderId },
        create: { ...quotePlan, orderId },
        update: { ...quotePlan, version: { increment: 1 } },
        select: selectPlan,
      });
      const acceptedAt = await databaseTime(tx);
      // Final authoritative clock check, also rolls back the plan if its lease elapsed during the writes.
      preview.forAcceptance(ownerId, orderId, input.quoteId, order, acceptedAt);
      const row = await tx.marketAcceptedDeliveryQuote.create({
        data: {
          quoteId: card.quoteId,
          checkoutId: plan.id,
          checkoutVersion: plan.version,
          orderId,
          carrier: 'CDEK',
          environment: 'sandbox',
          binding: toJson(quote.binding),
          ...(quote.point ? { point: toJson(quote.point) } : {}),
          currency: 'RUB',
          goodsMinor: card.goodsMinor,
          feeMinor: card.deliveryMinor,
          totalMinor: card.totalMinor,
          minWorkingDays: quote.workingDays.min,
          maxWorkingDays: quote.workingDays.max,
          obtainedAt: new Date(quote.obtainedAt),
          expiresAt: new Date(until),
          acceptedAt: new Date(acceptedAt),
        },
      });
      if (row.expiresAt.getTime() <= (await databaseTime(tx)))
        throw new PreviewError('EXPIRED');
      return {
        quoteId: row.quoteId,
        expiresAt: row.expiresAt.toISOString(),
        ...(quote.point ? { point: quote.point } : {}),
        workingDays: quote.workingDays,
        plan,
      };
    }),
  );
}

@Injectable()
export class MarketAcceptedDeliveryService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(OrderDeliveryPreview)
    private readonly preview: OrderDeliveryPreview,
  ) {}
  async read(ownerId: string, orderId: string) {
    if (!safeId(ownerId) || !safeId(orderId)) throw new PreviewError('HIDDEN');
    return this.db.$transaction(
      async (tx) => {
        const order = await tx.marketOrder.findFirst({
          where: { id: orderId, userId: ownerId },
          select: { checkout: { select: selectPlan } },
        });
        const accepted = order?.checkout
          ? await acceptedCdekForCheckout(tx, ownerId, orderId, order.checkout)
          : null;
        if (!accepted) throw new PreviewError('HIDDEN');
        return accepted;
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  accept(ownerId: string, orderId: string, input: AcceptedInput) {
    return acceptCdekPreview(this.db, this.preview, ownerId, orderId, input);
  }
}
