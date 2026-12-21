import {MarketReservationService} from '../src/market/market-reservation.service';
import {PrismaService} from '../src/prisma/prisma.service';

const suite=process.env.USD_MARKET_EXPIRY_TEST==='1'?describe:describe.skip;
suite('Market reservation expiry on isolated PostgreSQL',()=>{
 let db:PrismaService;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_market_expiry_test'){
   throw Error('A dedicated, local usd_market_expiry_test database is required');
  }
  db=new PrismaService();await db.$connect();
  if(await db.marketOrder.count()!==0)throw Error('Use a fresh reservation expiry fixture');
 });
 afterAll(async()=>{if(db)await db.$disconnect()});

 test('one page of inconsistent holds cannot block good stock; fixed holds are retried exactly once',async()=>{
  const service=new MarketReservationService(db);
  const warehouse=await db.marketWarehouse.create({data:{name:'Synthetic expiry warehouse'}});
  const product=await db.marketProduct.create({data:{title:'Synthetic size run',category:'test'}});
  async function stock(code:string,n:number){
   const sku=await db.marketSku.create({data:{productId:product.id,code,variant:code,priceMinor:100}});
   return db.marketInventory.create({data:{warehouseId:warehouse.id,skuId:sku.id,onHand:26,reserved:n}});
  }
  const bad=await stock('needs-reconciliation',0),good=await stock('healthy',3);
  const old=new Date('2000-01-01'),later=new Date('2000-01-02'),future=new Date('2100-01-01');
  async function hold(id:string,inventoryId:string,expiresAt:Date,state:'HELD'|'TEST_PAID'='HELD'){
   await db.marketOrder.create({data:{id,warehouseId:warehouse.id,requestKey:id,state,currency:'RUB',totalMinor:100,expiresAt,
    lines:{create:{inventoryId,skuCode:'synthetic',title:'Test',variant:'S',priceMinor:100,quantity:1,subtotalMinor:100}}}});
  }
  // More than one full page shares a timestamp. These orders cannot be released
  // because their inventory counter has drifted; healing them is a separate operation.
  for(let i=0;i<26;i++)await hold(`needs-review-${i.toString().padStart(2,'0')}`,bad.id,old);
  await hold('releasable',good.id,later);await hold('not-due',good.id,future);await hold('paid',good.id,old,'TEST_PAID');
  await service.expireDue();await service.expireDue();
  expect(await db.marketOrder.findUniqueOrThrow({where:{id:'releasable'}})).toMatchObject({state:'EXPIRED'});
  expect(await db.marketStockMovement.count({where:{inventoryId:good.id,kind:'RELEASE'}})).toBe(1);
  expect(await db.marketStockMovement.count({where:{inventoryId:bad.id}})).toBe(0);
  expect(await db.marketOrder.count({where:{state:'HELD',lines:{some:{inventoryId:bad.id}}}})).toBe(26);
  expect(await db.marketInventory.findUniqueOrThrow({where:{id:good.id}})).toMatchObject({onHand:26,reserved:2});

  await db.marketInventory.update({where:{id:bad.id},data:{reserved:26}});
  await service.expireDue();await service.expireDue();await service.expireDue();
  expect(await db.marketInventory.findUniqueOrThrow({where:{id:bad.id}})).toMatchObject({onHand:26,reserved:0});
  expect(await db.marketStockMovement.count({where:{kind:'RELEASE'}})).toBe(27);
  expect(await db.marketOrder.count({where:{state:'EXPIRED'}})).toBe(27);
  expect(await db.marketOrder.findUniqueOrThrow({where:{id:'not-due'}})).toMatchObject({state:'HELD'});
  expect(await db.marketOrder.findUniqueOrThrow({where:{id:'paid'}})).toMatchObject({state:'TEST_PAID'});
 },30_000);
});
