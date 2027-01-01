// CI-only extension of the exact 179 synthetic rehearsal, never production.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {awaitExclusiveDatabase,validServiceSocket} from './ci-ordered179-migrate.mjs';
const backend=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dbName='usd_national_writers_ci_template';
const priorInventory='dbe5189ec008929ffef6b4dd3c7c627a4a3e7973ff0b54b8dbd57aa2da3d0121';
const allowed=['20270101000000_country_second_official_protocol_publication','20270101001000_country_national_fee_mutation'];
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
export function validateWritersUrl(raw,env=process.env){
 assert.equal(env.CI,'true','CI only');assert.equal(env.GITHUB_ACTIONS,'true','Actions CI only');assert.equal(env.USD_NATIONAL_WRITERS_CI_ONLY,'1','explicit disposable opt-in required');assert.ok(!env.USD_VENUE_LAN_MODE,'no venue/mixed runtime');
 const u=new URL(raw);assert.equal(u.protocol,'postgresql:');assert.equal(u.hostname,'127.0.0.1');assert.ok(/^\d{1,5}$/.test(u.port)&&Number(u.port)>0&&Number(u.port)<=65535,'explicit port required');assert.equal(u.username,'postgres');assert.equal(u.pathname,'/'+dbName);assert.equal(u.search,'');assert.equal(u.hash,'');
 for(const key of ['PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGDATABASE','PGSSLMODE','PGTARGETSESSIONATTRS','PGREQUIRESSL','PGSSLROOTCERT','PGSSLCERT','PGSSLKEY','DIRECT_URL'])assert.ok(!env[key],`unsafe inherited ${key}`);
 return u;
}
export function verifyMigrationSuffix(migrations){
 assert.ok(Array.isArray(migrations)&&migrations.length>=1&&migrations.length<=2,'unexpected migration suffix');
 let prev=-1;for(const m of migrations){const i=allowed.indexOf(m?.name);assert.ok(i>prev&&/^[a-f0-9]{64}$/.test(m.sha256),'unexpected migration suffix');prev=i;}
 return migrations;
}
function readRegular(p){const s=fs.lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink(),'exact regular file required');return fs.readFileSync(p);}
export function readCandidateSource(root=backend){
 const dir=path.join(root,'prisma/migrations');const entries=fs.readdirSync(dir,{withFileTypes:true});const dirs=entries.filter(e=>e.isDirectory()).map(e=>e.name).sort();assert.equal(entries.length,dirs.length+1);assert.ok(entries.some(e=>e.name==='migration_lock.toml'&&e.isFile()));
 assert.equal(hash(readRegular(path.join(dir,'migration_lock.toml'))),'99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900');
 assert.equal(hash(readRegular(path.join(root,'prisma7.config.ts'))),'0b1f514d44e776296ba4a1d1fdb02752656486ff335497652f40f49e66392f8f');
 readRegular(path.join(root,'prisma/schema.prisma'));
 const migrations=dirs.map(name=>{assert.match(name,/^\d{14}_[a-z0-9_]+$/i);const p=path.join(dir,name);assert.deepEqual(fs.readdirSync(p),['migration.sql']);return {name,sha256:hash(readRegular(path.join(p,'migration.sql')))};});
 assert.equal(hash(JSON.stringify(migrations.slice(0,179))),priorInventory,'prior exact 179 inventory changed');
 verifyMigrationSuffix(migrations.slice(179));return migrations;
}
export function assertExactHistory(rows,migrations,prior=[]){
 assert.deepEqual(rows.map(({row,...x})=>x),migrations.map(({name,sha256})=>({migration_name:name,checksum:sha256,finished:true,not_rolled_back:true})),'migration history/checksum mismatch');
 assert.deepEqual(rows.slice(0,prior.length),prior,'prior migration history changed');
}
async function readHistory(c){return (await c.query('SELECT migration_name,checksum,finished_at IS NOT NULL finished,rolled_back_at IS NULL not_rolled_back,to_jsonb(m) row FROM public."_prisma_migrations" m ORDER BY migration_name')).rows;}
async function verify(c,url){
 const {rows:[s]}=await c.query("SELECT current_database() db,current_user username,current_schema() schema,current_setting('server_version_num')::int version,current_setting('TimeZone') zone,current_setting('statement_timeout') timeout,inet_server_addr()::text addr,inet_server_port() port");
 assert.equal(s.db,dbName,'unexpected database');assert.equal(s.username,'postgres','unexpected database user');assert.equal(s.schema,'public','unexpected schema');assert.ok(s.version>=180000&&s.version<190000,'PG18 only');assert.equal(s.zone,'UTC','unexpected timezone');assert.equal(s.timeout,'0','unexpected session timeout');assert.ok(validServiceSocket(s.addr,s.port,url),'unexpected dedicated service socket');await awaitExclusiveDatabase(c);
}
export async function run(){
 const url=validateWritersUrl(process.env.DATABASE_URL);assert.equal(process.argv.length,2,'no CLI override accepted');const source=readCandidateSource();
 const require=createRequire(import.meta.url);const {Client}=require('pg');const c=new Client({connectionString:url.toString()});
 let phase='initial session',staged;
 try{
  await c.connect();await verify(c,url);phase='empty business fixture and history';
  const {rows:[counts]}=await c.query('SELECT (SELECT count(*)::int FROM public."User") users,(SELECT count(*)::int FROM public."Stage") stages,(SELECT count(*)::int FROM public."Registration") registrations');assert.deepEqual(counts,{users:0,stages:0,registrations:0},'fresh synthetic clone required');
  let prior=await readHistory(c);assertExactHistory(prior,source.slice(0,179));
  const {rows:[lock]}=await c.query('SELECT pg_try_advisory_lock(193862,181) acquired');assert.equal(lock.acquired,true,'already running');
  phase='create fresh staged source';
  staged=fs.mkdtempSync(path.join(os.tmpdir(),'usd-ci-writers-'));fs.mkdirSync(path.join(staged,'prisma/migrations'),{recursive:true});fs.symlinkSync(path.join(backend,'node_modules'),path.join(staged,'node_modules'),'dir');
  for(const name of ['prisma/schema.prisma','prisma7.config.ts','prisma/migrations/migration_lock.toml'])fs.writeFileSync(path.join(staged,name),readRegular(path.join(backend,name)),{flag:'wx',mode:0o600});
  const child=Object.fromEntries(Object.entries(process.env).filter(([k])=>!(/^PG/i.test(k)||/^DATABASE_URL$/i.test(k)||/^DIRECT_URL$/i.test(k))));child.DATABASE_URL=url.toString();
  // The actual repeat migration must precede the fee migration in any combined
  // release. Verify the complete immutable history after EACH append.
  for(let n=180;n<=source.length;n++){
   phase=`stage ${n} source and exclusive session`;await verify(c,url);
   for(const row of source.slice(n===180?0:n-1,n)){const p=path.join(staged,'prisma/migrations',row.name);const bytes=readRegular(path.join(backend,'prisma/migrations',row.name,'migration.sql'));assert.equal(hash(bytes),row.sha256,'source changed after inventory');fs.mkdirSync(p);fs.writeFileSync(path.join(p,'migration.sql'),bytes,{flag:'wx',mode:0o600});}
   phase=`apply ordered ${n}`;
   const result=spawnSync(process.execPath,[path.join(backend,'node_modules/prisma/build/index.js'),'migrate','deploy','--config',path.join(staged,'prisma7.config.ts')],{cwd:staged,env:child,stdio:['ignore','inherit','inherit'],timeout:180000});assert.equal(result.error,undefined,'migration process failed');assert.equal(result.status,0,'migration process failed');
   phase=`verify exact ordered ${n} history`;await verify(c,url);const rows=await readHistory(c);assertExactHistory(rows,source.slice(0,n),prior);prior=rows;
   console.log(`PASS CI-only ordered writer phase ${n}, exact history ${hash(JSON.stringify(source.slice(0,n)))}`);
  }
  console.log(`PASS CI-only writer migration sequence ${source.length}, prior 179 exact and unchanged; candidate inventory ${hash(JSON.stringify(source))}`);
 }catch(e){console.error(`CI-only writers checkpoint failed: ${phase}`);throw e;}finally{if(staged)fs.rmSync(staged,{recursive:true,force:true});await c.end();}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)run().catch(e=>{console.error('CI-only writers rehearsal refused or failed:',typeof e?.code==='string'&&/^[A-Z0-9_]{2,40}$/.test(e.code)?e.code:'ERROR');process.exitCode=1;});
