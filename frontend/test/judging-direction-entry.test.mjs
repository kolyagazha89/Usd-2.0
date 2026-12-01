import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {judgingDirections,directionJudgingClasses,automaticJudgingClass,searchDirectionParticipants} from '../src/admin/results-operations-model.ts';
const klass=(id,name,number)=>({id,number:{number},class:{id:'class-'+id,name:id,direction:{name}}});
const reg=(id,number,classes,extra={})=>({id,participantId:id,participantNumber:number,status:'ACTIVE',stageInspection:{status:'PASSED'},classes,...extra});
const a=reg('a',1,[klass('as','SPL',1),klass('ab','BFSPL',1),klass('ar','BassRace',99)]);
const b=reg('b',2,[klass('bd','BDW SPL',2),klass('bh','Storm Wall',2)]);
const c=reg('c',3,[klass('cs','SPL',3)],{stageInspection:{status:'FAILED'}});
test('available direction chooser excludes BassRace and failed admissions',()=>{
 assert.deepEqual(judgingDirections([a,b,c],[]).map(d=>d.name).sort(),['BDW SPL','BFSPL','SPL','Storm Wall']);
 assert.deepEqual(judgingDirections([a,b,c],[{registrationId:'a',registrationClassId:'as'}]).map(d=>d.name).sort(),['BDW SPL','BFSPL','Storm Wall']);
});
test('class is resolved from the chosen direction, not from another registration class',()=>{
 assert.equal(automaticJudgingClass(directionJudgingClasses(a,[],'bfspl')),'ab');
 assert.equal(automaticJudgingClass(directionJudgingClasses(a,[],'spl')),'as');
 assert.equal(automaticJudgingClass(directionJudgingClasses(a,[],'bassrace')),'');
 assert.equal(automaticJudgingClass(directionJudgingClasses(a,[{registrationId:'a',registrationClassId:'ab'}],'bfspl')),'');
 assert.equal(automaticJudgingClass([klass('one','SPL',1),klass('two','SPL',1)]),'','ambiguous legacy data must never guess a class');
 assert.deepEqual(searchDirectionParticipants([a,b,c],[],'001','bfspl').map(r=>r.id),['a']);
 assert.deepEqual(searchDirectionParticipants([a,b,c],[],'002','bfspl'),[]);
});
test('new entries retain the selected direction and reset the participant, admin corrections close',async()=>{
 const page=await readFile(new URL('../src/admin/ResultsPage.tsx',import.meta.url),'utf8');
 assert.match(page,/setEditor\(\{mode:'directions'\}\)/);
 assert.match(page,/if\(v.id\)closeEditor\(\);/);
 assert.match(page,/setEditor\(\{mode:'single',direction:editor.direction,cycle:/);
 assert.match(page,/automaticJudgingClass\(choices\)/);
});
