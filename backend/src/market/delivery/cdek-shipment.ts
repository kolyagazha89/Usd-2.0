import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  Prisma,
  type MarketCdekSandboxShipment,
} from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  featureEnabled,
  featureControlsFromNavigation,
} from '../../site-settings/feature-controls';
import {
  getMarketStorefront,
  lockMarketStorefront,
} from '../market-storefront-policy';
import { CDEK_DESTINATION } from './accepted-delivery';
import {
  type CarrierDispatch,
  shipmentRequest,
  type ShipmentRequest,
  type ShipmentLookup,
  type VerifiedShipment,
} from './cdek-shipment-wire';
import { DeliveryError, clean, integer, snapshot, type QuoteInput } from './delivery-contract';
import {
  buildDeliveryRequest,
  PreviewError,
  type Selection,
} from './order-preview';
import { readOwnedHeldOrder } from './owned-held-order';
import { previewConfig } from './preview-settings';
import { sandboxTokenSource } from './cdek-sandbox-http';
import { CdekSandboxDispatch } from './cdek-shipment-wire';
type Db = Prisma.TransactionClient;
type Env = Record<string, string | undefined>;
type PaymentEvidence = {
  id: string;
  ownerId: string;
  checkoutId: string;
  quoteVersion: number;
  state: string;
  fiscalState: string;
  providerId: string;
  shopId: string;
  quote: unknown;
  createdAt: Date;
  eventCheckoutId: string;
  eventRequestKey: string;
  eventOutcome: string;
  eventTotalMinor: number;
  eventCurrency: string;
};
const json = (v: unknown) => v as Prisma.InputJsonValue;
const key = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const object = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const changed = (): never => {
  throw new PreviewError('ORDER_CHANGED');
};
const uuid = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
export function cdekShipmentEnabled(env: Env = process.env) {
  return (
    env.NODE_ENV !== 'production' &&
    env.USD_MARKET_YOOKASSA_TEST_ENABLED === 'true' &&
    env.USD_MARKET_PROVIDER_TEST_FULFILLMENT_ENABLED === 'true' &&
    env.USD_CDEK_SANDBOX_SHIPMENT_ENABLED === 'true' &&
    !!previewConfig(env)
  );
}
function shipmentSettings(env: Env) {
  if (!cdekShipmentEnabled(env)) throw new PreviewError('HIDDEN');
  const raw = env.USD_CDEK_SANDBOX_SHIPMENT_FIXTURES;
  if (!raw || raw.length > 262144) throw new PreviewError('HIDDEN');
  try {
    const c = JSON.parse(raw);
    if (!object(c.originPoints) || !object(c.netGramsBySku)) throw new Error();
    return c as {
      originPoints: Record<string, { code: string; city: number }>;
      netGramsBySku: Record<string, number>;
    };
  } catch {
    throw new PreviewError('HIDDEN');
  }
}
export async function policy(tx: Db, orderId: string, env: Env, write: boolean) {
  if (
    !cdekShipmentEnabled(env) ||
    !previewConfig(env)?.orderIds.includes(orderId)
  )
    throw new PreviewError('HIDDEN');
  const settings = write
    ? await lockMarketStorefront(tx)
    : await getMarketStorefront(tx);
  const cms = await tx.siteSettings.findUnique({
    where: { id: 'default' },
    select: { navigation: true },
  });
  if (
    !cms ||
    !featureEnabled(
      'marketPilot',
      featureControlsFromNavigation(cms.navigation),
      env,
    )
  )
    throw new PreviewError('HIDDEN');
  if (
    write &&
    (settings.storefrontPaused || settings.paymentProvider !== 'YOOKASSA')
  )
    throw new PreviewError('PAUSED');
  const [tz] = await tx.$queryRaw<
    { zone: string }[]
  >`SELECT current_setting('TimeZone') AS zone`;
  if (
    !tz ||
    ![
      'UTC',
      'Etc/UTC',
      'GMT',
      'Etc/GMT',
      'UCT',
      'Etc/UCT',
      'Universal',
      'Zulu',
    ].includes(tz.zone)
  )
    throw new PreviewError('HIDDEN');
}
export async function lockActiveAdmin(tx:Db,id:string){
  if(!key(id))throw new PreviewError('HIDDEN');
  const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id=${id} AND role='ADMIN' AND "isActive" FOR SHARE`;
  if(!rows.length)throw new PreviewError('HIDDEN');
}
export async function lockOrder(tx: Db, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "MarketOrder" WHERE id=${id} FOR UPDATE`;
  if (!rows.length) throw new PreviewError('HIDDEN');
}
export async function source(
  tx: Db,
  orderId: string,
  version: number,
  reference: string,
  env: Env,
  mode: 'SHIPMENT' | 'REFUND_EVIDENCE' | 'HANDOVER' = 'SHIPMENT',
) {
  await policy(tx, orderId, env, mode!=='REFUND_EVIDENCE');
  await lockOrder(tx, orderId);
  const order = await tx.marketOrder.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      userId: true,
      state: true,
      expiresAt: true,
      warehouseId: true,
      receivingMethod: true,
      receivingStageId: true,
      checkout: true,
      shipment: { select: { orderId: true } },
      paidCancellation: { select: { orderId: true } },
      offlineLocks: {
        where: { state: 'HELD' },
        select: { batchId: true },
        take: 1,
      },
    },
  });
  if (
    !order ||
    !order.userId ||
    order.state !== 'TEST_PAID' ||
    order.receivingMethod !== 'COURIER' ||
    order.receivingStageId !== null ||
    order.paidCancellation ||
    order.shipment ||
    order.offlineLocks.length ||
    !order.checkout ||
    order.checkout.version !== version ||
    order.checkout.method !== 'COURIER' ||
    order.checkout.destination !== CDEK_DESTINATION
  )
    return changed();
  const plan = order.checkout;
  const [dependency] = await tx.$queryRaw<
    { present: boolean }[]
  >`SELECT to_regclass('"MarketProviderTestAttempt"') IS NOT NULL AND to_regclass('"MarketProviderTestFulfillment"') IS NOT NULL AS present`;
  if (!dependency?.present) throw new PreviewError('HIDDEN');
  const [a] = await tx.$queryRaw<PaymentEvidence[]>`
 SELECT a.id,a."ownerId",a."checkoutId",a."quoteVersion",a.state,a."fiscalState",a."providerId",a."shopId",a.quote,a."createdAt",
   e."checkoutId" AS "eventCheckoutId",e."requestKey" AS "eventRequestKey",e.outcome AS "eventOutcome",e."totalMinor" AS "eventTotalMinor",e.currency AS "eventCurrency"
 FROM "MarketProviderTestAttempt" a JOIN "MarketProviderTestFulfillment" f ON f."attemptId"=a.id
 JOIN "MarketSandboxPaymentEvent" e ON e.id=f."eventId"
 WHERE a."orderId"=${orderId} FOR SHARE OF a,e,f`;
  if (
    !a ||
    a.ownerId !== order.userId ||
    a.checkoutId !== plan.id ||
    a.quoteVersion !== version ||
    a.state !== 'SUCCEEDED' ||
    a.fiscalState !== 'REGISTERED' ||
    !key(a.providerId) ||
    !clean(env.USD_YK_TEST_SHOP_ID, 128) ||
    a.shopId !== env.USD_YK_TEST_SHOP_ID ||
    a.eventCheckoutId !== plan.id ||
    a.eventRequestKey !== a.id ||
    a.eventOutcome !== 'APPROVED' ||
    a.eventCurrency !== 'RUB' ||
    a.eventTotalMinor !== plan.totalMinor
  )
    return changed();
  // A durable refund and a durable carrier intent are mutually exclusive under the same order lock.
  if (mode!=='REFUND_EVIDENCE' && await tx.marketProviderTestRefund.findUnique({where:{attemptId:a.id},select:{id:true}})) return changed();
  const quote = await tx.marketAcceptedDeliveryQuote.findUnique({
    where: {
      checkoutId_checkoutVersion: {
        checkoutId: plan.id,
        checkoutVersion: version,
      },
    },
  });
  if (
    !quote ||
    quote.orderId !== orderId ||
    quote.currency !== 'RUB' ||
    quote.carrier !== 'CDEK' ||
    quote.environment !== 'sandbox' ||
    quote.goodsMinor !== plan.goodsMinor ||
    quote.feeMinor !== plan.feeMinor ||
    quote.totalMinor !== plan.totalMinor ||
    quote.acceptedAt > a.createdAt ||
    a.createdAt >= quote.expiresAt
  )
    return changed();
  // Same lock order as acceptance, prevent mutation of measured source during dispatch.
  await tx.$queryRaw`SELECT w.id FROM "MarketWarehouse" w WHERE w.id=${order.warehouseId} FOR SHARE`;
  const locked = await tx.$queryRaw<
    {
      inventoryId: string;
      quantity: number;
      onHand: number;
      reserved: number;
    }[]
  >`SELECT l."inventoryId",l.quantity,i."onHand",i.reserved FROM "MarketOrderLine" l JOIN "MarketInventory" i ON l."inventoryId"=i.id JOIN "MarketSku" s ON i."skuId"=s.id JOIN "MarketProduct" p ON s."productId"=p.id WHERE l."orderId"=${orderId} ORDER BY p.id,s.id,i.id,l.id ${mode!=='SHIPMENT'?Prisma.sql`FOR SHARE OF p,s,l FOR NO KEY UPDATE OF i`:Prisma.sql`FOR SHARE OF p,s,i,l`}`;
  const moves = await tx.marketStockMovement.findMany({
    where: { orderId },
    select: {
      inventoryId: true,
      kind: true,
      actorUserId: true,
      onHandDelta: true,
      quarantineDelta: true,
      reservedDelta: true,
    },
  });
  const byInventory = new Map(moves.map((m) => [m.inventoryId, m]));
  if (
    !locked.length ||
    moves.length !== locked.length ||
    byInventory.size !== locked.length ||
    locked.some((l) => {
      const m = byInventory.get(l.inventoryId);
      return (
        l.reserved < l.quantity ||
        l.onHand < l.reserved ||
        !m ||
        m.kind !== 'RESERVE' ||
        m.actorUserId !== order.userId ||
        m.onHandDelta !== 0 ||
        m.quarantineDelta !== 0 ||
        m.reservedDelta !== l.quantity
      );
    })
  )
    return changed();

  const current = await readOwnedHeldOrder(
    tx,
    order.userId,
    orderId,
    'TEST_PAID',
  );
  if (!current) return changed();
  const q = object(a.quote) ? a.quote : changed();
  const expected = {
    orderId,
    warehouseId: plan.warehouseId,
    version,
    method: 'COURIER',
    destination: CDEK_DESTINATION,
    eventId: null,
    goodsMinor: plan.goodsMinor,
    feeMinor: plan.feeMinor,
    totalMinor: plan.totalMinor,
    currency: 'RUB',
    locationLabel: plan.locationLabel,
  };
  if (
    Object.entries(expected).some(([k, v]) => q[k] !== v) ||
    !integer(
      q.expiresAt,
      a.createdAt.getTime(),
      Math.min(quote.expiresAt.getTime(), order.expiresAt.getTime()),
    )
  )
    return changed();
  const lines = current.lines.map((l) => ({
    inventoryId: l.inventoryId,
    skuId: l.inventory.skuId,
    quantity: l.quantity,
    priceMinor: l.priceMinor,
  }));
  const paidLines = lines
    .map((l) => ({ skuId: l.skuId, qty: l.quantity, unitMinor: l.priceMinor }))
    .sort((a, b) => (a.skuId < b.skuId ? -1 : 1));
  if (!isDeepStrictEqual(q.lines, paidLines)) return changed();
  // Rebuild *the historic reservation* at the accepted instant, not at current time after payment. Source identity and dimensions must still match.
  const binding = snapshot(quote.binding as unknown as QuoteInput);
  const selection: Selection =
    binding.destination.kind === 'PICKUP_POINT'
      ? { kind: 'PICKUP_POINT', pointCode: binding.destination.pointCode }
      : { kind: 'COURIER' };
  const reconstructed = buildDeliveryRequest(
    { ...current, state: 'HELD' },
    order.userId,
    orderId,
    previewConfig(env)!,
    selection,
    quote.acceptedAt.getTime(),
  );
  if (!isDeepStrictEqual(binding, reconstructed.request)) return changed();
  const packing = shipmentSettings(env);
  const origin = Object.hasOwn(packing.originPoints, order.warehouseId)
    ? packing.originPoints[order.warehouseId]
    : null;
  if (!origin || !clean(origin.code, 50) || origin.city !== binding.originCity)
    return changed();
  const request = shipmentRequest(reference, binding, lines, {
    originPoint: origin.code,
    netGramsBySku: packing.netGramsBySku,
  });
  return { quoteId: quote.quoteId, attemptId: a.id, request };
}
export function shipmentView(row: MarketCdekSandboxShipment) {
  return {
    test: true,
    orderId: row.orderId,
    state: row.state,
    sellerReference: row.sellerReference,
    providerId: row.providerId,
    trackingNumber: row.trackingNumber,
    carrierState: row.carrierState,
    carrierStatus: row.carrierStatus,
    observedAt: row.observedAt?.toISOString() ?? null,
  };
}
/** The legacy shipment/cancellation paths must call this under the same order lock and block CDEK, not invent a second shipment. */
export async function assertNoCdekDispatch(
  tx: Pick<Db, 'marketCdekSandboxShipment'>,
  orderId: string,
) {
  if (
    await tx.marketCdekSandboxShipment.findUnique({
      where: { orderId },
      select: { id: true },
    })
  )
    throw new PreviewError('ORDER_CHANGED');
}
export function tokenFromEnv(
  env: Env = process.env,
  http: typeof fetch = fetch,
) {
  if (!cdekShipmentEnabled(env)) throw new PreviewError('HIDDEN');
  const token = env.USD_CDEK_SANDBOX_TOKEN,
    id = env.USD_CDEK_SANDBOX_CLIENT_ID,
    secret = env.USD_CDEK_SANDBOX_CLIENT_SECRET;
  if (clean(token, 8192))
    return async () => token;
  if (clean(id, 256) && clean(secret, 1024))
    return sandboxTokenSource(id, secret, http);
  throw new PreviewError('HIDDEN');
}
export function dispatchFromEnv(env:Env=process.env,http:typeof fetch=fetch){return new CdekSandboxDispatch(tokenFromEnv(env,http),http);}
/** Advisory local capability, no carrier client or network. Creation still validates under lock. */
export async function cdekShipmentCapability(tx:Db,orderId:string,version:number,env:Env=process.env){
 if(!cdekShipmentEnabled(env)||!previewConfig(env)?.orderIds.includes(orderId))return null;
 const existing=await tx.marketCdekSandboxShipment.findUnique({where:{orderId},select:{id:true}});
 if(existing)return {version,available:false,existing:true};
 try{dispatchFromEnv(env);await source(tx,orderId,version,'USDT-'+randomUUID().replace(/-/g,''),env);}
 catch(e){if(e instanceof PreviewError||e instanceof DeliveryError)return {version,available:false,existing:false};throw e;}
 return {version,available:true,existing:false};
}
export async function createCdekSandboxShipment(
  db: Pick<PrismaService, '$transaction'>,
  carrier: CarrierDispatch,
  adminId: string,
  orderId: string,
  version: number,
  confirmed: boolean,
  env: Env = process.env,
) {
  if (
    !key(adminId) ||
    !key(orderId) ||
    !integer(version, 1, 2147483647) ||
    confirmed !== true
  )
    throw new PreviewError('HIDDEN');
  const row = await db.$transaction(async (tx) => {
    await lockActiveAdmin(tx,adminId);
    await policy(tx, orderId, env, true);
    await lockOrder(tx, orderId);
    const existing = await tx.marketCdekSandboxShipment.findUnique({
      where: { orderId },
    });
    if (existing) return { row: existing, post: false };
    const id = randomUUID(),
      sellerReference = 'USDT-' + id.replace(/-/g, '');
    const prepared = await source(tx, orderId, version, sellerReference, env);
    const row = await tx.marketCdekSandboxShipment.create({
      data: {
        id,
        orderId,
        acceptedQuoteId: prepared.quoteId,
        paymentAttemptId: prepared.attemptId,
        sellerReference,
        requestedBy: adminId,
        requestBody: json(prepared.request),
        state: 'SUBMITTED',
      },
    });
    return { row, post: true };
  });
  if (!row.post) return shipmentView(row.row); // no POST after a lost response/restart, even if provider might not have seen it.
  const intent = row.row;
  // Intent is durable before dispatch; hold the order/CMS lock through the bounded network call so cancellation cannot race the request.
  // A crash rolls back only the response update, not the pre-existing SUBMITTED record.
  return db.$transaction(
    async (tx) => {
      await lockActiveAdmin(tx,adminId);
      const prepared = await source(
        tx,
        orderId,
        version,
        intent.sellerReference,
        env,
      );
      const current = await tx.marketCdekSandboxShipment.findUnique({
        where: { id: intent.id },
      });
      if (!current) return changed();
      if (current.state !== 'SUBMITTED' || current.providerId)
        return shipmentView(current);

      if (
        prepared.quoteId !== intent.acceptedQuoteId ||
        prepared.attemptId !== intent.paymentAttemptId ||
        !isDeepStrictEqual(prepared.request, intent.requestBody)
      )
        return changed();
      let providerId: string | undefined;
      try {
        const ack = await carrier.submit(prepared.request);
        if (uuid(ack.providerId)) providerId = ack.providerId;
      } catch {
        /* all uncertain outcomes require GET, never automatic POST */
      }
      const saved = await tx.marketCdekSandboxShipment.update({
        where: { id: intent.id },
        data: providerId
          ? { providerId, state: 'ACKNOWLEDGED' }
          : { state: 'UNKNOWN' },
      });
      return shipmentView(saved);
    },
    { timeout: 20000 },
  );
}
/** Called under the same order lock for tracking and action reconciliation. Cancellation evidence is durable, not reversible by a carrier status. */
export async function recordCarrierObservation(tx:Db,row:MarketCdekSandboxShipment,id:string,evidence:VerifiedShipment) {
  const at=evidence.observedAt.getTime(),prev=row.observedAt?.getTime();
  if (evidence.providerId!==id || (row.trackingNumber && row.trackingNumber!==evidence.trackingNumber) ||
      !Number.isFinite(at) || at<=0 || at>Date.now()+60000) return changed();
  if (prev!==undefined && at<prev) return row;
  const cancel=await tx.marketCdekSandboxAction.findUnique({where:{shipmentId_kind:{shipmentId:row.id,kind:'CANCEL'}},select:{state:true}});
  const confirmed=cancel?.state==='CONFIRMED';
  const handed=await tx.marketCdekSandboxHandover.findUnique({where:{shipmentId:row.id},select:{shipmentId:true}});
  const contradictory=prev===at && row.carrierStatus!==evidence.carrierStatus;
  if (contradictory || (row.carrierState==='DELIVERED' && evidence.carrierState!=='DELIVERED' && !confirmed)) {
    return tx.marketCdekSandboxShipment.update({where:{id:row.id},data:{state:'REVIEW'}});
  }
  // Preserve the newest conflicting evidence and keep REVIEW until a separate manual resolution exists.
  // Never downgrade the immutable confirmed deletion or expose it as a new available cancellation.
  const review = Boolean((cancel||handed) && row.state==='REVIEW') ||
    Boolean(handed && evidence.carrierStatus==='REMOVED') ||
    Boolean(confirmed && evidence.carrierStatus!=='REMOVED');
  const saved=await tx.marketCdekSandboxShipment.update({
    where:{id:row.id},
    data:{providerId:id,trackingNumber:evidence.trackingNumber,carrierState:evidence.carrierState,
      carrierStatus:evidence.carrierStatus,observedAt:evidence.observedAt,state:review?'REVIEW':'TRACKING'},
  });
  if (cancel && !confirmed && !review && evidence.carrierStatus==='REMOVED') {
    // Includes both explicit cancellation reconciliation and generic carrier status checks.
    await tx.marketCdekSandboxAction.update({
      where:{shipmentId_kind:{shipmentId:row.id,kind:'CANCEL'}},data:{state:'CONFIRMED'},
    });
  }
  return saved;
}
export async function reconcileCdekSandboxShipment(
  db: Pick<PrismaService, '$transaction'>,
  carrier: CarrierDispatch,
  orderId: string,
  candidate: string|undefined,
  env: Env,
  adminId: string,
) {
  if (!key(orderId) || (candidate !== undefined && !uuid(candidate)))
    throw new PreviewError('HIDDEN');
  // GET reconciliation may be used for previously persisted intent even when new shipment requests are paused.
  return db.$transaction(
    async (tx) => {
      await lockActiveAdmin(tx,adminId);
      await policy(tx, orderId, env, false);
      await lockOrder(tx, orderId);
      const row = await tx.marketCdekSandboxShipment.findUnique({
        where: { orderId },
      });
      if (!row || (row.providerId && candidate && row.providerId !== candidate))
        throw new PreviewError('HIDDEN');
      const request = row.requestBody as unknown as ShipmentRequest;
      let id = row.providerId;
      let lookup: ShipmentLookup | undefined;
      if (!id) {
        if (!uuid(row.id) || row.sellerReference !== 'USDT-' + row.id.replace(/-/g, '') ||
            !object(request) || request.number !== row.sellerReference ||
            !Array.isArray(request.packages) || !request.packages.length)
          return changed();
        lookup = await carrier.lookupByReference(request);
        id = lookup.providerId;
        if (!uuid(id) || (candidate !== undefined && candidate !== id))
          throw new DeliveryError('BINDING');
        if (await tx.marketCdekSandboxShipment.findFirst({
          where: {
            id: { not: row.id },
            OR: [
              { providerId: id },
              ...(lookup.trackingNumber ? [{ trackingNumber: lookup.trackingNumber }] : []),
            ],
          },
          select: { id: true },
        })) throw new DeliveryError('BINDING');
      }
      const evidence = await carrier.verify(request, id);
      if (lookup?.trackingNumber && lookup.trackingNumber !== evidence.trackingNumber)
        throw new DeliveryError('BINDING');
      // Bind only after both reads agree. No failed read changes the durable intent or re-enables create.
      return shipmentView(await recordCarrierObservation(tx,row,id,evidence));
    },
    { timeout: 20000 },
  ).catch((error: unknown) => {
    // A provider UUID or track already belongs to another local shipment.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
      throw new DeliveryError('BINDING');
    throw error;
  });
}
export async function readCdekSandboxShipment(
  db: Pick<PrismaService, '$transaction'>,
  orderId: string,
  env: Env = process.env,
) {
  if (!key(orderId)) throw new PreviewError('HIDDEN');
  return db.$transaction(async (tx) => {
    await policy(tx, orderId, env, false);
    const row = await tx.marketCdekSandboxShipment.findUnique({
      where: { orderId },
    });
    if (!row) throw new PreviewError('HIDDEN');
    return shipmentView(row);
  });
}
