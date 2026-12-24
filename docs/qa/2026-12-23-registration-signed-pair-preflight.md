# Equipment at registration: signed venue round-trip (read-only)

This rehearsal answers one question: can a package describe a person who registered
on site without an equipment version and preserve that historical fact on return?
It neither applies the journal nor registers anybody. The normal stage importer
still uses format 1 and the normal central return reader still uses format 1/2.
A separate preflight reads a baseline in format 2 and a return in format 3.

**Sources of trust:** use the central public key installed independently, the
stage ID and digest from the central issuance receipt, and the trusted venue
public key and its separately pinned fingerprint. Do not copy the expected
digest or fingerprint from the USB payload. Both packages must be within their
normal validity windows. A later addition to the configuration remains separately
documented; no garage record or day-of-event configuration is invented.

## Run locally

From the repository or Windows kit directory containing the script, with Node.js:

```text
node pending-equipment-interchange.mjs BASELINE.json CENTRAL_PUBLIC.pem RETURN.json VENUE_PUBLIC.pem STAGE_UUID BASELINE_RECEIPT_SHA256 VENUE_PUBLIC_KEY_FINGERPRINT
```

Provide the return passphrase on standard input using a trusted local input
source; do not include it in arguments, shell history, screenshots, logs or chat.
Success prints READ_ONLY_NOT_APPLIED with stage, digest, document format and counts;
failure returns exit code 1 without printing the package contents.

**Regression checks:** run `node --test deploy/venue-lan/test-*.mjs backend/scripts/venue-sync/*.test.mjs`,
`python3 deploy/venue-lan/build-windows-kit.py --check` and
`python3 -m unittest discover -s deploy/venue-lan -p 'test_distribution.py'`.

**Not a deployment gate by itself:** size-limited synthetic fixtures, actual
signatures and the deterministic Windows download are exercised on Linux.
No live database, Windows host, complete journal apply, schema promotion,
production package issuance or online/offline create operation is tested here.
Use the normal receipts, database rehearsal and independent physical parity
checks before admitting any new production writes.

## Повторная регистрация: отличать отмену от замены истории

Проверка формата 2→3 идёт от подписанного исходного состояния этапа по журналу вперёд. Отмена сохраняет ID регистрации и присваивает отрицательный архивный номер. Только при явном переходе той же регистрации из CANCELLED в ACTIVE на месте допустим выбор другой реальной версии этого же автомобиля или «заполнит позже». История ACTIVE, владелец, автомобиль и предоставленные позднее центральные сведения не переписываются. Архивная запись с поздним подтверждением остаётся для ручной сверки. Отмена допустима лишь после удаления связанных классов, номеров и индивидуальных инспекций. Любой результат из исходной ведомости или журнала, даже если позже пришло событие удаления, и завершённый этап требуют ручной центральной сверки вместо смены оборудования. Событие изменения статуса этапа проверяется относительно подписанного исходного статуса; открытие завершённого этапа не обходит ручную сверку в этой репетиции. Отдельно проверяются основной и дополнительные занятые номера, принадлежность номера классу, повторная запись на тот же автомобиль, старые служебные версии и последовательность создания нового участника и автомобиля. Для нового протокола явное удаление регистрации вместо отмены требует ручной сверки.

Регрессии с независимо подписанными исходным и возвратным файлами: null→A, A→B и B→null с явной отменой, вход с закрытой регистрацией, устаревшие состояния «до», чужой автомобиль участника, повторное чтение. Чтение одного пакета два раза не является повторным применением в центральной БД. Старые форматы и их обработчики не изменялись.

### Изолированная репетиция PostgreSQL 18

Использовать **новый пустой локальный кластер** на 127.0.0.1 с нетиповым портом, ролью `usd_venue_root`, БД `usd_venue_rehearsal` и стартовым параметром сервера `-c usd.rehearsal=registration_823`. Не использовать настоящий ноутбук этапа или рабочую БД. Защитная проверка откажется работать с другим хостом, ролью, именем, серверной меткой, версией PG или непустыми предметными таблицами.

1. В каталоге `backend` установить зависимости и выполнить `prisma migrate deploy --config prisma7.config.ts` с адресом отдельной тестовой БД.
2. Передать этот адрес в `USD_REHEARSAL_DB_URL` и выполнить `node scripts/rehearse-venue-registration-transitions.mjs`.
3. Сценарий подтверждает, что действующая схема не принимает NULL. В **одной транзакции с обязательным откатом** моделируется расширение схемы и проверяются реальные FK, занятые номера, уникальность автомобиля на этапе, запрет пустой конфигурации для предрегистрации и разрешение явного отложенного заполнения на месте. Состояния «до/после» шести изменений читаются из PostgreSQL и проходят проверку в подписанном файле дважды. До и после возврата сохраняются одна регистрация и две заранее созданные реальные версии; новая служебная версия не появляется. После отката проверяется восстановление NOT NULL и отсутствие тестовых объектов.

Это не миграция поставки и не новый режим публичного приёма: отдельными этапами остаются совместимые читатели API, штатное создание регистрации, настоящий экспорт/установка на LAN, центральное транзакционное применение формата 3 и его повтор, а также проверка на реальной Windows-площадке без WAN. Защитные переключатели этим изменением не меняются.


### Совместимость с проверками настоящего установщика

При подготовке будущего формата 2 из распакованного нового комплекта (или каталога репозитория со всеми скриптами) можно запустить отдельную проверку. Старый контейнер, куда смонтированы только два legacy-скрипта, не загружает новый модуль при обычной проверке:

```text
node import-stage.mjs BASELINE.json CENTRAL_PUBLIC.pem --check-pending-stage BASELINE_RECEIPT_SHA256
```

Для среды действуют те же локальные ограничения stage UUID, DB-адреса и отдельно закреплённого отпечатка центрального ключа, что и для обычного установщика. Проверка не соединяется с БД и использует всю существующую проверку классов, сезона, профилей, конфигураций, дат, инспекций и результатов. Вывод содержит только числовые итоги и SHA, без публичных или личных сведений участников. `applicable:false` означает, что писатель ещё не совместим; не подменять им штатную сухую проверку из Windows-установщика. Legacy форматы и обычные режимы установки не меняются, а формат 2 отклоняется ими до загрузки Prisma и подключения. Сам объект отчёта невозможно передать как план записи. Новая миграция, writer и обратный apply по формату 3 остаются отдельными этапами.
