// Run only from the real dual-database integration fixture.
import assert from 'node:assert/strict';
import { Test } from '@nestjs/testing';
import { StagesController } from '../dist/stages/stages.controller.js';
import { StagesService } from '../dist/stages/stages.service.js';
import { VenueStageService } from '../dist/stages/venue-stage.service.js';
import { VenueAutoSyncService } from '../dist/stages/venue-auto-sync.service.js';
import { VenueReturnReviewService } from '../dist/stages/venue-return-review.service.js';
import { VenueCertificateService } from '../dist/stages/venue-certificate.service.js';
import { rehearsePendingCentralApply } from './rehearse-pending-central-apply.mjs';
import {
  makePendingEquipmentReturnSnapshot,
  signVenueReturnSnapshot,
  encryptVenueReturn,
} from '../../deploy/venue-lan/venue-return-package.mjs';

export async function exerciseCentral({
  central,
  stageId,
  id,
  grant,
  packet,
  device,
  pass,
  cancelled,
  pem,
  devicePem,
}) {
  const environment = {
    NODE_ENV: 'test',
    USD_PENDING_EQUIPMENT_REHEARSAL: 'true',
    VENUE_PENDING_APPLY_TEST_URL: process.env.VENUE_PENDING_APPLY_TEST_URL,
    VENUE_RETURN_STAGE_ID: stageId,
    VENUE_SIGNING_KEY_FINGERPRINT: cancelled.integrity.publicKeyFingerprint,
  };
  const seal = (p) =>
    encryptVenueReturn(
      signVenueReturnSnapshot(
        p,
        device.privateKey.export({ format: 'pem', type: 'pkcs8' }),
      ),
      pass,
    );
  const envelope = seal(packet);
  const execute = (e = envelope, env = environment) =>
    rehearsePendingCentralApply({
      environment: env,
      signed: cancelled,
      centralPem: pem,
      envelope: e,
      passphrase: pass,
    });
  const [entry, number, cls] = packet.events.map((e) => e.payload.after);
  const state = async () => ({
    entry: await central.registration.findUniqueOrThrow({ where: { id } }),
    classes: await central.registrationClass.count({
      where: { registrationId: id },
    }),
    numbers: await central.registrationNumber.count({
      where: { registrationId: id },
    }),
    configs: await central.carConfiguration.count({
      where: { carId: entry.carId },
    }),
    grant: await central.venueSyncAuthorization.findUniqueOrThrow({
      where: { id: grant.id },
      select: { acceptedAt: true, lastJournalHash: true },
    }),
    audits: await central.auditLog.count({
      where: { action: 'VENUE_PENDING_REHEARSAL_APPLIED', entityId: grant.id },
    }),
  });
  const before = await state();
  assert.equal(before.entry.status, 'CANCELLED');
  assert.equal(before.configs, 0);
  await assert.rejects(
    execute(envelope, { ...environment, NODE_ENV: 'production' }),
    /REHEARSAL_ONLY/,
  );
  await assert.rejects(
    execute(envelope, { ...environment, USD_VENUE_LAN_MODE: 'true' }),
    /REHEARSAL_ONLY/,
  );
  // Actual signed package and token at the real Nest HTTP production handler:
  // this test-only candidate is NOT a second write path on /stages/venue/sync.
  const app = (
    await Test.createTestingModule({
      controllers: [StagesController],
      providers: [
        {
          provide: VenueAutoSyncService,
          useValue: new VenueAutoSyncService(central, {}),
        },
        ...[
          StagesService,
          VenueStageService,
          VenueReturnReviewService,
          VenueCertificateService,
        ].map((provide) => ({ provide, useValue: {} })),
      ],
    }).compile()
  ).createNestApplication({ logger: false });
  try {
    await app.listen(0, '127.0.0.1');
    const response = await fetch((await app.getUrl()) + '/stages/venue/sync', {
      method: 'POST',
      headers: {
        authorization: 'Venue ' + cancelled.snapshot.syncAuthorization.token,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ stageId, publicKeyPem: devicePem, envelope }),
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /Новый формат площадки/);
  } finally {
    await app.close();
  }
  // A signed and validly shaped but unsupported additional domain event is not a partial acknowledgement.
  const extra = {
    sequence: 4,
    previousHash: packet.journalEndHash,
    hash: 'f'.repeat(64),
    payload: {
      sequence: 4,
      stageId,
      table: 'RegistrationNumber',
      recordId: number.id,
      operation: 'UPDATE',
      before: number,
      after: number,
      recordedAt: packet.generatedAt,
    },
  };
  const canonicalHash = async (event) =>
    (
      await central.$queryRawUnsafe(
        "SELECT encode(sha256(convert_to($1 || ($2::jsonb)::text,'UTF8')),'hex') AS h",
        event.previousHash,
        JSON.stringify(event.payload),
      )
    )[0].h;
  extra.hash = await canonicalHash(extra);
  const repack = (events) =>
    seal(makePendingEquipmentReturnSnapshot({ ...packet, events }));
  await assert.rejects(
    execute(repack([...packet.events, extra])),
    /UNSUPPORTED/,
  );
  const corrupted = structuredClone(packet.events);
  corrupted.at(-1).hash = 'c'.repeat(64);
  await assert.rejects(execute(repack(corrupted)), /JOURNAL_HASH/);
  await central.registration.update({
    where: { id },
    data: { registeredAt: new Date(+before.entry.registeredAt - 1000) },
  });
  await assert.rejects(execute(), /STATE_CONFLICT/);
  await central.registration.update({
    where: { id },
    data: { registeredAt: before.entry.registeredAt },
  });
  const seasonId = cancelled.snapshot.stage.seasonId;
  await central.season.update({
    where: { id: seasonId },
    data: { status: 'ARCHIVED' },
  });
  try {
    await assert.rejects(execute(), /STAGE_CONFLICT/);
  } finally {
    await central.season.update({
      where: { id: seasonId },
      data: { status: 'ACTIVE' },
    });
  }
  assert.deepEqual(await state(), before);
  await central.stageClass.update({
    where: { stageId_classId: { stageId, classId: cls.classId } },
    data: { isActive: false },
  });
  try {
    await assert.rejects(execute(), /CLASS_CONFLICT/);
  } finally {
    await central.stageClass.update({
      where: { stageId_classId: { stageId, classId: cls.classId } },
      data: { isActive: true },
    });
  }
  assert.deepEqual(
    await state(),
    before,
    'late class rejection rolls registration, number and receipt back',
  );
  const reports = await Promise.all([execute(), execute()]);
  assert.deepEqual(reports.map((r) => r.appliedEvents).sort(), [0, 3]);
  assert.equal((await execute()).alreadyApplied, true);
  const divergent = structuredClone(packet.events);
  const last = divergent.at(-1);
  last.payload.after.createdAt = new Date(
    Date.parse(last.payload.after.createdAt) + 1,
  ).toISOString();
  last.hash = await canonicalHash(last);
  await assert.rejects(execute(repack(divergent)), /RECEIPT_CONFLICT/);
  const after = await state();
  assert.deepEqual(after.entry, {
    ...before.entry,
    status: 'ACTIVE',
    participantNumber: number.number,
  });
  assert.equal(after.classes, 1);
  assert.equal(after.numbers, 1);
  assert.equal(after.configs, 0);
  assert.equal(after.audits, 1);
  assert.ok(after.grant.acceptedAt);
  assert.equal(after.grant.lastJournalHash, packet.journalEndHash);
  const storedNumber = await central.registrationNumber.findUniqueOrThrow({
    where: { id: number.id },
  });
  const storedClass = await central.registrationClass.findUniqueOrThrow({
    where: { id: cls.id },
  });
  assert.equal(storedNumber.registrationId, id);
  assert.equal(storedNumber.number, number.number);
  assert.equal(storedClass.classId, cls.classId);
  assert.equal(storedClass.numberId, storedNumber.id);
  await central.venueSyncAuthorization.update({
    where: { id: grant.id },
    data: { revokedAt: new Date() },
  });
  try {
    await assert.rejects(execute(), /ISSUANCE/);
  } finally {
    await central.venueSyncAuthorization.update({
      where: { id: grant.id },
      data: { revokedAt: null },
    });
  }
  assert.deepEqual(await state(), after);
  // A corrupted central receipt cannot be silently re-created, even for an
  // authentic byte-for-byte retry of the original journal.
  await central.auditLog.updateMany({
    where: { action: 'VENUE_PENDING_REHEARSAL_APPLIED', entityId: grant.id },
    data: { metadata: { stageId, bad: true } },
  });
  await assert.rejects(execute(), /RECEIPT_CONFLICT/);
}
