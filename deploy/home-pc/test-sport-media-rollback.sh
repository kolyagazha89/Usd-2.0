#!/usr/bin/env bash
# Synthetic data only. Uses actual predecessor API code/Prisma client.
# On Ubuntu the operator may call this under the normal deployment flock.
set -Eeuo pipefail
umask 077
[[ $# == 2 ]] || { echo 'Usage: test-sport-media-rollback.sh OLD_API_IMAGE NEW_MIGRATION_IMAGE' >&2; exit 2; }
old="$1"; new="$2"
docker image inspect "$old" "$new" >/dev/null
available="$(awk '/MemAvailable:/ {print int($2/1024)}' /proc/meminfo)"
[[ "$available" =~ ^[0-9]+$ && "$available" -ge 1536 ]] || { echo 'Insufficient memory for isolated rollback test' >&2; exit 1; }
network="usd-sport-rollback-$(openssl rand -hex 8)"
db="$network-db"
volume="$network-data"
password="$(openssl rand -hex 24)"
url="postgresql://usd:$password@$db:5432/usd?schema=public"
network_created=0
volume_created=0
container_created=0
cleanup() {
  local status=$? failed=0
  trap - EXIT
  if [[ "$container_created" == 1 ]] && ! docker rm -f "$db" >/dev/null 2>&1; then failed=1; fi
  if [[ "$volume_created" == 1 ]] && ! docker volume rm "$volume" >/dev/null 2>&1; then failed=1; fi
  if [[ "$network_created" == 1 ]] && ! docker network rm "$network" >/dev/null 2>&1; then failed=1; fi
  if [[ "$failed" == 1 ]]; then
    echo 'Rollback fixture cleanup failed' >&2
    exit 1
  fi
  if [[ "$status" == 0 ]]; then echo 'PASS: predecessor media client and library compatible; private proofs retained and isolated; fixture removed'; fi
  exit "$status"
}
trap cleanup EXIT
if docker volume inspect "$volume" >/dev/null 2>&1 || docker network inspect "$network" >/dev/null 2>&1; then
  echo 'Fixture name already exists' >&2; exit 1
fi
docker network create --internal "$network" >/dev/null
network_created=1
docker volume create "$volume" >/dev/null
volume_created=1
docker run --pull never -d --name "$db" --network "$network" \
  --memory=512m --memory-swap=512m \
  --mount "type=volume,source=$volume,target=/var/lib/postgresql" \
  -e POSTGRES_USER=usd -e POSTGRES_DB=usd -e POSTGRES_PASSWORD="$password" \
  postgres:18-alpine >/dev/null
container_created=1
ready=0
for attempt in $(seq 1 60); do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U usd -d usd >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
[[ "$ready" == 1 ]]
# Rehearse the same migration transition as a real upgrade.
docker run --rm --pull never --network "$network" --memory=512m --memory-swap=512m \
  -e DATABASE_URL="$url" --entrypoint npx "$old" prisma migrate deploy
docker run --rm --pull never --network "$network" --memory=512m --memory-swap=512m \
  -e DATABASE_URL="$url" --entrypoint npx "$new" prisma migrate deploy
docker exec -i "$db" psql -X -v ON_ERROR_STOP=1 -U usd -d usd <<'SQL'
INSERT INTO "User" (id,email,"passwordHash","updatedAt")
VALUES ('rollback-owner','rollback-owner@example.invalid','synthetic',now()),
       ('rollback-orphan','rollback-orphan@example.invalid','synthetic',now());
INSERT INTO "MediaUpload" (id,"userId","targetType","targetId","objectKey","contentType","tokenHash","expiresAt","completedAt")
VALUES ('rollback-photo','rollback-owner','CAR_PHOTO','synthetic-car','usd/cars/synthetic/photo','image/jpeg','synthetic-photo-token',now(),now());
INSERT INTO "ExternalAchievementProofUpload" (id,"userId","objectKey","contentType","tokenHash","expiresAt","completedAt")
VALUES ('rollback-proof','rollback-owner','usd/private-achievements/synthetic-proof','application/pdf','synthetic-proof-token',now(),now()),
       ('rollback-deleted-owner-proof','rollback-orphan','usd/private-achievements/synthetic-orphan','application/pdf','synthetic-orphan-token',now(),now());
DO $$
BEGIN
  IF (SELECT array_agg(enumlabel::text ORDER BY enumsortorder) FROM pg_enum
      WHERE enumtypid = '"MediaTargetType"'::regtype) <>
      ARRAY['PARTICIPANT_PHOTO','CAR_PHOTO','SITE_ASSET']::text[] THEN
    RAISE EXCEPTION 'Legacy MediaTargetType enum changed';
  END IF;
END $$;
SQL
docker run --rm -i --pull never --network "$network" --memory=512m --memory-swap=512m \
  -e DATABASE_URL="$url" --entrypoint node "$old" <<'JS'
require('reflect-metadata');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const find=pattern=>{
  const paths=execFileSync('find',['/app/dist','-path',pattern],{encoding:'utf8'}).trim().split('\n');
  assert.equal(paths.length,1);
  assert.ok(paths[0].startsWith('/app/dist/'));
  return paths[0];
};
const {PrismaClient}=require(find('*/generated/prisma/client.js'));
const {PrismaPg}=require('@prisma/adapter-pg');
const {MediaService}=require(find('*/media/media.service.js'));
const db=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL})});
(async()=>{
  const rows=await db.mediaUpload.findMany({
    where:{completedAt:{not:null}},
    select:{id:true,targetType:true,targetId:true,contentType:true,completedAt:true,createdAt:true,objectKey:true}
  });
  assert.deepEqual(rows.map(row=>[row.id,row.targetType]),[['rollback-photo','CAR_PHOTO']]);
  const library=await new MediaService(db).listMediaLibrary('ADMIN');
  assert.deepEqual(library.items.map(row=>[row.id,row.targetType]),[['rollback-photo','CAR_PHOTO']]);
  // Older API may delete an account during a rollback. A nullable FK keeps
  // the private object's cleanup receipt, without retaining its owner ID.
  await db.user.delete({where:{id:'rollback-orphan'}});
  const proofs=await db.$queryRaw`SELECT id, "userId" FROM "ExternalAchievementProofUpload" ORDER BY id`;
  assert.deepEqual(proofs,[
    {id:'rollback-deleted-owner-proof',userId:null},
    {id:'rollback-proof',userId:'rollback-owner'},
  ]);
  console.log('PASS: actual old Prisma and MediaService read ordinary media only');
})().catch(err=>{console.error(err.message);process.exitCode=1;}).finally(()=>db.$disconnect());
JS
