import test from 'node:test';
import assert from 'node:assert/strict';
import {canPlanRegionalStaffActor,parseRegionalStaffProjection,initialRegionalSelection,changeRegionalRole,changeRegionalCountry,regionalStaffWriteBody,scopedStageProof,confirmsRegionalWrite} from '../src/admin/regional-staff-draft-model.ts';
const revision='00112233-4455-4677-8899-aabbccddeeff',nextRevision='00112233-4455-4677-8899-aabbccddee01';
const ru={countryCode:'RU',countryName:'Россия',seriesCode:'RU',seriesName:'USD Россия',enabled:true};
const by={countryCode:'BY',countryName:'Беларусь',seriesCode:'USD_BY',seriesName:'USD Беларусь',enabled:false};
const roles=[{role:'PARTNER',label:'Партнёр',permissions:['Сезоны и этапы своей страны','Подготовка черновиков этапов','Спортивная статистика своей страны']},{role:'JUDGE',label:'Судья',permissions:['Этапы в назначенной стране или конкретный этап','Регистрация и номера на этапе','Проведение инспекции','Первичный ввод результатов']}];
const saved={role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by',revision};
const payload=(assignment=null)=>({version:1,capability:'REGIONAL_STAFF_DRAFT_ONLY',activationAuthorized:false,userId:'u1',editable:true,roles,countries:[ru,by],assignment});
const parse=(a=null)=>parseRegionalStaffProjection(payload(a),'u1');
test('only explicit verified central ADMIN has regional planning UI',()=>{
 const admin={role:'ADMIN',sportAuthorityMode:'LEGACY_RU',emailVerifiedAt:'2026-01-01'};
 assert.equal(canPlanRegionalStaffActor(admin),true);
 assert.equal(canPlanRegionalStaffActor(admin,true),false);
 for(const user of [{...admin,role:'PARTICIPANT',customRole:{permissions:{users:['*']}}},{...admin,sportAuthorityMode:'SCOPED'},{...admin,sportAuthorityMode:undefined},{...admin,emailVerifiedAt:'invalid'},{...admin,isActive:false}])assert.equal(canPlanRegionalStaffActor(user),false);
});
test('projection validates exact target and canonical national catalogue, activation disabled',()=>{
 assert.deepEqual(parse(saved)?.assignment,saved);
 for(const invalid of [{...payload(),userId:'other'},{...payload(),activationAuthorized:true},{...payload(),editable:1},{...payload(),countries:[ru,{...by,seriesCode:'INT'}]},{...payload(),countries:[ru,{...by,seriesCode:'RU'}]},{...payload(),countries:[ru,by,{...by,countryCode:'DE'}]},{...payload(),countries:[ru,by,by]},{...payload(),roles:[roles[0],roles[0]]},{...payload(),roles:[roles[0],{...roles[1],permissions:[]}]},{...payload(saved),assignment:{...saved,revision:'old'}},{...payload(saved),assignment:{...saved,role:'PARTNER'}},{...payload(saved),assignment:{...saved,seriesCode:'RU'}}])assert.equal(parseRegionalStaffProjection(invalid,'u1'),null);
});
test('country and role changes never accidentally widen stored stage scope',()=>{
 const data=parse(saved),original=initialRegionalSelection(saved);
 assert.equal(original.scope,'stage');assert.equal(original.stage,null);assert.equal(regionalStaffWriteBody(data,original),null);
 const form=changeRegionalCountry(original,'RU');assert.equal(form.scope,'');assert.equal(form.stage,null);assert.equal(regionalStaffWriteBody(data,form),null);
 assert.equal(changeRegionalRole(form,'JUDGE').scope,'');
 assert.deepEqual(regionalStaffWriteBody(data,{...form,scope:'country'}),{expectedRevision:revision,role:'JUDGE',countryCode:'RU',stageId:null});
 assert.deepEqual(regionalStaffWriteBody(data,changeRegionalRole(form,'PARTNER')),{expectedRevision:revision,role:'PARTNER',countryCode:'RU',stageId:null});
});
test('stage proof follows canonical series/season, not host, and cancelled stage is excluded',()=>{
 const season={id:'season-by',year:2027,name:'Сезон',status:'ACTIVE',isActive:true,stageCount:1};
 const row={id:'stage-by',seasonId:'season-by',seriesCode:'USD_BY',stageNumber:1,name:'Этап',city:'Москва',date:'2027-01-01T10:00:00.000Z',hostCountryCode:'RU',status:'PUBLISHED',registrationOpen:true,kind:'REGULAR',isActiveFinal:false,schedule:null};
 const proof=scopedStageProof(by,season,row);assert.deepEqual(proof,{stageId:'stage-by',seasonId:'season-by',countryCode:'BY',seriesCode:'USD_BY'});
 for(const stage of [{...row,seriesCode:'RU'},{...row,seasonId:'other'},{...row,status:'CANCELLED'},{...row,status:'INVALID'}])assert.equal(scopedStageProof(by,season,stage),null);
 const form={role:'JUDGE',countryCode:'BY',scope:'stage',stage:proof};
 assert.deepEqual(regionalStaffWriteBody(parse(),form),{expectedRevision:null,role:'JUDGE',countryCode:'BY',stageId:'stage-by'});
 for(const state of [{...form,stage:{...proof,countryCode:'RU'}},{...form,stage:{...proof,seriesCode:'RU'}},{...form,stage:null},{...form,scope:'country'},{...form,scope:'invalid',stage:null},{...form,role:'PARTNER'}])assert.equal(regionalStaffWriteBody(parse(),state),null);
 assert.equal(regionalStaffWriteBody({...parse(),editable:false},form),null);
 assert.equal(regionalStaffWriteBody(parse(saved),form),null);
});
test('successful write requires exact scope and new revision, no silent broadening',()=>{
 const body={expectedRevision:revision,role:'JUDGE',countryCode:'BY',stageId:'stage-new'};
 const next={...saved,stageId:'stage-new',revision:nextRevision};
 assert.equal(confirmsRegionalWrite(parse(next),body,'USD_BY'),true);
 for(const invalid of [{...next,stageId:null},{...next,stageId:'other'},{...next,revision},{...next,countryCode:'RU',seriesCode:'RU'}])assert.equal(confirmsRegionalWrite(parse(invalid),body,'USD_BY'),false);
});
