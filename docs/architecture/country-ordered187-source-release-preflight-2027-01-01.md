# Exact ordered country source review: 184 → 187

This optional, offline source-identification utility does not authorize or
perform a migration, production release, automatic combined rollout, feature
activation, correction publication, title reassignment, or identity erasure.
It does not replace deployed retention, backups, restore rehearsal, CI,
independent review, artifact signing or production checks.

The immutable predecessor is exact 184, canonical row digest
`e6735b126f2fc44b2b78ff1bb6b57d9e7f0807956a808c1dca919c1345066541`.
Three ordered complex additions are pinned by name, mode 100644, Git blob
SHA-1 and SQL byte SHA-256; every intermediate source prefix is checked:

| Count | Migration | Ordered source prefix SHA-256 |
| --- | --- | --- |
| 185 | `20270101005000_country_official_correction_revision` | `6baa393e64df7f853b873d4b3cabce92c7233be1cfad0ddc3d5edff10d09bd0c` |
| 186 | `20270101006000_country_title_provenance` | `f6098dcbde3182cec08db6c7a7ce2b99bbaf8acd465eb0e71b49075ca3b391d3` |
| 187 | `20270101007000_athlete_registration_representation_receipt` | `eb191d3c81a5d29f1f88b33d9d7d46c43c9703c25bcd5552e6a1b0e66200023d` |

The distinct native JSON inventory (name and byte SHA only) is
`737f272cc400af3e44ba655bdfab3bc7d6b7e55f7d93ef5b2281efe7f66a1303`.
The predecessor helper 184 is loaded only from its existing pinned exact
bytes; this enforces its complete transitive 183 and original source proof.
Prior source-only helpers and actual runtime gates remain unchanged.

Prisma schema: exact old
`8e7096fea22626fe9c2490c4f1138e7bfaed43ace73d3d572e0a4f00fe2dcc0a`;
exact new `0dd944147045d02e9f95f5c45843af3a84ac22b3ba8f1b39083038ddc20c45cd`.
Prisma config, production seed, test seed and migration lock remain pinned
unchanged. Unexpected files (including temporary patch backup files), links,
mode changes, modified old SQL, extra/reordered/missing suffix SQL and helper
tampering are refused. General additive parser still refuses all three
complex additions.

Optional normalized 154→187 checkpoint input is untrusted external JSON.
The exact 154→184 comparison is inherited from the pinned helper; each new
checkpoint requires known complete sets, unchanged prior records including
audit pair, known checksums, strict booleans and valid digest shape. A shape
match is not authenticity, production state, a restore result or authority.

Run on explicit clean source exports or checkouts:

```sh
python3 -B deploy/home-pc/country-ordered187-source-preflight.py OLD_BACKEND NEW_BACKEND
USD_ORDERED187_OLD_BACKEND=OLD_BACKEND USD_ORDERED187_NEW_BACKEND=NEW_BACKEND \
  python3 -B deploy/home-pc/test-country-ordered187-source-preflight.py -v
```

All reports leave runtime/production/release/activation/rollback authority
false. Schema pair and external normalized-history shape consistency are
separate and do not imply any of those statuses.
