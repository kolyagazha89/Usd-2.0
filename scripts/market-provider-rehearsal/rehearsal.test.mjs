import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {RehearsalJournal} from './journal.mjs';
import {snapshot} from './contract.mjs';

const HOUR=3600000,epoch=1800000000000;
const held=(id='sample-order')=>({id,warehouseId:'sample-desk',state:'HELD',currency:'RUB',totalMinor:150000,expiresAt:epoch+48*HOUR,
 lines:[{skuId:'TEE-BLK-L',qty:1,unitMinor:110000},{skuId:'BAG',qty:2,unitMinor:20000}]});
const checkout=id=>({orderId:id,warehouseId:'sample-desk',method:'COURIER',destination:'DEMO_CITY',locationLabel:'Тестовый город',version:2,
 goodsMinor:150000,feeMinor:29000,totalMinor:179000,currency:'RUB'});
// Inert fake peer. The only possible request implementation below operates on these local Maps.
// It retains provider records when the buyer-side SQLite journal is closed and reopened.
class IsolatedPeer{
 byKey=new Map();byId=new Map();calls=[];dropNext=false;corrupt=null;failGet=false;creationBodyHint=false;
 async exchange(request){
  this.calls.push(structuredClone(request));const {method,path,body}=request;
  if(method==='POST'){
   assert.ok(['/v3/refunds','/v3/payments'].includes(path));const key=request.headers['Idempotence-Key'];
   const prior=this.byKey.get(key);
   if(prior)assert.deepEqual(body,prior.body);
   else{
    const id=randomUUID(),o=path.endsWith('payments')?
     {id,status:'pending',paid:false,test:true,amount:body.amount,recipient:{account_id:'42'},metadata:body.metadata}:
     {id,status:'pending',amount:body.amount,payment_id:body.payment_id,description:body.description};
    this.byId.set(id,o);this.byKey.set(key,{id,body:structuredClone(body)});
   }
   if(this.dropNext){this.dropNext=false;throw Error('dropped POST response');}
   const item=this.byId.get(this.byKey.get(key).id);
   return {...item,...(this.creationBodyHint?{status:'succeeded',paid:true}:{})};
  }
  assert.equal(method,'GET');assert.match(path,/^\/v3\/(?:payments|refunds)\/[a-zA-Z0-9_-]+$/);
  if(this.failGet)throw Error('offline GET');
  const id=path.split('/').pop(),v=this.byId.get(id);if(!v)throw Error('unknown peer object');
  const isPayment=!!v.recipient;assert.equal(path,'/v3/'+(isPayment?'payments/':'refunds/')+id);
  return {...structuredClone(v),...this.corrupt};
 }
 approve(id){const obj=this.byId.get(id);obj.status='succeeded';if(obj.recipient)obj.paid=true;}
 posts(){return this.calls.filter(x=>x.method==='POST')}
}
async function setup(t){
 const dir=await mkdtemp(join(tmpdir(),'usd-provider-rehearsal-')),file=join(dir,'private-test.sqlite'),env={now:epoch};
 const x={peer:new IsolatedPeer(),order:held(),plan:checkout('sample-order'),clock:env};
 x.open=()=>{x.j=new RehearsalJournal(file,()=>env.now);};x.open();
 x.restart=()=>{x.j.close();x.open()};
 x.reserve=()=>x.j.reserve(x.order,x.plan);
 x.pay=()=>x.j.advance(x.order.id,'payment',x.peer);x.refund=()=>x.j.advance(x.order.id,'refund',x.peer);
 t.after(async()=>{x.j.close();await rm(dir,{recursive:true,force:true})});return x;
}

test('line items and confirmed quote become immutable before a provider key exists',async t=>{
 const x=await setup(t);assert.throws(x.reserve,/paused/);x.j.pause(false);
 const q=x.reserve();assert.equal(q.totalMinor,179000);q.lines[0].qty=99;
 assert.deepEqual(x.j.quote(x.order.id).lines.map(x=>x.qty),[2,1]);
 assert.throws(()=>x.j.db.prepare("UPDATE quotes SET payload='{}'").run(),/immutable/);
 x.plan.locationLabel='Другой пункт';assert.throws(x.reserve,/quote changed/);
 assert.equal(x.peer.calls.length,0);
 for(const [o,p] of [[{...x.order,currency:'USD'},x.plan],[x.order,{...x.plan,totalMinor:1}],
  [{...x.order,totalMinor:1},x.plan],[{...x.order,lines:[x.order.lines[0],x.order.lines[0]]},x.plan],
  [x.order,{...x.plan,method:'PICKUP'}],[{...x.order,id:17},x.plan]])assert.throws(()=>snapshot(o,p));
});
test('POST is not confirmation; reading pending again is GET-only; verified terminal reads do not regress',async t=>{
 const x=await setup(t);x.j.pause(false);x.reserve();x.peer.creationBodyHint=true;
 const p=await x.pay();assert.equal(p.state,'PENDING');assert.deepEqual(x.peer.calls.map(x=>x.method),['POST','GET']);
 assert.ok(!('confirmation' in p));await assert.rejects(x.refund,/no verified payment/);
 x.peer.approve(p.provider_id);x.j.pause(true);
 assert.equal((await x.pay()).state,'SUCCEEDED');assert.equal(x.peer.posts().length,1);
 x.peer.corrupt={status:'canceled',paid:false};assert.equal((await x.pay()).state,'SUCCEEDED');
 await assert.rejects(x.refund,/paused/);
});
test('lost creation receipt survives restart; repeat uses exactly the stored key/body; a missing GET never recreates',async t=>{
 const x=await setup(t);x.j.pause(false);x.reserve();x.peer.dropNext=true;await assert.rejects(x.pay,/dropped/);
 const initial=x.j.get(x.order.id,'payment');assert.equal(initial.state,'OPEN');assert.equal(initial.provider_id,null);
 x.restart();x.j.pause(true);await assert.rejects(x.pay,/paused/);assert.equal(x.peer.posts().length,1);
 x.j.pause(false);x.peer.failGet=true;await assert.rejects(x.pay,/offline GET/);assert.ok(x.j.get(x.order.id,'payment').provider_id);
 const [first,second]=x.peer.posts();assert.deepEqual(second,first);assert.equal(x.peer.byKey.size,1);
 x.restart();x.peer.failGet=false;assert.equal((await x.pay()).state,'PENDING');assert.equal(x.peer.posts().length,2);
});
test('unknown after the documented idempotency window: no new charge, requires review',async t=>{
 const x=await setup(t);x.j.pause(false);x.reserve();x.peer.dropNext=true;await assert.rejects(x.pay,/dropped/);
 x.restart();x.clock.now+=24*HOUR;assert.equal((await x.pay()).state,'REVIEW');assert.equal(x.peer.posts().length,1);
});
test('a late GET-verified success cannot fulfill an expired reservation; exact full refund still possible',async t=>{
 const x=await setup(t);x.j.pause(false);x.reserve();const p=await x.pay();x.peer.approve(p.provider_id);
 x.clock.now=x.order.expiresAt;assert.equal((await x.pay()).state,'LATE_SUCCESS');
 const r=await x.refund();assert.equal(r.state,'PENDING');x.peer.approve(r.provider_id);assert.equal((await x.refund()).state,'SUCCEEDED');
 assert.equal(x.peer.posts().length,2);assert.equal(x.peer.posts()[1].body.payment_id,p.provider_id);
 assert.equal(x.peer.posts()[1].body.description,'USD test refund '+r.key);
});
test('untrusted notification: GET only, exact issued marker and order, no poisoning from a foreign hint',async t=>{
 const x=await setup(t);x.j.pause(false);x.reserve();x.peer.dropNext=true;await assert.rejects(x.pay,/dropped/);
 const op=x.j.get(x.order.id,'payment'),id=x.peer.byKey.get(op.key).id;
 const foreign=randomUUID();x.peer.byId.set(foreign,{...x.peer.byId.get(id),id:foreign,metadata:{market_order_id:'unrelated',market_attempt_id:op.key}});
 await assert.rejects(x.j.reconcileHint(x.order.id,'payment',foreign,x.peer),/unverified/);
 assert.equal(x.j.get(x.order.id,'payment').provider_id,null);
 x.j.pause(true);x.peer.approve(id);const recovered=await x.j.reconcileHint(x.order.id,'payment',id,x.peer);
 assert.equal(recovered.state,'SUCCEEDED');assert.equal(recovered.provider_id,id);assert.equal(x.peer.posts().length,1);
 await assert.rejects(x.j.reconcileHint(x.order.id,'payment',foreign,x.peer),/foreign/);
 await assert.rejects(x.j.reconcileHint('unknown','payment',id,x.peer),/unknown operation/);
});
for(const [label,body] of Object.entries({
 'live instead of test':{test:false},'wrong merchant':{recipient:{account_id:'777'}},'wrong amount':{amount:{value:'1790.01',currency:'RUB'}},
 'wrong currency':{amount:{value:'1790.00',currency:'USD'}},'missing metadata':{metadata:{}},'inconsistent paid flag':{status:'succeeded',paid:false},
 'unhandled state':{status:'waiting_for_capture'},'foreign object':{id:'foreign'},
}))test('payment GET mismatch: '+label,async t=>{
 const x=await setup(t);x.j.pause(false);x.reserve();x.peer.corrupt=body;assert.equal((await x.pay()).state,'REVIEW');
 await assert.rejects(x.refund,/no verified payment/);assert.equal(x.peer.posts().length,1);
});
for(const [label,body] of Object.entries({
 'foreign payment':{payment_id:'foreign'},'other refund for same payment':{description:'Другая операция'},'other amount':{amount:{value:'179.00',currency:'RUB'}},
}))test('refund GET mismatch: '+label,async t=>{
 const x=await setup(t);x.j.pause(false);x.reserve();const p=await x.pay();x.peer.approve(p.provider_id);await x.pay();
 const r=await x.refund();x.peer.approve(r.provider_id);x.peer.corrupt=body;
 assert.equal((await x.refund()).state,'REVIEW');assert.equal((await x.pay()).state,'SUCCEEDED');assert.equal(x.peer.posts().length,2);
});
test('refund creation response lost: concurrent repeats after restart cannot create a second refund',async t=>{
 const x=await setup(t);x.j.pause(false);x.reserve();const p=await x.pay();x.peer.approve(p.provider_id);await x.pay();
 x.peer.dropNext=true;await assert.rejects(x.refund,/dropped/);x.restart();const rs=await Promise.all([x.refund(),x.refund()]);
 assert.equal(rs[0].provider_id,rs[1].provider_id);assert.equal(x.peer.byKey.size,2);
 const posts=x.peer.posts().filter(r=>r.path==='/v3/refunds');assert.ok(posts.length>=2);assert.ok(posts.every(r=>JSON.stringify(r)===JSON.stringify(posts[0])));
});
test('expired hold without a known ID: no new POST',async t=>{
 const x=await setup(t);x.order.expiresAt=epoch+HOUR;x.j.pause(false);x.reserve();x.peer.dropNext=true;await assert.rejects(x.pay,/dropped/);
 x.clock.now=x.order.expiresAt;assert.equal((await x.pay()).state,'REVIEW');assert.equal(x.peer.posts().length,1);
});
test('a refund with lost ID stays awaiting reconciliation while paused; known refund may be checked read-only',async t=>{
 const x=await setup(t);x.j.pause(false);x.reserve();const p=await x.pay();x.peer.approve(p.provider_id);await x.pay();
 x.peer.dropNext=true;await assert.rejects(x.refund,/dropped/);x.j.pause(true);const before=x.peer.posts().length;
 await assert.rejects(x.refund,/paused/);const op=x.j.get(x.order.id,'refund'),id=x.peer.byKey.get(op.key).id;
 x.peer.approve(id);
 const r=await x.j.reconcileHint(x.order.id,'refund',id,x.peer);assert.equal(r.state,'SUCCEEDED');assert.equal(x.peer.posts().length,before);
});

test('clock moved backwards between attempts: no blind recreation',async t=>{
 const x=await setup(t);x.j.pause(false);x.reserve();x.peer.dropNext=true;await assert.rejects(x.pay,/dropped/);
 x.clock.now=epoch-1;assert.equal((await x.pay()).state,'REVIEW');assert.equal(x.peer.posts().length,1);
});
test('stale pending GET cannot overwrite a concurrently verified success',async t=>{
 const x=await setup(t);x.j.pause(false);x.reserve();const p=await x.pay();
 let release,started;
 const requested=new Promise(resolve=>{started=resolve}),pause=new Promise(resolve=>{release=resolve});
 const slow={exchange:async req=>{const older=await x.peer.exchange(req);started();await pause;return older;}};
 const stale=x.j.advance(x.order.id,'payment',slow);await requested;
 x.peer.approve(p.provider_id);assert.equal((await x.pay()).state,'SUCCEEDED');release();
 assert.equal((await stale).state,'SUCCEEDED');assert.equal(x.peer.posts().length,1);
});
