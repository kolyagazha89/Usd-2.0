# Subsequent regular national protocols: immutable bounded chain

Base: exact #939 head 5ef00cea957d40baef6bcd2a4f978fda45c741da,
181 staged migrations. Migration 182: 20270101002000_country_subsequent_official_protocol_publication.
Internal source and review only. No route, production configuration, main merge,
activation, legal approval or invented sporting policy.

The first and second receipt domains remain immutable and unchanged. The new
subsequent domain includes ordinal 3–32, exact predecessor operation/digest,
history-prefix digest, all immutable result/measurement/admission references,
actor, policy/release/legal pins and record transitions. The verifier derives
all earlier transitions independently from verified historical measurements and
results, never assuming the last stage's winners are all-time record holders.
Every issued Record, including demoted rows, must exist and current flags must
match reconstructed winners. Missing, extra, detached, manual, cross-stage or
repeated identities, mixed units, ties, wrong ordinals/predecessors, finals,
BassRace and stale digest hold. Bounds: 32 publications, 100 results per stage,
1000 history rows and 100 classes overall. No silent truncation.

Only regular national DB/MPS stages with no ties are supported. Actual metadata
must be REGULAR (the established metadata-null representation counts as REGULAR);
OPENING, WINTER_CUP and FINAL hold. The shared first/second preparation and replay
also enforce this same rule; migration 182 strengthens future raw appends
without rewriting existing receipts. Existing unsupported history holds.

The internal preview and writer have their own default-OFF release/approved
policy pins and current authenticated country partner grant. Commands bind head,
ordinal, stage revision, policy/legal and plan/history digests. Native append
consumes the exact pending receipt at terminal Stage update, and the deferred
graph checks all preserved Results, Records and predecessor evidence atomically.
A failure rolls back the full operation. Raw journal operation UUIDs share the
first/second/N namespace; v4 shape and ASCII IDs are checked. SQL independently
checks the history-prefix digest and graph structure; TS independently checks
the application policy pins, immutable candidate/admission/assignment hashes
and audits. Privileged arbitrary SQL is not proof of approved legal policy.

Exact command replay is supported for the current N head with the same current
grant and policy. Old first/second and superseded N writer paths intentionally
hold rather than claim outdated current records; separate internal historical
acknowledgment verifies the original command and immutable receipt against the
whole present chain and same current grant. No historical receipt is rewritten.
The terminal calendar proof reads the N journal, not the writer. Non-head read
uses a bounded predecessor walk. Actor erasure for N is explicitly held because
the actor identifier is hashed and immutable; no silent anonymization is claimed.
Native retention includes Stage metadata/pointers and stale-snapshot TRUNCATE
guards for the retained graph. TRUNCATE requires READ COMMITTED and NOWAIT
journal fences; ordinary mutation and registration flows are not broadened.

Current proofs use conservative existing broad NOWAIT graph fences. Before
mounting, narrower scope locking, representative load tests and batch/caching
proof are still needed: a calendar page may make O(N²) predecessor reads within
the bounded 32-stage chain. No production query measurements are claimed.
Cancelled registration exclusion, correction/rerank, erasure lifecycle,
international final, BassRace and offline reconciliation require separate
reviewed policy and provenance; do not activate this branch without those gates.

## Verification

Disposable PostgreSQL 18.7 clone of exact 181, applying 182; two independent
fixtures with USD_COUNTRY_SECOND_OFFICIAL_RETAIN_CREATE_TEST=0 and 1, each with
USD_COUNTRY_FIRST_OFFICIAL_PROTOCOL_TEST=1,
USD_COUNTRY_SECOND_OFFICIAL_PREPARATION_TEST=1,
USD_COUNTRY_SECOND_OFFICIAL_WRITER_TEST=1,
USD_COUNTRY_NEXT_OFFICIAL_PREPARATION_TEST=1,
USD_COUNTRY_NEXT_OFFICIAL_WRITER_TEST=1 and TZ=UTC.
Run npm run test:e2e -- --runInBand country-first-official-protocol.e2e-spec.ts
with DATABASE_URL pointing only to the disposable fixture.

The fixtures execute actual calendar registration, in-person payment, judge
inspection, measurement and publication for four stages. Volume scenarios
exercise first/second retention and creation, third supersession of either
prior winner, fourth retain and create, exact SQL/TS prefix agreement, rollback,
replay and historical review, cross-journal UUID rejection, coherent malformed
UUID receipt rejection, metadata race protection, and distinct fourth actor
erasure hold. The latest guard checks a stale RepeatableRead snapshot from
before first publication cannot truncate RegistrationClassInspection after
commit, nor can a fresh ReadCommitted destructive command.

Targeted unit suite: country-official-protocol-chain.spec.ts,
country-subsequent-official-preparation.spec.ts,
country-partner-stage-registration-proof.spec.ts,
country-second-official-protocol-receipt.spec.ts,
scoped-public-read-preview.spec.ts. Native and product TS evidence accompanies
the frozen source. No binding of the writer to any runtime controller.
