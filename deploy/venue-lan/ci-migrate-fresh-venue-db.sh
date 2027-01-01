#!/usr/bin/env bash
# GitHub-hosted CI only. No ordinary venue installer/recovery path is changed.
set -Eeuo pipefail
[[ "${CI:-}" == true && "${GITHUB_ACTIONS:-}" == true &&
   "${GITHUB_RUN_ID:-}" =~ ^[0-9]{1,20}$ && "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]{1,10}$ &&
   "${GITHUB_SHA:-}" =~ ^[a-f0-9]{40}$ && $# == 1 && ( "$1" == app || "$1" == central ) ]] ||
  { echo 'Fresh venue migration lab requires GitHub Actions and exact fixture mode' >&2; exit 1; }
cd "$(dirname "$(realpath "$0")")"
set -a
source .env
set +a
[[ "${VENUE_IMAGE_TAG:-}" == "$GITHUB_SHA" && "${VENUE_DB_USER:-}" == usd_venue &&
   "${VENUE_DB_NAME:-}" == usd_venue && "${VENUE_DB_ROOT_USER:-}" == usd_venue_root &&
   "${VENUE_DB_PASSWORD:-}" =~ ^venue-ci-app-[A-Za-z0-9_-]{43}$ &&
   "${VENUE_DB_ROOT_PASSWORD:-}" =~ ^venue-ci-root-[A-Za-z0-9_-]{54}$ ]] ||
  { echo 'Refusing non-synthetic venue configuration' >&2; exit 1; }
[[ -z "$(docker ps -aq --filter label=com.docker.compose.project=usd-home)" ]] ||
  { echo 'Refusing Docker daemon containing production application stack' >&2; exit 1; }
db=$(docker compose -p usd-venue ps -q db)
[[ "$db" =~ ^[a-f0-9]{64}$ ]]
[[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}/{{index .Config.Labels "com.docker.compose.service"}}' "$db")" == usd-venue/db ]]
image="ghcr.io/kolyagazha89/usd-2.0-api:$GITHUB_SHA"
[[ "$(docker image inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')" == "$GITHUB_SHA" ]]
host="usd-venue-ci-db-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
network="usd-venue-ci-migrate-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$1"
network_created=0
db_connected=0
cleanup() {
  local status=$? failed=0
  trap - EXIT
  if [[ "$db_connected" == 1 ]] && ! docker network disconnect "$network" "$db" >/dev/null; then failed=1; fi
  if [[ "$network_created" == 1 ]] && ! docker network rm "$network" >/dev/null; then failed=1; fi
  [[ "$failed" == 0 ]] || status=1
  exit "$status"
}
trap cleanup EXIT
docker network create --driver bridge --internal "$network" >/dev/null
network_created=1
[[ "$(docker network inspect "$network" --format '{{.Internal}}')" == true ]]
docker network connect --alias "$host" "$network" "$db"
db_connected=1
if [[ "$1" == app ]]; then
  url="postgresql://usd_venue:$VENUE_DB_PASSWORD@$host:5432/usd_venue?schema=public"
else
  url="postgresql://usd_venue_root:$VENUE_DB_ROOT_PASSWORD@$host:5432/usd_venue_ci?schema=public"
fi
# Do not inherit the actual venue compose environment or use its generic db
# hostname. Runner sees a private fresh alias, synthetic credentials and no
# live LAN/application mode. Only the ephemeral migration process sees it.
docker run --rm --pull never --network "$network" --security-opt no-new-privileges:true \
  -e CI -e GITHUB_ACTIONS -e USD_CI_DISPOSABLE_MIGRATION=1 \
  -e "DATABASE_URL=$url" --entrypoint node "$image" scripts/ci-disposable-candidate-migrate.mjs
