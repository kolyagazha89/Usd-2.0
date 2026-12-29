#!/usr/bin/env bash
# Acquire published USD main images and optionally release a pinned schema.
set -Eeuo pipefail
umask 077
backup_attempt_mode=automatic
reviewed_sha=''
if (( $# )); then
  [[ "$(id -u)" == 0 && $# == 3 && "$1" == --reviewed-backup-retry && "$2" =~ ^[0-9a-f]{40}$ && "$3" == --owner-confirmed ]] ||
    { echo 'Usage: usd-auto-deploy [--reviewed-backup-retry SHA --owner-confirmed]' >&2; exit 2; }
  backup_attempt_mode=reviewed
  reviewed_sha="$2"
fi
exec 9>/run/lock/usd-home-deploy.lock
flock -n 9 || exit 0

# A successful systemd invocation is not necessarily a completed deployment.
# Publish only closed, root-owned metadata; private approvals stay private.
STATUS=/usr/local/libexec/usd-deploy-status
[[ -f "$STATUS" && -x "$STATUS" && ! -L "$STATUS" && "$(stat -c %u "$STATUS")" == 0 ]] &&
  (( (8#$(stat -c %a "$STATUS") & 022) == 0 )) ||
  { echo "Reviewed deployment status helper missing; run the installer" >&2; exit 78; }
ATTEMPT="$("$STATUS" start)"
status_done=0
publish() {
  local args=(update "$ATTEMPT" "$1")
  [[ -z "${SHA:-}" ]] || args+=("$SHA")
  "$STATUS" "${args[@]}"
}
finish() { publish "$1"; status_done=1; }
on_exit() {
  local code=$?
  trap - EXIT
  if [[ "$status_done" == 0 ]]; then publish UNEXPECTED_FAILURE || true; fi
  exit "$code"
}
trap on_exit EXIT

SOURCE_DIR=/opt/usd-release-source
STATE_DIR=/var/lib/usd-deployer
REPO=https://github.com/kolyagazha89/Usd-2.0.git
mkdir -p "$STATE_DIR"

# Unlike the per-SHA application failure marker, a schema mutation may have
# committed only a prefix, changed the DB before pin promotion, or failed
# during post-apply checks. This blocks *every* subsequent invocation before
# even fetching main or considering ALREADY_CURRENT/another candidate. Any
# inode (including a dangling symlink or malformed file) requires review.
if [[ -e "$STATE_DIR/schema-mutation-intent.json" || -L "$STATE_DIR/schema-mutation-intent.json" ]]; then
  echo "Unresolved durable schema mutation intent; supervised recovery required" >&2
  finish SCHEMA_MUTATION_UNRESOLVED
  exit 1
fi

# A deliberate root-owned switch is required before any build.
if [[ ! -f /etc/usd-deploy-enabled || -L /etc/usd-deploy-enabled || "$(stat -c %u /etc/usd-deploy-enabled 2>/dev/null)" != 0 ]] ||
   (( (8#$(stat -c %a /etc/usd-deploy-enabled 2>/dev/null || echo 777) & 022) != 0 )); then
  echo "USD deploy disabled; no changes made"
  finish DEPLOY_DISABLED
  exit 0
fi

available_mb="$(awk '/MemAvailable:/ {print int($2/1024)}' /proc/meminfo)"
free_kb="$(df -Pk /var/lib/docker | awk 'NR==2 {print $4}')"
if [[ ! "$free_kb" =~ ^[0-9]+$ || ! "$available_mb" =~ ^[0-9]+$ ]] ||
   (( available_mb < 1536 || free_kb < 8388608 )); then
  echo "Insufficient memory or Docker storage for image preparation and restore rehearsal" >&2
  finish INSUFFICIENT_RESOURCES
  exit 1
fi

if [[ -L "$SOURCE_DIR" ]]; then
  echo "Refusing symlinked build source" >&2
  exit 1
fi
if [[ ! -d "$SOURCE_DIR/.git" ]]; then
  if ! git clone --no-checkout --filter=blob:none "$REPO" "$SOURCE_DIR"; then
    echo "GitHub source clone unavailable; deferring release until next poll" >&2
    finish SOURCE_UNAVAILABLE
    exit 0
  fi
fi
# A root-owned but group-writable checkout is still unsafe: another local
# account could inject files into the Docker build context or rewrite Git refs.
for protected_dir in "$SOURCE_DIR" "$SOURCE_DIR/.git" "$STATE_DIR"; do
  [[ -d "$protected_dir" && ! -L "$protected_dir" && "$(stat -c %u "$protected_dir")" == 0 ]] ||
    { echo "Unsafe ownership or symlink in deploy directory: $protected_dir" >&2; exit 1; }
  (( (8#$(stat -c %a "$protected_dir") & 022) == 0 )) ||
    { echo "Deploy directory must not be group/world writable: $protected_dir" >&2; exit 1; }
done
[[ "$(git -C "$SOURCE_DIR" remote get-url origin)" == "$REPO" ]] || { echo "Unexpected Git remote" >&2; exit 1; }
if ! git -C "$SOURCE_DIR" fetch --no-tags --depth=1 origin main; then
  echo "GitHub main fetch unavailable; deferring release until next poll" >&2
  finish SOURCE_UNAVAILABLE
  exit 0
fi
SHA="$(git -C "$SOURCE_DIR" rev-parse FETCH_HEAD)"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || exit 1
if [[ "$backup_attempt_mode" == reviewed && "$SHA" != "$reviewed_sha" ]]; then
  echo 'Owner-approved retry differs from current main; refusing' >&2
  finish MAIN_ADVANCED; exit 1
fi
# A cached SHA is valid only while BOTH published images still exist.
# Docker pruning can remove either tag without changing the Git commit.
publish ACQUIRING_IMAGES
images_cached=0
if [[ -f "$STATE_DIR/built-sha" && "$(cat "$STATE_DIR/built-sha")" == "$SHA" ]] &&
   docker image inspect "ghcr.io/kolyagazha89/usd-2.0-api:$SHA" >/dev/null 2>&1 &&
   docker image inspect "ghcr.io/kolyagazha89/usd-2.0-frontend:$SHA" >/dev/null 2>&1; then
  images_cached=1
fi
if [[ "$images_cached" == 1 ]]; then
  echo "Images already available for $SHA"
else
# Keep the dedicated root-owned source checkout at the candidate commit and
# discard artifacts left by older installations which built on this VM.
git -C "$SOURCE_DIR" checkout --force --detach "$SHA"
git -C "$SOURCE_DIR" clean -ffdx

# GitHub-hosted workers install dependencies and build both images. The home
# VM only downloads them: its npm/BuildKit network is not a release dependency.
# Never fall back silently to a local build or another commit's image.
# The timer can run before GitHub Actions has published both SHA-tagged
# images. Missing remote tags are a normal pending state, not a host failure.
# Inspect the remote manifests first: do not pull one image until both exist.
for image in api frontend; do
  image_ref="ghcr.io/kolyagazha89/usd-2.0-$image:$SHA"
  if ! docker manifest inspect "$image_ref" >/dev/null 2>&1; then
    echo "Published image not available yet: $image_ref; deferring until next deploy request/timer"
    finish IMAGES_PENDING
    exit 0
  fi
done
docker pull "ghcr.io/kolyagazha89/usd-2.0-api:$SHA"
docker pull "ghcr.io/kolyagazha89/usd-2.0-frontend:$SHA"
fi
# A SHA-shaped tag alone cannot detect accidental publication of the wrong
# source. Validate both OCI revision labels, even when using the local cache.
for image in api frontend; do
  revision="$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' \
    "ghcr.io/kolyagazha89/usd-2.0-$image:$SHA")"
  [[ "$revision" == "$SHA" ]] || { echo "Image revision does not match $SHA: $image" >&2; exit 1; }
done
IMAGE_VERIFIER=/usr/local/libexec/usd-verify-image-signature
[[ -f "$IMAGE_VERIFIER" && -x "$IMAGE_VERIFIER" && ! -L "$IMAGE_VERIFIER" &&
   "$(stat -c %u "$IMAGE_VERIFIER")" == 0 ]] &&
  (( (8#$(stat -c %a "$IMAGE_VERIFIER") & 022) == 0 )) ||
  { echo 'Missing or untrusted image signature verifier' >&2; exit 1; }
for service in api frontend; do
  if ! "$IMAGE_VERIFIER" "$service" "$SHA" >/dev/null; then
    echo 'Published signatures not verified; leaving deployment untouched until next poll' >&2
    finish SIGNATURES_PENDING
    exit 0
  fi
done
# Preserve the existing release helper's state-file contract, but only after
# BOTH downloads and their source labels have been verified.
printf '%s\n' "$SHA" > "$STATE_DIR/built-sha"

# Existing installations remain build-only until the operator pins the live
# schema. Future strictly additive SQL migrations may advance this pin ONLY
# after main CI, fresh second-disk backup and disposable restore rehearsal.
# The root-owned StateDirectory is writable despite ProtectSystem=full.
# The legacy /etc pin is only an immutable one-time bootstrap input.
publish CHECKING_POLICY
POLICY="$STATE_DIR/schema-pin"
if [[ ! -f "$POLICY" ]]; then
  echo "Images built for $SHA; automatic release policy is not enabled"
  finish SCHEMA_POLICY_MISSING
  exit 0
fi
[[ ! -L "$POLICY" && "$(stat -c %u "$POLICY")" == 0 ]] ||
  { echo "Automatic release policy must be root-owned and not a symlink" >&2; exit 1; }
(( (8#$(stat -c %a "$POLICY") & 022) == 0 )) ||
  { echo "Automatic release policy must not be group/world writable" >&2; exit 1; }
approved_schema="$(cat "$POLICY")"
[[ "$approved_schema" =~ ^[a-f0-9]{40}$ ]] || { echo "Invalid approved Prisma tree SHA" >&2; exit 1; }
schema="$(git -C "$SOURCE_DIR" rev-parse "$SHA:backend/prisma")"
schema_change=0
[[ "$schema" == "$approved_schema" ]] || schema_change=1
DEPLOY_ENV=/home/usd/usd-deploy/deploy/home-pc/.env
[[ -f "$DEPLOY_ENV" && ! -L "$DEPLOY_ENV" ]] || { echo "Missing deployment environment" >&2; exit 1; }
(( (8#$(stat -c %a "$DEPLOY_ENV") & 077) == 0 )) || { echo "Deployment environment must not be readable by group or other users" >&2; exit 1; }
OLD_TAG="$(sed -n -E 's/^USD_IMAGE_TAG=([a-f0-9]{40})$/\1/p' "$DEPLOY_ENV")"
[[ "$OLD_TAG" =~ ^[a-f0-9]{40}$ ]] || { echo "Invalid deployed SHA" >&2; exit 1; }
if [[ "$OLD_TAG" == "$SHA" ]]; then
  # .env can advance before containers during an interrupted release. Prove
  # actual identities and public revision instead of silently accepting it.
  deployed="$STATE_DIR/deployed-sha"
  if [[ "$schema_change" != 0 || ! -f "$deployed" || -L "$deployed" || "$(stat -c %u "$deployed" 2>/dev/null)" != 0 ]] ||
     (( (8#$(stat -c %a "$deployed" 2>/dev/null || echo 777) & 022) != 0 )) ||
     [[ "$(cat "$deployed")" != "$SHA" ]]; then
    echo 'Current tag does not prove a trusted deployed revision and approved schema' >&2
    finish CURRENT_RELEASE_INCONSISTENT; exit 1
  fi
  failed="$STATE_DIR/failed-release-sha"
  if [[ -e "$failed" || -L "$failed" ]]; then
    if [[ ! -f "$failed" || -L "$failed" || "$(stat -c %u "$failed" 2>/dev/null)" != 0 ]] ||
       (( (8#$(stat -c %a "$failed" 2>/dev/null || echo 777) & 022) != 0 )) ||
       [[ "$(cat "$failed")" == "$SHA" ]]; then
      finish QUARANTINED; exit 1
    fi
  fi
  current_ok=1
  for service in api frontend; do
    ids="$(docker ps -q --filter label=com.docker.compose.project=usd-home --filter "label=com.docker.compose.service=$service")" || ids=''
    running_tag=''; running_id=''; expected_id=''
    if [[ -z "$ids" || "$ids" == *$'\n'* ]] ||
       ! running_tag="$(docker inspect -f '{{.Config.Image}}' "$ids")" ||
       ! running_id="$(docker inspect -f '{{.Image}}' "$ids")" ||
       ! expected_id="$(docker image inspect --format '{{.Id}}' "ghcr.io/kolyagazha89/usd-2.0-$service:$SHA")" ||
       [[ "$running_tag" != "ghcr.io/kolyagazha89/usd-2.0-$service:$SHA" || ! "$running_id" =~ ^sha256:[a-f0-9]{64}$ || "$running_id" != "$expected_id" ]]; then
      current_ok=0; break
    fi
  done
  public=/usr/local/libexec/usd-verify-prerelease
  if [[ "$current_ok" != 1 || ! -f "$public" || ! -x "$public" || -L "$public" || "$(stat -c %u "$public")" != 0 ]] ||
     (( (8#$(stat -c %a "$public" 2>/dev/null || echo 777) & 022) != 0 )) ||
     ! "$public" "$SHA" >/dev/null 2>&1; then
    echo 'Current tag does not prove a complete release; inspect actual containers and ingress' >&2
    finish CURRENT_RELEASE_INCONSISTENT; exit 1
  fi
  echo "Already deployed and publicly verified $SHA"
  finish ALREADY_CURRENT; exit 0
fi
# A force-push can make the previously deployed SHA unreachable on the remote,
# while its source tree remains safely available in the root-owned checkout.
# Prefer that exact local object; never substitute the current candidate tree.
if ! git -C "$SOURCE_DIR" cat-file -e "$OLD_TAG:backend/prisma" 2>/dev/null; then
  if ! git -C "$SOURCE_DIR" fetch --no-tags --depth=1 origin "$OLD_TAG"; then
    echo "GitHub previous-release fetch unavailable; deferring release until next poll" >&2
    finish SOURCE_UNAVAILABLE
    exit 0
  fi
fi
old_schema="$(git -C "$SOURCE_DIR" rev-parse "$OLD_TAG:backend/prisma")"
# When the candidate schema changed, the old tree MUST be the approved
# live baseline. Arbitrary drift is not an automatic migration authorisation.
# A prior supervised migration can legitimately have advanced the pin, so
# the old image mismatch alone does not block an unchanged candidate tree.
if [[ "$schema_change" == 1 && "$old_schema" != "$approved_schema" ]]; then
  echo "Schema transition not based on approved live source; supervised review required" >&2
  finish SCHEMA_BASELINE_MISMATCH
  exit 1
fi
if [[ "$schema_change" == 0 && "$old_schema" != "$approved_schema" ]]; then
  echo "Approved schema transition from older running image"
fi
# Do not auto-release an untested main commit. Backend CI runs on every main
# push; frontend CI is path-filtered, so require it only when frontend changed.
frontend_changes="$(git -C "$SOURCE_DIR" diff --name-only "$OLD_TAG" "$SHA" -- frontend)" ||
  { echo "Cannot compare frontend trees for CI policy" >&2; exit 1; }
frontend_changed=0
[[ -z "$frontend_changes" ]] || frontend_changed=1
publish CHECKING_CI
if /usr/local/libexec/usd-verify-main-ci "$SHA" "$frontend_changed"; then
  :
else
  ci_status=$?
  if [[ "$ci_status" == 75 ]]; then
    echo "Main CI not verified yet; leaving current deployment untouched" >&2
    finish CI_PENDING
    exit 0
  fi
  echo "Main CI gate refused automatic release" >&2
  finish CI_FAILED
  exit "$ci_status"
fi
# A main push may land while a large local Docker build is running. CI
# approval for the original SHA must never publish it as the newest release
# after the branch tip has moved. Defer rather than quarantine the old SHA;
# the next timer poll will build and validate the newer main commit.
remote_main="$(git -C "$SOURCE_DIR" ls-remote --exit-code origin refs/heads/main)" || {
  echo "Cannot recheck main branch after CI; deferring release" >&2
  finish SOURCE_UNAVAILABLE
  exit 0
}
latest_main="$(awk '$2 == "refs/heads/main" {print $1}' <<< "$remote_main")"
[[ "$latest_main" =~ ^[0-9a-f]{40}$ ]] || {
  echo "Invalid main branch tip response; deferring release" >&2
  finish SOURCE_UNAVAILABLE
  exit 0
}
if [[ "$latest_main" != "$SHA" ]]; then
  echo "Main moved from $SHA to $latest_main during build/CI; deferring stale release" >&2
  finish MAIN_ADVANCED
  exit 0
fi
if [[ -f "$STATE_DIR/failed-release-sha" && "$(cat "$STATE_DIR/failed-release-sha")" == "$SHA" ]]; then
  echo "This SHA already failed release; inspect logs before explicitly clearing failed-release-sha" >&2
  finish QUARANTINED
  exit 1
fi
# Operator-approved same-PC backup mode. This is not offsite recovery.
# The release helper verifies a fresh dump on /dev/sdb1 before switching.
LOCAL_POLICY=/etc/usd-deployer/local-second-disk-approved
if [[ ! -f "$LOCAL_POLICY" || -L "$LOCAL_POLICY" ||
      "$(stat -c %u "$LOCAL_POLICY" 2>/dev/null)" != 0 ||
      "$(cat "$LOCAL_POLICY")" != "SAME_PC_SECOND_DISK_ACCEPTED" ]]; then
  echo "Second-disk risk acceptance missing; build-only mode"
  finish BACKUP_POLICY_MISSING
  exit 0
fi
(( (8#$(stat -c %a "$LOCAL_POLICY") & 077) == 0 )) ||
  { echo "Local backup approval must be private and root-owned" >&2; exit 1; }
[[ -x /usr/local/libexec/usd-verify-second-disk-media-backup ]] ||
  { echo "Second-disk media verifier not installed" >&2; exit 1; }
[[ -x /usr/local/libexec/usd-verify-second-disk-db-backup ]] ||
  { echo "Second-disk backup verifier not installed" >&2; exit 1; }
# Verify mounted disk identity before entering the release transaction.
[[ "$(findmnt -n -o SOURCE --mountpoint /srv/usd-s3)" == /dev/sdb1 ]] ||
  { echo "Dedicated second disk not mounted; release deferred" >&2; finish BACKUP_STORAGE_UNAVAILABLE; exit 0; }
# Before approving changed schemas, require strict additive SQL, unchanged
# historical migrations and correct live Prisma checksums. The helper never
# edits the policy during --check.
SAFE_MIGRATOR=/usr/local/libexec/usd-safe-schema-migration
check_schema_before_release() {
  [[ "$schema_change" == 1 || "$backup_attempt_mode" == reviewed ]] || return 0
  publish CHECKING_MIGRATIONS
  [[ -f "$SAFE_MIGRATOR" && -x "$SAFE_MIGRATOR" && ! -L "$SAFE_MIGRATOR" &&
     "$(stat -c %u "$SAFE_MIGRATOR")" == 0 ]] &&
    (( (8#$(stat -c %a "$SAFE_MIGRATOR") & 022) == 0 )) ||
    { echo "Trusted additive-only migration helper not installed; supervised review required" >&2; finish HELPER_UPGRADE_REQUIRED; exit 1; }
  USD_DEPLOY_LOCK_HELD=1 "$SAFE_MIGRATOR" --check "$SHA" "$OLD_TAG" "$approved_schema" ||
    { echo "Migration is not automatically safe; supervised review required" >&2
      # --check is read-only: even a transient history/Docker read failure
      # must not permanently quarantine a SHA whose schema was never applied.
      finish MIGRATION_CHECK_FAILED; exit 1; }
}

# The old release helper protocol is a read-only prerequisite. Check before
# consuming budget/copying, then again before invoking it.
release=/usr/local/sbin/usd-release-approved
check_release_helper() {
  [[ -f "$release" && -x "$release" && ! -L "$release" && "$(stat -c %u "$release")" == 0 ]] &&
    (( (8#$(stat -c %a "$release") & 022) == 0 )) &&
    [[ "$("$release" --protocol-version)" == 3 && "$("$release" --dump-capacity-protocol-version)" == 1 ]] ||
    { finish HELPER_UPGRADE_REQUIRED; exit 1; }
}
check_release_helper
if [[ "$backup_attempt_mode" == reviewed ]]; then
  # The root operator may request ONE retry after explicit owner approval of
  # this exact candidate. Never clear a quarantine or uncertain schema guard.
  [[ ! -e "$STATE_DIR/failed-release-sha" && ! -L "$STATE_DIR/failed-release-sha" && "$old_schema" == "$approved_schema" ]] ||
    { finish QUARANTINED; exit 1; }
  for service in api frontend; do
    ids="$(docker ps -q --filter label=com.docker.compose.project=usd-home --filter "label=com.docker.compose.service=$service")" || ids=''
    [[ -n "$ids" && "$ids" != *$'\n'* ]] &&
      running_tag="$(docker inspect -f '{{.Config.Image}}' "$ids")" &&
      running_id="$(docker inspect -f '{{.Image}}' "$ids")" &&
      expected_id="$(docker image inspect --format '{{.Id}}' "ghcr.io/kolyagazha89/usd-2.0-$service:$OLD_TAG")" &&
      [[ "$running_tag" == "ghcr.io/kolyagazha89/usd-2.0-$service:$OLD_TAG" && "$running_id" =~ ^sha256:[a-f0-9]{64}$ && "$running_id" == "$expected_id" ]] &&
      "$IMAGE_VERIFIER" "$service" "$OLD_TAG" >/dev/null ||
      { finish CURRENT_RELEASE_INCONSISTENT; exit 1; }
  done
  public=/usr/local/libexec/usd-verify-prerelease
  [[ -f "$public" && -x "$public" && ! -L "$public" && "$(stat -c %u "$public")" == 0 ]] &&
    (( (8#$(stat -c %a "$public") & 022) == 0 )) && "$public" "$OLD_TAG" >/dev/null 2>&1 ||
    { finish CURRENT_RELEASE_INCONSISTENT; exit 1; }
fi

# Reject an unsafe bundle before writing any retained media, even on retries.
check_schema_before_release
# Shared root-owned release helper probes the actual SSD dump filesystem
# before any attempt marker, media snapshot, or release approval is written.
USD_DEPLOY_LOCK_HELD=1 "$release" --check-dump-capacity ||
  { finish BACKUP_STORAGE_UNAVAILABLE; exit 1; }
# Bound repeated copies after later failures. Never reuse or remove a backup.
snapshots=/srv/usd-s3/backups/rustfs
if [[ -e "$snapshots" || -L "$snapshots" ]]; then
  [[ -d "$snapshots" && ! -L "$snapshots" && "$(stat -c %u "$snapshots")" == 0 ]] ||
    { finish BACKUP_STORAGE_UNAVAILABLE; exit 1; }
  recent="$(find "$snapshots" -mindepth 1 -maxdepth 1 -type d -name "media${SHA}*" -mmin -1440 -printf x)" ||
    { finish BACKUP_STORAGE_UNAVAILABLE; exit 1; }
  if (( ${#recent} >= 3 )); then
    echo "Media snapshot budget reached for this SHA (3 in 24h); no copy or release" >&2
    finish BACKUP_NOT_READY
    exit 0
  fi
fi
# A conservative spare-space floor precedes marker consumption. The actual
# media/DB verifiers separately check their full source size and mount identity.
backup_free_kb="$(df -Pk /srv/usd-s3 | awk 'NR==2 {print $4}')"
[[ "$backup_free_kb" =~ ^[0-9]+$ ]] && (( backup_free_kb >= 2097152 )) ||
  { finish BACKUP_STORAGE_UNAVAILABLE; exit 1; }
budget=/usr/local/libexec/usd-backup-attempt-budget
[[ -f "$budget" && -x "$budget" && ! -L "$budget" && "$(stat -c %u "$budget")" == 0 ]] &&
  (( (8#$(stat -c %a "$budget") & 022) == 0 )) ||
  { finish HELPER_UPGRADE_REQUIRED; exit 1; }
if reason="$(USD_DEPLOY_LOCK_HELD=1 "$budget" "$backup_attempt_mode" "$SHA" "$OLD_TAG" "$approved_schema")"; then
  [[ -z "$reason" ]] || { finish BACKUP_BUDGET_STATE_INVALID; exit 1; }
else
  case "$reason" in
    BACKUP_ATTEMPT_CONSUMED|BACKUP_BUDGET_STATE_INVALID|SCHEMA_MUTATION_UNRESOLVED|QUARANTINED)
      finish "$reason"; exit 1 ;;
    BACKUP_DAILY_BUDGET) finish BACKUP_DAILY_BUDGET; exit 0 ;;
    *) finish BACKUP_BUDGET_STATE_INVALID; exit 1 ;;
  esac
fi
publish BACKING_UP
/usr/local/libexec/usd-verify-second-disk-media-backup "media${SHA}$(date -u +%Y%m%dT%H%M%SZ)$$" ||
  { echo "Second-disk media snapshot failed; release deferred" >&2; finish BACKUP_ATTEMPT_CONSUMED; exit 0; }
# Recheck branch tip after backup policy verification.
remote_main="$(git -C "$SOURCE_DIR" ls-remote --exit-code origin refs/heads/main)" || {
  echo "Cannot recheck main after media backup; reviewed retry required" >&2
  finish BACKUP_ATTEMPT_CONSUMED
  exit 0
}
latest_main="$(awk '$2 == "refs/heads/main" {print $1}' <<< "$remote_main")"
if [[ ! "$latest_main" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Main became unverifiable during media backup; reviewed retry required" >&2
  finish BACKUP_ATTEMPT_CONSUMED
  exit 0
fi
if [[ "$latest_main" != "$SHA" ]]; then
  echo "Main moved or became unverifiable during media backup; deferring stale release" >&2
  finish MAIN_ADVANCED
  exit 0
fi
# Revalidate after the potentially slow media copy.
check_schema_before_release
check_release_helper
printf '%s\n' "$SHA" > "$STATE_DIR/schema-approved-sha"
printf '%s\n' "$SHA" > "$STATE_DIR/release-approved-sha"
if [[ "$schema_change" == 1 ]]; then
  # The SAME release helper performs an independent, full PG18 restore of a
  # FRESH production dump copied to /dev/sdb1. Its receipt binds candidate,
  # deployed source and DB container ID. No live schema is changed until PASS.
  publish RESTORING_BACKUP
  USD_DEPLOY_LOCK_HELD=1 USD_LOCAL_SECOND_DISK_APPROVED=1 /usr/local/sbin/usd-release-approved "$SHA" --preflight-only ||
    { echo "Automatic schema backup/restore preflight failed" >&2; finish BACKUP_ATTEMPT_CONSUMED; exit 1; }
  # A newer main SHA after the slow backup/restore must not authorize
  # migrating a stale candidate. This is a read-only ref check.
  post_preflight_main="$(git -C "$SOURCE_DIR" ls-remote --exit-code origin refs/heads/main)" ||
    { echo "Cannot recheck main after schema preflight; migration deferred" >&2; finish BACKUP_ATTEMPT_CONSUMED; exit 0; }
  post_preflight_sha="$(awk '$2 == "refs/heads/main" {print $1}' <<< "$post_preflight_main")"
  [[ "$post_preflight_sha" =~ ^[a-f0-9]{40}$ ]] ||
    { echo "Main became unverifiable after schema preflight; reviewed retry required" >&2; finish BACKUP_ATTEMPT_CONSUMED; exit 0; }
  [[ "$post_preflight_sha" == "$SHA" ]] ||
    { echo "Main advanced during schema preflight; migration deferred" >&2; finish MAIN_ADVANCED; exit 0; }
  # Never attempt database rollback: migrations are forward-only. An apply
  # error needs operator review rather than an unattended repeated mutation.
  publish APPLYING_MIGRATIONS
  "$STATUS" guard "$SHA"
  # The root helper repeats the exact receipt/source/runtime checks and fsyncs
  # the separate intent before returning a private single-use handoff token.
  # An older helper cannot silently bypass this preparation step.
  mutation_token="$(USD_DEPLOY_LOCK_HELD=1 "$SAFE_MIGRATOR" --prepare-intent "$SHA" "$OLD_TAG" "$approved_schema")" ||
    { echo "Cannot durably prepare schema mutation; release halted" >&2; finish MIGRATION_APPLY_FAILED; exit 1; }
  [[ "$mutation_token" =~ ^[0-9a-f]{64}$ && -f "$STATE_DIR/schema-mutation-intent.json" && ! -L "$STATE_DIR/schema-mutation-intent.json" &&
     "$(stat -c %u "$STATE_DIR/schema-mutation-intent.json")" == 0 ]] &&
    (( (8#$(stat -c %a "$STATE_DIR/schema-mutation-intent.json") & 077) == 0 )) ||
    { echo "Trusted durable schema mutation handoff missing" >&2; finish MIGRATION_APPLY_FAILED; exit 1; }
  USD_DEPLOY_LOCK_HELD=1 USD_SCHEMA_MUTATION_TOKEN="$mutation_token" "$SAFE_MIGRATOR" --apply "$SHA" "$OLD_TAG" "$approved_schema" ||
    { echo "Automatic additive migration failed; release halted without database rollback" >&2; finish MIGRATION_APPLY_FAILED; exit 1; }
  unset mutation_token
  # A successful helper must have verified the same DB/pin and durably
  # resolved its own intent. The builder never creates a completion receipt
  # or removes uncertain schema state based merely on an exit code.
  [[ ! -e "$STATE_DIR/schema-mutation-intent.json" && ! -L "$STATE_DIR/schema-mutation-intent.json" ]] ||
    { echo "Schema mutation did not reach durable verification boundary" >&2; finish SCHEMA_MUTATION_UNRESOLVED; exit 1; }
  rm -f "$STATE_DIR/failed-release-sha"
fi
# Keep the SAME lock continuously across build, CI approval and release.
# Unlocking here allowed a second builder to replace built-sha between
# approval and release, spuriously quarantining an otherwise healthy commit.
# The helper verifies the inherited descriptor before reusing it.
publish RELEASING
if USD_DEPLOY_LOCK_HELD=1 USD_LOCAL_SECOND_DISK_APPROVED=1 /usr/local/sbin/usd-release-approved "$SHA"; then
  rm -f "$STATE_DIR/failed-release-sha"
  finish RELEASED
  # Cleanup is post-acceptance only. Never prune before the verified switch,
  # and never let a cleanup failure change a successful release to failure.
  # The previous deployed SHA is preserved as an immediate rollback target.
  cleanup=/usr/local/libexec/usd-prune-release-images
  if [[ -f "$cleanup" && -x "$cleanup" && ! -L "$cleanup" &&
        "$(stat -c %u "$cleanup")" == 0 ]] &&
     (( (8#$(stat -c %a "$cleanup") & 022) == 0 )); then
    "$cleanup" "$SHA" "$OLD_TAG" ||
      echo 'Post-release image cleanup deferred; release remains accepted' >&2
  else
    echo 'Post-release image cleanup helper unavailable; skipping' >&2
  fi
else
  status=$?
  # The helper acquires its own lock after we release ours. A competing
  # builder/release can win that hand-off; do not quarantine a healthy SHA.
  if [[ "$status" == 75 ]]; then
    echo "Release deferred after retained backup; automatic repeat is blocked by the durable attempt budget" >&2
    rm -f "$STATE_DIR/failed-release-sha"
    finish BACKUP_ATTEMPT_CONSUMED
    exit 0
  fi
  if [[ "$status" == 76 ]]; then
    # The root-owned release helper confirmed that its production .env
    # was NEVER switched. A reviewed retry, not an automatic timer retry,
    # may re-evaluate all gates. Post-switch failure remains quarantined below.
    echo "USD_DEPLOY_RETRYABLE: protected pre-switch failure; one explicitly reviewed owner-approved retry may be available" >&2
    rm -f "$STATE_DIR/failed-release-sha"
    finish BACKUP_ATTEMPT_CONSUMED
    exit 0
  fi
  if [[ ! -f "$STATE_DIR/failed-release-sha" || "$(cat "$STATE_DIR/failed-release-sha")" != "$SHA" ]]; then
    # Guard-aware executor did not reach its mutation boundary.
    finish RELEASE_PRECHECK_FAILED; exit "$status"
  fi
  finish RELEASE_FAILED
  exit "$status"
fi
