#!/bin/bash
# Dedicated fresh exact167 fixture; no supplied connection string accepted.
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
node "$root/backend/test/fixtures/assert-utc167-history.mjs"
pg=${USD_NATIVE_PG18_BIN:?PG18 package bin path required}
zone=${USD_NATIVE_TEST_ZONE:-CET}
case "$zone" in UTC|CET|Europe/Paris) ;; *) echo 'Only disposable UTC/CET/Paris fixtures allowed' >&2; exit 1 ;; esac
test -x "$pg/postgres" && test -x "$pg/initdb" && test -x "$pg/pg_ctl"
export LD_LIBRARY_PATH="$(cd "$pg/../lib" && pwd)${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
"$pg/postgres" --version | grep -Eq '^postgres \(PostgreSQL\) 18\.'
lab=$(mktemp -d /tmp/usd-utc167-hold-native.XXXXXX)
trap '"$pg/pg_ctl" -D "$lab/data" -m fast -w stop >/dev/null 2>&1 || true; if test -d "$lab"; then rm -rf "$lab"; fi' EXIT
"$pg/initdb" -D "$lab/data" -A trust -U usd_root --encoding=UTF8 --no-locale > "$lab/init.log" 2>&1
"$pg/pg_ctl" -D "$lab/data" -o "-h 127.0.0.1 -p 45044 -c unix_socket_directories='' -c timezone=$zone -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c shared_buffers=16MB -c max_wal_size=64MB -c min_wal_size=32MB" -l "$lab/server.log" -w start
cd "$root/backend"
export PGOPTIONS= CHECKPOINT_DISABLE=1 TSX_DISABLE_CACHE=1 USD_UTC167_HOLD_NATIVE_TEST=1 USD_UTC167_SERVER_ZONE="$zone"
export DATABASE_URL="postgresql://usd_root@127.0.0.1:45044/usd_regional_staff_hold_utc167"
node - <<'JS'
const {Client}=require('pg');(async()=>{const c=new Client({connectionString:process.env.DATABASE_URL.replace(/\/usd_regional_staff_hold_utc167$/,'/postgres')});await c.connect();try{await c.query('CREATE DATABASE usd_regional_staff_hold_utc167')}finally{await c.end()}})().catch(error=>{console.error(error);process.exit(1)})
JS
./node_modules/.bin/prisma migrate deploy --config prisma7.config.ts > "$lab/migrate.log" 2>&1 || { tail -60 "$lab/migrate.log"; exit 1; }
node --experimental-vm-modules ./node_modules/jest/bin/jest.js --config ./test/jest-e2e.json --runInBand test/regional-staff-activation-hold-utc167.e2e-spec.ts
