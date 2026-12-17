import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MarketReservationService} from '../backend/src/market/market-reservation.service.ts';

const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {Client}=require('pg');
const {PrismaPg}=require('@prisma/adapter-pg');
const url=new URL(process.env.USD_MARKET_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');
assert.equal(url.hostname,'127.0.0.1');
assert.equal(url.port,'54418');
assert.equal(url.pathname,'/usd_market_receiving_test');
assert.equal(url.search,'');
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href,application_name:'market-reserve-receiving'})});
const observer=new Client({connectionString:url.href});
const canceller=new Client({connectionString:url.href});
const actor={sub:'buyer-pickup-test',role:'PARTICIPANT'};
const orderKey=randomUUID(),secondKey=randomUUID();
const input={warehouseId:'warehouse-pickup-test',requestKey:orderKey,quotedTotalMinor:150000,items:[{skuId:'sku-pickup-test',quantity:1}],
 receivingMethod:'EVENT',receivingStageId:'stage-pickup-test'};
Object.assign(process.env,{USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true'});
const service=new MarketReservationService(db);
await observer.connect();
await canceller.connect();
try{
 const before=await observer.query('SELECT count(*)::int AS n FROM "MarketOrder"');
 assert.equal(before.rows[0].n,0,'only use a fresh disposable fixture database');
 await observer.query(`
  INSERT INTO "Season" (id,name,year,"updatedAt") VALUES ('season-pickup-test','Fixture Season',2094,now());
  INSERT INTO "Stage" (id,"seasonId","stageNumber",name,date,status,"updatedAt") VALUES ('stage-pickup-test','season-pickup-test',1,'Fixture Final',now(),'PUBLISHED',now());
  INSERT INTO "User" (id,email,"passwordHash","updatedAt") VALUES ('buyer-pickup-test','market-pickup@example.test','fixture-not-a-password',now());
  INSERT INTO "MarketWarehouse" (id,name,"isActive","updatedAt") VALUES ('warehouse-pickup-test','Fixture location',true,now());
  INSERT INTO "MarketProduct" (id,title,category,"isActive","updatedAt") VALUES ('product-pickup-test','Fixture shirt','CLOTHING',true,now());
  INSERT INTO "MarketSku" (id,"productId",code,variant,"priceMinor","updatedAt") VALUES ('sku-pickup-test','product-pickup-test','SKU-PICKUP-QA','M',150000,now());
  INSERT INTO "MarketInventory" (id,"skuId","warehouseId","onHand",reserved,"updatedAt") VALUES ('inventory-pickup-test','sku-pickup-test','warehouse-pickup-test',2,0,now());
  INSERT INTO "SiteSettings" (id,branding,homepage,stream,"liveResults",navigation,contacts,social,seo,legal,footer,registration,market,"updatedAt")
   VALUES ('default','{}','{}','{}','{}','{"featureControls":{"marketPilot":true}}','{}','{}','{}','{}','{}','{}','{"eventPickup":{"stageId":"stage-pickup-test","warehouseId":"warehouse-pickup-test"}}',now())
  ON CONFLICT (id) DO UPDATE SET navigation=EXCLUDED.navigation,market=EXCLUDED.market;
 `);
 // A stage configured in the admin UI alone cannot be issued at the test desk.
 for(const deskStage of [undefined,'another-stage']){
  if(deskStage)process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID=deskStage;
  else delete process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID;
  assert.deepEqual((await service.receivingOptions('sku-pickup-test:1')).options.map(row=>row.method),['PICKUP','COURIER']);
  await assert.rejects(service.reserve(actor,input),error=>error.getResponse?.().code==='MARKET_RECEIVING_UNAVAILABLE');
  assert.equal(await db.marketOrder.count(),0);assert.equal(await db.marketStockMovement.count(),0);
  assert.equal((await db.marketInventory.findUniqueOrThrow({where:{id:'inventory-pickup-test'}})).reserved,0);
 }
 process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID=input.receivingStageId;
 await canceller.query('BEGIN');
 await canceller.query(`UPDATE "Stage" SET status='CANCELLED' WHERE id='stage-pickup-test'`);
 const pending=service.reserve(actor,input).then(value=>({value}),error=>({error}));
 let waited=false;
 for(let i=0;i<80;i++){
  const w=await observer.query("SELECT 1 FROM pg_stat_activity WHERE application_name='market-reserve-receiving' AND wait_event_type='Lock' AND query LIKE '%FOR SHARE%'");
  if(w.rowCount){waited=true;break;}
  await delay(50);
 }
 await canceller.query('COMMIT');
 assert.ok(waited,'reservation must wait on the concurrent cancellation');
 const rejected=await pending;
 assert.equal(rejected.error?.getResponse?.().code,'MARKET_RECEIVING_UNAVAILABLE');
 assert.equal(await db.marketOrder.count(),0);
 assert.equal(await db.marketStockMovement.count(),0);
 assert.equal((await db.marketInventory.findUniqueOrThrow({where:{id:'inventory-pickup-test'}})).reserved,0);
 await db.stage.update({where:{id:'stage-pickup-test'},data:{status:'PUBLISHED'}});
 const reserved=await service.reserve(actor,{...input,requestKey:secondKey});
 assert.equal(reserved.receivingMethod,'EVENT');
 assert.equal(reserved.receivingStageId,input.receivingStageId);
 await db.stage.update({where:{id:'stage-pickup-test'},data:{status:'CANCELLED',name:'Renamed final'}});
 const replay=await service.reserve(actor,{...input,requestKey:secondKey});
 assert.equal(replay.id,reserved.id);
 // This assertion isolates selection from host clock skew: the test order is eligible by the DB clock.

 let options=(await service.receivingOptions('sku-pickup-test:1')).options;
 assert.deepEqual(options.map(row=>row.method),['PICKUP','COURIER']);
 assert.deepEqual(await service.receivingOptions('sku-pickup-test:2'),{options:[]});
 await db.stage.update({where:{id:input.receivingStageId},data:{status:'PUBLISHED'}});
 options=(await service.receivingOptions('sku-pickup-test:1')).options;
 assert.deepEqual(options.map(row=>row.method),['PICKUP','COURIER','EVENT']);
 await canceller.query('BEGIN');
 await canceller.query(`UPDATE "MarketWarehouse" SET "isActive"=false WHERE id='warehouse-pickup-test'`);
 const pendingWarehouse=service.reserve(actor,{...input,requestKey:randomUUID()}).then(value=>({value}),error=>({error}));
 let waitedWarehouse=false;
 for(let i=0;i<80;i++){
  const w=await observer.query("SELECT 1 FROM pg_stat_activity WHERE application_name='market-reserve-receiving' AND wait_event_type='Lock' AND query LIKE '%MarketWarehouse%FOR SHARE%'");
  if(w.rowCount){waitedWarehouse=true;break;}
  await delay(50);
 }
 await canceller.query('COMMIT');
 assert.ok(waitedWarehouse,'reservation must wait on the concurrent warehouse deactivation');
 assert.equal((await pendingWarehouse).error?.getResponse?.().code,'MARKET_RECEIVING_UNAVAILABLE');
 assert.deepEqual(await service.receivingOptions('sku-pickup-test:1'),{options:[]});
 assert.equal(await db.marketOrder.count(),1);
 assert.equal(await db.marketStockMovement.count(),1);
 assert.equal((await db.marketInventory.findUniqueOrThrow({where:{id:'inventory-pickup-test'}})).reserved,1);
 // Pre-upgrade writers omitted these columns. A previous-version writer
 // and reader must still work with the additive schema (no reverse DDL).
 await observer.query(`INSERT INTO "MarketOrder"
  (id,"userId","warehouseId","requestKey",state,currency,"totalMinor","expiresAt")
  VALUES ('legacy-pickup-test','buyer-pickup-test','warehouse-pickup-test',$1,'HELD','RUB',150000,now())`,[randomUUID()]);
 assert.equal((await service.detail(actor,'legacy-pickup-test')).receivingMethod,null);
 assert.equal((await observer.query(`SELECT state,"totalMinor" FROM "MarketOrder" WHERE id=$1`,[reserved.id])).rows[0].totalMinor,150000);
 // The deploy gate permits scalar additions, not an ALTER CHECK on an
 // existing table. Direct malformed SQL is therefore possible, but the
 // supported writer rejects it and the receipt fails closed if encountered.
 await assert.rejects(service.reserve(actor,{...input,requestKey:randomUUID(),receivingMethod:'UNKNOWN'}),
  error=>error.getStatus?.()===400);
 await assert.rejects(service.reserve(actor,{...input,requestKey:randomUUID(),receivingMethod:'PICKUP'}),
  error=>error.getStatus?.()===400);
 await observer.query(`UPDATE "MarketOrder" SET "receivingMethod"='EVENT' WHERE id='legacy-pickup-test'`);
 const malformed=await service.detail(actor,'legacy-pickup-test');
 assert.equal(malformed.receivingNeedsReview,true);
 assert.equal(malformed.receivingMethod,null);assert.equal(malformed.receivingStageId,null);
 assert.equal(await db.marketOrder.count(),2);
 assert.equal(await db.marketStockMovement.count(),1);
 console.log('PostgreSQL: concurrent stage cancellation and warehouse deactivation serialized; no extra reservation or ledger movement; saved receiving, idempotent replay, stock-aware eligible alternatives; legacy reader/writer, malformed writes and fail-closed reads verified.');
} finally {
 await canceller.end();
 await observer.end();
 await db.$disconnect();
}
