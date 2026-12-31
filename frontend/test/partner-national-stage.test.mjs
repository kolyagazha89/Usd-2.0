import test from 'node:test';
import assert from 'node:assert/strict';
import {partnerStageUiEnabled,parsePartnerStagePortfolio,parsePartnerStage,partnerStageCommand,confirmsPartnerStageWrite,canEditStage,partnerStagePath,portfolioMatchesScope} from '../src/partner-national-stages/partner-national-stage-model.ts';
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const season={id:'season-kz',year:2027,name:'Казахстан 2027',status:'ACTIVE',isActive:true};
const scope={countryCode:'KZ',seriesCode:'USD_KZ'};
const row={id:uuid(1),seasonId:season.id,stageNumber:1,name:'Астана',city:'Астана',calendarDate:'2027-06-05',status:'DRAFT',editable:true,revision:'2026-12-31T08:30:00.001Z'};
const response={...scope,seasons:[season],stages:[row],capability:'OWN_NATIONAL_STAGE_ADMIN_V1',globalAuthority:false,publishAuthorized:false,limit:500};
const commandInput={seasonId:season.id,name:' Новый этап ',city:' ',calendarDate:'2027-06-06'};
test('requires the exact new gate and never venue mode',()=>{
 assert.equal(partnerStageUiEnabled('partner-national-stage-admin-v1',false),true);
 assert.equal(partnerStageUiEnabled('partner-event-draft-v1',false),false);
 assert.equal(partnerStageUiEnabled('partner-national-stage-admin-v1',true),false);
 assert.equal(partnerStageUiEnabled(undefined,false),false);
});
test('portfolio is one national series, explicit limited authority, no proposal or mixed scope',()=>{
 const parsed=parsePartnerStagePortfolio(response);assert.ok(parsed);
 assert.ok(portfolioMatchesScope(parsed,scope));assert.equal(portfolioMatchesScope(parsed,{countryCode:'BY',seriesCode:'USD_BY'}),false);
 assert.ok(parsePartnerStagePortfolio({...response,stages:[],seasons:[]}));
 for(const change of [{countryCode:'RU'},{seriesCode:'INT'},{globalAuthority:true},{publishAuthorized:true},{limit:501},{capability:'OWN_NATIONAL_EVENT_PROPOSAL_DRAFT_V1'},{extra:'unsafe'},{seasons:[season,season]},{stages:[row,row]},{stages:[row,{...row,id:uuid(2)}]},{stages:[{...row,seasonId:'foreign'}]},{stages:[{...row,countryCode:'BY'}]},{stages:[{...row,revision:uuid(9)}]},{stages:[{...row,calendarDate:'2027-02-29'}]}]) assert.equal(parsePartnerStagePortfolio({...response,...change}),null,JSON.stringify(change));
});
test('the draft stage itself is created by POST and updated only by exact revision CAS',()=>{
 const parsed=parsePartnerStagePortfolio(response);
 const create=partnerStageCommand(parsed,null,commandInput,uuid(2));
 assert.deepEqual(create,{operationId:uuid(2),seasonId:season.id,name:'Новый этап',city:null,calendarDate:'2027-06-06'});
 const edit=partnerStageCommand(parsed,row,{...commandInput,city:'Астана'},uuid(3));
 assert.deepEqual(edit,{operationId:uuid(3),expectedRevision:row.revision,name:'Новый этап',city:'Астана',calendarDate:'2027-06-06'});
 for(const patch of [{seasonId:'foreign'},{calendarDate:'2028-01-01'},{calendarDate:'2027-02-29'},{name:'  '},{name:'\u202efoo'}]) assert.equal(partnerStageCommand(parsed,null,{...commandInput,...patch},uuid(2)),null);
 const inactive=parsePartnerStagePortfolio({...response,seasons:[{...season,isActive:false}],stages:[{...row,editable:false}]});
 assert.equal(partnerStageCommand(inactive,null,commandInput,uuid(2)),null);
 assert.equal(canEditStage(inactive,row),false);assert.equal(canEditStage(parsed,{...row,editable:false}),false);
 for(const status of ['PUBLISHED','COMPLETED','CANCELLED']) assert.equal(canEditStage(parsed,{...row,status}),false);
 assert.equal(partnerStageCommand(parsed,{...row,revision:'2026-12-31T08:30:00.002Z'},commandInput,uuid(2)),null);
 assert.equal(partnerStagePath(row.id),'/competition-contexts/partner/stages/'+row.id);
 assert.throws(()=>partnerStagePath('../admin'));
});
test('detail identifies exact stage and mutation confirmation uses exact operation, scope snapshot and monotonic revision',()=>{
 const data=parsePartnerStagePortfolio(response);
 assert.equal(parsePartnerStage({...row,id:uuid(77)},data,row.id),null);
 assert.ok(parsePartnerStage(row,data,row.id));
 const command=partnerStageCommand(data,row,commandInput,uuid(3));
 const changed={...row,name:'Новый этап',city:null,calendarDate:'2027-06-06',revision:'2026-12-31T08:30:00.002Z',operationId:uuid(3),replayed:false};
 assert.ok(confirmsPartnerStageWrite(changed,data,row,command));
 assert.ok(confirmsPartnerStageWrite({...changed,editable:false},data,row,command),'last bounded edit becomes readonly');
 for(const patch of [{operationId:uuid(8)},{id:uuid(7)},{seasonId:'foreign'},{revision:row.revision},{status:'PUBLISHED'},{stageNumber:2},{name:'Другой'},{replayed:true}])assert.equal(confirmsPartnerStageWrite({...changed,...patch},data,row,command),null);
});
