import {test} from 'node:test';
import assert from 'node:assert/strict';
import {intakeEnabled,capability,parseQuote,parseDetails,paymentBody,parseLookup} from '../src/partner-national-intake/model.ts';
const scope={countryCode:'KZ',seriesCode:'KZ',stageId:'stage'};
const digest='a'.repeat(64);
const input={stageId:'stage',participantId:'person',carId:'car',classIds:['a','b'],configurationVersionId:"config"};
const quote={...scope,...input,quoteDigest:digest,totalMinor:'400000',currencyCode:'KZT',currencyExponent:2,lines:[{kind:'BASE',quantity:1,unitMinor:'200000',totalMinor:'200000'},{kind:'ADDITIONAL_CLASS',quantity:1,unitMinor:'200000',totalMinor:'200000'}]};
const details={...scope,registrationId:'registration',participantNumber:12,assessmentRevision:1,quoteDigest:digest,totalMinor:'400000',currencyCode:'KZT',currencyExponent:2,paidMinor:'0',dueMinor:'400000',paymentAuthorized:true,onlinePaymentAuthorized:false};
test('intake disabled by default and LAN; explicit current stage scoped capability only',()=>{
 assert.equal(intakeEnabled(undefined,false),false);assert.equal(intakeEnabled('country-national-intake-v2',true),false);assert.equal(intakeEnabled('country-national-intake-v2',false),true);
 assert.deepEqual(capability({...scope,registrationAuthorized:true,paymentAuthorized:false,onlinePaymentAuthorized:false},scope),{registration:true,payment:false});
 assert.equal(capability({...scope,registrationAuthorized:true,paymentAuthorized:true,onlinePaymentAuthorized:true},scope),null);
 assert.equal(capability({...scope,countryCode:'RU',registrationAuthorized:true,paymentAuthorized:true,onlinePaymentAuthorized:false},scope),null);
});
test('quote is server money, exact scope and class selection with checked arithmetic',()=>{
 assert.equal(parseQuote(quote,input,scope)?.totalMinor,'400000');
 assert.equal(parseQuote({...quote,stageId:'foreign'},input,scope),null);
 assert.equal(parseQuote({...quote,totalMinor:'350000'},input,scope),null);
 assert.equal(parseQuote({...quote,classIds:['a','a']},input,scope),null);
});
test('payment receipt and amount are bound to exact registration, currency, scope and assessment',()=>{
 const d=parseDetails(details,scope,'registration');assert.ok(d);
 assert.equal(parseDetails({...details,dueMinor:'399999'},scope,'registration'),null);
 assert.equal(parseDetails({...details,countryCode:'BY'},scope,'registration'),null);
 assert.equal(parseDetails({...details,registrationId:'other'},scope,'registration'),null);
 const body=paymentBody(d,'CASH','op');
 assert.equal(body.amountMinor,'400000');assert.equal(body.assessmentRevision,1);assert.equal(body.confirmed,true);
 assert.equal(paymentBody({...d,paymentAuthorized:false},'CASH','op'),null);
 assert.equal(paymentBody({...d,dueMinor:'0'},'BANK_TRANSFER','op'),null);
 assert.equal(paymentBody(d,'','op'),null);
});
test('lookup rejects wrong scope and duplicate selectable car, configs or classes',()=>{
 const row={...scope,participant:{id:'person',displayName:'Synthetic'},cars:[{id:'car',brand:'Brand',model:'Model',configurations:[{id:'config',name:'Configuration',version:1}]}],classes:[{id:'a',name:'Class A'}],registrations:[],rulesSnapshot:{revisionId:'rules1',blocks:[{type:'paragraph',text:'Approved rules'}]}};
 assert.equal(parseLookup(row,scope)?.cars[0].configurations[0].id,'config');
 assert.equal(parseLookup({...row,classes:[...row.classes,...row.classes]},scope),null);
 assert.equal(parseLookup({...row,seriesCode:'INT'},scope),null);
});
test('national route may not fall through to Russian or international registration and is stage exact',async()=>{
 const {readSelfRoute,selfHref}=await import('../src/partner-national-intake/self-route.ts');
 assert.deepEqual(readSelfRoute(selfHref(scope)),scope);
 assert.equal(readSelfRoute(selfHref({...scope,countryCode:'RU'})),null);assert.equal(readSelfRoute(selfHref({...scope,seriesCode:'INT'})),null);
 assert.equal(readSelfRoute(selfHref(scope)+'&country=RU'),null);
});
test('rulebook is bounded text and tables, not executable markup or another rules route',async()=>{
 const {parseRulesSnapshot}=await import('../src/partner-national-intake/model.ts');
 const parsed=parseRulesSnapshot({revisionId:'r1',blocks:[{type:'heading',text:'Approved'},{type:'paragraph',runs:[{text:'<script>test</script>',href:'javascript:evil()'}]},{type:'table',rows:[['A','B']]}]});
 assert.deepEqual(parsed.blocks[1],{kind:'paragraph',text:'<script>test</script>'});
 assert.equal(parseRulesSnapshot({revisionId:'r1',blocks:[{type:'html',text:'bad'}]}),null);
});

test('country payment blockers use exact scoped V2 inspection transport, never legacy',async()=>{
 const {parseInspectionTarget,inspectionBlockerMessage}=await import('../src/regional-inspection/inspection-recipient-model.ts');
 const row={...scope,capability:'NATIONAL_STAGE_VEHICLE_INSPECTION_CREATE_V1',registrationId:'registration',snapshotOnly:true,globalAuthority:false,resultWriteAuthorized:false,canCreate:false,blocker:'COUNTRY_JUDGE_FEE_NOT_SETTLED',matchedNumber:null,participantNumber:null,car:null,inspection:null};
 delete row.countryCode;delete row.seriesCode;
 assert.equal(parseInspectionTarget(row,scope,125),null);assert.equal(parseInspectionTarget(row,scope,125,true)?.blocker,'COUNTRY_JUDGE_FEE_NOT_SETTLED');assert.match(inspectionBlockerMessage(row.blocker),/оплаты взноса/);
});
test('durable registration witness blocker is only accepted by the exact V2 inspection path',async()=>{
 const {parseInspectionTarget,inspectionBlockerMessage}=await import('../src/regional-inspection/inspection-recipient-model.ts');
 const row={stageId:scope.stageId,capability:'NATIONAL_STAGE_VEHICLE_INSPECTION_CREATE_V1',registrationId:'registration',snapshotOnly:true,globalAuthority:false,resultWriteAuthorized:false,canCreate:false,blocker:'COUNTRY_JUDGE_ADMISSION_WITNESS_REQUIRED',matchedNumber:null,participantNumber:null,car:null,inspection:null};
 assert.equal(parseInspectionTarget(row,scope,125),null);assert.equal(parseInspectionTarget(row,scope,125,true)?.blocker,'COUNTRY_JUDGE_ADMISSION_WITNESS_REQUIRED');assert.match(inspectionBlockerMessage(row.blocker),/история оформления регистрации/);
 const {measurementTargetError}=await import('../src/regional-measurement/measurement-recipient-model.ts');assert.match(measurementTargetError(row.blocker),/история оформления регистрации/);
});
