// Fresh PG18 + real Nest routing; only fixture transport, absolutely no network to the provider.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function testPostIssueWrite({http,db,sql,actor,staff,issue,items,verified,confirm}){
 const as=(q,who='qa-staff')=>q.set('x-fixture-user',who);
 const settlement=id=>'/market/admin/sandbox/orders/'+id+'/settlement-intent';
 const refund=id=>'/market/admin/sandbox/returns/'+id+'/partial-refund-intent';
 const start=(path,total,who='qa-staff',version=1)=>as(http.post(path),who).send({confirmed:true,version,expectedTotalMinor:total});
 const reconcile=path=>as(http.post(path+'/reconcile')).send({});
 const intake='USD_MARKET_PROVIDER_TEST_RETURN_INTAKE_ENABLED',review='USD_MARKET_PROVIDER_TEST_RETURN_REVIEW_ENABLED';
 const flag='USD_MARKET_PROVIDER_TEST_POST_ISSUE_WRITE_ENABLED',refFlag='USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED',multi='USD_MARKET_PROVIDER_TEST_MULTI_REFUNDS_ENABLED';
 const prior=globalThis.fetch;
 async function prepare(parts,claims=[]){
  const n=parts.reduce((a,b)=>a+b),o=await verified('PICKUP',n);await confirm(o.id).expect(200);
  const line=await db.marketOrderLine.findFirstOrThrow({where:{orderId:o.id}});
  for(const quantity of parts){const {pin}=await issue.issueCode(actor,o.id);await issue.redeem(staff,o.id,{pin,confirmed:true,items:[{lineId:line.id,quantity}]});}
  const out=[];
  for(const quantity of claims){
   const r=await as(http.post('/market/sandbox/orders/'+o.id+'/returns'),'buyer').send({requestKey:randomUUID(),lineId:line.id,quantity,reason:'Не подошло'}).expect(201);
   await as(http.patch('/market/admin/sandbox/returns/'+r.body.id)).send({action:'RECEIVE',revision:1}).expect(200);out.push(r.body);
  }return {o,claims:out,wire:items.get(o.id)};
 }
 process.env[intake]='true';process.env[review]='true';process.env[refFlag]='true';
 try{
  const primary=await prepare([4],[1,1,1,1]),normal=await prepare([2],[1]),split=await prepare([1,1]),whole=await prepare([1],[1]),missing=await prepare([2]),external=await prepare([2]),cmsBefore=await prepare([1]),cmsDuring=await prepare([1]);
  const orders=[primary,normal,split,whole,missing,external,cmsBefore,cmsDuring];
  const refs=new Map(orders.map(o=>[o.wire.id,o]));
  const prepays=new Map(orders.map(x=>[x.wire.id,{id:'receipt_'+x.wire.id,payment_id:x.wire.id,type:'payment',status:'succeeded',tax_system_code:1,
   items:x.wire.body.receipt.items,settlements:[{type:'cashless',amount:x.wire.body.amount}]}]));
  const finals=new Map(),refunds=new Map(),posts=[],calls=[];
  const finalFor=x=>({...prepays.get(x.wire.id),id:'final_'+x.wire.id,
   items:x.wire.body.receipt.items.map(i=>({...i,payment_mode:'full_payment'})),settlements:[{type:'prepayment',amount:x.wire.body.amount}]});
  finals.set(external.wire.id,{...finalFor(external),fiscal_storage_number:'test-pilot-storage',fiscal_document_number:'901'});
  let refundFiscal=false,receiptMode='normal',cmsOffBefore=true,cmsWriterDone=false,cmsListReads=0,cmsWriter;
  const cms=enabled=>sql.query(`UPDATE "SiteSettings" SET navigation=jsonb_set(navigation,'{featureControls,marketPilot}',to_jsonb($1::boolean)) WHERE id='default'`,[enabled]);
  const stock=()=>db.marketInventory.findUnique({where:{id:'inv'},select:{onHand:true,reserved:true}});
  const before=await stock(),movements=await db.marketStockMovement.count();
  const postBudget=()=>posts.length;
  globalThis.fetch=async(href,opt)=>{
   const u=new URL(href),path=u.pathname;assert.equal(u.origin,'https://api.yookassa.ru');assert.equal(opt.redirect,'error');calls.push([opt.method,path]);
   if(path==='/v3/me')return Response.json({account_id:'93421',test:true,status:'enabled',fiscalization:{provider:'yoo_receipt',enabled:true}});
   const list=items=>Response.json({type:'list',items});
   const receiptList=rows=>list(rows.map(r=>{
    const {settlements,tax_system_code,...summary}=r;
    return receiptMode==='summary-mismatch'?{...summary,settlements:[{type:'cashless',amount:{value:'0.01',currency:'RUB'}}]}:summary;
   }));
   if(opt.method==='POST'){
    assert.match(opt.headers['Idempotence-Key'],/^[0-9a-f-]{36}$/);
    const body=JSON.parse(opt.body),oid=refs.get(body.payment_id);assert.ok(oid,'only fixture payment may be addressed');
    assert.ok(!posts.some(p=>p.path===path&&p.body.payment_id===body.payment_id&&p.body.description===body.description),'no repeat POST for a payment/operation');
    posts.push({path,body,key:opt.headers['Idempotence-Key']});
    if(path==='/v3/receipts'){
     const f=finalFor(oid);
     if(oid===cmsDuring)assert.equal(cmsWriterDone,false,'CMS save must not commit before authorized dispatch finishes');
     assert.deepEqual(body,{payment_id:oid.wire.id,type:'payment',customer:{email:'qa@example.org'},tax_system_code:1,send:true,
      items:f.items,settlements:f.settlements});
     if(oid===missing)throw Error('response lost before fixture receipt exists');
     finals.set(oid.wire.id,oid===normal?{...f,fiscal_storage_number:'test-pilot-storage',fiscal_document_number:'902'}:f);
     if(oid===primary)throw Error('response lost after fixture receipt exists');
     return Response.json({id:f.id});
    }
    assert.equal(path,'/v3/refunds');assert.equal(oid,primary);
    const claim=primary.claims.find(c=>body.description==='USD test refund '+c.id),items=primary.wire.body.receipt.items.map(i=>({...i,quantity:'1.000',payment_mode:'full_payment'}));assert.ok(claim);
    assert.deepEqual(body,{payment_id:primary.wire.id,amount:{currency:'RUB',value:'100.00'},description:'USD test refund '+claim.id,
     receipt:{customer:{email:'qa@example.org'},tax_system_code:1,items}});
    refunds.set(claim.id,{id:'refund_'+claim.id,payment_id:primary.wire.id,description:body.description,amount:body.amount,status:'pending'});
    throw Error('partial refund POST response lost');
   }
   assert.equal(opt.method,'GET');
   if(path.startsWith('/v3/payments/')){
    const pid=path.split('/').pop(),x=refs.get(pid);assert.ok(x);const refunded=[...refunds.values()].filter(r=>r.payment_id===pid&&r.status==='succeeded').length*100;
    return Response.json({id:pid,test:true,paid:true,status:'succeeded',recipient:{account_id:'93421'},metadata:x.wire.body.metadata,amount:x.wire.body.amount,
     refundable:true,refunded_amount:{currency:'RUB',value:refunded.toFixed(2)}});
   }
   if(path==='/v3/receipts'&&u.searchParams.has('payment_id')){
    const pid=u.searchParams.get('payment_id');
    if(pid===cmsBefore.wire.id&&cmsOffBefore){cmsOffBefore=false;await cms(false);}
    if(pid===cmsDuring.wire.id&&++cmsListReads===2){
     cmsWriter=cms(false).then(()=>{cmsWriterDone=true;});
     const deadline=Date.now()+3000;let waiting=false;
     do{
      const result=await db.$queryRawUnsafe(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%UPDATE "SiteSettings" SET navigation=jsonb_set%') AS yes`);
      waiting=result[0].yes;if(!waiting)await new Promise(r=>setTimeout(r,10));
     }while(!waiting&&Date.now()<deadline);
     assert.equal(waiting,true,'CMS update must wait for the final dispatch admission lock');
    }
    return receiptList([prepays.get(pid),...(finals.has(pid)?[finals.get(pid)]:[])]);
   }
   for(const r of [...prepays.values(),...finals.values()])if(path==='/v3/receipts/'+r.id){
    if(receiptMode==='missing-detail-settlement'){const {settlements,...without}=r;return Response.json(without);}
    if(receiptMode==='missing-detail-tax'){const {tax_system_code,...without}=r;return Response.json(without);}
    return Response.json(r);
   }
   if(path==='/v3/refunds')return list([...refunds.values()].filter(r=>r.payment_id===u.searchParams.get('payment_id')));
   for(const r of refunds.values()){
    const rc={id:'rc_'+r.id,payment_id:r.payment_id,refund_id:r.id,type:'refund',status:'succeeded',tax_system_code:1,
     items:primary.wire.body.receipt.items.map(i=>({...i,quantity:'1.000',payment_mode:'full_payment'})),settlements:[{type:'cashless',amount:r.amount}]};
    if(path==='/v3/refunds/'+r.id)return Response.json(r);
    if(path==='/v3/receipts'&&u.searchParams.get('refund_id')===r.id)return receiptList(refundFiscal?[rc]:[]);
    if(path==='/v3/receipts/'+rc.id)return Response.json(rc);
   }
   throw Error('unexpected fixture provider route '+path);
  };
  const path=settlement(primary.o.id),rp=refund(primary.claims[0].id);
  await start(path,40000).expect(404);await as(http.get(path+'/availability')).expect(404);assert.equal(calls.length,0);
  process.env[flag]='true';await start(path,40000,'buyer').expect(403);
  await as(http.get(path+'/availability'),'buyer').expect(403);
  await as(http.get(path+'/availability')).expect(200).expect(r=>assert.deepEqual(r.body,{test:true,kind:'SETTLEMENT',targetId:primary.o.id,state:'READY',eligible:true,existing:false,canReconcile:false,externalVerified:false,version:1,totalMinor:40000,currency:'RUB'}));
  await as(http.get(settlement(split.o.id)+'/availability')).expect(200).expect(r=>assert.equal(r.body.eligible,false));
  await as(http.get(refund(whole.claims[0].id)+'/availability')).expect(200).expect(r=>assert.equal(r.body.eligible,false));
  await start(path,10000).expect(409);await start(path,40000,'qa-staff',2).expect(409);
  await start(settlement(split.o.id),20000).expect(409);await start(refund(whole.claims[0].id),10000).expect(409);
  assert.equal(calls.length,0);assert.equal(await db.marketProviderPostIssueIntent.count(),0);
  process.env.NODE_ENV='production';await start(path,40000).expect(404);process.env.NODE_ENV='test';
  await as(http.get(rp+'/availability')).expect(200).expect(r=>assert.equal(r.body.eligible,false));
  await start(rp,10000).expect(409);assert.equal(postBudget(),0);
  for(const mode of ['summary-mismatch','missing-detail-settlement','missing-detail-tax']){
   receiptMode=mode;await start(path,40000).expect(409);
   assert.equal(await db.marketProviderPostIssueIntent.count(),0);assert.equal(postBudget(),0);
  }
  receiptMode='normal';
  await start(settlement(external.o.id),20000).expect(200).expect(r=>assert.equal(r.body.state,'OBSERVED'));assert.equal(postBudget(),0);
  await reconcile(settlement(external.o.id)).expect(200).expect(r=>assert.equal(r.body.state,'OBSERVED'));
  // Two callers, one durable intent. POST response intentionally lost.
  await Promise.all([start(path,40000).expect(200),start(path,40000).expect(200)]);assert.equal(postBudget(),1);
  const attempt=await db.marketProviderTestAttempt.findUniqueOrThrow({where:{orderId:primary.o.id}});
  const intent=await db.marketProviderPostIssueIntent.findUniqueOrThrow({where:{attemptId_kind:{attemptId:attempt.id,kind:'SETTLEMENT'}},include:{hint:true}});
  assert.equal(intent.id,posts[0].key);assert.equal(intent.hint,null);
  const beforeRead=calls.length;
  await as(http.get(path+'/availability')).expect(200).expect(r=>{assert.equal(r.body.existing,true);assert.equal(r.body.eligible,false);assert.equal(r.body.canReconcile,true);});
  assert.equal(calls.length,beforeRead);
  await start(path,40000).expect(200);assert.equal(postBudget(),1);
  await reconcile(path).expect(200).expect(r=>assert.equal(r.body.state,'OBSERVED'));
  await as(http.get(path)).expect(200).expect(r=>assert.equal(r.body.state,'OBSERVED'));
  assert.equal(await db.marketProviderSettlementEvidence.count({where:{attemptId:attempt.id}}),1);
  await as(http.get(rp+'/availability')).expect(200).expect(r=>assert.equal(r.body.state,'READY'));
  // Known response is only a hint until independent GET.
  await start(settlement(normal.o.id),20000).expect(200).expect(r=>assert.equal(r.body.hintReceived,true));
  assert.equal(postBudget(),2);
  const normalFinal=finals.get(normal.wire.id);
  // No local settlement evidence yet. A known dispatch hint still blocks a different valid-looking
  // final receipt even via the older direct finance endpoint.
  const nr={id:'manual_'+normal.claims[0].id,payment_id:normal.wire.id,description:'USD test refund '+normal.claims[0].id,
   amount:{currency:'RUB',value:'100.00'},status:'succeeded'};
  refunds.set(normal.claims[0].id,nr);refundFiscal=true;
  const oldFinalId=normalFinal.id;normalFinal.id='replacement_'+oldFinalId;
  await as(http.post('/market/admin/sandbox/returns/'+normal.claims[0].id+'/finance/reconcile')).send({}).expect(409);
  assert.equal(await db.marketProviderReturnEvidence.count({where:{returnId:normal.claims[0].id}}),0);
  normalFinal.id=oldFinalId;refunds.delete(normal.claims[0].id);refundFiscal=false;
  await reconcile(settlement(normal.o.id)).expect(200).expect(r=>assert.equal(r.body.state,'REGISTERED'));assert.equal(postBudget(),2);
  delete normalFinal.fiscal_document_number;delete normalFinal.fiscal_storage_number;
  await reconcile(settlement(normal.o.id)).expect(503);
  normalFinal.fiscal_storage_number='test-pilot-storage';normalFinal.fiscal_document_number='902';
  // No evidence after a timeout -> permanent reconciliation slot, never repeat POST.
  await start(settlement(missing.o.id),20000).expect(200);
  await reconcile(settlement(missing.o.id)).expect(200).expect(r=>assert.equal(r.body.state,'AWAITING'));
  await start(settlement(missing.o.id),20000).expect(200);assert.equal(postBudget(),3);
  delete process.env[refFlag];await start(rp,10000).expect(404);process.env[refFlag]='true';
  const pf=finals.get(primary.wire.id);
  pf.fiscal_storage_number='test-pilot-storage';pf.fiscal_document_number='901';
  await start(rp,10000).expect(409);assert.equal(postBudget(),3);
  assert.equal(await db.marketProviderPostIssueIntent.count({where:{returnId:primary.claims[0].id}}),0);
  delete pf.fiscal_storage_number;delete pf.fiscal_document_number;
  await Promise.all([start(rp,10000).expect(200),start(rp,10000).expect(200)]);assert.equal(postBudget(),4);
  await start(rp,10000).expect(200);await start(refund(primary.claims[1].id),10000).expect(409);assert.equal(postBudget(),4);
  await reconcile(rp).expect(200).expect(r=>assert.equal(r.body.state,'AWAITING'));
  refunds.get(primary.claims[0].id).status='succeeded';await reconcile(rp).expect(503);refundFiscal=true;
  await reconcile(rp).expect(200).expect(r=>{assert.equal(r.body.state,'VERIFIED');assert.equal(r.body.targetId,primary.claims[0].id);assert.equal(r.body.kind,'PARTIAL_REFUND');assert.equal(r.body.hintReceived,false);assert.equal(r.body.totalMinor,10000);});await reconcile(rp).expect(200);
  await as(http.get(rp)).expect(200).expect(r=>assert.equal(r.body.state,'VERIFIED'));
  const verifiedRead=calls.length;await as(http.get(rp+'/availability')).expect(200).expect(r=>{assert.equal(r.body.state,'VERIFIED');assert.equal(r.body.eligible,false);});
  assert.equal(calls.length,verifiedRead);
  const r=await db.marketProviderReturnEvidence.findUniqueOrThrow({where:{returnId:primary.claims[0].id}});
  assert.equal(r.creditMinor,10000);assert.equal(r.quantity,1);assert.equal(r.refundId,refunds.get(primary.claims[0].id).id);
  assert.equal((await db.marketSandboxReturn.findUniqueOrThrow({where:{id:r.returnId}})).state,'QUARANTINED');
  assert.equal(await db.marketProviderPostIssueIntent.count(),4);assert.equal(await db.marketProviderPostIssueHint.count(),1);
  // Later partial cannot be admitted until the prior refund+receipt are proved, and is opt-in.
  const second=refund(primary.claims[1].id),third=refund(primary.claims[2].id),fourth=refund(primary.claims[3].id);
  await as(http.get(second+'/availability')).expect(200).expect(r=>assert.equal(r.body.eligible,false));
  process.env[multi]='true';
  await as(http.get(second+'/availability')).expect(200).expect(r=>assert.equal(r.body.eligible,true));
  // An unrelated/pending external refund or changing prior evidence must stop money before POST.
  const unrecognized={id:'unexpected-refund',payment_id:primary.wire.id,description:'other',amount:{currency:'RUB',value:'100.00'},status:'pending'};
  refunds.set('unexpected',unrecognized);await start(second,10000).expect(409);refunds.delete('unexpected');
  const first=refunds.get(primary.claims[0].id);first.id='replacement_'+first.id;
  await start(second,10000).expect(409);first.id=r.refundId;
  assert.equal(await db.marketProviderAdditionalRefundIntent.count(),0);assert.equal(postBudget(),4);
  // Two distinct claims with room for both race; only one can allocate until it is reconciled.
  const race=await Promise.all([start(second,10000),start(third,10000)]);assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);assert.equal(postBudget(),5);
  const winner=race[0].status===200?1:2,loser=winner===1?2:1,winningPath=refund(primary.claims[winner].id),losingPath=refund(primary.claims[loser].id);
  const saved=await db.marketProviderAdditionalRefundIntent.findUniqueOrThrow({where:{returnId:primary.claims[winner].id}});
  assert.equal(saved.priorReturnedMinor,10000);assert.equal(saved.id,posts[4].key);
  await start(losingPath,10000).expect(409);await start(winningPath,10000).expect(200);assert.equal(postBudget(),5);
  await reconcile(winningPath).expect(200).expect(x=>assert.equal(x.body.state,'AWAITING'));
  const later=refunds.get(primary.claims[winner].id);later.status='succeeded';
  await reconcile(winningPath).expect(200).expect(x=>assert.equal(x.body.state,'VERIFIED'));
  await as(http.get(winningPath)).expect(200).expect(x=>assert.equal(x.body.state,'VERIFIED'));
  await as(http.get(rp)).expect(200).expect(x=>assert.equal(x.body.state,'VERIFIED'));
  await start(losingPath,10000).expect(200);assert.equal(postBudget(),6);
  const saved2=await db.marketProviderAdditionalRefundIntent.findUniqueOrThrow({where:{returnId:primary.claims[loser].id}});
  assert.equal(saved2.priorReturnedMinor,20000);
  refunds.get(primary.claims[loser].id).status='succeeded';
  await reconcile(losingPath).expect(200).expect(x=>assert.equal(x.body.state,'VERIFIED'));
  await as(http.get(fourth+'/availability')).expect(200).expect(x=>assert.equal(x.body.eligible,false));
  await start(fourth,10000).expect(409);assert.equal(postBudget(),6); // No artificial splitting into a final full refund.
  assert.equal(await db.marketProviderAdditionalRefundIntent.count(),2);
  await assert.rejects(sql.query('UPDATE "MarketProviderAdditionalRefundIntent" SET "totalMinor"=1 WHERE id=$1',[saved.id]),/immutable/);
  // The committed disable before admission prevents a new intent and POST. Restore only fixture CMS.
  await start(settlement(cmsBefore.o.id),10000).expect(404);assert.equal(postBudget(),6);await cms(true);
  await start(settlement(cmsDuring.o.id),10000).expect(200);await cmsWriter;assert.equal(cmsWriterDone,true);assert.equal(postBudget(),7);
  await start(settlement(cmsBefore.o.id),10000).expect(404);assert.equal(postBudget(),7);await cms(true);
  await assert.rejects(sql.query('UPDATE "MarketProviderPostIssueIntent" SET "totalMinor"=1 WHERE id=$1',[intent.id]),/immutable/);
  const savedHint=await db.marketProviderPostIssueHint.findFirstOrThrow();await assert.rejects(sql.query('UPDATE "MarketProviderPostIssueHint" SET "providerId"=\'fake\' WHERE "intentId"=$1',[savedHint.intentId]),/immutable/);
  assert.equal(await db.marketStockMovement.count(),movements);assert.deepEqual(await stock(),before);
  console.log('PASS POST-ISSUE WRITES PG18/HTTP: gated single handover settlement; exact body, known and lost response, external observation, absent receipt never re-sent; strict first and repeated partial (prior ledger exact, unresolved blocked, final full denied), exact receipt, one dispatch under concurrency, independent verification, immutable intent/hint, no stock mutation.');
 }finally{globalThis.fetch=prior;for(const f of [intake,review,flag,refFlag,multi])delete process.env[f];}
}
