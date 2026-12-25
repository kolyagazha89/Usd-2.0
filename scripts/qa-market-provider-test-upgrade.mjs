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
const name='20261224010000_market_provider_test_fulfillment',history=path.join(root,'prisma/migrations');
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
 const split='20261225140000_market_provider_split_evidence';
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
 const writer='20261225153000_market_post_issue_test_intent';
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
 const priorWriter=await retained(),additional='20261225160000_market_additional_partial_refund_intent';
 await fs.cp(path.join(history,additional),path.join(dir,additional),{recursive:true});migrate();
 assert.deepEqual(await retained(),priorWriter);assert.deepEqual(await previousProof(),old);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderAdditionalRefundIntent"')).rows[0].n,0);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM "MarketProviderAdditionalRefundHint"')).rows[0].n,0);
 migrate();assert.deepEqual(await retained(),priorWriter);
 console.log('PASS PG18 additional refund upgrade: populated immutable prior intent/hint and filenodes unchanged; additive empty new tables, replay clean.');
 console.log('PASS PG18 intent upgrade: preexisting receipt ownership and immutable return proof untouched; empty intent and hint tables; clean replay.');
 const disposition='20261225180000_market_return_disposition';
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
 console.log('PASS PG18 incremental Prisma deploy: populated legacy order/checkout/payment/attempt rows and four table filenodes unchanged; empty link, two RESTRICT FKs, unchanged migration replay.');
}finally{
 await client.end();
 await fs.rm(work,{recursive:true,force:true}); // Only our freshly allocated temporary migration directory, never the DB.
}
