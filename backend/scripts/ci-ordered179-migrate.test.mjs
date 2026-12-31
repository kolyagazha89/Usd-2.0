import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readExactSource,validateCiUrl,phaseEnvironment,validServiceSocket,awaitExclusiveDatabase,safeFailureReason} from './ci-ordered179-migrate.mjs';
const env={CI:'true',GITHUB_ACTIONS:'true',USD_ORDERED179_CI_ONLY:'1'};
const target='postgresql://postgres:fixture@127.0.0.1:5432/usd_ordered179_ci_template';
test('pins the complete 179 source and exact ordered suffixes',()=>{const {migrations}=readExactSource();assert.equal(migrations.length,179);assert.equal(migrations[167].name,'20261231106000_season_year_key_retirement');assert.equal(migrations[168].name,'20261231107000_regional_judge_measurement_candidate');assert.equal(migrations[169].name,'20261231108000_country_partner_admin_authority');assert.equal(migrations[170].name,'20261231109000_athlete_country_representation');assert.equal(migrations[171].name,'20261231110000_country_judge_assignment_v2');assert.equal(migrations[172].name,'20261231111000_country_partner_calendar_publication');assert.equal(migrations[173].name,'20261231112000_country_partner_calendar_withdrawal');assert.equal(migrations[174].name,'20261231113000_country_partner_stage_registration');assert.equal(migrations[175].name,'20261231115000_country_judge_measurement_candidate_v2');assert.equal(migrations[176].name,'20261231116000_country_national_admission_witness');assert.equal(migrations[177].name,'20261231117000_country_first_official_protocol_publication');assert.equal(migrations[178].name,'20261231118000_country_official_retention_guard');});
test('requires explicitly isolated Actions CI and exact disposable loopback database',()=>{assert.equal(validateCiUrl(target,env).pathname,'/usd_ordered179_ci_template');for(const patch of [{CI:''},{GITHUB_ACTIONS:''},{USD_ORDERED179_CI_ONLY:'0'},{USD_VENUE_LAN_MODE:'true'},{PGOPTIONS:'-c statement_timeout=1'},{PGSERVICE:'real'}])assert.throws(()=>validateCiUrl(target,{...env,...patch}));for(const bad of [target.replace('127.0.0.1','localhost'),target.replace('127.0.0.1','db'),target.replace('postgres:fixture','app:fixture'),target.replace('usd_ordered179_ci_template','usd'),target+'?sslmode=disable',target+'#x',target.replace(':5432','')])assert.throws(()=>validateCiUrl(bad,env));});
test('bounded retirement startup timeout never leaks into 167 or 169–179',()=>{const url=validateCiUrl(target,env);for(const n of [167,169,170,171,172,173,174,175,176,177,178,179]){const e=phaseEnvironment(url,n,{...env,PGOPTIONS:'legacy',PGDATABASE:'real',DIRECT_URL:'real'});assert.equal(e.PGOPTIONS,undefined);assert.equal(e.PGDATABASE,undefined);assert.equal(e.DIRECT_URL,undefined);assert.equal(e.DATABASE_URL,target);}const bounded=phaseEnvironment(url,168,env);assert.equal(bounded.PGOPTIONS,'-c statement_timeout=30000');assert.equal(new URL(bounded.DATABASE_URL).searchParams.get('options'),'-c statement_timeout=30000');assert.equal(url.search,'');assert.throws(()=>phaseEnvironment(url,180,env));});

test('mapped Docker test service socket remains bounded behind exact client loopback',()=>{const url=validateCiUrl(target,env);assert.equal(validServiceSocket('127.0.0.1/32',5432,url),true);assert.equal(validServiceSocket('172.18.0.2/32',5432,url),true);for(const bad of ['8.8.8.8/32','172.32.0.5/32','172.18.0.256/32','172.18.0.2/24','192.168.1.9/32','::1/128',null])assert.equal(validServiceSocket(bad,5432,url),false);assert.equal(validServiceSocket('172.18.0.2/32',5433,url),false);assert.equal(validServiceSocket('172.18.0.2/32',40385,validateCiUrl(target.replace(':5432',':40385'),env)),false);});

test('exclusivity waits for observed zero after short-lived backends, never ignores a session',async()=>{
  let reads=0,waits=0;const counts=[2,1,1,0];
  const c={query:async sql=>{assert.match(sql,/pg_stat_activity WHERE datname=current_database\(\) AND pid<>pg_backend_pid\(\)/);return {rows:[{count:counts[reads++]}]};}};
  await awaitExclusiveDatabase(c,{attempts:5,wait:async()=>{waits++;}});
  assert.equal(reads,4);assert.equal(waits,3);
  assert.throws(()=>assert.fail('exclusive disposable database required'),e=>safeFailureReason(e)==='exclusive disposable database required');
});
test('persistent other sessions, malformed count and excessive retry bound all fail closed',async()=>{
  let reads=0,waits=0;
  await assert.rejects(awaitExclusiveDatabase({query:async()=>{reads++;return {rows:[{count:1}]};}},{attempts:3,wait:async()=>{waits++;}}),/exclusive disposable database required/);
  assert.equal(reads,3);assert.equal(waits,2);
  for(const rows of [[],[{}],[{count:'0'}],[{count:-1}],[{count:0},{count:1}]])await assert.rejects(awaitExclusiveDatabase({query:async()=>({rows})}),/invalid concurrent session count/);
  await assert.rejects(awaitExclusiveDatabase({query:async()=>assert.fail('must not query')},{attempts:22}),/invalid exclusivity retry bound/);
  await assert.rejects(awaitExclusiveDatabase({query:async()=>{throw new Error('fixture database error');}}),/fixture database error/);
});
test('diagnostics report controlled assertion labels or sanitized code without raw secret values',()=>{
  let observed;
  try{assert.deepEqual([{secret:'value'}],[],'migration history/checksum mismatch');}catch(e){observed=safeFailureReason(e);}
  assert.equal(observed,'migration history/checksum mismatch');
  assert.equal(safeFailureReason({code:'ERR_ASSERTION',message:'postgresql://secret'}),'ERR_ASSERTION');
  assert.equal(safeFailureReason({code:'secret url',message:'postgresql://secret'}),'ERROR');
  assert.equal(safeFailureReason(new Error('postgresql://secret')),'ERROR');
});
