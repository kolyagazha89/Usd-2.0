/** Supervised central evidence check ONLY. This is not a forecast of whether a
 * write will succeed. It cannot enroll a laptop, apply rows or produce an ACK.
 * The original operator-retained signed file contains PII and a token: never
 * print it or store a copy. Query only the grant + export that already exist. */
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import pg from 'pg';
import { checkAuthority } from './venue-sync/authority.mjs';
import {
  verifyPendingEquipmentBaseline,
  verifyPendingEquipmentReturn,
} from '../../deploy/venue-lan/pending-equipment-interchange.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hex = /^[a-f0-9]{64}$/;
const refuse = () => {
  throw Error('Central issuance not verified');
};
async function boundedFile(path, max) {
  // One descriptor; do not follow a size check with an unbounded readFile.
  const fd = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await fd.stat(),
      size = stat.size;
    if (!stat.isFile() || size <= 0 || size > max) refuse();
    const buffer = Buffer.alloc(size);
    for (let n = 0; n < size;) {
      const r = await fd.read(buffer, n, size - n);
      if (!r.bytesRead) refuse();
      n += r.bytesRead;
    }
    if ((await fd.stat()).size !== size) refuse();
    return buffer.toString('utf8');
  } finally {
    await fd.close();
  }
}

// Explicit projection: no roster, keys from unrelated laptops or audit PII.
// Same statement/snapshot for revocation, current stage and corroborating
// export log. Unknown/rebound grants and missing/duplicate receipts fail closed.
export const lookupIssuedReceipt = (lockForRehearsal = false) => `SELECT ${lockForRehearsal ? 'g.id,g."lastJournalHash",g."acceptedAt",' : ''}g."stageId",g."baselineSha256",g."tokenHash",g."venueFingerprint",
 g."venuePublicKeyPem", g."expiresAt",g."createdAt",g."revokedAt", statement_timestamp() AS "checkedAt",
 a."createdAt" AS "auditCreatedAt",a.metadata->>'exportedAt' AS "exportedAt",a.metadata->>'expiresAt' AS "packageExpiresAt",
 a.metadata @> '{"automaticReturn":false,"packageFormat":2,"returnFormat":3,"compatibilityCheckOnly":true}'::jsonb AS "compatibilityReceipt"
 FROM public."VenueSyncAuthorization" g JOIN public."Stage" s ON s.id=g."stageId"
 JOIN public."AuditLog" a ON a.entity='Stage' AND a."entityId"=g."stageId"
 AND a.action='VENUE_STAGE_PACKAGE_EXPORTED' AND a.metadata->>'sha256'=g."baselineSha256"
 WHERE g."stageId"=$1 AND g."baselineSha256"=$2 AND g."packageFormat"=2 AND g."revokedAt" IS NULL
 AND g."expiresAt">statement_timestamp() AND g."venueFingerprint" IS NOT NULL AND g."venuePublicKeyPem" IS NOT NULL
 AND NOT s."isDeleted" AND s.status IN ('PUBLISHED','COMPLETED') AND s."resultsPublishedAt" IS NULL
 AND current_database() !~ '^usd_venue(_|$)' LIMIT 2${lockForRehearsal ? ' FOR UPDATE OF g,s FOR SHARE OF a' : ''}`;

export async function inspectIssuedPendingReturn({ files, environment = process.env, readPassphrase }) {
  const [mode, baselinePath, centralKeyPath, returnPath] = files;
  const stageId = environment.VENUE_RETURN_STAGE_ID,
    fp = environment.VENUE_SIGNING_KEY_FINGERPRINT;
  if (
    files.length !== 4 ||
    mode !== '--check-issued-pending' ||
    !baselinePath ||
    !centralKeyPath ||
    !returnPath ||
    !uuid.test(stageId ?? '') ||
    !hex.test(fp ?? '') ||
    environment.USD_VENUE_LAN_MODE === 'true' ||
    !environment.VENUE_RETURN_READONLY_DATABASE_URL
  )
    refuse();
  const [baselineText, centralPem, returnText, passphrase] = await Promise.all([
    boundedFile(baselinePath, 12 * 1024 * 1024 + 256 * 1024),
    boundedFile(centralKeyPath, 16384),
    boundedFile(returnPath, 42 * 1024 * 1024),
    readPassphrase(),
  ]);
  const signed = JSON.parse(baselineText),
    digest = signed?.integrity?.sha256;
  if (
    !hex.test(digest ?? '') ||
    signed.integrity.publicKeyFingerprint !== fp ||
    signed.snapshot?.stageId !== stageId
  )
    refuse();
  const client = new pg.Client({
    connectionString: environment.VENUE_RETURN_READONLY_DATABASE_URL,
    application_name: 'usd_check_issued_pending_return',
    connectionTimeoutMillis: 5000,
    query_timeout: 10000,
  });
  let receipt;
  try {
    await client.connect();
    await client.query('BEGIN TRANSACTION READ ONLY');
    await client.query("SET LOCAL statement_timeout = '5s'");
    const { rows } = await client.query(lookupIssuedReceipt(), [stageId, digest]);
    if (rows.length !== 1) refuse();
    receipt = rows[0];
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  } // A failure closes and discards the read-only transaction too.
  const { base, packet } = verifyIssuedEvidence({ receipt, signed, centralPem, envelope: JSON.parse(returnText), passphrase, stageId, fp });
  return {
    mode: 'CENTRAL_READ_ONLY_NOT_APPLIED',
    databaseSynchronized: false,
    checkedAt: receipt.checkedAt.toISOString(),
    stageId,
    baselineSha256: base.sha256,
    baselineActiveRegistrations: base.registrations,
    awaitingDocumentation: base.awaitingDocumentation,
    documentedLater: base.documentedLater,
    eventCount: packet.eventCount,
  };
}

// Shared by the read-only CLI and the isolated transaction rehearsal. The
// caller obtains the matched issuance record in its own transaction. No writes.
export function verifyIssuedEvidence({ receipt, signed, centralPem, envelope, passphrase, stageId, fp }) {
  if (!hex.test(fp ?? '') || signed?.integrity?.publicKeyFingerprint !== fp ||
      signed.snapshot?.stageId !== stageId) refuse();
  const checkedAt = receipt.checkedAt.getTime(),
    issuedAt = receipt.createdAt.getTime(),
    auditAt = receipt.auditCreatedAt.getTime(),
    installationExpiry = Date.parse(signed.snapshot.expiresAt);
  const sync = signed.snapshot.syncAuthorization;
  if (
    receipt.compatibilityReceipt !== true ||
    !hex.test(receipt.venueFingerprint ?? '') ||
    !Number.isFinite(checkedAt) ||
    !Number.isFinite(issuedAt) ||
    issuedAt > checkedAt ||
    !Number.isFinite(auditAt) ||
    !Number.isFinite(installationExpiry) ||
    auditAt > checkedAt ||
    auditAt > installationExpiry ||
    auditAt < issuedAt - 300000 ||
    receipt.exportedAt !== signed.snapshot.generatedAt ||
    receipt.packageExpiresAt !== signed.snapshot.expiresAt ||
    receipt.createdAt.toISOString() !== receipt.exportedAt ||
    receipt.expiresAt.toISOString() !== sync?.expiresAt
  )
    refuse();
  const authority = checkAuthority(receipt, sync.token, receipt.venuePublicKeyPem, stageId, checkedAt);
  // The actual central issuance audit (not a caller's timestamp) establishes
  // a valid historical baseline. The installation-file TTL is independent of
  // the longer transfer grant. The latter and the return envelope are still
  // checked at current database time. This does not prove a LAN installation.
  const base = verifyPendingEquipmentBaseline(signed, centralPem, {
    stageId,
    baselineSha256: receipt.baselineSha256,
    now: issuedAt,
  });
  const packet = verifyPendingEquipmentReturn(
    base,
    envelope,
    passphrase,
    receipt.venuePublicKeyPem,
    {
      stageId,
      trustedFingerprint: authority.fingerprint,
      now: checkedAt,
    },
  );
  const exportedAt = Date.parse(packet.generatedAt);
  if (
    exportedAt < issuedAt ||
    exportedAt > receipt.expiresAt.getTime() ||
    packet.events.some((e) => {
      const recorded = Date.parse(e.payload.recordedAt);
      return recorded < issuedAt || recorded > exportedAt;
    })
  )
    refuse();
  return { base, packet };
}
