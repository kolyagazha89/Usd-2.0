# Participation fee catalog admission readiness (candidate only)
- Existing stage mutex is single-argument pg_advisory_xact_lock(hashtext(stageId)).
- Dedicated two-argument global catalog namespace pg_advisory_xact_lock[_shared](hashtext('usd-catalog-admission-v1'),1) is disjoint from one-argument namespace.
- Admin stage catalog add/restore/update/remove/replace takes stage mutex then shared catalog mutex, before reading current stage/classes/limits. Global direction/class create/update/deactivate/move takes exclusive catalog lock only, before reading history or active counts. Audit is outside transaction, preserving prior commit/audit ordering.
- Central admission and class revision under readiness ON take stage mutex, catalog shared, stage/season/country row locks if priced, registration mutex and cycle state. Registration class eligibility, class cap, tariff and fee state are then read in ReadCommitted, not a pre-wait snapshot. Global catalog writers do not acquire a stage or registration mutex or update related Stage/Registration rows. Different stages can share the global reader lock. Global edits can wait for active admission transactions; measure contention before enabling.
- Readiness OFF stays default. LAN v1 has no fee checks/storage or shared catalog lock from its local admission. Existing legacy direct writers below are explicitly NOT solved by the normal ClassesService locks.

## Remaining activation blockers: direct writers outside normal admission
- ImportsService.prepareHistoricalXlsxImport (stageClass upsert activating class), ImportsService.commitImport (new registration/class writes).
- GlobalHistoricalImportService.ensureStage (stageClass upsert), historical-stage-resolution.reconcileDuplicate (stageClass upserts, registration and number stage move).
- HistoricalResultsService (registration creation, registrationClass upsert), BassRaceTextImportService (registrationClass update).
- CarMergeService / ProfileMergeService / AdminDeletionService (registration move/delete). Immutable fee FKs prevent some destructive operations but not every stale admission or live-cap conflict; provide explicit refusal or financial-aware atomic transition before enablement.
- Existing venue v1 reconciliation needs separate fee readiness check; no new v1 package may be authorized for a priced stage until the offline contract is complete.
- Explicit global catalog locks do not enforce direct SQL, historical imports or scripts by themselves. Do not apply generic gate-ON blanket historical import ban; require audited per-target routing/locking or fee-backed stage scope refusal. Non-fee archived import behavior is unchanged by this slice.

## Verification
146/146 focused unit tests; source + native fixture TypeScript exit 0; type-aware lint exit 0 (baseline warnings); the new two-connection PostgreSQL 18 lock fixture loaded and skipped, not actually executed. No production/push/activation.
