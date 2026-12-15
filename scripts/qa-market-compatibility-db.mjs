import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const backend = path.join(root, 'backend');
const require = createRequire(path.join(backend, 'package.json'));
const { Client } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const base = '1b95ee3';
const planned = ['20261215174000_market_payment_bridge'];
const target = new URL(process.env.USD_MARKET_TEST_DATABASE_URL ?? 'postgresql://invalid/');
assert.equal(target.protocol,'postgresql:');
assert.equal(target.hostname,'127.0.0.1');
assert.equal(target.pathname,'/usd_market_compat_test');
assert.equal(target.port,'54327');
assert.equal(target.search,'');
const schema = 'market_upgrade_' + randomUUID().replaceAll('-','');
const temp = await mkdtemp(path.join(root,'.market-compatibility-'));
const db = new Client({connectionString:target.href});
const options = Object.fromEntries([...Object.entries(process.env)].filter(([k])=>!['DATABASE_URL','USD_VENUE_LAN_MODE'].includes(k)));
const cli = (...args) => execFileSync(path.join(backend,'node_modules','.bin','prisma'),args,{
 cwd:backend, encoding:'utf8', env:{...options,DATABASE_URL:new URL('?schema='+schema,target).href},
});
const diff = (config, schemaFile) => cli('migrate','diff','--config',config,
 '--from-config-datasource','--to-schema',schemaFile).trim();
let old, bridge;
try{
 await db.connect();
 await db.query(`CREATE SCHEMA "${schema}"`);
 await db.query(`SET search_path TO "${schema}"`);
 const areas = ['backend/prisma','backend/prisma7.config.ts',
  'backend/src/market','backend/src/site-settings','backend/src/prisma'];
 const archive = execFileSync('git',['archive',base,...areas],{cwd:root,maxBuffer:40_000_000});
 execFileSync('tar',['-x','-C',temp],{input:archive});
 const oldConfig = path.join(temp,'backend','prisma7.config.ts');
 const newConfig = path.join(backend,'prisma7.config.ts');
 await mkdir(path.join(temp,'backend','src','generated'),{recursive:true});
 // Keep temporary source out of Jest's backend discovery.
 await symlink(path.join(backend,'node_modules'),path.join(temp,'node_modules'),'dir');
 await writeFile(path.join(temp,'package.json'),'{"type":"module"}');
 cli('migrate','deploy','--config',oldConfig);
 const baselineDrift = diff(oldConfig,path.join(temp,'backend','prisma','schema.prisma'));
 cli('generate','--config',oldConfig);
 const importer = async rel => import(pathToFileURL(path.join(temp,'backend','src',rel)).href);
 const { PrismaClient } = await importer('generated/prisma/client.ts');
 const { MarketReservationService } = await importer('market/market-reservation.service.ts');
 old = new PrismaClient({adapter:new PrismaPg({connectionString:target.href,options:`-c search_path=${schema}`},{schema})});
 const legacy = new MarketReservationService(old);
 const sentinel = async () => (await db.query('SELECT migration_name, checksum FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name')).rows;
 const beforeMigrations = await sentinel();
 assert.equal(beforeMigrations.length,107);
 await db.query(`
  INSERT INTO "Participant" (id,"firstName","lastName","updatedAt") VALUES ('sport-sentinel','Fixture','Sport',now());
  INSERT INTO "User" (id,email,"passwordHash","updatedAt") VALUES ('old-buyer','fixture@example.test','not-a-password-hash',now());
  INSERT INTO "MarketWarehouse" (id,name,"isActive","updatedAt") VALUES ('old-warehouse','Fixture warehouse',true,now());
  INSERT INTO "SiteSettings" (id,branding,homepage,stream,"liveResults",navigation,contacts,social,seo,legal,footer,registration,market,"updatedAt")
   VALUES ('default','{}','{}','{}','{}','{"featureControls":{"marketPilot":true}}','{}','{}','{}','{}','{}','{}','{}',now())
   ON CONFLICT (id) DO UPDATE SET navigation='{"featureControls":{"marketPilot":true}}';
  INSERT INTO "MarketOrder" (id,"userId","warehouseId","requestKey",state,currency,"totalMinor","expiresAt")
   VALUES ('old-held','old-buyer','old-warehouse','key-held','HELD','RUB',120000,now()+interval '1 hour'),
    ('old-demo','old-buyer','old-warehouse','key-demo','TEST_PAID','RUB',140000,now()+interval '1 hour');
  INSERT INTO "MarketProduct" (id,title,category,"isActive","updatedAt")
   VALUES ('product','Fixture shirt','MERCH',true,now());
  INSERT INTO "MarketSku" (id,"productId",code,variant,"priceMinor","updatedAt")
   VALUES ('sku','product','SKU-FIXTURE','M',120000,now());
  INSERT INTO "MarketInventory" (id,"skuId","warehouseId","onHand",reserved,"updatedAt")
   VALUES ('inventory','sku','old-warehouse',5,1,now());
  INSERT INTO "MarketOrderLine" (id,"orderId","inventoryId","skuCode",title,variant,"priceMinor",quantity,"subtotalMinor")
   VALUES ('old-line','old-held','inventory','SKU-FIXTURE','Fixture shirt','M',120000,1,120000);
  INSERT INTO "MarketSandboxCheckout" (id,"orderId",method,"warehouseId","locationLabel","goodsMinor","feeMinor","totalMinor",currency,"updatedAt")
   VALUES ('old-checkout','old-demo','PICKUP','old-warehouse','Fixture warehouse',140000,0,140000,'RUB',now());
  INSERT INTO "MarketSandboxPaymentEvent" (id,"checkoutId","requestKey",outcome,"totalMinor",currency)
   VALUES ('sandbox-paid','old-checkout','sandbox-key','APPROVED',140000,'RUB');
 `);
 const actor = {sub:'old-buyer'};
 const view = await legacy.list(actor);
 assert.equal(view.items.length,2);
 assert.equal((await legacy.detail(actor,'old-demo')).testPayment.totalMinor,140000);
 const sports = await old.participant.findUnique({where:{id:'sport-sentinel'},select:{firstName:true,lastName:true}});

 cli('migrate','deploy','--config',newConfig);
 cli('migrate','status','--config',newConfig);
 assert.equal(diff(newConfig,path.join(backend,'prisma','schema.prisma')),baselineDrift,'Phase A changed schema drift');
 const afterMigrations = await sentinel();
 assert.deepEqual(afterMigrations.slice(0,beforeMigrations.length),beforeMigrations);
 assert.deepEqual(afterMigrations.slice(beforeMigrations.length).map(x=>x.migration_name),planned.slice(0,1));
 assert.deepEqual(await legacy.list(actor),view);
 assert.deepEqual(await old.participant.findUnique({where:{id:'sport-sentinel'},select:{firstName:true,lastName:true}}),sports);
 assert.equal((await legacy.cancel(actor,'old-held')).state,'CANCELLED');
 assert.equal((await legacy.detail(actor,'old-demo')).state,'TEST_PAID');
 await legacy.cancel(actor,'old-held');
 const stock = await old.marketInventory.findUnique({where:{id:'inventory'},select:{onHand:true,reserved:true}});
 assert.deepEqual(stock,{onHand:5,reserved:0});
 assert.equal(await old.marketStockMovement.count({where:{orderId:'old-held',kind:'RELEASE'}}),1);

 const { PrismaClient: CompatClient } = await import('../backend/src/generated/prisma/client.ts');
 const { MarketReservationService: CompatReservation } = await import('../backend/src/market/market-reservation.service.ts');
 bridge = new CompatClient({adapter:new PrismaPg({connectionString:target.href,options:`-c search_path=${schema}`},{schema})});
 const compatibilityReader=new CompatReservation(bridge);
 assert.deepEqual(await compatibilityReader.detail(actor,'old-demo'),await legacy.detail(actor,'old-demo'));
 assert.equal(await bridge.marketCommercialPayment.count(),0);
 await db.query(`INSERT INTO "MarketOrder" (id,"userId","warehouseId","requestKey",state,currency,"totalMinor","expiresAt")
 VALUES ('pending-held','old-buyer','old-warehouse','pending-key','HELD','RUB',140000,now()-interval '1 minute');`);
 const attempt = `INSERT INTO "MarketCommercialPayment" (id,"orderId","shopId","providerPaymentId",state,test,method,"warehouseId","locationLabel",
   "goodsMinor","feeMinor","totalMinor",currency,"checkoutExpiresAt","verifiedAt")
 VALUES ($1,$2,'fixture',$3,$4,true,'PICKUP','old-warehouse','Fixture warehouse',140000,0,140000,'RUB',now(),now())`;
 await db.query(attempt,['fixture-pending','pending-held','provider-pending','PENDING']);
 await assert.rejects(db.query(attempt,['duplicate','pending-held','provider-other','OPEN']),{code:'23505'});
 await assert.rejects(db.query(attempt,['duplicate','old-demo','provider-pending','OPEN']),{code:'23505'});
 await assert.rejects(db.query(attempt,['invalid','old-demo','provider-invalid','OTHER']),{code:'23514'});
 const pending=await compatibilityReader.detail(actor,'pending-held');
 assert.equal(pending.payment,'REVIEW_REQUIRED');
 assert.equal(pending.state,'HELD');
 assert.equal((await legacy.detail(actor,'pending-held')).state,'HELD');
 await assert.rejects(compatibilityReader.detail({sub:'unrelated'},'pending-held'),{status:404});
 await compatibilityReader.expireDue();
 await assert.rejects(compatibilityReader.cancel(actor,'pending-held'),/платёж на сверке/);
 assert.equal(await bridge.marketStockMovement.count({where:{orderId:'pending-held'}}),0);
 assert.equal(await bridge.marketCommercialPayment.count(),1);
 assert.deepEqual(await bridge.participant.findUnique({where:{id:'sport-sentinel'},select:{firstName:true,lastName:true}}),sports);
 console.log('Market bridge: 107 unchanged, +1 and unchanged Prisma drift; old reader still reads HELD; bridge freezes pending hold, DB rejects duplicate order/provider reference and unknown state.');

}finally{
 await bridge?.$disconnect();
 await old?.$disconnect();
 await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(()=>{});
 await db.end();
 await rm(temp,{recursive:true,force:true});
}
