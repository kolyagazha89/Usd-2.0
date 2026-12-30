# Canonical regional sporting targets: validation-only foundation

This standalone internal module is a preparation step, not an activation of regional staff or public functionality. No production route imports it. Existing Russian runtime scope resolution remains unchanged.

## Provenance and role planning

`resolveRegionalCanonicalTarget` accepts only an entity kind (`SEASON`, `STAGE`, `REGISTRATION`, `REGISTRATION_CLASS`, `RESULT`) and its real database primary key. A single bound SELECT traverses registration, stage, season, exact registered competition series and country; class/result resolution additionally proves that the stored number is from the same registration and stage, and the result belongs to the same registration as its class. No country code supplied by the caller or event host is authoritative. Disabled countries/series remain valid provenance for planning only; cancelled/deleted stages are rejected.

National series are taken from the registry and checked against a canonical country code; they are not hardwired to Russia/Kazakhstan. Legacy SQL NULL is interpreted as Russia only when the Russia national series and Russia country actually exist. International provenance requires explicit `INT`, international registry kind and no country. Hosting an international stage in a national country does not confer national scope.

`planRegionalStaffTarget` additionally obtains the stored assignment draft and its verified active participant subject in the same statement snapshot, checks exact scope and a closed operation/entity whitelist, then applies the existing role template policy. It accepts a subject identifier for internal analysis, not a purported authenticated actor. Neither a draft match nor valid provenance grants access: the output explicitly fixes `activationAuthorized: false`. No writes, effective grant creation, role promotions, route changes, foreign series activation or payments are implemented here.

A future effective-authority implementation must bind the authenticated identity, fresh persisted grants and target, active feature/readiness gates, exact mutation locks and current business rules in the protected operation transaction. This resolver alone is not adequate for authorization and must not be used as such. International delegated authority is deliberately not inferred from national assignments. Stage class eligibility, sanctions, participation/inspection state and all operation-specific rules remain independent checks.

## Regression coverage

`src/common/regional-canonical-target.spec.ts` exercises strict malformed inputs, SQL binding, national/INT/RU registry proof, closed operation/entity mappings, false activation, and no caller-provided assignment. `test/regional-canonical-target.e2e-spec.ts` uses a dedicated empty PostgreSQL 18 database (`usd_regional_target_scope`, loopback only, `USD_REGIONAL_CANONICAL_TARGET_TEST=1`) migrated to the candidate schema. Synthetic fixtures exercise national BY/KG, explicit international hosted BY, legacy RU hosted KZ, complete lineage, cross-scope role plans, and broken relation chains. It is intentionally opt-in and must never target a user's database.
