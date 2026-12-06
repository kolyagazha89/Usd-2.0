import test from 'node:test';
import assert from 'node:assert/strict';
import {runBoundedTasks} from '../src/participant/portal-photo-tasks.ts';
import {memberSportCsv} from '../src/participant/member-sport-export.ts';
test('photo loading runs at most three workers and stops scheduling when scope changes',async()=>{
 let active=0,peak=0,started=0,current=true;const releases=[];
 const tasks=Array.from({length:8},()=>async()=>{started++;active++;peak=Math.max(peak,active);await new Promise(resolve=>releases.push(resolve));active--;});
 const done=runBoundedTasks(tasks,3,()=>current);
 await Promise.resolve();assert.equal(started,3);assert.equal(peak,3);
 current=false;releases.forEach(resolve=>resolve());await done;assert.equal(started,3);assert.equal(active,0);
});
test('failed photo does not prevent other photos from loading',async()=>{
 const done=[];await runBoundedTasks([async()=>{throw Error('offline')},async()=>{done.push('loaded')}],2,()=>true);assert.deepEqual(done,['loaded']);
});
test('personal export includes only the selected season and escapes spreadsheet formulas',()=>{
 const points=[{id:'one',stage:'Кубок',date:'2026-01-01',year:2026,car:'=1+1',className:'SPL A',direction:'SPL',unit:'DB',value:150.2,place:1},{id:'two',stage:'Другой этап',date:'2025-01-01',year:2025,car:'Lada',className:'BFSPL',direction:'BFSPL',unit:'DB',value:120,place:null}];
 const csv=memberSportCsv(points,'2026');
 assert.ok(csv.includes('"\'=1+1"'));assert.ok(csv.includes('150,2'));assert.ok(!csv.includes('Другой этап'));
 assert.ok(memberSportCsv(points,'').includes('Другой этап'));
});
