# Studio authority: additive, dormant foundation

The nationwide directory projection serves bounded public pages. It is not a second editable copy. As of this stage, all legacy publication/approval limits are intentionally unchanged: the shared editorial registry remains the admission path, and old work/gallery/archive limits remain. No production activation is implemented or requested.

## Authority and compatibility

* Migration `20261225210000_studio_registry_authority` adds one dormant `StudioRegistry` row for each uniquely matched accepted owner studio. It copies complete JSONB without dropping unknown fields, changing IDs, touching existing comments/reactions, or rewriting the legacy table. The application still owns uploads and archive metadata; its existing identity remains the public studio ID.
* `StudioCatalogueReadSource` uses the existing projection for inactive/legacy studios. Once a row is active, only its canonical registry payload can serve current public reads. Owner cabinet, gallery, discussions, visibility, editorial reads and revisioned editorial writes follow the same authority. The old row is a preserved compatibility snapshot, **not** a second active writer.
* Active owner writes hold a shared source lock and an exclusive per-studio lock. An unrelated active studio can save concurrently; same-studio revision conflicts fail. Public discussion writes and publication changes serialize on the same authoritative studio. Generic CMS writes keep the legacy snapshot intact and edit the canonical row; unrelated editorial entries remain possible.
* Activation is deliberately not exposed through any route or deployment flag. The database guard prevents accidental activation, requires an exact unchanged unique source/accepted application, blocks active identity changes and legacy source overwrites/deletion, and prohibits reverting to stale authority. Dormant account deletion retains the existing cascade. Active deletion is explicitly blocked until a reviewed account-erasure path exists.

## Before any future cutover

The release/rollback floor must include every new-authority reader and writer. An old binary knows only the historical JSON and would read stale content after activation, even though its writes fail closed. Do not activate rows while an old binary can serve traffic or be deployed as rollback. Require a fully rehearsed, signed cutover, verification of all deployed readers, an active-account erasure policy, canonical admission of new studios independent of CMS partners, and bounded migration/backfill progress. Do not change the current 200-admission limit until the canonical admission path and compatible readers are ready.

The next source stage should separate published works/feed from profile JSON, migrate exact work IDs and aliases, preserve upload/archive ownership and historical discussion topics, and provide bounded published-only feed queries. The present stage does not claim uncapped works, new admissions, or nationwide write scalability.

## Rehearsal

The CI `Studio registry authority QA` performs a PG18 migration on a disposable, populated loopback database, checks unchanged canonical rows/filenodes and dormant deletion, then exercises the exact API against synthetic active and inactive records. Tests include 260+ historical studios, stable comments/likes/media/aliases, independent studio writes, same-studio stale revisions, foreign-owner ACL, profile/logo/visibility/work/archive/order operations, old-reader and paginated-reader compatibility, stale/unauthorized activation and stale legacy-writer rejection. The synthetic authority transition is test-only; the test database is never a production migration target.
