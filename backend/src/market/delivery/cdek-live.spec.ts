import { jest } from '@jest/globals';
import {
  createLiveCdekDelivery,
  type CommercialDeliveryOrder,
  type CommercialDeliveryOrders,
} from './cdek-live';
import { DeliveryError, validateStoredQuote } from './delivery-contract';

const now = Date.parse('2026-12-26T01:00:00Z');
const env = () => ({
  NODE_ENV: 'production',
  USD_MARKET_PILOT_ENABLED: 'true',
  USD_MARKET_STOCK_OPERATIONS_ENABLED: 'true',
  USD_MARKET_COMMERCIAL_ENABLED: 'true',
  USD_CDEK_LIVE_ENABLED: 'true',
  USD_CDEK_LIVE_CLIENT_ID: 'fixture-live-client',
  USD_CDEK_LIVE_CLIENT_SECRET: 'fixture-live-secret',
});
const order: CommercialDeliveryOrder = {
  environment: 'live',
  id: 'order-1',
  buyerId: 'owner-1',
  revision: 'r1',
  state: 'HELD',
  receivingMethod: 'CDEK',
  warehouseId: 'warehouse-a',
  currency: 'RUB',
  goodsMinor: 180000,
  until: now + 600000,
  originCity: 255,
  tariffs: { PICKUP_POINT: 136, COURIER: 137 },
  parcels: [{ grams: 700, lengthCm: 21, widthCm: 16, heightCm: 4 }],
};
const city = {
  code: 44,
  city: 'Тюмень',
  region: 'Тюменская область',
  country_code: 'RU',
};
const office = (code = 'TYU1', address = 'улица Ленина, 4') => ({
  code,
  type: 'PVZ',
  is_handout: true,
  status: 'ACTIVE',
  name: 'Пункт выдачи',
  location: { country_code: 'RU', city_code: 44, address },
  weight_min: 0,
  weight_max: 10,
  length_max: 100,
  width_max: 100,
  height_max: 100,
});
const tariff = {
  currency: 'RUB',
  total_sum: 489.35,
  delivery_sum: 370,
  period_min: 3,
  period_max: 7,
  errors: [],
  warnings: [],
};
const point = { kind: 'PICKUP_POINT', city: 44, pointCode: 'TYU1' } as const;
const courier = {
  kind: 'COURIER',
  city: 44,
  address: 'улица Ленина, дом 4',
} as const;
type TestResponse =
  unknown | ((url: URL, init: RequestInit) => unknown | Promise<unknown>);
function make(
  responses: TestResponse[],
  overrides: Record<string, string | undefined> = {},
) {
  let current: CommercialDeliveryOrder | null = order;
  let open = true;
  let time = now;
  const cfg = { ...env(), ...overrides };
  const requireOpen = jest.fn(async () => {
    if (!open) throw new DeliveryError('UNAVAILABLE');
  });
  const orders: CommercialDeliveryOrders = {
    requireOpen,
    owned: async () => current,
  };
  const http = jest
    .fn<typeof fetch>()
    .mockImplementation(async (raw, init = {}) => {
      const url = new URL(String(raw));
      expect(url.origin).toBe('https://api.cdek.ru');
      expect(init.redirect).toBe('error');
      expect(init.signal).toBeDefined();
      if (url.pathname === '/v2/oauth/token')
        return Response.json({
          access_token: 'fixture-live-token',
          token_type: 'bearer',
          expires_in: 3600,
        });
      expect(new Headers(init.headers).get('authorization')).toBe(
        'Bearer fixture-live-token',
      );
      if (!responses.length) throw Error('unexpected network call');
      const next = responses.shift();
      const data = typeof next === 'function' ? await next(url, init) : next;
      if (data instanceof Error) throw data;
      return data instanceof Response ? data : Response.json(data);
    });
  const reader = createLiveCdekDelivery(orders, cfg, http, () => time);
  return {
    reader,
    http,
    cfg,
    requireOpen,
    setOrder: (v: CommercialDeliveryOrder | null) => {
      current = v;
    },
    close: () => {
      open = false;
    },
    advance: (ms: number) => {
      time += ms;
    },
  };
}

describe('commercial CDEK delivery, fixed live transport and actor boundary', () => {
  it.each([
    { USD_CDEK_LIVE_ENABLED: undefined },
    { NODE_ENV: 'development' },
    { USD_SYNTHETIC_CANDIDATE: 'true' },
    { USD_VENUE_LAN_MODE: 'true' },
    { USD_MARKET_SANDBOX_CHECKOUT_ENABLED: 'true' },
    { USD_MARKET_COMMERCIAL_ENABLED: undefined },
    {
      USD_CDEK_LIVE_CLIENT_SECRET: undefined,
      USD_CDEK_SANDBOX_CLIENT_SECRET: 'fixture-secret',
    },
    { USD_CDEK_LIVE_BASE_URL: 'https://example.invalid' },
  ])(
    'does not construct any client when live gate/config is unsafe: %o',
    (overrides) => {
      const { reader, http } = make([], overrides);
      expect(reader).toBeNull();
      expect(http).not.toHaveBeenCalled();
    },
  );
  it('no network until an eligible owner asks; grants once with form credentials, not URL, then redacts city suggestions', async () => {
    const { reader, http } = make([
      [
        {
          code: 44,
          full_name: 'Тюмень, Тюменская область',
          country_code: 'RU',
          ignored: 'private',
        },
      ],
      [{ code: 45, full_name: 'Тюмень, другой регион', country_code: 'RU' }],
    ]);
    expect(http).not.toHaveBeenCalled();
    await expect(
      reader!.cities('stranger', 'order-1', 'Тюм'),
    ).rejects.toMatchObject({ reason: 'BINDING' });
    expect(http).not.toHaveBeenCalled();
    const a = await reader!.cities(order.buyerId, order.id, ' Тюм ');
    expect(a).toEqual([{ code: 44, label: 'Тюмень, Тюменская область' }]);
    await reader!.cities(order.buyerId, order.id, 'Тюмень');
    expect(
      http.mock.calls.filter(([url]) => String(url).endsWith('/oauth/token')),
    ).toHaveLength(1);
    const [url, request] = http.mock.calls[0];
    expect(String(url)).toBe('https://api.cdek.ru/v2/oauth/token');
    expect(request!.method).toBe('POST');
    expect(String(request!.body)).toBe(
      'grant_type=client_credentials&client_id=fixture-live-client&client_secret=fixture-live-secret',
    );
    const suggestion = new URL(String(http.mock.calls[1][0]));
    expect(suggestion.pathname).toBe('/v2/location/suggest/cities');
    expect(Object.fromEntries(suggestion.searchParams)).toEqual({
      name: 'Тюм',
      country_code: 'RU',
    });
    expect(JSON.stringify(reader)).not.toContain('fixture-live-secret');
  });
  it('scans the whole selected city before filtering and stable local pagination; cached catalogue does not bypass current ownership/open gate', async () => {
    const first = Array.from({ length: 100 }, (_, i) =>
      office('TYU' + (i + 2), 'улица Пушкина, ' + (i + 1)),
    );
    const { reader, http, close } = make([
      [city],
      (u: URL) => {
        expect(Object.fromEntries(u.searchParams)).toMatchObject({
          city_code: '44',
          country_code: 'RU',
          type: 'PVZ',
          is_handout: 'true',
          size: '100',
          page: '0',
        });
        return first;
      },
      (u: URL) => {
        expect(u.searchParams.get('page')).toBe('1');
        return [office('TYULAST', 'улица Ленина, 119')];
      },
      [city],
    ]);
    const result = await reader!.points(
      order.buyerId,
      order.id,
      44,
      'Ленина',
      0,
    );
    expect(result.items).toEqual([
      {
        code: 'TYULAST',
        city: 44,
        address: 'улица Ленина, 119',
        name: 'Пункт выдачи',
      },
    ]);
    expect(result).toMatchObject({ total: 1, hasMore: false, page: 0 });
    const another = await reader!.points(
      order.buyerId,
      order.id,
      44,
      'Пушкина',
      1,
    );
    expect(another).toMatchObject({ total: 100, hasMore: true, page: 1 });
    expect(another.items).toHaveLength(20);
    const providerPointReads = http.mock.calls.filter(
      ([url]) => new URL(String(url)).pathname === '/v2/deliverypoints',
    );
    expect(providerPointReads).toHaveLength(2);
    close();
    await expect(
      reader!.points(order.buyerId, order.id, 44, '', 0),
    ).rejects.toMatchObject({ reason: 'UNAVAILABLE' });
  });
  it('re-reads exact point and constructs a live tariff request with server parcels and selected city, not browser amounts', async () => {
    const { reader, http } = make([[city], [office()], tariff, [office()]]);
    const q = await reader!.quote(order.buyerId, order.id, point);
    expect(q).toMatchObject({
      environment: 'live',
      quote: {
        scope: { environment: 'live', carrier: 'CDEK' },
        point: { code: 'TYU1', city: 44 },
        totalKopecks: 48935,
      },
      goodsMinor: 180000,
      deliveryMinor: 48935,
      totalMinor: 228935,
      proof: 'ESTIMATE_ONLY',
    });
    const calc = http.mock.calls.find(([u]) =>
      String(u).endsWith('/calculator/tariff'),
    )!;
    expect(JSON.parse(String(calc[1]!.body))).toEqual({
      type: 1,
      currency: 1,
      tariff_code: 136,
      from_location: { code: 255 },
      to_location: { code: 44 },
      delivery_point: 'TYU1',
      packages: [{ weight: 700, length: 21, width: 16, height: 4 }],
    });
    expect(() =>
      validateStoredQuote(
        q.quote,
        q.quote.binding,
        { carrier: 'CDEK', environment: 'sandbox' },
        now,
      ),
    ).toThrow('BINDING');
    await expect(
      reader!.quote(order.buyerId, order.id, {
        ...point,
        goodsMinor: 1,
      } as any),
    ).rejects.toMatchObject({ reason: 'INPUT' });
  });
  it('requires local-looking courier address and exact city, uses server tariff and no pickup point', async () => {
    const { reader, http } = make([[city], tariff]);
    await expect(
      reader!.quote(order.buyerId, order.id, { ...courier, address: 'улица' }),
    ).rejects.toMatchObject({ reason: 'INPUT' });
    await expect(
      reader!.quote(order.buyerId, order.id, {
        ...courier,
        address: 'улица\n4',
      }),
    ).rejects.toMatchObject({ reason: 'INPUT' });
    expect(http).not.toHaveBeenCalled();
    const q = await reader!.quote(order.buyerId, order.id, courier);
    expect(q.totalMinor).toBe(228935);
    expect(q.quote.point).toBeUndefined();
    const calc = http.mock.calls.find(([u]) =>
      String(u).endsWith('/calculator/tariff'),
    )!;
    expect(JSON.parse(String(calc[1]!.body))).toMatchObject({
      tariff_code: 137,
      from_location: { code: 255 },
      to_location: { code: 44, address: courier.address },
    });
    expect(JSON.parse(String(calc[1]!.body))).not.toHaveProperty(
      'delivery_point',
    );
  });
  it('rejects selected point from another city or that cannot handle measured package', async () => {
    const { reader, http } = make([
      [city],
      [{ ...office(), location: { ...office().location, city_code: 45 } }],
      [city],
      [{ ...office(), weight_max: 0.1 }],
    ]);
    await expect(
      reader!.quote(order.buyerId, order.id, point),
    ).rejects.toMatchObject({ reason: 'POINT_UNAVAILABLE' });
    await expect(
      reader!.quote(order.buyerId, order.id, point),
    ).rejects.toMatchObject({ reason: 'POINT_UNAVAILABLE' });
    expect(
      http.mock.calls.some(([u]) => String(u).endsWith('/calculator/tariff')),
    ).toBe(false);
  });
  it('rejects incomplete or warning-bearing quote and never returns a substituted PVZ', async () => {
    const { reader } = make([
      [city],
      [office()],
      { ...tariff, warnings: [{ code: 'changed_point' }] },
    ]);
    await expect(
      reader!.quote(order.buyerId, order.id, point),
    ).rejects.toMatchObject({ reason: 'INVALID_RESPONSE' });
  });
  it('declines stale asynchronous quote if owner order changes, expires or closes', async () => {
    const { reader, setOrder } = make([
      [city],
      (_u: URL, _i: RequestInit) => {
        setOrder({ ...order, revision: 'r2', goodsMinor: 179000 });
        return tariff;
      },
    ]);
    await expect(
      reader!.quote(order.buyerId, order.id, courier),
    ).rejects.toMatchObject({ reason: 'BINDING' });
  });
  it('rejects injected foreign country/redirect or oversized provider response without leaking provider text', async () => {
    const { reader } = make([
      [{ code: 88, full_name: 'Другой город', country_code: 'KZ' }],
      new Response('private failure fixture', { status: 503 }),
      new Response('x'.repeat(2 * 1024 * 1024 + 1), {
        headers: { 'Content-Type': 'application/json' },
      }),
    ]);
    await expect(
      reader!.cities(order.buyerId, order.id, 'Тюм'),
    ).rejects.toMatchObject({ reason: 'INVALID_RESPONSE' });
    await expect(
      reader!.cities(order.buyerId, order.id, 'Тюм'),
    ).rejects.toMatchObject({ reason: 'UNAVAILABLE', message: 'UNAVAILABLE' });
    await expect(
      reader!.cities(order.buyerId, order.id, 'Тюм'),
    ).rejects.toMatchObject({ reason: 'INVALID_RESPONSE' });
  });
  it('rejects old sandbox order shape and re-checks settings before network', async () => {
    const { reader, setOrder, http, cfg } = make([]);
    setOrder({ ...order, environment: 'sandbox' } as any);
    await expect(
      reader!.cities(order.buyerId, order.id, 'Тюм'),
    ).rejects.toMatchObject({ reason: 'BINDING' });
    setOrder(order);
    cfg.USD_CDEK_LIVE_ENABLED = 'false';
    await expect(
      reader!.cities(order.buyerId, order.id, 'Тюм'),
    ).rejects.toMatchObject({ reason: 'UNAVAILABLE' });
    expect(http).not.toHaveBeenCalled();
  });
});

describe('live delivery fail-closed in uncertain or racing cases', () => {
  it('does not imply a match on a partially repeated provider office page', async () => {
    const repeated = Array.from({ length: 100 }, (_, i) =>
      office('TYU' + (i + 1), 'улица Пушкина, ' + (i + 1)),
    );
    const { reader } = make([[city], repeated, repeated]);
    await expect(
      reader!.points(order.buyerId, order.id, 44, 'Ленина', 0),
    ).rejects.toMatchObject({ reason: 'INVALID_RESPONSE' });
  });
  it('rejects selected city with foreign or mismatched code before forwarding address', async () => {
    const { reader, http } = make([[{ ...city, code: 45 }]]);
    await expect(
      reader!.quote(order.buyerId, order.id, courier),
    ).rejects.toMatchObject({ reason: 'BINDING' });
    expect(
      http.mock.calls.some(([u]) => String(u).endsWith('/calculator/tariff')),
    ).toBe(false);
  });
  it('does not send courier address after order ownership changes during location read', async () => {
    const { reader, http, setOrder } = make([
      () => {
        setOrder({ ...order, buyerId: 'owner-2' });
        return [city];
      },
    ]);
    await expect(
      reader!.quote(order.buyerId, order.id, courier),
    ).rejects.toMatchObject({ reason: 'BINDING' });
    expect(
      http.mock.calls.some(([u]) => String(u).endsWith('/calculator/tariff')),
    ).toBe(false);
  });
  it('does not return a quote after the selected point moves or closes in flight', async () => {
    const { reader } = make([
      [city],
      [office()],
      tariff,
      [{ ...office(), status: 'CLOSED' }],
    ]);
    await expect(
      reader!.quote(order.buyerId, order.id, point),
    ).rejects.toMatchObject({ reason: 'POINT_UNAVAILABLE' });
  });
  it('rejects a stale quote when the hold expires during a carrier request', async () => {
    const { reader, advance } = make([
      [city],
      () => {
        advance(700000);
        return tariff;
      },
    ]);
    await expect(
      reader!.quote(order.buyerId, order.id, courier),
    ).rejects.toMatchObject({ reason: 'STALE_QUOTE' });
  });
  it('coalesces OAuth grants on independent buyer orders and does not permit rotated secrets in the old client', async () => {
    const cfg = env();
    const gate = jest.fn(async () => {});
    const grants = jest.fn<typeof fetch>().mockImplementation(async (raw) => {
      if (String(raw).endsWith('/oauth/token')) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return Response.json({
          access_token: 'fixture-call',
          token_type: 'bearer',
          expires_in: 3600,
        });
      }
      return Response.json([
        { code: 44, full_name: 'Тюмень', country_code: 'RU' },
      ]);
    });
    const owned = async (buyerId: string, id: string) => ({
      ...order,
      id,
      buyerId,
    });
    const reader = createLiveCdekDelivery(
      { requireOpen: gate, owned },
      cfg,
      grants,
      () => now,
    )!;
    await Promise.all([
      reader.cities('first', 'order-1', 'Тюм'),
      reader.cities('second', 'order-2', 'Тюм'),
    ]);
    expect(
      grants.mock.calls.filter(([url]) => String(url).endsWith('/oauth/token')),
    ).toHaveLength(1);
    cfg.USD_CDEK_LIVE_CLIENT_SECRET = 'fixture-new-secret';
    await expect(
      reader.cities('first', 'order-1', 'Тюм'),
    ).rejects.toMatchObject({ reason: 'UNAVAILABLE' });
  });
  it('refuses another calculation on the same order while the original is pending and never retries a provider call blindly', async () => {
    let unblock!: () => void;
    const pending = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    const { reader, http } = make([
      async () => {
        await pending;
        return [city];
      },
      tariff,
    ]);
    const flight = reader!.quote(order.buyerId, order.id, courier);
    await expect(
      reader!.quote(order.buyerId, order.id, courier),
    ).rejects.toMatchObject({ reason: 'UNAVAILABLE' });
    unblock();
    await expect(flight).resolves.toMatchObject({ deliveryMinor: 48935 });
    expect(
      http.mock.calls.filter(([u]) => String(u).endsWith('/calculator/tariff')),
    ).toHaveLength(1);
  });
});
