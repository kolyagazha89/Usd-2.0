import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateTitleUrl,verifyMigrationSuffix,assertExactHistory,readCandidateSource} from './ci-national-title-retention-migrate.mjs';
const env={CI:'true',GITHUB_ACTIONS:'true',USD_NATIONAL_TITLE_CI_ONLY:'1'};
const url='postgresql://postgres:fixture@127.0.0.1:5432/usd_national_title_ci_template';
const prepared=url.replace('usd_national_title_ci_template','usd_country_sanction_title_test');
const migration=(name,sha256='a'.repeat(64))=>({name,sha256});
const evidence=migration('20270101004000_country_sanction_title_retention','7a3944a5261709ca3b9d98c36c49897780507362c87977e6c17fb89bc333c3e5');
test('requires isolated CI, specific loopback target and no hidden overrides',()=>{
 assert.equal(validateTitleUrl(url,env).pathname,'/usd_national_title_ci_template');
 for(const x of [{CI:''},{GITHUB_ACTIONS:''},{USD_NATIONAL_TITLE_CI_ONLY:'0'},{USD_VENUE_LAN_MODE:'false'},{PGOPTIONS:'-c statement_timeout=1'},{PGSERVICE:'foo'},{DIRECT_URL:'postgresql://unexpected'}])assert.throws(()=>validateTitleUrl(url,{...env,...x}));
 for(const x of [url.replace('127.0.0.1','localhost'),url.replace('postgres:fixture','app:fixture'),url.replace('usd_national_title_ci_template','usd'),url+'?options=bad',url+'#x',url.replace(':5432','')])assert.throws(()=>validateTitleUrl(x,env));
});
test('prepared fixture uses a separate exact database and explicit opt-in',()=>{
 assert.throws(()=>validateTitleUrl(prepared,env));
 assert.throws(()=>validateTitleUrl(url,{...env,USD_NATIONAL_TITLE_PREPARED_CI_ONLY:'1'}));
 assert.throws(()=>validateTitleUrl(url,{...env,USD_NATIONAL_TITLE_PREPARED_CI_ONLY:'0'}));
 assert.equal(validateTitleUrl(prepared,{...env,USD_NATIONAL_TITLE_PREPARED_CI_ONLY:'1'}).pathname,'/usd_country_sanction_title_test');
});
test('only exact title suffix after immutable prefix and unchanged schema',()=>{
 assert.deepEqual(verifyMigrationSuffix([evidence]),[evidence]);
 for(const x of [[],[evidence,evidence],[migration('20270101004000_unexpected')],[{...evidence,sha256:'f'.repeat(64)}]])assert.throws(()=>verifyMigrationSuffix(x));
 const source=readCandidateSource();assert.equal(source.length,184);assert.deepEqual(source.at(-1),evidence);
});
test('history must be exact and successful; no mutation of earlier rows is permitted',()=>{
 const prior=migration('20270101003000_country_national_cancellation_evidence');
 const row=(entry,extra={})=>({migration_name:entry.name,checksum:entry.sha256,finished:true,not_rolled_back:true,row:{id:entry.name},...extra});
 assertExactHistory([row(prior),row(evidence)],[prior,evidence],[row(prior)]);
 for(const rows of [[row(prior)],[row(prior),row(evidence,{finished:false})],[row(prior,{checksum:'x'}),row(evidence)],[row(prior,{row:{id:'changed'}}),row(evidence)]]) assert.throws(()=>assertExactHistory(rows,[prior,evidence],[row(prior)]));
});
