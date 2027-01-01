# National venue candidate: scoped signing-key possession (internal only)

This is the next evidence boundary after the exact unsigned central preparation
and detached independent approval/central preparation signature. It is not a
lease issue or venue unlock, is not mounted by any route or CLI and cannot
authorize an export, offline operation, return apply, ACK, payment or handback.
No migrations, rows, key registration or production policy are added.

`checkVenueNationalFeePreparationPossessionV2(client,input,trust)` receives
the exact 12 private byte arrays (unsigned manifest, roster, scoped grant and fee
baseline; signed independent intent; signed central preparation attestation;
signed central challenge and two separate detached response signatures).
All bytes are snapshotted before any key export callback or query. The caller
must independently configure central/approver/device/actor public signing pins
and bind the expected server-generated challenge UUID to the exact actor user
and grant operation UUID. None may be chosen by the submitted artifact.

Each challenge is canonical UTF-8 JSON with schemaVersion 1 and purpose
`USD_VENUE_NATIONAL_POSSESSION_CHALLENGE_ONLY_V2`: authorityId, epoch,
packageId, stageId, manifestSha256, centralSignerKeyId, challengeId,
intentSha256, attestationSha256, attestationSignatureSha256, actorUserId,
actorGrantOperationId, actorGrantReceiptDigest, actorSignerFingerprint,
deviceSigningKeyFingerprint, issuedAt, expiresAt. The central signature has
the challenge purpose, the device response
`USD_VENUE_NATIONAL_DEVICE_POSSESSION_ONLY_V2`, and the actor response
`USD_VENUE_NATIONAL_ACTOR_POSSESSION_ONLY_V2`. Each signs the exact same
challenge bytes but a separately framed domain:
ASCII `USD\\0<PURPOSE>\\0schema=1\\0Ed25519\\0`, four-byte BE body length,
then body. No manifest signing or signing-key custody code is provided.

The challenge must start after genuine central preparation, be at most 120
seconds, and expire no later than independent intent and operation expiry. All
four proven signing fingerprints and the manifest encryption fingerprint must
be distinct. No caller assertion or submitted key substitutes native grant
head/scope or independently pinned key identity. Encryption-key possession and
durable device/actor enrollment are explicitly not proved.

The trusted PostgreSQL 18 UTC, bounded repeatable-read/serializable READ ONLY
transaction rechecks actual closed stage, full roster, accounting baseline
and native active scoped grant head. It additionally verifies the actual user
calendar marker, latest calendar and prepared-hold receipts and their canonical
digests/policy pins, exact current assignment draft, absence of incompatible
series/stage grants, and enabled national registry for every proposed grant.
This closes a stale raw-head evidence gap: disabling then reactivating a user
can leave the national admin receipt active while the calendar marker is null.
The new candidate refuses that state; existing raw-head proof alone made no
current-authority claim. This check is not a runtime release gate or login.
Any v1 legacy grant/review, even expired
or revoked, is a hold; candidate authority/package/intent/challenge UUIDs
must not collide with existing legacy or national fee-operation records.
Actual database wall clock is checked at start and end, not the transaction
start clock. Read view does not fence concurrent writes or prove a current
exclusive stage lease.

No challenge consumption is recorded. Replaying identical bytes within the
same fresh state and time window yields the same candidate digest and never
a permission or new record. A different signed challenge cannot substitute
the independently expected UUID; an existing payment/legacy UUID fails.
A future, separately reviewed durable stage authority writer must lock ownership
and consume challenge, package and authority identities atomically, enforce
actual enrollment and key custody, prove no competing venue, and revalidate
all evidence at commit. Expiry is never proof of handback. Handback must later
bind centrally durable applied return, exact device acknowledgment, terminal
journal hash and a locked authority transition; none exists here. No invented
sporting or legal policy. All authority flags remain false.

Tests use exact synthetic migration 187 in a fresh native PostgreSQL database:
valid distinct signatures, duplicate deterministic evidence, forged scope and
pin/nonce, actual already-used payment UUID, disabled actor, revoked legacy
authority, disabled/re-enabled stale calendar marker with actual route refusal, expired challenge in a held read view, and changed native accounting
baseline. No real data, service, keys or payments.
