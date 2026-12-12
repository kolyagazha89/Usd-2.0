#!/usr/bin/env bash
# No network or node_modules. Only the tested subprocess sees the stubs.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/npm" <<'STUB'
#!/usr/bin/env bash
set -eu
[[ "$*" == "$expected_command" ]]
echo "$*" >> "$calls"
if [[ $(wc -l < "$calls") -eq $recover ]]; then exit 0; fi
case "$fault" in
  mixed) printf 'npm error code ETIMEDOUT\nnpm error code EINTEGRITY\n' >&2 ;;
  audit-*)
    case "$fault" in
      audit-reset) echo "npm warn audit request to https://example.invalid/ failed, reason: socket hang up" ;;
      audit-timeout) echo "npm warn audit network timeout at: https://example.invalid/" ;;
      audit-finding) echo "1 high severity vulnerability"; exit 1 ;;
      *) echo "npm warn audit ${fault#audit-} response - POST https://example.invalid/" ;;
    esac
    echo "npm error audit endpoint returned an error" ;;
  unknown) echo 'npm error network failure' >&2 ;;
  *) echo "npm error code $fault" >&2 ;;
esac
exit "$STUB_EXIT"
STUB
chmod +x "$tmp/npm"
printf '#!/usr/bin/env bash\necho "$1" >> "$calls.wait"\n' > "$tmp/sleep"
chmod +x "$tmp/sleep"
check() {
  local fault=$1 recover=$2 expected=$3 code=${4:-43} result=0 calls="$tmp/$1-$2-$#"
  if (( $# >= 4 )); then shift 4; else shift 3; fi
  local -a script=(bash "$(dirname "$0")/ci-backend-install.sh")
  local expected_command=ci
  if (( $# )); then
    script=(bash "$(dirname "$0")/../backend/docker/npm-retry.sh" 3 npm "$@")
    expected_command="$*"
  fi
  PATH="$tmp:$PATH" calls="$calls" fault="$fault" recover="$recover" STUB_EXIT="$code" expected_command="$expected_command" \
    "${script[@]}" >"$tmp/output" 2>&1 || result=$?
  [[ "$result/$(wc -l < "$calls")" == "$expected" ]] || {
    echo "Unexpected exit or retry count for $fault ($recover)" >&2
    cat "$tmp/output" >&2
    exit 1
  }
  case "$expected" in
    */1) [[ ! -e "$calls.wait" ]] ;;
    */2) [[ "$(cat "$calls.wait")" == 10 ]] ;;
    */3) [[ "$(cat "$calls.wait")" == $'10\n20' ]] ;;
  esac
}
check ECONNRESET 2 0/2
check ECONNRESET 0 43/3
check EAI_AGAIN 2 0/2
check ETIMEDOUT 2 0/2
check ERESOLVE 0 43/1
check EINTEGRITY 0 43/1
check E401 0 43/1
check ETIMEDOUT 3 0/3 146 ci --foreground-scripts --prefer-offline
check ETIMEDOUT 0 146/3 146 ci --foreground-scripts --prefer-offline
check unknown 0 146/1 146 ci
check mixed 0 146/1 146 ci
check E503 2 0/2 1 audit --omit=dev --audit-level=high
check EAI_AGAIN 3 0/3 1 prune --omit=dev --no-fund --no-audit
check EACCES 0 1/1 1 prune
check EUSAGE 0 1/1 1 ci
check E403 0 1/1 1 audit
check UNABLE_TO_VERIFY_LEAF_SIGNATURE 0 1/1 1 ci

check audit-reset 2 0/2 1 audit
check audit-timeout 2 0/2 1 audit
check audit-503 0 1/3 1 audit
check audit-403 0 1/1 1 audit
check audit-finding 0 1/1 1 audit --omit=dev --audit-level=high
check FETCH_ERROR 0 1/1 1 ci
