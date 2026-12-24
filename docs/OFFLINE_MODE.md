# USD 2.0 — Offline operation and synchronization

Status as of 2026-11-13: **LAN workflow implemented in code, NOT physically released**. The Windows one-click package boots an isolated shared API/PostgreSQL/RustFS/Caddy hub; the original USD admin UI displays a restricted event-day workspace and LAN LIVE. The signed stage export, 19-table durable journal, encrypted full-result upload, transactional central import and exact acknowledgment are implemented (PR #542). Automated tests passed on its PR; laptop/router/two-phone field acceptance and deployed Ubuntu synchronization are still required.

**User experience goal:** judges must use their **existing USD accounts and roles**, not remember separate venue-only addresses, and automatically see the familiar administration workspace restricted to registrations, participants/cars/configurations, inspections and results. Offline operation must stay on the **shared LAN database**, never on each judge's independent local browser storage. Return to Ubuntu must never drop unacknowledged writes.

**Existing staff login implemented:** the ADMIN-only stage export encrypts
verified active judges and administrators with AES-256-GCM and a separate
256-bit key; Windows imports their original UUIDs/emails/bcrypt verifiers
and limits judge roles to event permissions. No plaintext central password
hashes are stored in the signed JSON. The key is delivered separately,
protected by Windows ACL until enrollment. DEMO remains isolated.
**Outstanding release blockers:** device trust in the local Caddy CA,
router/DNS configuration, a truly transparent switch of already-open public
`app.usd-russia.ru` sessions to the LAN origin and physical disconnected-WAN
acceptance on a laptop/router/two phones, followed by central Ubuntu
ACK/reconciliation. Do not claim field readiness from CI alone.

**Scope:** no photographs are required in the stage-return package; on-site photo uploads are deliberately disabled, not silently dropped. The offline pilot below remains a separate emergency fallback and does not replace the LAN hub.

### Implemented pilot — encrypted local inspection drafts

- Authorized ADMIN/judge with `inspections.create` opens **День соревнований → Подготовить автономный пакет** while the public API is available; only the current stage's display roster is included.
- A short-lived (max 72h) minimal stage package is encrypted with AES-GCM-256 / PBKDF2-SHA256 (310k iterations) and held in IndexedDB. The operator chooses a separate 14+ character passphrase; no password, auth token or private API response is stored in the service worker.
- `/offline-event` is a separate, passphrase-protected page that remains usable after loss of public internet once a build-specific **static-only** service worker is installed. Its scope is limited to this route and does not displace the existing push worker.
- A disconnected operator can find an entrant by number/name/car/class and save a durable, **LOCAL_ONLY** inspection draft with a mandatory failure reason.
- Existing registration QR deep links can now be resolved **locally** against the sealed stage roster, with strict origin/stage/UUID checks. The browser may offer camera scanning through BarcodeDetector in supported secure-context browsers; URL/registration-ID paste and number search remain accessible without camera or Internet. QR never authorizes operational actions. An existing inspected/cancelled registration cannot be silently changed; duplicate local drafts are rejected.
- Drafts do **not** become official results. After reconnection the original judge can explicitly import each decision into central inspections using `POST /inspections/offline/sync`. The server rechecks RBAC, actor, active registration, stage state, prior inspection and recorded results. Successful operations are written atomically with a durable audit receipt; replays with the same UUID and payload return the original acknowledgement, while conflicts stay encrypted locally.
- The browser does not silently auto-send, auto-retry, or delete local drafts. Every accepted response is sealed back into IndexedDB before processing the next decision. Connection/authentication failures leave remaining operations pending, and changed server state becomes visible `CONFLICT` requiring manual review.
- A new package cannot silently replace an existing vault and its pending drafts. Manual removal is an explicit destructive operation, after reviewing outstanding work.

**Still open before event use:** signed/audited stage export and full hub import; initial local schema/media staging; host-only local WLAN authentication; router Wi-Fi acceptance; shared multi-judge writes with local event audit journal; central replication/reconciliation of registrations, inspections, class changes and official results; device/role revocation; independent conflict resolution; field tests on unplugged WAN with target laptop, router and iPhone/Android. The per-device fallback is supplementary, not approval of full offline mode.

The architecture and acceptance requirements below remain authoritative, even when this first pilot has passed CI.

## Goal

An event must continue operating when public internet or mobile networks are unavailable. Registration check-in, participant lookup, technical inspection, queue management and result entry must not depend on a live connection to the public website.

Offline mode is a first-class operating mode, not merely a service-worker cache.

## Recommended architecture: three levels

### Level A — venue local hub (preferred for a full event)

Before the event, an authorized ADMIN downloads a signed, versioned event package to a venue hub device (laptop or mini-PC). The hub runs a local USD event service and database. Judges' phones connect to a dedicated local Wi-Fi network using a router/access point, then open the event workspace at a local address even without an internet uplink.

The hub is the local authority for the event while disconnected:
- one shared event dataset for all connected judge devices;
- immediate sharing of check-ins and inspection status across devices;
- a local operation log and audit trail;
- no dependency on public DNS, a CDN, Cloudflare, Railway, or mobile data during the event;
- clear local-network health indicator and explicit offline-event banner.

A local hub is the best option when multiple judges must work simultaneously without internet. It must be prepared, tested, secured and powered before the event. It must not expose its local admin API to the public internet.

**Mobile camera / HTTPS constraint:** browser camera access generally requires a secure context. Do not assume that opening an HTTP page at a private LAN IP will allow QR scanning on every phone. The implementation must test target iOS/Android browsers and choose a secure-context strategy before the event (for example, a pre-installed PWA served from its valid HTTPS origin with a deliberately designed local sync channel, or a venue hostname with a valid certificate and local DNS). Provide a non-camera fallback such as manual registration-number search and, where supported, scanning an uploaded QR image. Avoid mixed-content requests and never make a certificate/DNS setup a last-minute event-day dependency.

### Level B — device offline mode (fallback)

A judge's phone or laptop can hold a controlled local event package in IndexedDB and a durable queue of pending operations. A PWA service worker caches the app shell and essential assets, but event data and writes live in IndexedDB, not only in browser cache storage.

This mode is useful for a single device or as a fallback if the hub fails. Independent offline devices cannot instantly share changes. If several devices are offline independently, their edits can conflict; reconciliation must preserve every submitted operation.

### Level C — connected online mode

When the public service is reachable, clients use the normal API. The local hub or device queue syncs to the central PostgreSQL-backed service and receives explicit per-operation acknowledgements.

## Event package preparation

Before an event, ADMIN explicitly creates and downloads an offline package containing only the minimum data needed:
- stage ID, stage version and current status;
- participant and registration identifiers, participant number, display name and team if needed;
- car and configuration snapshots needed for class inspection;
- selected classes and class rules needed at the venue;
- inspection checklist version and permitted values;
- necessary schedule and venue notes;
- opaque QR credential mappings for registrations in the package;
- permission-policy version and package creation timestamp.

Do not bundle unnecessary contact details, birth dates, private profiles, consent evidence, unrelated historical data, credentials, API secrets, or other private data. Package creation and export are audited. Package data has configurable expiry and can be revoked when a device/hub reconnects; remote revocation cannot reach a permanently offline device, so packages must be time-limited and protected.

The package is versioned and integrity-checked. The UI shows which stage and version are loaded, when downloaded, expected event date, and whether data is stale. Never silently replace a package while it has unsynchronized operations.

## QR in offline mode

- QR contains an opaque random credential or short opaque registration reference; never encode a participant's name, phone, email, car details or other personal data.
- The offline package has a mapping from QR credential hash/reference to the local registration record. A scan resolves locally without the public API.
- The local hub validates the credential against its package and event state. Device-only fallback uses the same package mapping.
- QR is not authentication for privileged actions. A signed-in judge/admin session and local authorization are still required.
- The scanner shows stage, participant number, participant, car, classes, and inspection state. It warns for invalid/unknown QR, wrong stage, cancelled registration, expired package, and already-inspected registrations.
- Manual search by participant number, name or car remains available.
- If a QR token is rotated or revoked centrally while offline, the local copy cannot learn this until sync. Keep tokens opaque, scoped to registration/event, time-bound where practical, and never treat QR possession as proof of identity for high-risk actions.

## Durable operations and data model

Every offline write is an immutable operation envelope with:
- globally unique client-generated operation ID (UUID);
- event/stage ID, entity type and entity ID;
- operation type and payload limited to fields the actor may change;
- actor ID and cached role/permission version used when recorded;
- device/hub ID and monotonically increasing local sequence number;
- client timestamp for display only, never the sole source of ordering or trust;
- base entity version/revision read before editing;
- schema version and integrity metadata;
- sync state: pending, sending, acknowledged, conflict, rejected, or needs-review.

The server enforces unique operation IDs and idempotent replay. Retrying the same operation must not create duplicate inspections, registrations, results or payment events. Server acknowledgements are stored locally. Do not clear an operation from the queue until the central service or local hub has durably acknowledged it.

Offline timestamps can be wrong or manipulated; authoritative audit timestamps are assigned by the server on receipt. Preserve client event time as informational metadata only.

## Synchronization protocol

1. Establish an authenticated connection to the central API.
2. Exchange protocol/schema version and device/hub identity.
3. Upload queued operations in stable sequence order, using bounded batches.
4. Server validates authentication, current authorization, stage status, payload schema, referenced entities, uniqueness and business rules.
5. Server transactionally records accepted operations with idempotency keys and returns per-operation acknowledgements.
6. Rejected or conflicting operations remain visible locally with a reason; never silently discard them.
7. Download server changes since the last acknowledged cursor/revision.
8. Reconcile local projections, preserve audit history, and mark only acknowledged operations as synced.
9. Resume after network loss from the last acknowledged cursor; use exponential backoff with jitter and a manual “Sync now” control.
10. Display last successful sync, pending count, conflicts and failures. “Saved locally” means durable local save; “Synced” means central acknowledgement. Never conflate these states.

## Conflict and business rules

Do not apply generic last-write-wins to business-critical records.

- **Inspections:** preserve the existing one-inspection-per-registration rule. Duplicate attempts resolve to the existing inspection or a visible conflict, never silently overwrite it.
- **Results:** offline result entry may be captured as a draft if explicitly allowed, but official publication requires central approval/publication. Preserve ADMIN-only result editing/deletion.
- **Registrations:** enforce participant/stage/class uniqueness and one-car-per-registration locally and again on the server.
- **Payments:** an offline payment marker is a recorded claim/receipt event, not a full accounting ledger or fiscal receipt. Preserve actor, amount, currency, method and local time; reconcile and audit on reconnect.
- **Participant/car changes:** use base revision checks and field-level reconciliation where safe. For conflicting identity or class/configuration fields, require an authorized human to choose; preserve both values and audit the resolution.
- **Stage/rules changes:** package includes a rules/version snapshot. If the central stage is closed or rules changed while offline, flag affected operations for review rather than blindly accepting them.
- **Deletion/cancellation:** use tombstones/revocation events. Never infer deletion from a missing row in a downloaded snapshot.

## Connectivity and white-list restrictions

Critical event workflows must not rely on a public allowlist, external fonts, third-party scripts, external QR services, CDN images, or a remote identity provider after the event package/hub is prepared. Bundle essential UI assets locally. Test that the event app works with DNS and internet blocked while local Wi-Fi remains enabled.

Do not promise that a public domain will always be allowlisted. A local network with a venue hub is the robust option when mobile data and public-site access are unavailable. The hub must be reachable by local IP or local network name and must not require public DNS.

When public connectivity is partially available, sync should use the configured central API only when reachable. Local work must continue if the API, DNS, or public CDN fails. Avoid automatic reloads that could discard local state.

## Security controls

- Use encrypted transport on local networks where feasible and protect hub access with authenticated judge/admin sessions.
- Use short-lived event-specific access and the minimum necessary dataset.
- Encrypt sensitive local storage where feasible; protect the hub with disk encryption and OS access controls.
- Do not cache access tokens or private API responses in shared caches/service-worker CacheStorage.
- Separate event package data from general participant profile data.
- Record package creation/export, device assignment, sync, conflict resolution and administrative override.
- Apply server authorization again during sync. A cached permission snapshot enables local work but does not guarantee an operation remains centrally authorized after revocation; privileged or disputed operations may require review.
- Provide a secure end-of-event procedure: sync, verify zero pending/conflicts or document them, then erase/revoke local package data according to retention policy.
- Define an incident procedure for a lost device/hub. A permanently offline device cannot receive remote wipe or revocation.

## UI requirements

Always show one of these states:
- Online — central server connected;
- Local event network — connected to venue hub, public internet unavailable;
- Offline — working from this device's local package;
- Syncing — pending operations being transmitted;
- Attention required — conflicts/rejected operations exist;
- Stale package — event/rules data may be outdated.

Each relevant record shows local-save status and central-sync status. Pending/conflict counts are visible without opening settings. A diagnostics screen lists failed operations and retry controls without exposing secrets.

## Acceptance tests

1. Open the event workspace once, disconnect mobile data and public internet, restart browser/device, and confirm the prepared event still opens.
2. Scan participant QR codes with no public internet; correct registration opens locally.
3. Complete an inspection offline, reload the app, and verify it remains in local storage.
4. Two judge devices connected to the venue hub see one another's updates without internet uplink.
5. Two independent offline devices making conflicting edits do not silently overwrite one another on sync.
6. Interrupt sync after the server commits but before the client receives the response; retry does not duplicate the operation.
7. Duplicate inspection submissions remain one inspection and produce a clear outcome.
8. Invalid/expired/wrong-event QR codes fail safely without revealing participant data.
9. Unauthorized operations are rejected server-side even if stale local UI showed the action.
10. The offline client cannot publish official results; central approval/publication rules remain in force.
11. The app distinguishes locally saved, pending, acknowledged, rejected and conflicting data.
12. End-of-event checklist confirms all accepted operations synced and outstanding issues reviewed before local data cleanup.

## Rollout plan

### Offline P0
- Define operation envelope, idempotency and per-operation acknowledgement.
- Implement event package export/import and integrity/version checks.
- Add IndexedDB persistence and offline queue to the PWA.
- Implement local QR lookup, offline inspection capture and explicit sync status.
- Add diagnostics and recovery tests.

### Offline P1 — multi-judge resilience
- Build the local event hub service and local Wi-Fi runbook.
- Add shared local event state, local authentication and durable hub database.
- Test complete event workflow with public internet physically unavailable.
- Add conflict review UI and controlled reconciliation.

### Offline P2
- Extend offline support to more workflows only after validating consistency and privacy requirements.
- Optional signed export/import recovery package for devices unable to connect to the local hub.

Do not claim offline readiness until acceptance tests run on target phones/laptops and local network hardware at a simulated disconnected venue.

### BassRace final protocol and weak connections (Race Control)

The central ADMIN import remains available only after stage completion. The shared LAN server cannot mutate global stage status: its pinned PUBLISHED stage can accept the final protocol after the races via the same ADMIN preview/explicit confirmation screen. Archive and other stage IDs are denied before querying registrations. The service validates the signed admission snapshot at preview and commit, including expiry; it never falls back to an empty local ban table. Class/sticker changes and results are journaled and returned with the stage; printed places are preserved. BassRace is not spectator LIVE. Central completion/publication remains a separate online action. The PostgreSQL LAN and central return integration tests cover the swap and replay; physical disconnected-WAN and Ubuntu acceptance are still required.

After an uncertain registration POST, the existing form checks the active registration by exact stage/participant/car IDs; if no server response can be confirmed it does not automatically send another POST. This is not a new local write queue or a separate LAN registration path.

### Черновик #823: сверка исходного пакета 2 и возврата 3 на центральной стороне

Это **проверка доказательств, не синхронизация и не разрешение на применение**. Для репетиции используйте отдельную PostgreSQL 18 с данными, созданными специально для теста. Штатный экспорт по-прежнему выпускает прежний формат; не создавайте и не исправляйте строки выдачи вручную в действующей БД.

В рабочем дереве проверяемой версии, с установленными зависимостями `backend`, используйте административную команду ниже. Нужны отдельно сохранённый оригинал подписанного пакета (содержит персональные данные и токен), доверенный открытый ключ центра, зашифрованный возврат и его фраза. Передайте фразу **через stdin**, не аргументом. В окружении приватного сеанса задаются `VENUE_RETURN_STAGE_ID`, независимый `VENUE_SIGNING_KEY_FINGERPRINT` центра и `VENUE_RETURN_READONLY_DATABASE_URL` центральной учётной записи с правом только SELECT на Stage, VenueSyncAuthorization и AuditLog. Боевой `DATABASE_URL` как запасной вариант не используется.

```sh
node backend/scripts/apply-complete-venue-return.mjs --check-issued-pending \
  /secure/original-stage.json /secure/trusted-central-public.pem /secure/return.json
```

Сверяются подписанный оригинал и две записи, создаваемые при выдаче одним коммитом: разрешение площадки и журнал экспорта. Ключ ноутбука берётся только из уже закреплённого разрешения, новый ключ здесь не привязывается. Для проверки требуется, чтобы **на момент чтения БД** оставались действительными разрешение, исходный пакет и возврат. Отозванная выдача, дублирующая или несовпадающая квитанция, закрытая публикация результатов и журнал с операциями вне интервала от выдачи до формирования возврата не проходят проверку. Просроченный файл не проверяется задним числом.

Успех: `CENTRAL_READ_ONLY_NOT_APPLIED`, время проверки, этап, SHA-256 исходника и счётчики; `databaseSynchronized: false`. Отчёт не содержит строк регистрации или секретов и не является подтверждением установки на ноутбуке, проверки текущих центральных конфликтов, применения или восстановления данных. Не удаляйте локальный журнал. По-прежнему нужны совместимые штатные writer/reader, отдельное хранение исходного пакета, затем проверка физического LAN и восстановленной связи.

#### Кандидат расширения БД и выдачи 2 (не для production)

- Миграция `20261224160000_registration_pending_equipment` снимает `NOT NULL` только у ссылки на версию регистрации и разрешает `NULL` только для `ON_SITE` с явным признаком отсутствовавшего в день въезда оборудования. Сохраняет запрет удаления ранее использованной версии через `ON DELETE RESTRICT`. Никакие существующие строки и служебные версии не преобразуются.
- В синтетической центральной БД `usd_return_ci` на loopback PostgreSQL 18 команда обычной регистрации на месте при `NODE_ENV=test` и `USD_PENDING_EQUIPMENT_REHEARSAL=true` создаёт настоящую регистрацию со стартовыми номерами без версии/фиктивной конфигурации. Позднее заполнение дополняет исходный снимок, не подменяя его. На рабочей или LAN БД этот флаг не разрешает ни запись без версии, ни выдачу формата 2. Старые writer/reader продолжают поддерживать прежние заявки без переключения флага.
- Существующий ADMIN `POST /stages/venue/:id/staff-export` принимает явный `packageFormat: 2` только в той же изоляции. Формат 2 всегда включает отменённые UUID и существующие USD ID; повреждённые архивные записи требуют сверки. Все данные получаются одним repeatable-read снимком, подписываются прежним Ed25519 ключом и проверяются точным LAN-валидатором до атомарной записи grant и аудита. Старый экспорт не выдаёт записи без версии. Grant формата 2 отдельно помечен как **только для проверки**; legacy HTTP и ручное применение не допускают его к записи, даже через старый подписанный возврат. Новый публичный переключатель не появился.
- Reader-first: сначала отдельно установить и проверить совместимые чтение и журналы в центре и на ноутбуках; затем подготовить полноценные выдачу/возврат, сроковую привязку оригинала и согласовать их на физическом LAN. **Не сливать миграцию в production для включения поля.** При появлении хотя бы одной строки с `NULL` откат на старый Prisma reader или возврат `NOT NULL` небезопасен; SQL должен отказать в откате, а оператор сохраняет расширенную схему и совместимый reader до утверждённого восстановления. Нельзя конструировать фиктивные данные ради отката.
