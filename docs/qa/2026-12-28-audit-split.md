# Разделение аудита после #877

Исходный полный #858: `760c4b83c62a8de66239f33ac72c6f226b29ffc9` (base `7b837dc0fa19416549dff0faac7e9731510e5132`); #859: `f6a3029baa168585a069f5cab965f3f7c57d8d35`. Новый base main: `ea68f5d2121b8a0e2d733dffde1498022d6c50e7`. Исходные PR остаются нетронуты.

## Без SQL

Из #858: защита ролей, query-навигация и UI, скрытие недоступных действий, восстанавливаемые отчёты, signed LAN bans (LIVE и rank), право на BassRace замер и корректировку, lock-before-read ranking с согласованным порядком ADMIN deletion, pre-parse guard, уведомления и PUSH fencing, пакет LAN, публичные карточки и authoring, регрессионные проверки owner authority (PG18/Chromium/WebKit). Из #859 отдельно переносится только revalidation HTTP LAN grant в транзакции (4 файла, без новых полей).

## Отложено, не удалено

Единственный новый ResultRecalculationJob SQL, schema, package test dependency, result-recalculation service/spec, result deletion, constructor/transaction/durable receipt части ResultsService и зависимые тесты, публикационный guard StagesService/spec, CI и реальные PG concurrency scripts, frontend pending-receipt предупреждения/тест и стилевой блок, соответствующие изменения конструкторов venue/records tests. Эти части переносятся следующим миграционным кандидатом после Wiki; partial файлы выше должны восстанавливаться из exact #858, а не механически cherry-pick всего старого дерева.

## #859

Версия BassRace programme v2 (season classifications, stage final state, stages confirmation и admin card/test/fixture, PG e2e) зависит от `lockResultPublication`, который вводится в #858. Целиком оставить после миграции; LAN grant уже вынесен из этого будущего diff. Сохранить неизменные исторические JSONB и обратную совместимость. Старые exact #858/#859 и их CI не являются доказательством нового дерева.

Prisma schema и все 152 migration files на этом этапе должны совпадать byte-for-byte с main. Ни main, ни production не изменяются.

## Новые дефекты при повторной проверке на актуальном main

- CSS startup 51274 B при лимите 51200. Удалены 90 более ранних деклараций общего styles.css, для каждой сохранена последующая точная декларация в том же selector/at-rule/prop/value/important; независимая проверка последовательности и 49 статических CSS/layout тестов. Итоговый gzip CSS 51107 B, JS 139609 B; лимит не менялся.
- Реальный PostgreSQL 18.7/PrismaPg: записи Date в timestamptz в Europe/Berlin и Asia/Yekaterinburg хранили эпоху на −1/−5 часов при корректном на вид Prisma readback. Строгий новый DB-clock gate отверг фактически истёкший выданный допуск (401). При исправлении UTC применяется только локально внутри транзакции выдачи/чтения/pin/ACK и car merge plan/commit; pre-parser использует параметризованный DB clock. Существующий финальный row-lock остаётся. Реальная HTTP лаборатория принудительно использует Asia/Yekaterinburg, проверяет фактические эпохи выдачи/ACK, истечение перед commit и отсутствие утечки timezone pooled session. Car merge отдельно проверен под America/New_York с активным grant и фактическим временем revoke.
- Реальная конкурентная повторная доставка вскрыла P2034 в Serializable пересчёте рекорда после уже подтверждённого journal transaction. Ограничены три попытки только этой одной заведомо откатившейся транзакции. Не повторяются journal, итоговый audit, ACK или неизвестные ошибки. Unit отрицательные сценарии 23505/P2010/ECONNRESET/UNKNOWN. PostgreSQL лаборатории на 152 миграциях: LAN 11/11, car merge 7/7; focused backend 41/41 после исправлений, прежние 155/155 focused, frontend 1288/1288 до чистого CSS dedup.

Последующее переподключение к main `7c920719fa572dbc7ed8043c1e7f5e24a1a16a20` сохраняет два изменённых файла #881 (prerelease verifier и его тест) без изменений аудита.
