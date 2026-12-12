# PR #723 · Проверка перед обновлением Ubuntu

Команды выполняет оператор на Ubuntu USD после проверки конкретного коммита и содержимого запускаемых файлов. Блок 1 читает рабочую БД, создаёт резервные копии и запускает тесты в отдельных контейнерах. Миграции выполняются только на копии и синтетических данных. Установка helpers, изменение политик, публикация образов и запуск релиза в него не входят.

## 0. Проверка только сборки после ETIMEDOUT

Для проверки сети на Ubuntu можно отдельно собрать образ без запуска сервисов, обращения к БД и изменения каталога действующей установки. Введите полный SHA с успешными проверками из PR. Этот блок использует чистую копию ветки в закрытом каталоге. Блок 1 остаётся самостоятельным и обязательным для допуска.

```bash
read -r -p 'Проверенный SHA из PR #723: ' SHA
sudo bash -seu -o pipefail -- "$SHA" <<'BUILD_ONLY'
umask 077
sha=$1
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
exec 9>/run/lock/usd-home-deploy.lock
flock -n 9 || { echo 'Занята блокировка USD'; exit 75; }
export DOCKER_BUILDKIT=1
docker buildx version
docker buildx inspect
df -h "$(docker info --format '{{.DockerRootDir}}')"
free -h
[[ "$(df -Pk "$(docker info --format '{{.DockerRootDir}}')" | awk 'NR==2 {print $4}')" -ge 8388608 ]]
[[ "$(awk '/MemAvailable:/ {print int($2/1024)}' /proc/meminfo)" -ge 1536 ]]
root=$(mktemp -d /root/usd-build-723.XXXXXXXX)
echo "Закрытый каталог сборки $root"
git clone --no-checkout --single-branch --branch feat/usd-sporting-achievements https://github.com/kolyagazha89/Usd-2.0.git "$root/src"
cd "$root/src"
[[ "$(git rev-parse HEAD)" == "$sha" ]]
(umask 022 && git checkout --detach "$sha")
[[ -z "$(git status --porcelain)" ]]
docker build --load --progress=plain --build-arg USD_RELEASE_SHA="$sha" --iidfile "$root/api.id" ./backend
candidate=$(cat "$root/api.id")
[[ "$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$candidate")" == "$sha" ]]
bash scripts/test-backend-build-cache.sh
git diff --exit-code HEAD -- backend/package-lock.json
echo "PASS: сборка и проверка кэша для $sha. БД не использовалась."
BUILD_ONLY
```

- Нужны Docker с BuildKit, плагин Buildx, доступ к реестрам и запас ресурсов. Команды не переключают рабочие контейнеры. Для повторной попытки используйте тот же Docker daemon и builder. Не очищайте кэш, не добавляйте `--no-cache` и не меняйте реестр или настройки TLS.
- На этапе установки действуют максимум пять соединений npm на один источник, таймаут HTTP-запроса 600 000 мс, до двух внутренних повторов загрузки и до трёх полных запусков `npm ci` с паузами 10 и 20 секунд при явном сетевом сбое. Это таймаут запроса, вся сборка может идти дольше. В логе при повторе видны причина, номер попытки и пауза. Сам по себе код 146 не разрешает повтор.
- BuildKit повторно использует скачанные пакеты из `usd-backend-npm-v1` даже после незавершённой установки. Сохраняется только содержимое npm-кэша. При проверке кэша архив watchpack читается в отдельном шаге без сети и сверяется по SHA-512 из lockfile. На повторном запуске шаг может отображаться как CACHED. Для первой загрузки, аудита, APT и голосовых файлов по-прежнему нужен интернет.
- При отказе остановитесь. Запишите SHA, название шага и код ошибки. Отделяйте загрузку базового образа от APT, npm, Prisma и голосовых файлов. Ошибки подписи, сертификата, целостности и несовпадение lockfile требуют расследования. Не публикуйте приватные логи, токены или URL с параметрами доступа. Старый образ и старый SHA не дают допуска.

## 1. Репетиция принятого SHA

Скопируйте **40 символов проверенного SHA** из результатов приёмки PR. Дождитесь зелёных проверок этого SHA. Не запускайте в период соревнований или параллельно с релизом. Для локальной сборки и двух изолированных проверок нужны запас места для образа и дампов, не менее 8 ГиБ на Docker, свободная память, доступ к GitHub и реестрам. Скрипт восстановления дополнительно проверит запас места относительно размера архива. Подготовьте независимое хранилище до выпуска.

Выполните блок целиком из Bash. Если HEAD успел измениться, ревизия production отличается, нет подписи, блокировки или проверенной копии, остановитесь. При ошибке не подменяйте файлы состояния. Закрытые архивы остаются у оператора. Не отправляйте их или вывод окружения в GitHub.

```bash
read -r -p 'Проверенный SHA из PR #723: ' SHA
sudo bash -seu -o pipefail -- "$SHA" <<'REHEARSAL'
umask 077
sha=$1
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
old=1da7098327b98d43e5b71718339cb6b5811fdd95
repo=https://github.com/kolyagazha89/Usd-2.0.git
root=$(mktemp -d /root/usd-check-723.XXXXXXXX)
echo "Закрытый каталог репетиции $root"
git clone --no-checkout --single-branch --branch feat/usd-sporting-achievements "$repo" "$root/src"
cd "$root/src"
[[ "$(git rev-parse HEAD)" == "$sha" ]]
[[ "$(git ls-remote origin refs/heads/main | cut -f1)" == "$old" ]]
git merge-base --is-ancestor "$old" "$sha"
(umask 022 && git checkout --detach "$sha")
[[ -z "$(git status --porcelain)" ]]
[[ "$(git rev-parse "$old:backend/prisma")" == "$(cat /var/lib/usd-deployer/schema-pin)" ]]
exec 9>/run/lock/usd-home-deploy.lock
flock -n 9 || { echo 'Занята блокировка USD'; exit 75; }
python3 -IB deploy/home-pc/release-readiness.py --live
python3 -IB deploy/home-pc/test-safe-schema-migration.py
prior=ghcr.io/kolyagazha89/usd-2.0-api:$old
prior_id=$(docker image inspect -f '{{.Id}}' "$prior")
[[ "$(docker inspect -f '{{.Image}}' usd-home-api-1)" == "$prior_id" ]]
[[ "$(docker inspect -f '{{.State.Running}}' usd-home-api-1)" == true ]]
/usr/local/libexec/usd-verify-image-signature api "$old"
db=$(docker inspect -f '{{.Id}}' usd-home-db-1)
healthy() {
  [[ "$(docker inspect -f '{{.Id}} {{.State.Health.Status}}' usd-home-db-1)" == "$db healthy" ]]
  [[ "$(docker inspect -f '{{.Image}}' usd-home-api-1)" == "$prior_id" ]]
}
healthy
python3 -IB - "$old" "$sha" "$db" <<'PY'
import importlib.util, sys
from pathlib import Path
spec = importlib.util.spec_from_file_location('gate','deploy/home-pc/safe-schema-migration.py')
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
gate.SOURCE = Path.cwd()
old, sha, db = sys.argv[1:]
if not db.startswith(gate.container('db')):
    sys.exit('Unexpected Compose database')
pending, _ = gate.migration_state(old, sha, db)
if pending != sorted(gate.REVIEWED_SPORT_MIGRATIONS):
    sys.exit('Unexpected migration history, stop for review')
print('PASS: expected five pending migrations and readable media inventory')
PY
docker image inspect postgres:18-alpine >/dev/null
docker image inspect rustfs/rustfs:1.0.4 >/dev/null 2>&1 || docker pull rustfs/rustfs:1.0.4
export DOCKER_BUILDKIT=1
docker buildx version
docker build --load --progress=plain --build-arg USD_RELEASE_SHA="$sha" --iidfile "$root/api.id" ./backend
candidate=$(cat "$root/api.id")
[[ "$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$candidate")" == "$sha" ]]
bash deploy/home-pc/test-sport-media-rollback.sh "$prior_id" "$candidate"
healthy
label="pr723${sha}$(date -u +%Y%m%dT%H%M%SZ)$$"
python3 -IB deploy/home-pc/verify-second-disk-media-backup.py "$label"
docker exec "$db" sh -ec 'exec pg_dump -Fc --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$root/database.partial"
docker exec -i "$db" pg_restore --list < "$root/database.partial" >/dev/null
mv "$root/database.partial" "$root/database.dump"
healthy
python3 -IB deploy/home-pc/verify-second-disk-db-backup.py "$root/database.dump" "$label"
bash deploy/home-pc/rehearse-schema-on-backup.sh "/srv/usd-s3/backups/postgres/$label.dump" "$candidate"
healthy
[[ "$(git ls-remote origin refs/heads/feat/usd-sporting-achievements | cut -f1)" == "$sha" ]]
[[ "$(git ls-remote origin refs/heads/main | cut -f1)" == "$old" ]]
echo "PASS PR #723 $sha. Проверены копия БД и откат образа. Выпуск не запускался."
REHEARSAL
```

Контрольный результат включает проверку `/release` старого API, исторической регистрации, результата, конфигурации, закрытого PDF, восстановление копии PostgreSQL 18 и подтверждение удаления временных ресурсов. Скрипт для синтетических данных проверяет содержимое PDF при неизменном хранилище RustFS. Сам по себе он не доказывает восстановление потерянного диска с объектами. Копии PostgreSQL и RustFS выполняются последовательно. Для единой точки восстановления нужен согласованный период без записей.

## 2. Независимая копия и доверенные helpers

Копия медиа на том же диске RustFS и копия БД на втором диске одного компьютера недостаточны при отказе хоста. Для **уже настроенного и одобренного** независимого хранилища выполните следующее.

```bash
sudo /usr/local/sbin/usd-daily-backup --check-source &&
sudo test -f /etc/usd-backup-enabled &&
sudo /usr/local/sbin/usd-daily-backup
```

Нужен новый PASS загрузки, обратного скачивания и восстановления PostgreSQL и медиа, а также проверка независимости носителя. Ответ `disabled`, отсутствие команды, политики или внешнего хранилища означают остановку. См. [подготовку независимых резервных копий](../deploy/home-pc/DAILY_BACKUPS.md). Не выгружайте данные в непроверенное хранилище.

Только после проверки оператором, согласования установки и подтверждения, что автоматический запуск следующего main контролируется, укажите путь `/root/usd-check-723.…` из первого блока и тот же SHA. Установка сохраняет состояние уже включённого таймера. Она может открыть путь будущему автоматическому релизу.

```bash
read -r -p 'Закрытый каталог репетиции: ' ROOT
read -r -p 'Проверенный SHA: ' SHA
sudo bash -seu -o pipefail -- "$ROOT" "$SHA" <<'INSTALL'
[[ "$1" =~ ^/root/usd-check-723\.[a-zA-Z0-9]{8}$ && "$2" =~ ^[a-f0-9]{40}$ ]]
cd "$1/src"
[[ "$(git rev-parse HEAD)" == "$2" && -z "$(git status --porcelain)" ]]
[[ "$(git ls-remote origin refs/heads/feat/usd-sporting-achievements | cut -f1)" == "$2" ]]
[[ "$(git ls-remote origin refs/heads/main | cut -f1)" == 1da7098327b98d43e5b71718339cb6b5811fdd95 ]]
bash deploy/home-pc/install-local-deployer.sh
cmp deploy/home-pc/safe-schema-migration.py /usr/local/libexec/usd-safe-schema-migration
python3 -IB deploy/home-pc/release-readiness.py --live --json
INSTALL
```

**На этом остановиться.** Записать дату, SHA, результаты и статус независимой копии в #114 без приватных путей или журналов. После отдельного разрешения на слияние проверить фактический SHA main, все обязательные push-проверки, подписи обоих GHCR-образов и свежую штатную репетицию на копии перед применением SQL. Локальный образ проверки не предназначен для выпуска. При изменении SHA повторить приёмку. Не редактировать pin, approvals, историю Prisma или quarantine. Порядок приёмки и остановки описан в [AUTODEPLOY.md](../deploy/home-pc/AUTODEPLOY.md) и [инструкции для Ubuntu](UBUNTU_RELEASE_ACCEPTANCE.md).
