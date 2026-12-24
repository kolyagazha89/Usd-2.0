import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeWalkInEquipment,walkInEquipmentReadiness,walkInStepProgress,walkInNextStep,walkInConfigurationOptions,walkInConsentAfterSelection,canSubmitWalkIn,chooseWalkInClass,findConfirmedWalkInRegistration,searchWalkInProfiles,retainWalkInConfiguration} from '../src/admin/walk-in-form-journey.ts';
const registration={participantId:'person',carId:'car',classIds:['c1'],primaryClassCount:1,legalReady:true,privacyConsent:true,termsAccepted:true,rulesAccepted:true,protocolConsent:true};
test('on-site registration gates each stage without discarding data',()=>{
 assert.deepEqual(walkInStepProgress(registration),[true,true,true]);
 assert.deepEqual(walkInStepProgress({...registration,carId:''}),[false,true,true]);
 assert.equal(walkInNextStep(0,walkInStepProgress({...registration,carId:''})),0);
 assert.equal(walkInNextStep(0,walkInStepProgress(registration)),1);
 assert.equal(walkInNextStep(1,walkInStepProgress(registration)),2);
 assert.equal(walkInNextStep(2,walkInStepProgress(registration)),2);
});
test('BassRace allows extra numbers without treating more than five selections as invalid',()=>{
 const extra={...registration,classIds:['spl','br129','br139','br149','br159','brExtra'],primaryClassCount:2};
 assert.equal(walkInStepProgress(extra)[1],true);
 assert.equal(walkInStepProgress({...extra,primaryClassCount:6})[1],false);
});
test('last step requires every legal consent and approved documents',()=>{
 for(const prop of ['legalReady','privacyConsent','termsAccepted','rulesAccepted','protocolConsent'])assert.equal(walkInStepProgress({...registration,[prop]:false})[2],false,prop);
});


test('walk-in intake offers only real configurations and leaves draft-only cars unselected',()=>{
 const draft={id:'draft',version:1,additionalDescription:'USD_ON_SITE_DRAFT_PENDING'};
 const real={id:'saved',version:2};
 assert.deepEqual(walkInConfigurationOptions([{name:'Черновик',versions:[draft]}]),[]);
 assert.deepEqual(walkInConfigurationOptions([{name:'Конфигурация',versions:[draft,real]}]),
  [{id:'saved',label:'Конфигурация · v2'}]);
});

const consents={privacyConsent:true,termsAccepted:true,rulesAccepted:true,protocolConsent:true};
test('saving the current new participant draft preserves all four confirmations exactly',()=>{
 assert.deepEqual(walkInConsentAfterSelection(consents,'','new-person',true),consents);
 const partial={...consents,protocolConsent:false};
 assert.deepEqual(walkInConsentAfterSelection(partial,'','new-person',true),partial);
});
test('switching to a different existing participant clears all prior personal confirmations',()=>{
 const empty={privacyConsent:false,termsAccepted:false,rulesAccepted:false,protocolConsent:false};
 assert.deepEqual(walkInConsentAfterSelection(consents,'person-a','person-b'),empty);
 assert.deepEqual(walkInConsentAfterSelection(consents,'','existing-person'),empty);
 assert.deepEqual(walkInConsentAfterSelection(consents,'person-a',''),empty);
 assert.deepEqual(walkInConsentAfterSelection(consents,'person-a','person-b',true),empty);
 assert.deepEqual(walkInConsentAfterSelection(consents,'person-a','person-a'),consents);
});
test('successful new profile selection keeps the consent state instead of an unconditional participant effect reset',async()=>{
 const {readFile}=await import('node:fs/promises');
 const source=await readFile(new URL('../src/admin/InspectionsPage.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(source,/useEffect\(\(\)=>\{setProtocolConsent\(false\)\},\[participantId\]\)/);
 assert.match(source,/selectParticipant\(created\.participantId,true\)/);
 assert.match(source,/walkInConsentAfterSelection\(/);
});

test('direct registration from classes is gated by all readiness flags',()=>{
 assert.equal(canSubmitWalkIn(1,[true,true,true]),true);
 assert.equal(canSubmitWalkIn(2,[true,true,true]),true);
 assert.equal(canSubmitWalkIn(0,[true,true,true]),false);
 for(const readiness of [[false,true,true],[true,false,true],[true,true,false]])assert.equal(canSubmitWalkIn(1,readiness),false);
});
test('one tap switches class inside one direction while BassRace allows several selections',()=>{
 const cls=(id,direction)=>({classId:id,class:{id,direction:{id:direction,name:direction}}});
 const options=[cls('a','SPL'),cls('b','SPL'),cls('c','BFSPL'),cls('d','BassRace'),cls('e','BassRace')];
 assert.deepEqual(chooseWalkInClass(['a','c'],'b',options),['c','b']);
 assert.deepEqual(chooseWalkInClass(['a','d'],'e',options),['a','d','e']);
 assert.deepEqual(chooseWalkInClass(['a','c'],'a',options),['c']);
 assert.deepEqual(chooseWalkInClass(['a'],'unknown',options),['a']);
});

test('gate choice rejects a sixth distinct direction, replaces a class at the limit and permits extra BassRace',()=>{
 const cls=(id,direction,active=true)=>({classId:id,isActive:active,class:{id,name:id,direction:{id:direction,name:direction}}});
 const options=[...Array.from({length:6},(_,n)=>cls('r'+n,'direction'+n)),cls('replacement','direction0'),cls('br1','BassRace'),cls('br2','BassRace'),cls('inactive','direction0',false),{classId:'legacyBass',class:{name:'SPL BassRace 139.9',direction:{id:'direction0',name:'SPL'}}}];
 const five=['r0','r1','r2','r3','r4'];
 assert.deepEqual(chooseWalkInClass(five,'r5',options),five);
 assert.deepEqual(chooseWalkInClass(five,'inactive',options),five);
 const withBass=chooseWalkInClass(chooseWalkInClass(five,'br1',options),'br2',options);
 assert.deepEqual(withBass,[...five,'br1','br2']);
 assert.deepEqual(chooseWalkInClass(withBass,'legacyBass',options),[...withBass,'legacyBass']);
 assert.deepEqual(chooseWalkInClass(withBass,'replacement',options),['r1','r2','r3','r4','br1','br2','replacement']);
 assert.deepEqual(five,['r0','r1','r2','r3','r4']);
});

test('lost registration reply is recovered only by exact active stage/car/participant identity',()=>{
 const scope={stageId:'s',carId:'c',participantId:'p'};
 const rows=[{...scope,id:'cancelled',status:'CANCELLED'},{...scope,id:'other-stage',stageId:'x',status:'ACTIVE'},{...scope,id:'wrong-person',participantId:'q',status:'ACTIVE'},{...scope,id:'saved',status:'ACTIVE'}];
 assert.equal(findConfirmedWalkInRegistration(rows,scope),'saved');
 assert.equal(findConfirmedWalkInRegistration(rows.slice(0,3),scope),null);
 assert.throws(()=>findConfirmedWalkInRegistration([...rows,{...scope,id:'duplicate',status:'ACTIVE'}],scope));
 assert.throws(()=>findConfirmedWalkInRegistration({unexpected:true},scope));
});
test('gate search accepts first/last name in either order, ё and repeated whitespace without creating a duplicate roster',()=>{
 const profiles=[{id:'a',lastName:'Семёнов',firstName:'Иван',middleName:'Петрович'},{id:'b',lastName:'Иванов',firstName:'Семён'}];
 assert.deepEqual(searchWalkInProfiles(profiles,'  Иван   Семенов  ').map(p=>p.id),['a']);
 assert.deepEqual(searchWalkInProfiles(profiles,'Семёнов Петрович').map(p=>p.id),['a']);
 assert.deepEqual(searchWalkInProfiles(profiles,'   '),[]);
});

test('refresh preserves a still-valid selected configuration and falls back only when it disappears',()=>{
 const options=[{id:'one',label:'One'},{id:'two',label:'Two'}];
 assert.equal(retainWalkInConfiguration(options,'two'),'two');
 assert.equal(retainWalkInConfiguration(options,'old'),'one');
 assert.equal(retainWalkInConfiguration([],'two'),'');
});

test('gate uses only the chosen version, canonical stage requirement and an explicit equipment projection',()=>{
 const configs=[{name:'Первая',versions:[{id:'one',registrationEquipmentZones:['SUB']}]},{name:'Вторая',versions:[{id:'two',registrationEquipmentZones:['FRONT','REAR']}]},{name:'Старая LAN',versions:[{id:'legacy'}]}];
 assert.equal(walkInEquipmentReadiness(configs,'one','SUB').state,'ready');
 assert.deepEqual(walkInEquipmentReadiness(configs,'one','FRONT'),{state:'missing',label:'Не указана фронтальная акустика'});
 assert.equal(walkInEquipmentReadiness(configs,'two','FRONT').state,'ready');
 for(const [id,zone] of [['legacy','SUB'],['one',undefined],['unknown','SUB'],['','SUB']])assert.equal(walkInEquipmentReadiness(configs,id,zone).state,'unknown');
 assert.equal(walkInEquipmentReadiness(configs,'one',null).state,'unrestricted');
 assert.equal(canSubmitWalkIn(1,walkInStepProgress({...registration,equipmentConflict:true})),false);
 assert.equal(walkInNextStep(1,walkInStepProgress({...registration,equipmentConflict:true})),1);
});

test('the first-step equipment summary distinguishes ready, missing, mixed and legacy directions',()=>{
 assert.equal(summarizeWalkInEquipment(['ready','ready']),'ready');
 assert.equal(summarizeWalkInEquipment(['missing','missing']),'missing');
 assert.equal(summarizeWalkInEquipment(['ready','missing']),'partial');
 assert.equal(summarizeWalkInEquipment(['unrestricted','missing']),'partial');
 assert.equal(summarizeWalkInEquipment(['unrestricted']),'unrestricted');
 assert.equal(summarizeWalkInEquipment(['unknown','missing']),'unknown');
 assert.equal(summarizeWalkInEquipment([]),'unknown');
});
