import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {searchSplParticipants} from '../src/admin/results-operations-model.ts';
const klass=(id,name,number)=>({id,number:{number},class:{id:'class-'+id,name,direction:{name}}});
const reg=(id,number,lastName,classes,extra={})=>({id,participantId:id,participantNumber:number,participant:{lastName,firstName:'Иван'},status:'ACTIVE',stageInspection:{status:'PASSED'},classes,...extra});
const a=reg('a',1,'Семёнов',[klass('as','SPL',1),klass('ar','BassRace',99)]);
const b=reg('b',11,'Петров',[klass('bs','SPL',11)]);
const c=reg('c',2,'Иванов',[klass('cs','SPL',2)],{stageInspection:{status:'FAILED'}});
const d=reg('d',3,'Сидоров',[klass('db','BFSPL',3)]);
const rows=[b,c,d,a];
test('SPL search finds exact primary or SPL class number including leading zeros and full names',()=>{
 for(const term of ['1','001','№1','#001','семенов','Семёнов Иван'])assert.deepEqual(searchSplParticipants(rows,[],term).map(r=>r.id),['a'],term);
 assert.deepEqual(searchSplParticipants(rows,[],'11').map(r=>r.id),['b']);
 assert.deepEqual(searchSplParticipants(rows,[],'99'),[],'BassRace sticker does not match SPL');
});
test('SPL search excludes failed, completed, other directions and participant already on other lane',()=>{
 assert.deepEqual(searchSplParticipants(rows,[],'').map(r=>r.id),['a','b']);
 assert.deepEqual(searchSplParticipants(rows,[{registrationId:'a',registrationClassId:'as'}],'1'),[]);
 assert.deepEqual(searchSplParticipants(rows,[],'1',a),[]);
 assert.deepEqual(searchSplParticipants([...rows,reg('duplicate',12,'Семёнов',[klass('ds','SPL',12)],{participantId:'a'})],[],'Семёнов',a),[]);
});
test('protocol has no extra mode buttons; plus opens ordinary editor with SPL transition',async()=>{
 const page=await readFile(new URL('../src/admin/ResultsPage.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(page,/spl-entry-mode-actions/);
 assert.match(page,/createLabel="Внести результат" onCreate=\{\(\)=>\{setEditor\(\{mode:'single'\}\)/);
 assert.match(page,/Перейти к вводу SPL/);
});
test('SPL search results are directly selectable, not hidden in a participant select',async()=>{
 const page=await readFile(new URL('../src/admin/SplPairEditor.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(page,/<label>Участник<select/);
 assert.match(page,/searchSplParticipants\(registrations,results,terms\[i\],other\)/);
 assert.match(page,/className="spl-search-option"/);
 assert.match(page,/Участники не найдены/);
});
