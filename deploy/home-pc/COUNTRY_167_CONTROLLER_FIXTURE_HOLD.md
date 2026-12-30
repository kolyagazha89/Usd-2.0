# Exact 154 → 167 controller ordering model — HOLD

**Synthetic source/test model only. No live controller, release authorization,
root installation, production connection, SSH, Docker, backup, maintenance flag,
SQL, Prisma migration, schema pin change, feature activation or recovery action.**
Every returned state has `fixture_only:true`, `durably_persisted:false`,
`production_evidence_authenticated:false`, `release_authorized:false`,
`admit_release:false`, `live_apply:false` and `feature_activation:false`. The
module has no CLI, arbitrary adapter/callback, or host-filesystem mutation.
Its in-memory state and synthetic receipt shapes are not a durable journal,
signatures, an operator permit or a declaration that these checks ran on production.

## Why a new, narrow control path is necessary

Existing `reviewed-complex-host.py` is fixed to `market-125-152-v1`: `PROFILES`,
trusted host/lab package files, `UbuntuAdapter` semantic archive and dormant
Market checks are all Market-specific. Its `execute()` transitions from
`RESTORE_VERIFIED` to `APPLYING` under the original preparation permit, with no
second evidence-bound approval. `recover_pre_sql()` rejects even the presence of
`evidence.json`; it cannot clear a country `RESTORE_VERIFIED_HOLD` guard just
because the hold has a successful restore receipt. Existing `reviewed-complex-window.py`
is explicitly disposable-only. Neither can be admitted unchanged for country167;
do not broaden their whitelist or the ordinary protocol-3 migration classifier.
The already enabled warehouse/Market settings must remain unchanged, not be
disabled to satisfy old Market dormancy predicates.

`country-167-controller-fixture.py` pins the exact predecessor commit
`fd55dcd12ff86f65c33d6a2e320f6f05627fffed` and candidate commit
`f9187bd1c71f392ea99d7b95298eead5e5261091`, candidate tree
`345a5173401c4ef3e3e54580f3e8645fd4af7f1a`. Only `154-to-167` is modeled, not
`166-to-167` or either 168 alternative. It validates `country-167-release-evidence.py`'s
full exact source-plan shape, including migration names, checksums, companion
schema/seed/config, schema pin/OCI identities and dormant source scope. The helper
and restored-semantic verifier bytes are pinned; so are existing host/window,
Market profile/archive, shared budget, public maintenance, app-recovery and
read-only data-check sources. No copied Market/fixture helper may be presented as
a country host/lab/recovery adapter; the fixture rejects those exact source hashes
and requires three distinct adapter shapes. Actual country adapters do not exist.

## Modeled state transitions (no host calls)

| State/event | Required evidence shape / rule |
|---|---|
| `BACKUP_RESERVATION_CONSUMED_FIXTURE` | First exact candidate marker or one explicit retry after exact safe abort, same prior marker/plan/package/predecessor/pin; globally fewer than three reservations in rolling 24h including unrelated ordinary candidates, failed attempts, and reviewed retries. Duplicate/orphan markers/future clocks refuse. Separate synthetic preparation receipt and nonce consumed. |
| `GUARD_CREATED_FIXTURE` (`PREPARING`) | Only after reservation; no other active attempt. Fixture can inject a crash between reservation and guard; budget/nonce remain consumed and no automatic retry is granted. |
| `MAINTENANCE_PLANNED` | Exact same-nonce planned marker digest, verified begin and readiness-bound clear evidence shape, within 5400s maintenance deadline. |
| `WRITERS_QUIESCED` | Exact baseline/database identity, fresh quiescence, zero active writers and prepared transactions. |
| `RESTORE_VERIFIED_HOLD` | Original evidence helper independently validates all eight sections: exact immutable source, controller package, budget, maintenance, DB history and rows, fresh verified two-device pair, authenticated synthetic old/new/old writer proof, dormant gates. Exact guard identity, budget, package, same-nonce maintenance, quiescence and expiry also checked. Evidence and request SHA frozen. No write permission. |
| `APPROVAL_CONSUMED_HOLD` | Only a distinct fixture synthetic operator confirmation, never the existing helper's `authorization:null` request or preparation receipt. Exact request/plan/evidence/package/nonce/candidate/predecessor/pin, one-use approval nonce **and receipt** tombstones, issued after restore observed, max 600s TTL, fresh evidence, at least 660s apply reserve, fresh (≤30s) final immutable baseline/source/package/maintenance/backup/no-SQL-artifact recheck. |
| `APPLYING_FIXTURE` | Conceptual guard marker **after** approval consumption, before a hypothetical operation; only the modeled uncertainty boolean changes. No actual apply is callable. Failure/crash after consumption but before this marker cannot replay the approval. |
| `ABORTED_SAFE` | Only while model proves no possible SQL start: exact old app resumed + public/API ready, original scope/pin, same-nonce maintenance clear after verified readiness (or no marker created), no SQL/release artifacts, lab cleanup and preserved backup receipts. Failed proof leaves guard. Prior consumed reservation and approval never deleted. |
| `RECOVERY_REQUIRED` | Post-`APPLYING_FIXTURE` uncertainty keeps guard and proof, refuses a new nonce, pre-SQL abort and all replays even after TTL. No modeled automatic rollback, SQL retry or guard clearance. |

The fixture's `_events` order, `spent` sets and copied receipts make the state
sequence and failure points testable; its clock is nondecreasing. These are
**in-memory semantics only** (no claims of crash durability across processes,
concurrent root lock ownership, fsync, signatures, or durable one-use guarantees).
`shared_lock_and_fsync_verified:true` in fixture budget evidence is synthetic
input expected by the prior evidence checker; the surrounding state explicitly
says `durably_persisted:false`. Existing real shared budget helper is unchanged.

## Live integration boundary remains HOLD

1. Root-installed immutable **country-specific** host/lab/DB-capture/recovery
   package and independently reviewed source/CI/signed old and new OCI. Current
   Market adapter is rejected. Obtain actual deployed predecessor tree/pin from
   trusted Git object reader and host observations; a shape-only commitment is
   not proof of actual source. A rebased/merged different candidate SHA, tree,
   changed helper/seed/profile, or different predecessor needs explicit review
   and repinning; do not broaden these pins. The synthetic test deliberately
   replaces fixture Git identities with the reviewed identity fields to exercise
   exact state binding; it cannot prove the real Git identity.
2. Before any backup, under the **existing shared root deployment lock** validate
   actual `backup-attempt-budget.py` state and reserve candidate/old/pin through
   its real fsynced `reserve` path (first or exact separately confirmed safe-abort
   retry). The helper forbids any outstanding schema guard, so this must precede
   guard creation. A crash/partial marker fails closed, no new nonce bypass.
3. Real durable guard and same-nonce planned public maintenance before writers
   quiesce. Verify actual root/lock/path/device/capacity/live database identity,
   no client/prepared xacts, fresh independent paired backup and restored logical
   fingerprint, exact frozen prior migration history and old rows, authenticated
   old→new→old image/writer tests on synthetic mutations only. Restore catalog
   verifier remains limited read-only proof, not full preservation or actual pool
   identity. Real production application role must be nonowner least-privileged,
   fixed trusted path, no trigger-disable authority; actual unforced canonical UTC
   and Prisma physical pool/raw timestamp evidence are still required. Do not
   alter roles/credentials/timezone to satisfy this migration; separate runtime
   release and historical timestamp audit may be required.
4. Persist exact `RESTORE_VERIFIED_HOLD`/frozen request while holding the existing
   lock. Distinct **root-private** operator confirmation, independent signature
   or reviewed trusted root receipt, exact plan/evidence/package/nonce/TTL; use
   narrowly scoped separate receipt synchronization, never reacquire the existing
   exclusive deploy lock from a blocked approval command or release it mid-window.
   Consume durable one-use tombstone and fsync APPLYING before exact once-only SQL;
   lack of explicit approval, expiry or incomplete evidence means safe old-app
   resume with separately verified same-nonce maintenance clear, or guard HOLD.
5. Country-specific recovery must classify an exact pre-SQL hold with positive
   original baseline/no SQL-or-release-artifact evidence, not merely absence of
   `evidence.json`. After any possible mutation retain guards/evidence. Complete
   migrated history/dormancy, promote pin atomically, persist real post-SQL proof,
   verify exact deployed app and authenticated/public health, clear only same-nonce
   maintenance on readiness, complete durable ledger. App-only recovery of exact
   compatible image requires actual reviewed host adapter behind recovery library
   and explicit approval; no SQL replay, inverse SQL, DB overwrite, Prisma reset/
   resolve, guard erasure or country rights/fee/contract activation is granted.
6. Existing helper may emit shaped `approval_request`; it always has
   `authorization:null`. This module's synthetic confirmation cannot be consumed
   as a production permit, and must not be installed or invoked by the timer.

## Test evidence

`python3 -B deploy/home-pc/test-country-167-controller-fixture.py -v` uses the
existing release-evidence synthetic local Git fixture, exact checked-in migration
bytes and synthetic receipt shapes. It tests exact source rejection, reserve-before-
guard and crash, rolling budget/history, one explicit retry, maintenance/quiesce/
restore ordering, evidence/package drift, refusal of old Market/generic helper
hashes, exact independent confirmation/TTL/freshness, consumed approval crash,
verified pre-SQL resume and retained post-SQL uncertainty. No live command or SQL
is run. An independent host implementation, unit/failure-injection and actual
restore/old-new-old/role/clock proof are not implied by these passing tests.
