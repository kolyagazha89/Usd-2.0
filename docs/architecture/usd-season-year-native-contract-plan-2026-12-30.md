# Native PostgreSQL 18 validation plan: Season_year_key contract only

No migration, production query, index drop or schema edit was executed by this task. Run candidate tests only against an empty, disposable PostgreSQL 18 database named usd_country_scope_test on 127.0.0.1/localhost, with the production-equivalent migration history. Existing opt-in tests backend/test/sport-scope-season-year.e2e-spec.ts and backend/test/sport-scope-projections.e2e-spec.ts are the starting fixtures.

## Pre-contract evidence (read-only)
Run inside a READ ONLY transaction in the target schema:

    SELECT current_setting('server_version_num'), current_schema();
    SELECT c.relname AS indexname, i.indisunique, i.indisvalid, i.indisready,
           i.indnkeyatts, i.indpred IS NULL AS full_index,
           pg_get_indexdef(c.oid) AS definition,
           pg_get_expr(i.indexprs, i.indrelid) AS expressions
      FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
      WHERE i.indrelid='"Season"'::regclass
      ORDER BY c.relname;

Expected exact old index Season_year_key unique(year), both valid and ready, no predicate. Expected new expression index Season_effectiveSeries_year_key unique(COALESCE(seriesCode,'RU'),year), valid and ready, no predicate, two key entries. Compare expression formatting against PG18 parser, not literal capitalization or cast spelling. Unexpected index definition is a blocker, not implicit success.

    SELECT COALESCE("seriesCode",'RU') AS effective_series, year, count(*)
      FROM "Season" GROUP BY 1,2 HAVING count(*)>1;
    SELECT year,count(*) FROM "Season" GROUP BY year HAVING count(*)>1;
    SELECT conname,contype,conrelid::regclass,confrelid::regclass,
           pg_get_constraintdef(oid)
      FROM pg_constraint WHERE confrelid='"Season"'::regclass;
    SELECT count(*) FROM "Season";

Both duplicate checks must be empty before contract. All incoming FKs must reference exact Season.id, not year/index. Capture exact existing Season identifiers, series/year, status and stage/result/fee FK linkage counts. No NULL to RU backfill is required or permitted in this contract. Verify migration checksum history, production-equivalent Prisma generated clients and all deploy/worker/older kit dependencies.

## Candidate migration rehearsal (disposable native PG18 only)
Prepare isolated candidate Prisma schema by removing only @unique from Season.year; preserve SQL-managed normalized index. Generate client, typecheck full backend, frontend and scripts. Generate/review migration diff: it must contain only the intended DROP INDEX "Season_year_key" direction (no CASCADE, no table/column drops, data updates, deletes, index recreation, schema drift). User-approved reviewed-complex migration protocol required for live later; auto-deploy must not simply whitelist DROP.

In a disposable transaction:

    BEGIN;
    SET LOCAL lock_timeout='3s';
    SET LOCAL statement_timeout='30s';
    DROP INDEX "Season_year_key";
    -- inspect pg_index again: old absent, normalized index unchanged.
    -- assert Season row count/identifiers and all other indexes unchanged.

Use synthetic fixture registry for RU, KZ, INT plus country BY with actual series code USD_BY; all new foreign series/countries disabled. Create four distinct Stage/Season graphs same year with explicit actual series code. One RU graph may use legacy seriesCode NULL to exercise compatibility. Distinct seasonIds and stageIds, same technical stageNumber/class; no production data. Assert four rows by year, one by each normalized key. Attempt duplicate explicit RU vs existing legacy NULL, duplicate NULL vs explicit RU, duplicate KZ, duplicate USD_BY, duplicate INT, each isolated with SAVEPOINT + ROLLBACK TO SAVEPOINT so expected unique violation does not abort entire test. Exact RU year helper returns only RU/NULL, all existing RU projections and admin mutation endpoints reject foreign seasonId/stageId. Exact generic read-only preflight never enables foreign writes simply because global index is absent. Apply existing sport-scope year and projection fixtures plus expanded same-year fee/registration/records/titles/profiles/push/sanctions/authority/retention tests; explicit future seasonId mismatch rejects without writes. Check online/legacy venue v1 foreign export denied.

Rehearse transactional rollback and confirm old index and exact pre-test row graph are restored:

    ROLLBACK;
    -- repeat index/duplicate/row count evidence and compare.

The existing native tests already perform a disposable transactional index drop/rollback and same-year RU NULL/KZ/INT checks; extend BY/USD_BY and all scope modules, run against actual PG18 before claiming contract readiness. No native PG18 execution was available in this task.

## Production rollout boundary, separate approval
1. Deploy compatible app code while BOTH indexes remain, foreign draft writes and all foreign public scope activation OFF. Confirm production reads and writes work, all writers/clients migrated, fresh backup and recovery rehearsal verified.
2. Execute reviewed contract migration (only old index drop) and deploy regenerated-client compatible app, with foreign draft writes still OFF. Verify exact post-state; monitor normal RU registration, results, notices and historical readers. No same-year foreign insert during rollback window.
3. Before any rollback recreating old global unique index, first disable all candidate writers, prove no duplicate year groups (SQL above), use reviewed maintenance window/transactional index recreation with exact old definition. If any duplicate year exists, **do not recreate old key, delete or move any season to force uniqueness**. The rollback boundary becomes forward-fix compatible app/database; historical and future season IDs must stay intact. Backup restore discards newer legitimate writes and is not an implicit rollback authorization.
4. Only after explicit post-contract approval enable dedicated disabled-series DRAFT creation keyed by actual seriesCode + year. Foreign public activation/season publication, stage admission, money and LAN are entirely separate capability gates.


## Native rehearsal results (2026-12-30, phase 4h)

- A fresh isolated PostgreSQL 18.7 test cluster applied all 161 exact pre-contract migrations through Prisma. The candidate migration removed only the legacy global year index, retaining the normalized scope/year unique expression. Real native fixture and concurrent tests passed; the cluster was stopped and removed.
- At a conflicting ACCESS SHARE lock, the operation failed with 55P03 after approximately 3 seconds; a 250 ms outer statement timeout failed with 57014. In both cases the original indexes remained unchanged. A competing foreign INSERT blocked behind the contract relation lock and failed old global uniqueness after rollback.
- Generated pre-contract Prisma client, the current scoped RU find/create/ensure helpers, and exact old selector behavior were tested. **The old year-only Prisma UPSERT genuinely fails after dropping the global index** (P2039 wrapping PostgreSQL 42P10, no conflict arbiter). Old production `fd55dcd` contains year-only selectors in seasons/stages and a year-only upsert in `backend/prisma/test-seed.ts`. Do not roll back to those artifacts on the contracted schema.
- With ACTUAL concurrent same-year insertion waiting, restoring the old unique index in a separate ACCESS EXCLUSIVE transaction prevented the race and restored the old UPSERT. Once any foreign row shares a year, the inverse attempt failed without deleting or reassigning data. The isolated test was rolled back to the original graph and no live migration was run.
- The contract remains a separate reviewed migration candidate, not included in this branch's Prisma migration directory. Full compatibility proof for the deployed predecessor API/worker/LAN artifacts and a production-safe release/rollback window with zero foreign writers are still mandatory. The initial compatible code release and index contract must be separate; foreign creation only after that rollback boundary is intentionally closed.
