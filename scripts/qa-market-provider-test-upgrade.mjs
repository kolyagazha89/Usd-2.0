// Pass only a newly created, empty, local PostgreSQL database of this exact name.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../backend/',import.meta.url)),require=createRequire(path.join(root,'package.json'));
const {Client}=require('pg');
const uri=new URL(process.env.USD_MARKET_PROVIDER_UPGRADE_DB??'postgresql://invalid/');
assert.equal(uri.protocol,'postgresql:');assert.equal(uri.hostname,'127.0.0.1');assert.equal(uri.pathname,'/usd_provider_upgrade');assert.equal(uri.search,'');
const name='20261226001200_market_provider_test_fulfillment',history=path.join(root,'prisma/migrations');
const work=await fs.mkdtemp(path.join(os.tmpdir(),'usd-test-schema-')),dir=path.join(work,'migrations');
const client=new Client({connectionString:uri.href});
await client.connect();
try{
 assert.equal((await client.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'")).rows[0].n,0,'empty, disposable fixture DB only');
 await fs.mkdir(dir);await fs.symlink(path.join(root,'node_modules'),path.join(work,'node_modules'));
 const config=path.join(work,'prisma.config.ts');
 await fs.writeFile(config,"import {defineConfig} from 'prisma/config'; export default defineConfig({schema:"+JSON.stringify(path.join(root,'prisma/schema.prisma'))+
  ",migrations:{path:"+JSON.stringify(dir)+"},datasource:{url:process.env.DATABASE_URL!}});");
 const migrate=()=>{
  const r=spawnSync(path.join(root,'node_modules/.bin/prisma'),['migrate','deploy','--config',config],
   {cwd:work,env:{...process.env,DATABASE_URL:uri.href,PRISMA_HIDE_UPDATE_MESSAGE:'1'},encoding:'utf8',timeout:90000});
  if(r.status!==0)throw Error('Local migration failed: '+(r.stderr??'').slice(-1500));};
 for(const entry of await fs.readdir(history,{withFileTypes:true})){
  if((entry.isDirectory()&&entry.name<name)||entry.name==='migration_lock.toml')
   await fs.cp(path.join(history,entry.name),path.join(dir,entry.name),{recursive:entry.isDirectory()});
 }
 migrate();
 assert.equal((await client.query(`SELECT to_regclass('"MarketProviderTestFulfillment"') AS rel`)).rows[0].rel,null);
 await client.query(`INSERT INTO "User"(id,email,"passwordHash","updatedAt") VALUES ('qa','upgrade@example.test','fixture',now());
  INSERT INTO "MarketWarehouse"(id,name,"updatedAt") VALUES ('qa-wh','Fixture',now());
  INSERT INTO "MarketOrder"(id,"userId","warehouseId","requestKey","totalMinor",currency,"expiresAt",state) VALUES
  ('qa-sim','qa','qa-wh','before-approved',12345,'RUB',now()+interval '10 minutes','TEST_PAID'),
  ('qa-provider','qa','qa-wh','before-provider',12500,'RUB',now()+interval '10 minutes','HELD');
  INSERT INTO "MarketSandboxCheckout"(id,"orderId",method,"warehouseId","locationLabel","goodsMinor","feeMinor","totalMinor",currency,"updatedAt")
  VALUES ('cs','qa-sim','PICKUP','qa-wh','Fixture',12345,0,12345,'RUB',now()), ('cp','qa-provider','PICKUP','qa-wh','Fixture',12500,0,12500,'RUB',now());
  INSERT INTO "MarketSandboxPaymentEvent"(id,"checkoutId","requestKey",outcome,"totalMinor",currency) VALUES ('ev','cs','old-accept','APPROVED',12345,'RUB');
  INSERT INTO "MarketProviderTestAttempt"(id,"orderId","ownerId","requestKey","checkoutId","quoteVersion","shopId",quote,"fiscalPolicy","updatedAt")
  VALUES ('test-attempt','qa-provider','qa','before-attempt','cp',1,'fixture','{}','{}',now());`);
 const priorTables=['MarketOrder','MarketSandboxCheckout','MarketSandboxPaymentEvent','MarketProviderTestAttempt'];
 const state=async()=>Promise.all(priorTables.map(async t=>{
  const result=await client.query(`SELECT to_jsonb(x) AS row FROM "${t}" x ORDER BY x.id`);assert.ok(result.rowCount>0);
  const physical=await client.query('SELECT pg_relation_filenode($1::regclass)::text AS node',['"'+t+'"']);
  return [result.rows,physical.rows[0].node];}));
 const before=await state();
 await fs.cp(path.join(history,name),path.join(dir,name),{recursive:true});migrate();
 assert.deepEqual(await state(),before);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderTestFulfillment"')).rows[0].n,0);
 const pk=await client.query(`SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid='"MarketProviderTestFulfillment"'::regclass
  AND contype='f' AND confdeltype='r' AND confupdtype='r'`);assert.equal(pk.rows[0].n,2);
 migrate();assert.deepEqual(await state(),before); // Normal replay has nothing left to apply.
 // Upgrade an already reconciled physical return without inventing split evidence.
 const split='20261226002000_market_provider_split_evidence';
 for(const entry of await fs.readdir(history,{withFileTypes:true})){
  if(entry.isDirectory()&&entry.name>name&&entry.name<split)
   await fs.cp(path.join(history,entry.name),path.join(dir,entry.name),{recursive:true});
 }
 migrate();
 await client.query(`INSERT INTO "MarketProduct"(id,title,category,"updatedAt") VALUES ('qa-shirt','QA','CLOTHING',now());
  INSERT INTO "MarketSku"(id,"productId",code,variant,"priceMinor","updatedAt") VALUES ('qa-sku','qa-shirt','QA','M',12500,now());
  INSERT INTO "MarketInventory"(id,"skuId","warehouseId","updatedAt") VALUES ('qa-inv','qa-sku','qa-wh',now());
  INSERT INTO "MarketOrderLine"(id,"orderId","inventoryId","skuCode",title,variant,"priceMinor",quantity,"issuedQuantity","subtotalMinor")
   VALUES ('qa-line','qa-provider','qa-inv','QA','QA','M',12500,1,1,12500);
  INSERT INTO "MarketSandboxReturn"(id,"orderId","lineId","requestKey",quantity,"creditMinor",reason,state,"updatedAt","providerIntakeAttemptId")
   VALUES ('qa-return','qa-provider','qa-line','qa-return-key',1,12500,'fixture','QUARANTINED',now(),'test-attempt');
  INSERT INTO "MarketProviderReturnEvidence" ("returnId","shopId","refundId","receiptId","paymentReceiptId","settlementReceiptId","creditMinor",quantity)
   VALUES ('qa-return','fixture','qa-refund','qa-refund-rc','qa-prepay','qa-final',12500,1);`);
 const previousProof=async()=>[(await client.query('SELECT to_jsonb(x) AS row FROM "MarketProviderReturnEvidence" x')).rows,
  (await client.query(`SELECT pg_relation_filenode('"MarketProviderReturnEvidence"'::regclass)::text AS node`)).rows];
 const old=await previousProof();
 await fs.cp(path.join(history,split),path.join(dir,split),{recursive:true});migrate();
 assert.deepEqual(await previousProof(),old);
 assert.deepEqual((await client.query('SELECT kind,"receiptId" FROM "MarketProviderReceiptIdentity" ORDER BY kind')).rows,
  [{kind:'PREPAYMENT',receiptId:'qa-prepay'},{kind:'REFUND',receiptId:'qa-refund-rc'},{kind:'SETTLEMENT',receiptId:'qa-final'}]);
 await assert.rejects(client.query(`SELECT usd_market_claim_receipt('fixture','qa-final','test-attempt','REFUND','alien-refund')`),/already bound/);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderSettlementEvidence"')).rows[0].n,0);
 await assert.rejects(client.query(`UPDATE "MarketProviderReturnEvidence" SET "settlementReceiptId"=NULL WHERE "returnId"='qa-return'`),/immutable/);
 migrate();assert.deepEqual(await previousProof(),old);
 const writer='20261226002100_market_post_issue_test_intent';
 const identities=(await client.query('SELECT to_jsonb(x) AS row FROM "MarketProviderReceiptIdentity" x ORDER BY "receiptId"')).rows;
 await fs.cp(path.join(history,writer),path.join(dir,writer),{recursive:true});migrate();
 assert.deepEqual(await previousProof(),old);
 assert.deepEqual((await client.query('SELECT to_jsonb(x) AS row FROM "MarketProviderReceiptIdentity" x ORDER BY "receiptId"')).rows,identities);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderPostIssueIntent"')).rows[0].n,0);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderPostIssueHint"')).rows[0].n,0);
 migrate();assert.deepEqual(await previousProof(),old);
 // Install a valid earlier settlement intent/hint before adding later claim tables.
 await client.query(`UPDATE "MarketOrder" SET state='TEST_PAID' WHERE id='qa-provider';
  UPDATE "MarketProviderTestAttempt" SET state='SUCCEEDED',"fiscalState"='REGISTERED',"providerId"='qa-payment' WHERE id='test-attempt';
  INSERT INTO "MarketStockMovement"(id,"inventoryId","orderId",kind,reason,"operationKey","onHandDelta","reservedDelta","onHandAfter","reservedAfter")
   VALUES('qa-issued','qa-inv','qa-provider','ISSUE','fixture','00000000-0000-0000-0000-000000000001',-1,-1,0,0);
  INSERT INTO "MarketProviderPostIssueIntent"(id,"attemptId",kind,"actorId","operationKey","shopId","paymentId","prepaymentReceiptId",quote,"totalMinor")
   VALUES('old-intent','test-attempt','SETTLEMENT','qa','00000000-0000-0000-0000-000000000001','fixture','qa-payment','qa-prepay','{}',12500);
  INSERT INTO "MarketProviderPostIssueHint"("intentId","providerId") VALUES('old-intent','qa-final');`);
 const retained=async()=>Promise.all(['MarketProviderPostIssueIntent','MarketProviderPostIssueHint'].map(async t=>[(await client.query(`SELECT to_jsonb(x) AS row FROM "${t}" x`)).rows,
  (await client.query('SELECT pg_relation_filenode($1::regclass)::text AS node',['"'+t+'"'])).rows]));
 const priorWriter=await retained(),additional='20261226002200_market_additional_partial_refund_intent';
 await fs.cp(path.join(history,additional),path.join(dir,additional),{recursive:true});migrate();
 assert.deepEqual(await retained(),priorWriter);assert.deepEqual(await previousProof(),old);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderAdditionalRefundIntent"')).rows[0].n,0);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderAdditionalRefundHint"')).rows[0].n,0);
 migrate();assert.deepEqual(await retained(),priorWriter);
 const splitWriter='20261226002300_market_split_settlement_intent';
 await fs.cp(path.join(history,splitWriter),path.join(dir,splitWriter),{recursive:true});migrate();
 assert.deepEqual(await retained(),priorWriter);assert.deepEqual(await previousProof(),old);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderSplitSettlementIntent"')).rows[0].n,0);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderSplitSettlementHint"')).rows[0].n,0);
 migrate();assert.deepEqual(await retained(),priorWriter);
 // A pre-upgrade split hint has not yet been registered/certified. Preserve it as ownership only.
 await client.query(`INSERT INTO "MarketOrder"(id,"userId","warehouseId","requestKey","totalMinor",currency,"expiresAt",state) VALUES ('qa-scope-order','qa','qa-wh','scope-order',37500,'RUB',now()+interval '10 minutes','TEST_PAID');
  INSERT INTO "MarketSandboxCheckout"(id,"orderId",method,"warehouseId","locationLabel","goodsMinor","feeMinor","totalMinor",currency,"updatedAt") VALUES ('scope-cp','qa-scope-order','PICKUP','qa-wh','Fixture',37500,0,37500,'RUB',now());
  INSERT INTO "MarketProviderTestAttempt"(id,"orderId","ownerId","requestKey","checkoutId","quoteVersion","shopId",quote,"fiscalPolicy",state,"fiscalState","providerId","updatedAt") VALUES ('scope-attempt','qa-scope-order','qa','scope-attempt','scope-cp',1,'fixture','{}','{}','SUCCEEDED','REGISTERED','scope-payment',now());
  INSERT INTO "MarketOrderLine"(id,"orderId","inventoryId","skuCode",title,variant,"priceMinor",quantity,"issuedQuantity","subtotalMinor") VALUES('scope-line','qa-scope-order','qa-inv','QA','QA','M',12500,3,3,37500);
  INSERT INTO "MarketStockMovement"(id,"inventoryId","orderId",kind,reason,"operationKey","onHandDelta","reservedDelta","onHandAfter","reservedAfter") VALUES
   ('scope-move-1','qa-inv','qa-scope-order','ISSUE','fixture','00000000-0000-0000-0000-000000000011',-1,-1,2,2),('scope-move-2','qa-inv','qa-scope-order','ISSUE','fixture','00000000-0000-0000-0000-000000000012',-2,-2,0,0);
  INSERT INTO "MarketProviderSplitSettlementIntent"(id,"attemptId","operationKey","actorId","shopId","paymentId","prepaymentReceiptId",quote,"scopeDigest","totalMinor") VALUES ('scope-intent','scope-attempt','00000000-0000-0000-0000-000000000011','qa','fixture','scope-payment','scope-prepay','{}',repeat('a',64),12500);
  INSERT INTO "MarketProviderSplitSettlementHint"("intentId","providerId") VALUES('scope-intent','scope-hint');`);
 const scopeGuard='20261226002400_market_global_receipt_scope_interlock';
 await fs.cp(path.join(history,scopeGuard),path.join(dir,scopeGuard),{recursive:true});migrate();
 assert.deepEqual(await retained(),priorWriter);assert.deepEqual(await previousProof(),old);
 assert.deepEqual((await client.query('SELECT to_jsonb(x) AS row FROM "MarketProviderReceiptIdentity" x ORDER BY "receiptId"')).rows,identities);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderReceiptScopeClaim"')).rows[0].n,identities.length+1);
 assert.deepEqual((await client.query(`SELECT "attemptId",kind,"operationKey" FROM "MarketProviderReceiptScopeClaim" WHERE "receiptId"='scope-hint'`)).rows,[{attemptId:'scope-attempt',kind:'SETTLEMENT',operationKey:'00000000-0000-0000-0000-000000000011'}]);
 assert.equal((await client.query(`SELECT count(*)::int AS n FROM "MarketProviderReceiptIdentity" WHERE "receiptId"='scope-hint'`)).rows[0].n,0);
 assert.equal((await client.query(`SELECT "operationKey" FROM "MarketProviderReceiptScopeClaim" WHERE "receiptId"='qa-final'`)).rows[0].operationKey,'00000000-0000-0000-0000-000000000001');
 await assert.rejects(client.query(`SELECT usd_market_reserve_receipt_scope('fixture','qa-final','test-attempt','PREPAYMENT')`),e=>e.code==='23505');
 migrate();assert.deepEqual(await retained(),priorWriter);
 const retainedSplit=async()=>Promise.all(['MarketProviderSplitSettlementIntent','MarketProviderSplitSettlementHint','MarketProviderReceiptScopeClaim'].map(async t=>[(await client.query(`SELECT to_jsonb(x) AS row FROM "${t}" x ORDER BY to_jsonb(x)::text`)).rows,
  (await client.query('SELECT pg_relation_filenode($1::regclass)::text AS node',['"'+t+'"'])).rows]));
 const priorSplit=await retainedSplit(),splitRefund='20261226002500_market_split_refund_intent';
 await fs.cp(path.join(history,splitRefund),path.join(dir,splitRefund),{recursive:true});migrate();
 assert.deepEqual(await retainedSplit(),priorSplit);assert.deepEqual(await retained(),priorWriter);assert.deepEqual(await previousProof(),old);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderSplitRefundIntent"')).rows[0].n,0);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderSplitRefundHint"')).rows[0].n,0);
 migrate();assert.deepEqual(await retainedSplit(),priorSplit);
 console.log('PASS PG18 split refund upgrade: populated prior split intent/hint/receipt reservations unchanged, including filenodes; empty new tables and replay clean.');
 console.log('PASS PG18 shared receipt reservation upgrade: prior registered identities and old immutable journal unchanged; additive ownership backfill, conflict and replay verified.');
 console.log('PASS PG18 split settlement upgrade: populated old intent/hint retained; additive tables empty and replay clean.');
 console.log('PASS PG18 additional refund upgrade: populated immutable prior intent/hint and filenodes unchanged; additive empty new tables, replay clean.');
 console.log('PASS PG18 intent upgrade: preexisting receipt ownership and immutable return proof untouched; empty intent and hint tables; clean replay.');
 const disposition='20261226002600_market_return_disposition';
 const physical=async()=>[(await client.query('SELECT to_jsonb(r) AS row FROM "MarketSandboxReturn" r ORDER BY id')).rows,
  (await client.query(`SELECT pg_relation_filenode('"MarketSandboxReturn"'::regclass)::text AS node`)).rows];
 const beforeDisposition=await physical();
 await fs.cp(path.join(history,disposition),path.join(dir,disposition),{recursive:true});migrate();
 assert.deepEqual(await physical(),beforeDisposition);assert.deepEqual(await previousProof(),old);
 await assert.rejects(client.query(`UPDATE "MarketSandboxReturn" SET state='TEST_REFUNDED',disposition='RESTOCK',revision=revision+1,"resolvedAt"=now() WHERE id='qa-return'`),e=>e.code==='23514');
 assert.deepEqual(await physical(),beforeDisposition);
 migrate();assert.deepEqual(await previousProof(),old);assert.deepEqual(await physical(),beforeDisposition);
 console.log('PASS PG18 disposition migration: preexisting quarantine row, immutable finance evidence and table filenodes unchanged; no invented receipt or stock movement; replay clean.');
 console.log('PASS PG18 upgrade: preexisting return and settlement receipt untouched, no table rewrite or synthetic links, immutable guard preserved, migration replay clean.');
 // The new handover ledger must not adopt a preexisting carrier/waybill as a physical handover.
 await client.query(`INSERT INTO "MarketAcceptedDeliveryQuote" ("quoteId","checkoutId","checkoutVersion","orderId",carrier,environment,binding,currency,"goodsMinor","feeMinor","totalMinor","minWorkingDays","maxWorkingDays","obtainedAt","expiresAt")
  VALUES ('qa-carrier-quote','cp',1,'qa-provider','CDEK','sandbox','{}','RUB',12500,0,12500,1,2,now(),now()+interval '1 minute');
  INSERT INTO "MarketCdekSandboxShipment"(id,"orderId","acceptedQuoteId","paymentAttemptId","sellerReference","requestedBy","requestBody",state,"providerId","trackingNumber","carrierState","carrierStatus","observedAt","updatedAt")
  VALUES('qa-existing-carrier','qa-provider','qa-carrier-quote','test-attempt','USDT-existing','qa','{}','TRACKING','00000000-0000-0000-0000-000000000033','87654321','REGISTERED','CREATED',now(),now());
  INSERT INTO "MarketCdekSandboxAction"("shipmentId",kind,"actorId",state,"documentId") VALUES('qa-existing-carrier','WAYBILL','qa','ACCEPTED','00000000-0000-0000-0000-000000000034');`);
 const earlierOutbound=async()=>Promise.all(['MarketOrder','MarketOrderLine','MarketInventory','MarketStockMovement','MarketCdekSandboxShipment','MarketCdekSandboxAction'].map(async t=>[
  (await client.query(`SELECT to_jsonb(x) AS row FROM "${t}" x ORDER BY to_jsonb(x)::text`)).rows,
  (await client.query('SELECT pg_relation_filenode($1::regclass)::text AS node',['"'+t+'"'])).rows]));
 const oldOutbound=await earlierOutbound(),handover='20261226002700_market_cdek_test_handover';
 await fs.cp(path.join(history,handover),path.join(dir,handover),{recursive:true});migrate();
 assert.deepEqual(await earlierOutbound(),oldOutbound);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketCdekSandboxHandover"')).rows[0].n,0);
 await assert.rejects(client.query(`INSERT INTO "MarketCdekSandboxHandover"("shipmentId","documentId","requestKey","actorId",version,"providerId","trackingNumber","observedAt","documentSha256")
  VALUES('qa-existing-carrier','00000000-0000-0000-0000-000000000034','00000000-0000-0000-0000-000000000035','qa',1,'00000000-0000-0000-0000-000000000033','87654321',now(),repeat('0',64))`),/unbound CDEK handover/);
 migrate();assert.deepEqual(await earlierOutbound(),oldOutbound);
 console.log('PASS PG18 handover upgrade: existing order, inventory, movement, carrier and bound document unchanged (rows and filenodes); empty handover ledger, no fabricated dispatch; clean replay.');
 console.log('PASS PG18 incremental Prisma deploy: populated legacy order/checkout/payment/attempt rows and four table filenodes unchanged; empty link, two RESTRICT FKs, unchanged migration replay.');
}finally{
 await client.end();
 await fs.rm(work,{recursive:true,force:true}); // Only our freshly allocated temporary migration directory, never the DB.
}
