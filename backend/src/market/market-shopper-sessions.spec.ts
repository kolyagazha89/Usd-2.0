import { jest } from '@jest/globals';
import { randomBytes } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { MarketShopperSessions } from './market-shopper-sessions';
import type { PrismaService } from '../prisma/prisma.service';
import type { Prisma } from '../generated/prisma/client';

const env = { ...process.env };
const now = new Date('2026-12-18T16:00:00Z');
const buyer = 'synthetic-buyer';
const mainFamily = 'synthetic-family-one';
const otherFamily = 'synthetic-family-two';
type Session = { id: string; userId: string; familyId: string; revokedAt: Date | null; expiresAt: Date };
let sports: JwtService;
let sportsToken: string;
let service: MarketShopperSessions;
let enabled: jest.Mock<() => Promise<boolean>>;
let account: { isActive: boolean; emailVerifiedAt: Date | null; role: 'ADMIN' | 'PARTICIPANT' };
let sessions: Session[];
let findFirst: jest.Mock<(args: { where: Prisma.RefreshSessionWhereInput }) => Promise<Session | null>>;
let updateMany: jest.Mock<(args: { where: Prisma.RefreshSessionWhereInput; data: { revokedAt: Date } }) => Promise<{count: number}>>;
let lock: jest.Mock<() => Promise<{locked: string}[]>>;
let lockChain: Promise<unknown>;
let transaction: jest.Mock<(run: (tx: object) => Promise<unknown>) => Promise<unknown>>;

const row = (id: string, familyId = mainFamily, userId = buyer): Session => ({
  id, familyId, userId, revokedAt: null, expiresAt: new Date(+now + 1_800_000),
});

function active(where: Prisma.RefreshSessionWhereInput) {
  const expiry = (where.expiresAt as Prisma.DateTimeFilter).gt;
  const live = where.user as Prisma.UserWhereInput;
  if (expiry === undefined || !live || !live.isActive || !live.emailVerifiedAt || live.role !== 'PARTICIPANT') {
    throw new Error('incomplete account and expiry scope');
  }
  if (!account.isActive || !account.emailVerifiedAt || account.role !== live.role) return null;
  return sessions.find(s => s.familyId === where.familyId && s.userId === where.userId &&
    s.revokedAt === where.revokedAt && +s.expiresAt > +new Date(expiry)) ?? null;
}

beforeEach(async () => {
  jest.useFakeTimers({ now, doNotFake: ['nextTick', 'setImmediate'] });
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  process.env.JWT_ISSUER = 'synthetic-usd-sport';
  process.env.JWT_AUDIENCE = 'synthetic-usd-sport-browser';
  process.env.USD_MARKET_SHOPPER_SESSIONS = 'true';
  process.env.USD_MARKET_SHOPPER_SIGNING_KEY = randomBytes(32).toString('base64url');
  delete process.env.USD_VENUE_LAN_MODE;
  sports = new JwtService({ secret: process.env.JWT_SECRET });
  sportsToken = await sports.signAsync({ sub: buyer, fid: mainFamily }, {
    issuer: process.env.JWT_ISSUER, audience: process.env.JWT_AUDIENCE, expiresIn: '15m',
  });
  account = { isActive: true, emailVerifiedAt: now, role: 'PARTICIPANT' };
  enabled = jest.fn(async () => true);
  sessions = [row('session-one'), row('other-device', otherFamily), row('different-buyer', 'different-family', 'buyer-b')];
  findFirst = jest.fn(async ({ where }: { where: Prisma.RefreshSessionWhereInput }) => active(where));
  updateMany = jest.fn(async ({ where, data }: { where: Prisma.RefreshSessionWhereInput; data: { revokedAt: Date } }) => {
    const targets = sessions.filter(s => s.familyId === where.familyId &&
      s.userId === where.userId && s.revokedAt === where.revokedAt);
    for (const target of targets) target.revokedAt = data.revokedAt;
    return { count: targets.length };
  });
  lock = jest.fn(async () => [{ locked: '' }]);
  lockChain = Promise.resolve();
  transaction = jest.fn((run: (tx: object) => Promise<unknown>) => {
    const next = lockChain.then(() => run({ $queryRaw: lock, refreshSession: { findFirst, updateMany } }));
    lockChain = next.catch(() => undefined);
    return next;
  });
  service = new MarketShopperSessions({ refreshSession: { findFirst }, $transaction: transaction } as unknown as PrismaService, enabled);
});

afterEach(() => {
  Object.keys(process.env).filter(key => !(key in env)).forEach(key => delete process.env[key]);
  Object.assign(process.env, env);
  jest.useRealTimers();
});

it('is off by default, denies LAN and missing key before reaching the database', async () => {
  delete process.env.USD_MARKET_SHOPPER_SESSIONS;
  await expect(service.exchange(sportsToken)).rejects.toMatchObject({ status: 404 });
  process.env.USD_MARKET_SHOPPER_SESSIONS = 'true';
  process.env.USD_VENUE_LAN_MODE = 'true';
  await expect(service.exchange(sportsToken)).rejects.toMatchObject({ status: 404 });
  delete process.env.USD_VENUE_LAN_MODE;
  delete process.env.USD_MARKET_SHOPPER_SIGNING_KEY;
  await expect(service.exchange(sportsToken)).rejects.toMatchObject({ status: 404 });
  expect(findFirst).not.toHaveBeenCalled();
});

it('uses a distinct shopper credential with no profile data or access to sport', async () => {
  const credential = await service.exchange(sportsToken);
  await expect(service.authorize(credential)).resolves.toStrictEqual({ userId: buyer, familyId: mainFamily });
  await expect(service.authorize(sportsToken)).rejects.toMatchObject({ status: 401 });
  await expect(service.exchange(credential)).rejects.toMatchObject({ status: 401 });
  await expect(sports.verifyAsync(credential, {
    issuer: process.env.JWT_ISSUER, audience: process.env.JWT_AUDIENCE, algorithms: ['HS256'],
  })).rejects.toThrow();
  expect(Object.keys(sports.decode(credential)).sort()).toEqual(['aud', 'exp', 'fid', 'iat', 'iss', 'sub']);
});

it('does not refresh the sports credential and stays valid across ordinary family rotation', async () => {
  const credential = await service.exchange(sportsToken);
  sessions[0].revokedAt = now;
  sessions.push(row('regular-rotation'));
  await expect(service.authorize(credential)).resolves.toMatchObject({ userId: buyer });
  expect(updateMany).not.toHaveBeenCalled();
});

it('rejects a revoked or expired family even when another device or another account is signed in', async () => {
  const credential = await service.exchange(sportsToken);
  sessions[0].revokedAt = now; // confirmed logout / Devices on the sports side
  await expect(service.authorize(credential)).rejects.toMatchObject({ status: 401 });
  sessions[0].revokedAt = null;
  sessions[0].expiresAt = now;
  await expect(service.authorize(credential)).rejects.toMatchObject({ status: 401 });
});

it.each(['deactivated', 'unverified', 'promoted'] as const)('rejects %s buyer on both exchange and use', async state => {
  const credential = await service.exchange(sportsToken);
  if (state === 'deactivated') account.isActive = false;
  if (state === 'unverified') account.emailVerifiedAt = null;
  if (state === 'promoted') account.role = 'ADMIN';
  await expect(service.authorize(credential)).rejects.toMatchObject({ status: 401 });
  await expect(service.exchange(sportsToken)).rejects.toMatchObject({ status: 401 });
});

it('admin disabling Market blocks both an existing credential and new exchange', async () => {
  const credential = await service.exchange(sportsToken);
  enabled.mockResolvedValue(false);
  await expect(service.authorize(credential)).rejects.toMatchObject({ status: 404 });
  await expect(service.exchange(sportsToken)).rejects.toMatchObject({ status: 404 });
});

it('expires in at most five minutes even if the USD family remains active', async () => {
  const credential = await service.exchange(sportsToken);
  jest.setSystemTime(+now + 300_000);
  await expect(service.authorize(credential)).rejects.toMatchObject({ status: 401 });
});

it('Market logout waits for family rotation then clears the same family once, never other devices', async () => {
  const credential = await service.exchange(sportsToken);
  const rotate = transaction(async () => {
    sessions[0].revokedAt = now;
    sessions.push(row('concurrent-rotation'));
  });
  await Promise.all([rotate, service.logout(credential), service.logout(credential)]);
  await expect(service.authorize(credential)).rejects.toMatchObject({ status: 401 });
  expect(sessions.filter(s => s.familyId === mainFamily).every(s => s.revokedAt)).toBe(true);
  expect(sessions.filter(s => s.familyId !== mainFamily).every(s => s.revokedAt === null)).toBe(true);
  expect(updateMany).toHaveBeenCalledTimes(1);
  expect(lock).toHaveBeenCalledWith(
    expect.arrayContaining([expect.stringContaining("pg_advisory_xact_lock(hashtext('USD_AUTH_SESSION_FAMILY')")]),
    mainFamily,
  );
  expect(lock.mock.invocationCallOrder[0]).toBeLessThan(updateMany.mock.invocationCallOrder[0]);
});
