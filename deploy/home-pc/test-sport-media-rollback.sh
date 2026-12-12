#!/usr/bin/env bash
# Synthetic data only. Uses actual predecessor API code/Prisma client.
# On Ubuntu the operator may call this under the normal deployment flock.
set -Eeuo pipefail
umask 077
[[ $# == 2 ]] || { echo 'Usage: test-sport-media-rollback.sh OLD_API_IMAGE NEW_MIGRATION_IMAGE' >&2; exit 2; }
old="$1"; new="$2"
[[ "$old" != "$new" ]]
docker image inspect "$old" "$new" postgres:18-alpine rustfs/rustfs:1.0.4 >/dev/null
available="$(awk '/MemAvailable:/ {print int($2/1024)}' /proc/meminfo)"
[[ "$available" =~ ^[0-9]+$ && "$available" -ge 1536 ]] || { echo 'Insufficient memory for isolated rollback test' >&2; exit 1; }
network="usd-sport-rollback-$(openssl rand -hex 8)"
db="$network-db"
volume="$network-data"
password="$(openssl rand -hex 24)"
url="postgresql://usd:$password@$db:5432/usd?schema=public"
network_created=0
volume_created=0
container_created=0
app_created=0
app="$network-api"
storage_created=0
storage="$network-storage"
cleanup() {
  local status=$? failed=0
  trap - EXIT
  if [[ "$app_created" == 1 ]] && ! docker rm -f "$app" >/dev/null 2>&1; then failed=1; fi
  if [[ "$storage_created" == 1 ]] && ! docker rm -f "$storage" >/dev/null 2>&1; then failed=1; fi
  if [[ "$container_created" == 1 ]] && ! docker rm -f "$db" >/dev/null 2>&1; then failed=1; fi
  if [[ "$volume_created" == 1 ]] && ! docker volume rm "$volume" >/dev/null 2>&1; then failed=1; fi
  if [[ "$network_created" == 1 ]] && ! docker network rm "$network" >/dev/null 2>&1; then failed=1; fi
  if [[ "$failed" == 1 ]]; then
    echo 'Rollback fixture cleanup failed' >&2
    exit 1
  fi
  if [[ "$status" == 0 ]]; then echo 'PASS: predecessor media client and library compatible; private proofs retained and isolated; fixture removed'; fi
  exit "$status"
}
trap cleanup EXIT
if docker volume inspect "$volume" >/dev/null 2>&1 || docker network inspect "$network" >/dev/null 2>&1; then
  echo 'Fixture name already exists' >&2; exit 1
fi
docker network create --internal "$network" >/dev/null
network_created=1
docker volume create "$volume" >/dev/null
volume_created=1
docker run --pull never -d --name "$db" --network "$network" \
  --memory=512m --memory-swap=512m \
  --mount "type=volume,source=$volume,target=/var/lib/postgresql" \
  -e POSTGRES_USER=usd -e POSTGRES_DB=usd -e POSTGRES_PASSWORD="$password" \
  postgres:18-alpine >/dev/null
container_created=1
ready=0
for attempt in $(seq 1 60); do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U usd -d usd >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
[[ "$ready" == 1 ]]
# Rehearse the same migration transition as a real upgrade.
docker run --rm --pull never --network "$network" --memory=512m --memory-swap=512m \
  -e DATABASE_URL="$url" --entrypoint npx "$old" prisma migrate deploy
sql() { docker exec -i "$db" psql -X -v ON_ERROR_STOP=1 -U usd -d usd -At "$@"; }
[[ "$(sql -c 'SHOW server_version_num')" == 18???? ]]
# Two original labels, four historic site labels, then SITE_ASSET. The old
# Prisma client models only three of them. Compare the actual ordered catalog.
enum_snapshot() {
  sql -c "SELECT json_agg(enumlabel ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid = '\"public\".\"MediaTargetType\"'::regtype"
}
before="$(enum_snapshot)"
[[ "$before" == '["PARTICIPANT_PHOTO", "CAR_PHOTO", "SITE_LOGO", "SITE_MOBILE_LOGO", "SITE_FAVICON", "SITE_IMAGE", "SITE_ASSET"]' ]] ||
  { echo 'Unexpected predecessor MediaTargetType catalog' >&2; exit 1; }
sql < "$(dirname "$0")/test-sport-history.sql"
sql <<'SQL'
INSERT INTO "Participant" (id,"firstName","lastName","updatedAt")
VALUES ('rollback-athlete','Synthetic','Athlete',now());
INSERT INTO "User" (id,email,"passwordHash","updatedAt","participantId")
VALUES ('rollback-owner','rollback-owner@example.invalid','synthetic',now(),'rollback-athlete'),
       ('rollback-orphan','rollback-orphan@example.invalid','synthetic',now(),NULL);
INSERT INTO "MediaUpload" (id,"userId","targetType","targetId","objectKey","contentType","tokenHash","expiresAt","completedAt")
SELECT 'media-'||kind,'rollback-owner',kind::"MediaTargetType",'synthetic-'||kind,'usd/synthetic/'||kind,
       'image/jpeg','synthetic-token-'||kind,now(),now()
FROM unnest(ARRAY['PARTICIPANT_PHOTO','CAR_PHOTO','SITE_ASSET']) kind;
SQL
legacy_rows() { sql -c 'SELECT to_jsonb(m) FROM "MediaUpload" m ORDER BY id'; }
original="$(legacy_rows)"
docker run --rm --pull never --network "$network" --memory=512m --memory-swap=512m \
  -e DATABASE_URL="$url" --entrypoint npx "$new" prisma migrate deploy
[[ "$(enum_snapshot)" == "$before" ]] || { echo 'Legacy MediaTargetType enum changed' >&2; exit 1; }
[[ "$(legacy_rows)" == "$original" && -n "$original" ]]
echo "PASS: unchanged PostgreSQL 18 catalog $before and pre-upgrade media"
sql <<'SQL'
INSERT INTO "ExternalAchievementProofUpload" (id,"userId","objectKey","contentType","tokenHash","expiresAt","completedAt")
VALUES ('rollback-deleted-owner-proof','rollback-orphan','usd/private-achievements/synthetic-orphan','application/pdf','synthetic-orphan-token',now(),now());
SQL

# Keep all objects and credentials inside the disposable network. Exercise
# candidate upload, predecessor access and candidate read after pg_restore.
access="$(openssl rand -hex 10)"
secret="$(openssl rand -hex 20)"
docker run --pull never -d --name "$storage" --network "$network" --memory=512m --memory-swap=512m \
  --tmpfs /data:rw,mode=1777 --tmpfs /logs:rw,mode=1777 \
  -e RUSTFS_ACCESS_KEY="$access" -e RUSTFS_SECRET_KEY="$secret" -e RUSTFS_REGION=us-east-1 \
  -e RUSTFS_CHECK_UPDATE=false rustfs/rustfs:1.0.4 >/dev/null
storage_created=1
media_check() {
  docker run --rm -i --pull never --network "$network" --memory=512m --memory-swap=512m \
    -e S3_ACCESS_KEY_ID="$access" -e S3_SECRET_ACCESS_KEY="$secret" -e S3_REGION=us-east-1 \
    -e S3_ENDPOINT="http://$storage:9000" -e S3_BUCKET=usd-rollback -e S3_FORCE_PATH_STYLE=true \
    -e DATABASE_URL="$url" -e PHASE="$2" --entrypoint node "$1" < "$(dirname "$0")/test-sport-media-roundtrip.cjs"
}
media_check "$new" upload
# Exercise the real runtime command as well as importing the old client.
revision="$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$old")"
[[ "$revision" =~ ^[0-9a-f]{40}$ ]]
docker run --pull never -d --name "$app" --network "$network" --memory=512m --memory-swap=512m \
  -e NODE_ENV=production -e DATABASE_URL="$url" -e JWT_SECRET="$(openssl rand -hex 32)" \
  -e JWT_ISSUER=usd-2.0-api -e JWT_AUDIENCE=usd-2.0-client -e AUTH_COOKIE_SECURE=true \
  -e CORS_ORIGINS=https://app.usd-russia.ru -e CSRF_TRUSTED_ORIGINS=https://app.usd-russia.ru \
  -e S3_ACCESS_KEY_ID="$access" -e S3_SECRET_ACCESS_KEY="$secret" -e S3_REGION=us-east-1 \
  -e S3_ENDPOINT="http://$storage:9000" -e S3_BUCKET=usd-rollback -e S3_FORCE_PATH_STYLE=true "$old" >/dev/null
app_created=1
ready=0
for attempt in $(seq 1 45); do
  if docker exec "$app" node -e '
    fetch("http://127.0.0.1:3000/release", {signal: AbortSignal.timeout(2000)})
      .then(r => r.json()).then(data => process.exit(data.revision === process.argv[1] ? 0 : 1))
      .catch(() => process.exit(1))' "$revision"; then ready=1; break; fi
  sleep 2
done
[[ "$ready" == 1 ]] || { echo 'Predecessor API startup/revision check failed' >&2; exit 1; }
echo "PASS: predecessor API booted on upgraded PostgreSQL, /release verified $revision"
docker rm -f "$app" >/dev/null
app_created=0
media_check "$old" rollback
[[ "$(legacy_rows)" == "$original" ]]
docker exec "$db" createdb -U usd restored
docker exec "$db" pg_dump -Fc -U usd -d usd |
  docker exec -i "$db" pg_restore --exit-on-error --no-owner --no-acl -U usd -d restored
url="postgresql://usd:$password@$db:5432/restored?schema=public"
media_check "$new" restored
