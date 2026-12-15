import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const root = fileURLToPath(new URL('../', import.meta.url));
const backend = path.join(root, 'backend');
const require = createRequire(path.join(backend, 'package.json'));
const { Client } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const base = 'cf1dc5d38a84564eaee4d8ec882cb214daaf30ef';
const planned = [
 '20261215054000_market_commercial_payment_attempts',
 '20261215063500_market_fiscal_registration',
 '20261215070500_market_fiscal_outbox',
 '20261215083500_market_delivery_preview',
];
const target = new URL(process.env.USD_MARKET_TEST_DATABASE_URL ?? 'postgresql://invalid/');
assert.equal(target.protocol,'postgresql:');
assert.equal(target.hostname,'127.0.0.1');
assert.equal(target.pathname,'/usd_market_test');
assert.equal(target.search,'');
const schema = 'market_upgrade_' + randomUUID().replaceAll('-','');
const temp = await mkdtemp(path.join(backend,'.market-upgrade-'));
const db = new Client({connectionString:target.href});
const options = Object.fromEntries([...Object.entries(process.env)].filter(([k])=>!['DATABASE_URL','USD_VENUE_LAN_MODE'].includes(k)));
const cli = (...args) => execFileSync(path.join(backend,'node_modules','.bin','prisma'),args,{
 cwd:backend, encoding:'utf8', env:{...options,DATABASE_URL:new URL('?schema='+schema,target).href},
});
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
 // Dynamic imports from this temp checkout resolve dependencies via backend/node_modules.
 await writeFile(path.join(temp,'package.json'),'{"type":"module"}');
 cli('migrate','deploy','--config',oldConfig);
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
 const afterMigrations = await sentinel();
 assert.deepEqual(afterMigrations.slice(0,beforeMigrations.length),beforeMigrations);
 assert.deepEqual(afterMigrations.slice(beforeMigrations.length).map(x=>x.migration_name),planned);
 assert.deepEqual(await legacy.list(actor),view);
 assert.deepEqual(await old.participant.findUnique({where:{id:'sport-sentinel'},select:{firstName:true,lastName:true}}),sports);
 assert.equal((await legacy.cancel(actor,'old-held')).state,'CANCELLED');
 assert.equal((await legacy.detail(actor,'old-demo')).state,'TEST_PAID');
 await legacy.cancel(actor,'old-held');
 const stock = await old.marketInventory.findUnique({where:{id:'inventory'},select:{onHand:true,reserved:true}});
 assert.deepEqual(stock,{onHand:5,reserved:0});
 assert.equal(await old.marketStockMovement.count({where:{orderId:'old-held',kind:'RELEASE'}}),1);

 // A compatibility guarantee for additive DDL is NOT a guarantee after new enum values are written.
 await db.query(`INSERT INTO "MarketOrder" (id,"userId","warehouseId","requestKey",state,currency,"totalMinor","expiresAt")
   VALUES ('new-paid','old-buyer','old-warehouse','new-key','PAID','RUB',140000,now()+interval '1 hour')`);
 await assert.rejects(legacy.detail(actor,'new-paid'),/Value 'PAID' not found in enum|PAID.*MarketOrderState/i);
 await assert.rejects(legacy.list(actor),/Value 'PAID' not found in enum|PAID.*MarketOrderState/i);
 console.log('Market upgrade: exact 107 baseline + 4 candidate migrations, preserves legacy checksums, old Market read/cancel and sport read pass before new PAID rows; old Market list/detail rejects new PAID rows.');

 // Prototype the smallest compatible legacy reader. Copy the exact old code;
 // only append the enum label in a separate generated client. This is not a
 // release image, and its API process must not accept normal writes in rollback.
 const bridgeRoot=path.join(temp,'bridge','backend');
 await mkdir(bridgeRoot,{recursive:true});
 execFileSync('tar',['-x','-C',path.dirname(bridgeRoot)],{input:archive});
 const bridgePrisma=path.join(bridgeRoot,'prisma','schema.prisma');
 const exactSchema=await readFile(bridgePrisma,'utf8');
 const oldOrder=/enum MarketOrderState \{[^}]+\}/;
 assert.match(exactSchema,oldOrder);
 assert.doesNotMatch(exactSchema.match(oldOrder)[0],/\bPAID\b/);
 const newEnum=exactSchema.match(oldOrder)[0].replace('}', '  PAID\n}');
 await writeFile(bridgePrisma,exactSchema.replace(oldOrder,()=>newEnum));
 cli('generate','--config',path.join(bridgeRoot,'prisma7.config.ts'));
 const bridgeImport=rel=>import(pathToFileURL(path.join(bridgeRoot,'src',rel)).href);
 const { PrismaClient: BridgeClient }=await bridgeImport('generated/prisma/client.ts');
 const { MarketReservationService: BridgeReservation }=await bridgeImport('market/market-reservation.service.ts');
 bridge=new BridgeClient({adapter:new PrismaPg({connectionString:target.href,
   options:`-c search_path=${schema} -c default_transaction_read_only=on`},{schema})});
 const compatibilityReader=new BridgeReservation(bridge);
 const paid=await compatibilityReader.detail(actor,'new-paid');
 assert.equal(paid.state,'PAID');
 assert.equal(paid.testPayment,null);
 assert.notEqual(paid.payment,'SIMULATED');
 assert.equal((await compatibilityReader.list(actor)).items.length,3);
 assert.deepEqual(await compatibilityReader.detail(actor,'old-demo'),await legacy.detail(actor,'old-demo'));
 await assert.rejects(compatibilityReader.detail({sub:'unrelated'},'new-paid'),{status:404});
 await assert.rejects(bridge.marketOrder.update({where:{id:'new-paid'},data:{state:'CANCELLED'}}),/read.only/i);
 assert.equal((await compatibilityReader.detail(actor,'new-paid')).state,'PAID');
 console.log('Compatibility prototype: legacy reservation reads both PAID and TEST_PAID, other users remain excluded, standalone connection cannot write.');
}finally{
 await bridge?.$disconnect();
 await old?.$disconnect();
 await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(()=>{});
 await db.end();
 await rm(temp,{recursive:true,force:true});
}
