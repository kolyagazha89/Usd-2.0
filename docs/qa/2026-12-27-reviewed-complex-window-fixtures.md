# Reviewed complex migration: reusable fixture-tested preparation and window

Basis: #843 protocol 3, exact-source design from #842, successfully operated one-off Studio #841.

## What is executable in this PR

- `reviewed-complex-plan.py`: generic exact old/new local immutable Git objects, append-only complete ordered manifest, unchanged historical SQL/config/lock/seeds, exact current main, fixed OCI repositories and immutable digest inputs. Independent Ed25519 **plan-only** signature optionally verified. It never writes, applies SQL, trusts CI by itself or treats old blocked status as evidence. Strict additive automation remains unchanged.
- `reviewed-complex-window.py`: importable single-window lifecycle with an explicitly **disposable-fixture-only adapter gate**. It checks independently verified conditional permit before expensive preparation, preflights lab readiness before downtime, then revalidates the source, uses a durable and one-use journal, quiesces, binds fresh backup/rehearsal/rollback proof to the exact baseline, rechecks before SQL, marks APPLYING durably before mutation, checks DB before pin promotion and application acceptance. Pre-mutation failure resumes original writers; after mutation, uncertainty remains RECOVERY_REQUIRED and a subsequent different candidate cannot replay it. No arbitrary SQL/commands from a permit or a user-selectable adapter.
- The fixture uses explicit signed Ed25519 authorization rather than a second synchronous prompt in the maintenance window. Approval is bounded to exact plan digest, profile, nonce and time window; no expired status is consulted. Before mutation the approved window must still be valid. A production adapter must enforce database statement timeout separately, and must not kill rollback on an expired timer.
- No production entry point, installer, live approval writer, root state edits, quarantine clearing, or new timer.

## Actual verification

`python3 -B deploy/home-pc/test-reviewed-complex-plan.py -v`: **3/3** passed on synthetic Git objects and real OpenSSL Ed25519 signature. Historical rewrite/reorder, changed config, incomplete manifest, wrong OCI roots, invalid/expired signature scope refused.

`USD_PG18_NATIVE=<disposable PostgreSQL 18 native directory> python3 -B deploy/home-pc/test-reviewed-complex-window.py -v`: **9/9** passed locally on PostgreSQL **18.7**. The optional native fixture starts a new loopback-only PG cluster with a generated temporary directory; two synthetic databases receive an exact fixture row projection. The lab applies actual UPDATE backfill and trigger/function SQL, verifies old-writer compatibility, rejects a failed proof without mutating source, then a different independently signed nonce succeeds. Unit cases cover denial (no backup), missing lab (no downtime), safe abort/resume, bad proof, replay, post-SQL/APP failure durable recovery, and disabled production adapter. The local fixture's JSON row projection is deliberately **not** claimed as a real pg_dump/RustFS backup, physical independence, or production rollback test.

## Remaining production adapter work (required before any live use)

1. Owner-approved trusted profile for the exact Market transition, with SQL semantics, expected old-row preservation and permitted side effects, feature flags, old/new app ACL and rollback proof. Review immutable images, exact CI, old deployed revision and current main under the real deployment lock.
2. Factor the proven Studio topology/backup routines into an installed root-owned adapter: verify DB's full runtime identity and volume, stop and recheck all writers, verify independent approved physical copy of fresh pg_dump and RustFS with hash/read-back, start and validate isolated PG18 lab **before** downtime, rehearse exact backup and actual images/ACL/rollback. Do not copy production data into CI or a public cloud.
3. Bind the real durable protocol-3 mutation-intent/guard and lock, including all new SHA and ALREADY_CURRENT paths, with no clearance before application acceptance. The disposable journal is deliberately not the production journal and therefore cannot be installed or invoked as a live controller.
4. Implement exact operator authorization authority, tested adapter time budgets and controlled restore/rollback failure recovery, then independently review actual host choreography and approve installation. No auto resume of SQL after a partial unknown state; no generic bypass for triggers/backfills.

The fixture-tested core allows subsequent candidate-specific adapter work without new ad hoc control-flow and status expiry code. It does **not** claim readiness to execute Market SQL on the live database.
