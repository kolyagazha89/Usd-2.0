# USD country exact 167 — same-schema UTC runtime repin (HOLD)

This isolated source candidate reuses the already researched 4M UTC runtime change (`d5b792bd0899a593bc2553d4c2a23df00d2b61f0`) on the exact country candidate (`f9187bd1c71f392ea99d7b95298eead5e5261091`). The original 22-file delta is byte-for-byte identical; all original preimages match exact 167, including historical 161 native fixtures. Eight separate exact-167 fixture files supplement, not replace, those historical fixtures. No migration or schema edit, no role/fee activation, no generic release-gate relaxation. The only Prisma-tree byte changes are the two explicit seed files; this is **not** a migration release.

## Why this matters

The Prisma Pg adapter's Date encoding and parsing can hide a non-UTC physical database session: a UTC instant sent as offsetless clock text on a CET session is physically stored one hour earlier; reading back through the same adapter can give the requested value, so a round-trip alone is not proof. Independent raw PostgreSQL reads are needed. A shifted historical receipt must remain HOLD; changing the runtime alone is not retroactive correction. PrismaPg/node-postgres exact versions remain pinned at 7.10.1/8.23.1/3.14.0; the reviewed connection hook initializes each new physical session to UTC and checks the result before checkout. It is not proof of compatibility with an arbitrary pooling proxy, persistent TimeZone reset, different package versions, or an installed old kit.

## Offline source review

`country-167-utc-runtime-preflight.py` verifies 167 exact ordered migration files, migration lock, schema and config hashes; in Git mode it checks actual immutable snapshots, direct candidate parent, both old/new exact seed hashes and the entire exact 33-file delta (22 reused, 8 isolated current fixtures, 3 trusted review package). The trusted review package must be constructed independently, not blindly executed from an unknown candidate. The sparse local overlay check is diagnostic only and never establishes immutable Git evidence. Every output is source HOLD: migration_delta=0, admit_release=false, live_apply=false, feature_activation=false, historical_timestamp_integrity_verified=false, production_runtime_verified=false.

Run source-only checks from the isolated overlay with explicit exact unchanged predecessor/source paths:

```sh
python -B deploy/home-pc/country-167-utc-runtime-preflight.py overlay /approved/exact-167 .
USD_UTC167_SOURCE_ROOT=/approved/exact-167 USD_UTC167_BASE_ROOT=/approved/exact-167 python -B deploy/home-pc/test-country-167-utc-runtime-preflight.py
```

Git mode requires actual local Git objects and exact trees; a synthetic unit fixture validates the evidence-checker structure but never establishes actual production or remote commit identity.

```sh
python -B deploy/home-pc/country-167-utc-runtime-preflight.py git --git-dir /approved/local-repository/.git --old-tree EXACT_167_TREE --new-commit EXACT_CANDIDATE_COMMIT --new-tree EXACT_CANDIDATE_TREE
```

The prior 161 evidence remains historical only. Current native runs require a disposable freshly migrated DB with all exact 167 migration names and checksums, verified independently before any fixture operations. The exact-167 scripts refuse another migration count or topology; they use their own loopback cluster and synthetic users. No production connection string is accepted and only a private generated client may be used. From the complete isolated candidate tree, after verified dependencies and generation, run serially:

```sh
USD_NATIVE_PG18_BIN=/approved/pg18/bin USD_NATIVE_TEST_ZONE=UTC bash backend/test/fixtures/run-prisma-utc-pool-167-native.sh
USD_NATIVE_PG18_BIN=/approved/pg18/bin USD_NATIVE_TEST_ZONE=Europe/Paris bash backend/test/fixtures/run-prisma-utc-pool-167-native.sh
USD_NATIVE_PG18_BIN=/approved/pg18/bin USD_NATIVE_TEST_ZONE=UTC bash backend/test/fixtures/run-prisma-utc-standalone-167-native.sh
USD_NATIVE_PG18_BIN=/approved/pg18/bin USD_NATIVE_TEST_ZONE=Europe/Paris bash backend/test/fixtures/run-prisma-utc-standalone-167-native.sh
USD_NATIVE_PG18_BIN=/approved/pg18/bin USD_NATIVE_TEST_ZONE=UTC bash backend/test/fixtures/run-regional-hold-utc167-native.sh
USD_NATIVE_PG18_BIN=/approved/pg18/bin USD_NATIVE_TEST_ZONE=Europe/Paris bash backend/test/fixtures/run-regional-hold-utc167-native.sh
```

These tests include raw physical timestamp storage, historical bad Prisma adapter, restricted/pool reconnect, exact current regional hold receipts and immutable digest chronology. The exact-current native results must be recorded separately and are **not implied by source validation or older 161 runs**. No actual old/new image, live production data, Docker LAN installation or real source backup/restore is tested by this lab.

## Exact-167 isolated native evidence

All final current-source runs were executed on fresh disposable PostgreSQL 18.7 and passed. UTC and Europe/Paris pool: 7 named runtime checkpoints per zone (14 total), including physical old-implementation red demonstration, new concurrent pool storage/read, reconnect, explicit timezone reports, preservation of options, real SCRAM/TLS, denied-init fail-closed. Actual persistent session-level TimeZone mutation remains a documented limitation; UNIX socket parameters were parsed only, socket transport not exercised. UTC and Europe/Paris standalone/LAN: 9 named actual runtime checkpoints per zone (18 total), including signed import/replay, restricted UTC sessions, staff provisioning, journal with mixed offsets, encrypted return and central dry/apply/replay, real finalizer/admin/seed commands and deny-init. Actual regional HOLD HTTP on UTC, Europe/Paris and CET: 5/5 each (15 total), including raw PostgreSQL physical receipt timestamp in the request-response interval and independently recomputed receipt/audit digests, exact retry, races and rollback. Every test starts from exact 167 migration names/checksums, no seeded real data.

Initial attempts identified only new fixture issues: conditional top-level await was not importable through the TypeScript CJS loader, and `deepStrictEqual` rejected cross-VM array prototypes in Jest despite identical scalar data. The helper now uses explicit scalar membership/history comparisons and a Promise-based CLI path; migration/order/count/hash validation remains exact. Both current-only test lint warnings were removed (unused import and numeric comparator); all impacted fixture tests reran on the final source and passed. The original 22-file 4M runtime delta and historical 161 fixture bytes remain unchanged. Full runtime TypeScript, targeted fixture TypeScript and targeted type-aware lint (0 warnings/errors) passed. Local preflight tests 8/8 passed. No new full backend test run or GitHub CI is claimed for this same-schema source candidate, and the standalone PostgreSQL library's future `pg@9` overlapping-query deprecation warning remains unrelated to the UTC correction.

This is actual current synthetic-runtime proof, not an installed OCI image, production pool, restored production history, real LAN kit or operator release proof. All admission/activation/production flags remain false.

## Required release order; not authorization

1. Existing country 167 source is independently verified and its production state is proven only by the separately approved host release/rehearsal. It is not merged or activated by this work.
2. Review exact same-schema UTC runtime package independently, including old and new seed hashes, artifact identity, actual restored DB/session roles, direct physical sessions, two-zone raw timestamps, old→new→old rollback behavior and actual matched LAN kit. Existing ordinary and country migration preflights must refuse changed seed pins. A dedicated reviewed **same-schema** release path with separately authorized source/image/pin update is required; no seed run or SQL implied.
3. If this runtime release actually occurs, repin the future exact168 season-index retirement predecessor and companion/tree proof to that verified runtime revision, not this source-only 167 parent. Do not waive old-writer retirement, history, legal or production holds. Later measurement169 remains separate and follows retirement168 only under separate evidence and release permits. Existing 167, alternative168 and ordered169 source branches remain unchanged here.
4. Verify actual installed PostgreSQL app role cannot bypass guards; actual connection topology is direct, not transaction-mode proxy; prove physical UTC on newly acquired/replacement sessions with the exact deployed runtime, and independently compare raw instants/receipts. Investigate previously shifted rows using preserved raw and receipt evidence before any correction; never silently repair or rewrite them.

This package changes no production data, policy, environment or repository main. Source-only review and synthetic native results are necessary but insufficient for release.
