import { jest } from '@jest/globals';
import {
  createLiveShipmentService,
  liveShipmentRequest,
  type CommercialShipmentBinding,
  type CommercialShipmentRecord,
  type CommercialShipmentPort,
  type ShipmentEvidence,
  type ShipmentOperation,
} from './cdek-live-shipment';

const now = Date.parse('2026-12-26T01:00:00Z');
const id = '78ec788b-47ff-4873-8997-32100f8add00',
  doc = 'abec788b-47ff-4873-8997-32100f8add00',
  track = '1000021222';
const binding: CommercialShipmentBinding = {
  environment: 'live',
  orderId: 'order-1',
  revision: 'paid-v1',
  sellerReference: 'USDL-' + 'a'.repeat(32),
  payment: {
    state: 'PAID_RECEIPT_VERIFIED',
    receiptId: 'receipt-1',
    goodsMinor: 180000,
    deliveryMinor: 40000,
    totalMinor: 220000,
    currency: 'RUB',
  },
  origin: { city: 255, pointCode: 'ORIGIN1' },
  tariffCode: 136,
  destination: { kind: 'PICKUP_POINT', city: 44, pointCode: 'TYU1' },
  // Synthetic contacts for injected tests only; production binding is built from validated persisted customer/seller records.
  sender: { name: 'Учебный продавец', phone: '+70000000001' },
  recipient: { name: 'Учебный получатель', phone: '+70000000002' },
  carrierEstimateMinor: 40000,
  packingPolicy: {
    mode: 'CONTRACT_LIMITS_CHECKED',
    tariffCode: 136,
    revision: 'fixture-contract-r1',
    divisorCm3PerKg: 5000,
    maxChargeableGrams: 60000,
  },
  parcels: [
    {
      number: 'BOX1',
      grams: 800,
      lengthCm: 30,
      widthCm: 20,
      heightCm: 10,
      items: [
        {
          sku: 'TEE-M',
          title: 'Футболка',
          quantity: 1,
          unitPriceMinor: 180000,
          netGrams: 600,
        },
      ],
    },
  ],
};
const env = () => ({
  NODE_ENV: 'production',
  USD_MARKET_PILOT_ENABLED: 'true',
  USD_MARKET_STOCK_OPERATIONS_ENABLED: 'true',
  USD_MARKET_COMMERCIAL_ENABLED: 'true',
  USD_CDEK_LIVE_ENABLED: 'true',
  USD_CDEK_LIVE_SHIPMENTS_ENABLED: 'true',
  USD_CDEK_LIVE_CLIENT_ID: 'fixture-client',
  USD_CDEK_LIVE_CLIENT_SECRET: 'fixture-secret',
});
const at = '2026-12-26T00:59:50Z';
const reqStatus = (type: string, state: string) => ({
  type,
  state,
  errors: [],
});
function orderEntity(overrides: Record<string, unknown> = {}) {
  const request = liveShipmentRequest(binding);
  return {
    entity: {
      ...request,
      uuid: id,
      cdek_number: track,
      is_return: false,
      statuses: [{ code: 'CREATED', date_time: at, deleted: false }],
      ...overrides,
    },
    requests: [reqStatus('GET', 'SUCCESSFUL')],
  };
}
const origin = {
  code: 'ORIGIN1',
  type: 'PVZ',
  is_reception: true,
  status: 'ACTIVE',
  location: { city_code: 255, country_code: 'RU', address: 'Учебная улица, 4' },
};
const dest = {
  code: 'TYU1',
  type: 'PVZ',
  is_handout: true,
  status: 'ACTIVE',
  location: { city_code: 44, country_code: 'RU', address: 'Учебный пункт, 5' },
  weight_max: 100,
  length_max: 100,
  width_max: 100,
  height_max: 100,
};
const fee = {
  currency: 'RUB',
  total_sum: 400,
  delivery_sum: 400,
  period_min: 1,
  period_max: 2,
  errors: [],
  warnings: [],
};
type Reply = {
  path: string;
  method?: string;
  body?: () => unknown;
  response?: unknown;
  status?: number;
};
function make(
  initial: Partial<CommercialShipmentRecord> = {},
  changes: Record<string, string | undefined> = {},
) {
  const flags = { ...env(), ...changes },
    calls: Reply[] = [];
  let row: CommercialShipmentRecord = { binding, claims: [], ...initial };
  const recorded: ShipmentEvidence[] = [];
  const claim = jest.fn<CommercialShipmentPort['claim']>(
    async (_a, _i, _fingerprint, operation) => {
      if (row.claims.includes(operation)) return false;
      row = { ...row, claims: [...row.claims, operation] };
      return true;
    },
  );
  const record = jest.fn<CommercialShipmentPort['record']>(
    async (_a, _i, _fingerprint, e) => {
      recorded.push(e);
      if (e.kind === 'ACK') row = { ...row, providerId: e.providerId };
      if (e.kind === 'VERIFIED')
        row = {
          ...row,
          providerId: e.providerId,
          tracking: e.tracking,
          observedAt: e.observedAt,
          carrierStatus: e.carrierStatus,
        };
      if (e.kind === 'DOCUMENT_ACK')
        row = {
          ...row,
          documents: { ...row.documents, [e.document]: e.documentId },
        };
      return true;
    },
  );
  const port: CommercialShipmentPort = {
    requireAccess: async () => {},
    read: async (actor, orderId) =>
      actor === 'operator' && orderId === binding.orderId ? row : null,
    claim,
    record,
  };
  const http = jest
    .fn<typeof fetch>()
    .mockImplementation(async (raw, init = {}) => {
      const url = new URL(String(raw));
      expect(url.origin).toBe('https://api.cdek.ru');
      expect(init.redirect).toBe('error');
      if (url.pathname === '/v2/oauth/token')
        return Response.json({
          access_token: 'fixture-token',
          token_type: 'bearer',
          expires_in: 3600,
        });
      const reply = calls.shift();
      if (!reply) throw Error('unexpected network');
      expect(url.pathname + url.search).toBe(reply.path);
      expect(init.method).toBe(reply.method ?? 'GET');
      if (reply.body)
        expect(JSON.parse(String(init.body))).toEqual(reply.body());
      if (reply.response instanceof Error) throw reply.response;
      return reply.response instanceof Response
        ? reply.response
        : Response.json(reply.response, { status: reply.status ?? 200 });
    });
  const service = createLiveShipmentService(port, flags, http, () => now)!;
  return {
    flags,
    calls,
    port,
    service,
    http,
    recorded,
    row: () => row,
    claim,
    record,
  };
}
function preflight(calls: Reply[], price = fee) {
  calls.push(
    {
      path: '/v2/deliverypoints?country_code=RU&city_code=255&type=PVZ&is_reception=true&code=ORIGIN1&size=2&page=0',
      response: [origin],
    },
    {
      path: '/v2/deliverypoints?country_code=RU&city_code=44&type=PVZ&is_handout=true&code=TYU1&size=2&page=0',
      response: [dest],
    },
    { path: '/v2/calculator/tariff', method: 'POST', response: price },
  );
}
function recovery(calls: Reply[], entity = orderEntity()) {
  calls.push(
    {
      path: '/v2/orders?im_number=' + binding.sellerReference,
      response: {
        entity: {
          uuid: id,
          number: binding.sellerReference,
          cdek_number: track,
        },
        requests: [reqStatus('GET', 'SUCCESSFUL')],
      },
    },
    { path: '/v2/orders/' + id, response: entity },
  );
}

describe('commercial CDEK creation and recovery with a persisted one-time intent', () => {
  it('creates a prepaid order from actual persisted contact, package and financial binding', () => {
    const r = liveShipmentRequest(binding);
    expect(r).toMatchObject({
      type: 1,
      number: binding.sellerReference,
      tariff_code: 136,
      shipment_point: 'ORIGIN1',
      delivery_point: 'TYU1',
      sender: {
        name: binding.sender.name,
        phones: [{ number: binding.sender.phone }],
      },
      recipient: {
        name: binding.recipient.name,
        phones: [{ number: binding.recipient.phone }],
      },
      delivery_recipient_cost: { value: 0 },
      packages: [
        {
          number: 'BOX1',
          weight: 800,
          length: 30,
          width: 20,
          height: 10,
          items: [
            {
              name: 'Футболка',
              ware_key: 'TEE-M',
              cost: 1800,
              payment: { value: 0 },
              weight: 600,
              amount: 1,
            },
          ],
        },
      ],
    });
    expect(() =>
      liveShipmentRequest({
        ...binding,
        payment: { ...binding.payment, totalMinor: 1 },
      }),
    ).toThrow('INPUT');
    expect(() =>
      liveShipmentRequest({ ...binding, sender: { name: '', phone: '' } }),
    ).toThrow('INPUT');
    expect(() =>
      liveShipmentRequest({
        ...binding,
        packingPolicy: 'ESTIMATE_ONLY',
      } as any),
    ).toThrow('INPUT');
  });
  it('never sends order without live activation and authorized persisted binding', async () => {
    const { service, http } = make(
      {},
      { USD_CDEK_LIVE_SHIPMENTS_ENABLED: 'false' },
    );
    await expect(
      service.submit('operator', binding.orderId),
    ).rejects.toMatchObject({ reason: 'UNAVAILABLE' });
    await expect(
      service.submit('stranger', binding.orderId),
    ).rejects.toMatchObject({ reason: 'UNAVAILABLE' });
    expect(http).not.toHaveBeenCalled();
  });
  it('claims once, posts exact provider body, treats acceptance as ack then authoritatively binds by seller number and UUID', async () => {
    const { service, http, recorded, calls, claim } = make();
    preflight(calls);
    calls.push({
      path: '/v2/orders',
      method: 'POST',
      body: () => liveShipmentRequest(binding),
      status: 202,
      response: {
        entity: { uuid: id },
        requests: [reqStatus('CREATE', 'ACCEPTED')],
      },
    });
    recovery(calls);
    recovery(calls);
    const result = await service.submit('operator', binding.orderId);
    expect(recorded.map((x) => x.kind)).toEqual(['ACK', 'VERIFIED']);
    expect(result).toMatchObject({
      state: 'TRACKING',
      tracking: track,
      providerId: id,
      carrierStatus: 'CREATED',
      carrierCostProof: 'UNVERIFIED',
    });
    await service.submit('operator', binding.orderId);
    expect(claim).toHaveBeenCalledTimes(1);
    expect(
      http.mock.calls.filter(
        ([url, init]) =>
          String(url).endsWith('/orders') && init?.method === 'POST',
      ),
    ).toHaveLength(1);
  });
  it('lost CREATE reply survives a new attempt; recovers only by exact seller number then GET, never posts again', async () => {
    const { service, calls, http, recorded, flags, port } = make();
    preflight(calls);
    calls.push({
      path: '/v2/orders',
      method: 'POST',
      response: new Error('fixture connection lost; do not expose'),
    });
    expect(await service.submit('operator', binding.orderId)).toMatchObject({
      state: 'REVIEW',
      reason: 'CREATE_UNKNOWN',
    });
    recovery(calls);
    const restarted = createLiveShipmentService(port, flags, http, () => now)!;
    expect(await restarted.submit('operator', binding.orderId)).toMatchObject({
      state: 'TRACKING',
      tracking: track,
    });
    expect(
      http.mock.calls.filter(
        ([url, init]) =>
          String(url).endsWith('/orders') && init?.method === 'POST',
      ),
    ).toHaveLength(1);
    expect(JSON.stringify(recorded)).not.toContain('fixture connection lost');
  });
  it('preflight price mismatch is REVIEW and does not claim or create; estimate never proves booking', async () => {
    const { service, calls, claim } = make();
    preflight(calls, { ...fee, total_sum: 401 });
    expect(await service.submit('operator', binding.orderId)).toMatchObject({
      state: 'REVIEW',
      reason: 'PRICE_CHANGED',
    });
    expect(claim).not.toHaveBeenCalled();
  });
  it.each([
    { delivery_point: 'WRONG' },
    { tariff_code: 999 },
    { is_return: true },
    { delivery_recipient_cost: { value: 1 } },
    {
      packages: [
        {
          number: 'BOX1',
          weight: 900,
          length: 30,
          width: 20,
          height: 10,
          items: [],
        },
      ],
    },
  ])(
    'wrong registered direction, payment or packing is never tracking: %o',
    async (overrides) => {
      const { service, calls, recorded } = make({ claims: ['CREATE'] });
      recovery(calls, orderEntity(overrides));
      expect(
        await service.reconcile('operator', binding.orderId),
      ).toMatchObject({ state: 'REVIEW' });
      expect(recorded.some((x) => x.kind === 'VERIFIED')).toBe(false);
    },
  );
  it('no resolution/read when foreign seller number is returned', async () => {
    const { service, calls, http } = make({ claims: ['CREATE'] });
    calls.push({
      path: '/v2/orders?im_number=' + binding.sellerReference,
      response: {
        entity: { uuid: id, number: 'FOREIGN' },
        requests: [reqStatus('GET', 'SUCCESSFUL')],
      },
    });
    expect(await service.reconcile('operator', binding.orderId)).toMatchObject({
      state: 'REVIEW',
    });
    expect(
      http.mock.calls.some(([u]) => String(u).endsWith('/orders/' + id)),
    ).toBe(false);
  });
  it('returns a fresh carrier state only if track and watermark agree; old/conflicting state is REVIEW', async () => {
    const { service, calls } = make({
      claims: ['CREATE'],
      providerId: id,
      tracking: track,
      observedAt: now - 5000,
      carrierStatus: 'TAKEN_BY_COURIER',
    });
    recovery(calls);
    expect(await service.reconcile('operator', binding.orderId)).toMatchObject({
      state: 'REVIEW',
    });
  });
});

describe('commercial CDEK paper contract', () => {
  it('produces separate durable waybill intent, verifies bound PDF, rejects foreign doc URL', async () => {
    const { service, calls, recorded } = make({
      claims: ['CREATE'],
      providerId: id,
      tracking: track,
      carrierStatus: 'CREATED',
      observedAt: now - 10000,
    });
    recovery(calls);
    calls.push({
      path: '/v2/print/orders',
      method: 'POST',
      status: 202,
      response: {
        entity: { uuid: doc },
        requests: [reqStatus('CREATE', 'ACCEPTED')],
      },
    });
    expect(
      await service.requestDocument('operator', binding.orderId, 'waybill'),
    ).toMatchObject({ state: 'PENDING', documentId: doc });
    recovery(calls);
    calls.push(
      {
        path: '/v2/print/orders/' + doc,
        response: {
          entity: {
            uuid: doc,
            orders: [{ order_uuid: id, cdek_number: track }],
            url: 'https://untrusted.invalid/a.pdf',
            statuses: [{ code: 'READY', date_time: at }],
          },
          requests: [reqStatus('GET', 'SUCCESSFUL')],
        },
      },
      {
        path: '/v2/print/orders/' + doc + '.pdf',
        response: new Response('%PDF-1.7\nfixture\n%%EOF\n', {
          headers: { 'Content-Type': 'application/pdf' },
        }),
      },
    );
    const result = await service.document(
      'operator',
      binding.orderId,
      'waybill',
    );
    expect(Buffer.isBuffer(result)).toBe(true);
    expect(recorded.some((e) => e.kind === 'DOCUMENT_ACK')).toBe(true);
  });
});

describe('commercial physical/volumetric and cancellation guards', () => {
  it('does not silently trust a 2 kg parcel with volume 40³ cm or open a tariff unsupported by its contract policy', () => {
    const large = {
      ...binding,
      packingPolicy: { ...binding.packingPolicy, maxChargeableGrams: 10000 },
      parcels: [
        {
          ...binding.parcels[0],
          grams: 2000,
          lengthCm: 40,
          widthCm: 40,
          heightCm: 40,
        },
      ],
    };
    expect(() => liveShipmentRequest(large)).toThrow('INPUT'); // chargeable 12.8 kg with explicit fixture divisor
    expect(() =>
      liveShipmentRequest({
        ...binding,
        packingPolicy: { ...binding.packingPolicy, tariffCode: 999 },
      }),
    ).toThrow('INPUT');
  });
  it('never sends cancellation twice or equates 202/pending carrier status with removal', async () => {
    const { service, calls, http, recorded } = make({
      claims: ['CREATE'],
      providerId: id,
      tracking: track,
      observedAt: now - 10000,
      carrierStatus: 'CREATED',
      cancelClaimedAt: now - 100,
    });
    recovery(calls);
    calls.push({
      path: '/v2/orders/' + id,
      method: 'DELETE',
      status: 202,
      response: {
        entity: { uuid: id },
        requests: [reqStatus('DELETE', 'ACCEPTED')],
      },
    });
    recovery(calls);
    recovery(calls);
    expect(await service.cancel('operator', binding.orderId)).toMatchObject({
      state: 'REVIEW',
      reason: 'CANCEL_UNKNOWN',
    });
    expect(await service.cancel('operator', binding.orderId)).toMatchObject({
      state: 'REVIEW',
      reason: 'CANCEL_UNKNOWN',
    });
    expect(
      http.mock.calls.filter(
        ([u, init]) =>
          String(u).endsWith('/orders/' + id) && init?.method === 'DELETE',
      ),
    ).toHaveLength(1);
    expect(recorded.filter((e) => e.kind === 'CANCEL_ACK')).toHaveLength(1);
  });
  it('requires fresh authoritative REMOVED after cancel claim and supports stable replay, not contradicted terminal status', async () => {
    const { service, calls } = make({
      claims: ['CREATE', 'CANCEL'],
      providerId: id,
      tracking: track,
      observedAt: now - 10000,
      carrierStatus: 'CREATED',
      cancelClaimedAt: now - 100,
    });
    const removed = orderEntity({
      statuses: [{ code: 'REMOVED', date_time: new Date(now).toISOString() }],
    });
    recovery(calls, removed);
    recovery(calls, removed);
    recovery(
      calls,
      orderEntity({
        statuses: [
          { code: 'DELIVERED', date_time: new Date(now + 1000).toISOString() },
        ],
      }),
    );
    expect(await service.reconcile('operator', binding.orderId)).toMatchObject({
      state: 'CARRIER_REMOVED',
      tracking: track,
    });
    expect(await service.reconcile('operator', binding.orderId)).toMatchObject({
      state: 'CARRIER_REMOVED',
      tracking: track,
    });
    expect(await service.reconcile('operator', binding.orderId)).toMatchObject({
      state: 'REVIEW',
    });
  });
  it('does not allow removal based on an old status or after physical handover', async () => {
    const { service, calls, http } = make({
      claims: ['CREATE'],
      providerId: id,
      tracking: track,
      carrierStatus: 'CREATED',
      observedAt: now - 10000,
      handoverConfirmed: true,
    });
    expect(await service.cancel('operator', binding.orderId)).toMatchObject({
      state: 'REVIEW',
    });
    expect(http).not.toHaveBeenCalled();
    const next = make({
      claims: ['CREATE', 'CANCEL'],
      providerId: id,
      tracking: track,
      carrierStatus: 'CREATED',
      observedAt: now - 10000,
      cancelClaimedAt: now - 100,
    });
    recovery(
      next.calls,
      orderEntity({ statuses: [{ code: 'REMOVED', date_time: at }] }),
    );
    expect(
      await next.service.reconcile('operator', binding.orderId),
    ).toMatchObject({ state: 'REVIEW' });
  });
});

it('PVZ physical weight is not a sufficient shipping guard: tariff-specific chargeable weight can block the preflight', async () => {
  const b = {
    ...binding,
    parcels: [
      {
        ...binding.parcels[0],
        grams: 2000,
        lengthCm: 40,
        widthCm: 40,
        heightCm: 40,
      },
    ],
  };
  const { service, calls, claim, http } = make({ binding: b });
  calls.push(
    {
      path: '/v2/deliverypoints?country_code=RU&city_code=255&type=PVZ&is_reception=true&code=ORIGIN1&size=2&page=0',
      response: [origin],
    },
    {
      path: '/v2/deliverypoints?country_code=RU&city_code=44&type=PVZ&is_handout=true&code=TYU1&size=2&page=0',
      response: [{ ...dest, weight_max: 10 }],
    },
  );
  expect(await service.submit('operator', binding.orderId)).toMatchObject({
    state: 'REVIEW',
    reason: 'PREFLIGHT_UNAVAILABLE',
  });
  expect(claim).not.toHaveBeenCalled();
  expect(http.mock.calls.some(([u]) => String(u).endsWith('/orders'))).toBe(
    false,
  );
});
