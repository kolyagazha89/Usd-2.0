// CI-only extension of the exact 188 synthetic rehearsal, never production.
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
const dbName='usd_national_sanction_alias189_ci_template';
const preparedDb='usd_country_sanction_alias_test';
function expectedDb(env){const v=env.USD_NATIONAL_SANCTION_ALIAS189_PREPARED_CI_ONLY;assert.ok(v===undefined||v==='1','invalid prepared fixture mode');return v==='1'?preparedDb:dbName;}
const priorInventory='986a705fc87e0623bd0dfc7e283170e833508ea141fc1a9e73860e9c3b1882f0';
const allowed=[{name:'20270101009000_country_sanction_result_alias_guard',sha256:'fceb0fc5abbb617d3372c996064982c05d6194d6443d04d73899d2031c4dda6a'}];
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
export function validateSanctionAlias189Url(raw,env=process.env){
 assert.equal(env.CI,'true','CI only');assert.equal(env.GITHUB_ACTIONS,'true','Actions CI only');assert.equal(env.USD_NATIONAL_SANCTION_ALIAS189_CI_ONLY,'1','explicit disposable opt-in required');assert.ok(!env.USD_VENUE_LAN_MODE,'no venue/mixed runtime');
 const u=new URL(raw);assert.equal(u.protocol,'postgresql:');assert.equal(u.hostname,'127.0.0.1');assert.ok(/^\d{1,5}$/.test(u.port)&&Number(u.port)>0&&Number(u.port)<=65535,'explicit port required');assert.equal(u.username,'postgres');assert.equal(u.pathname,'/'+expectedDb(env));assert.equal(u.search,'');assert.equal(u.hash,'');
 for(const key of ['PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGDATABASE','PGSSLMODE','PGTARGETSESSIONATTRS','PGREQUIRESSL','PGSSLROOTCERT','PGSSLCERT','PGSSLKEY','DIRECT_URL','NODE_OPTIONS','DOTENV_CONFIG_PATH','PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK'])assert.ok(!env[key],`unsafe inherited ${key}`);
 return u;
}
export function verifyMigrationSuffix(migrations){
 assert.deepEqual(migrations,allowed,'unexpected exact ordered migration suffix');
 return migrations;
}
function readRegular(p){const s=fs.lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink(),'exact regular file required');return fs.readFileSync(p);}
export function readCandidateSource(root=backend){
 const dir=path.join(root,'prisma/migrations');const entries=fs.readdirSync(dir,{withFileTypes:true});const dirs=entries.filter(e=>e.isDirectory()).map(e=>e.name).sort();assert.equal(entries.length,dirs.length+1);assert.ok(entries.some(e=>e.name==='migration_lock.toml'&&e.isFile()));
 assert.equal(hash(readRegular(path.join(dir,'migration_lock.toml'))),'99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900');
 assert.equal(hash(readRegular(path.join(root,'prisma7.config.ts'))),'0b1f514d44e776296ba4a1d1fdb02752656486ff335497652f40f49e66392f8f');
 assert.equal(hash(readRegular(path.join(root,'prisma/schema.prisma'))),'0dd944147045d02e9f95f5c45843af3a84ac22b3ba8f1b39083038ddc20c45cd','unreviewed unchanged 188 schema');
 const migrations=dirs.map(name=>{assert.match(name,/^\d{14}_[a-z0-9_]+$/i);const p=path.join(dir,name);assert.deepEqual(fs.readdirSync(p),['migration.sql']);return {name,sha256:hash(readRegular(path.join(p,'migration.sql')))};});
 assert.equal(hash(JSON.stringify(migrations.slice(0,188))),priorInventory,'prior exact 188 inventory changed');
 verifyMigrationSuffix(migrations.slice(188));assert.equal(hash(JSON.stringify(migrations)),'0fa174081ee8ac92392df43bb2a2fac1e51c78aa51b2b4d4bd0381db8fa916ef','full exact 189 inventory changed');return migrations;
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
 const url=validateSanctionAlias189Url(process.env.DATABASE_URL);assert.equal(process.argv.length,2,'no CLI override accepted');const source=readCandidateSource();
 const require=createRequire(import.meta.url);const {Client}=require('pg');const c=new Client({connectionString:url.toString()});
 let phase='initial session',staged;
 try{
  await c.connect();await verify(c,url);phase='empty business fixture and history';
  const prepared=expectedDb(process.env)===preparedDb;
  const fixtureTables=['User','Participant','Stage','Season','Record','Disqualification','ParticipantMergeRedirect','Direction','Class','Car','CarConfiguration','CarConfigurationVersion','Registration','RegistrationNumber','RegistrationClass','Result','CountryOfficialCorrectionRevision','AthleteRegistrationRepresentationReceipt','CountryOfficialSanctionEpoch'];
  const snapshot=async()=>{const out={};for(const name of fixtureTables){out[name]=(await c.query(`SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) rows FROM public."${name}" t`)).rows[0].rows;}return out;};
  let initial=null;
  if(prepared){
   initial=await snapshot();
   assert.deepEqual(initial.User.map(x=>[x.id,x.email,x.passwordHash,x.role]),[['general-alias-fixture-actor','general-alias@example.invalid','synthetic','ADMIN']]);
   const ids=name=>initial[name].map(x=>x.id).sort();
   assert.deepEqual(ids('Participant'),['record-owner','alias-mid','alias-root','legacy-banned','another-record','detached-alias','reverse-ban','race-a','race-b','race-c','cte-source-a','cte-source-b','ru-owner','ru-alias','other-profile','result-direct','result-class','alias-result-direct','alias-result-class'].sort());
   assert.deepEqual(ids('Stage'),['int-stage','kz-other','kz-stage','ru-stage']);
   assert.deepEqual(ids('Season'),['int-season','kz-season','ru-season']);
   assert.deepEqual(ids('Record'),['detached-record','historic-record','ru-record']);
   assert.deepEqual(ids('Disqualification'),['legacy-active','reverse-active']);
   assert.deepEqual(initial.Disqualification.map(x=>[x.id,x.participantId,x.scope,x.status]).sort(),[['legacy-active','legacy-banned','FORMAT','ACTIVE'],['reverse-active','reverse-ban','FORMAT','ACTIVE']]);
   assert.deepEqual(initial.ParticipantMergeRedirect.map(x=>[x.sourceId,x.targetId]).sort(),[['record-owner','alias-mid'],['alias-root','alias-mid'],['legacy-banned','alias-root'],['ru-alias','ru-owner'],['detached-alias','another-record'],['alias-result-direct','result-direct'],['result-class','alias-result-class']].sort());
   for(const name of ['Car','CarConfiguration','CarConfigurationVersion','Registration','RegistrationNumber','RegistrationClass'])assert.deepEqual(ids(name),['legacy-reg-a','legacy-reg-b']);
   assert.deepEqual(ids('Result'),['legacy-split-result']);
   assert.deepEqual(ids('Direction'),['alias-dir']);assert.deepEqual(ids('Class'),['alias-class']);
   for(const name of ['CountryOfficialCorrectionRevision','AthleteRegistrationRepresentationReceipt'])assert.equal(initial[name].length,0,'unexpected prepared fixture data');
  }else{
   const {rows:[counts]}=await c.query('SELECT (SELECT count(*)::int FROM public."User") users,(SELECT count(*)::int FROM public."Stage") stages,(SELECT count(*)::int FROM public."Registration") registrations,(SELECT count(*)::int FROM public."CountryOfficialCorrectionRevision") revisions,(SELECT count(*)::int FROM public."AthleteRegistrationRepresentationReceipt") receipts');
   assert.deepEqual(counts,{users:0,stages:0,registrations:0,revisions:0,receipts:0},'fresh synthetic clone required');
  }
  let prior=await readHistory(c);assertExactHistory(prior,source.slice(0,188));
  const {rows:[lock]}=await c.query('SELECT pg_try_advisory_lock(193862,189) acquired');assert.equal(lock.acquired,true,'already running');
  phase='create fresh staged source';
  staged=fs.mkdtempSync(path.join(os.tmpdir(),'usd-ci-sanction-alias189-'));fs.mkdirSync(path.join(staged,'prisma/migrations'),{recursive:true});fs.symlinkSync(path.join(backend,'node_modules'),path.join(staged,'node_modules'),'dir');
  const companionPins={
   'prisma/schema.prisma':'0dd944147045d02e9f95f5c45843af3a84ac22b3ba8f1b39083038ddc20c45cd',
   'prisma7.config.ts':'0b1f514d44e776296ba4a1d1fdb02752656486ff335497652f40f49e66392f8f',
   'prisma/migrations/migration_lock.toml':'99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900',
  };
  for(const [name,pin] of Object.entries(companionPins)){
   const bytes=readRegular(path.join(backend,name));assert.equal(hash(bytes),pin,'companion source changed after inventory');
   fs.writeFileSync(path.join(staged,name),bytes,{flag:'wx',mode:0o600});
  }
  const child=Object.fromEntries(Object.entries(process.env).filter(([k])=>!(/^PG/i.test(k)||/^PRISMA/i.test(k)||/^DATABASE_URL$/i.test(k)||/^DIRECT_URL$/i.test(k)||/^DOTENV_CONFIG_/i.test(k)||/^NODE_OPTIONS$/i.test(k))));child.DATABASE_URL=url.toString();
  // Exact general alias guard189 after the prior fully reviewed 188 schema.
  for(let n=189;n<=source.length;n++){
   phase=`stage ${n} source and exclusive session`;await verify(c,url);
   for(const row of source.slice(n===189?0:n-1,n)){const p=path.join(staged,'prisma/migrations',row.name);const bytes=readRegular(path.join(backend,'prisma/migrations',row.name,'migration.sql'));assert.equal(hash(bytes),row.sha256,'source changed after inventory');fs.mkdirSync(p);fs.writeFileSync(path.join(p,'migration.sql'),bytes,{flag:'wx',mode:0o600});}
   phase=`apply ordered ${n}`;
   const result=spawnSync(process.execPath,[path.join(backend,'node_modules/prisma/build/index.js'),'migrate','deploy','--config',path.join(staged,'prisma7.config.ts')],{cwd:staged,env:child,stdio:['ignore','inherit','inherit'],timeout:180000});assert.equal(result.error,undefined,'migration process failed');assert.equal(result.status,0,'migration process failed');
   phase=`verify exact ordered ${n} history`;await verify(c,url);const rows=await readHistory(c);assertExactHistory(rows,source.slice(0,n),prior);prior=rows;
   if(initial)assert.deepEqual(await snapshot(),initial,'prepared synthetic business history changed');
   console.log(`PASS CI-only ordered writer phase ${n}, exact history ${hash(JSON.stringify(source.slice(0,n)))}`);
  }
  console.log(`PASS CI-only writer migration sequence ${source.length}, prior 188 exact and unchanged; candidate inventory ${hash(JSON.stringify(source))}`);
 }catch(e){console.error(`CI-only alias189 checkpoint failed: ${phase}`);throw e;}finally{if(staged)fs.rmSync(staged,{recursive:true,force:true});await c.end();}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)run().catch(e=>{console.error('CI-only alias189 rehearsal refused or failed:',typeof e?.code==='string'&&/^[A-Z0-9_]{2,40}$/.test(e.code)?e.code:'ERROR');process.exitCode=1;});
