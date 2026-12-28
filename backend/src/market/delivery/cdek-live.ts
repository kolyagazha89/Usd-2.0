import { createHash } from 'node:crypto';
import { boundedJson } from './cdek-sandbox-http';
import {
  clean,
  DeliveryError,
  integer,
  MAX_QUOTE_LIFETIME_MS,
  snapshot,
  type DeliveryQuote,
  type Destination,
  type Parcel,
  type Point,
  type QuoteInput,
} from './delivery-contract';

const endpoint = 'https://api.cdek.ru/v2';
const scope = Object.freeze({ carrier: 'CDEK', environment: 'live' } as const);
const providerPageSize = 100;
const maxProviderPages = 50;
const resultPageSize = 20;
const maxResponseBytes = 2 * 1024 * 1024;
type Env = Record<string, string | undefined>;
type Json = Record<string, unknown>;
type Mode = Destination['kind'];
const object = (v: unknown): v is Json =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const inputError = (): never => {
  throw new DeliveryError('INPUT');
};
const invalid = (): never => {
  throw new DeliveryError('INVALID_RESPONSE');
};
const unavailable = (): never => {
  throw new DeliveryError('UNAVAILABLE');
};
const bindingError = (): never => {
  throw new DeliveryError('BINDING');
};
const unavailablePoint = (): never => {
  throw new DeliveryError('POINT_UNAVAILABLE');
};
const identifier = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const pointCode = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9_-]{1,50}$/.test(v);
const safeText = (v: unknown, max: number): v is string =>
  clean(v, max) && !/[\p{Cc}\p{Cf}]/u.test(v);
const isCity = (v: unknown): v is number => integer(v, 1, 2147483647);
const normalizeQuery = (text: string) =>
  text
    .normalize('NFKC')
    .toLocaleLowerCase('ru')
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export type CommercialDeliveryOrder = Readonly<{
  // Must come from the commercial order lifecycle. Never use MarketSandboxCheckout as a source.
  environment: 'live';
  id: string;
  buyerId: string;
  revision: string;
  // DRAFT means no inventory reservation. HELD is the later authoritative order.
  state: 'DRAFT' | 'HELD';
  receivingMethod: 'CDEK';
  warehouseId: string;
  currency: 'RUB';
  goodsMinor: number;
  /** UTC milliseconds for authoritative expiration. */
  until: number;
  originCity: number;
  /** Contract-approved tariff codes for the shipping modes; NOT a browser selection. */
  tariffs: Readonly<Record<Mode, number>>;
  /** Measured server-side package data; no default parcel or browser-provided weights. */
  parcels: readonly Parcel[];
}>;
/** Common canonical digest for quote generation and later durable pre-checkout acceptance. */
export function commercialDeliverySource(row: CommercialDeliveryOrder): string {
  const normalized = snapshot({
    checkoutRevision: row.revision, originCity: row.originCity,
    tariffCode: row.tariffs.PICKUP_POINT,
    destination: {kind:'PICKUP_POINT',city:row.originCity,pointCode:'VALIDATE'},
    parcels: row.parcels,
  });
  return createHash('sha256').update(JSON.stringify([
    'USD-CDEK-commercial-v1', row.id, row.buyerId, row.warehouseId,
    row.revision, row.until, row.goodsMinor, normalized.originCity,
    {PICKUP_POINT:row.tariffs.PICKUP_POINT,COURIER:row.tariffs.COURIER}, normalized.parcels,
  ])).digest('hex');
}
export type CommercialDeliveryOrders = {
  /** Recheck seller's commercial feature permission, store pause, and legal launch state. */
  requireOpen(): Promise<void>;
  /** Authoritative actor-scoped lookup; do not implement against sandbox payment/hold tables. */
  owned(
    buyerId: string,
    orderId: string,
  ): Promise<CommercialDeliveryOrder | null>;
};
export type LiveCity = Readonly<{ code: number; label: string }>;
export type LivePoint = Point & Readonly<{ name?: string; workTime?: string }>;
export type LivePointPage = Readonly<{
  items: readonly LivePoint[];
  page: number;
  total: number;
  hasMore: boolean;
  compatibility: 'PHYSICAL_LIMITS_ONLY';
}>;
export type LiveDeliveryEstimate = Readonly<{
  environment: 'live';
  /** Calculator does not prove a validated street/house or exact office booking. */
  proof: 'ESTIMATE_ONLY';
  quote: DeliveryQuote & Readonly<{ scope: typeof scope }>;
  goodsMinor: number;
  deliveryMinor: number;
  totalMinor: number;
}>;
export interface LiveCdekDelivery {
  cities(
    buyerId: string,
    orderId: string,
    query: unknown,
  ): Promise<readonly LiveCity[]>;
  points(
    buyerId: string,
    orderId: string,
    city: unknown,
    query?: unknown,
    page?: unknown,
  ): Promise<LivePointPage>;
  quote(
    buyerId: string,
    orderId: string,
    destination: unknown,
  ): Promise<LiveDeliveryEstimate>;
}

function liveAllowed(env: Env): boolean {
  return (
    env.NODE_ENV === 'production' &&
    env.USD_MARKET_PILOT_ENABLED === 'true' &&
    env.USD_MARKET_STOCK_OPERATIONS_ENABLED === 'true' &&
    env.USD_MARKET_COMMERCIAL_ENABLED === 'true' &&
    env.USD_CDEK_LIVE_ENABLED === 'true' &&
    env.USD_SYNTHETIC_CANDIDATE !== 'true' &&
    env.USD_VENUE_LAN_MODE !== 'true' &&
    env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED !== 'true' &&
    env.USD_CDEK_ORDER_PREVIEW !== 'true' &&
    env.USD_CDEK_LIVE_BASE_URL === undefined &&
    env.USD_CDEK_LIVE_TOKEN === undefined
  );
}
function hasProviderErrors(v: Json): boolean {
  return (
    Object.hasOwn(v, 'error') ||
    (v.errors != null && (!Array.isArray(v.errors) || v.errors.length > 0))
  );
}
function list(v: unknown, maximum: number, allowSingleObject = false): Json[] {
  const values = allowSingleObject && object(v) ? [v] : v;
  if (
    !Array.isArray(values) ||
    values.length > maximum ||
    values.some((row) => !object(row) || hasProviderErrors(row))
  )
    return invalid();
  return values as Json[];
}
function kopecks(v: unknown): number {
  if (
    typeof v !== 'number' ||
    !Number.isFinite(v) ||
    !/^\d{1,8}(?:\.\d{1,2})?$/.test(String(v))
  )
    return invalid();
  const [whole, fraction = ''] = String(v).split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}
export function destinationInput(input: unknown): Destination {
  if (!object(input) || !isCity(input.city)) return inputError();
  if (
    input.kind === 'PICKUP_POINT' &&
    pointCode(input.pointCode) &&
    Object.keys(input).length === 3 &&
    Object.hasOwn(input, 'pointCode')
  ) {
    return Object.freeze({
      kind: input.kind,
      city: input.city,
      pointCode: input.pointCode,
    });
  }
  if (
    input.kind === 'COURIER' &&
    typeof input.address === 'string' &&
    input.address.length <= 250 &&
    !/[\p{Cc}\p{Cf}]/u.test(input.address) &&
    Object.keys(input).length === 3 &&
    Object.hasOwn(input, 'address')
  ) {
    const address = input.address.normalize('NFKC').trim().replace(/ +/g, ' ');
    // A city or street alone is not deliverable. This is format validation, NOT geocoding.
    if (
      safeText(address, 250) &&
      address.length >= 5 &&
      /\p{L}/u.test(address) &&
      /\d/u.test(address) &&
      !/https?:|@|[<>]/iu.test(address)
    ) {
      return Object.freeze({ kind: input.kind, city: input.city, address });
    }
  }
  return inputError();
}
function queryInput(value: unknown, citySearch = false): string {
  if (
    typeof value !== 'string' ||
    value.length > (citySearch ? 80 : 160) ||
    /[\p{Cc}\p{Cf}]/u.test(value)
  )
    return inputError();
  const query = value.normalize('NFKC').trim().replace(/ +/g, ' ');
  if (
    query.length > (citySearch ? 80 : 160) ||
    (citySearch && (query.length < 2 || !/\p{L}/u.test(query)))
  )
    return inputError();
  return query;
}

/** Never expose provider credentials, URLs, response body or exception text. */
export function createLiveCdekTransport(
  env: Env,
  requireOpen: () => Promise<void>,
  http: typeof fetch,
  clock: () => number,
) {
  const clientId = env.USD_CDEK_LIVE_CLIENT_ID,
    secret = env.USD_CDEK_LIVE_CLIENT_SECRET;
  if (!liveAllowed(env) || !safeText(clientId, 256) || !safeText(secret, 1024))
    return null;
  let cache: { token: string; until: number } | undefined;
  let grantFlight: Promise<string> | undefined;
  let pending = 0;
  async function gate() {
    // Changed or removed credentials require a new factory; never reuse an old grant after rotation.
    if (
      !liveAllowed(env) ||
      env.USD_CDEK_LIVE_CLIENT_ID !== clientId ||
      env.USD_CDEK_LIVE_CLIENT_SECRET !== secret
    )
      return unavailable();
    try {
      await requireOpen();
    } catch (e) {
      if (e instanceof DeliveryError) throw e;
      return unavailable();
    }
  }
  async function wire(
    path: string,
    init: RequestInit,
    maxBytes: number,
    expectedStatus = 200,
    mutation = false,
    pdf = false,
  ): Promise<unknown> {
    await gate();
    if (mutation && env.USD_CDEK_LIVE_SHIPMENTS_ENABLED !== 'true')
      return unavailable();
    if (pending >= 8) return unavailable();
    pending++;
    try {
      const res = await http(endpoint + path, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.any([
          AbortSignal.timeout(6000),
          ...(init.signal ? [init.signal] : []),
        ]),
      });
      if (res.status === 401) cache = undefined;
      if (
        res.status !== expectedStatus ||
        res.redirected ||
        (res.url && res.url !== endpoint + path)
      ) {
        await res.body?.cancel();
        return unavailable();
      }
      if (pdf) {
        if (
          res.headers
            .get('content-type')
            ?.split(';')[0]
            .trim()
            .toLowerCase() !== 'application/pdf'
        ) {
          await res.body?.cancel();
          return invalid();
        }
        const body = res.body?.getReader();
        if (!body) return invalid();
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
          for (;;) {
            const next = await body.read();
            if (next.done) break;
            size += next.value.length;
            if (size > maxBytes) {
              await body.cancel();
              return invalid();
            }
            chunks.push(next.value);
          }
        } finally {
          body.releaseLock();
        }
        const bytes = Buffer.concat(chunks);
        if (
          !/^%PDF-\d\.\d/.test(bytes.subarray(0, 8).toString('ascii')) ||
          !/%%EOF[\t\n\r ]*$/.test(bytes.subarray(-128).toString('latin1'))
        )
          return invalid();
        await gate();
        return bytes;
      }
      if (
        !/^(application\/json)(?:\s*;|$)/i.test(
          res.headers.get('content-type') ?? '',
        )
      ) {
        await res.body?.cancel();
        return invalid();
      }
      try {
        const data = await boundedJson(res, maxBytes);
        await gate();
        if (object(data) && hasProviderErrors(data)) return invalid();
        return data;
      } catch (e) {
        if (e instanceof SyntaxError) return invalid();
        throw e;
      }
    } catch (e) {
      // Deliberately never preserve low-level errors or logged request options.
      if (e instanceof DeliveryError) throw e;
      return unavailable();
    } finally {
      pending--;
    }
  }
  async function grant() {
    const start = clock();
    const data = await wire(
      '/oauth/token',
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: clientId!,
          client_secret: secret!,
        }),
      },
      32768,
    );
    if (
      !object(data) ||
      !safeText(data.access_token, 8192) ||
      /\s/.test(data.access_token) ||
      typeof data.token_type !== 'string' ||
      data.token_type.toLowerCase() !== 'bearer' ||
      !integer(data.expires_in, 1, 366 * 86400)
    )
      return invalid();
    cache = {
      token: data.access_token,
      until: start + Math.max(0, data.expires_in - 30) * 1000,
    };
    return data.access_token;
  }
  async function token() {
    await gate();
    if (cache && clock() < cache.until) return cache.token;
    grantFlight ??= grant().finally(() => {
      grantFlight = undefined;
    });
    return grantFlight;
  }
  // Request paths are selected internally, not passed from a route or provider-returned URL.
  async function request(
    path:
      | '/location/suggest/cities'
      | '/location/cities'
      | '/deliverypoints'
      | '/calculator/tariff',
    query: Record<string, string> = {},
    body?: object,
    signal?: AbortSignal,
  ) {
    if (
      ![
        '/location/suggest/cities',
        '/location/cities',
        '/deliverypoints',
        '/calculator/tariff',
      ].includes(path) ||
      (path === '/calculator/tariff') !== (body !== undefined)
    )
      return inputError();
    const auth = await token();
    const search = new URLSearchParams(query);
    return wire(
      path + (search.size ? '?' + search.toString() : ''),
      {
        method: body === undefined ? 'GET' : 'POST',
        signal,
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + auth,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      maxResponseBytes,
    );
  }
  // Internal server-only shipment transport. All paths are fixed and identifiers are validated;
  // no raw provider URL is ever followed. The service consuming it must first claim a durable intent.
  const uuid = (value: string) =>
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
  async function shipmentRead(
    kind: 'reference' | 'shipment' | 'waybill' | 'barcode',
    value: string,
  ) {
    if (
      kind === 'reference' ? !/^USDL-[a-f0-9]{32}$/.test(value) : !uuid(value)
    )
      return inputError();
    const path =
      kind === 'reference'
        ? '/orders?' + new URLSearchParams({ im_number: value })
        : kind === 'shipment'
          ? '/orders/' + value
          : kind === 'waybill'
            ? '/print/orders/' + value
            : kind === 'barcode'
              ? '/print/barcodes/' + value
              : inputError();
    const auth = await token();
    return wire(
      path,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + auth,
        },
      },
      maxResponseBytes,
    );
  }
  async function shipmentWrite(
    kind: 'create' | 'waybill' | 'barcode' | 'cancel' | 'refusal' | 'clientReturn',
    body: object | string,
    target?: string,
  ) {
    if (env.USD_CDEK_LIVE_SHIPMENTS_ENABLED !== 'true') return unavailable();
    const path =
      kind === 'create' ? '/orders'
      : kind === 'waybill' ? '/print/orders'
      : kind === 'barcode' ? '/print/barcodes'
      : kind === 'cancel' && typeof body === 'string' && uuid(body) ? '/orders/' + body
      : kind === 'refusal' && typeof body === 'string' && uuid(body) ? '/orders/' + body + '/refusal'
      : kind === 'clientReturn' && target && uuid(target) && object(body) &&
        Object.keys(body).length === 1 && integer(body.tariff_code,1,2147483647)
        ? '/orders/' + target + '/clientReturn' : inputError();
    const auth = await token(), bodyless=kind==='cancel'||kind==='refusal';
    return wire(
      path,
      {
        method: kind === 'cancel' ? 'DELETE' : 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + auth,
          ...(bodyless ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(bodyless ? {} : { body: JSON.stringify(body) }),
      },
      maxResponseBytes,
      202,
      true,
    );
  }
  async function documentPdf(
    kind: 'waybill' | 'barcode',
    doc: string,
  ): Promise<Buffer> {
    if (!uuid(doc) || !['waybill', 'barcode'].includes(kind))
      return inputError();
    const auth = await token();
    const result = await wire(
      (kind === 'waybill' ? '/print/orders/' : '/print/barcodes/') +
        doc +
        '.pdf',
      {
        method: 'GET',
        headers: { Accept: 'application/pdf', Authorization: 'Bearer ' + auth },
      },
      maxResponseBytes,
      200,
      false,
      true,
    );
    if (!Buffer.isBuffer(result)) return invalid();
    return result;
  }
  return { gate, request, shipmentRead, shipmentWrite, documentPdf };
}

type PointRecord = Readonly<{
  point: LivePoint;
  kgMin?: number;
  kgMax?: number;
  lengthMax?: number;
  widthMax?: number;
  heightMax?: number;
}>;
function limit(v: unknown): number | undefined {
  if (v == null || v === 0) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1_000_000)
    return invalid();
  return v;
}
function office(raw: Json, city: number): PointRecord | undefined {
  if (
    !pointCode(raw.code) ||
    !object(raw.location) ||
    raw.location.country_code !== 'RU' ||
    raw.location.city_code !== city ||
    !safeText(raw.location.address, 500)
  )
    return undefined;
  if (
    raw.type !== 'PVZ' ||
    raw.is_handout !== true ||
    (raw.status != null && raw.status !== 'ACTIVE')
  )
    return undefined;
  const point: LivePoint = Object.freeze({
    code: raw.code,
    city,
    address: raw.location.address,
    ...(safeText(raw.name, 250) ? { name: raw.name } : {}),
    ...(safeText(raw.work_time, 250) ? { workTime: raw.work_time } : {}),
  });
  return Object.freeze({
    point,
    kgMin: limit(raw.weight_min),
    kgMax: limit(raw.weight_max),
    lengthMax: limit(raw.length_max),
    widthMax: limit(raw.width_max),
    heightMax: limit(raw.height_max),
  });
}
function fits(record: PointRecord, parcels: readonly Parcel[]): boolean {
  return parcels.every(
    (p) =>
      !(record.kgMin && p.grams < record.kgMin * 1000) &&
      !(record.kgMax && p.grams > record.kgMax * 1000) &&
      !(record.lengthMax && p.lengthCm > record.lengthMax) &&
      !(record.widthMax && p.widthCm > record.widthMax) &&
      !(record.heightMax && p.heightCm > record.heightMax),
  );
}
function pointsParams(city: number, page: number, code?: string) {
  return {
    country_code: 'RU',
    city_code: String(city),
    type: 'PVZ',
    is_handout: 'true',
    size: String(providerPageSize),
    page: String(page),
    ...(code ? { code } : {}),
  };
}

/** A read/quote-only production adapter. No transport route to create a shipment or charge. Not registered in the sandbox module. */
export function createLiveCdekDelivery(
  orders: CommercialDeliveryOrders,
  env: Env = process.env,
  http: typeof fetch = fetch,
  clock: () => number = Date.now,
): LiveCdekDelivery | null {
  const transport = createLiveCdekTransport(
    env,
    () => orders.requireOpen(),
    http,
    clock,
  );
  if (!transport) return null;
  const tx = transport;
  type Context = {
    source: string;
    goodsMinor: number;
    until: number;
    originCity: number;
    tariffs: Readonly<Record<Mode, number>>;
    parcels: readonly Parcel[];
  };
  async function context(actor: string, id: string): Promise<Context> {
    if (!identifier(actor) || !identifier(id)) return inputError();
    await tx.gate();
    const row = await orders.owned(actor, id);
    if (
      !row ||
      row.id !== id ||
      row.buyerId !== actor ||
      row.environment !== 'live' ||
      (row.state !== 'HELD' && row.state !== 'DRAFT') ||
      row.receivingMethod !== 'CDEK' ||
      row.currency !== 'RUB' ||
      !identifier(row.warehouseId) ||
      !safeText(row.revision, 160) ||
      !isCity(row.originCity) ||
      !integer(row.goodsMinor, 1, 100_000_000) ||
      !integer(row.until, 1, Number.MAX_SAFE_INTEGER) ||
      row.until <= clock() ||
      !row.tariffs ||
      !isCity(row.tariffs.PICKUP_POINT) ||
      !isCity(row.tariffs.COURIER) ||
      row.tariffs.PICKUP_POINT === row.tariffs.COURIER
    )
      return bindingError();
    // Reuse the validated frozen parcel projection so caller/provider cannot mutate the in-flight binding.
    const normalized = snapshot({
      checkoutRevision: row.revision,
      originCity: row.originCity,
      tariffCode: row.tariffs.PICKUP_POINT,
      destination: {
        kind: 'PICKUP_POINT',
        city: row.originCity,
        pointCode: 'VALIDATE',
      },
      parcels: row.parcels,
    });
    const tariffs = Object.freeze({
      PICKUP_POINT: row.tariffs.PICKUP_POINT,
      COURIER: row.tariffs.COURIER,
    });
    const source = commercialDeliverySource(row);
    return {
      source,
      goodsMinor: row.goodsMinor,
      until: row.until,
      originCity: normalized.originCity,
      tariffs,
      parcels: normalized.parcels,
    };
  }
  async function assertCurrent(actor: string, id: string, before: Context) {
    const after = await context(actor, id);
    if (after.source !== before.source) return bindingError();
    await tx.gate();
  }
  const inFlight = new Set<string>();
  async function forOrder<T>(
    actor: string,
    id: string,
    task: (current: Context) => Promise<T>,
  ): Promise<T> {
    if (!identifier(actor) || !identifier(id)) return inputError();
    if (inFlight.has(id) || inFlight.size >= 24) return unavailable();
    inFlight.add(id);
    try {
      const before = await context(actor, id);
      const result = await task(before);
      await assertCurrent(actor, id, before);
      return result;
    } finally {
      inFlight.delete(id);
    }
  }
  async function verifyCity(city: number) {
    const found = list(
      await tx.request('/location/cities', {
        country_codes: 'RU',
        code: String(city),
        size: '2',
        page: '0',
      }),
      2,
      true,
    );
    if (
      found.length !== 1 ||
      found[0].code !== city ||
      found[0].country_code !== 'RU' ||
      !safeText(found[0].city, 250)
    )
      return bindingError();
  }
  // Full city address search. CDEK has no address-string office filter; never report no results on the first provider page.
  // Limit memory, provider quota and time. A truncated enumeration is unavailable, not an empty/complete list.
  const cityCache = new Map<
    number,
    { records: readonly PointRecord[]; until: number }
  >();
  const cityFlights = new Map<number, Promise<readonly PointRecord[]>>();
  async function loadCity(city: number): Promise<readonly PointRecord[]> {
    const deadline = AbortSignal.timeout(15000);
    const records: PointRecord[] = [],
      seen = new Set<string>();
    for (let page = 0; page < maxProviderPages; page++) {
      if (deadline.aborted) return unavailable();
      const raw = list(
        await tx.request(
          '/deliverypoints',
          pointsParams(city, page),
          undefined,
          deadline,
        ),
        providerPageSize,
        true,
      );
      for (const row of raw) {
        // If a server broke its city/page contract, avoid claiming a complete filtered result.
        if (!pointCode(row.code) || seen.has(row.code)) return invalid();
        seen.add(row.code);
        if (
          !object(row.location) ||
          row.location.city_code !== city ||
          row.location.country_code !== 'RU'
        )
          return invalid();
        const parsed = office(row, city);
        if (
          !parsed &&
          row.type === 'PVZ' &&
          row.is_handout === true &&
          (row.status == null || row.status === 'ACTIVE')
        )
          return invalid();
        if (parsed) records.push(parsed);
      }
      if (raw.length < providerPageSize) {
        if (deadline.aborted) return unavailable();
        return Object.freeze(records);
      }
    }
    return unavailable();
  }
  async function cityOfficeRecords(
    city: number,
  ): Promise<readonly PointRecord[]> {
    await tx.gate();
    const old = cityCache.get(city);
    if (old && old.until > clock()) return old.records;
    let active = cityFlights.get(city);
    if (!active) {
      if (cityFlights.size >= 4) return unavailable();
      active = loadCity(city)
        .then((records) => {
          cityCache.delete(city);
          while (cityCache.size >= 8)
            cityCache.delete(cityCache.keys().next().value!);
          cityCache.set(city, { records, until: clock() + 5 * 60_000 });
          return records;
        })
        .finally(() => {
          cityFlights.delete(city);
        });
      cityFlights.set(city, active);
    }
    return active;
  }
  async function exactPoint(
    city: number,
    code: string,
    parcels: readonly Parcel[],
  ) {
    const rows = list(
      await tx.request('/deliverypoints', pointsParams(city, 0, code)),
      providerPageSize,
      true,
    );
    if (rows.length !== 1 || rows[0].code !== code) return unavailablePoint();
    const record = office(rows[0], city);
    if (!record || !fits(record, parcels)) return unavailablePoint();
    return record.point;
  }
  return Object.freeze({
    async cities(actor: string, id: string, rawQuery: unknown) {
      const name = queryInput(rawQuery, true);
      return forOrder(actor, id, async () => {
        const suggestions = list(
          await tx.request('/location/suggest/cities', {
            name,
            country_code: 'RU',
          }),
          500,
          true,
        );
        const cities: LiveCity[] = [];
        const seen = new Set<number>();
        for (const row of suggestions) {
          if (
            !isCity(row.code) ||
            row.country_code !== 'RU' ||
            !safeText(row.full_name, 500) ||
            seen.has(row.code)
          )
            return invalid();
          seen.add(row.code);
          cities.push(Object.freeze({ code: row.code, label: row.full_name }));
        }
        // Preserve the carrier's relevance ranking and cap public search responses.
        return Object.freeze(cities.slice(0, 30));
      });
    },
    async points(
      actor: string,
      id: string,
      city: unknown,
      rawQuery: unknown = '',
      page: unknown = 0,
    ) {
      if (!isCity(city) || !integer(page, 0, 250)) return inputError();
      const query = normalizeQuery(queryInput(rawQuery));
      return forOrder(actor, id, async (source) => {
        await verifyCity(city);
        const words = query.split(' ').filter(Boolean);
        const records = (await cityOfficeRecords(city)).filter(
          (row) =>
            fits(row, source.parcels) &&
            words.every((word) =>
              normalizeQuery(
                [row.point.address, row.point.name, row.point.code]
                  .filter(Boolean)
                  .join(' '),
              ).includes(word),
            ),
        );
        const ordered = records
          .map((row) => row.point)
          .sort(
            (a, b) =>
              a.address.localeCompare(b.address, 'ru', { numeric: true }) ||
              a.code.localeCompare(b.code),
          );
        const start = page * resultPageSize;
        return Object.freeze({
          page,
          items: Object.freeze(ordered.slice(start, start + resultPageSize)),
          total: ordered.length,
          hasMore: start + resultPageSize < ordered.length,
          compatibility: 'PHYSICAL_LIMITS_ONLY' as const,
        });
      });
    },
    async quote(actor: string, id: string, rawDestination: unknown) {
      const destination = destinationInput(rawDestination);
      return forOrder(actor, id, async (source) => {
        await verifyCity(destination.city);
        const parcelSnapshot = source.parcels;
        const selected =
          destination.kind === 'PICKUP_POINT'
            ? await exactPoint(
                destination.city,
                destination.pointCode,
                parcelSnapshot,
              )
            : undefined;
        const binding: QuoteInput = snapshot({
          checkoutRevision: source.source,
          originCity: source.originCity,
          tariffCode: source.tariffs[destination.kind],
          destination,
          parcels: parcelSnapshot,
        });
        // The buyer may have cancelled while the public city/office lookup ran. Recheck before
        // transmitting a delivery address (or requesting a new price) to the real carrier.
        await assertCurrent(actor, id, source);
        const obtainedAt = clock();
        const raw = await tx.request(
          '/calculator/tariff',
          {},
          {
            type: 1,
            currency: 1,
            tariff_code: binding.tariffCode,
            from_location: { code: binding.originCity },
            to_location: {
              code: destination.city,
              ...(destination.kind === 'COURIER'
                ? { address: destination.address }
                : {}),
            },
            ...(selected ? { delivery_point: selected.code } : {}),
            packages: binding.parcels.map((p) => ({
              weight: p.grams,
              length: p.lengthCm,
              width: p.widthCm,
              height: p.heightCm,
            })),
          },
        );
        if (
          !object(raw) ||
          !['RUB', '1', 1].includes(raw.currency as string | number) ||
          !integer(raw.period_min, 0, 365) ||
          !integer(raw.period_max, raw.period_min, 365) ||
          (raw.warnings != null &&
            (!Array.isArray(raw.warnings) || raw.warnings.length > 0)) ||
          (raw.delivery_point != null && raw.delivery_point !== selected?.code)
        )
          return invalid();
        const deliveryMinor = kopecks(raw.total_sum);
        if (
          raw.delivery_sum != null &&
          kopecks(raw.delivery_sum) > deliveryMinor
        )
          return invalid();
        // Re-read the office to reject a move/closure or package incompatibility during calculation.
        if (
          selected &&
          (destination.kind !== 'PICKUP_POINT' ||
            (await exactPoint(destination.city, selected.code, parcelSnapshot))
              .address !== selected.address)
        )
          return unavailablePoint();
        const expiresAt = Math.min(
          source.until,
          obtainedAt + MAX_QUOTE_LIFETIME_MS,
        );
        if (
          !integer(obtainedAt, 1, Number.MAX_SAFE_INTEGER) ||
          expiresAt <= clock()
        )
          throw new DeliveryError('STALE_QUOTE');
        const totalMinor = source.goodsMinor + deliveryMinor;
        if (!integer(totalMinor, 1, 100_100_000)) return invalid();
        const quote = Object.freeze({
          scope,
          binding,
          currency: 'RUB' as const,
          ...(selected ? { point: selected } : {}),
          totalKopecks: deliveryMinor,
          workingDays: Object.freeze({
            min: raw.period_min,
            max: raw.period_max,
          }),
          obtainedAt,
          expiresAt,
        });
        // The official calculator can substitute a PVZ and does not echo the destination;
        // it does not validate a house-level address either. This is deliberately an estimate, never payment/dispatch authority.
        return Object.freeze({
          environment: 'live' as const,
          proof: 'ESTIMATE_ONLY' as const,
          quote,
          goodsMinor: source.goodsMinor,
          deliveryMinor,
          totalMinor,
        });
      });
    },
  });
}
