import test from 'node:test';
import assert from 'node:assert/strict';
import {judgingEntryClasses,canSubmitSplPair,submitSplPair} from '../src/admin/results-operations-model.ts';
const klass=(id,name)=>({id,class:{id:'class-'+id,name,direction:{name}}});
const reg=(id,classes,participantId=id)=>({id,participantId,status:'ACTIVE',stageInspection:{status:'PASSED'},classes});
const a=reg('a',[klass('as','SPL'),klass('ab','BFSPL'),klass('ar','BassRace')]);
const b=reg('b',[klass('bs','SPL'),klass('bd','BDW SPL'),klass('bh','Storm Wall')]);
const slot=(registrationId,registrationClassId,value='150.2')=>({registrationId,registrationClassId,value});
const empty=slot('','','');
test('SPL is exact, other measurements are individual, BassRace stays outside manual creation',()=>{
 assert.deepEqual(judgingEntryClasses(a,[],'spl').map(c=>c.id),['as']);
 assert.deepEqual(judgingEntryClasses(a,[],'single').map(c=>c.id),['ab']);
 assert.deepEqual(judgingEntryClasses(b,[],'single').map(c=>c.id),['bd','bh']);
 assert.deepEqual(judgingEntryClasses(a,[{registrationId:'a',registrationClassId:'as'}],'spl'),[]);
 assert.deepEqual(judgingEntryClasses({...a,status:'CANCELLED'},[],'spl'),[]);
 assert.deepEqual(judgingEntryClasses({...a,stageInspection:{status:'FAILED'}},[],'spl'),[]);
});
test('two distinct admitted SPL participants or one complete lane can be submitted',()=>{
 assert.equal(canSubmitSplPair([slot('a','as'),slot('b','bs')],[a,b],[]),true);
 assert.equal(canSubmitSplPair([slot('a','as'),empty],[a,b],[]),true);
 assert.equal(canSubmitSplPair([slot('a','as'),slot('b','bs','')],[a,b],[]),false);
 assert.equal(canSubmitSplPair([slot('a','ab'),empty],[a,b],[]),false);
 assert.equal(canSubmitSplPair([slot('a','as'),slot('a','as')],[a,b],[]),false);
 assert.equal(canSubmitSplPair([slot('a','as'),slot('b','bs')],[a,{...b,participantId:'a'}],[]),false);
 assert.equal(canSubmitSplPair([slot('a','as','-1'),empty],[a,b],[]),false);
 assert.equal(canSubmitSplPair([slot('a','as'),empty],[a,b],[{registrationId:'a',registrationClassId:'as'}]),false);
});
test('partial save preserves each outcome and retry can send only the failed lane',async()=>{
 const rows=[slot('a','as'),slot('b','bs')],sent=[];
 const send=async v=>{sent.push(v.registrationId);if(v.registrationId==='b')throw Error('offline')};
 const outcomes=await submitSplPair(rows,send);
 assert.deepEqual(sent,['a','b']);
 assert.deepEqual(outcomes,[{index:0,ok:true},{index:1,ok:false,error:'offline'}]);
 assert.deepEqual(await submitSplPair([empty,rows[1]],async v=>sent.push(v.registrationId)),[{index:1,ok:true}]);
 assert.deepEqual(sent,['a','b','b']);
});
test('imported BassRace classes cannot enter SPL or individual manual measurement even under generic direction',()=>{
 const item=(id,name,code,direction)=>({id,class:{id,name,code,direction:{name:direction}}});
 const mixed=reg('mix',[item('regular','Bass Racer','SPL_RACER','SPL'),item('code','129.9','BASS_RACE_129','SPL'),item('cyr','Бас Рейс 139.9','GENERIC','BFSPL'),item('single','NotBassRace','REGULAR','BFSPL')]);
 assert.deepEqual(judgingEntryClasses(mixed,[],'spl').map(c=>c.id),['regular']);
 assert.deepEqual(judgingEntryClasses(mixed,[],'single').map(c=>c.id),['single']);
 assert.equal(canSubmitSplPair([slot('mix','code'),empty],[mixed],[]),false);
});
