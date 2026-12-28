# 2026-12-27 — Home Ubuntu deploy recovery and replay protection

## Observed production result

The explicitly approved Studio release #841 (`fc80a81e9aadf204efd586481d784e51c527bb7e`) was applied using a separate reviewed controller and an isolated PostgreSQL 18 restoration of a fresh coordinated database/RustFS backup, with both archive copies hash-verified. PostgreSQL reports 125 completed migrations, zero unresolved attempts, and one historical rolled-back attempt with a successful replacement. Application rollback was rehearsed on a restored clone; historical records and original rows remained unchanged during the production migration.

The production controller returned `SCHEMA_VERIFIED` and `RELEASED`; independent HTTP checks returned exact release SHA on API/frontend, HTTP 200 on catalog/cities/feed and 401 on protected routes. The database and RustFS container health checks passed.

## Permanent deploy controls

- Reject an unsafe migration bundle **before** retaining a media snapshot. Repeat the read-only migration gate after backup and remote-main verification.
- Bound repeat retained media snapshots for the same SHA to three per 24 hours; defer safely rather than reuse or delete backup material.
- Preserve the exact historical failed/rolled-back attempt and its successful replacement. The narrowly scoped exception authenticates the original 119 historical row digests and rejects additional rollbacks, incomplete/duplicate migrations, changed metadata or changed history. Never resolve or edit Prisma history manually.
- Serialize protocol-3 helper installation under the deployment lock; an interrupted upgrade is fail-closed on mismatched protocols. The home-host installation preserved actual trusted Compose files and schema pin (all hashes unchanged), leaving the old root-owned helper files backed up. No runtime container or database was changed by helper installation.
- On the actual already-deployed production SHA, the staged and installed read-only history gates succeeded; a real service invocation finished `ALREADY_CURRENT` with identical four container IDs and the same 661 retained RustFS snapshots. The timer was then restored. Production observation revealed an active-but-elapsed timer with `NextElapseUSecMonotonic=infinity` after its inactive oneshot was garbage-collected. A calendar schedule every ten minutes with 30-second jitter and persistent catch-up replaces the stale monotonic dependency; the expression was verified using the actual host's `systemd-analyze calendar --iterations=4`. Ordinary strictly additive migrations remain limited to 64 and complex migrations continue to require supervised review.

The QA suite in a separate restricted service ran 39 safe-schema tests, 7 snapshot-integrity tests, 13 mutation-intent tests, 5 unchanged-history tests, 4 PostgreSQL backup tests, 3 media backup tests, 10 deploy-status tests, 16 request-deploy tests, 4 prune-image tests, plus the shell autodeploy suite. This is not a blanket authorization for any future complex SQL or a new main candidate. No production user records or credentials are included here.
