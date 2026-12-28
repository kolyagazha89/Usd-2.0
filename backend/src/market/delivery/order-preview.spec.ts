import { jest } from '@jest/globals';
import {
  OrderDeliveryPreview,
  type HeldOrder,
  type PreviewSettings,
} from './order-preview';
import { createOrderPreview, previewConfig } from './order-preview.module';
import { CdekSandboxReader } from './cdek-sandbox.adapter';
import type { DeliveryReader } from './delivery-contract';
const now = Date.parse('2026-03-01T10:00:00Z');
const line = {
  inventoryId: 'stock-1',
  quantity: 2,
  issuedQuantity: 0,
  priceMinor: 90000,
  subtotalMinor: 180000,
  inventory: {
    skuId: 'blue-m',
    warehouseId: 'wh1',
    sku: { currency: 'RUB', isActive: true, product: { isActive: true } },
  },
};
const order: HeldOrder = {
  id: 'order-1',
  userId: 'buyer-a',
  state: 'HELD',
  receivingMethod: 'COURIER',
  warehouseId: 'wh1',
  warehouse: { isActive: true },
  currency: 'RUB',
  totalMinor: 180000,
  expiresAt: new Date(now + 60000),
  lines: [line],
};
const cfg: PreviewSettings = {
  orderIds: ['order-1'],
  originCities: { wh1: 255 },
  packagesBySku: {
    'blue-m': {
      mode: 'SEALED_UNIT',
      grams: 800,
      lengthCm: 30,
      widthCm: 8,
      heightCm: 7,
    },
  },
  tariffs: { COURIER: 137, PICKUP_POINT: 136 },
  destinationCity: 44,
  syntheticStreet: 'Тестовая улица, 4',
};
const env = {
  USD_CDEK_ORDER_PREVIEW: 'true',
  USD_MARKET_PILOT_ENABLED: 'true',
  USD_MARKET_SANDBOX_CHECKOUT_ENABLED: 'true',
  USD_SYNTHETIC_CANDIDATE: 'true',
  USD_CDEK_ORDER_PREVIEW_CONFIG: JSON.stringify(cfg),
};
function fixture(q: HeldOrder = order, c: PreviewSettings | null = cfg) {
  let time = now;
  let source: HeldOrder | null = q;
  const owned = jest.fn<(a: string, b: string) => Promise<HeldOrder | null>>(
    async (a, b) => (source?.userId === a && source.id === b ? source : null),
  );
  const http = jest.fn<typeof fetch>().mockImplementation(async (path) =>
    String(path).includes('/deliverypoints')
      ? Response.json([
          {
            code: 'PVZ1',
            type: 'PVZ',
            location: {
              country_code: 'RU',
              city_code: 44,
              address: 'Тестовый ПВЗ',
            },
          },
        ])
      : Response.json({
          currency: 'RUB',
          total_sum: 470.1,
          period_min: 2,
          period_max: 4,
        }),
  );
  const reader = new CdekSandboxReader(
    [
      { kind: 'PICKUP_POINT', code: 136 },
      { kind: 'COURIER', code: 137 },
    ],
    async () => 'synthetic',
    http,
    () => time,
  );
  const instance = new OrderDeliveryPreview(
    { owned, requireOpen: async () => {} },
    () => c,
    reader,
    () => time,
  );
  return {
    instance,
    owned,
    http,
    reader,
    setOrder: (o: HeldOrder | null) => {
      source = o;
    },
    time: (t: number) => {
      time = t;
    },
  };
}
describe('sandbox order delivery preview', () => {
  it('advertises only a current owned measured hold without contacting the carrier', async () => {
    const f = fixture();
    await expect(
      f.instance.availability('buyer-a', 'order-1'),
    ).resolves.toEqual({
      environment: 'sandbox',
      modes: ['PICKUP_POINT', 'COURIER'],
      expiresAt: order.expiresAt.toISOString(),
    });
    await expect(f.instance.availability('other', 'order-1')).rejects.toThrow(
      'HIDDEN',
    );
    f.time(order.expiresAt.getTime());
    await expect(f.instance.availability('buyer-a', 'order-1')).rejects.toThrow(
      'ORDER_CHANGED',
    );
    expect(f.http).not.toHaveBeenCalled();
  });

  it.each(['cancelled', 'expired', 'changed-line', 'lost-owner'] as const)(
    'discards the delayed point list when the original reservation is %s',
    async (change) => {
      const f = fixture();
      f.http.mockImplementationOnce(async () => {
        if (change === 'cancelled')
          f.setOrder({ ...order, state: 'CANCELLED' });
        if (change === 'expired') f.time(order.expiresAt.getTime());
        if (change === 'changed-line')
          f.setOrder({
            ...order,
            totalMinor: 90000,
            lines: [{ ...line, quantity: 1, subtotalMinor: 90000 }],
          });
        if (change === 'lost-owner') f.setOrder(null);
        return Response.json([
          {
            code: 'PVZ1',
            type: 'PVZ',
            location: {
              country_code: 'RU',
              city_code: 44,
              address: 'Тестовый ПВЗ',
            },
          },
        ]);
      });
      await expect(f.instance.points('buyer-a', 'order-1')).rejects.toThrow(
        change === 'lost-owner' ? 'HIDDEN' : 'ORDER_CHANGED',
      );
      expect(f.http).toHaveBeenCalledTimes(1);
    },
  );

  it('quotes the real held quantities and SKUs from one warehouse; returns total and working-day range, not a payable order', async () => {
    const f = fixture();
    const card = await f.instance.create('buyer-a', 'order-1', {
      kind: 'PICKUP_POINT',
      pointCode: 'PVZ1',
    });
    expect(card).toMatchObject({
      goodsMinor: 180000,
      deliveryMinor: 47010,
      totalMinor: 227010,
      environment: 'sandbox',
      point: { code: 'PVZ1' },
      workingDays: { min: 2, max: 4 },
      expiresAt: order.expiresAt.toISOString(),
    });
    expect(JSON.stringify(card)).not.toContain('checkoutRevision');
    const payload = JSON.parse(String(f.http.mock.calls[1][1]?.body));
    expect(payload.packages).toEqual([
      { weight: 800, length: 30, width: 8, height: 7 },
      { weight: 800, length: 30, width: 8, height: 7 },
    ]);
    expect(payload).toMatchObject({
      tariff_code: 136,
      from_location: { code: 255 },
      to_location: { code: 44 },
    });
    expect(await f.instance.review('buyer-a', 'order-1', card.quoteId)).toEqual(
      card,
    );
    expect(f.http).toHaveBeenCalledTimes(2);
  });
  it('expiry is constrained by the real reservation, not the longer carrier lease', async () => {
    const f = fixture();
    const card = await f.instance.create('buyer-a', 'order-1', {
      kind: 'COURIER',
    });
    f.time(order.expiresAt.getTime());
    await expect(
      f.instance.review('buyer-a', 'order-1', card.quoteId),
    ).rejects.toThrow('EXPIRED');
  });
  it('never sends user-entered address to sandbox; shipping name/PII not in provider request', async () => {
    const f = fixture();
    await f.instance.create('buyer-a', 'order-1', {
      kind: 'COURIER',
      address: 'REAL customer address',
    } as { kind: 'COURIER' });
    const body = String(f.http.mock.calls[0][1]?.body);
    expect(body).toContain(cfg.syntheticStreet);
    expect(body).not.toContain('REAL');
    expect(body).not.toContain('buyer-a');
  });
  it('rejects second buyer and unknown order without leaking another buyer quote', async () => {
    const f = fixture();
    await expect(
      f.instance.create('stranger', 'order-1', { kind: 'COURIER' }),
    ).rejects.toThrow('HIDDEN');
    await expect(
      f.instance.create('buyer-a', 'not-listed', { kind: 'COURIER' }),
    ).rejects.toThrow('HIDDEN');
    expect(f.http).not.toHaveBeenCalled();
    const q = await f.instance.create('buyer-a', 'order-1', {
      kind: 'COURIER',
    });
    await expect(
      f.instance.review('stranger', 'order-1', q.quoteId),
    ).rejects.toThrow('HIDDEN');
    await expect(
      f.instance.review('buyer-a', 'order-2', q.quoteId),
    ).rejects.toThrow('HIDDEN');
  });
  it.each([
    { state: 'TEST_PAID' },
    { receivingMethod: 'EVENT' },
    { receivingMethod: 'PICKUP' },
    { totalMinor: 100 },
    { currency: 'USD' },
    { expiresAt: new Date(now) },
    { warehouse: { isActive: false } },
    { lines: [{ ...line, issuedQuantity: 1 }] },
    { lines: [{ ...line, quantity: 26 }] },
    {
      lines: [
        { ...line, inventory: { ...line.inventory, warehouseId: 'wh2' } },
      ],
    },
    {
      lines: [
        {
          ...line,
          inventory: {
            ...line.inventory,
            sku: { ...line.inventory.sku, product: { isActive: false } },
          },
        },
      ],
    },
  ])('rejects invalid reservation without calling CDEK: %p', async (delta) => {
    const f = fixture({ ...order, ...delta });
    await expect(
      f.instance.create('buyer-a', 'order-1', { kind: 'COURIER' }),
    ).rejects.toThrow('ORDER_CHANGED');
    expect(f.http).not.toHaveBeenCalled();
  });
  it.each([
    { originCities: {} },
    { packagesBySku: {} },
    {
      packagesBySku: {
        'blue-m': {
          mode: 'SEALED_UNIT',
          grams: 0,
          lengthCm: 1,
          widthCm: 2,
          heightCm: 3,
        },
      },
    },
  ])(
    'requires measured SKU shipping dimensions and true warehouse source: %p',
    async (delta) => {
      const f = fixture(order, { ...cfg, ...delta } as PreviewSettings);
      await expect(
        f.instance.create('buyer-a', 'order-1', { kind: 'COURIER' }),
      ).rejects.toThrow('MISSING_PACKING');
      expect(f.http).not.toHaveBeenCalled();
    },
  );
  it('rejects a change between tariff calculation and return to user', async () => {
    const f = fixture();
    f.owned
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce({ ...order, state: 'EXPIRED' });
    await expect(
      f.instance.create('buyer-a', 'order-1', { kind: 'COURIER' }),
    ).rejects.toThrow('ORDER_CHANGED');
    expect(f.http).toHaveBeenCalledTimes(1);
  });
  it('does not re-use an old price if quantities or item identity changed', async () => {
    const f = fixture();
    const card = await f.instance.create('buyer-a', 'order-1', {
      kind: 'COURIER',
    });
    f.setOrder({
      ...order,
      totalMinor: 90000,
      lines: [{ ...line, quantity: 1, subtotalMinor: 90000 }],
    });
    await expect(
      f.instance.review('buyer-a', 'order-1', card.quoteId),
    ).rejects.toThrow('BINDING');
  });
  it('only serves the last preview for an order and no package info to other buyers', async () => {
    const f = fixture();
    const a = await f.instance.create('buyer-a', 'order-1', {
      kind: 'COURIER',
    });
    const b = await f.instance.create('buyer-a', 'order-1', {
      kind: 'PICKUP_POINT',
      pointCode: 'PVZ1',
    });
    expect(a.quoteId).not.toBe(b.quoteId);
    await expect(
      f.instance.review('buyer-a', 'order-1', a.quoteId),
    ).rejects.toThrow('HIDDEN');
  });
  it('fails closed without opt-in before opening DB or network', async () => {
    const owned = jest.fn();
    const f = fixture(order, null);
    await expect(f.instance.points('buyer-a', 'order-1')).rejects.toThrow(
      'HIDDEN',
    );
    expect(f.owned).not.toHaveBeenCalled();
    const app = createOrderPreview(
      { marketOrder: { findFirst: owned } } as never,
      {},
    );
    await expect(
      app.create('buyer-a', 'order-1', { kind: 'COURIER' }),
    ).rejects.toThrow('HIDDEN');
    expect(owned).not.toHaveBeenCalled();
  });
  it.each([
    { USD_CDEK_ORDER_PREVIEW: 'false' },
    { USD_SYNTHETIC_CANDIDATE: 'false' },
    { USD_VENUE_LAN_MODE: 'true' },
    { USD_MARKET_PILOT_ENABLED: 'false' },
    { USD_CDEK_ORDER_PREVIEW_CONFIG: '{}' },
    { USD_CDEK_ORDER_PREVIEW_CONFIG: '{' },
  ])(
    'checks all sandbox flags and rejects empty packing settings: %p',
    (delta) => {
      expect(previewConfig({ ...env, ...delta })).toBeNull();
    },
  );
  it('the real Prisma select scopes id + authenticated user, reads quantities, actual SKU and warehouse, with no writes', async () => {
    const read = jest.fn().mockResolvedValue(null as never);
    const app = createOrderPreview(
      {
        marketOrder: { findFirst: read },
        siteSettings: {
          findUnique: async () => ({
            navigation: { featureControls: { marketPilot: true } },
            market: { storefrontPaused: false },
          }),
        },
      } as never,
      { ...env, USD_CDEK_SANDBOX_TOKEN: 'synthetic' },
    );
    await expect(
      app.create('buyer-a', 'order-1', { kind: 'COURIER' }),
    ).rejects.toThrow('HIDDEN');
    expect(read).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'order-1',
          userId: 'buyer-a',
          state: 'HELD',
          receivingMethod: 'COURIER',
        },
        select: expect.objectContaining({
          lines: {
            select: expect.objectContaining({
              quantity: true,
              inventory: {
                select: expect.objectContaining({
                  skuId: true,
                  warehouseId: true,
                }),
              },
            }),
          },
        }),
      }),
    );
  });
  it('rejects a response bound to other carrier/environment instead of storing it', async () => {
    const f = fixture();
    const testReader: DeliveryReader = {
      pickupPoints: async () => [],
      observe: f.reader.observe.bind(f.reader),
      quote: async (i) => ({
        ...(await f.reader.quote(i)),
        scope: { carrier: 'CDEK', environment: 'live' },
      }),
    };
    const app = new OrderDeliveryPreview(
      { owned: f.owned, requireOpen: async () => {} },
      () => cfg,
      testReader,
      () => now,
    );
    await expect(
      app.create('buyer-a', 'order-1', { kind: 'COURIER' }),
    ).rejects.toThrow('BINDING');
  });
  it.each([
    { marketPilot: false, storefrontPaused: false, reason: 'HIDDEN' },
    { marketPilot: true, storefrontPaused: true, reason: 'PAUSED' },
  ])(
    'live CMS $reason blocks quotes and points before order reads or carrier requests',
    async (v) => {
      const owned = jest.fn(),
        http = jest.fn<typeof fetch>();
      const app = createOrderPreview(
        {
          marketOrder: { findFirst: owned },
          siteSettings: {
            findUnique: async () => ({
              navigation: { featureControls: { marketPilot: v.marketPilot } },
              market: { storefrontPaused: v.storefrontPaused },
            }),
          },
        } as never,
        { ...env, USD_CDEK_SANDBOX_TOKEN: 'synthetic' },
        http,
      );
      await expect(
        app.create('buyer-a', 'order-1', { kind: 'COURIER' }),
      ).rejects.toThrow(v.reason);
      await expect(app.points('buyer-a', 'order-1')).rejects.toThrow(v.reason);
      expect(owned).not.toHaveBeenCalled();
      expect(http).not.toHaveBeenCalled();
    },
  );
  it('if CMS is paused in flight, rejects the quote, the next request, and a previously cached quote, without another carrier call', async () => {
    let paused = false;
    const owned = jest.fn(async () => ({
      ...order,
      expiresAt: new Date(Date.now() + 60_000),
    }));
    const http = jest.fn<typeof fetch>().mockImplementation(async () =>
      Response.json({
        currency: 'RUB',
        total_sum: 470,
        period_min: 1,
        period_max: 4,
      }),
    );
    const app = createOrderPreview(
      {
        marketOrder: { findFirst: owned },
        siteSettings: {
          findUnique: async () => ({
            navigation: { featureControls: { marketPilot: true } },
            market: { storefrontPaused: paused },
          }),
        },
      } as never,
      { ...env, USD_CDEK_SANDBOX_TOKEN: 'synthetic' },
      http,
    );
    const future = new Date(Date.now() + 60000);
    owned.mockImplementation(async () => ({ ...order, expiresAt: future }));
    const old = await app.create('buyer-a', 'order-1', { kind: 'COURIER' });
    http.mockImplementationOnce(async () => {
      paused = true;
      return Response.json({
        currency: 'RUB',
        total_sum: 500,
        period_min: 1,
        period_max: 4,
      });
    });
    await expect(
      app.create('buyer-a', 'order-1', { kind: 'COURIER' }),
    ).rejects.toThrow('PAUSED');
    const reads = owned.mock.calls.length;
    await expect(app.review('buyer-a', 'order-1', old.quoteId)).rejects.toThrow(
      'PAUSED',
    );
    await expect(
      app.create('buyer-a', 'order-1', { kind: 'COURIER' }),
    ).rejects.toThrow('PAUSED');
    expect(http).toHaveBeenCalledTimes(2);
    expect(owned).toHaveBeenCalledTimes(reads);
  });
  it('review of A that is already waiting for DB cannot return A after quote B replaces it', async () => {
    const f = fixture();
    const first = await f.instance.create('buyer-a', 'order-1', {
      kind: 'COURIER',
    });
    let began!: () => void, release!: (o: HeldOrder) => void;
    const entered = new Promise<void>((r) => (began = r));
    f.owned.mockImplementationOnce(
      () =>
        new Promise<HeldOrder>((resolve) => {
          release = resolve;
          began();
        }),
    );
    const checking = f.instance.review('buyer-a', 'order-1', first.quoteId);
    await entered;
    const later = await f.instance.create('buyer-a', 'order-1', {
      kind: 'PICKUP_POINT',
      pointCode: 'PVZ1',
    });
    release(order);
    await expect(checking).rejects.toThrow('HIDDEN');
    await expect(
      f.instance.review('buyer-a', 'order-1', later.quoteId),
    ).resolves.toEqual(later);
  });
  it('if the operator pauses after PVZ validation, the tariff POST is never sent', async () => {
    let paused = false;
    const fixed = { ...order, expiresAt: new Date(Date.now() + 60_000) };
    const http = jest.fn<typeof fetch>().mockImplementation(async (path) => {
      expect(String(path)).toContain('/deliverypoints');
      paused = true;
      return Response.json([
        {
          code: 'PVZ1',
          type: 'PVZ',
          location: {
            country_code: 'RU',
            city_code: 44,
            address: 'Тестовый ПВЗ',
          },
        },
      ]);
    });
    const app = createOrderPreview(
      {
        marketOrder: { findFirst: async () => fixed },
        siteSettings: {
          findUnique: async () => ({
            navigation: { featureControls: { marketPilot: true } },
            market: { storefrontPaused: paused },
          }),
        },
      } as never,
      { ...env, USD_CDEK_SANDBOX_TOKEN: 'synthetic' },
      http,
    );
    await expect(
      app.create('buyer-a', 'order-1', {
        kind: 'PICKUP_POINT',
        pointCode: 'PVZ1',
      }),
    ).rejects.toThrow();
    expect(http).toHaveBeenCalledTimes(1);
  });
  it('does not return a lease if its shorter order hold elapsed during the final asynchronous gate', async () => {
    const f = fixture();
    let t = now;
    let count = 0;
    let finalGate = false;
    const open = async () => {
      if (finalGate && ++count === 2) t = order.expiresAt.getTime();
    };
    const app = new OrderDeliveryPreview(
      { owned: f.owned, requireOpen: open },
      () => cfg,
      f.reader,
      () => t,
    );
    const q = await app.create('buyer-a', 'order-1', { kind: 'COURIER' });
    finalGate = true;
    await expect(app.review('buyer-a', 'order-1', q.quoteId)).rejects.toThrow(
      'EXPIRED',
    );
  });
});
