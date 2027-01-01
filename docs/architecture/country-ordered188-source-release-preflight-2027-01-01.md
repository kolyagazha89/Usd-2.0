# Exact country release source evidence 187 → 188

The optional source-only reviewer, `deploy/home-pc/country-ordered188-source-preflight.py`, accepts the exact previously reviewed 187-migration backend and a candidate containing precisely one additional SQL-only guard migration. It performs no SQL, network access, deployment, history repair or production authorization and is not connected to the operational release gate.

- Prior 187 source helper pinned byte-for-byte, 9613 bytes, SHA-256 `11d761d74047582c9b2ecd5eed922cb5d5930222e4684ee7c613cc50bdf2732d`. Its existing transitive earlier helpers remain unchanged.
- Exact predecessor canonical migration row inventory: `eb191d3c81a5d29f1f88b33d9d7d46c43c9703c25bcd5552e6a1b0e66200023d`.
- Exact candidate canonical migration row inventory: `f2f25aa0d9c8bd2c6c495cb89db7517f8a546cc447146b57e53db2112f6b72a8`.
- Exact native ordered candidate inventory (name and SQL SHA-256): `986a705fc87e0623bd0dfc7e283170e833508ea141fc1a9e73860e9c3b1882f0`.
- Migration 188: `20270101008000_country_correction_alias_sanction_guard`, Git mode 100644, Git blob `6aba657ab8e06e5afd3f728b323fc2c6d26f7abb`, SQL SHA-256 `1443b5f69664e306cc9d03a890863543963d531bf9782845567d49bf4b2ef3da`. Complex review required. The ordinary additive parser refuses it.
- Schema on both ends is exactly `0dd944147045d02e9f95f5c45843af3a84ac22b3ba8f1b39083038ddc20c45cd`; config, seeds (including test seed), migration lock and all earlier SQL are unchanged.

Run with two independently selected local source snapshots:

```bash
python3 deploy/home-pc/country-ordered188-source-preflight.py /reviewed-187/backend /candidate-188/backend
USD_ORDERED188_OLD_BACKEND=/reviewed-187/backend \
USD_ORDERED188_NEW_BACKEND=/candidate-188/backend \
python3 deploy/home-pc/test-country-ordered188-source-preflight.py -v
```

The optional `--normalized-history` input is an untrusted external 154→188 checkpoint map. It is admitted only as a **shape-consistent** source-review artifact; all preceding exact history constraints remain, the single final row is append-only, the historic rolled-back audit row and corresponding successful history remain immutable, each previous normalized row remains exactly unchanged, strict booleans are not numbers, and no fabricated checksum/history proof is considered authoritative.

A successful report sets source review and exact schema companion verification, optionally external history shape consistency, but still has all deployment/activation/authorization flags false. It does not attest production Prisma rows, restore rehearsal, image compatibility, prior migration 168 actual retirement, writer rollback boundary or deployed stage authority. Those remain independent real release prerequisites. No authorization to merge or run live migrations implied.
