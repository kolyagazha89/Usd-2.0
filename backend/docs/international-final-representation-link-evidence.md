# International final representation link — private evidence only

## Intent

The final qualification diagnostic previously had no event-time historical
representation proof. Migration 187 adds a receipt for **future** national
self-registration, generated in the same transaction as the original
registration and national admission witness. That receipt alone is not a
sporting qualification, an international representation assignment, or a
publication/citizenship/legal-retention approval.

`readInternationalFinalRepresentationLinkEvidence(tx, input)` takes one
explicit candidate national source registration and one international FINAL
registration, both with exact stage/season/series/year/country/host scope.
It delegates the full bounded final-field and qualification diagnostic, the
bounded national stage receipt inventory/reverse-edge validation, the
national cancellation reconciliation and the exact individual historical
representation reader in one read-only repeatable/serializable transaction.
It does not accept a generic country, result, consent, athlete ID or claimed
qualification/authorization from a caller. The source-to-final ID pair is
not an exhaustive source selection; the policy selecting qualifying rounds
does not exist here.

## What the proof actually says

* The source receipt is an actual #187 immutable receipt revalidated against
  the original national self-admission, original registration identity/time
  and exact source stage scope, or explicitly missing. Older ordinary
  national registrations and the current mutable athlete declaration remain
  non-historical. The receipt is never manufactured or transferred.
* Matching source/final registration participant **row IDs** with no outgoing
  merge redirect on either row only says that these two current rows point
  to the same participant row; it does not prove a person's identity across
  events or the original participant/representation of the final.
  Other rows are not linked by alias, profile details, name, email or vehicle.
* Only for that exact row linkage plus a verified source receipt, compare the
  receipt's *represented* country with the current final's participating
  country registry. Hosts and current declarations are not used. Show
  configured/registry-ready, configured/not-ready, outside configuration,
  or unknown. Neither the source host nor final host is assumed to imply
  sporting nationality. A source receipt can represent a third country.
* The source capture time versus the final registration time, and whether
  season years coincide, are **diagnostics**, not selection/eligibility
  rules. A later source capture does not backfill the earlier final.
* Preserve actual source/final registration status and source cancellation
  reconciliation separately. A verified receipt survives a real versioned
  cancellation, but is no longer evidence of an active registration.
  No conclusion about exclusion or refund policy is drawn.
* The private context digest binds final context, source coverage and
  cancellation contexts, actual registration rows, historical receipt
  and relevant registry state. No raw participant/registration/receipt IDs,
  digest of an individual receipt, current declaration or represented
  country value leaves this internal result. Never expose the diagnostic or
  digest through public APIs.

## Deliberate HOLD

No new migration, endpoint, publication, result, record, title, payment,
admission, grant or qualification writer. The final's own immutable
representation, identity/alias policy, archived approved capture and legal
retention policy, actual sporting participation/result evidence, source
selection completeness, approved sporting qualification and final operation
authority remain separate missing dependencies. A country-series registry
match does not confer any of them. Russian/ordinary historical rows without
receipts simply remain missing; no scope is retrospectively populated.

## Rehearsal

Use the existing dedicated `USD_NATIONAL_INTAKE_V2_TEST=1`,
`USD_ATHLETE_REPRESENTATION_CAPTURE_TEST=1` isolated PostgreSQL 18 intake
fixture on exact migration history 187. The new native case consumes the
real receipt produced by the earlier authenticated self-intake test. It
creates a synthetic international final with same-row, unrelated and
redirected participants, verifies wrong registration/scope and read-only
guards, changing/current declarations, configuration and disabled country,
timing inversion, final cancellation and (when
`USD_NATIONAL_FEE_MUTATION_TEST=1`) an actual versioned source zero-balance
cancellation. Existing fee/payment, intake and cancellation assertions
remain unchanged. Unit tests reject malformed own-property shapes and
untrusted authorization fields before database access.
