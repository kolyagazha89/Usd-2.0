import {test} from 'node:test';
import assert from 'node:assert/strict';
import {countryJudgeUiEnabled,parseJudgeCandidateInput,parseJudgeCandidate,parsePartnerJudgeRoster,grantJudgeCommand,revokeJudgeCommand,parseJudgeAssignments,parseJudgeCalendar,appendJudgeRosterPage,parseJudgeReceipt} from '../src/partner-judges/country-judge-ui-model.ts';
const uuid=n=>'12345678-9abc-4def-8abc-'+String(n).padStart(12,'0');
const flags={capability:'JUDGE_ASSIGNMENT_CALENDAR_V2',calendarReadAuthorized:true,inspectionAuthorized:false,resultWriteAuthorized:false,globalAuthority:false};
const scope={countryCode:'KZ',seriesCode:'KZ'};
const rosterFlags={...flags,calendarReadAuthorized:false};
const createdAt='2026-12-31T12:00:00.000Z';
const candidate={participantId:'athlete-kz',displayName:'Тестовый судья'};
const stage={id:'stage-kz',seasonId:'season-kz',name:'Кубок Алматы',status:'PUBLISHED'};
const row={...scope,...rosterFlags,createdAt,replayed:false,assignmentId:uuid(1),operationId:uuid(2),generation:1,receiptDigest:'a'.repeat(64),seasonId:stage.seasonId,stageId:stage.id,status:'ACTIVE_JUDGE_CALENDAR',participantId:candidate.participantId,displayName:candidate.displayName,stageName:stage.name,editable:true};
const list={...scope,...rosterFlags,items:[row],stages:[stage],limit:128,nextCursor:null,release:'f'.repeat(40)};
test('explicit release gate; candidate is an exact USD public profile without arbitrary URLs',()=>{
 assert.equal(countryJudgeUiEnabled(undefined,false),false);
 assert.equal(countryJudgeUiEnabled('country-judge-assignments-v2',false),true);
 assert.equal(countryJudgeUiEnabled('country-judge-assignments-v2',true),false);
 for(const value of ['athlete-kz','/participants/athlete-kz','https://usd-russia.ru/participants/athlete-kz','https://app.usd-russia.ru/participants/athlete-kz'])assert.equal(parseJudgeCandidateInput(value),'athlete-kz');
 for(const value of ['https://evil.invalid/participants/athlete-kz','https://usd-russia.ru.evil.invalid/participants/athlete-kz','/participants/athlete-kz?email=evil','/participants/a/b','athlete@example.invalid','https://usd-russia.ru:444/participants/x','https://usd-russia.ru/participants/%2f','https://usd-russia.ru/participants/a/../x'])assert.equal(parseJudgeCandidateInput(value),null);
 assert.deepEqual(parseJudgeCandidate(candidate,'athlete-kz'),candidate);
 assert.equal(parseJudgeCandidate({...candidate,email:'secret@example.invalid'},'athlete-kz'),null);
 assert.equal(parseJudgeCandidate(candidate,'other'),null);
});
test('partner roster only accepts canonical country and no increased permissions or hidden profile metadata',()=>{
 const roster=parsePartnerJudgeRoster(list);assert.ok(roster);
 assert.equal(parsePartnerJudgeRoster({...list,globalAuthority:true}),null);
 assert.equal(parsePartnerJudgeRoster({...list,items:[{...row,countryCode:'RU'}]}),null);
 assert.equal(parsePartnerJudgeRoster({...list,items:[{...row,email:'secret@example.invalid'}]}),null);
 assert.equal(parsePartnerJudgeRoster({...list,items:[{...row,participantId:null,displayName:'hidden'}]}),null);
 assert.ok(parsePartnerJudgeRoster({...list,items:[{...row,participantId:null,displayName:null}]}));
 assert.equal(parsePartnerJudgeRoster({...list,items:[row,row]}),null);
});
test('grant command is CAS and never gets country/series from the form',()=>{
 const roster=parsePartnerJudgeRoster(list);assert.ok(roster);
 assert.equal(grantJudgeCommand(roster,candidate,'other-stage',uuid(3)),null);
 assert.equal(grantJudgeCommand(roster,candidate,stage.id,uuid(3)),null);
 assert.deepEqual(grantJudgeCommand(roster,candidate,null,uuid(3)),{operationId:uuid(3),participantId:candidate.participantId,stageId:null,expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null});
 const revoked={...row,status:'REVOKED_JUDGE_CALENDAR',generation:2,operationId:uuid(4),receiptDigest:'b'.repeat(64)};
 const revokedRoster=parsePartnerJudgeRoster({...list,items:[revoked]});assert.ok(revokedRoster);
 assert.deepEqual(grantJudgeCommand(revokedRoster,candidate,stage.id,uuid(5)),{operationId:uuid(5),participantId:candidate.participantId,stageId:stage.id,expectedGeneration:2,previousOperationId:uuid(4),previousReceiptDigest:'b'.repeat(64)});
 assert.deepEqual(revokeJudgeCommand(roster,row.assignmentId,uuid(6)),{operationId:uuid(6),expectedGeneration:1,previousOperationId:uuid(2),previousReceiptDigest:'a'.repeat(64)});
});
test('judge picker contains only current actual grants and refuses mixed/foreign calendar',()=>{
 const assignment={...flags,operationId:uuid(10),receiptDigest:'c'.repeat(64),generation:1,createdAt,replayed:false,assignmentId:uuid(1),...scope,countryName:'Казахстан',seasonId:stage.seasonId,stageId:stage.id,stageName:stage.name,status:'ACTIVE_JUDGE_CALENDAR'};
 const other={...assignment,operationId:uuid(11),assignmentId:uuid(2),countryCode:'BY',seriesCode:'USD_BY',countryName:'Беларусь',seasonId:null,stageId:null,stageName:null,status:'ACTIVE_JUDGE_CALENDAR'};
 const actual=parseJudgeAssignments({...flags,items:[assignment,other]});assert.ok(actual);
 assert.equal(parseJudgeAssignments({...flags,items:[assignment,{...other,status:'REVOKED_JUDGE_CALENDAR'}]}),null);
 assert.equal(parseJudgeAssignments({...flags,items:[assignment,{...other,seriesCode:'INT'}]}),null);
 const calendar={...flags,assignmentId:assignment.assignmentId,...scope,stageId:stage.id,stages:[{id:stage.id,seasonId:stage.seasonId,seasonName:'Сезон 2027',year:2027,stageNumber:1,name:stage.name,city:'Алматы',date:'2027-01-02T00:00:00.000Z',status:'PUBLISHED'}]};
 assert.ok(parseJudgeCalendar(calendar,assignment));
 assert.equal(parseJudgeCalendar({...calendar,assignmentId:other.assignmentId},assignment),null);
 assert.equal(parseJudgeCalendar({...calendar,countryCode:'BY'},assignment),null);
 assert.equal(parseJudgeCalendar({...calendar,stages:[{...calendar.stages[0],id:'cross-stage'}]},assignment),null);
 assert.equal(parseJudgeCalendar({...calendar,inspectionAuthorized:true},assignment),null);
});

test('paginated list must be complete and scope/release coherent; revoked hidden row can be revoked only if active',()=>{
 const rows=Array.from({length:128},(_,i)=>({...row,assignmentId:uuid(i+1),operationId:uuid(i+1000),participantId:'person-'+i}));
 const first=parsePartnerJudgeRoster({...list,items:rows,nextCursor:uuid(128)});assert.ok(first);
 assert.equal(grantJudgeCommand(first,candidate,null,uuid(3000)),null,'unknown later page cannot be treated as new grant');
 const nextRow={...row,assignmentId:uuid(129),operationId:uuid(1129),participantId:'last-person'};
 const page=parsePartnerJudgeRoster({...list,items:[nextRow]});assert.ok(page);
 const all=appendJudgeRosterPage(first,page);assert.equal(all.items.length,129);assert.equal(all.nextCursor,null);
 assert.equal(appendJudgeRosterPage(first,{...page,release:'e'.repeat(40)}),null);
 assert.equal(appendJudgeRosterPage(first,{...page,items:[{...nextRow,assignmentId:uuid(1)}]}),null);
 const hidden=parsePartnerJudgeRoster({...list,items:[{...row,participantId:null,displayName:null,stageName:null}],stages:[]});assert.ok(hidden);
 assert.deepEqual(revokeJudgeCommand(hidden,row.assignmentId,uuid(3000)),{operationId:uuid(3000),expectedGeneration:1,previousOperationId:row.operationId,previousReceiptDigest:row.receiptDigest});
 const receipt={...rosterFlags,...scope,assignmentId:row.assignmentId,operationId:row.operationId,generation:row.generation,receiptDigest:row.receiptDigest,seasonId:row.seasonId,stageId:row.stageId,status:row.status,createdAt,replayed:false};
 assert.ok(parseJudgeReceipt(receipt));assert.equal(parseJudgeReceipt({...receipt,inspectionAuthorized:true}),null);
});
