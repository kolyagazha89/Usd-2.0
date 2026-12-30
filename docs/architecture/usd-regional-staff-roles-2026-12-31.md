# Regional staff roles: partner and judge

## Product rule

The central USD administrator chooses a **role and country** for an existing account. A country is an actual registry entry linked to its national sporting series, not an arbitrary text, an assumed series code, nationality, or the physical host of an international event. A judge can additionally be limited to a specific stage in that national series. Partner is a country representative, not automatically a commercial store or studio owner.

| Role | Planned rights in the selected country | Not granted |
| --- | --- | --- |
| Partner | View national seasons, stages and sporting statistics; prepare and edit stage drafts | Publish/cancel/delete stages, registrations/participant data, inspection, judgments, payments, role grants, global settings |
| Judge | View assigned stages, register entrants/numbers, run inspections, read and enter initial results | Amend/delete results, bulk imports, publish or manage stages, permanent deletion, roles, finances, global participant browsing |

A country-wide judge can work only within the assigned national series. A stage-specific judge cannot list unrelated stages or inherit the whole country. An international stage or final has its own future explicit assignment; neither nationality nor host-country assignment confers it. All existing accounts keep their existing active role until a separate reviewed conversion. Disabled countries may be planned without becoming public.

## Implementation boundary

The regional staff card is a persisted **draft** (desired assignment) with independent optimistic revision. It never writes the effective role/grant tables, toggles User.sportAuthorityMode, changes a legacy custom role, or revokes sessions. An ordinary user cannot read or change someone else's planning data; only a fresh verified active central ADMIN may operate the API outside LAN. A partner/judge template is not a UserRole enum or a globally assignable custom Role JSON. Store only IDs necessary for the draft, derive an exact national scope from the canonical registry and stage relation, fail closed for unmatched/deleted target stage, and never broaden a stage restriction when a stage disappears. User deletion/preview and stage deletion/preview must account for draft references.

Server-side planned permissions come from the closed role templates module. The pure comparison helper can validate whether a future operation belongs to the planned matrix, but does **not** authenticate/authorize anyone. The UI displays only planned rights and a visible inactive state; the server always rechecks selected country, stage, scope and revision. A stale write or lost result requires refresh before resubmission, including withdrawal.

## Gates before effective roles

1. Reconcile this fixed role matrix with the existing custom-role draft/receipt design: existing global roles are not converted implicitly. No mixed-mode account can acquire privileges from a draft. Extend the actual scoped services using independently resolved national relation, never a request-supplied country. Dynamic country/series codes must be supported by all reviewed read/write paths before activation.
2. Complete country-scoped operational workflows including judge registration/number/inspection/result admission and partner's draft-specific, non-publication stage operations. Admin-only corrections, authority management, payout/fees and private identity access remain outside the templates. Explicit INT rules separately reviewed.
3. Prove activation/deactivation, audit, session revocation, CAS and deletion, scoped navigation, native PostgreSQL concurrency, real LAN pin/export and rollback/operational safety. New regional role assignments are not runtime authority until these gates and a separate release decision pass.
4. Production migration, new country, permission and fee activation are different decisions. Do not treat a successful local draft write or a green build as production access.
