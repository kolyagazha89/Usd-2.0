# National continuation: exact history 187 (source and disposable lab only)

Predecessor: #947, `edf25bf1094bfae0ab8fc1a8896ab885c2bcbe14`, exact 184 migrations. Three append-only migrations, in order:

1. 20270101005000_country_official_correction_revision — durable proposal/approval dossier, chain and authority witnesses; no official projection or publication authority.
2. 20270101006000_country_title_provenance — preserve already published non-RU title provenance, including indirect delete/repoint paths; explicit hold for deletion review rather than silently erasing evidence.
3. 20270101007000_athlete_registration_representation_receipt — capture prospective self-registration evidence and exact national admission witness in one transaction; no historical backfill or citizenship/qualification inference.

The full Prisma schema incorporates both additions (SHA-256 0dd944147045d02e9f95f5c45843af3a84ac22b3ba8f1b39083038ddc20c45cd). All prior rows were preserved in a disposable PostgreSQL 18.7 replay of the exact 187-migration sequence; no production data was used. Full local backend: 4060 passed, 10 existing opt-in skips; product TypeScript and Prisma generation/validation passed. Combined native suite: 48 HTTP/service/Jest checks, plus final field/qualification, title provenance, alias boundaries and signed offline evidence scripts. Source-only exact 184→187 preflight: 12 passed. The previous ordinary PR fixture preparation is repaired in #947, with dedicated isolation and an exact retirement timeout, not a production bypass.

Dedicated CI starts from pinned 179/181/183/184 source, then verifies each exact append and refuses an already migrated fixture. Native prepared historical title control runs using its exact 184 source separately. New 187 regression cases use exact schema and constraints and reject both old and counterfeit evidence paths. Hosted #947 first native run exposed the Docker bridge address distinction; the isolated fixture now compares the raw and Prisma endpoints with a bounded Actions-only bridge allowance, and both exact 184 and 187 local native alias suites passed after the repair. Local results are not a substitute for hosted PR workflows.

No production, main merge, new country activation, official publication, title award, qualification/admission decision, payment, offline lease, apply, acknowledgment or handback is authorized. Sporting rules, legal retention, actual restored-backup rehearsal, OCI/runtime validation and production migration gates remain independent prerequisites.
