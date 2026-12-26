# Проект контролируемого auto-deploy сложных пакетов миграций

**Статус: архитектура и контракт, НЕ реализованный допуск к живой миграции.** Штатная политика защиты не изменяется. Этот документ не является инструкцией по созданию approval-файлов, изменению schema pin, снятию карантина, отключению защиты или выполнению SQL на production.

## 1. Зачем две полосы выпуска

`deploy/home-pc/safe-schema-migration.py:migration_state` в прежнем установленном helper принимал 1–3 новых строго additive SQL-файла или один ранее закреплённый полный sport bundle. Проверяет неизменность существующих SQL и историю; произвольные функции, триггеры и backfill не относятся к этой полосе. Количество — дополнительный консервативный лимит, а не определение безопасности SQL. Увеличение счётчика не делает сложную миграцию безопасной.

Обычный auto-deploy сохраняет существующую SQL grammar. В текущем PR отдельно расширяется лимит для **чистого additive** пакета до 64 файлов, с агрегатными бюджетами 1 MB / 2 000 statements / 12 000 structural work units, независимо проверяемыми файлами и неизменной историей. Это не допуск complex lane; после review/установки нового root helper обычные безопасные релизы больше не блокируются только превышением трёх миграций.

Для сложных пакетов предлагается отдельная supervised lane: после разовой установки проверенного root-owned controller автоматизация сама подготавливает проверяемое предложение и evidence, а выпуск допускается только по узкому, независимо подписанному решению для **точного** перехода и окна. Никаких общих исключений для dollar-quoted SQL, произвольных SQL из manifest, произвольного проверочного кода из PR/кандидатного image или «достаточно зелёного CI». PR и CI доказывают исходники/сборку, не могут сами себе выдать разрешение изменять production БД.

## 2. Где нынешние проверки не покрывают сложный переход

| Существующий вход | Ограничение для сложной полосы |
|---|---|
| `auto-deploy.sh` | `--check` отклоняет пакет; автоматический вызов `--preflight-only` осуществляется только после простого additive check. Не снимать этот guard. |
| `safe-schema-migration.py:run_migration` | Контейнер миграции работает в `--network container:<api>`, поэтому этот путь не подходит после обязательной остановки API-writer. |
| `verify_live_history` | Пропускает уже rolled-back записи и может допускать применённый префикс pending набора. Для сложного bundle перед apply только полная точная исходная история, без rollback/посторонних/незавершённых; не продолжать «со следующего SQL» после аварии. |
| `apply_or_reconcile` | Проверяет неуменьшение числа строк, а не полную эквивалентность/специальные инварианты. Не расширять его generic reconcile для сложных SQL. |
| `release-approved.sh --preflight-only` | `initial-preflight` содержит только NEW/OLD/DB container ID и возраст. Не связывает архив/digest, полную DB identity, доказательство остановки writers, точные инварианты отдельной репетиции. Не является разрешением на complex migration. |
| `rehearse-schema-on-backup.sh` | Полное восстановление и row counts полезны, но не гарантируют прежние значения, schema/history fingerprints, допустимый backfill, rollback старых образов либо независимость хоста. |
| `deploy-status.py:guard_candidate` | Durable SHA сохраняется, но текущий `auto-deploy.sh` сверяет quarantine с тем же SHA; более новый main/ветка `ALREADY_CURRENT` могут не отражать незакрытую попытку сложной мутации. Новый durable journal должен проверяться **раньше** этих short-circuit. |
| `local-second-disk-approved` | Диск /dev/sdb1 на том же Ubuntu не является независимым off-host backup. Для complex lane недостаточно generic согласия на same-PC. |

## 3. Доверенный manifest и approval

Root controller и его проверочные профили устанавливаются отдельно от релизных image и checkout. Код исполняется только из проверенной root-owned версии, не из файла на текущем main от имени root. Проверочный profile содержит заранее изученные **ограниченные** operations/SQL/invariant predicates, а manifest не выбирает произвольный файл, команду, SQL, URL или контейнер. Версии профиля и контроллера входят в разрешение. Новый профиль требует отдельного code review, тестов и одобрения установки.

Предлагаемый канонический, строго типизированный документ `BundlePermit v1` (detached signature с независимым доверенным ключом владельца/делегированного reviewer; отдельный CI artifact может быть подписан OIDC, но не заменяет permit):

- protocol/version, nonce, issuer/key ID, срок действия not-before/expires, точная граница разрешённого maintenance window;
- полный OLD и NEW Git SHA, оба Git tree и Prisma tree SHA;
- полные упорядоченные OLD/NEW maps migration name → SHA-256 SQL bytes; новые имена строго после предыдущей истории; SHA-256 schema/config/lock; исходные миграции неизменны;
- обязательные digest API/frontend и их точные source revision labels; допустимый прежний immutable content ID/digest rollback baseline;
- фиксированные profile ID/version/hash (например, dormant Studio reader/feed #841), специальный rollback floor, разрешённые runtime flags (новая authority cutover не входит в выпуск);
- конкретный, отдельно одобренный scope: допустимый период недоступности записи, независимый backup destination/политика хранения, порядок восстановления старого приложения при отказе. Это не разрешение на удаление данных, DB downgrade или новый внешний provider.

Permit должен быть проверен на доверенном root-host, как самостоятельный signed object: reject duplicate fields, unknown fields, malformed types, noncanonical encoding, unsafe owner/mode, expiry/future timestamp, повтор nonce, несовпадение publisher/provenance, OLD/NEW/digest/main. Проверять artifact by opened descriptor (no symlink), rehash его при повторных шагах. Никакого произвольного marker «approved SHA», ручного receipt или самостоятельного подписания решением из кандидатного репозитория.

Для будущих запусков root заранее настраивает узкую политику доверенных ключей и reviewer scope по явному согласованию владельца. Автоматический prepare без мутации может работать постоянно; подписанный permit относится исключительно к указанному переходу. Существующее разрешение «сливай PR» не является согласием на остановку production writers, смену backup policy, SQL trigger/backfill или активацию Studio authority.

## 4. Интерфейс контроллера (предлагаемый, ещё не реализован)

- `inspect NEW OLD PIN`: read-only классификация, проверки source/runtime/signatures/history, показывает только закрытые reason codes и публичные SHA. Без permit статус `REVIEW_REQUIRED`.
- `prepare --attempt UUID`: будущая контролируемая подготовка, только после валидного permit для операций с production (остановка writers, свежий backup). До этого допускаются изолированное синтетическое тестирование, проверка source и safe planning. Не создаёт фиктивный PASS/evidence.
- `apply --attempt UUID`: **будущая** функция, отдельное ревью под реальный host/topology. Принимает только итог trusted controller из этого же durable attempt, не произвольный путь/receipt; никакого `force`, `skip-check`, generic allowlist или `migrate resolve/reset`.
- `recover --attempt UUID`: по умолчанию read-only диагностика; возможное согласованное reconciliation отдельной подписанной recovery policy только после полного доказательства, что SQL уже применён и ожидаемый результат сохранился. При partial/unknown state никакого автоматического повторного apply.

Эти названия — интерфейс проекта, а не команды, которые уже можно запускать на Ubuntu.

Предлагаемые статусы: `REVIEW_REQUIRED` (blocked, без автоматического допуска), `EVIDENCE_REQUIRED` (blocked, missing real evidence), текущие running phases + `QUIESCING_WRITERS` / `VERIFYING_REVIEWED_RESULT`; `REVIEW_RECOVERY_REQUIRED` (blocked, незакрытая мутация). Внести их в существующий закрытый protocol `deploy-status.py:REASONS` и тесты. Публичный status — только enum причин, attempt, candidate, timestamp; никакие URLs, данные БД, UUID backup-объекта, хэши частных строк и секреты не публикуются.

## 5. Durable evidence и единый lock

С точки входа соблюдается существующий exclusive FD 9 на настоящем `/run/lock/usd-home-deploy.lock`, root/private hierarchy, одинаковый inode, без пересоздания lock. Использовать узкую проверку `studio-reviewed-preflight.py:lock_held`; не принимать environment флажок как доказательство lock.

Предлагаемое private state: `/var/lib/usd-deployer/reviewed/<attempt>/intent.json` + bounded immutable evidence, manifest, proof hashes; один durable указатель на незакрытую попытку. Создание через exclusive-create/CAS, root 0700 directory / 0600 files, O_NOFOLLOW + fstat/проверка содержимого, canonical JSON без дубликатов, атомарное rename/replace и fsync файла + parent directory. Автоматический деплой обязан проверить outstanding intent ещё **до** ветки ALREADY_CURRENT/нового SHA. Таймер не может переписать или завершить чужой attempt. При SIGKILL/power loss считать durable intent активным, даже если публичная status запись пропала.

State transitions:

| Фаза | Необходимое доказательство/действие |
|---|---|
| REVIEW_REQUIRED | точный OLD/NEW, pipeline classified complex; ничего не изменено |
| PERMITTED | валидная подпись manifest/scope/nonce/window, exact main, CI, signed images, schema pin/source checks |
| WRITERS_QUIESCED | закрытый доступ к записи, остановленные writers и проверенная DB identity; snapshot fingerprints |
| BACKUP_VERIFIED | fresh PG18 archive + verified independently retrievable off-host copy, RustFS inventory+backup; exact immutable archive digest |
| RESTORE_VERIFIED | этот же архив успешно восстановлен в отдельной доверенной изоляции, точный SQL bundle применён, semantic proofs и rollback images проверены, cleanup доказан |
| APPLYING | непосредственно перед mutation повтор всех checks: writer state, DB identity/fingerprints, exact current main, signatures, evidence/permit freshness, inherited lock; durable/fsynced intent и guard до запуска |
| DB_VERIFIED | точная полная новая history, неизменная исходная история и ожидаемые relation/data/ownership/feed/ACL invariants, health и DB identity |
| PIN_PROMOTED | атомарное продвижение approved schema после semantic proof, новая durable стадия; cleanup receipt не превращает незакрытый attempt в успех |
| APP_ACCEPTED | exact verified new image identities, public acceptance, rollback floor, verified DB identity; только после этого durable completion/archival and normal deployment |
| RECOVERY_REQUIRED | любой неясный abort/crash/failure после начала изменения; блокировать все новые auto deploy до явной проверенной reconciliation |

Evidence contract (private, signed trusted verifier/owner controller, связанный с manifest SHA + attempt nonce):

1. Реальные полные container IDs, PostgreSQL system identifier и database OID; независимо зафиксированная identity из runtime API connection и локального psql, как в существующем read-only preflight; точный volume/PG18/service topology, проверка private deployment environment.
2. История всех старых миграций (имена, SHA, complete/rolled flags и fingerprint оригинальных полных history rows), digest multiset отпечатков строк/количество/physical relation identity по фиксированному проверочному профилю. PII/rows остаются в доверенной проверочной среде.
3. Полный immutable архива digest и length, verified off-host upload-and-read-back SHA/receipt, свежий RustFS backup/inventory proof, связанный с той же остановленной source snapshot. Отдельный host может подписать только реально проверенный результат: exact old/new image/signed digest, PG image ID, SHA архива, полный invariant result, старый reader/writer proof, candidate proof и verified cleanup. Выход `PASS` из stdout сам по себе не доказательство.
4. Доказательство quiescence и перечень writers/stop timestamps, lock identity, попытка/время/expiry, signed image and CI proof. Повторно проверить перед mutation, срок действия ограничен maintenance window. Не принимать evidence от другого DB/архива/attempt или до остановки writers; при изменении source fingerprints полностью переснять backup/rehearsal после остановки.

## 6. Host choreography — условия, а не готовые shell команды

1. **До downtime:** независимая synthetic репетиция, точные immutable images получены и аутентифицированы, source/CI profile verified; проверить место/память/owner maintenance slot. Точный OLD image и rollback reader должен быть доступен. Определить все реальные writers (API, фоновые worker, LAN/remote writes, DB-клиенты/репликация/cron, ручной backend) и доказать, что их можно остановить. Holder lock не является автоматически блокировкой SQL writers.
2. **Остановка записи:** закрыть ingress write paths и остановить все writer services с контролируемой политикой рестарта. Проверить DB не опубликована наружу, actual Compose internal network members и runtime DSN соответствуют доверенной топологии; неизвестное соединение/сервис/replication/cron — отказ. `pg_stat_activity` один недостаточен: подключение может появиться снова. Не менять production PostgreSQL roles/HBA «для обхода». При отсутствии подтверждённого способа исключения writers не применять migration вообще. Maintenance survives crash или оператор явно подтверждает восстановление безопасного состояния.
3. **Свежий backup и rehearsal:** с writers остановленными, создать новый PostgreSQL dump и RustFS checkpoint, проверить независимую копию/read-back; передать только по отдельно согласованному защищённому каналу на доверенный reviewer host (не публичный CI и не чат). На нём профиль #841 запускает exact Docker isolated restore с подписанными immutable API/frontend и PostgreSQL18 digests. Требуется прикладной rollback test старого образа, проверка candidate app/ACL в изолированных сервисах без отправки платежей/почты/push, а не только SQL probe. Долгое восстановление означает maintenance window; не запускать, если ресурсы/время не позволяют. Если writers пришлось возобновить, evidence недействительно, нужно заново.
4. **Live apply (будущая реализация):** под тем же FD 9 повторно проверить свежесть и whole evidence, DB identity/fingerprint/quiet topology and exact current main. Использовать root-owned dedicated migrator с точным подписанным candidate content ID, только разрешённым внутренним db-connected network, private verified runtime DSN, bounded operation and cleanup. Нельзя использовать нынешний `--network container:api` после остановки API, сеть нельзя выбирать из manifest. До любой live mutation durable journal + `deploy-status.py:guard_candidate`. Никакой прямой ручной SQL, изменение pin или `migrate resolve/reset`.
5. **После SQL:** проверить схему/данные по профилю (а не только rows count), оригинальные Prisma записи, точную new history, all invariants, DB identity/health. Если fail — держать защищённое состояние, не восстанавливать DB автоматически и не применять оставшийся SQL. Только затем под lock promote schema pin атомарно с fsync directory.
6. **Application handoff:** для dormant additive-authority profile после доказанной совместимости допускается контролируемо вернуть прежний API/old reader на уже проверенной новой схеме; пока irreversible authority выключена, он должен пройти реальную readiness. Затем versioned trusted handoff в `release-approved.sh` для image/frontend switch и существующего public acceptance (повторные обычные backup gates сохранить). Сейчас `release-approved.sh` ожидает работающий OLD API для precheck; нельзя обходить его через skip. Если OLD app нельзя безопасно запустить на новой схеме, нужен отдельный reviewed maintenance/read-only runtime + проверка candidate, а не принудительный старт. Для #841 этот переход ещё не доказан на real archived data. Перед switch снова проверить exact main; при drift после SQL старое приложение только если доказано совместимо, durable journal остаётся, новый SHA не допускается автоматически.
7. **Rollback semantics:** только verified application images, не DB downgrade. До release proof новые irreversible features остаются off; если public acceptance провалился, вернуть exact verified rollback images, проверить DB/ingress; сохранить quarantine и journal для отдельной recovery review. Успех провайдера CI/backup или pin promotion не равен APP_ACCEPTED. Аварийное восстановление DB по отдельному человеческому решению в изолированной копии, включая сохранение данных после snapshot; не автоматический reset.

## 7. Минимальный план реализации и проверки

Этап A, первый PR: только read-only classifier/manifest parser+pins, closed status codes, test fixtures + durable outstanding-journal reader blocks old ALREADY_CURRENT/new SHA. Никакого live apply, создания approvals или снятия quarantine. Старый safe helper сохраняет строгую политику. Не делать из generic `MIGRATION_CHECK_FAILED` автоматический переход к complex lane просто по ненулевому exit code: distinguish unsupported SQL from transient runtime/history failures. Точные reviewed manifest и profile классифицируются независимо.

Этап B: проверенный installer/owner policy integration, strict signature + root-private evidence storage, validated lock, operator-supplied topology attestations, off-host copy/read-back integration и tested recovery state machine. Публикует только `INSPECTED`/реальный bound evidence; команды live apply до отдельного review отсутствуют.

Этап C: после подтверждения реальной host/backup topology, maintenance behavior и независимых rehearsal outcomes отдельно реализовать dedicated quiescence/migration/switch orchestrator. Проверить versioned handoff existing release-approved + rollback readiness without skip. Ни manifest, ни кандидат не исполняют arbitrary test/helpers; controller root-installed profile dispatch только по whitelist ID/version/hash. Review actual DB roles/connection paths/systemd/docker resources. Отдельное разрешение пользователя на установку root helper/trust keys и controlled downtime/live change. После мутации нельзя автоматически удалить `failed-release-sha` как нынешний additive handoff до доказанного durable completion.

Test matrix (никаких архивов production в CI):
- parser/signature: extra/duplicate fields, unsupported versions/profile, bad key, nonce reuse, stale/future approval, altered OLD/NEW/source tree/digest/config, modified/deleted historical SQL, subset/reorder/extra migrations, candidate self-approval; old strict additive tests unchanged;
- root/snapshot: unsafe ownership/mode/symlinks, stale/changed file between check/use, wrong FD/inode/lock conflict, unrelated Docker network/session/DB identity (даже тот же container ID с иной PostgreSQL system identifier/db OID), schema pin mismatch, runtime URL redirection;
- backup/restore: unknown/wrong archive digest, mismatched data/history fingerprints, missing off-host proof, failed RustFS inventory, test proof before quiescence or from another attempt/DB, restore failure, nonempty dormant tables, missing/enabled wrong trigger, legacy writer rollback failure, old API ACL/rollback incompatibility, signed image tag drift, failed cleanup;
- concurrency/branch: new main during backup/rehearsal and immediately before mutation; writers reconnect/write after baseline; concurrent timer/installer/releases blocked under same lock; unknown/new SHA cannot outrun unresolved journal;
- durability: fault injection before/after fsync intent, in migration/cleanup, full commit before pin-write crash, partial/unknown SQL/rollback record refuse, power failure during pin replace, stale/consumed proof, APP switch rollback failure/public mismatch retain quarantine; no rerunning SQL by default; recovery requires new exact authorization and semantic proof;
- integration: disposable PostgreSQL18 fixture history 118→125 full integrity and old read/write probe, Docker lab with no public ports/remote host and exact local signed IDs; actual root helpers exercised in disposable test container, independent unit/negative/gate tests and release/rollback simulation. Live readiness only by actual production evidence in authorized maintenance window.

## 8. Почему Studio #841 ещё не допущен

Точный публичный old `3a920f8b85b9fc7368bdfc96a31d57e5484f7b69`, new `fc80a81e9aadf204efd586481d784e51c527bb7e`. Пакет добавляет семь SQL с функциями/триггерами/backfill и новой dormant authority: 118→125. Existing helper rejects >3 outside known reviewed sport bundle **до** разбора SQL; снятие численного cap оставит неразрешённую SQL semantics. Пользователь предоставил `MIGRATION_CHECK_FAILED`. Это подтверждает остановку, не доказывает конкретный stderr, успешный резервный dump или фактическую history. Публичный старый revision не доказывает число миграций на live.

Синтетическая репетиция native PostgreSQL18 показала 118→125 и 116 неизменных старых relations с fingerprint, dormant registry/feed и atomic old CMS writer rollback; это полезно, но не доказывает signed-container restore реально сохранённых production rows, boot старого/нового приложения, ACL/media consistency, independent off-host backup, writer quiescence, DB identity либо устойчивый live migration controller. Новая #841 private rehearsal tooling проверяет точные архив/SQL/images и SQL invariants, не создаёт admission receipt и не запускает application images. Нужен отдельный verified real-archive rehearsal и rollback proof на доверенной машине. В текущем запуске Docker-backed production archive rehearsal не выполнен, SSH не использовался, ни release, ни feature flags не менялись.

До получения этих конкретных доказательств оставить штатную блокировку, не выдавать PASS за production admission. Отдельно согласовать с пользователем verified owner-side operator capabilities (root installed trusted controller, доступ к DB backup/reviewer host, independent storage, maintenance window и полный writer inventory) и явное разрешение именно на контролируемый live transition. Никогда не «исправлять» проблему ручным изменением schema-pin / approval files / quarantine или превращением general SQL parser в bypass.
