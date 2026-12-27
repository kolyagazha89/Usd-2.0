// Fixture-only: finance receipts and handovers already verified through their real HTTP routes before this check.
import assert from 'node:assert/strict';
export async function testReturnDisposition({http,db,sql,as,a,b,unverified,o,stock,review,reads}){
 const flag='USD_MARKET_PROVIDER_TEST_RETURN_DISPOSITION_ENABLED',shop=process.env.USD_YK_TEST_SHOP_ID;
 const decide=(id,action,revision=2,reason,who)=>as(http.patch('/market/admin/sandbox/returns/'+id),who).send({action,revision,...(reason?{reason}:{})});
 const queue=()=>as(http.get('/market/admin/sandbox/returns?orderId='+o.id)).expect(200);
 const snapshot=await stock(),marks=()=>db.marketStockMovement.findMany({where:{orderId:o.id,kind:{in:['RETURN_RESTOCK','RETURN_SCRAP']}},orderBy:{kind:'asc'}});
 const start=reads();
 try{
  await decide(a.id,'RESTOCK').expect(409);
  process.env[flag]='true';
  await decide(a.id,'RESTOCK',2,null,'buyer').expect(403);
  await decide(unverified.id,'RESTOCK').expect(409);
  process.env.USD_YK_TEST_SHOP_ID='wrong-test-shop';await decide(a.id,'RESTOCK').expect(409);process.env.USD_YK_TEST_SHOP_ID=shop;
  await decide(a.id,'SCRAP',2,'   ').expect(400);
  const old=await queue();assert.ok(old.body.items.every(x=>x.dispositionAvailable===true));
  // Existing CHECK must still reject non-final rows with a forged nonnull disposition.
  await assert.rejects(sql.query('UPDATE "MarketSandboxReturn" SET disposition=\'RESTOCK\' WHERE id=$1',[a.id]),/check constraint/i);
  await assert.rejects(sql.query('UPDATE "MarketSandboxReturn" SET state=\'TEST_REFUNDED\',disposition=\'RESTOCK\',"resolvedAt"=now(),revision=revision+1 WHERE id=$1',[a.id]),/physical quarantine/);
  const refundsBefore=await db.marketProviderReturnEvidence.count();
  const raced=await Promise.all([decide(a.id,'RESTOCK'),decide(a.id,'RESTOCK')]);
  assert.deepEqual(raced.map(r=>r.status).sort(),[200,409]);
  assert.deepEqual(await stock(),{...snapshot,onHand:snapshot.onHand+a.quantity});
  await decide(a.id,'SCRAP',2,'Брак').expect(409);
  assert.equal(reads(),start,'warehouse disposition must not call a payment provider');
  // Refund history must still include the already closed claim when reviewing another partial refund.
  await review(a.id).expect(409);await review(b.id).expect(200);const afterReconciliation=reads();
  await decide(b.id,'SCRAP',2,'Повреждён шов').expect(200).expect(r=>assert.equal(r.body.disposition,'SCRAP'));
  assert.equal(reads(),afterReconciliation);assert.equal(await db.marketProviderReturnEvidence.count(),refundsBefore);
  assert.deepEqual(await stock(),{...snapshot,onHand:snapshot.onHand+a.quantity});
  const m=await marks();assert.deepEqual(m.map(x=>[x.kind,x.onHandDelta,x.quarantineDelta,x.reservedDelta]),[
   ['RETURN_RESTOCK',a.quantity,-a.quantity,0],['RETURN_SCRAP',0,-b.quantity,0]]);
  assert.ok(m.every(x=>x.actorUserId==='qa-staff'));
  await queue().then(r=>assert.ok(r.body.items.every(x=>x.state==='TEST_REFUNDED'&&!x.dispositionAvailable)));
  await assert.rejects(sql.query('UPDATE "MarketSandboxReturn" SET state=\'QUARANTINED\',disposition=NULL,"resolvedAt"=NULL WHERE id=$1',[a.id]),/immutable/);
  assert.equal(await db.auditLog.count({where:{action:{in:['MARKET_PROVIDER_INTAKE_RESTOCK','MARKET_PROVIDER_INTAKE_SCRAP']},entityId:{in:[a.id,b.id]}}}),2);
  console.log('PASS warehouse disposition: actual PG/Nest HTTP, missing proof and disabled flag, wrong shop and buyer, atomic restock vs stale replay, scrap with reason, no second cash operation, later partial refund still reconciles.');
 }finally{delete process.env[flag];process.env.USD_YK_TEST_SHOP_ID=shop;}
}
