# Future calendar-only API adapter (release OFF)

The existing public `/seasons` and `/stages/public` response shapes are used by the RU calendar, home, registration, results, staff and admin tools. They are unchanged. In particular `/stages/public?view=calendar` expects year/filter/status/search/day parameters and returns `{data,nextCursor,seasons:number[]}`, while other reads return richer stage records including registration state. It is not safe to silently reuse that contract for an isolated foreign calendar without updating the full UI and all dependent sporting operations.

This component provides a real, typed, separately routed, read-only calendar transport:

- `GET /competition-contexts/public/calendar-v1/seasons?seriesCode=<exact-code>[&cursor=<cursor>]`
- `GET /competition-contexts/public/calendar-v1/stages?seriesCode=<exact-code>&seasonId=<exact-id>[&cursor=<cursor>]`

The new endpoints are anonymous only in the sense that they require no account or permissions; they do not enable anonymous participation or comments. They reject LAN mode and are **off by default**. Do not configure production or expose these routes yet. Both exact release value `USD_PUBLIC_CALENDAR_RELEASE=ISOLATED_PUBLIC_CALENDAR_READ_V1` and a non-empty, canonical comma-separated `USD_PUBLIC_CALENDAR_SERIES_CODES` allowlist (max 32 distinct codes, no wildcard/default/whitespace/duplicate) must explicitly permit the requested series. The corresponding actual series/country registry flags must also be enabled. The ADMIN preview gate is independent in both directions. No inferred country, RU fallback, year alias, hidden or unpublished season/stage, or authority lookup is introduced by this adapter.

The new response type is `PublicCalendarSeasonsResponse` / `PublicCalendarStagesResponse` (in `public-calendar-v1.contract.ts`) and contains only validated existing public calendar metadata, series/season IDs, served page, next cursor and safe scheduling. Explicit outer flags:

```json
{"version":1,"capability":"PUBLIC_CALENDAR_ONLY_V1","readOnly":true,"calendarAuthorized":true,"publicActivationAuthorized":false,"registrationAuthorized":false}
```

`calendarAuthorized` applies only to that response, never to the full sporting switch. A public response has no registration-open flag, no registration action/URL, no participant PII or results/records authority, no private rules/qualification info. `stageNumber` is technical metadata, not visual stage ordinal, final entitlement or proof of qualification. `kind` is metadata, not championship authority. `schedule` is the established IANA/UTC contract; unavailable non-RU schedules are not guessed. The endpoints have no writes or linked detail route and return `Cache-Control: no-store`. 400 indicates invalid query/cursor; 404 intentionally conflates disabled/unlisted/unknown scope/season; known conflicting projections return generic 409. Cursor is bound to the exact operation, series, season, visible ordered anchor. Each request is a separate read-only RepeatableRead snapshot.

Implementation refactors the existing ADMIN preview wrappers to call file-private common projection readers. Their original access requirements, response fields and routes are preserved. Public wrappers own independent gate, allowlist and error translation and do not read user accounts. No duplicate projection SQL. Public catalog/switch and ordinary registration remain unchanged; no new public navigation, frontend adoption, activation, schema migration, data changes, or production run is included. This is a preparatory implementation, not foreign calendar activation.

Before enabling: review global rate limits for the new anonymous prefix, complete client integration with explicit calendar-only display and unavailable state (no CTA), decide per-series publication, verify calendar labels and final type, load-test, verify public URLs and caches independently. No claim is made for results, records, eligibility, or full multi-country launch.
