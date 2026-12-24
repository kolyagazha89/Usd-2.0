/** Run only on an empty migrated loopback fixture; no production credentials or networked services. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MarketCatalogService} from '../backend/src/market/market-catalog.service.ts';
import {MarketReceivingService} from '../backend/src/market/market-receiving.service.ts';
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');
const url=new URL(process.env.USD_MARKET_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');
assert.equal(url.hostname,'127.0.0.1');
assert.ok(['54932','5432'].includes(url.port));
assert.equal(url.pathname,'/usd_market_receipt_documents_test');
assert.equal(url.search,'');
Object.assign(process.env,{USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true'});
const db=new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const svc=new MarketReceivingService(db),admin={sub:'receipt-qa-admin',role:'ADMIN'};
const key=()=>randomUUID();
const hasStatus=n=>e=>e.getStatus?.()===n;
const supplierId='receipt-qa-supplier',warehouseId='receipt-qa-store',productId='receipt-test-shirt';
const a='qa-a',b='qa-b',c='qa-c',d='qa-d',e='qa-e';
const line=(skuId,quantity,unitCostMinor)=>({skuId,quantity,unitCostMinor});
const doc=(batchCode,lines)=>({supplierId,warehouseId,batchCode,receivedOn:'2026-01-01',requestKey:key(),lines});
const ids=[a,b,c,d,e];
const stats=async()=>[await db.marketReceiptDocument.count(),await db.marketReceivingLot.count(),await db.marketStockMovement.count(),
  await db.marketInventory.aggregate({_sum:{onHand:true,reserved:true}}),await db.marketReceiptDocumentLine.count()];
try{
 assert.equal(await db.marketSku.count(),0,'requires an empty, disposable fixture');
 assert.equal(await db.marketReceiptDocument.count(),0);
 await db.user.create({data:{id:admin.sub,email:'receipt@example.test',passwordHash:'never-used',role:'ADMIN'}});
 await db.marketWarehouse.create({data:{id:warehouseId,name:'Тестовый склад',isActive:true}});
 await db.marketSupplier.create({data:{id:supplierId,name:'Проверочный поставщик',nameKey:'receipt-qa'}});
 // Unlisted products may still be stocked.
 await db.marketProduct.create({data:{id:productId,title:'Футболка',category:'APPAREL',isActive:false}});
 await db.marketSku.createMany({data:ids.map((id,i)=>({id,productId,code:'USD%_'+i,variant:['L','M','S','XL','XS'][i],priceMinor:150000}))});
 await db.marketInventory.create({data:{skuId:a,warehouseId,onHand:5,reserved:2}});
 const input=doc('inv-100',[line(b,2,50050),line(a,3,20000)]);
 const buyer={...admin,role:'PARTICIPANT'};
 await assert.rejects(svc.receiveDocument(buyer,input),hasStatus(403));
 await assert.rejects(svc.submittedDocument(buyer,input.requestKey),hasStatus(403));
 await assert.rejects(svc.submittedDocument(admin,'invalid'),hasStatus(400));
 assert.deepEqual(await svc.submittedDocument(admin,input.requestKey),{requestKey:input.requestKey,document:null});
 const disabledDraft={...input,requestKey:key(),supplierId:'inactive-or-missing'};
 await assert.rejects(svc.receiveDocument(admin,disabledDraft),e=>e.getStatus()===404&&e.getResponse().code==='MARKET_RECEIPT_REJECTED'&&e.getResponse().requestKey===disabledDraft.requestKey);
 assert.deepEqual(await svc.submittedDocument(admin,disabledDraft.requestKey),{requestKey:disabledDraft.requestKey,document:null});
 await assert.rejects(svc.documents(buyer),hasStatus(403));
 await assert.rejects(svc.skus(buyer,'L'),hasStatus(403));
 process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='false';
 await assert.rejects(svc.receiveDocument(admin,input),hasStatus(404));
 await assert.rejects(svc.submittedDocument(admin,input.requestKey),hasStatus(404));
 process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='true';
 assert.equal((await svc.queue(admin)).receiptDocuments,true);
 assert.equal((await svc.skus(admin,'футболка')).items.length,5);
 assert.equal((await svc.skus(admin,'%_0')).items[0].id,a);
 assert.equal((await svc.skus(admin,'%_4')).items.length,1);
 assert.equal((await svc.skus(admin,'NO MATCH')).items.length,0);
 await assert.rejects(svc.skus(admin,'x'.repeat(101)),hasStatus(400));
 const before=await stats();
 await assert.rejects(svc.receiveDocument(admin,{...input,lines:[line(a,1,1),line(a,1,1)]}),hasStatus(400));
 await assert.rejects(svc.receiveDocument(admin,{...input,requestKey:'x'}),hasStatus(400));
 await assert.rejects(svc.receiveDocument(admin,{...input,lines:[]}),hasStatus(400));
 await assert.rejects(svc.receiveDocument(admin,{...input,lines:Array(31).fill(line(a,1,1))}),hasStatus(400));
 await assert.rejects(svc.receiveDocument(admin,{...input,lines:[line(a,1,-1)]}),hasStatus(400));
 await assert.rejects(svc.receiveDocument(admin,{...input,lines:[line(a,1,0),line('missing-sku',1,99)]}),hasStatus(404));
 assert.deepEqual(await stats(),before);
 const [first,replay]=await Promise.all([svc.receiveDocument(admin,input),svc.receiveDocument(admin,{...input,lines:[...input.lines].reverse()})]);
 assert.equal(first.id,replay.id);assert.equal(first.lines.length,2);
 assert.equal(first.batchCode,'INV-100');assert.equal(first.lineCount,2);assert.equal(first.totalQuantity,5);assert.equal(first.totalCostMinor,'160100');
 assert.deepEqual(first.lines,replay.lines);
 assert.deepEqual(first.lines.map(l=>l.skuId).sort(),[a,b]);assert.ok(first.lines.every(l=>l.title==='Футболка'));
 assert.equal((await svc.documents(admin,'0')).items[0].id,first.id);
 assert.equal((await svc.queue(admin)).lots.length,2);
 assert.deepEqual((await db.marketInventory.findFirst({where:{skuId:a},select:{onHand:true,reserved:true}})),{onHand:8,reserved:2});
 assert.equal(await db.marketStockMovement.count({where:{kind:'LOT_RECEIVE',actorUserId:admin.sub}}),2);
 assert.equal((await db.marketSku.findUnique({where:{id:a}})).priceMinor,150000);
 const posted=await stats();
 for(let i=0;i<2;i++)assert.deepEqual(await svc.submittedDocument(admin,input.requestKey),{requestKey:input.requestKey,document:first});
 assert.deepEqual(await stats(),posted,'recovery does not create lots, add stock or change the ledger');
 await assert.rejects(svc.receiveDocument(admin,{...input,lines:[line(b,2,1),line(a,3,20000)]}),hasStatus(409));
 await assert.rejects(svc.receiveDocument(admin,{...input,requestKey:key(),receivedOn:'2026-01-02'}),hasStatus(409));
 await assert.rejects(svc.receive(admin,{...input,...line(c,1,2),requestKey:key()}),hasStatus(409));
 assert.deepEqual(await stats(),posted);
 // Fail the SECOND row after stock, lot and ledger have already been written for the first.
 const failed=doc('ROLLBACK',[line(a,1,1),line(b,1000000,1)]);
 await assert.rejects(svc.receiveDocument(admin,failed),hasStatus(409));
 assert.deepEqual(await stats(),posted);
 assert.equal(await db.marketReceiptDocument.count({where:{batchCode:'ROLLBACK'}}),0);
 const correction=await svc.receiveDocument(admin,{...failed,lines:[line(a,1,1),line(b,1,1)]});assert.equal(correction.totalQuantity,2);
 // Independent request keys racing for the same normalized supplier reference: exactly one document.
 const common=doc('race',[line(d,2,100),line(e,2,100)]);
 const race=await Promise.allSettled([svc.receiveDocument(admin,common),svc.receiveDocument(admin,{...common,requestKey:key(),batchCode:' RACE '})]);
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1);assert.equal(race.find(r=>r.status==='rejected').reason.getStatus(),409);
 // Distinct references and reverse input order may share first-time/established balances without a lost update.
 await Promise.all([svc.receiveDocument(admin,doc('ind-1',[line(d,3,20),line(e,1,40)])),
                    svc.receiveDocument(admin,doc('ind-2',[line(e,5,50),line(d,1,30)]))]);
 assert.equal((await db.marketInventory.findFirst({where:{skuId:d}})).onHand,6);
 assert.equal((await db.marketInventory.findFirst({where:{skuId:e}})).onHand,8);
 // A historic one-lot receipt remains readable/replayable, never silently merged into a new document.
 const legacy={...doc('LEGACY',[]),...line(c,1,0)};delete legacy.lines;
 const single=await svc.receive(admin,legacy);assert.equal((await svc.receive(admin,legacy)).id,single.id);
 await assert.rejects(svc.receiveDocument(admin,doc('legacy',[line(d,1,20)])),hasStatus(409));
 await db.marketSku.update({where:{id:c},data:{isActive:false}});
 assert.ok(!(await svc.skus(admin)).items.some(x=>x.id===c));
 const inactive=doc('inactive',[line(a,1,1),line(c,1,1)]);
 await assert.rejects(svc.receiveDocument(admin,inactive),hasStatus(404));
 await db.marketSupplier.update({where:{id:supplierId},data:{isActive:false}});
 assert.equal((await svc.receiveDocument(admin,input)).id,first.id);
 await assert.rejects(svc.receiveDocument(admin,doc('new',[line(a,1,10)])),hasStatus(404));
 // A manual write-off is one receipt for one intent, even across a lost response.
 const ledger=new MarketCatalogService(db),writeoff={requestKey:key(),skuId:a,warehouseId,delta:-1,reason:'Брак на полке'};
 const balance=()=>db.marketInventory.findUniqueOrThrow({where:{skuId_warehouseId:{skuId:a,warehouseId}},select:{onHand:true,reserved:true}});
 const initial=await balance(),manualStart=await db.marketStockMovement.count({where:{kind:'ADJUSTMENT'}});
 const [firstMove,sameMove]=await Promise.all([ledger.adjust(admin,writeoff),ledger.adjust(admin,{...writeoff,reason:'  Брак на полке  '})]);
 assert.deepEqual(firstMove,sameMove);
 assert.deepEqual(Object.keys(firstMove).sort(),['id','inventoryId','onHandAfter','reservedAfter']);
 for(const collision of [{skuId:b},{warehouseId:'other-warehouse'},{delta:1},{delta:-2},{reason:'Другая причина'}]){
  await assert.rejects(ledger.adjust(admin,{...writeoff,...collision}),hasStatus(409),'must reject reused key with '+JSON.stringify(collision));
 }
 assert.deepEqual(await balance(),{onHand:initial.onHand-1,reserved:initial.reserved});
 assert.equal(await db.marketStockMovement.count({where:{kind:'ADJUSTMENT'}}),manualStart+1);
 // Even after the shelf changed, replay returns the original receipt, not the current balance.
 const distinct={...writeoff,requestKey:key(),delta:1,reason:'Корректировка сверки'};
 await ledger.adjust(admin,distinct);
 assert.deepEqual(await ledger.adjust(admin,writeoff),firstMove);
 const raceKey=key(),requests=[{...distinct,requestKey:raceKey,delta:-1},{...distinct,requestKey:raceKey,delta:-2}];
 const concurrent=await Promise.allSettled(requests.map(input=>ledger.adjust(admin,input)));
 const winner=concurrent.findIndex(x=>x.status==='fulfilled');
 assert.ok(winner>=0);assert.equal(concurrent[1-winner].status,'rejected');assert.equal(concurrent[1-winner].reason.getStatus(),409);
 assert.deepEqual(await balance(),{onHand:initial.onHand+requests[winner].delta,reserved:initial.reserved});
 assert.equal(await db.marketStockMovement.count({where:{kind:'ADJUSTMENT'}}),manualStart+3);
 console.log('PASS: identical manual write-off replay; five changed-intent conflicts; concurrent conflict; original receipt shape and reserved stock preserved.');
 assert.equal(await db.marketOrder.count(),0);
 console.log('PASS: guards, SKU search, legacy receipt/replay, staged rollback and retry, concurrent request/business keys and opposite-order writes, exact costs, balances, ledger and journal. No orders or payments.');
}finally{await db.$disconnect();}
