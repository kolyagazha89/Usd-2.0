# Национальный спортивный цикл: дополняющий кандидат после 174

Основание: решение владельца 31.12.2026 14:57 ЕКБ и 16:19 ЕКБ. Точная исходная ветка 174: `f9569fbdde2cf7ae130a927ec775710d481baf27`, [native CI](https://github.com/kolyagazha89/Usd-2.0/actions/runs/52940939456) завершён SUCCESS. Настоящий документ описывает критерии для текущего дополняющего кандидата, а не утверждает его готовность к production.

## Целевой сценарий

1. Партнёр своей страны настраивает классы и правила своего этапа, время регистрации, публикует и открывает регистрацию. Условия страны и версия правовых документов подтверждаются отдельно, но отдельное центральное согласование каждого этапа не требуется.
2. Участник регистрируется из своего кабинета или оператор оформляет его на месте. Цена вычисляется сервером по текущей версии конкретной страны/этапа и выбранным классам, фиксируются валюта и расчёт. Чужой автомобиль, профиль или недоступный класс исключены. Номер распределяется по действующим правилам; повтор не создаёт вторую заявку. Не создавать фиктивное оборудование.
3. **Сайт не принимает деньги за спортивное участие.** На инспекции уполномоченный сотрудник отдельно фиксирует факт наличных либо перевода, без банковского API. Один расчёт, одна приходная операция с идентификатором, без повторного сбора при повторе запроса. Инспекция и учёт оплаты — разные подтверждения. Не считать запись перевода подтверждением банка. Предварительная онлайн-оплата возможна позже отдельным проектом; USD Market сохраняет свой независимый контракт.
4. Назначенный судьёй аккаунт выбирает страну/этап из реального назначения, находит номер, проверяет технические условия и фиксирует первичный замер. Отзыв назначения, смена страны, отмена этапа, отсутствие согласия, неподтверждённая инспекция, неоплаченный взнос не должны обходиться прямым запросом.
5. Официальное принятие результата относится к самостоятельной операции партнёра/администратора страны. Приватный замер не является публичным результатом. Официальный протокол не допускает перезаписи исторических результатов, чужой страны, BassRace в общих рекордах, неверных зачётов и смешивания международной серии. Международная квалификация — отдельная принятая спортивная политика.

## Условия и доказательства

- Default OFF. Новых стран/операций production не включать. Правовые документы проверяются после праздников; отсутствие точного правового/релизного доказательства не заменять заглушкой.
- V2 и legacy-RU не получают взаимных полномочий. Каждый запрос сверяет каноническую связь этап→сезон→серия→страна, актуальную явную роль/назначение и документальные условия. Передача пользовательских идентификаторов не даёт прав. Локальная валюта определяется сервером.
- Проверить положительные/отрицательные роли, чужой этап/серия/INT, отсутствие согласия и профиля, устаревший тариф/операция, повтор, отзыв роли, конкурентную запись, отсутствие записи при отказе. Сохранить историю, проверить полный diff и нативный PostgreSQL 18.
- Проверить результаты API, модель данных, интерфейс Chromium/WebKit, все необходимые разрешения, обе сборки и фактические CI. Фиксировать, где реальная проверка не выполнена, отдельно от source и деплоя.

## Текущее состояние

Работа начата. Первые независимые направления: операционный этап; регистрация/финансы на месте; роль судьи; доказательство официального протокола; интерфейс; независимый аудит. После интеграции записать точные source SHA, миграции, тесты и остаток; не считать частичную реализацию полной готовностью.

### Проверенная локальная композиция 176 (31.12.2026, около 16:32 ЕКБ)

- 175: `20261231113000_country_partner_stage_registration`, SHA-256 `ed184aea85af3a9c09fe4dfffe1f1a9b58ce24299fbc39a1bd7b0be80e1f42cd`. 176: `20261231115000_country_judge_measurement_candidate_v2`, SHA-256 `83aeecdeaf72e545674a75cd54895d4b442a663f78970dcaffadb70c47b11f94`. Exact inventory `a97342f74fecd6a652292acaf0a4c70640609f73d328a2b5d2bcaa52e35e5c63`.
- Fresh isolated native PG18.7 staged 167→176 and exact checksum/history proof passed. Thirteen independent database clones / real auth/HTTP fixtures: 68/68 tests, including 5/5 opening/closing, 5/5 self/partner intake and ledger, 2/2 direct assigned judge operations, 1/1 whole stage with a real self-created registration, payment, inspection, measurement and separate official readiness. The latter also proves failure under a concurrently locked configuration and wrong stage/registration payment target. Earlier separate fixture evidence not counted twice. Targeted integration tests 98/98; exact schema helper tests 7/7. Product TypeScript and full lint passed (warnings retained).
- Repeated independent source review identified and drove fixes for raw stage/catalog mutations, sanction concurrency, V1/V2 measurement duplication, exact fee state, and additionally locked selected configuration parent/version and confirmed target registration before payment mutex. No remaining P0/P1 in inspected scope after these fixes, subject to exact test/CI evidence. No online payment provider, no real financial movement. In-person payment records immutable assessment/cycle, not bank verification.
- Scope remains bounded: currently requires real existing configuration, no national cancellation/refund/class adjustment, no new on-site blank configuration, no offline parity. Official readiness is read-only and cannot publish. National official writes require durable admission and publication receipts, downstream terminal reads, correction and sanction/record reconciliation, and privacy/financial retention policy. The latter and legal documents are deferred by owner until after holidays. No real country flags activated; no production/main changes.
