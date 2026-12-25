// No credential, provider network, money, or production data. Actual Nest routes and PostgreSQL.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function testPostIssue({http,db,sql,actor,staff,issue,items,verified,confirm}){
 const as=(q,who='qa-staff')=>q.set('x-fixture-user',who);
 const review=(id,who)=>as(http.post('/market/admin/sandbox/returns/'+id+'/finance/reconcile'),who).send({});
 const intake='USD_MARKET_PROVIDER_TEST_RETURN_INTAKE_ENABLED',flag='USD_MARKET_PROVIDER_TEST_RETURN_REVIEW_ENABLED';
 const orig=globalThis.fetch;process.env[intake]='true';process.env[flag]='true';
 async function make(parts,qtys){
  const n=parts.reduce((a,b)=>a+b),o=await verified('PICKUP',n);
  await confirm(o.id).expect(200);
  const line=await db.marketOrderLine.findFirstOrThrow({where:{orderId:o.id}});
  for(const qty of parts){const {pin}=await issue.issueCode(actor,o.id);await issue.redeem(staff,o.id,{pin,confirmed:true,items:[{lineId:line.id,quantity:qty}]});}
  const out=[];
  for(const quantity of qtys){
   const req=await as(http.post('/market/sandbox/orders/'+o.id+'/returns'),'buyer').send({requestKey:randomUUID(),lineId:line.id,quantity,reason:'Не подошёл размер'}).expect(201);
   await as(http.patch('/market/admin/sandbox/returns/'+req.body.id)).send({action:'RECEIVE',revision:1}).expect(200);out.push(req.body);
  }return {o,claims:out,wire:items.get(o.id)};
 }
 try{
  const {o,claims:[a,b],wire}=await make([3],[1,1]),split=await make([1,2],[1,1]),ambiguous=await make([1,1],[1]);
  const racing=await verified('PICKUP',1),raceWire=items.get(racing.id);
  let handedOver=false;
  const stock=()=>db.marketInventory.findUnique({where:{id:'inv'},select:{onHand:true,reserved:true}});
  const before=await stock(),payment=wire.id,amount=wire.body.amount,goods=wire.body.receipt.items;
  const ps=(id,mode,type)=>({id,payment_id:payment,type:'payment',status:'succeeded',tax_system_code:1,
   items:goods.map(x=>({...x,payment_mode:mode})),settlements:[{type,amount}]});
  const pre=ps('pre_'+payment,'full_prepayment','cashless'),end=ps('end_'+payment,'full_payment','prepayment');
  const makeRefund=c=>({id:'refund_'+c.id,payment_id:payment,description:'USD test refund '+c.id,status:'succeeded',amount:{value:'100.00',currency:'RUB'}});
  const ra=makeRefund(a),rb=makeRefund(b);
  const rr=r=>({id:'receipt_'+r.id,payment_id:payment,refund_id:r.id,type:'refund',status:'succeeded',tax_system_code:1,
   items:goods.map(x=>({...x,payment_mode:'full_payment',quantity:'1.000'})),settlements:[{type:'cashless',amount:r.amount}]});
  const sp=split.wire.id,spAmount=split.wire.body.amount;
  const spPre={...pre,id:'pre_'+sp,payment_id:sp,items:split.wire.body.receipt.items,settlements:[{type:'cashless',amount:spAmount}]};
  const spFinal=(n,id='offset_'+n+'_'+sp)=>({...spPre,id,items:spPre.items.map(i=>({...i,quantity:n+'.000',payment_mode:'full_payment'})),
   settlements:[{type:'prepayment',amount:{value:n+'00.00',currency:'RUB'}}]});
  const spRefund=c=>({...makeRefund(c),payment_id:sp}),spA=spRefund(split.claims[0]),spB=spRefund(split.claims[1]);
  const spReceipt=r=>({...rr(r),payment_id:sp});
  let mode='complete',reads=0,other=false,splitMode='complete',splitOther=false;
  const take=async()=>db.marketProviderReturnEvidence.count({where:{returnId:{in:[a.id,b.id]}}});
  globalThis.fetch=async(href,opt)=>{
   assert.equal(opt.method,'GET','this reconciliation must NEVER dispatch');assert.equal(opt.redirect,'error');reads++;
   const u=new URL(href),path=u.pathname,list=x=>({type:'list',items:x});
   assert.equal(u.origin,'https://api.yookassa.ru');let payload;
   if(path==='/v3/payments/'+raceWire.id)return orig(href,opt);
   if(path==='/v3/receipts'&&u.searchParams.get('payment_id')===raceWire.id){
    if(!handedOver){await confirm(racing.id).expect(200);const {pin}=await issue.issueCode(actor,racing.id);
      await issue.redeem(staff,racing.id,{pin,confirmed:true});handedOver=true;}
    const pre=(await (await orig(href,opt)).json()).items[0];
    return Response.json(list([pre,{...pre,id:'offset_'+pre.id,items:pre.items.map(i=>({...i,payment_mode:'full_payment'})),settlements:[{type:'prepayment',amount:raceWire.body.amount}]}]));
   }
   if(path==='/v3/payments/'+sp){
    const p=await (await orig(href,opt)).json();return Response.json({...p,refunded_amount:{currency:'RUB',value:splitOther?'200.00':'100.00'}});
   }
   const final1=spFinal(1),final2=spFinal(2),spra=spReceipt(spA),sprb=spReceipt(spB);
   final1.fiscal_storage_number=final2.fiscal_storage_number='test-storage';final1.fiscal_document_number='7';final2.fiscal_document_number='8';
   if(splitMode==='duplicate-document'){
    final1.fiscal_storage_number=final2.fiscal_storage_number='test-storage';final1.fiscal_document_number=final2.fiscal_document_number='7';
   }
   if(splitMode==='wrong-sku')final2.items[0].description='USD тест other';
   if(splitMode==='wrong-price')final2.items[0].amount={value:'50.00',currency:'RUB'};
   if(splitMode==='substitute')final2.id='different_'+final2.id;
   const collapsed=spFinal(3);
   if(path==='/v3/receipts'&&u.searchParams.get('payment_id')===sp){
    const finals=splitMode==='collapsed'?[collapsed]:splitMode==='missing'?[final1]:splitMode==='duplicate'?[final1,final1]:
     splitMode==='wrong-total'?[final1,{...final2,settlements:[{type:'prepayment',amount:{value:'100.00',currency:'RUB'}}]}]:
     [final2,final1]; // Provider list ordering deliberately differs from operation ordering.
    return Response.json(list([...finals,spPre].map(r=>{const {settlements,tax_system_code,...summary}=r;return splitMode==='summary-mismatch'&&r.id===final1.id?{...summary,settlements:[{type:'cashless',amount:{value:'0.01',currency:'RUB'}}]}:summary;})));
   }
   if(path==='/v3/receipts/'+spPre.id)return Response.json(spPre);
   if(path==='/v3/receipts/'+final1.id&&!(mode==='foreign-other-receipt'&&other)){
    if(splitMode==='missing-detail'){const {settlements,...detail}=final1;return Response.json(detail);}
    return Response.json(final1);
   }
   if(path==='/v3/receipts/'+final2.id)return Response.json(splitMode==='pending-hop'?{...final2,status:'pending'}:splitMode==='wrong-total'?{...final2,settlements:[{type:'prepayment',amount:{value:'100.00',currency:'RUB'}}]}:final2);
   if(path==='/v3/receipts/'+collapsed.id)return Response.json(collapsed);
   if(path==='/v3/refunds'&&u.searchParams.get('payment_id')===sp)return Response.json(list(splitOther?[spA,spB]:[spA]));
   if(path==='/v3/refunds/'+spA.id)return Response.json(spA);
   if(path==='/v3/refunds/'+spB.id)return Response.json(spB);
   if(path==='/v3/receipts'&&u.searchParams.get('refund_id')===spA.id)return Response.json(list([spra]));
   if(path==='/v3/receipts'&&u.searchParams.get('refund_id')===spB.id)return Response.json(list([sprb]));
   if(path==='/v3/receipts/'+spra.id)return Response.json(spra);
   if(path==='/v3/receipts/'+sprb.id)return Response.json(sprb);
   const refunds=other?[ra,rb]:[ra],rra=rr(ra),rrb=rr(rb);
   if(mode==='wrong-sale')end.settlements[0].type='cashless';else end.settlements[0].type='prepayment';
   if(mode==='foreign-other-receipt'){rrb.id=final1.id;}
   if(mode==='reused-fiscal'){rra.fiscal_storage_number='test-storage';rra.fiscal_document_number='7';}
   if(mode==='wrong-sku')rra.items[0].description='USD тест other';
   if(mode==='wrong-quantity')rra.items[0].quantity='2.000';
   if(mode==='wrong-refund-mode')rra.items[0].payment_mode='full_prepayment';
   if(path==='/v3/me')payload={status:'enabled',account_id:'93421',test:true,fiscalization:{provider:'yoo_receipt',enabled:true}};
   else if(path==='/v3/payments/'+payment)payload={id:payment,test:true,paid:true,status:'succeeded',recipient:{account_id:'93421'},metadata:wire.body.metadata,amount,refunded_amount:{currency:'RUB',value:other?'200.00':'100.00'}};
   else if(path==='/v3/receipts'&&u.searchParams.get('payment_id')===payment)payload=list(mode==='missing-final'?[pre]:[end,pre]);
   else if(path==='/v3/receipts/'+pre.id)payload=pre;
   else if(path==='/v3/receipts/'+end.id)payload=end;
   else if(path==='/v3/refunds'&&u.searchParams.get('payment_id')===payment)payload=list(mode==='race'?[{...ra,status:'pending'}]:mode==='foreign'?[{...ra,payment_id:'other'}]:mode==='duplicate'?[ra,ra]:refunds);
   else if(path==='/v3/refunds/'+ra.id)payload=ra;
   else if(path==='/v3/refunds/'+rb.id)payload=rb;
   else if(path==='/v3/receipts'&&u.searchParams.get('refund_id')===ra.id)payload=list(mode==='missing-receipt'?[]:[rra]);
   else if(path==='/v3/receipts'&&u.searchParams.get('refund_id')===rb.id)payload=list([rrb]);
   else if(path==='/v3/receipts/'+rra.id)payload=rra;
   else if(path==='/v3/receipts/'+rrb.id)payload=rrb;
   else throw Error('unexpected GET '+path);
   return Response.json(payload);
  };
  await review(ambiguous.claims[0].id).expect(409);await review(a.id,'buyer').expect(403);
  await as(http.get('/market/admin/sandbox/returns?orderId='+ambiguous.o.id)).expect(200).expect(rs=>assert.equal(rs.body.items[0].financeReview,'MANUAL'));
  delete process.env[flag];await review(a.id).expect(404);process.env[flag]='true';assert.equal(reads,0);
  await as(http.post('/market/sandbox/orders/'+split.o.id+'/provider-attempt/reconcile'),'buyer').expect(201).expect(r=>assert.equal(r.body.fiscalState,'REGISTERED'));
  const spCount=()=>db.marketProviderSettlementEvidence.count({where:{attempt:{orderId:split.o.id}}});
  for(const [m,status] of [['collapsed',409],['missing',503],['duplicate',409],['wrong-total',409],['wrong-sku',409],['wrong-price',409],['duplicate-document',409],['pending-hop',503],['summary-mismatch',409],['missing-detail',409]]){
   splitMode=m;await review(split.claims[0].id).expect(status);assert.equal(await spCount(),0,m);
  }
  splitMode='complete';
  // Reject direct null receipt evidence before the per-operation ledger exists.
  await assert.rejects(sql.query(`INSERT INTO "MarketProviderReturnEvidence" ("returnId","shopId","refundId","receiptId","paymentReceiptId","creditMinor",quantity) VALUES ($1,'93421','fake-refund','fake-receipt','fake-payment',10000,1)`,[split.claims[0].id]),/complete split settlement evidence/);
  await Promise.all([review(split.claims[0].id).expect(200),review(split.claims[0].id).expect(200)]);
  assert.equal(await spCount(),2);
  assert.equal(await db.marketProviderFiscalDocumentEvidence.count({where:{receipt:{attempt:{orderId:split.o.id}}}}),2);
  const links=await db.marketProviderSettlementEvidence.findMany({where:{attempt:{orderId:split.o.id}}});
  for(const link of links){
   const movement=await db.marketStockMovement.findFirstOrThrow({where:{orderId:split.o.id,kind:'ISSUE',operationKey:link.operationKey}});
   assert.equal(link.receiptId,spFinal(-movement.onHandDelta).id);assert.match(link.scopeDigest,/^[a-f0-9]{64}$/);
  }
  // The same successful receipt ID cannot be rebound across roles even within one payment.
  for(const link of links){
   await assert.rejects(sql.query(`SELECT usd_market_claim_receipt('93421',$1,$2,'REFUND','alien-refund')`,[link.receiptId,link.attemptId]),err=>err.code==='23505');
   await assert.rejects(sql.query(`SELECT usd_market_claim_receipt('93421',$1,$2,'PREPAYMENT')`,[link.receiptId,link.attemptId]),err=>err.code==='23505');
  }
  const unrelated=await db.marketProviderTestAttempt.findUniqueOrThrow({where:{orderId:o.id}});
  await assert.rejects(sql.query(`SELECT usd_market_claim_receipt('93421',$1,$2,'SETTLEMENT')`,[links[0].receiptId,unrelated.id]),err=>err.code==='23505');
  await assert.rejects(sql.query(`UPDATE "MarketProviderSettlementEvidence" SET "receiptId"='fake' WHERE "attemptId"=$1`,[links[0].attemptId]),/immutable/);
  const old=await db.marketProviderReturnEvidence.findUniqueOrThrow({where:{returnId:split.claims[0].id}});assert.equal(old.settlementReceiptId,null);
  await assert.rejects(sql.query(`SELECT usd_market_claim_receipt('93421',$1,$2,'REFUND','alien-refund')`,[old.receiptId,links[0].attemptId]),err=>err.code==='23505');
  assert.equal((await db.marketProviderReceiptIdentity.findUniqueOrThrow({where:{shopId_receiptId:{shopId:'93421',receiptId:old.receiptId}}})).refundId,old.refundId);
  splitMode='substitute';await review(split.claims[0].id).expect(409);splitMode='complete';
  await review(split.claims[1].id).expect(503);splitOther=true;await review(split.claims[1].id).expect(200);await review(split.claims[0].id).expect(200);
  assert.equal(await spCount(),2);assert.equal(await db.marketProviderReturnEvidence.count({where:{returnId:{in:split.claims.map(c=>c.id)}}}),2);
  console.log('PASS SPLIT SETTLEMENT: exact 1+2 issue receipts, ambiguous 1+1 blocked, missing/moving/collapsed/substituted/duplicate fiscals fail closed; immutable mapping + two refunds.');

  for(const [m,status] of [['missing-final',503],['missing-receipt',503],['wrong-sale',409],['wrong-sku',409],['wrong-quantity',409],
    ['wrong-refund-mode',409],['reused-fiscal',409],['race',503],['foreign',409],['duplicate',409]]){
   mode=m;await review(a.id).expect(status);assert.equal(await take(),0,m);
  }
  mode='foreign-other-receipt';other=true;await review(a.id).expect(409);assert.equal(await take(),0);
  mode='complete';other=false;
  // A subsequent buyer payment status refresh must still recognise the ORIGINAL prepayment receipt.
  await as(http.post('/market/sandbox/orders/'+o.id+'/provider-attempt/reconcile'),'buyer').expect(201).expect(r=>assert.equal(r.body.fiscalState,'REGISTERED'));
  await Promise.all([review(a.id).expect(200),review(a.id).expect(200)]);assert.equal(await take(),1);
  await review(b.id).expect(503);other=true;await review(b.id).expect(200);await review(a.id).expect(200);
  assert.equal(await take(),2);assert.equal(await db.auditLog.count({where:{action:'MARKET_PROVIDER_RETURN_VERIFIED',entityId:{in:[a.id,b.id]}}}),2);
  assert.deepEqual(await stock(),before);
  await assert.rejects(sql.query('UPDATE "MarketProviderReturnEvidence" SET "creditMinor"="creditMinor"+1 WHERE "returnId"=$1',[a.id]),/immutable/);
  const ret=await db.marketSandboxReturn.findUniqueOrThrow({where:{id:a.id}});assert.equal(ret.state,'QUARANTINED');assert.equal(ret.disposition,null);
  await as(http.get('/market/admin/sandbox/returns?orderId='+o.id)).expect(200).expect(rs=>assert.ok(rs.body.items.every(x=>x.financeReview==='VERIFIED')));
  await as(http.post('/market/sandbox/orders/'+racing.id+'/provider-attempt/reconcile'),'buyer').expect(201).expect(r=>assert.equal(r.body.fiscalState,'REGISTERED'));
  assert.ok(handedOver,'fulfillment committed between payment GET and locked persistence');
  console.log('PASS POST-ISSUE FINANCE PG18+HTTP: single complete issue vs 1+2, two partial returns, full-prepayment + settlement, refund and correct itemised fiscal receipt, moving list/detail, concurrency/replay; two immutable proofs/audits, no refund POST or stock disposition.');
  const {testReturnDisposition}=await import('./qa-market-provider-return-disposition.mjs');
  const disposition={http,db,sql,as,unverified:ambiguous.claims[0],stock,review,reads:()=>reads};
  await testReturnDisposition({...disposition,a,b,o});
  await testReturnDisposition({...disposition,a:split.claims[0],b:split.claims[1],o:split.o});
 }finally{globalThis.fetch=orig;delete process.env[intake];delete process.env[flag];}
}
