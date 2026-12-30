# Central review of partner event proposals — implementation contract, HOLD

This is a separate follow-on to the exact combined 166 migration candidate.
Do not alter either pinned migration, activate real country/partner authority,
turn on a production gate, or create a live Stage during this design work.

## Existing contracts and immediate blocker

- `backend/src/competition-contexts/partner-event-draft.ts` creates immutable
  proposal receipts and a single current proposal head for the owner's exact
  enabled NATIONAL country/series and ACTIVE season. No Stage is created.
  Partner authority is a current scoped calendar/HOLD/draft binding and a
  second proposal-specific grant. Proposal revisions are capped at 256;
  ownership, authority, season, series and host never change.
- `scoped-stage-draft.ts:createScopedStageDraft` intentionally creates a
  DRAFT only in **disabled** NATIONAL country/series, inactive DRAFT season.
  It cannot be reused unmodified for enabled active partner seasons. Its
  gate is `POST_CONTRACT_ROLLBACK_RETIRED_V1`, independent from partner gate.
  Never change those predicates to a broad OR or invoke its service in a
  separate transaction as a workaround.
- `scoped-stage-draft-edit.ts` verifies original exact creation/audit lineage
  and disabled registry/season. It likewise must not be silently broadened.
  Converted active-season Stage initially has no edit/publication capability.
- Existing `requireScopedSeasonYearContract` checks actual table/index
  semantics under a Season table lock; existing schema still carries the
  global Season.year unique contract. Full same-year active national launch
  requires separately reviewed contract retirement, preceding old image
  rollback proof and exact operator gate. Synthetic active national source/
  native may use a different year but must not waive this live gate.
- Stage numbering is the existing advisory mutex
  `lockStageSeason(tx, seasonId)` (namespace usd-stage-number). Preserve
  unique (seasonId,stageNumber), max over all rows incl deleted; no reuse.
  Natural duplicate name+city+host+civil-day includes archived rows.
- Existing Stage date is a civil timestamp without timezone: UTC text
  canonical noon (date + T12:00:00.000Z), no startsAt or timezone.
  `readScopedStageStamp` verifies physical date and timestamptz updatedAt
  without Prisma timezone offset assumptions.

## New product behavior and explicit scope

Central admin sees a separate "Заявки на этапы" review queue grouped by exact
country/series/season, with pending/accepted/rejected status, proposal name,
city, calendar day, revision, owner profile ID (no private contact data),
reason and linked Stage for a completed decision. Filter country + season
explicitly; no RU/INT or default-country fallback. Stable bounded cursor
pagination (max 50, cursor bound to exact filter), newest updated revision
first; include server freshness/reviewability reason. Read-only queue and
detail remain available when write gate is off for already-existing proposals;
all reads still require fresh central ADMIN, no custom/global-legacy role
claim substitution, session-family and expiry validation, no-store.
Do not invent an unread count/notification backend or send external notices.
Admin UI depicts proposed name/date (not official event), owner, exact
current revision, blocked conditions, and two explicit buttons. Review is
terminal and immutable. No bulk approval, auto-approval, proposal-to-stage
sync, assignment or publishing; editing after review blocked. Rejection
requires a bounded normalized reason, approval has optional bounded reason.
No admin override of proposal fields during approval: request changed proposal
from partner before any terminal decision. Rejected proposal remains historical;
a separate new proposal with changed details is possible only under existing
duplicate rules; no hidden reopen.

Partner owner receives only own proposal + terminal status/optional Stage
link, no reviewer identity/private reason unless explicitly defined by product;
a concise user-visible rejection reason is intended and must not contain
internal private data. Do not promise to publish. Pending remains editable
by current partner; terminal status causes edit 409 and no buttons. Partner
authority revocation disables new edits and approvals, not central read/
rejection of historical proposals. No active authority may be created by
review. Approval requires current proposal authority, upstream calendar/
HOLD/draft bindings, exact scope and active season independently verified.
If authority vanished, scope changed, proposal revoked, or season disabled,
approval fails closed; explicit rejection may still close known exact
historical proposal with no Stage creation. User privacy erasure removes
proposal and review, not the independently central-created draft Stage.

## Separate additive SQL migration and schema (167 candidate, not written)

Introduce immutable `PartnerEventDraftReview` with:
- operationId UUID PK (global review UUID), proposalId UUID UNIQUE NOT NULL;
- ownerId TEXT NOT NULL (same immutable proposal owner, FK User CASCADE);
  reviewerId TEXT NULL (FK User SET NULL; required on initial insert);
- decision enum exactly APPROVED_DRAFT / REJECTED;
- expected proposal revision, generation and receipt SHA256; exact
  proposal authorityOperationId, seasonId, countryCode, seriesCode, scope
  year, date/name/city digest (do not duplicate private free text);
- normalized bounded public reason, request SHA256, receipt SHA256, exact
  activation/review release SHA, createdAt TIMESTAMPTZ(3);
- optional StageId TEXT UNIQUE and canonical Stage creation stamp/stageNumber
  for APPROVED_DRAFT only. REJECTED requires all Stage fields NULL.
  StageId FK ON DELETE RESTRICT, DEFERRABLE INITIALLY DEFERRED so new UUID
  may be reserved before inserting Stage in same transaction.
  proposalId FK CASCADE, not a way to delete live review while owner remains.

A BEFORE INSERT trigger independently requires current central legacy ADMIN
reviewer, live owner, exact proposal row/receipt and scope, valid terminal
decision (unique proposal), and for approval a current partner authority,
calendar marker + live HOLD/draft + no grants, enabled exact national registry,
active season/civil-year and **candidate Stage id not yet present**.
Use User lock before proposal lock; avoid acquiring locks in conflicting
order. Review insert must precede Stage insert; deferred constraint trigger
checks one exact new Stage exists before commit, same series/season/host,
server-assigned technical number, canonical noon/date, canonical name/city,
status DRAFT, no deletion/registration/schedule/publish/final/classes,
all optional operational fields/notice baseline NULL/default. Never bind an
existing Stage or accept client Stage id. A direct Stage row unrelated to
review is not created by this module; generic Stage write routes remain
unchanged and non-RU deny as before.

Add separate BEFORE INSERT guard to PartnerEventDraftOperation to deny
new operation receipt for terminal-reviewed proposal (including an old 166
application which lacks review logic). Existing partner operation guard
already serializes owner/tail; this guard must participate in that lock
order and require that terminal Review lookup is stable under same User/
proposal locks. Also BEFORE UPDATE on PartnerEventDraftProposal checks
no terminal review row; existing one-shot receipt transition is unchanged.
Both old create/edit rollback atomically on terminal conflict, no dangling
receipt. Do not modify previous migration bytes. Guard cannot deny partner
CREATE with new UUID and no review. Anti-TRUNCATE + immutable update/delete
trigger follows prior pattern, permitting only exact reviewer erasure null
or subject cascade with transaction-local `usd.partner_event_draft_review_erase_user`
matching ID and User absence. No direct SQL updates or delete while owner exists.
No seed/backfill/Stage mutation at migration time.

## API and transaction sequence

- GET /competition-contexts/admin/partner-event-proposals?countryCode=...&
  seriesCode=...&seasonId=...&status=...&cursor=... (bounded exact query keys)
- GET /competition-contexts/admin/partner-event-proposals/:proposalId
- POST /competition-contexts/admin/partner-event-proposals/:proposalId/review:
  strict exact body {operationId, expectedRevision, expectedReceiptDigest,
  expectedCountryCode, expectedSeriesCode, expectedSeasonId, decision, reason}.
  Reject unknown keys, trim/NFC controlled text, no URL or HTML mutation,
  no user-selected stageNumber/Stage id, finance, rules or publish fields.
  Proposal owner inferred from DB read solely as lock routing hint; do not
  leak to caller or trust it as authorization. Re-read inside transaction.
- Gate: separate exact-build revision pin e.g.
  USD_PARTNER_PROPOSAL_REVIEW_RELEASE=proposal-central-review-v1 +
  USD_PARTNER_PROPOSAL_REVIEW_RELEASE_SHA equals actual image revision,
  venue LAN off. For approval also existing partner/current regional read
  gate and post-contract stage/season gates; these do not themselves confer
  review permission. Terminal history reads independent of write gate.
- Queue and detail re-use shared central-admin fresh session checks; add
  exact locked admin-only boundary without fake target ID. For mutation use
  existing central authority lock and canonical reviewer/owner rows in
  deterministic ID order via `withRegionalStaffCentralAdmin` (routing hint
  owner ID, revalidate resulting row), require active central ADMIN and
  valid session. Same admin must not review own proposal. Re-evaluate gate.
- In one bounded ReadCommitted transaction: admin global authority and
  User locks → operation UUID advisory/key lookup (uniform request hash) →
  proposal row lock + exact last operation receipt hash/current fields →
  terminal existing review lookup → per-approval schema contract table
  lock → existing season-number advisory mutex → fresh exact Season/
  Country/Series SHARE NOWAIT. Do not take Season table/number lock before
  User if another writer is known to do opposite; bounded NOWAIT/lock timeout
  and map busy errors to 409. Same User lock serializes partner edits/revokes,
  account erasure, review, session issuance. Review approval rechecks
  `currentPartnerCalendarIdentity`/current proposal authority under User
  lock and lock exact registry consistently. Use existing partner private
  authority/head receipt helpers, extracted as internal pure/transaction
  functions; don't mount a new broad authority API.
- Independently check actual public Stage unique nonpartial nonexpression
  valid index (seasonId,stageNumber) and exact Season contract; check duplicate
  including deleted and all timestamps in civil day; max over all stage rows
  including deleted, 1..999 bound. No recycling or resurrection.
- Reserve UUID Stage ID and review decision receipt (UTC physical timestamp
  proof), insert review first. Create exactly one Stage via independent
  transaction-bound helper with data:
  id reserved UUID, seasonId, stageNumber=max+1, immutable proposal
  name/city/date canonical noon, hostCountryCode derived from same national
  series, DRAFT, registrationOpen=false, registration start/end=NULL,
  startsAt/eventTimeZone/startTimeMsk=NULL, resultsPublishedAt=NULL,
  isDeleted=false. No Stage metadata/final/class/grant/registration/fee/
  critical notice/broadcast creation. No legacy service notification side
  effects. Verify raw physical date and stamp, readback fields and exact empty
  linked counts. Rejection inserts only terminal review; no Stage allocator.
- Review receipt digest includes exact proposal receipt/scope/decision,
  request actor+operation, Stage ID/number/physical stamp, release, reason
  and canonical createdAt. Derive and verify canonical review timestamp;
  design preassign Stage updatedAt text and verify actual raw stamp, not
  unsafe guessed DB conversion. Same tx writes review audit
  `PARTNER_EVENT_PROPOSAL_REVIEWED` entity proposal with review op ID/receipt and
  linked Stage ID, minimal no contact info. Optional Stage audit
  `PARTNER_PROPOSAL_STAGE_DRAFT_CREATED` separate from old disabled-stage
  provenance; do not claim old edit compatibility or create misleading
  old action format. Ensure review/audit failure rolls back Stage and receipt.
- Idempotency: exact same op UUID/actor/input against same terminal receipt
  returns immutable historical decision, not a new creation; if later Stage
  mutation/authority revocation occurred, mark current status separately or
  conflict, never falsely assert unchanged. Different UUID/actor/body on
  terminal proposal returns 409. Lost-response reconciliation GET returns
  exact terminal review and current stage state under existing access, no
  arbitrary global op UUID lookup. Actor erasure null prevents replay as old
  actor, terminal state still visible until owner removal.
- Old 166 UI won't expose terminal state, but new database guard prevents
  old partner mutation anyway; old release contains no approval endpoint.
  Preserve DB schema/ledgers on rollback. No pre-scoped rollback image.

## Erasure and provenance

Extend existing central deletion pipeline with 5th marker and bounded
snapshot (proposal review as owner/reviewer: digest, operation/proposal/
stage IDs, generation/revision). Include in preview fingerprint and fresh
locked recheck; owner deletion cascade clears review + proposal/operation
and associated audits in same transaction. Reviewer erasure nulls reviewer
ID and clears personal audit linkage, without altering immutable receipt
content (receipt hash must not depend on reviewer after erasure, request
hash already binds original reviewer). Explicit purge receipt-linked
AuditLog rows before cascade, no private strings in Stage audit. Accepted
central-created draft Stage remains but review provenance disappears on
owner erasure; Stage not editable/publishable until independent re-adoption
policy. Avoid leaking erased proposal ids in Stage responses/history.
Stage hard deletion RESTRICT while linked review exists, intentional fail
closed; separate reviewed cancellation/erasure route needed later. Preview
must communicate this. Old combined166 erasure lacks new marker → entire
transaction safely fails, not partial cleanup.
Do not use one shared marker from previous ledgers or replace existing
hold/read/judge/partner markers, snapshots or audit erasure handlers.

## Required tests (before any activation)

1. Fresh all167 PostgreSQL18 migration and generated schema validation,
   exact old 166 source rollback image, old verifier rejects 167; separate
   reviewed source/rehearsal and restored backup route.
2. Actual authenticated HTTP central queue/detail/review; non-admin,
   scoped JUDGE/PARTNER, legacy RU elevated without central permission,
   stale JWT/session, gate off, venue LAN denied; no scope fallback;
   missing proposal, mismatched filters, duplicate query params, invalid cursor,
   no private fields. Independent exact national active season and two other
   country scopes including same-year only after actual contract.
3. Partner edit and admin approval/rejection race: one terminal decision wins,
   or new revision wins then stale decision 409. Two admins/op IDs race one
   Stage exactly; exact retry and lost response return same receipt; actor/body
   collision, stale revocation/hold/draft/grant or country disabled blocks
   create; second proposal natural duplicate archived stage blocks; two
   proposals same season allocate distinct increasing numbers incl deleted.
4. Approval leaves real Stage DRAFT and every operational field/link empty;
   no public listing/calendar registration/schedule/fee/final/result/staff
   grant visibility; no mail; rejection no Stage. Same date proof under UTC
   and Europe/Paris DB sessions. No existing Stage association, direct raw
   review without new Stage, invalid actor, no receipt, terminal edit,
   truncate, direct deletion and cross-owner/scope all fail.
5. Inject failure after review insert, Stage insert, audit and before commit:
   all rows rollback, operation UUID retry safe. Prior 166 app edit after
   terminal fails without dangling receipt; old deletion fails closed;
   current exact erasure preview fingerprints all five ledgers, owner and
   reviewer delete and mixed-subject/actor rows, preserved central draft
   with no private proposal linkage, Stage delete restriction verified.
6. Contract checker wrong/missing Stage unique index, global Season unique
   still present, lock contention, stale session and capability, no writes.
   Separate policy for active-season Stage edit/publication is deliberately
   not included. Native positive approval uses actual post-contract schema
   on disposable data only; no bypass of the contract gate.

No code/migration has been installed by this design. It is an implementation
contract, not proof of working review functionality or release authority.
