// Test-only, deliberately no CLI/HTTP entry point. NOT a general stage import.
// A single cancelled on-site registration can be reopened on its existing ID
// with one ordinary primary sticker and one class. Unsupported journals fail
// in full; never mark an unsupported tail as synchronized.
import pg from 'pg';
import { isDeepStrictEqual as equal } from 'node:util';
import {
  lookupIssuedReceipt,
  verifyIssuedEvidence,
} from './check-issued-pending-return.mjs';
import { RETURN_COLUMNS } from '../../deploy/venue-lan/full-return-apply.mjs';
const fail = (why) => {
  throw Error('PENDING_CENTRAL_' + why);
};
const rowKeys = (row, keys) =>
  row && equal(Object.keys(row).sort(), [...keys].sort());
const publicColumns = [
  'id',
  'stageId',
  'participantId',
  'carId',
  'configurationVersionId',
  'configurationSnapshot',
  'participantNumber',
  'teamIdAtInspection',
  'teamNameAtInspection',
  'source',
  'status',
  'registeredAt',
];
const pending = { configurationPending: true, entryEquipmentNotProvided: true };
const changed = new Set(['status', 'participantNumber']);
function shape({ packet, signed }) {
  if (packet.eventCount !== 3) fail('UNSUPPORTED');
  const [r, n, c] = packet.events.map((e) => e.payload);
  if (
    r.table !== 'Registration' ||
    r.operation !== 'UPDATE' ||
    n.table !== 'RegistrationNumber' ||
    n.operation !== 'INSERT' ||
    c.table !== 'RegistrationClass' ||
    c.operation !== 'INSERT'
  )
    fail('UNSUPPORTED');
  const baseline = signed.snapshot.registrations.find(
    (e) => e.id === r.recordId,
  );
  const target = signed.snapshot.stage.stageClasses.find(
    (e) => e.classId === c.after.classId,
  );
  if (
    !baseline ||
    signed.snapshot.stage.status !== 'PUBLISHED' ||
    signed.snapshot.stage.season?.id !== signed.snapshot.stage.seasonId ||
    signed.snapshot.stage.season?.status !== 'ACTIVE' ||
    !Array.isArray(signed.snapshot.disqualifications) ||
    signed.snapshot.disqualifications.some(
      (d) => d.participantId === r.before.participantId,
    ) ||
    !target ||
    !target.isActive ||
    !target.class.isActive ||
    !target.class.direction.isActive ||
    !rowKeys(r.before, RETURN_COLUMNS.Registration) ||
    !rowKeys(r.after, RETURN_COLUMNS.Registration) ||
    !rowKeys(n.after, RETURN_COLUMNS.RegistrationNumber) ||
    !rowKeys(c.after, RETURN_COLUMNS.RegistrationClass) ||
    r.before.status !== 'CANCELLED' ||
    r.after.status !== 'ACTIVE' ||
    r.after.source !== 'ON_SITE' ||
    r.after.configurationVersionId !== null ||
    !equal(r.after.configurationSnapshot, pending) ||
    r.after.participantNumber !== n.after.number ||
    n.after.isPrimary !== true ||
    n.after.registrationId !== r.recordId ||
    c.after.registrationId !== r.recordId ||
    c.after.numberId !== n.recordId ||
    n.after.stageId !== packet.stageId ||
    Object.keys(r.before).some(
      (k) => !changed.has(k) && !equal(r.before[k], r.after[k]),
    ) ||
    !Number.isFinite(Date.parse(n.after.createdAt)) ||
    !Number.isFinite(Date.parse(c.after.createdAt))
  )
    fail('UNSUPPORTED');
  // Consent/legacy data are not exported. A LAN copy may not submit any
  // values for those columns, and neither the SQL SET nor receipt touches them.
  for (const k of Object.keys(r.before)) {
    if (!publicColumns.includes(k)) {
      if (r.before[k] !== null) fail('PRIVATE_COLUMN');
      continue;
    }
    if (
      k === 'registeredAt'
        ? Date.parse(r.before[k]) !== Date.parse(baseline[k])
        : !equal(r.before[k], baseline[k])
    )
      fail('BASELINE_CONFLICT');
  }
  return { r, n: n.after, c: c.after, target };
}
const action = 'VENUE_PENDING_REHEARSAL_APPLIED';
export async function rehearsePendingCentralApply({
  environment,
  signed,
  centralPem,
  envelope,
  passphrase,
}) {
  const u = new URL(environment.VENUE_PENDING_APPLY_TEST_URL);
  if (
    environment.NODE_ENV !== 'test' ||
    environment.USD_PENDING_EQUIPMENT_REHEARSAL !== 'true' ||
    environment.USD_VENUE_LAN_MODE === 'true' ||
    u.protocol !== 'postgresql:' ||
    u.hostname !== '127.0.0.1' ||
    u.username !== 'usd_pending_apply_ci' ||
    u.pathname !== '/usd_return_ci' ||
    u.search ||
    u.hash
  )
    fail('REHEARSAL_ONLY');
  const stageId = environment.VENUE_RETURN_STAGE_ID,
    digest = signed.integrity.sha256;
  const db = new pg.Client({
    connectionString: u.href,
    connectionTimeoutMillis: 5000,
    query_timeout: 12000,
  });
  const q = (s, p) => db.query(s, p);
  try {
    await db.connect();
    for (let i = 0; ; i++) {
      await q('BEGIN ISOLATION LEVEL SERIALIZABLE');
      try {
        await q(
          "SET LOCAL TIME ZONE 'UTC'; SET LOCAL statement_timeout='10s'; SET LOCAL lock_timeout='3s'",
        );
        const env =
          await q(`SELECT current_database()='usd_return_ci' AND host(inet_server_addr())='127.0.0.1'
          AND current_user='usd_pending_apply_ci' AND NOT (SELECT rolsuper FROM pg_roles WHERE rolname=current_user)
          AND current_setting('server_version_num')::int/10000=18
          AND current_setting('usd.rehearsal',true)='pending_return_823' AS allowed`);
        if (env.rows[0]?.allowed !== true) fail('REHEARSAL_ONLY');
        const grants = await q(lookupIssuedReceipt(true), [stageId, digest]);
        if (grants.rowCount !== 1) fail('ISSUANCE');
        const receipt = grants.rows[0];
        const { packet } = verifyIssuedEvidence({
          receipt,
          signed,
          centralPem,
          envelope,
          passphrase,
          stageId,
          fp: environment.VENUE_SIGNING_KEY_FINGERPRINT,
        });
        const { r, n, c, target } = shape({ packet, signed });
        // Verify the canonical hashes as minted by the shipping PostgreSQL
        // trigger. Sequence values may have gaps after rolled-back LAN writes.
        const bad = await q(
          `SELECT 1 FROM jsonb_array_elements($1::jsonb) e
          WHERE e->>'hash'<>encode(sha256(convert_to((e->>'previousHash') || (e->'payload')::text,'UTF8')),'hex') LIMIT 1`,
          [JSON.stringify(packet.events)],
        );
        if (bad.rowCount) fail('JOURNAL_HASH');
        const metadata = {
          stageId,
          baselineSha256: digest,
          journalEndHash: packet.journalEndHash,
          eventCount: 3,
        };
        const audits = await q(
          'SELECT metadata FROM public."AuditLog" WHERE action=$1 AND entity=\'VenueSyncAuthorization\' AND "entityId"=$2 LIMIT 2',
          [action, receipt.id],
        );
        const replay = !!receipt.acceptedAt;
        if (replay) {
          if (
            receipt.lastJournalHash !== packet.journalEndHash ||
            audits.rowCount !== 1 ||
            !equal(audits.rows[0].metadata, metadata)
          )
            fail('RECEIPT_CONFLICT');
        } else {
          if (receipt.lastJournalHash !== null || audits.rowCount)
            fail('RECEIPT_CONFLICT');
          const stage = await q(
            `SELECT st.id FROM public."Stage" st JOIN public."Season" se ON se.id=st."seasonId"
             WHERE st.id=$1 AND se.id=$2 AND se.status='ACTIVE' AND st.status='PUBLISHED'
             AND st."registrationOpen" AND NOT st."isDeleted" AND st."resultsPublishedAt" IS NULL FOR SHARE OF se`,
            [stageId, signed.snapshot.stage.seasonId],
          );
          if (!stage.rowCount) fail('STAGE_CONFLICT');
          // Compare every replicated scalar, in the DB's canonical timestamptz
          // form. Central-only consent data stay private and unchanged.
          const allowed = await q(
            `SELECT r.id FROM public."Registration" r JOIN public."Car" car ON car.id=r."carId"
           JOIN public."Stage" st ON st.id=r."stageId"
           CROSS JOIN jsonb_populate_record(NULL::public."Registration",$3::jsonb) b
           WHERE r.id=$1 AND r."stageId"=$2 AND car."participantId"=r."participantId" AND car."isActive"
           AND NOT EXISTS(SELECT 1 FROM public."ParticipantMergeRedirect" mr WHERE mr."sourceId"=r."participantId")
           AND NOT EXISTS(SELECT 1 FROM public."Disqualification" d WHERE d."participantId"=r."participantId" AND d.status='ACTIVE' AND
                 (d.scope='FORMAT' OR (d.scope='SEASON' AND d."seasonId"=st."seasonId") OR (d.scope='STAGE' AND d."stageId"=st.id)))
           AND (${publicColumns.map((k) => 'r."' + k + '"').join(',')}) IS NOT DISTINCT FROM (${publicColumns.map((k) => 'b."' + k + '"').join(',')})
           AND r."participantStageInspectionId" IS NULL AND r."teamAffiliationCapturedAt" IS NULL
           AND NOT EXISTS(SELECT 1 FROM public."ParticipantStageInspection" t WHERE t."stageId"=$2 AND t."participantId"=r."participantId")
           -- Conservative subset: defer any earlier participation still marked pending
           -- to normal central review, including direction-specific after-stage evidence.
           AND NOT EXISTS(SELECT 1 FROM public."Registration" prior JOIN public."Stage" ps ON ps.id=prior."stageId"
             WHERE prior."participantId"=r."participantId" AND prior.status='ACTIVE' AND prior."stageId"<>$2
             AND NOT ps."isDeleted" AND ps.date<statement_timestamp()
             AND prior."configurationSnapshot" @> '{"configurationPending":true}'::jsonb)
           AND NOT EXISTS(SELECT 1 FROM public."RegistrationNumber" t WHERE t."registrationId"=r.id OR (t."stageId"=$2 AND t.number=$4))
           AND NOT EXISTS(SELECT 1 FROM public."RegistrationClass" t WHERE t."registrationId"=r.id)
           AND NOT EXISTS(SELECT 1 FROM public."Inspection" t WHERE t."registrationId"=r.id)
           AND NOT EXISTS(SELECT 1 FROM public."Result" t WHERE t."registrationId"=r.id)
           FOR UPDATE OF r,car`,
            [r.recordId, stageId, r.before, n.number],
          );
          if (!allowed.rowCount) fail('STATE_CONFLICT');
          await q(
            'UPDATE public."Registration" SET status=\'ACTIVE\', "participantNumber"=$2 WHERE id=$1',
            [r.recordId, n.number],
          );
          await q(
            'INSERT INTO public."RegistrationNumber" (id,"stageId","registrationId",number,"isPrimary","createdAt") VALUES ($1,$2,$3,$4,true,$5)',
            [n.id, stageId, r.recordId, n.number, n.createdAt],
          );
          // Verify eligibility at the point of writing; a newly full or removed
          // class rolls the two preceding writes back as well.
          const eligible = await q(
            `SELECT 1 FROM public."StageClass" sc JOIN public."Class" cl ON cl.id=sc."classId"
            JOIN public."Direction" d ON d.id=cl."directionId" WHERE sc."stageId"=$1 AND cl.id=$2
            AND d.id=$3 AND sc."isActive" AND cl."isActive" AND d."isActive"
            AND regexp_replace(lower(cl.name||' '||d.name),'[[:space:]_-]','','g') NOT LIKE '%bassrace%'
            AND (sc."participantLimit" IS NULL OR sc."participantLimit">(
              SELECT count(*) FROM public."RegistrationClass" rc JOIN public."Registration" r ON r.id=rc."registrationId"
              WHERE r."stageId"=$1 AND r.status='ACTIVE' AND rc."classId"=$2)) FOR SHARE OF sc,cl,d`,
            [stageId, c.classId, target.class.direction.id],
          );
          if (eligible.rowCount !== 1) fail('CLASS_CONFLICT');
          await q(
            'INSERT INTO public."RegistrationClass" (id,"registrationId","classId","numberId","createdAt") VALUES ($1,$2,$3,$4,$5)',
            [c.id, r.recordId, c.classId, n.id, c.createdAt],
          );
          const accepted = await q(
            `UPDATE public."VenueSyncAuthorization" SET "acceptedAt"=clock_timestamp(),"lastJournalHash"=$2
            WHERE id=$1 AND "acceptedAt" IS NULL AND "expiresAt">clock_timestamp() AND "revokedAt" IS NULL RETURNING id`,
            [receipt.id, packet.journalEndHash],
          );
          if (accepted.rowCount !== 1) fail('ISSUANCE');
          await q(
            'INSERT INTO public."AuditLog" (id,action,entity,"entityId",metadata) VALUES(gen_random_uuid(),$1,\'VenueSyncAuthorization\',$2,$3)',
            [action, receipt.id, metadata],
          );
        }
        await q('COMMIT');
        return {
          mode: 'SYNTHETIC_CENTRAL_SUBSET',
          appliedEvents: replay ? 0 : 3,
          alreadyApplied: replay,
          journalEndHash: packet.journalEndHash,
        };
      } catch (e) {
        await q('ROLLBACK');
        if (i < 2 && ['40001', '40P01'].includes(e.code)) continue;
        throw e;
      }
    }
  } finally {
    await db.end();
  }
}
