# Published national title source: destructive provenance HOLD

Source-only migration slot 20270101006000, independently rehearsed as the 185th
migration appended to exact 184. This is not a title eligibility rule, correction
workflow, identity erasure decision, policy activation, or new API authority.

Migration 184 made published title sources relevant to sanction reconciliation,
including closed editions and identity alias components. Before this follow-up,
raw unpublish/delete, participant reassignment, ranking-place rewrite, season
scope relocation or alias disconnection could remove that evidence before a
subsequent sanction request. The new guard protects stored source composition;
a stored row is not proof of an eligible or publicly displayed title.

- Previously published non-RU edition: prohibit deletion, unpublication and
  rewrites of edition identity, season, class, protocol URL or publication/
  creation timestamps. Closing metadata alone remains available.
- Existing entry of such an edition: prohibit deletion, place/participant/
  edition reassignment, including FK SET NULL and ON UPDATE CASCADE effects.
  Existing NULL participant rows are also protected source rows.
- Non-RU season: block series or identity reassignment if any published
  edition exists. Other season metadata remains untouched.
- Existing merge edge: block deletion/endpoint rewrite if its old connected
  component has a retained title, including reverse and multi-hop aliases.
  Metadata-only changes are unchanged. No title identity is inferred.
- TRUNCATE editions, entries or aliases (including CASCADE) is guarded only if
  the target table contains relevant sources. The relevant whole-table
  destructive action may not proceed. Empty/draft/legacy/RU-only fixture
  truncation remains possible.
- Ordinary creation of new entries or alias additions is not declared immutable
  here; migration 184's applicable active-sanction reverse check still governs.
  No full immutable edition ledger, new title publication authority or sports
  policy is introduced. Class definitions, stage operations, and participant
  personal fields have their own rules; this migration is not blanket protection
  of all official history.
- The admin permanent-delete preview gives a typed review HOLD for a directly
  linked or alias-connected participant or linked account. Preview traverses at
  most 257 identity nodes; a larger malformed component receives the same typed
  review HOLD even without a proven title, never a successful erasure preview. An unrelated RU or
  unlinked login is not subject to this new restriction. FK-driven failures are
  converted into the same conflict and storage cleanup does not start after a
  rolled-back database transaction.

The SQL uses the 184 shared sanction epoch for alias changes and series
transitions, preserves that trigger's ordering, touches it explicitly on
non-RU season ID-only updates and TRUNCATE. Parent SHARE NOWAIT locks close
publication/member and scope races. Stale RepeatableRead writers fail closed
rather than acting on an old snapshot, and ReadCommitted waiters refresh
before evaluating the retained source. No migration bypass or authorization
flag is added.

**Privacy/erasure HOLD:** this does not establish a legal basis for retaining
personal data or permission to deny a subject request indefinitely. In an
affected case stop the existing destructive route and obtain a separately
reviewed lawful retention/anonymization/deletion and sporting reconciliation
decision, including protocol URLs, alias recovery material and immutable
official witnesses. No release enables countries, performs real erasure,
rewrites historical rows or grants exception authority here. Direct deletion
of an unrelated account that leaves the participant source intact is not a
claim that all of that subject's personal data has been erased.

Native fixture requires explicit env, an exact isolated loopback PG18 database
named usd_country_title_provenance_test, empty data tables and exact SQL
migration checksums. Existing exact 184 title/sanction suite is unchanged;
for standalone regression apply 184 and this migration to its synthetic
exact183 preseed and run a test-only expected total adapter (185).
