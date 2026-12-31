import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupEnabled,parseStageSetup,openCommand,closeCommand,checkSetupWrite,localUtc} from '../src/partner-national-stage-setup/model.ts';
const initial={stageId:'stage',revision:'2026-12-31T12:00:00.000Z',status:'UNCONFIGURED',canOpen:true,canClose:false,classes:[{classId:'a',name:'A',direction:'SPL'}],registrationStartsAt:null,registrationEndsAt:null,onlinePayment:false,configuredClasses:[]};
test('setup explicit gate, no LAN, no online payment; scoped stage receipt',()=>{
 assert.equal(setupEnabled(null,false),false);assert.equal(setupEnabled('country-stage-registration-v1',true),false);assert.equal(setupEnabled('country-stage-registration-v1',false),true);
 assert.equal(parseStageSetup({...initial,stageId:'other'},'stage'),null);assert.equal(parseStageSetup({...initial,onlinePayment:true},'stage'),null);assert.ok(parseStageSetup(initial,'stage'));
});
test('UTC period, exact eligible classes and server limit; close is a separate command',()=>{
 const data=parseStageSetup(initial,'stage'),start='2027-01-01T10:00',end='2027-01-01T12:00';
 assert.equal(localUtc('2027-02-31T10:00'),null);assert.equal(localUtc(start),'2027-01-01T10:00:00.000Z');
 assert.equal(openCommand(data,{foreign:'10'},start,end,'op'),null);assert.equal(openCommand(data,{a:'10001'},start,end,'op'),null);assert.equal(openCommand(data,{a:''},end,start,'op'),null);
 assert.deepEqual(openCommand(data,{a:''},start,end,'op').classes,[{classId:'a',participantLimit:null}]);
 assert.equal(closeCommand(data,'op'),null);
 assert.equal(closeCommand({...data,status:'OPEN',canOpen:false,canClose:true},'op').action,'CLOSE');
 assert.equal(checkSetupWrite({...initial,status:'OPEN',operationId:'op',replayed:false},'stage','wrong','OPEN'),null);
});
