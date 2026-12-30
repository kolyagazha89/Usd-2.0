// Standalone PostgreSQL 18 integration proof. Never use a real database.
import {assertExactUtc167History} from './fixtures/assert-utc167-history.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {PrismaService} from '../src/prisma/prisma.service';
import {PrismaService as PreviousPrismaService} from './fixtures/prisma-service-before-utc';
const base=new URL(process.env.DATABASE_URL??'');
const serverZone=process.env.USD_PRISMA_UTC_EXPECT_SERVER_ZONE;
assert.ok(serverZone==='UTC'||serverZone==='Europe/Paris');
if(!['postgresql:','postgres:'].includes(base.protocol)||base.hostname!=='127.0.0.1'||base.pathname!=='/usd_prisma_utc_pool_test'||base.search||base.hash||process.env.USD_PRISMA_UTC_NATIVE_TEST!=='1')throw Error('Explicit empty disposable loopback PG18 required');
const sock=process.env.USD_PRISMA_UTC_TEST_SOCKET??'';
const rootCert=process.env.USD_PRISMA_UTC_TEST_ROOT_CERT??'';
if(!sock?.startsWith('/tmp/usd-prisma-utc-native.')||!rootCert?.startsWith('/tmp/usd-prisma-utc-native.'))throw Error('Disposable certificate and socket paths required');
const raw=new Client({connectionString:base.toString()});
type Disconnectable={$disconnect():Promise<void>};
const services:Disconnectable[]=[];
const instant='2026-12-30T23:30:45.123Z';
const dt=new Date(instant);
const make=<T extends Disconnectable>(url:URL,Service:new()=>T):T=>{const saved=process.env.DATABASE_URL;try{process.env.DATABASE_URL=url.toString();const db=new Service();services.push(db);return db;}finally{if(saved===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=saved;}};
const nativeIso=async(id:string)=>(await raw.query(`SELECT to_char("updatedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS iso FROM "Role" WHERE id=$1`,[id])).rows[0].iso as string;
const nativeVerified=async(id:string)=>(await raw.query(`SELECT to_char("emailVerifiedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS iso FROM "User" WHERE id=$1`,[id])).rows[0].iso as string;
const queryZone=(db:{$queryRaw<T>(query:TemplateStringsArray,...values:unknown[]):Promise<T>})=>db.$queryRaw<{zone:string;pid:number;path:string;app:string;timeout:string}[]>`SELECT current_setting('TimeZone') AS zone,pg_backend_pid() AS pid,current_setting('search_path') AS path,current_setting('application_name') AS app,current_setting('statement_timeout') AS timeout`;
async function main(){
 await raw.connect();
 const native=(await raw.query(`SELECT current_setting('server_version_num') AS version,(SELECT count(*) FROM "User")::int users,(SELECT count(*) FROM "Role")::int roles,(SELECT count(*) FROM "Stage")::int stages,(SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int migrations,(SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int unfinished`)).rows[0];
 assert.ok(String(native.version).startsWith('18'));assert.equal(native.users,0);assert.equal(native.stages,0);assert.equal(native.migrations,167);await assertExactUtc167History(raw);assert.equal(native.unfinished,0);
 const actualServerZone=(await raw.query("SELECT current_setting('TimeZone') AS zone")).rows[0].zone;assert.equal(actualServerZone,serverZone);
 const defaultService=make(base,PrismaService);await defaultService.onModuleInit();assert.equal((await queryZone(defaultService))[0].zone,'UTC');await defaultService.$disconnect();
 console.log('PASS NEW: default server timezone '+serverZone+' initialized to UTC without URL options');
 const configured=new URL(base);configured.searchParams.set('options','-c timezone=Europe/Paris -c search_path=public,pg_catalog -c statement_timeout=7777 -c application_name=usd_utc_fixture');configured.searchParams.set('sslmode','disable');
 const old=make(configured,PreviousPrismaService);await old.$connect();const oldSettings=(await queryZone(old))[0];assert.equal(oldSettings.zone,'Europe/Paris');
 const oldRow=await old.role.create({data:{id:'old-shifted',key:'old-shifted',name:'Synthetic old',updatedAt:dt}});assert.equal(oldRow.updatedAt.toISOString(),instant);assert.notEqual(await nativeIso(oldRow.id),instant);assert.equal(await nativeIso(oldRow.id),'2026-12-30T22:30:45.123Z');
 await raw.query(`UPDATE "Role" SET "updatedAt"=$2::timestamptz WHERE id=$1`,[oldRow.id,instant]);assert.equal(await nativeIso(oldRow.id),instant);assert.equal((await old.role.findUniqueOrThrow({where:{id:oldRow.id}})).updatedAt.toISOString(),'2026-12-31T00:30:45.123Z');
 console.log('PASS OLD RED DEMO: exact unmodified PrismaService under explicit Paris options writes UTC instant one hour early and reads native UTC row one hour late');
 const fixed=make(configured,PrismaService);await fixed.onModuleInit();
 const first=(await queryZone(fixed))[0];assert.deepEqual({zone:first.zone,path:first.path,app:first.app,timeout:first.timeout},{zone:'UTC',path:oldSettings.path,app:oldSettings.app,timeout:oldSettings.timeout});
 // Actual source uses Date scalar and native timestamptz; do not rely on a
 // client read-after-write alone. Test 4 distinct simultaneous pool clients.
 const size=4;let joined=0;let release!:()=>void;const all=new Promise<void>(r=>{release=r;});
 const pids=await Promise.all(Array.from({length:size},(_,i)=>fixed.$transaction(async tx=>{
  const [settings]=await tx.$queryRaw<{zone:string;pid:number;path:string;app:string;timeout:string}[]>`SELECT current_setting('TimeZone') AS zone,pg_backend_pid() AS pid,current_setting('search_path') AS path,current_setting('application_name') AS app,current_setting('statement_timeout') AS timeout`;
  assert.deepEqual({zone:settings.zone,path:settings.path,app:settings.app,timeout:settings.timeout},{zone:'UTC',path:first.path,app:first.app,timeout:first.timeout});
  if(++joined===size)release();await all;
  const id='pool-'+i;const r=await tx.role.create({data:{id,key:id,name:'Synthetic',updatedAt:dt}});
  assert.equal(r.updatedAt.toISOString(),instant);
  const u=await tx.user.create({data:{id,email:id+'@utc-fixture.invalid',passwordHash:'not-real',emailVerifiedAt:dt}});assert.equal(u.emailVerifiedAt?.toISOString(),instant);
  // Date bind and literal with offset should agree in the patched session.
  const [bound]=await tx.$queryRaw<{instant:Date;literal:Date;timestamps:Date[]}[]>`SELECT ${dt}::timestamptz AS instant,'2026-12-31T00:30:45.123+01:00'::timestamptz AS literal,ARRAY['2026-12-30T23:30:45.123Z'::timestamptz,'2026-12-31T00:30:45.123+01:00'::timestamptz] AS timestamps`;
  assert.equal(bound.instant.toISOString(),instant);assert.equal(bound.literal.toISOString(),instant);assert.deepEqual(bound.timestamps.map(x=>x.toISOString()),[instant,instant]);
  return settings.pid;
 },{maxWait:8000,timeout:15000})));
 assert.equal(new Set(pids).size,size);for(let i=0;i<size;i++){assert.equal(await nativeIso('pool-'+i),instant);assert.equal(await nativeVerified('pool-'+i),instant);}
 await fixed.$executeRaw`UPDATE "Role" SET "updatedAt"=${dt}::timestamptz WHERE id='old-shifted'`;assert.equal(await nativeIso('old-shifted'),instant);
 assert.equal((await fixed.role.findUniqueOrThrow({where:{id:'old-shifted'}})).updatedAt.toISOString(),instant);
 console.log('PASS NEW: 4 distinct concurrent physical Prisma pool sessions, Role/User Date writes and raw explicit timestamptz/array reads, independent native truth; URL search_path/application_name/statement_timeout preserved');
 // Local transaction timezone changes remain local; production code has only
 // SET LOCAL UTC, but this adversarial fixture proves restoration correctly.
 await fixed.$transaction(async tx=>{await tx.$queryRaw`SELECT pg_catalog.set_config('TimeZone','America/New_York',true)`;const [r]=await tx.$queryRaw<{zone:string}[]>`SELECT current_setting('TimeZone') AS zone`;assert.equal(r.zone,'America/New_York');});
 const afterLocal=(await queryZone(fixed))[0];assert.equal(afterLocal.zone,'UTC');
 const [oldDay]=await old.$queryRaw<{implicit:string;utc:string;moscow:string}[]>`SELECT ('2026-12-30T23:30:00Z'::timestamptz)::date::text AS implicit,('2026-12-30T23:30:00Z'::timestamptz AT TIME ZONE 'UTC')::date::text AS utc,('2026-12-30T23:30:00Z'::timestamptz AT TIME ZONE 'Europe/Moscow')::date::text AS moscow`;
 const [newDay]=await fixed.$queryRaw<{implicit:string;utc:string;moscow:string;todayMatchesUtc:boolean}[]>`SELECT ('2026-12-30T23:30:00Z'::timestamptz)::date::text AS implicit,('2026-12-30T23:30:00Z'::timestamptz AT TIME ZONE 'UTC')::date::text AS utc,('2026-12-30T23:30:00Z'::timestamptz AT TIME ZONE 'Europe/Moscow')::date::text AS moscow,(CURRENT_DATE=(now() AT TIME ZONE 'UTC')::date) AS "todayMatchesUtc"`;
 assert.deepEqual(oldDay,{implicit:'2026-12-31',utc:'2026-12-30',moscow:'2026-12-31'});assert.deepEqual(newDay,{implicit:'2026-12-30',utc:'2026-12-30',moscow:'2026-12-31',todayMatchesUtc:true});
 await fixed.$disconnect();await fixed.$connect();assert.equal((await queryZone(fixed))[0].zone,'UTC');
 console.log('PASS NEW: SET LOCAL restored, disconnect/reconnect reinitializes, session-relative civil date changes intentionally but explicit Moscow and UTC reports remain invariant');
 // onConnect is a physical-connection initializer, not an every-query reset.
 // A rogue future session-level SET can still poison a pooled session: prove
 // this boundary rather than claiming impossible persistent invariance.
 const poisoned=make(base,PrismaService);const beforePoison=(await queryZone(poisoned))[0];await poisoned.$queryRaw`SELECT pg_catalog.set_config('TimeZone','America/New_York',false)`;
 const afterPoison=(await queryZone(poisoned))[0];assert.equal(afterPoison.pid,beforePoison.pid);assert.equal(afterPoison.zone,'America/New_York');await poisoned.$disconnect();
 console.log('PASS LIMIT: session-level SET can poison physical connection; only current reviewed LOCAL setters are safe; do not allow unreviewed persistent setters/pooler modes');
 // Server/PGOPTIONS alone, with no URL options. No secrets/logged URLs.
 const previousOptions=process.env.PGOPTIONS;let envDb:PrismaService|undefined;
 try{process.env.PGOPTIONS='-c timezone=Asia/Almaty -c application_name=usd_env_fixture';envDb=make(base,PrismaService);const p=(await queryZone(envDb))[0];assert.equal(p.zone,'UTC');assert.equal(p.app,'usd_env_fixture');}finally{await envDb?.$disconnect();if(previousOptions===undefined)delete process.env.PGOPTIONS;else process.env.PGOPTIONS=previousOptions;}
 // Deliberately test percent-escaped SCRAM password and verified local TLS,
 // with exact pg parser behavior (SSL must actually be active). Synthetic role.
 await raw.query(`CREATE ROLE utc_probe_user LOGIN PASSWORD 'fixture:@/?%+'`);
 await raw.query('GRANT USAGE ON SCHEMA public TO utc_probe_user');
 const tls=new URL(configured);tls.username='utc_probe_user';tls.password=encodeURIComponent('fixture:@/?%+');tls.searchParams.set('sslmode','verify-full');tls.searchParams.set('sslrootcert',rootCert);
 const secure=make(tls,PrismaService);await secure.$connect();const [tlsInfo]=await secure.$queryRaw<{zone:string;role:string;ssl:boolean}[]>`SELECT current_setting('TimeZone') AS zone,current_user AS role,(SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid=pg_backend_pid()) AS ssl`;
 assert.deepEqual(tlsInfo,{zone:'UTC',role:'utc_probe_user',ssl:true});
 // This execution sandbox denies creation of Unix socket files. Do not
 // bypass it; prove only normal pg URL parsing and preserve the original
 // connection string in the production config. Real socket transport HOLD.
 const socketUrl=new URL(configured);socketUrl.searchParams.set('host',sock);
 const parsedSocket=new Client({connectionString:socketUrl.toString()}) as unknown as {connectionParameters:{host:string;options:string;database:string;ssl:unknown}};
 assert.deepEqual({host:parsedSocket.connectionParameters.host,options:parsedSocket.connectionParameters.options,database:parsedSocket.connectionParameters.database,ssl:parsedSocket.connectionParameters.ssl},{host:sock,options:configured.searchParams.get('options'),database:'usd_prisma_utc_pool_test',ssl:false});
 console.log('PASS NEW: non-UTC PGOPTIONS overridden only for TimeZone; real percent-escaped SCRAM credentials and verified TLS; unchanged UNIX socket parameters parse (transport not allowed by sandbox)');
 // The hook is awaited before checkout and failure must prevent any query.
 // Remove set_config execute only in this isolated DB and reconnect using
 // the restricted synthetic login; no application query can previously run.
 await secure.$disconnect();await raw.query('REVOKE EXECUTE ON FUNCTION pg_catalog.set_config(text,text,boolean) FROM PUBLIC');
 try{const failed=make(tls,PrismaService);await assert.rejects(failed.$queryRaw`SELECT 1`);}finally{await raw.query('GRANT EXECUTE ON FUNCTION pg_catalog.set_config(text,text,boolean) TO PUBLIC');}
 console.log('PASS NEW: actual denied initializer prevents Prisma query checkout (fail closed)');
}
main().catch(e=>{console.error(e instanceof Error?{name:e.name,message:e.message?.replace(/postgres(?:ql)?:\/\/[^\s]+/g,'[redacted]')}:e);process.exitCode=1;}).finally(async()=>{await Promise.allSettled([...services.map(db=>db.$disconnect()),raw.end()]);});
