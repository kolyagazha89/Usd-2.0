# Combined 166 regional capability candidate

The exact 4U source is `bb22e80fe236f7c24f59e5ec9c466c950271fa28` (tree `753ee408f0c7bc0b610bf236515a9f871cba2500`). The separately reviewed judge and partner source migrations are appended in that order. Both remain disabled by default; neither capability implies the other, any global role or permissions for publication, finance, results, unsupported operations or other countries.

Composition preserves both independent active-read helper boundaries without rewriting the existing calendar path. The app module registers both controllers. Permanent account erasure now includes both independent receipt/proposal snapshots in the outer fingerprint and fresh READ COMMITTED checks under existing locked User/authority gate, both exact erasure markers, and all receipt-linked audit cleanup before cascade/anonymization. Unrelated audit is preserved. The admin confirmation labels enumerate both sets of history.

## Exact verification

- 166 migrations applied from empty PostgreSQL 18 separately in four disposable loopback databases; combined Prisma schema validates.
- 23/23 combined unit tests (judge/partner and both stale-erasure regressions).
- 8/8 judge native HTTP tests, 6/6 partner native HTTP tests, 1/1 mixed native scenario; all use actual JWT/auth guards, HTTP, Prisma and PostgreSQL. Mixed actor scenario tests all four receipt families, stale confirmation, missing fourth erasure marker, injected final User DELETE failure rollback, eventual actor anonymization, both distinct subsequent subject erasures, no unrelated audit deletion, Stage unchanged. The unchanged 4U calendar activation/revoke/old auth gate also passes 6/6 on exact166 (total 21/21 native). All lab DBs and native data stopped/deleted.
- 40/40 combined migration preflight tests rerun against actual exact combined migration source, all four suites; no deployment or activation was performed.

## Automated native regression

The existing PostgreSQL 18 CI job builds the exact generated Prisma client and migrates an empty `usd_market_template`; each suite runs in an isolated template clone with guaranteed cleanup. The same guard requires a local loopback URL and a dedicated empty database. To manually run against a disposable PostgreSQL 18 server (never production), create the named empty DB, apply all migrations, and run from `backend/`:

| Database | Explicit opt-in flag | Suite |
| --- | --- | --- |
| `usd_regional_judge_inspection` | `USD_REGIONAL_JUDGE_INSPECTION_TEST=1` | `test/regional-judge-vehicle-inspection.e2e-spec.ts` |
| `usd_partner_event_draft` | `USD_PARTNER_EVENT_DRAFT_TEST=1` | `test/partner-event-draft.e2e-spec.ts` |
| `usd_regional_capabilities_mixed` | `USD_REGIONAL_CAPABILITIES_MIXED_TEST=1` | `test/regional-capabilities-mixed-erasure.e2e-spec.ts` |

Use `DATABASE_URL=postgresql://<local-fixture-credentials>@127.0.0.1:<port>/<database>`, `npx --no-install prisma generate`, `npx --no-install prisma migrate deploy --config prisma7.config.ts`, then `<flag> npm run test:e2e -- --runInBand --runTestsByPath <suite>`. Remove disposable DB upon completion. Do not copy real data into fixtures. Release gates remain separate, not enabled by these CI flags (the suites inject only fixture release metadata and policy in their own temporary directories).
