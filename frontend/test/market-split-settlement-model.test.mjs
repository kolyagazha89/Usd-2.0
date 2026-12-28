import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitSettlementItems as list,postIssueReceipt as receipt,postIssueStorageKey as storageKey,otherSplitUncertain as other,matchesLocalPostIssue as matches,coherentSplitSettlement as coherent} from '../src/market/market-post-issue-intent-model.ts';
const orderId='split-order-1',total=300000,one='01234567-aaaa-4bbb-8ccc-ddddeeeeeeee',two='87654321-aaaa-4bbb-8ccc-ddddeeeeeeee';
const item=(operationKey,minor,quantity=1)=>({test:true,targetId:orderId,kind:'SETTLEMENT',operationKey,version:3,totalMinor:minor,currency:'RUB',quantity,state:'READY',eligible:true,existing:false,canReconcile:true,externalVerified:false,hintReceived:false});
const envelope=(items=[item(one,100000),item(two,200000,2)])=>({test:true,targetId:orderId,externalVerified:false,items});
test('only the exact complete local split list can identify a target; ambiguous and non-split lists never invent choices',()=>{
 const good=list(envelope(),orderId,total);assert.ok(good);assert.equal(good.length,2);assert.equal(good[1].target.operationKey,two);assert.equal(good[1].target.expectedTotalMinor,200000);assert.equal(good[1].target.quantity,2);assert.deepEqual(list(envelope([]),orderId,total),[]);
 for(const input of [{},{...envelope(),test:false},{...envelope(),targetId:'other'},{...envelope(),externalVerified:true},envelope([item(one,100000)]),envelope([item(one,100000),item(one,200000)]),envelope([item(one,100000),item(one.toUpperCase(),200000)]),envelope([item(one,100000),item(two,190000)]),envelope([item(one,0),item(two,300000)]),envelope([item(one,100000),{...item(two,200000),targetId:'other'}]),envelope([item(one,100000),{...item(two,200000),operationKey:'manual'}]),envelope([item(one,100000),{...item(two,200000),version:4}]),envelope([item(one,100000),{...item(two,200000),currency:'USD'}]),envelope([item(one,100000),{...item(two,200000),quantity:-1}]),envelope([item(one,100000),{...item(two,200000),quantity:undefined}]),envelope([item(one,100000),{...item(two,200000),canReconcile:false}]),envelope([item(one,100000),{...item(two,200000),hintReceived:undefined}]),envelope([{...item(one,100000),state:'SUBMITTED',eligible:false,existing:true},item(two,200000)])])assert.equal(list(input,orderId,total),null);
 const blocked=list(envelope([{...item(one,100000),state:'SUBMITTED',eligible:false,existing:true},{...item(two,200000),state:'BLOCKED',eligible:false}]),orderId,total);assert.ok(blocked);assert.equal(blocked[1].capability.eligible,false);assert.equal(blocked[1].capability.canReconcile,true);
});
test('same amount but different actual issued operation, version, quantity or hint cannot pass readback',()=>{
 const ready=list(envelope(),orderId,total),target=ready[0].target;
 const observed={...item(one,100000),state:'OBSERVED',eligible:false};
 const c=list(envelope([observed,item(two,200000,2)]),orderId,total)[0].capability;
 const proof=receipt(observed,target,100000,'reconcile',3);assert.ok(proof);assert.ok(matches(c,proof,true));
 for(const raw of [{...observed,operationKey:two},{...observed,version:4},{...observed,quantity:2},{...observed,quantity:undefined},{...observed,hintReceived:true},{...observed,externalVerified:true},{...observed,totalMinor:100001},{...observed,targetId:'other'}])assert.equal(receipt(raw,target,100000,'reconcile',3),null);
 assert.equal(matches(c,receipt({...observed,existing:true},target,100000,'local',3),true),false);
 assert.ok(receipt({...observed,state:'AWAITING'},target,100000,'reconcile',3));
 assert.equal(receipt({...observed,state:'AWAITING'},target,100000,'local',3),null);
});
test('an uncertain first operation blocks starting another only for the same order and administrator; storage failure is closed',()=>{
 const targets=list(envelope(),orderId,total).map(x=>x.target);const rows=new Map([[storageKey('op',targets[0]),'attempted']]);
 const store={get length(){return rows.size;},key:i=>[...rows.keys()][i]??null,getItem:key=>rows.get(key)??null};
 assert.equal(other(store,'op',targets[1]),true);assert.equal(other(store,'op',targets[0]),false);assert.equal(other(store,'another',targets[1]),false);assert.equal(other(store,'op',{...targets[1],id:'another-order'}),false);
 assert.equal(other({get length(){throw Error()},key(){return null},getItem(){return null}},'op',targets[1]),true);
 rows.clear();assert.equal(other(store,'op',targets[1]),false);
});

test('parent operation projection is monotonic across selections, even after an unknown marker is cleared by a durable read',()=>{
 const ready=list(envelope(),orderId,total),submitted=list(envelope([{...item(one,100000),state:'SUBMITTED',eligible:false,existing:true},{...item(two,200000,2),state:'BLOCKED',eligible:false}]),orderId,total);
 assert.ok(coherent(ready,submitted));assert.equal(coherent(submitted,ready),false);assert.equal(coherent(submitted,[]),false);
 assert.ok(coherent(submitted,[...submitted].reverse()));
 assert.ok(coherent(ready,list(envelope([{...item(one,100000),version:4},{...item(two,200000,2),version:4}]),orderId,total)));
 assert.equal(coherent(ready,list(envelope([item(one,110000),item(two,190000,2)]),orderId,total)),false);
});
