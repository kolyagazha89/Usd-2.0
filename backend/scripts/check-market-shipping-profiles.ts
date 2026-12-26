// Real PostgreSQL + HTTP + normal USD JWT/session and role guards. Local throwaway DB only.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { RolesGuard } from '../src/auth/roles.guard';
import { PrismaService } from '../src/prisma/prisma.service';
import { PrismaModule } from '../src/prisma/prisma.module';
import { MarketShippingProfilesModule } from '../src/market/shipping-profiles/shipping-profiles.module';

async function main() {
  const url = new URL(process.env.USD_MARKET_SHIPPING_TEST_URL || '');
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== '127.0.0.1' ||
    url.pathname !== '/usd_market_shipping_profiles_test' ||
    url.search ||
    url.hash
  )
    throw Error('Refusing to run outside the isolated local test database.');
  process.env.DATABASE_URL = url.href;
  for (const key of [
    'USD_MARKET_STOCK_OPERATIONS_ENABLED',
    'USD_VENUE_LAN_MODE',
    'USD_SYNTHETIC_CANDIDATE',
    'USD_MARKET_SANDBOX_CHECKOUT_ENABLED',
    'USD_MARKET_SYNTHETIC_OFFLINE_ENABLED',
    'USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED',
    'USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED',
  ])
    delete process.env[key];
  const module = await Test.createTestingModule({
    imports: [PrismaModule, MarketShippingProfilesModule],
  }).compile();
  const app = module.createNestApplication({ logger: false }),
    db = module.get(PrismaService),
    reflector = module.get(Reflector);
  const jwt = new JwtService({ secret: randomBytes(32).toString('hex') });
  app.useGlobalGuards(
    new JwtAuthGuard(jwt, reflector, db),
    new RolesGuard(reflector, db),
  );
  try {
    await app.listen(0, '127.0.0.1');
    const base = (await app.getUrl()) + '/market/admin/stock/shipping/';
    const principal = async (role: 'ADMIN' | 'PARTICIPANT') => {
      const id = randomUUID(),
        familyId = randomUUID();
      await db.user.create({
        data: {
          id,
          role,
          email: id + '@example.invalid',
          emailVerifiedAt: new Date(),
          passwordHash: 'no-login',
          refreshSessions: {
            create: {
              familyId,
              tokenHash: randomUUID(),
              expiresAt: new Date(Date.now() + 900000),
            },
          },
        },
      });
      return jwt.sign(
        { sub: id, fid: familyId },
        {
          algorithm: 'HS256',
          expiresIn: '10m',
          issuer: process.env.JWT_ISSUER ?? 'usd-2.0-api',
          audience: process.env.JWT_AUDIENCE ?? 'usd-2.0-client',
        },
      );
    };
    const [admin, member] = await Promise.all([
      principal('ADMIN'),
      principal('PARTICIPANT'),
    ]);
    const id = randomUUID();
    const p = await db.marketProduct.create({
      data: {
        title: 'Test garment',
        category: 'CLOTHING',
        variants: {
          create: {
            code: 'TEST-' + id,
            variant: 'Blue / L',
            priceMinor: 10000,
          },
        },
      },
      include: { variants: true },
    });
    const sku = p.variants[0],
      wh = await db.marketWarehouse.create({
        data: { name: 'Test warehouse' },
      }),
      sp = 'skus/' + sku.id,
      wp = 'warehouses/' + wh.id;
    const init = await db.marketInventory.create({
      data: { skuId: sku.id, warehouseId: wh.id, onHand: 2, reserved: 1 },
    });
    const orderCount = await db.marketOrder.count();
    const req = (path: string, token?: string, body?: object) =>
      fetch(base + path, {
        method: body ? 'PUT' : 'GET',
        headers: {
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const expect = async (
      path: string,
      status: number,
      token = admin,
      body?: object,
    ) => {
      const r = await req(path, token, body);
      assert.equal(r.status, status, path + ' ' + (await r.clone().text()));
      return r;
    };
    const pkg = {
      expectedRevision: 0,
      packageMode: 'SEALED_UNIT',
      grossWeightGrams: 600,
      lengthCm: 30,
      widthCm: 20,
      heightCm: 10,
    };
    const drop = {
      expectedRevision: 0,
      dispatchMode: 'DROP_OFF',
      cityCode: 44,
      pointCode: 'TEST24',
    };
    await expect(sp, 401, '');
    await expect(sp, 404);
    process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED = 'true';
    await expect(sp, 403, member, pkg);
    await expect(wp, 403, member);
    await expect('skus/missing', 404);
    await expect('skus/missing', 404, admin, pkg);
    assert.deepEqual(await (await expect(sp, 200)).json(), { profile: null });
    assert.deepEqual(await (await expect(wp, 200)).json(), { origin: null });
    for (const bad of [
      { grossWeightGrams: 0 },
      { grossWeightGrams: 2000001 },
      { lengthCm: -1 },
      { widthCm: 3001 },
      { heightCm: '3' },
      { heightCm: 3.2 },
      { expectedRevision: -1 },
      { unknown: 10 },
    ])
      await expect(sp, 400, admin, { ...pkg, ...bad });
    await expect(wp, 400, admin, { ...drop, originAddress: 'extraneous' });
    await expect(wp, 400, admin, { ...drop, cityCode: 0 });
    await expect(wp, 400, admin, { ...drop, pointCode: '   ' });
    await expect(wp, 400, admin, {
      expectedRevision: 0,
      dispatchMode: 'COURIER_PICKUP',
      cityCode: 44,
      originAddress: 'a\nbbbb',
    });
    await expect(wp, 400, admin, {
      expectedRevision: 0,
      dispatchMode: 'COURIER_PICKUP',
      cityCode: 44,
      originAddress: '😀😀😀',
    });
    assert.deepEqual(
      (await Promise.all([req(sp, admin, pkg), req(sp, admin, pkg)]))
        .map((r) => r.status)
        .sort(),
      [200, 409],
    );
    const first = await (await expect(sp, 200)).json();
    assert.equal(first.profile.grossWeightGrams, 600);
    assert.equal(first.profile.revision, 1);
    assert.deepEqual(
      (
        await Promise.all([
          req(sp, admin, { ...pkg, expectedRevision: 1, heightCm: 15 }),
          req(sp, admin, { ...pkg, expectedRevision: 1, heightCm: 16 }),
        ])
      )
        .map((r) => r.status)
        .sort(),
      [200, 409],
    );
    const second = await (await expect(sp, 200)).json();
    assert.ok([15, 16].includes(second.profile.heightCm));
    assert.equal(second.profile.revision, 2);
    const retired = await (
      await expect(sp, 200, admin, {
        expectedRevision: 2,
        packageMode: 'UNMEASURED',
      })
    ).json();
    assert.equal(retired.profile.grossWeightGrams, null);
    assert.equal(retired.profile.lengthCm, null);
    assert.equal(retired.profile.revision, 3);
    await expect(sp, 409, admin, pkg);
    await expect(wp, 200, admin, drop);
    const pickup = await expect(wp, 200, admin, {
      expectedRevision: 1,
      dispatchMode: 'COURIER_PICKUP',
      cityCode: 45,
      originAddress: 'Test origin address',
    });
    assert.equal(pickup.headers.get('cache-control'), 'private, no-store');
    const active = (await pickup.json()).origin;
    assert.equal(active.originAddress, 'Test origin address');
    assert.equal(active.pointCode, null);
    await expect(wp, 409, admin, { ...drop, expectedRevision: 1 });
    await expect(wp, 200, admin, {
      dispatchMode: 'DISABLED',
      expectedRevision: 2,
    });
    const off = (await (await expect(wp, 200)).json()).origin;
    assert.equal(off.cityCode, null);
    assert.equal(off.originAddress, null);
    assert.equal(off.revision, 3);
    await assert.rejects(() =>
      db.marketSkuShippingProfile.update({
        where: { skuId: sku.id },
        data: { packageMode: 'SEALED_UNIT' },
      }),
    );
    await assert.rejects(() =>
      db.marketWarehouseShippingOrigin.update({
        where: { warehouseId: wh.id },
        data: { dispatchMode: 'DROP_OFF', pointCode: 'ABC' },
      }),
    );
    for (const key of [
      'USD_SYNTHETIC_CANDIDATE',
      'USD_MARKET_SYNTHETIC_OFFLINE_ENABLED',
      'USD_MARKET_SANDBOX_CHECKOUT_ENABLED',
    ]) {
      process.env[key] = 'true';
      await expect(sp, 404);
      await expect(wp, 404, admin, drop);
      delete process.env[key];
    }
    process.env.USD_VENUE_LAN_MODE = 'true';
    await expect(wp, 404); // stock gate hides even reads from LAN
    await expect(wp, 403, admin, drop); // global LAN guard blocks writes first
    delete process.env.USD_VENUE_LAN_MODE;
    assert.deepEqual(
      await db.marketInventory.findUnique({ where: { id: init.id } }),
      init,
    );
    assert.equal(await db.marketOrder.count(), orderCount);
    console.log(
      'PASS real Nest HTTP, JWT/session RBAC, fail-closed gates, validation, CPU-independent PostgreSQL create/update races, revocation of stale measurements, private origin, DB invariants, no changes to inventory or orders.',
    );
  } finally {
    await app.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
