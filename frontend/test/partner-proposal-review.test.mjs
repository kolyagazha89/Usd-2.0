import {test} from 'node:test';
import assert from 'node:assert/strict';
import {command,confirms,detailPath,parseDetail,parseQueue,parseWrite,queuePath,reconciliationOutcome,uiEnabled,validScope} from '../src/partner-proposal-review/review-model.ts';
import {parsePartnerProposal,recipientProposalEditable,civilDateLabel} from '../src/partner-event-drafts/partner-event-draft-model.ts';
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),scope={countryCode:'BY',seriesCode:'USD_BY',seasonId:'season-by'};
const f={publicationAuthorized:false,financialAuthority:false,registrationAuthorized:false,globalAuthority:false},gate={...f,approvalPreflightRequired:true,reviewEnabled:true};
const x={...scope,id:uuid(1),ownerId:'partner-a',name:'Этап Минск',city:'Минск',calendarDate:'2027-05-10',revision:uuid(2),generation:1,receiptDigest:'a'.repeat(64),updatedAt:'2026-12-30T00:00:00.000Z',review:null};
const response={...f,decision:'REJECTED',operationId:uuid(3),proposalRevision:uuid(2),proposalReceiptDigest:x.receiptDigest,receiptDigest:'b'.repeat(64),stageId:null,stageNumber:null,reason:'Не подходит',createdAt:'2026-12-30T00:01:00.001Z'};
test('exact explicit build gate and scope, never RU or INT',()=>{
 assert.equal(uiEnabled(undefined,false),false);assert.equal(uiEnabled('proposal-central-review-v1',true),false);assert.equal(uiEnabled('proposal-central-review-v1',false),true);
 assert.equal(validScope({...scope,countryCode:'RU'}),false);assert.equal(validScope({...scope,seriesCode:'INT'}),false);assert.match(queuePath(scope,'PENDING'),/countryCode=BY&seriesCode=USD_BY&seasonId=season-by&status=PENDING/);assert.throws(()=>detailPath('anything'));
});
test('queue and detail only current exact scope and status, valid terminal proof',()=>{
 const q={...gate,items:[x],nextCursor:null};assert.equal(parseQueue(q,scope,'PENDING').items.length,1);
 for(const bad of [{...q,items:[{...x,countryCode:'KZ'}]},{...q,items:[x,x]},{...q,globalAuthority:true},{...q,nextCursor:'abc'}])assert.equal(parseQueue(bad,scope,'PENDING'),null);
 assert.equal(parseDetail({...x,...gate},scope,uuid(8)),null);assert.equal(parseDetail({...x,...gate,publicationAuthorized:true},scope,x.id),null);
 assert.equal(parseQueue({...q,items:[{...x,review:response}]},scope,'PENDING'),null);
 assert.equal(parseQueue({...q,items:[{...x,review:response}]},scope,'REJECTED').items[0].review.reason,'Не подходит');
 assert.equal(parseDetail({...x,...gate,review:{...response,proposalRevision:uuid(9)}},scope,x.id),null);
});
test('CAS requires enabled unreviewed item, nonempty rejection reason and exact readback',()=>{
 const p=parseDetail({...x,...gate},scope,x.id);assert.equal(command(p,'REJECTED',' ',uuid(3)),null);assert.equal(command({...p,reviewEnabled:false},'APPROVED_DRAFT','',uuid(3)),null);
 const c=command(p,'REJECTED',' Не подходит ',uuid(3));assert.deepEqual(c,{operationId:uuid(3),expectedRevision:x.revision,expectedReceiptDigest:x.receiptDigest,expectedCountryCode:'BY',expectedSeriesCode:'USD_BY',expectedSeasonId:'season-by',decision:'REJECTED',reason:'Не подходит'});
 assert.ok(parseWrite({...response,replayed:false},c));assert.equal(parseWrite({...response,replayed:false,operationId:uuid(4)},c),null);assert.equal(confirms(response,{...c,reason:'other'}),false);
 const a=command(p,'APPROVED_DRAFT','',uuid(3));assert.ok(parseWrite({...response,decision:'APPROVED_DRAFT',reason:null,stageId:uuid(5),stageNumber:12,replayed:false},a));assert.equal(parseWrite({...response,decision:'APPROVED_DRAFT',reason:null,replayed:false},a),null);
 assert.equal(command({...p,review:response},'REJECTED','Не подходит',uuid(3)),null);
});
test('recipient recognizes only exact 166 or 167 projection, terminal status validated',()=>{
 const partner={...scope,id:x.id,name:x.name,city:x.city,calendarDate:x.calendarDate,revision:x.revision,generation:1,operationId:uuid(7),receiptDigest:x.receiptDigest,updatedAt:x.updatedAt,status:'PROPOSAL_DRAFT',replayed:false,capability:'OWN_NATIONAL_EVENT_PROPOSAL_DRAFT_V1',stageCreationAuthorized:false,publishAuthorized:false,financialAuthority:false,globalAuthority:false};
 const allowed={...scope,seasons:[{id:scope.seasonId,year:2027,name:'Сезон'}]};
 const legacy=parsePartnerProposal(partner,allowed),unreviewed=parsePartnerProposal({...partner,review:null},allowed);assert.equal(legacy.reviewKnown,false);assert.equal(unreviewed.reviewKnown,true);assert.equal(recipientProposalEditable(legacy,true),false);assert.equal(recipientProposalEditable(legacy,false),true);assert.equal(recipientProposalEditable(unreviewed,true),true);assert.equal(recipientProposalEditable(unreviewed,false,true),false);
 assert.equal(parsePartnerProposal({...partner,review:{decision:'APPROVED_DRAFT',stageId:uuid(5),reason:null}},allowed).review.decision,'APPROVED_DRAFT');
 assert.equal(parsePartnerProposal({...partner,review:{decision:'REJECTED',stageId:null,reason:''}},allowed),null);
 assert.equal(parsePartnerProposal({...partner,review:null,extra:1},allowed),null);
});

test('civil date label is validated ISO, not browser locale date ambiguity',()=>{assert.match(civilDateLabel('2027-07-01',2027),/^1 июля 2027/);assert.equal(civilDateLabel('2027-02-29',2027),null);assert.equal(civilDateLabel('2028-07-01',2027),null);assert.equal(civilDateLabel('07/01/2027',2027),null);});

test('ambiguous operation remains locked until explicit matching GET detail and queue',()=>{
 const detail=parseDetail({...x,...gate},scope,x.id),q=parseQueue({...gate,items:[x],nextCursor:null},scope,'PENDING'),c=command(detail,'REJECTED','Не подходит',uuid(3));
 assert.equal(reconciliationOutcome(null,q,c,false),'HOLD');
 assert.equal(reconciliationOutcome(detail,null,c,false),'HOLD');
 assert.equal(reconciliationOutcome(detail,{...q,items:[]},c,false),'HOLD');
 assert.equal(reconciliationOutcome(detail,{...q,items:[{...x,revision:uuid(9)}]},c,false),'HOLD');
 assert.equal(reconciliationOutcome(detail,{...q,reviewEnabled:false},c,false),'HOLD');
 assert.equal(reconciliationOutcome(detail,q,c,true),'HOLD','valid write receipt cannot be contradicted by a pending snapshot');
 assert.equal(reconciliationOutcome(detail,q,c,false),'FRESH_PENDING');
 assert.equal(reconciliationOutcome({...detail,review:response},null,c,false),'CONFIRMED');
 assert.equal(reconciliationOutcome({...detail,review:{...response,operationId:uuid(9)}},null,c,false),'OTHER_TERMINAL');
 assert.equal(reconciliationOutcome({...detail,review:{...response,operationId:uuid(9)}},null,c,true),'HOLD');
});
