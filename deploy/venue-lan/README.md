# USD venue LAN hub — same USD admin, event-only Wi-Fi workspace (field acceptance pending)

> **Windows 10/11:** одно окно `USD-Control.cmd`, в нём установка,
> запуск и остановка LAN, импорт профилей, новый этап, экспорт, LIVE и сертификат.
> Первичная загрузка этапа проходит через вход ADMIN по HTTPS без ручных ключей.
> Старые CMD-команды сохранены для восстановления, но на рабочем столе один ярлык.
> Автостарт после входа в Windows. Подробности:
> **[START-WINDOWS.md](./START-WINDOWS.md)**. Для настоящего этапа «USD — Онлайн»
> сначала синхронизирует подписанный журнал с Ubuntu и ждёт подтверждения;
> без подтверждения переноса локальные данные сохраняются.

**Agreed primary architecture:** the laptop is a local USD server; a dedicated
router/AP connects every judge's phone to **the same local API, PostgreSQL and
RustFS bucket**, with no upstream Internet required during the event. The shared
LAN hub is the source of on-site state. A phone's isolated encrypted browser
package is an emergency *fallback*, never the primary judge workflow.

## LIVE results on the isolated Wi-Fi — first vertical slice

Once the server has a **properly provisioned local stage and results**, open
`http://<laptop-LAN-IP>/venue/live` from phones, tablets or a screen on
the same router Wi-Fi. No public Internet, DNS, or public API is required.
The board refreshes every 4 seconds; on connection loss it keeps the last
successful snapshot and marks it stale. It shows directions, classes,
start numbers, places and scores, and hides non-public participant/car names.
The event-day workspace links to it when venue mode is enabled.

`GET /venue-api/results/venue-live` is **404 on the normal Ubuntu API**:
only `USD_VENUE_LAN_MODE=true` plus a valid pinned `VENUE_STAGE_ID` on
the isolated laptop can enable it. The `VENUE_STAGE_ID` in the venue
`.env` must equal the signed stage UUID, and preflight rejects placeholders.
This is not official publication on `app.usd-russia.ru`.

**New event-day fix (2026-11-12):** the signed export carries the published
 legal/consent/regulation texts and the exact season status. The importer
 creates local site settings from only centrally approved public documents
 and keeps the local season ACTIVE only when the signed source says ACTIVE.
 This fixes the former on-site profile/registration failure caused by missing
 local legal settings and a default DRAFT season. If central legal approval
 or published rules are missing, local on-site registration stays blocked;
 never invent an approval.

**Remaining release gates:** the shared LAN database, 19-table durable write journal,
Windows one-click installer, signed stage import, result entry/LIVE scoreboard,
full encrypted journal upload and central transactional ACK are implemented and
covered by automated checks. This does **not** establish a physically accepted
competition: test an actual Windows laptop, router, iPhone and Android with
WAN disconnected, then prove real central replay on Ubuntu before approval.

**Same USD identities (2026-11-13):** real signed exports now include
an **AES-256-GCM-encrypted** subset of verified active administrators and
event judges, preserving central IDs, emails and password verifiers. A separate
256-bit unlock file `usd-venue-access-<stage>.key` must be passed privately
to the Windows installer. The signed stage JSON does NOT reveal password
hashes, and the separate key is never put in the Git repository. On the LAN,
judges receive only the intersection of their existing permissions and the
fixed event-only scope; the Windows installer accepts signed real-stage packages only.
A trusted LAN origin and manual Caddy CA certificate trust are still needed:
the release does **not** automatically reroute arbitrary public URLs when WAN
fails. Validate the exact router, phones and Ubuntu sync before official use.

## Windows real-stage installation and repeatable season lifecycle

Download the Windows ZIP from the USD admin, extract it and open
`USD-Control.cmd`. Sign in as ADMIN, select a published stage, and choose
«Загрузить этап». The app downloads the signed snapshot, the public
verification key and the separate staff unlock key over HTTPS. Login
credentials and the access token live only in memory.

To update the app, close the window and copy the files from the ZIP into the
existing shortcut's working folder. Keep `.env`, `local-private`, stage
workspaces and all Docker volumes. Opening the shortcut picks up the new UI.
«Установить или обновить сервер» checks the server version. Installation stops
if it finds an older trial or another retained venue DB in the Docker project.

For subsequent events choose a different published stage and select «Загрузить этап». The installer retains the
**same Compose project, PostgreSQL database, RustFS and Caddy CA**, archives the
previous journal locally, and imports the newly signed stage in one transaction.
No central ACK or WAN is required for switching a prepared stage with cached
compatible images. Shared identities/configurations are reused without replacing
local edits. Historical stage rows are read-only; the root-owned active pointer
selects judging and each stage has an independent hash chain/export. The root
connection is present only in the short-lived importer, never in the API.
Identical import retries are read-only. The new stage workspace retains its own
signed baseline/access key/receipts. Historical export/online actions do not stop
current judging. Keep all workspaces and volumes; this is not off-device backup.

The updated kit requests the optional offline USD ID index from a supporting
server. A browser export still downloads the old format by default; enable
«USD ID без интернета» only for the updated kit. The index covers active
registrants in that package, not all USD profiles. It expires with the signed
package (up to 72 hours). Keep the registration QR or search by participant
number/name if the index is missing, expired, or the athlete got a new USD ID
after export. For an installed stage, use the existing signed directory refresh
to update the index without replacing registrations or judging data. The
central site does not know whether an exported package was installed and must
keep its fallback. Neither the old nor the new sports QR authorizes offline
Market handoff.

The former trial generator and synthetic trial package tests are no longer
distributed. Run the realistic signed import, Postgres 18 reconciliation, and
two-phone disconnected-WAN acceptance suites instead.

## Stage-only handoff (signed export; NO automated import yet)

The primary Ubuntu server can now create a **read-only, 72-hour, stage-only**
JSON snapshot for the venue laptop. The Admin-only endpoint is
`GET /stages/venue/<stage UUID>/export`, accessible in
**Админка → День соревнований → Скачать пакет для ноутбука (LAN)**.
Every export records a central audit event; it does not write the venue database.

The file includes only the selected stage, selected classes, active entrants,
their names, plate numbers, cars, configuration snapshots, assigned sticker
numbers, inspections and already-entered scores. It excludes passwords,
session tokens, emails, phone numbers, birth dates, and all unrelated stages.

**Prepare signing keys independently of the laptop.** On trusted Ubuntu only:

```bash
sudo install -d -m 0700 /etc/usd-venue-export
sudo openssl genpkey -algorithm ED25519 -out /etc/usd-venue-export/signing-private.pem
sudo chmod 0600 /etc/usd-venue-export/signing-private.pem
sudo openssl pkey -in /etc/usd-venue-export/signing-private.pem -pubout -out /etc/usd-venue-export/signing-public.pem
# Store the base64 PEM as VENUE_STAGE_SIGNING_KEY_B64 in the protected Ubuntu
# API environment with root-only permission (do not put it in git or logs).
# The laptop gets ONLY signing-public.pem; never the private key.
```

This opt-in backend variable is deliberately **unset by default**: without a
private key the endpoint returns HTTP 503. Configure and redeploy the API using
the normal CI/backup/schema gates. Never copy any USD production JWT/S3/DB
credentials to the venue laptop.

After the ADMIN downloads a JSON package through HTTPS, transfer it to the
laptop over an encrypted/trusted medium. In `deploy/venue-lan` run:

```bash
node verify-stage-package.mjs ./stage-file.json ./signing-public.pem
```

The verifier checks Ed25519 signature, payload SHA-256, public-key fingerprint,
short validity window, origin stage consistency, numbers/class references and
absence of account-secret fields. **Verification prints only a short stage
summary and NEVER imports or modifies database records.** The operator must
retain both file and public key securely and should not distribute the JSON
through a public web link or messaging group.

**Implementation checkpoint:** a controlled stage-only PostgreSQL importer
is available with a default no-write dry run and explicit single-stage apply.
It reconstructs minimal relational dependencies, preserves the signed
registration configuration snapshot and public-visibility flags, imports
inspections, classes, numbers and existing results in one transaction, and
refuses any nonempty local competition database. Equipment configurations
are only FK placeholders, **not** copies of the complete equipment history.
There are still **NO** local staff account/role setup, actual media transfer,
bidirectional central sync, conflict review or two-phone acceptance. Do not
use this build for official on-site judging.

## What this commit sets up

- Separate `usd-venue` Docker Compose project with isolated PostgreSQL 18
  volume, RustFS object store, the pinned normal USD API/frontend images, and
  Caddy local HTTPS. **Postgres now has distinct bootstrap superuser and
  restricted `usd_venue` app accounts**; only the database service receives
  the bootstrap password, while the API/migrations use the non-superuser
  app principal. This is checked by the real PG18 acceptance suite. **Nothing** reuses `usd-home` production DB or volumes.
- The gateway publishes port 443 (authenticated judging) and port 80 (read-only spectator TV only) on **one RFC1918 laptop LAN IPv4 address**.
  PostgreSQL never publishes a port. RustFS bucket/console provisioning binds
  to `127.0.0.1` only, not to Wi-Fi clients.
- The frontend loads `/usd-venue-config.js` before its application; the
  public release's script is disabled by default. In venue mode, requests
  use `/venue-api` on the current origin, reverse proxied to the local API.
  An invalid venue-mode API path fails closed instead of sending event data to
  `api.usd-russia.ru`. No public DNS or domain changes are needed.
- Separate secret variables and preflight checks refuse public listener
  addresses, floating Docker tags, production DB hostnames, root S3
  credentials in the API and common sample defaults.

**The hub is NOT operational for an actual competition yet.** In particular,
the first empty local DB cannot become an event stage automatically. A signed
stage-scoped import, reviewed Prisma schema migration, required local media
copy, proper local event journal, user/role seed and reconciliation protocol for
*all* registration/inspection/result writes are not implemented. Do not use
this scaffold with real participant data or as the active judging authority.

## Safe preparation on the laptop, before an event

1. Set up Docker Compose on the **venue laptop**, not the Ubuntu production VM.
   Plug the laptop into a dedicated Wi-Fi router/AP. Disable guest/client
   isolation, reserve a stable private IPv4 address for it, disable router
   WAN management and UPnP, and restrict laptop firewall ingress to
   the expected Wi-Fi subnet. Phones and laptop must stay on this LAN.
2. Install the source for the **approved** USD commit and pull both immutable
   GHCR images, plus pinned PostgreSQL 18, RustFS 1.0.4 and Caddy 2 images
   **before** disconnecting the router WAN.
3. Copy `.env.example` to the untracked `.env`. Generate **venue-only**
   `VENUE_DB_ROOT_PASSWORD` (30+ chars) for `usd_venue_root`, a completely
   different `VENUE_DB_PASSWORD` (20+ chars) for `usd_venue`, and JWT secrets; create a RustFS root admin credential only for
   provisioning, then a separate IAM service account restricted to the venue
   bucket for the USD API. Never reuse Ubuntu production keys, snapshots,
   participant exports, SMTP configuration or Tailscale access tokens.
4. Run `python3 -m unittest discover -s . -p 'test_*.py' -v` and `python3 preflight.py` from
   `deploy/venue-lan/`; inspect `docker compose config` and ensure only
   the laptop LAN IPv4 appears on 443.
5. For a disposable environment only, `docker compose up -d db rustfs`
   starts storage. Root S3 provisioning is available only on the **laptop**
   at `http://127.0.0.1:19000` and the local RustFS Console on
   `http://127.0.0.1:19001`. Create `usd-venue-media` and its scoped IAM
   credentials before starting the API. Do not expose these ports to the AP.
   **Important upgrade:** do NOT reuse a `venue_db` volume created by the
   original scaffold in which `POSTGRES_USER=usd_venue` was superuser.
   The new gateway and import CLI refuse that unsafe role; on a genuine
   historical volume, preserve a separate backup and plan a controlled
   migration. Never run `down -v` on a volume containing event results.
6. Before any writes, download the signed stage snapshot and trusted Ed25519
   **public** key onto the laptop from separate trusted sources. Inspect the
   selected stage UUID, approved Docker image SHA and RFC1918 IP in `.env`.
   Authenticate the public signing key over a **separate trusted channel**,
   then pin its DER/SPKI SHA-256 in `VENUE_SIGNING_KEY_FINGERPRINT`:
   ```bash
   openssl pkey -pubin -in signing-public.pem -outform DER | sha256sum
   ```
   Never trust the fingerprint provided **inside** the downloaded JSON by
   itself. The dry run and importer refuse a mismatch with the pinned key.
   From `deploy/venue-lan`, run the **read-only** command:
   ```bash
   bash ./bootstrap-local-stage.sh ./stage-file.json ./signing-public.pem --dry-run
   ```
   To migrate the **isolated empty venue DB** and import the stage exactly
   once, use the same script with `--apply`. It requires a real terminal
   and exact stage UUID confirmation, runs `prisma migrate deploy` only
   inside `usd-venue`, checks the signed packet and refuses any existing
   venue competition data. Keep an encrypted backup of the package and
   verify the stage result counts. Never run database reset/resolve commands
   or copy secrets/volumes from production Ubuntu. Applying is a DEV
   demonstration until local role and sync acceptance is complete.
7. Local gateway uses Caddy `tls internal`: clients must explicitly trust
   the **venue's own CA** to access `https://<laptop-LAN-ip>`, use secure
   refresh cookies and enable camera-based QR scanning. Export its certificate
   from the *venue* CA volume once started and install/trust it on each judge
   phone before the competition. Do not disable browser TLS verification or
   rely on HTTP or public ACME during the event. Revoke trust when no longer
   needed. Test iOS and Android separately.
8. Exercise the local gateway with WAN unplugged. No background sync or email
   delivery is implicitly enabled; a future audited, explicitly approved
   sync run must reconcile the local operation log with the central Ubuntu API.

## Creating separate, on-site staff accounts (no online user transfer)

**After the signed stage is imported** into an empty `usd-venue` database,
the laptop operator uses a terminal **on the laptop**, not Ubuntu, to
provision independent staff identities:

```bash
bash deploy/venue-lan/provision-venue-staff.sh admin operator1
bash deploy/venue-lan/provision-venue-staff.sh judge judge-01
bash deploy/venue-lan/provision-venue-staff.sh judge judge-02
```

Each command requires a local interactive terminal and a unique strong
password twice. No password is sent to public API, copied into `.env`,
included in shell arguments or exported to a cloud service. Accounts
have synthetic login identifiers like `judge-01@venue.invalid`,
which are **not real mailboxes**; they only exist in the laptop DB.
Passwords are salted with bcrypt and checked by the usual USD login/refresh
guards. The local admin has normal `ADMIN` permissions on this **isolated
one-stage laptop**. Local judges are `PARTICIPANT` accounts with an
immutable `venue-judge` custom role allowing venue check-in, inspection
and **creation** of measurements, but not correction/deletion of results,
user administration, global settings, imports or integrations.

Open `https://<laptop-private-LAN-IP>/login` to sign in, and
`/admin/event-day` to judge after the local data is loaded. On-site
spectator LIVE at `/venue/live` is read-only and needs no login.

**Guardrails:** the CLI refuses any unrelated existing users, any
database containing multiple stages, altered judge permissions, duplicate
login handles or a production database URL. `venue-judge` is a system
role and cannot be edited in the USD administration UI.
This is first-stage development: staff account provisioning is covered
by regression tests, but full local acceptance and central reconciliation
are not yet complete.

## Durable offline operation journal — prerequisite for safe return sync

The signed-stage installer now executes `install-journal.sql` **after**
the one-time signed stage import and **before** the local API is usable.
Only the bootstrap `usd_venue_root` account installs its own
`venue_private.operation_journal` table and append-only trigger functions.
The API's `usd_venue` DB account can only **SELECT** it; attempts to
UPDATE/DELETE the log are rejected by PostgreSQL permissions. On startup
the Nest API verifies that exactly the pinned stage is present, its
DB user is **not** superuser, and all **19** trusted journal triggers are
enabled, otherwise the local API refuses to start.

Mutations of stage, participants, cars, equipment FK rows,
registrations, primary/extra numbers (including BassRace), inspections,
results and disqualifications are recorded with before/after JSONB.
Every entry stores a predecessor SHA-256 hash and its own digest;
the global PostgreSQL transaction advisory lock serializes appends and
the log rolls back when a judging transaction fails. The real PG18
acceptance verifies that a judge's new result **and** an admin correction
produce contiguous, cryptographically matching entries, while the
independent API account cannot erase the journal.

**Privacy warning:** this journal contains participant/vehicle details
from the venue data. Encrypt the laptop disk and offline backups, never
publish this table or send it to unrelated users. It deliberately omits
local password, refresh-session and role tables.

**IMPORTANT:** the journal is a durable *source* for future reconciliation,
**NOT an automatic internet sync**. A venue-signed export and controlled
central full-journal import are available; see COMPLETE-RETURN-UBUNTU.md.
Photo uploads are intentionally disabled in venue LAN mode, and no photo
transfer is required for a normal competition day. Physical LAN acceptance
and Ubuntu deployment checks are still required.
Do not erase the venue volume after competition until every accepted result
is independently verified on the central server.

## Secure USB return-package export (read-only, does NOT apply to central)

After the venue day, use a **separate local Ed25519 keypair**, created
once on the laptop and kept outside Git and the running Nest API:

```bash
mkdir -p ~/usd-venue-private
chmod 700 ~/usd-venue-private
openssl genpkey -algorithm ED25519 -out ~/usd-venue-private/venue-return-private.pem
chmod 600 ~/usd-venue-private/venue-return-private.pem
openssl pkey -in ~/usd-venue-private/venue-return-private.pem -pubout \
  -out ~/usd-venue-private/venue-return-public.pem
openssl pkey -pubin -in ~/usd-venue-private/venue-return-public.pem \
  -outform DER | sha256sum
```

Deliver the **public key and verified DER-SPKI SHA-256 fingerprint** to
the USD central administrator over a separately authenticated channel
**before** the competition. Never put the private key on the USB stick.
On the laptop (Linux, with Docker, same private Wi-Fi), after judges
finish and stop making changes:

```bash
bash deploy/venue-lan/export-venue-return.sh \
  ~/usd-venue-private/venue-return-private.pem ~/usd-venue-private/return-output
```

The Windows operator export derives the encryption secret from the signed stage's random sync capability, without asking for a password. The standalone Linux USB helper retains its own passphrase flow. It
reads one transactionally consistent journal snapshot (REPEATABLE READ),
checks the complete PostgreSQL SHA-256 chain and the original signed
stage import's `sha256`, signs the snapshot using Ed25519 and encrypts
the entire payload with **scrypt + AES-256-GCM**. It writes a new
`usd-venue-return-*.json` at mode `0600`, refusing overwrites. All
participant names, vehicle details and measurements remain hidden
inside the ciphertext. Only a short non-personal summary is printed.
The Windows backup remains encrypted; do not send the signed stage capability token or private files to anyone. For transfer and recovery, use the authenticated online synchronization.

The central administrator can check the file **without a database**.
Use Node 22+ and the trusted public key, stage UUID, central signed
baseline SHA-256 and separately verified public-key fingerprint:

```bash
node deploy/venue-lan/verify-venue-return.mjs \
  ENCRYPTED_RETURN.json TRUSTED_VENUE_PUBLIC.pem \
  ORIGINAL_STAGE_UUID ORIGINAL_IMPORT_SHA256 TRUSTED_PUBLIC_KEY_FINGERPRINT
```

The verifier reads the passphrase from standard input. Do not type it
on the command line or put it in a script or Git repository. Successful
verification reports `READ ONLY, NOT APPLIED`.

**A return export is NOT a sync.** The central USD server does not yet
apply any return event or acknowledge central conflicts, additional
registrations, changed numbers or media attachments. This workflow
provides an encrypted, authenticated and integrity-checked transport
for the future ADMIN-supervised sync. Never delete or reinitialize the
venue database after creating the package, and never declare official
public results imported until the central acceptance is verified.

## Read-only centralized conflict preview (still NO synchronization)

The USD administrator must independently download a **fresh centrally
signed** snapshot for the *same stage* after the event. The venue return
bundle and this new signed central snapshot MUST be authenticated using
**different trusted Ed25519 public keys and fingerprints**. Use the
original source signed-stage SHA-256 from the venue import audit log as the
`ORIGINAL_IMPORT_SHA256` baseline. The encrypted return package is opened
with the separate transfer passphrase supplied via stdin:

```bash
node deploy/venue-lan/preview-venue-reconciliation-cli.mjs \
  USB_RETURN_ENCRYPTED.json VENUE_PUBLIC.pem CURRENT_CENTRAL_STAGE.json \
  CENTRAL_EXPORT_PUBLIC.pem STAGE_UUID ORIGINAL_IMPORT_SHA256 \
  PINNED_VENUE_PUBLIC_FINGERPRINT PINNED_CENTRAL_PUBLIC_FINGERPRINT
```

The script performs **zero** network requests and **zero** database writes.
It verifies the return AES-GCM envelope, Ed25519 signature and expected
stage/baseline, then independently verifies the latest centrally signed
stage roster. It compares Result writes and number allocations by stable
IDs and registration-class links; it flags duplicate classes, stale
values, occupied sticker numbers, deleted registrations or already
published central results. The report contains only technical SHA-256
record identifiers, counts and machine-readable reasons, no PII or scores.

Categories are: `READY_FOR_REVIEW`, `ALREADY_PRESENT`, `CONFLICT` and
`MANUAL_REVIEW`. Even a READY result is **NOT imported**. Participant,
vehicle, equipment, extra numbers, inspections and cancellations always
require manual reconciliation because a signed central stage export
does not contain all dependencies and privacy fields. A central roster
contains ACTIVE registrations only, so a missing entry is NOT proof it
can be safely inserted.

**This is preparation for the final stage-authoritative write/ack API,
not a way to apply offline records.** Do not declare the venue synchronized
or delete its database on the basis of a successful preview.

## Mandatory release blockers

- Validate the new signed-stage import with a **real** isolated PostgreSQL
  on the laptop; complete equipment/media integrity transfer and package
  revocation policy. Imported stage, RBAC and rules must agree on both sides.
- Single-site multi-judge workflow (check-in, registration, inspection,
  configuration exceptions, result entry) with a durable venue operation log.
- Safe, idempotent central sync with per-operation acknowledgments, RBAC,
  server-authoritative numbering and conflict resolution; tests for retry
  after central commit, interrupted network and clocks drifting.
- Explicit venue network-health screen, audit and failed-sync queue, end-of-day
  backup/transfer/cleanup procedure, on-site UPS/power-loss recovery.
- **Real** 2-phone + router + laptop drill: unplug WAN; simultaneous judges
  see each other's changes; restart laptop; finish inspections/results; reconnect
  and verify all eligible operations acknowledged centrally with zero loss.
- Central `app.usd-russia.ru` release and Ubuntu acceptance remain separate.

Do not call USD offline-ready before the above acceptance.

## Central operator import of existing-class measurements (partial, NOT a full sync)

A controlled central PostgreSQL operation can review and insert signed new
participant-stage inspections for **existing central registrations**, followed by
new `Result` records when registration/class and PASSED inspection exist. It never accepts new registrations, class-specific inspections,
numbers, deleted/updated results, equipment or photos automatically. Every such
event stays `PENDING_MANUAL` and remains in the encrypted USB package. An earlier result INSERT with a coherent chain of later ranking/score updates
is safely collapsed into its final value with receipts for every signed event;
inconsistent or privacy-changing histories remain pending for manual review. Central results must NOT already be published.

**Before attempting this operation:** the ADMIN should confirm the original
signed-stage SHA-256 baseline, trust the venue Ed25519 key/fingerprint through a
separate channel, make and verify an Ubuntu database backup, review the previous
read-only conflict report, and retain the laptop database and USB copy. Do not
export or log the private signing key or the decryption password.

Run the command on a trusted central Ubuntu maintenance environment with Node,
backend `pg` dependency and an authorized **central** `DATABASE_URL`. The
environment must not point to the venue database:

```bash
cd backend
export VENUE_RETURN_STAGE_ID='UUID-OF-ONE-STAGE'
export VENUE_RETURN_BASELINE_SHA256='64-hex-original-stage-package-sha256'
export VENUE_RETURN_TRUSTED_FINGERPRINT='64-hex-trusted-venue-public-key-fingerprint'
export VENUE_RETURN_OPERATOR='USD ADMIN responsible for import'
# DATABASE_URL is loaded securely from existing central server maintenance config.
read -r -s -p 'USB transfer passphrase: ' TRANSFER_PASSPHRASE; printf '\n'
printf '%s' "$TRANSFER_PASSPHRASE" | node scripts/apply-venue-return.mjs \
  /secure/RETURN.json /secure/TRUSTED_VENUE_PUBLIC.pem --dry-run
# Only after explicit review, reliable backup and a second independent check:
export VENUE_RETURN_APPLY_CONFIRM="$VENUE_RETURN_STAGE_ID"
printf '%s' "$TRANSFER_PASSPHRASE" | node scripts/apply-venue-return.mjs \
  /secure/RETURN.json /secure/TRUSTED_VENUE_PUBLIC.pem --apply
unset TRANSFER_PASSPHRASE
```

The command verifies AES-GCM, the Ed25519 venue signature, fixed fingerprint,
stage ID, original baseline, TTL and all journal-event ordering. A serializable
transaction locks the central stage, rechecks current unpublished state, existing
result identity and class uniqueness, participant admission and PASSED inspection.
An accepted inspection or result and its `AuditLog` provenance receipt commit together; a
retry recognizes the **same signed event** and avoids duplicate writes. An identical
central score with no matching receipt is a conflict, not proof of successful sync.

After applying verified scores, the CLI attempts a retryable rebuild of rankings
and records using the existing backend services (run `npm run build` before use).
If that step fails, it reports `finalization=REQUIRES_ADMIN_RETRY`; re-running
the **same signed package** resumes without duplicating measurements. The
program deliberately exits with status **3 even if scores were inserted**:
official publication, media and all non-supported venue
events still need central reconciliation and a separate verification. Do not
interpret a zero pending count as a completed competition import. Do not delete
the venue DB, reset the journal, publish official results or announce release.

**Release still blocked:** full registration/class/number/inspection/media
reconciliation; end-to-end verified record/ranking rebuild; durable central acknowledgements
covering the whole journal; reviewed issue/conflict resolution UI; physical
Windows + router + two phones with WAN unplugged; reboot and exact-state checks.


## Windows one-click signed encrypted return (operator kit)

For a **real signed stage only**, the reviewed Windows distribution includes
`USD-Export.cmd` and the desktop shortcut `USD — Экспорт`. It runs the
same read-only, encrypted USB journal exporter as the Linux recovery workflow.
No central production credentials or key material are stored in the laptop.

- The launcher requires the original READY stage identity and requires the signed real-stage identity.
- A network-disabled, one-shot Docker process creates an Ed25519 signing key
  only once in the separate persistent `usd-venue_venue_return_keys` volume;
  the private key is mode 0600 and the service uses uid 1000 afterwards.
- Only the **public** key and its independently verifiable SHA-256 fingerprint
  are copied to `local-private/return-output` on Windows. Keep the private
  Docker volume protected and back it up securely.
- The operator enters a separate strong transfer passphrase in a masked dialog.
  It passes over stdin, not the command line, and never appears in logs.
- The helper exports a new, non-overwriting `usd-venue-return-*.json` containing
  the authenticated and AES-256-GCM encrypted journal. Do not email the password
  alongside the USB file.
- The action never calls the central API, makes no synchronization claim,
  and does not remove the local database, journal, media or private key.

A package can be reviewed using the existing independently pinned central
preview and partial import tools. **This is a recovery/return export, not
automatic full synchronization.** New registrations, classes, participants
and media remain release blockers until the central importer acknowledges them.

## Full signed central return (v2 journal, human acceptance)

For a signed real stage use `COMPLETE-RETURN-UBUNTU.md`. Windows `USD — Онлайн` now creates the encrypted USB return file **before** stopping the local server; a failed export keeps the LAN stack running. Central `apply-complete-venue-return.mjs` validates signed table coverage, inserts participant/car/configurations/equipment/numbers/registrations/inspections/results in one PostgreSQL SERIALIZABLE transaction, fails atomically on data or policy conflicts, and uses auditable idempotent receipts. This is **not** an automatic media migration or a completed field release. Signed v1 packages and journals with incomplete link coverage remain blocked from full import. Do not erase local data until media and all central results are independently accepted.

### Offline photos policy (release decision)

Offline judging does not use photographs: the API rejects photo or file
upload, completion and removal in `USD_VENUE_LAN_MODE=true`. Existing images
remain on the central service, and organizers can add new photos after the
competition on the main website. The signed journal continues to reject
changed local photo URLs rather than incorrectly marking broken references
as synchronized. Therefore copying binary photos from the laptop is **not**
a requirement for accepting a photo-free stage.


### Pending registration round trip (isolated candidate, not an operator command)

The legacy Windows/USB installer still accepts format 1 only. Its existing export
likewise refuses a format-2 receipt, even with no events; a roster refresh from
an older package cannot update a format-2 receipt.

The gated rehearsal runs against two distinct migrated PostgreSQL 18 databases.
It imports a real centrally signed format-2 baseline into an empty venue,
retains the cancelled entry and its NULL equipment version, and writes the
stage and receipt in one transaction. Repeating the same baseline preserves
local changes; a different signed baseline for the same stage is rejected.
After installing the actual venue journal triggers, the rehearsal reactivates
the retained row, allocates a start number and class, and collects a format-3
return from that journal. Central read-only verification checks the return
against the issued grant; **no central replay, acknowledgement or grant
consumption occurs**. The installation-file TTL applies to a fresh installation. An already
installed stage may export after that TTL only using the exact historical
format-2 installation receipt recorded inside the validity window. The
local and central verifiers still require an unexpired transfer grant;
central verification requires the authoritative issuance audit to have
existed within the original signed validity window. New, mismatched,
late or duplicated receipts fail closed. The integration uses a short-lived
centrally signed fixture grant, sleeps until the installation file actually
expires, and verifies that a fresh import is refused while the existing
journal is returnable.
There is no operator feature flag or production CLI for
this path. Applying v3 centrally, shared-stage refresh, disconnected operator
UI and Windows/LAN field acceptance remain separate release gates.
