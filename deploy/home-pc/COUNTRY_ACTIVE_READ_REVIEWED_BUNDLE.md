# Separate 164-migration regional calendar read authority schema review

**HOLD: source-only; no production activation, migration execution, installation
or release authorization.** This does not change the existing
`country-bundle-preflight.py` / `COUNTRY_REVIEWED_BUNDLE.md` 163-migration
production candidate. That earlier profile continues to reject all tenth SQL
files; #936 may be reviewed only under its own exact nine-file profile. This
new profile is for a **separate future release**, not permission to append the
tenth migration to the presently approved candidate.

## Exact source paths and validation

The companion `country-active-read-bundle-preflight.py` pins the previously
reviewed nine-file source verifier's exact SHA256
`3007ee6ac7aa7bbaff255a593e4d567ea20828655881162fae40c5a71dd1757e`
and consumes its unchanged offline file/Git-object/history primitives. The new
suffix is the exact nine existing SQL files plus one new migration, with
Git mode 100644 and byte/Git object identities pinned:

- `20261231102000_regional_staff_active_read_authority/migration.sql`, 9012 bytes
- SHA256 `49f343b204a099dd14f9b2f761a36fc85a8697d17d32edcb66ee925ed68650db`
- Git blob `03f214271f874b1bb332f1c3607234ad021fcad1`

The old 154 historical
files and lock bytes remain identical to the earlier reviewed profile. Both
source profiles refuse an 11th file, a season-year contraction, changed old
history, same-name altered SQL, changed Git modes and changed lock.

Default explicit source-only check from original 154 files to exact 164:

```sh
python3 -B deploy/home-pc/country-active-read-bundle-preflight.py \
    /path/to/154/backend/prisma/migrations /path/to/164/backend/prisma/migrations
```

If and only if a separate earlier release actually installed and verified all
163 migrations, the **explicit different** source transition is available:

```sh
python3 -B deploy/home-pc/country-active-read-bundle-preflight.py --after-nine \
    /path/to/163/backend/prisma/migrations /path/to/164/backend/prisma/migrations
```

Neither command infers the predecessor from the candidate. A 163 predecessor
must be the exact original 154 + exact reviewed nine; it is not enough to have
the right count. The second mode does not imply the old nine were actually
deployed. The resulting JSON always sets `live_apply:false`,
`admit_release:false`, `feature_activation:false`,
`legacy_writer_rollback_verified:false` and no production/history/restore
evidence. The ordinary safe SQL parser is untouched and refuses the tenth
migration; no new installable production adapter is provided.

For immutable source proof, use the same reviewed root-only GitObjects reader
from the nine-file procedure, exact old/new source commit/tree, then
`git_snapshot()` and `classify()` in the explicitly chosen mode. The test
suite exercises both exact prefixes, rejection of changed modes/blobs and a
missing/extra migration, old nine-file verifier rejection of tenth SQL,
production seed/config invariants and exact history. The upstream reviewer
must use authenticated normalized history from existing protected isolated
rehearsal and then call `verify_normalized_history()`. In sequential mode all
already installed nine migration history row digests must stay unchanged,
including the exact recognized rolled-back audit exception; in full mode only
the new ten rows may be appended. This is supplementary read validation, not
a DB history capture implementation or a release record.

Before using either mode, independently compare complete immutable old/new
Prisma source snapshots and run `verify_prisma_companions()`. From 154,
the old pinned test-only fixture delta still requires proof of non-production
reachability. From 163 the production and test seed, lock and config must be
identical. Verify schema SQL and image build/runtime commands, exact current
main CI and signed immutable API/frontend OCI digests, independently
reviewed root controller, operator-approved exact plan and production DB
identity. The generic `reviewed-complex-window.py` has no production adapter;
the existing gate cannot be bypassed.

## What the tenth migration does (SQL source inspection)

- Adds nullable UUID `User.regionalReadAuthorityRevision`. It adds no value to
  existing users and no default. It neither changes `User.sportAuthorityMode`
  nor writes any role, grant, account, session or historical record.
- Creates **empty** `RegionalStaffReadAuthority` append-only ledger and
  `RegionalStaffReadAuthorityKind`, unique generation and actor indexes,
  shape/scope checks, user FKs, and insert/immutable/truncate guards. One
  initial ACTIVE_READ_ONLY and one terminal REVOKED_READ_ONLY receipt per
  target; initial append is bound to the exact latest prepared HOLD receipt,
  current eligible legacy target and regional identity fields. No
  international authority, no effective global role or grant rows are seeded.
- Installs a guard on existing `User` INSERT and authority-related UPDATE.
  Unmarked old inserts/updates keep their normal semantics; a non-null
  marker is not a permission by itself; the initial append sets an exact
  transaction-local tuple (user, operation, receipt), consumed once by the
  matching SCOPED marker transition. The marker is invalidated on material
  account authority change. Any historic ACTIVE_READ_ONLY receipt permanently
  prevents an ordinary writer's transition to LEGACY_RU, ADMIN or any global
  custom role, even after revocation or marker invalidation. Verify these
  invariants and normal unmarked writes in real PostgreSQL and exact old/new
  images.
- No seed, data backfill, activation, country enablement or role/grant
  generation is performed by this SQL. The existing Season_year_key is
  retained. New runtime code and its operator gate are separate from schema
  presence. An empty table and all NULL markers are mandatory dormant
  postconditions prior to any production activation.

## Old runtime and rollback distinction

**Before activation (the only schema-release-compatible state):** require all
new marker values NULL and all read-ledger rows absent. Existing 4S
`auth.service.ts` / `jwt-auth.guard` do not select the new marker, so normal
old User INSERT, profile/password/email, activation/role/custom-role/session
writers should continue for unmarked users under the guard. Verify in the
disposable restored archive with old image → new image → old image; use
synthetic users only for mutations. Compare all previously live row values,
mode/role/custom roles, sessions, old columns and historical Prisma records.
Specifically test old permanent deletion of unmarked users and existing HOLD
actor/target cases; ordinary prior behavior must be intact when there is no
new ledger. Confirm the new table has no trigger side effects until operated.

**After activation:** old 4S does not know the new read route, receipt or
activation marker; the new DB guard refuses attempts to restore global
authority for any historically activated user. Old 4S's `sessionAuthority` already fails closed for SCOPED
rather than granting legacy/global custom authority. Existing roles guard strips
global privileges from SCOPED accounts, and old user writers refuse new
global ADMIN/custom-role assignment to scoped accounts. Still verify the
exact old image and routes after actual transition: no downgrade into legacy
staff roles, no stale session read/grant, no unauthorised operation, no
foreign scope fallback. An image from *before* scoped-mode protection (such
as original 154-era app) is not a permissible rollback once any account has
been activated. Do not equate loss of read capability after rollback with
restoration of global authority or a successful active feature rollback.

The new ledger's actor/target FK erasure guards require its own reviewed
transaction-local erasure semantics. Old 4S deletion controller has only
HOLD erasure marker; it must fail safely instead of silently cascading or
nulling these new read receipts. Existing ledger and marker remain in the
database during app rollback; **do not DROP either, replay migration SQL,
delete ledger rows, rewind mode to LEGACY_RU, or reissue old sessions as a
rollback shortcut**. Once a real read receipt, marker or mode transition
exists, legacy writer compatibility is no longer established by empty-table
rehearsal. Require a separate independently approved forward recovery or
read-authority revocation plan with actual state evidence. Old images may
legitimately refuse some user deletion operations until current reviewed
erasure controller returns.

Any activation/revocation code must separately prove canonical national
series/host/stage, exact HOLD/current scope, no global grants, token/session
revocation, current user and policy version, route-level exact read-only
permission, default-disabled gates and fail-closed account transitions.
Neither ledger existence nor matching a source hash authorizes activation.

## Required release proofs (not performed here)

In addition to the complete nine-file restored-backup rehearsal requirements,
for the tenth migration inspect the actual User trigger and exact unchanged
old columns/modes/roles, empty new ledger, nullable marker on every real
restored user, exact chronology and row fingerprints. Verify stable old User
writers and new guards in a signed disposable PG18 clone with no external
connections; use synthetic users for operations and never reproduce actual
participant personal data in reports. Repeat after stopping all writers and
creating fresh independently verified PG18/RustFS backups during the separate
explicitly approved release window. Verify exact schema/history before/after,
old/new immutable OCI images and full stage/role/registration smoke tests.
Activation remains a separate future authorization, not a side effect of this
review or schema deploy.

This profile has performed only offline source/hash/history-shape validation
and joins no host or database. The migration author's synthetic PG18.7 fresh 164-migration native HTTP
6/6 PASS, strict TypeScript/schema pass and ordinary parser refusal are
useful supporting evidence, not real-backup, production rollback or
operator approval proof. Also verify a fixed trusted public search_path, least-privileged app DB role,
and no untrusted raw SQL/trigger-disable authority. No live controller, privileged helper, exception to
ordinary parser, installer, schema pin change or SQL application is included.
