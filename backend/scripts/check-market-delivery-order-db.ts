/** Explicit isolated PostgreSQL integration test. No production settings, carrier account, live network, purchases or shipment. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { createOrderPreview } from '../src/market/delivery/order-preview.module';
async function run() {
  const value = process.env.USD_MARKET_DELIVERY_TEST_DATABASE_URL;
  if (!value) throw new Error('Temporary test DB required');
  const url = new URL(value);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['127.0.0.1', 'localhost'].includes(url.hostname) ||
    url.pathname !== '/usd_market_delivery_preview_test' ||
    url.search ||
    url.hash
  )
    throw new Error('Refusing non-local or non-test DB');
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url.toString() }),
  });
  try {
    await db.siteSettings.upsert({
      where: { id: 'default' },
      create: {
        id: 'default',
        branding: {},
        homepage: {},
        stream: {},
        liveResults: {},
        navigation: { featureControls: { marketPilot: true } },
        contacts: {},
        social: {},
        seo: {},
        legal: {},
        footer: {},
        registration: {},
        market: { storefrontPaused: false },
      },
      update: {
        navigation: { featureControls: { marketPilot: true } },
        market: { storefrontPaused: false },
      },
    });
    const id = randomUUID();
    const user = await db.user.create({
      data: {
        email: `delivery-${id}@example.invalid`,
        passwordHash: 'not-a-login',
      },
    });
    const wh = await db.marketWarehouse.create({
      data: { name: 'Synthetic delivery warehouse', isActive: true },
    });
    const product = await db.marketProduct.create({
      data: { title: 'Test garment', category: 'CLOTHING', isActive: true },
    });
    const sku = await db.marketSku.create({
      data: {
        code: `TEST-${id}`,
        productId: product.id,
        variant: 'Blue / M',
        priceMinor: 90000,
        isActive: true,
      },
    });
    const stock = await db.marketInventory.create({
      data: { warehouseId: wh.id, skuId: sku.id, onHand: 5, reserved: 2 },
    });
    const order = await db.marketOrder.create({
      data: {
        warehouseId: wh.id,
        userId: user.id,
        receivingMethod: 'COURIER',
        requestKey: randomUUID(),
        currency: 'RUB',
        totalMinor: 180000,
        expiresAt: new Date(Date.now() + 180000),
        lines: {
          create: {
            inventoryId: stock.id,
            skuCode: sku.code,
            title: product.title,
            variant: sku.variant,
            priceMinor: sku.priceMinor,
            quantity: 2,
            subtotalMinor: 180000,
          },
        },
      },
    });
    const env = {
      USD_CDEK_ORDER_PREVIEW: 'true',
      USD_MARKET_PILOT_ENABLED: 'true',
      USD_MARKET_SANDBOX_CHECKOUT_ENABLED: 'true',
      USD_SYNTHETIC_CANDIDATE: 'true',
      USD_CDEK_SANDBOX_TOKEN: 'synthetic-fixture-only',
      USD_CDEK_ORDER_PREVIEW_CONFIG: JSON.stringify({
        orderIds: [order.id],
        originCities: { [wh.id]: 255 },
        packagesBySku: {
          [sku.id]: {
            mode: 'SEALED_UNIT',
            grams: 777,
            lengthCm: 24,
            widthCm: 16,
            heightCm: 7,
          },
        },
        tariffs: { COURIER: 137, PICKUP_POINT: 136 },
        destinationCity: 44,
        syntheticStreet: 'Тестовая улица, 4',
      }),
    };
    let calls = 0,
      pauseInFlight = false;
    const stub: typeof fetch = async (input, opts) => {
      calls++;
      if (pauseInFlight)
        await db.siteSettings.update({
          where: { id: 'default' },
          data: { market: { storefrontPaused: true } },
        });
      assert.equal(
        String(input),
        'https://api.edu.cdek.ru/v2/calculator/tariff',
      );
      const body = JSON.parse(String(opts?.body));
      assert.deepEqual(body.packages, [
        { weight: 777, length: 24, width: 16, height: 7 },
        { weight: 777, length: 24, width: 16, height: 7 },
      ]);
      assert.deepEqual(body.from_location, { code: 255 });
      return Response.json({
        currency: 'RUB',
        period_min: 2,
        period_max: 4,
        total_sum: 470.1,
      });
    };
    const service = createOrderPreview(db, env, stub);
    await db.siteSettings.update({
      where: { id: 'default' },
      data: { navigation: { featureControls: { marketPilot: false } } },
    });
    await assert.rejects(
      service.create(user.id, order.id, { kind: 'COURIER' }),
      /HIDDEN/,
    );
    assert.equal(calls, 0);
    await db.siteSettings.update({
      where: { id: 'default' },
      data: {
        navigation: { featureControls: { marketPilot: true } },
        market: { storefrontPaused: true },
      },
    });
    await assert.rejects(service.points(user.id, order.id), /PAUSED/);
    assert.equal(calls, 0);
    await db.siteSettings.update({
      where: { id: 'default' },
      data: { market: { storefrontPaused: false } },
    });
    await assert.rejects(
      service.create('unknown', order.id, { kind: 'COURIER' }),
      /HIDDEN/,
    );
    assert.equal(calls, 0);
    await assert.rejects(service.availability('unknown', order.id), /HIDDEN/);
    const capability = await service.availability(user.id, order.id);
    assert.deepEqual(capability, {
      environment: 'sandbox',
      modes: ['PICKUP_POINT', 'COURIER'],
      expiresAt: order.expiresAt.toISOString(),
    });
    assert.equal(calls, 0);
    const quote = await service.create(user.id, order.id, { kind: 'COURIER' });
    assert.equal(quote.deliveryMinor, 47010);
    assert.equal(quote.totalMinor, 227010);
    assert.equal(calls, 1);
    assert.deepEqual(
      await service.review(user.id, order.id, quote.quoteId),
      quote,
    );
    pauseInFlight = true;
    await assert.rejects(
      service.create(user.id, order.id, { kind: 'COURIER' }),
      /PAUSED/,
    );
    await assert.rejects(
      service.review(user.id, order.id, quote.quoteId),
      /PAUSED/,
    );
    assert.equal(calls, 2);
    pauseInFlight = false;
    await db.siteSettings.update({
      where: { id: 'default' },
      data: { market: { storefrontPaused: false } },
    });
    // A real reservation changes while the (simulated) carrier request is pending.
    let pointCalls = 0;
    const changing = createOrderPreview(db, env, async (input) => {
      pointCalls++;
      assert.match(String(input), /api\.edu\.cdek\.ru\/v2\/deliverypoints\?/);
      await db.marketOrder.update({
        where: { id: order.id },
        data: { state: 'CANCELLED' },
      });
      return Response.json([
        {
          code: 'TEST',
          type: 'PVZ',
          location: {
            country_code: 'RU',
            city_code: 77,
            address: 'Тестовый пункт',
          },
        },
      ]);
    });
    await assert.rejects(changing.points(user.id, order.id), /HIDDEN/);
    assert.equal(pointCalls, 1);
    // Reset our fixture only to exercise the separate SKU deactivation scenario below.
    await db.marketOrder.update({
      where: { id: order.id },
      data: { state: 'HELD' },
    });
    await db.marketSku.update({
      where: { id: sku.id },
      data: { isActive: false },
    });
    await assert.rejects(
      service.review(user.id, order.id, quote.quoteId),
      /ORDER_CHANGED/,
    );
    assert.equal(
      await db.marketStockMovement.count({ where: { inventoryId: stock.id } }),
      0,
    );
    assert.deepEqual(
      await db.marketInventory.findUnique({
        where: { id: stock.id },
        select: { onHand: true, reserved: true },
      }),
      { onHand: 5, reserved: 2 },
    );
    assert.equal(
      await db.marketOrder.count({ where: { id: order.id, state: 'HELD' } }),
      1,
    );
    assert.equal(calls, 2);
    console.log(
      'PASS: PostgreSQL held order, exact two SKU parcels, authenticated ownership, real warehouse, price/review, dynamic CMS denial/paused-in-flight, SKU deactivation capability without HTTP, stale PVZ suppression and no stock/order mutation by preview. Provider response simulated; no provider network.',
    );
  } finally {
    await db.$disconnect();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
