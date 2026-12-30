import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDraftReadiness,seasonDraftBody,stageDraftBody,isDraftReceipt} from '../src/admin/regional-draft-readiness.ts';
const scope={kind:'SEASON',seriesCode:'USD_BY',year:2027,seasonId:null,seriesKind:'NATIONAL',countryCode:'BY'};
const expected={version:1,capability:'DRAFT_CREATION_READINESS_V1',...scope,readOnly:true,createAuthorized:false,writePreflightReady:true,blockers:[]};
test('only exact known server evidence allows a positive read snapshot',()=>{
 assert.deepEqual(parseDraftReadiness(expected,scope),{ready:true,blockers:[]});
 for(const mutation of [{version:2},{seriesCode:'KZ'},{countryCode:'KZ'},{seasonId:'old'},{seriesKind:'INTERNATIONAL'},{year:2028},{readOnly:false},{createAuthorized:true},{blockers:['UNKNOWN']},{blockers:['SERIES_ENABLED']},{writePreflightReady:false}]) assert.equal(parseDraftReadiness({...expected,...mutation},scope),null);
 assert.deepEqual(parseDraftReadiness({...expected,writePreflightReady:false,blockers:['SEASON_DRAFT_GATE_CLOSED']},scope),{ready:false,blockers:['SEASON_DRAFT_GATE_CLOSED']});
});
test('body is scope-bound, never includes activation, normalizes labels',()=>{
 assert.deepEqual(seasonDraftBody(scope,' Тест '),{seriesCode:'USD_BY',year:2027,expectedKind:'NATIONAL',expectedCountryCode:'BY',name:'Тест'});
 for(const label of ['',' ','a\u202e','x'.repeat(161)])assert.equal(seasonDraftBody(scope,label),null);
 assert.equal(seasonDraftBody({...scope,countryCode:'RU'},'T'),null);
});
const stage={...scope,kind:'STAGE',seasonId:'parent'},id='f0000000-0000-4000-8000-000000000001';
test('stage uses selected parent, national host, same civil year and valid date',()=>{
 const body=stageDraftBody(stage,{name:'Этап',city:' ',date:'2027-02-28'},id);
 assert.deepEqual(body,{operationId:id,seasonId:'parent',expectedSeriesCode:'USD_BY',expectedSeasonYear:2027,hostCountryCode:'BY',name:'Этап',city:null,calendarDate:'2027-02-28'});
 for(const date of ['2027-02-29','2028-01-01','2027-11-31','2027-1-01'])assert.equal(stageDraftBody(stage,{name:'Этап',city:'',date},id),null);
 assert.equal(stageDraftBody({...stage,seriesKind:'INTERNATIONAL'},{name:'Этап',city:'',date:'2027-01-01'},id),null);
 assert.equal(stageDraftBody(stage,{name:'Этап',city:'',date:'2027-01-01'},'bad'),null);
});
test('strict receipt must match exact request and never imply public activation',()=>{
 assert.equal(isDraftReceipt({id:'s',...seasonDraftBody(scope,'Тест'),status:'DRAFT',isActive:false},scope,'Тест',null),true);
 assert.equal(isDraftReceipt({id:'s',seriesCode:'USD_BY',year:2027,name:'Тест',status:'ACTIVE',isActive:true},scope,'Тест',null),false);
 const receipt={id,seasonId:'parent',seriesCode:'USD_BY',hostCountryCode:'BY',stageNumber:1,name:'Этап',city:null,calendarDate:'2027-02-28',status:'DRAFT',isDeleted:false,registrationOpen:false,startTimeMsk:null,eventTimeZone:null,startsAt:null,replayed:false};
 assert.equal(isDraftReceipt(receipt,stage,'Этап',{city:null,date:'2027-02-28'}),true);
 for(const mutation of [{seasonId:'wrong'},{hostCountryCode:'RU'},{registrationOpen:true},{eventTimeZone:'UTC'},{stageNumber:1000},{id:'invalid'},{replayed:true}])assert.equal(isDraftReceipt({...receipt,...mutation},stage,'Этап',{city:null,date:'2027-02-28'}),false);
});
