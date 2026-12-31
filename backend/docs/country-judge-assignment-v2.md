# Country judge assignment V2 (source candidate, default off)

Country partners now create and revoke direct judge assignments in their own
explicit national country/series or a specific canonical stage. There is no
central review/approval queue for a normal assignment. The permanent central
administrator can inspect a national roster and revoke a particular assignment
even if the regional modes are disabled.

The candidate is selected by an exact **public participant profile ID**, using
current publication consent and an active verified ordinary/V2 account. No
global user directory, email, phone, private account ID, role editor, or hidden
profile lookup is exposed. A roster hides public identity after consent is
withdrawn, but retains an opaque assignment ID for revocation. A candidate may
be assigned in several countries or stages independently. A country-wide
assignment is a separate scope, not an implicit escalation of a stage grant.

The grant transitions an ordinary eligible PARTICIPANT to SCOPED, never ADMIN
or a global custom role. Legacy V1 authority, draft and grant history are
intentionally incompatible; an explicit separate migration for existing V1
staff is required. Each grant/revoke uses the current assignment generation,
previous receipt and a unique operation UUID, records append-only evidence and
revokes refresh families in the same transaction. The last revoke does not
restore legacy RU authority. Existing assignments survive the departure of
the granting partner; a confirmed user erasure anonymizes the actor and retains
the assignment's durable digest, or removes the erased subject's assignments.

A judge chooses an **assignment UUID from their own current list**, not a
country or stage sent independently. National registry and exact stage/season
are revalidated on each calendar read; no legacy/RU or INT fallback.

## Runtime scope

This slice is roster + direct grant/revoke + real scoped **calendar read** only.
It does not grant registration, inspection, measurement, official results,
financial operations, offline export, website administration, or global role
access. The existing V1 inspection operation receipts bind immutable V1
calendar authority and a specific stage, and cannot be fabricated or treated
as V2 grants. Future V2 inspection/result routes must validate the exact
selected current assignment inside the mutation transaction and write their
own versioned receipts, with legal/financial/sport constraints and erasure.
Do not activate countries or event operations on the basis of this slice alone.

The partner routes inherit the explicit country-admin gate and additionally
require `USD_COUNTRY_JUDGE_ASSIGNMENTS_RELEASE=country-judge-assignments-v2`
with `USD_COUNTRY_JUDGE_ASSIGNMENTS_RELEASE_SHA` equal to image-owned exact
release metadata for grant/read. Judge calendar uses that V2 gate, not a
grantor's ongoing authority. Partner revoke remains available while the new
read/grant gate is off (provided their country-admin grant remains current).
Central emergency roster/revoke uses fresh central authority, independently
of both feature gates. LAN is denied.

## Verification and release

- Migration 20261231110000 is additive, no backfill or activation; follows the
  ordered 167→168→169→170→171 history (historical season retirement, measurement
  intake, country partner role, athlete country representation).
- Native opt-in test: `USD_COUNTRY_JUDGE_V2_TEST=1` with an **empty disposable
  PostgreSQL 18 loopback DB named usd_country_judge_v2_test**. It covers direct
  assignment, multiple countries, precise stage, privacy, gate/off revoke,
  V1 incompatibility, real CAS contention, rollback on audit failure, immutable
  history and actual confirmed actor/subject erasure.
- Keep source candidate default-disabled until final composed release CI,
  live-controller image/schema pin, restored migration rehearsal, and UI
  acceptance. No main merge or production rollout authorized by this document.
