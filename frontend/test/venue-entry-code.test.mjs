import test from 'node:test';
import assert from 'node:assert/strict';
import {venueEntryCode} from '../src/admin/venue-entry-code.ts';
const origin='https://venue.example',sportsToken='a'.repeat(48),proof='A'.repeat(43),identity=origin+'/usd-id/'+sportsToken;
test('venue scan separates immutable sports lookup from an optional live handover proof',()=>{
 assert.deepEqual(venueEntryCode(identity,origin),{sportsToken});
 assert.deepEqual(venueEntryCode(identity+'#market-pickup='+proof,origin),{sportsToken,proof});
 assert.deepEqual(venueEntryCode('USD-MARKET-PICKUP:'+proof,origin),{proof});
 assert.deepEqual(venueEntryCode(identity+'#market-pickup=short',origin),{sportsToken});
 assert.equal(venueEntryCode('USD-MARKET-PICKUP:short',origin),null);
 assert.equal(venueEntryCode('https://elsewhere.example/usd-id/'+sportsToken+'#market-pickup='+proof,origin),null);
 assert.equal(venueEntryCode(origin+'/admin/inspections?stageId=1&registrationId=2',origin),null);
});

import {parseInspectionQr} from '../src/participant/usd-id.ts';
test('the offline scanner resolves known USD sport codes against its own stage only, with no external navigation',()=>{
 const lan='https://192.168.10.12', central='https://app.usd-russia.ru', reg='/admin/inspections?stageId=stage1&registrationId=reg1';
 assert.deepEqual(parseInspectionQr(central+'/usd-id/'+sportsToken+'#market-pickup='+proof,lan,true),{kind:'usd-id',token:sportsToken});
 assert.deepEqual(parseInspectionQr(central+reg,lan,true),{kind:'registration',stageId:'stage1',registrationId:'reg1'});
 assert.deepEqual(parseInspectionQr(reg,lan),{kind:'registration',stageId:'stage1',registrationId:'reg1'});
 for(const raw of [central+'/other',central+reg+'&stageId=other',central+reg+'#anything','https://foreign.example'+reg,'https://u@'+central.slice(8)+reg,central+':8443'+reg,central+'/usd-id/'+sportsToken+'?a=1'])assert.throws(()=>parseInspectionQr(raw,lan,true));
 assert.throws(()=>parseInspectionQr(central+reg,lan,false));
 assert.equal(venueEntryCode(central+'/usd-id/'+sportsToken+'#market-pickup='+proof,lan),null,'LAN exception is sports-only');
});
