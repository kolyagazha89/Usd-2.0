#!/usr/bin/env bash
# npm's fetch retries do not cover every reset while streaming a tarball.
# Retry the entire locked install only on an explicit transport failure.
set -euo pipefail
log=$(mktemp)
trap 'rm -f "$log"' EXIT
for attempt in 1 2 3; do
  if npm ci 2>&1 | tee "$log"; then exit 0; else status=("${PIPESTATUS[@]}"); fi
  (( status[1] == 0 )) || exit "${status[1]}"
  if (( attempt == 3 )) || ! grep -Eq '^npm (error|ERR!) code (ECONNRESET|ETIMEDOUT|EAI_AGAIN)$' "$log"; then
    exit "${status[0]}"
  fi
  echo "npm network failure during attempt $attempt of 3, retrying locked install" >&2
  sleep "$((attempt * 10))"
done
