import test from 'node:test';
import assert from 'node:assert/strict';
import {stageControlProgress} from '../src/admin/stage-control-progress.ts';
const cls=(id,direction='SPL')=>({id,class:{id:'class-'+id,name:id,direction:{name:direction}}});
const reg=(id,status,inspection,classes,results=[])=>({id,status,stageInspection:{status:inspection},classes,results});
test('counts distinct admitted class entries, not repeated measurements or cancelled registrations',()=>{
 const rows=[reg('a','ACTIVE','PASSED',[cls('a1'),cls('a2','BassRace')],[{registrationClassId:'a1'},{registrationClassId:'a1'}]),reg('b','ACTIVE','PENDING',[cls('b1')]),reg('c','CANCELLED','PASSED',[cls('c1')]),reg('d','ACTIVE','FAILED',[cls('d1')])];
 const result=stageControlProgress(rows);
 assert.equal(result.admitted,2);assert.equal(result.measured,1);assert.equal(result.waiting,1);assert.equal(result.pendingInspection,1);assert.equal(result.failedInspection,1);
 assert.equal(result.groups.find(g=>g.name==='BassRace').waiting,1);
});
test('incomplete data cannot appear as a cleared stage',()=>{
 assert.equal(stageControlProgress([{id:'x',status:'ACTIVE',stageInspection:{status:'PASSED'},classes:[cls('x')]}]).complete,false);
 assert.equal(stageControlProgress([reg('x','ACTIVE','PASSED',[],[])]).missingClasses,1);
});
