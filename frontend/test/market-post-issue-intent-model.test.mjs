import {test} from 'node:test';
import assert from 'node:assert/strict';
import {postIssueCapability as capability,postIssueReceipt as receipt,matchesLocalPostIssue as matches,coherentPostIssue as coherent,samePostIssueTerms as same} from '../src/market/market-post-issue-intent-model.ts';
const target={kind:'SETTLEMENT',id:'order-1',expectedTotalMinor:223400};
const refund={kind:'PARTIAL_REFUND',id:'return-1',quantity:1,expectedTotalMinor:113400};
const terms=(t=target)=>({test:true,kind:t.kind,targetId:t.id,totalMinor:t.expectedTotalMinor,currency:'RUB'});
const ready=(t=target)=>({...terms(t),version:2,state:'READY',eligible:true,existing:false,canReconcile:false,externalVerified:false});
const submitted=(t=target)=>({...ready(t),state:'SUBMITTED',eligible:false,existing:true,canReconcile:true,hintReceived:false});
test('only an explicit gated, exact, bounded LOCAL capability authorizes a test intent',()=>{
 assert.deepEqual(capability(ready(),target),{state:'READY',eligible:true,existing:false,canReconcile:false,terms:{version:2,totalMinor:223400,currency:'RUB'},hintReceived:false});
 for(const value of [null,{},[],{...ready(),test:false},{...ready(),targetId:'other'},{...ready(),kind:'PARTIAL_REFUND'},{...ready(),currency:'USD'},{...ready(),totalMinor:223401},{...ready(),version:0},{...ready(),version:NaN},{...ready(),externalVerified:true},{...ready(),existing:true},{...ready(),canReconcile:true},{...ready(),eligible:false},{...ready(),hintReceived:true}])assert.equal(capability(value,target),null);
 assert.equal(capability({...ready(),state:'BLOCKED',eligible:false},target).state,'BLOCKED');
 assert.equal(capability({test:true,kind:'SETTLEMENT',targetId:target.id,state:'BLOCKED',eligible:false,existing:false,canReconcile:false,externalVerified:false},target).terms,null);
 assert.equal(capability({...ready(),state:'AWAITING',eligible:false,existing:true,canReconcile:true},target),null);
 assert.equal(capability({...ready(),state:'REGISTERED',eligible:false,existing:true,canReconcile:true,hintReceived:false},target),null);
 assert.equal(capability({...ready(),state:'OBSERVED',eligible:false,existing:true,canReconcile:true,hintReceived:true},target),null);
 assert.equal(capability({...ready(),state:'VERIFIED',eligible:false},target),null);
});
test('durable saved evidence cannot regress or re-enable creation; dispatch hints prove nothing',()=>{
 const s=capability(submitted(),target);const observed=capability({...submitted(),state:'OBSERVED'},target);const registered=capability({...submitted(),state:'REGISTERED',hintReceived:true},target);
 assert.ok(s&&observed&&registered);assert.ok(coherent(s,observed));assert.ok(coherent(s,registered));assert.equal(coherent(s,capability(ready(),target)),false);
 assert.equal(coherent(registered,s),false);assert.equal(coherent(observed,registered),false);assert.equal(coherent(registered,{...registered,terms:{...registered.terms,version:3}}),false);
 assert.equal(same(s,{...registered,terms:{...registered.terms,totalMinor:1}}),false);
 const hint=receipt({...terms(),state:'SUBMITTED',hintReceived:true},target,223400,'start');assert.ok(hint);assert.equal(matches(s,hint),false);
 assert.ok(matches(s,receipt({...terms(),state:'SUBMITTED',hintReceived:false},target,223400,'local')));
});
test('every receipt checks target, amount, kind and exact financial state, including partial refund units',()=>{
 const registered={...terms(),state:'REGISTERED',hintReceived:true};
 assert.ok(receipt(registered,target,223400,'reconcile'));
 for(const x of [{},{...registered,targetId:'different'},{...registered,totalMinor:12},{...registered,hintReceived:false},{...registered,state:'SUCCEEDED'},{...registered,state:'OBSERVED'},{...registered,state:'VERIFIED'}])assert.equal(receipt(x,target,223400,'reconcile'),null);
 assert.ok(receipt({...terms(),state:'AWAITING',hintReceived:false},target,223400,'reconcile'));
 assert.equal(receipt({...terms(),state:'AWAITING',hintReceived:false},target,223400,'local'),null);
 const verified={...terms(refund),state:'VERIFIED',hintReceived:false,quantity:1,creditMinor:113400};
 assert.ok(receipt(verified,refund,113400,'reconcile'));
 assert.equal(receipt({...verified,quantity:2},refund,113400,'reconcile'),null);
 assert.equal(receipt({...verified,creditMinor:113401},refund,113400,'reconcile'),null);
 assert.equal(receipt({...verified,currency:'USD'},refund,113400,'reconcile'),null);
 // The local read is a persisted claim/evidence projection, not the reconcile receipt.
 assert.ok(receipt({...terms(refund),state:'VERIFIED',hintReceived:false},refund,113400,'local'));
});
