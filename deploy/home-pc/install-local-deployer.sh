#!/usr/bin/env bash
# Installs inert, root-owned USD build/release helpers. Does NOT enable the timer.
set -Eeuo pipefail
[[ "$(id -u)" == 0 ]] || { echo "Run as root" >&2; exit 1; }
# Deliberate operator-only recovery. The normal installer NEVER edits the
# failed-release quarantine; this option may authorize one protected retry
# after a fresh read-only review against the current trusted schema pin.
# No database/containers are modified.
review_retry=0
if (( $# )); then
  [[ $# == 1 && "$1" == "--review-quarantined-schema-release" ]] ||
    { echo "Usage: install-local-deployer.sh [--review-quarantined-schema-release]" >&2; exit 2; }
  review_retry=1
fi
# Installing reviewed scripts and Compose snapshots while a release is running
# can replace the trust boundary between validation and docker compose up.
# Serialize installer, local builder and release under the same host lock.
exec 9>/run/lock/usd-home-deploy.lock
flock -n 9 || { echo "USD deployment is active; installer must retry later" >&2; exit 75; }
# Never let general installation/retry/legacy pin repair erase or bypass an
# unresolved schema mutation. A separately reviewed recovery implementation
# must inspect and resolve the exact durable intent under this same lock.
[[ ! -e /var/lib/usd-deployer/schema-mutation-intent.json && ! -L /var/lib/usd-deployer/schema-mutation-intent.json ]] ||
  { echo "Unresolved durable schema mutation intent; supervised recovery required before updating helpers" >&2; exit 1; }
if systemctl is-active --quiet usd-local-media-retention.timer || systemctl is-enabled --quiet usd-local-media-retention.timer || systemctl is-active --quiet usd-local-media-retention.service; then
  echo 'Stop and disable the separately approved local retention timer/service before updating helpers.' >&2
  exit 1
fi
cd "$(dirname "$(realpath "$0")")"
for tool in git docker flock systemctl install bash awk df python3 cmp readlink; do
  command -v "$tool" >/dev/null || { echo "Missing dependency: $tool" >&2; exit 1; }
done
docker compose version >/dev/null
for script in prune-release-images.sh auto-deploy.sh release-approved.sh rehearse-schema-on-backup.sh verify-media-backup.sh verify-db-offsite-backup.sh setup-home-pc.sh prepare-runner-launcher.sh test-release.sh test-auto-deploy.sh; do bash -n "$script"; done
python3 -c 'import ast,pathlib; ast.parse(pathlib.Path("verify-main-ci.py").read_text())'
python3 -c 'import ast,pathlib; ast.parse(pathlib.Path("initial-schema.py").read_text())'
python3 -c 'import ast,pathlib; ast.parse(pathlib.Path("safe-schema-migration.py").read_text())'
python3 test-safe-schema-migration.py -v
python3 -B test-rehearse-schema-data-check.py -v
python3 test-schema-mutation-intent.py -v
python3 test-unchanged-schema-review.py -v
python3 -c 'import ast,pathlib; ast.parse(pathlib.Path("verify-prerelease.py").read_text())'
python3 -c 'import ast,pathlib; ast.parse(pathlib.Path("prepare-host-files.py").read_text())'
python3 -c 'import ast,pathlib; ast.parse(pathlib.Path("s3/verify-local-hdd-snapshot.py").read_text())'
python3 -c 'import ast,pathlib; ast.parse(pathlib.Path("verify-second-disk-db-backup.py").read_text())'
python3 -c 'import ast,pathlib; ast.parse(pathlib.Path("verify-second-disk-media-backup.py").read_text())'
python3 test-second-disk-db-backup.py -v
python3 test-second-disk-media-backup.py -v
python3 -B test-local-media-retention.py -v
python3 test-deploy-status.py -q
python3 -B test-backup-attempt-budget.py -q
python3 -B test-public-maintenance-flag.py -q
python3 test-request-deploy.py -q
python3 test-prune-release-images.py -q
bash install-cosign.sh
install -d -o root -g root -m 0755 /usr/local/libexec
install -o root -g root -m 0755 deploy-status.py /usr/local/libexec/usd-deploy-status
install -o root -g root -m 0750 backup-attempt-budget.py /usr/local/libexec/usd-backup-attempt-budget
install -o root -g root -m 0755 request-deploy.py /usr/local/libexec/usd-request-deploy
install -o root -g root -m 0750 prune-release-images.sh /usr/local/libexec/usd-prune-release-images
if [[ -e /run/usd-deployer || -L /run/usd-deployer ]]; then
  [[ -d /run/usd-deployer && ! -L /run/usd-deployer && "$(stat -c %u /run/usd-deployer)" == 0 ]] &&
    (( (8#$(stat -c %a /run/usd-deployer) & 022) == 0 )) ||
    { echo 'Untrusted public deployment status directory' >&2; exit 1; }
fi
install -d -o root -g root -m 0755 /run/usd-deployer
# Separate public marker directory; nginx may stat the marker, never read
# deployment state, private backups, or secrets. tmpfiles recreates it at boot.
if [[ -e /run/usd-public-maintenance || -L /run/usd-public-maintenance ]]; then
  [[ -d /run/usd-public-maintenance && ! -L /run/usd-public-maintenance && "$(stat -c %u:%a /run/usd-public-maintenance)" == 0:755 ]] ||
    { echo 'Untrusted public maintenance directory' >&2; exit 1; }
fi
install -d -o root -g root -m 0755 /run/usd-public-maintenance
install -o root -g root -m 0644 usd-public-maintenance.conf /etc/tmpfiles.d/usd-public-maintenance.conf
install -o root -g root -m 0750 public-maintenance-flag.py /usr/local/libexec/usd-public-maintenance
install -o root -g root -m 0755 verify-image-signature.py /usr/local/libexec/usd-verify-image-signature
install -o root -g root -m 0755 verify-main-ci.py /usr/local/libexec/usd-verify-main-ci
install -o root -g root -m 0750 initial-schema.py /usr/local/libexec/usd-initial-schema
install -o root -g root -m 0750 safe-schema-migration.py /usr/local/libexec/usd-safe-schema-migration
install -o root -g root -m 0755 verify-prerelease.py /usr/local/libexec/usd-verify-prerelease
install -o root -g root -m 0640 rehearse-schema-data-check.py /usr/local/libexec/rehearse-schema-data-check.py
install -o root -g root -m 0750 rehearse-schema-on-backup.sh /usr/local/libexec/usd-rehearse-schema-on-backup
install -o root -g root -m 0750 verify-media-backup.sh /usr/local/libexec/usd-verify-media-backup
install -o root -g root -m 0750 verify-db-offsite-backup.sh /usr/local/libexec/usd-verify-db-offsite-backup
install -o root -g root -m 0750 s3/verify-local-hdd-snapshot.py /usr/local/libexec/usd-verify-local-hdd-snapshot
install -o root -g root -m 0750 verify-second-disk-db-backup.py /usr/local/libexec/usd-verify-second-disk-db-backup
install -o root -g root -m 0750 local-media-retention.py /usr/local/libexec/local-media-retention.py
install -o root -g root -m 0750 verify-second-disk-media-backup.py /usr/local/libexec/usd-verify-second-disk-media-backup
# Docker Compose runs as root through the release helper. Never execute a
# Compose YAML directly from the usd-owned checkout during an automatic release.
install -d -o root -g root -m 0755 /etc/usd-deployer/compose
for config in market-edge.conf compose.yaml compose.local.yaml; do
  install -o root -g root -m 0644 "$config" "/etc/usd-deployer/compose/$config"
done
install -d -o root -g root -m 0700 /var/lib/usd-deployer
# Bootstrap the original explicitly approved schema from the legacy /etc pin
# exactly once. NEVER re-copy it after a verified migration advanced the pin.
LEGACY_PIN=/etc/usd-auto-release-schema
PIN=/var/lib/usd-deployer/schema-pin
if [[ ! -e "$PIN" && ! -L "$PIN" && -f "$LEGACY_PIN" ]]; then
  [[ ! -L "$LEGACY_PIN" && "$(stat -c %u "$LEGACY_PIN")" == 0 ]] &&
    (( (8#$(stat -c %a "$LEGACY_PIN") & 077) == 0 )) ||
    { echo "Unsafe legacy schema pin; refusing bootstrap" >&2; exit 1; }
  schema_tree="$(cat "$LEGACY_PIN")"
  [[ "$schema_tree" =~ ^[0-9a-f]{40}$ ]] ||
    { echo "Invalid legacy schema tree; refusing bootstrap" >&2; exit 1; }
  temporary_pin="$(mktemp /var/lib/usd-deployer/.schema-pin.XXXXXXXX)"
  printf '%s\n' "$schema_tree" > "$temporary_pin"
  chmod 0600 "$temporary_pin"
  mv -f "$temporary_pin" "$PIN"
  echo "Trusted legacy schema pin copied into root-only StateDirectory (once)"
fi
if [[ -e "$PIN" || -L "$PIN" ]]; then
  [[ -f "$PIN" && ! -L "$PIN" && "$(stat -c %u "$PIN")" == 0 ]] &&
    (( (8#$(stat -c %a "$PIN") & 077) == 0 )) &&
    [[ "$(cat "$PIN")" =~ ^[0-9a-f]{40}$ ]] ||
    { echo "Unsafe schema pin; installation refused" >&2; exit 1; }
fi
# Upgrade the mutation-refusing executor before enabling the matching
# controller binaries. An interrupted install leaves a protocol mismatch,
# never a controller able to start SQL with an old bypassing executor.
install -o root -g root -m 0750 release-approved.sh /usr/local/sbin/usd-release-approved
install -o root -g root -m 0750 auto-deploy.sh /usr/local/sbin/usd-auto-deploy
install -o root -g root -m 0644 usd-auto-deploy.service /etc/systemd/system/usd-auto-deploy.service
install -o root -g root -m 0644 usd-auto-deploy.timer /etc/systemd/system/usd-auto-deploy.timer
# Retention is independently owner-authorized and installed inert.
install -o root -g root -m 0644 usd-local-media-retention.service /etc/systemd/system/usd-local-media-retention.service
install -o root -g root -m 0644 usd-local-media-retention.timer /etc/systemd/system/usd-local-media-retention.timer
systemctl daemon-reload
if [[ "$review_retry" == 1 ]]; then
  # Retry is permitted ONLY for the exact reviewed current main, after the
  # current deployed source and live migration history pass a read-only review.
  # An audit copy of the quarantine is retained. All root CI / digest /
  # backup / restore and live-history gates will execute again in the service.
  marker=/var/lib/usd-deployer/failed-release-sha
  if [[ ! -e "$marker" && ! -L "$marker" ]]; then
    echo "No quarantined SHA: normal CI-gated release remains available."
  else
  [[ -f "$marker" && ! -L "$marker" && "$(stat -c %u "$marker")" == 0 ]] &&
    (( (8#$(stat -c %a "$marker") & 077) == 0 )) ||
    { echo "No trusted quarantined release marker for supervised recovery" >&2; exit 1; }
  failed_sha="$(cat "$marker")"
  [[ "$failed_sha" =~ ^[0-9a-f]{40}$ ]] ||
    { echo "Invalid quarantined release identity" >&2; exit 1; }
  repo_root="$(git rev-parse --show-toplevel)"
  case "$(git -C "$repo_root" remote get-url origin)" in
    https://github.com/kolyagazha89/Usd-2.0|https://github.com/kolyagazha89/Usd-2.0.git) ;;
    *) echo "Untrusted repository remote for supervised retry" >&2; exit 1 ;;
  esac
  [[ "$(git -C "$repo_root" rev-parse --abbrev-ref HEAD)" == main ]] ||
    { echo "Supervised retry requires the local main branch" >&2; exit 1; }
  local_main="$(git -C "$repo_root" rev-parse HEAD)"
  remote_main="$(git -C "$repo_root" ls-remote --exit-code origin refs/heads/main)" ||
    { echo "Cannot verify latest main for supervised retry" >&2; exit 1; }
  remote_sha="$(awk '$2 == "refs/heads/main" {print $1}' <<< "$remote_main")"
  [[ "$remote_sha" == "$local_main" ]] ||
    { echo "Pull and review latest main before supervising a release" >&2; exit 1; }
  # A previous root-owned pin may be immutable/append-only on ext4. That makes
  # os.replace() fail AFTER Prisma history and the full restore passed.
  # Repair only on this explicitly requested supervised recovery path, never
  # in the timer, and only while the original approved pin is unchanged.
  command -v lsattr >/dev/null || { echo 'Cannot inspect schema pin filesystem attributes' >&2; exit 1; }
  pin_flags="$(lsattr -d "$PIN" 2>/dev/null)" ||
    { echo 'Cannot inspect schema pin filesystem attributes' >&2; exit 1; }
  pin_flags="${pin_flags%% *}"
  if [[ "$pin_flags" == *i* || "$pin_flags" == *a* ]]; then
    [[ -f "$LEGACY_PIN" && ! -L "$LEGACY_PIN" && "$(stat -c %u "$LEGACY_PIN")" == 0 ]] &&
      (( (8#$(stat -c %a "$LEGACY_PIN") & 077) == 0 )) &&
      cmp -s "$PIN" "$LEGACY_PIN" ||
      { echo 'Immutable schema pin differs from initial approved baseline; manual review required' >&2; exit 1; }
    command -v chattr >/dev/null || { echo 'Cannot repair immutable pin: chattr missing' >&2; exit 1; }
    chattr -ia "$PIN" || { echo 'Cannot clear immutable flag on reviewed schema pin' >&2; exit 1; }
    new_flags="$(lsattr -d "$PIN" 2>/dev/null)" ||
      { echo 'Cannot recheck schema pin filesystem attributes' >&2; exit 1; }
    new_flags="${new_flags%% *}"
    [[ "$new_flags" != *i* && "$new_flags" != *a* ]] && cmp -s "$PIN" "$LEGACY_PIN" ||
      { echo 'Reviewed schema pin cannot be made writable without changing content' >&2; exit 1; }
    install -o root -g root -m 0600 /dev/null "/var/lib/usd-deployer/reviewed-immutable-schema-pin-$failed_sha"
    echo 'Reviewed immutable schema pin unlocked for the existing CI/backup/restore gates.'
  fi
  if [[ "$failed_sha" != "$local_main" ]]; then
    # The old failed SHA is already excluded from an entirely new main
    # release. Retain its quarantine audit marker without bypassing anything.
    echo "Previous failed SHA remains quarantined; current main differs and is eligible for normal fully gated deployment."
  else
    reviewed_marker="/var/lib/usd-deployer/reviewed-failed-release-$failed_sha"
    [[ ! -e "$reviewed_marker" && ! -L "$reviewed_marker" ]] ||
      { echo "This quarantined release was already reviewed once; no automatic repeat" >&2; exit 1; }
    # A legitimate earlier migration may have advanced the current pin beyond
    # the bootstrap value. Reuse the canonical gate: it requires this pin to
    # match the deployed source, verifies the live API identity, unchanged old
    # migration files and live checksums, and accepts only additive SQL.
    # Immutable-pin repair above still requires the original baseline.
    deploy_env=/home/usd/usd-deploy/deploy/home-pc/.env
    [[ -f "$deploy_env" && ! -L "$deploy_env" && "$(stat -c %u "$deploy_env")" == 0 ]] &&
      (( (8#$(stat -c %a "$deploy_env") & 077) == 0 )) ||
      { echo 'Untrusted deployment environment; quarantine retained' >&2; exit 1; }
    deployed_sha="$(sed -n 's/^USD_IMAGE_TAG=//p' "$deploy_env")"
    [[ "$deployed_sha" =~ ^[0-9a-f]{40}$ ]] ||
      { echo 'Invalid or duplicated deployed SHA; quarantine retained' >&2; exit 1; }
    approved_tree="$(cat "$PIN")"
    USD_DEPLOY_LOCK_HELD=1 /usr/local/libexec/usd-safe-schema-migration \
      --check "$failed_sha" "$deployed_sha" "$approved_tree" ||
      { echo 'Current schema/live history review failed; quarantine retained' >&2; exit 1; }
    mv -T -- "$marker" "$reviewed_marker"
    echo "One supervised retry authorized for reviewed SHA; quarantine retained for audit."
    echo "The CI, signed-image, PostgreSQL backup/restore, Prisma history and public checks are still required."
  fi
  fi
fi
echo "USD helpers installed but NOT enabled. No production containers or DB changed."
echo "Do not enable until the supervised build and rollback test is approved."
