#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
node "$root/backend/test/fixtures/assert-utc167-history.mjs"
# Logs intentionally go outside the checked-out tree, without any production
# secrets or credentials. Pass an explicit directory only for test artifacts.
d=${USD_PRISMA_UTC_LOG_DIR:-$(mktemp -d /tmp/usd-prisma-utc-logs.XXXXXX)}
mkdir -p "$d"
printf 'Native fixture logs: %s\n' "$d"
pg=${USD_NATIVE_PG18_BIN:?PG18 package bin path required}
test -x "$pg/postgres" && test -x "$pg/initdb" && test -x "$pg/pg_ctl"
"$pg/postgres" --version | grep -Eq '^postgres \(PostgreSQL\) 18\.'
export PGOPTIONS= PGSSLMODE=disable
zone=${USD_NATIVE_TEST_ZONE:-Europe/Paris}
case "$zone" in UTC|Europe/Paris) ;; *) echo 'Only the two disposable timezone fixtures are allowed' >&2; exit 1;; esac
lab=$(mktemp -d /tmp/usd-prisma-utc-native.XXXXXX)
trap '"$pg/pg_ctl" -D "$lab/data" -m fast -w stop >/dev/null 2>&1 || true; if test -d "$lab"; then rm -rf "$lab"; fi' EXIT
mkdir "$lab/socket"
"$pg/initdb" -D "$lab/data" -A trust -U postgres > "$d/native-init.log" 2>&1
# Force authentication for the non-superuser synthetic fixture, preserving
# plain loopback postgres access for schema initialization. Test certificate
# is local only and removed with cluster; never trust it for any other host.
printf '%s\n' 'host all utc_probe_user 127.0.0.1/32 scram-sha-256' > "$lab/prefix-hba"
cat "$lab/data/pg_hba.conf" >> "$lab/prefix-hba"; mv "$lab/prefix-hba" "$lab/data/pg_hba.conf"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1' -keyout "$lab/server.key" -out "$lab/server.crt" > "$d/native-tls-init.log" 2>&1
chmod 600 "$lab/server.key"
"$pg/pg_ctl" -D "$lab/data" -o "-h 127.0.0.1 -p 45031 -c unix_socket_directories='' -c timezone=$zone -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c shared_buffers=16MB -c max_wal_size=64MB -c min_wal_size=32MB -c ssl=on -c ssl_cert_file=$lab/server.crt -c ssl_key_file=$lab/server.key" -l "$d/native-server-${zone//\//_}.log" -w start
cd "$root/backend"
node - <<'JS'
const {Client}=require('pg');(async()=>{const c=new Client({connectionString:'postgresql://postgres@127.0.0.1:45031/postgres'});await c.connect();await c.query('CREATE DATABASE usd_prisma_utc_pool_test');await c.end();})().catch(e=>{console.error(e);process.exit(1)})
JS
CHECKPOINT_DISABLE=1 DATABASE_URL=postgresql://postgres@127.0.0.1:45031/usd_prisma_utc_pool_test ./node_modules/.bin/prisma migrate deploy --config prisma7.config.ts > "$d/native-migrate-${zone//\//_}.log" 2>&1
cd "$root/backend"
CHECKPOINT_DISABLE=1 TSX_DISABLE_CACHE=1 DATABASE_URL=postgresql://postgres@127.0.0.1:45031/usd_prisma_utc_pool_test PGOPTIONS= USD_PRISMA_UTC_NATIVE_TEST=1 USD_PRISMA_UTC_EXPECT_SERVER_ZONE="$zone" USD_PRISMA_UTC_TEST_SOCKET="$lab/socket" USD_PRISMA_UTC_TEST_ROOT_CERT="$lab/server.crt" node --import ./node_modules/tsx/dist/loader.mjs test/prisma-utc-pool-167-native.ts 2>&1 | tee "$d/native-${zone//\//_}.log"
