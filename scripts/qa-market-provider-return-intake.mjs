// Physical stock intake only. Provider transport is disabled for the full claim/receive part.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export async function testProviderReturnIntake({http,db,sql,actor,staff,issue,verified,confirm}){
 const order=await verified('PICKUP',3);await confirm(order.id).expect(200);
 const {id:lineId}=await db.marketOrderLine.findFirstOrThrow({where:{orderId:order.id}});
 const list='/market/sandbox/orders/'+order.id+'/returns',queue='/market/admin/sandbox/returns';
 const as=(q,who='buyer')=>q.set('x-fixture-user',who);
 const request=(body,who)=>as(http.post(list),who).send(body);
 const body={requestKey:randomUUID(),lineId,quantity:1,reason:'Одна из двух выданных вещей не подошла'};
 const count=()=>db.marketSandboxReturn.count({where:{orderId:order.id}});
 const stock=()=>db.marketInventory.findUnique({where:{id:'inv'},select:{onHand:true,reserved:true}});
 const flag='USD_MARKET_PROVIDER_TEST_RETURN_INTAKE_ENABLED',orig=globalThis.fetch;let external=0;
 globalThis.fetch=async()=>{external++;throw Error('Physical intake must not contact a provider');};
 try{
  process.env[flag]='true';
  await request(body).expect(409); // paid but nothing issued
  const code=await issue.issueCode(actor,order.id);
  await issue.redeem(staff,order.id,{confirmed:true,pin:code.pin,items:[{lineId,quantity:2}]});
  const before=await stock();
  delete process.env[flag];await request(body).expect(409);
  await as(http.get(list)).expect(200).expect(rs=>assert.equal(rs.body.mode,'BLOCKED'));
  process.env[flag]='true';
  await as(http.get(list)).expect(200).expect(rs=>assert.equal(rs.body.mode,'PROVIDER_INTAKE'));
  await request(body,'other').expect(404);
  await request({...body,quantity:3}).expect(409);await request({...body,creditMinor:1}).expect(400);
  assert.equal(await count(),0);
  const a=await Promise.all([request(body).expect(201),request(body).expect(201)]);
  const id=a[0].body.id;assert.equal(id,a[1].body.id);
  assert.equal(a[0].body.creditMinor,10000);assert.equal(a[0].body.providerIntake,true);
  assert.equal(Object.hasOwn(a[0].body,'providerIntakeAttemptId'),false);
  await request({...body,quantity:2}).expect(409);
  const rest=await Promise.all([request({...body,requestKey:randomUUID()}),request({...body,requestKey:randomUUID()})]);
  assert.deepEqual(rest.map(r=>r.status).sort(),[201,409]);assert.equal(await count(),2);
  const patch=(action,revision,who='qa-staff')=>as(http.patch(queue+'/'+id),who).send({action,revision,...(action==='SCRAP'?{reason:'Брак'}:{})});
  await patch('RECEIVE',1,'buyer').expect(403);
  const receipt=await Promise.all([patch('RECEIVE',1),patch('RECEIVE',1)]);
  assert.deepEqual(receipt.map(r=>r.status).sort(),[200,409]);
  const stored=await db.marketSandboxReturn.findUniqueOrThrow({where:{id}});
  assert.equal(stored.state,'QUARANTINED');assert.equal(stored.disposition,null);
  await as(http.get(queue+'?orderId='+order.id),'qa-staff').expect(200).expect(rs=>{
   assert.equal(rs.body.items.length,2);assert.ok(rs.body.items.every(r=>r.providerIntake&&r.intakeAvailable));});
  await patch('RESTOCK',2).expect(409);await patch('SCRAP',2).expect(409);
  const movements=await db.marketStockMovement.findMany({where:{orderId:order.id,kind:'QUARANTINE'}});
  assert.equal(movements.length,1);assert.equal(movements[0].quarantineDelta,1);assert.equal(movements[0].onHandDelta,0);
  assert.deepEqual(await stock(),before);
  await assert.rejects(sql.query('UPDATE "MarketSandboxReturn" SET state=\'TEST_REFUNDED\',disposition=\'RESTOCK\',"resolvedAt"=now() WHERE id=$1',[id]),err=>err.code==='23514');
  const second=rest.find(r=>r.status===201).body.id;
  const reject=()=>as(http.patch(queue+'/'+second),'qa-staff').send({action:'REJECT',revision:1,reason:'Посылку не передали'});
  await reject().expect(200);await reject().expect(409);
  const reopened=await request({...body,requestKey:randomUUID()}).expect(201);
  const audit=await db.auditLog.findMany({where:{entity:'MarketSandboxReturn',entityId:{in:[id,second]}},select:{action:true,userId:true,metadata:true}});
  assert.equal(audit.length,2);
  assert.deepEqual(audit.map(x=>x.action).sort(),['MARKET_PROVIDER_INTAKE_RECEIVE','MARKET_PROVIDER_INTAKE_REJECT']);
  assert.ok(audit.every(x=>x.userId==='qa-staff'&&x.metadata.quantity===1&&!Object.hasOwn(x.metadata,'reason')));
  assert.deepEqual(await stock(),before);
  delete process.env[flag];await patch('RESTOCK',2).expect(409);
  await as(http.get(list)).expect(200).expect(rs=>assert.ok(rs.body.sandboxReturns.some(r=>r.id===id&&r.providerIntake&&r.state==='QUARANTINED')));
  process.env[flag]='true';await sql.query('UPDATE "MarketProviderTestAttempt" SET "fiscalState"=\'REVIEW\' WHERE "orderId"=$1',[order.id]);
  await as(http.patch(queue+'/'+reopened.body.id),'qa-staff').send({action:'RECEIVE',revision:1}).expect(409);
  assert.equal(await db.marketProviderTestRefund.count({where:{attempt:{orderId:order.id}}}),0);assert.equal(external,0);
  console.log('PASS POST-ISSUE PG18/HTTP: partial pickup/return, owner and staff gates, concurrent claims and receipt, one quarantine movement, zero saleable/financial movement, SQL simulation barrier and sticky hold.');
 }finally{delete process.env[flag];globalThis.fetch=orig;}
}
