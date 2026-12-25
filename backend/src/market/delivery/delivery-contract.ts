/** Carrier data only: this boundary has no warehouse, order-writing or payment dependencies. */
export const MAX_QUOTE_LIFETIME_MS = 5 * 60_000;
export type CarrierScope = Readonly<{
  carrier: string;
  environment: 'sandbox' | 'live';
}>;
export type Destination =
  | Readonly<{ kind: 'PICKUP_POINT'; city: number; pointCode: string }>
  | Readonly<{ kind: 'COURIER'; city: number; address: string }>;
export type Parcel = Readonly<{
  grams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}>;
/** All inputs except destination come from the server, not from a checkout form. */
export type QuoteInput = Readonly<{
  checkoutRevision: string;
  originCity: number;
  tariffCode: number;
  destination: Destination;
  parcels: readonly Parcel[];
}>;
export type Point = Readonly<{ code: string; city: number; address: string }>;
export type DeliveryQuote = Readonly<{
  scope: CarrierScope;
  binding: QuoteInput;
  point?: Point;
  totalKopecks: number;
  currency: 'RUB';
  workingDays: Readonly<{ min: number; max: number }>;
  obtainedAt: number;
  expiresAt: number;
}>;
export type ShipmentBinding = Readonly<{
  providerId: string;
  sellerReference: string;
  trackingNumber: string;
}>;
export type Observation = Readonly<{
  state:
    | 'REGISTERED'
    | 'IN_TRANSIT'
    | 'AT_PICKUP'
    | 'DELIVERED'
    | 'NOT_DELIVERED'
    | 'UNKNOWN';
  timestamp: string;
  trackingNumber: string;
  rawStatus: string;
}>;
export interface DeliveryReader {
  quote(input: QuoteInput): Promise<DeliveryQuote>;
  pickupPoints(city: number, page?: number): Promise<readonly Point[]>;
  observe(binding: ShipmentBinding): Promise<Observation>;
}
export class DeliveryError extends Error {
  constructor(
    public readonly reason:
      | 'INPUT'
      | 'UNAVAILABLE'
      | 'INVALID_RESPONSE'
      | 'POINT_UNAVAILABLE'
      | 'BINDING'
      | 'STALE_QUOTE',
  ) {
    super(reason);
  }
}
export function integer(
  value: unknown,
  min: number,
  max: number,
): value is number {
  return (
    Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max
  );
}
export function clean(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value === value.trim() &&
    value.length <= max &&
    ![...value].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  );
}
export function snapshot(input: QuoteInput): QuoteInput {
  const d = input?.destination;
  if (
    !input ||
    !clean(input.checkoutRevision, 160) ||
    !integer(input.originCity, 1, 2147483647) ||
    !integer(input.tariffCode, 1, 2147483647) ||
    !integer(d?.city, 1, 2147483647) ||
    !Array.isArray(input.parcels) ||
    !input.parcels.length ||
    input.parcels.length > 100
  )
    throw new DeliveryError('INPUT');
  let destination: Destination;
  if (d.kind === 'PICKUP_POINT' && clean(d.pointCode, 50))
    destination = Object.freeze({
      kind: d.kind,
      city: d.city,
      pointCode: d.pointCode,
    });
  else if (d.kind === 'COURIER' && clean(d.address, 250))
    destination = Object.freeze({
      kind: d.kind,
      city: d.city,
      address: d.address,
    });
  else throw new DeliveryError('INPUT');
  const parcels = Object.freeze(
    input.parcels.map((p) => {
      if (
        !p ||
        !integer(p.grams, 1, 2_000_000) ||
        ![p.lengthCm, p.widthCm, p.heightCm].every((n) => integer(n, 1, 3000))
      )
        throw new DeliveryError('INPUT');
      return Object.freeze({
        grams: p.grams,
        lengthCm: p.lengthCm,
        widthCm: p.widthCm,
        heightCm: p.heightCm,
      });
    }),
  );
  return Object.freeze({
    checkoutRevision: input.checkoutRevision,
    originCity: input.originCity,
    tariffCode: input.tariffCode,
    destination,
    parcels,
  });
}
/** Use ONLY with a quote read from trusted server storage; never deserialize a browser-supplied quote as trusted. */
export function validateStoredQuote(
  quote: DeliveryQuote,
  current: QuoteInput,
  expected: CarrierScope,
  now: number,
): void {
  if (
    !quote?.scope ||
    quote.currency !== 'RUB' ||
    !integer(quote.totalKopecks, 0, Number.MAX_SAFE_INTEGER) ||
    quote.scope.carrier !== expected.carrier ||
    quote.scope.environment !== expected.environment ||
    JSON.stringify(snapshot(quote.binding)) !==
      JSON.stringify(snapshot(current))
  )
    throw new DeliveryError('BINDING');
  if (
    !Number.isSafeInteger(now) ||
    !Number.isSafeInteger(quote.obtainedAt) ||
    !Number.isSafeInteger(quote.expiresAt) ||
    quote.expiresAt <= quote.obtainedAt ||
    quote.expiresAt - quote.obtainedAt > MAX_QUOTE_LIFETIME_MS ||
    now < quote.obtainedAt ||
    now >= quote.expiresAt
  )
    throw new DeliveryError('STALE_QUOTE');
}

/** Optional CDEK direction indicators on different order representations. Missing optional flags do not paint a positive return as direct. */
export function hasReverseDirection(entity: Record<string,unknown>) {
  return ['is_return','is_reverse','is_client_return'].some(k=>entity[k]!=null && entity[k]!==false);
}
