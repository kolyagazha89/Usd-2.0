#!/usr/bin/env bash
# No network or node_modules. Only the tested subprocess sees the stubs.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/npm" <<'STUB'
#!/usr/bin/env bash
set -eu
[[ "$*" == ci ]]
echo ci >> "$calls"
if [[ "$recover" == yes && $(wc -l < "$calls") -eq 2 ]]; then exit 0; fi
echo "npm error code $fault" >&2
exit 43
STUB
chmod +x "$tmp/npm"
printf '#!/usr/bin/env bash\nexit 0\n' > "$tmp/sleep"
chmod +x "$tmp/sleep"
check() {
  local fault=$1 recover=$2 expected=$3 result=0 calls="$tmp/$1-$2"
  PATH="$tmp:$PATH" calls="$calls" fault="$fault" recover="$recover" \
    bash "$(dirname "$0")/ci-backend-install.sh" >"$tmp/output" 2>&1 || result=$?
  [[ "$result/$(wc -l < "$calls")" == "$expected" ]] || {
    echo "Unexpected exit or retry count for $fault ($recover)" >&2
    exit 1
  }
}
check ECONNRESET yes 0/2
check ECONNRESET no 43/3
check EAI_AGAIN yes 0/2
check ETIMEDOUT yes 0/2
check ERESOLVE no 43/1
check EINTEGRITY no 43/1
check E401 no 43/1
