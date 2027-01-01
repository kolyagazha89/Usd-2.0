import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {registrationNumberGroups} from '../src/participant/registration-number-groups.ts';

const row=(id,name,code,number,sortOrder=0,directionId='spl')=>({id,number:{number},class:{id,name,code,sortOrder,direction:{id:directionId,name:'SPL',sortOrder:1}}});
test('read-only sticker summaries group actual discipline, preserve sticker assignments and sort BassRace numerically',()=>{
 const rows=[row('cyr','Басс Рейс 139.9','GENERIC',7,0),row('racer','Bass Racer','SPL_RACER',7,1),row('code','129.9','BASS_RACE_129',7,9),row('extra','Бас Рейс 149.9','GENERIC2',8),row('ordinary','Street','SPL_STREET',7,0)];
 const original=rows.map(r=>r.id),groups=registrationNumberGroups(rows,7);
 const primary=groups.find(g=>g.number===7);
 assert.deepEqual(primary.directions.find(g=>g.name==='SPL').items.map(x=>x.id),['ordinary','racer']);
 assert.deepEqual(primary.directions.find(g=>g.name==='BassRace').items.map(x=>x.id),['code','cyr']);
 assert.deepEqual(groups.find(g=>g.number===8).directions.map(g=>[g.name,g.items.map(x=>x.id)]),[['BassRace',['extra']]]);
 assert.deepEqual(rows.map(r=>r.id),original,'display does not modify registration history');
 const [sameNamed]=registrationNumberGroups([row('a','Street','A',7,0,'spl-a'),row('b','Limited','B',7,0,'spl-b')],7);
 assert.equal(sameNamed.directions.length,2);
 assert.notEqual(sameNamed.directions[0].id,sameNamed.directions[1].id);
});
test('participant and inspection read-only views both use the canonical number grouping helper',async()=>{
 for(const path of ['../src/StaffPortal.tsx','../src/admin/InspectionsPage.tsx']){
  const text=await readFile(new URL(path,import.meta.url),'utf8');
  assert.match(text,/registrationNumberGroups\(/);
  assert.match(text,/key=\{direction\.id\}/);
 }
});
test('read-only pass, day list and detail/history labels share the same actual direction presentation',async()=>{
 for(const path of ['../src/participant/RegistrationSuccess.tsx','../src/admin/EventDayPage.tsx','../src/admin/OperationDetailCard.tsx','../src/admin/ParticipantsPage.tsx','../src/admin/CompetitionPages.tsx','../src/admin/StageTemplatePage.tsx','../src/public/PublicEventCenter.tsx']){
  const text=await readFile(new URL(path,import.meta.url),'utf8');
  assert.match(text,/registrationDirectionLabel\(/);
 }
});
