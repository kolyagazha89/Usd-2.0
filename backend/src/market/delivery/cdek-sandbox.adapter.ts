import {
  clean,
  DeliveryError,
  integer,
  MAX_QUOTE_LIFETIME_MS,
  snapshot,
  type DeliveryQuote,
  type DeliveryReader,
  type Observation,
  type Point,
  type QuoteInput,
  type ShipmentBinding,
} from './delivery-contract';

import { boundedJson, CDEK_SANDBOX } from './cdek-sandbox-http';
const scope = Object.freeze({
  carrier: 'CDEK',
  environment: 'sandbox',
} as const);
type Json = Record<string, unknown>;
const obj = (v: unknown): v is Json =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
function bad(): never {
  throw new DeliveryError('INVALID_RESPONSE');
}
function point(v: unknown, city: number): Point | undefined {
  if (
    !obj(v) ||
    v.type !== 'PVZ' ||
    (Object.hasOwn(v, 'is_handout') && v.is_handout !== true) ||
    !obj(v.location) ||
    v.location.country_code !== 'RU' ||
    v.location.city_code !== city ||
    !clean(v.code, 50) ||
    !clean(v.location.address, 500)
  )
    return undefined;
  return Object.freeze({ code: v.code, city, address: v.location.address });
}
function currency(v: unknown): boolean {
  return v === 'RUB' || v === '1' || v === 1;
}
function kopecks(v: unknown): number {
  if (
    typeof v !== 'number' ||
    !Number.isFinite(v) ||
    !/^\d{1,8}(?:\.\d{1,2})?$/.test(String(v))
  )
    return bad();
  const [whole, part = ''] = String(v).split('.');
  return Number(whole) * 100 + Number(part.padEnd(2, '0'));
}
const statusMap: Readonly<Record<string, Observation['state']>> = Object.freeze(
  {
    CREATED: 'REGISTERED',
    ACCEPTED_AT_PICK_UP_POINT: 'AT_PICKUP',
    READY_FOR_SHIPMENT_IN_SENDER_CITY: 'IN_TRANSIT',
    READY_FOR_SHIPMENT_IN_TRANSIT_CITY: 'IN_TRANSIT',
    RECEIVED_AT_SENDER_WAREHOUSE: 'IN_TRANSIT',
    TAKEN_BY_TRANSPORTER_FROM_SENDER_CITY: 'IN_TRANSIT',
    ACCEPTED_AT_TRANSIT_WAREHOUSE: 'IN_TRANSIT',
    TAKEN_BY_TRANSPORTER_FROM_TRANSIT_CITY: 'IN_TRANSIT',
    SENT_TO_RECIPIENT_CITY: 'IN_TRANSIT',
    ARRIVED_AT_RECIPIENT_CITY: 'IN_TRANSIT',
    ACCEPTED_AT_RECIPIENT_CITY_WAREHOUSE: 'IN_TRANSIT',
    TAKEN_BY_COURIER: 'IN_TRANSIT',
    DELIVERED: 'DELIVERED',
    NOT_DELIVERED: 'NOT_DELIVERED',
  },
);
function isoTime(v: unknown): number {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2})$/.test(
      v,
    ) ||
    !Number.isFinite(Date.parse(v))
  )
    return bad();
  const y = Number(v.slice(0, 4)),
    m = Number(v.slice(5, 7)),
    d = Number(v.slice(8, 10));
  if (
    m < 1 ||
    m > 12 ||
    d < 1 ||
    d > new Date(Date.UTC(y, m, 0)).getUTCDate() ||
    Number(v.slice(11, 13)) > 23
  )
    return bad();
  return Date.parse(v);
}
function hasErrors(row: Json) {
  return (
    'error' in row ||
    ('errors' in row && (!Array.isArray(row.errors) || row.errors.length > 0))
  );
}
// Requests are a history of CREATE / UPDATE / DELETE / AUTH / GET operations (official SDK Dto/Request).
// A previously rejected update is not the result of reading the current shipment entity.
function verifyEnvelope(data: Json, readingOrder: boolean): void {
  if (hasErrors(data)) return bad();
  if (!('requests' in data)) return;
  if (!Array.isArray(data.requests) || data.requests.some((r) => !obj(r)))
    return bad();
  const rows = data.requests as Json[];
  if (!readingOrder) {
    if (
      rows.some(
        (r) =>
          hasErrors(r) || ['INVALID', 'REJECTED'].includes(String(r.state)),
      )
    )
      return bad();
    return;
  }
  if (
    rows.some(
      (r) =>
        !['CREATE', 'UPDATE', 'DELETE', 'AUTH', 'GET'].includes(String(r.type)),
    )
  )
    return bad();
  const reads = rows.filter((r) => r.type === 'GET');
  if (!reads.length) return; // Some valid order replies only include mutation history; the HTTP result/entity are still checked.
  const latest =
    reads.length === 1
      ? reads
      : reads
          .map((r) => ({ r, t: isoTime(r.date_time) }))
          .sort((a, b) => b.t - a.t)
          .filter((x, _i, list) => x.t === list[0].t)
          .map((x) => x.r);
  if (latest.some((r) => r.state !== 'SUCCESSFUL' || hasErrors(r)))
    return bad();
}
/** No endpoint override, public route, booking, label, webhook, or credentials in browser. */
export class CdekSandboxReader implements DeliveryReader {
  private readonly tariffs: ReadonlyMap<number, 'PICKUP_POINT' | 'COURIER'>;
  constructor(
    tariffs: readonly Readonly<{
      code: number;
      kind: 'PICKUP_POINT' | 'COURIER';
    }>[],
    private readonly token: () => Promise<string>,
    private readonly http: typeof fetch = fetch,
    private readonly clock: () => number = Date.now,
  ) {
    if (
      !Array.isArray(tariffs) ||
      tariffs.some(
        (t) =>
          !t ||
          !integer(t.code, 1, 2147483647) ||
          !['PICKUP_POINT', 'COURIER'].includes(t.kind),
      ) ||
      new Set(tariffs.map((t) => t.code)).size !== tariffs.length
    )
      throw new DeliveryError('INPUT');
    this.tariffs = new Map(tariffs.map((t) => [t.code, t.kind]));
  }
  private async request(path: string, body?: unknown): Promise<unknown> {
    try {
      const token = await this.token();
      if (!clean(token, 8192) || /\s/.test(token))
        throw new DeliveryError('UNAVAILABLE');
      const res = await this.http(`${CDEK_SANDBOX}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const data: unknown = await boundedJson(res, 2 * 1024 * 1024);
      if (obj(data)) verifyEnvelope(data, path.startsWith('/orders/'));
      return data;
    } catch (e) {
      if (e instanceof DeliveryError) throw e;
      throw new DeliveryError('UNAVAILABLE');
    }
  }
  private pointsPath(city: number, page: number, code?: string): string {
    return `/deliverypoints?${new URLSearchParams({ country_code: 'RU', city_code: String(city), type: 'PVZ', is_handout: 'true', size: '50', page: String(page), ...(code ? { code } : {}) })}`;
  }
  async pickupPoints(city: number, page = 0): Promise<readonly Point[]> {
    if (!integer(city, 1, 2147483647) || !integer(page, 0, 1000))
      throw new DeliveryError('INPUT');
    const data = await this.request(this.pointsPath(city, page));
    if (!Array.isArray(data)) return bad();
    return Object.freeze(
      data.map((v) => point(v, city)).filter((p): p is Point => !!p),
    );
  }
  async quote(input: QuoteInput): Promise<DeliveryQuote> {
    const binding = snapshot(input),
      d = binding.destination;
    if (this.tariffs.get(binding.tariffCode) !== d.kind)
      throw new DeliveryError('INPUT');
    let selected: Point | undefined;
    if (d.kind === 'PICKUP_POINT') {
      const data = await this.request(this.pointsPath(d.city, 0, d.pointCode));
      if (!Array.isArray(data)) return bad();
      const matching = data.filter((v) => obj(v) && v.code === d.pointCode);
      if (matching.length !== 1 || !(selected = point(matching[0], d.city)))
        throw new DeliveryError('POINT_UNAVAILABLE');
      const max = matching[0].weight_max,
        min = matching[0].weight_min;
      if (
        [min, max].some(
          (x) =>
            x != null &&
            (typeof x !== 'number' || !Number.isFinite(x) || x < 0),
        )
      )
        return bad();
      if (
        binding.parcels.some(
          (p) =>
            (max > 0 && p.grams > max * 1000) ||
            (min > 0 && p.grams <= min * 1000),
        )
      )
        throw new DeliveryError('POINT_UNAVAILABLE');
    }
    const obtainedAt = this.clock();
    const data = await this.request('/calculator/tariff', {
      type: 1,
      currency: 1,
      tariff_code: binding.tariffCode,
      from_location: { code: binding.originCity },
      to_location: {
        code: d.city,
        ...(d.kind === 'COURIER' ? { address: d.address } : {}),
      },
      packages: binding.parcels.map((p) => ({
        weight: p.grams,
        length: p.lengthCm,
        width: p.widthCm,
        height: p.heightCm,
      })),
    });
    if (
      !obj(data) ||
      !currency(data.currency) ||
      !integer(data.period_min, 0, 365) ||
      !integer(data.period_max, data.period_min, 365)
    )
      return bad();
    return Object.freeze({
      binding,
      scope,
      ...(selected ? { point: selected } : {}),
      totalKopecks: kopecks(data.total_sum),
      currency: 'RUB',
      workingDays: Object.freeze({
        min: data.period_min,
        max: data.period_max,
      }),
      obtainedAt,
      expiresAt: obtainedAt + MAX_QUOTE_LIFETIME_MS,
    });
  }
  async observe(binding: ShipmentBinding): Promise<Observation> {
    if (
      !binding ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(
        binding.providerId,
      ) ||
      !clean(binding.sellerReference, 100) ||
      !/^\d{5,24}$/.test(binding.trackingNumber)
    )
      throw new DeliveryError('INPUT');
    const data = await this.request(`/orders/${binding.providerId}`);
    if (!obj(data) || !obj(data.entity)) return bad();
    const e = data.entity;
    if (
      e.uuid !== binding.providerId ||
      e.number !== binding.sellerReference ||
      (e.is_return != null && e.is_return !== false) ||
      !(
        typeof e.cdek_number === 'string' ||
        integer(e.cdek_number, 1, Number.MAX_SAFE_INTEGER)
      ) ||
      String(e.cdek_number) !== binding.trackingNumber
    )
      throw new DeliveryError('BINDING');
    if (!Array.isArray(e.statuses) || !e.statuses.length) return bad();
    const sorted = e.statuses
      .map((v) => {
        if (!obj(v) || !clean(v.code, 96) || !/^[A-Z0-9_]+$/.test(v.code))
          return bad();
        return { code: v.code, at: isoTime(v.date_time) };
      })
      .sort((a, b) => b.at - a.at);
    if (
      sorted.some((s) => s.at === sorted[0].at && s.code !== sorted[0].code) ||
      sorted[0].at > this.clock() + 60_000
    )
      return bad();
    const s = sorted[0];
    return Object.freeze({
      state: Object.hasOwn(statusMap, s.code) ? statusMap[s.code] : 'UNKNOWN',
      timestamp: new Date(s.at).toISOString(),
      trackingNumber: binding.trackingNumber,
      rawStatus: s.code,
    });
  }
}
