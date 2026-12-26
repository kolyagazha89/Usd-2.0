import test from 'node:test';
import assert from 'node:assert/strict';
import {isMeasurementReceipt,measurementPostProcessingWarnings} from '../src/admin/competition-write-recovery.ts';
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


test('SPL exact receipts with pending-only and explicit warnings remain committed, deduplicated and are never replayed',async()=>{
 const rows=[slot('a','as'),slot('b','bs','151.125')],sent=[],warnings=new Set();
 const pendingText='Пересчёт результатов ожидает завершения. Повторно вводить замер не нужно.';
 const first={id:'result-a',registrationId:'a',registrationClassId:'as',value:'150.2',createdByUserId:'judge',postProcessingPending:true};
 const second={id:'result-b',registrationId:'b',registrationClassId:'bs',value:'151.125',createdByUserId:'judge',postProcessingWarnings:[pendingText,'Пересчёт рекордов ожидает повторной обработки.',pendingText,null]};
 assert.deepEqual(measurementPostProcessingWarnings(first),[pendingText]);
 assert.equal(isMeasurementReceipt({...first,createdByUserId:'another-judge'},rows[0],'judge'),false);
 const outcomes=await submitSplPair(rows,async v=>{
  sent.push(v.registrationId);
  const receipt=v.registrationId==='a'?first:second;
  assert.equal(isMeasurementReceipt(receipt,v,'judge'),true,'pending derived work does not weaken exact receipt validation');
  for(const warning of measurementPostProcessingWarnings(receipt))warnings.add(warning);
 });
 assert.deepEqual(outcomes,[{index:0,ok:true},{index:1,ok:true}]);
 assert.deepEqual(sent,['a','b'],'only the two original measurement requests were sent');
 assert.deepEqual([...warnings],[pendingText,'Пересчёт рекордов ожидает повторной обработки.']);
 const pending=rows.map((entry,index)=>outcomes.find(outcome=>outcome.index===index)?.ok?empty:entry);
 assert.deepEqual(await submitSplPair(pending,async v=>sent.push(v.registrationId)),[]);
 assert.deepEqual(sent,['a','b'],'acknowledged measurements are never replayed');
 assert.deepEqual(measurementPostProcessingWarnings({postProcessingPending:false}),[]);
});
