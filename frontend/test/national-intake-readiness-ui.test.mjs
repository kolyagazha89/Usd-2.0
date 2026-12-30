import test from 'node:test';
import assert from 'node:assert/strict';
import {input,parseEvidence,formatMinor,validScope,uiEnabled,labels,parseUsdIdToken,lookupInput,parseLookup,inputFromLookup} from '../src/national-intake/intake-model.ts';
const scope={countryCode:'BY',seriesCode:'USD_BY',seasonId:'season-by',stageId:'stage-by'};
const body=input(scope,'person-a','car-a','class1\nclass2');
const flags={snapshotOnly:true,registrationAuthorized:false,numberReservationAuthorized:false,paymentAuthorized:false,staffAuthorityGranted:false,legalAcceptanceCaptured:false};
const base={...scope,...flags,selectedClassCount:2,numberPlan:{primaryClassCount:2,requiredNumberCount:1}};
const hold={...base,status:'HOLD',diagnosticAmount:null,blockers:['LEGAL_COUNTRY_POLICY_MISSING','FEE_RUNTIME_DISABLED']};
const ready={...base,status:'EVIDENCE_READY',blockers:[],diagnosticAmount:{currencyCode:'BYN',currencyExponent:2,totalMinor:'35000',lines:[{kind:'BASE',quantity:1,unitMinor:'20000',totalMinor:'20000'},{kind:'ADDITIONAL_CLASS',quantity:1,unitMinor:'15000',totalMinor:'15000'}]}};
test('explicit independent build gate and scope, no RU INT, no arbitrary lookup',()=>{
 assert.equal(uiEnabled('national-intake-readiness-v1',false),true);assert.equal(uiEnabled('national-intake-readiness-v1',true),false);assert.equal(uiEnabled(undefined,false),false);
 assert.equal(validScope({...scope,countryCode:'RU'}),false);assert.equal(validScope({...scope,seriesCode:'INT'}),false);assert.equal(input(null,'p','c','a'),null);
});
test('only exact known IDs, distinct 1–100 classes and no caller authority',()=>{
 assert.deepEqual(body,{stageId:'stage-by',participantId:'person-a',carId:'car-a',classIds:['class1','class2']});
 assert.deepEqual(input(scope,' person-a ',' car-a ','class1, class2;class3').classIds,['class1','class2','class3']);
 for(const v of ['', 'a a','a,a','must/be-valid','x'.repeat(129),Array.from({length:101},(_,i)=>'c'+i).join(',')])assert.equal(input(scope,'p','c',v),null);
 assert.equal(input(scope,'person<script>','c','a'),null);
});
test('read-only exact scope and blocker vocabulary, no payable digest or authority',()=>{
 const actual=parseEvidence(hold,scope,body);assert.deepEqual(actual.blockers,hold.blockers);assert.equal(actual.diagnosticAmount,null);assert.ok(labels.LEGAL_COUNTRY_POLICY_MISSING);
 for(const mutation of [{countryCode:'KZ'},{seasonId:'other'},{registrationAuthorized:true},{numberReservationAuthorized:true},{paymentAuthorized:true},{legalAcceptanceCaptured:true},{staffAuthorityGranted:true},{snapshotOnly:false},{digest:'payable'},{selectedClassCount:1},{blockers:[]},{blockers:['UNKNOWN']},{blockers:['FEE_RUNTIME_DISABLED','FEE_RUNTIME_DISABLED']},{diagnosticAmount:ready.diagnosticAmount}])assert.equal(parseEvidence({...hold,...mutation},scope,body),null);
});
test('evidence-ready enforces exact monetary line arithmetic, currency and number plan',()=>{
 const actual=parseEvidence(ready,scope,body);assert.equal(actual.diagnosticAmount.totalMinor,'35000');assert.equal(formatMinor('35000',2),'350,00');assert.equal(formatMinor('123456789',2),'1 234 567,89');assert.equal(formatMinor('1',3),'0,001');assert.equal(formatMinor('100000',0),'100 000');
 for(const mutation of [{diagnosticAmount:null},{numberPlan:null},{numberPlan:{primaryClassCount:1,requiredNumberCount:1}},{blockers:['FEE_RUNTIME_DISABLED']}])assert.equal(parseEvidence({...ready,...mutation},scope,body),null);
 for(const mutation of [{digest:'payable'},{totalMinor:'35001'},{totalMinor:'035000'},{currencyExponent:5},{currencyCode:'RUB/USD'},{lines:[{kind:'BASE',quantity:1,unitMinor:'35000',totalMinor:'35000'}]}])assert.equal(parseEvidence({...ready,diagnosticAmount:{...ready.diagnosticAmount,...mutation}},scope,body),null);
 assert.ok(parseEvidence({...ready,numberPlan:{primaryClassCount:1,requiredNumberCount:2}},scope,body));
});

const token='a'.repeat(48),origin='https://app.usd-russia.ru',lookupBody=lookupInput(scope,origin+'/usd-id/'+token,origin);
const lookupRaw={...scope,...flags,participant:{id:'person-a',displayName:'Тестовый Участник'},cars:[{id:'car-a',brand:'Lada',model:'Granta'}],classes:[{id:'class1',name:'SPL'},{id:'class2',name:'BassRace'}]};
test('USD ID exact local token or canonical URL, never registration/foreign link/query',()=>{
 assert.equal(parseUsdIdToken(token,origin),token);assert.equal(parseUsdIdToken(origin+'/usd-id/'+token,origin),token);assert.equal(parseUsdIdToken('/usd-id/'+token,origin),token);
 for(const x of [token.toUpperCase(),origin+'/usd-id/'+token+'?a=1',origin+'/usd-id/'+token+'#x','https://other.invalid/usd-id/'+token,origin+'/a/../usd-id/'+token,'https://user@app.usd-russia.ru/usd-id/'+token,'/admin/inspections?stageId=1'])assert.equal(parseUsdIdToken(x,origin),null);
 assert.deepEqual(lookupBody,{stageId:scope.stageId,expectedCountryCode:scope.countryCode,expectedSeriesCode:scope.seriesCode,usdIdToken:token});
 assert.equal(lookupInput({...scope,countryCode:'RU'},token,origin),null);
});
test('lookup exact scope/no extra PII/privilege and bounded active options',()=>{
 const found=parseLookup(lookupRaw,scope,lookupBody);assert.equal(found.participant.displayName,'Тестовый Участник');
 for(const mutation of [{countryCode:'KZ'},{seasonId:'other'},{registrationAuthorized:true},{paymentAuthorized:true},{legalAcceptanceCaptured:true},{usdIdToken:token},{participant:{...lookupRaw.participant,phone:'hidden'}},{participant:{id:'person-a',displayName:token}},{cars:[{id:'car-a',brand:'Lada',model:'Granta',plate:'hidden'}]},{classes:[{id:'class1',name:'Bad\u001b'}]},{classes:[lookupRaw.classes[0],lookupRaw.classes[0]]},{cars:Array.from({length:65},(_,i)=>({id:'c'+i,brand:'B',model:'M'}))}])assert.equal(parseLookup({...lookupRaw,...mutation},scope,lookupBody),null);
 assert.deepEqual(inputFromLookup(scope,found,'car-a',['class2','class1']),{stageId:'stage-by',participantId:'person-a',carId:'car-a',classIds:['class2','class1']});
 assert.equal(inputFromLookup(scope,found,'other',['class1']),null);assert.equal(inputFromLookup(scope,found,'car-a',['other']),null);assert.equal(inputFromLookup(scope,found,'car-a',['class1','class1']),null);
 assert.equal(inputFromLookup(scope,{...found,cars:[...found.cars,{id:'car-b',brand:'Lada',model:'Granta'}]},'car-a',['class1']),null);
});
