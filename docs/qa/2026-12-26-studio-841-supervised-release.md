# Студии #841: диагностическая репетиция полного перехода

**Статус 26.12.2026:** [#841](https://github.com/kolyagazha89/Usd-2.0/pull/841) слит в `main`, 19/19 PR workflow и 11/11 точных main-push workflow завершились успешно. Оба неизменяемых образа опубликованы и подписаны. Пользователь передал фактический статус Ubuntu для попытки `d89e593302ff45ac80413244c8200629`: сначала `running/BACKING_UP`, затем `blocked/MIGRATION_CHECK_FAILED`, `retryable=false` для `fc80a81`. Публичные app/API ещё отвечали HTTP 200 на предыдущем SHA. Это не свидетельство проведённой миграции.

## Зафиксированная граница

| Снимок | Commit | Prisma tree | Записей миграций по исходнику |
|---|---|---|---|
| Предыдущее опубликованное приложение | `3a920f8b85b9fc7368bdfc96a31d57e5484f7b69` | `99e85d8aa8dbc86d0fd9f3ba078f5a9d15cee0cf` | 118 |
| #841 | `fc80a81e9aadf204efd586481d784e51c527bb7e` | `27d6f5418b8e69c18943ce4d03b46797bb0c8017` | 125 |

Кандидатный Git tree: `f922376b7a9271b198a45e5ba3e464715b0610c2`. Исторические миграции не менялись. Добавлено семь SQL, SHA-256 по точным байтам:

| Миграция | SHA-256 |
|---|---|
| `20261225200000_studio_catalog_projection` | `ff8adf619ec5bf8f1ec4e570744cf31778c07cf94f4cf64c6c62985e2a68d245` |
| `20261225210000_studio_registry_authority` | `25b573ad78b490932949b39651cc327eea412eb5fb3b343a3cb9a99993f7eee4` |
| `20261225220000_studio_canonical_admission` | `010fbe909c15723ef9b3a0e86d62f4ca704506bcd3782932d40564db015b09b7` |
| `20261225230000_studio_social_feed` | `c79bdafccaef4efd12911681c2a522c57ade31c3b7ae22afd3dccc626959e296` |
| `20261225235000_studio_portfolio_stage` | `98fe4193299d20250470c6aa925bf8c06dad58f7554bfad48e86c7ee5ae4bc05` |
| `20261226000000_studio_portfolio_authority` | `7501723b8f4d1cb8467cc0f36b03c8974a32586bdd912e563f1c80b99b7e31f0` |
| `20261226001000_studio_portfolio_feed` | `ccc32f6ccf85e5ef425f55e631ee1ee6dca7b29c610c1539987e6652b5a92c59` |

[Публикация main](https://github.com/kolyagazha89/Usd-2.0/actions/runs/51932957549): API `sha256:e24da73f55fd6845d17207dc4d484a4c07ac1c9ae49ad5a84f11f10367d9d121`; frontend `sha256:9b53b5a42a2d0f23228479d68b1cfb2fb52f9211429d5b831576d262ad33e580`. Подпись обоих образов workflow завершилась успешно. Перед использованием проверять подписи и доверенную identity заново, по полным digest, а не тегу `latest`.

## Почему штатный автодеплой остановился

В текущем исходнике `safe-schema-migration.py` автоматический путь допускает 1–3 новых SQL или строго фиксированный старый sport bundle. Даже разделение запуска на несколько пакетов не превращает Studio SQL в additive-only: этот пакет содержит функции с dollar quoting, триггеры на прежних таблицах, блокировки, backfill, индекс существующей таблицы и замену view/functions. Состояние `MIGRATION_CHECK_FAILED` означает штатный read-only отказ, не повод ослабить whitelist. В `auto-deploy.sh` проверка следует за media snapshot и предшествует `RESTORING_BACKUP`, fresh database restore receipt, durable apply guard и `APPLYING_MIGRATIONS`. Поэтому **текущая попытка** не дошла до SQL apply; она не доказывает отсутствие прежних незавершённых попыток, наличие актуального дампа или точный состав живой Prisma history. Фактический оригинальный текст журнала не получен, версия установленного root helper не проверена. Повторный запуск сразу после отказа не устраняет причину.

## Порядок подготовки (не инструкция применять SQL на production)

1. Подтвердить полный SHA фактических контейнеров, проверенные старый/новый образ, DB identity, все 118 записей history и SHA-256, отсутствие частичной/откаченной/неизвестной миграции, durable intent, конфликтующих новых relation/function/trigger/sequence и неподтверждённого карантина. Диагностика только read-only, с root-owned доверенным инструментом и непрерывным lock; никогда не публиковать connection string, данные БД или журналы со скрытыми секретами.
2. Подготовить свежие независимо проверенные PostgreSQL/RustFS копии, включая облачную/внехостовую копию, SHA-256 и полную изолированную репетицию восстановления. Второй диск на том же Ubuntu не заменяет off-host копию. В репетиции разрешены только специально созданные тестовые контейнеры, без live network, платежей, пушей и реальной почты. Исключить ошибочное применение fixture activation.
3. Проверить в восстановленной копии старые данные (все исходные пользовательские таблицы, stream digest каждой, SiteSettings/приложения/работы/архив/обсуждения), 118→125 exact history, точность каталогов/проекций, dormant registry (active=false, standalonePosition NULL), уникальный feed и пустые новые stage/portfolio/follow/work/asset/operation relations. Проверить старый CMS writer с rollback и повторной сверкой, затем обе реальные версии приложения на клоне с выключенными интеграциями. Проверить public/private/hide/ACL, исторические aliases, отсутствие случайной активации новой authority. Зафиксировать время и длительность backfill/lock/index, объём и ресурсный запас. Synthetic CI не заменяет реальную копию.
4. **До любого live apply:** отдельно reviewed операторский workflow с однозначным разрешением точного кандидата; непрерывный deploy lock, подтверждённая остановка всех writers, привязанные к DB identity и свежему backup digest доказательства, подписи, полные before/after fingerprints, secure root-only durable intent и точный rollback plan для приложения. Drift main/DB/образа/архива/грантов/флагов означает новый review. Generic `initial-preflight` receipt недостаточна: не связывает перечисленные доказательства. Не создавать/редактировать approval markers, pin, quarantine, вручную не запускать `prisma migrate deploy` и не использовать `migrate resolve` в обход защиты.
5. Семь отдельных SQL-транзакций означают, что отказ в позднем файле может оставить часть миграций в live history. Состояние после такого отказа требует анализа без blind retry, ручной записи Prisma, down migration или потери данных. Проверить совместимость старого приложения с новой схемой на клоне до допуска к rollback. Не считать повторное чтение gate разрешением миграции.
6. После отдельно разрешённого, проверенного выпуска сверить оба публичных endpoint на `fc80a81...`, health, фактическое состояние всех 125 migration entries, целостность исходных данных после краткого окна и smoke в production. Отдельная активация canonical admission/per-work writer — другое решение, не часть этого выпуска. Не менять существующие feature flags без самостоятельного review/cutover; legacy authoring сохраняет старые пределы до переключения.

Существующий `docs/qa/2026-12-26-studio-839-supervised-release.md` и два инструмента #839/#840 привязаны к **другому** целевому SHA и единственному SQL; их вывод нельзя считать допуском #841. Этот документ и новые диагностические проверки не предоставляют право применения SQL. На момент его подготовки live restore и supervised apply НЕ проверены.

## Новые диагностические инструменты (ветка review, не merge/deploy)

- `deploy/home-pc/studio-841-readonly-preflight.py` — точный read-only baseline для Ubuntu. После независимой проверки исходника и размещения точных байтов в доверенном root-only каталоге диагностический запуск выполняется под **существующим** lock, без его создания/замены: `sudo bash -c 'exec 9</run/lock/usd-home-deploy.lock; flock -n 9 || exit 75; USD_DEPLOY_LOCK_HELD=1 python3 -I /root/usd-reviewed/studio-841-readonly-preflight.py --baseline'`. `...DIAGNOSTIC_ONLY` не допускает apply; инструмент требует точный статус свежего blocked check и main, не пытается устранить несоответствие. Не забирать этот скрипт из непроверенного checkout под sudo.
- `scripts/qa-studio-841-reviewed-restore.py` — отдельная лабораторная репетиция полной последовательности; подробно в [описании изолированного восстановления](2026-12-26-studio-841-restore-rehearsal.md). Запуск только на отдельной проверочной машине, не production.
- На синтетической локальной PostgreSQL 18 проверены 118→125, 116 прежних public application relations с полным хэшем, количеством и filenode; полный хэш исходных Prisma записей не изменился. Все 19 новых триггеров и 5 проверок Studio state прошли до/после синтетического rollback старого writer. Это не восстановление production-архива и не проверка runtime опубликованных образов. Docker отсутствует в локальной лаборатории, поэтому фактический Docker-прогон не объявляется выполненным.

UTF8 is mandatory: exact #841 backfill normalizes Unicode. Source and disposable PostgreSQL must report `server_encoding=UTF8`; refuse any other encoding, not change encoding in place. The read-only baseline also refuses any existing durable schema mutation intent. See [Stage A reviewed source plan](2026-12-26-reviewed-schema-plan-stage-a.md), which does not admit live SQL even with a valid plan-only signature.
