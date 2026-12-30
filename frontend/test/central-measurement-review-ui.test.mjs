import test from 'node:test';
import assert from 'node:assert/strict';
import {blockerLabels,capability,detailPath,parseDetail,parseQueue,queuePath,uiEnabled,validScope,valueLabel} from '../src/central-measurement-review/review-model.ts';
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by'};
const flags={capability,snapshotOnly:true,canPromote:false,reviewDecisionAuthorized:false,resultWriteAuthorized:false,recordWriteAuthorized:false,rankingAuthorized:false,publicationAuthorized:false,financialAuthority:false,globalAuthority:false,externalNotificationDelivered:false};
const row={operationId:uuid(1),receiptDigest:'a'.repeat(64),createdAt:'2026-12-30T12:00:00.000Z',evidenceStatus:'EVIDENCE_CONSISTENT_SNAPSHOT',blockers:[],className:'SPL',stickerNumber:12,value:'145.125',unit:'DB'};
const hold={...row,evidenceStatus:'HOLD',blockers:['CURRENT_CONSENT_REQUIRED','HISTORICAL_AUTHORITY_ERASED'],className:null,stickerNumber:null,value:null,unit:null};
const queue={...scope,...flags,items:[row],nextCursor:null};
test('explicit independent gate and exact non-RU national scope only',()=>{
 assert.equal(uiEnabled('private-measurement-review-read-v1',false),true);assert.equal(uiEnabled('private-measurement-review-read-v1',true),false);assert.equal(uiEnabled(undefined,false),false);
 assert.equal(validScope({...scope,countryCode:'RU'}),false);assert.equal(validScope({...scope,seriesCode:'INT'}),false);
 assert.equal(queuePath(scope),'/competition-contexts/admin/national-measurements?countryCode=BY&seriesCode=USD_BY&stageId=stage-by');assert.match(detailPath(scope,row.operationId),/00000000-0000-4000-8000-000000000001\?countryCode=BY/);
 assert.throws(()=>queuePath(scope,'bad cursor'));assert.throws(()=>detailPath(scope,'anything'));
});
test('queue is exact scope and capability, no mutations/export/PII or extra flags',()=>{
 assert.equal(parseQueue(queue,scope).items.length,1);assert.equal(valueLabel(row),'145,125 дБ');
 for(const mutation of [{countryCode:'KZ'},{stageId:'other'},{capability:'other'},{snapshotOnly:false},{canPromote:true},{reviewDecisionAuthorized:true},{resultWriteAuthorized:true},{recordWriteAuthorized:true},{rankingAuthorized:true},{publicationAuthorized:true},{financialAuthority:true},{globalAuthority:true},{externalNotificationDelivered:true},{items:[{...row,participant:{name:'hidden'}}]},{items:[row,row]},{nextCursor:'abc'}])assert.equal(parseQueue({...queue,...mutation},scope),null);
});
test('HOLD is always redacted; known blockers and exact canonical values',()=>{
 const parsed=parseQueue({...queue,items:[hold]},scope);assert.equal(parsed.items[0].value,null);assert.equal(valueLabel(parsed.items[0]),null);assert.ok(blockerLabels.CURRENT_CONSENT_REQUIRED);
 for(const mutation of [{className:'SPL'},{stickerNumber:12},{value:'145.125'},{unit:'DB'},{blockers:[]},{blockers:['UNKNOWN']},{blockers:['ACTIVE_SANCTION','ACTIVE_SANCTION']}])assert.equal(parseQueue({...queue,items:[{...hold,...mutation}]},scope),null);
 for(const mutation of [{value:'145.1'},{value:'01.100'},{stickerNumber:0},{stickerNumber:1000001},{className:' SPL '},{unit:'OTHER'},{blockers:['ACTIVE_SANCTION']}])assert.equal(parseQueue({...queue,items:[{...row,...mutation}]},scope),null);
 assert.ok(parseQueue({...queue,items:[{...row,stickerNumber:1000000,value:'9999999.999',unit:'MPS'}]},scope));
});
test('detail freshly redacts matching receipt, rejects changed operation/digest/time/scope',()=>{
 assert.equal(parseDetail({...scope,...flags,item:hold},scope,row).evidenceStatus,'HOLD');
 for(const mutation of [{operationId:uuid(9)},{receiptDigest:'b'.repeat(64)},{createdAt:'2026-12-30T12:00:01.000Z'}])assert.equal(parseDetail({...scope,...flags,item:{...row,...mutation}},scope,row),null);
 assert.equal(parseDetail({...scope,...flags,countryCode:'KZ',item:row},scope,row),null);
 const full=Array.from({length:50},(_,i)=>({...row,operationId:uuid(i+1)}));assert.equal(parseQueue({...queue,items:full,nextCursor:'abc'},scope).nextCursor,'abc');assert.equal(parseQueue({...queue,items:[...full,{...row,operationId:uuid(51)}]},scope),null);
});
