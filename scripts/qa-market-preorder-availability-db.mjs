/** Disposable isolated fixture only: never connect to the installed USD database. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {MarketPreorderService} from '../backend/src/market/market-preorder.service.ts';
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const url=new URL(process.env.USD_MARKET_PREORDER_QA_DB||'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');assert.equal(url.hostname,'127.0.0.1');
assert.ok(['55835','5432'].includes(url.port));assert.equal(url.pathname,'/usd_market_preorder_qa');assert.equal(url.search,'');
Object.assign(process.env,{USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true'});
const db=new PrismaClient({adapter:new (require('@prisma/adapter-pg').PrismaPg)({connectionString:url.href})});
try{
 const [version]=await db.$queryRaw`SELECT current_setting('server_version_num') AS value`;assert.equal(Math.floor(Number(version.value)/10000),18);
 assert.equal(await db.marketProduct.count(),0);assert.equal(await db.user.count(),0);assert.equal(await db.marketOrder.count(),0);
 await db.marketProduct.create({data:{id:'fixture-shirt',title:'Тестовая футболка',category:'CLOTHING',isActive:true}});
 const rows=Array.from({length:82},(_,i)=>'size'+String(i).padStart(3,'0'));
 await db.marketSku.createMany({data:rows.map((id,i)=>({id,productId:'fixture-shirt',code:'QA-'+i,variant:'Размер '+i,isActive:true,priceMinor:10000}))});
 await db.marketPreorderOffer.createMany({data:rows.map((skuId,i)=>({id:'offer'+i,skuId,limit:2,claimed:i<40?2:0,
  isActive:true,closesOn:'2099-01-01',plannedOn:'2099-01-03'}))});
 assert.equal(await db.marketInventory.count(),0);
 const svc=new MarketPreorderService(db);
 const first=await svc.publicOffers('fixture-shirt');assert.equal(first.items.length,40);assert.equal(first.items[0].skuId,'size040');assert.equal(first.nextAfter,'size079');
 await db.marketPreorderOffer.update({where:{skuId:first.nextAfter},data:{isActive:false}});
 const second=await svc.publicOffers('fixture-shirt',first.nextAfter);assert.deepEqual(second.items.map(row=>row.skuId),['size080','size081']);assert.equal(second.nextAfter,undefined);
 const buyer=await db.user.create({data:{email:'test@example.invalid',passwordHash:'never-authenticated'}});
 const actor={sub:buyer.id,role:'PARTICIPANT'},form={offerId:second.items[1].id,quantity:2,requestKey:'qa-preorder-repeat'};
 await db.marketSku.update({where:{id:'size080'},data:{currency:'USD'}});
 await assert.rejects(svc.request(actor,{...form,offerId:'offer80',requestKey:'qa-stale-offer'}),e=>e.getStatus?.()===409);
 assert.equal(await db.marketPreorderRequest.count(),0);
 const a=await svc.request(actor,form),b=await svc.request(actor,form);
 assert.equal(a.id,b.id);assert.equal(a.quantity,2);assert.equal(a.offerId,form.offerId);assert.equal(a.state,'REQUESTED');
 assert.deepEqual((await svc.publicOffers('fixture-shirt',first.nextAfter)).items.map(row=>row.skuId),[]);
 await svc.cancel(actor,a.id);const c=await svc.request(actor,form);assert.equal(c.id,a.id);assert.equal(c.state,'CANCELLED');
 assert.equal(await db.marketPreorderRequest.count(),1);assert.equal(await db.marketStockMovement.count(),0);
 assert.equal(await db.marketOrder.count(),0);assert.equal(await db.marketInventory.count(),0);
 console.log('PG18: 82 variants; 40 exhausted quotas filtered before pagination, cursor stays valid after closure; final quota accepted and replayed once, then cancelled without stock or orders.');
}finally{await db.$disconnect()}
