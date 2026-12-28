# USD Market #826: staged chronological integration after Studio #841

**Candidate only, no production apply or push.** Exact release basis from published main `fc80a81e9aadf204efd586481d784e51c527bb7e` (tree `f922376b7a9271b198a45e5ba3e464715b0610c2`); Market draft source `f45d579d20727455794ced6cbf31dd5dd8d5eb44`, locally reconstructed with seven exact GitHub blob checksums from prior exact tree `40f75a8ceec68037ac4be48b60baa85101628bc9`. GitHub PR #826 was still unmerged/draft and its exact f45d and three prior checkpoint commits had no `push` workflows, while previous evidence explicitly used disposable PostgreSQL fixtures and intercepted providers. Published production app/API were at `3a920f8b` before #841; neither Market head nor its migrations appeared in published main. **This is not proof of actual production `_prisma_migrations` history or every external persistent deployment.** No access to those histories was available. Before adopting this staged directory name map, operator must prove none of the old names were ever recorded in a persistent environment, and compare the actual source/history/checksums. If any are present or history cannot be proved, stop for separate reviewed remediation; never silently rename applied migrations, alter their bytes, set `migrate resolve`, or rewrite migration history.

## Why chronology is needed

The unmerged Market draft introduced 25 SQL files, 18 before the latest published Studio migration `20261226001000_studio_portfolio_feed`; the existing automatic gate correctly rejects historical insertions. One date prefix `20261225230000` was shared with Studio social feed but the path was distinct. This isolated integration moves only these 18 draft directories to the available interval immediately after `20261226001000`, preserving relative Market order and complete SQL byte hashes. The seven later Market names remain unchanged. No Studio or other published main migration is modified. References in the Market provider upgrade fixture, CI paths and relevant docs follow the explicit name map. The larger additive migration count does not authorize complex trigger/backfill SQL; both Market and Studio require actual history/backup and separate review; no production flags, credentials, payments or shipments activated.

## Exact SQL SHA-256 manifest

| Draft directory | Candidate directory | SHA-256 (unchanged bytes) |
| --- | --- | --- |
| `20261223120000_market_provider_test_attempt` | `20261226001100_market_provider_test_attempt` | `75481d1645d81496f150ec7e68c1ad781ff398b0c41a01c8955f2daa40c26cfa` |
| `20261224010000_market_provider_test_fulfillment` | `20261226001200_market_provider_test_fulfillment` | `ed0eee399dd9f3e3fb256301df96a0e4babd3a6162a85bd0e4918ee4c1c68463` |
| `20261224080000_market_shipping_profiles` | `20261226001300_market_shipping_profiles` | `61510ccb2b978d1be6785fefaca9b10b96e9e20d34592af80ba03667ef7a92f1` |
| `20261224083000_market_accepted_delivery_quote` | `20261226001400_market_accepted_delivery_quote` | `746f3a9374e72166c8217d08aaf196a292dc62071d8686f24010fcdf67073461` |
| `20261224090000_market_cdek_sandbox_shipment` | `20261226001500_market_cdek_sandbox_shipment` | `a98724bfe2649282d094d14028e0a70bd63445f5c4feec0ce3d4a80f401ec4df` |
| `20261224103000_market_provider_test_refund` | `20261226001600_market_provider_test_refund` | `7d4ae82879525cf8157ef8f41cac211a4afe4bbc0cd19482195118cd203179bc` |
| `20261224120000_market_cdek_sandbox_action` | `20261226001700_market_cdek_sandbox_action` | `4478f991ebf83ad9d2276333423997541ec970bc384e1f1e4a0cf94da8f56bf1` |
| `20261224190000_market_provider_physical_returns` | `20261226001800_market_provider_physical_returns` | `4eacd152a30b0cf3f095493c3fb2429ce94e0845c98026bf137fdd3c9721320d` |
| `20261225120000_market_provider_return_evidence` | `20261226001900_market_provider_return_evidence` | `106439d4b6b54b76bdae451ccd9ea8fe91c2043f55b461e0e89e66ce468a0342` |
| `20261225140000_market_provider_split_evidence` | `20261226002000_market_provider_split_evidence` | `d721e6dfdc830bccfed8b23189d182ea7edb9a04c7e99f2c4649f3dc671b849a` |
| `20261225153000_market_post_issue_test_intent` | `20261226002100_market_post_issue_test_intent` | `17c954f44786a7d7ee21b7aa31b9b56814bd2c177fa7fb68509e1d50f568868c` |
| `20261225160000_market_additional_partial_refund_intent` | `20261226002200_market_additional_partial_refund_intent` | `f2d03ecd98a9c258ea181c7dee872e9b2385ff3db720a5a0516401288f0d1f72` |
| `20261225170000_market_split_settlement_intent` | `20261226002300_market_split_settlement_intent` | `c224509f3e73efb3fdd44aa1158a4a7a1d51114e44c0a01631434527b814c9e3` |
| `20261225172000_market_global_receipt_scope_interlock` | `20261226002400_market_global_receipt_scope_interlock` | `3e824e233e7de16dce6249961e5ee52315f995fbdb54c949b26b4ffb2655984f` |
| `20261225175000_market_split_refund_intent` | `20261226002500_market_split_refund_intent` | `37d51f91117694de44ae5eb2a4881d8b6bc606ce1e3638c28d6732db350bab8a` |
| `20261225180000_market_return_disposition` | `20261226002600_market_return_disposition` | `17455ed46c5fef801ee4798746ceb7c83d8b97f0b1b59898287f47a3155da3d0` |
| `20261225190000_market_cdek_test_handover` | `20261226002700_market_cdek_test_handover` | `5100739406089e9d91afedf9ac0ed55a6ac98ac98d99e1c2613098ad47309077` |
| `20261225230000_market_stock_writeoff_documents` | `20261226002800_market_stock_writeoff_documents` | `63ba565988ea5f853a2f31736eddedc4996111ccfb38f039d97ef469726d7d88` |
| `20261226020000_market_commercial_order_core` | `20261226020000_market_commercial_order_core` | `7acf9e55b712f6eda67aa8a55b97cf6abbee63388eede01e531bb1be57077503` |
| `20261226030000_market_unit_marking_foundation` | `20261226030000_market_unit_marking_foundation` | `414a042ff26e6d34e29a80b1322510efe65751d48e4055b036d2365fd4994aaa` |
| `20261226040000_market_commercial_delivery_draft` | `20261226040000_market_commercial_delivery_draft` | `85ba5b4306db8a1c918e46aa64682efc925fdfeb22c3325bcb34260f75ddf279` |
| `20261226050000_market_commercial_fulfillment` | `20261226050000_market_commercial_fulfillment` | `c6b550cbf790d434d628b0bfa965fef3441fb8a6448f699c25b801f3f6178de5` |
| `20261226060000_market_commercial_refund` | `20261226060000_market_commercial_refund` | `ad73a09e09923f5dbb90a06741cd9390513e896617789c15da18bd39a6266499` |
| `20261226070000_market_commercial_cdek_custody` | `20261226070000_market_commercial_cdek_custody` | `2d8692dd878a1e92f9915765f40ae575ed0e124e06b4c255035de4796300cabd` |
| `20261226100000_market_marked_sale_check` | `20261226100000_market_marked_sale_check` | `fcef417553a0a0f8411a0b20c3bb1a45aa71f98b105687bab0756db88e45d5c8` |

## Technical blockers remaining

- Review exact candidate 125→150 on populated disposable PostgreSQL 18, old rows and full history fingerprint, Studio and Market synthetic tests.
- Verify exact signed main, actual live history and backup with independent restored copy, both rollback floors.
- Independently approved fiscal/merchant/CDEK contracts, full post-issue evidence-to-ledger, marked per-unit retail, partial physical issue and physical acceptance remain separate from this integration.

## Isolated acceptance on 26.12.2026

- Exact published predecessor source manifest: 125 names and complete SHA-256 map matched `_prisma_migrations`. Combined candidate schema validated with Prisma.
- Native PostgreSQL 18.7, fresh UTF8 cluster on loopback only. Seeded historical Studio applications, catalogue/registry/feed/comments and legacy Market inventory, held order and checkout. Exact Prisma 125→150 applied without changing any of the **127 pre-existing public application tables** (17 populated): original-column row multiset hashes, row multiplicity and relation/column identity stayed identical. Every original complete Prisma history row and checksum stayed identical; all new exact names and SQL checksums matched. New commercial ledger empty; canonical portfolio remained dormant. Normal replay had no additional migrations and fingerprints remained unchanged.
- Existing provider upgrade regression with chronological names passed nine native PG18 checkpoints on another empty fixture database: legacy order/payment, linked return, multiple-stage split and additional refund, receipt reservation interlock, disposition and carrier handover; rows/filenodes preserved and replay clean.
- Combined Prisma client generation and backend TypeScript `--noEmit` passed; six focused shared guard/settings/Studio/Market suites passed **118/118**.
- Separate initial synthetic fixture with SQL_ASCII correctly refused Unicode normalization in Studio backfill; failed cluster was not reconciled. A new UTF8 synthetic cluster was used. Actual host `server_encoding=UTF8` must be checked before approval. These tests are not evidence of a restored real archive, actual provider contract, persistent environment history, production Docker rollout, or feature activation.
