// Runs inside the existing fresh loopback-only PG + HTTP harness (not a provider/account smoke).
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../backend/package.json',import.meta.url));
export async function testProviderRefund({http,db,sql,actor,staff,issue,items,verified,confirm}){
 const {MarketPaidCancellationService}=require('./dist/market/market-paid-cancellation.service.js');
 const simulated=new MarketPaidCancellationService(db),base=id=>'/market/admin/sandbox/orders/'+id+'/provider-refund';
 const input=()=>({version:1,requestKey:randomUUID(),expectedTotalMinor:10000,reason:'Полный возврат до выдачи',confirmed:true});
 const request=(id,body,who='qa-staff',path='')=>http.post(base(id)+path).set('x-fixture-user',who).send(body);
 const old=globalThis.fetch,refunds=new Map(),refundReceipts=new Set(),lose=new Set(),wrong=new Set(),malformed=new Set(),notRefundable=new Set(),calls=[];
 const stock=()=>db.marketInventory.findUnique({where:{id:'inv'},select:{onHand:true,reserved:true}});
 const pay=id=>[...items.values()].find(x=>x.id===id);
 const payments=(id)=>[...items.entries()].find(([,x])=>x.id===id)?.[0];
 const paidOrder=async()=>{const o=await verified();await confirm(o.id).expect(200);return o.id;};
 try{
  globalThis.fetch=async(href,opt)=>{
   const u=new URL(href),path=u.pathname;
   if(path==='/v3/refunds'&&opt.method==='POST'){
    assert.equal(u.origin,'https://api.yookassa.ru');assert.equal(opt.redirect,'error');
    const body=JSON.parse(opt.body),p=pay(body.payment_id);assert.ok(p);
    assert.deepEqual(Object.keys(body).sort(),['amount','description','payment_id']);
    assert.equal(body.amount.value,p.body.amount.value);assert.equal(body.description,'USD test refund '+opt.headers['Idempotence-Key']);
    const oid=payments(body.payment_id);assert.ok(!refunds.has(oid));const r={...body,id:randomUUID(),status:'pending'};
    refunds.set(oid,r);calls.push(['POST',oid]);if(lose.has(oid))throw Error('dropped POST response');return Response.json({id:r.id});
   }
   if(path==='/v3/refunds'){assert.equal(opt.method,'GET');const pid=u.searchParams.get('payment_id');return Response.json({type:'list',items:[...refunds.values()].filter(r=>r.payment_id===pid)});}
   if(path.startsWith('/v3/refunds/')){const entry=[...refunds.entries()].find(([,x])=>x.id===path.split('/').pop());assert.ok(entry);const [oid,obj]=entry;return Response.json(malformed.has(oid)?{...obj,amount:{value:'0.01',currency:'RUB'}}:obj);}
   if(path==='/v3/receipts'&&u.searchParams.has('refund_id')){
    const [oid,r]=[...refunds.entries()].find(([,v])=>v.id===u.searchParams.get('refund_id'));const p=pay(r.payment_id);
    return Response.json({type:'list',items:refundReceipts.has(oid)?[{id:'rt_'+r.id,refund_id:r.id,payment_id:r.payment_id,type:'refund',status:'succeeded',tax_system_code:1,
     items:p.body.receipt.items,settlements:[{type:'cashless',amount:wrong.has(oid)?{currency:'RUB',value:'5.00'}:p.body.amount}]}]:[]});
   }
   const res=await old(href,opt);
   if(path.startsWith('/v3/payments/')){const obj=await res.json();return Response.json({...obj,refundable:!notRefundable.has(payments(obj.id))});}
   return res;
  };
  await sql.query(`INSERT INTO "User" (id,email,"passwordHash",role,"updatedAt") VALUES ('qa-refund-second','refund-second@example.test','fixture','ADMIN',now())`);
  const id=await paidOrder(),i=input(),noReqs=calls.length,before=await stock();
  const cap='/market/admin/sandbox/orders/'+id+'/provider-operations';
  delete process.env.USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED;await request(id,i).expect(404);
  await http.get(cap).set('x-fixture-user','buyer').expect(403);
  await http.get(cap).set('x-fixture-user','qa-staff').expect(200).expect(rs=>assert.equal(rs.body.refund,null));
  process.env.USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED='true';
  await http.get(cap).set('x-fixture-user','qa-staff').expect('Cache-Control','private, no-store').expect(200).expect(rs=>assert.deepEqual(rs.body,{test:true,orderId:id,state:'TEST_PAID',providerOrder:true,cdekOrder:false,refund:{available:true,existing:false,version:1,totalMinor:10000},shipment:null}));
  const savedKey=process.env.USD_YK_TEST_SECRET;delete process.env.USD_YK_TEST_SECRET;
  await http.get(cap).set('x-fixture-user','qa-staff').expect(200).expect(rs=>assert.equal(rs.body.refund.available,false));
  process.env.USD_YK_TEST_SECRET=savedKey;
  await request(id,i,'buyer').expect(403);await request(id,{...i,confirmed:false}).expect(400);
  await request(id,{...i,status:'succeeded'}).expect(400);await request(id,{...i,expectedTotalMinor:5}).expect(409);
  notRefundable.add(id);await request(id,i).expect(409);notRefundable.delete(id);
  await assert.rejects(simulated.cancel(staff,id,i),e=>e.getStatus()===409);assert.equal(calls.length,noReqs);
  assert.equal(await db.marketProviderTestRefund.count(),0);
  lose.add(id);const starts=await Promise.all([request(id,i).expect(200),request(id,i).expect(200)]);
  assert.equal(calls.length,noReqs+1);assert.ok(starts.some(r=>r.body.state==='SUBMITTED'));assert.deepEqual(await stock(),before);
  await request(id,{...i,requestKey:randomUUID()}).expect(409);
  await assert.rejects(issue.issueCode(actor,id),e=>e.getStatus()===409);await assert.rejects(simulated.cancel(staff,id,i),e=>e.getStatus()===409);
  const rec=()=>request(id,{},'qa-staff','/reconcile'),apply=()=>request(id,{confirmed:true},'qa-staff','/confirm-cancellation');
  await rec().expect(200).expect(r=>assert.equal(r.body.state,'PENDING'));await apply().expect(409);
  refunds.get(id).status='succeeded';await rec().expect(200).expect(r=>assert.equal(r.body.fiscalState,'AWAITING'));await apply().expect(409);
  refundReceipts.add(id);await rec().expect(200).expect(r=>assert.equal(r.body.fiscalState,'REGISTERED'));
  assert.equal((await db.marketOrder.findUnique({where:{id}})).state,'TEST_PAID');assert.deepEqual(await stock(),before);
  await Promise.all([apply().expect(200),request(id,{confirmed:true},'qa-refund-second','/confirm-cancellation').expect(200)]);
  assert.equal((await db.marketOrder.findUnique({where:{id}})).state,'CANCELLED');assert.deepEqual(await stock(),{...before,reserved:before.reserved-1});
  assert.equal(await db.marketStockMovement.count({where:{orderId:id,kind:'RELEASE'}}),1);
  await http.get(cap).set('x-fixture-user','qa-staff').expect(200).expect(rs=>{assert.equal(rs.body.state,'CANCELLED');assert.equal(rs.body.refund.existing,true);assert.equal(rs.body.refund.available,false)});
  const r=await db.marketProviderTestRefund.findFirstOrThrow({where:{attempt:{orderId:id}}});assert.equal(r.providerId,refunds.get(id).id);assert.equal(r.receiptId,'rt_'+r.providerId);
  await http.post('/market/sandbox/orders/'+id+'/provider-attempt/reconcile').set('x-fixture-user','buyer').send({}).expect(201).expect(rs=>assert.equal(rs.body.state,'SUCCEEDED'));
  await rec().expect(200).expect(rs=>assert.equal(rs.body.applied,true));
  await apply().expect(200);
  await http.get(base(id)).set('x-fixture-user','qa-staff').expect('Cache-Control','private, no-store').expect(200).expect(rs=>assert.ok(!rs.text.includes(r.providerId)));
  assert.equal(calls.length,noReqs+1);
  const bad=await paidOrder(),j=input();await request(bad,j).expect(200);
  refunds.get(bad).status='succeeded';refundReceipts.add(bad);wrong.add(bad);
  await request(bad,{},'qa-staff','/reconcile').expect(200).expect(rs=>assert.equal(rs.body.fiscalState,'REVIEW'));
  wrong.delete(bad);await request(bad,{},'qa-staff','/reconcile').expect(200).expect(rs=>assert.equal(rs.body.fiscalState,'REVIEW'));
  await request(bad,{confirmed:true},'qa-staff','/confirm-cancellation').expect(409);
  const unresolved=await paidOrder();malformed.add(unresolved);
  await request(unresolved,input()).expect(200).expect(rs=>assert.equal(rs.body.state,'REVIEW'));
  malformed.delete(unresolved);refunds.get(unresolved).status='succeeded';refundReceipts.add(unresolved);
  await request(unresolved,{},'qa-staff','/reconcile').expect(200).expect(rs=>{assert.equal(rs.body.state,'REVIEW');assert.equal(rs.body.fiscalState,'REVIEW');});
  const held=await db.marketProviderTestRefund.findFirstOrThrow({where:{attempt:{orderId:unresolved}}});
  assert.equal(held.providerId,null);assert.equal(held.receiptId,null);await request(unresolved,{confirmed:true},'qa-staff','/confirm-cancellation').expect(409);
  const issued=await paidOrder(),pin=await issue.issueCode(actor,issued);await issue.redeem(staff,issued,{pin:pin.pin,confirmed:true});
  await request(issued,input()).expect(409);assert.ok(!refunds.has(issued));
  console.log('PASS REFUND PG18/HTTP: admin gates and pre-fulfillment only, durable single dispatch, lost response recovered by GET, no simulated substitution, independent registered refund receipt, malformed evidence blocks, issue interlock, one explicit cancellation and one release under concurrent retries.');
 }finally{globalThis.fetch=old;delete process.env.USD_MARKET_PROVIDER_TEST_REFUNDS_ENABLED;}
}
