# Title-only sanction alias boundary: actual PG18 synthetic scale regression

The independently reviewed 184 title guard and application precheck have a strict connected identity limit of 256. This fixture verifies that boundary against real PostgreSQL, not a mock and not production traffic.

Synthetic graph: 256-node chain, 256-node star later extended to 257, and 2,000 unrelated disjoint alias pairs. Five queries across both graph orientations verify all 256 connected nodes (including application FORMAT precheck), exclude unrelated pairs, then prove a published non-RU title at the opposite end holds the application and actual database sanction mutation. The oversized graph fails closed in resolver, application and database without a sanction being recorded.

On disposable PG18.7 exact184, the bounded sample (five SQL lookups with corresponding actual application prechecks and unrelated-pair lookup) took 416 ms on the first run and 85 ms on the repeated hardened fixture. These are local synthetic observations, not a production latency claim or a hard timing threshold. The raw and Prisma connections are both checked against the exact dedicated loopback database and port. SQL statement and lock timeouts bound the test; correctness and complete identity sets are the assertions. No records or sporting outcome are rewritten.

Run on a freshly created empty clone named `usd_country_title_alias_bounds_test`, from the independently migrated current source template (first 184 inventory fixed and exact whole migration history checked):

```sh
USD_COUNTRY_TITLE_ALIAS_BOUNDS_TEST=1 DATABASE_URL=postgresql://postgres:fixture@127.0.0.1:5432/usd_country_title_alias_bounds_test node --import tsx test/country-title-alias-bounds-native.mjs
```

All fixture identities and titles are synthetic; no production permission is conferred and no activation option is present.
