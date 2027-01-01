import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateDisposableTarget,readDisposableSource,disposablePhaseEnvironment,candidateServiceSocket} from './ci-disposable-candidate-migrate.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const env=Object.freeze({CI:'true',GITHUB_ACTIONS:'true',USD_CI_DISPOSABLE_MIGRATION:'1'});
const local='postgresql://postgres:venue-ci-only-password@127.0.0.1:5432/usd_return_ci';
const studio='postgresql://postgres:synthetic-studios-ci@127.0.0.1:5432/usd_studio_owner_visibility_test';
const stage='postgresql://usd_candidate:'+('a'.repeat(64))+'@stage-db:5432/usd_candidate?schema=public';
const backup='postgresql://usd:synthetic-ci-only@usd-daily-backup-test-1234-5678-abcdef123456-db:5432/usd?schema=public';
const venueApp='postgresql://usd_venue:venue-ci-app-'+('a'.repeat(43))+'@usd-venue-ci-db-1234-2:5432/usd_venue?schema=public';
const venueCentral='postgresql://usd_venue_root:venue-ci-root-'+('b'.repeat(54))+'@usd-venue-ci-db-1234-2:5432/usd_venue_ci?schema=public';
const homeApi='postgresql://usd:disposable-ci-only@usd-api-ci-db:5432/usd?schema=public';
const homeSchema='postgresql://usd:disposable-ci-only@usd-schema-fixture-1234-2:5432/usd?schema=public';
const market='postgresql://qa:local-only@127.0.0.1:5432/usd_provider_test';
test('exact synthetic modes only and explicit disposable Actions boundary',()=>{
 for(const [url,kind] of [[local,'loopback'],[studio,'loopback'],[studio.replace('usd_studio_owner_visibility_test','usd_public_studio_ownership_test'),'loopback'],['postgresql://postgres:synthetic-wiki-ci@127.0.0.1:5432/usd_wiki_contributions_test','loopback'],[stage,'staging-docker'],[backup,'backup-docker'],[venueApp,'venue-docker-app'],[venueCentral,'venue-docker-central'],[homeApi,'home-pc-docker'],[homeSchema,'home-pc-docker'],[market,'market-loopback']])assert.equal(validateDisposableTarget(url,env).kind,kind);
 for(const url of [local.replace('127.0.0.1','localhost'),local.replace('usd_return_ci','usd'),local.replace('venue-ci-only-password','actual'),local+'?schema=public',local+'?options=-c%20statement_timeout%3D30000',local.replace(':5432',''),stage.replace('stage-db','db'),stage.replace('usd_candidate:','postgres:'),stage.replace('?schema=public','?schema=public&sslmode=require'),backup.replace('abcdef123456','arbitrary'),backup.replace(':5432',':55510'),venueApp.replace('usd-venue-ci-db-1234-2','db'),venueApp.replace('venue-ci-app-',''),venueCentral.replace('venue-ci-root-',''),venueCentral.replace('usd_venue_ci?','usd_venue?'),homeApi.replace('disposable-ci-only','live-secret'),homeSchema.replace('usd-schema-fixture-1234-2','db'),market.replace('usd_provider_test','usd'),market.replace('local-only','actual-secret'),market.replace('qa:','postgres:')])assert.throws(()=>validateDisposableTarget(url,env));
 for(const changes of [{CI:'false'},{GITHUB_ACTIONS:'false'},{USD_CI_DISPOSABLE_MIGRATION:''},{USD_VENUE_LAN_MODE:'true'},{PGOPTIONS:'-c statement_timeout=30000'},{PGHOST:'db'},{DIRECT_URL:local},{PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK:'1'},{DOTENV_CONFIG_PATH:'/tmp/x'},{NODE_OPTIONS:'--require /tmp/x'}])assert.throws(()=>validateDisposableTarget(local,{...env,...changes}));
});
test('single isolated retirement phase has bounded session startup, no leakage to earlier/later/runtime',()=>{
 for(const raw of [local,stage,backup,venueApp,venueCentral,homeApi,homeSchema,market]){
  const target=validateDisposableTarget(raw,env);
  for(const n of [167,168,169,179,184,185,186,187,188,189]){
   const child=disposablePhaseEnvironment(target.url,n,{...env,PGOPTIONS:'untrusted',PGHOST:'elsewhere',DIRECT_URL:'elsewhere',PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK:'1',DOTENV_CONFIG_PATH:'elsewhere',NODE_OPTIONS:'untrusted',DATABASE_URL:'elsewhere'});
   const parsed=new URL(child.DATABASE_URL);
   assert.equal(parsed.searchParams.get('options'),n===168?'-c statement_timeout=30000':null);
   assert.equal(child.PGOPTIONS,n===168?'-c statement_timeout=30000':undefined);
   assert.equal(parsed.searchParams.get('schema'),target.url.searchParams.get('schema'));
   for(const k of ['PGHOST','DIRECT_URL','PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK','DOTENV_CONFIG_PATH','NODE_OPTIONS'])assert.equal(child[k],undefined);
  }
  assert.equal(target.url.toString(),raw);
 }
 assert.throws(()=>disposablePhaseEnvironment(new URL(local),166,env));
});
test('Market-only explicit UTC/Berlin matrix and each named fresh DB; Home PC never uses Market timezone',()=>{
 for(const db of ['usd_provider_test','usd_market_delivery_preview_test','usd_market_accept_delivery_test','usd_market_shipping_profiles_test','usd_market_cdek_shipment_test']){
  const url=market.replace('usd_provider_test',db);
  assert.deepEqual(validateDisposableTarget(url,env).zones,['UTC','Etc/UTC']);
  assert.deepEqual(validateDisposableTarget(url,{...env,USD_CI_DISPOSABLE_MARKET_TIMEZONE:'Europe/Berlin'}).zones,['Europe/Berlin']);
 }
 assert.throws(()=>validateDisposableTarget(market,{...env,USD_CI_DISPOSABLE_MARKET_TIMEZONE:'Asia/Yekaterinburg'}));
 assert.throws(()=>validateDisposableTarget(homeApi,{...env,USD_CI_DISPOSABLE_MARKET_TIMEZONE:'Europe/Berlin'}));
 assert.throws(()=>validateDisposableTarget(local,{...env,USD_CI_DISPOSABLE_MARKET_TIMEZONE:'UTC'}));
});
test('native service socket must match loopback/dedicated private Docker address and port',()=>{
 const l=validateDisposableTarget(local,env),s=validateDisposableTarget(stage,env);
 assert.equal(candidateServiceSocket('127.0.0.1/32',5432,l,null),true);
 assert.equal(candidateServiceSocket('172.19.0.2/32',5432,l,null),true);
 assert.equal(candidateServiceSocket('127.0.0.1/32',5433,l,null),false);
 assert.equal(candidateServiceSocket('8.8.8.8/32',5432,l,null),false);
 assert.equal(candidateServiceSocket('172.19.0.2/32',5432,s,'172.19.0.2'),true);
 assert.equal(candidateServiceSocket('172.19.0.3/32',5432,s,'172.19.0.2'),false);
 assert.equal(candidateServiceSocket('8.8.8.8/32',5432,s,'8.8.8.8'),false);
 assert.equal(candidateServiceSocket('172.19.0.2/32',5433,s,'172.19.0.2'),false);
});
test('actual exact candidate SQL inventory, retirement is separately pinned, changed/unknown source refuses',()=>{
 const current=readDisposableSource(root);
 assert.ok(current.sources.length>=184&&current.sources.length<=189);assert.equal(current.sources[167].name,'20261231106000_season_year_key_retirement');
 assert.equal(current.sources[167].sha256,'dea9d28cd84d897e9379e45e5ff04068f8c566fb6c347605da717395d53d0946');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'usd-disposable-guard-test-'));
 try{
  fs.cpSync(path.join(root,'prisma'),path.join(tmp,'prisma'),{recursive:true});fs.copyFileSync(path.join(root,'prisma7.config.ts'),path.join(tmp,'prisma7.config.ts'));
  const sql=path.join(tmp,'prisma/migrations',current.sources[167].name,'migration.sql');fs.appendFileSync(sql,'\n-- unexpected\n');assert.throws(()=>readDisposableSource(tmp));fs.writeFileSync(sql,current.sources[167].bytes);
  const added=path.join(tmp,'prisma/migrations/20990101000000_unreviewed');fs.mkdirSync(added);fs.writeFileSync(path.join(added,'migration.sql'),'SELECT 1;');assert.throws(()=>readDisposableSource(tmp));fs.rmSync(added,{recursive:true});
  fs.appendFileSync(path.join(tmp,'prisma7.config.ts'),'\n// unexpected\n');assert.throws(()=>readDisposableSource(tmp));
  fs.copyFileSync(path.join(root,'prisma7.config.ts'),path.join(tmp,'prisma7.config.ts'));
  // An actual predecessor after retirement can be a known reviewed prefix,
  // not a fabricated schema or arbitrary intermediate migration list.
  for(const entry of current.sources.slice(168))fs.rmSync(path.join(tmp,'prisma/migrations',entry.name),{recursive:true});
  assert.equal(readDisposableSource(tmp).sources.length,168);
  fs.rmSync(path.join(tmp,'prisma/migrations',current.sources[167].name),{recursive:true});
  assert.throws(()=>readDisposableSource(tmp)); // pre-retirement uses ordinary historical path

 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
