// Real CLI, PostgreSQL 18 release schema, synthetic rows only. Never accepts arbitrary DBs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import {
  makePendingEquipmentReturnSnapshot,
  FULL_RETURN_COVERAGE_TABLES,
  signVenueReturnSnapshot,
  encryptVenueReturn,
} from '../../deploy/venue-lan/venue-return-package.mjs';
const cli = fileURLToPath(new URL('./apply-complete-venue-return.mjs', import.meta.url));
const H = (a) => createHash('sha256').update(a).digest('hex');
const key = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    pem: publicKey.export({ type: 'spki', format: 'pem' }),
    privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    fp: H(publicKey.export({ type: 'spki', format: 'der' })),
  };
};
const url = process.env.VENUE_CENTRAL_TEST_DATABASE_URL;
test('inspect issued format 2 + return 3 via central CLI: binds grant, audit, keys and time; read-only role, no acknowledgement', async (t) => {
  const u = new URL(url);
  assert.equal(u.protocol, 'postgresql:');
  assert.equal(u.hostname, '127.0.0.1');
  assert.equal(u.pathname, '/usd_return_ci');
  assert.ok(!u.search && !u.hash);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  t.after(() => client.end());
  const q = (s, p) => client.query(s, p);
  assert.equal(
    Math.floor((await q("select current_setting('server_version_num') AS v")).rows[0].v / 10000),
    18,
  );
  const [stage, season, grant, audit, person, car, entry] = Array.from({ length: 7 }, () => randomUUID());
  const role = 'ro_' + randomUUID().replaceAll('-', ''),
    pwd = randomUUID();
  const folder = await mkdtemp(join(tmpdir(), 'usd-central-evidence-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const center = key(),
    venue = key(),
    other = key();
  const secret = 'Fixture.Only_Not.A.Live.Password1!';
  const token = H(randomUUID()).slice(0, 43),
    now = Date.now() - 4000,
    iso = (n) => new Date(n).toISOString(),
    syncEnd = iso(now + 86400000);
  const row = {
    id: entry,
    stageId: stage,
    participantId: person,
    carId: car,
    configurationVersionId: null,
    configurationSnapshot: { configurationPending: true, entryEquipmentNotProvided: true },
    participantNumber: 8,
    source: 'ON_SITE',
    status: 'ACTIVE',
    registeredAt: iso(now),
    participant: { id: person, firstName: 'Synthetic', lastName: 'Secret Person' },
    car: { id: car, participantId: person, brand: 'Fixture', model: 'SPL', registrationNumber: 'CI' },
    numbers: [],
    classes: [],
    results: [],
  };
  const baseline = {
    format: 2,
    purpose: 'USD_VENUE_STAGE_READONLY',
    stageId: stage,
    generatedAt: iso(now),
    expiresAt: iso(now + 3600000),
    stage: { id: stage, name: 'CI', status: 'PUBLISHED', stageClasses: [] },
    registrations: [row],
    configurations: [],
    syncAuthorization: { token, expiresAt: syncEnd },
  };
  const bytes = Buffer.from(JSON.stringify(baseline)),
    digest = H(bytes);
  const signed = {
    snapshot: baseline,
    integrity: {
      algorithm: 'Ed25519',
      sha256: digest,
      publicKeyFingerprint: center.fp,
      signature: sign(null, bytes, center.privatePem).toString('base64url'),
    },
  };
  const event = {
    sequence: 1,
    previousHash: '0'.repeat(64),
    hash: '1'.repeat(64),
    payload: {
      sequence: 1,
      stageId: stage,
      table: 'Registration',
      recordId: entry,
      operation: 'UPDATE',
      before: row,
      after: { ...row, participantNumber: 9 },
      recordedAt: iso(now + 100),
    },
  };
  const seal = (which = venue, generatedAt = now + 1000, events = [event]) =>
    encryptVenueReturn(
      signVenueReturnSnapshot(
        makePendingEquipmentReturnSnapshot({
          stageId: stage,
          baselineSha256: digest,
          generatedAt: iso(generatedAt),
          journalCoverage: { fromSequence: 0, tables: FULL_RETURN_COVERAGE_TABLES },
          events,
        }),
        which.privatePem,
      ),
      secret,
    );
  const f = (n) => join(folder, n);
  await writeFile(f('stage'), JSON.stringify(signed));
  await writeFile(f('center'), center.pem);
  const valid = JSON.stringify(seal());
  await writeFile(f('return'), valid);
  const ro = new URL(u);
  ro.username = role;
  ro.password = pwd;
  const metadata = {
    sha256: digest,
    exportedAt: iso(now),
    expiresAt: baseline.expiresAt,
    automaticReturn: false,
    packageFormat: 2,
    returnFormat: 3,
    compatibilityCheckOnly: true,
  };
  await q('INSERT INTO "Season" (id,name,year,"updatedAt") VALUES ($1,\'Fixture\',2099,now())', [season]);
  try {
    await q(
      'INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,"updatedAt",status) VALUES ($1,$2,1,\'Fixture\',now(),now(),\'PUBLISHED\')',
      [stage, season],
    );
    await q(
      'INSERT INTO "VenueSyncAuthorization" (id,"stageId","baselineSha256","tokenHash","venueFingerprint","venuePublicKeyPem","createdAt","expiresAt","packageFormat") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,2)',
      [grant, stage, digest, H(token), venue.fp, venue.pem, iso(now), syncEnd],
    );
    await q(
      'INSERT INTO "AuditLog" (id,action,entity,"entityId",metadata) VALUES ($1,\'VENUE_STAGE_PACKAGE_EXPORTED\',\'Stage\',$2,$3)',
      [audit, stage, metadata],
    );
    await q(`CREATE ROLE ${role} LOGIN PASSWORD '${pwd}'`);
    await q(`GRANT SELECT ON "Stage", "VenueSyncAuthorization", "AuditLog" TO ${role}`);
    async function run(
      extra = {},
      args = ['--check-issued-pending', f('stage'), f('center'), f('return')],
      pass = secret,
    ) {
      const child = spawn(process.execPath, [cli, ...args], {
        env: {
          PATH: process.env.PATH,
          VENUE_RETURN_READONLY_DATABASE_URL: ro.href,
          VENUE_RETURN_STAGE_ID: stage,
          VENUE_SIGNING_KEY_FINGERPRINT: center.fp,
          ...extra,
        },
        stdio: 'pipe',
      });
      let out = '',
        err = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.stdin.on('error', () => {});
      child.stdin.end(pass + '\n');
      const code = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', resolve);
      });
      assert.ok(![token, pwd, secret, 'Secret Person', venue.pem].some((s) => (out + err).includes(s)));
      return { code, out, err };
    }
    async function no(...args) {
      const r = await run(...args);
      assert.notEqual(r.code, 0);
      assert.equal(r.out, '');
    }
    const first = await run();
    assert.equal(first.code, 0, first.err);
    const report = JSON.parse(first.out);
    assert.deepEqual(
      Object.keys(report).sort(),
      [
        'mode',
        'databaseSynchronized',
        'stageId',
        'baselineSha256',
        'baselineActiveRegistrations',
        'awaitingDocumentation',
        'documentedLater',
        'eventCount',
        'checkedAt',
      ].sort(),
    );
    assert.equal(report.mode, 'CENTRAL_READ_ONLY_NOT_APPLIED');
    assert.equal(report.databaseSynchronized, false);
    assert.equal(report.baselineActiveRegistrations, 1);
    assert.equal(report.awaitingDocumentation, 1);
    assert.equal(report.eventCount, 1);
    assert.equal(report.baselineSha256, digest);
    assert.equal((await run()).code, 0);
    await no({ USD_VENUE_LAN_MODE: 'true' });
    await no({ VENUE_RETURN_READONLY_DATABASE_URL: '', DATABASE_URL: ro.href });
    await no({ VENUE_RETURN_STAGE_ID: randomUUID() });
    await no({ VENUE_SIGNING_KEY_FINGERPRINT: other.fp });
    await no({}, undefined, 'Other_Fixture.Password12');
    await no({}, ['--check-issued-pending', f('stage'), f('center'), f('return'), '--apply']);
    for (const field of [
      'venueFingerprint',
      'venuePublicKeyPem',
      'revokedAt',
      'expiresAt',
      'createdAt',
      'tokenHash',
      'baselineSha256',
    ]) {
      const values = {
        venueFingerprint: [null, venue.fp],
        venuePublicKeyPem: [other.pem, venue.pem],
        revokedAt: [iso(now), null],
        expiresAt: [iso(now - 1000), syncEnd],
        createdAt: [iso(now - 1000), iso(now)],
        tokenHash: [H('different'), H(token)],
        baselineSha256: [H('different'), digest],
      }[field];
      await q(`UPDATE "VenueSyncAuthorization" SET "${field}"=$1 WHERE id=$2`, [values[0], grant]);
      await no();
      await q(`UPDATE "VenueSyncAuthorization" SET "${field}"=$1 WHERE id=$2`, [values[1], grant]);
    }
    await q('UPDATE "AuditLog" SET metadata=$1 WHERE id=$2', [{ ...metadata, expiresAt: iso(now) }, audit]);
    await no();
    await q('UPDATE "AuditLog" SET metadata=$1 WHERE id=$2', [metadata, audit]);
    await q('UPDATE "VenueSyncAuthorization" SET "venueFingerprint"=\'\' WHERE id=$1', [grant]);
    await no();
    await q('UPDATE "VenueSyncAuthorization" SET "venueFingerprint"=$1 WHERE id=$2', [venue.fp, grant]);
    const duplicate = randomUUID();
    await q(
      'INSERT INTO "AuditLog" (id,action,entity,"entityId",metadata) VALUES ($1,\'VENUE_STAGE_PACKAGE_EXPORTED\',\'Stage\',$2,$3)',
      [duplicate, stage, metadata],
    );
    try {
      await no();
    } finally {
      await q('DELETE FROM "AuditLog" WHERE id=$1', [duplicate]);
    }
    await q('UPDATE "Stage" SET "isDeleted"=true WHERE id=$1', [stage]);
    await no();
    await q('UPDATE "Stage" SET "isDeleted"=false WHERE id=$1', [stage]);
    for (const bad of [
      seal(other),
      seal(venue, now - 1000, []),
      seal(venue, now + 1000, [{ ...event, payload: { ...event.payload, recordedAt: iso(now - 1000) } }]),
    ]) {
      await writeFile(f('return'), JSON.stringify(bad));
      await no();
    }
    await writeFile(f('return'), valid);
    assert.equal((await run()).code, 0);
    // A signed original past its installation TTL needs an authentic historical issuance audit; never accept an audit created later.
    const old = { ...baseline, generatedAt: iso(now - 3600000), expiresAt: iso(now - 1000) };
    const oldBytes = Buffer.from(JSON.stringify(old)),
      oldDigest = H(oldBytes);
    await writeFile(
      f('stage'),
      JSON.stringify({
        snapshot: old,
        integrity: {
          ...signed.integrity,
          sha256: oldDigest,
          signature: sign(null, oldBytes, center.privatePem).toString('base64url'),
        },
      }),
    );
    await q('UPDATE "VenueSyncAuthorization" SET "baselineSha256"=$1,"createdAt"=$2 WHERE id=$3', [
      oldDigest,
      old.generatedAt,
      grant,
    ]);
    await q('UPDATE "AuditLog" SET metadata=$1 WHERE id=$2', [
      { ...metadata, sha256: oldDigest, exportedAt: old.generatedAt, expiresAt: old.expiresAt },
      audit,
    ]);
    await writeFile(
      f('return'),
      JSON.stringify(
        encryptVenueReturn(
          signVenueReturnSnapshot(
            makePendingEquipmentReturnSnapshot({
              stageId: stage,
              baselineSha256: oldDigest,
              generatedAt: iso(now),
              journalCoverage: { fromSequence: 0, tables: FULL_RETURN_COVERAGE_TABLES },
              events: [],
            }),
            venue.privatePem,
          ),
          secret,
        ),
      ),
    );
    await no(); // newly recorded audit is after the signed expiry
    await q('UPDATE "AuditLog" SET "createdAt"=$1 WHERE id=$2', [iso(now - 3599900), audit]);
    const delayed = await run();
    assert.equal(delayed.code, 0, delayed.err);
    assert.equal(JSON.parse(delayed.out).databaseSynchronized, false);
    await q('UPDATE "VenueSyncAuthorization" SET "packageFormat"=1 WHERE id=$1', [grant]);
    await no(); // a legacy grant cannot admit a v3 return
    await q('UPDATE "VenueSyncAuthorization" SET "packageFormat"=2 WHERE id=$1', [grant]);
    await q('UPDATE "VenueSyncAuthorization" SET "expiresAt"=$1 WHERE id=$2', [iso(now - 1000), grant]);
    await no(); // historical baseline admission never revives a transfer grant
    await q('UPDATE "VenueSyncAuthorization" SET "expiresAt"=$1 WHERE id=$2', [syncEnd, grant]);
    await q('UPDATE "AuditLog" SET "createdAt"=$1 WHERE id=$2', [iso(now - 7200000), audit]);
    await no(); // receipt cannot substantiate issuance before its signed time
    const states = (
      await q(
        'SELECT "venueFingerprint", "acceptedAt", "lastJournalHash" FROM "VenueSyncAuthorization" WHERE id=$1',
        [grant],
      )
    ).rows[0];
    assert.deepEqual(states, { venueFingerprint: venue.fp, acceptedAt: null, lastJournalHash: null });
    assert.equal(
      (await q('SELECT COUNT(*) AS n FROM "Registration" WHERE "stageId"=$1', [stage])).rows[0].n,
      '0',
    );
  } finally {
    await q('DELETE FROM "AuditLog" WHERE id=$1', [audit]);
    await q('DELETE FROM "VenueSyncAuthorization" WHERE id=$1', [grant]);
    await q('DELETE FROM "Stage" WHERE id=$1', [stage]);
    await q('DELETE FROM "Season" WHERE id=$1', [season]);
    if ((await q('SELECT 1 FROM pg_roles WHERE rolname=$1', [role])).rowCount) {
      await q(`REVOKE SELECT ON "Stage", "VenueSyncAuthorization", "AuditLog" FROM ${role}`);
      await q(`DROP ROLE ${role}`);
    }
  }
});
