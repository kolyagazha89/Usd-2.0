# Материалы аудита

См. ../../../PUBLIC_UI_UX_AUDIT.md и PAGE_REGISTRY.md. Все материалы получены 10.12.2026; source SHA 6840aacca60e896a7b08f66b9a51708639dcf604.

- matrix.json: browser navigation + DOM на 10 ширинах, axe 390/1440, GET/HEAD/OPTIONS only, reduced motion. Статические ресурсы повторно использовались из памяти после настоящего браузерного ответа. API выполнялся браузером; APIRequestContext route.fetch rejected run исключён.
- Начальная карта — routing source + текущие public stages/participants/settings, затем рекурсивно internal links со всех результатов и карточек. Сверка sitemap:35/35.
- localCapture — имя исходного снимка только в /workspace/scratch/usd-audit-raw-2026-12-10, не ссылка на файл Git. Raw кадры с публичными персональными данными не публикуются. evidence/ — доставляемые lossless crops/обезличенный controlled снимок. Некоторые raw viewport captures смотрят только часть длинной страницы; для визуальных выводов используются просмотренные соответствующие кадры и DOM.
- states.json: Playwright descriptors iPhone 13 / Pixel7 / iPad gen7, Chromium. Нет физического Safari/Android. Cookie, menu, Escape, orientation.
- controlled-matrix.json: собранный localhost frontend, 16 маршрутов × 503/empty/transport failure; cross-origin responses явно разрешают localhost. Не production outage.
- stress.json: cloned synthetic API arrays, long names/1000 entries и zero/missing images на320/2560. Publication filtering remains enabled; array length does not prove rendered count.
- performance.json: один mobile Lighthouse13.8.0, cold simulated throttling. Полные LH report/trace не включены, поскольку содержат snapshots/имена; основные метрики сохранены. Не INP/RUM.
- forms/interactions/extra/final-probes/certificate: отдельные контролируемые действия, без формы submit и без установки сертификатов. final-probes.profile.layout/nameGeometry сняты ДО подстановки синтетического имени для изображения.

Воспроизведение: npm ci --ignore-scripts в frontend; npm run build; npm run preview -- --host 0.0.0.0 --port 3000. Для независимого live прогона Chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']}), context.serviceWorkers='block', reducedMotion='reduce'; заблокировать все методы кроме GET/HEAD/OPTIONS. Навигация к каждому URL PAGE_REGISTRY; дождаться terminal data state, снять DOM/axe по указанным ширинам. Для baseline производительности запустить Lighthouse отдельно, без параллельной матрицы, трижды и сохранить медиану. Не кешировать ответы персональных endpoints между пользователями и не делать write-нагрузку на production.

Локальная сборка прошла; interface code/package lock не изменялись. Документные изменения не требуют повторного backend/DB теста. Физические и авторизованные проверки остаются открытыми.
