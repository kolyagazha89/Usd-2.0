import { randomUUID } from 'node:crypto';
import { PostgresLoginAttemptLimiter } from '../src/auth/postgres-login-attempt-limiter';
import { PrismaService } from '../src/prisma/prisma.service';

const suite = process.env.USD_LOGIN_THROTTLE_TEST === '1' ? describe : describe.skip;
suite('durable login quota on isolated PostgreSQL 18', () => {
  let db: PrismaService, second: PrismaService;
  const secret = 'synthetic-test-key-only-32-bytes-long';
  const email = () => randomUUID() + '@throttle.invalid';

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? '');
    if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
        !['localhost', '127.0.0.1'].includes(url.hostname) ||
        url.pathname !== '/usd_login_throttle_test' || url.search || url.hash) {
      throw new Error('Requires the isolated loopback login throttle database');
    }
    db = new PrismaService();
    second = new PrismaService();
    await Promise.all([db.$connect(), second.$connect()]);
    const version = await db.$queryRaw<Array<{ version: string }>>`SELECT current_setting('server_version_num') AS version`;
    if (Number(version[0].version) < 180000 || Number(version[0].version) >= 190000 ||
        await db.user.count() || await db.participant.count()) throw new Error('Refusing nonempty or non-PG18 fixture');
  });

  afterAll(async () => {
    await Promise.all([db?.$disconnect(), second?.$disconnect()]);
  });

  it('shares a five-attempt quota across processes and a recreated limiter', async () => {
    const address = email();
    const first = new PostgresLoginAttemptLimiter(db, secret);
    const other = new PostgresLoginAttemptLimiter(second, secret);
    const tickets = await Promise.all(Array.from({ length: 20 }, (_, i) =>
      (i % 2 ? first : other).reserve(i % 2 ? address : ' ' + address.toUpperCase() + ' ')));
    expect(tickets.filter(Boolean)).toHaveLength(5);
    expect(await new PostgresLoginAttemptLimiter(db, secret).reserve(address)).toBeNull();
    expect(await other.reserve(email())).not.toBeNull();
  });

  it('does not extend a blocked window, and clears only the exact successful window', async () => {
    const address = email();
    const first = new PostgresLoginAttemptLimiter(db, secret);
    const other = new PostgresLoginAttemptLimiter(second, secret);
    const original = await first.reserve(address);
    if (!original) throw new Error('Expected initial ticket');
    for (let i = 0; i < 4; i++) await other.reserve(address);
    const before = await db.loginAttemptBucket.findUniqueOrThrow({ where: { key: original.key } });
    expect(await other.reserve(address)).toBeNull();
    const after = await db.loginAttemptBucket.findUniqueOrThrow({ where: { key: original.key } });
    expect(after.expiresAt.getTime()).toBe(before.expiresAt.getTime());
    await db.loginAttemptBucket.update({ where: { key: original.key }, data: { expiresAt: new Date(0) } });
    const next = await other.reserve(address);
    expect(next).not.toBeNull();
    expect(next?.windowId).not.toBe(original.windowId);
    await first.succeeded(original);
    expect(await db.loginAttemptBucket.findUnique({ where: { key: original.key } })).not.toBeNull();
    if (next) await other.succeeded(next);
    expect(await db.loginAttemptBucket.findUnique({ where: { key: original.key } })).toBeNull();
  });
});
