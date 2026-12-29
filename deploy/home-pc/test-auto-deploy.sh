#!/usr/bin/env bash
# All host paths are rewritten into a private temporary directory below and
# Docker is replaced with a mock. No production host fixture is installed.
set -Eeuo pipefail
# Calendar must not depend on a oneshot service's GC'd monotonic inactivity timestamp.
timer=deploy/home-pc/usd-auto-deploy.timer
grep -Fxq 'OnCalendar=*-*-* *:00/10:00' "$timer"
grep -Fxq 'Persistent=true' "$timer"
grep -Fxq 'RandomizedDelaySec=30s' "$timer"
if grep -Eq '^On(Boot|UnitInactive)Sec=' "$timer"; then
  echo 'Autodeploy timer can stall with no next elapse after re-enable' >&2
  exit 1
fi
if command -v systemd-analyze >/dev/null; then
  systemd-analyze calendar --iterations=4 '*-*-* *:00/10:00' >/dev/null
fi
[[ "$(id -u)" == 0 ]] ||
  { echo 'Run as root to exercise root-owned policy checks' >&2; exit 1; }
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/source/backend/prisma" "$WORK/state" "$WORK/bin"
REAL_GIT="$(command -v git)"
export REAL_GIT USD_TEST_WORK="$WORK"
"$REAL_GIT" -C "$WORK/source" init -q -b main
printf 'schema-v1\n' > "$WORK/source/backend/prisma/schema.prisma"
"$REAL_GIT" -C "$WORK/source" add .
"$REAL_GIT" -C "$WORK/source" -c user.name=QA -c user.email=qa@example.org commit -qm initial
OLD="$("$REAL_GIT" -C "$WORK/source" rev-parse HEAD)"
printf 'application-v2\n' > "$WORK/source/application.txt"
"$REAL_GIT" -C "$WORK/source" add .
"$REAL_GIT" -C "$WORK/source" -c user.name=QA -c user.email=qa@example.org commit -qm application
NEW="$("$REAL_GIT" -C "$WORK/source" rev-parse HEAD)"
export USD_TEST_MAIN_SHA="$NEW" USD_TEST_OLD_SHA="$OLD"
SCHEMA="$("$REAL_GIT" -C "$WORK/source" rev-parse HEAD:backend/prisma)"
printf '%s\n' "$NEW" > "$WORK/source/.git/FETCH_HEAD"
printf 'USD_IMAGE_TAG=%s\n' "$OLD" > "$WORK/deploy.env"
touch "$WORK/enabled"
chmod 600 "$WORK/enabled" "$WORK/deploy.env"
python3 - "$WORK" <<'PY'
import pathlib,sys
work=sys.argv[1]
s=pathlib.Path('deploy/home-pc/auto-deploy.sh').read_text()
for old,new in {
 '/run/lock/usd-home-deploy.lock':work+'/lock',
 '/opt/usd-release-source':work+'/source',
 '/var/lib/usd-deployer':work+'/state',
 '/etc/usd-deploy-enabled':work+'/enabled',
 '/etc/usd-deployer/local-second-disk-approved':work+'/local-policy',
 '/usr/local/libexec/usd-verify-second-disk-db-backup':work+'/db-verify',
 '/usr/local/libexec/usd-verify-second-disk-media-backup':work+'/media-verify',
 '/usr/local/libexec/usd-safe-schema-migration':work+'/safe-schema-migration',
 '/home/usd/usd-deploy/deploy/home-pc/.env':work+'/deploy.env',
 '/usr/local/sbin/usd-release-approved':work+'/release',
 '/usr/local/libexec/usd-verify-main-ci':work+'/verify-ci',
 '/usr/local/libexec/usd-verify-image-signature':work+'/verify-signature',
 '/usr/local/libexec/usd-deploy-status':work+'/status-helper',
 '/usr/local/libexec/usd-backup-attempt-budget':work+'/budget-helper',
 '/usr/local/libexec/usd-verify-prerelease':work+'/verify-public',
 '/srv/usd-s3/backups/rustfs':work+'/snapshots',
 '/srv/usd-s3':work+'/mount',
 '/var/lib/docker':work,
}.items():s=s.replace(old,new)
pathlib.Path(work+'/builder').write_text(s)
PY
# Run the actual protocol writer on an isolated filesystem, not a fake report.
cp deploy/home-pc/deploy-status.py "$WORK/status-helper"
sed -i "s@DIRECTORY = Path('/run/usd-deployer')@DIRECTORY = Path('$WORK/public-status')@;s@PRIVATE = Path('/var/lib/usd-deployer')@PRIVATE = Path('$WORK/state')@" "$WORK/status-helper"
chmod 700 "$WORK/state"
chmod 755 "$WORK/status-helper"
cp deploy/home-pc/backup-attempt-budget.py "$WORK/budget-helper"
sed -i "s@'/var/lib/usd-deployer'@'$WORK/state'@;s@'/run/lock/usd-home-deploy.lock'@'$WORK/lock'@" "$WORK/budget-helper"
chmod 750 "$WORK/budget-helper"
# Explicitly reset synthetic attempt-ledger files between independent old
# scenarios. Never reset within an actual budget/duplicate/crash assertion.
reset_budget_fixture() { rm -rf -- "$WORK/state/backup-copy-attempts"; }

cat > "$WORK/verify-public" <<'VERIFY'
#!/usr/bin/env bash
[[ "${USD_TEST_PUBLIC_FAIL:-0}" != 1 ]]
VERIFY
chmod 755 "$WORK/verify-public"
assert_reason() {
  python3 - "$WORK/public-status/status.json" "$1" <<'STATUS'
import json,sys
row=json.load(open(sys.argv[1]))
assert row['reason']==sys.argv[2],row
STATUS
}
cat > "$WORK/verify-signature" <<'SIGNATURE'
#!/usr/bin/env bash
[[ "${USD_TEST_FAIL_SIGNATURE:-0}" != 1 ]]
SIGNATURE
chmod 0755 "$WORK/verify-signature"
cat > "$WORK/bin/git" <<'SH'
#!/usr/bin/env bash
case "$*" in
 *'remote get-url origin') echo https://github.com/kolyagazha89/Usd-2.0.git ;;
 *'fetch --no-tags --depth=1 origin main')
   [[ "${USD_TEST_FAIL_FETCH_MAIN:-0}" != 1 ]] ;;
 *'fetch --no-tags --depth=1 origin '*)
   [[ "${USD_TEST_FAIL_FETCH_OLD:-0}" != 1 ]] ;;
 *'cat-file -e '*)
   [[ "${USD_TEST_FORCE_FETCH_OLD:-0}" != 1 ]] || exit 1
   exec "$REAL_GIT" "$@" ;;
 *'ls-remote --exit-code origin refs/heads/main')
   if [[ -f "$USD_TEST_WORK/main-moved-during-media" ]]; then
     printf '%s\trefs/heads/main\n' "$USD_TEST_OLD_SHA"
   else
     printf '%s\trefs/heads/main\n' "${USD_TEST_REMOTE_SHA:-$USD_TEST_MAIN_SHA}"
   fi ;;
 *) exec "$REAL_GIT" "$@" ;;
esac
SH
cat > "$WORK/bin/docker" <<'SH'
#!/usr/bin/env bash
echo "$*" >> "$USD_TEST_WORK/docker.log"
if [[ "${1:-}" == ps ]]; then
  if [[ "$*" == *service=api* ]]; then echo api-container
  elif [[ "$*" == *service=db* ]]; then echo db-container
  else echo frontend-container; fi
fi
if [[ "${1:-}" == inspect ]]; then
  if [[ "$*" == *.Config.Image* ]]; then
    if [[ "$*" == *api-container* ]]; then service=api; else service=frontend; fi
    printf 'ghcr.io/kolyagazha89/usd-2.0-%s:%s\n' "$service" "${USD_TEST_RUNNING_SHA:-$USD_TEST_MAIN_SHA}"
  elif [[ "$*" == *.State.Health.Status* ]]; then printf '%s\n' healthy
  elif [[ "$*" == *.Image* ]]; then [[ "${USD_TEST_FAIL_ID_INSPECT:-0}" != 1 ]] || exit 1; printf 'sha256:%064d\n' 1; fi
fi
if [[ "${1:-}" == exec && "${2:-}" == db-container && "$*" == *pg_database_size* ]]; then
  printf '%s\n' "${USD_TEST_DB_SIZE_BYTES:-67108864}"
fi
if [[ "${1:-}" == image && "${2:-}" == inspect ]]; then
  if [[ "$*" == *.Id* ]]; then [[ "${USD_TEST_FAIL_ID_INSPECT:-0}" != 1 ]] || exit 1; printf 'sha256:%064d\n' 1; fi
  if [[ "${USD_TEST_MISSING_IMAGE:-0}" == 1 && "$*" == *frontend* && ! -e "$USD_TEST_WORK/frontend-pulled" ]]; then exit 1; fi
  if [[ "$*" == *org.opencontainers.image.revision* ]]; then
    printf '%s\n' "${USD_TEST_IMAGE_REVISION:-$USD_TEST_MAIN_SHA}"
  fi
fi
if [[ "${1:-}" == pull ]]; then
  [[ "${USD_TEST_FAIL_PULL:-}" != api || "$*" != *usd-2.0-api:* ]] || exit 1
  [[ "${USD_TEST_FAIL_PULL:-}" != frontend || "$*" != *usd-2.0-frontend:* ]] || exit 1
  [[ "$*" != *frontend* ]] || touch "$USD_TEST_WORK/frontend-pulled"
fi
[[ "${1:-}" != build ]] || { echo 'Home host must use published images' >&2; exit 1; }
SH
cat > "$WORK/bin/df" <<'SH'
#!/usr/bin/env bash
if [[ "$*" == *--output=avail* && "$*" == *"$USD_TEST_WORK/state"* ]]; then
  if [[ "${USD_TEST_LOW_DUMP_SPACE:-0}" == 1 ]]; then printf 'Avail\n1024\n'; else printf 'Avail\n10000000000\n'; fi
elif [[ "$*" == *"$USD_TEST_WORK/mount"* && "${USD_TEST_LOW_BACKUP_SPACE:-0}" == 1 ]]; then
  printf 'Filesystem 1024-blocks Used Available Capacity Mounted\n/dev/mock 99999999 98765432 1234567 99%% /\n'
else
  printf 'Filesystem 1024-blocks Used Available Capacity Mounted\n/dev/mock 99999999 1 99999998 1%% /\n'
fi
SH
cat > "$WORK/bin/awk" <<'SH'
#!/usr/bin/env bash
if [[ "$*" == *MemAvailable* ]]; then echo "${USD_TEST_AVAILABLE_MB:-8192}"; else exec /usr/bin/awk "$@"; fi
SH
# The actual read-only capacity entrypoint runs against this isolated state
# and mocked live database; only its fixed paths are replaced.
sed "s@/run/lock/usd-home-deploy.lock@$WORK/lock@g;s@/var/lib/usd-deployer@$WORK/state@g" deploy/home-pc/release-approved.sh > "$WORK/capacity-actual"
chmod 700 "$WORK/capacity-actual"
cat > "$WORK/release" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
[[ "${1:-}" != --protocol-version ]] || { echo "${USD_TEST_RELEASE_PROTOCOL:-3}"; exit 0; }
if [[ "${1:-}" == --dump-capacity-protocol-version ]]; then
  [[ "${USD_TEST_OLD_CAPACITY_PROTOCOL:-0}" != 1 ]] || exit 2
  exec "$USD_TEST_WORK/capacity-actual" "$@"
fi
if [[ "${1:-}" == --check-dump-capacity ]]; then
  exec "$USD_TEST_WORK/capacity-actual" "$@"
fi
# The builder must not release its exclusive lock before invoking the helper.
[[ "${USD_DEPLOY_LOCK_HELD:-0}" == 1 && "${USD_LOCAL_SECOND_DISK_APPROVED:-0}" == 1 ]]
[[ "$(readlink /proc/self/fd/9)" == "$USD_TEST_WORK/lock" ]]
exec 10>"$USD_TEST_WORK/lock"
if flock -n 10; then echo 'Builder released its lock before handoff' >&2; exit 1; fi
[[ "$(cat "$USD_TEST_WORK/state/schema-approved-sha")" == "$1" ]]
[[ "$(cat "$USD_TEST_WORK/state/release-approved-sha")" == "$1" ]]
[[ "${USD_TEST_BUSY_RELEASE:-0}" != 1 ]] || exit 75
if [[ "${2:-}" == "--preflight-only" ]]; then
  touch "$USD_TEST_WORK/ready-to-migrate"
  echo "preflight:$1" >> "$USD_TEST_WORK/migration.log"
  exit 0
fi
echo "$1" >> "$USD_TEST_WORK/releases.log"
[[ "${USD_TEST_FAIL_PRE_SWITCH:-0}" != 1 ]] || exit 76
"$USD_TEST_WORK/status-helper" guard "$1"
[[ "${USD_TEST_FAIL_RELEASE:-0}" != 1 ]]
sed -i "s/^USD_IMAGE_TAG=.*/USD_IMAGE_TAG=$1/" "$USD_TEST_WORK/deploy.env"
printf '%s\n' "$1" > "$USD_TEST_WORK/state/deployed-sha"
SH
cat > "$WORK/safe-schema-migration" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
[[ "${USD_DEPLOY_LOCK_HELD:-0}" == 1 ]] || exit 1
[[ "${USD_TEST_FAIL_SAFE_MIGRATION:-0}" != 1 ]] || exit 1
echo "$1:$2:$3" >> "$USD_TEST_WORK/migration.log"
intent="$USD_TEST_WORK/state/schema-mutation-intent.json"
if [[ "$1" == "--prepare-intent" ]]; then
  [[ -f "$USD_TEST_WORK/ready-to-migrate" && ! -e "$intent" ]] || exit 1
  printf '%064d\n' 42 > "$intent"
  chmod 600 "$intent"
  [[ "${USD_TEST_INTERRUPT_PREPARE:-0}" != 1 ]] || { kill -TERM "$PPID"; exit 143; }
  printf '%064d\n' 42
elif [[ "$1" == "--apply" ]]; then
  [[ "${USD_SCHEMA_MUTATION_TOKEN:-}" == "$(cat "$intent")" ]] || exit 1
  if [[ "${USD_TEST_INTERRUPT_APPLY:-0}" == 1 ]]; then kill -TERM "$PPID"; exit 143; fi
  [[ -f "$USD_TEST_WORK/ready-to-migrate" ]] || exit 1
  git -C "$USD_TEST_WORK/source" rev-parse "$2:backend/prisma" > "$USD_TEST_WORK/state/schema-pin"
  if [[ "${USD_TEST_UNRESOLVED_SUCCESS:-0}" != 1 ]]; then rm -f "$intent"; fi
fi
SH
cat > "$WORK/media-verify" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
[[ "$#" == 1 && "$1" == media* ]] || exit 1
echo "$*" >> "$USD_TEST_WORK/media.log"
if [[ "${USD_TEST_KILL_AT_MEDIA:-0}" == 1 ]]; then
  kill -KILL "$PPID"
  exit 137
fi
if [[ "${USD_TEST_MOVE_MAIN_DURING_MEDIA:-0}" == 1 ]]; then
  touch "$USD_TEST_WORK/main-moved-during-media"
fi
[[ "${USD_TEST_FAIL_MEDIA:-0}" != 1 ]]
SH
cat > "$WORK/verify-ci" <<'SH'
#!/usr/bin/env bash
echo "$*" >> "$USD_TEST_WORK/ci.log"
exit "${USD_TEST_CI_STATUS:-0}"
SH
cat > "$WORK/bin/findmnt" <<'SH'
#!/usr/bin/env bash
printf '/dev/sdb1\n'
SH
chmod +x "$WORK/bin/"* "$WORK/release" "$WORK/verify-ci" "$WORK/media-verify" "$WORK/safe-schema-migration"
export PATH="$WORK/bin:$PATH"
# A missing operator switch must not build or release anything.
mv "$WORK/enabled" "$WORK/disabled"
bash "$WORK/builder" > "$WORK/disabled.log"
[[ ! -f "$WORK/docker.log" && ! -f "$WORK/releases.log" ]]
mv "$WORK/disabled" "$WORK/enabled"
# A writable operator switch must not authorize privileged local builds.
chmod 666 "$WORK/enabled"
bash "$WORK/builder" > "$WORK/insecure-switch.log"
grep -q 'USD deploy disabled' "$WORK/insecure-switch.log"
[[ ! -f "$WORK/docker.log" ]]
chmod 600 "$WORK/enabled"
assert_reason DEPLOY_DISABLED
# Even a root-owned checkout is unsafe if other local users can write to it.
chmod 777 "$WORK/source"
if bash "$WORK/builder" > "$WORK/insecure-source.log" 2>&1; then exit 1; fi
grep -q 'Deploy directory must not be group/world writable' "$WORK/insecure-source.log"
[[ ! -f "$WORK/docker.log" ]]
chmod 755 "$WORK/source"
# Pulling published images does not need the old 3 GiB compilation budget,
# but must retain room for the bounded disposable PostgreSQL/Prisma containers.
export USD_TEST_AVAILABLE_MB=1024
if bash "$WORK/builder" > "$WORK/low-memory.log" 2>&1; then exit 1; fi
grep -q 'Insufficient memory' "$WORK/low-memory.log"
[[ ! -f "$WORK/docker.log" ]]
export USD_TEST_AVAILABLE_MB=2048
# Default remains build-only, then an approved unchanged schema releases cached images.
bash "$WORK/builder" > "$WORK/build-only.log"
[[ ! -f "$WORK/releases.log" ]]
[[ "$(cat "$WORK/state/built-sha")" == "$NEW" ]]
[[ "$(grep -c '^pull ' "$WORK/docker.log")" == 2 ]]
! grep -q '^build ' "$WORK/docker.log"
# An available tag with an invalid/missing signature must remain build-only.
USD_TEST_FAIL_SIGNATURE=1 bash "$WORK/builder" > "$WORK/signature-refused.log" 2>&1
grep -q 'Published signatures not verified' "$WORK/signature-refused.log"
[[ ! -f "$WORK/releases.log" ]]
# Cached images are checked too; a marker is not evidence of their provenance.
export USD_TEST_IMAGE_REVISION="$OLD"
if bash "$WORK/builder" > "$WORK/wrong-cached-revision.log" 2>&1; then exit 1; fi
grep -q 'Image revision does not match' "$WORK/wrong-cached-revision.log"
[[ ! -f "$WORK/releases.log" ]]
unset USD_TEST_IMAGE_REVISION
printf '%s\n' "$SCHEMA" > "$WORK/state/schema-pin"
chmod 600 "$WORK/state/schema-pin"
# A pending or failed main push CI must not release even a locally built SHA.
export USD_TEST_CI_STATUS=75
bash "$WORK/builder" > "$WORK/pending-ci.log" 2>&1
grep -q 'Main CI not verified yet' "$WORK/pending-ci.log"
assert_reason CI_PENDING
[[ ! -f "$WORK/releases.log" ]]
export USD_TEST_CI_STATUS=1
if bash "$WORK/builder" > "$WORK/failed-ci.log" 2>&1; then exit 1; fi
grep -q 'Main CI gate refused' "$WORK/failed-ci.log"
[[ ! -f "$WORK/releases.log" ]]
unset USD_TEST_CI_STATUS
grep -q "^$NEW 0$" "$WORK/ci.log"
# A temporarily unreachable GitHub main ref is retryable and must not release
# cached images or mark an otherwise healthy candidate as quarantined.
export USD_TEST_FAIL_FETCH_MAIN=1
bash "$WORK/builder" > "$WORK/github-main-offline.log" 2>&1
grep -q 'GitHub main fetch unavailable; deferring release' "$WORK/github-main-offline.log"
[[ ! -f "$WORK/releases.log" && ! -f "$WORK/state/failed-release-sha" ]]
unset USD_TEST_FAIL_FETCH_MAIN
# If the old SHA is missing locally AND the network is down, fail closed.
export USD_TEST_FORCE_FETCH_OLD=1 USD_TEST_FAIL_FETCH_OLD=1
bash "$WORK/builder" > "$WORK/old-release-offline.log" 2>&1
grep -q 'GitHub previous-release fetch unavailable; deferring release' "$WORK/old-release-offline.log"
[[ ! -f "$WORK/releases.log" && ! -f "$WORK/state/failed-release-sha" ]]
unset USD_TEST_FORCE_FETCH_OLD USD_TEST_FAIL_FETCH_OLD
# A prior release which disappeared from remote after force-push can still be
# verified against its exact already-present, root-owned local Git object.
export USD_TEST_FAIL_FETCH_OLD=1
bash "$WORK/builder" > "$WORK/previous-release-local.log" 2>&1
grep -q 'Second-disk risk acceptance missing; build-only mode' "$WORK/previous-release-local.log"
[[ ! -f "$WORK/releases.log" && ! -f "$WORK/state/failed-release-sha" ]]
unset USD_TEST_FAIL_FETCH_OLD
# A main push arriving during the build must not release the stale SHA.
export USD_TEST_REMOTE_SHA="$OLD"
bash "$WORK/builder" > "$WORK/stale-main.log" 2>&1
grep -q 'deferring stale release' "$WORK/stale-main.log"
[[ ! -f "$WORK/releases.log" ]]
unset USD_TEST_REMOTE_SHA
# Malformed remote responses also defer without quarantining the commit.
export USD_TEST_REMOTE_SHA=not-a-git-sha
bash "$WORK/builder" > "$WORK/invalid-main.log" 2>&1
grep -q 'Invalid main branch tip response' "$WORK/invalid-main.log"
[[ ! -f "$WORK/releases.log" ]]
unset USD_TEST_REMOTE_SHA
# Second-disk acceptance and a fresh media snapshot are mandatory.
bash "$WORK/builder" > "$WORK/no-local-policy.log"
grep -q 'Second-disk risk acceptance missing' "$WORK/no-local-policy.log"
assert_reason BACKUP_POLICY_MISSING
[[ ! -f "$WORK/releases.log" ]]
printf 'SAME_PC_SECOND_DISK_ACCEPTED\n' > "$WORK/local-policy"
chmod 666 "$WORK/local-policy"
if bash "$WORK/builder" > "$WORK/insecure-local-policy.log" 2>&1; then exit 1; fi
grep -q 'Local backup approval must be private' "$WORK/insecure-local-policy.log"
chmod 600 "$WORK/local-policy"
touch "$WORK/db-verify"
chmod 700 "$WORK/db-verify"
if USD_TEST_LOW_BACKUP_SPACE=1 bash "$WORK/builder" > "$WORK/low-backup-space.log" 2>&1; then exit 1; fi
assert_reason BACKUP_STORAGE_UNAVAILABLE
[[ ! -e "$WORK/state/backup-copy-attempts" && ! -e "$WORK/media.log" ]]
# A full HDD is distinct from a full SSD dump target. Exercise the real
# helper before consuming any attempt/copy/approval or creating an archive.
if USD_TEST_LOW_DUMP_SPACE=1 bash "$WORK/builder" > "$WORK/low-dump-space.log" 2>&1; then
  echo 'Expected automatic release to refuse low SSD dump capacity' >&2; exit 1
fi
assert_reason BACKUP_STORAGE_UNAVAILABLE
grep -q 'PostgreSQL backup capacity insufficient' "$WORK/low-dump-space.log"
[[ ! -e "$WORK/state/backup-copy-attempts" && ! -e "$WORK/media.log" && ! -e "$WORK/releases.log" ]]
[[ ! -e "$WORK/state/schema-approved-sha" && ! -e "$WORK/state/release-approved-sha" && ! -e "$WORK/state/backups" ]]
! grep -q pg_dump "$WORK/docker.log"
if USD_TEST_OLD_CAPACITY_PROTOCOL=1 bash "$WORK/builder" > "$WORK/old-capacity-helper.log" 2>&1; then exit 1; fi
assert_reason HELPER_UPGRADE_REQUIRED
[[ ! -e "$WORK/state/backup-copy-attempts" && ! -e "$WORK/media.log" && ! -e "$WORK/releases.log" ]]
export USD_TEST_FAIL_MEDIA=1
bash "$WORK/builder" > "$WORK/media-failure.log" 2>&1
grep -q 'Second-disk media snapshot failed' "$WORK/media-failure.log"
assert_reason BACKUP_ATTEMPT_CONSUMED
python3 -c 'import json,sys;r=json.load(open(sys.argv[1]));assert r["phase"]=="blocked" and r["retryable"] is False,r' "$WORK/public-status/status.json"
[[ ! -f "$WORK/releases.log" && ! -f "$WORK/state/failed-release-sha" ]]
unset USD_TEST_FAIL_MEDIA
media_before="$(wc -l < "$WORK/media.log")"
if bash "$WORK/builder" > "$WORK/no-duplicate-media.log" 2>&1; then exit 1; fi
assert_reason BACKUP_ATTEMPT_CONSUMED
[[ "$(wc -l < "$WORK/media.log")" == "$media_before" ]]
[[ -f "$WORK/state/backup-copy-attempts/$NEW.1.json" ]]
export USD_TEST_MOVE_MAIN_DURING_MEDIA=1
USD_TEST_RUNNING_SHA="$OLD" bash "$WORK/builder" --reviewed-backup-retry "$NEW" --owner-confirmed > "$WORK/main-moved-during-media.log" 2>&1
grep -q 'Main moved or became unverifiable' "$WORK/main-moved-during-media.log"
[[ ! -f "$WORK/releases.log" ]]
rm -f "$WORK/main-moved-during-media"
unset USD_TEST_MOVE_MAIN_DURING_MEDIA
[[ -f "$WORK/state/backup-copy-attempts/$NEW.2.json" ]]
media_before="$(wc -l < "$WORK/media.log")"
if USD_TEST_RUNNING_SHA="$OLD" bash "$WORK/builder" --reviewed-backup-retry "$NEW" --owner-confirmed > "$WORK/no-third.log" 2>&1; then exit 1; fi
assert_reason BACKUP_ATTEMPT_CONSUMED
[[ "$(wc -l < "$WORK/media.log")" == "$media_before" ]]
reset_budget_fixture
if USD_TEST_KILL_AT_MEDIA=1 bash "$WORK/builder" > "$WORK/killed-at-media.log" 2>&1; then exit 1; fi
[[ -f "$WORK/state/backup-copy-attempts/$NEW.1.json" ]]
media_before="$(wc -l < "$WORK/media.log")"
if bash "$WORK/builder" > "$WORK/killed-retry.log" 2>&1; then exit 1; fi
assert_reason BACKUP_ATTEMPT_CONSUMED
[[ "$(wc -l < "$WORK/media.log")" == "$media_before" ]]
reset_budget_fixture
# Neither a failed first pull nor a successful API/failed frontend pull may
# mark the candidate ready or invoke the release helper.
for image in api frontend; do
  printf '%040d\n' 0 > "$WORK/state/built-sha"
  export USD_TEST_FAIL_PULL="$image"
  if bash "$WORK/builder" > "$WORK/pull-failure-$image.log" 2>&1; then exit 1; fi
  [[ ! -f "$WORK/releases.log" ]]
  [[ "$(cat "$WORK/state/built-sha")" != "$NEW" ]]
done
unset USD_TEST_FAIL_PULL
# A mistagged image must fail closed, including an already cached candidate.
export USD_TEST_IMAGE_REVISION="$OLD"
if bash "$WORK/builder" > "$WORK/wrong-image-revision.log" 2>&1; then exit 1; fi
grep -q 'Image revision does not match' "$WORK/wrong-image-revision.log"
[[ "$(cat "$WORK/state/built-sha")" != "$NEW" ]]
unset USD_TEST_IMAGE_REVISION
printf '%s\n' "$NEW" > "$WORK/state/built-sha"
pull_lines="$(grep -c '^pull ' "$WORK/docker.log")"
bash "$WORK/builder" > "$WORK/release.log"
[[ "$(cat "$WORK/releases.log")" == "$NEW" ]]
[[ "$(grep -c '^pull ' "$WORK/docker.log")" == "$pull_lines" ]]
# A pruned frontend image invalidates the cache and reacquires both images.
export USD_TEST_MISSING_IMAGE=1
rm -f "$WORK/frontend-pulled"
bash "$WORK/builder" > "$WORK/pruned-image.log"
[[ "$(grep -c '^pull ' "$WORK/docker.log")" == "$((pull_lines + 2))" ]]
unset USD_TEST_MISSING_IMAGE
assert_reason ALREADY_CURRENT
# A same-tag image is not a trusted deployed release when the schema pin or
# durable release marker disagrees, even if public/container probes pass.
printf '%040d\n' 1 > "$WORK/state/schema-pin"
if bash "$WORK/builder" > "$WORK/current-wrong-schema.log" 2>&1; then exit 1; fi
assert_reason CURRENT_RELEASE_INCONSISTENT
printf '%s\n' "$SCHEMA" > "$WORK/state/schema-pin"
rm "$WORK/state/deployed-sha"
if bash "$WORK/builder" > "$WORK/current-missing-marker.log" 2>&1; then exit 1; fi
assert_reason CURRENT_RELEASE_INCONSISTENT
printf '%s\n' "$OLD" > "$WORK/state/deployed-sha"
if bash "$WORK/builder" > "$WORK/current-wrong-marker.log" 2>&1; then exit 1; fi
assert_reason CURRENT_RELEASE_INCONSISTENT
printf '%s\n' "$NEW" > "$WORK/state/deployed-sha"
chmod 666 "$WORK/state/deployed-sha"
if bash "$WORK/builder" > "$WORK/current-untrusted-marker.log" 2>&1; then exit 1; fi
assert_reason CURRENT_RELEASE_INCONSISTENT
chmod 644 "$WORK/state/deployed-sha"
printf '%s\n' "$NEW" > "$WORK/state/failed-release-sha"
if bash "$WORK/builder" > "$WORK/current-quarantined.log" 2>&1; then exit 1; fi
assert_reason QUARANTINED
rm "$WORK/state/failed-release-sha"
USD_TEST_FAIL_ID_INSPECT=1 bash "$WORK/builder" > "$WORK/failed-id-inspection.log" 2>&1 && exit 1
assert_reason CURRENT_RELEASE_INCONSISTENT
USD_TEST_RUNNING_SHA="$OLD" bash "$WORK/builder" > "$WORK/interrupted-release.log" 2>&1 && exit 1
assert_reason CURRENT_RELEASE_INCONSISTENT
USD_TEST_PUBLIC_FAIL=1 bash "$WORK/builder" > "$WORK/public-inconsistent.log" 2>&1 && exit 1
assert_reason CURRENT_RELEASE_INCONSISTENT
# Lock contention is transient and must never quarantine a good build.
printf 'USD_IMAGE_TAG=%s\n' "$OLD" > "$WORK/deploy.env"
reset_budget_fixture
export USD_TEST_BUSY_RELEASE=1
lines="$(wc -l < "$WORK/releases.log")"
bash "$WORK/builder" > "$WORK/lock-contention.log" 2>&1
grep -q "automatic repeat is blocked" "$WORK/lock-contention.log"
assert_reason BACKUP_ATTEMPT_CONSUMED
[[ ! -f "$WORK/state/failed-release-sha" ]]
[[ "$(wc -l < "$WORK/releases.log")" == "$lines" ]]
unset USD_TEST_BUSY_RELEASE
# The release helper returns 76 when no image/config switch occurred. A
# failed backup or isolated restore may be explicitly reviewed for retry;
# the automatic timer must not advertise retryability after consumption.
reset_budget_fixture
export USD_TEST_FAIL_PRE_SWITCH=1
lines="$(wc -l < "$WORK/releases.log")"
bash "$WORK/builder" > "$WORK/preswitch-retry.log" 2>&1
grep -q 'USD_DEPLOY_RETRYABLE' "$WORK/preswitch-retry.log"
assert_reason BACKUP_ATTEMPT_CONSUMED
[[ ! -f "$WORK/state/failed-release-sha" ]]
[[ "$(wc -l < "$WORK/releases.log")" -eq "$((lines+1))" ]]
unset USD_TEST_FAIL_PRE_SWITCH
# Failed releases AFTER a switch remain quarantined to prevent oscillation.
printf 'USD_IMAGE_TAG=%s\n' "$OLD" > "$WORK/deploy.env"
reset_budget_fixture
export USD_TEST_FAIL_RELEASE=1
if bash "$WORK/builder" > "$WORK/failed.log" 2>&1; then exit 1; fi
[[ "$(cat "$WORK/state/failed-release-sha")" == "$NEW" ]]
lines="$(wc -l < "$WORK/releases.log")"
if bash "$WORK/builder" > "$WORK/quarantine.log" 2>&1; then exit 1; fi
[[ "$(wc -l < "$WORK/releases.log")" == "$lines" ]]
unset USD_TEST_FAIL_RELEASE
# A changed Prisma tree must never invoke the release helper.
printf '%040d\n' 1 > "$WORK/state/schema-pin"
if bash "$WORK/builder" > "$WORK/schema.log" 2>&1; then exit 1; fi
grep -q 'Schema transition not based on approved' "$WORK/schema.log"
[[ "$(wc -l < "$WORK/releases.log")" == "$lines" ]]
printf '%s\n' "$SCHEMA" > "$WORK/state/schema-pin"
# An overly permissive production environment must never reach the release helper.
chmod 644 "$WORK/deploy.env"
if bash "$WORK/builder" > "$WORK/env-permissions.log" 2>&1; then exit 1; fi
grep -q "must not be readable by group or other users" "$WORK/env-permissions.log"
[[ "$(wc -l < "$WORK/releases.log")" == "$lines" ]]
chmod 600 "$WORK/deploy.env"
chmod 666 "$WORK/state/schema-pin"
if bash "$WORK/builder" > "$WORK/state/schema-pin.log" 2>&1; then exit 1; fi
grep -q 'group/world writable' "$WORK/state/schema-pin.log"
# A frontend change must require BOTH main CI workflows, not backend only.
chmod 600 "$WORK/state/schema-pin"
mkdir -p "$WORK/source/frontend"
printf 'frontend-v3\n' > "$WORK/source/frontend/app.txt"
"$REAL_GIT" -C "$WORK/source" add frontend/app.txt
"$REAL_GIT" -C "$WORK/source" -c user.name=QA -c user.email=qa@example.org commit -qm frontend
NEWER="$("$REAL_GIT" -C "$WORK/source" rev-parse HEAD)"
printf '%s\n' "$NEWER" > "$WORK/source/.git/FETCH_HEAD"
export USD_TEST_MAIN_SHA="$NEWER"
bash "$WORK/builder" > "$WORK/frontend-change.log"
grep -q "^$NEWER 1$" "$WORK/ci.log"
grep -q "^$NEWER$" "$WORK/releases.log"
# An executor missing global schema-intent refusal is incompatible with the
# upgraded controller, including an interrupted partial helper installation.
printf 'USD_IMAGE_TAG=%s\n' "$NEW" > "$WORK/deploy.env"
lines="$(wc -l < "$WORK/releases.log")"
USD_TEST_RELEASE_PROTOCOL=2 bash "$WORK/builder" > "$WORK/old-executor-protocol.log" 2>&1 && exit 1
assert_reason HELPER_UPGRADE_REQUIRED
[[ "$(wc -l < "$WORK/releases.log")" == "$lines" ]]
# Schema change is automatically approved ONLY after CI and full preflight;
# the root-owned migrator is expected to enforce additive SQL and live history.
printf 'USD_IMAGE_TAG=%s\n' "$NEWER" > "$WORK/deploy.env"
printf '%s\n' "$SCHEMA" > "$WORK/state/schema-pin"
mkdir -p "$WORK/source/backend/prisma/migrations/20261101120000_nullable"
printf 'CREATE TABLE "AutoSafe" ("id" TEXT NOT NULL, CONSTRAINT "AutoSafe_pkey" PRIMARY KEY ("id"));\n' > "$WORK/source/backend/prisma/migrations/20261101120000_nullable/migration.sql"
printf 'schema-v2\n' > "$WORK/source/backend/prisma/schema.prisma"
"$REAL_GIT" -C "$WORK/source" add backend/prisma
"$REAL_GIT" -C "$WORK/source" -c user.name=QA -c user.email=qa@example.org commit -qm additive
MIGRATED="$("$REAL_GIT" -C "$WORK/source" rev-parse HEAD)"
printf '%s\n' "$MIGRATED" > "$WORK/source/.git/FETCH_HEAD"
export USD_TEST_MAIN_SHA="$MIGRATED"
rm -f "$WORK/ready-to-migrate"
bash "$WORK/builder" > "$WORK/automatic-migration.log"
grep -q "^preflight:$MIGRATED$" "$WORK/migration.log"
grep -q "^--check:$MIGRATED:$NEWER$" "$WORK/migration.log"
grep -q "^--prepare-intent:$MIGRATED:$NEWER$" "$WORK/migration.log"
grep -q "^--apply:$MIGRATED:$NEWER$" "$WORK/migration.log"
[[ ! -e "$WORK/state/schema-mutation-intent.json" ]]
[[ "$(tail -n 1 "$WORK/releases.log")" == "$MIGRATED" ]]
[[ "$(cat "$WORK/state/schema-pin")" == "$("$REAL_GIT" -C "$WORK/source" rev-parse HEAD:backend/prisma)" ]]
# A failed safe-schema policy must refuse to back up/migrate or publish.
printf 'USD_IMAGE_TAG=%s\n' "$NEWER" > "$WORK/deploy.env"
printf '%s\n' "$SCHEMA" > "$WORK/state/schema-pin"
media_before="$(wc -l < "$WORK/media.log")"
reset_budget_fixture
export USD_TEST_FAIL_SAFE_MIGRATION=1
before="$(wc -l < "$WORK/releases.log")"
if bash "$WORK/builder" > "$WORK/rejected-migration.log" 2>&1; then exit 1; fi
grep -q 'Migration is not automatically safe' "$WORK/rejected-migration.log"
assert_reason MIGRATION_CHECK_FAILED
if bash "$WORK/builder" > "$WORK/repeated-block.log" 2>&1; then exit 1; fi
assert_reason MIGRATION_CHECK_FAILED
[[ ! -e "$WORK/state/backup-copy-attempts" ]]
[[ "$(wc -l < "$WORK/media.log")" == "$media_before" ]]
unset USD_TEST_FAIL_SAFE_MIGRATION
reset_budget_fixture
mkdir -p "$WORK/snapshots/media${MIGRATED}"{1,2,3}
bash "$WORK/builder" > "$WORK/capped.log" 2>&1
assert_reason BACKUP_NOT_READY
grep -q 'snapshot budget reached' "$WORK/capped.log"
[[ "$(wc -l < "$WORK/media.log")" == "$media_before" ]]
touch -d '25 hours ago' "$WORK/snapshots/media${MIGRATED}1"
[[ ! -f "$WORK/state/failed-release-sha" || "$(cat "$WORK/state/failed-release-sha")" != "$MIGRATED" ]]
# A subsequent timer may retry a read-only check; it has not applied SQL.
unset USD_TEST_FAIL_SAFE_MIGRATION
bash "$WORK/builder" > "$WORK/rechecked-migration.log"
assert_reason RELEASED
[[ "$(wc -l < "$WORK/releases.log")" -eq "$((before+1))" ]]
unset USD_TEST_FAIL_SAFE_MIGRATION
# Killing the parent at either prepare or apply must leave durable mutation
# intent, independent of the per-candidate failed-release-sha.
for boundary in PREPARE APPLY; do
  reset_budget_fixture
  printf 'USD_IMAGE_TAG=%s\n' "$NEWER" > "$WORK/deploy.env"
  printf '%s\n' "$SCHEMA" > "$WORK/state/schema-pin"
  rm -f "$WORK/state/failed-release-sha"
  env "USD_TEST_INTERRUPT_$boundary=1" bash "$WORK/builder" > "$WORK/interrupted-$boundary.log" 2>&1 && exit 1
  [[ "$(cat "$WORK/state/failed-release-sha")" == "$MIGRATED" ]]
  [[ -f "$WORK/state/schema-mutation-intent.json" ]]
  docker_before="$(wc -l < "$WORK/docker.log")"
  bash "$WORK/builder" > "$WORK/interrupted-retry-$boundary.log" 2>&1 && exit 1
  assert_reason SCHEMA_MUTATION_UNRESOLVED
  [[ "$(wc -l < "$WORK/docker.log")" == "$docker_before" ]]
  # The marker is globally authoritative even when the ordinary failed SHA is
  # missing or points somewhere else, main advances, and .env already equals
  # the advanced revision. No ALREADY_CURRENT shortcut or Docker access.
  printf '%s\n' "$NEWER" > "$WORK/state/failed-release-sha"
  printf 'USD_IMAGE_TAG=%s\n' "$NEWER" > "$WORK/deploy.env"
  printf '%s\n' "$NEWER" > "$WORK/source/.git/FETCH_HEAD"
  USD_TEST_MAIN_SHA="$NEWER" bash "$WORK/builder" > "$WORK/interrupted-main-advanced-$boundary.log" 2>&1 && exit 1
  assert_reason SCHEMA_MUTATION_UNRESOLVED
  [[ "$(wc -l < "$WORK/docker.log")" == "$docker_before" ]]
  [[ "$(cat "$WORK/state/failed-release-sha")" == "$NEWER" ]]
  # Isolated fixture only: clean up to exercise the other crash boundary.
  rm -f "$WORK/state/schema-mutation-intent.json"
  printf '%s\n' "$MIGRATED" > "$WORK/source/.git/FETCH_HEAD"
done
# A successful exit code without durable completion is not authority to
# remove the failed-release guard or start the application switch.
printf 'USD_IMAGE_TAG=%s\n' "$NEWER" > "$WORK/deploy.env"
printf '%s\n' "$SCHEMA" > "$WORK/state/schema-pin"
rm -f "$WORK/state/failed-release-sha"
lines="$(wc -l < "$WORK/releases.log")"
reset_budget_fixture
USD_TEST_UNRESOLVED_SUCCESS=1 bash "$WORK/builder" > "$WORK/unresolved-success.log" 2>&1 && exit 1
assert_reason SCHEMA_MUTATION_UNRESOLVED
[[ "$(wc -l < "$WORK/releases.log")" == "$lines" ]]
[[ "$(cat "$WORK/state/failed-release-sha")" == "$MIGRATED" ]]
[[ -f "$WORK/state/schema-mutation-intent.json" ]]
rm -f "$WORK/state/schema-mutation-intent.json"
ln -s "$WORK/missing-target" "$WORK/state/schema-mutation-intent.json"
bash "$WORK/builder" > "$WORK/dangling-intent.log" 2>&1 && exit 1
assert_reason SCHEMA_MUTATION_UNRESOLVED
[[ -L "$WORK/state/schema-mutation-intent.json" ]]
echo 'Published image pulls, schema transition backup/restore/migrate, refusal, durable intent and quarantine tests passed'
