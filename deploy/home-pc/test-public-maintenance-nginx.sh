#!/usr/bin/env bash
# Real Nginx config from the built frontend. All containers and files disposable.
set -euo pipefail
image=${1:?candidate frontend image required}
root=$(cd -- "$(dirname -- "$0")" && pwd)
sandbox=$(mktemp -d)
fixture="usd-maintenance-$RANDOM-$$"
cleanup() {
  docker rm -f "$fixture-web" "$fixture-api" >/dev/null 2>&1 || true
  docker network rm "$fixture" >/dev/null 2>&1 || true
  rm -r -- "$sandbox"
}
trap cleanup EXIT
mkdir "$sandbox/marker" "$sandbox/api"
chmod 755 "$sandbox" "$sandbox/marker" "$sandbox/api"
cat > "$sandbox/api/default.conf" <<'NGINX'
server {
 listen 3000;
 location = /prisma/ready {
   if (-f /tmp/readiness/down) { return 503; }
   return 204;
 }
}
NGINX
chmod 644 "$sandbox/api/default.conf"
docker network create "$fixture" >/dev/null
docker run -d --name "$fixture-api" --network "$fixture" --network-alias api \
 --mount "type=bind,src=$sandbox/api/default.conf,dst=/etc/nginx/conf.d/default.conf,readonly" \
 --mount "type=bind,src=$sandbox/api,dst=/tmp/readiness,readonly" nginx:1.27-alpine >/dev/null
docker run -d --name "$fixture-web" --network "$fixture" --publish 127.0.0.1::80 \
 --mount "type=bind,src=$sandbox/marker,dst=/run/usd-public-maintenance,readonly" "$image" >/dev/null
url="http://$(docker port "$fixture-web" 80/tcp)"
request() { local route=$1 host=${2:-usd-russia.ru}; curl -sS -m 8 -H "Host: $host" -D "$sandbox/headers" -o "$sandbox/body" -w '%{http_code}' "$url$route"; }
for i in {1..20}; do if [[ $(request /usd-maintenance-status || true) == 204 ]]; then break; fi; sleep 1; done
[[ $(request /) == 200 ]]
for route in '/wiki' '/wiki?view=write' '/wiki?view=forum' '/wiki/wiki-12345678-aaaa-4bbb-8ccc-123456789012' '/wiki/editorial-fixture' '/news?feed=wiki'; do
 [[ $(request "$route") == 200 ]]
done
[[ $(request '/wiki?view=write') == 200 ]]
grep -qi '^X-Robots-Tag: noindex, nofollow' "$sandbox/headers"
for route in '/wiki/one/two' '/wiki-old' "/wiki/$(printf '%0601d' 0)"; do [[ $(request "$route") == 404 ]]; done
[[ $(request /usd-maintenance-status) == 204 ]]
grep -qi '^X-USD-Maintenance: idle' "$sandbox/headers"
grep -qi '^Cache-Control: no-store' "$sandbox/headers"
[[ $(request /usd-maintenance-ready) == 204 ]]
touch "$sandbox/api/down"
[[ $(request /usd-maintenance-ready) == 503 ]]
! grep -qi '^X-USD-Maintenance: planned' "$sandbox/headers"
[[ $(request /) == 200 ]] # generic failure is not planned
rm "$sandbox/api/down"
touch "$sandbox/marker/active"
for route in / /news /wiki /usd-pro /market /admin/inspections /participant/profile /login; do
 [[ $(request "$route") == 503 ]]
 grep -qi '^Retry-After: 10' "$sandbox/headers"
 grep -qi '^Cache-Control: no-store' "$sandbox/headers"
 grep -qi '^X-Frame-Options: DENY' "$sandbox/headers"
 grep -Fq 'Идёт обновление' "$sandbox/body"
done
[[ $(request /market-shell.html market.usd-russia.ru) == 503 ]]
[[ $(request /usd-maintenance-status) == 503 ]]
grep -qi '^X-USD-Maintenance: planned' "$sandbox/headers"
grep -qi '^Retry-After: 10' "$sandbox/headers"
grep -Fq '{"state":"updating"}' "$sandbox/body"
[[ $(request /usd-maintenance-ready) == 503 ]]
[[ $(request /offline-event) == 200 ]]
[[ $(request /usd-offline-sw.js) == 200 ]]
[[ $(request /usd-push-sw.js) == 200 ]]
[[ $(request /usd/maintenance.js) == 200 ]]
[[ $(request /not-a-real-route) == 404 ]]
[[ $(request /usd/maintenance.html) == 404 ]]
rm "$sandbox/marker/active"
[[ $(request /usd-maintenance-status) == 204 ]]
[[ $(request /usd-maintenance-ready) == 204 ]]
[[ $(request /news) == 200 ]]
! grep -qi '^Retry-After: 10' "$sandbox/headers"
echo 'Actual Nginx planned HTTP 503/no-store/recovery, generic failures and offline/unknown route isolation PASS'

# Verify the candidate's actual hashed CSS and JS, not a local mock. Ordinary
# HTML/workers must stay outside the compression scope.
for kind in js css; do
 # Avoid SIGPIPE under pipefail; find the largest matching candidate first.
 asset=$(docker exec "$fixture-web" sh -c 'find /usr/share/nginx/html/assets -maxdepth 1 -type f -exec wc -c {} + ' |
   awk -v kind="$kind" '$2 ~ ("/[A-Za-z0-9._-]+-[A-Za-z0-9_-]{8}[.]" kind "$") && $1 > best {best=$1; path=$2} END {if (best > 1024) print path}')
 [[ -n $asset ]]
 route=${asset#/usr/share/nginx/html}
 fetch_asset() {
   curl -sS -m 15 -H 'Host: usd-russia.ru' -H 'Via: 1.1 fixture' \
     -H "Accept-Encoding: $1" -D "$sandbox/headers" -o "$2" -w '%{http_code}' "$url$route"
 }
 [[ $(fetch_asset identity "$sandbox/identity") == 200 ]]
 ! grep -qi '^Content-Encoding:' "$sandbox/headers"
 grep -qi '^Vary:.*Accept-Encoding' "$sandbox/headers"
 [[ $(fetch_asset gzip "$sandbox/compressed") == 200 ]]
 grep -qi '^Content-Encoding: gzip' "$sandbox/headers"
 grep -qi '^Vary:.*Accept-Encoding' "$sandbox/headers"
 grep -qi '^Cache-Control: public, max-age=31536000, immutable' "$sandbox/headers"
 grep -qi '^X-Frame-Options: DENY' "$sandbox/headers"
 grep -qi '^X-Content-Type-Options: nosniff' "$sandbox/headers"
 gzip -dc "$sandbox/compressed" > "$sandbox/decoded"
 cmp "$sandbox/identity" "$sandbox/decoded"
 [[ $(wc -c < "$sandbox/compressed") -lt $(wc -c < "$sandbox/identity") ]]
done
for route in / /usd-push-sw.js; do
 [[ $(curl -sS -m 8 -H 'Host: usd-russia.ru' -H 'Accept-Encoding: gzip' \
   -D "$sandbox/headers" -o "$sandbox/body" -w '%{http_code}' "$url$route") == 200 ]]
 ! grep -qi '^Content-Encoding:' "$sandbox/headers"
done
echo 'Actual Nginx immutable hashed asset compression, negotiation and header inheritance PASS'
