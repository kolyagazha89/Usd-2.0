import test from 'node:test';
import assert from 'node:assert/strict';
import {stageControlProgress} from '../src/admin/stage-control-progress.ts';
const cls=(id,name)=>({id,class:{id:name,name,direction:{name:'SPL'}}});
test('class progress separates pending verification from missing measurements',()=>{
 const rows=[{id:'a',status:'ACTIVE',stageInspection:{status:'PASSED'},classes:[cls('a1','A'),cls('a2','B')],results:[{registrationClassId:'a1',verificationStatus:'PENDING'}]},{id:'b',status:'ACTIVE',stageInspection:{status:'FAILED'},classes:[cls('b1','A')],results:[{registrationClassId:'b1',verificationStatus:'VERIFIED'}]}];
 const p=stageControlProgress(rows);
 assert.equal(p.waiting,1);assert.equal(p.pendingVerification,1);assert.equal(p.measuredWithoutAdmission,1);
 assert.deepEqual(p.groups[0].classes.map(c=>[c.name,c.measured,c.waiting]),[['A',1,0],['B',0,1]]);
});
