import test from 'node:test';
import assert from 'node:assert/strict';
import {memberEvents} from '../src/participant/member-events-model.ts';
const now=new Date('2026-12-06T12:00:00Z');
const r=(id,change={})=>({id,status:'ACTIVE',stage:{name:'Кубок',date:'2026-11-28',status:'COMPLETED',resultsPublishedAt:'2026-11-29'},stageInspection:{status:'PASSED'},results:[{id:'m'}],...change});
test('member events prioritize overdue equipment and reflect official statuses only',()=>{
 const rows=memberEvents([r('a',{configurationSnapshot:{configurationPending:true}}),r('b',{stage:{date:'2026-11-29',status:'PUBLISHED',resultsPublishedAt:null},stageInspection:{status:'FAILED'}}),r('c',{status:'CANCELLED'}),r('d',{stage:{isDeleted:true}})],now);
 assert.equal(rows[0].kind,'equipment');assert.deepEqual(rows.filter(e=>e.kind==='result').map(e=>e.registrationId),['a']);
 assert.ok(rows.some(e=>e.registrationId==='b'&&e.title==='Инспекция не пройдена'));
 assert.ok(rows.every(e=>['a','b'].includes(e.registrationId)));
});
test('completed configuration and future stage do not create overdue actions',()=>{
 assert.ok(!memberEvents([r('x',{configurationSnapshot:{configurationPending:true,postStageCompletion:{versionId:'v1'}}}),r('y',{stage:{date:'2027-01-01',status:'PUBLISHED'},configurationSnapshot:{configurationPending:true}})],now).some(e=>e.kind==='equipment'));
});
