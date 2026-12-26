import test from 'node:test';
import assert from 'node:assert/strict';
import {testShop, fiscalLines, receiptResult} from './sandbox-provider.mjs';
const config = {shopId:'93421', key:'test_demo_fixture', email:'usd-test@example.org', vat:1, tax:1};
const me = {test:true,account_id:'93421',status:'enabled',fiscalization:{provider:'yoo_receipt',enabled:true}};
const quote={orderId:'local-example',lines:[{skuId:'TEE',unitMinor:3750,qty:2}],feeMinor:2500,totalMinor:10000};
const method='payment'; const p='p-74';
const key='c243f411-6f5f-4982-be8c-28cad457dc49';
const pending={id:p,amount:{value:'100.00',currency:'RUB'},status:'pending'};
function wire(responses){const log=[];return {log,fetch:async(url,opt)=>{log.push({url,opt});let r=responses.shift();if(!r)throw Error('unexpected network request');if(r instanceof Error)throw r;return Response.json(r);}};}
for(const [k,val] of [['test',false],['account_id','wrong'],['status','disabled'],['fiscalization_enabled',false]])test(`wrong shop ${k} cannot POST`,async()=>{
 const w=wire([{...me,[k]:val},pending]),s=testShop(config,w.fetch);await assert.rejects(s.attest(),/test shop/);await assert.rejects(s.exchange({method:'POST',path:'/v3/payments'}));assert.equal(w.log.length,1);
});
test('current native fiscalization object accepted without deprecated boolean',async()=>{
 for(const provider of ['avanpost','yoo_receipt']){
  const w=wire([{...me,fiscalization:{provider,enabled:true}}]);const shop=testShop(config,w.fetch);
  await shop.attest();assert.equal(w.log.length,1);
 }
 const w=wire([{...me,fiscalization_enabled:true}]);await testShop(config,w.fetch).attest();
});
test('legacy-only, disabled, malformed and third-party fiscalization cannot dispatch or inspect writes',async()=>{
 const legacyOnly={test:true,account_id:config.shopId,status:'enabled',fiscalization_enabled:true};
 for(const value of [legacyOnly,{...me,fiscalization:null},{...me,fiscalization:{enabled:true}},{...me,fiscalization:{provider:'atol',enabled:true}},
  {...me,fiscalization:{provider:'unknown',enabled:true}},{...me,fiscalization:{provider:'avanpost',enabled:false},fiscalization_enabled:true},
  {...me,fiscalization:{provider:'yoo_receipt',enabled:'true'}},{...me,fiscalization_enabled:null}]){
  const w=wire([value]),shop=testShop(config,w.fetch);await assert.rejects(shop.attest(),/native YooKassa/);
  assert.throws(()=>shop.forQuote(quote),/attestation/);assert.equal(w.log.length,1);
 }
});
test('live keys rejected before any network call',()=>{const w=wire([]);assert.throws(()=>testShop({...config,key:'live_demo_fixture'},w.fetch));assert.equal(w.log.length,0);});
test('after attestation only fixed paths/methods, auth not forwarded via redirect, key and payload intact',async()=>{
 const w=wire([me,pending]),s=testShop(config,w.fetch);await s.attest();for(const path of ['https://other.invalid/v3/payments','/v3/payments/../me','/v3/payments?next=1','//other.invalid'])await assert.rejects(s.exchange({method:'GET',path}));
 assert.throws(()=>s.forQuote({...quote,totalMinor:99}));const peer=s.forQuote(quote);const req={method:'POST',path:'/v3/payments',headers:{'Idempotence-Key':key},body:{amount:pending.amount,metadata:{market_order_id:quote.orderId,market_attempt_id:key},confirmation:{type:'redirect'}}};
 await peer.exchange(req);const {url,opt}=w.log[1];assert.equal(url,'https://api.yookassa.ru/v3/payments');assert.equal(opt.redirect,'error');assert.equal(opt.headers['Idempotence-Key'],key);
 const body=JSON.parse(opt.body);assert.notEqual(body.confirmation.return_url,undefined);assert.deepEqual(body.receipt.items,fiscalLines(quote,config));assert.equal(body.receipt.customer.email,config.email);assert.ok(!req.body.receipt);
});
function evidence(){return {id:'rt_abc',type:method,payment_id:p,status:'succeeded',settlements:[{type:'cashless',amount:{value:'100.00',currency:'RUB'}}],items:fiscalLines(quote,config),tax_system_code:1};}
test('receipt observed independently for both capture and full refund',()=>{for(const kind of ['payment','refund']){let r=evidence();if(kind==='refund'){r={...r,type:'refund',refund_id:'r-32'};}assert.equal(receiptResult([r],kind,kind==='payment'?p:'r-32',p,quote,config),'REGISTERED');}});
test('missing or pending receipt is never fiscal success',()=>{assert.equal(receiptResult([],method,p,p,quote,config),'AWAITING');assert.equal(receiptResult([{...evidence(),status:'pending'}],method,p,p,quote,config),'AWAITING');});
for(const [label,edit] of Object.entries({canceled:r=>r.status='canceled',wrongOrder:r=>r.payment_id='foreign',double:r=>r.items.push(r.items[0]),tax:r=>r.tax_system_code=2,currency:r=>r.items[0].amount.currency='KZT',quantity:r=>r.items[0].quantity='9',pricing:r=>r.items[0].amount.value='88.20',vat:r=>r.items[0].vat_code=2,mode:r=>r.items[0].payment_mode='full_payment'}))test(`receipt mismatch ${label}`,()=>{let r=evidence();edit(r);assert.equal(receiptResult([r],method,p,p,quote,config),'REVIEW');});

import {run} from './sandbox-run.mjs';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const env={USD_SYNTHETIC_CANDIDATE:'true',USD_YK_TEST_SHOP_ID:config.shopId,USD_YK_TEST_SECRET:config.key,USD_YK_TEST_VAT:'1',USD_YK_TEST_TAX_SYSTEM:'1',USD_YK_TEST_RECEIPT_EMAIL:config.email};
function rig(t){
 const dir=mkdtempSync(join(tmpdir(),'usd-synthetic-'));t.after(()=>rmSync(dir,{force:true,recursive:true}));
 const x={log:[],receipts:{payment:[],refund:[]},objects:{},lost:new Set(),posted:new Map(),now:Date.now(),env:{...env},confirmUrl:'https://yoomoney.ru/checkout/payments/v2/contract?orderId=synthetic'};
 const peer=async(url,opt)=>{
  const u=new URL(url),path=u.pathname,kind=path.includes('/refunds')?'refund':'payment';assert.equal(u.origin,'https://api.yookassa.ru');assert.equal(opt.redirect,'error');assert.equal(opt.headers.Authorization,'Basic '+Buffer.from(config.shopId+':'+config.key).toString('base64'));
  x.log.push([opt.method,path]);if(path==='/v3/me')return Response.json(me);
  if(path==='/v3/receipts'){const k=u.searchParams.has('refund_id')?'refund':'payment';assert.equal(u.searchParams.get(k+'_id'),x.objects[k].id);return Response.json({type:'list',items:x.receipts[k]});}
  if(opt.method==='POST'){
   const b=JSON.parse(opt.body),id='test_'+kind,idem=opt.headers['Idempotence-Key'];if(x.posted.has(kind))assert.deepEqual(x.posted.get(kind),[idem,b]);else{
    x.posted.set(kind,[idem,b]);const o={id,amount:b.amount,status:'pending'};
    if(kind==='payment')Object.assign(o,{paid:false,test:true,recipient:{account_id:config.shopId},metadata:b.metadata,confirmation:{type:'redirect',confirmation_url:x.confirmUrl}});
    else Object.assign(o,{payment_id:b.payment_id,description:b.description});x.objects[kind]=o;
   }
   if(x.lost.delete(kind))throw Error('dropped');return Response.json({id,status:'succeeded'});
  }
  assert.equal(path,`/v3/${kind}s/${x.objects[kind].id}`);return Response.json(x.objects[kind]);
 };
 x.dir=dir; x.call=(cmd,hint)=>run(cmd,dir,hint,x.env,peer,()=>x.now);
 x.settle=kind=>{x.objects[kind].status='succeeded';if(kind==='payment')x.objects[kind].paid=true;};
 x.fiscalize=kind=>{let b=x.posted.get(kind)[1];x.receipts[kind]=[{id:'receipt_'+kind,type:kind,[kind+'_id']:x.objects[kind].id,status:'succeeded',settlements:[{type:'cashless',amount:b.amount}],items:x.posted.get('payment')[1].receipt.items,tax_system_code:1}];};
 return x;
}
test('closed-loop test shop: isolated checkout, redirect, lost POSTs, fiscal lag and full refund survive process restarts',async t=>{
 const x=rig(t);const init=await x.call('init');assert.equal(init.state,'LOCAL_SYNTHETIC_HOLD');await assert.rejects(x.call('init'),/EEXIST/);
 x.lost.add('payment');await assert.rejects(x.call('pay'),/uncertain/);assert.equal((await x.call('status')).payment.requiresReconciliation,true);
 assert.equal((await x.call('pay')).payment.testCheckoutUrl,x.confirmUrl);x.settle('payment');let s=await x.call('status');assert.deepEqual(s.payment,{operation:'SUCCEEDED',receipt:'AWAITING'});
 await assert.rejects(x.call('refund'),/registered receipt/);assert.equal(x.posted.has('refund'),false);x.fiscalize('payment');x.lost.add('refund');await assert.rejects(x.call('refund'),/uncertain/);
 const hint=x.objects.refund.id;s=await x.call('recover-refund',hint);assert.equal(s.refund.operation,'PENDING');x.settle('refund');s=await x.call('status');assert.equal(s.refund.receipt,'AWAITING');x.fiscalize('refund');s=await x.call('status');
 assert.deepEqual(s.refund,{operation:'SUCCEEDED',receipt:'REGISTERED'});const posts=()=>x.log.filter(([m])=>m==='POST').length;const n=posts();await x.call('pay');await x.call('refund');assert.equal(posts(),n);assert.equal(x.posted.size,2);
 const db=readFileSync(join(x.dir,'usd-yookassa-test-v1.sqlite'));assert.ok(!db.includes(Buffer.from(config.key)));
 assert.ok(!JSON.stringify(s).includes(config.key));
});
test('journal pinned to immutable test merchant/receipt settings, no mismatched POST',async t=>{const x=rig(t);await x.call('init');x.env.USD_YK_TEST_VAT='2';await assert.rejects(x.call('pay'),/immutable/);assert.equal(x.posted.size,0);});
test('a stale locally paid state cannot authorize a refund: fresh authenticated GET sees a different amount',async t=>{const x=rig(t);await x.call('init');await x.call('pay');x.settle('payment');x.fiscalize('payment');assert.equal((await x.call('status')).payment.operation,'SUCCEEDED');x.objects.payment.amount.value='999.00';await assert.rejects(x.call('refund'),/amount mismatch/);assert.equal(x.posted.has('refund'),false);});
test('untrusted checkout link suppressed, PENDING stays pending',async t=>{const x=rig(t);x.confirmUrl='https://yoomoney.ru.attacker.invalid/checkout/start';await x.call('init');assert.deepEqual((await x.call('pay')).payment,{operation:'PENDING'});});
test('production and offline venue are rejected before touching provider or journal',async t=>{const x=rig(t);for(const deny of [{USD_SYNTHETIC_CANDIDATE:'false'},{NODE_ENV:'production'},{USD_VENUE_LAN_MODE:'true'}]){x.env={...env,...deny};await assert.rejects(x.call('init'),/isolated/);}assert.equal(x.log.length,0);});
test('lost payment after key horizon: manual locator reconciles without a new POST; never fulfills a late payment',async t=>{
 const x=rig(t);await x.call('init');x.lost.add('payment');await assert.rejects(x.call('pay'),/uncertain/);x.now+=25*3600000;
 assert.equal((await x.call('pay')).payment.operation,'REVIEW');x.settle('payment');const id=x.objects.payment.id;
 assert.equal((await x.call('recover-payment',id)).payment.operation,'LATE_SUCCESS');assert.equal(x.log.filter(([m])=>m==='POST').length,1);
});
test('changed profile on new attestation revokes old access and no writes on malformed amount/key',async()=>{
 const w=wire([me,{...me,test:false}]),s=testShop(config,w.fetch);await s.attest();const p=s.forQuote(quote);for(const [id,value] of [[key,'1.00'],['bad','100.00']])await assert.rejects(p.exchange({method:'POST',path:'/v3/refunds',headers:{'Idempotence-Key':id},body:{amount:{value,currency:'RUB'}}}));
 await assert.rejects(s.attest(),/test shop/);await assert.rejects(p.exchange({method:'GET',path:'/v3/refunds/x'}),/attestation/);assert.equal(w.log.length,2);
});
test('paginated receipt response requires review; never registers an incomplete list',async()=>{const w=wire([me,{type:'list',next_cursor:'page2',items:[evidence()]}]),s=testShop(config,w.fetch);await s.attest();assert.equal(await s.receipts('payment',p,p,quote),'REVIEW');});

for(const kind of ['payment','refund'])test(`receipt ${kind}: tender must be the full non-cash amount, not goods total alone`,()=>{
 for(const tender of [undefined,[],[{type:'prepayment',amount:{value:'0.01',currency:'RUB'}}],[{type:'cashless',amount:{value:'0.01',currency:'RUB'}}],[{type:'cashless',amount:{value:'100.00',currency:'USD'}}]]){
  const r={...evidence(),type:kind,settlements:tender,...(kind==='refund'?{refund_id:'r-32'}:{})};assert.equal(receiptResult([r],kind,kind==='refund'?'r-32':p,p,quote,config),'REVIEW');
 }
});
test('lost POST search pages by time and authenticated shop/order/key; unrelated objects never become candidates',async()=>{
 const good={id:'match',test:true,recipient:{account_id:config.shopId},metadata:{market_order_id:quote.orderId,market_attempt_id:key}};
 const w=wire([me,{type:'list',items:[{...good,test:false},{...good,metadata:{...good.metadata,market_attempt_id:'other'}}],next_cursor:'page two'},{type:'list',items:[good]}]);
 const shop=testShop(config,w.fetch);await shop.attest();assert.equal(await shop.findPayment(quote.orderId,key,1800000000000),'match');assert.match(w.log[2].url,/cursor=page\+two/);assert.ok(w.log.every(x=>x.opt.method==='GET'));
});
test('two matching provider IDs are ambiguous; never select the first or submit again',async()=>{
 const m=id=>({id,test:true,recipient:{account_id:config.shopId},metadata:{market_order_id:quote.orderId,market_attempt_id:key}});
 const w=wire([me,{type:'list',items:[m('first'),m('second')]}]),shop=testShop(config,w.fetch);await shop.attest();await assert.rejects(shop.findPayment(quote.orderId,key,1800000000000),/multiple/);assert.equal(w.log.length,2);
});
test('lost refund: GET-only recovery pages filtered to the exact payment and durable marker',async()=>{
 const right={id:'right',payment_id:p,description:'USD test refund '+key};
 const w=wire([me,{type:'list',items:[{...right,id:'wrong',payment_id:'else'}],next_cursor:'page-2'},
  {type:'list',items:[right]}]);
 const s=testShop(config,w.fetch);await s.attest();assert.equal(await s.findRefund(p,key),'right');
 const urls=w.log.slice(1).map(l=>new URL(l.url));assert.ok(urls.every(u=>u.pathname==='/v3/refunds'&&u.searchParams.get('payment_id')===p));
 assert.equal(urls[1].searchParams.get('cursor'),'page-2');assert.ok(w.log.every(l=>l.opt.method==='GET'));
});
test('ambiguous refund results fail closed; duplicate records are not considered proof',async()=>{
 const r={payment_id:p,description:'USD test refund '+key};const w=wire([me,{type:'list',items:[{...r,id:'a'},{...r,id:'b'}]}]);
 const s=testShop(config,w.fetch);await s.attest();await assert.rejects(s.findRefund(p,key),/multiple/);
});
test('refund fiscal evidence exposes an ID only after verification of the full separate receipt',async()=>{
 const r={...evidence(),id:'rt_ref',type:'refund',refund_id:'r-32'};
 const w=wire([me,{type:'list',items:[{...r,id:'rt_bad',refund_id:'foreign'}]},{type:'list',items:[r]}]);
 const s=testShop(config,w.fetch);await s.attest();assert.deepEqual(await s.receiptEvidence('refund','r-32',p,quote),{state:'REVIEW',id:null});
 assert.deepEqual(await s.receiptEvidence('refund','r-32',p,quote),{state:'REGISTERED',id:'rt_ref'});
});


test('official receipt summary may omit settlements/tax; verified detail is required instead',async()=>{
 const detail=evidence(),{settlements,tax_system_code,...summary}=detail;
 const w=wire([me,{type:'list',items:[summary]},detail,{type:'list',items:[summary]},detail]);
 const shop=testShop(config,w.fetch);await shop.attest();
 assert.deepEqual(await shop.receiptEvidence('payment',p,p,quote),{state:'REGISTERED',id:detail.id});
 assert.deepEqual(await shop.paymentFiscalViews(p,quote),{initial:'REGISTERED',projected:'REGISTERED'});
 assert.equal(new URL(w.log[2].url).pathname,'/v3/receipts/'+detail.id);
});
test('summary missing settlement cannot repair missing detail or wrong registered data',async()=>{
 const full=evidence(),{settlements,...summary}=full;
 for(const detail of [summary,{...full,tax_system_code:2},{...full,settlements:[{type:'prepayment',amount:full.settlements[0].amount}]}]){
  const w=wire([me,{type:'list',items:[summary]},detail]),shop=testShop(config,w.fetch);await shop.attest();
  assert.equal((await shop.receiptEvidence('payment',p,p,quote)).state,'REVIEW');
 }
 const {tax_system_code,...withoutTax}=full,w=wire([me,{type:'list',items:[withoutTax]},withoutTax]),shop=testShop(config,w.fetch);
 await shop.attest();assert.equal((await shop.receiptEvidence('payment',p,p,quote)).state,'REVIEW');
});
test('present summary settlement mismatch and moving receipt state never certify via hydration',async()=>{
 const detail=evidence(),{tax_system_code,...summary}=detail;
 const w=wire([me,{type:'list',items:[summary]},{...detail,settlements:[{type:'prepayment',amount:detail.settlements[0].amount}]},
  {type:'list',items:[summary]},{...detail,status:'pending'}]);
 const shop=testShop(config,w.fetch);await shop.attest();
 assert.equal((await shop.receiptEvidence('payment',p,p,quote)).state,'REVIEW');
 assert.equal((await shop.receiptEvidence('payment',p,p,quote)).state,'AWAITING');
});
