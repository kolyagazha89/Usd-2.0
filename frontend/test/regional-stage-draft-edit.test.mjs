import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStageDraftEdit,stageEditBody,confirmsStageEdit,canOpenStageDraftEdit} from '../src/admin/regional-stage-draft-edit.ts';
const scope={stageId:'00112233-4455-4677-8899-aabbccddeeff',stageNumber:1,seriesCode:'USD_BY',seasonId:'season',year:2027,hostCountryCode:'BY'};
const raw={version:1,capability:'SCOPED_STAGE_DRAFT_EDIT_V1',stageId:scope.stageId,seriesCode:scope.seriesCode,seasonId:scope.seasonId,year:scope.year,hostCountryCode:scope.hostCountryCode,editable:true,reasonCode:null,snapshot:{name:'Этап',city:'Минск',calendarDate:'2027-01-02',stageNumber:1},editVersion:'a'.repeat(64),readOnly:true,editAuthorized:false};
test('exact scope + positive read-only proof, blocked response yields no form',()=>{
 assert.ok(parseStageDraftEdit(raw,scope));
 for(const mutation of [{stageId:'other'},{year:2028},{seriesCode:'KZ'},{hostCountryCode:'RU'},{seasonId:'other'},{editAuthorized:true},{readOnly:false},{editable:false},{editVersion:'invalid'},{reasonCode:'UNKNOWN'}])assert.equal(parseStageDraftEdit({...raw,...mutation},scope),null);
 assert.equal(parseStageDraftEdit({...raw,snapshot:{...raw.snapshot,stageNumber:2}},scope),null);
 const blocked=parseStageDraftEdit({...raw,editable:false,reasonCode:'SCOPED_STAGE_DRAFT_EDIT_GATE_CLOSED',editVersion:null,snapshot:null},scope);assert.ok(blocked);assert.equal(stageEditBody(scope,blocked,{name:'T',city:'',calendarDate:'2027-01-01'}),null);
});
test('CAS only three descriptive values, no no-op, invalid date, foreign year or control characters',()=>{
 const proof=parseStageDraftEdit(raw,scope);
 const body=stageEditBody(scope,proof,{name:' Новый этап ',city:' ',calendarDate:'2027-03-01'});
 assert.deepEqual(body,{seriesCode:'USD_BY',seasonId:'season',year:2027,hostCountryCode:'BY',expectedEditVersion:'a'.repeat(64),name:'Новый этап',city:null,calendarDate:'2027-03-01'});
 for(const fields of [{name:'Этап',city:'Минск',calendarDate:'2027-01-02'},{name:'\u202e',city:'',calendarDate:'2027-01-01'},{name:'T',city:'',calendarDate:'2027-02-29'},{name:'T',city:'',calendarDate:'2028-01-01'}])assert.equal(stageEditBody(scope,proof,fields),null);
 const receipt=parseStageDraftEdit({...raw,editVersion:'b'.repeat(64),snapshot:{name:body.name,city:body.city,calendarDate:body.calendarDate,stageNumber:1}},scope);
 assert.equal(confirmsStageEdit(receipt,body),true);assert.equal(confirmsStageEdit(proof,body),false);
});
test('only exact disabled national catalog candidate can offer editor check (server decides)',()=>{
 const option={code:'USD_BY',kind:'NATIONAL',countryCode:'BY',name:'Беларусь'},season={id:'season',year:2027,status:'DRAFT',isActive:false,name:'2027',stageCount:1};
 const row={...scope,id:scope.stageId,status:'DRAFT',registrationOpen:false,kind:null,isActiveFinal:false,name:'Этап',city:'Минск',date:'2027-01-02T12:00:00.000Z',schedule:null};
 assert.equal(canOpenStageDraftEdit(option,season,row),true);
 for(const item of [{status:'PUBLISHED'},{hostCountryCode:'RU'},{registrationOpen:true},{kind:'FINAL'},{isActiveFinal:true},{id:'invalid'},{seriesCode:'KZ'}])assert.equal(canOpenStageDraftEdit(option,season,{...row,...item}),false);
 assert.equal(canOpenStageDraftEdit({...option,kind:'INTERNATIONAL'},season,row),false);assert.equal(canOpenStageDraftEdit(option,{...season,isActive:true},row),false);
});
