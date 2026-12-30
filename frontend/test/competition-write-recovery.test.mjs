import test from 'node:test';
import assert from 'node:assert/strict';
import { matchSavedMeasurement, matchSavedInspection, needsWriteReadback, matchSavedOnSiteRegistration, matchSavedParticipantRegistration, recoveryRows, summarizeBulkInspectionReadback, compareRegistrationClasses, isMeasurementReceipt, measurementPostProcessingWarnings } from '../src/admin/competition-write-recovery.ts';

const request = { registrationId:'reg', registrationClassId:'class', value:'151,125', notes:' Fixture ', place:'' };
const row = { id:'result', registration:{id:'reg'}, registrationClassId:'class', value:'151.125', notes:'Fixture', place:2, createdByUserId:'judge' };

test('measurement recovery requires exact decision, scope, and acting account',()=>{
 assert.equal(matchSavedMeasurement([row],request,'judge'),'confirmed');
 assert.equal(matchSavedMeasurement([row],{...request,notes:'Other'},'judge'),'different');
 assert.equal(matchSavedMeasurement([row],{...request,place:1},'judge'),'different');
 assert.equal(matchSavedMeasurement([row],{...request,value:'151,126'},'judge'),'different');
 assert.equal(matchSavedMeasurement([row],request,'different-judge'),'different');
 assert.equal(matchSavedMeasurement([{...row,createdByUserId:null}],request,'judge'),'different');
 assert.equal(matchSavedMeasurement([{...row,registration:{id:'other'}}],request,'judge'),'missing');
 assert.equal(matchSavedMeasurement([{...row,isHistorical:true}],request,'judge'),'different');
 assert.equal(matchSavedMeasurement([row,{...row,id:'second'}],request,'judge'),'different');
 assert.equal(matchSavedMeasurement(null,request,'judge'),'unknown');
});

test('inspection checks status, comment and same judge; a different decision never counts as success',()=>{
 const decision={id:'inspection',status:'FAILED',notes:'Fixture',checkedByUserId:'judge'};
 assert.equal(matchSavedInspection(decision,{status:'FAILED',notes:' Fixture '},'judge'),'confirmed');
 assert.equal(matchSavedInspection(decision,{status:'PASSED',notes:'Fixture'},'judge'),'different');
 assert.equal(matchSavedInspection(decision,{status:'FAILED',notes:'Other'},'judge'),'different');
 assert.equal(matchSavedInspection(decision,{status:'FAILED',notes:'Fixture'},'admin'),'different');
 assert.equal(matchSavedInspection(null,{status:'FAILED'},'judge'),'missing');
});

test('only uncertain transport, server failures, or a duplicate conflict need read-back',()=>{
 for(const error of [Error('lost response'),{status:408},{status:409},{status:503},null])
  assert.equal(needsWriteReadback(error),true);
 for(const status of [400,401,403,404,422,429]) assert.equal(needsWriteReadback({status}),false);
});

test('on-site recovery accepts one active record matching vehicle, person, actor and exact classes',()=>{
 const intent={stageId:'stage',participantId:'person',carId:'car',classIds:['b','a']};
 const reg={id:'registration',stageId:'stage',participantId:'person',carId:'car',source:'ON_SITE',status:'ACTIVE',
  consentCapturedByUserId:'judge',classes:[{classId:'a'},{classId:'b'}]};
 assert.equal(matchSavedOnSiteRegistration([reg],intent,'judge').registration?.id,'registration');
 assert.equal(matchSavedOnSiteRegistration([{...reg,classes:[{classId:'a'}]}],intent,'judge').state,'different');
 assert.equal(matchSavedOnSiteRegistration([{...reg,consentCapturedByUserId:'other'}],intent,'judge').state,'different');
 assert.equal(matchSavedOnSiteRegistration([{...reg,stageId:'other'}],intent,'judge').state,'missing');
 assert.equal(matchSavedOnSiteRegistration([{...reg,status:'CANCELLED'}],intent,'judge').state,'missing');
 assert.equal(matchSavedOnSiteRegistration([reg,{...reg,id:'dupe'}],intent,'judge').state,'different');
});

test('participant confirmation requires their exact active preregistration and an authoritative list',()=>{
 const attempt={stageId:'stage',participantId:'person',carId:'car',classIds:['b','a'],configurationVersionId:'build'};
 const reg={id:'entry',stageId:'stage',participantId:'person',carId:'car',source:'PRE_REGISTRATION',status:'ACTIVE',
  configurationVersionId:'build',classes:[{classId:'a'},{classId:'b'}]};
 assert.equal(matchSavedParticipantRegistration([reg],attempt).state,'confirmed');
 assert.equal(matchSavedParticipantRegistration([{...reg,participantId:'other'}],attempt).state,'different');
 assert.equal(matchSavedParticipantRegistration([{...reg,source:'ON_SITE'}],attempt).state,'different');
 assert.equal(matchSavedParticipantRegistration([{...reg,configurationVersionId:'other'}],attempt).state,'different');
 assert.equal(matchSavedParticipantRegistration(recoveryRows({success:true}),attempt).state,'unknown');
 assert.equal(matchSavedParticipantRegistration(recoveryRows({items:[]}),attempt).state,'missing');
});

test('bulk recovery counts only the original active stage cohort, never newly arrived cars',()=>{
 const attempt={stageId:'stage',ids:['confirmed','pending','other','gone','moved','duplicate'],status:'FAILED',notes:'Fixture'};
 const decision={id:'inspection',status:'FAILED',notes:'Fixture',checkedByUserId:'judge'};
 const entry=(id,extra={})=>({id,stageId:'stage',status:'ACTIVE',...extra});
 const rows=[
  entry('confirmed',{stageInspection:decision}),entry('pending'),
  entry('other',{inspection:{...decision,checkedByUserId:'different'}}),
  entry('moved',{stageId:'other-stage',inspection:decision}),
  entry('new',{inspection:decision}),entry('duplicate'),entry('duplicate',{inspection:decision}),
 ];
 assert.deepEqual(summarizeBulkInspectionReadback(rows,attempt,'judge'),{confirmed:1,pending:1,different:1,unavailable:3});
 assert.equal(summarizeBulkInspectionReadback(null,attempt,'judge'),null);
});

test('class recovery distinguishes applied changes, unchanged state and a concurrent edit',()=>{
 const attempt={registrationId:'reg',stageId:'stage',original:['a','b'],requested:['a','c']};
 const row=(ids,extra={})=>({id:'reg',stageId:'stage',status:'ACTIVE',classes:ids.map(classId=>({classId})),...extra});
 assert.equal(compareRegistrationClasses(row(['c','a']),attempt),'confirmed');
 assert.equal(compareRegistrationClasses(row(['b','a']),attempt),'unchanged');
 assert.equal(compareRegistrationClasses(row(['c']),attempt),'different');
 assert.equal(compareRegistrationClasses(row(['a','c','c']),attempt),'unknown');
 assert.equal(compareRegistrationClasses(row(['a','c'],{stageId:'other'}),attempt),'unknown');
 assert.equal(compareRegistrationClasses(row(['a','c'],{status:'CANCELLED'}),attempt),'unknown');
});

test('a successful HTTP envelope is not a measurement receipt',()=>{
 assert.equal(isMeasurementReceipt({success:true},request,'judge'),false);
 assert.equal(isMeasurementReceipt(row,request,'judge'),true);
 assert.equal(isMeasurementReceipt({...row,createdByUserId:'someone-else'},request,'judge'),false);
 assert.equal(isMeasurementReceipt({...row,registrationClassId:'other'},request,'judge'),false);
});

test('on-site readback compares the exact deferred equipment scope, including an explicit empty scope',()=>{
 const attempt={stageId:'stage',participantId:'person',carId:'car',classIds:['a','b'],configurationVersionId:'build'};
 const reg={id:'entry',stageId:'stage',participantId:'person',carId:'car',source:'ON_SITE',status:'ACTIVE',
  consentCapturedByUserId:'judge',configurationVersionId:'build',classes:[{classId:'a'},{classId:'b'}],
  configurationSnapshot:{configurationPending:true,deferredEquipmentClassIds:['b']}};
 assert.equal(matchSavedOnSiteRegistration([reg],{...attempt,deferredEquipmentClassIds:['b']},'judge').state,'confirmed');
 assert.equal(matchSavedOnSiteRegistration([reg],{...attempt,deferredEquipmentClassIds:[]},'judge').state,'different');
 assert.equal(matchSavedOnSiteRegistration([reg],{...attempt,deferredEquipmentClassIds:['a']},'judge').state,'different');
 assert.equal(matchSavedOnSiteRegistration([{...reg,configurationSnapshot:{}}],{...attempt,deferredEquipmentClassIds:['b']},'judge').state,'different');
});

test('measurement receipt keeps derived-state warnings separate from committed write',()=>{
 assert.deepEqual(measurementPostProcessingWarnings({id:'r',postProcessingWarnings:['Рекорд не пересчитан',null,'',42,'Места не пересчитаны']}),['Рекорд не пересчитан','Места не пересчитаны']);
 assert.deepEqual(measurementPostProcessingWarnings({id:'r'}),[]);
 assert.deepEqual(measurementPostProcessingWarnings(null),[]);
});
