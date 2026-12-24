// Part of the dual-database integration test. Receives the real issuer's
// signed artifacts, never a self-authored/sanitized copy of their payload.
import assert from 'node:assert/strict';
import pg from 'pg';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../dist/generated/prisma/client.js';
import { rehearsePendingVenueStageImport, planVenueStageImport } from '../../deploy/venue-lan/import-stage.mjs';
import { inspectIssuedPendingReturn } from './check-issued-pending-return.mjs';
import { signVenueReturnSnapshot, encryptVenueReturn } from '../../deploy/venue-lan/venue-return-package.mjs';
import { collectVenueJournal, collectPendingVenueJournal } from '../../deploy/venue-lan/export-venue-return.mjs';

export async function exercisePendingInstallation({ active, cancelled, legacy, central, centralUrl, pem, device, devicePem, deviceFingerprint }) {
  const u = new URL(process.env.VENUE_PENDING_INSTALL_TEST_URL);
  assert.equal(u.protocol, 'postgresql:');
  assert.equal(u.hostname, '127.0.0.1');
  assert.equal(u.pathname, '/usd_venue_ci');
  assert.equal(u.username, 'usd_venue_ci');
  assert.ok(!u.search && !u.hash);
  const venue = new PrismaClient({ adapter: new PrismaPg({ connectionString: u.href }) });
  const stageId = cancelled.snapshot.stageId;
  const env = {
    NODE_ENV: 'test', USD_PENDING_EQUIPMENT_REHEARSAL: 'true', USD_VENUE_LAN_MODE: 'true',
    VENUE_STAGE_ID: stageId, VENUE_SIGNING_KEY_FINGERPRINT: active.integrity.publicKeyFingerprint,
    VENUE_DB_NAME: 'usd_venue_ci', VENUE_DB_USER: 'usd_venue_ci', VENUE_DB_PASSWORD: decodeURIComponent(u.password),
    DATABASE_URL: `postgresql://usd_venue_ci:${u.password}@db:5432/usd_venue_ci`,
  };
  const apply = (source, db = venue, e = env, pin = source.integrity.sha256) =>
    rehearsePendingVenueStageImport(source, pem, e, pin, db);
  try {
    assert.equal(await venue.stage.count(), 0, 'disposable empty venue required');
    await assert.rejects(apply(cancelled, central), /PENDING_VENUE_REHEARSAL_ONLY/);
    await assert.rejects(apply(cancelled, venue, { ...env, NODE_ENV: 'production' }), /PENDING_VENUE_REHEARSAL_ONLY/);
    await assert.rejects(apply(cancelled, venue, env, active.integrity.sha256));
    await assert.rejects(apply(legacy, venue, { ...env, VENUE_STAGE_ID: legacy.snapshot.stageId }));
    assert.throws(() => planVenueStageImport(cancelled, pem, env));
    assert.equal(planVenueStageImport(legacy, pem, { ...env, VENUE_STAGE_ID: legacy.snapshot.stageId }).snapshot.format, 1);
    assert.equal(await venue.stage.count(), 0);
    const local = await apply(cancelled);
    assert.equal(local.sha256, cancelled.integrity.sha256);
    const id = active.snapshot.registrations[0].id;
    const read = () => venue.registration.findUniqueOrThrow({ where: { id }, include: { numbers: true, classes: true, results: true } });
    const row = await read();
    assert.equal(row.status, 'CANCELLED');
    assert.equal(row.participantNumber, cancelled.snapshot.registrations[0].participantNumber);
    assert.equal(row.configurationVersionId, null);
    assert.deepEqual(row.configurationSnapshot, { configurationPending: true, entryEquipmentNotProvided: true });
    assert.equal(row.classes.length + row.numbers.length + row.results.length, 0);
    assert.equal(await venue.carConfiguration.count(), 0);
    assert.equal(await venue.carConfigurationVersion.count(), 0);
    assert.equal((await apply(cancelled)).replayed, true);
    // A different authentic package for the same stage must not reset the
    // retained car/entrant or bring a cancelled competition number back.
    await assert.rejects(apply(active), /другого пакета/);
    assert.deepEqual(await read(), row);
    assert.equal(await venue.registration.count(), 1);
    assert.equal(await venue.auditLog.count({ where: { action: 'VENUE_STAGE_PACKAGE_IMPORTED', entityId: stageId } }), 1);
    // Even an empty local journal cannot downgrade a v2 receipt to a legacy envelope.
    await assert.rejects(collectVenueJournal(venue, env), /PENDING_VENUE_RETURN_REQUIRES_FORMAT_3/);
    // Install the exact shipping SQL, not a test table or unchecked JSON fixture.
    const setupUrl = new URL(centralUrl);
    assert.equal(setupUrl.hostname, '127.0.0.1');
    assert.equal(setupUrl.pathname, '/usd_return_ci');
    assert.equal(setupUrl.port, u.port);
    setupUrl.pathname = '/usd_venue_ci';
    const bootstrap = new pg.Client({ connectionString: setupUrl.href });
    await bootstrap.connect();
    try {
      await bootstrap.query('SET ROLE usd_venue_root');
      await bootstrap.query(await readFile(new URL('../../deploy/venue-lan/install-journal.sql', import.meta.url), 'utf8'));
    } finally { await bootstrap.end(); }
    // A real SQL update to the retained entry emits a real trigger event.
    // Replaying the original baseline after a local change must not overwrite it.
    const classId = cancelled.snapshot.stage.stageClasses[0].classId;
    await venue.$transaction(async tx => {
      await tx.registration.update({ where: { id }, data: { status: 'ACTIVE', participantNumber: 52 } });
      const sticker = await tx.registrationNumber.create({ data: { stageId, registrationId: id, number: 52, isPrimary: true } });
      await tx.registrationClass.create({ data: { registrationId: id, classId, numberId: sticker.id } });
    });
    assert.equal((await apply(cancelled)).replayed, true);
    assert.equal((await read()).participantNumber, 52);
    const collect = (s) => collectPendingVenueJournal(venue, env, s, pem, s.integrity.sha256);
    await assert.rejects(collect(active), /PENDING_VENUE_RECEIPT_MISMATCH/);
    const packet = await collect(cancelled);
    assert.equal(packet.format, 3);
    assert.equal(packet.eventCount, 3);
    assert.deepEqual(packet.events.map(e => e.payload.table), ['Registration', 'RegistrationNumber', 'RegistrationClass']);
    assert.equal(packet.events[0].payload.recordId, id);
    assert.equal(packet.events[0].payload.before.status, 'CANCELLED');
    assert.equal(packet.events[0].payload.after.status, 'ACTIVE');
    assert.equal(packet.events[0].payload.after.configurationVersionId, null);
    assert.deepEqual((await collect(cancelled)).events, packet.events);
    const grant = await central.venueSyncAuthorization.update({
      where: { baselineSha256: cancelled.integrity.sha256 },
      data: { venueFingerprint: deviceFingerprint, venuePublicKeyPem: devicePem },
    });
    const pass = 'Only.Test_Fixture1234!';
    const artifacts = await mkdtemp(join(tmpdir(), 'usd-venue-trigger-return-'));
    try {
      const paths = ['base.json', 'key.pem', 'return.json'].map(n => join(artifacts, n));
      await Promise.all([
        writeFile(paths[0], JSON.stringify(cancelled)),
        writeFile(paths[1], pem),
        writeFile(paths[2], JSON.stringify(encryptVenueReturn(signVenueReturnSnapshot(packet, device.privateKey.export({ format: 'pem', type: 'pkcs8' })), pass))),
      ]);
      const check = () => inspectIssuedPendingReturn({
        files: ['--check-issued-pending', ...paths],
        readPassphrase: async () => pass,
        environment: { VENUE_RETURN_STAGE_ID: stageId, VENUE_SIGNING_KEY_FINGERPRINT: env.VENUE_SIGNING_KEY_FINGERPRINT, VENUE_RETURN_READONLY_DATABASE_URL: centralUrl },
      });
      const report = await check();
      assert.equal(report.mode, 'CENTRAL_READ_ONLY_NOT_APPLIED');
      assert.equal(report.eventCount, 3);
      assert.equal(report.databaseSynchronized, false);
      assert.equal((await central.venueSyncAuthorization.findUniqueOrThrow({ where: { id: grant.id } })).acceptedAt, null);
      assert.equal((await central.registration.findUniqueOrThrow({ where: { id } })).status, 'CANCELLED');
    } finally { await rm(artifacts, { recursive: true, force: true }); }
  } finally { await venue.$disconnect(); }
}
