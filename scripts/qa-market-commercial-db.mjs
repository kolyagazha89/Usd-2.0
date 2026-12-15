import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { MarketCommercialPaymentService } from '../backend/src/market/market-commercial-payment.service.ts';
import { MarketYooKassa } from '../backend/src/market/market-yookassa.ts';
import { PrismaClient } from '../backend/src/generated/prisma/client.ts';

const require = createRequire(new URL('../backend/package.json', import.meta.url));
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');
// Run only against a disposable PostgreSQL instance; never use DATABASE_URL.
const connectionString = process.env.USD_MARKET_TEST_DATABASE_URL;
const url = new URL(connectionString ?? 'postgresql://invalid/');
assert.equal(url.protocol, 'postgresql:');
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/usd_market_test');
assert.equal(url.search, '');
const schema = 'market_qa_' + randomUUID().replaceAll('-', '');
const admin = new Pool({ connectionString, max: 1 });
await admin.query(`CREATE SCHEMA "${schema}"`);
const pool = new Pool({ connectionString, options: `-c search_path=${schema}`, max: 4 });
const db = new PrismaClient({ adapter: new PrismaPg(pool, { schema }) });
process.env.USD_SYNTHETIC_CANDIDATE = 'true';
try {
await pool.query(`
CREATE TYPE "MarketOrderState" AS ENUM ('HELD', 'CANCELLED', 'EXPIRED', 'TEST_PAID');
CREATE TABLE "MarketWarehouse" (id text PRIMARY KEY, name text NOT NULL, "isActive" boolean NOT NULL);
CREATE TABLE "MarketOrder" (id text PRIMARY KEY, "userId" text, "warehouseId" text, state "MarketOrderState", currency text, "totalMinor" int, "expiresAt" timestamptz);
CREATE TABLE "MarketSandboxCheckout" (id text PRIMARY KEY, "orderId" text);
CREATE TABLE "SiteSettings" (id text PRIMARY KEY, market jsonb, "updatedAt" timestamp NOT NULL DEFAULT now());
INSERT INTO "MarketWarehouse" VALUES ('warehouse', 'Склад', true);
INSERT INTO "SiteSettings" VALUES ('default', '{"paymentProvider":"YOOKASSA"}');
INSERT INTO "MarketOrder" SELECT id,'buyer','warehouse',state::"MarketOrderState",'RUB',175000,now()+interval '10 minutes'
FROM (VALUES ('valid','HELD'), ('late','HELD'), ('cancel','HELD'), ('synthetic','TEST_PAID'), ('closed','HELD')) d(id,state);
`);
await pool.query(await readFile(new URL('../backend/prisma/migrations/20261215054000_market_commercial_payment_attempts/migration.sql', import.meta.url), 'utf8'));
const service = new MarketCommercialPaymentService(db);
const start = (orderId, patch = {}) => service.begin({orderId,buyerId:'buyer',method:'PICKUP',eventId:null,expectedTotalMinor:175000,shopId:'42',test:true,...patch});
const provider = (attempt, id, status='succeeded', patch={}) => new MarketYooKassa('42','fake','https://app.usd-russia.ru',async () =>
  Response.json({ id,status,paid:status==='succeeded',test:true,amount:{value:'1750.00',currency:'RUB'},recipient:{account_id:'42'},
    metadata:{market_order_id:attempt.orderId,market_attempt_id:attempt.id},...patch }));
  const [a,replay] = await Promise.all([start('valid'), start('valid')]);
  assert.equal(a.action,'CREATE'); assert.equal(a.attempt.id,replay.attempt.id);
  assert.equal(await db.marketCommercialPayment.count({where:{orderId:'valid'}}),1);
  await assert.rejects(start('valid',{buyerId:'different'}),{status:404});
  await assert.rejects(start('valid',{test:false}),{status:404});
  await assert.rejects(start('valid',{expectedTotalMinor:1}),{status:409});
  await assert.rejects(start('synthetic'),{status:409});
  await assert.rejects(db.marketCommercialPayment.create({ data:{ ...a.attempt, id:'would-duplicate' } }), {code:'P2002'});
  const pending = await service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay','pending'));
  assert.equal(pending.state,'PENDING'); assert.equal((await start('valid')).action,'READ');
  await assert.rejects(service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay','succeeded',{amount:{value:'1.00',currency:'RUB'}})));
  const [paid, repeated] = await Promise.all([
    service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay')),
    service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay')),
  ]);
  assert.deepEqual(repeated.verifiedAt,paid.verifiedAt);
  assert.equal(paid.state,'SUCCEEDED');
  const stale = await service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay','pending'));
  assert.equal(stale.state,'SUCCEEDED'); assert.deepEqual(stale.verifiedAt,paid.verifiedAt);
  assert.equal((await db.marketOrder.findUnique({where:{id:'valid'},select:{state:true}})).state,'PAID');
  const late = (await start('late')).attempt;
  await db.marketOrder.update({where:{id:'late'},data:{state:'EXPIRED'},select:{id:true}});
  assert.equal((await service.reconcile(late.id,'late-pay',provider(late,'late-pay'))).state,'LATE_SUCCESS');
  assert.equal((await db.marketOrder.findUnique({where:{id:'late'},select:{state:true}})).state,'EXPIRED');
  const aborted = (await start('cancel')).attempt;
  await service.reconcile(aborted.id,'aborted-pay',provider(aborted,'aborted-pay','canceled'));
  assert.notEqual((await start('cancel')).attempt.id,aborted.id);
  await db.siteSettings.update({where:{id:'default'},data:{market:{paymentProvider:'YOOKASSA',storefrontPaused:true}},select:{id:true}});
  await assert.rejects(start('closed'),{status:409});
  assert.equal((await service.reconcile(a.attempt.id,'valid-pay',provider(a.attempt,'valid-pay'))).state,'SUCCEEDED');
  assert.equal((await db.marketOrder.findUnique({where:{id:'synthetic'},select:{state:true}})).state,'TEST_PAID');
  console.log('Commercial PostgreSQL smoke passed: ownership, concurrent retries and confirmations, uniqueness, mismatch, expiry, stale response, canceled retry, pause, synthetic isolation.');
} finally {
  await db.$disconnect();
  if (!pool.ended) await pool.end();
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  await admin.end();
}
