# Scoped public season/calendar projection — isolated preview

These routes are a central-administrator test surface, not a public release or a change to the RU public catalog. Existing `/seasons`, `/stages/public`, and `/competition-contexts/public` endpoints are not changed. Default/unconfigured/other gate values return 404 to an authenticated central administrator. Do not configure this gate in production. No foreign public routes or registration/qualification permissions are added.

## Contract

The exact preview gate is `USD_PUBLIC_SCOPE_PREVIEW_RELEASE=ISOLATED_PUBLIC_PROJECTION_PREVIEW_V1`. An authenticated, current central built-in ADMIN is also required; a delegated/custom role, inactive account, revoked session, and LAN mode do not grant preview access. Responses are `Cache-Control: private, no-store`.

* `GET /competition-contexts/admin/public-read-preview/seasons?seriesCode=USD_BY[&cursor=...]` — 30 items per page; year descending, ID ascending.
* `GET /competition-contexts/admin/public-read-preview/calendar?seriesCode=USD_BY&seasonId=<exact-id>[&cursor=...]` — 12 items per page; date ascending, technical stage number ascending, ID ascending.

`seriesCode` is mandatory and case-sensitive, resolved from the actual enabled CompetitionSeries registry; a national series must also refer to its enabled country (country code and series code are not assumed equal). `INT` does not follow a physical host country. Missing/unknown/disabled scope cannot fall back to RU. Explicit RU alone includes legacy seasons and stages with unassigned series/host. The stage host registry is independent from sporting scope. Visible seasons are consistent ACTIVE/ARCHIVED with at least one visible stage. Stages are PUBLISHED/COMPLETED and not deleted, with enabled actual host (or explicit RU legacy null host). Invalid database projection rows fail closed. No totals or unbounded scans.

Responses contain only public-safe season/calendar metadata and computed scheduling; qualification rules, participant information, admin rules and critical notices are not returned. Stage kind is metadata, not proof of final eligibility. Every response includes `publicActivationAuthorized:false`, `registrationAuthorized:false`, `readOnly:true`, `capability:ADMIN_PUBLIC_PROJECTION_PREVIEW`. Timezone/instant uses native UTC from the same read-only RepeatableRead transaction; absent non-RU zone is unavailable, rather than assuming Moscow time. A cursor is a bounded canonical keyset tuple tied to operation, exact series, optional season and existing visible anchor. Cross-context, malformed, missing or moved/withdrawn anchors return 400. Each page has a consistent transaction; this does not promise a frozen snapshot across separate HTTP requests.

## Verification

21 targeted unit scenarios and 3 real Nest HTTP scenarios passed against PostgreSQL 18.7 in Europe/Paris on a freshly migrated synthetic database (162 migrations). Integration fixture requires explicit `USD_PUBLIC_SCOPE_PREVIEW_NATIVE=1`, loopback PostgreSQL 18, exact database name `usd_public_scope_preview`, and empty user/season/stage tables; it is not a production command. Real registry tests use synthetic BY with independent `USD_BY` series, INT, disabled KZ, legacy RU, visible/inconsistent/hidden stages, disabled host, current central ADMIN, invalid cursors, and physical UTC fixture independently seeded/read via SQL. Fixture and database are disposable. No real data or deployment used. The existing RU public catalog remains RU in the native test even when the synthetic foreign registry DB flag is enabled.

Future user-facing activation remains a separate release decision after full scoped results, records, direct links, registration and authorization gates, browser checks, and data migration review. DB flags alone never activate public routing.
