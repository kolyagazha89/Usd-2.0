#!/usr/bin/env bash
# npm fetch retries do not cover every timeout while streaming a tarball.
# Classify npm's explicit error code, never just a process status such as 146.
set -euo pipefail
[[ ${1:-} =~ ^[123]$ && ${2:-} == npm && ${3:-} =~ ^(ci|prune|audit)$ ]] || exit 2
limit=$1
shift
log=$(mktemp)
trap 'rm -f "$log"' EXIT
for ((attempt=1; attempt<=limit; attempt++)); do
  if "$@" 2>&1 | tee "$log"; then exit 0; else status=("${PIPESTATUS[@]}"); fi
  (( status[1] == 0 )) || exit "${status[1]}"
  # Multiple conflicting codes, an audit finding, a failed lifecycle hook,
  # certificate, integrity, authorization or lockfile errors fail closed.
  code=$(awk '/^npm (error|ERR!) code / {print $4}' "$log" | sort -u)
  # npm also reports a request deadline as FETCH_ERROR. Its other causes
  # are not necessarily transient, so require the matching timeout line.
  if [[ "$code" == FETCH_ERROR ]] && grep -Eq '^npm (error|ERR!) network timeout at: ' "$log"; then
    code=ETIMEDOUT
  fi
  # npm 11's advisory POST often exits 1 with a warning and no code.
  # A non-zero result from a completed audit must never be treated as an outage.
  if [[ "$2" == audit && -z "$code" ]] &&
     grep -Fxq 'npm error audit endpoint returned an error' "$log" &&
     grep -Eq '^npm warn audit ((429|502|503|504) .* - POST |network timeout at: |request to .* failed, reason: (socket hang up$|.*(ETIMEDOUT|ECONNRESET|EAI_AGAIN)))' "$log"; then
    code=AUDIT_TRANSPORT
  fi
  case "$code" in
    AUDIT_TRANSPORT|ETIMEDOUT|ERR_SOCKET_TIMEOUT|ECONNRESET|EAI_AGAIN|E429|E502|E503|E504) ;;
    *) exit "${status[0]}" ;;
  esac
  if (( attempt == limit )); then exit "${status[0]}"; fi
  echo "npm $2: $code on attempt $attempt of $limit, retrying in $((attempt * 10))s" >&2
  sleep "$((attempt * 10))"
done
