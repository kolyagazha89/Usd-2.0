import { createHash } from 'node:crypto';
import { createLiveCdekTransport } from './cdek-live';
import {
  clean,
  DeliveryError,
  hasReverseDirection,
  integer,
  snapshot,
  type Destination,
  type Parcel,
} from './delivery-contract';

type Json = Record<string, unknown>;
type Env = Record<string, string | undefined>;
const object = (v: unknown): v is Json =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const pointPattern = /^[a-zA-Z0-9_-]{1,50}$/;
const refPattern = /^USDL-[a-f0-9]{32}$/;
const uuid = (v: unknown): v is string =>
  typeof v === 'string' && uuidPattern.test(v);
const key = (v: unknown): v is string =>
  typeof v === 'string' && idPattern.test(v);
const pointCode = (v: unknown): v is string =>
  typeof v === 'string' && pointPattern.test(v);
const safe = (v: unknown, max: number): v is string =>
  clean(v, max) && !/[\p{Cc}\p{Cf}<>]/u.test(v);
const phone = (v: unknown): v is string =>
  typeof v === 'string' && /^\+[1-9]\d{8,14}$/.test(v);
function fail(
  reason:
    | 'INPUT'
    | 'INVALID_RESPONSE'
    | 'BINDING'
    | 'UNAVAILABLE' = 'INVALID_RESPONSE',
): never {
  throw new DeliveryError(reason);
}
function minor(v: unknown): number {
  if (
    typeof v !== 'number' ||
    !Number.isFinite(v) ||
    !/^\d{1,8}(?:\.\d{1,2})?$/.test(String(v))
  )
    return fail();
  const [whole, fraction = ''] = String(v).split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}
const errorList = (v: Json) =>
  Boolean(v.error) ||
  (v.errors != null && (!Array.isArray(v.errors) || v.errors.length > 0));
const warningList = (v: Json) =>
  v.warnings != null && (!Array.isArray(v.warnings) || v.warnings.length > 0);
const carrierTracking = (v: unknown) => {
  const str =
    typeof v === 'string'
      ? v
      : integer(v, 1, Number.MAX_SAFE_INTEGER)
        ? String(v)
        : '';
  return /^\d{5,24}$/.test(str) ? str : undefined;
};
const digitsTrack=(v:unknown):v is string=>typeof v==='string'&&/^\d{5,24}$/.test(v);
function timestamp(v: unknown, now: number) {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2})$/.test(
      v,
    )
  )
    return fail();
  const y = Number(v.slice(0, 4)),
    m = Number(v.slice(5, 7)),
    d = Number(v.slice(8, 10)),
    t = Date.parse(v);
  if (
    m < 1 ||
    m > 12 ||
    d < 1 ||
    d > new Date(Date.UTC(y, m, 0)).getUTCDate() ||
    Number(v.slice(11, 13)) > 23 ||
    !integer(t, 1, now + 60000)
  )
    return fail();
  return t;
}
function latest(rows: unknown, now: number) {
  if (
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > 10000 ||
    rows.some(
      (s) =>
        !object(s) ||
        typeof s.code !== 'string' ||
        !/^[A-Z0-9_]{1,96}$/.test(s.code) ||
        (s.deleted != null && typeof s.deleted !== 'boolean'),
    )
  )
    return fail();
  const parsed = (rows as Json[])
    .filter((s) => s.deleted !== true)
    .map((s) => ({ raw: s.code as string, at: timestamp(s.date_time, now) }))
    .sort((a, b) => b.at - a.at);
  if (
    !parsed.length ||
    parsed.some((s) => s.at === parsed[0].at && s.raw !== parsed[0].raw)
  )
    return fail();
  return parsed[0];
}
function envelope(data: unknown, now: number) {
  if (
    !object(data) ||
    !object(data.entity) ||
    !Array.isArray(data.requests) ||
    data.requests.length > 1000 ||
    errorList(data) ||
    warningList(data) ||
    data.requests.some(
      (r) => !object(r) || !safe(r.type, 96) || !safe(r.state, 96),
    ) ||
    Object.hasOwn(data, 'orders') ||
    Object.hasOwn(data, 'entities')
  )
    return fail();
  const requests = data.requests as Json[],
    gets = requests.filter((r) => r.type === 'GET');
  const currentGets =
    gets.length <= 1
      ? gets
      : gets
          .map((r) => ({ r, t: timestamp(r.date_time, now) }))
          .sort((a, b) => b.t - a.t)
          .filter((x, _i, list) => x.t === list[0].t)
          .map((x) => x.r);
  if (
    currentGets.some(
      (r) => r.state !== 'SUCCESSFUL' || errorList(r) || warningList(r),
    )
  )
    return fail();
  return { entity: data.entity, requests };
}
function acknowledgement(
  data: unknown,
  now: number,
  type: 'CREATE' | 'DELETE',
  expected?: string,
) {
  const { entity, requests } = envelope(data, now);
  const acks = requests.filter((r) => r.type === type);
  if (
    !uuid(entity.uuid) ||
    (expected && entity.uuid !== expected) ||
    acks.length !== 1 ||
    !['ACCEPTED', 'WAITING', 'SUCCESSFUL'].includes(String(acks[0].state)) ||
    errorList(acks[0]) ||
    warningList(acks[0])
  )
    return fail();
  return entity.uuid;
}

export type CommercialShipmentItem = Readonly<{
  sku: string;
  title: string;
  quantity: number;
  unitPriceMinor: number;
  netGrams: number;
}>;
export type CommercialShipmentParcel = Parcel &
  Readonly<{ number: string; items: readonly CommercialShipmentItem[] }>;
type Contact = Readonly<{ name: string; phone: string }>;
/** Trusted record from an independently verified paid/fiscalized commercial order. Not an HTTP DTO or calculator estimate. */
export type CommercialShipmentBinding = Readonly<{
  environment: 'live';
  orderId: string;
  revision: string;
  sellerReference: string;
  payment: Readonly<{
    state: 'PAID_RECEIPT_VERIFIED';
    receiptId: string;
    goodsMinor: number;
    deliveryMinor: number;
    totalMinor: number;
    currency: 'RUB';
  }>;
  origin: Readonly<{ city: number; pointCode: string }>;
  tariffCode: number;
  destination: Destination;
  sender: Contact;
  recipient: Contact;
  carrierEstimateMinor: number;
  /** Merchant validates actual contract-specific volumetric and physical limits before marking dispatchable. */
  packingPolicy: Readonly<{
    mode: 'CONTRACT_LIMITS_CHECKED';
    tariffCode: number;
    revision: string;
    divisorCm3PerKg: number;
    maxChargeableGrams: number;
  }>;
  parcels: readonly CommercialShipmentParcel[];
}>;
function chargeableGrams(p: Parcel, divisorCm3PerKg: number) {
  // The trusted warehouse/contract profile supplies the tariff-specific divisor; never assume a universal CDEK divisor.
  return Math.max(
    p.grams,
    Math.ceil((p.lengthCm * p.widthCm * p.heightCm * 1000) / divisorCm3PerKg),
  );
}
export function liveShipmentRequest(b: CommercialShipmentBinding) {
  if (
    !b ||
    b.environment !== 'live' ||
    !key(b.orderId) ||
    !safe(b.revision, 160) ||
    !refPattern.test(b.sellerReference) ||
    b.payment?.state !== 'PAID_RECEIPT_VERIFIED' ||
    b.payment.currency !== 'RUB' ||
    !key(b.payment.receiptId) ||
    !integer(b.payment.goodsMinor, 1, 100_000_000) ||
    !integer(b.payment.deliveryMinor, 0, 100_000_000) ||
    !integer(b.payment.totalMinor, 1, 100_100_000) ||
    b.payment.totalMinor !== b.payment.goodsMinor + b.payment.deliveryMinor ||
    !integer(b.carrierEstimateMinor, 0, 100_000_000) ||
    !safe(b.sender?.name, 250) ||
    !phone(b.sender.phone) ||
    !safe(b.recipient?.name, 250) ||
    !phone(b.recipient.phone) ||
    !pointCode(b.origin?.pointCode) ||
    b.packingPolicy?.mode !== 'CONTRACT_LIMITS_CHECKED' ||
    b.packingPolicy.tariffCode !== b.tariffCode ||
    !safe(b.packingPolicy.revision, 160) ||
    !integer(b.packingPolicy.divisorCm3PerKg, 100, 100000) ||
    !integer(b.packingPolicy.maxChargeableGrams, 1, 100_000_000)
  )
    return fail('INPUT');
  const q = snapshot({
    checkoutRevision: b.revision,
    originCity: b.origin.city,
    tariffCode: b.tariffCode,
    destination: b.destination,
    parcels: b.parcels,
  });
  if (
    q.destination.kind === 'PICKUP_POINT' &&
    !pointCode(q.destination.pointCode)
  )
    return fail('INPUT');
  if (
    q.destination.kind === 'COURIER' &&
    (!safe(q.destination.address, 250) ||
      !/[\p{L}]/u.test(q.destination.address) ||
      !/\d/.test(q.destination.address))
  )
    return fail('INPUT');
  if (
    q.parcels.some(
      (p) =>
        chargeableGrams(p, b.packingPolicy.divisorCm3PerKg) >
        b.packingPolicy.maxChargeableGrams,
    )
  )
    return fail('INPUT');
  const packageKeys = new Set<string>();
  let total = 0,
    itemsCount = 0;
  const packages = q.parcels.map((p, i) => {
    const source = b.parcels[i];
    if (
      !key(source.number) ||
      packageKeys.has(source.number) ||
      !Array.isArray(source.items) ||
      !source.items.length ||
      source.items.length > 30
    )
      return fail('INPUT');
    packageKeys.add(source.number);
    const skuKeys = new Set<string>();
    let net = 0;
    const items = source.items.map((item) => {
      if (
        !key(item.sku) || item.sku.length > 20 ||
        skuKeys.has(item.sku) ||
        !safe(item.title, 250) ||
        !integer(item.quantity, 1, 25) ||
        !integer(item.unitPriceMinor, 1, 10_000_000) ||
        !integer(item.netGrams, 1, p.grams)
      )
        return fail('INPUT');
      skuKeys.add(item.sku);
      total += item.quantity * item.unitPriceMinor;
      net += item.quantity * item.netGrams;
      itemsCount += item.quantity;
      return {
        ware_key: item.sku,
        name: item.title,
        cost: item.unitPriceMinor / 100,
        payment: { value: 0 },
        weight: item.netGrams,
        amount: item.quantity,
      };
    });
    if (net > p.grams) return fail('INPUT');
    return {
      number: source.number,
      weight: p.grams,
      length: p.lengthCm,
      width: p.widthCm,
      height: p.heightCm,
      items,
    };
  });
  if (total !== b.payment.goodsMinor || itemsCount > 250) return fail('INPUT');
  const contact = (x: Contact) => ({
    name: x.name,
    phones: [{ number: x.phone }],
  });
  return {
    type: 1 as const,
    number: b.sellerReference,
    tariff_code: q.tariffCode,
    shipment_point: b.origin.pointCode,
    sender: contact(b.sender),
    recipient: contact(b.recipient),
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
export type ShipmentReturnOperation = 'REFUSAL' | 'CLIENT_RETURN';
export type ShipmentOperation = 'CREATE' | 'WAYBILL' | 'BARCODE' | 'CANCEL' | ShipmentReturnOperation;
export type DocumentKind = 'waybill' | 'barcode';
export type CommercialShipmentRecord = Readonly<{
  binding: CommercialShipmentBinding;
  claims: readonly ShipmentOperation[];
  providerId?: string;
  tracking?: string;
  observedAt?: number;
  carrierStatus?: string;
  documents?: Readonly<Partial<Record<DocumentKind, string>>>;
  handoverConfirmed?: boolean;
  cancelClaimedAt?: number;
  clientReturnTariff?: number;
}>;
type CarrierState =
  | 'REGISTERED'
  | 'AT_PICKUP'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'NOT_DELIVERED'
  | 'REMOVED';
type ReviewReason =
  | 'CREATE_UNKNOWN'
  | 'PRICE_CHANGED'
  | 'PREFLIGHT_UNAVAILABLE'
  | 'RECONCILE_REQUIRED'
  | 'BINDING_MISMATCH'
  | 'RECORD_CONFLICT'
  | 'DOCUMENT_UNKNOWN'
  | 'CANCEL_UNKNOWN'
  | 'CARRIER_COST_MISMATCH'
  | 'RETURN_REQUEST_UNKNOWN';
export type ShipmentEvidence =
  | Readonly<{ kind: 'ACK'; providerId: string }>
  | Readonly<{
      kind: 'VERIFIED';
      providerId: string;
      tracking: string;
      carrierStatus: string;
      carrierState: CarrierState;
      observedAt: number;
      carrierCostProof: 'UNVERIFIED';
    }>
  | Readonly<{
      kind: 'DOCUMENT_ACK';
      document: DocumentKind;
      documentId: string;
    }>
  | Readonly<{ kind: 'CANCEL_ACK'; providerId: string }>
  | Readonly<{ kind: 'REVIEW'; reason: ReviewReason }>;
export type CommercialShipmentPort = {
  /** Real operator authorization and shipment-policy check; no requirement that storefront is open for reconcile. */
  requireAccess(): Promise<void>;
  /** Authoritative actor/order-scoped immutable record. The real port must never return sandbox data. */
  read(
    actor: string,
    orderId: string,
  ): Promise<CommercialShipmentRecord | null>;
  /** Atomic one-shot operation claim matching fingerprint, actor, privileges, paid state, immutable binding, and state. Must survive process death.
   * For CANCEL set cancelClaimedAt server-side and prevent physical handover while uncertain.
   */
  claim(
    actor: string,
    orderId: string,
    fingerprint: string,
    operation: ShipmentOperation,
  ): Promise<boolean>;
  /** Atomic CAS for same fingerprint; enforce unique sellerReference/UUID/tracking across orders,
   * monotonic observation watermark, and separate receipt/document/cancellation evidence. False = review.
   */
  record(
    actor: string,
    orderId: string,
    fingerprint: string,
    evidence: ShipmentEvidence,
  ): Promise<boolean>;
};
type ShipmentView =
  | { state: 'REVIEW'; reason: ReviewReason }
  | ({ state: 'TRACKING' } & Omit<
      Extract<ShipmentEvidence, { kind: 'VERIFIED' }>,
      'kind'
    >)
  | {
      state: 'CARRIER_REMOVED';
      providerId: string;
      tracking: string;
      observedAt: number;
    };
type RequestBody = ReturnType<typeof liveShipmentRequest>;
function exactMoney(v: unknown, expected: number) {
  try {
    return minor(v) === expected;
  } catch {
    return false;
  }
}
function exactContact(raw: unknown, expected: RequestBody['sender']) {
  if (
    !object(raw) ||
    raw.name !== expected.name ||
    !Array.isArray(raw.phones) ||
    raw.phones.length !== 1 ||
    !object(raw.phones[0]) ||
    typeof raw.phones[0].number !== 'string'
  )
    return false;
  return (
    raw.phones[0].number.replace(/[() -]/g, '') === expected.phones[0].number
  );
}
const transit = new Set([
  'READY_FOR_SHIPMENT_IN_SENDER_CITY',
  'READY_FOR_SHIPMENT_IN_TRANSIT_CITY',
  'RECEIVED_AT_SENDER_WAREHOUSE',
  'RECEIVED_AT_SHIPMENT_WAREHOUSE',
  'TAKEN_BY_TRANSPORTER_FROM_SENDER_CITY',
  'ACCEPTED_AT_TRANSIT_WAREHOUSE',
  'TAKEN_BY_TRANSPORTER_FROM_TRANSIT_CITY',
  'SENT_TO_RECIPIENT_CITY',
  'ARRIVED_AT_RECIPIENT_CITY',
  'ACCEPTED_IN_RECIPIENT_CITY',
  'ACCEPTED_IN_TRANSIT_CITY',
  'ACCEPTED_IN_SENDER_CITY',
  'SENT_TO_TRANSIT_CITY',
  'SENT_TO_SENDER_CITY',
  'RETURNED_TO_SENDER_CITY_WAREHOUSE',
  'RETURNED_TO_TRANSIT_WAREHOUSE',
  'RETURNED_TO_RECIPIENT_CITY_WAREHOUSE',
  'ENTERED_TO_TRANSIT_WAREHOUSE',
  'ENTERED_TO_RECIPIENT_CITY_WAREHOUSE',
  'ENTERED_TO_PICK_UP_POINT',
  'ACCEPTED_AT_RECIPIENT_CITY_WAREHOUSE',
  'TAKEN_BY_COURIER',
]);
function carrierState(code: string): CarrierState {
  if (code === 'CREATED') return 'REGISTERED';
  if (code === 'ACCEPTED_AT_PICK_UP_POINT') return 'AT_PICKUP';
  if (code === 'DELIVERED' || code === 'NOT_DELIVERED' || code === 'REMOVED')
    return code;
  if (transit.has(code)) return 'IN_TRANSIT';
  return fail('BINDING');
}
function bindingFingerprint(
  b: CommercialShipmentBinding,
  request: RequestBody,
) {
  // Addresses/phones only in trusted persisted binding, never in the evidence fingerprint output.
  return createHash('sha256')
    .update(
      JSON.stringify([
        'USD-CDEK-dispatch-v1',
        b.environment,
        b.orderId,
        b.revision,
        b.payment.receiptId,
        b.payment.goodsMinor,
        b.payment.deliveryMinor,
        b.payment.totalMinor,
        b.origin.city,
        b.destination.city,
        b.carrierEstimateMinor,
        b.packingPolicy,
        request,
      ]),
    )
    .digest('hex');
}
export function commercialShipmentFingerprint(binding: CommercialShipmentBinding) {
  return bindingFingerprint(binding, liveShipmentRequest(binding));
}
type ReverseClaim = {
  directId: string; directTracking: string; reverseId: string; tracking: string;
  sourceAt: number; sourceState: 'DELIVERED' | 'NOT_DELIVERED'; destinationPoint: string;
  original: readonly {number:string;items:readonly {ware_key:string;amount:number}[]}[];
};
export type CommercialCdekReturnEvidence = Readonly<{
  reverseId:string; tracking:string; deliveredAt:number; checkedAt:number;
  kind:'CUSTOMER_RETURN'|'REFUSAL_RETURN';
  quantities:readonly {sku:string;quantity:number}[];
}>;
function linkedOrders(raw:unknown, type:string) {
  if(!object(raw) || !Array.isArray(raw.related_entities) || raw.related_entities.length>100)
    return fail('BINDING');
  const links=raw.related_entities.filter((l):l is Json=>object(l)&&l.type===type);
  if(links.some(l=>!uuid(l.uuid)||!carrierTracking(l.cdek_number)))
    return fail('BINDING');
  return links;
}
/** Account-scoped GET evidence in both directions. The original amount is never
 * used to infer which goods a return parcel contains. No proof of local receipt. */
export function verifyLinkedCdekReturn(raw:unknown, claim:ReverseClaim, now:number):CommercialCdekReturnEvidence {
  const {entity:e}=envelope(raw,now), refused=claim.sourceState==='NOT_DELIVERED';
  const backwards=linkedOrders(raw,refused?'direct_order':'client_direct_order');
  if(e.uuid!==claim.reverseId||carrierTracking(e.cdek_number)!==claim.tracking||e.type!==1||
    e.delivery_point!==claim.destinationPoint||e.is_reverse===true||
    (refused?(e.is_return!==true||e.is_client_return===true):e.is_client_return!==true)||
    backwards.length!==1||backwards[0].uuid!==claim.directId||
    carrierTracking(backwards[0].cdek_number)!==claim.directTracking||
    !Array.isArray(e.packages)||!e.packages.length||e.packages.length>100)
    return fail('BINDING');
  const status=latest(e.statuses,now);
  if(status.raw!=='DELIVERED'||status.at<claim.sourceAt)return fail('BINDING');
  const capacity=new Map<string,number>(),seen=new Map<string,number>(),totals=new Map<string,number>();
  for(const p of claim.original)for(const l of p.items){
    const locator=p.number+'\0'+l.ware_key;
    if(capacity.has(locator))return fail('BINDING');
    capacity.set(locator,l.amount);
  }
  const packages=new Set<string>();
  for(const piece of e.packages){
    if(!object(piece)||!key(piece.number)||packages.has(piece.number)||!Array.isArray(piece.items)||!piece.items.length||piece.items.length>30)
      return fail('BINDING');
    packages.add(piece.number);
    for(const l of piece.items){
      if(!object(l)||!key(l.ware_key)||!integer(l.amount,1,25)||!object(l.return_item_detail)||
        l.return_item_detail.direct_order_uuid!==claim.directId||!key(l.return_item_detail.direct_package_number))
        return fail('BINDING');
      const locator=l.return_item_detail.direct_package_number+'\0'+l.ware_key, amount=l.amount as number;
      const used=(seen.get(locator)??0)+amount;
      if(used>(capacity.get(locator)??0))return fail('BINDING');
      seen.set(locator,used);totals.set(l.ware_key,(totals.get(l.ware_key)??0)+amount);
    }
  }
  if(!totals.size||refused&&[...capacity].some(([locator,n])=>seen.get(locator)!==n))return fail('BINDING');
  return {reverseId:claim.reverseId,tracking:claim.tracking,kind:refused?'REFUSAL_RETURN':'CUSTOMER_RETURN',
   deliveredAt:status.at,checkedAt:now,quantities:[...totals].map(([sku,quantity])=>({sku,quantity})).sort((a,b)=>a.sku.localeCompare(b.sku))};
}
function exactObservation(
  data: unknown,
  request: RequestBody,
  record: CommercialShipmentRecord,
  providerId: string,
  now: number,
): Extract<ShipmentEvidence, { kind: 'VERIFIED' }> {
  const { entity: e } = envelope(data, now);
  if (
    e.uuid !== providerId ||
    e.number !== request.number ||
    e.type !== 1 ||
    e.is_return !== false ||
    hasReverseDirection(e) ||
    e.tariff_code !== request.tariff_code ||
    e.shipment_point !== request.shipment_point ||
    !object(e.delivery_recipient_cost) ||
    !exactMoney(e.delivery_recipient_cost.value, 0) ||
    (e.delivery_recipient_cost_adv != null &&
      (!Array.isArray(e.delivery_recipient_cost_adv) ||
        e.delivery_recipient_cost_adv.length > 0)) ||
    (e.items_cost_currency != null && e.items_cost_currency !== 'RUB') ||
    (e.recipient_currency != null && e.recipient_currency !== 'RUB') ||
    !exactContact(e.sender, request.sender) ||
    !exactContact(e.recipient, request.recipient)
  )
    return fail('BINDING');
  if ('delivery_point' in request && request.delivery_point) {
    if (
      e.delivery_point !== request.delivery_point ||
      (object(e.to_location) &&
        e.to_location.code != null &&
        e.to_location.code !== record.binding.destination.city)
    )
      return fail('BINDING');
  } else if (
    !('to_location' in request) ||
    e.delivery_point ||
    !object(e.to_location) ||
    e.to_location.code !== request.to_location?.code ||
    e.to_location.address !== request.to_location?.address
  )
    return fail('BINDING');
  if (
    !Array.isArray(e.packages) ||
    e.packages.length !== request.packages.length
  )
    return fail('BINDING');
  for (const p of request.packages) {
    const matches = e.packages.filter(
      (x) => object(x) && x.number === p.number,
    );
    if (matches.length !== 1 || !object(matches[0])) return fail('BINDING');
    const actual = matches[0];
    if (
      actual.weight !== p.weight ||
      actual.length !== p.length ||
      actual.width !== p.width ||
      actual.height !== p.height ||
      !Array.isArray(actual.items) ||
      actual.items.length !== p.items.length
    )
      return fail('BINDING');
    for (const item of p.items) {
      const same = actual.items.filter(
        (x) => object(x) && x.ware_key === item.ware_key,
      );
      if (same.length !== 1 || !object(same[0])) return fail('BINDING');
      const line = same[0];
      if (
        line.name !== item.name ||
        !exactMoney(line.cost, minor(item.cost)) ||
        line.weight !== item.weight ||
        line.amount !== item.amount ||
        (line.return_item_detail != null &&
          (!object(line.return_item_detail) || Object.values(line.return_item_detail).some(v=>v!=null))) ||
        !object(line.payment) ||
        !exactMoney(line.payment.value, 0)
      )
        return fail('BINDING');
    }
  }
  if (e.services != null && (!Array.isArray(e.services) || e.services.some(s=>
      !object(s)||typeof s.code!=='string'||/PART.{0,6}DELIV/i.test(s.code)))) return fail('BINDING');
  // Carrier order detail money concerns collection at delivery; never infer invoiced carrier expense from it.
  // Any collection on this prepaid order is a conflict rather than authorization to collect again.
  if (
    object(e.delivery_detail) &&
    ['payment_sum', 'delivery_sum', 'total_sum'].some(
      (k) =>
        e.delivery_detail != null &&
        object(e.delivery_detail) &&
        e.delivery_detail[k] != null &&
        !exactMoney(e.delivery_detail[k], 0),
    )
  )
    return fail('BINDING');
  const tracking = carrierTracking(e.cdek_number);
  if (!tracking || (record.tracking && tracking !== record.tracking))
    return fail('BINDING');
  const s = latest(e.statuses, now),
    state = carrierState(s.raw);
  if (
    record.observedAt != null &&
    (s.at < record.observedAt ||
      (s.at === record.observedAt && s.raw !== record.carrierStatus))
  )
    return fail('BINDING');
  if (
    ['REMOVED', 'DELIVERED', 'NOT_DELIVERED'].includes(
      record.carrierStatus ?? '',
    ) &&
    s.raw !== record.carrierStatus
  )
    return fail('BINDING');
  const alreadyRemoved =
    record.carrierStatus === 'REMOVED' && s.at === record.observedAt;
  if (
    state === 'REMOVED' &&
    (!record.claims.includes('CANCEL') ||
      !integer(record.cancelClaimedAt, 1, now + 60000) ||
      s.at <= record.cancelClaimedAt ||
      (!alreadyRemoved && s.at <= (record.observedAt ?? 0)))
  )
    return fail('BINDING');
  return {
    kind: 'VERIFIED',
    providerId,
    tracking,
    carrierStatus: s.raw,
    carrierState: state,
    observedAt: s.at,
    carrierCostProof: 'UNVERIFIED',
  };
}

export function createLiveShipmentService(
  port: CommercialShipmentPort,
  env: Env = process.env,
  http: typeof fetch = fetch,
  clock: () => number = Date.now,
) {
  const t = createLiveCdekTransport(
    env,
    () => port.requireAccess(),
    http,
    clock,
  );
  if (!t) return null;
  const transport = t;
  type Context = {
    record: CommercialShipmentRecord;
    body: RequestBody;
    fingerprint: string;
  };
  async function current(actor: string, orderId: string): Promise<Context> {
    if (!key(actor) || !key(orderId)) return fail('INPUT');
    await transport.gate();
    let record: CommercialShipmentRecord | null;
    try {
      const source = await port.read(actor, orderId);
      record = source ? structuredClone(source) : null;
    } catch {
      return fail('UNAVAILABLE');
    }
    if (!record || record.binding.orderId !== orderId) return fail('BINDING');
    const body = liveShipmentRequest(record.binding);
    if (
      !Array.isArray(record.claims) ||
      record.claims.some(
        (c) => !['CREATE', 'WAYBILL', 'BARCODE', 'CANCEL', 'REFUSAL', 'CLIENT_RETURN'].includes(c),
      ) ||
      (record.providerId != null && !uuid(record.providerId)) ||
      (record.tracking != null && !carrierTracking(record.tracking))
    )
      return fail('BINDING');
    return {
      record,
      body,
      fingerprint: bindingFingerprint(record.binding, body),
    };
  }
  async function same(actor: string, id: string, original: Context) {
    const fresh = await current(actor, id);
    if (fresh.fingerprint !== original.fingerprint) return fail('BINDING');
    return fresh;
  }
  async function persist(
    actor: string,
    id: string,
    c: Context,
    e: ShipmentEvidence,
  ) {
    try {
      return await port.record(actor, id, c.fingerprint, e);
    } catch {
      return false;
    }
  }
  async function review(
    actor: string,
    id: string,
    c: Context,
    reason: ReviewReason,
  ): Promise<ShipmentView> {
    await persist(actor, id, c, { kind: 'REVIEW', reason });
    return { state: 'REVIEW', reason };
  }
  async function assertOffice(
    city: number,
    code: string,
    role: 'sender' | 'recipient',
    packages: readonly CommercialShipmentParcel[],
    divisor: number,
  ) {
    const raw = await transport.request('/deliverypoints', {
      country_code: 'RU',
      city_code: String(city),
      type: 'PVZ',
      ...(role === 'sender'
        ? { is_reception: 'true' }
        : { is_handout: 'true' }),
      code,
      size: '2',
      page: '0',
    });
    const rows = Array.isArray(raw) ? raw : object(raw) ? [raw] : [];
    const o = rows[0];
    if (
      rows.length !== 1 ||
      !object(o) ||
      o.code !== code ||
      o.type !== 'PVZ' ||
      (o.status != null && o.status !== 'ACTIVE') ||
      o[role === 'sender' ? 'is_reception' : 'is_handout'] !== true ||
      !object(o.location) ||
      o.location.country_code !== 'RU' ||
      o.location.city_code !== city
    )
      return fail('BINDING');
    const lim = (v: unknown) => {
      if (v == null || v === 0) return undefined;
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return fail();
      return v;
    };
    const maxW = lim(o.weight_max),
      minW = lim(o.weight_min),
      maxL = lim(o.length_max),
      maxWidth = lim(o.width_max),
      maxH = lim(o.height_max);
    // These are physical office limits only; the merchant-projected policy already checks actual contract-specific volumetric rules.
    if (
      packages.some(
        (p) =>
          (maxW && chargeableGrams(p, divisor) > maxW * 1000) ||
          (minW && p.grams < minW * 1000) ||
          (maxL && p.lengthCm > maxL) ||
          (maxWidth && p.widthCm > maxWidth) ||
          (maxH && p.heightCm > maxH),
      )
    )
      return fail('BINDING');
  }
  async function preflight(actor: string, id: string, c: Context) {
    const b = c.record.binding;
    await assertOffice(
      b.origin.city,
      b.origin.pointCode,
      'sender',
      b.parcels,
      b.packingPolicy.divisorCm3PerKg,
    );
    if (b.destination.kind === 'PICKUP_POINT')
      await assertOffice(
        b.destination.city,
        b.destination.pointCode,
        'recipient',
        b.parcels,
        b.packingPolicy.divisorCm3PerKg,
      );
    // Do not transmit customer address if order changed while public office data was fetched.
    await same(actor, id, c);
    const result = await transport.request(
      '/calculator/tariff',
      {},
      {
        type: 1,
        currency: 1,
        tariff_code: b.tariffCode,
        shipment_point: b.origin.pointCode,
        from_location: { code: b.origin.city },
        to_location: {
          code: b.destination.city,
          ...(b.destination.kind === 'COURIER'
            ? { address: b.destination.address }
            : {}),
        },
        ...(b.destination.kind === 'PICKUP_POINT'
          ? { delivery_point: b.destination.pointCode }
          : {}),
        packages: c.body.packages.map(({ weight, length, width, height }) => ({
          weight,
          length,
          width,
          height,
        })),
      },
    );
    if (
      !object(result) ||
      warningList(result) ||
      !['RUB', '1', 1].includes(result.currency as string | number)
    )
      return fail();
    return exactMoney(result.total_sum, b.carrierEstimateMinor);
  }
  async function reconcileContext(
    actor: string,
    id: string,
    c: Context,
  ): Promise<ShipmentView> {
    if (!c.record.claims.includes('CREATE'))
      return review(actor, id, c, 'RECONCILE_REQUIRED');
    try {
      let partial: Json | undefined;
      try {
        partial = envelope(
          await transport.shipmentRead('reference', c.body.number), clock(),
        ).entity;
      } catch (e) {
        // The account-scoped number lookup may omit a removed order. Only an
        // already-bound stable UUID, not a 404, can prove the terminal state.
        if (!c.record.providerId || !c.record.claims.includes('CANCEL')) throw e;
      }
      if (
        partial && (
          partial.number !== c.body.number ||
          !uuid(partial.uuid) ||
          hasReverseDirection(partial) ||
          (partial.type != null && partial.type !== 1) ||
          (partial.tariff_code != null && partial.tariff_code !== c.body.tariff_code) ||
          (c.record.providerId && c.record.providerId !== partial.uuid)
        )
      ) return review(actor, id, c, 'BINDING_MISMATCH');
      const providerId = c.record.providerId ?? partial?.uuid;
      if (!uuid(providerId)) return review(actor, id, c, 'BINDING_MISMATCH');
      const observed = exactObservation(
        await transport.shipmentRead('shipment', providerId),
        c.body, c.record, providerId, clock(),
      );
      if (
        partial?.cdek_number != null &&
        carrierTracking(partial.cdek_number) !== observed.tracking
      )
        return review(actor, id, c, 'BINDING_MISMATCH');
      await same(actor, id, c);
      if (!(await persist(actor, id, c, observed)))
        return review(actor, id, c, 'RECORD_CONFLICT');
      if (observed.carrierState === 'REMOVED')
        return {
          state: 'CARRIER_REMOVED',
          providerId: observed.providerId,
          tracking: observed.tracking,
          observedAt: observed.observedAt,
        };
      if (c.record.claims.includes('CANCEL'))
        return review(actor, id, c, 'CANCEL_UNKNOWN');
      const { kind: _, ...view } = observed;
      return { state: 'TRACKING', ...view };
    } catch (e) {
      return review(
        actor,
        id,
        c,
        e instanceof DeliveryError && e.reason === 'BINDING'
          ? 'BINDING_MISMATCH'
          : 'RECONCILE_REQUIRED',
      );
    }
  }
  async function claim(
    actor: string,
    id: string,
    c: Context,
    operation: ShipmentOperation,
  ) {
    if (env.USD_CDEK_LIVE_SHIPMENTS_ENABLED !== 'true')
      return fail('UNAVAILABLE');
    try {
      if (!(await port.claim(actor, id, c.fingerprint, operation)))
        return false;
      const committed = await same(actor, id, c);
      if (!committed.record.claims.includes(operation)) return false;
      if (
        operation === 'CREATE' &&
        (committed.record.providerId || committed.record.tracking)
      )
        return false;
      if (
        operation === 'CANCEL' &&
        (committed.record.handoverConfirmed ||
          !integer(committed.record.cancelClaimedAt, 1, clock() + 60000) ||
          committed.record.cancelClaimedAt <=
            (committed.record.observedAt ?? 0))
      )
        return false;
      return true;
    } catch {
      return false;
    }
  }
  async function reconcile(actor: string, id: string) {
    return reconcileContext(actor, id, await current(actor, id));
  }
  async function submit(actor: string, id: string): Promise<ShipmentView> {
    if (env.USD_CDEK_LIVE_SHIPMENTS_ENABLED !== 'true')
      return fail('UNAVAILABLE');
    const c = await current(actor, id);
    if (c.record.claims.includes('CREATE'))
      return reconcileContext(actor, id, c);
    if (c.record.providerId || c.record.tracking || c.record.observedAt != null)
      return review(actor, id, c, 'RECORD_CONFLICT');
    try {
      if (!(await preflight(actor, id, c)))
        return review(actor, id, c, 'PRICE_CHANGED');
    } catch {
      return review(actor, id, c, 'PREFLIGHT_UNAVAILABLE');
    }
    await same(actor, id, c);
    if (!(await claim(actor, id, c, 'CREATE')))
      return review(actor, id, c, 'RECONCILE_REQUIRED');
    // Once the durable claim is committed, no code path may send the same CREATE again.
    try {
      const ack = acknowledgement(
        await transport.shipmentWrite('create', c.body),
        clock(),
        'CREATE',
      );
      if (!(await persist(actor, id, c, { kind: 'ACK', providerId: ack })))
        return review(actor, id, c, 'RECORD_CONFLICT');
      return reconcileContext(actor, id, await same(actor, id, c));
    } catch {
      return review(actor, id, c, 'CREATE_UNKNOWN');
    }
  }
  function paperOperation(kind: DocumentKind): ShipmentOperation {
    if (kind === 'waybill') return 'WAYBILL';
    if (kind === 'barcode') return 'BARCODE';
    return fail('INPUT');
  }
  async function requestDocument(
    actor: string,
    id: string,
    document: DocumentKind,
  ) {
    if (env.USD_CDEK_LIVE_SHIPMENTS_ENABLED !== 'true')
      return fail('UNAVAILABLE');
    const op = paperOperation(document),
      c = await current(actor, id);
    if (c.record.documents?.[document] && !c.record.claims.includes(op))
      return review(actor, id, c, 'DOCUMENT_UNKNOWN');
    if (c.record.documents?.[document])
      return {
        state: 'PENDING' as const,
        documentId: c.record.documents[document],
      };
    if (c.record.claims.includes(op) || c.record.claims.includes('CANCEL'))
      return review(actor, id, c, 'DOCUMENT_UNKNOWN');
    const verified = await reconcileContext(actor, id, c);
    if (
      verified.state !== 'TRACKING' ||
      !['REGISTERED', 'IN_TRANSIT', 'AT_PICKUP'].includes(verified.carrierState)
    )
      return review(actor, id, c, 'DOCUMENT_UNKNOWN');
    if (!(await claim(actor, id, await same(actor, id, c), op)))
      return review(actor, id, c, 'DOCUMENT_UNKNOWN');
    try {
      const data = await transport.shipmentWrite(document, {
        orders: [{ order_uuid: verified.providerId }],
        copy_count: document === 'waybill' ? 2 : 1,
        ...(document === 'waybill'
          ? { type: 'tpl_russia' }
          : { format: 'A6', lang: 'RUS' }),
      });
      const doc = acknowledgement(data, clock(), 'CREATE');
      if (
        !(await persist(actor, id, c, {
          kind: 'DOCUMENT_ACK',
          document,
          documentId: doc,
        }))
      )
        return review(actor, id, c, 'RECORD_CONFLICT');
      return { state: 'PENDING' as const, documentId: doc };
    } catch {
      return review(actor, id, c, 'DOCUMENT_UNKNOWN');
    }
  }
  async function document(
    actor: string,
    id: string,
    kind: DocumentKind,
  ): Promise<Buffer> {
    const operation = paperOperation(kind);
    const c = await current(actor, id),
      doc = c.record.documents?.[kind];
    if (
      !uuid(doc) ||
      !c.record.claims.includes(operation) ||
      c.record.claims.includes('CANCEL')
    )
      return fail('BINDING');
    const status = await reconcileContext(actor, id, c);
    if (status.state !== 'TRACKING') return fail('BINDING');
    const { entity } = envelope(
      await transport.shipmentRead(kind, doc),
      clock(),
    );
    if (
      entity.uuid !== doc ||
      !Array.isArray(entity.orders) ||
      entity.orders.length !== 1 ||
      !object(entity.orders[0]) ||
      entity.orders[0].order_uuid !== status.providerId ||
      (entity.orders[0].cdek_number != null &&
        carrierTracking(entity.orders[0].cdek_number) !== status.tracking) ||
      latest(entity.statuses, clock()).raw !== 'READY'
    )
      return fail('BINDING');
    // Ignore any provider response URL. Download only the derived UUID at the fixed HTTPS origin.
    const bytes = await transport.documentPdf(kind, doc);
    const fresh = await same(actor, id, c);
    if (
      fresh.record.documents?.[kind] !== doc ||
      fresh.record.claims.includes('CANCEL')
    )
      return fail('BINDING');
    return bytes;
  }
  async function cancel(actor: string, id: string) {
    if (env.USD_CDEK_LIVE_SHIPMENTS_ENABLED !== 'true')
      return fail('UNAVAILABLE');
    const c = await current(actor, id);
    if (c.record.claims.includes('CANCEL'))
      return reconcileContext(actor, id, c);
    if (c.record.handoverConfirmed)
      return review(actor, id, c, 'CANCEL_UNKNOWN');
    const observed = await reconcileContext(actor, id, c);
    if (observed.state !== 'TRACKING' || observed.carrierState !== 'REGISTERED')
      return review(actor, id, c, 'CANCEL_UNKNOWN');
    const fresh = await same(actor, id, c);
    if (
      fresh.record.handoverConfirmed ||
      !(await claim(actor, id, fresh, 'CANCEL'))
    )
      return review(actor, id, c, 'CANCEL_UNKNOWN');
    try {
      acknowledgement(
        await transport.shipmentWrite('cancel', observed.providerId),
        clock(),
        'DELETE',
        observed.providerId,
      );
      if (
        !(await persist(actor, id, c, {
          kind: 'CANCEL_ACK',
          providerId: observed.providerId,
        }))
      )
        return review(actor, id, c, 'RECORD_CONFLICT');
      // HTTP 202 is not removal; only a separate authoritative GET with fresh REMOVED can confirm.
      return reconcileContext(actor, id, await same(actor, id, c));
    } catch {
      return review(actor, id, c, 'CANCEL_UNKNOWN');
    }
  }
  async function initiateReturn(actor:string,id:string,operation:ShipmentReturnOperation){
    if(env.USD_CDEK_LIVE_SHIPMENTS_ENABLED!=='true')return fail('UNAVAILABLE');
    if(!['REFUSAL','CLIENT_RETURN'].includes(operation))return fail('INPUT');
    const c=await current(actor,id);
    if(c.record.claims.includes(operation))return reconcileContext(actor,id,c);
    if(!c.record.handoverConfirmed||c.record.claims.includes('CANCEL'))return fail('BINDING');
    const observed=await reconcileContext(actor,id,c);
    if(observed.state!=='TRACKING'||(operation==='REFUSAL'?
      !['IN_TRANSIT','AT_PICKUP'].includes(observed.carrierState):observed.carrierState!=='DELIVERED'))
      return fail('BINDING');
    const verifyVacancy=async()=>{
      const snapshot=await current(actor,id);
      const raw=await transport.shipmentRead('shipment',observed.providerId);
      const exact=exactObservation(raw,snapshot.body,snapshot.record,observed.providerId,clock());
      // An existing reverse record may have been created in the CDEK cabinet.
      // Absence, malformed list or a conflicting observation is not permission.
      return snapshot.fingerprint===c.fingerprint&&exact.carrierStatus===observed.carrierStatus&&
        exact.observedAt===observed.observedAt&&linkedOrders(raw,'return_order').length===0;
    };
    if(!await verifyVacancy())return fail('BINDING');
    const fresh=await same(actor,id,c);
    if(!fresh.record.handoverConfirmed||!(await claim(actor,id,fresh,operation)))
      return review(actor,id,c,'RETURN_REQUEST_UNKNOWN');
    const committed=await same(actor,id,c);
    // Initial acceptance is not evidence that a return exists, and a lost
    // response never unlocks a second POST. Only independent GET can advance it.
    try{
      if(!await verifyVacancy())return review(actor,id,c,'RETURN_REQUEST_UNKNOWN');
      if(operation==='REFUSAL')await transport.shipmentWrite('refusal',observed.providerId);
      else {
        const tariff=committed.record.clientReturnTariff;
        if(!integer(tariff,1,2147483647))return fail('BINDING');
        await transport.shipmentWrite('clientReturn',{tariff_code:tariff},observed.providerId);
      }
    }catch{return review(actor,id,c,'RETURN_REQUEST_UNKNOWN');}
    return reconcileContext(actor,id,await same(actor,id,c));
  }
  async function verifyReturn(actor:string,id:string,tracking:string) {
    if(!digitsTrack(tracking))return fail('INPUT');
    const c=await current(actor,id);
    if(!c.record.handoverConfirmed||c.record.claims.includes('CANCEL')||
       !c.record.providerId||!c.record.tracking||tracking===c.record.tracking)
      return fail('BINDING');
    const directId=c.record.providerId, directTracking=c.record.tracking;
    const raw=await transport.shipmentRead('shipment',directId);
    const out=exactObservation(raw,c.body,c.record,directId,clock());
    if(out.carrierState!=='DELIVERED'&&out.carrierState!=='NOT_DELIVERED')return fail('BINDING');
    if(!(await persist(actor,id,c,out)))return fail('BINDING');
    const links=linkedOrders(raw,'return_order').filter(l=>carrierTracking(l.cdek_number)===tracking);
    if(links.length!==1||!uuid(links[0].uuid)||links[0].uuid===directId)return fail('BINDING');
    const reverseId=links[0].uuid;
    const evidence=verifyLinkedCdekReturn(await transport.shipmentRead('shipment',reverseId),{
     directId,directTracking,tracking,reverseId,sourceAt:out.observedAt,sourceState:out.carrierState,
     destinationPoint:c.body.shipment_point,original:c.body.packages,
    },clock());
    const fresh=await same(actor,id,c);
    if(!fresh.record.handoverConfirmed||fresh.record.carrierStatus!==out.carrierStatus||
       fresh.record.observedAt!==out.observedAt||fresh.record.providerId!==directId||
       fresh.record.tracking!==directTracking)return fail('BINDING');
    return evidence;
  }
  return Object.freeze({
    submit,
    reconcile,
    requestDocument,
    document,
    cancel,
    initiateReturn,
    verifyReturn,
  });
}
