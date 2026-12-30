import {test} from 'node:test';
import assert from 'node:assert/strict';
import {judgeInspectionUiEnabled,parseInspectionAuthority,inspectionAuthorityBody,confirmsInspectionAuthority} from '../src/regional-inspection/inspection-authority-model.ts';
const uuid='00112233-4455-4677-8899-aabbccddeeff',op='00112233-4455-4677-8899-aabbccddee01',next='00112233-4455-4677-8899-aabbccddee02',calendar='00112233-4455-4677-8899-aabbccddee03';
const scope={countryCode:'BY',seriesCode:'USD_BY',stageId:'stage',draftRevision:uuid,calendarOperationId:calendar,calendarReceiptDigest:'a'.repeat(64),policyDigest:'b'.repeat(64),activationReleaseSha:'c'.repeat(40)};
const guard={globalAuthority:false,resultWriteAuthorized:false};
const assignment={role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage',revision:uuid};
const none={status:'NONE',releaseEnabled:true,preparation:scope,...guard};
const active={...scope,...guard,status:'ACTIVE_INSPECTION_CREATE',generation:1,operationId:op,previousOperationId:null,previousReceiptDigest:null,receiptDigest:'d'.repeat(64),createdAt:'2026-12-30T21:40:00.000Z',revokedSessionCount:2,replayed:false,capability:'NATIONAL_STAGE_VEHICLE_INSPECTION_CREATE_V1',currentInspectionAuthority:'ELIGIBLE',releaseEnabled:true,preparation:null};
test('separate judge gate, exact stage assignment and fresh admin preparation only',()=>{
 assert.equal(judgeInspectionUiEnabled('vehicle-inspection-create-v1',false),true);assert.equal(judgeInspectionUiEnabled('active-readonly-v1',false),false);assert.equal(judgeInspectionUiEnabled('vehicle-inspection-create-v1',true),false);
 const p=parseInspectionAuthority(none,'GET');assert.ok(p);
 assert.deepEqual(inspectionAuthorityBody(p,assignment,'ACTIVE_INSPECTION_CREATE',op,true),{kind:'ACTIVE_INSPECTION_CREATE',operationId:op,expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId:calendar,calendarReceiptDigest:scope.calendarReceiptDigest,draftRevision:uuid,policyDigest:scope.policyDigest});
 for(const a of [null,{...assignment,stageId:'other'},{...assignment,role:'PARTNER'},{...assignment,countryCode:'RU'}])assert.equal(inspectionAuthorityBody(p,a,'ACTIVE_INSPECTION_CREATE',op,true),null);
 assert.equal(inspectionAuthorityBody(p,assignment,'ACTIVE_INSPECTION_CREATE',op,false),null);
 for(const invalid of [{...none,releaseEnabled:false},{...none,resultWriteAuthorized:true},{...none,preparation:{...scope,stageId:null}},{...none,preparation:{...scope,countryCode:'RU'}},{...none,preparation:{...scope,seriesCode:'INT'}},{...none,preparation:{...scope,role:'JUDGE'}}])assert.equal(parseInspectionAuthority(invalid,'GET'),null);
});
test('historical terminal revoke remains available with gates off, receipt is exact and one-shot',()=>{
 const prior=parseInspectionAuthority({...active,currentInspectionAuthority:'DISABLED',releaseEnabled:false},'GET');assert.ok(prior);
 const revoke=inspectionAuthorityBody(prior,null,'REVOKED_INSPECTION_CREATE',next,false);assert.deepEqual(revoke,{kind:'REVOKED_INSPECTION_CREATE',operationId:next,expectedGeneration:1,previousOperationId:op,previousReceiptDigest:active.receiptDigest,calendarOperationId:calendar,calendarReceiptDigest:scope.calendarReceiptDigest,draftRevision:uuid,policyDigest:scope.policyDigest});
 assert.equal(inspectionAuthorityBody(prior,assignment,'ACTIVE_INSPECTION_CREATE',next,true),null);
 const terminal={...active,status:'REVOKED_INSPECTION_CREATE',generation:2,operationId:next,previousOperationId:op,previousReceiptDigest:active.receiptDigest,receiptDigest:'e'.repeat(64),releaseEnabled:false,currentInspectionAuthority:'REVOKED'};
 const p=parseInspectionAuthority(terminal,'GET');assert.ok(p);assert.ok(confirmsInspectionAuthority(p,revoke,prior));assert.equal(inspectionAuthorityBody(p,assignment,'REVOKED_INSPECTION_CREATE',calendar,false),null);assert.equal(inspectionAuthorityBody(p,assignment,'ACTIVE_INSPECTION_CREATE',calendar,true),null);
 assert.equal(confirmsInspectionAuthority(parseInspectionAuthority({...terminal,stageId:'wrong'},'GET'),revoke,prior),false);
 assert.equal(parseInspectionAuthority({...terminal,replayed:true},'GET'),null);
 const {preparation,...receipt}=terminal;
 assert.ok(parseInspectionAuthority({...receipt,currentInspectionAuthority:'NOT_EVALUATED'},'POST'));
 assert.equal(parseInspectionAuthority({...receipt,currentInspectionAuthority:'REVOKED'},'POST'),null);
});
