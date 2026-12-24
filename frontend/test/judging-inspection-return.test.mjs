import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectionFromJudgingLink,returnFromInspectionLink,rememberJudgingReturn,takeJudgingReturn,restoreSplInspectionSlots} from '../src/admin/judging-inspection-return.ts';
const scope={stageId:'stage / 1',registrationId:'reg & 1',userId:'judge',direction:'spl'};
const lane=(registrationId,registrationClassId,value='150.2')=>({registrationId,registrationClassId,value});
const empty=lane('','','');
const reg=(id,rc,status='PASSED')=>({id,participantId:id,status:'ACTIVE',stageInspection:{status},classes:[{id:rc,class:{name:'New class',direction:{name:'SPL'}}}]});
test('inspection return is stage and participant scoped, preserving only direction and opaque token in URL',()=>{
 const token=rememberJudgingReturn(scope,{slots:[lane(scope.registrationId,'old'),lane('other','other-class')],editedIndex:0});
 const inspection=new URL(inspectionFromJudgingLink(scope.stageId,scope.registrationId,scope.direction,token),'https://app.example.test');
 assert.equal(inspection.pathname,'/admin/inspections');
 assert.equal(inspection.searchParams.get('stageId'),scope.stageId);
 assert.equal(inspection.searchParams.get('registrationId'),scope.registrationId);
 assert.equal(inspection.searchParams.get('judgingDirection'),'spl');
 assert.equal(inspection.searchParams.has('value'),false);
 const back=new URL(returnFromInspectionLink(scope.stageId,scope.registrationId,inspection.searchParams),'https://app.example.test');
 assert.equal(back.pathname,'/admin/results');
 assert.equal(back.searchParams.get('entry'),'1');
 assert.equal(back.searchParams.get('judgingReturn'),token);
 assert.equal(takeJudgingReturn({...scope,userId:'another'},token),undefined);
 assert.ok(takeJudgingReturn(scope,token));
 assert.equal(takeJudgingReturn(scope,token),undefined,'one shot');
});
test('round trip replaces changed class ID and clears edited score, preserves still-valid opposite lane',()=>{
 const draft={slots:[lane(scope.registrationId,'old'),lane('other','other-class')],editedIndex:0};
 assert.deepEqual(restoreSplInspectionSlots(draft,[reg(scope.registrationId,'new'),reg('other','other-class')],[]),[lane(scope.registrationId,'new',''),lane('other','other-class')]);
 assert.deepEqual(restoreSplInspectionSlots(draft,[reg(scope.registrationId,'new','FAILED'),reg('other','other-class')],[]),[empty,lane('other','other-class')]);
 assert.deepEqual(restoreSplInspectionSlots(draft,[reg(scope.registrationId,'new'),reg('other','other-class')],[{registrationId:'other',registrationClassId:'other-class'}]),[lane(scope.registrationId,'new',''),empty]);
 assert.deepEqual(restoreSplInspectionSlots(draft,[reg(scope.registrationId,'new'),reg('other','changed')],[]),[lane(scope.registrationId,'new',''),lane('other','changed','')]);
});

test('inspection of lane two preserves lane one and discards scores from the changed class',()=>{
 const draft={slots:[lane('other','other-class','150,25'),lane(scope.registrationId,'old','151.5')],editedIndex:1};
 assert.deepEqual(restoreSplInspectionSlots(draft,[reg(scope.registrationId,'new'),reg('other','other-class')],[]),[lane('other','other-class','150,25'),lane(scope.registrationId,'new','')]);
 assert.deepEqual(restoreSplInspectionSlots(draft,[reg('other','other-class')],[]),[lane('other','other-class','150,25'),empty]);
 assert.deepEqual(restoreSplInspectionSlots(draft,[{...reg(scope.registrationId,'new'),participantId:'same'},{...reg('other','other-class'),participantId:'same'}],[]),[empty,lane(scope.registrationId,'new','')]);
});
test('foreign stage, registration or direction cannot consume an inspection handoff',()=>{
 const token=rememberJudgingReturn(scope);
 for(const wrong of [{stageId:'other-stage'},{registrationId:'other-reg'},{direction:'bfspl'}])assert.equal(takeJudgingReturn({...scope,...wrong},token),undefined);
 assert.ok(takeJudgingReturn(scope,token));
});
