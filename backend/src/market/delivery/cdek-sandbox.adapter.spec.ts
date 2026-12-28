import { jest } from '@jest/globals';
import { CdekSandboxReader } from './cdek-sandbox.adapter';
import { validateStoredQuote, type QuoteInput } from './delivery-contract';
const now = Date.parse('2026-03-01T10:00:00Z');
const binding = {
  providerId: '78ec788b-47ff-4873-8997-32100f8add00',
  sellerReference: 'test-order-744',
  trackingNumber: '1000021222',
};
const input: QuoteInput = {
  checkoutRevision: 'test-cart:rev2',
  originCity: 255,
  tariffCode: 136,
  destination: { kind: 'PICKUP_POINT', city: 44, pointCode: 'TEST1' },
  parcels: [{ grams: 700, lengthCm: 21, widthCm: 16, heightCm: 4 }],
};
const office = {
  code: 'TEST1',
  type: 'PVZ',
  location: { country_code: 'RU', city_code: 44, address: 'Тестовый пункт' },
  weight_min: 0,
  weight_max: 1,
};
const tariff = {
  currency: 'RUB',
  total_sum: 489.35,
  delivery_sum: 370,
  period_min: 3,
  period_max: 7,
};
function make(...payloads: unknown[]) {
  const http = jest.fn<typeof fetch>().mockImplementation(async () => {
    const x = payloads.shift();
    if (x instanceof Error) throw x;
    return x instanceof Response ? x : Response.json(x);
  });
  const reader = new CdekSandboxReader(
    [
      { code: 136, kind: 'PICKUP_POINT' },
      { code: 137, kind: 'COURIER' },
    ],
    async () => 'synthetic',
    http,
    () => now,
  );
  return { http, reader };
}
function entity(events: unknown[], extra: object = {}) {
  return {
    entity: {
      uuid: binding.providerId,
      number: binding.sellerReference,
      cdek_number: binding.trackingNumber,
      statuses: events,
      ...extra,
    },
  };
}
const delivered = { code: 'DELIVERED', date_time: '2026-02-28T15:00:00+05:00' };
const dispatched = {
  code: 'READY_FOR_SHIPMENT_IN_SENDER_CITY',
  date_time: '2026-02-27T15:00:00+05:00',
};
const courier: QuoteInput = {
  ...input,
  destination: { kind: 'COURIER', city: 44, address: 'Тестовая ул., 4' },
  tariffCode: 137,
};
describe('carrier-neutral leasing and CDEK isolated read adapter', () => {
  it('resolves the selected PVZ and provider total in kopecks, preserves working-day range, with all I/O confined to sandbox', async () => {
    const { reader, http } = make([office], tariff);
    const q = await reader.quote(input);
    expect(q).toMatchObject({
      currency: 'RUB',
      totalKopecks: 48935,
      point: { code: 'TEST1', city: 44 },
      workingDays: { min: 3, max: 7 },
      scope: { carrier: 'CDEK', environment: 'sandbox' },
    });
    const [url, opts] = http.mock.calls[0];
    expect(new URL(String(url)).searchParams.get('is_handout')).toBe('true');
    expect(opts?.method).toBe('GET');
    const [calc, init] = http.mock.calls[1];
    expect(calc).toBe('https://api.edu.cdek.ru/v2/calculator/tariff');
    expect(init?.redirect).toBe('error');
    expect(JSON.parse(String(init?.body))).toEqual({
      type: 1,
      currency: 1,
      tariff_code: 136,
      from_location: { code: 255 },
      to_location: { code: 44 },
      packages: [{ weight: 700, length: 21, width: 16, height: 4 }],
    });
    expect(
      [
        q,
        q.point,
        q.binding,
        q.binding.destination,
        q.binding.parcels,
        q.binding.parcels[0],
        q.workingDays,
      ].every(Object.isFrozen),
    ).toBe(true);
    expect(() =>
      validateStoredQuote(q, input, q.scope, q.expiresAt - 1),
    ).not.toThrow();
    for (const change of [
      { checkoutRevision: 'different' },
      { originCity: 1 },
      { parcels: [{ ...input.parcels[0], grams: 701 }] },
      {
        destination: {
          kind: 'PICKUP_POINT' as const,
          city: 44,
          pointCode: 'OTHER',
        },
      },
    ])
      expect(() =>
        validateStoredQuote(q, { ...input, ...change }, q.scope, now),
      ).toThrow('BINDING');
    expect(() =>
      validateStoredQuote(q, input, { ...q.scope, environment: 'live' }, now),
    ).toThrow('BINDING');
    for (const t of [now - 1, q.expiresAt, NaN])
      expect(() => validateStoredQuote(q, input, q.scope, t)).toThrow(
        'STALE_QUOTE',
      );
  });
  it('takes an immediate detached input snapshot before reading the provider', async () => {
    const { reader } = make([office], tariff);
    const req = { ...input, parcels: input.parcels.map((p) => ({ ...p })) };
    const call = reader.quote(req);
    req.parcels[0].grams = 250;
    expect((await call).binding.parcels[0].grams).toBe(700);
  });
  it('courier tariff uses actual requested street address and no PVZ', async () => {
    const { reader, http } = make(tariff);
    const q = await reader.quote(courier);
    expect(q.point).toBeUndefined();
    expect(JSON.parse(String(http.mock.calls[0][1]?.body)).to_location).toEqual(
      { code: 44, address: 'Тестовая ул., 4' },
    );
  });
  it.each([
    { tariffCode: 137 },
    { parcels: [] },
    { parcels: [{ grams: 0 }] },
    { originCity: -1 },
    { checkoutRevision: '' },
  ])(
    'rejects invalid/unapproved input before talking to the carrier: %p',
    async (change) => {
      const { reader, http } = make();
      await expect(
        reader.quote({ ...input, ...change } as QuoteInput),
      ).rejects.toThrow('INPUT');
      expect(http).not.toHaveBeenCalled();
    },
  );
  it.each([
    [],
    [office, office],
    [{ ...office, type: 'POSTAMAT' }],
    [{ ...office, is_handout: false }],
    [{ ...office, weight_max: 0.6 }],
    [{ ...office, weight_min: 0.7 }],
    [{ ...office, location: { ...office.location, city_code: 123 } }],
  ])(
    'rejects unavailable or ineligible exact point without quoting',
    async (...args: unknown[]) => {
      const rows = args.filter((v) => typeof v === 'object');
      const { reader, http } = make(rows);
      await expect(reader.quote(input)).rejects.toThrow('POINT_UNAVAILABLE');
      expect(http).toHaveBeenCalledTimes(1);
    },
  );
  it('lists only local Russian handout points; no personal phone/details in result', async () => {
    const { reader, http } = make([
      office,
      { ...office, location: { ...office.location, country_code: 'KZ' } },
      { ...office, is_handout: false },
    ]);
    expect(await reader.pickupPoints(44, 1)).toEqual([
      { code: 'TEST1', city: 44, address: 'Тестовый пункт' },
    ]);
    expect(
      new URL(String(http.mock.calls[0][0])).searchParams.get('page'),
    ).toBe('1');
  });
  it.each([
    { currency: 'USD' },
    { total_sum: undefined },
    { total_sum: -1 },
    { total_sum: 3.333 },
    { period_min: 10, period_max: 1 },
    { errors: [{ code: 'tariff_unavailable' }] },
  ])('never falls back to guessed delivery price: %p', async (change) => {
    await expect(
      make({ ...tariff, ...change }).reader.quote(courier),
    ).rejects.toThrow('INVALID_RESPONSE');
  });
  it.each([
    new Error('timeout'),
    new Response(null, { status: 429 }),
    new Response(null, { status: 502 }),
    new Response('not json'),
  ])('outages do not yield a free shipment', async (bad) => {
    await expect(make(bad).reader.quote(courier)).rejects.toThrow(
      'UNAVAILABLE',
    );
  });
  it('sorting authenticated observations by timestamp handles provider response order', async () => {
    const { reader, http } = make(entity([dispatched, delivered]));
    expect(await reader.observe(binding)).toEqual({
      state: 'DELIVERED',
      rawStatus: 'DELIVERED',
      trackingNumber: binding.trackingNumber,
      timestamp: '2026-02-28T10:00:00.000Z',
    });
    expect(http.mock.calls[0][0]).toBe(
      `https://api.edu.cdek.ru/v2/orders/${binding.providerId}`,
    );
    expect(http.mock.calls[0][1]?.method).toBe('GET');
  });
  it.each([
    { uuid: '00000000-0000-0000-0000-000000000000' },
    { number: 'other' },
    { cdek_number: '00000001' },
  ])('never associates a different shipment: %p', async (changed) => {
    await expect(
      make(entity([delivered], changed)).reader.observe(binding),
    ).rejects.toThrow('BINDING');
  });
  it('latest unknown status does not fall back to an older terminal status', async () => {
    expect(
      await make(
        entity([dispatched, { ...delivered, code: 'NEW_CARRIER_CODE' }]),
      ).reader.observe(binding),
    ).toMatchObject({ state: 'UNKNOWN' });
  });
  it.each([
    [{ code: 'DELIVERED', date_time: 'not a date' }],
    [{ ...delivered, date_time: '2030-01-01T00:00:00Z' }],
    [delivered, { ...delivered, code: 'NOT_DELIVERED' }],
    [],
  ])('refuses ambiguous or malformed timeline', async (...args: unknown[]) => {
    await expect(
      make(entity(args.filter((a) => typeof a === 'object'))).reader.observe(
        binding,
      ),
    ).rejects.toThrow('INVALID_RESPONSE');
  });
  it('accepts safe integer carrier numbers without coercing unsafe or other values', async () => {
    expect(
      await make(
        entity([delivered], { cdek_number: Number(binding.trackingNumber) }),
      ).reader.observe(binding),
    ).toMatchObject({ state: 'DELIVERED' });
    await expect(
      make(
        entity([delivered], { cdek_number: Number.MAX_SAFE_INTEGER + 1 }),
      ).reader.observe(binding),
    ).rejects.toThrow('BINDING');
  });
  it.each(['is_return','is_reverse','is_client_return'])('does not report %s as buyer delivery', async (flag) => {
    await expect(
      make(entity([delivered], { [flag]: true })).reader.observe(binding),
    ).rejects.toThrow('BINDING');
  });
  it('rejects invalid calendar dates even when JS normalizes them', async () => {
    await expect(
      make(
        entity([{ ...delivered, date_time: '2026-02-31T12:00:00Z' }]),
      ).reader.observe(binding),
    ).rejects.toThrow('INVALID_RESPONSE');
  });
  it('accepts an explicitly empty provider errors array', async () => {
    expect(
      (await make({ ...tariff, errors: [] }).reader.quote(courier))
        .totalKopecks,
    ).toBe(48935);
  });
  it('normalizes JSONB object-key order and rejects unreadable stored expiry', async () => {
    const q = await make(tariff).reader.quote(courier);
    const { destination, parcels, tariffCode, originCity, checkoutRevision } =
      q.binding;
    const persisted = {
      ...q,
      binding: {
        destination,
        parcels,
        tariffCode,
        originCity,
        checkoutRevision,
      },
    };
    expect(() =>
      validateStoredQuote(persisted, courier, q.scope, now),
    ).not.toThrow();
    expect(() =>
      validateStoredQuote(
        { ...persisted, expiresAt: NaN },
        courier,
        q.scope,
        now,
      ),
    ).toThrow('STALE_QUOTE');
  });
  it('refuses a stored quote with any lifetime beyond the shared five-minute policy', async () => {
    const q = await make(tariff).reader.quote(courier);
    expect(() =>
      validateStoredQuote(
        { ...q, expiresAt: q.obtainedAt + 86400000 },
        courier,
        q.scope,
        q.obtainedAt,
      ),
    ).toThrow('STALE_QUOTE');
  });
  it.each(['false', 'true', 0, 1, null])(
    'explicit malformed handout flag %p is never accepted',
    async (flag) => {
      const off = { ...office, is_handout: flag };
      expect(await make([off]).reader.pickupPoints(44)).toEqual([]);
      await expect(make([off]).reader.quote(input)).rejects.toThrow(
        'POINT_UNAVAILABLE',
      );
    },
  );
  it('reads a delivered order after an unrelated rejected historical update', async () => {
    const response = {
      ...entity([delivered]),
      requests: [
        { type: 'UPDATE', state: 'INVALID', errors: [{ code: 'historical' }] },
        { type: 'GET', state: 'SUCCESSFUL' },
      ],
    };
    expect(await make(response).reader.observe(binding)).toMatchObject({
      state: 'DELIVERED',
    });
  });
  it('does not trust a rejected current GET despite success of a historical GET/updates', async () => {
    const response = {
      ...entity([delivered]),
      requests: [
        { type: 'GET', state: 'SUCCESSFUL', date_time: '2026-02-25T10:00:00Z' },
        { type: 'UPDATE', state: 'SUCCESSFUL' },
        { type: 'GET', state: 'INVALID', date_time: '2026-02-27T10:00:00Z' },
      ],
    };
    await expect(make(response).reader.observe(binding)).rejects.toThrow(
      'INVALID_RESPONSE',
    );
  });
});
