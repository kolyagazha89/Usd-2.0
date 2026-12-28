/** Explicitly isolated migration upgrade proof. Run once before 030000 (seed), then after 030000 (compare). */
import assert from 'node:assert/strict';
import {writeFile,readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');
const url=new URL(process.env.USD_MARKET_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');assert.equal(url.hostname,'127.0.0.1');assert.ok(['55269','5432'].includes(url.port));
assert.equal(url.pathname,'/usd_market_marking_upgrade_test');assert.equal(url.search,'');
const mode=process.argv[2],snapshotFile=process.env.USD_MARKET_UPGRADE_SNAPSHOT;
assert.ok(['seed','compare'].includes(mode));assert.ok(snapshotFile);
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
async function snapshot(tables){
 const names=await db.$queryRaw`SELECT tablename AS name,pg_relation_filenode(('public.'||quote_ident(tablename))::regclass)::text AS filenode FROM pg_tables
  WHERE schemaname='public' AND tablename<>'_prisma_migrations' ORDER BY tablename`;
 const list=tables?names.filter(row=>tables.includes(row.name)):names;
 const output=[];
 for(const row of list){const name='"'+row.name.replaceAll('"','""')+'"';
  const [values]=await db.$queryRawUnsafe(`SELECT count(*)::text AS count,md5(COALESCE(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) AS digest FROM ${name} t`);
  output.push({...row,...values});
 }
 return output;
}
try{
 if(mode==='seed'){
  assert.equal(await db.user.count(),0,'disposable empty fixture required');
  const [schema]=await db.$queryRaw`SELECT to_regclass('public."MarketMarkedUnit"')::text AS rel`;assert.equal(schema.rel,null);
  await db.user.create({data:{id:'upgrade-user',email:'upgrade@example.invalid',passwordHash:'never-used',role:'ADMIN'}});
  await db.marketWarehouse.create({data:{id:'upgrade-warehouse',name:'Synthetic upgrade warehouse',isActive:true}});
  await db.marketProduct.create({data:{id:'upgrade-product',title:'Synthetic upgrade item',category:'ACCESSORIES',isActive:true}});
  await db.marketSku.create({data:{id:'upgrade-sku',productId:'upgrade-product',code:'UPGRADE-SKU',variant:'S',priceMinor:10000,isActive:true}});
  await db.marketSupplier.create({data:{id:'upgrade-supplier',name:'Upgrade supplier',nameKey:'upgrade supplier',isActive:true}});
  const inventory=await db.marketInventory.create({data:{id:'upgrade-inventory',warehouseId:'upgrade-warehouse',skuId:'upgrade-sku',onHand:5,reserved:1}});
  const receipt=await db.marketReceiptDocument.create({data:{supplierId:'upgrade-supplier',warehouseId:'upgrade-warehouse',batchCode:'UPGRADE',receivedOn:'2026-01-01',requestKey:randomUUID()}});
  const lot=await db.marketReceivingLot.create({data:{skuId:'upgrade-sku',warehouseId:'upgrade-warehouse',supplierId:'upgrade-supplier',batchCode:'UPGRADE',receivedOn:'2026-01-01',quantity:5,unitCostMinor:4000,requestKey:randomUUID()}});
  await db.marketReceiptDocumentLine.create({data:{documentId:receipt.id,position:0,lotId:lot.id}});
  await db.marketStockMovement.create({data:{inventoryId:inventory.id,receivingLotId:lot.id,actorUserId:'upgrade-user',kind:'LOT_RECEIVE',reason:'Synthetic',onHandDelta:5,onHandAfter:5,reservedAfter:0}});
  const order=await db.marketCommercialOrder.create({data:{ownerId:'upgrade-user',warehouseId:'upgrade-warehouse',warehouseLabel:'Synthetic',receivingMethod:'PICKUP',locationLabel:'Synthetic',requestKey:randomUUID(),requestDigest:'0'.repeat(64),goodsMinor:10000,feeMinor:0,totalMinor:10000,expiresAt:new Date(Date.now()+3600_000),lines:{create:{inventoryId:inventory.id,skuCode:'UPGRADE-SKU',title:'Synthetic',variant:'S',priceMinor:10000,quantity:1,subtotalMinor:10000}}},select:{id:true,lines:{select:{id:true}}}});
  const reserve=await db.marketStockMovement.create({data:{inventoryId:inventory.id,actorUserId:'upgrade-user',kind:'RESERVE',reason:'Synthetic',reservedDelta:1,onHandAfter:5,reservedAfter:1}});
  await db.marketCommercialStockLink.create({data:{lineId:order.lines[0].id,kind:'RESERVE',movementId:reserve.id}});
  const before=await snapshot();assert.ok(before.filter(row=>row.count!=='0').length>=10);
  await writeFile(snapshotFile,JSON.stringify(before));console.log('PG18 populated upgrade baseline:',before.length,'tables;',before.filter(row=>row.count!=='0').length,'populated tables');
 }else{
  const before=JSON.parse(await readFile(snapshotFile,'utf8')),after=await snapshot(before.map(row=>row.name));
  assert.deepEqual(after,before,'existing table rows, digests and physical filenodes must not be changed by 030000');
  const names=await snapshot();const additions=names.filter(row=>!before.some(old=>old.name===row.name));
  assert.equal(additions.length,9);assert.ok(additions.every(row=>row.count==='0'));
  console.log('PG18 populated upgrade verified:',before.length,'old table digests/row counts/filenodes unchanged;',additions.length,'empty new tables');
 }
}finally{await db.$disconnect()}
