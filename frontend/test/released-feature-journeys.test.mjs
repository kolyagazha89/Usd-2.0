import test from 'node:test';
import assert from 'node:assert/strict';
import {garageSections,resolveGarageSection,vehicleWorkspacePath} from '../src/participant/garage-workspace-model.ts';
import {featureCardState} from '../src/admin/feature-publishing-model.ts';
test('garage keeps core actions, shows optional entries only when active, and deep links are scoped to one car',()=>{
 assert.deepEqual(garageSections().map(x=>x.key),['car','equipment']);
 const active=garageSections({communityFollows:true,audioTools:true});
 assert.deepEqual(active.map(x=>x.key),['car','equipment','project','journal','calculations']);
 assert.equal(resolveGarageSection('journal',garageSections()),'car');
 assert.equal(resolveGarageSection('journal',active),'journal');
 assert.equal(resolveGarageSection('calculations',active),'calculations');
 assert.equal(resolveGarageSection('calculations',garageSections()),'car');
 assert.equal(vehicleWorkspacePath('car-1','calculations'),'/participant/car?carId=car-1&section=calculations');
 assert.equal(vehicleWorkspacePath('car-1','journal','stage-1'),'/participant/car?carId=car-1&stageId=stage-1&section=journal');
 assert.equal(vehicleWorkspacePath('car-1','equipment','stage-1'),'/participant/configurations?carId=car-1&stageId=stage-1');
});
test('publishing status is based on saved settings and distinguishes a paused shop from a hidden menu link',()=>{
 assert.equal(featureCardState(false,true,false,false),'pending-on');
 assert.equal(featureCardState(true,false,false,true),'pending-off');
 assert.equal(featureCardState(false,false,false,true),'closed');
 assert.equal(featureCardState(true,true,true,true),'paused');
 assert.equal(featureCardState(true,true,false,false),'direct');
 assert.equal(featureCardState(true,true,false,true),'public');
});
