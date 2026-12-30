import test from 'node:test';
import assert from 'node:assert/strict';
import {updateRegionalStaffBusyLane} from '../src/admin/regional-staff-busy-lanes.ts';
test('concurrent sibling operation completion never unlocks parent delete / disable / close',()=>{
 const lanes=new Set();
 assert.equal(updateRegionalStaffBusyLane(lanes,'inspection',true),true);
 assert.equal(updateRegionalStaffBusyLane(lanes,'partner',true),true);
 assert.equal(updateRegionalStaffBusyLane(lanes,'measurement',true),true);
 assert.equal(updateRegionalStaffBusyLane(lanes,'inspection',false),true);
 assert.equal(updateRegionalStaffBusyLane(lanes,'hold',false),true);
 assert.equal(updateRegionalStaffBusyLane(lanes,'calendar',true),true);
 assert.equal(updateRegionalStaffBusyLane(lanes,'partner',false),true);
 assert.equal(updateRegionalStaffBusyLane(lanes,'calendar',false),true);
 assert.equal(updateRegionalStaffBusyLane(lanes,'measurement',false),false);
 assert.equal(updateRegionalStaffBusyLane(lanes,'draft',true),true);
 assert.equal(updateRegionalStaffBusyLane(lanes,'draft',false),false);
});
