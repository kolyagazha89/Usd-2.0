import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingQueue,queueCsv,queueResultPath} from '../src/admin/pending-queue.ts';
import {stageCalendarFile} from '../src/public/stage-calendar-file.ts';
import {createInFlightReads} from '../src/public/in-flight-reads.ts';
const registration={id:'reg',participantNumber:35,participant:{lastName:'Иванов',firstName:'Иван'},car:{brand:'Lada',model:'Vesta'}};
const row=(id,direction,number)=>({id,registration,registrationClass:{id,number:{number},class:{name:direction+' 1',direction:{name:direction}}}});
const groups=[{id:'a',name:'SPL',rows:[row('a','SPL',35),row('b','SPL',3)]},{id:'r',name:'BassRace',rows:[row('r','BassRace',36)]}];
test('call-up list is sorted by actual class number; BassRace cannot launch single entry',()=>{
 assert.deepEqual(pendingQueue(groups,'ALL','').map(r=>r.number),[3,35,36]);
 assert.deepEqual(pendingQueue(groups,'r','№36').map(r=>r.id),['r']);
 assert.equal(queueResultPath('stage',pendingQueue(groups,'r','')[0]),null);
 assert.equal(queueResultPath('stage',pendingQueue(groups,'a','')[0]),'/admin/results?stageId=stage&registrationId=reg&entry=1&judgingDirection=spl');
});
test('CSV escapes user-supplied formulas and separators',()=>{
 const csv=queueCsv([{...pendingQueue(groups,'a','')[0],name:'=1+1; "test"'}]);
 assert.ok(csv.includes('"\'=1+1; ""test"""'));
 assert.ok(csv.startsWith('\ufeff'));
});
test('calendar uses exact UTC equivalent of Moscow start and prevents injected properties',()=>{
 const result=stageCalendarFile({id:'s',name:'Кубок\nATTENDEE:bad',date:'2027-05-01',startTimeMsk:'10:00',status:'PUBLISHED',city:'Тюмень'},new Date('2026-12-06T00:00:00Z'));
 assert.ok(result.includes('DTSTART:20270501T070000Z'));
 assert.ok(result.includes('SUMMARY:Кубок\\nATTENDEE:bad'));
 assert.ok(!result.includes('\r\nATTENDEE:bad'));
 assert.ok(!result.includes('DTEND:'));
 assert.equal(stageCalendarFile({id:'s',date:'2027-05-01',status:'CANCELLED'}),null);
});
test('concurrent identical reads share a request, but settled results and errors are never cached',async()=>{
 const reads=createInFlightReads();let calls=0;
 const read=()=>{calls++;return Promise.resolve({calls})};
 const [a,b]=await Promise.all([reads.run('a',read),reads.run('a',read)]);
 assert.deepEqual(a,b);assert.equal(calls,1);
 await reads.run('a',read);assert.equal(calls,2);
 await assert.rejects(reads.run('b',()=>Promise.reject(Error('offline'))));
 await reads.run('b',read);assert.equal(calls,3);
});
test('mixed imported BassRace call-up rows do not offer ordinary measuring desk',()=>{
 const mixed=(id,name,code)=>({id,registration,registrationClass:{id,number:{number:35},class:{name,code,direction:{name:'SPL'}}}});
 const rows=pendingQueue([{id:'spl',name:'SPL',rows:[mixed('a','Бас Рейс 139.9'),mixed('b','129.9','BASS_RACE_129'),mixed('c','Bass Racer','SPL_RACER')]}],'ALL','');
 assert.equal(queueResultPath('stage',rows.find(r=>r.id==='a')),null);
 assert.equal(queueResultPath('stage',rows.find(r=>r.id==='b')),null);
 assert.match(queueResultPath('stage',rows.find(r=>r.id==='c')),/judgingDirection=spl$/);
});
