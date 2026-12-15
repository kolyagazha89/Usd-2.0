import {hasDeliveryPreviewConfirmation} from './market-delivery-preview-choice';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { PrismaService } from '../prisma/prisma.service';
import { commercialAttemptAction } from './market-commercial-policy';
import { MarketCommercialPaymentService } from './market-commercial-payment.service';
import { rubAmount } from './market-money';
import { marketKey, requireMarketPilot } from './market-reservation.service';
import { marketSandboxEnabled } from './market-sandbox-policy';
import { getMarketStorefront } from './market-storefront-policy';
import { MarketYooKassa } from './market-yookassa';

type Actor = AuthenticatedRequest['user'];
const shop = '42';
const syntheticOrigin = 'https://market.invalid';
const providerId = (id: string) => 'preview-' + id;

export function marketProviderPreviewEnabled(env: Record<string, string | undefined> = process.env) {
  return marketSandboxEnabled(env) && env.USD_MARKET_PROVIDER_PREVIEW === 'true';
}

type FixturePayment = { id: string; orderId: string; totalMinor: number; state: string; providerPaymentId: string | null };

/** No network is reachable from this gateway; it never consults merchant credentials or a base URL from the request. */
function previewProvider(current?: FixturePayment, decision?: 'succeeded' | 'canceled') {
  return new MarketYooKassa(shop, 'isolated-fixture', syntheticOrigin, async (url, request) => {
    if (url === 'https://api.yookassa.ru/v3/payments' && request?.method === 'POST' && !decision) {
      if (typeof request.body !== 'string') return Response.json({}, { status: 400 });
      const body = JSON.parse(request.body);
      const meta = body.metadata;
      if (!/^[a-z0-9-]{36}$/i.test(meta.market_attempt_id)) return Response.json({}, { status: 400 });
      return Response.json({ id: providerId(meta.market_attempt_id), status: 'pending', paid: false, test: true,
        amount: body.amount, recipient: { account_id: shop }, metadata: meta,
        confirmation: { type: 'redirect', confirmation_url: 'https://yookassa.ru/preview-only' },
      });
    }
    const id = current?.providerPaymentId;
    if (!current || id !== providerId(current.id) || request?.method !== 'GET'
        || url !== 'https://api.yookassa.ru/v3/payments/' + id) return Response.json({}, { status: 404 });
    const status = current.state === 'SUCCEEDED' || current.state === 'LATE_SUCCESS' ? 'succeeded'
      : current.state === 'CANCELED' ? 'canceled' : decision ?? 'pending';
    return Response.json({ id, status, paid: status === 'succeeded', test: true,
      amount: { value: rubAmount(current.totalMinor), currency: 'RUB' }, recipient: { account_id: shop },
      metadata: { market_order_id: current.orderId, market_attempt_id: current.id },
      ...(status === 'succeeded' ? { receipt_registration: 'succeeded' } : {}),
    });
  });
}

@Injectable()
export class MarketProviderPreviewService {
  constructor(private readonly db: PrismaService, private readonly payment: MarketCommercialPaymentService) {}

  private async owned(actor: Actor, id: string) {
    if (!marketProviderPreviewEnabled()) throw new NotFoundException('Стенд оплаты выключен.');
    await requireMarketPilot(this.db);
    const selectAttempt = { id: true, orderId: true, state: true, providerPaymentId: true, totalMinor: true,
      method: true, eventId: true, locationLabel: true, checkoutExpiresAt: true, createdAt: true, receiptRegistration: true } as const;
    const order = await this.db.marketOrder.findFirst({ where: { id: marketKey(id), userId: actor.sub }, select: {
      id: true, state: true, expiresAt: true, totalMinor: true, warehouseId: true,
      warehouse: { select: { name: true, isActive: true } }, checkout: { select: { id: true } }, deliveryPreview:{select:{snapshot:true}},
      commercialPayments: { where: { test: true, shopId: shop, state: { not: 'CANCELED' } }, take: 1, select: selectAttempt },
    } });
    if (!order) throw new NotFoundException('Заказ не найден.');
    const attempt = order.commercialPayments.at(0) ?? await this.db.marketCommercialPayment.findFirst({
      where: { orderId: order.id, test: true, shopId: shop, state: 'CANCELED' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: selectAttempt,
    });
    return { order, attempt };
  }

  async view(actor: Actor, id: string) {
    const { order, attempt } = await this.owned(actor, id);
    const settings = await getMarketStorefront(this.db);
    const now = new Date();
    const held = order.state === 'HELD' && order.expiresAt > now;
    const canStart = !hasDeliveryPreviewConfirmation(order.deliveryPreview?.snapshot) && held && !order.checkout && order.warehouse.isActive && !settings.storefrontPaused && settings.paymentProvider === 'YOOKASSA';
    const action = attempt ? commercialAttemptAction(attempt, now) : null;
    const state = attempt?.state === 'OPEN' && (action === 'REVIEW' || !held) ? 'REVIEW' : attempt?.state ?? 'NOT_STARTED';
    const pickup = settings.eventPickup;
    const stage = canStart && pickup?.warehouseId === order.warehouseId
      ? await this.db.stage.findFirst({ where: { id: pickup.stageId, isDeleted: false, status: 'PUBLISHED' }, select: { id: true, name: true } })
      : null;
    return {
      enabled: !order.checkout && order.state !== 'TEST_PAID',
      state, orderState: order.state === 'HELD' && !held ? 'EXPIRED' : order.state, totalMinor: order.totalMinor,
      receipt: attempt?.receiptRegistration ?? 'UNKNOWN',
      canStart: canStart && (state === 'NOT_STARTED' || state === 'OPEN' || state === 'CANCELED'),
      canResolve: state === 'PENDING' && Boolean(attempt?.providerPaymentId),
      options: canStart ? [{ method: 'PICKUP', eventId: null, label: order.warehouse.name },
        ...(stage ? [{ method: 'EVENT', eventId: stage.id, label: stage.name }] : [])] : [],
      selected: attempt ? { method: attempt.method, eventId: attempt.eventId, label: attempt.locationLabel } : null,
    };
  }

  async start(actor: Actor, id: string, input: { method: 'PICKUP' | 'EVENT'; eventId: string | null; expectedTotalMinor: number }) {
    const { order, attempt } = await this.owned(actor, id);
    if (order.checkout || order.state === 'TEST_PAID') throw new ConflictException('Этот заказ использует симулятор склада.');
    const lines = await this.db.marketOrderLine.findMany({ where: { orderId: order.id }, select: { skuCode: true } });
    // These are synthetic data only. Real rates and marking are never inferred.
    const fiscalProfile = Object.fromEntries(lines.map(({ skuCode }) => [skuCode, { vatCode: 1, marking: 'UNMARKED' }]));
    await this.payment.checkout({ ...input, orderId: order.id, buyerId: actor.sub, shopId: shop, test: true, fiscalProfile },
      previewProvider(attempt ?? undefined));
    return this.view(actor, id);
  }

  async resolve(actor: Actor, id: string, decision: 'APPROVE' | 'DECLINE') {
    const { order, attempt } = await this.owned(actor, id);
    if (!attempt?.providerPaymentId || order.checkout
        || !['PENDING', 'SUCCEEDED', 'LATE_SUCCESS', 'CANCELED'].includes(attempt.state)) {
      throw new ConflictException('Сначала начните оплату на стенде.');
    }
    await this.payment.reconcile(attempt.id, attempt.providerPaymentId,
      previewProvider(attempt, decision === 'APPROVE' ? 'succeeded' : 'canceled'));
    return this.view(actor, id);
  }
}
