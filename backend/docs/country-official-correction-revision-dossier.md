# National official correction dossier v1 — internal, inactive
Migration 20270101005000 adds an append-only prospective dossier. It does NOT replace any published protocol, score, rank, title or record. A proposed correction's measurement and sporting consequences are not approved or verified by these receipts. An APPROVE receipt only records scoped review of the proposed dossier, not a permission to publish it.

Scope: non-RU national regular completed DB/MPS official chain verified through current immutable head (2–32 stages). Same measurement receipt, original stage, exact result, class, value and chain head are pinned. The current published source graph remains immutable. Tie or ambiguous ranking, old snapshots, foreign scope, venue-return/sanction intersections and changed legal/rules versions fail closed. No URL/controller, navigation, external notifications, payment or production gate activation added. Dossier mode is default off; a separate exact release SHA and an explicitly configured internal JSON policy must both match the existing approved intake-preview legal evidence/rules. SAME_COUNTRY_PARTNER vs DISTINCT_COUNTRY_PARTNER are explicit synthetic policy choices, not a mandatory real-world second partner. No real country policy has been supplied or inferred.

The writer accepts one reason and evidence digest, exact actor-bound preview plan digest and head CAS. It stores a generation-numbered immutable series journal (max 128), one pending proposal at a time; APPROVE must consume the exact prior proposal. A result may only have one dossier proposal in this bounded foundation; cancellation, replacement or a superseding correction is unsupported and remains HOLD. Changed evidence/release/head invalidates replay; identical current-authority request can retrieve prior acknowledgment only with history still exact. Historical acknowledgment is not authorization. Stale pending drafts remain retained, not automatically revised or discarded.

PostgreSQL independently verifies current authority, official result/measurement/head graph, recomputes prospective rank and record trajectory tuple, validates the exact digest chain and deferred audit/current actor/legal/graph at commit. File-configured policy and human evidence hashes are application-level commitments; hashes alone do not authenticate external evidence or grant authority. The SQL projection proof is independent of the application's preview digest (bound by the request receipt; no claim that raw SQL can independently authenticate the external file policy or preview requester). SQL refuses RR append, uses bounded NOWAIT locks and global UUID reuse fence. Audit rows and correction receipts are retained; actor deletion returns explicit hold rather than claim erasure legal compliance. This does not define a lawful retention/redaction process. No change to existing published Result, Record, historic protocol rows or real sporting sanctions policy.

Native test: exact empty migration 184 template to 185 on isolated PostgreSQL 18, both actual four-stage branches; separately exercise SAME and DISTINCT partner approval. Fixture uses synthetic BY policy and actor credentials, not real live data. Checks disabled/missing policy, foreign actor, stale plan, atomic audit rollback, SQL-rehashed forged projection, deferred actor mutation at COMMIT, audit claiming public authorization, concurrency generation CAS (two command IDs, one accepted), exact replay and historical replay, changed reason/actor, immutable row and audit, RR append refusal, actor erasure HOLD, and identical Result/Record/history chain after actual proposal and approval. To run on a fresh isolated database matching the existing fixture preconditions:

```bash
USD_COUNTRY_FIRST_OFFICIAL_PROTOCOL_TEST=1 \
USD_COUNTRY_SECOND_OFFICIAL_PREPARATION_TEST=1 \
USD_COUNTRY_SECOND_OFFICIAL_WRITER_TEST=1 \
USD_COUNTRY_NEXT_OFFICIAL_PREPARATION_TEST=1 \
USD_COUNTRY_NEXT_OFFICIAL_WRITER_TEST=1 \
USD_COUNTRY_OFFICIAL_CORRECTION_TEST=1 \
USD_COUNTRY_OFFICIAL_CORRECTION_REVISION_TEST=1 \
USD_COUNTRY_SECOND_OFFICIAL_RETAIN_CREATE_TEST=0 \
npm run test:e2e -- --runInBand --runTestsByPath test/country-first-official-protocol.e2e-spec.ts
```

Repeat with RETAIN_CREATE_TEST=1 on a separate fresh disposable fixture. Never point either command at a live server. Real sporting correction policy (eligible causes, measurements/evidence, competent authority, deadline, sanction/appeal interaction, audit retention/erasure, cancellation, correction of already corrected result, and rank/record/title projection rules) and operational rollout are explicit HOLD. A new approved dossier never changes public standing.
