// A disposable loopback PostgreSQL database only. No live market or provider requests.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MarketCountService} from '../backend/src/market/market-count.service.ts';
import {MarketStockAdminController} from '../backend/src/market/market-stock-admin.controller.ts';
import {MarketController} from '../backend/src/market/market.controller.ts';
const url=new URL(process.env.USD_MARKET_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.hostname,'127.0.0.1');assert.equal(url.protocol,'postgresql:');assert.ok(['5432','54961'].includes(url.port));assert.equal(url.pathname,'/usd_market_count_search_test');assert.equal(url.search,'');
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const service=new MarketCountService(db),stock=new MarketStockAdminController(null,service),sandbox=new MarketController(...Array(9).fill(null),service);
const admin={sub:'admin-fixture',role:'ADMIN'},req={user:admin};
const status=n=>e=>e.getStatus?.()===n;
Object.assign(process.env,{USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_PILOT_ENABLED:'false',USD_VENUE_LAN_MODE:'false',USD_SYNTHETIC_CANDIDATE:'false',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'false',USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED:'false',USD_MARKET_SYNTHETIC_OFFLINE_ENABLED:'false',USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED:'false'});
try{
 assert.equal(await db.marketSku.count(),0,'disposable database must be empty');
 await db.user.createMany({data:[{id:admin.sub,role:'ADMIN',email:'qa@example.invalid',passwordHash:'never-used',isActive:true},{id:'disabled-admin',role:'ADMIN',email:'disabled@example.invalid',passwordHash:'never-used',isActive:false}]});
 const location=async(name,isActive=true)=>db.marketWarehouse.create({data:{name,isActive}});
 const a=await location('Склад A'),b=await location('Склад B'),disabled=await location('Склад закрыт',false);
 const product=await db.marketProduct.create({data:{title:'Обычная футболка',category:'CLOTHING',isActive:true}});
 const hidden=await db.marketProduct.create({data:{title:'Архивная толстовка',category:'CLOTHING',isActive:false}});
 const createSku=async(code,productId=product.id,isActive=true,variant='Старый размер M')=>db.marketSku.create({data:{code,productId,isActive,variant,priceMinor:90000}});
 for(let i=0;i<32;i++){
  const sku=await createSku('BASE-'+String(i).padStart(2,'0'));
  await db.marketInventory.create({data:{skuId:sku.id,warehouseId:a.id,onHand:2}});
 }
 const inactive=await createSku('ZZZ-ARCHIVE',hidden.id,false),zero=await createSku('ZZZ-ARCHIVE-ZERO',hidden.id,true),elsewhere=await createSku('ZZZ-ARCHIVE-B',hidden.id,false),unstocked=await createSku('ZZZ-ARCHIVE-NOSTOCK',hidden.id,false),closed=await createSku('ZZZ-ARCHIVE-CLOSED',hidden.id,false),literal=await createSku('LITERAL',hidden.id,false,'Размер _%'),other=await createSku('ZZZ-ARCHIVE-EXTRA',hidden.id,false);
 await db.marketInventory.createMany({data:[{skuId:inactive.id,warehouseId:a.id,onHand:5,reserved:1},{skuId:zero.id,warehouseId:a.id,onHand:0},{skuId:elsewhere.id,warehouseId:b.id,onHand:7},{skuId:closed.id,warehouseId:disabled.id,onHand:4},{skuId:literal.id,warehouseId:a.id,onHand:1},{skuId:other.id,warehouseId:a.id,onHand:2}]});
 const before=await db.marketInventory.count();
 const first=await stock.countSkus(req,a.id,'');assert.equal(first.items.length,30);assert.ok(!first.items.some(row=>row.id===inactive.id));
 const matches=await stock.countSkus(req,a.id,'Архивная');
 assert.ok(matches.items.some(row=>row.id===inactive.id&&row.isActive===false));assert.ok(matches.items.some(row=>row.id===zero.id&&row.isActive===false));
 for(const row of [elsewhere,unstocked,closed])assert.ok(!matches.items.some(x=>x.id===row.id));
 assert.deepEqual((await stock.countSkus(req,b.id,'Архивная')).items.map(x=>x.id),[elsewhere.id]);
 assert.equal((await stock.countSkus(req,a.id,'zzz-archive')).items[0].id,inactive.id,'exact article must rank first among partial matches');
 assert.deepEqual((await stock.countSkus(req,a.id,'_%')).items.map(x=>x.id),[literal.id],'literal LIKE characters');
 assert.deepEqual((await stock.countSkus(req,a.id,'Не существует')).items,[]);
 assert.equal(await db.marketInventory.count(),before);assert.equal(await db.marketInventoryCount.count(),0);
 const {stock:sheet}=await stock.countSheet(req,a.id,inactive.id);
 const counted=await stock.recordCount(req,{inventoryId:sheet.id,version:sheet.version,expectedOnHand:5,expectedReserved:1,countedOnHand:4,reason:'Пересчёт архивной позиции',requestKey:randomUUID()});
 assert.equal(counted.countedOnHand,4);assert.equal((await stock.countSheet(req,a.id,inactive.id)).stock.reserved,1);
 await assert.rejects(stock.countSkus({user:{sub:'untrusted',role:'PARTICIPANT'}},a.id,''),status(403));
 await assert.rejects(stock.countSkus({user:{sub:'disabled-admin',role:'ADMIN'}},a.id,''),status(403));
 await assert.rejects(stock.countSkus(req,disabled.id,''),status(404));await assert.rejects(stock.countSkus(req,'missing',''),status(404));
 await assert.rejects(stock.countSkus(req,a.id,'x'.repeat(101)),status(400));await assert.rejects(stock.countSkus(req,a.id,['a','b']),status(400));
 await assert.rejects(sandbox.countSkus(req,a.id,''),status(404));
 process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED='false';process.env.USD_MARKET_PILOT_ENABLED='true';process.env.USD_SYNTHETIC_CANDIDATE='true';process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='true';
 assert.deepEqual((await sandbox.countSkus(req,a.id,'Архивная')).items,matches.items);
 await assert.rejects(stock.countSkus(req,a.id,''),status(404));
 process.env.USD_VENUE_LAN_MODE='true';await assert.rejects(sandbox.countSkus(req,a.id,''),status(404));
 console.log('PASS PostgreSQL: warehouse-scoped bounded count search, inactive and zero balances, exact rank and literal LIKE, denied roles/modes/inactive warehouse, one archived SKU count, no read mutations.');
}finally{await db.$disconnect();}
