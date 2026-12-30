# Exact country judge-inspection schema candidate (HOLD)

This is a distinct source-review profile for the candidate 165-migration tree.
It is not the previous 163/164 reviewed bundle and it does not install a
controller, execute SQL, authorize a release, turn on a country, or authorize a
judge. No production configuration or ordinary migration parser is changed.
The old exact 9- and 10-file verifiers remain unchanged and refuse the full
165-migration tree. Do not select one of them by truncating the actual candidate.

## Immutable source identity

- Exact suffix: the independently pinned 10 SQL files in the prior reviewed
  active-read profile plus `20261231103000_regional_judge_vehicle_inspection_authority`.
- Eleventh migration: mode 100644, 6824 raw bytes, Git blob
  `306ef2ee64ebdeb1958532499b95985f1572be5f`; SHA-256
  `8eff04607178b03c582f5266b039663494c101be8ee712951b98317f568a4ede`.
- Historical 154-file set, order, modes, exact blobs, bytes and migration lock
  remain bound by the existing nine-file profile. The ten-file implementation
  is loaded only after exact hash verification and itself verifies the nine-file
  implementation. No dynamic profile selection from a filename or environment.
- Allowed explicit source modes: 154→165 (all eleven) or 164→165 only
  (`--after-ten`; all ten predecessor files must independently match exact
  reviewed history). No 163→165 or intermediate selection.

Offline local export review (not Git or production evidence):

```sh
python3 -B deploy/home-pc/country-judge-inspection-bundle-preflight.py /verified/154/migrations /candidate/165/migrations
python3 -B deploy/home-pc/country-judge-inspection-bundle-preflight.py --after-ten /verified/164/migrations /candidate/165/migrations
python3 -B deploy/home-pc/test-country-judge-inspection-bundle-preflight.py -v
```

All successful reports intentionally leave `live_apply`, `admit_release`,
`feature_activation`, production history, restored rehearsal and rollback
verification false. Exact Git evidence uses `git_snapshot` with authenticated
commit and tree identities from the existing trusted object reader. A source
checkout is not a trusted deployed revision. The ordinary additive gate is
expected to refuse the SQL because it contains nonstandard trigger/function
statements. Never bypass it by changing the parser, history, file permissions,
wrapping the migration, or selecting a subset.

## New SQL review and rollback implications

The migration adds a new enum/table, immutable/append/anti-TRUNCATE triggers,
unique operation generations and an AuditLog partial unique index. There is no
seed, backfill, User mode/role/grant mutation, active country change, session
write, inspection write, or data deletion. Its new ledger is empty at creation.
The partial unique index must be rehearsed against actual restored backup
contents; an existing duplicate operationId for the exact action would fail
index creation. Foreign keys to User preserve subject and actor semantics;
deletion requires the new transaction-local, matching subject erasure marker
and absence of the deleted User, so old application images cannot silently
erase/unlink authority records. Creation can occur only after a linked current
one-shot exact national stage JUDGE active-read receipt; the append trigger
locks User and binds generation and receipt evidence. Terminal revocation is
append-only, two generations only. No global access is implied. DB-owner
disabling triggers or manually setting privileged markers is outside runtime
authority and must never be treated as an operation path.

A tested additive database migration is not permission to enable inspection.
Before any release, retain all tables/triggers/indexes on application rollback;
never drop the new ledger to make older writers succeed. The preceding 164
scoped-aware application is the minimum new rollback candidate; any older
pre-scoped image is unacceptable after actual active authority. On rollback,
new inspection endpoints unavailable by design; the 164 deletion flow does
not know the new marker, so deletion involving judge ledger rows must fail
closed, with no silent partial erasure. If inspection was actually enabled in
a later independent rollout, rollback must first close writer/activation gates,
revoke or prove no outstanding authority, preserve receipts/audit/operations,
prove legacy inspection writers cannot gain scoped access, and explicitly
validate session/runtime restrictions. No claim is made here that a previous
164 image has actually been exercised against a restored production-like 165
snapshot.

## Remaining operational evidence (not done by this verifier)

Use the existing independently reviewed restored-backup rehearsal and an
operator-approved, exact-release controller path. Preserve the 154 original
history including the known historical rollback row byte identity; retain all
ten preceding rows unchanged in 164→165. Verify the full normalized history
before/after (successful exact checksums; no other new or changed rows), the
PR schema/config/seed/test fixture identities, the built application and image
digests, working fresh backup/restore and data invariants. Test API rollback and
legacy writers with all features disabled, old deletion fail-closed, index
uniqueness, exact stage/JUDGE binding, session revocation/expiry, receipts and
permission denial. Keep country creation/publication and judge feature gate
OFF; any real role/operation activation requires a different exact release,
user authorization and independent operational policy/rollback review. Never
infer actual host, judge, inspection policy, country enablement or live SQL
permission from these source proofs.

Previous profile source review results and the migration author's fresh
native 165 laboratory proof are separate from restored actual-production
evidence. The test scripts only exercise source exports/offline Git objects
and synthetic normalized history; they must not be used to fabricate an
operational history or produce a release approval.
