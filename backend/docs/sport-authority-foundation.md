# Regional sport authorization: inert expansion (Phase 3B)

This change introduces storage and a pure evaluator only. No account is migrated to SCOPED, no grants are seeded, no authentication is changed by this patch, and KZ/INT remain unavailable in live sporting services. A grant is not country or competition activation.

## Schema and compatibility

- `User.sportAuthorityMode` is a nonnull enum with constant `LEGACY_RU` default. PostgreSQL 18 can supply the default to old rows via metadata; this migration has no data UPDATE or seed. The CHECK may scan existing rows but does not rewrite account data.
- SQL CHECK requires permanent `ADMIN` to remain `LEGACY_RU`; a corrupt/stale synthetic SCOPED ADMIN actor is rejected by the evaluator too. Permanent global administrators cannot accidentally disappear from administrator-count policies.
- Series/stage grants use compound primary keys `(userId, seriesCode|stageId, roleId)`. Deleting a user, target or role deletes its associated grants. Reverse indexes support cascades and roster reads. No grantor FK creates additional deletion obligations.
- The existing global `customRoleId` and all personal identities are unchanged. No old credentials, roles or timestamps are rewritten. The CHECK is intentionally represented by SQL plus a Prisma schema comment (Prisma does not encode CHECK constraints).

## Pure evaluator

`canUseSportAuthority(actor, canonicalTarget, operation)` requires an active verified actor from current database state, explicit mode, known operation and a canonical target. `canonicalSportSeries()` accepts a *loaded* season's explicit nullable `seriesCode`; only database null normalizes to RU. A missing projection never defaults to RU. Canonical targets use only the normalized RU/KZ/INT code; stage-level operations additionally require a stage ID.

A LEGACY_RU ADMIN receives existing RU sporting authority; a LEGACY_RU custom role must match the fresh stored role ID and permissions. SCOPED PARTICIPANT never inherits its global custom role. One series or stage grant must match the target and satisfy every required role action. Stage grants cannot authorize a whole series or another stage, and stage relation provenance must match the target series. Role permissions retain exact existing array/action semantics (including per-module `'*'` arrays or explicit action `'*'`), not global wildcards or inherited properties.

Semantic operation keys are a closed allowlist, not arbitrary modules or HTTP verbs. Scoped grants cannot authorize global identity directories, admin/role administration, finance/permanent deletion, result correction/deletion/BassRace import or record assignment. The reserved sporting operations are limited to permanent legacy RU ADMIN. The multi-action available-cars operation requires every constituent action from the same matching role and remains stage-bound. FORMAT and SEASON sanctions are not delegated here.

## Required before any activation

1. This cumulative candidate masks SCOPED actors in login/refresh/JWT/request guards, participant directory rechecks and v1 venue staff export. Existing global routes must see no global custom role or ADMIN shortcut; unknown mode from the database fails closed. No account is converted by the migration. Review remaining direct DB authority and offline re-import before real assignment.
2. Load actor, current role permission JSON, and both grant relations fresh from the DB, including each stage's actual season. Never accept role grants from JWT claims, cache, body or query.
3. Resolve the canonical target from authoritative stage/season/registration/result joins, and enforce the evaluator in each service transaction; a route-level generic permission is not enough. For collections scope the DB query before pagination or aggregating; do not let per-stage grants list an entire series. Keep owners' personal-account checks separate from sporting staff authority.
4. Check operation-specific business rules, permanent admin-only boundaries, competition capability flags, LAN stage pin, deletion/revocation/concurrency, audit, and signed offline authority separately. The pure evaluator intentionally does not decide availability or activation.
5. Do not issue SCOPED grants, add active KZ/INT seasons, or expose a country switch until all affected readers, writers, authorization and offline contracts are proven, including negative mixed-series tests. The stage grant follows a stable stage ID: prohibit cross-series reassignment of a granted stage or revoke and explicitly reauthorize affected stage grants. Review any new semantic operation explicitly.

Native fixture: `test/sport-scope-authority.e2e-spec.ts`, `USD_SPORT_SCOPE_TEST=1`, disposable loopback DB named `usd_country_scope_test` only. It checks the metadata default, ADMIN CHECK, tuple uniqueness, FK validity, fresh relation evaluation, and cascades. No test may run against production.
