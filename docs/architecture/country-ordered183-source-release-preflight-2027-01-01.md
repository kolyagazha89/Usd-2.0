# Country release: exact 154 → 183 source-only review

The running site's last verified source reference is #937, `fd55dcd12ff86f65c33d6a2e320f6f05627fffed`.
The integrated country candidate is #943, `2cbcb3ca2e8f61e35cdba46913780f9fec841458`.
This utility is not a release controller, live database reader, approval manifest, or migration exception. It does not connect to a server, run SQL, or permit deploying any candidate.

## What is actually checked

* The immutable historical 154-source prefix, exact migration lock, entire ordered candidate inventory of 183 migration directories and Git mode/blob/content identity (canonical digest `dd2e0f6fba58ca413685ea0a9eb0b07456537d866c25d04c2709e0c7a269b9f6`).
* Exact predecessor/candidate Prisma schema, unchanged production seed and config, and the known pinned test seed transition. The predecessor schema was read from the exact published source commit, not a production database.
* Optional **external** normalized history comparisons: exactly 154, then every phase 155–183, including the known historical rolled-back audit row and its successful pair. Each phase must preserve every previous row byte-for-byte in its normalized representation. A report never authenticates the maps or marks production history verified.
* The unchanged ordinary additive validator refuses **all 29** new SQL files. This is deliberate: do not make the deployment bypass accept them simply by raising a migration count.
* Migration 168 explicitly retires the global season-year unique key. Before passing that contract boundary, prove old writer retirement, historic duplicates/rollback requirements, and a reviewed compatible release transition.

## Use on an isolated source export

```sh
python3 deploy/home-pc/country-ordered183-source-preflight.py /path/to/154/backend /path/to/183/backend
```

This checks local file bytes only. If an independent authenticated process has already obtained normalized checkpoint maps, the optional `--normalized-history` input checks their exact shape and equality but does not validate their provenance or substitute for restore evidence. A synthetic example must not be used as live evidence.

## What is still required

Exact live history and DB identity from an authorized host; writer quiescence and a fresh independent PG/RustFS backup; an isolated restore of that actual backup, old/new application compatibility and reviewed rollback; staged 168 contract readiness; independently signed artifact and controller evidence; operator release approval; separate reviewed legal/competition rules and explicit feature activation. Production writes remain prohibited in this utility.
