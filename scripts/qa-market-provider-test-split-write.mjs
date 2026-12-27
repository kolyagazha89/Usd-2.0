// Real isolated PostgreSQL/Nest routes. A fake transport is the ONLY provider.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
const {Client}=createRequire(new URL('../backend/package.json',import.meta.url))('pg');
export async function testSplitWrite({http,db,sql,actor,staff,issue,items,verified,confirm}){
 const as=(q,who='qa-staff')=>q.set('x-fixture-user',who);
 const flags=['USD_MARKET_PROVIDER_TEST_RETURN_INTAKE_ENABLED','USD_MARKET_PROVIDER_TEST_RETURN_REVIEW_ENABLED','USD_MARKET_PROVIDER_TEST_POST_ISSUE_WRITE_ENABLED'],split='USD_MARKET_PROVIDER_TEST_SPLIT_SETTLEMENT_ENABLED';
 const prior=globalThis.fetch;for(const f of flags)process.env[f]='true';
 async function prepare(parts,claim=false){
  const o=await verified('PICKUP',parts.reduce((a,b)=>a+b));await confirm(o.id).expect(200);
  const line=await db.marketOrderLine.findFirstOrThrow({where:{orderId:o.id}});
  for(const quantity of parts){const {pin}=await issue.issueCode(actor,o.id);await issue.redeem(staff,o.id,{pin,confirmed:true,items:[{lineId:line.id,quantity}]});}
  const moves=await db.marketStockMovement.findMany({where:{orderId:o.id,kind:'ISSUE'},orderBy:{onHandDelta:'desc'}});
  const claims=[];for(let i=0;i<(typeof claim==='number'?claim:claim?1:0);i++){const r=(await as(http.post('/market/sandbox/orders/'+o.id+'/returns'),'buyer').send({requestKey:randomUUID(),lineId:line.id,quantity:1,reason:'Не подошло'}).expect(201)).body;
   await as(http.patch('/market/admin/sandbox/returns/'+r.id)).send({action:'RECEIVE',revision:1}).expect(200);claims.push(r);}
  return {o,wire:items.get(o.id),moves,claim:claims[0],claims};
 }
 try{
  const normal=await prepare([1,2],true),absent=await prepare([1,2]),ambiguous=await prepare([1,1]),knownFirst=await prepare([1,2]),foreign=await prepare([1,2]),refundOrder=await prepare([1,3],4);
  const held=await verified('PICKUP',1);await confirm(held.id).expect(200);const preIssue={o:held,wire:items.get(held.id)};
  const orders=[normal,absent,ambiguous,knownFirst,foreign,preIssue,refundOrder],refs=new Map(orders.map(o=>[o.wire.id,o]));
  const pre=new Map(orders.map(x=>[x.wire.id,{id:'split-pre_'+x.wire.id,payment_id:x.wire.id,type:'payment',status:'succeeded',tax_system_code:1,
   items:x.wire.body.receipt.items,settlements:[{type:'cashless',amount:x.wire.body.amount}]}]));
  const finals=new Map(orders.map(x=>[x.wire.id,[]])),posts=[],calls=[];let externalRefund=false,substitute=false,oldRefund=null,oldReceiptAlias=null,oldPosts=0,splitRefundPosts=[],splitRefunds=new Map();
  const refund={id:'split-refund_'+normal.claim.id,payment_id:normal.wire.id,description:'USD test refund '+normal.claim.id,amount:{value:'100.00',currency:'RUB'},status:'succeeded'};
  const rc={id:'split-rc_'+refund.id,payment_id:refund.payment_id,refund_id:refund.id,type:'refund',status:'succeeded',tax_system_code:1,
   items:normal.wire.body.receipt.items.map(i=>({...i,quantity:'1.000',payment_mode:'full_payment'})),settlements:[{type:'cashless',amount:refund.amount}]};
  const list=rows=>Response.json({type:'list',items:rows});
  function finalRows(pid){return (finals.get(pid)??[]).map(r=>substitute&&r.items[0].quantity==='2.000'?{...r,id:'substitute_'+r.id}:r);}
  globalThis.fetch=async(href,opt)=>{
   const u=new URL(href),path=u.pathname;assert.equal(u.origin,'https://api.yookassa.ru');assert.equal(opt.redirect,'error');calls.push([opt.method,path]);
   if(path==='/v3/me')return Response.json({account_id:'93421',test:true,status:'enabled',fiscalization:{provider:'yoo_receipt',enabled:true}});
   if(opt.method==='POST'){
    if(path==='/v3/refunds'){
     const body=JSON.parse(opt.body);
     if(body.payment_id===refundOrder.wire.id){
      const claim=refundOrder.claims.find(c=>body.description==='USD test refund '+c.id);assert.ok(claim);assert.ok(!splitRefunds.has(claim.id));
      assert.deepEqual(body,{payment_id:refundOrder.wire.id,amount:{value:'100.00',currency:'RUB'},description:'USD test refund '+claim.id,
       receipt:{customer:{email:'qa@example.org'},tax_system_code:1,items:refundOrder.wire.body.receipt.items.map(i=>({...i,quantity:'1.000',payment_mode:'full_payment'}))}});
      const r={...body,id:'split-refund-out_'+claim.id,status:'pending'};delete r.receipt;splitRefunds.set(claim.id,r);splitRefundPosts.push({claim:claim.id,key:opt.headers['Idempotence-Key']});
      if(splitRefundPosts.length>1)throw Error('lost fixture partial refund response');return Response.json({id:r.id});
     }
     assert.equal(body.payment_id,preIssue.wire.id);assert.equal(oldPosts++,0);
     assert.deepEqual(Object.keys(body).sort(),['amount','description','payment_id']);
     oldRefund={...body,id:randomUUID(),status:'pending'};return Response.json({id:oldRefund.id});
    }
    assert.equal(path,'/v3/receipts');const body=JSON.parse(opt.body),x=refs.get(body.payment_id);assert.ok(x&&x!==ambiguous);
    const n=Number(body.items[0].quantity);assert.ok([1,2].includes(n));assert.equal(body.settlements[0].amount.value,(n*100).toFixed(2));
    const row={...pre.get(x.wire.id),id:'split-final_'+n+'_'+x.wire.id,items:x.wire.body.receipt.items.map(i=>({...i,quantity:n+'.000',payment_mode:'full_payment'})),settlements:[{type:'prepayment',amount:{value:(n*100).toFixed(2),currency:'RUB'}}]};
    assert.deepEqual(body,{payment_id:x.wire.id,type:'payment',customer:{email:'qa@example.org'},tax_system_code:1,send:true,items:row.items,settlements:row.settlements});
    assert.ok(!posts.some(p=>p.pid===x.wire.id&&p.n===n));const key=opt.headers['Idempotence-Key'];assert.match(key,/^[0-9a-f-]{36}$/);posts.push({pid:x.wire.id,n,key});
    if(x===absent)throw Error('response lost before fixture receipt');finals.get(x.wire.id).push(row);
    if(n===1&&x!==knownFirst)throw Error('response lost after fixture receipt');return Response.json({id:row.id});
   }
   assert.equal(opt.method,'GET');
   if(path.startsWith('/v3/payments/')){const pid=path.split('/').pop(),x=refs.get(pid);assert.ok(x);return Response.json({id:pid,test:true,paid:true,status:'succeeded',recipient:{account_id:'93421'},metadata:x.wire.body.metadata,amount:x.wire.body.amount,refundable:true,refunded_amount:{currency:'RUB',value:x===normal&&externalRefund?'100.00':x===refundOrder?([...splitRefunds.values()].filter(r=>r.status==='succeeded').length*100).toFixed(2):'0.00'}});}
   if(path==='/v3/receipts'&&u.searchParams.has('payment_id')){const pid=u.searchParams.get('payment_id');return list([pre.get(pid),...finalRows(pid)].map(({settlements,tax_system_code,...summary})=>summary));}
   for(const r of [...pre.values(),...orders.flatMap(x=>finalRows(x.wire.id))])if(path==='/v3/receipts/'+r.id)return Response.json(r);
   if(path==='/v3/refunds'){const pid=u.searchParams.get('payment_id');return list(pid===preIssue.wire.id&&oldRefund?[oldRefund]:pid===refundOrder.wire.id?[...splitRefunds.values()]:externalRefund&&pid===normal.wire.id?[refund]:[]);}
   if(oldRefund&&path==='/v3/refunds/'+oldRefund.id)return Response.json(oldRefund);
   if(oldRefund&&path==='/v3/receipts'&&u.searchParams.get('refund_id')===oldRefund.id)return list(oldReceiptAlias?[{id:oldReceiptAlias,payment_id:oldRefund.payment_id,refund_id:oldRefund.id,type:'refund',status:'succeeded',tax_system_code:1,items:preIssue.wire.body.receipt.items,settlements:[{type:'cashless',amount:oldRefund.amount}]}]:[]);
   for(const r of splitRefunds.values()){
    const proof={id:'split-refund-rc_'+r.id,payment_id:r.payment_id,refund_id:r.id,type:'refund',status:'succeeded',tax_system_code:1,
     items:refundOrder.wire.body.receipt.items.map(i=>({...i,quantity:'1.000',payment_mode:'full_payment'})),settlements:[{type:'cashless',amount:r.amount}]};
    if(path==='/v3/refunds/'+r.id)return Response.json(r);
    if(path==='/v3/receipts'&&u.searchParams.get('refund_id')===r.id)return list([proof]);
    if(path==='/v3/receipts/'+proof.id)return Response.json(proof);
   }
   if(path==='/v3/refunds/'+refund.id)return Response.json(refund);
   if(path==='/v3/receipts'&&u.searchParams.get('refund_id')===refund.id)return list([rc]);
   if(path==='/v3/receipts/'+rc.id)return Response.json(rc);
   throw Error('unexpected fake provider '+path);
  };
  const base=x=>'/market/admin/sandbox/orders/'+x.o.id+'/split-settlement-intents',path=(x,i)=>base(x)+'/'+x.moves[i].operationKey;
  const start=(x,i,amount=10000,who='qa-staff')=>as(http.post(path(x,i)),who).send({confirmed:true,version:1,expectedTotalMinor:amount});
  const recon=(x,i)=>as(http.post(path(x,i)+'/reconcile')).send({});const avail=x=>as(http.get(base(x)+'/availability'));
  const stock=()=>db.marketInventory.findUnique({where:{id:'inv'},select:{onHand:true,reserved:true}}),before=await stock(),movements=await db.marketStockMovement.count();
  await avail(normal).expect(404);process.env[split]='true';await start(normal,0,10000,'buyer').expect(403);
  await avail(ambiguous).expect(200).expect(r=>assert.deepEqual(r.body.items,[]));await start(ambiguous,0).expect(409);
  await avail(normal).expect(200).expect(r=>{assert.equal(r.body.items.length,2);assert.ok(r.body.items.every(i=>i.state==='READY'));});
  await start(normal,0,20000).expect(409);assert.equal(calls.length,0);
  process.env.NODE_ENV='production';await start(normal,0).expect(404);process.env.NODE_ENV='test';
  await Promise.all([start(normal,0).expect(200),start(normal,0).expect(200)]);assert.equal(posts.length,1);
  const first=await db.marketProviderSplitSettlementIntent.findFirstOrThrow({where:{operationKey:normal.moves[0].operationKey},include:{hint:true}});assert.equal(first.id,posts[0].key);assert.equal(first.hint,null);
  await start(normal,1,20000).expect(409);await start(normal,0).expect(200);assert.equal(posts.length,1);
  await recon(normal,0).expect(200).expect(r=>assert.equal(r.body.state,'OBSERVED'));
  await as(http.get(path(normal,0))).expect(200).expect(r=>assert.equal(r.body.state,'OBSERVED'));
  await avail(normal).expect(200).expect(r=>assert.equal(r.body.items.find(i=>i.operationKey===normal.moves[1].operationKey).eligible,true));
  // The unchanged first receipt is required before allocating the second, and only its exact item quantity is sent.
  const original=finals.get(normal.wire.id)[0].id;finals.get(normal.wire.id)[0].id='changed_'+original;
  await start(normal,1,20000).expect(409);finals.get(normal.wire.id)[0].id=original;
  await start(normal,1,20000).expect(200).expect(r=>assert.equal(r.body.hintReceived,true));assert.equal(posts.length,2);
  externalRefund=true;substitute=true;
  const finance='/market/admin/sandbox/returns/'+normal.claim.id+'/finance/reconcile';
  await as(http.post(finance)).send({}).expect(409);assert.equal(await db.marketProviderReturnEvidence.count({where:{returnId:normal.claim.id}}),0);
  substitute=false;await recon(normal,1).expect(200).expect(r=>assert.equal(r.body.state,'REGISTERED'));
  await as(http.post(finance)).send({}).expect(200);assert.equal((await db.marketProviderReturnEvidence.findUniqueOrThrow({where:{returnId:normal.claim.id}})).settlementReceiptId,null);
  const links=await db.marketProviderSettlementEvidence.findMany({where:{attemptId:first.attemptId}});assert.equal(links.length,2);
  for(const link of links){const m=normal.moves.find(m=>m.operationKey===link.operationKey);assert.equal(link.receiptId,'split-final_'+(-m.onHandDelta)+'_'+normal.wire.id);}
  // Lost response without any registered receipt: another operation is blocked, no resend.
  await start(absent,0).expect(200);await recon(absent,0).expect(200).expect(r=>assert.equal(r.body.state,'AWAITING'));
  await start(absent,0).expect(200);await start(absent,1,20000).expect(409);assert.equal(posts.length,3);
  // A known receipt hint for operation A cannot become evidence for operation B or prepayment
  // just because the expected A receipt is absent. Neither an identity nor settlement may bind.
  await start(knownFirst,0).expect(200).expect(r=>assert.equal(r.body.hintReceived,true));assert.equal(posts.length,4);
  const known=finals.get(knownFirst.wire.id)[0],knownItems=known.items,knownTender=known.settlements,p=pre.get(knownFirst.wire.id),oldPre=p.id;
  const earlierHint=await db.marketProviderPostIssueHint.findFirstOrThrow({where:{intent:{kind:'SETTLEMENT'}},include:{intent:true}});
  const earlierScope=await db.marketProviderReceiptScopeClaim.findUniqueOrThrow({where:{shopId_receiptId:{shopId:earlierHint.intent.shopId,receiptId:earlierHint.providerId}}});
  assert.equal(earlierScope.kind,'SETTLEMENT');assert.equal(earlierScope.operationKey,earlierHint.intent.operationKey);
  const knownClaim=await db.marketProviderReceiptScopeClaim.findUniqueOrThrow({where:{shopId_receiptId:{shopId:'93421',receiptId:known.id}}});
  assert.equal(knownClaim.kind,'SETTLEMENT');assert.equal(knownClaim.operationKey,knownFirst.moves[0].operationKey);
  assert.equal(await db.marketProviderReceiptIdentity.count({where:{shopId:'93421',receiptId:known.id}}),0,'hint is not fiscal evidence');
  // Legacy before-issue refund HTTP ingress also passes the DB scope guard, even without the new app helper.
  process.env.USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED='true';const oldPath='/market/admin/sandbox/orders/'+held.id+'/provider-refund';
  await as(http.post(oldPath)).send({confirmed:true,version:1,expectedTotalMinor:10000,reason:'Синтетический возврат',requestKey:randomUUID()}).expect(200);
  oldRefund.status='succeeded';oldReceiptAlias=known.id;
  await as(http.post(oldPath+'/reconcile')).send({}).expect(409);
  await as(http.post(oldPath+'/confirm-cancellation')).send({confirmed:true}).expect(409);
  const oldSaved=await db.marketProviderTestRefund.findFirstOrThrow({where:{attempt:{orderId:held.id}}});
  assert.equal(oldSaved.fiscalState,'UNVERIFIED');assert.equal(oldSaved.receiptId,null);assert.equal(await db.marketStockMovement.count({where:{orderId:held.id,kind:'RELEASE'}}),0);
  assert.equal((await db.marketOrder.findUniqueOrThrow({where:{id:held.id}})).state,'TEST_PAID');delete process.env.USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED;
  const absentSlot=await db.marketProviderSplitSettlementIntent.findFirstOrThrow({where:{operationKey:absent.moves[0].operationKey}});
  await assert.rejects(sql.query('INSERT INTO "MarketProviderSplitSettlementHint"("intentId","providerId") VALUES($1,$2)',[absentSlot.id,pre.get(normal.wire.id).id]),e=>e.code==='23505');

  known.items=known.items.map(i=>({...i,quantity:'2.000'}));known.settlements=[{type:'prepayment',amount:{value:'200.00',currency:'RUB'}}];
  await recon(knownFirst,1).expect(409);assert.equal(await db.marketProviderSettlementEvidence.count({where:{attempt:{orderId:knownFirst.o.id}}}),0);
  assert.equal(await db.marketProviderReceiptIdentity.count({where:{shopId:'93421',receiptId:known.id}}),0);
  known.items=knownItems;known.settlements=knownTender;
  finals.set(knownFirst.wire.id,[]);p.id=known.id;
  await recon(knownFirst,1).expect(409);assert.equal(await db.marketProviderReceiptIdentity.count({where:{shopId:'93421',receiptId:known.id}}),0);
  p.id=oldPre; // Only the foreign detail has this ID in the following adversarial snapshots.
  // A hint stays scoped to the same payment even if a different payment has no local slot yet.
  const foreignPre=pre.get(foreign.wire.id),foreignPreId=foreignPre.id;foreignPre.id=known.id;
  await recon(foreign,0).expect(409).expect(r=>assert.match(r.body.message,/уже относится к другой/));foreignPre.id=foreignPreId;
  finals.set(foreign.wire.id,[{...foreignPre,id:known.id,items:foreignPre.items.map(i=>({...i,quantity:'1.000',payment_mode:'full_payment'})),settlements:[{type:'prepayment',amount:{value:'100.00',currency:'RUB'}}]}]);
  await recon(foreign,0).expect(409).expect(r=>assert.match(r.body.message,/уже относится к другой/));assert.equal(await db.marketProviderSettlementEvidence.count({where:{attempt:{orderId:foreign.o.id}}}),0);
  assert.equal(await db.marketProviderReceiptIdentity.count({where:{shopId:'93421',receiptId:known.id}}),0);finals.set(foreign.wire.id,[]);
  p.id=oldPre;finals.set(knownFirst.wire.id,[known]);await recon(knownFirst,0).expect(200).expect(r=>assert.equal(r.body.state,'REGISTERED'));
  assert.equal(await db.marketProviderSettlementEvidence.count({where:{attempt:{orderId:knownFirst.o.id}}}),1);assert.equal(posts.length,4);  // Two different merchant attempts contend on the SAME reservation row, even when both
  // transactions established a REPEATABLE READ snapshot before either claimed it.
  const a=new Client({connectionString:process.env.DATABASE_URL}),b=new Client({connectionString:process.env.DATABASE_URL});await a.connect();await b.connect();
  try{
   await a.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await b.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
   await a.query('SELECT count(*) FROM "MarketProviderReceiptScopeClaim"');await b.query('SELECT count(*) FROM "MarketProviderReceiptScopeClaim"');
   const alien=await db.marketProviderTestAttempt.findUniqueOrThrow({where:{orderId:held.id}}),key='race-scope-'+randomUUID();
   await a.query(`SELECT usd_market_reserve_receipt_scope('93421',$1,$2,'SETTLEMENT',$3)`,[key,knownClaim.attemptId,knownClaim.operationKey]);
   const collision=b.query(`SELECT usd_market_reserve_receipt_scope('93421',$1,$2,'REFUND')`,[key,alien.id]).then(()=>null,e=>e.code);
   const deadline=Date.now()+3000;let waiting=false;do{waiting=(await sql.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[b.processID])).rows[0]?.wait_event_type==='Lock';if(!waiting)await new Promise(r=>setTimeout(r,10));}while(!waiting&&Date.now()<deadline);
   assert.equal(waiting,true);await a.query('COMMIT');assert.ok(['23505','40001'].includes(await collision));await b.query('ROLLBACK');
   const owner=await db.marketProviderReceiptScopeClaim.findUniqueOrThrow({where:{shopId_receiptId:{shopId:'93421',receiptId:key}}});assert.equal(owner.attemptId,knownClaim.attemptId);assert.equal(owner.kind,'SETTLEMENT');
   assert.equal(await db.marketProviderReceiptIdentity.count({where:{shopId:'93421',receiptId:key}}),0);
  }finally{await a.end();await b.end();}

  await assert.rejects(sql.query('UPDATE "MarketProviderSplitSettlementIntent" SET "totalMinor"=1 WHERE id=$1',[first.id]),/immutable/);
  // Distinct 1+3 handovers: a refund is based on the complete immutable receipt map, never one arbitrary receipt.
  const splitRefundFlag='USD_MARKET_PROVIDER_TEST_SPLIT_REFUNDS_ENABLED',multi='USD_MARKET_PROVIDER_TEST_MULTI_REFUNDS_ENABLED',refFlag='USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED';
  const paths=refundOrder.claims.map(c=>'/market/admin/sandbox/returns/'+c.id+'/partial-refund-intent');
  const sendRefund=i=>as(http.post(paths[i])).send({confirmed:true,version:1,expectedTotalMinor:10000}),readRefund=i=>as(http.get(paths[i]+'/availability')),
   reconcileRefund=i=>as(http.post(paths[i]+'/reconcile')).send({});
  process.env[refFlag]='true';process.env[splitRefundFlag]='true';
  await readRefund(0).expect(200).expect(r=>assert.equal(r.body.eligible,false));await sendRefund(0).expect(409);assert.equal(splitRefundPosts.length,0);
  const rp=pre.get(refundOrder.wire.id);
  finals.set(refundOrder.wire.id,[1,3].map(n=>({...rp,id:'already-offset_'+n+'_'+refundOrder.wire.id,items:rp.items.map(i=>({...i,quantity:n+'.000',payment_mode:'full_payment'})),settlements:[{type:'prepayment',amount:{value:(n*100).toFixed(2),currency:'RUB'}}]})));
  await recon(refundOrder,0).expect(200).expect(r=>assert.equal(r.body.state,'OBSERVED'));
  delete process.env[splitRefundFlag];await readRefund(0).expect(200).expect(r=>assert.equal(r.body.eligible,false));process.env[splitRefundFlag]='true';
  await readRefund(0).expect(200).expect(r=>assert.equal(r.body.eligible,true));
  const firstFinal=finals.get(refundOrder.wire.id)[0],oldId=firstFinal.id;firstFinal.id='replaced_'+oldId;
  await sendRefund(0).expect(409);firstFinal.id=oldId;assert.equal(splitRefundPosts.length,0);
  await Promise.all([sendRefund(0).expect(200),sendRefund(0).expect(200)]);assert.equal(splitRefundPosts.length,1);
  const firstSplit=await db.marketProviderSplitRefundIntent.findUniqueOrThrow({where:{returnId:refundOrder.claims[0].id},include:{hint:true}});
  assert.equal(firstSplit.id,splitRefundPosts[0].key);assert.equal(firstSplit.operationKey,null);assert.equal(firstSplit.settlementReceiptId,null);assert.equal(firstSplit.priorReturnedMinor,0);
  assert.equal(firstSplit.settlementScope.length,2);assert.ok(firstSplit.hint);await sendRefund(1).expect(409);await reconcileRefund(0).expect(200).expect(r=>assert.equal(r.body.state,'AWAITING'));
  splitRefunds.get(refundOrder.claims[0].id).status='succeeded';await reconcileRefund(0).expect(200).expect(r=>assert.equal(r.body.state,'VERIFIED'));
  await readRefund(1).expect(200).expect(r=>assert.equal(r.body.eligible,false));process.env[multi]='true';
  const priorRefund=splitRefunds.get(refundOrder.claims[0].id),priorId=priorRefund.id;priorRefund.id='changed_'+priorId;
  await sendRefund(1).expect(409);priorRefund.id=priorId;assert.equal(splitRefundPosts.length,1);
  const raceRefund=await Promise.all([sendRefund(1),sendRefund(2)]);assert.deepEqual(raceRefund.map(r=>r.status).sort(),[200,409]);
  const win=raceRefund[0].status===200?1:2,lose=win===1?2:1;assert.equal(splitRefundPosts.length,2);
  await sendRefund(lose).expect(409);await sendRefund(win).expect(200);assert.equal(splitRefundPosts.length,2);
  splitRefunds.get(refundOrder.claims[win].id).status='succeeded';await reconcileRefund(win).expect(200).expect(r=>assert.equal(r.body.state,'VERIFIED'));
  await sendRefund(lose).expect(200);splitRefunds.get(refundOrder.claims[lose].id).status='succeeded';await reconcileRefund(lose).expect(200).expect(r=>assert.equal(r.body.state,'VERIFIED'));
  assert.equal(splitRefundPosts.length,3);await sendRefund(3).expect(409);assert.equal(splitRefundPosts.length,3);
  const intents=await db.marketProviderSplitRefundIntent.findMany({where:{attemptId:firstSplit.attemptId},orderBy:{priorReturnedMinor:'asc'}});
  assert.deepEqual(intents.map(i=>i.priorReturnedMinor),[0,10000,20000]);for(const i of intents){assert.deepEqual(i.settlementScope,firstSplit.settlementScope);assert.equal(i.settlementReceiptId,null);}
  const proofs=await db.marketProviderReturnEvidence.findMany({where:{returnId:{in:refundOrder.claims.map(c=>c.id)}}});assert.equal(proofs.length,3);assert.ok(proofs.every(p=>p.settlementReceiptId===null));
  await assert.rejects(sql.query(`UPDATE "MarketProviderSplitRefundIntent" SET "settlementScope"='[]'::jsonb WHERE id=$1`,[firstSplit.id]),/immutable/);
  delete process.env[splitRefundFlag];delete process.env[multi];delete process.env[refFlag];
  console.log('PASS SPLIT REFUND WRITES PG18/HTTP: exact complete 1+3 settlement map and three successive strict partials, known/lost hints, prior replacement blocked, distinct claim race, no full refund or stock mutation.');
  assert.equal(await db.marketStockMovement.count(),movements);assert.deepEqual(await stock(),before);
  console.log('PASS SPLIT SETTLEMENT WRITES PG18/HTTP: distinct 1+2 operations, exact payload/key, unknown-origin observation, known hint match, prior proof sticky, ambiguous groups blocked, no repeat or stock mutation.');
 }finally{globalThis.fetch=prior;for(const f of [...flags,split,'USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED','USD_MARKET_PROVIDER_TEST_SPLIT_REFUNDS_ENABLED','USD_MARKET_PROVIDER_TEST_MULTI_REFUNDS_ENABLED'])delete process.env[f];}
}
