// Fresh synthetic CI schemas only. Never a production/deployment/recovery
// migration runner. The exceptional statement timeout is confined to 168.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lookup} from 'node:dns/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Client} from 'pg';
import {awaitExclusiveDatabase,validServiceSocket,safeFailureReason} from './ci-ordered179-migrate.mjs';

const backend=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const hash=b=>createHash('sha256').update(b).digest('hex');
const retirement='20261231106000_season_year_key_retirement';
const inventoryPins=Object.freeze({
 167:'da1fe347ae464e7c9f121a30d8be262a3d7d803d2376146fa9548c7921fa3347',
 168:'2b2f7e887f4c7095bd2595c8b8c240083e1467cc53f95ab60c0da6e82b7fe67c',
 169:'d060d200b0f38ca32d8f0e93862fa1f961ef0635c54a296c1202a58da7286e94',
 170:'faecf4935e7fb615d0d59ba22dfd940aaa713c5cebe3f15d40f16f757342b4c6',
 171:'9fd23af4f57ab4df0843e5071cd2077bbad38bd299eb964c86ff3ebab01e7d7c',
 172:'5827216a0e716fbe7d113a40c56f14489be131596c1c69f4e40994e56aa5512a',
 173:'7134379555e936b91fe4b1d8c6e854a3f8bd27dbc9ed51186e82df1697501d56',
 174:'ffff771f5e577d0a9d9ff628330aed082a7f98bcf51f3069a9d72a9dd921dc96',
 175:'16f498033ac810b2adb018110eed1a21b140df8b3d8d6e279a6076f2f7b89b2b',
 176:'a97342f74fecd6a652292acaf0a4c70640609f73d328a2b5d2bcaa52e35e5c63',
 177:'0030f8f1573ec8bbbf199cbf5c51fd3fd27427679a32a7f84a578d36a7f43dcb',
 178:'3ff567bb873bb33c77251eb8f919a944a9bfaf1dc2245431d6cafe6eb2b7e0f6',
 179:'dbe5189ec008929ffef6b4dd3c7c627a4a3e7973ff0b54b8dbd57aa2da3d0121',
 180:'58c3d1f8f08887525995e564f6068f0509f08e3afa879293eeb4c9f7375a12f2',
 181:'a75740947e559f8ff01e46faf7d2958ee98988c15c5eae562cdc63df38633b93',
 182:'f4b324974a00010e357c27c9903ee2d2b0e7624f5152dce7982200da423eb6e1',
 183:'85e265d45e59de8c4450c896128088769b1e2333cb61d644d9f06d4ced35bc8e',
 184:'041e4ae8feec9c3447bc8fe1b3bb1d808ecfdc21ea3e1b7e2dd010e448b5e129',
 185:'5393962d28f904a381975c160f51e82c99a87a79511b7a4b18e6c7cc5de90f1e',
 186:'210c706dc38fcf4cc593e8b800b1c22f32d9f88b8211d691cad58a91154a46de',
 187:'737f272cc400af3e44ba655bdfab3bc7d6b7e55f7d93ef5b2281efe7f66a1303',
 188:'986a705fc87e0623bd0dfc7e283170e833508ea141fc1a9e73860e9c3b1882f0',
 189:'0fa174081ee8ac92392df43bb2a2fac1e51c78aa51b2b4d4bd0381db8fa916ef',
});
const configPins=Object.freeze({
 'prisma7.config.ts':'0b1f514d44e776296ba4a1d1fdb02752656486ff335497652f40f49e66392f8f',
 'prisma/migrations/migration_lock.toml':'99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900',
});
const localFixtures=Object.freeze({
 usd_return_ci:'venue-ci-only-password',
 usd_studio_owner_visibility_test:'synthetic-studios-ci',
 usd_public_studio_ownership_test:'synthetic-studios-ci',
 usd_wiki_contributions_test:'synthetic-wiki-ci',
});
const marketFixtures=new Set(['usd_provider_test','usd_market_delivery_preview_test','usd_market_accept_delivery_test','usd_market_shipping_profiles_test','usd_market_cdek_shipment_test']);
const prohibitedEnv=['PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGDATABASE','PGHOST','PGHOSTADDR','PGPORT','PGUSER','PGPASSWORD','PGSSLMODE','PGTARGETSESSIONATTRS','PGREQUIRESSL','PGSSLROOTCERT','PGSSLCERT','PGSSLKEY','PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK','DIRECT_URL','DOTENV_CONFIG_PATH','NODE_OPTIONS'];
function verifyCiEnv(env){
 assert.equal(env.CI,'true','CI only');assert.equal(env.GITHUB_ACTIONS,'true','Actions CI only');
 assert.equal(env.USD_CI_DISPOSABLE_MIGRATION,'1','explicit fresh disposable CI opt-in required');assert.ok(!env.USD_VENUE_LAN_MODE,'no venue/mixed runtime');
 for(const k of prohibitedEnv)assert.ok(!env[k],'unsafe inherited database/tool override');
}
/** Only the exact named loopback and isolated Docker fixture identities used
 * by the invoking workflows/scripts; no ordinary runtime database. Never generic URL or credential. */
export function validateDisposableTarget(raw,env=process.env){
 verifyCiEnv(env);assert.equal(typeof raw,'string');const u=new URL(raw);
 assert.equal(u.protocol,'postgresql:');assert.ok(/^\d{1,5}$/.test(u.port)&&Number(u.port)>0&&Number(u.port)<=65535);assert.equal(u.hash,'');
 const db=u.pathname.slice(1),user=u.username;
 let kind;
 if(u.hostname==='127.0.0.1'){
  if(marketFixtures.has(db)){
   assert.equal(user,'qa');assert.equal(u.password,'local-only');assert.equal(u.search,'');kind='market-loopback';
  }else{assert.ok(Object.hasOwn(localFixtures,db));assert.equal(user,'postgres');assert.equal(u.password,localFixtures[db]);assert.equal(u.search,'');kind='loopback';}
 }else if(u.hostname==='usd-api-ci-db'||/^usd-schema-fixture-\d{1,20}-\d{1,10}$/.test(u.hostname)){
  assert.equal(db,'usd');assert.equal(user,'usd');assert.equal(u.password,'disposable-ci-only');assert.equal(u.port,'5432');assert.equal(u.search,'?schema=public');kind='home-pc-docker';
 }else if(u.hostname==='stage-db'){
  assert.equal(db,'usd_candidate');assert.equal(user,'usd_candidate');assert.match(u.password,/^[a-f0-9]{64}$/);assert.equal(u.port,'5432');assert.equal(u.search,'?schema=public');kind='staging-docker';
 }else if(/^usd-venue-ci-db-\d{1,20}-\d{1,10}$/.test(u.hostname)){
  assert.equal(u.port,'5432');assert.equal(u.search,'?schema=public');
  if(db==='usd_venue'){assert.equal(user,'usd_venue');assert.match(u.password,/^venue-ci-app-[A-Za-z0-9_-]{43}$/);kind='venue-docker-app';}
  else{assert.equal(db,'usd_venue_ci');assert.equal(user,'usd_venue_root');assert.match(u.password,/^venue-ci-root-[A-Za-z0-9_-]{54}$/);kind='venue-docker-central';}
 }else{
  assert.match(u.hostname,/^usd-daily-backup-test-\d{1,16}-\d{1,12}-[a-f0-9]{12}-db$/);assert.equal(db,'usd');assert.equal(user,'usd');assert.equal(u.password,'synthetic-ci-only');assert.equal(u.port,'5432');assert.equal(u.search,'?schema=public');kind='backup-docker';
 }
 const marketZone=env.USD_CI_DISPOSABLE_MARKET_TIMEZONE;
 if(kind==='market-loopback'){
  assert.ok(marketZone===undefined||marketZone==='UTC'||marketZone==='Europe/Berlin','invalid explicit Market fixture timezone');
 }else assert.ok(!marketZone,'Market fixture timezone only for Market DB');
 return {url:u,db,user,kind,zones:marketZone==='Europe/Berlin'?['Europe/Berlin']:['UTC','Etc/UTC']};
}
function regular(p){const s=fs.lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink(),'exact regular file required');return fs.readFileSync(p);}
function actualDir(p){const s=fs.lstatSync(p);assert.ok(s.isDirectory()&&!s.isSymbolicLink(),'exact directory required');}
export function readDisposableSource(root=backend){
 const dir=path.join(root,'prisma/migrations');actualDir(path.join(root,'prisma'));actualDir(dir);
 const entries=fs.readdirSync(dir,{withFileTypes:true}),dirs=entries.filter(e=>e.isDirectory()).map(e=>e.name).sort();
 assert.equal(entries.length,dirs.length+1,'unexpected migration inventory entry');assert.ok(Object.hasOwn(inventoryPins,dirs.length)&&dirs.length>=168,'unreviewed migration count');
 const sources=dirs.map(name=>{assert.match(name,/^\d{14}_[a-z0-9_]+$/);const p=path.join(dir,name);actualDir(p);assert.deepEqual(fs.readdirSync(p),['migration.sql']);const bytes=regular(path.join(p,'migration.sql'));return {name,sha256:hash(bytes),bytes};});
 assert.equal(sources[167].name,retirement);assert.equal(sources[167].sha256,'dea9d28cd84d897e9379e45e5ff04068f8c566fb6c347605da717395d53d0946');
 for(let n=167;n<=sources.length;n++)assert.equal(hash(JSON.stringify(sources.slice(0,n).map(({name,sha256})=>({name,sha256})))),inventoryPins[n],'reviewed migration inventory changed');
 const companions=Object.fromEntries(Object.entries(configPins).map(([name,digest])=>{const bytes=regular(path.join(root,name));assert.equal(hash(bytes),digest,'reviewed config/lock changed');return [name,bytes];}));
 // Schema is candidate source, not a migration execution policy. The config
 // and SQL history are pinned separately; bytes are staged once before use.
 companions['prisma/schema.prisma']=regular(path.join(root,'prisma/schema.prisma'));
 return {sources,companions};
}
export function disposablePhaseEnvironment(url,n,env=process.env){
 assert.ok(Object.hasOwn(inventoryPins,n),'unreviewed phase');assert.ok(url.search===''||url.search==='?schema=public');
 const child=Object.fromEntries(Object.entries(env).filter(([k])=>!(/^PG/i.test(k)||/^PRISMA/i.test(k)||/^DATABASE_URL$/i.test(k)||/^DIRECT_URL$/i.test(k)||/^DOTENV_CONFIG_/i.test(k)||/^NODE_OPTIONS$/i.test(k))));
 const scoped=new URL(url.toString());
 if(n===168){child.PGOPTIONS='-c statement_timeout=30000';scoped.search=(scoped.search==='?schema=public'?'?schema=public&':'?')+'options=-c%20statement_timeout%3D30000';}
 child.DATABASE_URL=scoped.toString();return child;
}
function privateIpv4(a){const m=/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a??'');if(!m)return false;const [x,y,z,w]=m.slice(1).map(Number);return [x,y,z,w].every(n=>n<=255)&&(x===10||x===172&&y>=16&&y<=31||x===192&&y===168);}
export function candidateServiceSocket(addr,port,target,pinnedDockerIp){
 if(['loopback','market-loopback'].includes(target.kind))return validServiceSocket(addr,port,target.url);
 return privateIpv4(pinnedDockerIp)&&addr===pinnedDockerIp+'/32'&&port===5432;
}
async function resolveDockerTarget(target){
 if(['loopback','market-loopback'].includes(target.kind))return null;
 const addresses=await lookup(target.url.hostname,{all:true,family:4});assert.equal(addresses.length,1,'dedicated service DNS must resolve exactly once');assert.ok(privateIpv4(addresses[0].address),'dedicated private Docker address required');
 return addresses[0].address;
}
async function verifySession(c,target,ip){
 const {rows:[s]}=await c.query(`SELECT current_database() db,current_user username,current_schema() schema,current_setting('server_version_num')::int version,current_setting('TimeZone') zone,current_setting('statement_timeout') timeout,inet_server_addr()::text addr,inet_server_port() port, (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) AS superuser`);
 assert.equal(s.db,target.db,'unexpected database');assert.equal(s.username,target.user,'unexpected database user');assert.equal(s.schema,'public','unexpected schema');assert.ok(s.version>=180000&&s.version<190000,'PG18 only');assert.ok(target.zones.includes(s.zone),'unexpected timezone');assert.equal(s.timeout,'0','unexpected session timeout');assert.ok(candidateServiceSocket(s.addr,s.port,target,ip),'unexpected dedicated service socket');assert.equal(s.superuser,!['staging-docker','venue-docker-app'].includes(target.kind),'unexpected fixture role');await awaitExclusiveDatabase(c);
}
async function checkHistory(c,source,n,prior){
 const {rows}=await c.query('SELECT migration_name,checksum,finished_at IS NOT NULL finished,rolled_back_at IS NULL not_rolled_back,to_jsonb(m) row FROM public."_prisma_migrations" m ORDER BY migration_name');
 assert.deepEqual(rows.map(({migration_name,checksum,finished,not_rolled_back})=>({migration_name,checksum,finished,not_rolled_back})),source.slice(0,n).map(({name,sha256})=>({migration_name:name,checksum:sha256,finished:true,not_rolled_back:true})),'migration history/checksum mismatch');
 assert.deepEqual(rows.slice(0,prior.length),prior,'prior migration history changed');
 const {rows:idx}=await c.query(`SELECT i.relname name,x.indisunique AS "unique",x.indisvalid valid,x.indisready ready,pg_get_indexdef(x.indexrelid) definition FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid WHERE x.indrelid='public."Season"'::regclass ORDER BY i.relname`);
 assert.equal(idx.some(x=>x.name==='Season_year_key'),n===167,'unexpected legacy season index');
 assert.ok(idx.some(x=>x.name==='Season_effectiveSeries_year_key'&&x.unique&&x.valid&&x.ready&&x.definition.endsWith(`(COALESCE("seriesCode", 'RU'::character varying), year)`)),'invalid effective-series season index');
 console.log('PASS disposable CI exact phase '+n+' '+inventoryPins[n]);return rows;
}
export async function run(){
 assert.equal(process.argv.length,2,'no CLI override accepted');
 const target=validateDisposableTarget(process.env.DATABASE_URL),source=readDisposableSource(),dockerIp=await resolveDockerTarget(target);
 // Pin inspected DNS IP into both migration process and observer, so aliases
 // cannot silently redirect between phases. Loopback service mapping remains.
 const scoped=new URL(target.url);if(dockerIp)scoped.hostname=dockerIp;
 const c=new Client({connectionString:scoped.toString()});
 let staged,phase='initial';
 try{
  await c.connect();await verifySession(c,target,dockerIp);
  const {rows:[e]}=await c.query(`SELECT count(*)::int count FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND t.relkind IN ('r','p','v','m','S','f')`);
  assert.equal(e.count,0,'fresh empty test database required');
  assert.equal((await c.query('SELECT pg_try_advisory_lock(193862,184) AS acquired')).rows[0].acquired,true,'already running');
  staged=fs.mkdtempSync(path.join(os.tmpdir(),'usd-disposable-ci-migrate-'));fs.mkdirSync(path.join(staged,'prisma/migrations'),{recursive:true});fs.symlinkSync(path.join(backend,'node_modules'),path.join(staged,'node_modules'),'dir');
  for(const [name,bytes] of Object.entries(source.companions))fs.writeFileSync(path.join(staged,name),bytes,{flag:'wx',mode:0o600});
  let prior=[];
  for(let n=167;n<=source.sources.length;n++){
   phase=String(n);await verifySession(c,target,dockerIp);
   for(const row of source.sources.slice(prior.length,n)){const p=path.join(staged,'prisma/migrations',row.name);fs.mkdirSync(p);fs.writeFileSync(path.join(p,'migration.sql'),row.bytes,{flag:'wx',mode:0o600});}
   // Every phase has exact staged bytes; only 168 has the retirement SQL
   // alone plus startup session timeout. Later phases see normal timeout=0.
   const result=spawnSync(process.execPath,[path.join(backend,'node_modules/prisma/build/index.js'),'migrate','deploy','--config',path.join(staged,'prisma7.config.ts')],{cwd:staged,env:disposablePhaseEnvironment(scoped,n),stdio:['ignore','inherit','inherit'],timeout:180000});
   assert.equal(result.error,undefined,'migration process failed');assert.equal(result.status,0,'disposable migration phase failed');
   await verifySession(c,target,dockerIp);prior=await checkHistory(c,source.sources,n,prior);
  }
  console.log('PASS fresh synthetic candidate migration history; no production authorization');
 }catch(e){console.error('Disposable CI migration refused/failed at phase '+phase+': '+safeFailureReason(e));throw e;}
 finally{if(staged)fs.rmSync(staged,{recursive:true,force:true});await c.end();}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)run().catch(e=>{console.error('Disposable CI migration refused or failed: '+safeFailureReason(e));process.exitCode=1;});
