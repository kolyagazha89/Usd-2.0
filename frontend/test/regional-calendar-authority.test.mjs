import test from 'node:test';
import assert from 'node:assert/strict';
import {regionalCalendarUiEnabled,canProbeRegionalCalendar,parseCalendarAuthority,calendarAuthorityBody,confirmsCalendarAuthority,parseRegionalCalendar} from '../src/regional-calendar/regional-calendar-model.ts';
import {hasAdminPanelAccess,accountLanding} from '../src/navigation/accountAccess.ts';
const id='00112233-4455-4677-8899-aabbccddeeff',next='00112233-4455-4677-8899-aabbccddee01',hold='00112233-4455-4677-8899-aabbccddee02',revision='00112233-4455-4677-8899-aabbccddee03';
const guard={writeAuthorized:false,globalAuthority:false};
const preparation={role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage',holdOperationId:hold,holdReceiptDigest:'a'.repeat(64),draftRevision:revision,readPolicyDigest:'b'.repeat(64)};
const assignment={role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage',revision};
const none={status:'NONE',preparation,releaseEnabled:true,...guard};
const active={...preparation,status:'ACTIVE_READ_ONLY',operationId:id,generation:1,previousOperationId:null,previousReceiptDigest:null,activationReleaseSha:'d'.repeat(40),receiptDigest:'c'.repeat(64),createdAt:'2026-12-30T21:40:00.000Z',revokedSessionCount:2,replayed:false,capability:'NATIONAL_CALENDAR_READ_ONLY_V1',preparation:null,currentReadAuthority:'ELIGIBLE',releaseEnabled:true,...guard};
const revoked={...active,status:'REVOKED_READ_ONLY',operationId:next,generation:2,previousOperationId:id,previousReceiptDigest:active.receiptDigest,receiptDigest:'e'.repeat(64),currentReadAuthority:'REVOKED',releaseEnabled:false};
const post=r=>{const {preparation,...other}=r;return {...other,currentReadAuthority:'NOT_EVALUATED'}};
test('exact explicit frontend feature and actual SCOPED participant session; no hidden global admin',()=>{
 const user={id:'u',email:'qa@example.invalid',role:'PARTICIPANT',sportAuthorityMode:'SCOPED',customRoleId:null,customRole:null,emailVerifiedAt:'2026-01-01'};
 assert.equal(regionalCalendarUiEnabled('active-readonly-v1',false),true);assert.equal(regionalCalendarUiEnabled('true',false),false);assert.equal(regionalCalendarUiEnabled(undefined,false),false);assert.equal(regionalCalendarUiEnabled('active-readonly-v1',true),false);
 assert.equal(canProbeRegionalCalendar(user),true);
 for(const mutation of [{sportAuthorityMode:'LEGACY_RU'},{role:'ADMIN'},{customRoleId:'global'},{customRole:{id:'global'}},{emailVerifiedAt:null}])assert.equal(canProbeRegionalCalendar({...user,...mutation}),false);
 for(const stale of [{...user,role:'ADMIN'},{...user,customRoleId:'global',customRole:{permissions:{stages:['*']}}}]){assert.equal(hasAdminPanelAccess(stale),false);assert.equal(accountLanding(stale,'/admin/stages'),'/participant');}
});
test('NONE preparation exact, disabled server no preparation, activation gated both UI and server',()=>{
 const proof=parseCalendarAuthority(none,'GET');assert.ok(proof);
 const body=calendarAuthorityBody(proof,assignment,'ACTIVE_READ_ONLY',id,true);
 assert.deepEqual(body,{kind:'ACTIVE_READ_ONLY',operationId:id,expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,holdOperationId:hold,holdReceiptDigest:preparation.holdReceiptDigest,draftRevision:revision,readPolicyDigest:preparation.readPolicyDigest});
 assert.equal(calendarAuthorityBody(proof,assignment,'ACTIVE_READ_ONLY',id,false),null);
 assert.equal(calendarAuthorityBody(proof,{...assignment,stageId:null},'ACTIVE_READ_ONLY',id,true),null);
 assert.equal(parseCalendarAuthority({...none,releaseEnabled:false},'GET'),null);
 const disabled=parseCalendarAuthority({...none,releaseEnabled:false,preparation:null},'GET');assert.ok(disabled);assert.equal(calendarAuthorityBody(disabled,assignment,'ACTIVE_READ_ONLY',id,true),null);
});
test('active/stale/disabled receipt terminal revoke remains available with UI/server gates off, no reactivation',()=>{
 for(const raw of [active,{...active,currentReadAuthority:'STALE'},{...active,currentReadAuthority:'DISABLED',releaseEnabled:false}]){
  const proof=parseCalendarAuthority(raw,'GET');assert.ok(proof);assert.deepEqual(calendarAuthorityBody(proof,null,'REVOKED_READ_ONLY',next,false),{kind:'REVOKED_READ_ONLY',operationId:next,expectedGeneration:1,previousOperationId:id,previousReceiptDigest:active.receiptDigest,holdOperationId:hold,holdReceiptDigest:preparation.holdReceiptDigest,draftRevision:revision,readPolicyDigest:preparation.readPolicyDigest});
 }
 assert.ok(parseCalendarAuthority(revoked,'GET'));assert.equal(calendarAuthorityBody(parseCalendarAuthority(revoked,'GET'),assignment,'ACTIVE_READ_ONLY',next,true),null);
 for(const mutation of [{globalAuthority:true},{writeAuthorized:true},{status:'ACTIVE'},{generation:2},{currentReadAuthority:'ELIGIBLE',releaseEnabled:false},{currentReadAuthority:'NOT_EVALUATED'},{previousOperationId:id},{capability:'GLOBAL'},{stageId:undefined}])assert.equal(parseCalendarAuthority({...active,...mutation},'GET'),null);
});
test('POST receipt and GET readback exact operation, scope, lineage, policy and release semantics',()=>{
 const start=parseCalendarAuthority(none,'GET'),body=calendarAuthorityBody(start,assignment,'ACTIVE_READ_ONLY',id,true);
 assert.ok(confirmsCalendarAuthority(parseCalendarAuthority(post(active),'POST'),body,start));
 assert.ok(confirmsCalendarAuthority(parseCalendarAuthority(active,'GET'),body,start));
 assert.equal(parseCalendarAuthority(active,'POST'),null);assert.equal(parseCalendarAuthority(post(active),'GET'),null);
 assert.equal(confirmsCalendarAuthority(parseCalendarAuthority(post({...active,stageId:'wrong'}),'POST'),body,start),false);
 const prior=parseCalendarAuthority(active,'GET'),cancel=calendarAuthorityBody(prior,null,'REVOKED_READ_ONLY',next,false);
 assert.ok(confirmsCalendarAuthority(parseCalendarAuthority(post(revoked),'POST'),cancel,prior));assert.ok(confirmsCalendarAuthority(parseCalendarAuthority(revoked,'GET'),cancel,prior));
 assert.equal(confirmsCalendarAuthority(parseCalendarAuthority(post({...revoked,previousReceiptDigest:'0'.repeat(64)}),'POST'),cancel,prior),false);
});
const stage={id:'stage',seasonId:'season',seasonName:'Сезон',year:2027,stageNumber:1,name:'Этап',city:'Минск',date:'2027-01-01T12:00:00.000Z',status:'PUBLISHED'};
const calendar={capability:'NATIONAL_CALENDAR_READ_ONLY_V1',role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage',readAuthorized:true,...guard,stages:[stage]};
test('runtime read exact national single-stage or bounded country scope; rejects malformed or extra authority/data',()=>{
 assert.ok(parseRegionalCalendar(calendar));
 assert.ok(parseRegionalCalendar({...calendar,role:'PARTNER',stageId:null,stages:[]}));
 for(const mutation of [{readAuthorized:false},{writeAuthorized:true},{globalAuthority:true},{seriesCode:'INT'},{countryCode:'RU'},{role:'PARTNER'},{stages:[]},{stages:[{...stage,id:'other'}]},{stages:[{...stage,status:'DRAFT'}]},{stages:[{...stage,date:'tomorrow'}]},{stages:[{...stage,participantId:'private'}]},{stages:[stage,stage]}])assert.equal(parseRegionalCalendar({...calendar,...mutation}),null);
});
