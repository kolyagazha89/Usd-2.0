# Disposable CI ordered migration boundary (184–187)

The #946 pull-request runs (exact a77288b5c09f351b1a92eba7acd02c678d2423a2) failed **before application tests** in five workflows: studio owner visibility (job 164583056300), wiki authority (164583056132), isolated staging API (164583055836), daily backup synthetic restore (164583055604), and actual Venue database matrix (164583055729, 164583056251). The observed failure was Prisma P3018 applying `20261231106000_season_year_key_retirement`: the migration requires a startup statement_timeout of 1–30 seconds. SQL is not changed. Home PC safety's separate historical fixture is not handled here.

`scripts/ci-disposable-candidate-migrate.mjs` stages exact reviewed source 167 → 168 → each subsequent migration to target inventory 184, 185, 186 or 187. A new phase uses a private staged source directory and a separate Prisma process. The sole exceptional phase 168 receives `PGOPTIONS=-c statement_timeout=30000` and the corresponding encoded database startup option; it contains exactly one pending migration. Earlier and later processes have no inherited PG/Prisma/Dotenv override or timeout option. Every phase verifies exact finished, nonrolledback checksums, untouched prior records, and the expected legacy/effective season indexes. Observer requires ordinary timeout=0 before/after each phase. Config/lock, ordered cumulative migration hashes and the retirement SQL itself are pinned. The candidate schema is copied as source bytes; SQL pins, not arbitrary future migration files, determine execution. Existing deployment, migration SQL, Prisma config, production recovery and application runtime are not modified.

The runner requires explicit CI and GitHub Actions opt-in, exact allowed synthetic fixture user/name/password/host combinations, no live venue mode, empty PG18 DB, exact expected server address/port and role, UTC/Etc/UTC, exclusive observed DB access, advisory lock, no CLI overrides. Staging and backup runners already create their own internal Docker networks, checked explicitly before migration. Venue matrix uses two dedicated CI-only credential prefixes, a fresh temporary internal network and unique per-run alias for each exact existing fixture PostgreSQL container; no use of shipped LAN runtime or ordinary `db` host by migration runner. The network is disconnected and removed on success/failure. Ordinary Venue Compose and its actual role/schema/fixture tests are unchanged. The later backup-restore routine sees an already fully migrated synthetic dump and is not modified. Both studio databases, wiki DB, both Venue matrix databases, staging API and backup synthetic initializations use the helper; the related venue-lan-safety fresh loopback full-return DB also uses it.

Native synthetic verification (built-in isolated loopback PG18, not actual GitHub runner): fresh exact 184 and fresh exact 187 inventories both succeeded through every phase; full history checks returned 184/187 finished and nonrolledback, default session timeout 0, nonempty rerun refused. Exact final inventory digests:

- 184: `041e4ae8feec9c3447bc8fe1b3bb1d808ecfdc21ea3e1b7e2dd010e448b5e129`
- 185: `5393962d28f904a381975c160f51e82c99a87a79511b7a4b18e6c7cc5de90f1e`
- 186: `210c706dc38fcf4cc593e8b800b1c22f32d9f88b8211d691cad58a91154a46de`
- 187: `737f272cc400af3e44ba655bdfab3bc7d6b7e55f7d93ef5b2281efe7f66a1303`

```sh
# from backend; only dedicated empty loopback PG18 fixture, not an actual service
node --test scripts/ci-disposable-candidate-migrate.test.mjs
CI=true GITHUB_ACTIONS=true USD_CI_DISPOSABLE_MIGRATION=1 \
  DATABASE_URL=postgresql://postgres:venue-ci-only-password@127.0.0.1:55510/usd_return_ci \
  node scripts/ci-disposable-candidate-migrate.mjs
# from repository root
python -B deploy/venue-lan/test_ci_migrate_fresh_venue_db.py -v
```

Four Node guard suites, three fake-Docker wrapper tests, shell syntax and YAML parse passed. Actual Docker binary/daemon is absent in this local environment; merged-head GitHub Actions rerun is still required to prove full Docker workflows, API/browser/fixture assertions and backup/restore. Plain unrelated historical upgrade/deployment jobs are deliberately not silently switched to a fresh-only helper. No approval or claim of production release.
