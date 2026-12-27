import { CDEK_SANDBOX, boundedJson } from './cdek-sandbox-http';
import {
  clean, hasReverseDirection,
  DeliveryError,
  integer,
  snapshot,
  type QuoteInput,
} from './delivery-contract';

const syntheticContact = (name: string) => ({
  name,
  phones: [{ number: '+70000000000' }],
});
const uuid = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const object = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const hasErrors = (row: Record<string, unknown>) =>
  Boolean(row.error) ||
  (Object.hasOwn(row, 'errors') && (!Array.isArray(row.errors) || row.errors.length > 0));
const fail = (
  reason:
    | 'INPUT'
    | 'INVALID_RESPONSE'
    | 'BINDING'
    | 'UNAVAILABLE' = 'INVALID_RESPONSE',
): never => {
  throw new DeliveryError(reason);
};
export type ShipmentLine = {
  skuId: string;
  quantity: number;
  priceMinor: number;
  inventoryId: string;
};
export type ShipmentPacking = {
  originPoint: string;
  netGramsBySku: Readonly<Record<string, number>>;
};
/** Binding and item order come from the immutable paid checkout. No buyer-provided address, phone, title or collection amount. */
export function shipmentRequest(
  reference: string,
  binding: QuoteInput,
  lines: readonly ShipmentLine[],
  packing: ShipmentPacking,
) {
  const q = snapshot(binding);
  if (!/^USDT-[a-f0-9]{32}$/.test(reference) || !clean(packing.originPoint, 50))
    throw new DeliveryError('INPUT');
  let n = 0;
  const packages = [...lines]
    .sort((a, b) => (a.inventoryId < b.inventoryId ? -1 : 1))
    .flatMap((l) => {
      const net = Object.hasOwn(packing.netGramsBySku, l.skuId)
        ? packing.netGramsBySku[l.skuId]
        : 0;
      if (
        !clean(l.skuId, 128) ||
        !integer(l.quantity, 1, 25) ||
        !integer(l.priceMinor, 1, 10000000) ||
        !integer(net, 1, 2000000)
      )
        throw new DeliveryError('INPUT');
      return Array.from({ length: l.quantity }, () => {
        const p = q.parcels[n++];
        if (!p || net > p.grams) throw new DeliveryError('INPUT');
        return {
          number: 'PKG-' + n,
          weight: p.grams,
          length: p.lengthCm,
          width: p.widthCm,
          height: p.heightCm,
          items: [
            {
              name: 'USD SANDBOX TEST ITEM',
              ware_key: l.skuId,
              cost: l.priceMinor / 100,
              payment: { value: 0 },
              weight: net,
              amount: 1,
            },
          ],
        };
      });
    });
  if (!packages.length || packages.length !== q.parcels.length)
    throw new DeliveryError('INPUT');
  return {
    type: 1,
    number: reference,
    tariff_code: q.tariffCode,
    shipment_point: packing.originPoint,
    sender: syntheticContact('USD SANDBOX SENDER'),
    recipient: syntheticContact('USD SANDBOX RECIPIENT'),
    delivery_recipient_cost: { value: 0 },
    items_cost_currency: 'RUB',
    recipient_currency: 'RUB',
    ...(q.destination.kind === 'PICKUP_POINT'
      ? { delivery_point: q.destination.pointCode }
      : {
          to_location: {
            code: q.destination.city,
            address: q.destination.address,
          },
        }),
    packages,
  };
}
export type ShipmentRequest = ReturnType<typeof shipmentRequest>;
export type Acknowledgement = { providerId: string };
export type VerifiedShipment = {
  providerId: string;
  trackingNumber: string;
  carrierState:
    | 'REGISTERED'
    | 'AT_PICKUP'
    | 'IN_TRANSIT'
    | 'DELIVERED'
    | 'NOT_DELIVERED'
    | 'UNKNOWN';
  carrierStatus: string;
  observedAt: Date;
};
export type ShipmentLookup = Acknowledgement & { trackingNumber?: string };
export interface CarrierDispatch {
  submit(request: ShipmentRequest): Promise<Acknowledgement>;
  lookupByReference(request: ShipmentRequest): Promise<ShipmentLookup>;
  verify(
    request: ShipmentRequest,
    providerId: string,
  ): Promise<VerifiedShipment>;
}

const inTransit = new Set([
  'READY_FOR_SHIPMENT_IN_SENDER_CITY',
  'READY_FOR_SHIPMENT_IN_TRANSIT_CITY',
  'RECEIVED_AT_SENDER_WAREHOUSE',
  'TAKEN_BY_TRANSPORTER_FROM_SENDER_CITY',
  'ACCEPTED_AT_TRANSIT_WAREHOUSE',
  'TAKEN_BY_TRANSPORTER_FROM_TRANSIT_CITY',
  'SENT_TO_RECIPIENT_CITY',
  'ARRIVED_AT_RECIPIENT_CITY',
  'ACCEPTED_AT_RECIPIENT_CITY_WAREHOUSE',
  'TAKEN_BY_COURIER',
]);
function trackingState(raw: string): VerifiedShipment['carrierState'] {
  if (raw === 'CREATED') return 'REGISTERED';
  if (raw === 'ACCEPTED_AT_PICK_UP_POINT') return 'AT_PICKUP';
  if (raw === 'DELIVERED' || raw === 'NOT_DELIVERED') return raw;
  return inTransit.has(raw) ? 'IN_TRANSIT' : 'UNKNOWN';
}
function carrierTrackingNumber(raw: unknown) {
  const number = typeof raw === 'string'
    ? raw
    : integer(raw, 1, Number.MAX_SAFE_INTEGER) ? String(raw) : '';
  return /^\d{5,24}$/.test(number) ? number : undefined;
}
function exactEntity(
  data: unknown,
  request: ShipmentRequest,
  id: string,
  now: number,
): VerifiedShipment {
  if (
    !object(data) ||
    !object(data.entity) ||
    !Array.isArray(data.requests) ||
    hasErrors(data) ||
    data.requests.some((r: unknown) => !object(r) || !clean(r.type, 96) || !clean(r.state, 96))
  )
    return fail();
  const e = data.entity;
  if (
    e.uuid !== id ||
    e.number !== request.number ||
    e.type !== 1 ||
    e.is_return !== false || hasReverseDirection(e) ||
    e.tariff_code !== request.tariff_code ||
    e.shipment_point !== request.shipment_point ||
    e.delivery_recipient_cost?.value !== 0
  )
    return fail('BINDING');
  if (
    'delivery_point' in request
      ? e.delivery_point !== request.delivery_point
      : !!e.delivery_point ||
        e.to_location?.code !== request.to_location.code ||
        e.to_location?.address !== request.to_location.address
  )
    return fail('BINDING');
  if (
    !Array.isArray(e.packages) ||
    e.packages.length !== request.packages.length
  )
    return fail('BINDING');
  for (const p of request.packages) {
    const found = e.packages.filter(
      (x: unknown) => object(x) && x.number === p.number,
    );
    if (found.length !== 1) return fail('BINDING');
    const actual = found[0],
      item = actual.items?.[0],
      original = p.items[0];
    if (
      actual.weight !== p.weight ||
      actual.length !== p.length ||
      actual.width !== p.width ||
      actual.height !== p.height ||
      !Array.isArray(actual.items) ||
      actual.items.length !== 1 ||
      item?.ware_key !== original.ware_key ||
      item.cost !== original.cost ||
      item.weight !== original.weight ||
      item.amount !== 1 ||
      item.payment?.value !== 0
    )
      return fail('BINDING');
  }
  const gets = data.requests.filter(
    (r: unknown) => object(r) && r.type === 'GET',
  );
  if (gets.some((r: Record<string, unknown>) => r.state !== 'SUCCESSFUL' || hasErrors(r)))
    return fail();
  const number = carrierTrackingNumber(e.cdek_number);
  if (!number || !Array.isArray(e.statuses) || !e.statuses.length) return fail();
  const statuses = e.statuses
    .map((s: unknown) => {
      if (
        !object(s) ||
        !clean(s.code, 96) ||
        !/^[A-Z0-9_]+$/.test(s.code) ||
        typeof s.date_time !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2})$/.test(
          s.date_time,
        )
      )
        return fail();
      const ms = Date.parse(s.date_time);
      if (!integer(ms, 1, now + 60000)) return fail();
      return { code: s.code as string, ms };
    })
    .sort((a, b) => b.ms - a.ms);
  if (
    statuses.some((s) => s.ms === statuses[0].ms && s.code !== statuses[0].code)
  )
    return fail();
  return {
    providerId: id,
    trackingNumber: number,
    carrierState: trackingState(statuses[0].code),
    carrierStatus: statuses[0].code,
    observedAt: new Date(statuses[0].ms),
  };
}
/** Only the official test origin. No URL overrides, retry, labels, cancellation or live API. */
export class CdekSandboxDispatch implements CarrierDispatch {
  constructor(
    private readonly token: () => Promise<string>,
    private readonly http: typeof fetch = fetch,
    private readonly clock: () => number = Date.now,
  ) {}
  private async call(path: string, body?: ShipmentRequest) {
    try {
      const token = await this.token();
      if (!clean(token, 8192) || /\s/.test(token)) return fail('UNAVAILABLE');
      return await boundedJson(
        await this.http(CDEK_SANDBOX + path, {
          method: body ? 'POST' : 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(6000),
          headers: {
            Accept: 'application/json',
            Authorization: 'Bearer ' + token,
            ...(body ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
        2 * 1024 * 1024,
      );
    } catch (e) {
      if (e instanceof DeliveryError) throw e;
      return fail('UNAVAILABLE');
    }
  }
  async submit(request: ShipmentRequest) {
    if (
      request.type !== 1 ||
      request.sender?.name !== 'USD SANDBOX SENDER' ||
      request.recipient?.name !== 'USD SANDBOX RECIPIENT' ||
      request.sender?.phones?.length !== 1 ||
      request.recipient?.phones?.length !== 1 ||
      request.sender.phones[0].number !== '+70000000000' ||
      request.recipient.phones[0].number !== '+70000000000' ||
      request.delivery_recipient_cost?.value !== 0 ||
      !Array.isArray(request.packages) ||
      !request.packages.length ||
      request.packages.some(
        (p) =>
          !Array.isArray(p.items) ||
          p.items.length !== 1 ||
          p.items[0].payment?.value !== 0 ||
          p.items[0].name !== 'USD SANDBOX TEST ITEM',
      )
    )
      return fail('INPUT');

    if (!/^USDT-[a-f0-9]{32}$/.test(request.number)) return fail('INPUT');
    const data = await this.call('/orders', request);
    if (
      !object(data) ||
      !uuid(data.entity?.uuid) ||
      !Array.isArray(data.requests) ||
      data.error ||
      (Array.isArray(data.errors) && data.errors.length)
    )
      return fail();
    const creates = data.requests.filter(
      (r: unknown) => object(r) && r.type === 'CREATE',
    );
    if (
      creates.length !== 1 ||
      !['ACCEPTED', 'WAITING', 'SUCCESSFUL'].includes(creates[0].state) ||
      creates[0].error ||
      (Array.isArray(creates[0].errors) && creates[0].errors.length)
    )
      return fail();
    // Receipt of UUID means request was accepted, NOT that a shipping label or delivery has been verified.
    return { providerId: data.entity.uuid };
  }
  /** A lookup selects a candidate only. The caller must GET the UUID for complete binding and status. */
  async lookupByReference(request: ShipmentRequest): Promise<ShipmentLookup> {
    if (!/^USDT-[a-f0-9]{32}$/.test(request.number)) return fail('INPUT');
    const data = await this.call('/orders?' + new URLSearchParams({ im_number: request.number }));
    if (
      !object(data) || !object(data.entity) || !uuid(data.entity.uuid) ||
      Object.hasOwn(data, 'orders') || Object.hasOwn(data, 'entities') || hasErrors(data) ||
      !Array.isArray(data.requests) ||
      data.requests.some((r: unknown) =>
        !object(r) || !clean(r.type, 96) || !clean(r.state, 96) ||
        (r.type === 'GET' && (r.state !== 'SUCCESSFUL' || hasErrors(r))) ||
        (r.type === 'CREATE' && (r.state === 'INVALID' || hasErrors(r))),
      )
    ) return fail();
    const e = data.entity;
    if (e.number !== request.number || hasReverseDirection(e) || e.is_return === true ||
        (e.type != null && e.type !== request.type) ||
        (e.tariff_code != null && e.tariff_code !== request.tariff_code)) return fail('BINDING');
    const trackingNumber = carrierTrackingNumber(e.cdek_number);
    if (e.cdek_number != null && !trackingNumber) return fail();
    return { providerId: e.uuid, ...(trackingNumber ? { trackingNumber } : {}) };
  }
  async verify(request: ShipmentRequest, providerId: string) {
    if (!uuid(providerId)) return fail('INPUT');
    return exactEntity(
      await this.call('/orders/' + providerId),
      request,
      providerId,
      this.clock(),
    );
  }
}
