#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "$0")" && pwd)
sandbox=$(mktemp -d)
fixture="usd-market-qa-${RANDOM}-$$"
image=nginx:1.27-alpine
cleanup() {
  docker rm -f "$fixture-edge" "$fixture-frontend" >/dev/null 2>&1 || true
  docker network rm "$fixture" >/dev/null 2>&1 || true
  rm -r -- "$sandbox"
}
trap cleanup EXIT

cat >"$sandbox/frontend.conf" <<'NGINX'
server {
  listen 80;
  default_type text/plain;
  location / { return 200 "$host|$request_uri"; }
}
NGINX
chmod a+r "$sandbox/frontend.conf"
docker network create "$fixture" >/dev/null
docker run --detach --name "$fixture-frontend" --network "$fixture" --network-alias frontend \
  --mount "type=bind,src=$sandbox/frontend.conf,dst=/etc/nginx/conf.d/default.conf,readonly" "$image" >/dev/null
docker run --detach --name "$fixture-edge" --network "$fixture" --publish 127.0.0.1::8080 \
  --mount "type=bind,src=$root/market-edge.conf,dst=/etc/nginx/conf.d/default.conf,readonly" "$image" >/dev/null

url="http://$(docker port "$fixture-edge" 8080/tcp)"
host="Host: market.usd-russia.ru"
for i in {1..30}; do
  if curl -fsS -m 2 -H "$host" "$url/market" >/dev/null 2>&1; then break; fi
  sleep 1
done
readback() { curl -fsS -m 5 -H "$host" "$url$1"; }
status() { curl -sS -m 5 -o /dev/null -w '%{http_code}' -H "$host" "$url$1"; }
[[ $(readback /market) == 'market.usd-russia.ru|/market-shell.html' ]]
[[ $(readback '/market/product/test-shirt?color=red') == 'market.usd-russia.ru|/market-shell.html' ]]
[[ $(readback '/market/orders/order-1') == 'market.usd-russia.ru|/market-shell.html' ]]
[[ $(readback '/login?next=%2Fmarket%2Forders') == 'market.usd-russia.ru|/market-shell.html' ]]
[[ $(readback /usd-release.json) == 'market.usd-russia.ru|/usd-release.json' ]]
[[ $(readback /usd-maintenance-status) == 'market.usd-russia.ru|/usd-maintenance-status' ]]
[[ $(readback /usd-maintenance-ready) == 'market.usd-russia.ru|/usd-maintenance-ready' ]]
[[ $(readback /assets/market.js) == 'market.usd-russia.ru|/assets/market.js' ]]
[[ $(readback /usd/usd-original.png) == 'market.usd-russia.ru|/usd/usd-original.png' ]]
[[ $(curl -sS -m 5 -D - -o /dev/null -H "$host" "$url/" | tr -d '\r' | grep -i '^Location: ') == 'Location: /market' ]]
for bad in /admin /participant /api/release /auth/refresh /usd-push-sw.js /manifest.webmanifest /market-shell.html '/market/product/a/b'; do
  [[ $(status "$bad") == 404 ]]
done
[[ $(curl -sS -m 5 -o /dev/null -w '%{http_code}' -H 'Host: other.usd-russia.ru' "$url/market") == 421 ]]
[[ $(curl -sS -m 5 -o /dev/null -w '%{http_code}' -X POST -H "$host" "$url/market") == 405 ]]
echo 'Market route, assets, release probe, host and read-only route isolation passed'


if [[ -n ${USD_MARKET_EDGE_DIST:-} ]]; then
  test -s "$USD_MARKET_EDGE_DIST/market-shell.html"
  docker rm -f "$fixture-frontend" >/dev/null
  docker run --detach --name "$fixture-frontend" --network "$fixture" --network-alias frontend \
    --mount "type=bind,src=$root/../../frontend/nginx.conf,dst=/etc/nginx/conf.d/default.conf,readonly" \
    --mount "type=bind,src=$USD_MARKET_EDGE_DIST,dst=/usr/share/nginx/html,readonly" "$image" >/dev/null
  for i in {1..30}; do
    if readback /market >"$sandbox/market.html" && grep -Fq '<title>USD Market</title>' "$sandbox/market.html"; then break; fi
    sleep 1
  done
  grep -Fq '<title>USD Market</title>' "$sandbox/market.html"
  if grep -Eq 'usd-legacy-redirect|usd-venue-config|manifest\.webmanifest' "$sandbox/market.html"; then
    echo "Market HTML unexpectedly loads sports-only bootstrap assets" >&2
    exit 1
  fi
  for path in '/market/product/test-shirt?color=red' '/login?next=%2Fmarket%2Forders'; do
    test "$(readback "$path")" = "$(cat "$sandbox/market.html")"
  done
  asset=$(grep -oE 'src="/assets/[^"]+\.js"' "$sandbox/market.html" | head -1 | cut -d'"' -f2)
  [[ -n $asset && $(status "$asset") == 200 ]]
  css=$(grep -oE 'href="/assets/[^"]+\.css"' "$sandbox/market.html" | head -1 | cut -d'"' -f2)
  [[ -n $css && $(status "$css") == 200 ]]
  echo 'Actual built USD storefront loads with its own document, executable JS and stylesheet'
fi
