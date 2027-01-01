import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateSanctionAlias189Url,verifyMigrationSuffix,assertExactHistory,readCandidateSource} from './ci-national-sanction-alias189-migrate.mjs';
const env={CI:'true',GITHUB_ACTIONS:'true',USD_NATIONAL_SANCTION_ALIAS189_CI_ONLY:'1'};
const url='postgresql://postgres:fixture@127.0.0.1:5432/usd_national_sanction_alias189_ci_template';
const expected=[{name:'20270101009000_country_sanction_result_alias_guard',sha256:'fceb0fc5abbb617d3372c996064982c05d6194d6443d04d73899d2031c4dda6a'}];
test('requires isolated CI, specific loopback target and no hidden overrides',()=>{
 assert.equal(validateSanctionAlias189Url(url,env).pathname,'/usd_national_sanction_alias189_ci_template');
 for(const x of [{CI:''},{GITHUB_ACTIONS:''},{USD_NATIONAL_SANCTION_ALIAS189_CI_ONLY:'0'},{USD_VENUE_LAN_MODE:'false'},{PGOPTIONS:'-c statement_timeout=1'},{PGSERVICE:'foo'},{NODE_OPTIONS:'--require unsafe'},{DOTENV_CONFIG_PATH:'unsafe'},{DIRECT_URL:'postgresql://unexpected'}])assert.throws(()=>validateSanctionAlias189Url(url,{...env,...x}));
 for(const x of [url.replace('127.0.0.1','localhost'),url.replace('postgres:fixture','app:fixture'),url.replace('usd_national_sanction_alias189_ci_template','usd'),url+'?options=bad',url+'#x',url.replace(':5432','')])assert.throws(()=>validateSanctionAlias189Url(x,env));
});
test('only the exact pinned 189 append and unchanged 188 model schema',()=>{
 assert.deepEqual(verifyMigrationSuffix(expected),expected);
 for(const x of [[],[...expected,expected[0]],[{...expected[0],sha256:'f'.repeat(64)},...expected.slice(1)]])assert.throws(()=>verifyMigrationSuffix(x));
 const source=readCandidateSource();assert.equal(source.length,189);assert.deepEqual(source.slice(188),expected);
});
test('prior complete row evidence unchanged after append; rolled back or wrong checksum rejected',()=>{
 const prior={name:'20270101008000_country_correction_alias_sanction_guard',sha256:'1443b5f69664e306cc9d03a890863543963d531bf9782845567d49bf4b2ef3da'};
 const row=(entry,extra={})=>({migration_name:entry.name,checksum:entry.sha256,finished:true,not_rolled_back:true,row:{id:entry.name},...extra});
 assertExactHistory([row(prior),...expected.map(x=>row(x))],[prior,...expected],[row(prior)]);
 for(const rows of [[row(prior)],[row(prior),...expected.map(x=>row(x,{finished:false}))],[row(prior,{checksum:'x'}),...expected.map(x=>row(x))],[row(prior,{row:{id:'changed'}}),...expected.map(x=>row(x))]])assert.throws(()=>assertExactHistory(rows,[prior,...expected],[row(prior)]));
});

test('prepared 188 synthetic fixture name has separate explicit opt-in',()=>{
 const prepared=url.replace('usd_national_sanction_alias189_ci_template','usd_country_sanction_alias_test');
 assert.throws(()=>validateSanctionAlias189Url(prepared,env));
 assert.equal(validateSanctionAlias189Url(prepared,{...env,USD_NATIONAL_SANCTION_ALIAS189_PREPARED_CI_ONLY:'1'}).pathname,'/usd_country_sanction_alias_test');
 for(const env2 of [{...env,USD_NATIONAL_SANCTION_ALIAS189_PREPARED_CI_ONLY:'0'},{...env,USD_NATIONAL_SANCTION_ALIAS189_PREPARED_CI_ONLY:'1'}])assert.throws(()=>validateSanctionAlias189Url(url,env2));
});
