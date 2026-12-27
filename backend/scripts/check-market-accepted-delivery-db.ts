/** Explicit isolated PostgreSQL integration test. No production settings, carrier account, live network, purchases or shipment. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import {
  acceptCdekPreview,
  acceptedCdekForCheckout,
} from '../src/market/delivery/accepted-delivery';
import { readOwnedHeldOrder } from '../src/market/delivery/owned-held-order';
import { previewConfig } from '../src/market/delivery/preview-settings';
import { OrderDeliveryPreview } from '../src/market/delivery/order-preview';
import { CdekSandboxReader } from '../src/market/delivery/cdek-sandbox.adapter';
import { MAX_QUOTE_LIFETIME_MS } from '../src/market/delivery/delivery-contract';
import { createOrderPreview } from '../src/market/delivery/order-preview.module';
async function run() {
  const value = process.env.USD_MARKET_ACCEPT_DELIVERY_TEST_DATABASE_URL;
  if (!value) throw new Error('Temporary test DB required');
  const url = new URL(value);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['127.0.0.1', 'localhost'].includes(url.hostname) ||
    url.pathname !== '/usd_market_accept_delivery_test' ||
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
        expiresAt: new Date(Date.now() + 480000),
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

    let calls = 0;
    const provider: typeof fetch = async (input, opts) => {
      calls++;
      if (String(input).includes('/deliverypoints'))
        return Response.json([
          {
            code: 'TEST',
            type: 'PVZ',
            location: {
              country_code: 'RU',
              city_code: 44,
              address: 'Тестовый пункт',
            },
          },
        ]);
      assert.match(String(input), /api\.edu\.cdek\.ru\/v2\/calculator\/tariff/);
      assert.equal(JSON.parse(String(opts?.body)).packages.length, 2);
      return Response.json({
        currency: 'RUB',
        period_min: 2,
        period_max: 4,
        total_sum: 470.1,
      });
    };
    const service = createOrderPreview(db, env, provider);
    const quote = await service.create(user.id, order.id, {
      kind: 'PICKUP_POINT',
      pointCode: 'TEST',
    });
    assert.equal(calls, 2);
    const input = {
      quoteId: quote.quoteId,
      expectedVersion: 0,
      expectedTotalMinor: quote.totalMinor,
    };
    await assert.rejects(
      acceptCdekPreview(db, service, 'wrong-owner', order.id, input, env),
      /HIDDEN/,
    );
    await assert.rejects(
      acceptCdekPreview(
        db,
        service,
        user.id,
        order.id,
        { ...input, expectedTotalMinor: quote.totalMinor + 1 },
        env,
      ),
      /ORDER_CHANGED/,
    );
    await assert.rejects(
      acceptCdekPreview(
        db,
        service,
        user.id,
        order.id,
        { ...input, expectedVersion: 1 },
        env,
      ),
      /ORDER_CHANGED/,
    );
    await db.siteSettings.update({
      where: { id: 'default' },
      data: { market: { storefrontPaused: true } },
    });
    await assert.rejects(
      acceptCdekPreview(db, service, user.id, order.id, input, env),
      /PAUSED/,
    );
    await db.siteSettings.update({
      where: { id: 'default' },
      data: { market: { storefrontPaused: false } },
    });
    await db.marketSku.update({
      where: { id: sku.id },
      data: { isActive: false },
    });
    await assert.rejects(
      acceptCdekPreview(db, service, user.id, order.id, input, env),
      /ORDER_CHANGED/,
    );
    await db.marketSku.update({
      where: { id: sku.id },
      data: { isActive: true },
    });
    assert.equal(await db.marketAcceptedDeliveryQuote.count(), 0);
    assert.equal(await db.marketSandboxCheckout.count(), 0);
    // A real held order remains active, but the preview lease is already expired.
    const oldClock = () => Date.now() - MAX_QUOTE_LIFETIME_MS - 1000;
    const oldReader = new CdekSandboxReader(
      [{ kind: 'COURIER', code: 137 }],
      async () => 'synthetic',
      async () =>
        Response.json({
          currency: 'RUB',
          period_min: 2,
          period_max: 4,
          total_sum: 100,
        }),
      oldClock,
    );
    const oldPreview = new OrderDeliveryPreview(
      {
        requireOpen: async () => {},
        owned: (a, b) => readOwnedHeldOrder(db, a, b),
      },
      () => previewConfig(env),
      oldReader,
      oldClock,
    );
    const oldQuote = await oldPreview.create(user.id, order.id, {
      kind: 'COURIER',
    });
    await assert.rejects(
      acceptCdekPreview(
        db,
        oldPreview,
        user.id,
        order.id,
        {
          quoteId: oldQuote.quoteId,
          expectedVersion: 0,
          expectedTotalMinor: oldQuote.totalMinor,
        },
        env,
      ),
      /EXPIRED/,
    );
    const changedSettings = JSON.parse(env.USD_CDEK_ORDER_PREVIEW_CONFIG);
    changedSettings.packagesBySku[sku.id].grams += 1;
    await assert.rejects(
      acceptCdekPreview(db, service, user.id, order.id, input, {
        ...env,
        USD_CDEK_ORDER_PREVIEW_CONFIG: JSON.stringify(changedSettings),
      }),
      /BINDING/,
    );
    const result = await Promise.allSettled([
      acceptCdekPreview(db, service, user.id, order.id, input, env),
      acceptCdekPreview(db, service, user.id, order.id, input, env),
    ]);
    const success = result.find((r) => r.status === 'fulfilled');
    assert(success && success.status === 'fulfilled');
    assert.equal(result.filter((r) => r.status === 'fulfilled').length, 1);
    const accepted = success.value;
    assert.equal(accepted.plan.destination, 'CDEK');
    assert.equal(accepted.plan.version, 1);
    assert.equal(accepted.plan.feeMinor, 47010);
    assert.equal(accepted.plan.totalMinor, 227010);
    assert.equal(accepted.point?.code, 'TEST');
    assert.equal(calls, 2);
    await assert.rejects(
      acceptCdekPreview(
        db,
        service,
        user.id,
        order.id,
        { ...input, expectedVersion: 1 },
        env,
      ),
      /ORDER_CHANGED/,
    );
    assert.equal(await db.marketAcceptedDeliveryQuote.count(), 1);
    const read = (
      buyer = user.id,
      plan = accepted.plan,
      settings = env,
      lock = false,
    ) =>
      db.$transaction((tx) =>
        acceptedCdekForCheckout(tx, buyer, order.id, plan, settings, lock),
      );
    assert.deepEqual(await read(), accepted);
    assert.deepEqual(await read(user.id, accepted.plan, env, true), accepted);
    assert.equal(await read('wrong-owner'), null);
    assert.equal(await read(user.id, { ...accepted.plan, version: 2 }), null);
    assert.equal(
      await read(user.id, {
        ...accepted.plan,
        feeMinor: 47011,
        totalMinor: 227011,
      }),
      null,
    );
    await db.marketOrder.update({
      where: { id: order.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    assert.equal(await read(), null);
    await db.marketOrder.update({
      where: { id: order.id },
      data: { expiresAt: order.expiresAt },
    });
    assert.deepEqual(await read(), accepted);
    await assert.rejects(
      db.marketAcceptedDeliveryQuote.update({
        where: { quoteId: quote.quoteId },
        data: { feeMinor: 1, totalMinor: 180001 },
      }),
      /immutable accepted CDEK quote/,
    );
    await db.siteSettings.update({
      where: { id: 'default' },
      data: { market: { storefrontPaused: true } },
    });
    assert.equal(await read(), null);
    await db.siteSettings.update({
      where: { id: 'default' },
      data: { market: { storefrontPaused: false } },
    });
    // Verify a superseded quote cannot be accepted and a new accepted quote replaces only the checkout version, never old evidence.
    const courier = await service.create(user.id, order.id, {
      kind: 'COURIER',
    });
    await assert.rejects(
      acceptCdekPreview(
        db,
        service,
        user.id,
        order.id,
        { ...input, expectedVersion: 1 },
        env,
      ),
      /HIDDEN/,
    );
    const v2 = await acceptCdekPreview(
      db,
      service,
      user.id,
      order.id,
      {
        quoteId: courier.quoteId,
        expectedVersion: 1,
        expectedTotalMinor: courier.totalMinor,
      },
      env,
    );
    assert.equal(v2.plan.version, 2);
    assert.equal(v2.point, undefined);
    assert.equal(await db.marketAcceptedDeliveryQuote.count(), 2);
    assert.deepEqual(await read(user.id, v2.plan), v2);
    assert.equal(await read(), null); // A caller cannot revive a previous version.
    // An actual provider attempt in the sibling migration freezes the plan.
    const later = await service.create(user.id, order.id, {
      kind: 'PICKUP_POINT',
      pointCode: 'TEST',
    });
    await db.$executeRaw`INSERT INTO "MarketProviderTestAttempt"(id,"orderId","ownerId","requestKey","checkoutId","quoteVersion","shopId",quote,"fiscalPolicy","updatedAt") VALUES (${randomUUID()},${order.id},${user.id},${randomUUID()},${v2.plan.id},2,'test-shop','{}'::jsonb,'{}'::jsonb,clock_timestamp())`;
    await assert.rejects(
      acceptCdekPreview(
        db,
        service,
        user.id,
        order.id,
        {
          quoteId: later.quoteId,
          expectedVersion: 2,
          expectedTotalMinor: later.totalMinor,
        },
        env,
      ),
      /ORDER_CHANGED/,
    );
    assert.equal(await db.marketAcceptedDeliveryQuote.count(), 2);
    assert.equal(await db.marketSandboxPaymentEvent.count(), 0);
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
    assert.equal(await db.marketSandboxCheckout.count(), 1);
    assert.equal(calls, 5);
    console.log(
      'PASS: accepted CDEK price/destination, concurrent duplicate, stale and previous versions, owner, CMS gate, immutable DB row, expired order, attempted payment freeze, no payment or stock side effects; carrier mocked.',
    );
  } finally {
    await db.$disconnect();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
