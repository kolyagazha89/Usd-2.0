# Commercial pickup fulfillment — internal ledger

This code does not add a route, worker, live merchant setting, or public checkout. It
has no dependency on sandbox checkout, the test-paid state, or an offline event desk.
The runtime release gate remains off. The order settlement history has two distinct facts:
"the package was physically handed over" and "the final fiscal receipt was independently
registered". Neither fact is inferred from the other.

## Self-pickup and event pickup

1. A previously captured, original commercial order has an exact frozen RUB payment
   intent. A direct, authenticated merchant read proves its original full-prepayment
   receipt. A payment API success, redirect, callback, or receipt request is not a
   fiscal confirmation. One fiscal-storage/document number cannot belong to another
   order, including different leading zeros or provider IDs.
2. An active verified operator in the trusted matching warehouse / event scope
   records the exact packed quantities. All original lines are required and no stock
   moves during assembly. A new stage in storefront settings does not change the
   already-paid order's original pickup location.
3. The signed-in buyer obtains one opaque short-lived USD ID claim for the selected
   trusted warehouse / stage. It covers **all** orders already packed and eligible at
   that point. It is not a separate public registration QR, per-order QR or typed
   PIN. Remint replaces the account's previous proof, including when switching to
   another desk scope. Only a domain-separated digest is persisted, with a two-minute
   maximum validity. The existing `makeMarketPickupQr` format carries the proof alone
   for a spectator or adds it to the permanent sports locator without another code.
   If a sports token is provided at scanning or issuance, it must belong to the
   buyer's current canonical linked Participant; a redirect, another profile or stale
   token does not match. The permanent sports/public profile ID alone confers no
   permission, and no existing sandbox code is accepted. A trusted desk resolves the
   temporary proof into all eligible packed orders and quantities, without contact
   details. The future caller must obtain the operator's desk scope server-side, not
   let the browser freely choose a warehouse or event. Preview is not proof of actual
   transfer; each explicit selected order is revalidated by the issuing transaction.
4. At the physical handover, validate the active operator, matching desk, exact
   full-package quantities and active same-order buyer again. Independently refresh
   the original provider receipt immediately before debiting stock, verifying the merchant can write
   the final receipt and has no competing (even pending) refund. Serialize on
   the commercial order row; consume the pickup claim, debit on-hand and reserved,
   append one stock movement per line and record one durable handover in **one**
   database transaction. A partial package cannot enter this path at all — not even
   with a valid proof. Retrying the identical request does not issue stock again;
   altered inputs or a different key are not duplicates. This does not invalidate
   the shared USD ID for other eligible orders at that exact desk until expiry or
   remint. A claim created before another order was packed cannot issue that order.
   A pre-issue commercial refund intent excludes its order from preview/assembly/
   handover even if the cancellation is not yet resolved; no rescan is needed for
   the buyer’s remaining orders.
5. The trusted caller should initiate final fiscal dispatch at the handover, not
   treat it as a delayed nightly task. Persist one exact dispatch claim from the
   physical ledger before transport. Native YooKassa final receipt is an exact
   full-payment receipt with prepayment tender; [YooKassa documents the settlement
   receipt at goods handover](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/payments).
   An authenticated, bound provider receipt plus complete registered evidence
   establishes settlement. Use a new order-specific distinct fiscal operation ID.
   Refunds and later processing must not rely on an unregistered settlement.
6. If the provider call cannot start, retain the physical issue and flag NOT_SENT.
   After an unknown or pending POST, reconciliation is GET-only. If a valid receipt
   is discovered without the bound POST locator, expose its ID separately for
   human reconciliation; it is **not** a confirmed locally attributed receipt.
   Never resubmit the same receipt automatically or reverse the stock issue due
   solely to the fiscal response. Operator processing for unresolved receipts,
   payment-provider incident policy and SLA must be accepted before mounting.

## Release boundaries

- First validated scope is **full** pickup/event of goods already classified as non-markable
  under the merchant agreement. Partial handover needs genuinely separate native
  settlement evidence for each physical transfer; it is not an allowed quantity
  adjustment. Markable/unknown items and courier are not implicitly supported by
  this desk ledger. There is intentionally no route or schedule.
- Refund admission and physical delivery must lock the same commercial order. The
  issue service blocks every existing PRE_ISSUE_FULL intent (including NOT_SENT),
  including one opened while a provider read is in flight. Refund admission must
  reject pre-issue refund after any handover and avoid deleting a shared buyer claim. Returns do not emerge from a negative issue
  quantity. Authenticate all scope and provider identities in the server assembly.
- Before enabling: merchant approval of fiscal regime, receipt mode and incident
  timing; proven authenticated merchant transport; true USD ID server scope integration;
  confirm operator UX, workers/recovery and refunds; verify real and isolated backup
  restore/migration on PostgreSQL 18. Existing sandbox behavior stays separate.
- Run `scripts/qa-market-commercial-fulfillment-db.mjs` with the exact disposable
  loopback PostgreSQL URL accepted by the script in
  `USD_MARKET_FULFILLMENT_TEST_DATABASE_URL` after applying existing migrations.
  The fixture injects transport responses into the real merchant adapter and makes
  no remote provider, database or production calls.
