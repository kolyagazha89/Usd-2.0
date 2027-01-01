// CI-only extension of the exact 183 synthetic rehearsal, never production.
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
const emptyDb='usd_national_title_ci_template',preparedDb='usd_country_sanction_title_test';
const expectedDb=env=>env.USD_NATIONAL_TITLE_PREPARED_CI_ONLY==='1'?preparedDb:emptyDb;
const priorInventory='85e265d45e59de8c4450c896128088769b1e2333cb61d644d9f06d4ced35bc8e';
const allowed=['20270101004000_country_sanction_title_retention'];
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
export function validateTitleUrl(raw,env=process.env){
 assert.equal(env.CI,'true','CI only');assert.equal(env.GITHUB_ACTIONS,'true','Actions CI only');assert.equal(env.USD_NATIONAL_TITLE_CI_ONLY,'1','explicit disposable opt-in required');assert.ok(!env.USD_VENUE_LAN_MODE,'no venue/mixed runtime');assert.ok(!env.USD_NATIONAL_TITLE_PREPARED_CI_ONLY||env.USD_NATIONAL_TITLE_PREPARED_CI_ONLY==='1','invalid prepared fixture mode');
 const u=new URL(raw);assert.equal(u.protocol,'postgresql:');assert.equal(u.hostname,'127.0.0.1');assert.ok(/^\d{1,5}$/.test(u.port)&&Number(u.port)>0&&Number(u.port)<=65535,'explicit port required');assert.equal(u.username,'postgres');assert.equal(u.pathname,'/'+expectedDb(env));assert.equal(u.search,'');assert.equal(u.hash,'');
 for(const key of ['PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGDATABASE','PGSSLMODE','PGTARGETSESSIONATTRS','PGREQUIRESSL','PGSSLROOTCERT','PGSSLCERT','PGSSLKEY','DIRECT_URL'])assert.ok(!env[key],`unsafe inherited ${key}`);
 return u;
}
export function verifyMigrationSuffix(migrations){
 assert.ok(Array.isArray(migrations)&&migrations.length===1,'unexpected migration suffix');
 let prev=-1;for(const m of migrations){const i=allowed.indexOf(m?.name);assert.ok(i>prev&&m.sha256==='7a3944a5261709ca3b9d98c36c49897780507362c87977e6c17fb89bc333c3e5','unexpected migration suffix');prev=i;}
 return migrations;
}
function readRegular(p){const s=fs.lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink(),'exact regular file required');return fs.readFileSync(p);}
export function readCandidateSource(root=backend){
 const dir=path.join(root,'prisma/migrations');const entries=fs.readdirSync(dir,{withFileTypes:true});const dirs=entries.filter(e=>e.isDirectory()).map(e=>e.name).sort();assert.equal(entries.length,dirs.length+1);assert.ok(entries.some(e=>e.name==='migration_lock.toml'&&e.isFile()));
 assert.equal(hash(readRegular(path.join(dir,'migration_lock.toml'))),'99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900');
 assert.equal(hash(readRegular(path.join(root,'prisma7.config.ts'))),'0b1f514d44e776296ba4a1d1fdb02752656486ff335497652f40f49e66392f8f');
 assert.equal(hash(readRegular(path.join(root,'prisma/schema.prisma'))),'8e7096fea22626fe9c2490c4f1138e7bfaed43ace73d3d572e0a4f00fe2dcc0a','schema changed despite SQL-only suffix');
 const migrations=dirs.map(name=>{assert.match(name,/^\d{14}_[a-z0-9_]+$/i);const p=path.join(dir,name);assert.deepEqual(fs.readdirSync(p),['migration.sql']);return {name,sha256:hash(readRegular(path.join(p,'migration.sql')))};});
 assert.equal(hash(JSON.stringify(migrations.slice(0,183))),priorInventory,'prior exact 183 inventory changed');
 verifyMigrationSuffix(migrations.slice(183));return migrations;
}
export function assertExactHistory(rows,migrations,prior=[]){
 assert.deepEqual(rows.map(({row,...x})=>x),migrations.map(({name,sha256})=>({migration_name:name,checksum:sha256,finished:true,not_rolled_back:true})),'migration history/checksum mismatch');
 assert.deepEqual(rows.slice(0,prior.length),prior,'prior migration history changed');
}
async function readHistory(c){return (await c.query('SELECT migration_name,checksum,finished_at IS NOT NULL finished,rolled_back_at IS NULL not_rolled_back,to_jsonb(m) row FROM public."_prisma_migrations" m ORDER BY migration_name')).rows;}
async function verify(c,url){
 const {rows:[s]}=await c.query("SELECT current_database() db,current_user username,current_schema() schema,current_setting('server_version_num')::int version,current_setting('TimeZone') zone,current_setting('statement_timeout') timeout,inet_server_addr()::text addr,inet_server_port() port");
 assert.equal(s.db,expectedDb(process.env),'unexpected database');assert.equal(s.username,'postgres','unexpected database user');assert.equal(s.schema,'public','unexpected schema');assert.ok(s.version>=180000&&s.version<190000,'PG18 only');assert.equal(s.zone,'UTC','unexpected timezone');assert.equal(s.timeout,'0','unexpected session timeout');assert.ok(validServiceSocket(s.addr,s.port,url),'unexpected dedicated service socket');await awaitExclusiveDatabase(c);
}
export async function run(){
 const url=validateTitleUrl(process.env.DATABASE_URL);assert.equal(process.argv.length,2,'no CLI override accepted');const source=readCandidateSource();
 const require=createRequire(import.meta.url);const {Client}=require('pg');const c=new Client({connectionString:url.toString()});
 let phase='initial session',staged;
 try{
  await c.connect();await verify(c,url);phase='empty business fixture and history';
  const {rows:[counts]}=await c.query('SELECT (SELECT count(*)::int FROM public."User") users,(SELECT count(*)::int FROM public."Stage") stages,(SELECT count(*)::int FROM public."Season") seasons,(SELECT count(*)::int FROM public."Participant") participants,(SELECT count(*)::int FROM public."Registration") registrations,(SELECT count(*)::int FROM public."Result") results,(SELECT count(*)::int FROM public."Record") records,(SELECT count(*)::int FROM public."SeasonClassification") titles,(SELECT count(*)::int FROM public."SeasonClassificationEntry") entries,(SELECT count(*)::int FROM public."Disqualification") bans');
  if(expectedDb(process.env)===preparedDb){
   assert.deepEqual(counts,{users:1,stages:7,seasons:8,participants:31,registrations:0,results:0,records:0,titles:4,entries:4,bans:1},'exact prepared synthetic fixture required');
   const {rows:[markers]}=await c.query(`SELECT EXISTS(SELECT 1 FROM public."User" WHERE id='title-fixture-admin' AND email='fixture-title@example.invalid') AS actor, EXISTS(SELECT 1 FROM public."Disqualification" WHERE id='legacy-active-ban' AND "participantId"='revoke-athlete' AND status='ACTIVE' AND scope='FORMAT') AS ban, EXISTS(SELECT 1 FROM public."SeasonClassificationEntry" e JOIN public."SeasonClassification" sc ON sc.id=e."classificationId" WHERE sc.id='published-revoke' AND e."participantId"='revoke-athlete' AND sc."publishedAt" IS NOT NULL) AS title`);
   assert.deepEqual(markers,{actor:true,ban:true,title:true},'prepared synthetic marker mismatch');
  }else assert.deepEqual(counts,{users:0,stages:0,seasons:0,participants:0,registrations:0,results:0,records:0,titles:0,entries:0,bans:0},'fresh synthetic clone required');
  let prior=await readHistory(c);assertExactHistory(prior,source.slice(0,183));
  const {rows:[lock]}=await c.query('SELECT pg_try_advisory_lock(193862,184) acquired');assert.equal(lock.acquired,true,'already running');
  phase='create fresh staged source';
  staged=fs.mkdtempSync(path.join(os.tmpdir(),'usd-ci-title-'));fs.mkdirSync(path.join(staged,'prisma/migrations'),{recursive:true});fs.symlinkSync(path.join(backend,'node_modules'),path.join(staged,'node_modules'),'dir');
  const companionPins={
   'prisma/schema.prisma':'8e7096fea22626fe9c2490c4f1138e7bfaed43ace73d3d572e0a4f00fe2dcc0a',
   'prisma7.config.ts':'0b1f514d44e776296ba4a1d1fdb02752656486ff335497652f40f49e66392f8f',
   'prisma/migrations/migration_lock.toml':'99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900',
  };
  for(const [name,pin] of Object.entries(companionPins)){
   const bytes=readRegular(path.join(backend,name));assert.equal(hash(bytes),pin,'companion source changed after inventory');
   fs.writeFileSync(path.join(staged,name),bytes,{flag:'wx',mode:0o600});
  }
  const child=Object.fromEntries(Object.entries(process.env).filter(([k])=>!(/^PG/i.test(k)||/^DATABASE_URL$/i.test(k)||/^DIRECT_URL$/i.test(k))));child.DATABASE_URL=url.toString();
  // Title retention only after exact 183 history. Verify history after the append.
  for(let n=184;n<=source.length;n++){
   phase=`stage ${n} source and exclusive session`;await verify(c,url);
   for(const row of source.slice(n===184?0:n-1,n)){const p=path.join(staged,'prisma/migrations',row.name);const bytes=readRegular(path.join(backend,'prisma/migrations',row.name,'migration.sql'));assert.equal(hash(bytes),row.sha256,'source changed after inventory');fs.mkdirSync(p);fs.writeFileSync(path.join(p,'migration.sql'),bytes,{flag:'wx',mode:0o600});}
   phase=`apply ordered ${n}`;
   const result=spawnSync(process.execPath,[path.join(backend,'node_modules/prisma/build/index.js'),'migrate','deploy','--config',path.join(staged,'prisma7.config.ts')],{cwd:staged,env:child,stdio:['ignore','inherit','inherit'],timeout:180000});assert.equal(result.error,undefined,'migration process failed');assert.equal(result.status,0,'migration process failed');
   phase=`verify exact ordered ${n} history`;await verify(c,url);const rows=await readHistory(c);assertExactHistory(rows,source.slice(0,n),prior);prior=rows;
   console.log(`PASS CI-only ordered writer phase ${n}, exact history ${hash(JSON.stringify(source.slice(0,n)))}`);
  }
  console.log(`PASS CI-only writer migration sequence ${source.length}, prior 183 exact and unchanged; candidate inventory ${hash(JSON.stringify(source))}`);
 }catch(e){console.error(`CI-only title retention checkpoint failed: ${phase}`);throw e;}finally{if(staged)fs.rmSync(staged,{recursive:true,force:true});await c.end();}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)run().catch(e=>{console.error('CI-only title retention rehearsal refused or failed:',typeof e?.code==='string'&&/^[A-Z0-9_]{2,40}$/.test(e.code)?e.code:'ERROR');process.exitCode=1;});
