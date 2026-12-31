// CI-only synthetic PostgreSQL 18 rehearsal. Never imported by production runtime.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';

const backend=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dbName='usd_ordered179_ci_template';
const retirement='20261231106000_season_year_key_retirement';
const measurement='20261231107000_regional_judge_measurement_candidate';
const partner='20261231108000_country_partner_admin_authority';
const passport='20261231109000_athlete_country_representation';
const judges='20261231110000_country_judge_assignment_v2';
const publish='20261231111000_country_partner_calendar_publication';
const withdraw='20261231112000_country_partner_calendar_withdrawal';
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const pins={167:'da1fe347ae464e7c9f121a30d8be262a3d7d803d2376146fa9548c7921fa3347',168:'2b2f7e887f4c7095bd2595c8b8c240083e1467cc53f95ab60c0da6e82b7fe67c',169:'d060d200b0f38ca32d8f0e93862fa1f961ef0635c54a296c1202a58da7286e94',170:'faecf4935e7fb615d0d59ba22dfd940aaa713c5cebe3f15d40f16f757342b4c6',171:'9fd23af4f57ab4df0843e5071cd2077bbad38bd299eb964c86ff3ebab01e7d7c',172:'5827216a0e716fbe7d113a40c56f14489be131596c1c69f4e40994e56aa5512a',173:'7134379555e936b91fe4b1d8c6e854a3f8bd27dbc9ed51186e82df1697501d56',174:'ffff771f5e577d0a9d9ff628330aed082a7f98bcf51f3069a9d72a9dd921dc96',175:'16f498033ac810b2adb018110eed1a21b140df8b3d8d6e279a6076f2f7b89b2b',176:'a97342f74fecd6a652292acaf0a4c70640609f73d328a2b5d2bcaa52e35e5c63',177:'0030f8f1573ec8bbbf199cbf5c51fd3fd27427679a32a7f84a578d36a7f43dcb',178:'3ff567bb873bb33c77251eb8f919a944a9bfaf1dc2245431d6cafe6eb2b7e0f6',179:'dbe5189ec008929ffef6b4dd3c7c627a4a3e7973ff0b54b8dbd57aa2da3d0121'};
const sqlPins={ [retirement]:'dea9d28cd84d897e9379e45e5ff04068f8c566fb6c347605da717395d53d0946',[measurement]:'2ecfec1f8a52b29d9fc55d6a3bff23f52ee14e3388fd71b0d23828b08b8a5805',[partner]:'2456764ae16d818f17df58a592b0e5263ebea30e1508160467a207ef3f304b55',[passport]:'a58f19bf4c709d59d921f45c0262596388966e031c2f8577a9c0223eedff7266',[judges]:'37f19175875bfbcbed661d38863cdd63b0d9a1f08ecb219bf28ffd9f6ab41206',[publish]:'9805abd0fa1873f42550b7441a01574d9744c8e671139d9328934c2c1c443ec4',[withdraw]:'ae1c223bd0cf29731338dfd805eedfc879cee09d2b88073711d1182ef6d71e00','20261231113000_country_partner_stage_registration':'ed184aea85af3a9c09fe4dfffe1f1a9b58ce24299fbc39a1bd7b0be80e1f42cd','20261231115000_country_judge_measurement_candidate_v2':'83aeecdeaf72e545674a75cd54895d4b442a663f78970dcaffadb70c47b11f94','20261231116000_country_national_admission_witness':'c697f2feea1a62533377eaec8094c9058b028775fc43c1a3206c4a01149fda01','20261231117000_country_first_official_protocol_publication':'3307aa55f38ab6d27ab6d2ffc181310a06db5458c8f20b9ebcb71f10e9eca19d','20261231118000_country_official_retention_guard':'458fbe6396f2611692a5e55cc0491229606591314cb20d512fb5655e4d3e2c98'};
const companionPins={'prisma/schema.prisma':'e9f1cdef01dc02af0576f44290db78fb7854891b74fbf739d0749b3c91813599','prisma7.config.ts':'0b1f514d44e776296ba4a1d1fdb02752656486ff335497652f40f49e66392f8f','prisma/migrations/migration_lock.toml':'99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900'};

export function validateCiUrl(raw,env=process.env){
  assert.equal(env.CI,'true','CI only');assert.equal(env.GITHUB_ACTIONS,'true','Actions CI only');assert.equal(env.USD_ORDERED179_CI_ONLY,'1','explicit disposable opt-in required');
  assert.ok(!env.USD_VENUE_LAN_MODE,'no venue/mixed runtime');
  const u=new URL(raw);assert.equal(u.protocol,'postgresql:');assert.equal(u.hostname,'127.0.0.1');assert.ok(/^\d{1,5}$/.test(u.port)&&Number(u.port)>0&&Number(u.port)<=65535,'explicit port required');assert.equal(u.username,'postgres');assert.equal(u.pathname,'/'+dbName);assert.equal(u.search,'');assert.equal(u.hash,'');
  for(const key of ['PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGDATABASE','PGSSLMODE','PGTARGETSESSIONATTRS','PGREQUIRESSL','PGSSLROOTCERT','PGSSLCERT','PGSSLKEY'])assert.ok(!env[key],`unsafe inherited ${key}`);
  return u;
}
function readRegular(p){const s=fs.lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink(),'exact regular file required');return fs.readFileSync(p);}
export function readExactSource(root=backend){
  const companions=Object.fromEntries(Object.entries(companionPins).map(([name,digest])=>{const bytes=readRegular(path.join(root,name));assert.equal(hash(bytes),digest,`companion changed: ${name}`);return [name,bytes];}));
  const dir=path.join(root,'prisma/migrations');const entries=fs.readdirSync(dir,{withFileTypes:true});const dirs=entries.filter(e=>e.isDirectory()).map(e=>e.name).sort();assert.equal(entries.length,180);assert.equal(dirs.length,179);assert.equal(dirs[167],retirement);assert.equal(dirs[168],measurement);assert.equal(dirs[169],partner);assert.equal(dirs[170],passport);assert.equal(dirs[171],judges);assert.equal(dirs[172],publish);assert.equal(dirs[173],withdraw);assert.equal(dirs[174],'20261231113000_country_partner_stage_registration');assert.equal(dirs[175],'20261231115000_country_judge_measurement_candidate_v2');assert.equal(dirs[176],'20261231116000_country_national_admission_witness');assert.equal(dirs[177],'20261231117000_country_first_official_protocol_publication');assert.equal(dirs[178],'20261231118000_country_official_retention_guard');
  const migrations=dirs.map(name=>{assert.match(name,/^\d{14}_[a-z0-9_]+$/i);const p=path.join(dir,name);assert.deepEqual(fs.readdirSync(p),['migration.sql']);const bytes=readRegular(path.join(p,'migration.sql'));const sha256=hash(bytes);if(sqlPins[name])assert.equal(sha256,sqlPins[name]);return {name,sha256,bytes};});
  for(const n of [167,168,169,170,171,172,173,174,175,176,177,178,179])assert.equal(hash(JSON.stringify(migrations.slice(0,n).map(({name,sha256})=>({name,sha256})))),pins[n],`exact migration inventory ${n} changed`);
  return {migrations,companions};
}
export function phaseEnvironment(url,n,env=process.env){
  assert.ok([167,168,169,170,171,172,173,174,175,176,177,178,179].includes(n));const child=Object.fromEntries(Object.entries(env).filter(([k])=>!(/^PG/i.test(k)||/^DATABASE_URL$/i.test(k)||/^DIRECT_URL$/i.test(k))));
  const scoped=new URL(url.toString());assert.equal(scoped.search,'');if(n===168){child.PGOPTIONS='-c statement_timeout=30000';scoped.search='?options=-c%20statement_timeout%3D30000';}
  child.DATABASE_URL=scoped.toString();return child;
}
// The client target is always exact loopback. GitHub Actions maps its dedicated Docker service
// to loopback; inside PostgreSQL the server socket may be on a private bridge address.
export function validServiceSocket(address,port,url){
  if(address==='127.0.0.1/32')return port===Number(url.port);
  const bridge=/^172\.(1[6-9]|2[0-9]|3[01])\.(\d{1,3})\.(\d{1,3})\/32$/.exec(address??'');
  return !!bridge&&Number(bridge[2])<=255&&Number(bridge[3])<=255&&String(url.port)==='5432'&&port===5432;
}
const safeDetails='SELECT current_database() db,current_user username,current_schema() schema,current_setting(\'server_version_num\')::int version,current_setting(\'TimeZone\') zone,current_setting(\'statement_timeout\') timeout,inet_server_addr()::text addr,inet_server_port() port';
// A closed Prisma child or container health probe may leave a PostgreSQL
// backend briefly visible after the process returns. Wait for observed zero;
// never ignore, kill, or accept any other backend, even idle.
export async function awaitExclusiveDatabase(c,{attempts=21,wait=()=>delay(100)}={}){
  assert.ok(Number.isSafeInteger(attempts)&&attempts>=1&&attempts<=21,'invalid exclusivity retry bound');
  for(let i=0;i<attempts;i++){
    const {rows}=await c.query('SELECT count(*)::int count FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()');
    assert.ok(Array.isArray(rows)&&rows.length===1&&Number.isSafeInteger(rows[0]?.count)&&rows[0].count>=0,'invalid concurrent session count');
    if(rows[0].count===0)return;
    if(i+1<attempts)await wait();
  }
  assert.fail('exclusive disposable database required');
}
async function verifySession(c,url){const {rows:[s]}=await c.query(safeDetails);assert.equal(s.db,dbName,'unexpected database');assert.equal(s.username,'postgres','unexpected database user');assert.equal(s.schema,'public','unexpected schema');assert.ok(s.version>=180000&&s.version<190000,'PG18 only');assert.equal(s.zone,'UTC','unexpected timezone');assert.equal(s.timeout,'0','unexpected session timeout');assert.ok(validServiceSocket(s.addr,s.port,url),'unexpected dedicated service socket');await awaitExclusiveDatabase(c);}
async function checkHistory(c,source,n,prior=[]){
  const {rows}=await c.query('SELECT migration_name,checksum,finished_at IS NOT NULL finished,rolled_back_at IS NULL not_rolled_back,to_jsonb(m) row FROM public."_prisma_migrations" m ORDER BY migration_name');
  assert.deepEqual(rows.map(({row,...x})=>x),source.migrations.slice(0,n).map(({name,sha256})=>({migration_name:name,checksum:sha256,finished:true,not_rolled_back:true})),'migration history/checksum mismatch');
  assert.deepEqual(rows.slice(0,prior.length),prior,'prior migration history changed');
  const {rows:idx}=await c.query(`SELECT i.relname name,x.indisunique AS "unique",x.indisvalid valid,x.indisready ready,pg_get_indexdef(x.indexrelid) definition FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid WHERE x.indrelid='public."Season"'::regclass ORDER BY i.relname`);
  assert.equal(idx.some(x=>x.name==='Season_year_key'),n===167,'unexpected legacy season index');assert.ok(idx.some(x=>x.name==='Season_effectiveSeries_year_key'&&x.unique&&x.valid&&x.ready&&x.definition.endsWith(`(COALESCE("seriesCode", 'RU'::character varying), year)`)),'invalid effective-series season index');
  assert.equal((await c.query(`SELECT to_regclass('public."RegionalJudgeMeasurementCandidate"') IS NOT NULL present`)).rows[0].present,n>=169,'unexpected measurement table presence');
  for(const [table,phase] of [['CountryPartnerAdminAuthority',170],['CountryPartnerStageOperation',170],['AthleteCountryRepresentation',171],['CountryJudgeAssignmentOperation',172],['CountryPartnerCalendarZonePolicy',173],['CountryPartnerStageCalendarPublication',173],['CountryPartnerStageCalendarWithdrawal',174],['CountryOfficialSanctionEpoch',179],['CountryFirstOfficialProtocolPublication',178],['CountryNationalAdmissionWitness',177],['CountryJudgeMeasurementCandidateV2',176],['CountryPartnerStageRegistrationOperation',175]]){const {rows:[r]}=await c.query('SELECT to_regclass($1) IS NOT NULL present',['public."'+table+'"']);assert.equal(r.present,n>=phase,'unexpected ordered table presence');}
  console.log(`CI-only ${n} exact migration/checksum/index checkpoint: ${pins[n]}`);return rows;
}
export async function run(){
  // Validate source and boundary before any database connection.
  const url=validateCiUrl(process.env.DATABASE_URL);assert.equal(process.argv.length,2,'no CLI override accepted');const source=readExactSource();
  const require=createRequire(import.meta.url);const {Client}=require('pg');const c=new Client({connectionString:url.toString()});
  let staged,checkpoint='initial session';
  try{
    await c.connect();await verifySession(c,url);
    // Refuse existing application data or an already attempted schema. This helper never resumes.
    checkpoint='empty database and advisory lock';
    const {rows:[empty]}=await c.query(`SELECT count(*)::int count FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND t.relkind IN ('r','p','v','m','S','f')`);assert.equal(empty.count,0,'fresh empty test database required');
    const {rows:[lock]}=await c.query('SELECT pg_try_advisory_lock(193862,179) acquired');assert.equal(lock.acquired,true,'already running');
    checkpoint='staged source';
    staged=fs.mkdtempSync(path.join(os.tmpdir(),'usd-ci-ordered179-'));fs.mkdirSync(path.join(staged,'prisma/migrations'),{recursive:true});fs.symlinkSync(path.join(backend,'node_modules'),path.join(staged,'node_modules'),'dir');
    for(const [name,bytes] of Object.entries(source.companions))fs.writeFileSync(path.join(staged,name),bytes,{flag:'wx',mode:0o600});
    let rows=[];
    for(const n of [167,168,169,170,171,172,173,174,175,176,177,178,179]){
      checkpoint=`phase ${n} before migration session`;
      await verifySession(c,url);
      for(const row of source.migrations.slice(rows.length,n)){const p=path.join(staged,'prisma/migrations',row.name);fs.mkdirSync(p);fs.writeFileSync(path.join(p,'migration.sql'),row.bytes,{flag:'wx',mode:0o600});}
      // Only the single retirement migration gets a bounded startup timeout.
      checkpoint=`phase ${n} migration process`;
      const result=spawnSync(process.execPath,[path.join(backend,'node_modules/prisma/build/index.js'),'migrate','deploy','--config',path.join(staged,'prisma7.config.ts')],{cwd:staged,env:phaseEnvironment(url,n),stdio:['ignore','inherit','inherit'],timeout:180000});
      assert.equal(result.error,undefined,'migration process failed');assert.equal(result.status,0,`disposable migration phase ${n} failed`);checkpoint=`phase ${n} after migration session`;await verifySession(c,url);checkpoint=`phase ${n} exact history/index verification`;rows=await checkHistory(c,source,n,rows);
    }
    console.log('PASS CI-only ordered 167→retirement168→measurement169→partner170→passport171→judges172→publication173→withdrawal174→exact179; no release authorization');
  }catch(e){
    // Log only controlled phase and allowlisted assertions; raw errors may contain secrets.
    console.error(`CI-only checkpoint failed: ${checkpoint}; ${safeFailureReason(e)}`);throw e;
  }finally{if(staged)fs.rmSync(staged,{recursive:true,force:true});await c.end();}
}
const safeAssertionMessages=new Set(['exclusive disposable database required','invalid concurrent session count','invalid exclusivity retry bound','unexpected database','unexpected database user','unexpected schema','PG18 only','unexpected timezone','unexpected session timeout','unexpected dedicated service socket','fresh empty test database required','already running','migration process failed','migration history/checksum mismatch','prior migration history changed','unexpected legacy season index','invalid effective-series season index','unexpected measurement table presence','unexpected ordered table presence']);
export function safeFailureReason(e){
  if(e?.code==='ERR_ASSERTION'&&typeof e.message==='string'){for(const label of safeAssertionMessages)if(e.message===label||e.message.startsWith(label+'\n'))return label;}
  return typeof e?.code==='string'&&/^[A-Z0-9_]{2,40}$/.test(e.code)?e.code:'ERROR';
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)run().catch(e=>{console.error('CI-only ordered179 rehearsal refused or failed:',safeFailureReason(e));process.exitCode=1;});
