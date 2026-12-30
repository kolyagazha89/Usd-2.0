#!/bin/bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
node "$root/backend/test/fixtures/assert-utc167-history.mjs"
pg=${USD_NATIVE_PG18_BIN:?PG18 package bin path required}
zone=${USD_NATIVE_TEST_ZONE:-Europe/Paris}
port=${USD_NATIVE_TEST_PORT:-45043}
case "$zone" in UTC|Europe/Paris) ;; *) echo 'Only disposable UTC/Paris fixtures allowed' >&2; exit 1 ;; esac
[[ "$port" =~ ^45[0-9]{3}$ ]]
lab=$(mktemp -d /tmp/usd-utc-standalone-167-native.XXXXXX)
trap '"$pg/pg_ctl" -D "$lab/data" -m fast -w stop >/dev/null 2>&1 || true; if test -d "$lab"; then rm -rf "$lab"; fi' EXIT
export LD_LIBRARY_PATH="$(cd "$pg/../lib" && pwd)${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
"$pg/initdb" -D "$lab/data" -A trust -U usd_venue_root > "$lab/init.log" 2>&1
"$pg/pg_ctl" -D "$lab/data" -o "-h 127.0.0.1 -p $port -c unix_socket_directories='' -c timezone=$zone -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c shared_buffers=16MB -c max_wal_size=64MB -c min_wal_size=32MB" -l "$lab/server.log" -w start
cd "$root/backend"
export PGOPTIONS= CHECKPOINT_DISABLE=1 TSX_DISABLE_CACHE=1 USD_STANDALONE_UTC_NATIVE_TEST=1 USD_NATIVE_TEST_ZONE="$zone" USD_NATIVE_TEST_PORT="$port"
export DATABASE_URL="postgresql://usd_venue_root@127.0.0.1:$port/usd_venue"
node - <<'JS'
const {Client}=require('pg');(async()=>{const c=new Client({connectionString:process.env.DATABASE_URL.replace(/\/usd_venue$/,'/postgres')});await c.connect();try{await c.query('CREATE ROLE usd_venue LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION');await c.query('CREATE DATABASE usd_venue')}finally{await c.end()}})().catch(error=>{console.error(error);process.exit(1)})
JS
./node_modules/.bin/prisma migrate deploy --config prisma7.config.ts > "$lab/migrate.log" 2>&1 || { tail -60 "$lab/migrate.log"; exit 1; }
node --import tsx test/prisma-utc-standalone-167-native.mjs
