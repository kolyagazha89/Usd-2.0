import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateContinuationUrl,verifyMigrationSuffix,assertExactHistory,readCandidateSource} from './ci-national-continuation-migrate.mjs';
const env={CI:'true',GITHUB_ACTIONS:'true',USD_NATIONAL_CONTINUATION_CI_ONLY:'1'};
const url='postgresql://postgres:fixture@127.0.0.1:5432/usd_national_continuation_ci_template';
const migration=(name,sha256='a'.repeat(64))=>({name,sha256});
const subsequent=migration('20270101002000_country_subsequent_official_protocol_publication');
const evidence=migration('20270101003000_country_national_cancellation_evidence');
test('requires isolated CI, specific loopback target and no hidden overrides',()=>{
 assert.equal(validateContinuationUrl(url,env).pathname,'/usd_national_continuation_ci_template');
 for(const x of [{CI:''},{GITHUB_ACTIONS:''},{USD_NATIONAL_CONTINUATION_CI_ONLY:'0'},{USD_VENUE_LAN_MODE:'false'},{PGOPTIONS:'-c statement_timeout=1'},{PGSERVICE:'foo'},{DIRECT_URL:'postgresql://unexpected'}])assert.throws(()=>validateContinuationUrl(url,{...env,...x}));
 for(const x of [url.replace('127.0.0.1','localhost'),url.replace('postgres:fixture','app:fixture'),url.replace('usd_national_continuation_ci_template','usd'),url+'?options=bad',url+'#x',url.replace(':5432','')])assert.throws(()=>validateContinuationUrl(x,env));
});
test('only exact cancellation suffix after immutable prefix',()=>{
 assert.deepEqual(verifyMigrationSuffix([subsequent,evidence]),[subsequent,evidence]);
 for(const x of [[],[evidence],[subsequent],[evidence,subsequent],[evidence,evidence],[migration('20270101002000_unexpected'),evidence],[subsequent,{...evidence,sha256:'bad'}]])assert.throws(()=>verifyMigrationSuffix(x));
 const source=readCandidateSource();assert.equal(source.length,183);assert.equal(source.at(-1).name,evidence.name);
});
test('history must be exact and successful; no mutation of earlier rows is permitted',()=>{
 const prior=migration('20270101001000_country_national_fee_mutation');
 const row=(entry,extra={})=>({migration_name:entry.name,checksum:entry.sha256,finished:true,not_rolled_back:true,row:{id:entry.name},...extra});
 assertExactHistory([row(prior),row(evidence)],[prior,evidence],[row(prior)]);
 for(const rows of [[row(prior)],[row(prior),row(evidence,{finished:false})],[row(prior,{checksum:'x'}),row(evidence)],[row(prior,{row:{id:'changed'}}),row(evidence)]]) assert.throws(()=>assertExactHistory(rows,[prior,evidence],[row(prior)]));
});
