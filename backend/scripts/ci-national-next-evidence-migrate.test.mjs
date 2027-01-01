import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateNextEvidenceUrl,verifyMigrationSuffix,assertExactHistory,readCandidateSource} from './ci-national-next-evidence-migrate.mjs';
const env={CI:'true',GITHUB_ACTIONS:'true',USD_NATIONAL_NEXT_EVIDENCE_CI_ONLY:'1'};
const url='postgresql://postgres:fixture@127.0.0.1:5432/usd_national_next_evidence_ci_template';
const expected=[{name:'20270101005000_country_official_correction_revision',sha256:'4a77b4959d107b7575637ea3d8547140834ad2bf738bfbe15c352bb036c2ca8c'},{name:'20270101006000_country_title_provenance',sha256:'08fbaf63af9de233cd1f057dcf1a6546524ecb0b61fec13bf0a66ed840b8f040'},{name:'20270101007000_athlete_registration_representation_receipt',sha256:'21f76d845f0aa405e7b1122cd0fb100408e268fa1be5294d170c03f6d714cc8e'}];
test('requires isolated CI, specific loopback target and no hidden overrides',()=>{
 assert.equal(validateNextEvidenceUrl(url,env).pathname,'/usd_national_next_evidence_ci_template');
 for(const x of [{CI:''},{GITHUB_ACTIONS:''},{USD_NATIONAL_NEXT_EVIDENCE_CI_ONLY:'0'},{USD_VENUE_LAN_MODE:'false'},{PGOPTIONS:'-c statement_timeout=1'},{PGSERVICE:'foo'},{DIRECT_URL:'postgresql://unexpected'}])assert.throws(()=>validateNextEvidenceUrl(url,{...env,...x}));
 for(const x of [url.replace('127.0.0.1','localhost'),url.replace('postgres:fixture','app:fixture'),url.replace('usd_national_next_evidence_ci_template','usd'),url+'?options=bad',url+'#x',url.replace(':5432','')])assert.throws(()=>validateNextEvidenceUrl(x,env));
});
test('only all three exact ordered pinned suffix migrations and integrated schema',()=>{
 assert.deepEqual(verifyMigrationSuffix(expected),expected);
 for(const x of [[],expected.slice(1),[...expected].reverse(),[...expected,expected[2]],[{...expected[0],sha256:'f'.repeat(64)},...expected.slice(1)]])assert.throws(()=>verifyMigrationSuffix(x));
 const source=readCandidateSource();assert.equal(source.length,187);assert.deepEqual(source.slice(184),expected);
});
test('prior complete row evidence unchanged after append; rolled back or wrong checksum rejected',()=>{
 const prior={name:'20270101004000_country_sanction_title_retention',sha256:'7a3944a5261709ca3b9d98c36c49897780507362c87977e6c17fb89bc333c3e5'};
 const row=(entry,extra={})=>({migration_name:entry.name,checksum:entry.sha256,finished:true,not_rolled_back:true,row:{id:entry.name},...extra});
 assertExactHistory([row(prior),...expected.map(x=>row(x))],[prior,...expected],[row(prior)]);
 for(const rows of [[row(prior)],[row(prior),...expected.map(x=>row(x,{finished:false}))],[row(prior,{checksum:'x'}),...expected.map(x=>row(x))],[row(prior,{row:{id:'changed'}}),...expected.map(x=>row(x))]])assert.throws(()=>assertExactHistory(rows,[prior,...expected],[row(prior)]));
});
