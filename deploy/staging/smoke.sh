#!/usr/bin/env bash
# Disposable GitHub-hosted Docker runner only, never on a USD production host.
set -euo pipefail

root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
sha=$(git -C "$root" rev-parse HEAD)
export USD_CANDIDATE_SHA="$sha"
cd "$root"
compose() {
  docker compose --env-file /dev/null --project-name usd-staging \
    --file deploy/staging/compose.yaml --profile probe "$@"
}

compose config --format json | python3 deploy/staging/candidate.py "$sha"
if docker network inspect usd-staging_private >/dev/null 2>&1 ||
   [[ -n $(docker ps --all --filter label=com.docker.compose.project=usd-staging --quiet) ]]; then
  echo 'Refusing to reuse a previous USD candidate lab' >&2
  exit 1
fi
# No volumes exist in this lab. Do not remove any Docker volumes, here or in cleanup.
trap 'compose down >/dev/null' EXIT
compose pull gateway probe
compose build frontend
compose up --detach --no-build frontend gateway
request() {
  compose run --rm --no-deps -T probe --silent --show-error --max-time 8 "$@"
}
for attempt in {1..20}; do
  if request --fail http://gateway/usd-release.json > /dev/null; then break; fi
  sleep 2
done
request --fail http://gateway/usd-release.json | python3 -c \
  'import json,sys; assert json.load(sys.stdin)=={"revision":sys.argv[1]}' "$sha"
request --fail http://gateway/stages | grep '<title>' >/dev/null
request --fail http://gateway/robots.txt | grep -Fx 'Disallow: /'
request --fail -D - -o /dev/null http://gateway/stages | tr -d '\r' | grep -Fi 'X-Robots-Tag: noindex, nofollow, noarchive'
request --fail http://gateway/__staging_api/status | python3 -c \
  'import json,sys; assert json.load(sys.stdin)=={"environment":"synthetic-candidate","api":"fixture-only"}'
for path in usd-push-sw.js usd-offline-sw.js sitemap.xml stage; do
  test "$(request -o /dev/null -w '%{http_code}' "http://gateway/$path")" = 404
done
test "$(request -X POST -o /dev/null -w '%{http_code}' http://gateway/__staging_api/auth/login)" = 503
echo "USD synthetic candidate frontend smoke passed ($sha); application API is not part of this test."
