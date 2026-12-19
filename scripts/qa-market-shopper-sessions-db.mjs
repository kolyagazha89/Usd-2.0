import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { AuthService } from '../backend/src/auth/auth.service.ts';
import { PrismaService } from '../backend/src/prisma/prisma.service.ts';
import { MarketCatalogService } from '../backend/src/market/market-catalog.service.ts';
import { MarketShopperSessions } from '../backend/src/market/market-shopper-sessions.ts';

const require = createRequire(new URL('../backend/package.json', import.meta.url));
const { JwtService } = require('@nestjs/jwt');
const bcrypt = require('bcrypt');
const url = new URL(process.env.USD_MARKET_SESSION_TEST_DATABASE_URL ?? 'postgresql://invalid/');
assert.equal(url.protocol, 'postgresql:');
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.port, '55437');
assert.equal(url.pathname, '/usd_market_shopper_test');
assert.equal(url.search, '');
assert.equal(url.hash, '');
assert.equal(url.password, '');
assert.notEqual(process.env.USD_VENUE_LAN_MODE, 'true');
Object.assign(process.env, {
  DATABASE_URL: url.href,
  JWT_SECRET: randomBytes(32).toString('base64url'),
  JWT_ISSUER: 'usd-shopper-pg-test-sport',
  JWT_AUDIENCE: 'usd-shopper-pg-test-browser',
  USD_MARKET_SHOPPER_SESSIONS: 'true',
  USD_MARKET_SHOPPER_SIGNING_KEY: randomBytes(32).toString('base64url'),
});
const db = new PrismaService();
const jwt = new JwtService({ secret: process.env.JWT_SECRET });
const auth = new AuthService(db, jwt, {});
const catalog = new MarketCatalogService(db);
const shop = new MarketShopperSessions(db, () => catalog.enabled());
const setting = { branding: {}, homepage: {}, stream: {}, liveResults: {}, navigation: {},
  contacts: {}, social: {}, seo: {}, legal: {}, footer: {}, registration: {} };
const setEnabled = enabled => db.siteSettings.upsert({ where: { id: 'default' },
  create: { ...setting, id: 'default', navigation: { featureControls: { marketPilot: enabled } } },
  update: { navigation: { featureControls: { marketPilot: enabled } } },
});
const login = (user, password) => auth.login(user.email, password, 'Synthetic QA browser');
const blocked = status => e => e?.getStatus?.() === status;
try {
  assert.equal(await db.user.count(), 0, 'use only a fresh disposable database');
  assert.equal(await db.marketOrder.count(), 0, 'use only a fresh disposable database');
  const password = randomBytes(24).toString('base64url');
  const passwordHash = await bcrypt.hash(password, 4);
  const a = await db.user.create({ data: { email: 'shopper-a@example.test', passwordHash, emailVerifiedAt: new Date() } });
  const b = await db.user.create({ data: { email: 'shopper-b@example.test', passwordHash, emailVerifiedAt: new Date() } });
  await setEnabled(true);
  const device = await login(a, password);
  const deviceB = await login(b, password);
  const permission = await shop.exchange(device.accessToken);
  const permissionB = await shop.exchange(deviceB.accessToken);
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await login(a, password);
    const delegated = await shop.exchange(current.accessToken);
    const rotated = await auth.refresh(current.refreshToken);
    const binding = await shop.authorize(delegated);
    assert.equal(binding.userId, a.id);
    const results = await Promise.allSettled([auth.refresh(rotated.refreshToken), shop.logout(delegated)]);
    assert.equal(results[1].status, 'fulfilled');
    assert.equal(await db.refreshSession.count({ where: {
      userId: a.id, familyId: binding.familyId, revokedAt: null,
    } }), 0, 'no active member of the logged-out family');
    await assert.rejects(shop.authorize(delegated), blocked(401));
    assert.equal((await shop.authorize(permission)).userId, a.id, 'other USD device kept its session');
    assert.equal((await shop.authorize(permissionB)).userId, b.id, 'other user kept its session');
  }
  const devices = await auth.listMySessions(a.id, device.refreshToken);
  const currentDevice = devices.find(item => item.isCurrent);
  assert.ok(currentDevice, 'legacy Devices view identifies the current session');
  // The confirmation dialog still has the row from the old list after
  // refreshing the same signed-in browser; it must end this device only.
  const sameBuyerOtherDevice = await login(a, password);
  const sameBuyerOtherPermission = await shop.exchange(sameBuyerOtherDevice.accessToken);
  const rotatedDevice = await auth.refresh(device.refreshToken);
  const moreRotation = await Promise.allSettled([
    auth.refresh(rotatedDevice.refreshToken), auth.revokeMySession(a.id, currentDevice.id),
  ]);
  assert.equal(moreRotation[1].status, 'fulfilled', 'stale Devices row ends the active family');
  assert.equal(await db.refreshSession.count({where: {
    userId: a.id, familyId: currentDevice.familyId, revokedAt: null,
  }}), 0);
  assert.equal((await shop.authorize(permissionB)).userId, b.id);
  assert.equal((await shop.authorize(sameBuyerOtherPermission)).userId, a.id, 'other device of same shopper survives Devices revoke');
  await assert.rejects(shop.authorize(permission), blocked(401));
  const signedBackIn = await login(a, password);
  const newPermission = await shop.exchange(signedBackIn.accessToken);
  await auth.logout(signedBackIn.refreshToken);
  await assert.rejects(shop.authorize(newPermission), blocked(401));
  await setEnabled(false);
  await assert.rejects(shop.authorize(permissionB), blocked(404));
  await setEnabled(true);
  await db.user.update({ where: { id: b.id }, data: { isActive: false } });
  await assert.rejects(shop.authorize(permissionB), blocked(401));
  assert.equal(await db.marketOrder.count(), 0, 'session actions never create or change orders');
  console.log('Market shopper sessions: PostgreSQL integration passed (3 overlaps, 2 users, Devices, logout, disabled, deactivation).');
} finally {
  await db.$disconnect();
}
