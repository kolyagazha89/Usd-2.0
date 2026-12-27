/** Explicitly guarded synthetic work-stock rehearsal. Never uses the runtime DATABASE_URL. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MarketWriteoffService} from '../backend/src/market/market-writeoff.service.ts';
import {MarketReportService} from '../backend/src/market/market-report.service.ts';
import {MarketCatalogService} from '../backend/src/market/market-catalog.service.ts';
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');
const url=new URL(process.env.USD_MARKET_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');assert.equal(url.hostname,'127.0.0.1');
assert.ok(['55268','5432'].includes(url.port));assert.equal(url.pathname,'/usd_market_writeoff_test');assert.equal(url.search,'');
for(const key of ['USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_MARKET_SYNTHETIC_OFFLINE_ENABLED','USD_MARKET_SYNTHETIC_PICKUP_PROOF_ENABLED','USD_MARKET_SYNTHETIC_TRANSFER_DOCUMENTS_ENABLED'])delete process.env[key];
process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED='true';
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const writeoffs=new MarketWriteoffService(db),reports=new MarketReportService(db),catalog=new MarketCatalogService(db);
const admin={sub:'writeoff-admin',role:'ADMIN'},other={sub:'writeoff-other',role:'ADMIN'},participant={sub:'writeoff-buyer',role:'PARTICIPANT'};
const warehouseId='writeoff-main';
const post=(lines,extra={})=>({warehouseId,requestKey:randomUUID(),reason:'Повреждена упаковка при хранении',lines,...extra});
const line=(skuId,quantity)=>({skuId,quantity});
const status=n=>e=>e.getStatus?.()===n;
const balance=async skuId=>db.marketInventory.findUnique({where:{skuId_warehouseId:{warehouseId,skuId}},select:{id:true,onHand:true,reserved:true,updatedAt:true}});
const snapshot=()=>Promise.all([db.marketWriteoffDocument.count(),db.marketWriteoffLine.count(),db.marketStockMovement.count(),balance('A'),balance('B')]);
try{
 assert.equal(await db.marketSku.count(),0,'requires an empty, disposable fixture');
 assert.equal(await db.marketWriteoffDocument.count(),0);
 await db.user.createMany({data:[{id:admin.sub,email:'admin@example.invalid',passwordHash:'never-used',role:'ADMIN',name:'Оператор А'},
  {id:other.sub,email:'other@example.invalid',passwordHash:'never-used',role:'ADMIN',name:'Оператор Б'},
  {id:participant.sub,email:'participant@example.invalid',passwordHash:'never-used',role:'PARTICIPANT'}]});
 await db.marketWarehouse.createMany({data:[{id:warehouseId,name:'Основной склад',isActive:true},{id:'closed',name:'Закрытый',isActive:false}]});
 await db.marketProduct.create({data:{id:'fixture',title:'Футболка',category:'CLOTHING',isActive:false}});
 for(const [id,onHand,reserved] of [['A',10,3],['B',3,2],['C',2,0],['D',1,0],['Q',0,0]]){
  await db.marketSku.create({data:{id,code:id,variant:'Чёрный · '+id,productId:'fixture',priceMinor:150000,isActive:id!=='A'}});
  await db.marketInventory.create({data:{skuId:id,warehouseId,onHand,reserved}});
 }
 const isolated=(await balance('Q')).id;
 await db.marketStockMovement.create({data:{inventoryId:isolated,kind:'QUARANTINE',reason:'Возврат',quarantineDelta:4,onHandAfter:0,reservedAfter:0}});
 const candidate=post([line('A',1)]);
 await assert.rejects(writeoffs.post(participant,candidate),status(403));
 await assert.rejects(writeoffs.queue({sub:participant.sub,role:'ADMIN'}),status(403));
 process.env.USD_SYNTHETIC_CANDIDATE='true';
 await assert.rejects(writeoffs.post(admin,candidate),status(404));
 delete process.env.USD_SYNTHETIC_CANDIDATE;
 await assert.rejects(writeoffs.post(admin,post([line('A',1)],{warehouseId:'closed'})),status(404));
 assert.deepEqual((await writeoffs.skus(admin,warehouseId,'Футболка')).items.map(row=>[row.id,row.available]),[['A',7],['B',1],['C',2],['D',1]]);
 assert.deepEqual((await writeoffs.skus(admin,warehouseId,'_')).items,[]);
 assert.deepEqual(await writeoffs.submitted(admin,candidate.requestKey),{requestKey:candidate.requestKey,document:null});
 const before=await snapshot();
 await assert.rejects(writeoffs.post(admin,post([line('A',1),line('B',2)])),status(409));
 await assert.rejects(writeoffs.post(admin,post([line('A',1),line('A',1)])),status(400));
 await assert.rejects(writeoffs.post(admin,post([line('Q',1)])),status(409));
 await assert.rejects(writeoffs.post(admin,post([line('A',0)])),status(400));
 await assert.rejects(writeoffs.post(admin,post([line('A',1)],{reason:'\u0000x'})),status(400));
 assert.deepEqual(await snapshot(),before);
 const multi=post([line('B',1),line('A',4)]);
 const [receipt,replayed]=await Promise.all([writeoffs.post(admin,multi),writeoffs.post(admin,{...multi,lines:[...multi.lines].reverse()})]);
 assert.deepEqual(receipt,replayed);assert.deepEqual(receipt.lines.map(x=>[x.skuId,x.quantity,x.onHandAfter,x.reservedAfter]).sort(),[['A',4,6,3],['B',1,2,2]]);
 assert.equal(receipt.totalUnits,5);assert.equal(receipt.actorLabel,'Оператор А');assert.equal(receipt.warehouseName,'Основной склад');
 assert.equal((await writeoffs.submitted(admin,multi.requestKey)).document.id,receipt.id);
 assert.equal((await writeoffs.submitted(other,multi.requestKey)).document,null);
 await assert.rejects(writeoffs.post(other,multi),status(409));
 await assert.rejects(writeoffs.post(admin,{...multi,reason:'Другая причина'}),status(409));
 assert.equal(await db.marketWriteoffDocument.count(),1);
 assert.ok((await balance('A')).updatedAt>before[3].updatedAt,'bump stock revision to invalidate open counts');
 // The reservation takes the same row update guard as production. Keep the reservation
 // lock open until the writeoff starts, then commit, making recheck essential.
 let locked,release;
 const reservationLocked=new Promise(resolve=>{locked=resolve});const commitReservation=new Promise(resolve=>{release=resolve});
 const reserved=db.$transaction(async tx=>{
  assert.equal(await tx.$executeRaw`UPDATE "MarketInventory" SET reserved=reserved+2 WHERE "skuId"='C' AND "warehouseId"=${warehouseId} AND "onHand"-reserved>=2`,1);
  locked();await commitReservation;
 });
 await reservationLocked;
 const raced=writeoffs.post(other,post([line('C',1)])).then(receipt=>({receipt}),error=>({error}));
 let waiting=false;
 try {
  for(let tries=0;tries<100&&!waiting;tries++){
   const rows=await db.$queryRaw`SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock'
    AND query LIKE '%UPDATE "MarketInventory" SET "onHand"=%'`;
   waiting=rows.length>0;
   if(!waiting)await new Promise(r=>setTimeout(r,20));
  }
 } finally {release();}
 assert.ok(waiting,'writeoff waited on the reservation row lock before rechecking the balance');
 const [racedResult]=await Promise.all([raced,reserved]);
 assert.ok(status(409)(racedResult.error));
 assert.deepEqual({onHand:(await balance('C')).onHand,reserved:(await balance('C')).reserved},{onHand:2,reserved:2});
 const lastUnit=await Promise.allSettled([writeoffs.post(admin,post([line('D',1)])),writeoffs.post(other,post([line('D',1)]))]);
 assert.equal(lastUnit.filter(x=>x.status==='fulfilled').length,1);assert.equal(lastUnit.find(x=>x.status==='rejected').reason.getStatus(),409);
 assert.equal((await balance('D')).onHand,0);
 await db.marketProduct.update({where:{id:'fixture'},data:{title:'Переименованный товар'}});
 await db.user.update({where:{id:admin.sub},data:{name:'Новое имя'}});
 await db.marketWarehouse.update({where:{id:warehouseId},data:{name:'Новый склад'}});
 assert.deepEqual(await writeoffs.detail(admin,receipt.id),receipt);
 assert.equal((await writeoffs.queue(admin,'0',warehouseId)).items.length,2);
 const journal=await reports.journal(admin,{warehouse:warehouseId,kind:'WRITE_OFF'},'stock');
 assert.equal(journal.items.length,3);assert.ok(journal.items.every(row=>row.kind==='WRITE_OFF'&&row.writeoffDocumentId));
 assert.equal(journal.items.find(row=>row.code==='A').operator,'Оператор А');
 assert.equal((await reports.journal(admin,{kind:'ADJUSTMENT'},'stock')).items.length,0);
 assert.match((await reports.journalExport(admin,{kind:'WRITE_OFF'},'stock')).csv,/Списание со склада/);
 assert.equal((await reports.report(admin,warehouseId,undefined,undefined,'stock')).items.find(row=>row.skuId==='Q').quarantine,4);
 const ledger=await catalog.movements(admin,(await balance('A')).id);
 assert.equal(ledger.items[0].kind,'ADJUSTMENT','keeps legacy enum for mixed versions');
 assert.equal(ledger.items[0].writeoffDocumentId,receipt.id);
 await db.user.delete({where:{id:admin.sub}});
 assert.deepEqual(await writeoffs.detail(other,receipt.id),receipt,'account deletion preserves the authorized snapshot');
 await db.user.update({where:{id:other.sub},data:{isActive:false}});
 await assert.rejects(writeoffs.detail(other,receipt.id),status(403));
 console.log('PG18 writeoffs: role/flag guards, exact lookup, document/line atomic rollback, retries, concurrent reserve/writeoffs, journal/export, quarantine, immutable audit snapshots.');
} finally { await db.$disconnect(); }
