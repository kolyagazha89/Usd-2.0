# USD Market: подготовка отдельного входа на Ubuntu

CloudPub на том же сервере ожидает HTTP на `127.0.0.1:18081` с Host
`market.usd-russia.ru`. Этот профиль **не** включается обычным релизом.
Подготовка ниже не запускает Nginx и не меняет DNS, CloudPub, переменные
сборки, API, БД или раскрытие порта на внешних интерфейсах.

## Однократная подготовка доверенного снимка (без старта)

На сервере с уже установленным релизером **не переустанавливать весь
install-local-deployer.sh** ради профиля: локальные согласованные помощники
релизера должны остаться на месте. Администратор сначала сверяет подписанный
релиз и выбирает **конкретный принятый commit**, содержащий эту правку.
Получить проверенный checkout в каталоге, который вместе со всеми родителями
принадлежит root и не доступен на запись другим пользователям. Не выполнять
скрипты с sudo и не копировать конфиги из рабочего каталога пользователя usd.

Проверить, что сейчас не идёт релиз, профиль не запущен, а `ss -ltn '( sport =
:18081 )'` не показывает слушателя. В root-shell из защищённого checkout:

```bash
set -euo pipefail
: "${APPROVED_SHA:?задай проверенный полный SHA выпуска}"
[[ "$APPROVED_SHA" =~ ^[0-9a-f]{40}$ ]]
[[ $(git rev-parse HEAD) == "$APPROVED_SHA" ]]
git diff --quiet "$APPROVED_SHA" -- deploy/home-pc/verify-market-profile.py
D=/etc/usd-deployer/compose
exec 9>/run/lock/usd-home-deploy.lock
flock -n 9 || { echo 'Идёт выпуск; повторить позже'; exit 75; }
# Сначала проверить существующий снимок, а не накрывать местные изменения.
for dir in / /etc /etc/usd-deployer "$D"; do
  [[ -d "$dir" && ! -L "$dir" && $(stat -c %u:%g "$dir") == 0:0 ]]
  (( (8#$(stat -c %a "$dir") & 022) == 0 ))
done
for name in compose.yaml compose.local.yaml; do
  [[ -f "$D/$name" && ! -L "$D/$name" && $(stat -c %u:%g "$D/$name") == 0:0 ]]
  (( (8#$(stat -c %a "$D/$name") & 022) == 0 ))
done
before=$(sha256sum "$D/compose.yaml"); before=${before%% *}
case "$before" in
  304d0ab0b19236cafc8e0ae6006c9a289571f007af382b4dc342c2f55b29935e|54583fc6b60d087f20750d3e13636a56327114b896d146dac14b1644f02756a8|f44154ecac21f45da1bd815c14af638f9ac1ed06c5c1e45a8ea1ff05b96af25f) ;;
  *) echo 'Неизвестный/изменённый снимок: ничего не перезаписывать'; exit 1 ;;
esac
backup=$(mktemp -d "$D/.before-market.XXXXXXXX")
cp -p -- "$D/compose.yaml" "$backup/"
if [[ -e "$D/market-edge.conf" || -L "$D/market-edge.conf" ]]; then
  [[ -f "$D/market-edge.conf" && ! -L "$D/market-edge.conf" ]]
  [[ $(stat -c %u:%g "$D/market-edge.conf") == 0:0 ]]
  (( (8#$(stat -c %a "$D/market-edge.conf") & 022) == 0 ))
  git show "$APPROVED_SHA:deploy/home-pc/market-edge.conf" | cmp -s - "$D/market-edge.conf"
  cp -p -- "$D/market-edge.conf" "$backup/"
fi
for name in market-edge.conf compose.yaml; do
  git show "$APPROVED_SHA:deploy/home-pc/$name" >"$backup/new-$name"
done
# Narrow upgrade: exact reviewed profile only, not a later unrelated Compose.
printf '%s  %s\n' f44154ecac21f45da1bd815c14af638f9ac1ed06c5c1e45a8ea1ff05b96af25f "$backup/new-compose.yaml" | sha256sum -c -
printf '%s  %s\n' 55f2786452def04193a50c15307ff3a35de53c2ce0b0c0a2e2506ac528051954 "$backup/new-market-edge.conf" | sha256sum -c -
for name in market-edge.conf compose.yaml; do
  chmod 0644 "$backup/new-$name"
  mv -T -- "$backup/new-$name" "$D/$name"
done
printf 'Предыдущее состояние: %s\n' "$backup"
```

Команда ниже использует штатный env и `--project-directory` действующего проекта,
но только **root-owned** Compose-файлы. Выполнять в том же root-shell; не
выводить полный JSON и не включать shell tracing (в модели других сервисов
бывают секреты). Не использовать вместо этого один `config --quiet`: он
возвращал успех на прежнем файле, где вообще не было профиля.

```bash
P=/home/usd/usd-deploy/deploy/home-pc
c=(docker compose --project-name usd-home --project-directory "$P" --env-file "$P/.env" -f "$D/compose.yaml" -f "$D/compose.local.yaml")
"${c[@]}" config --services >"$backup/default-services"
if grep -Fxq market-edge "$backup/default-services"; then echo 'Не dormant'; exit 1; fi
"${c[@]}" config --profiles | grep -Fx market-edge
"${c[@]}" --profile market-edge config --format json market-edge |
  python3 deploy/home-pc/verify-market-profile.py --check-files
flock -u 9
```

При любой ошибке **не запускать** профиль. Под той же блокировкой вернуть
`compose.yaml` из root-only `$backup` атомарной заменой; прежний Nginx-файл,
если был, тоже вернуть. Если изначально его не было — убрать только созданный
`$D/market-edge.conf` после возврата YAML. Ни `compose down`, ни удаление
контейнеров/томов, ни рестарт основного сайта для этого не нужны.

## Изолированная проверка и отдельное решение о запуске

В изолированной среде без production-данных и без CloudPub проверить выделенный
случайный loopback-порт: с Host магазина `/market` и `/usd-release.json`
должны отвечать 200, `/admin` — 404, чужой Host — 421. Готовый тест
`bash deploy/home-pc/test-market-edge.sh` использует собственную Docker-сеть,
синтетический frontend и случайный порт; опция `USD_MARKET_EDGE_DIST` проверяет
фактическую клиентскую сборку. Это не доказательство общей авторизации.

Оставлять `USD_MARKET_SUBDOMAIN_ENABLED` unset. Публичный запуск — отдельно,
после нового подписанного релиза и приёмки входа, общего выхода, корзины, Safari
и встроенного PWA. Полный `up` без имени сервиса не используется; операция
с Market не должна перезапускать соседние сервисы. Платежи не включать.

## Локальная разработка

Для проверки Compose из обычного checkout указывать `-f compose.yaml -f
compose.market-dev.yaml --profile market-edge` из `deploy/home-pc`: локальный
read-only bind берётся рядом с файлами. **Никогда** не использовать этот
developer override с production Compose/привилегированным релизером.
