# RU/KZ/INT: source inventory and migration acceptance backlog

Baseline: main `6568e4a9cb39130f9805aa4285f5090f207b5660`, inspected 30.12.2026.
See [architecture decision](usd-international-series-2026-12-30.md).
These are implementation gates, not completed functionality.

## Season/stage identity and legacy imports

- `backend/prisma/schema.prisma`: `Season.year @unique` and stage identity by
  `(seasonId,stageNumber)`. Retain the former until all year selectors below
  are converted and the old API/worker version is retired. Stage UUID and
  registration-number uniqueness remain unchanged.
- `backend/src/seasons/{seasons.controller,seasons.service}.ts` and
  `stages/dto/{season,stage}.dto.ts`: central scope resolution, exact UUID,
  year-only within legacy RU, read/write approval gate.
- `backend/src/stages/{stages.controller,stages.service}.ts`: global public list,
  calendar LATEST/year/ALL, count, cursor and resolveSeason. Scope before
  paging; explicit unavailable scope never falls back to RU.
- `backend/src/imports/{global-historical-import.service,global-historical-plan,imports.service,historical-import-reset.service}.ts`,
  `auth/historical-email-reconciliation.service.ts`,
  `results/historical-results.service.ts`: legacy workbook year/stage-number keys
  and replays explicitly RU; future imports pinned by series + immutable season/
  stage identifiers, reject ambiguity before writes. Do not copy a national
  history or infer a series from a city/vehicle registration plate.

## Results, records and titles — mandatory gates before new series

- `backend/src/results/results.service.ts` publicSeasonBoard currently looks
  up a global year. Change to composite selection/UUID and scoped aggregation.
  `results-ranking.service.ts` already operates by stage and class; preserve
  algorithm and lock. Result rows are not duplicated for international awards.
- `backend/src/records/records.service.ts`: current record recalculation,
  historical/manual selection, reset `isCurrent` / `Result.isBest`,
  findAll/findCurrent/findByClass, correction and candidate lookup. All must
  be scoped per (series,class), derived from registration→stage→season, never
  from user-supplied country. BassRace exclusion, privacy, eligibility, numeric
  comparisons and manual override history stay. Detached or ambiguous historic
  record assignments need explicit review. Retain one primary measurement.
  Any separate simultaneous award projection references the same Result UUID.
- Callers of record recalculation MUST capture affected series/class pairs
  before deleting/changing records: `results/result-deletion.service.ts`,
  `admin-deletion/admin-deletion.service.ts`,
  `disqualifications/competition-recalculation.service.ts`,
  `results/historical-results.service.ts`,
  `imports/historical-import-reset.service.ts`,
  `auth/unclaimed-test-purge.service.ts` (resolve locations against current tree).
  FORMAT disqualification keeps its existing global policy unless product
  explicitly changes it; recompute each affected scope. Preserve independent
  post-commit derived-data warnings and avoid duplicate measurements on retry.
- `backend/src/sport-achievements/{season-classifications.service,season-final-source,sport-achievements.service,sport-achievements.controller}.ts`:
  raw SQL union of automatic/manual awards, old cursor year|class|place,
  edition/preview year lookups, King and final source. Scope before group and
  pagination by series + season UUID; no current global crown interpretation.
  Use scope-bound cursor version + stable order; keep old RU cursor only.
- `history/history.service.ts`, `mail/email-notifications.service.ts`,
  `push/sport-push-events.ts`, `statistics/statistics.service.ts` and public
  passport/achievement readers must preserve actual series labels and record
  authority. Historical snapshots do not change with later affiliation.

## Reports, profile, public routing and metadata

- `backend/src/statistics/season-retention.ts` and
  `statistics/season-reports.service.ts`: year-only cohort and earliest history
  must partition by series and key season UUID. Returning RU athlete is not
  automatically a returning KZ athlete. Global athlete retention, if desired,
  is a different explicitly named metric.
- Teams global membership remains; `teams.service.ts` already scopes many
  standings by season ID, but explicit scope/path validation and labels needed.
  No addition of incomparable dB/m/s or artificial points.
- `frontend/src/PublicSite.tsx`, `public/PremiumShell.tsx`,
  `navigation/PublicNavigation`, `public/navigation-model.ts`,
  `public/use-public-query.ts`, `public/use-public-resource.ts`,
  `public/use-public-live.ts`, `public/public-protocol.ts`,
  `PublicScoreboard`, `PublicSeasonBoard`, `HallOfFame`, `SeasonTitles`,
  `season-title-gallery`: explicit sporting scope URL, legacy RU, modern
  links/cursors/cache keys/epochs and country-neutral shared routes. No
  stale delayed RU data after switching to KZ/INT, no implicit disabled scope.
- `AthletePassport`, `AthleteCareer`, `PublicAthleteComparison`,
  `athlete-model`, `sport-insights`, `StaffPortal`, `MemberSportProgress`,
  `MemberSportAchievements`, `MemberPassportPoster`: global participant
  identity with series labels and unique season UUID grouping. Current record
  comparison must use the correct series and compatible class/rules/unit.
- `metadata-model.ts`, `seo-model.ts`, `PremiumShell/PublicMetadata`,
  `frontend/scripts/generate-seo-pages.mjs`: scoped canonical/share URLs for
  sporting pages, shared participant canonical stable; unavailable contexts
  noindex and neutral metadata (no stale JSON-LD/OG from previous page).
- `SiteSettings` sports CMS live/registration/rules/prices and legal document
  snapshot need scoped settings and explicit shared fallback only where safe.
  `stage-calendar.ts`, `premium-model.ts`, `stage-calendar-file.ts`,
  `StageTemplatePage`, stage notification/critical notice paths currently use
  MSK defaults; preserve historic dates, future stage venue IANA timezone and
  UTC instant. Timezone is selected per venue, not fixed for Russia.

## Regional authority and offline

- `backend/src/auth/roles.guard.ts`: permanent ADMIN remains global. Custom
  permission matrices alone do not define territory. Add explicit organizer
  country and judge stage assignments. Access check at direct IDs, scoped
  list/paging, export and write boundaries, fail closed. No new role silently
  gets global user administration, role edits, correction, deletion or
  publication permissions.
- `backend/src/stages/{venue-stage.service,venue-staff-access,venue-return-review.service}.ts`,
  `deploy/venue-lan/{verify-stage-package,import-stage,export-venue-return}.mjs`,
  `backend/scripts/venue-sync/{venue-return-package,venue-central-authority,full-return-apply}.mjs`,
  `venue-season.ps1`: v1 strict schema and signed Stage UUID, legacy RU-only
  compatibility; v2 country/series/season/stage/host-timezone binding. Updated
  Windows kit/local schema required before KZ/INT package issuance, existing
  in-flight RU packages and returns still usable. No foreign stage replay
  and no data loss on switch. Global athlete directory subject to lawful
  minimization and assignments, not plate geography.

## Regional Market and personal data

- `MarketProduct/MarketSku` shared, current priceMinor/currency RUB on SKU
  and warehouse/inventory not region-aware. Add regional offer (SKU ×
  merchant/market), country/seller-owned warehouse and regional suppliers.
  Retain legacy RU price/IDs through dual reader, local KZT only after
  accepted setup. Merchant, jurisdiction, currency, fee/terms and price
  snapshot frozen at order/fee quote.
- `market-{catalog,commercial-catalog,receiving,transfer-document,count,writeoff,report,reservation,commercial-order,commercial-payment-snapshot,commercial-fulfillment,event-pickup,issue,offline-proof,settlement}.service.ts`
  or exact corresponding modules: identify local warehouse, region and
  merchant authorities before each read/write/scan; provider intents,
  callbacks, refunds and reconciliation use immutable merchant/currency/
  provider identity. KZ pause does not break RU historical refunds/orders.
  No implicit cross-country transfer, shipping or mixed basket. Revisit
  `MarketPreorderOffer.skuId` and pickup proof/claim scope.
- `delivery/commercial-delivery-draft.ts`, CDEK shipment and provider
  adapters currently RU assumptions; local carrier and seller readiness
  separately approved. No cross-border shipping by default, no reused RU
  merchant secrets or tax/fiscal assumptions. Finance CSV and totals always
  display currency; timezone day boundaries are explicit, no implicit FX.
- Sports participation fees are a distinct fee policy/snapshot, not Market
  physical stock. Existing global SiteSettings price is not proof of paid
  historical registration.
- Kazakhstan local storage/transfer specialist review required before
  collecting actual PII. Entity-specific jurisdictional storage, backups,
  media/logs and minimised opaque linkage; legal owner/merchant and consent
  boundaries documented before activation, without assuming all raw data in RU.

## Verification to prevent false readiness

1. Synthetic native PostgreSQL 18 with identical 2027 across RU/KZ/INT,
   class IDs repeated, different records and winners; same global participant
   and independent stage numbers. Editing/deleting/disqualifying RU leaves
   KZ/INT exact rows and flags unchanged. Invalid manual cross-series selection
   fails before changes. INT host country independently KZ.
2. Same-year finals/titles/cursors and returning-athlete cohorts; older RU
   history and restored data unchanged. Timezone start/ICS roundtrip and
   midnight/date edge; import ambiguity and orphan record review.
3. Exact direct link/scoped list/permissions/public and personal profiles,
   denied invalid scope, deep link/reload/back, empty/error, delayed previous
   response, cache/filter keys. Chromium/WebKit mobile and desktop; shared
   account/garage unaffected.
4. Existing v1 RU offline kit returns plus v2 signed KZ/INT packages, two
   independent stages in a local DB, wrong-scope/replay/expiry/conflict/return.
   Actual offline devices and protection of backup/restore.
5. Regional market same SKU across countries, wrong warehouse/merchant/
   currency prevented, last-unit competition per warehouse, retries/late
   payments/reconciliation, QR wrong region and no cross-border delivery.
6. Actual pre-release backup and database restore, exact current main CI
   and independent code review; no dormant branch or fixture declared live.

## Phase 2a — Russian-only season and stage API boundary

- Default omitted sporting scope remains RU, including the pre-foundation NULL season provenance. Explicit `scope=RU` is equivalent; `KZ` and `INT` return 404 `SPORT_SCOPE_UNAVAILABLE` even if the corresponding DB flags are changed. Invalid, aliased or repeated scope returns 400 `SPORT_SCOPE_INVALID`. Query and body scope cannot both be supplied.
- Seasons and stages core list/detail/write, stage template source, results-publication command, final programme confirmation and critical notice operations enforce RU scope at the database query. New RU seasons persist `seriesCode=RU`. Existing season and stage identities, statuses, stored historical timestamps and Moscow-time legacy fields are not rewritten; global season-year uniqueness remains.
- Calendar accepts optional exact `seasonId` and existing `season` selectors; explicit conflicting year returns 400, an inaccessible ID returns an empty page without substituting another season. A page cursor must belong to the same filtered RU calendar. Existing pagination, display ordinal and response layout stay compatible.
- Native PostgreSQL 18 + Nest HTTP fixture tests the real query parsing, validation, nested relation filters, cross-scope mutations, canonical new RU seasons, legacy positive writes and cursor pagination in a disposable database. Mock regression suite is supplemental, not a substitute.
- Not yet isolated: stage-class endpoints, all result/record/statistics readers and writers, scoped role authority, sanctions, offline packages/venue replay, qualification and international awards. Keep KZ/INT production capabilities disabled, do not allow foreign data entry, and do not relax global year uniqueness until every dependent path has passed the native fixtures.

## Phase 2b/c — stage classes, result readers and record provenance expansion

- Scope all stage-class list and write routes by the parent stage's season, without partitioning the shared direction/class catalogue.
- Scope result public/admin detail, stage, registration, registrationClass, season-board and local LIVE readers by both canonical registration and secondary registrationClass/starting-number links. The hosting country is never used to select the sporting series. Public routes are non-cacheable.
- Expand `Record.seriesCode` with nullable FK and supporting index. No historical UPDATE, no automatic assignment, no uniqueness changes, no change to the record writers in this phase. The exact SQL fixture verifies old record identity, value, timestamps, manual/current flags and global unique source result.
- Public record readers accept only demonstrated RU provenance: source result, registration, class and stage season must agree; redundant stored stage/season IDs must not contradict source. Records with no source or inconsistent series stay invisible publicly but remain stored for authorized review. Embedded result record projection applies the same checks and rejects cross-series class/starting-number relationships.
- Native PG18/Nest fixture uses synthetic cross-series data in a disposable database: shared class, legacy RU and explicit RU (host KZ), KZ (host RU), INT (host KZ); negative direct reads and stage-class writes, positive RU mutations, mismatched source class/number and record links. DB flags alone cannot activate KZ/INT.
- No activation or release readiness: result mutation/import, record manual assignment, pair-locked recalc, disqualification, titles/statistics/reporting, offline replay, country roles and eligibility remain separate phases. In particular, class-wide record writer uses legacy global semantics and must not run with real foreign results. Foreign data entry and KZ/INT remain disabled until all write/read surfaces are isolated.

## Phase 2d / record writer safety

- Results, historical verification and record assignment use explicit RU writer context and canonical registration, class, number and stage-season provenance. Pair mutex namespace `usd-record:RU` + class; automatic workers run ReadCommitted with lock before reads, recheck source inside lock. All flag updates use verified same-pair IDs, not class-wide global mutations. New/reused records preserve source result identity and persist RU; manual reassignment retains old history. Proven detached current RU is demoted, contradictory or unproven history is not silently rewritten.
- Result deletion preserves the record's proven series while detaching it. Destructive archive/reset/permanent deletion workflows validate actual source records/results before and after sorted pair locks, with ranking locks acquired before record locks. Historical stage reconciliation validates both stages belong to the same RU season and verifies moved records and numbers before mutation.
- Signed venue v1 envelope remains unchanged. Central stage and authorization queries enforce RU. Adapter takes stage session/advisory protection, then sorted rank-compatible record pairs, then Stage row lock; dry run still performs real transactional operations and rolls back. Delete/replacement preserves record provenance; finalizer rebuilds class set even when only DELETE receipts survive. Native concurrent venue-vs-record FK test is a required gate.
- Ordinary imports lock ranking then record pairs, update derived records/rank in the same transaction. Historical changed replacements return to pending verification; historical pending inserts do not silently become official records. Existing imported protocol placement remains preserved.
- Public sports achievements, manual/automatic season titles, history, team standings, statistics and season retention are scoped through the season and source-result relations; shared participant directory and global FORMAT sanctions remain intentionally global. Synthetic native PostgreSQL fixtures include higher KZ/INT values and cross-host stages. No foreign sporting data can be activated merely by a database flag.
- Remaining before multi-series activation: migrate every registration/inspection/self-service and regional staff path, scoped RBAC and stage grants, signed versioned offline contracts, explicit backfill review of historical record/season provenance, compound year/current-record constraints after proof, qualification, country/time-zone scheduling, and regional Market/legal authority. Explicit KZ/INT activation remains disabled. Cross-series concurrent writes, large-data performance and exact release rehearsal still require native and independent review.

## Phase 3a — registration and inspection isolation

- Registration list/detail/self-service, on-site intake, configuration confirmation, creation and cancellation scope to RU and historical NULL seasons; explicit disabled series never fall back. Recheck cancellation ownership and same-stage class/sticker/result links before cascades, preserve occupation of exact stage numbers even when a malformed link exists.
- Vehicle, historical shared, BassRace class inspections, scanner lookup, offline decision replay and pending operations validate canonical stage and registration scope. Offline replay checks the registration before returning an existing receipt; on LAN verify the protected active-stage pointer and signed disqualifications before granting admission. Nested mismatched stage/registration links are excluded or rejected rather than silently moved.
- API query/body scope is additive and rejects duplicate or malformed input; global identity remains independent of sporting series. Native PG18/Nest fixture exercises both positive RU/legacy and denied KZ/INT registration/inspection access and asserts foreign data remains untouched.
- No production activation; regional role grants and cross-series eligibility, public/global profile projections, sanctions/venue contracts and staged backfill remain required. This phase is cumulative, not a release approval.

## Phase 3b — inert regional authority

- Add User.sportAuthorityMode (metadata-only LEGACY_RU default, no account rewrite); compound user/series/role and user/stage/role grant tables, foreign-key revocation, reverse indexes, and SQL constraint that permanent ADMIN must remain LEGACY_RU. No grant provisioning or user conversion is enabled.
- Explicit closed semantic evaluator requires fresh active verified actor, canonical series and actual stage where applicable. A single matched role must authorize the whole operation; stage role never confers whole-series or adjacent-stage access. Global directory, financial authority and permanent admin-only operations are not regional grants.
- Until a handler resolves canonical target and enforces the grant inside its authoritative operation, SCOPED mode has only ordinary participant authority. Login, refresh, request principals, participant directory rechecks and v1 offline staff export fail closed rather than inherit global custom role. Existing accounts retain their exact LEGACY_RU authority in the current Russian-only phase.
- Native PostgreSQL 18 test verifies additive metadata default, grant uniqueness, FK validity and cascade revocation on disposable data only. Regional grants must not be issued until every relevant read/write surface, offline contract and explicit activation gate has been reviewed with role/target/ownership and mixed-series tests. Permanent central administration of enabled series will require explicit canonical target policy in later phases.

## Phase 3c/d — canonical targets and shared profile boundaries

- Fresh database authority resolvers derive existing season, stage, registration, registered class and result targets through exact FK chains; a matching grant must concern the actual stage and sporting season, not the host country or an untrusted request parameter. Contradictory same-series number/class/result links reject before grant lookup.
- The first scoped administrative stage-detail read uses the canonical resolver and a single RepeatableRead snapshot. Ordinary participants remain restricted to published public routes, stage grants do not widen list or adjacent-stage access, and the scoped route fails closed on legacy LAN v1; private responses are explicitly no-store. No role grants are issued or converted and all other operator paths remain protected pending rollout.
- Public participant profile, USD ID redirects, directory appearances and staff registration counts are RU/legacy sporting projections. Exact nested registration/class/number/result proof is checked internally and stripped before returning the original DTO. Shared identity, garage, hardware configurations, external achievements and consent remain independent of sporting series. Historical final-2026 configuration list and confirmation require an exact RU historical result, including retry; original stage result snapshots remain unchanged.
- PostgreSQL 18 synthetic gates verify role revocation/adjacent IDs, actual HTTP RolesGuard, RU stages hosted in KZ, KZ/INT hosted in RU, malformed same-series foreign stickers/results and shared identity/garage. The historical team rehearsal now applies all three additive country/record/authority migrations before generating authenticated fixture users.
- Browser QA identified and reproduced a deterministic WebKit test navigation race when a fresh SPA publication check was in flight. The test waits for real synthetic requests to settle before hard navigation/reload/context close without suppressing page errors; reader behavior assertions unchanged. Local WebKit 320/390/1440 passed. Exact full Chromium/WebKit CI is still a gate.

## Phase 3e — sanctions and manual title mutations

- Central sanction creation and revocation derive the fresh active legacy administrative issuer and canonical stage/season scope inside the transaction. FORMAT stays global; existing foreign sanctions remain stored and visible to their own participant, but current RU-only administration cannot access or change them. Concurrent duplicate create/revoke is rejected with a conflict; audit and recalculation follow committed transitions. LAN list/detail are limited to the exact protected signed active-stage snapshot, never arbitrary local sanctions.
- Preview, publish, withdraw and history of manual titles reject disabled or ambiguous query/body scope. Explicit foreign target IDs are inaccessible, including idempotent publish retry. Publication re-reads the exact scoped edition after the pair advisory lock. Eligibility, gallery, final/title and podium projections validate the registration-number ownership and stage link rather than trusting unrelated secondary keys.
- Dedicated isolated PostgreSQL 18 fixtures cover sanctions concurrency, owner history, foreign and legacy targets, and foreign manual title mutations. Existing data remains untouched; no production activation, legal preparation or regional sanction issuance is enabled.

## Phase 3f — event delivery and sport notifications

- Sport push sources derive the RU/legacy season rather than venue geography. Recent and prior results, records, podiums and manual titles require their real links; queued event keys repeat eligibility before delivery. External achievements, general and community notices remain global. Stage-targeted sends, reminders and pending configuration notifications use the same RU stage boundary; no lease, retry or transport lifecycle changes.
- New event-pickup offers, stage-side warehouse reservations, operator and QR admission use real stage/season provenance. RU stages hosted abroad and legacy NULL seasons remain eligible under existing ordinary business constraints; KZ/INT hosted in RU cannot bypass the gate. Paid order history, separate pickup from warehouses, refund, compensation and reconciliation paths are not scoped out. Existing settings are not silently rewritten, but new event-pickup assignment rejects foreign stages.
- Before any future foreign commercial activation, explicitly reconcile unresolved committed EVENT orders by their immutable stage/warehouse and currency. No existing foreign-series paid order is possible in the current pre-expansion production schema; an imported or incorrectly created foreign order must not become eligible for RU pickup, but remains visible for authorized refund/recovery. Rehearse this invariant before activating another series. Stage share locks are retained; series mutation remains unavailable and future writers must share a lock protocol before allowing changes.
- Dedicated isolated PostgreSQL 18 fixture for sports notification provenance; local focused Market and push tests run without production data. No activation or deployment.

## Phase 3g — exact record proof across official projections

- Public and ordinary administrative record readers require exact source registration, starting number, entry class, stage and series; nullable denormalized owner/car/season/stage values may be absent but not contradictory. Linked wrong-series data is excluded, never modified or silently reassigned. Ordinary admin history retains a proven RU detached stage, while a separate explicit read-only central permanent ADMIN forensic route retains other/unproven rows for reconciliation; fresh actor verified in RepeatableRead, unavailable in LAN/scoped/custom roles. Existing list DTOs strip proof-only number relation.
- Result detail and administrative list/history embed only records proven against the actual parent result. Mutation locks and writer data retained; inconsistent linked records fail closed. Sporting award and push record branches use the same nullable owner/car equality checks.
- Statistics current counts and participant cohorts use a single parameterized PostgreSQL provenance join; history and season report read the exact admissible IDs and original DTOs in RepeatableRead. An explicit season-only detached historical record remains available solely in its scoped season report, not general/current counts; selected stage excludes unattributed rows. Native regression covers foreign and same-series contradictory links, malformed number, detached legacy/season-only histories and no cross-series mutation. Local PGlite exact SQL proof supplements, not replaces, full native PG18 CI.
- Exact cumulative #936 native PostgreSQL 18 job passed the foundation, sporting HTTP, title/statistics, grants, canonical target, public profile, sanctions, push and Market pickup fixtures. Two other CI workflows exposed errors: an un-awaited test promise in sanctions lint and the existing provider concurrency test's polling string used the former SQL table alias `s,w`. Await the test promise; polling now requires the actual blocked session to be blocked by the specific stage-closing writer PID and match the new stage/warehouse `g,w` share lock. Existing assertions (wait, 409 after committed closure, no provider call or attempt) unchanged. New head must pass both workflows.

## Phase 4a — normalized year key, legacy archive identity, sports email

- Stop using the global `Season.year` unique selector for active RU year lookup, create and import. Resolve zero/one canonical RU or legacy NULL rows, reject ambiguity, and take a single series/year transaction advisory lock for create/import ensure. Existing season IDs and fields are preserved. A conflicting old global year index is reported explicitly, never resolved to KZ/INT. Test seed and native fixtures use scoped identity; no automatic renumbering.
- Expand-only migration adds unique `(COALESCE(seriesCode,'RU'),year)` expression index, retaining global `Season_year_key` and Prisma `year @unique`. No row changes, no schema contraction, no country activation. Native disposable PostgreSQL 18 rehearsal transaction temporarily drops ONLY the legacy global year index, proves RU/NULL collision and independent KZ/INT same-year uniqueness, then rolls back both rows and index deletion. PGlite 8/8 local supplemental proof. Later contract requires code and offline clients ready, exact backfill review, versioned rollback plan and full native CI.
- Historical email reconciliation now reads only canonical RU/legacy event contacts, uses exact known stage IDs, global identity collisions and merges remain global; archive v1 resolves only in RU by strict archived date, city and event type identity, not mutable stage number, ignores unknown/new foreign manifests and refuses any ambiguous key before write. Native same-year/same-number synthetic clone also verifies safe preview and cross-series global email collision, never handles production contact information.
- All sporting mail stage/registration reads are RU scoped, including critical notice/retry, open/reminders, inspection and cancellation, results publication and direct test. Record notification requires exact linked provenance and owner/car. No account, Market or studio mail changes and no change to dispatch idempotency/recovery.
- Remaining contract blockers: season ID/scope in results/awards/title cursors and UI keys; prior-year retention keyed by season/series rather than year; regional roles for all operational paths; new local-time readers and schedule consistency; versioned offline kit and signed v2 with strict capabilities; future qualification and legal/financial configuration. No KZ/INT enablement now.

## Phase 4b — exact series cohort retention and future country onboarding

- Historical cohort identity now uses exact season id and canonical series, not year alone. Prior appearances and coverage are counted only within that series and require coherent result, class, number, registration and stage provenance. Existing report shape and RU-only entry points stay unchanged. Generic internal cohort accepts any valid registered series code, including a synthetic fourth country, without activation.
- Owner requirement: [dynamic country catalog and participation fee implementation acceptance](usd-country-catalog-and-entry-fees-2026-12-30.md). Admin creates and configures future countries and fees; existing global legacy behavior preserved until explicit readiness. Fee calculation during registration and separate payment collection at inspection; no online checkout and no invented historical payments.

- Introduced pure deterministic entry assessment domain with complete country/stage tariff version, scoped class eligibility, currency minor units, frozen breakdown and exact SHA-256 digest; no wiring to registration, staff collection, persistence or activation yet. Registered series code generic, same rule regardless of starting number and BassRace. Follow-on schema must bound stored monetary amounts or use bounded BIGINT.

## Phase 4c — append-only tariff storage expansion (no fee activation)

- Four country/stage tariff version/current-pointer tables, nullable configured currency exponent, exact host and currency foreign keys on current pointers, validated stage→country creation locks and append-only version triggers. Integer minor-unit BIGINT bounded to exact JavaScript-safe integers; quote additionally guards aggregate overflow. No backfill, fee cycles, receipts, admin writes, registration change or foreign activation.
- No TRUNCATE/UPDATE/DELETE of tariff history. Full clean database pg_dump/pg_restore is supported (post-data triggers installed after rows); do not use partial data-only restore or CASCADE reset on live schema. Native PG18 guarded disposable fixture required; local PGlite 38 invariant groups passed.
- Tariff writes must use stage→country lock order, expected current-version CAS and immutable operation id/audit in a single transaction; idempotent retry must not repoint a later current version. Price editing remains in admin, exact version captured when registering, actual payment separately recorded on inspection. No code change to legacy actual charges yet.

- Classification projection now returns exact season ID and canonical series code; legacy year remains RU-only, exact ID validated; v2 cursor carries season/year/class/place/award ID and normalized filter fingerprint, with old visible unique RU anchors preserved. No foreign activation. Native tie/foreign rejection fixture guarded and rolled back.

- Draft country and national-series provisioning is a permanent global ADMIN management API: fresh active verified actor and same-transaction audit, both rows disabled, immutable codes/currency, only labels/locales editable when both disabled; public foundation remains RU-only even if raw flags altered. No deletion/activation or regional provisioning. Before real enable/pause, add explicit lifecycle/ever-activated state and revision CAS for configuration edits. ISO identity validated generically (fourth synthetic country), future legal/financial readiness remains independent.

- Gallery now groups, deduplicates, paginates and deep-links by exact season identity, not year labels; ambiguous cached rows never alias across series, partial exact rows do not claim RU. Fresh exact-season share loads its own filter; ordinary browse and old RU year links preserved. Synthetic WebKit 390/1440 scenarios passed (RU/KZ/BY, same-year boundary, fresh late-page exact link/clear); Chromium and broad QA on candidate CI.

- Tariff configuration management API now enforces fresh permanent global administrator authority, exact approved ISO currency exponent, immutable revisions and explicit disabled versus inherited stage override. Stable operation UUID, canonical request digest, expected-current CAS, opaque actor and original/result version receipt survive audit cleanup independently of the general audit log. Replays return frozen originals and never mutate newer pointers; same transaction retains audit. Separate additive operation migration; no charge, collection or foreign activation. Native PostgreSQL 18 guarded operation and service fixtures are required; local PGlite 19/19 journal invariants, pure service 17/17 before integration.

- Added targeted existing light-admin sidebar workspace “Страны и тарифы участия”: DRAFT countries, country tariff list/history and optional stage override/history; exact decimal-string amounts and sample class calculation, immutable operation/CAS and explicit INHERIT. Legacy global settings editor stays untouched until registration wiring. Admin UI denies non-global/LAN and no activation or online collection. Synthetic built WebKit 375/390/430/1440, retry/CAS/role path and screenshot preview passed. Both Chromium/WebKit candidate gate required.

## Phase 4d — participation and collection lifecycle storage (expand-only)

- Separate immutable participation cycles from reusable Registration ID; frozen country or stage tariff, exact season/series/host/currency, ordered assessment revisions and explicit one-active-cycle state. Append-only collection, clerical reversal and actual refund evidence are separate with operation id/digest and same-cycle original receipt. No historical amount, fee cycle or payment manufactured; legacy PASS/FAIL alone has no monetary effect. Full clean backup restore supported; protected fee history refuses destructive registration/car/stage moves. Native PG18 guarded rollback fixture required, local PGlite 73/73 exact SQL groups and independent review passed.
- Service integration must close cycles in cancellation/re-registration transactions, restrict car/stage mutations with evidence, protect aggregate due/net/refunds under stage→country→registration→state locks, validate payment authority, and offer owner/staff summaries without leaking receipt details. Explicit runtime opt-in USD_ENTRY_FEES_ENABLED=1, central verified RU-only and no offline v1 collection; disabled by default until operational/legal and offline v2 readiness. No online provider or automatic invoice/charge/refund.

- Central registration quote and atomic assessment freeze are gated off by default. Existing legacy registration behavior stays; scoped owner and onsite staff quote actual eligible classes, digest required on enabled submit, stale policy fails closed; cancel closes current cycle without financial movement, reactivation rejects unresolved net and starts new cycle. Owner/staff summary includes immutable digest, no raw receipt/evidence or actor leak. Fee-backed class change initially fails closed until frozen revision edit integration is proven. Imports/old LAN v1 do not infer payment.
- Explicit central finance ADMIN collection uses exact active assessment/due and append-only receipts, actual tender/time/ref, distinct clerical correction and actual refund, cumulative prior-adjustment limits, duplicate actual evidence refusal and exact idempotent retry; audits same transaction, no provider and no linkage to inspection PASS. Native dedicated disposable two-connection concurrency and audit rollback fixture pending CI. Gate disable blocks financial recovery too: before activation require documented recovery and supervisor reconciliation, see backend receipt readiness.

- Fee-backed class changes now re-read registration, classes, result limits and fee state after stage→country→registration locks; a fee-backed reactivation during initial lock wait is rejected and must retry. New class set uses original frozen tariff, append/CAS assessment revision in same transaction as class/number changes; reorder no revision, existing paid ledger retained and may display credit, no automatic refund. Fee-backed edits only on published stage, existing unpriced behavior retained. Fresh staff role and existing result/capacity checks preserved.

- Fee revisions also require actual season ACTIVE under existing share lock; no new fees on closed seasons. Before enabling fees, synchronize StageClass edits and global Class/Direction availability with actual admission locks and run native concurrency tests, and complete signed offline v2 financial contract and regional collection permission.

- Participant and on-site registration UI shows authoritative exact local minor-unit quote, first and additional classes, final amount payable on inspection; no online checkout. Explicit disabled response preserves legacy, stale 409 (REQUIRED/CHANGED/TARIFF_UNAVAILABLE) clears quote and requires fresh manual confirmation; saved registration readback compares frozen quote digest, never retries a registration already found; malformed/unknown and closed cycles do not prompt payment. Mobile CTA remains above dock. Inspection financial card is distinct from PASS/FAIL, fresh assessment and exact confirmation fingerprint reset on refresh, immutable same-body retry and complete receipt proof, authorized separate correction/refund/history; no fee UI/network on LAN legacy. Synthetic WebKit tested both UIs on 375/390/430/1440, including stale quote / confirmation, lost-write proof and no duplicate, explicit receipt retry and inspection unchanged. New Chromium/WebKit CI gates required. No financial or country activation until exact native, offline v2, dedicated finance authority and readiness prerequisites.

- Catalog admission coordination: stage catalog writes acquire the exact stage mutex then shared global catalog mutex, global class/direction mutations take exclusive catalog lock before decisive reads/writes; fee-enabled online registration and class revisions hold stage→shared before stage/country/registration rows and fresh ReadCommitted checks. Shared readers of different stages coexist, ordinary gate-off registration is unchanged. 146/146 focused and two-connection lock fixture prepared (not local PG18). See catalog admission readiness for remaining direct-import/history/merge/deletion and actual concurrent service gates. No blanket disabling of legacy historical imports. No activation.

- Raw mixed import/duplicate reconciliation/historical class creation/registration or number remap/permanent stage deletion refuse protected stages (any immutable fee history or active configured fee-ready stage), before mutation under exact stage locks; historical/no-fee stages and exact existing-class result-only judging remain available. Serializable destructive paths add bounded fresh read under the stage mutex. Real native service races/pool behavior and actor/car/profile identity merges still require separate readiness proof; 132/132 focused unit tests and independent review, no activation.

- UI shows explicit unresolved legacy offline journal reason; a fresh scope or fee-required/unavailable 409 invalidates prior confirmation and prevents any collection until authoritative reconciliation. Receipt evidence and recovery remain separate; no bypass.

- Admission identity barrier: fee-ready quote/freeze/cancel/class mutation takes shared identity mutex before stage/actor/registration/car locks; rare central car/profile merge and historical alias identity consolidation take exclusive before identity rows, fresh history proof on both source/destination and actual car owner, explicit conflict if fee evidence exists. Non-fee legacy merges continue, immutable history never transferred by implicit identity merge. Test-only historical reset aligns identity→sorted stage→sorted job lock, remains test-only, protected stages refused. Focused 184/184 + reset 5/5, separate native lock fixture pending.

- Central v1 venue reconciliation precedes fee quote, freeze and collection under the stage lock. Unresolved signed authorizations/reviews prevent new fee writes; already-authorized no-fee v1 returns continue when safe. Full and partial old replay require trusted stage identity; session locks cover identity and exact stage before Serializable snapshot. Verified owner-change journals use exclusive identity lock and refuse fee-enabled or fee-backed identities including cross-stage history. V1 wire/signature format unchanged. Explicit duplicate tender evidence is also refused across cycles of the same stable registration; corrections and actual refunds remain separately auditable. Offline v2, regional payment authority and legal/fiscal approval are still activation prerequisites. No production rollout or country/fee activation.
- The PWA installation menu accepted separately in #937 is incorporated from main while preserving exact sporting-context validation. Malformed or ambiguous scope does not silently become RU.

## Phase 4e — territory, scheduling and offline v2 groundwork (inactive)

- The actual country registry remains metadata-only. Generic series codes independent of the national country identifier, unique references and locale/currency syntax are validated; explicit dormant reader capabilities are immutable and cannot be fabricated from a registry envelope, copied or rehydrated. Public readers remain RU-only; malformed or unsupported series never substitute RU sports facts. Full actual generic activation requires the catalog, authority, all scoped readers and admission gates.
- Stage schedule is an additive read-only projection of civil date and absolute start instant, with explicit IANA zone validation, DST gap/fold and legacy fixed MSK fallback only when no explicit zone and event is RU/legacy. Invalid or partial explicit config, and foreign stages without a zone, are UNAVAILABLE. No writes, notification changes, implicit historical conversion or country enable. See usd-stage-timezone-readiness-2026-12-30.md.
- The existing global Season.year uniqueness continues to prevent duplicate years across series. Reviewed inventory and phased contract plan in usd-season-year-contract-2026-12-30.md; do not insert foreign draft rows before the index contract (even an unused foreign year would reserve it against RU). Keep normalized series+year index and rollback proof; old global index can only be restored while no duplicate years exist.
- The separate signed offline v2 architecture in usd-signed-venue-fee-v2-2026-12-30.md proposes exclusive stage authority epoch, frozen tariff and exact semantic journal with readback/sealed handover, not simultaneous central and venue financial writers. New pure structural manifest validator (canonical bounded JSON, exact series/physical host/currency/tariff/time/epoch/device/capabilities syntax) is dormant and independent. It does NOT verify cryptographic signatures/digests, real authority, clock trust or issue/replay/ACK. V1 wire format and runtime unchanged. Actual stage and finance v2 remain unreleased.

- Explicit stage host setup: central verified ADMIN only; GET derives the eligible registry relationship and current protected history, and PUT repeats exact season/series/host CAS under stage mutex and Stage row write lock, Country/Series and current ADMIN checks. National stage host must match the canonical national country; disabled national drafts are configurable without activation; published RU only while registration closed and untouched. No historical inference or auto-backfill. International host eligibility is not inferred from athlete eligibility and stays unavailable pending a dedicated approved host policy. History includes registrations/numbers/results/inspection/imports/sanctions/fee tariffs and cycles/offline grants and Market links including independent sandbox checkout eventId, commercial pickup proof and operator event grant (even revoked). Simulation EVENT plan and operator grant creation acquire the same stage row SHARE before the independent write, preserving read preview, existing orders and provider boundaries. Admin editor requires explicit selection and confirmation, exact CAS, authoritative readback after conflict or lost response, never automatically repeats a write. Native PG18 guarded fixture required; actual synthetic WebKit 375/390/430/1440 passed.
- Separate follow-up (not part of host config): align synthetic provider-test admission and fulfillment with the same receivingMethod/receivingStageId versus checkout method/eventId proof; current legacy simulator can change warehouse-only PICKUP into EVENT, then provider test admission may accept a plan that its fulfillment refuses. Test provider is explicitly disabled in production. Review order-versus-stage SHARE lock order to avoid rare safe-abort lock queues; never loosen commercial or real-provider policy.
- Exact 4D follow-up c1f1f548 achieved real PostgreSQL 18 native sanction, tariff, lifecycle, registration, receipt, admission, identity and v1 readiness gates plus backend full 2991 passed (10 pre-existing skipped) and runtime image verification. A separate Studio WebKit QA intermittently rounded the same document's performance.timeOrigin by 1 ms; switched only the test to a unique immutable per-document sentinel with strict equality and actual reload negative control. All existing privacy/data assertions retained; WebKit 430 twice and 390 passed locally.
- Read-only season preflight verifies fresh central ADMIN and actual canonical registry, exact normalized series/year occupancy and actual live/ready/valid unique btree structure (not just index names): key positions, expression, nonpartial/no INCLUDE, renamed plain year key detection, unknown unique indexes fail closed. Foreign draft creation remains disabled even on an unused year or after the legacy global key is absent. None of the helpers write or are exposed by a production route yet. Exact PGlite PG17.5 catalog proof (rename/drop/partial replacement and rollback); guarded native PG18 fixture required.
- The staging-only synthetic inspection relay now permits the exact judge fee quote POST for the synthetic participant, car, stage and class, and verifies the actual fee-disabled HTTP200 before registering. No live or generic gateway routes opened. An omitted synthetic quote route previously caused the UI to correctly block registration; full isolated staging replay required.
- Synthetic provider admission/fulfillment alignment separately implemented: actual reserved receiving method and exact event ID must match checkout before attestation and before attempt creation under existing fresh lock; previously recorded exact attempts remain recoverable. Legitimate PICKUP/COURIER/EVENT with matching intent still work. Guarded native fixture explicitly sets valid reservation intent and proves legacy NULL and mismatches create no attempt or provider call and leave stock unchanged. No real provider or production enable.
- Candidate browser QA explicitly admits only the exact synthetic participant quote POST on its registration route and returns fee-disabled fixture data. Request is read-only and not counted as registration/consent mutation; the legacy creation sends no digest. Exact local Chromium targeted 390/768/1440/1920 passed, including original consent-to-QR flow and axe tests; full browser CI required.

## Phase 4f — dormant regional authority policy (no actual grants)

- A SCOPED RU account can already read an exact authorized stage via live stage detail; active UserSeriesRoleGrant/UserStageRoleGrant rows must never serve as draft storage. Pure draft validation is separate: fresh verified central permanent ADMIN; verified ordinary LEGACY_RU participant with no custom global role; actual disabled non-RU registry series and country (international separate), exact DRAFT nondeleted registration-closed stage and DRAFT season when stage scoped; dedicated non-system role with no global users and exact role revision. Explicit semantic operation allowlist excludes admin-only and global finance/market/site/users; one role must fully satisfy bundled availability checks. Output desired operations only and empty effectivePermissions. No Prisma/HTTP/schema changes, role/mode writes or actual grants.
- Future approved additive draft storage must persist immutable canonical scope, desired permission/revision digest, durable operation generation/CAS and audit trail, with terminal withdrawal and no implicit drafts-to-live conversion. Current active role table deletion cascades and count-before-delete outside transaction can race; future role editing/deletion/assignment and draft activation need shared role/user locks and current counts in the same transaction, stale-role invalidation and no global role assignment leakage. Existing general AuditLog purge means it is not a permanent immutable grant ledger. Require destination and actor scope proof, draft absent from actual grant tables, and no global/custom or stage/series privilege leakage before any effective regional grants.
- The real native Market scope fixture now distinguishes provider-write from the added simulation-write SQL by exact unique source markers and binds the environment-only fallback flag. Test both configured PUBLISHED-only and unconfigured legacy COMPLETED simulation, explicit null denial, provider fallback denial, same foreign/cancelled/deleted rejections, and preserve paid history checks. Exact SQL matrix 21/21 on PGlite PG17.5; PG18 rerun required.

## Phase 4g — dormant signed envelope and schedule read UX

- The inactive offline v2 Ed25519 envelope signs exact canonical structural manifest bytes with a separate domain (purpose/schema/envelope/algorithm plus length), not the legacy signed v1 payload. Strict bounded canonical outer/inner JSON and base64url, independently pinned public SPKI SHA-256 fingerprint, exact signer binding, Ed25519 key type, no embedded key or TOFU, malformed or tampered denial. Public-only interoperability golden vector and ephemeral local keys. Signature authentication does not establish actual central stage/device authority, clock trust, catalog/baseline digest truth, PII encryption, issue/return/replay/ACK or activation. No runtime wiring, no v1 modification. Seven pure tests and independent review passed.
- Public schedule read layer consumes exact projection on stage hero, homepage nearest-event/countdown, phase, calendar export and structured SportsEvent metadata. Legacy field absence preserves existing MSK behavior; explicit known zoned time shows local civil date and actual UTC offset (including fractional/DST), nearest valid scoped stage compares actual start instants, invalid/unavailable suppress timer/ICS/SEO rather than guess. Strict enum status and own civil date corroboration prevent malformed fallback. Public date row keeps icon aligned on 375/390. Real Chromium/WebKit synthetic proofs including localized label, invalid status array/object, no-date partial projection and mixed zones; no public scope activation or stage writes.
- Pure dormant stage schedule draft writer policy requires strict canonical inputs/IDs and dense own-data IANA allowlist with exact trusted policy revision, verified central ADMIN (not LAN), canonical country/series/season/stage and full old schedule + updatedAt CAS, exact numeric-offset wall-time roundtrip (DST gap refusal/fold explicit), actual never-published/no history proof and five readiness authorities. Current legacy writer mutex/provenance and INT/host choice are HOLD; no HTTP route, storage write, activation, deadlines or notifications. See usd-stage-schedule-draft-writer-2026-12-30.md; 83/83 in each of three timezone environments and independent review.
- Native host history fixture refined: an expired commercial QR proof is still history, but its actual stored lifetime must obey the two-minute CHECK. Use coherent expired proof and revoked operator-grant timestamps, preserve independent Market links and rollback. Exact relevant migration constraints reproduced in disposable PGlite; old test insert rejected, new records accepted. No runtime change.

## Phase 4h — guard legacy schedule writes, rehearse contraction, review dormant authority

- Exact candidate 8fd22097 passed 23/23 GitHub workflows. Separately, #937 fd55dcd is verified on live site, app and API; no new country or fee activation.
- Legacy stage calendar/date/start-time and registration-deadline edits now refuse any explicit timezone or start marker, including one-sided data. The atomic Prisma write predicate requires both markers to remain null; an intervening explicit-schedule commit returns a stable 409 rather than overwriting the new clock. Legacy number restoration and archive XLSX preview's stage-date rewrite use the same guard. Text-only stage edits remain allowed; this is not a new schedule writer or a publication policy. Native PG18 interleaved commit test and 33 focused Jest scenarios passed. Do not infer this protects all future schedule, notice, import, stage status and authority mutation paths.
- Separate native isolated season-index contraction rehearsal passed with all 161 prior migrations: actual concurrent lock/cancel, scoped read/write helpers, old generated-client UPSERT failure after drop and recovery only after safe inverse, and inverse refusal preserving same-year foreign rows. Keep this migration outside the candidate until the earlier compatible app/worker/LAN release, exact restore/rollback and no foreign-write window are proven.
- Separate stage publication-evidence expansion rehearsal ran all 161 prior SQL migrations and 35 assertions in PGlite; present/legacy rows are protected forever; publication, cancellation, legacy identity, results, notices, deletion/reinsertion and PK alias are monotone. `OBSERVED_DRAFT` is deliberately not trusted identity proof: a pre-cutover deleted ID or restore may reappear. Certified new creation, independent restore quarantine, lock consistency, runtime DB grants and native PG18 full dump/restore remain HOLD; no migration in this candidate.
- Offline v2 authority and return replay decisions remain validation-only: independent pin and exact expected digest/device/stage/scope/epoch/clock binding, no positive write authority; retries require independently verified commit and ACK digest and cannot re-apply receipts. Tested proxy/descriptor attacks and cryptographic binding of verification key to the same pinned DER bytes; no key issuance, online/offline handover, runtime writes, signed return authentication, or ACK activation.
- Regional draft request and receipt planner now verifies exact canonical stored identity, operation digest, fresh central administrator identity, immutable replay and terminal withdrawal. Proxy/overridden Date/array traps rejected without invocation and malformed international country cannot alias null. New CREATE/WITHDRAW decisions remain HOLD with zero writes or permissions; existing effective Role/User grants never serve as draft storage. Actual write requires compatible global role/user lock protocols, fresh post-lock reads, monotonic role revision or expected permission digest (millisecond updatedAt alone can collide), deletion/withdrawal and legal retention review. Only pure code/test/ADR included; separate storage and PGlite SQL rehearsal remain isolated.

## Phase 4i — explicit schedule readback and separate season readiness

- Selected stage fee detail now returns the independently corroborated civil date and authoritative schedule projection only, not a guessed local offset or a list-wide payload expansion. Admin country/host card shows exact local time/offset/zone or clearly marks unavailable; a legacy Moscow time is labelled as legacy. Native PostgreSQL18 real KZ missing-zone and exact Almaty projection passed; 20 backend unit scenarios, all 1377 frontend tests, TypeScript/Vite, both browsers at 375/390/430/768/1024/1440/1920. No new schedule write or publication.
- Country catalog now contains read-only series/year preflight, using actual series codes (not national codes), exact four-digit years and no stale/mismatched response. Duplicate scope/year, old global index and disabled foreign creation states remain explicit; no create button/activation implied. The checked year and series are cleared on changes, including in-flight requests. Actual season creation route, when reviewed, stays off unless the existing global index is removed and the separate deployment/rollback boundary is retired; it cannot activate a country or registrations.
- Separate v2 device-signed return commitment cryptographically binds exact canonical encrypted-package manifest scope/epoch, separately pinned device key, bounded actual journal bytes digest/size and independently established chain count/final hash. New `VALIDATE_RETURN_ONLY` can never apply, hand back authority or emit acknowledgment. Semantic parser and transactionally bound private bytes, durable local seal, return authentication, replay ledger and ACK remain required before activation. 39/39 manifest/signature/authority/return tests passed, with TOCTOU regression fixed independently reviewed.
- Reviewed default-off scoped season DRAFT creation API now has exact central-admin identity, actual index evidence and a bounded Season lock, exact disabled national/INT registry, atomic draft/audit and conflict mapping. Real native tests proved default gate and old key both block, temp-schema shadow is refused, catalog shadow ignored, contention maps to a retryable conflict, same-year RU/KZ/BY/INT concurrency remains separate and same-scope duplicate gives one winner/audit. No live contract or env activation. CI-only native harness uses a dedicated exact disposable PG18 template database, not Prisma migration discovery; exact portable fixture passed. The new read-only GET preflight remains false for create authority and feeds browser-tested admin controls. Backend focused suite 217/217, latest targeted TypeScript exit0; full lint exit0. Two attempts at full local TypeScript were killed by resource constraints, so full candidate CI is still required. Frontend section tests 5/5 plus 1377/1377 full before the new preflight, exact final visual test passed all seven widths on both engines.
- Final frontend suite rerun after the complete preflight UI: 1382/1382, zero skips or failures. Native portable scoped-season CI harness and backend targeted types/lint passed; the previous candidate's remote full jobs are still queued.

## Phase 4j — central legacy authority concurrency guard (separate candidate)

- Fixed actual stale role counts and authority checks in administrative mutations: one transaction-scoped authority mutex plus fresh actor/target/role checks and ordered user locks (same ordering as Wiki/Studio), exact assigned role counts under Role lock, atomic revocation and audit. Current authority cannot be inferred merely from stale JWT claims.
- Login and refresh now coordinate User locks ahead of session family rotation, avoiding a real race in which demotion/deactivation could miss a rotated successor committed after the bulk statement began. Native sorted-user waiter, both role-assignment race directions, stale JWT authority and refresh/deactivation/reactivation tests passed. Permanent user deletion preserves its existing graph transaction and exact confirmation fingerprint, with a bounded fresh independent read under held locks; native success and stale-fingerprint/actor cases, exact session cascade, unaffected neighbours and durable audit verified.
- Exact affected auth + deletion 31/31 suites, 251/251 tests; native PG18.7 161 migration template, 8/8. Independently reviewed after fixing refresh and sorted lock regressions. Separate CI gate with a dedicated empty test DB. Existing operating scripts and mixed-version runtime are outside the mutex; secure operational maintenance/old API retirement and role permission CAS still required before regional write activation. No regional grants or migration in this block.
- Full current backend regression run after the legacy authority change: all 352 discovered spec files executed in 15 fresh Jest processes, 3386 passing, 10 pre-existing fixture-gated skips, zero failures or failed shards. This avoids resource accumulation in one long local Jest process; it does not replace GitHub full/native CI on the review branch.
- Full current backend TypeScript build configuration noEmit and full type-aware Oxlint both exited 0 after the batched regression run; existing lint warnings are retained. GitHub runners still queued; this does not assert that the remote CI for the new candidate has started.

## Phase 4k — national stage drafts, per-series catalog and signed journal chain

- Actual default-off national stage creation API verifies both separate release gates and actual post-contract Season index, fresh central ADMIN, exact inactive DRAFT season and disabled national/host registry. Canonical noon UTC civil date, server UUID, no inferred time, classes, publication, registration or tariffs. Existing season number lock and natural duplicate including deleted stages protect concurrent numbering; unique audit UUID and exact current projection support bounded idempotent retry, not perpetual replay or publication provenance after archive deletion. International host assignment requires its independent approved policy. Native PG18 proved gate/index/host/INT denial, concurrent retry and number allocation, deleted duplicate, real mutex timeout, atomic audit rollback, and stale actor denial.
- Central admin series catalog is a fresh RepeatableRead read-only snapshot with exact seriesCode, RU legacy-null normalization only in RU, stable page/count and nondeleted stage counts. No public activation or write authority. UI shows actual seasons for chosen series, clears stale results and does not expose a creation control before safe capability; exact preflight remains separate. HTTP route validates strict canonical query and fresh authority. Native integrated harness cloned dedicated PG18.7 template with 161 migrations, five checkpoints PASS including KZ/BY/INT same-year isolation and deleted-stage count. Independent review approved default-off route and read-only list.
- Dormant proposed venue v2 journal wire now verifies finite REGISTER/CLASS_CHANGE/COLLECT capability, strict bounded canonical private bytes, derived genesis and continuous ordered hash chain, exact scope/epoch/device/manifest, unique operations/proofs/receipt identities, integer BigInt currency arithmetic and in-journal new-cycle/assessment/tariff consistency. Same private journal copy is bound to the detached device signature; requiresSemanticValidation remains true, no apply, ACK, replay or authority release. 53/53 tests, independent fixed golden vector and 128 arithmetic differential checks. Before wire freeze verify historical imported ID formats, event/class size limits and actual offline UX, then implement native authoritative reducer and durable replay/seal; no semantic proof of historical baseline or financial settlement asserted.
- Regional draft CREATE/WITHDRAW adapter separately rehearsed read/lock only with exact role-permission digest, immutable replay and terminal CAS, PGlite passing. Positive storage blocked by conflicting lock order plus erasure/deletion preview and FK retention/privacy. Subsequent native 4L proved two User SHARE paths alone do not deadlock; an uncoordinated User writer can complete the inverse edge (actual 40P01). No effective grant or mode writes and no schema or live route integrated.
- Final integrated local verification: full backend 354 discovered spec files in 15 fresh batches, 3452 passes, 10 existing fixture-gated skips, zero failures; full frontend 1384/1384, backend and frontend TypeScript noEmit, type-aware lint and Vite build exit0. Exact final country admin browser suite 14/14 at all seven viewport widths, both Chromium/WebKit, restricted staff denied. Deterministic pagination-shrink recovery and stale selection requests tested; no false empty data. Remote prior review remains queued; do not treat these local/native results as remotely verified production activation.


## Phase 4l — exact stage catalog and international planning diagnostics

- Central read-only stage catalog selects exact season ID + sporting series before paging; stage order deterministic, deleted rows excluded, physical host independent of the sporting series. No participant data, create/edit, or activation. Legacy-null seasons only normalize to RU. Explicit final pointer must match season, stage, kind and published/completed status; inconsistent pointers require reconciliation rather than an active-final badge. Native canonical UTC projection from the same exact selected rows avoids offset-losing PrismaPg decoding. Missing or invalid instant remains unavailable, never substitutes Moscow time for foreign scope.
- International preflight separates host country and configured participating-country list, never treats either as hosting approval. Exact season/series/year/kind and actual country registry; final occupancy/pointer mismatch fails closed without leaking a foreign stage ID. Every response is read-only and refuses creation/publication; trusted host proof is not present in the current schema. Admin selection explicitly checks host/regular vs final, shows participation, blockers and exact stage catalog. No write permission or hidden activation button. Client validates response identity, authoritative blocker consistency, actual final status, pagination and no stale/malformed data.
- Independent isolated regional-draft follow-up reproduced PostgreSQL 18.7 deadlock 40P01 only with an external User writer (the two SHARE paths alone are compatible). A common try-advisory gate + stage lock + sorted User SHARE NOWAIT before Role UPDATE NOWAIT, fresh assignment-count read, canonical SQL UTC projections and bounded errors eliminated the reproduced inversion; actual 161 migration UTC/Europe-Paris old and new fixtures passed. Restrictive draft FK prevents ordinary permanent account deletion before terminal withdrawal, and raw historical IDs remain after user deletion. This is **HOLD**, no storage migration, operative grants, SCOPED mode or positive real writes in this candidate. Policy and preview/erasure review still required.
- Local exact focused competition-contexts: 302 passing tests before final defensive raw-shape guard; frontend full 1387/1387, TypeScript and Vite passed, real Chromium/WebKit at all seven widths (14/14) plus old admin route regression in both engines and restricted staff denied. Fresh native PG18.7 (161 exact migrations) stage catalog/creation six checkpoints in UTC and Europe/Paris each, three international preflight checkpoints; independently stored raw UTC instant matches display across DB timezones, invalid draft-final pointer refused, correct published pointer confirmed. Independent read-only code review approved after final-pointer, time projection, malformed/partial API and stale result fixes. Full remote CI still required; no changes to production, new migration, activation, real regional grants, or release approval.
