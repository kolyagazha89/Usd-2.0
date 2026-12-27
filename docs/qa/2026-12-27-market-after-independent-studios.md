# Market after independent Studios — integrated candidate

Scope: merge the reviewed #847 Market stack `fed760e208076567644d175f695295637e65b9ed` and the owner-approved grouped navigation from #849 (base history retained). No live operation, provider payment, delivery order, environment flag or production deployment changes. Canonical public shop remains `/market`.

- The overlapping navigation access type now represents both studio publication and independently admitted commercial storefront; a grouped-menu link inherits the same fail-closed commercial authority and CMS visibility. Both existing navigation test blocks are retained and explicitly exercise the new header helper for the Market gate.
- The combined browser workflow retains the grouped navigation matrix and Market commercial storefront, operator, stock and financial scenario shards. Browser fixture-only changes from Market remain in the common candidate test.
- The indexed backend is byte-identical to #847, including Prisma schema and all SQL migrations. No new or renamed SQL files are introduced by this integration (152 total migrations, 27 additions relative to the live Studios baseline).
- The earlier reviewed Market PG18.7 semantic upgrade profile (independent reviewed-complex agent, exact same Prisma bytes) established 125→152, 127 original application relations preserved, 53 new tables and 30 enabled triggers. This is synthetic proof, not a production rehearsal or approval.

## Reproduced local checks on the combined tree

- Fresh PostgreSQL 18 synthetic database: all 152 migrations applied successfully, Prisma generate and Nest production build passed.
- Native PostgreSQL 18 real service fixtures on isolated UTC databases: commercial core (last-unit races, ownership, price/variant checks, expiry, provider exactly-once and documentary gates); marking (custody/receipt races); fulfillment (partial-package projection, full-settlement, live USD ID, GET-only recovery); refunds (authenticated ADMIN HTTP, custody/fiscal reconciliation); external full refund (atomic durable ledger/receipt, concurrent replay and disposition). All five passed. An initial run intentionally failed closed because the local cluster defaulted to CET; repeated on the required UTC fixture cluster with no application/test edits.
- Frontend full unit suite: 1275/1275; TypeScript/Vite, static routes and offline worker build passed. Public entry gzip CSS 50,332 bytes and JS 136,002 bytes.
- Chromium and WebKit storefront and stock-entry browser fixtures at 390 and 1440 widths: six storefront and four stock/sandbox scenarios in each engine passed; intercepted synthetic endpoints only. No real merchant/provider call.
- GitHub CI must pass on the final exact head before any main integration. A separate reviewed complex-migration release plan/admission and actual production backup/rehearsal are required; external merchant configuration and user authorization remain outside this candidate.
