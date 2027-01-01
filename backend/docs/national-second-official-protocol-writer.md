# Second national official protocol (internal HOLD candidate)

This additive candidate builds on exact 179/readers and the tested preparation
(snapshot requires current national partner grant, actual legal documents and a
separate reviewed, SHA-pinned policy for second-stage publication, including
the earlier publication's policy digest). No route, activation, policy file,
production data, main merge, external notification or money transfer is included.

Only transition from a single verified first official national protocol to a
second later regular national stage, exact non-tied finite DB/MPS, is allowed.
No Russia or international fallback, finals, BassRace, missing or contradictory
lineage, unresolved admission/fee/measurement, manual record override, equal
record, offline/import, or third protocol. No stage is automatically accepted.
The actual retained record is server-computed by class and series:

- RETAIN: lower new score leaves previous record and best result unchanged;
  a new stage winner still gets its official place but not all-time isBest.
- CREATE: a new class receives its first verified current record.
- SUPERSEDE: higher score creates a new current record, atomically demotes old
  record isCurrent and old Result.isBest; all historical scores/places and
  original immutable first publication receipt remain unchanged.

Migration 20270101000000 adds an immutable second publication journal (unique
series, stage, prior receipt and operation); both publication journals share a
cross-domain UUID mutex/guard. The DB checks exact current actor/authority,
registry, closure, prior first graph, receipt hashes, candidate measurement and
assignment hashes, complete stages, rank/record transition graph, deferred
receipt consumption and stage terminal; only a pending valid second receipt can
permit its named, exact bounded graph mutations. Result/Record membership and
historical demotion are atomic. Independent final metadata uses Stage-row
freshness fencing, including old RR snapshots. The DB compacts ASCII JSON
canonical fields, and conservatively rejects BassRace labels in Russian/English
in C locale, with independent application Unicode classification. This is
integrity, not a signature or protection from a privileged DB administrator
fabricating a complete syntactically valid evidence chain. Only server
credentials and independently reviewed image-owned policy authorize the
application operation. The candidate uses broad NOWAIT graph fences to get an
exact read-committed snapshot; not suitable for mounting until narrower
concurrency/performance proof and approved sporting/legal policies.

Second command exact replay uses current scoped actor/grant, release/policy,
full second journal hash and complete retained graph. The original first
publication's historical receipt and CLOSE/terminal proof remain independently
readable; original exact first write-command replay deliberately HOLDs after
legitimate second supersession, rather than fabricating the obsolete all-series
first-only live graph. No silent reconstruction.

Second publisher identity is part of the second receipt digest, FK RESTRICT,
explicit erasure HOLD (no invented legal retention policy). Published
measurement actors and subjects remain explicit erasure HOLD. The historical
first publisher's existing anonymization behavior is unchanged where no second
publisher receipt requires retention. Future legal approval and a measured
anonymization/correction lifecycle are required before public activation.

Native synthetic verification (PG18.7 fresh clones of exact staged 179,
migration 180 applied only inside each disposable clone):

- USD_COUNTRY_FIRST_OFFICIAL_PROTOCOL_TEST=1
  USD_COUNTRY_SECOND_OFFICIAL_PREPARATION_TEST=1
  USD_COUNTRY_SECOND_OFFICIAL_WRITER_TEST=1
  USD_COUNTRY_SECOND_OFFICIAL_RETAIN_CREATE_TEST=0: SUPERSEDE.
- Same with RETAIN_CREATE_TEST=1: RETAIN+CREATE on two distinct disciplines.
- Both use DATABASE_URL pointing to empty loopback
  usd_country_first_official_proto_test; first test builds grants/calendars,
  then actual HTTP intake, cash/transfer, inspection, private measurement on
  both stages; injected AuditLog rollback; verifies record demotion or retention,
  exact replay, foreign/stale gate rejection, both terminal proofs, erasure hold,
  raw retention, raw repeatable-read append, actor lock conflict, stale RR final
  metadata race, first→second operation UUID collisions.
- No live or public proof. Third/repeat N generalization, corrections after
  publication, sanction re-ranking, national final program and international
  qualification, BassRace and actual offline parity remain separate.
