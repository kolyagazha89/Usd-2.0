import {
  createHash,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../../auth/authenticated-request';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { commercialCdekContact, commercialCdekContract, type CommercialCdekContact } from './commercial-cdek-contact';
import { marketConnectionUsesUtc } from '../market-connection-clock';
import { marketPilotEnabled } from '../market-reservation.service';
import { realStockEnabled } from '../market-stock-access';
import {
  assertExpectedSkuAttributes,
  expectedSkuAttributes,
  frozenSkuVariant,
} from '../market-sku-attributes';
import {
  availableUnits,
  maxUnitPriceMinor,
  normalizeMarketBasket,
  orderPriceSnapshot,
} from '../market-stock-policy';
import {
  readMarketStorefront,
  requireMarketStorefrontOpen,
} from '../market-storefront-policy';
import {
  commercialDeliverySource,
  createLiveCdekDelivery,
  destinationInput,
  type CommercialDeliveryOrder,
  type CommercialDeliveryOrders,
  type LiveDeliveryEstimate,
} from './cdek-live';
import {
  clean,
  integer,
  snapshot,
  validateStoredQuote,
  type Parcel,
} from './delivery-contract';

type Tx = Prisma.TransactionClient;
type Actor = AuthenticatedRequest['user'];
type Env = Record<string, string | undefined>;
type Item = Readonly<{
  skuId: string;
  quantity: number;
  expectedPriceMinor: number;
  expectedColor?: string;
  expectedSize?: string;
}>;
type Draft = Prisma.MarketCommercialDeliveryDraftGetPayload<
  Record<string, never>
>;
type Origin = Readonly<{
  revision: number;
  cityCode: number;
  dispatchMode: 'DROP_OFF' | 'COURIER_PICKUP';
  pointCode: string | null;
  address: string | null;
}>;
type Measured = Readonly<{ skuId: string; revision: number; parcel: Parcel }>;
type SourceDetails = Readonly<{
  origin: Origin;
  tariffs: CommercialDeliveryOrder['tariffs'];
  packages: readonly Measured[];
  merchantFingerprint: string;
}>;
type Evidence = Readonly<{
  estimate: LiveDeliveryEstimate;
  details: SourceDetails;
  recipient?: CommercialCdekContact;
}>;
const txOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  timeout: 20_000,
};
const invalid = () => new BadRequestException('Проверьте параметры доставки.');
const hidden = () => new NotFoundException('Оформление доставки не найдено.');
const stale = () =>
  new ConflictException(
    'Корзина или условия доставки изменились. Рассчитайте доставку заново.',
  );
const paused = () =>
  new ServiceUnavailableException('Коммерческая доставка сейчас недоступна.');
const hash = (v: unknown) =>
  createHash('sha256').update(JSON.stringify(v)).digest('hex');
const key = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const uuid = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
    v,
  );
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const exact = (v: unknown, keys: readonly string[]) =>
  object(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const disabled = (v: string | undefined) =>
  v === undefined || v === '' || v === 'false';
function feature(env: Env) {
  if (
    env.NODE_ENV !== 'production' ||
    env.USD_MARKET_PILOT_ENABLED !== 'true' ||
    env.USD_MARKET_COMMERCIAL_ENABLED !== 'true' ||
    env.USD_CDEK_LIVE_ENABLED !== 'true' ||
    !realStockEnabled(env) ||
    !disabled(env.USD_CDEK_ORDER_PREVIEW) ||
    env.USD_CDEK_LIVE_BASE_URL !== undefined ||
    env.USD_CDEK_LIVE_TOKEN !== undefined
  )
    throw paused();
}
// A draft contains a private delivery address. It must not be stored in public/order-board labels
// or read from browser payloads as evidence. Deployment must provision and back up the 32-byte key.
function draftKey(env: Env) {
  const value = env.USD_CDEK_LIVE_DRAFT_ENCRYPTION_KEY;
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value))
    throw paused();
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== value)
    throw paused();
  return bytes;
}
const aad = (
  d: Pick<Draft, 'id' | 'warehouseId' | 'sourceRevision' | 'generation'>,
) =>
  Buffer.from(
    JSON.stringify([
      'USD-CDEK-DRAFT-PROOF-1',
      d.id,
      d.warehouseId,
      d.sourceRevision,
      d.generation,
    ]),
  );
function seal(env: Env, d: Draft, e: Evidence) {
  const key = draftKey(env),
    iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad(d));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(e), 'utf8'),
    cipher.final(),
  ]);
  return {
    version: 1,
    keyId: createHash('sha256').update(key).digest('hex').slice(0, 16),
    iv: iv.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
  };
}
function unseal(env: Env, d: Draft): Evidence {
  const key = draftKey(env),
    q = d.quote;
  try {
    if (
      !object(q) ||
      q.version !== 1 ||
      q.keyId !== createHash('sha256').update(key).digest('hex').slice(0, 16) ||
      typeof q.iv !== 'string' ||
      typeof q.tag !== 'string' ||
      typeof q.ciphertext !== 'string' ||
      q.iv.length !== 16 ||
      q.tag.length !== 22 ||
      q.ciphertext.length > 80000
    )
      throw stale();
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(q.iv, 'base64url'),
    );
    decipher.setAAD(aad(d));
    decipher.setAuthTag(Buffer.from(q.tag, 'base64url'));
    const raw = JSON.parse(
      Buffer.concat([
        decipher.update(Buffer.from(q.ciphertext, 'base64url')),
        decipher.final(),
      ]).toString('utf8'),
    );
    if (!object(raw) || !object(raw.estimate) || !object(raw.details))
      throw stale();
    return raw as unknown as Evidence;
  } catch {
    throw stale();
  }
}
function merchantFingerprint(env: Env) {
  const value = env.USD_CDEK_LIVE_CLIENT_ID;
  if (
    !clean(value, 256) ||
    /[\p{Cc}\p{Cf}]/u.test(value) ||
    !clean(env.USD_CDEK_LIVE_CLIENT_SECRET, 1024) ||
    /[\p{Cc}\p{Cf}]/u.test(env.USD_CDEK_LIVE_CLIENT_SECRET)
  )
    throw paused();
  return hash(['USD-CDEK-LIVE-MERCHANT-1', value]);
}
function tariffConfig(env: Env, mode: Origin['dispatchMode']) {
  const from = mode === 'DROP_OFF' ? 'DROP_OFF' : 'COURIER_PICKUP';
  const parse = (v: unknown) =>
    typeof v === 'string' &&
    /^[1-9]\d{0,9}$/.test(v) &&
    integer(Number(v), 1, 2147483647)
      ? Number(v)
      : null;
  const pickup = parse(env[`USD_CDEK_LIVE_${from}_PVZ_TARIFF`]),
    courier = parse(env[`USD_CDEK_LIVE_${from}_COURIER_TARIFF`]);
  if (!pickup || !courier || pickup === courier) throw paused();
  return { PICKUP_POINT: pickup, COURIER: courier };
}
/** Static completeness only: cannot prove the live insurance/tariff or fiscal contract. */
export function commercialCdekDraftConfigured(env: Env) {
  try {
    feature(env);
    draftKey(env);
    merchantFingerprint(env);
    tariffConfig(env, 'DROP_OFF');
    return env.USD_CDEK_LIVE_SHIPMENTS_ENABLED === 'true' && commercialCdekContract(env) !== null;
  } catch { return false; }
}
function parseItems(value: unknown): Item[] {
  const grouped = normalizeMarketBasket(value),
    attrs = expectedSkuAttributes(value),
    prices = new Map<string, number>(),
    paired = new Map<string, boolean>();
  for (const row of value as Record<string, unknown>[]) {
    const id = row.skuId as string,
      p = row.expectedPriceMinor,
      pair =
        Object.hasOwn(row, 'expectedColor') ||
        Object.hasOwn(row, 'expectedSize');
    if (
      !exact(
        row,
        pair
          ? [
              'skuId',
              'quantity',
              'expectedPriceMinor',
              'expectedColor',
              'expectedSize',
            ]
          : ['skuId', 'quantity', 'expectedPriceMinor'],
      ) ||
      !integer(p, 1, maxUnitPriceMinor) ||
      (prices.has(id) && prices.get(id) !== p) ||
      (paired.has(id) && paired.get(id) !== pair)
    )
      throw invalid();
    prices.set(id, p);
    paired.set(id, pair);
  }
  if (grouped.reduce((n, r) => n + r.quantity, 0) > 100)
    throw new BadRequestException(
      'Разделите заказ: доставка поддерживает до 100 закрытых упаковок.',
    );
  return grouped.map((r) => ({
    ...r,
    expectedPriceMinor: prices.get(r.skuId)!,
    ...(attrs.has(r.skuId)
      ? {
          expectedColor: attrs.get(r.skuId)!.color,
          expectedSize: attrs.get(r.skuId)!.size,
        }
      : {}),
  }));
}
async function active(tx: Tx, actor: Actor | string, write = false) {
  const id = typeof actor === 'string' ? actor : actor?.sub;
  if (
    !key(id) ||
    (typeof actor !== 'string' &&
      !['PARTICIPANT', 'ADMIN'].includes(actor?.role))
  )
    throw new ForbiddenException();
  const lock = write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
  const rows = await tx.$queryRaw<{ role: string }[]>(
    Prisma.sql`SELECT role::text AS role FROM "User" WHERE id=${id} AND "isActive"=true AND "emailVerifiedAt" IS NOT NULL AND role::text IN ('PARTICIPANT','ADMIN') ${lock}`,
  );
  if (
    rows.length !== 1 ||
    (typeof actor !== 'string' && rows[0].role !== actor.role)
  )
    throw new ForbiddenException(
      'Для заказов нужен активный подтверждённый аккаунт.',
    );
  return id;
}
async function dbNow(tx: Tx) {
  if (!(await marketConnectionUsesUtc(tx))) throw paused();
  const [{ now }] = await tx.$queryRaw<
    { now: Date }[]
  >`SELECT clock_timestamp() AS now`;
  return now;
}
async function open(tx: Tx, env: Env) {
  feature(env);
  draftKey(env);
  merchantFingerprint(env);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext('usd-site-settings'))`;
  if (!(await marketPilotEnabled(tx))) throw hidden();
  const row = await tx.siteSettings.findUnique({
    where: { id: 'default' },
    select: { market: true },
  });
  const settings = readMarketStorefront(row?.market);
  requireMarketStorefrontOpen(settings);
  if (settings.paymentProvider !== 'YOOKASSA') throw paused();
  return settings;
}
async function ownedLock(tx: Tx, buyerId: string, draftId: string) {
  if (!uuid(draftId)) throw hidden();
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "MarketCommercialDeliveryDraft" WHERE id=${draftId.toLowerCase()} AND "ownerId"=${buyerId} FOR UPDATE`;
  if (rows.length !== 1) throw hidden();
  return tx.marketCommercialDeliveryDraft.findUniqueOrThrow({
    where: { id: rows[0].id },
  });
}
type RawDispatchOrigin = {
 revision:number; carrier:string; dispatchMode:string; cityCode:number|null; pointCode:string|null; originAddress:string|null;
};
type RawShippingProfile = {
 skuId:string; revision:number; packageMode:string; grossWeightGrams:number|null;lengthCm:number|null;widthCm:number|null;heightCm:number|null;
};
function validatedOrigin(rawOrigin:RawDispatchOrigin|null|undefined):Origin {
  if (
    !rawOrigin ||
    rawOrigin.carrier !== 'CDEK' ||
    !integer(rawOrigin.revision, 1, 2147483647) ||
    !integer(rawOrigin.cityCode, 1, 2147483647) ||
    !(
      (rawOrigin.dispatchMode === 'DROP_OFF' &&
        typeof rawOrigin.pointCode === 'string' &&
        /^[a-zA-Z0-9_-]{1,32}$/.test(rawOrigin.pointCode) &&
        rawOrigin.originAddress === null) ||
      (rawOrigin.dispatchMode === 'COURIER_PICKUP' &&
        clean(rawOrigin.originAddress, 300) &&
        !/[\p{Cc}\p{Cf}]/u.test(rawOrigin.originAddress) &&
        rawOrigin.pointCode === null)
    )
  )
    throw new ConflictException('На складе не настроено место отправки СДЭК.');
  return {
    revision: rawOrigin.revision,
    cityCode: rawOrigin.cityCode,
    dispatchMode: rawOrigin.dispatchMode as Origin['dispatchMode'],
    pointCode: rawOrigin.pointCode,
    address: rawOrigin.originAddress,
  };
}
function validatedParcel(p:RawShippingProfile|null|undefined):{revision:number;parcel:Parcel}{
    if (
      !p ||
      p.packageMode !== 'SEALED_UNIT' ||
      !integer(p.revision, 1, 2147483647) ||
      !integer(p.grossWeightGrams, 1, 2000000) ||
      !integer(p.lengthCm, 1, 3000) ||
      !integer(p.widthCm, 1, 3000) ||
      !integer(p.heightCm, 1, 3000)
    )
      throw new ConflictException(
        'Для товара ещё не измерена закрытая упаковка.',
      );
    const parcel:Parcel = {
      grams: p.grossWeightGrams,
      lengthCm: p.lengthCm,
      widthCm: p.widthCm,
      heightCm: p.heightCm,
    };
 return {revision:p.revision,parcel};
}
/** Read-only shipping hint. Uses the identical origin/package/tariff validation
 * as the real draft (and checks encryption/merchant config without provider I/O).
 * This does not claim delivery, check a remote point or quote a price. */
export function commercialDeliverySourceReady(env:Env,rawOrigin:RawDispatchOrigin|null|undefined,
 profiles:readonly RawShippingProfile[],items:readonly {skuId:string;quantity:number}[]){
 try{
  feature(env);draftKey(env);merchantFingerprint(env);
  const origin=validatedOrigin(rawOrigin);
  if (origin.dispatchMode !== 'DROP_OFF') return false;
  tariffConfig(env,origin.dispatchMode);
  if(!items.length||items.reduce((sum,item)=>sum+item.quantity,0)>100)return false;
  const bySku=new Map(profiles.map(profile=>[profile.skuId,profile]));
  for(const item of items)validatedParcel(bySku.get(item.skuId));
  return true;
 }catch(error){
  if(error instanceof ConflictException||error instanceof ServiceUnavailableException)return false;
  throw error;
 }
}
async function source(
  tx: Tx,
  env: Env,
  warehouseId: string,
  items: readonly Item[],
  exclusiveStock = false,
) {
  const [warehouse] = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "MarketWarehouse" WHERE id=${warehouseId} AND "isActive"=true FOR SHARE`;
  if (!warehouse) throw stale();
  const [rawOrigin] = await tx.$queryRaw<
    {
      revision: number;
      carrier: string;
      dispatchMode: string;
      cityCode: number | null;
      pointCode: string | null;
      originAddress: string | null;
    }[]
  >`SELECT revision,carrier,"dispatchMode","cityCode","pointCode","originAddress" FROM "MarketWarehouseShippingOrigin" WHERE "warehouseId"=${warehouseId} FOR SHARE`;
  const origin = validatedOrigin(rawOrigin);
  if (origin.dispatchMode !== 'DROP_OFF')
    throw new ConflictException('Для заказов СДЭК со склада нужен пункт сдачи отправлений.');
  const tariffs = tariffConfig(env, origin.dispatchMode);
  const ids = items.map((x) => x.skuId);
  const refs = await tx.marketSku.findMany({
    where: { id: { in: ids } },
    select: { id: true, productId: true },
  });
  if (refs.length !== ids.length) throw stale();
  const products = [...new Set(refs.map((r) => r.productId))].sort();
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM "MarketProduct" WHERE id IN (${Prisma.join(products)}) ORDER BY id FOR SHARE`,
  );
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM "MarketSku" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE`,
  );
  const skus = await tx.marketSku.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      code: true,
      variant: true,
      color: true,
      size: true,
      priceMinor: true,
      currency: true,
      isActive: true,
      product: { select: { title: true, isActive: true } },
    },
  });
  const profiles = await tx.$queryRaw<
    {
      skuId: string;
      revision: number;
      packageMode: string;
      grossWeightGrams: number | null;
      lengthCm: number | null;
      widthCm: number | null;
      heightCm: number | null;
    }[]
  >(
    Prisma.sql`SELECT "skuId",revision,"packageMode","grossWeightGrams","lengthCm","widthCm","heightCm" FROM "MarketSkuShippingProfile" WHERE "skuId" IN (${Prisma.join(ids)}) ORDER BY "skuId" FOR SHARE`,
  );
  const map = new Map(skus.map((s) => [s.id, s])),
    packages: Measured[] = [],
    parcels: Parcel[] = [];
  for (const i of items) {
    const s = map.get(i.skuId),
      p = profiles.find((r) => r.skuId === i.skuId);
    if (
      !s ||
      s.priceMinor !== i.expectedPriceMinor ||
      ((s.color !== null || s.size !== null) && i.expectedColor === undefined)
    )
      throw stale();
    if (i.expectedColor !== undefined)
      assertExpectedSkuAttributes(s, {
        color: i.expectedColor,
        size: i.expectedSize!,
      });
    const {revision,parcel}=validatedParcel(p);
    packages.push({ skuId: i.skuId, revision, parcel });
    for (let n = 0; n < i.quantity; n++) parcels.push(parcel);
  }
  const amounts = orderPriceSnapshot(
    items.map(({ skuId, quantity }) => ({ skuId, quantity })),
    skus.map((s) => ({
      id: s.id,
      sku: s.code,
      title: s.product.title,
      variant: frozenSkuVariant(s),
      priceMinor: s.priceMinor,
      currency: s.currency,
      active: s.isActive && s.product.isActive,
    })),
  );
  const lock = exclusiveStock ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
  const stocks = await tx.$queryRaw<
    { id: string; skuId: string; onHand: number; reserved: number }[]
  >(
    Prisma.sql`SELECT id,"skuId","onHand",reserved FROM "MarketInventory" WHERE "warehouseId"=${warehouseId} AND "skuId" IN (${Prisma.join(ids)}) ORDER BY "skuId" ${lock}`,
  );
  if (
    items.some((i) => {
      const r = stocks.find((s) => s.skuId === i.skuId);
      return !r || availableUnits(r) < i.quantity;
    })
  )
    throw new ConflictException(
      'Доступного остатка не хватает. Обновите корзину.',
    );
  const details: SourceDetails = {
    origin,
    tariffs,
    packages,
    merchantFingerprint: merchantFingerprint(env),
  };
  const revision = hash([
    'USD-CDEK-DRAFT-1',
    warehouseId,
    items,
    amounts.totalMinor,
    details,
    stocks.map((s) => [s.skuId, s.id]),
  ]);
  return { revision, goodsMinor: amounts.totalMinor, parcels, details };
}
type Current = {
  draft: Draft;
  items: Item[];
  details: SourceDetails;
  port: CommercialDeliveryOrder;
};
async function current(
  tx: Tx,
  env: Env,
  buyerId: string,
  draft: Draft,
  exclusiveStock = false,
): Promise<Current> {
  const now = await dbNow(tx);
  if (
    draft.ownerId !== buyerId ||
    draft.orderId !== null ||
    draft.expiresAt <= now
  )
    throw stale();
  const items = parseItems(draft.basket);
  const s = await source(tx, env, draft.warehouseId, items, exclusiveStock);
  if (s.revision !== draft.sourceRevision || s.goodsMinor !== draft.goodsMinor)
    throw stale();
  return {
    draft,
    items,
    details: s.details,
    port: {
      environment: 'live',
      id: draft.id,
      buyerId,
      revision: s.revision,
      state: 'DRAFT',
      receivingMethod: 'CDEK',
      warehouseId: draft.warehouseId,
      currency: 'RUB',
      goodsMinor: s.goodsMinor,
      until: draft.expiresAt.getTime(),
      originCity: s.details.origin.cityCode,
      tariffs: s.details.tariffs,
      parcels: s.parcels,
    },
  };
}
function estimateEvidence(raw: unknown, c: Current, now: Date): Evidence {
  // The only writer is the production adapter's validated provider response; never accept a browser estimate.
  const e = raw as LiveDeliveryEstimate,
    p = c.port;
  if (
    !e ||
    e.environment !== 'live' ||
    e.proof !== 'ESTIMATE_ONLY' ||
    e.goodsMinor !== p.goodsMinor ||
    e.deliveryMinor !== e.quote?.totalKopecks ||
    e.totalMinor !== e.goodsMinor + e.deliveryMinor ||
    !integer(e.totalMinor, 1, 100100000)
  )
    throw stale();
  const destination = destinationInput(e.quote.binding.destination);
  validateStoredQuote(
    e.quote,
    snapshot({
      checkoutRevision: commercialDeliverySource(p),
      originCity: p.originCity,
      tariffCode: p.tariffs[destination.kind],
      destination,
      parcels: p.parcels,
    }),
    { carrier: 'CDEK', environment: 'live' },
    now.getTime(),
  );
  if (
    e.quote.expiresAt > p.until ||
    !integer(e.quote.workingDays?.min, 0, 365) ||
    !integer(e.quote.workingDays?.max, e.quote.workingDays.min, 365) ||
    (destination.kind === 'PICKUP_POINT' &&
      (!e.quote.point ||
        e.quote.point.city !== destination.city ||
        e.quote.point.code !== destination.pointCode ||
        !clean(e.quote.point.address, 500))) ||
    (destination.kind === 'COURIER' && e.quote.point !== undefined)
  )
    throw stale();
  return { estimate: e, details: c.details };
}
function accepted(
  env: Env,
  c: Current,
  quoteId: string,
  total: number,
  now: Date,
) {
  const d = c.draft;
  if (
    !uuid(quoteId) ||
    quoteId.toLowerCase() !== d.quoteId ||
    d.quoteId !== d.generation ||
    !integer(total, 1, 100100000) ||
    d.feeMinor === null ||
    d.goodsMinor + d.feeMinor !== total ||
    !d.quoteExpiresAt ||
    d.quoteExpiresAt <= now ||
    !object(d.quote)
  )
    throw stale();
  const stored = unseal(env, d),
    evidence = estimateEvidence(stored.estimate, c, now);
  if (
    hash(stored.details) !== hash(evidence.details) ||
    evidence.estimate.quote.expiresAt !== d.quoteExpiresAt.getTime() ||
    evidence.estimate.deliveryMinor !== d.feeMinor
  )
    throw stale();
  return { ...evidence, ...(stored.recipient ? { recipient: commercialCdekContact(stored.recipient) } : {}) };
}
function card(d: Draft) {
  return {
    draftId: d.id,
    warehouseId: d.warehouseId,
    goodsMinor: d.goodsMinor,
    currency: 'RUB' as const,
    expiresAt: d.expiresAt.toISOString(),
    accepted: d.acceptedAt !== null,
    consumed: d.orderId !== null,
    ...(d.orderId ? { orderId: d.orderId } : {}),
  };
}
function response(d: Draft, e: Evidence) {
  // No seller dispatch address, package internals or provider credentials in buyer response.
  return {
    ...card(d),
    accepted: d.acceptedAt !== null && e.recipient !== undefined,
    quoteId: d.quoteId!,
    proof: 'ESTIMATE_ONLY' as const,
    destination: e.estimate.quote.binding.destination,
    point: e.estimate.quote.point,
    workingDays: e.estimate.quote.workingDays,
    deliveryMinor: e.estimate.deliveryMinor,
    totalMinor: e.estimate.totalMinor,
    quoteExpiresAt: d.quoteExpiresAt!.toISOString(),
  };
}
export type CommercialDeliveryClaim = {
  draftId: string;
  quoteId: string;
  warehouseId: string;
  items: readonly Item[];
  goodsMinor: number;
  feeMinor: number;
  totalMinor: number;
  locationLabel: string;
  expiresAt: Date;
  evidence: Evidence;
};
export type CommercialDeliverySelection = {
  draftId: string;
  quoteId: string;
  quotedTotalMinor: number;
};
export type CommercialDeliveryAcceptance = CommercialDeliverySelection & {
  recipient: CommercialCdekContact;
};

/** Internal commerce boundary; no HTTP routes, no live carrier request unless a later admitted coordinator explicitly calls it. */
export class CommercialDeliveryDraftService implements CommercialDeliveryOrders {
  private readonly delivery: ReturnType<typeof createLiveCdekDelivery>;
  constructor(
    private readonly db: PrismaService,
    private readonly env: Env = process.env,
    http: typeof fetch = fetch,
  ) {
    this.delivery = createLiveCdekDelivery(this, env, http);
  }
  async requireOpen() {
    await this.db.$transaction((tx) => open(tx, this.env), txOptions);
  }
  async owned(
    buyerId: string,
    id: string,
  ): Promise<CommercialDeliveryOrder | null> {
    try {
      return await this.db.$transaction(async (tx) => {
        await open(tx, this.env);
        await active(tx, buyerId);
        const d = await ownedLock(tx, buyerId, id);
        return (await current(tx, this.env, buyerId, d)).port;
      }, txOptions);
    } catch (e) {
      if (
        e instanceof NotFoundException ||
        e instanceof ForbiddenException ||
        e instanceof ConflictException
      )
        return null;
      throw e;
    }
  }
  private reader() {
    if (!this.delivery) throw paused();
    return this.delivery;
  }
  async create(
    actor: Actor,
    input: {
      requestKey: string;
      warehouseId: string;
      items: unknown;
      quotedGoodsMinor: number;
    },
  ) {
    if (
      !exact(input, [
        'requestKey',
        'warehouseId',
        'items',
        'quotedGoodsMinor',
      ]) ||
      !uuid(input.requestKey) ||
      !key(input.warehouseId) ||
      !integer(input.quotedGoodsMinor, 1, 100000000)
    )
      throw invalid();
    const items = parseItems(input.items),
      requestDigest = hash([input.warehouseId, items, input.quotedGoodsMinor]),
      requestKey = input.requestKey.toLowerCase();
    this.reader();
    return this.db.$transaction(async (tx) => {
      const settings = await open(tx, this.env),
        buyerId = await active(tx, actor, true),
        now = await dbNow(tx);
      // Only unused expired drafts contain no order evidence. Keep consumed evidence intact. Bounded global cleanup on activity, with row locks skipped rather than blocking concurrent buyers.
      await tx.$executeRaw`DELETE FROM "MarketCommercialDeliveryDraft" WHERE id IN (SELECT id FROM "MarketCommercialDeliveryDraft" WHERE "orderId" IS NULL AND "expiresAt"<clock_timestamp()-INTERVAL '24 hours' ORDER BY "expiresAt" LIMIT 20 FOR UPDATE SKIP LOCKED)`;
      const existing = await tx.marketCommercialDeliveryDraft.findUnique({
        where: { ownerId_requestKey: { ownerId: buyerId, requestKey } },
      });
      if (existing) {
        if (existing.requestDigest !== requestDigest) throw stale();
        if (!existing.orderId) await current(tx, this.env, buyerId, existing);
        return card(existing);
      }
      const openCount = await tx.marketCommercialDeliveryDraft.count({
        where: { ownerId: buyerId, orderId: null, expiresAt: { gt: now } },
      });
      if (openCount >= 8)
        throw new ConflictException(
          'Слишком много черновиков доставки. Дождитесь окончания срока старого расчёта.',
        );
      const s = await source(tx, this.env, input.warehouseId, items);
      if (s.goodsMinor !== input.quotedGoodsMinor) throw stale();
      return card(
        await tx.marketCommercialDeliveryDraft.create({
          data: {
            ownerId: buyerId,
            warehouseId: input.warehouseId,
            requestKey,
            requestDigest,
            sourceRevision: s.revision,
            basket: items,
            goodsMinor: s.goodsMinor,
            createdAt: now,
            expiresAt: new Date(
              now.getTime() + Math.min(settings.reserveMinutes, 15) * 60000,
            ),
          },
        }),
      );
    }, txOptions);
  }
  /** Actor-scoped restart/reload recovery; never return stale or foreign quote/address evidence. */
  async read(actor: Actor, draftId: string) {
    return this.db.$transaction(async (tx) => {
      await open(tx, this.env);
      const buyerId = await active(tx, actor),
        d = await ownedLock(tx, buyerId, draftId);
      if (d.orderId) return card(d);
      const c = await current(tx, this.env, buyerId, d),
        now = await dbNow(tx);
      if (!d.quoteId || !d.quoteExpiresAt || d.quoteExpiresAt <= now) {
        if (d.acceptedAt) throw stale();
        return card(d);
      }
      const evidence = accepted(this.env, c, d.quoteId, d.goodsMinor + d.feeMinor!, now);
      if (d.acceptedAt && !evidence.recipient) throw stale();
      return response(d, evidence);
    }, txOptions);
  }
  async cities(actor: Actor, draftId: string, query: unknown) {
    await this.db.$transaction(async (tx) => {
      await open(tx, this.env);
      await active(tx, actor);
    }, txOptions);
    return this.reader().cities(actor.sub, draftId, query);
  }
  async points(
    actor: Actor,
    draftId: string,
    city: unknown,
    query?: unknown,
    page?: unknown,
  ) {
    await this.db.$transaction(async (tx) => {
      await open(tx, this.env);
      await active(tx, actor);
    }, txOptions);
    return this.reader().points(actor.sub, draftId, city, query, page);
  }
  async quote(actor: Actor, draftId: string, destination: unknown) {
    const normalized = destinationInput(destination),
      generation = randomUUID(),
      reader = this.reader();
    await this.db.$transaction(async (tx) => {
      await open(tx, this.env);
      const buyerId = await active(tx, actor, true),
        d = await ownedLock(tx, buyerId, draftId);
      await current(tx, this.env, buyerId, d);
      if (d.acceptedAt) throw stale();
      // Generation invalidates previous estimate before network I/O; no stale request can win over a newer selection.
      await tx.marketCommercialDeliveryDraft.update({
        where: { id: d.id },
        data: {
          generation,
          quoteId: null,
          quote: Prisma.DbNull,
          feeMinor: null,
          quoteExpiresAt: null,
        },
      });
    }, txOptions);
    const estimate = await reader.quote(actor.sub, draftId, normalized); // network runs outside DB locks; port rechecks every lookup
    return this.db.$transaction(async (tx) => {
      await open(tx, this.env);
      const buyerId = await active(tx, actor, true),
        d = await ownedLock(tx, buyerId, draftId),
        now = await dbNow(tx);
      if (d.generation !== generation || d.acceptedAt) throw stale();
      const c = await current(tx, this.env, buyerId, d),
        e = estimateEvidence(estimate, c, now);
      if (hash(e.estimate.quote.binding.destination) !== hash(normalized))
        throw stale();
      const saved = await tx.marketCommercialDeliveryDraft.update({
        where: { id: d.id },
        data: {
          quoteId: generation,
          quote: seal(this.env, d, e),
          feeMinor: e.estimate.deliveryMinor,
          quoteExpiresAt: new Date(e.estimate.quote.expiresAt),
        },
      });
      return response(saved, e);
    }, txOptions);
  }
  async accept(actor: Actor, input: CommercialDeliveryAcceptance) {
    if (!exact(input, ['draftId', 'quoteId', 'quotedTotalMinor', 'recipient']))
      throw invalid();
    const recipient = commercialCdekContact(input.recipient);
    return this.db.$transaction(async (tx) => {
      await open(tx, this.env);
      const buyerId = await active(tx, actor, true),
        d = await ownedLock(tx, buyerId, input.draftId),
        now = await dbNow(tx),
        c = await current(tx, this.env, buyerId, d);
      const e = accepted(
        this.env,
        c,
        input.quoteId,
        input.quotedTotalMinor,
        now,
      );
      if (d.acceptedAt && (!e.recipient || hash(e.recipient) !== hash(recipient))) throw stale();
      const sealed = { ...e, recipient };
      // Buyer-owned draft only. Contact is fixed once written and never returned.
      const saved = d.acceptedAt
        ? d
        : await tx.marketCommercialDeliveryDraft.update({
            where: { id: d.id },
            data: { acceptedAt: now, quote: seal(this.env, d, sealed) },
          });
      return response(saved, sealed);
    }, txOptions);
  }
  /** Called inside the reservation transaction, before warehouse/product/SKU/inventory locks. No carrier call. */
  async claimForReserve(
    tx: Tx,
    actor: Actor,
    input: CommercialDeliverySelection,
  ): Promise<CommercialDeliveryClaim> {
    if (!exact(input, ['draftId', 'quoteId', 'quotedTotalMinor']))
      throw invalid();
    await open(tx, this.env);
    const buyerId = await active(tx, actor, true),
      d = await ownedLock(tx, buyerId, input.draftId);
    if (!d.acceptedAt || d.orderId) throw stale();
    const c = await current(tx, this.env, buyerId, d, true),
      now = await dbNow(tx),
      e = accepted(this.env, c, input.quoteId, input.quotedTotalMinor, now),
      destination = e.estimate.quote.binding.destination;
    if (!e.recipient) throw stale();
    return {
      draftId: d.id,
      quoteId: d.quoteId!,
      warehouseId: d.warehouseId,
      items: c.items,
      goodsMinor: d.goodsMinor,
      feeMinor: d.feeMinor!,
      totalMinor: e.estimate.totalMinor,
      locationLabel:
        destination.kind === 'PICKUP_POINT'
          ? `СДЭК · ПВЗ ${destination.pointCode}`
          : 'СДЭК · курьерская доставка',
      expiresAt: d.quoteExpiresAt!,
      evidence: e,
    };
  }
  /** Same transaction as order+stock journal creation. DB uniqueness disallows a second order for this draft. */
  async bindReserved(
    tx: Tx,
    actor: Actor,
    claim: CommercialDeliveryClaim,
    orderId: string,
  ) {
    const d = await ownedLock(tx, actor.sub, claim.draftId);
    if (
      d.orderId ||
      !d.acceptedAt ||
      d.quoteId !== claim.quoteId ||
      !d.quoteExpiresAt ||
      d.quoteExpiresAt <= (await dbNow(tx))
    )
      throw stale();
    const evidence = await this.boundEvidence(tx, d, orderId, 'reserve');
    if (hash(evidence) !== hash(claim.evidence)) throw stale();
    const saved = await tx.marketCommercialDeliveryDraft.updateMany({
      where: { id: d.id, orderId: null },
      data: { orderId },
    });
    if (saved.count !== 1) throw stale();
  }
  /** Payment must call inside its order-lock transaction; an accepted estimate is not a shipment or exact-address proof. */
  async requireReservedDelivery(tx: Tx, actor: Actor, orderId: string) {
    await open(tx, this.env);
    const d = await tx.marketCommercialDeliveryDraft.findUnique({
      where: { orderId },
    });
    if (
      !d ||
      d.ownerId !== actor.sub ||
      !d.acceptedAt ||
      !d.quoteExpiresAt ||
      d.quoteExpiresAt <= (await dbNow(tx))
    )
      throw stale();
    return this.boundEvidence(tx, d, orderId, 'payment');
  }
  /** Caller holds the order lock. A frozen accepted quote is validated at its
   * original acceptance time; the transport rechecks live terms before POST. */
  async requirePaidShipmentQuote(tx: Tx, orderId: string) {
    const d = await tx.marketCommercialDeliveryDraft.findUnique({ where: { orderId } });
    if (!d) throw stale();
    return this.boundEvidence(tx, d, orderId, 'shipment');
  }
  private async boundEvidence(
    tx: Tx,
    d: Draft,
    orderId: string,
    use: 'reserve' | 'payment' | 'shipment',
  ) {
    const order = await tx.marketCommercialOrder.findUnique({
      where: { id: orderId },
      select: {
        ownerId: true,
        warehouseId: true,
        receivingMethod: true,
        locationLabel: true,
        state: true,
        paidAt: true,
        createdAt: true,
        currency: true,
        goodsMinor: true,
        feeMinor: true,
        totalMinor: true,
        expiresAt: true,
        deliveryQuoteId: true,
        deliveryQuoteExpiresAt: true,
        lines: {
          select: {
            quantity: true,
            priceMinor: true,
            color: true,
            size: true,
            inventory: { select: { skuId: true, warehouseId: true } },
          },
        },
      },
    });
    const items = parseItems(d.basket),
      e = unseal(this.env, d);
    if (
      e.details.merchantFingerprint !== merchantFingerprint(this.env) ||
      !d.ownerId ||
      !d.quoteExpiresAt ||
      !d.acceptedAt || !e.recipient || d.quoteId !== d.generation
    )
      throw stale();
    const recipient = commercialCdekContact(e.recipient);
    const parcels: Parcel[] = [];
    for (const item of items) {
      const p = e.details.packages.find((row) => row.skuId === item.skuId);
      if (!p) throw stale();
      for (let i = 0; i < item.quantity; i++) parcels.push(p.parcel);
    }
    const port: CommercialDeliveryOrder = {
      environment: 'live',
      id: d.id,
      buyerId: d.ownerId,
      revision: d.sourceRevision,
      state: 'DRAFT',
      receivingMethod: 'CDEK',
      warehouseId: d.warehouseId,
      currency: 'RUB',
      goodsMinor: d.goodsMinor,
      until: d.expiresAt.getTime(),
      originCity: e.details.origin.cityCode,
      tariffs: e.details.tariffs,
      parcels,
    };
    const checked = estimateEvidence(
      e.estimate,
      { draft: d, items, details: e.details, port },
      use === 'shipment' ? d.acceptedAt : await dbNow(tx),
    );
    if (
      !e?.estimate ||
      e.estimate.proof !== 'ESTIMATE_ONLY' ||
      e.estimate.environment !== 'live' ||
      e.estimate.quote.scope.carrier !== 'CDEK' ||
      e.estimate.quote.scope.environment !== 'live' ||
      !order ||
      order.ownerId !== d.ownerId ||
      order.warehouseId !== d.warehouseId ||
      String(order.receivingMethod) !== 'COURIER' ||
      (use === 'shipment'
        ? order.state !== 'FUNDS_CONFIRMED' || !order.paidAt ||
          order.paidAt < order.createdAt ||
          order.createdAt < d.acceptedAt || d.orderId !== orderId
        : order.state !== 'HELD') ||
      order.deliveryQuoteId !== d.quoteId ||
      order.deliveryQuoteExpiresAt?.getTime() !== d.quoteExpiresAt?.getTime() ||
      order.currency !== 'RUB' ||
      order.goodsMinor !== d.goodsMinor ||
      order.feeMinor !== d.feeMinor ||
      order.totalMinor !== d.goodsMinor + d.feeMinor! ||
      d.quoteExpiresAt === null ||
      order.expiresAt > d.quoteExpiresAt ||
      (use === 'payment' && order.expiresAt <= (await dbNow(tx))) ||
      order.lines.length !== items.length ||
      items.some(
        (i) =>
          !order.lines.some(
            (l) =>
              l.inventory.skuId === i.skuId &&
              l.inventory.warehouseId === d.warehouseId &&
              l.quantity === i.quantity &&
              l.priceMinor === i.expectedPriceMinor &&
              l.color === (i.expectedColor ?? null) &&
              l.size === (i.expectedSize ?? null),
          ),
      )
    )
      throw stale();
    const destination = e.estimate.quote.binding.destination,
      label =
        destination.kind === 'PICKUP_POINT'
          ? `СДЭК · ПВЗ ${destination.pointCode}`
          : 'СДЭК · курьерская доставка';
    if (
      order.locationLabel !== label ||
      e.estimate.goodsMinor !== d.goodsMinor ||
      e.estimate.deliveryMinor !== d.feeMinor ||
      e.estimate.totalMinor !== order.totalMinor ||
      e.estimate.quote.totalKopecks !== d.feeMinor ||
      e.estimate.quote.expiresAt !== d.quoteExpiresAt.getTime()
    )
      throw stale();
    return { ...checked, recipient };
  }
}
