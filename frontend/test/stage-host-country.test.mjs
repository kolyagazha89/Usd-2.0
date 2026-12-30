import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHostCountry,hostCountryWriteBody,hostCountryReceiptMatches,hostCountryReason} from '../src/admin/stage-host-country-model.ts';
const base={stageId:'stage',seasonId:'season',seriesCode:'KZ',hostCountryCode:null,eligibleCountry:{code:'KZ',name:'Казахстан',isEnabled:false},canChange:true,reasonCode:null};
test('country editor accepts only explicit server eligibility and immutable context',()=>{
 const row=parseHostCountry(base,'stage');assert.ok(row);
 assert.deepEqual(hostCountryWriteBody(row,'KZ',true),{expectedSeasonId:'season',expectedSeriesCode:'KZ',expectedHostCountryCode:null,hostCountryCode:'KZ'});
 assert.equal(hostCountryWriteBody(row,'RU',true),null);assert.equal(hostCountryWriteBody(row,'KZ',false),null);
 for(const row of [{...base,stageId:'wrong'},{...base,hostCountryCode:undefined},{...base,canChange:undefined},{...base,eligibleCountry:{...base.eligibleCountry,isEnabled:undefined}},{...base,eligibleCountry:null},{...base,reasonCode:'STAGE_HOST_HISTORY_PROTECTED'}])assert.equal(parseHostCountry(row,'stage'),null);
 const locked=parseHostCountry({...base,canChange:false,reasonCode:'STAGE_HOST_HISTORY_PROTECTED'},'stage');assert.ok(locked);assert.equal(hostCountryWriteBody(locked,'KZ',true),null);
 assert.equal(hostCountryWriteBody({...row,hostCountryCode:'KZ'},'KZ',true),null);
});
test('receipt/readback must match every context field and country; no inferred default',()=>{
 const body=hostCountryWriteBody(parseHostCountry(base,'stage'),'KZ',true);
 const receipt={stageId:'stage',seasonId:'season',seriesCode:'KZ',hostCountryCode:'KZ'};
 assert.equal(hostCountryReceiptMatches(receipt,'stage',body),true);
 for(const value of [{...receipt,stageId:'other'},{...receipt,seasonId:'other'},{...receipt,seriesCode:'RU'},{...receipt,hostCountryCode:null},{}])assert.equal(hostCountryReceiptMatches(value,'stage',body),false);
 assert.match(hostCountryReason('STAGE_HOST_HISTORY_PROTECTED'),/истори/i);assert.match(hostCountryReason('STAGE_HOST_COUNTRY_UNAPPROVED'),/подтвержд/i);
});
