# Exact country release source evidence 188 → 189

The optional source-only reviewer, `deploy/home-pc/country-ordered189-source-preflight.py`, accepts the exact previously reviewed 188-migration backend and a candidate containing precisely one additional SQL-only guard migration. It performs no SQL, network access, deployment, history repair or production authorization and is not connected to the operational release gate.

- Prior 188 source helper pinned byte-for-byte, 8892 bytes, SHA-256 `d137df3895e94a78ae21d60f0f27cf85cd06502cb20cc70c0a6905535906531e`. Its existing transitive earlier helpers remain unchanged.
- Exact predecessor canonical migration row inventory: `f2f25aa0d9c8bd2c6c495cb89db7517f8a546cc447146b57e53db2112f6b72a8`.
- Exact candidate canonical migration row inventory: `46dbdf948f55962e5209af653d529cb60ed7d77e2888ff9c846df02fcf0aab02`.
- Exact native ordered candidate inventory (name and SQL SHA-256): `0fa174081ee8ac92392df43bb2a2fac1e51c78aa51b2b4d4bd0381db8fa916ef`.
- Migration 189: `20270101009000_country_sanction_result_alias_guard`, Git mode 100644, Git blob `bd3671efc8458ed233705dea50dd345c69c64145`, SQL SHA-256 `fceb0fc5abbb617d3372c996064982c05d6194d6443d04d73899d2031c4dda6a`. Complex review required. The ordinary additive parser refuses it.
- Schema on both ends is exactly `0dd944147045d02e9f95f5c45843af3a84ac22b3ba8f1b39083038ddc20c45cd`; config, seeds (including test seed), migration lock and all earlier SQL are unchanged.

Run with two independently selected local source snapshots:

```bash
python3 deploy/home-pc/country-ordered189-source-preflight.py /reviewed-188/backend /candidate-189/backend
USD_ORDERED189_OLD_BACKEND=/reviewed-188/backend \
USD_ORDERED189_NEW_BACKEND=/candidate-189/backend \
python3 deploy/home-pc/test-country-ordered189-source-preflight.py -v
```

The optional `--normalized-history` input is an untrusted external 154→189 checkpoint map. It is admitted only as a **shape-consistent** source-review artifact; all preceding exact history constraints remain, the single final row is append-only, the historic rolled-back audit row and corresponding successful history remain immutable, each previous normalized row remains exactly unchanged, strict booleans are not numbers, and no fabricated checksum/history proof is considered authoritative.

A successful report sets source review and exact schema companion verification, optionally external history shape consistency, but still has all deployment/activation/authorization flags false. It does not attest production Prisma rows, restore rehearsal, image compatibility, prior migration 168 actual retirement, writer rollback boundary or deployed stage authority. Those remain independent real release prerequisites. No authorization to merge or run live migrations implied.
