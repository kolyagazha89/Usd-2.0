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
test "$(docker network inspect usd-staging_private --format '{{.Internal}} {{.Driver}}')" = 'true bridge'
for service in frontend gateway; do
  container=$(compose ps --quiet "$service")
  test -n "$container"
  docker inspect --type container "$container" | python3 -c '
import json,sys
item,=json.load(sys.stdin)
network=item["NetworkSettings"]
assert set(network["Networks"])=={"usd-staging_private"}, "wrong network attachment"
assert not any((network["Ports"] or {}).values()), "unexpected published ports"
assert not item["HostConfig"]["Privileged"], "unexpected privileged mode"
'
done
test "$(docker image inspect "usd-staging-frontend:$sha" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')" = "$sha"

request() {
  compose run --rm --no-deps -T probe --silent --show-error --max-time 8 "$@"
}
for attempt in {1..20}; do
  if request --fail http://gateway/usd-release.json > /dev/null; then break; fi
  sleep 2
done
request --fail http://gateway/usd-release.json | python3 -c \
  'import json,sys; assert json.load(sys.stdin)=={"revision":sys.argv[1]}' "$sha"
page=$(request --fail http://gateway/stages)
grep -F '<title>' <<< "$page" >/dev/null
grep -F '<meta name="robots" content="noindex, nofollow, noarchive">' <<< "$page" >/dev/null
grep -F 'rel="canonical" href="https://usd-staging.invalid/stages"' <<< "$page" >/dev/null
entry=$(python3 -c '
from html.parser import HTMLParser
import re,sys
class Page(HTMLParser):
    scripts=[]
    def handle_starttag(self, name, attrs):
        attrs=dict(attrs)
        src=attrs.get("src","")
        if name=="script" and attrs.get("type")=="module" and re.fullmatch(r"/assets/[A-Za-z0-9._-]+[.]js",src):
            self.scripts.append(src)
page=Page()
page.feed(sys.stdin.read())
entry,=page.scripts
print(entry)
' <<< "$page")
request --fail "http://gateway${entry}" >/dev/null
compose exec -T frontend sh -ec 'grep -F -l "https://usd-staging.invalid/__staging_api" /usr/share/nginx/html/assets/*.js >/dev/null'
request --fail http://gateway/robots.txt | grep -Fx 'Disallow: /'
request --fail -D - -o /dev/null http://gateway/stages | tr -d '\r' | grep -Fi 'X-Robots-Tag: noindex, nofollow, noarchive'
request --fail http://gateway/__staging_api/status | python3 -c \
  'import json,sys; assert json.load(sys.stdin)=={"environment":"synthetic-candidate","api":"fixture-only"}'
for path in usd-push-sw.js usd-offline-sw.js sitemap.xml stage; do
  test "$(request -o /dev/null -w '%{http_code}' "http://gateway/$path")" = 404
done
test "$(request -X POST -o /dev/null -w '%{http_code}' http://gateway/__staging_api/auth/login)" = 503
echo "USD synthetic candidate frontend smoke passed ($sha); application API is not part of this test."
