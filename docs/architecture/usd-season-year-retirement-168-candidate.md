# Season global-year key retirement — separate 168 candidate, HOLD

This is a distinct follow-on only after the actual exact 167 release is
deployed, compatible, independently reviewed and healthy. Do not combine 168
with the first 167 rollout. No country, season, partner, judge, fee, admission,
publication or other gate is enabled by this schema-only candidate.

Migration 20261231106000_season_year_key_retirement:
5757 bytes, SHA256 dea9d28cd84d897e9379e45e5ff04068f8c566fb6c347605da717395d53d0946,
Git blob 7831b21ad1100875dd8fdf265699cb0dc69729d6.
Based on previously reviewed exact SQL rehearsal fixture. The only schema
change is DROP INDEX public."Season_year_key" RESTRICT, inside a single
atomic DO statement. No row edits/deletes/backfills, no CASCADE, no table
drop, no replacement of the normalized expression key. Compared to the
reviewed fixture, only the maintenance comment and explicit public-schema
requirement changed. The SQL refuses unbounded statement timeout and requires
the already-armed 1–30000 ms limit before execution; acquires bounded ACCESS
EXCLUSIVE Season lock, checks exact old, normalized, primary and legacy ID
unique indexes, no unexpected unique shape or non-ID foreign key, no duplicate
effective key or year, then drops only the intended old index. The ordinary
additive migration gate must refuse; do not whitelist DROP or relax parser.

Prisma schema exact before SHA256
1d9765172ad428d1366bdc57e9902310864305f6cd8c5aca3226f77d5f3e3c64,
after SHA256
4b194dde125ee95b599ac6fe63540f9ce5b3201c440b63956c3bc6e60c28f01c.
Only Season.year @unique removed. Normalized SQL expression
COALESCE(seriesCode,'RU'),year remains SQL-owned, not a nullable Prisma
compound unique or redundant index. Client generation must occur in the
independent candidate; a single year is no longer a SeasonWhereUniqueInput.
New 168 source verifier accepts **only exact 167→168** and verifies exact
Prisma schema byte pair independently. All prior source verifiers refuse
actual full168. No source match proves deployed runtime or release admission.

## Updated exact167 source inventory

Static TS/JS AST review script backend/scripts/season-year-retirement-call-audit.mjs
found 17 actual unique Season operations (findUnique/update) across runtime
and current test-seed, every one has literal id scope, no year-only unique
selector/upsert. Inventory includes:

- common/sport-authority-db, sport classifications, registrations, records,
  historical-stage-resolution, statistics, seasons/stages: exact ID, the
  legacy public/mutation readers also apply Russian scope.
- regional international host preflight, draft readiness/stage edit: exact
  seasonId linked to canonical scope; no global year selector.
- test-seed update by existingSeason.id after scoped helper.

16 year-reading calls reviewed. Some only select/order year by existing IDs
(audit-context, season-reports, scoped-stage catalog); remaining legacy
readers use russianSeasonWhere or explicit exact series. Specifically
common/season-year-scope findMany({year,...russianSeasonWhere()}) take2;
scoped-season-draft/regional-draft-readiness exact seriesCode+year;
scoped-public-read-preview visible scoped where plus cursor year/id;
scoped-season-catalog-read where bound to explicit series; result board,
historical, titles, seasons and stages legacy year lists are RU-scoped.
season-year-preflight exact first query combines year+scope, second intentionally
detects other-series global-year occupancy as diagnostic, never returns it
as matching identity. New 167 partner review exact active national season
uses ID + country + series + civil year. Existing raw SQL historical joins,
LAN v1 import/export and synthetic scripts were reviewed in previous detailed
4D inventory; search of current runtime/scripts/deploy did not find a
new year-only SQL ON CONFLICT on Season. Static analysis cannot establish
the deployed executable/worker/older kit source, arbitrary dynamic alias
or external tool compatibility. Full generated-client strict compile and
runtime proof complement, not replace, operational artifact review.

## Native/release acceptance and rollback boundary

Dedicated private loopback PostgreSQL18 test only:
- Apply exact167, create a synthetic legacy NULL/RU graph; verify catalog and
  unchanged original rows; actual candidate SQL must refuse unarmed timeout
  and non-public search path, and transaction rollback restores original
  exact key set and graph. Run new generated client against both schemas.
- Apply exact168 separately with reviewed prearmed session timeout, verify
  actual Prisma history/checksum and stricter existing postcontract helper.
  Same-year synthetic NULL/RU, KZ, INT, generic BY/USD_BY graphs separate;
  same technical number within each exact season; both explicit RU vs NULL
  duplicate orders fail; exact concurrent RU ensure one row. No flags changed.
- Test inverse while no duplicates only inside rolled-back disposable tx;
  after legitimate duplicate years, inverse must fail without modifying
  records. Old year-only conflict target must fail under contract (prior
  native generated old UPSERT proof identified fd55dcd artifacts); never
  drop/delete/reassign season data to force prior global uniqueness.

Live HOLD: actual deployed 167 API, workers, CLI scripts, old offline/LAN kit
and rollback artifacts must be identified, compatible source/client proven,
old year-only writers retired before contract. Verify actual production
backup/restore, full exact native reviewed controller and separate release
approval under bounded timeout. Freeze foreign draft and proposal approval
writes throughout initial contract and rollback window. Recreate global
index only if all writers disabled, no duplicate global year, independent
reviewed inverse window; after any same-year cross-series creation, code
rollback must be forward-compatible, no inverse index recreation. No backup
restore as implied permission to discard later writes.

Existing pre-contract native fixtures intentionally assert old-key presence
and transactional removal; do not silently make them run against 168 or weaken
their assertions. Separate CI/rehearsal must explicitly stage predecessor
167 and then candidate168, not ordinary automatic deployment of complex SQL.
The existing 167 release and every feature gate remain separate, unchanged.

## Actual isolated native result

Fresh PG18.7 private workspace cluster applied exact167 through Prisma. New
client generated independently from candidate schema. Before phase PASS:
legacy NULL/RU and linked Stage fixture; exact old+normalized catalog;
unarmed timeout refusal; native transactional contract removal and rollback
restored indexes and existing graph; normalized duplicate rejection;
canonical public shadow-schema refusal. Then actual Prisma migrate deploy
applied exactly migration 168 separately, with explicit per-session
statement_timeout=30000 options (both URL options and PGOPTIONS in private
lab); exact history checksum and strict existing catalog proof PASS.
After phase PASS: four same-year graphs (legacy NULL/RU, KZ, INT, USD_BY)
with exact season/technical-number isolation; duplicate normalized keys both
RU orders rejected; concurrent RU ensure resolved one row; no existing data
changed by migration; inverse allowed before duplicates and refused with
legitimate duplicates, all records preserved; old ON CONFLICT(year) writer
fails SQLSTATE42P10. Every native database was stopped and data removed.
This is synthetic, not authentic production deployed-artifact or recovery
evidence. Source-only exact migration+schema verifier passes; ordinary
additive parser expected refusal. No gate changed.

Generated Prisma 7.10.1 client validated: SeasonWhereUniqueInput uses
Prisma.AtLeast with "id" | "legacyId" only (year remains a nonunique filter).
Exact release backend strict TypeScript build configuration passed. Four
focused existing season-year, season preflight, season draft and stage draft
unit suites passed 163/163 against the regenerated client. Broader tsconfig
including old spec mocks and unrelated scripts has diagnostics; no new
candidate native, seed or SeasonWhereUniqueInput diagnostic was found there;
do not claim a green all-tooling compile. Exact predecessor source suites
45/45 and new retirement source suite5/5 passed on respective exact fixtures.
