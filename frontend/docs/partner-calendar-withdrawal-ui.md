# Partner terminal cancellation of a national calendar stage (separate 112 follow-on)

A country partner can cancel an originally calendar-published stage only when the server confirms the exact current national assignment, immutable publication proof and absence of protected downstream history. Cancellation is a terminal transition from PUBLISHED to CANCELLED, not deletion, unpublication back into DRAFT, or a mechanism to change sport or financial records.

## UI contract

- Separate default-off frontend gate `VITE_USD_PARTNER_CALENDAR_WITHDRAW=partner-calendar-withdraw-v1`, requiring the existing independently authorized country stage workspace. It does not depend on the publication flag, so currently permitted withdrawal of existing calendar-published stages is separable from new publication. LAN denied.
- PUBLISHED rows provide **Проверить отмену**, which opens a fresh exact-stage GET preview from `/competition-contexts/partner/stages/:stageId/calendar-withdrawal`. No enabled cancellation if the server says release disabled, protected history, or already withdrawn. The published stage itself is not a permission.
- A valid preview requires a matching current stage revision, original publication receipt digest, explicit `withdrawAuthorized:true`, and false registration/result/financial/global flags. Exact status and capability are validated before input and mutation. Historic/other stages remain read-only.
- Cancellation requires an explicit reason: trim + NFC, 1–240 UTF-16 code units, no Unicode controls or bidi controls, one line. The final confirmation explains irrevocable cancellation, preserved original stage number/date/history, closed registration, and unchanged finances and results.
- One-shot POST carries only operation UUID, expected revision, original publication receipt digest and the canonical reason. The response and fresh GET readback must confirm exact operation, new revision, original digest, reason and terminal receipt. If response is lost, the UI reconciles using GET only; no automatic retry and no inferred success.
- Parent stage mutation lock remains held across visibility changes until the request settles, then the list is re-read. Private UI state follows existing session/BFCache/visibility purging.
- CANCELLED row shows **Причина отмены** (read-only exact receipt) and, when publication UI is enabled, **История расписания**. The preserved original publication proof is not an active event or authority to publish again. No restore, delete, register, pay, or official result actions are exposed.

## Testing

`frontend/test/partner-calendar-withdrawal.test.mjs`: independent gate, exact stage/authority, original receipt, historical protection, reason validation, CAS, receipt and ambiguous response proof, retained historical publication proof.

`scripts/partner-calendar-withdrawal-browser-qa.mjs`: actual component or integrated App with isolated synthetic API fixtures; gated/default-off; real Chromium and WebKit. Requires direct stage/calendar build gates, publication build gate for historical schedule assertion, withdrawal independently toggled; `USD_QA_PARTNER_CALENDAR_WITHDRAW_UI=1` for gated runs. Tests verify protected histories, explicit reason + confirmation, lost response readback, preserved history, terminal cancellation, no undo/regulation/payment/result capability, and BFCache scope invalidation.

This source overlay is separate from the 111 publication UI and production remains untouched.
