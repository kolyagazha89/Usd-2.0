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
storage_image=rustfs/rustfs:1.0.4
candidate_origin=https://usd-staging.invalid
root_pass=$(openssl rand -hex 32)
app_pass=$(openssl rand -hex 32)
storage_root_access=$(openssl rand -hex 16)
storage_root_secret=$(openssl rand -hex 32)
storage_app_access=$(openssl rand -hex 16)
storage_app_secret=$(openssl rand -hex 32)
db_url="postgresql://usd_candidate:$app_pass@stage-db:5432/usd_candidate?schema=public"

# Pull/build before the isolated runtime, and never publish the candidate image.
docker pull postgres:18-alpine
docker pull "$probe"
docker pull "$storage_image"
docker build --build-arg "USD_RELEASE_SHA=$sha" --tag "$image" backend
test "$(docker image inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')" = "$sha"

docker network create --driver bridge --internal "$network" >/dev/null
db_started=
api_started=
frontend_started=
gateway_started=
storage_started=
competition_started=
market_started=
storefront_started=
market_operator_started=
fulfillment_started=
custody_started=
equipment_started=
community_started=
lab_started=
scratch=

cleanup() {
  if [[ -n "$lab_started" ]]; then docker rm -f "$lab_started" >/dev/null || true; fi
  if [[ -n "$community_started" ]]; then docker rm -f "$community_started" >/dev/null || true; fi
  if [[ -n "$equipment_started" ]]; then docker rm -f "$equipment_started" >/dev/null || true; fi
  if [[ -n "$custody_started" ]]; then docker rm -f "$custody_started" >/dev/null || true; fi
  if [[ -n "$fulfillment_started" ]]; then docker rm -f "$fulfillment_started" >/dev/null || true; fi
  if [[ -n "$market_operator_started" ]]; then docker rm -f "$market_operator_started" >/dev/null || true; fi
  if [[ -n "$storefront_started" ]]; then docker rm -f "$storefront_started" >/dev/null || true; fi
  if [[ -n "$market_started" ]]; then docker rm -f "$market_started" >/dev/null || true; fi
  if [[ -n "$competition_started" ]]; then docker rm -f "$competition_started" >/dev/null || true; fi
  if [[ -n "$gateway_started" ]]; then docker rm -f "$gateway_started" >/dev/null || true; fi
  if [[ -n "$frontend_started" ]]; then docker rm -f "$frontend_started" >/dev/null || true; fi
  if [[ -n "$api_started" ]]; then docker rm -f "$api_started" >/dev/null || true; fi
  if [[ -n "$storage_started" ]]; then docker rm -f "$storage_started" >/dev/null || true; fi
  if [[ -n "$db_started" ]]; then docker rm -f "$db_started" >/dev/null || true; fi
  docker network rm "$network" >/dev/null || true
  if [[ -n "$scratch" ]]; then rm -rf -- "$scratch"; fi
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
test "$(docker network inspect "$network" --format '{{.Internal}}')" = true
docker run --rm "${isolation[@]}" --memory 768m --cpus 1.5 \
  -e CI -e GITHUB_ACTIONS -e USD_CI_DISPOSABLE_MIGRATION=1 \
  -e "DATABASE_URL=$db_url" --entrypoint node "$image" scripts/ci-disposable-candidate-migrate.mjs
psql_in_lab < deploy/home-pc/test-sport-history.sql >/dev/null
test "$(psql_in_lab -Atc 'SHOW server_version_num')" -ge 180000
test "$(psql_in_lab -Atc "SELECT rolsuper FROM pg_roles WHERE rolname='usd_candidate'")" = f
test "$(psql_in_lab -Atc 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NULL')" = 0

storage_started=$(docker run --detach --name "$prefix-storage" --network-alias stage-storage \
  "${isolation[@]}" --user 10001:10001 --memory 512m --cpus 1.0 \
  --tmpfs /data:rw,mode=0700,uid=10001,gid=10001,size=256m \
  -e "RUSTFS_ACCESS_KEY=$storage_root_access" -e "RUSTFS_SECRET_KEY=$storage_root_secret" \
  -e RUSTFS_ADDRESS=0.0.0.0:9000 -e RUSTFS_CONSOLE_ENABLE=false \
  -e RUSTFS_HEALTH_ENDPOINT_ENABLE=true \
  -e RUSTFS_REGION=us-east-1 -e RUSTFS_CHECK_UPDATE=false "$storage_image" /data)
docker run --rm "${isolation[@]}" --memory 256m \
  --mount "type=bind,src=$PWD/deploy/venue-lan/provision-rustfs.mjs,dst=/app/provision-rustfs.mjs,readonly" \
  --mount "type=bind,src=$PWD/deploy/staging/provision-candidate-media.mjs,dst=/app/provision-candidate-media.mjs,readonly" \
  -e USD_SYNTHETIC_CANDIDATE=true -e "USD_CANDIDATE_S3_ROOT_ACCESS=$storage_root_access" \
  -e "USD_CANDIDATE_S3_ROOT_SECRET=$storage_root_secret" -e "USD_CANDIDATE_S3_APP_ACCESS=$storage_app_access" \
  -e "USD_CANDIDATE_S3_APP_SECRET=$storage_app_secret" --entrypoint node "$image" /app/provision-candidate-media.mjs

api_started=$(docker run --detach --name "$api" --network-alias stage-api "${isolation[@]}" \
  --memory 896m --cpus 1.5 \
  -e USD_SYNTHETIC_CANDIDATE=true -e NODE_ENV=production -e "DATABASE_URL=$db_url" \
  -e USD_GARAGE_JOURNAL_ENABLED=true -e USD_PUBLIC_EQUIPMENT_ENABLED=true -e USD_AUDIO_TOOLS_ENABLED=true -e USD_MARKET_PILOT_ENABLED=true \
  -e USD_MARKET_SANDBOX_CHECKOUT_ENABLED=true -e USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID=3a3fdd51-9cb8-4dcb-ae07-71afd3bdc645 \
  -e USD_MARKET_SYNTHETIC_OFFLINE_ENABLED=true \
  -e "USD_MARKET_SYNTHETIC_OFFLINE_SIGNING_PEM_B64=$(openssl genpkey -algorithm Ed25519 | base64 -w0)" \
  -e "USD_MARKET_SYNTHETIC_OFFLINE_TOKEN_KEY=$(openssl rand -hex 32)" \
  -e "JWT_SECRET=$(openssl rand -hex 48)" -e JWT_ISSUER=usd-candidate-api -e JWT_AUDIENCE=usd-candidate-client \
  -e AUTH_COOKIE_SECURE=true -e AUTH_COOKIE_NAME=usd_candidate_refresh \
  -e "FRONTEND_URL=$candidate_origin" -e "CORS_ORIGINS=$candidate_origin" -e "CSRF_TRUSTED_ORIGINS=$candidate_origin" \
  -e "API_PUBLIC_URL=$candidate_origin/__staging_api" -e "PUBLIC_API_URL=$candidate_origin/__staging_api" \
  -e MAIL_PROVIDER=smtp -e MAIL_ACCOUNT_ONLY=true -e SMTP_EGRESS_ALLOWED=false \
  -e MAIL_CRITICAL_STAGE_NOTICES_ENABLED=false -e PUSH_ENABLED=false \
  -e S3_ENDPOINT=http://stage-storage:9000 -e S3_BUCKET=usd-candidate-media -e S3_FORCE_PATH_STYLE=true \
  -e "S3_ACCESS_KEY_ID=$storage_app_access" -e "S3_SECRET_ACCESS_KEY=$storage_app_secret" \
  "$image")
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

# Verify deployed-like wire behavior of the two images on a private HTTPS origin.
scratch=$(mktemp -d)
mkdir -m 700 "$scratch/tls" "$scratch/probe"
umask 077
openssl req -new -x509 -newkey rsa:2048 -nodes -days 1 \
  -keyout "$scratch/tls/key.pem" -out "$scratch/tls/certificate.pem" \
  -subj '/CN=usd-staging.invalid' -addext 'subjectAltName=DNS:usd-staging.invalid' \
  2>"$scratch/tls/keygen.log"
cp "$scratch/tls/certificate.pem" "$scratch/probe/candidate-ca.pem"
touch "$scratch/probe/cookies.txt"

docker pull nginx:1.27-alpine
docker build --build-arg "USD_RELEASE_SHA=$sha" \
  --build-arg "VITE_PUBLIC_SITE_ORIGIN=$candidate_origin" \
  --build-arg "VITE_API_URL=$candidate_origin/__staging_api" \
  --tag "usd-staging-frontend:$sha" frontend
frontend_started=$(docker run --detach --name "$prefix-frontend" --network-alias stage-frontend \
  "${isolation[@]}" --memory 128m --cpus .5 "usd-staging-frontend:$sha")
gateway_started=$(docker run --detach --name "$prefix-gateway" --network-alias usd-staging.invalid \
  "${isolation[@]}" --memory 128m --cpus .5 \
  --mount "type=bind,src=$scratch/tls,dst=/lab-tls,readonly" \
  --mount "type=bind,src=$PWD/deploy/staging/gateway-api-tls.conf,dst=/etc/nginx/conf.d/default.conf,readonly" \
  nginx:1.27-alpine)
for service_id in "$frontend_started" "$gateway_started" "$api_started" "$db_started" "$storage_started"; do
  test -n "$service_id"
  test -z "$(docker port "$service_id")"
done

https_probe() {
  docker run --rm "${isolation[@]}" --memory 64m --user "$(id -u):$(id -g)" \
    --mount "type=bind,src=$scratch/probe,dst=/probe" "$probe" \
    --silent --show-error --max-time 8 --cacert /probe/candidate-ca.pem "$@"
}
for attempt in {1..20}; do
  if https_probe --fail "$candidate_origin/usd-release.json" >/dev/null; then break; fi
  sleep 2
done
for route in /usd-release.json /__staging_api/release; do
  https_probe --fail "$candidate_origin$route" | python3 -c \
    'import json,sys; assert json.load(sys.stdin)=={"revision":sys.argv[1]}' "$sha"
done
test "$(https_probe -o /dev/null -w '%{http_code}' "$candidate_origin/stages")" = 200
test "$(https_probe -o /dev/null -w '%{http_code}' "$candidate_origin/__staging_api/stages/public/rehearsal-stage")" = 200
test "$(https_probe -X POST -o /dev/null -w '%{http_code}' "$candidate_origin/__staging_api/stages/venue/sync")" = 503

fixture_password=$(openssl rand -hex 24)
fixture_hash=$(docker run --rm --network none -e "USD_FIXTURE_PASSWORD=$fixture_password" --entrypoint node "$image" \
  -e 'console.log(require("bcrypt").hashSync(process.env.USD_FIXTURE_PASSWORD, 10))')
psql_in_lab -v hashed_password="$fixture_hash" <<'SQL' >/dev/null
UPDATE "User"
  SET "passwordHash" = :'hashed_password', "emailVerifiedAt" = now(), "isActive" = true
  WHERE id = 'rehearsal-user' AND email = 'rehearsal@example.invalid';
SQL

login_request=$(python3 -c 'import json,sys; print(json.dumps({"email":"rehearsal@example.invalid", "password":sys.argv[1]}))' "$fixture_password")
https_probe --fail -H "Origin: $candidate_origin" -H 'Content-Type: application/json' \
  --data "$login_request" --cookie-jar /probe/cookies.txt "$candidate_origin/__staging_api/auth/login" >/dev/null
python3 deploy/staging/session_probe.py "$scratch/probe/cookies.txt"

token=$(https_probe --fail -X POST -H "Origin: $candidate_origin" --cookie /probe/cookies.txt \
  --cookie-jar /probe/cookies.txt "$candidate_origin/__staging_api/auth/refresh" | python3 -c \
  'import json,sys; d=json.load(sys.stdin); assert d["user"]["id"]=="rehearsal-user"; print(d["accessToken"])')
test "$(https_probe -H "Authorization: Bearer $token" -o /dev/null -w '%{http_code}' "$candidate_origin/__staging_api/auth/sessions")" = 200
# Small valid synthetic PNG, generated from fixed bytes. It belongs to the seeded car.
python3 - "$scratch/probe/candidate.png" <<'PY2'
from pathlib import Path
import struct
import sys
import zlib

def chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))

Path(sys.argv[1]).write_bytes(
    b'\x89PNG\r\n\x1a\n'
    + chunk(b'IHDR', struct.pack('>IIBBBBB', 1, 1, 8, 2, 0, 0, 0))
    + chunk(b'IDAT', zlib.compress(b'\x00\xff\x00\x00'))
    + chunk(b'IEND', b'')
)
PY2
upload_token=$(https_probe --fail -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
  --data '{"targetType":"CAR_PHOTO","targetId":"rehearsal-car","contentType":"image/png"}' \
  "$candidate_origin/__staging_api/media/prepare" | python3 -c \
  'import json,sys,urllib.parse; d=json.load(sys.stdin); u=urllib.parse.urlsplit(d["uploadUrl"]); assert u.netloc=="stage-storage:9000" and u.path.startswith("/usd-candidate-media/"); print(d["uploadToken"])')
https_probe --fail -X PUT -H "Authorization: Bearer $token" -H 'Content-Type: image/png' \
  -H "X-Upload-Token: $upload_token" --data-binary @/probe/candidate.png \
  "$candidate_origin/__staging_api/media/upload" >/dev/null
private_path="$candidate_origin/__staging_api/media/private-file/CAR_PHOTO/rehearsal-car"
test "$(https_probe -o /dev/null -w '%{http_code}' "$private_path")" = 401
https_probe --fail -H "Authorization: Bearer $token" "$private_path" | cmp "$scratch/probe/candidate.png" -
echo "USD synthetic candidate RustFS media smoke passed ($sha)."
https_probe --fail -X POST -H "Origin: $candidate_origin" --cookie /probe/cookies.txt \
  --cookie-jar /probe/cookies.txt "$candidate_origin/__staging_api/auth/logout" >/dev/null
test "$(https_probe -H "Authorization: Bearer $token" -o /dev/null -w '%{http_code}' "$candidate_origin/__staging_api/auth/sessions")" = 401
echo "USD synthetic candidate HTTPS + refresh/revocation smoke passed ($sha)."

# Use the same pinned Chromium image/version as the main UI QA, but no host port.
browser_image=mcr.microsoft.com/playwright:v1.64.1-noble@sha256:2f05f8a734509a7b3f26a912639488ee08f58a7b292d14d62271bcff9038768f
docker pull "$browser_image"
mkdir -m 755 "$scratch/tooling"
docker run --rm --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$scratch/tooling,dst=/tooling" \
  -e npm_config_cache=/tooling/.npm "$browser_image" \
  npm install --prefix /tooling --no-save --no-package-lock --ignore-scripts --no-audit --no-fund playwright@1.64.1
candidate_pin=$(openssl x509 -in "$scratch/tls/certificate.pem" -pubkey -noout | \
  openssl pkey -pubin -outform DER | openssl dgst -sha256 -binary | openssl base64 -A)
docker run --rm --network "$network" --security-opt no-new-privileges:true \
  --user pwuser --memory 1g --cpus 1.5 --pids-limit 256 --shm-size 128m \
  --mount "type=bind,src=$scratch/tooling,dst=/tooling,readonly" \
  --mount "type=bind,src=$PWD/deploy/staging/browser-smoke.mjs,dst=/browser-smoke.mjs,readonly" \
  -e "USD_CANDIDATE_TLS_SPKI=$candidate_pin" "$browser_image" node /browser-smoke.mjs

# Exercise the competition write path in the real image, with no public gateway routes
# added for staff writes. No auth tokens or real identities enter logs or fixtures.
staff_admin_password=$(openssl rand -hex 24)
staff_judge_password=$(openssl rand -hex 24)
staff_hash() {
  docker run --rm --network none -e "USD_FIXTURE_PASSWORD=$1" --entrypoint node "$image" \
    -e 'console.log(require("bcrypt").hashSync(process.env.USD_FIXTURE_PASSWORD, 10))'
}
psql_in_lab -v admin_hash="$(staff_hash "$staff_admin_password")" \
  -v judge_hash="$(staff_hash "$staff_judge_password")" < deploy/staging/competition-fixture.sql >/dev/null
# Hold the isolated client addresses until Chromium completes. An exited CLI
# container could give its IP (and full API rate-limit bucket) to Chromium.
# Each independent synthetic client still runs with production rate limits.
start_smoke_client() {
  local name="$1" script="$2"
  docker run --detach --name "$prefix-$name" "${isolation[@]}" --memory 256m \
    --mount "type=bind,src=$PWD/deploy/staging/$script,dst=/app/staging-smoke.mjs,readonly" \
    -e USD_SYNTHETIC_CANDIDATE=true -e "USD_EXPECTED_CANDIDATE=$sha" \
    -e "USD_CANDIDATE_ADMIN_PASSWORD=$staff_admin_password" -e "USD_CANDIDATE_JUDGE_PASSWORD=$staff_judge_password" \
    -e "USD_CANDIDATE_GARAGE_PASSWORD=$fixture_password" \
    --entrypoint node "$image" -e 'setInterval(()=>{},2147483647)'
}
competition_started=$(start_smoke_client competition-client competition-smoke.mjs)
docker exec "$competition_started" node /app/staging-smoke.mjs
market_started=$(start_smoke_client market-client market-smoke.mjs)
docker exec "$market_started" node /app/staging-smoke.mjs
# Keep courier and finance flows isolated, without raising the API bucket.
fulfillment_started=$(start_smoke_client fulfillment-client market-fulfillment-smoke.mjs)
docker exec "$fulfillment_started" node /app/staging-smoke.mjs
custody_started=$(start_smoke_client custody-client market-custody-smoke.mjs)
docker exec "$custody_started" node /app/staging-smoke.mjs
# Keep the independent CMS/expiry acceptance on its own isolated client,
# after the shared market reports have reconciled their original fixtures.
storefront_started=$(start_smoke_client storefront-client market-storefront-smoke.mjs)
docker exec "$storefront_started" node /app/staging-smoke.mjs
market_operator_started=$(start_smoke_client market-operator-client market-operator-journey-smoke.mjs)
docker exec "$market_operator_started" node /app/staging-smoke.mjs
# Synthetic historical ownerless card, created before the owner-admission
# policy. Seed only in this isolated disposable DB: the current CMS deliberately
# rejects this creation. The HTTP smoke still exercises legacy publication,
# privacy projection, and a real owner application/approval immediately after.
psql_in_lab <<'SQL' >/dev/null
UPDATE "SiteSettings"
SET partners=COALESCE(partners,'[]'::jsonb)||'[{"id":"isolated-pro-studio","name":"Synthetic studio","tier":"STUDIO","studioPlacement":"BOTH","isActive":true,"isPublished":false,"studioProfile":{"city":"Synthetic City","services":["Synthetic installation"],"verifiedOn":"2026-12-11","contactUrl":"https://example.invalid/contact","portfolioUrl":"https://example.invalid/portfolio","internal":"do not expose"}}]'::jsonb
WHERE id='default';
SQL
equipment_started=$(start_smoke_client equipment-client equipment-review-smoke.mjs)
docker exec "$equipment_started" node /app/staging-smoke.mjs
community_started=$(start_smoke_client community-client community-follow-smoke.mjs)
docker exec "$community_started" node /app/staging-smoke.mjs
lab_started=$(start_smoke_client lab-client lab-confirmation-smoke.mjs)
docker exec "$lab_started" node /app/staging-smoke.mjs

# Relay only allowlisted fixture routes inside the browser process.
# The HTTPS gateway and current site routing are not changed.
node --test deploy/staging/inspection-browser-routes.test.mjs
docker run --rm --network "$network" --security-opt no-new-privileges:true \
  --user pwuser --memory 1g --cpus 1.5 --pids-limit 256 --shm-size 128m \
  --mount "type=bind,src=$scratch/tooling,dst=/tooling,readonly" \
  --mount "type=bind,src=$PWD/deploy/staging/inspection-browser-smoke.mjs,dst=/inspection-browser-smoke.mjs,readonly" \
  --mount "type=bind,src=$PWD/deploy/staging/inspection-browser-routes.mjs,dst=/inspection-browser-routes.mjs,readonly" \
  -e "USD_CANDIDATE_TLS_SPKI=$candidate_pin" -e "USD_EXPECTED_CANDIDATE=$sha" \
  -e "USD_CANDIDATE_JUDGE_PASSWORD=$staff_judge_password" "$browser_image" node /inspection-browser-smoke.mjs
