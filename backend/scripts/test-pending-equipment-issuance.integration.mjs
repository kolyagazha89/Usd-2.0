// Real services from the freshly compiled backend, not a second implementation.
// This integration requires a fresh, loopback-only PG18 database. Run after
// schema migration and before other fixtures; never point this at a live DB.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import pg from 'pg';
import { verifyVenueStageHandoff } from '../../deploy/venue-lan/verify-stage-package.mjs';
import {
  verifyPendingEquipmentBaseline,
  preparePendingEquipmentReturn,
} from '../../deploy/venue-lan/pending-equipment-interchange.mjs';
import {
  FULL_RETURN_COVERAGE_TABLES,
  signVenueReturnSnapshot,
  encryptVenueReturn,
} from '../../deploy/venue-lan/venue-return-package.mjs';
import { exercisePendingInstallation } from './rehearse-pending-equipment-install.mjs';
import { inspectIssuedPendingReturn } from './check-issued-pending-return.mjs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { assertLegacyGrantFormat } from './venue-sync/legacy-grant-boundary.mjs';
import { postgresFullVenueAdapter } from './venue-sync/venue-full-adapter.mjs';
import { postgresVenueAdapter } from './apply-venue-return.mjs';
const url = new URL(process.env.VENUE_CENTRAL_TEST_DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/usd_return_ci');
assert.ok(!url.search && !url.hash);
process.env.DATABASE_URL = url.href;
const { PrismaService } = await import('../dist/prisma/prisma.service.js');
const { RegistrationsService } = await import('../dist/registrations/registrations.service.js');
const { VenueStageService } = await import('../dist/stages/venue-stage.service.js');
const { VenueAutoSyncService } = await import('../dist/stages/venue-auto-sync.service.js');

test('real registration and format2 issuance: absent equipment stays absent, old readers and writers are fenced', async (t) => {
  const raw = new pg.Client({ connectionString: url.href });
  await raw.connect();
  t.after(() => raw.end());
  assert.equal((await raw.query('SELECT current_database() AS name')).rows[0].name, 'usd_return_ci');
  assert.equal(
    (await raw.query('SELECT host(inet_server_addr()) AS address')).rows[0].address,
    '127.0.0.1',
    'the actual PostgreSQL server endpoint must be loopback, not a Docker bridge',
  );
  assert.equal(
    Math.floor((await raw.query('SHOW server_version_num')).rows[0].server_version_num / 10000),
    18,
  );
  const db = new PrismaService();
  t.after(() => db.$disconnect());
  for (const table of ['User', 'Participant', 'Car', 'Registration', 'Stage'])
    assert.equal(
      (await raw.query(`SELECT count(*)::int AS n FROM "${table}"`)).rows[0].n,
      0,
      'fresh fixture DB only',
    );
  const priorSettings = await db.siteSettings.findUnique({ where: { id: 'default' } });
  const keys = generateKeyPairSync('ed25519'),
    pem = keys.publicKey.export({ format: 'pem', type: 'spki' }).toString();
  process.env.VENUE_STAGE_SIGNING_KEY_B64 = Buffer.from(
    keys.privateKey.export({ format: 'pem', type: 'pkcs8' }),
  ).toString('base64');
  delete process.env.USD_PENDING_EQUIPMENT_REHEARSAL;
  const regSvc = new RegistrationsService(db),
    issuer = new VenueStageService(db),
    auto = new VenueAutoSyncService(db, {});
  const suffix = randomUUID();
  const [
    stageId,
    legacyStageId,
    personId,
    carId,
    otherCarId,
    userId,
    seasonId,
    directionId,
    classId,
    configId,
    versionId,
  ] = Array.from({ length: 11 }, () => randomUUID());
  const staff = { user: { role: 'ADMIN', sub: userId } },
    participant = { user: { role: 'PARTICIPANT', sub: userId, participantId: personId } };
  const legal = {
    legalApproved: true,
    legalVersion: 'fixture',
    ipName: 'USD Test',
    privacyText: 'policy',
    consentText: 'consent',
    termsText: 'terms',
    documents: {
      officialProtocolConsent: {
        targetId: 'legal-document-officialProtocolConsent-test1',
        url: 'https://example.org/fixture.docx',
      },
    },
  };
  const settings = {
    branding: {},
    homepage: {},
    stream: {},
    liveResults: {},
    navigation: {},
    contacts: { email: 'test@example.org' },
    social: {},
    seo: {},
    legal,
    footer: {},
    registration: {
      rulesDocument: { published: { id: 'fixture', blocks: [{ type: 'paragraph', text: 'rules' }] } },
    },
  };
  const stages = [stageId, legacyStageId];
  try {
    await db.siteSettings.upsert({
      where: { id: 'default' },
      update: settings,
      create: { id: 'default', ...settings },
    });
    await db.user.create({
      data: {
        id: userId,
        email: `${suffix}@example.org`,
        passwordHash: '$2b$12$' + 'A'.repeat(53),
        role: 'ADMIN',
        emailVerifiedAt: new Date(),
      },
    });
    await db.participant.create({ data: { id: personId, firstName: 'Synthetic', lastName: 'Entrant' } });
    await db.car.createMany({
      data: [
        { id: carId, participantId: personId, brand: 'Fixture', model: 'A', registrationNumber: 'CI1' },
        { id: otherCarId, participantId: personId, brand: 'Fixture', model: 'B', registrationNumber: 'CI2' },
      ],
    });
    await db.season.create({ data: { id: seasonId, year: 2099, name: 'Fixture', status: 'ACTIVE' } });
    await db.direction.create({ data: { id: directionId, name: 'SPL' } });
    await db.class.create({ data: { id: classId, directionId, code: suffix, name: 'Unlimited fixture' } });
    for (const [index, id] of stages.entries()) {
      await db.stage.create({
        data: {
          id,
          stageNumber: index + 1,
          seasonId,
          name: 'Fixture',
          date: new Date(),
          status: 'PUBLISHED',
          registrationOpen: true,
        },
      });
      await db.stageClass.create({ data: { stageId: id, classId } });
    }
    const body = {
      stageId,
      participantId: personId,
      carId,
      classIds: [classId],
      source: 'ON_SITE',
      privacyConsent: true,
      termsAccepted: true,
      protocolConsent: true,
      rulesAccepted: true,
    };
    await assert.rejects(issuer.exportStage(stageId, staff, false, false, false, 2));
    process.env.USD_PENDING_EQUIPMENT_REHEARSAL = 'true';
    process.env.NODE_ENV = 'production';
    await assert.rejects(issuer.exportStage(stageId, staff, false, false, false, 2));
    await assert.rejects(regSvc.create(staff, body));
    assert.equal(await db.registration.count({ where: { stageId } }), 0);
    assert.equal(await db.carConfiguration.count({ where: { carId } }), 0);
    process.env.NODE_ENV = 'test';
    await assert.rejects(
      issuer.exportStage(stageId, { user: { role: 'PARTICIPANT', sub: userId } }, false, false, false, 2),
    );
    // Actual source validation and all preexisting gate permissions remain in use.
    await assert.rejects(regSvc.create(participant, { ...body, source: 'PRE_REGISTRATION' }));
    const entry = await regSvc.create(staff, body);
    assert.equal(entry.configurationVersionId, null);
    assert.equal(entry.configurationVersion, null);
    assert.deepEqual(entry.configurationSnapshot, {
      configurationPending: true,
      entryEquipmentNotProvided: true,
    });
    assert.equal(await db.carConfiguration.count({ where: { carId } }), 0);
    assert.equal(await db.registrationNumber.count({ where: { registrationId: entry.id } }), 1);
    await assert.rejects(regSvc.create(staff, body));
    await assert.rejects(issuer.exportStage(stageId, staff));
    for (const adapter of [postgresFullVenueAdapter(raw), postgresVenueAdapter(raw)])
      await assert.rejects(
        adapter.transaction((tx) => tx.stage(stageId)),
        { code: 'RETURN_SCHEMA_MISMATCH' },
      );
    assert.equal(await db.venueSyncAuthorization.count({ where: { stageId } }), 0);
    const { signed, staffKey, staffCount } = await issuer.exportStage(stageId, staff, true, true, true, 2);
    assert.equal(staffCount, 1);
    assert.ok(staffKey);
    assert.equal(signed.snapshot.staffAccess.format, 1);
    const base = verifyPendingEquipmentBaseline(signed, pem, {
      stageId,
      baselineSha256: signed.integrity.sha256,
    });
    assert.equal(base.awaitingDocumentation, 1);
    assert.equal(signed.snapshot.registrations[0].configurationVersionId, null);
    assert.equal(signed.snapshot.configurations.length, 0);
    assert.throws(() => verifyVenueStageHandoff(signed, pem));
    const grant = await db.venueSyncAuthorization.findUniqueOrThrow({
      where: { baselineSha256: base.sha256 },
    });
    assert.equal(grant.packageFormat, 2);
    const audit = await db.auditLog.findFirst({
      where: { entityId: stageId, action: 'VENUE_STAGE_PACKAGE_EXPORTED' },
    });
    assert.equal(audit.metadata.automaticReturn, false);
    assert.equal(audit.metadata.compatibilityCheckOnly, true);
    assert.equal(audit.metadata.sha256, base.sha256);
    // No legacy downgrade, even with the actual grant/token and a fabricated legacy envelope.
    await assert.rejects(assertLegacyGrantFormat(raw, base.sha256));
    await assert.rejects(
      auto.accept('Venue ' + signed.snapshot.syncAuthorization.token, {
        stageId,
        publicKeyPem: pem,
        envelope: {},
      }),
      /Новый формат площадки/,
    );
    assert.equal(
      (await db.venueSyncAuthorization.findUnique({ where: { id: grant.id } })).venueFingerprint,
      null,
    );
    // Rehearsal only: a separately trusted device key, already pinned by the
    // administrator fixture. No HTTP enrollment or apply is enabled in v2.
    const device = generateKeyPairSync('ed25519'),
      devicePem = device.publicKey.export({ format: 'pem', type: 'spki' }).toString();
    const deviceFingerprint = createHash('sha256')
      .update(device.publicKey.export({ format: 'der', type: 'spki' }))
      .digest('hex');
    await db.venueSyncAuthorization.update({
      where: { id: grant.id },
      data: { venueFingerprint: deviceFingerprint, venuePublicKeyPem: devicePem },
    });
    const packet = preparePendingEquipmentReturn(base, {
      stageId,
      baselineSha256: base.sha256,
      events: [],
      journalCoverage: { fromSequence: 0, tables: FULL_RETURN_COVERAGE_TABLES },
    });
    const pass = 'Isolated.Fixture123!';
    const artifacts = await mkdtemp(join(tmpdir(), 'usd-issue-pair-'));
    try {
      const paths = ['source.json', 'public.pem', 'journal.json'].map((n) => join(artifacts, n));
      await Promise.all([
        writeFile(paths[0], JSON.stringify(signed)),
        writeFile(paths[1], pem),
        writeFile(
          paths[2],
          JSON.stringify(
            encryptVenueReturn(
              signVenueReturnSnapshot(packet, device.privateKey.export({ format: 'pem', type: 'pkcs8' })),
              pass,
            ),
          ),
        ),
      ]);
      const rawGrant = (
        await raw.query(
          'SELECT "createdAt","expiresAt",statement_timestamp() AS checked FROM "VenueSyncAuthorization" WHERE id=$1',
          [grant.id],
        )
      ).rows[0];
      assert.equal(
        rawGrant.createdAt.toISOString(),
        signed.snapshot.generatedAt,
        'server timestamp matches signed generatedAt',
      );
      assert.equal(
        rawGrant.expiresAt.toISOString(),
        signed.snapshot.syncAuthorization.expiresAt,
        'server timestamp matches signed expiry',
      );
      assert.ok(rawGrant.checked.getTime() >= rawGrant.createdAt.getTime(), 'checked time is after issuance');
      const report = await inspectIssuedPendingReturn({
        files: ['--check-issued-pending', ...paths],
        readPassphrase: async () => pass,
        environment: {
          VENUE_RETURN_STAGE_ID: stageId,
          VENUE_SIGNING_KEY_FINGERPRINT: signed.integrity.publicKeyFingerprint,
          VENUE_RETURN_READONLY_DATABASE_URL: url.href,
        },
      });
      assert.equal(report.mode, 'CENTRAL_READ_ONLY_NOT_APPLIED');
      assert.equal(report.databaseSynchronized, false);
      assert.equal(report.baselineActiveRegistrations, 1);
      assert.equal(
        (await db.venueSyncAuthorization.findUnique({ where: { id: grant.id } })).acceptedAt,
        null,
      );
    } finally {
      await rm(artifacts, { recursive: true, force: true });
    }
    // Cancellation/reactivation keeps the same registration ID and no phantom version.
    await regSvc.cancel(entry.id, staff);
    await assert.rejects(issuer.exportStage(stageId, staff));
    const archived = await db.registration.findUniqueOrThrow({ where: { id: entry.id } });
    const issuedBefore = await db.venueSyncAuthorization.count({ where: { stageId } });
    await db.registration.update({ where: { id: entry.id }, data: { participantNumber: 99 } });
    await assert.rejects(issuer.exportStage(stageId, staff, false, false, false, 2), /центральной сверки/);
    assert.equal(await db.venueSyncAuthorization.count({ where: { stageId } }), issuedBefore);
    await db.registration.update({
      where: { id: entry.id },
      data: { participantNumber: archived.participantNumber },
    });
    const cancelledPackage = await issuer.exportStage(stageId, staff, false, false, false, 2); // v2 forces archived entries in
    assert.equal(cancelledPackage.snapshot.registrations[0].id, entry.id);
    assert.equal(cancelledPackage.snapshot.registrations[0].status, 'CANCELLED');
    assert.ok(cancelledPackage.snapshot.registrations[0].participantNumber < 0);
    // Retain legacy behavior explicitly until rollout: an older kit gets its v1 signable package and can still use the unchanged legacy grant.
    delete process.env.USD_PENDING_EQUIPMENT_REHEARSAL;
    const legacy = await regSvc.create(staff, { ...body, stageId: legacyStageId, carId: otherCarId });
    assert.ok(legacy.configurationVersionId);
    assert.equal(await db.carConfiguration.count({ where: { carId: otherCarId } }), 1);
    const old = await issuer.exportStage(legacyStageId, staff);
    assert.equal(old.snapshot.format, 1);
    assert.equal(verifyVenueStageHandoff(old, pem).stageId, legacyStageId);
    await assertLegacyGrantFormat(raw, old.integrity.sha256);
    await regSvc.cancel(legacy.id, staff); // old-kit fixture is not another participating car awaiting documentation
    await t.test('install real v2 on a separate venue, replay once, apply 3 actual trigger events atomically on isolated central and retry without duplicates', () =>
      exercisePendingInstallation({ active: signed, cancelled: cancelledPackage, legacy: old, central: db, centralUrl: url.href, pem, signingKey: keys.privateKey, device, devicePem, deviceFingerprint }),
    );
    process.env.USD_PENDING_EQUIPMENT_REHEARSAL = 'true';
    await regSvc.cancel(entry.id, staff); // independent later-documentation scenario starts archived
    const reactivated = await regSvc.create(staff, body);
    assert.equal(reactivated.id, entry.id);
    assert.equal(reactivated.configurationVersionId, null);
    assert.equal(await db.carConfiguration.count({ where: { carId } }), 0);
    // Completing the entry later appends real documentary evidence; never overwrites the day-of-entry nil FK.
    await db.carConfiguration.create({
      data: {
        id: configId,
        carId,
        name: 'Fixture configuration',
        versions: {
          create: {
            id: versionId,
            version: 1,
            audioComponents: {
              create: { brand: 'Fixture', model: 'Sub', quantity: 1, type: 'SUBWOOFER', direction: 'SUB' },
            },
          },
        },
      },
    });
    await regSvc.confirmOnSiteConfiguration(staff, entry.id, versionId);
    const documented = await db.registration.findUniqueOrThrow({ where: { id: entry.id } });
    assert.equal(documented.configurationVersionId, null);
    assert.equal(documented.configurationSnapshot.entryEquipmentNotProvided, true);
    assert.equal(documented.configurationSnapshot.postStageCompletion.versionId, versionId);
    const later = await issuer.exportStage(stageId, staff, false, true, true, 2);
    assert.equal(
      verifyPendingEquipmentBaseline(later, pem, { stageId, baselineSha256: later.integrity.sha256 })
        .documentedLater,
      1,
    );
    await regSvc.cancel(entry.id, staff);
    await assert.rejects(regSvc.create(staff, body), /ранее внесённые сведения/);
    assert.equal(
      (await db.registration.findUniqueOrThrow({ where: { id: entry.id } })).configurationSnapshot
        .postStageCompletion.versionId,
      versionId,
    );
    // Failing compatibility checks do not silently create an audit grant or new registration.
    process.env.USD_PENDING_EQUIPMENT_REHEARSAL = 'true';
    process.env.USD_VENUE_LAN_MODE = 'true';
    await assert.rejects(issuer.exportStage(stageId, staff, false, false, false, 2));
    delete process.env.USD_VENUE_LAN_MODE;
    await assert.rejects(
      raw.query('UPDATE "Registration" SET source=\'PRE_REGISTRATION\' WHERE id=$1', [entry.id]),
      { code: '23514' },
    );
    await assert.rejects(
      raw.query('UPDATE "Registration" SET "configurationSnapshot"=\'{}\' WHERE id=$1', [entry.id]),
      { code: '23514' },
    );
    await assert.rejects(
      raw.query('DELETE FROM "CarConfigurationVersion" WHERE id=$1', [legacy.configurationVersionId]),
      { code: '23001' },
    );
    // A downgrade with any pending rows would corrupt semantics; the rollback
    // must refuse until compatible readers remain or explicit recovery resolves.
    await assert.rejects(
      raw.query('ALTER TABLE "Registration" ALTER COLUMN "configurationVersionId" SET NOT NULL'),
      { code: '23502' },
    );
  } finally {
    delete process.env.USD_PENDING_EQUIPMENT_REHEARSAL;
    delete process.env.USD_VENUE_LAN_MODE;
    await db.auditLog.deleteMany({ where: {action:'VENUE_PENDING_REHEARSAL_APPLIED',metadata:{path:['stageId'],equals:stageId}} });
    await db.auditLog.deleteMany({ where: { OR: [{ userId }, { entityId: { in: stages } }] } });
    await db.registrationClass.deleteMany({ where: { registration: { stageId: { in: stages } } } });
    await db.registrationNumber.deleteMany({ where: { stageId: { in: stages } } });
    await db.registration.deleteMany({ where: { stageId: { in: stages } } });
    await db.venueSyncAuthorization.deleteMany({ where: { stageId: { in: stages } } });
    await db.stageClass.deleteMany({ where: { stageId: { in: stages } } });
    await db.stage.deleteMany({ where: { id: { in: stages } } });
    await db.carAudioComponent.deleteMany({
      where: { version: { configuration: { carId: { in: [carId, otherCarId] } } } },
    });
    await db.carConfigurationVersion.deleteMany({
      where: { configuration: { carId: { in: [carId, otherCarId] } } },
    });
    await db.carConfiguration.deleteMany({ where: { carId: { in: [carId, otherCarId] } } });
    await db.car.deleteMany({ where: { id: { in: [carId, otherCarId] } } });
    await db.participant.deleteMany({ where: { id: personId } });
    await db.class.deleteMany({ where: { id: classId } });
    await db.direction.deleteMany({ where: { id: directionId } });
    await db.season.deleteMany({ where: { id: seasonId } });
    await db.user.deleteMany({ where: { id: userId } });
    if (priorSettings) {
      const { id, ...rest } = priorSettings;
      await db.siteSettings.update({ where: { id }, data: rest });
    } else await db.siteSettings.deleteMany({ where: { id: 'default' } });
  }
});
