# Studio community feed — next implementation after registry authority

Status: technical handoff, not implemented or released. Owner decision 25.12.2026: nationwide self-service studios, portfolio and social interaction. Do not start a parallel authoritative source or remove old limits before canonical writer cutover. No changes to sport, invoicing, provider flags or historic records.

## Identity and follow model

- Reuse the existing community/garage follow API pattern (idempotent GET/PUT/DELETE) and UI patterns, but not the unrelated tables. Use an explicit `StudioFollow(userId,applicationId)` composite primary key and FK/cascade, indexed on studio/application. Stable approved app ID and exact partner ID are required. No index-derived legacy project alias as durable identity. Reuse UUID work identity after migration; preserve current routes and legacy aliases.
- Separate a user's private work bookmarks from existing public reactions. No public follower list. Unfollow/remove own bookmark must remain possible if target is hidden, without returning hidden metadata.
- Every write checks current authenticated account, role, confirmed publication/source, feature control and LAN restriction; no generic staff role bypass. Read and write lock order must be shared with registry. Account deletion, owner hide, reviews, archives and suspension must not leak content.

## Bounded public work reading

- Derive a narrow work-ID/sort index from the canonical studio registry: no duplicate article bodies, contact details, untrusted upload metadata or ACL. Store an immutable first-published timestamp only when first publication really occurs. Existing unknown historical dates remain NULL with deterministic tie-breaker; do not fabricate date from migration or updatedAt. Reorder/edit/restore/retry does not create new identity or timestamp.
- Cursor scoped to filters/mode/as-of, deterministic ordered key on dated bucket, publication time descending, studio ID and UUID. Bounded page and candidate scan, no deep offsets or all-registry scan. Revalidate exact canonical source and sanitization inside same database snapshot; do not use stale JSON fallback after activation. Candidate row alone never proves publication.
- Filter by current approved studio city/services; use existing normalized semantics. Return short safe summaries and media references through gallery ACL, query reactions/counts in bounded batches. Direct profile/work, list, cached results and media must respect current owner/admin visibility and feature flags.
- Add a dedicated Studio feed tab to existing community UI, separate public/all and current-user following. Existing Garage, teams and sport semantics unchanged. Start with current approved UUID works; document any legacy unmapped identities instead of silently constructing a false identity.

## Notifications and moderation

- Reuse existing durable push outbox worker, but not bulk fan-out in a single transaction. Add explicit default-off studio-community preference; do not interpret consent to announcements as consent to social notifications.
- Reply notification: single legitimate recipient, no self, stable event key, generic preview and refreshed publication/recipient/opt-in checks before send. Publication notification fan-out uses bounded durable keyset batches with per-recipient dedup and current subscriptions; no historical push replay.
- Strict server-derived internal links; do not widen login/redirect or service worker allowlists without tests. Hidden/unfollowed/disabled/deleted targets skip (transient failure retry), no leaking titles or personal data in previews. Real transport stays disabled in tests.

## Acceptance

- PostgreSQL 18 synthetic 1000+ studios, distinct/deduplicated legacy aliases, active authority switch and source-write guard, pagination under equal timestamps and concurrent insertion/hide, forged cursors, bounded query/payload, account erasure, repeated likes vs favorites/follows, custom roles and LAN.
- Existing approved works and IDs preserved, no old writer fallback after cutover, no production activation until compatible reader floor, fresh backup and verified restore.
- Chromium and WebKit 320–1920: create/approve/profile → publish article/photos → feed/filters/follow → replies and hide; retry, empty, network, Back, focus; real iPhone separately. Push simulation rechecks state at lease, opt-out, concurrent updates, retries/dedup and no historical sends.
