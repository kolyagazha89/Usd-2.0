# Country schema bundle: exact offline review; production HOLD

## Scope and reproducible evidence

This is a **read-only, offline** profile, not a deployment adapter, approval,
migration parser exception or production readiness certificate. No installation,
host connection, database command, schema pin change or SQL apply is implemented.
The existing ordinary `safe-schema-migration.py` remains unchanged and correctly
refuses all nine files. The exact source suffix is:

| Migration (timestamp) | Source effect | Compatibility condition |
|---|---|---|
| 20261230130000 | New Country/CompetitionSeries/SeasonEligibleCountry; nullable Season and Stage provenance/schedule fields; inserts **only new-table** RU enabled, KZ and INT disabled registry rows | Historical rows/identities/flags unchanged; NULL remains legacy RU, no implicit host or qualification; preserve existing global Season_year_key |
| 20261230133000 | Nullable Record series FK and index | No backfill; preserve historical/current records and result links; NULL remains legacy until separately verified attribution |
| 20261230140000 | SportAuthorityMode default LEGACY_RU, admin constraint, two empty role-grant relations | Existing user roles are unchanged; all prior accounts remain LEGACY_RU; no effective grant is seeded; verify old role writes still work |
| 20261230143000 | Unique expression index on effective series + year **in addition to** current global unique year | Global Season_year_key must still exist and enforce uniqueness; no duplicate-year seasons in this release |
| 20261230150000 | Nullable currency exponent and empty version/current tariff tables; composite keys, validation and immutable evidence triggers | No rate/exponent/price seeded; all tariffs inert; old rows unchanged; new FK RESTRICT can block old Stage deletion once new rows exist |
| 20261230151000 | Empty tariff operation ledger with validated scope, immutable operation IDs/history, FK RESTRICT | No financial operations or recalculated historical charges; old Stage deletion can fail if a new operation references it |
| 20261230161000 | Empty participation cycles, assessment/current states and receipts; cross-scope FKs, deferred current invariants, append-only evidence triggers/indexes on new and old tables | No payment collected, recorded or altered; old Registration/Stage/Car delete or move may be blocked once new evidence exists |
| 20261231100000 | Empty role/country/stage staff draft table; exact country/series FK, no effective grant | Existing users unchanged, old user deletion cascades draft but Stage deletion is restricted once a draft references it; don't write planning drafts during rollback-compatible period |
| 20261231101000 | Empty durable regional HOLD ledger, chronological CAS and immutable UPDATE/DELETE and TRUNCATE guards; no ACTIVE enum or grant mutation | Keep HOLD feature off; old user/actor erasure blocked with existing ledger unless the newly reviewed transaction-local erasure marker is supplied. BEFORE TRUNCATE guard denies normal privileged SQL truncation; verify least-privileged app DB role and no trigger-disabling capability before activation. |

All migration names, Git mode 100644, Git blob SHA1 and exact byte SHA256
are embedded in `country-bundle-preflight.py`. The previous 154 ordered migration
entries, ending `20261228143000_wiki_forum`, are pinned by canonical row digest
`2f7e959e71fb42ffe87b7688b454c15d085feb0e37c8c6f1940c44fb4850b88e`.
That hash was independently read from the earlier foundation source snapshot and
the earlier eight-file candidate and final nine-file source. Historical lock bytes are also pinned.
Both predecessors must be exactly this set; even identically edited files in
both trees fail the prefix pin. No addition, modification, removal, mode switch,
extra file, nested entry, link or unpinned SQL qualifies.

**4Q ledger final handoff resolved for source-byte matching**:
`20261231101000_regional_staff_activation_ledger_hold` (5723 bytes,
SHA256 `446ac9b2778e7b4c5a834ae9db76009dc0bfe8fbcc3419114ac5b63e4757173c`,
Git blob `e4f728f19290781f1b9599c734115bffef69a5f6`) was supplied by its
author after 5/5 native PostgreSQL 18.7 tests (including TRUNCATE refusal and
receipt retained; author's synthetic evidence), then independently read and
pinned here.
Any later change requires a fresh exact profile revision. Default CLI accepts
only this complete nine-file suffix. The earlier eight-file source review is
available solely with explicit `--eight-source-only`; never strip the ninth
out of a full candidate to get a green admission report. The season year
contract/drop migration is not part of this release under any circumstance.

Offline run against exported migration folders (not Git or production proof):
```sh
python3 -B deploy/home-pc/country-bundle-preflight.py \
    /path/to/old/backend/prisma/migrations /path/to/new/backend/prisma/migrations
USD_COUNTRY_CANDIDATE_MIGRATIONS=/path/to/full-nine-file-candidate/backend/prisma/migrations \
    python3 -B deploy/home-pc/test-country-bundle-preflight.py -v
```
Exit zero means exact nine SQL files (or explicit obsolete eight-source-only
variant) match this **source-review-only** profile, not that the database,
deployment, full source tree, or any activation was approved. The JSON always reports `admit_release:false`, `live_apply:false`,
`feature_activation:false` and no production/restore evidence. Source exports
only check on-disk mode/bytes; for operator evidence use immutable Git objects.

## Dedicated root operator-review path (not implemented as a live controller)

1. Independent release reviewer starts from **actual installed old SHA**, the
   root-owned schema pin, exact current main commit/tree and both signed immutable
   OCI digests, under the existing exclusive deploy lock. If the installed old
   source is not the 154-migration pinned predecessor, stop and construct a new
   reviewed profile, do not subtract migrations ad hoc. Check signed OCI image
   proof, exact main CI, actual Docker image IDs and production database identity.
2. Use the existing independently reviewed `reviewed-complex-plan.py` GitObjects
   reader (root-installed isolated trust path, no candidate scripts), and pass
   exact old/new commit+tree to `git_snapshot()` and `classify()`. Its Git
   mode and blob checks reject arbitrary local export evidence. Independently
   inspect *the entire* new source, Prisma schema, image build/runtime commands,
   and call `verify_prisma_companions()` on full snapshots: config, production
   seed and lock are pinned. The known test-only fixture delta is separately
   pinned (replaces global-year lookup with RU helper); existing generic planner
   intentionally refuses it and must not be weakened. Prove no production image
   entrypoint executes test seed or any seed, and independently review exact
   test seed import. Bind old/new schema blob SHA256, exact source manifests,
   OCI digests, reviewed profile and operator-approved plan to new evidence.
3. Before downtime independently rehearse on an approved isolated disposable
   PostgreSQL 18 instance from a verified real backup; use the existing
   `rehearse-schema-on-backup.sh` archive integrity gate with the signed candidate
   API digest (not mutable tag). That script checks disposable capacity,
   isolation, row fingerprints over old columns and preserved Prisma history;
   it does **not** by itself prove exact new history or rollback behavior.
   With root-owned read-only metadata capture inside the same disposable restore,
   use existing `rehearse-schema-data-check.history()` on before/after raw rows
   (validates the frozen historical rolled-back exception) and then
   `verify_normalized_history()` for exact predecessor and complete new checksums,
   original row digests unchanged; these checks require the exact SQL suffix,
   not simply a successful Prisma deploy/status. Record proof digests, not user
   data. Ensure the full nine-file profile, not the earlier eight-file source-only
   variant, underlies rehearsal of the complete candidate. The existing
   rehearsal currently deletes its disposable DB as it exits; integrating this
   extra check needs independent review of a **new disposable-only** hook or
   harness, not a live SQL path.
4. Assert DB catalog and new table contents after migration: only the five new
   registry rows, all other new relations empty, old NULL provenance intact,
   every old user LEGACY_RU, no new enabled country/series, old and new season
   indexes both present, duplicate-year insertion rejected, immutable ledger
   constraints present, no change to legacy rows, audit history, S3/RustFS.
   Check exact history before/after, including the previously recognized
   historical rolled-back attempt; never repair or hide that record.
5. On a disposable clone, demonstrate old API -> new API -> old API, keeping
   both image IDs and exact environment pinned. Exercise **writers**, not merely
   public GETs: legacy registration/inspection/result changes, ranking/title
   reads, old admin Stage/Registration/User deletion and historical import reset
   and stage resolution on synthetic fixtures. A real risk is
   `admin-deletion.service.ts` (registration.deleteMany, stage.delete,
   user.delete), `historical-import-reset.service.ts` (registration.deleteMany),
   `historical-stage-resolution.ts` (stage.delete): new references can cause
   old code to fail, or cascade away drafts. Rollback proof is conditional on
   **zero** new dependent evidence/drafts/grants, feature gates off and no new
   regional/fee writes. No deletion of actual participant/stage rows for tests.
   When testing enabled features separately, negative tests require RESTRICT /
   immutable evidence failure or explicitly reviewed erasure semantics. Do not
   silently remove FK/trigger protection to make old binaries pass.
6. Only after independent controller+recovery review, signed reproducible
   source/OCI proof and separate **explicit exact release approval**, use a
   reviewed root operator maintenance window: stop all DB/object writers, hold
   mutually exclusive deployment lock, establish no active writers, fresh
   independent HDD PG18/RustFS snapshots plus integrity/readback, and repeat
   exact real archive restore and dormant rollback rehearsal on that fresh
   backup. Revalidate exact main, image identity, DB system identifier,
   migration/row fingerprints, independent approval and deadline before live
   SQL. Existing `reviewed-complex-window.py` explicitly allows only disposable
   fixture mode; **NO_PRODUCTION_ADAPTER** is a genuine blocker. This document
   does not introduce or authorize a production adapter, install or hand-edit
   gate, pin, SQL history, recovery journal, or deploy state.
7. A separately implemented and reviewed fixed root controller must persist
   an intent before any live SQL, track one-time authorization, refuse uncertain
   replay and enter deterministic RECOVERY_REQUIRED on partial mutation. On
   successful exact verification resume compatible old API, then promote
   independently reviewed schema pin and exact app release; prove both revisions,
   health and scoped acceptance. On post-mutation error, preserve recovery intent
   and data; no auto-DROP schema or restoring over newer writes. App rollback
   preserves added schema; once regional/financial evidence exists no claim of
   old-writer compatibility is valid without new evidence.
8. Country activation, season index contract, partner/judge effective grants,
   international host/qualification, fee tariffs/collection and offline venue
   capability remain independent subsequent reviewed releases with separate
   authority and proof. This profile never grants them.

## Present limitations

Only exact offline source/Git fixture validation has been run here. The test
suite constructs a tiny temporary Git object store from the actual checked-in
migration bytes to exercise Git mode/blob verification with the existing reader;
it is not proof of actual production commit reachability. No real backup,
production history, production images, schema pin, approvals, host installation,
SQL execution or live cutover was inspected or modified. The real old main,
independent full ninth-migration review, complete exact candidate image, safe disposable extra
evidence integration, and reviewed live controller are outstanding.
