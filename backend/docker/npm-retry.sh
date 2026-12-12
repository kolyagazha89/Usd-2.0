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
  case "$code" in
    ETIMEDOUT|ERR_SOCKET_TIMEOUT|ECONNRESET|EAI_AGAIN|E429|E502|E503|E504) ;;
    *) exit "${status[0]}" ;;
  esac
  if (( attempt == limit )); then exit "${status[0]}"; fi
  echo "npm $2: $code on attempt $attempt of $limit, retrying in $((attempt * 10))s" >&2
  sleep "$((attempt * 10))"
done
