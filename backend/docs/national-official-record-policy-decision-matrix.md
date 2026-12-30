# National official record/result policy — evidence, decisions and closed candidate (HOLD)

Scope: separate follow-on to current integrated167 and read-only proof ffcef698.
No country activation, official record mutation, result entry, ranking write,
sanction change, notification, DB migration, route or scheduler is authorized or
implemented here. The pure candidate evaluates evidence, but always returns
HOLD, writeAuthorized=false, activationAuthorized=false and policyApproved=false.
The RU writer and all current routes remain unchanged.

## Actual existing rules, not assumptions

| Topic | Existing code evidence | National implementation decision |
|---|---|---|
| Identity | RecordsService canonicalRecordData and pair lock; actual stage→season series. Legacy RU/null accepted only by RU proof. | Exact enabled NATIONAL series and class, all-time within that series (not season/year or physical host); non-RU legacy-null/INT/other series denied. A national event hosted abroad stays in its sporting series, not host registry. International records are a separate policy, not inferred. |
| Candidate provenance | record-writer-scope requires result.registrationId, registrationClassId, classRegistration, stage/season, RegistrationNumber ownership; prior ffcef698 additionally proves actual StageClass and unit. | Exact per-link proof and class unit from same locked source. Deny malformed/contradictory pair before any writes; do not skip suspicious rows and recalculate on incomplete data. Result values are Decimal(10,3); no JS floating point rank or threshold. Distinct source Result globally unique Record.resultId. Class/direction current activation and class recordVisibility affect future admissions/display; existing RU all-time record calculation does not exclude historical records of later-disabled classes, so do not silently erase that history. |
| Automatic eligibility (RU) | RecordsService.recalculateCurrentRecordForClass requires ACTIVE registration, historical VERIFIED, no ACTIVE FORMAT/SEASON/STAGE ban. No stage publication/status/deletion predicate. Nonhistorical PENDING technically eligible under existing predicate. | Preserve explicit base eligibility as a comparison branch; no guessed official policy. Published-only branch additionally requires actual visible stage/season/host, resultsPublishedAt, NOT_REQUIRED/VERIFIED. Compare **net flags and record action**, not winner only. |
| Publication discrepancy | russianPublicRecordWhere requires linked PUBLISHED/COMPLETED and resultsPublishedAt not null; findCurrent adds isCurrent=true. RU automatic writer can promote unpublished/deleted-stage result and demote prior published current. Existing public record list may then have no current row in that class until publication. | **Organizer decision A.** Pick whether official current record changes only when protocol/results published (recommended for continuity), or mirror old internal provisional current and expose a distinct official published-current projection. Do not equate public consent visibility to sporting eligibility. Preserve current RU behavior until separate review. |
| Public consent | Public regional performance v1 is explicitly partial, not official protocol; current Legal document/version, identity+results consent, public profile, non-restricted, no merge redirect, exact stored values. | Public visibility is a separate projection permission. A participant who closes profile or revokes publication consent is not necessarily sporting disqualified; hide identity/measurement as required, do not invent a replacement champion merely due to privacy. Official protocol policy remains separate. Current regional performance proof does not itself recompute or rank and does not apply sanctions directly; cannot use as authority for official classification. |
| Sanctions | Disqualification schema has FORMAT with no country/series column; existing judge admission, ranking and record eligibility apply globally to the participant; SEASON/STAGE use exact IDs. Legacy CompetitionRecalculationService selects RU stages and recalculates RU record pairs only. | **Organizer decision B.** Global FORMAT across all countries (matches existing schema/inspection), requiring all affected national pairs and stages to be synchronously invalidated/reconciled, or new national FORMAT sanction identity/authority and migration. No implicit national reinterpretation of existing bans. Until decided, no national official writer. SEASON/STAGE exact IDs are unambiguous. |
| Ties: record | RecordsService orderBy value DESC, stage date ASC, result.createdAt ASC, result.id ASC. Existing test verifies earlier stage wins equal value. | Same PostgreSQL decimal and tie order for national. Preserve trusted PostgreSQL ID order as final collation tie-break, not JS localeCompare. Validate numeric/date/created order and unique IDs. One all-time current unless separately authorized policy changes. |
| Ties: rank | ResultsRankingService locks stage/class, orders value DESC, result.createdAt ASC, result.id ASC, sets sequential place=index+1; no shared tie place. BassRace imported place values not reranked. | Record and rank are different scopes/order keys. Existing rank policy is sequential deterministic, including numeric ties. Do not derive stage place from all-time record or change tie semantics without organizer instruction. Move rank into separate exact national transaction with full coherent graph. |
| Rank stale flags | Existing ranking clears places on results in registrationClass IDs selected from ACTIVE registrations, including disqualified/unverified within that set; cancelled registration old place may persist in DB but hidden by active registration projection. | Future national rank writer should define whether cancelled/ineligible place must be cleared or retained as historic; safest new current-ranking snapshot clears coherent in-scope places on all affected statuses while preserving result data and history, but requires explicit review. Never copy old broad class filter without canonical registration/number proof. |
| BassRace | isRecordClassExcluded delegates isBassRaceClass (name/code/direction); automatic RU clears proven inappropriate current/best and returns []; ranking uses imported places, sanctions hide. User instruction BassRace separate, not records. | No national record creation for BassRace. Imported rank remains distinct. If wrong historical record already exists, preserve and flag for explicit cleanup, no silent deletion. Candidate blocks BassRace entirely. |
| Manual override | RU updateManualRecord requires ADMIN, linked same-class ACTIVE verified/no ban; when switching source, rank==1 OR strictly higher score; error text mentions final, but implementation does not check Stage kind FINAL. Existing eligible manual current override wins automatic reconciliation even with lower value. Existing notes preserved for eligible manual. | **Organizer decision C.** Does manual override apply to any stage under existing rank1/higher rule, or only final (and which national/international final)? Is published-only required for assigning manual current? Preserve existing valid manual current when applying chosen policy, never create manual decision from auto writer. Multiple current manual rows or unclear provenance HOLD. |
| Detached history | RU detachRecordForResult before delete sets resultId=null, isCurrent=false, isManualOverride=false; proven detached current can be demoted, unknown current logged excluded. Prior national plan deliberately HOLD on any detached current or contradictory record. | Detached non-current history never deleted or relinked automatically. Detached current requires reviewed reconciliation/explicit owner decision, no guessed winner/flags. Reassignment creates/reuses source record and retains old history. Do not purport to provide immutable historical value when ordinary result edits refresh linked record. |
| Record flags | RU clears coherent pair current+manual and result.isBest, then sets winner and reuses unique resultId row or creates; normal notes copied from result, manual notes preserved. Record schema has index but no DB unique current pair. | Only clear exact verified same-pair IDs; preserve non-current rows. Set current and isBest atomically with source receipt and audit. New record candidate structural actions do not carry name/notes/participant/car; load exact source under lock. A new national current slot or scoped unique enforcement requires data audit/migration independent from RU and detached history. |
| Notifications | ResultsService create/update commit score then call separate record/rank, then EmailNotificationsService.recordSet asynchronously. Record mail finds current linked RU record (not publication gated) with active email, eventKey new-record:<record.id>; actual public record requires published stage. Disqualification/reset/historical paths call recalc but no same automatic result-entry mail. | No external delivery in candidate. Policy A and legal/notification approval required: avoid sending unapproved or stale provisional record; use durable event/outbox receipt with postcommit revalidation if approved. Re-running winner, corrections, sanctions and publication must not send duplicate/false congratulations. Existing RU event semantics unchanged. |

## Three actual policy questions, not a long configuration form

A. Official national current record updates at published protocol, or provisional
internally immediately with separately computed official published record?
Recommendation: official current after published protocol; keep live provisional
score/indicator separate to avoid erasing last published record.

B. FORMAT ban applies to entire USD across all countries? Existing model,
inspection and eligibility do; if yes must fix propagation across every national
series, not just RU. If no, new country-specific sanction scope and authority is
required; do not migrate historical bans by assumption.

C. Manual override is restricted to finals, or retain rank1 / strictly-higher
existing ADMIN rule anywhere? Existing error text and actual guard disagree.
Exact final designation/qualification and publication prerequisite need policy.

Existing tie order, BassRace exclusion, exact series/class, active registration,
verified historical, SEASON/STAGE ban scope are already clear evidence; no need
ask user to reapprove those merely for implementation. Privacy and legal review
are already postponed until after holidays; no notifications or publishing
until confirmed.

## Pure candidate and exact future writer contract

national-official-record-policy.ts validates closed internal snapshots of at most
5000 coherent scores and records. Reject proxies/accessors/sparse arrays,
unknown fields, malformed decimals/units/scopes, non-national series,
inconsistent duplicated IDs/links, mismatched class/series and unordered
numeric/date/created rows. Actual DB adapter still must prove every relation,
registry enabled and full scope completeness, and supply PostgreSQL order.
The final ID tie belongs to source SQL; test candidate does not re-sort with
different locale. No user-supplied policy/evidence must enter a writer.

The function computes existing RU-parity and published-only net actions with
actual global FORMAT bans. It also computes counterfactual ignoring FORMAT to
detect sanction-scope sensitivity only — this is **not** an available national
sanction capability. If either publication or FORMAT interpretation changes
any net state, consensusOperations is null. Otherwise output a closed
structural action list:
- CLEAR_CURRENT_RECORDS (clear current/manual, exact coherent in-pair IDs)
- CLEAR_BEST_RESULTS (clear exact coherent in-pair IDs)
- SET_WINNER_RECORD_FROM_LOCKED_SOURCE (reuse globally unique source result
  existing record ID or create, explicit manual preservation only)
- SET_WINNER_BEST_RESULT (exact source result)
No delete, official result/record write, rank, notification, arbitrary SQL,
scope grant or actual canonical write payload is returned. A settled consistent
pair returns no actions; no winner clears only known flags; historical
noncurrent rows unchanged. Regardless of consensus, overall state stays HOLD
for unapproved policy, absent lock coverage and durable receipt. This is a
candidate for future writer implementation, never a way to invoke a write.

Future actual scoped record/rank writer requires independent canonical
result-create/correct/delete/verify, registration cancellation, class catalogue
changes, stage publication/unpublication, sanctions and import/on-site/LAN
writer inventory. Existing RU result mutation uses result/rank/record locks but
performs score, record recalculation and rank in separate transactions; new
national result command should use a durable receipt and transaction-bound
coherent exact write or explicitly fenced pending reconciliation, never announce
or publish incomplete flags. Shared record pair advisory namespace
usd-record:<seriesCode> + classId and stage rank namespace
usd-result-rank:<stageId> + classId; coordinate stage/registration/participant/
catalog/identity and sanctions locks with stable global order and READ
COMMITTED fresh state after lock wait. Do not simply call RU writer with a
changed string; its scope guard is deliberate. Canonical record row payload
must include explicit national series, class, exact source stage/season/
participant/car, decimal/unit and stage date; keep manual notes or copy normal
result notes only as actual existing rule. Same transaction verifies exactly
one current and one best or both zero, unchanged foreign/RU/INT,
non-current/detached history and audit. Durable idempotency operation receipt
and postcommit notification dedupe/eligibility need separate design/migration.

## Acceptance matrix for eventual writer

- Same class in RU/legacy NULL, KZ, BY/USD_BY and INT with higher foreign value;
  exact national pair only; stage host independent and cross-country same stage
  series preserved; wrong class/unit or mismatched registration/number denied
  before mutation.
- Prior published winner vs higher unpublished/deleted/cancelled stage and
  nonhistorical PENDING; policy A changes current/best + record visibility.
  Publish/unpublish race; existing public class never falsely empty or relabeled
  under selected official policy. Privacy revocation hides projection not
  fabricated alternate sporting winner.
- Equal fixed-scale decimal, earlier stage, same-date earlier createdAt,
  exact DB ID final tie. Rank sequential ties within stage/class only; BassRace
  imported ranks unaffected and no record creates; other series and classes
  unaffected.
- Cancelled registration, historical PENDING vs VERIFIED, current STAGE/
  SEASON/FORMAT bans and revocation. Policy B propagation across pair scopes;
  concurrent sanction vs result write cannot leave stale current/best/place;
  no publication/notification while reconciliation incomplete.
- Eligible manual lower winner preserved; invalid manual demoted under selected
  policy, multiple manual current HOLD, detached current HOLD, noncurrent
  detached/history unchanged. Explicit manual assignment rule C and actual
  final metadata if required; no lower source assignment by non-admin or
  wrong series; exact resultId uniqueness and stale manual receipt conflict.
- Empty eligible scope clears only verified flags, no deletes; exact settled
  no-op; stale record canonical fields refresh existing source identity or
  create when no source record; duplicate current/unknown links block.
- Actual PostgreSQL18 concurrent same pair one serialized outcome, different
  national pair same class independent, post-lock fresh read, cross-stage
  mutation ordering, rollback after record/rank/audit/receipt failure, lost
  response idempotency, exact affected rows and audit, old rollback fail closed.
- Explicit policy/release evidence and separate legal/publish authorization;
  no private values or official publication until independently approved.
  Outbound delivery only if separately approved, durable event and fresh
  revalidation, no duplicates or messages on rollback.

Native previous ffcef698 evidence remains read-only, not a writer proof. No
new schema or actual result/record operation performed by this pure candidate.

Isolated verification of this pure candidate: 9/9 focused tests and strict
TypeScript compile passed. No database or production operation was executed.
