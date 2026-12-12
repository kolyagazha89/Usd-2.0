#!/usr/bin/env bash
# Real API + PostgreSQL 18, synthetic data only. Run on a disposable CI Docker host.
set -euo pipefail

cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
sha=$(git rev-parse HEAD)
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
prefix="usd-stage-api-${sha:0:12}"
network="$prefix-private"
db="$prefix-db"
api="$prefix-api"
image="usd-staging-api:$sha"
probe=curlimages/curl:8.12.1
candidate_origin=https://usd-staging.invalid
root_pass=$(openssl rand -hex 32)
app_pass=$(openssl rand -hex 32)
db_url="postgresql://usd_candidate:$app_pass@stage-db:5432/usd_candidate?schema=public"

# Pull/build before the isolated runtime, and never publish the candidate image.
docker pull postgres:18-alpine
docker pull "$probe"
docker build --build-arg "USD_RELEASE_SHA=$sha" --tag "$image" backend
test "$(docker image inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')" = "$sha"

docker network create --driver bridge --internal "$network" >/dev/null
db_started=
api_started=
cleanup() {
  if [[ -n "$api_started" ]]; then docker rm -f "$api_started" >/dev/null || true; fi
  if [[ -n "$db_started" ]]; then docker rm -f "$db_started" >/dev/null || true; fi
  docker network rm "$network" >/dev/null || true
}
trap cleanup EXIT
isolation=(--network "$network" --security-opt no-new-privileges:true --pids-limit 160)

db_started=$(docker run --detach --name "$db" --network-alias stage-db "${isolation[@]}" \
  --memory 768m --cpus 1.5 --shm-size 128m \
  --tmpfs /var/lib/postgresql:rw,size=768m \
  -e POSTGRES_DB=usd_candidate -e POSTGRES_USER=usd_candidate_root \
  -e "POSTGRES_PASSWORD=$root_pass" postgres:18-alpine)
for attempt in {1..45}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U usd_candidate_root -d usd_candidate >/dev/null; then break; fi
  sleep 2
done
# Socket auth inside this synthetic container only. Migrations use a separate login.
psql_in_lab() {
  docker exec -i "$db" psql -X -v ON_ERROR_STOP=1 -U usd_candidate_root -d usd_candidate "$@"
}
psql_in_lab -v candidate_password="$app_pass" <<'SQL' >/dev/null
CREATE ROLE usd_candidate LOGIN PASSWORD :'candidate_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT CONNECT ON DATABASE usd_candidate TO usd_candidate;
GRANT USAGE, CREATE ON SCHEMA public TO usd_candidate;
SQL
docker run --rm "${isolation[@]}" --memory 768m --cpus 1.5 \
  -e "DATABASE_URL=$db_url" --entrypoint ./node_modules/.bin/prisma "$image" \
  migrate deploy --config ./prisma7.config.ts
psql_in_lab < deploy/home-pc/test-sport-history.sql >/dev/null
test "$(psql_in_lab -Atc 'SHOW server_version_num')" -ge 180000
test "$(psql_in_lab -Atc "SELECT rolsuper FROM pg_roles WHERE rolname='usd_candidate'")" = f
test "$(psql_in_lab -Atc 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NULL')" = 0

api_started=$(docker run --detach --name "$api" --network-alias stage-api "${isolation[@]}" \
  --memory 896m --cpus 1.5 \
  -e USD_SYNTHETIC_CANDIDATE=true -e NODE_ENV=production -e "DATABASE_URL=$db_url" \
  -e "JWT_SECRET=$(openssl rand -hex 48)" -e JWT_ISSUER=usd-candidate-api -e JWT_AUDIENCE=usd-candidate-client \
  -e AUTH_COOKIE_SECURE=true -e AUTH_COOKIE_NAME=usd_candidate_refresh \
  -e "FRONTEND_URL=$candidate_origin" -e "CORS_ORIGINS=$candidate_origin" -e "CSRF_TRUSTED_ORIGINS=$candidate_origin" \
  -e "API_PUBLIC_URL=$candidate_origin/__staging_api" -e "PUBLIC_API_URL=$candidate_origin/__staging_api" \
  -e MAIL_PROVIDER=smtp -e MAIL_ACCOUNT_ONLY=true -e SMTP_EGRESS_ALLOWED=false \
  -e MAIL_CRITICAL_STAGE_NOTICES_ENABLED=false -e PUSH_ENABLED=false \
  -e S3_ENDPOINT=http://stage-storage:9000 -e S3_BUCKET=usd-candidate-media -e S3_FORCE_PATH_STYLE=true \
  -e "S3_ACCESS_KEY_ID=$(openssl rand -hex 16)" -e "S3_SECRET_ACCESS_KEY=$(openssl rand -hex 32)" \
  "$image")
# No RustFS is started on this test tier; neither media operations nor delivery are tested.
if [[ "$(docker network inspect "$network" --format '{{.Internal}}')" != true ]]; then
  echo 'Candidate API network is not internal' >&2
  exit 1
fi
read_api() {
  docker run --rm "${isolation[@]}" --memory 64m "$probe" --silent --show-error --max-time 8 "$@"
}
ready=0
for attempt in {1..30}; do
  if read_api --fail http://stage-api:3000/release 2>/dev/null | python3 -c \
    'import json,sys; assert json.load(sys.stdin)=={"revision":sys.argv[1]}' "$sha" 2>/dev/null; then
    ready=1
    break
  fi
  sleep 2
done
if [[ "$ready" != 1 ]]; then
  # The worker is ephemeral, and the app configuration contains only fresh synthetic credentials.
  docker logs --tail 60 "$api" >&2
  exit 1
fi
read_api --fail http://stage-api:3000/stages/public/rehearsal-stage | python3 -c \
  'import json,sys; stage=json.load(sys.stdin); assert stage["id"]=="rehearsal-stage" and stage["status"]=="COMPLETED"'
read_api --fail http://stage-api:3000/results/stage/rehearsal-stage | python3 -c \
  'import json,sys; items=json.load(sys.stdin); assert any(x["id"]=="rehearsal-result" and float(x["value"])==154.12 for x in items)'
test "$(read_api -o /dev/null -w '%{http_code}' http://stage-api:3000/prisma/health)" = 401
test "$(read_api -X POST -H 'Origin: https://usd-russia.ru' -o /dev/null -w '%{http_code}' http://stage-api:3000/auth/refresh)" = 403
read_api -D - -o /dev/null http://stage-api:3000/auth/verify-email | tr -d '\r' | \
  grep -F -i -x -- "Location: $candidate_origin/verify-email?status=error"
echo "USD synthetic candidate API and PostgreSQL 18 smoke passed ($sha)."
