# Exact Market #847 semantic rehearsal profile

**Draft only. No live SQL, no production adapter, no flags/payment/shipments enabled.**

This profile factors the business/database verification boundary for the forthcoming supervised Market release. It imports the existing reviewed protocol-3 snapshot/history/old-column fingerprint helper; the caller must supply a trusted, isolated DB adapter. It does not construct an image, execute migrations, modify Prisma history, promote schema pins or issue owner admission.

## Exact source binding

- Observed live release baseline: Studio #841 source `fc80a81e9aadf204efd586481d784e51c527bb7e`.
- Reviewed Market source candidate: #847 `fed760e208076567644d175f695295637e65b9ed`.
- Exact ordered complete migration manifest canonical SHA-256: old **674505ada7719ece3a0b6322a5371219edbae2c3cfc84697785f2a8a17663a7f** (125); new **f25b11855366cb1aedf441e0490f9b689d9ce4779b4b0bafa327d6ff73b8137f** (152). Final candidate actually adds **27**, not 25 (two subsequent commercial refund/marked-settlement migrations).
- Prisma schema SHA-256 old 3f6ff7f24a536d5b006377f2935f13190b019277944bbe3faed44a3decddf0b4; new 35808fa8393d5b0e5336564319eee173da4003929e7ec2630f9c522a630bced9.
- Config, lock and both seed files must be unchanged. The 18 former unmerged date aliases must not appear in the actual persisted history, including rolled-back attempts; no silent renames or repair. The existing protocol-3 exact historical rollback exception remains enforced.

A UI-only merge can move the final old/new commit SHA while leaving this fixed profile applicable; `manifests_from_plan` accepts only the exact manifest/schema/config/seed hashes. **The final commit/tree/CI/OCI digests and approval still must be newly pinned to the actual exact current main by the generic reviewer and a fresh permit.** Never use the original #847 digest/tag or an old approval to launch a different release. If SQL or Prisma bytes change, this profile must be independently reviewed and rerun against the final merged candidate; do not simply update hashes.

## Semantic gate

1. `manifests_from_plan(plan)` verifies full exact source manifest and config invariants. No data or SQL touched.
2. `capture_before(db,old,new)` checks exact historical database manifest and absence of candidate objects/old draft aliases, captures existing columns, table identities, original row multiset fingerprints, historical Prisma records (including the protocol-3 audited attempt), constraints and user triggers. Baseline is JSON-serializable; it contains private fingerprints only.
3. `verify_after(db,baseline,old,new)` checks exact 152 completed migrations and original history, original-table/column/row integrity using protocol-3 helper, exact additional relation and trigger set, unchanged historical constraints and triggers, no disabled candidate trigger/no unvalidated new constraint, and all 53 newly created commercial/provider tables empty. This blocks fabricated payment/fiscal/marked-stock operations during deployment. Existing historical legacy order/stock/return state remains unchanged in original columns.

The Market SQL includes 30 new trigger objects, financial/receipt immutability and return disposition guards, new provider evidence/marked settlement/commercial ledgers, and explicitly guarded new return attribution on the old `MarketSandboxReturn` table. Count is not a safety classification.

## Native test evidence

New disposable PostgreSQL **18.7** UTF8 cluster on loopback only. The source copy was reconstructed directly from #841 Git archive and 27 #847 files, each checked against the exact GitHub blob SHA; schema blob also verified. Prisma CLI ran the exact 125 predecessor migrations, then the 27 successor migrations, on a populated synthetic fixture containing old Market SKU/product, inventory, paid legacy order, line, checkout, payment event, return, user and Studio application. Verified:

- 152 exact completed migrations; all **127** pre-existing application relations, original row values/multiplicity, relation/column identity, previous constraints/triggers and original history stay unchanged.
- **53** new tables empty, **30** exact enabled new triggers, all new constraints validated.
- Exact candidate executed end-to-end using the reusable fixture state machine: independently signed Ed25519 permit, source baseline, disposable lab database physically cloned via TEMPLATE, exact migrations and semantic verification in the lab, old SQL write/rollback probe, final source baseline recheck, durable apply journal, identical migrations on the source fixture, post-apply checks, same old SQL write/rollback probe, fixture pin and acceptance. Result APP_ACCEPTED. This is a local synthetic database clone, not a pg_dump/RustFS backup, isolated production host, actual app image switch or provider test.
- Replay of Prisma deploy clean, same fingerprints.
- Disabled return-disposition trigger and modified old inventory row each fail the proof.
- Serialized baseline roundtrip passes; changed Prisma schema fails plan binding; hypothetical UI-only SHA movement with identical source manifests passes.

Actual test invocation:

```sh
USD_PG18_NATIVE=/path/to/native-pg18 \
USD_MARKET_REVIEW_SOURCE=/path/to/disposable-migration-copies \
python3 -B deploy/home-pc/test-reviewed-market-profile.py -v
```

Source directory must contain `backend/` (old Prisma files) and `candidate/` (exact new Prisma files), each with `prisma7.config.ts` and independently installed compatible Prisma 7 CLI. Test provisions a unique temporary cluster/database; never accepts a production connection string. Ordinary CI skips this optional native profile when these synthetic sources/tools are absent.

## Required actual live-run evidence (not supplied here)

- Exact current main and signed immutable built API/frontend, all CI, source hashes and fully reviewed owner scope for actual final commit. Production history exact 125 + prior audited rolled-back attempt, no former pending aliases anywhere persistent.
- Preflight on healthy actual host; isolated lab ready and independent approved physical storage policy, verified fresh coordinated PostgreSQL pg_dump + RustFS copy/read-back while all writers are stopped; actual signed application images, real archive restore and rollback/ACL proof, test external dispatch blocked.
- Host adapter under existing root-exclusive deploy lock binds this profile to the real protocol-3 durable intent/guard, actual DB system identifier/OID/volume, fresh evidence, owner approval and exact application switch, no SQL replay/guard clearing upon uncertainty. The reusable fixture lifecycle from this stack is intentionally not a production entry point.
- Separate approval and configuration remain necessary for real Sber/YooKassa, CDEK, fiscal service, marking and commercial issue. These synthetic structural checks don't certify provider contracts or user-visible production functionality.
