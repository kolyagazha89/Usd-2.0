# Exact combined judge and partner country migration source review (HOLD)

This new read-only source profile is distinct from previous exact 163/164 and
judge-only 165 source profiles. It never writes SQL, a live history, application
flags, permissions, stage, service configuration, or production state.

There are exactly four explicit modes; no predecessor is inferred:

| Mode | Required actual source predecessor | Required exact candidate |
| --- | --- | --- |
| isolated-partner-from-154 | historical 154 | 165 containing partner proposal, **not judge** |
| combined-from-154 | historical 154 | 166 containing judge then partner |
| combined-after-164 | exact ten-file 164 | 166 containing judge then partner |
| combined-after-judge-165 | exact judge-only 165 | 166 containing judge then partner |

The isolated 165 partner alternative is a native laboratory source candidate,
not a production-approved predecessor. The partner-alone 165 cannot be used
to admit the combined 166. Applying an earlier judge migration after the
later partner migration must never be treated as an approved historical path.
All prior migration modes, bytes, blob identity, historical set, lock,
reviewed profile hashes and audit rollback history remain fixed. All older
verifiers refuse the full 166 even though their tests can build a separately
validated exact prefix fixture to keep exercising their historic logic.

## Immutable partner SQL

- Path: `backend/prisma/migrations/20261231104000_partner_event_draft_proposal/migration.sql`
- Mode 100644, 18198 raw bytes, Git blob
  `b807ff3298fd4e3796fb2ee826553c6dcd1d0bac`
- SHA-256 `932e636840c623affab94fec5c6c55f99006d501cf162475df3f0198cc05fca1`.
- Combined order is exact 164, then
  `20261231103000_regional_judge_vehicle_inspection_authority`, then partner.
  The judge pin remains unchanged.
- The migration author verified the partner-only 165 laboratory migration and
  HTTP behavior. This is separate from fresh combined 166 native and actual
  restored-backup rehearsal, which remain obligatory before a real release.

Offline source export:

```sh
python3 -B deploy/home-pc/country-partner-proposal-bundle-preflight.py --mode combined-from-154 /verified/154/migrations /candidate/166/migrations
python3 -B deploy/home-pc/country-partner-proposal-bundle-preflight.py --mode combined-after-164 /verified/164/migrations /candidate/166/migrations
python3 -B deploy/home-pc/country-partner-proposal-bundle-preflight.py --mode combined-after-judge-165 /verified/judge-165/migrations /candidate/166/migrations
python3 -B deploy/home-pc/country-partner-proposal-bundle-preflight.py --mode isolated-partner-from-154 /verified/154/migrations /laboratory/partner-only-165/migrations
python3 -B deploy/home-pc/test-country-partner-proposal-bundle-preflight.py -v
```

All successful reports intentionally leave release admission, feature
activation, live apply, production history, restored rehearsal and prior
writer rollback proof false. Use exact commit/tree identity and trusted Git
object reader for authoritative source evidence. Off-line Git fixtures and
source exports do not establish production history. Ordinary additive gate
must continue rejecting the eleventh and twelfth complex SQL; do not bypass,
loosen parser, manipulate Prisma history, or use these scripts as a release
controller.

## New SQL and rollback invariants

Partner SQL adds empty authority, proposal and operation receipt tables,
enums, exact-scope/lineage/receipt/generation constraints, user/season/series
foreign keys, unique indexes, append/consume/anti-TRUNCATE triggers and
deferred create/edit completion proof. It does not update User mode, roles,
grants, sessions or existing Stage/registration/payment data. No partner
country gets enabled; no Stage is created or published by migration.
Only a current exact national partner read authority may qualify for a
separate future proposal authority, and proposals are not authoritative
calendar stages or publications. Runtime checked gates and exact policy/
release identities remain needed. The new tables protect original owner
and append-only operations; matching transaction-local User erasure marker
is required for authorized cascade/unlink. An old application unaware of the
new marker must fail closed instead of silently erasing or partly unlinking
partner records. Season/series deletion is restricted while dependent
proposals remain. Preserve new schema and receipts on rollback rather than
dropping constraints or ledgers. Existing production data should be unchanged
with all features off.

Combined proof requires the earlier judge migration's additive/empty-ledger
and AuditLog index invariants too. Verify combined application must compose
all erasure markers, rather than one feature replacing another; all old
legacy and scoped writers, cross-country actors, stale read/operation
receipts, terminal revocations, exact JUDGE/PARTNER capabilities and session
checks remain fail-closed. Old scoped-aware 164 is a possible rollback
candidate only after independent proof, not an already proved fallback.
For an incremental 165→166 release, the immediately preceding judge-aware
image must remain available and separately exercised. Never treat a
pre-scoped image as safe after any actual authority activation. Keep all
country/feature gates OFF until independent explicit activation approval.

Operational requirements: independently authenticated exact history before
and after (unchanged old row identities including historical rollback,
precise new checksums and completion), trusted candidate/rollback images,
fresh verified backups and native restored-data rehearsals, combined
schema/Prisma client compatibility, actual prior/new app rollback tests,
integrity/erasure and deferred receipt proof, and a distinct operator-
approved release/controller. Do not execute live SQL or enable rights on
the evidence from this source-only profile.
