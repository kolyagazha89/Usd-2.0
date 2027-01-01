import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateWritersUrl,verifyMigrationSuffix,assertExactHistory} from './ci-national-writers-migrate.mjs';
const env={CI:'true',GITHUB_ACTIONS:'true',USD_NATIONAL_WRITERS_CI_ONLY:'1'};
const url='postgresql://postgres:fixture@127.0.0.1:5432/usd_national_writers_ci_template';
const migration=(name,sha256='a'.repeat(64))=>({name,sha256});
const i180=migration('20270101000000_country_second_official_protocol_publication');
const i181=migration('20270101001000_country_national_fee_mutation');
test('requires isolated CI, specific loopback target and no hidden connection overrides',()=>{
 assert.equal(validateWritersUrl(url,env).pathname,'/usd_national_writers_ci_template');
 for(const x of [{CI:''},{GITHUB_ACTIONS:''},{USD_NATIONAL_WRITERS_CI_ONLY:'0'},{USD_VENUE_LAN_MODE:'false'},{PGOPTIONS:'-c statement_timeout=1'},{PGSERVICE:'foo'},{DIRECT_URL:'postgresql://unexpected'}])assert.throws(()=>validateWritersUrl(url,{...env,...x}));
 for(const x of [url.replace('127.0.0.1','localhost'),url.replace('postgres:fixture','app:fixture'),url.replace('usd_national_writers_ci_template','usd'),url+'?options=bad',url+'#x',url.replace(':5432','')])assert.throws(()=>validateWritersUrl(x,env));
});
test('allows only one or both narrowly named ordered migrations, no unexpected or rewritten predecessor',()=>{
 assert.deepEqual(verifyMigrationSuffix([i180,i181]),[i180,i181]);
 assert.deepEqual(verifyMigrationSuffix([i180]),[i180]);
 assert.deepEqual(verifyMigrationSuffix([i181]),[i181]);
 for(const arr of [[],[i181,i180],[i180,i180],[migration('20270101002000_unexpected')],[i180,{...i181,sha256:'bad'}]])assert.throws(()=>verifyMigrationSuffix(arr));
});
test('history must be exact and successful; no mutation of earlier rows is permitted',()=>{
 const row=(entry,extra={})=>({migration_name:entry.name,checksum:entry.sha256,finished:true,not_rolled_back:true,row:{id:entry.name},...extra});
 assertExactHistory([row(i180),row(i181)],[i180,i181],[row(i180)]);
 for(const rows of [[row(i180)],[row(i180),row(i181,{finished:false})],[row(i180,{checksum:'x'}),row(i181)],[row(i180,{row:{id:'changed'}}),row(i181)]]) assert.throws(()=>assertExactHistory(rows,[i180,i181],[row(i180)]));
});
