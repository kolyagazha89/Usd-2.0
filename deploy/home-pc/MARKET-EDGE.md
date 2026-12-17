# USD Market: отдельный ingress 18081

Профиль `market-edge` не запускается штатным выпуском и не изменяет 80/443, DNS,
правила главного сайта, API или БД. Встроенный Market остаётся по `/market` на
спортивном сайте. HTTP listener доступен только на loopback Ubuntu; разрешены
только точный Host магазина, пути магазина и необходимые статические файлы.
CloudPub должен завершать TLS и сохранять Host `market.usd-russia.ru`.

## До включения

1. Установить, что агент CloudPub запущен именно на Ubuntu, видящей свой
   `127.0.0.1:18081`; не менять bind на `0.0.0.0` для обхода несовпадения.
2. Убедиться, что `ss -ltn '( sport = :18081 )'` не показывает чужой процесс,
   а действующий штатный compose и подписанный frontend определены.
3. Оставить переменную репозитория `USD_MARKET_SUBDOMAIN_ENABLED` unset до
   отдельной проверки общего входа/выхода, параллельного refresh и Safari.
   Только точное `true` добавляет к подписанной сборке допустимый hostname,
   канонический спортивный сайт уже проверяется существующим workflow.
   Этот PR не добавляет origin в CORS и не меняет сессии, флаги, товары или платежи.

## Проверка на Ubuntu, после проверки конфигурации и авторизации запуска

Из каталога действующего USD Compose с его штатными параметрами:
```sh
docker compose --profile market-edge config --quiet
docker compose --profile market-edge up -d --no-deps market-edge
curl -fsS -H 'Host: market.usd-russia.ru' http://127.0.0.1:18081/usd-release.json
curl -fsS -H 'Host: market.usd-russia.ru' http://127.0.0.1:18081/market -o /dev/null
```
Проверить также 404 на `/admin`, 421 для чужого Host, обе старые публичные
ревизии, каталог и глубокие ссылки с поддомена. Один успешный HTTP 200 не
доказывает общий вход. Не запускать продажи без согласования.

Откат затрагивает только новый listener:
`docker compose --profile market-edge stop market-edge`. Прочие контейнеры не
перезапускаются.
