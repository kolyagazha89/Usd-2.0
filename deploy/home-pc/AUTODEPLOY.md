# Автодеплой USD: состояния попыток и безопасные повторы

Root-owned deployer продолжает проверять точный main SHA/CI, обе подписанные OCI identity, историю Prisma, fresh backup/full restore, строго добавочный SQL и откат API/frontend. Существующая выбранная оператором backup policy не меняется. Принятый второй диск того же ПК **не является off-host копией** и не закрывает финальные требования мастер-плана.

## Что происходит автоматически

| Состояние | Поведение requester |
| --- | --- |
| CI, образы, подписи или сеть ещё не готовы | Ожидание и повтор с ограниченным бюджетом; публичная ревизия пока не проверяется |
| Безопасная уже разрешённая добавочная миграция | Существующие check → fresh backup → full isolated restore → apply; затем образы |
| Отказ read-only migration check | Явный blocker без карантина: база ещё не изменялась |
| Нет политики, старая версия helpers, схема не подходит | Немедленный фиксированный код причины; без двадцати повторов неправильной ревизии |
| Прерван apply схемы | `SCHEMA_MUTATION_UNRESOLVED`: durable intent блокирует любой новый main и `ALREADY_CURRENT` до отдельного review |
| Прервано только переключение образов | Прежний per-SHA `failed-release-sha` guard остаётся; повтор того же SHA запрещён до проверки |
| Подтверждённо завершено | Проверяется SHA именно этой попытки, а не случайно обновившийся main |

Если запрос B присоединился к ещё работающему A, успех A не засчитывается за B. Завершённый другой SHA принимается только если независимый read-only main ref подтверждает, что это текущий main. Точный SHA исходного запроса принимается независимо от последующих коммитов; новый коммит обслужит следующая попытка.

## Протокол и права

`/run/usd-deployer/status.json` — root-owned 0644 в root-owned 0755 директории; только закрытый набор полей, SHA, timestamp, причины, phase и retryability. Systemd сохраняет RuntimeDirectory после завершения oneshot. Отчёт не содержит environment, путей, исключений, SQL, строк БД или journal. Attempt ID совпадает с systemd InvocationID; старый report после lock-busy/ранней ошибки не становится успехом.

`/var/lib/usd-deployer` остаётся 0700. Перед live mutation атомарно и с fsync записывается private `failed-release-sha`. Он очищается только после подтверждённого завершения или подтверждённого отказа до switch. Прерывание после guard может потребовать ручной проверки даже если mutation фактически не успела начаться — это намеренная консервативная граница, а не разрешение повторять неизвестно завершившийся SQL.

### Долговременный schema mutation intent

`failed-release-sha` — прежний per-SHA application-release карантин; он остаётся отдельным от `/var/lib/usd-deployer/schema-mutation-intent.json`. После успешного strict SQL check, fresh backup и полного восстановления, под тем же эксклюзивным lock миграционный helper выполняет внутренний `--prepare-intent`: сверяет источник, точный исходный и кандидатный SHA/Prisma-tree, full API/DB container identity, кандидатный OCI image ID и точный private preflight receipt. Создаёт root-only 0600 JSON `prepared` через atomic no-replace link и fsync файла + StateDirectory, затем передаёт одноразовый токен только непосредственно следующему `--apply` (не в журнал). Старые helpers без prepare не могут начать SQL этим путём. `--apply` повторяет проверки, сверяет token и exact binding, под тем же lock переводит intent в `applying` с атомарным fsync **до** SQL. После post-apply checksums/history, проверки исходной БД и сохранения row counts, fsync schema pin и расходования receipt только этот же вызов проверяет full container identities и pin, записывает `verified`, сохраняет отдельный root-only `schema-mutation-verified-<nonce>.json` для аудита и убирает active marker с fsync StateDirectory. Обычный подтверждённый завершённый релиз и штатные daily backups не блокируются audit-файлами.

Любой оставшийся active marker (даже `prepared`, `verified`, повреждённый или dangling symlink) означает неизвестную границу операции. Таймер останавливается **до** fetch/pull/new main/`ALREADY_CURRENT`; direct release, legacy initial helper и обычный installer/`--review-quarantined-schema-release` не могут обойти blocker. `SCHEMA_MUTATION_UNRESOLVED` — фиксированное blocked/non-retryable состояние, candidate может быть null (новый main даже не запрашивался). Проверять journal/состояние только read-only. Не удалять/перемещать intent, не подставлять token, не редактировать pin или approvals, не делать `prisma migrate resolve/reset`, не повторять старый или новый SHA вручную. Универсального recovery/clear CLI намеренно нет: разбор требует отдельного exact-candidate code/operator review с проверкой исходного и нового immutable source/image, Prisma history каждого SQL (включая частично применённые), фактической identity БД, истории backup/restore и сохранности данных/совместимости прежнего writer. Не выводить приватный intent/receipt/token в чат или логи. Незавершённое старое per-SHA состояние, созданное до обновления helper, не является доказательством отсутствия мутации; его нужно разбирать по прежнему reviewed recovery path. При отсутствии доказательств активный intent сохраняется и никакой автоматический релиз не выполняется.

Requester исполняется без root и сохраняет единственную прежнюю sudo-команду `systemctl start usd-auto-deploy.service`. Дополнительно читает публичный InvocationID без sudo. Нет checkout на privileged runner, Docker socket, production secrets или новых прав. Отчёт/протокол не разрешает релиз и не создаёт approvals.

У release executor протокол 3: старый executor без глобального schema-intent guard нельзя смешать с новым controller. Installer обновляет executor перед controller под общим lock; несовпадение протокола блокирует apply даже при прерванной установке. У status/request протокол 1. Установка новой версии доверенных executables выполняется контролируемо, а не из произвольного public PR.

## Лимит создания копий при повторных попытках

Обычная миграционная классификация и проверка protocol 3 выполняются до копий. Root-private `backup-copy-attempts/<SHA>.1.json` создаётся с exclusive create и fsync до первой копии; сбой/ребут/новый main не снимает отметку. При повторном SHA статус `BACKUP_ATTEMPT_CONSUMED` блокирует новую копию; оператор после точного согласования владельца вправе запросить единственную `.2` в исходной подтверждённой связке SHA+deployed+pin. Глобально не более трёх зарезервированных попыток (включая ошибки) в скользящем окне 24 часа, также сохранён старый per-SHA лимит, порог свободного пространства и полная проверка объёма/устройства. Не очищать ledger, не переиспользовать старый бэкап, не обходить guard. `BACKUP_DAILY_BUDGET` — ожидание окна, `BACKUP_BUDGET_STATE_INVALID` — проверка ledger, без копий.

## Разовое обновление Ubuntu

После review и CI использовать **точный одобренный checkout** согласно `docs/UBUNTU_RELEASE_ACCEPTANCE.md`. На Ubuntu:

```bash
sudo bash deploy/home-pc/install-local-deployer.sh
sudo python3 deploy/home-pc/release-readiness.py --live --json
systemctl cat usd-auto-deploy.service
```

Installer берёт общий deploy lock, устанавливает проверенные root-owned helpers/service, не включает timer, не чистит quarantine, не меняет schema/backup approvals и не трогает production DB/containers. Уже включённый timer сохраняет своё состояние. Для первого нового автоматического запуска должны быть выполнены все исходные host prerequisites.

При отсутствии активного schema mutation intent явный операторский `--review-quarantined-schema-release` допускает один повтор
текущего проверенного main SHA. Для совпавшего quarantined SHA требуется свежий
read-only `usd-safe-schema-migration --check` с текущим private schema-pin и
root-only `.env`: проверяются deployed API identity, связь pin с deployed source,
неизменность старых миграций, live history/checksums и additive SQL. Pin мог
законно продвинуться после предыдущего релиза; сравнение только с bootstrap pin
не подтверждает текущее состояние. Ошибка проверки сохраняет quarantine.
Успех переносит marker в `reviewed-failed-release-<SHA>` для аудита, не применяя
SQL и не подменяя approvals. Повторный review того же SHA запрещён. Если
копия ещё не была зарезервирована, обычный service launch повторяет только
необходимые проверки. Если durable attempt уже был израсходован, таймер
НЕ создаст новую копию: требуется отдельное явное одобрение владельца на один
точный `--reviewed-backup-retry SHA --owner-confirmed` после проверки прежней
работающей версии. Это не разрешает SQL replay, не удаляет quarantine и не
позволяет восстановить устаревшую копию.

Повтор application-only релиза с неизменным `backend/prisma` проверяется отдельно:
`usd-safe-schema-migration --check` сверяет прежний source tree с текущим pin,
точный образ работающего API, здоровье PostgreSQL и полную историю миграций
с контрольными суммами. Пропуски, дубли, незавершённые и неизвестные миграции
блокируют повтор. SQL и pin в этом режиме не изменяются; `--apply` для одинаковых
деревьев по-прежнему запрещён. Это не требует добавлять фиктивную миграцию.
Снятие immutable/append-only атрибута по-прежнему разрешено только для исходного
bootstrap baseline. Обычная установка без флага сохраняет карантин.

После штатной попытки доступны read-only команды:

```bash
/usr/local/libexec/usd-deploy-status read
systemctl show usd-auto-deploy.service --property=InvocationID --property=Result --property=ExecMainStatus
```

Проверить `RuntimeDirectoryPreserve=yes`. Проверить оба `/usd-release.json` и `/release`, журнал root service и безопасный реальный rollout. **До установки и двух unattended SHA-релизов на Ubuntu автодеплой не считать live accepted.**

Если schema pin отличается от bootstrap: runtime source-of-truth — `/var/lib/usd-deployer/schema-pin`; старый `/etc/usd-auto-release-schema` используется только установщиком для первого bootstrap. Не подменять pin ради зелёного статуса.

## Проверки

`python3 deploy/home-pc/test-deploy-status.py -v`, `test-request-deploy.py`, `test-deploy-diagnostics.py`, `test-release-readiness.py`, `test-safe-schema-migration.py`. Root-only mocks `test-auto-deploy.sh`, `test-release.sh` — только изолированная CI/контейнерная среда. Production Docker/PG18 rehearsal остаётся обязательным в Home PC safety CI. Status metadata не является доказательством off-host backup или полной продуктовой приёмки.
