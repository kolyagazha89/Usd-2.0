import {jest} from '@jest/globals';
import {ConflictException,NotFoundException} from '@nestjs/common';
import {MarketReservationService} from './market-reservation.service';

const actor={sub:'buyer',role:'PARTICIPANT'} as const;
const requestKey='c488a198-bc89-4475-99bd-e14bc1bd9b33';
const post={warehouseId:'point',requestKey,quotedTotalMinor:270000,items:[{skuId:'b',quantity:1},{skuId:'a',quantity:2}]};
const order={id:'order1',userId:'buyer',warehouseId:'point',state:'HELD',expiresAt:new Date('2099-12-13'),lines:[
 {inventoryId:'inv-a',quantity:2},{inventoryId:'inv-b',quantity:1},
]};
const inventory=(id:string)=>({id:'inv-'+id,onHand:3,reserved:0,skuId:id,
 sku:{id,code:id.toUpperCase(),variant:'Тест',priceMinor:90000,currency:'RUB',isActive:true,product:{title:'Тестовый мерч',isActive:true}}});
function fixture(){
 const tx={
  $queryRaw:jest.fn<any>().mockResolvedValue([{id:'buyer'}]),
  $clockRows:jest.fn<any>().mockResolvedValue([{zone:'UTC'}]),
  $warehouseRows:jest.fn<any>().mockResolvedValue([{id:'point'}]),
  $stageRows:jest.fn<any>().mockResolvedValue([{id:'published-event'}]),
  $skuRows:jest.fn<any>().mockResolvedValue([]),
  $executeRaw:jest.fn<any>().mockResolvedValue(0),
  siteSettings:{findUnique:jest.fn<any>().mockResolvedValue(null)},
  stage:{findFirst:jest.fn<any>().mockResolvedValue(null)},
  marketWarehouse:{findFirst:jest.fn<any>().mockResolvedValue({id:'point'}),findMany:jest.fn<any>().mockResolvedValue([])},
  marketInventory:{findMany:jest.fn<any>().mockResolvedValue([inventory('b'),inventory('a')])},
  marketOrder:{findMany:jest.fn<any>().mockResolvedValue([]),findUnique:jest.fn<any>().mockResolvedValue(null),findFirst:jest.fn<any>().mockResolvedValue(order),
   findUniqueOrThrow:jest.fn<any>().mockResolvedValue(order),create:jest.fn<any>().mockResolvedValue({id:'order1'}),
   updateMany:jest.fn<any>().mockResolvedValue({count:1})},
  marketStockMovement:{create:jest.fn<any>().mockResolvedValue({id:'movement'})},
 };
 const db={...tx,$transaction:jest.fn<any>().mockImplementation(async run=>run({...tx,
  $queryRaw:(sql:TemplateStringsArray,...values:unknown[])=>{
   if(!Array.isArray(sql))return tx.$skuRows(sql);
   const statement=sql.join('?');
   if(statement.includes("current_setting('TimeZone')"))return tx.$clockRows();
   if(statement.includes('FROM "MarketWarehouse"'))return tx.$warehouseRows(statement,...values);
   if(statement.includes('FROM "Stage"'))return tx.$stageRows(statement,...values);
   return tx.$queryRaw(sql,...values);
  },
 }))};
 return {tx,service:new MarketReservationService(db as any)};
}
beforeEach(()=>{process.env.USD_MARKET_PILOT_ENABLED='true'});
afterEach(()=>{delete process.env.USD_MARKET_PILOT_ENABLED;delete process.env.USD_VENUE_LAN_MODE;delete process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED;delete process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID;delete process.env.USD_SYNTHETIC_CANDIDATE});

test('same receipt returns existing order without moving stock',async()=>{
 const {tx,service}=fixture();tx.marketOrder.findUnique.mockResolvedValueOnce(order);
 await expect(service.reserve(actor,post)).resolves.toMatchObject({id:'order1'});
 expect(tx.marketOrder.create).not.toHaveBeenCalled();expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('orders stock updates by SKU and records the exact frozen prices and count',async()=>{
 const {tx,service}=fixture();
 tx.$queryRaw.mockResolvedValueOnce([{id:'buyer'}]).mockResolvedValueOnce([{onHand:3,reserved:2}]).mockResolvedValueOnce([{onHand:3,reserved:1}]);
 await expect(service.reserve(actor,post)).resolves.toMatchObject({id:'order1'});
 const create=tx.marketOrder.create.mock.calls[0][0] as any;
 expect(create.data).toMatchObject({state:'HELD',userId:'buyer',currency:'RUB',totalMinor:270000});
 expect(create.data.lines.create.map((item:any)=>[item.inventoryId,item.priceMinor,item.quantity])).toEqual([['inv-a',90000,2],['inv-b',90000,1]]);
 expect(tx.marketStockMovement.create.mock.calls.map(([arg]:any)=>arg.data.inventoryId)).toEqual(['inv-a','inv-b']);
});

test('a concurrent final-unit loss prevents a successful reservation',async()=>{
 const {tx,service}=fixture();
 tx.$queryRaw.mockResolvedValueOnce([{id:'buyer'}]).mockResolvedValueOnce([]);
 await expect(service.reserve(actor,post)).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('a foreign order is not discoverable through cancellation',async()=>{
 const {tx,service}=fixture();tx.marketOrder.findFirst.mockResolvedValueOnce(null);
 await expect(service.cancel({sub:'other',role:'PARTICIPANT'},'order1')).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.marketOrder.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'order1',userId:'other'}}));
 expect(tx.marketOrder.updateMany).not.toHaveBeenCalled();
});

test('competing cancellation which loses the compare-and-set does not release stock twice',async()=>{
 const {tx,service}=fixture();tx.marketOrder.updateMany.mockResolvedValueOnce({count:0});
 await service.cancel(actor,'order1');
 expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('disabled market never starts an inventory write',async()=>{
 const {tx,service}=fixture();process.env.USD_VENUE_LAN_MODE='true';
 await expect(service.reserve(actor,post)).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.$executeRaw).not.toHaveBeenCalled();
 expect(tx.marketInventory.findMany).not.toHaveBeenCalled();
});

test('a disable committed before the shared settings lock rejects admission without exposing a previous order',async()=>{
 const {tx,service}=fixture();
 let enabled=true;
 tx.$executeRaw.mockImplementation(async (sql:TemplateStringsArray)=>{
  expect(sql.join('?')).toContain("pg_advisory_xact_lock_shared(hashtext('usd-site-settings'))");
  enabled=false;
 });
 tx.siteSettings.findUnique.mockImplementation(async ({select})=>select.navigation?
  {navigation:{featureControls:{marketPilot:enabled}}}:null);
 tx.marketOrder.findUnique.mockResolvedValue(order);
 await expect(service.reserve(actor,post)).rejects.toMatchObject({
  status:404,response:{code:'MARKET_RESERVATION_DISABLED',statusCode:404},
 });
 expect(tx.marketOrder.findUnique).not.toHaveBeenCalled();
 expect(tx.marketOrder.create).not.toHaveBeenCalled();
 expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
 expect(tx.$queryRaw).not.toHaveBeenCalled();
 await expect(service.list(actor)).resolves.toEqual({enabled:false,items:[],hasMore:false});
 await expect(service.detail(actor,order.id)).rejects.toMatchObject({status:404,response:{message:'USD Market пока недоступен'}});
});

test('an unrelated unavailable account still returns an ordinary 404',async()=>{
 const {tx,service}=fixture();
 tx.$queryRaw.mockResolvedValueOnce([]);
 await expect(service.reserve(actor,post)).rejects.toMatchObject({
  status:404,response:expect.not.objectContaining({code:'MARKET_RESERVATION_DISABLED'}),
 });
 expect(tx.marketOrder.create).not.toHaveBeenCalled();
});

test('a new order never reserves at a different price than the cart quote',async()=>{
 const {tx,service}=fixture();
 await expect(service.reserve(actor,{...post,quotedTotalMinor:1})).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketOrder.create).not.toHaveBeenCalled();
});

test('private purchase receipt shows the frozen approved fee and total without provider or checkout identifiers',async()=>{
 const {tx,service}=fixture();
 const createdAt=new Date('2026-12-10T12:06:00Z');
 tx.marketOrder.findFirst.mockResolvedValueOnce({...order,state:'TEST_PAID',totalMinor:170000,currency:'RUB',checkout:{
  id:'not-public',method:'COURIER',locationLabel:'Тестовый город',goodsMinor:170000,feeMinor:29000,totalMinor:199000,currency:'RUB',
  events:[{id:'secret-payment-object',totalMinor:199000,currency:'RUB',createdAt}],
 }});
 const result=await service.detail(actor,order.id) as any;
 expect(result.totalMinor).toBe(170000);
 expect(result.testPayment).toEqual({method:'COURIER',locationLabel:'Тестовый город',goodsMinor:170000,feeMinor:29000,
  totalMinor:199000,currency:'RUB',approvedAt:createdAt});
 expect(result.checkout).toBeUndefined();
 expect(tx.marketOrder.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:order.id,userId:actor.sub},
  select:expect.objectContaining({checkout:{select:expect.objectContaining({events:expect.objectContaining({where:{outcome:'APPROVED'},take:1})})}}),
 }));
});
test('a held or inconsistent amount has no test payment receipt',async()=>{
 const {tx,service}=fixture();
 const checkout={method:'EVENT',locationLabel:'Тестовый этап',goodsMinor:100000,feeMinor:0,totalMinor:100000,currency:'RUB',
  events:[{totalMinor:99999,currency:'RUB',createdAt:new Date()}]};
 tx.marketOrder.findFirst.mockResolvedValueOnce({...order,state:'HELD',totalMinor:100000,currency:'RUB',checkout});
 tx.marketOrder.findFirst.mockResolvedValueOnce({...order,state:'TEST_PAID',totalMinor:100000,currency:'RUB',checkout});
 for(let i=0;i<2;i++)expect((await service.detail(actor,order.id) as any).testPayment).toBeNull();
});

test('uses the saved duration for a new reservation and persists its exact expiration',async()=>{
 const {tx,service}=fixture();
 tx.siteSettings.findUnique.mockImplementation(async ({select})=>select?.market?{market:{reserveMinutes:25}}:null);
 const start=Date.now();
 await service.reserve(actor,post);
 const stored=(tx.marketOrder.create.mock.calls[0][0] as any).data.expiresAt.getTime();
 expect(stored).toBeGreaterThanOrEqual(start+25*60_000);
 expect(stored).toBeLessThanOrEqual(Date.now()+25*60_000);
});

test('forced storefront pause blocks new stock reservations while existing receipts and cancel remain available',async()=>{
 const {tx,service}=fixture();
 tx.siteSettings.findUnique.mockResolvedValue({market:{storefrontPaused:true}});
 await expect(service.reserve(actor,post)).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketOrder.create).not.toHaveBeenCalled();
 tx.marketOrder.findUnique.mockResolvedValueOnce(order);
 await expect(service.reserve(actor,post)).resolves.toMatchObject({id:order.id});
 await expect(service.detail(actor,order.id)).resolves.toMatchObject({id:order.id});
});


const eventReserve={...post,receivingMethod:'EVENT' as const,receivingStageId:'published-event'};
function configureEvent(tx:ReturnType<typeof fixture>['tx']){
 process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID='published-event';
 process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='true';process.env.USD_SYNTHETIC_CANDIDATE='true';
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickup:{stageId:'published-event',warehouseId:'point'}}});
}

test('cancelled event rolls back before order, inventory and movements; no fallback is chosen',async()=>{
 const {tx,service}=fixture();configureEvent(tx);tx.$stageRows.mockResolvedValueOnce([]);
 await expect(service.reserve(actor,eventReserve)).rejects.toMatchObject({response:{code:'MARKET_RECEIVING_UNAVAILABLE'}});
 expect(tx.$stageRows).toHaveBeenCalledWith(expect.stringMatching(/JOIN "Season" s ON s\.id=g\."seasonId".*g\.status='PUBLISHED'.*s\."seriesCode" IS NULL.*s\."seriesCode"='RU'.*FOR SHARE OF g/),'published-event');
 expect(tx.marketInventory.findMany).not.toHaveBeenCalled();expect(tx.marketOrder.create).not.toHaveBeenCalled();
 expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('warehouse deactivation rolls back even if the selected stage is still published',async()=>{
 const {tx,service}=fixture();configureEvent(tx);tx.$warehouseRows.mockResolvedValueOnce([]);
 await expect(service.reserve(actor,eventReserve)).rejects.toMatchObject({response:{code:'MARKET_RECEIVING_UNAVAILABLE'}});
 expect(tx.$warehouseRows).toHaveBeenCalledWith(expect.stringContaining('"isActive"=TRUE FOR SHARE'),'point');
 expect(tx.marketInventory.findMany).not.toHaveBeenCalled();expect(tx.marketOrder.create).not.toHaveBeenCalled();
 expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('only the exact configured event can be reserved; choosing pickup never carries the old stage',async()=>{
 const {tx,service}=fixture();configureEvent(tx);
 await expect(service.reserve(actor,{...eventReserve,receivingStageId:'another-event'})).rejects.toMatchObject({response:{code:'MARKET_RECEIVING_UNAVAILABLE'}});
 expect(tx.$stageRows).not.toHaveBeenCalled();
 await expect(service.reserve(actor,{...eventReserve,receivingMethod:'PICKUP'})).rejects.toMatchObject({status:400});
 await expect(service.reserve(actor,{...post,receivingMethod:'PICKUP'})).resolves.toMatchObject({id:order.id});
 expect(tx.marketOrder.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({receivingMethod:'PICKUP',receivingStageId:null})}));
});

test('lost response replay returns existing event receipt even after pause or the stage ceases to be eligible',async()=>{
 const {tx,service}=fixture();configureEvent(tx);
 tx.siteSettings.findUnique.mockResolvedValue({market:{storefrontPaused:true,eventPickup:null}});
 tx.marketOrder.findUnique.mockResolvedValue({...order,receivingMethod:'EVENT',receivingStageId:'published-event'});
 await expect(service.reserve(actor,eventReserve)).resolves.toMatchObject({id:order.id,receivingMethod:'EVENT',receivingStageId:'published-event'});
 expect(tx.$stageRows).not.toHaveBeenCalled();expect(tx.$warehouseRows).not.toHaveBeenCalled();
 expect(tx.marketOrder.create).not.toHaveBeenCalled();expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('a courier choice is rejected outside the isolated sandbox',async()=>{
 const {tx,service}=fixture();
 await expect(service.reserve(actor,{...post,receivingMethod:'COURIER'})).rejects.toMatchObject({response:{code:'MARKET_RECEIVING_UNAVAILABLE'}});
 expect(tx.marketOrder.create).not.toHaveBeenCalled();
});


test('unknown methods and structurally invalid stage selections cannot write an order',async()=>{
 const {tx,service}=fixture();configureEvent(tx);
 for(const input of [
  {...post,receivingMethod:'UNKNOWN'},
  {...post,receivingMethod:'EVENT'},
  {...eventReserve,receivingStageId:'bad stage'},
  {...post,receivingStageId:'stray-stage'},
 ]){
  await expect(service.reserve(actor,input as any)).rejects.toMatchObject({status:400});
 }
 expect(tx.marketOrder.create).not.toHaveBeenCalled();expect(tx.marketInventory.findMany).not.toHaveBeenCalled();
 expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('unsafe stored receiving pairs are flagged, not treated as valid or exposed, while old null pairs remain readable',async()=>{
 const {tx,service}=fixture();
 for(const pair of [
  {receivingMethod:'UNKNOWN',receivingStageId:null},
  {receivingMethod:'EVENT',receivingStageId:null},
  {receivingMethod:'EVENT',receivingStageId:'bad stage'},
  {receivingMethod:'PICKUP',receivingStageId:'unexpected'},
 ]){
  tx.marketOrder.findFirst.mockResolvedValueOnce({...order,...pair});
  await expect(service.detail(actor,order.id)).resolves.toMatchObject({
   receivingMethod:null,receivingStageId:null,receivingNeedsReview:true,
  });
 }
 tx.marketOrder.findFirst.mockResolvedValueOnce({...order,receivingMethod:null,receivingStageId:null});
 expect(await service.detail(actor,order.id)).not.toHaveProperty('receivingNeedsReview');
});

test('a stale expected structured pair rejects before inventory/reserve writes',async()=>{
 const {tx,service}=fixture();
 tx.$skuRows.mockResolvedValueOnce([{id:'a',color:'Чёрный',size:'XL'}]);
 await expect(service.reserve(actor,{...post,items:[
  {skuId:'a',quantity:1,expectedColor:'Чёрный',expectedSize:'M'},
 ]})).rejects.toMatchObject({status:409,response:{code:'MARKET_SKU_ATTRIBUTES_CHANGED'}});
 expect(tx.marketInventory.findMany).not.toHaveBeenCalled();
 expect(tx.marketOrder.create).not.toHaveBeenCalled();
 expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('the exact SKU determines the frozen color/size label and price, not cart metadata',async()=>{
 const {tx,service}=fixture();const pair={color:'Чёрный',size:'XL'};
 const row=inventory('a');
 tx.$skuRows.mockResolvedValueOnce([{id:'a',...pair}]);
 tx.marketInventory.findMany.mockResolvedValueOnce([{...row,sku:{...row.sku,...pair}}]);
 await service.reserve(actor,{...post,items:[{skuId:'a',quantity:3,expectedColor:pair.color,expectedSize:pair.size,variant:'другой',priceMinor:1}]});
 const create=tx.marketOrder.create.mock.calls[0][0] as any;
 expect(create.data.lines.create).toEqual([expect.objectContaining({skuCode:'A',variant:'Чёрный · XL',priceMinor:90000,quantity:3})]);
});

test.each([undefined,'another-event'])('desk stage %s cannot create a hold for a different configured event; pickup remains available',async active=>{
 const {tx,service}=fixture();configureEvent(tx);
 if(active)process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID=active;
 else delete process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID;
 await expect(service.reserve(actor,eventReserve)).rejects.toMatchObject({response:{code:'MARKET_RECEIVING_UNAVAILABLE'}});
 expect(tx.$stageRows).not.toHaveBeenCalled();expect(tx.$warehouseRows).not.toHaveBeenCalled();
 expect(tx.marketInventory.findMany).not.toHaveBeenCalled();expect(tx.marketOrder.create).not.toHaveBeenCalled();
 expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
 await expect(service.reserve(actor,{...post,receivingMethod:'PICKUP'})).resolves.toMatchObject({id:order.id});
 expect(tx.marketOrder.create).toHaveBeenCalledTimes(1);
 expect(tx.marketOrder.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({receivingMethod:'PICKUP',receivingStageId:null})}));
});

function activateCourier(){
 process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='true';
 process.env.USD_SYNTHETIC_CANDIDATE='true';
}
const quotedCourier={...post,receivingMethod:'COURIER' as const,receivingDestination:'DEMO_CITY' as const,
 expectedReceivingTotalMinor:299000,items:post.items.map(line=>({...line,expectedPriceMinor:90000}))};
test('basket previews only the authoritative sandbox quote for one stock-eligible warehouse, with no writes',async()=>{
 const {tx,service}=fixture();activateCourier();
 const points=[{id:'empty',name:'Нет товара',inventory:[inventory('a')]},
  {id:'point',name:'Точка самовывоза',inventory:[inventory('a'),inventory('b')]},
  {id:'next',name:'Другая точка',inventory:[inventory('a'),inventory('b')]}];
 tx.marketWarehouse.findMany.mockResolvedValue(points);
 const base=await service.receivingOptions('b:1,a:2');
 expect(base).toEqual({options:[
  {method:'PICKUP',warehouseId:'point',label:'Точка самовывоза'},
  {method:'COURIER',warehouseId:'point',label:'Точка самовывоза'},
  {method:'PICKUP',warehouseId:'next',label:'Другая точка'},
  {method:'COURIER',warehouseId:'next',label:'Другая точка'},
 ],delivery:{
  warehouseId:'point',goodsMinor:270000,currency:'RUB',
  lines:[{skuId:'a',priceMinor:90000},{skuId:'b',priceMinor:90000}],
  choices:[{destination:'DEMO_CITY',label:'Тестовый город',feeMinor:29000,totalMinor:299000},
   {destination:'DEMO_REGION',label:'Тестовый регион',feeMinor:49000,totalMinor:319000}],
 }});
 expect(tx.marketOrder.create).not.toHaveBeenCalled();expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
 process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='false';
 const live=await service.receivingOptions('b:1,a:2');
 expect(live).not.toHaveProperty('delivery');
 expect(live.options.map(option=>option.method)).toEqual(['PICKUP','PICKUP']);
 tx.siteSettings.findUnique.mockResolvedValue({market:{storefrontPaused:true}});
 await expect(service.receivingOptions('b:1,a:2')).rejects.toMatchObject({status:409});
});
test('explicit basket confirmation creates a courier hold and exact existing plan together, with no payment',async()=>{
 const {tx,service}=fixture();activateCourier();
 await service.reserve(actor,quotedCourier);
 const data=(tx.marketOrder.create.mock.calls[0][0] as any).data;
 expect(data).toMatchObject({totalMinor:270000,receivingMethod:'COURIER',receivingStageId:null,state:'HELD'});
 expect(data.checkout).toEqual({create:{method:'COURIER',locationLabel:'Тестовый город',eventId:null,destination:'DEMO_CITY',
  warehouseId:'point',currency:'RUB',goodsMinor:270000,feeMinor:29000,totalMinor:299000}});
 expect(tx.marketStockMovement.create).toHaveBeenCalledTimes(2);
 tx.marketOrder.findUnique.mockResolvedValue(order);
 await expect(service.reserve(actor,{...quotedCourier,expectedReceivingTotalMinor:1})).resolves.toMatchObject({id:order.id});
 expect(tx.marketOrder.create).toHaveBeenCalledTimes(1);expect(tx.marketStockMovement.create).toHaveBeenCalledTimes(2);
});
test('earlier client can still reserve courier without silently assuming a destination or opening payment',async()=>{
 const {tx,service}=fixture();activateCourier();
 await service.reserve(actor,{...post,receivingMethod:'COURIER'});
 expect((tx.marketOrder.create.mock.calls[0][0] as any).data).not.toHaveProperty('checkout');
});
test('stale total, compensating unit price changes, or an incomplete quote never create a reserve',async()=>{
 const {tx,service}=fixture();activateCourier();
 await expect(service.reserve(actor,{...quotedCourier,expectedReceivingTotalMinor:319000}))
  .rejects.toMatchObject({status:409,response:{statusCode:409,code:'MARKET_DELIVERY_QUOTE_CHANGED'}});
 const a=inventory('a'),b=inventory('b');
 tx.marketInventory.findMany.mockResolvedValueOnce([{...a,sku:{...a.sku,priceMinor:91000}},{...b,sku:{...b.sku,priceMinor:88000}}]);
 await expect(service.reserve(actor,quotedCourier)).rejects.toMatchObject({status:409,response:{code:'MARKET_DELIVERY_QUOTE_CHANGED'}});
 for(const input of [{...quotedCourier,receivingDestination:undefined},{...quotedCourier,expectedReceivingTotalMinor:undefined},
  {...quotedCourier,receivingMethod:'PICKUP'},{...quotedCourier,receivingDestination:'somewhere'},
  {...quotedCourier,items:post.items},{...quotedCourier,receivingDestination:null}]){
  await expect(service.reserve(actor,input as any)).rejects.toMatchObject({status:400});
 }
 expect(tx.marketOrder.create).not.toHaveBeenCalled();expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('manual cancellation does not release a hold with unresolved provider payment, even without the provider UI flag',async()=>{
 const {tx,service}=fixture();tx.marketOrder.findFirst.mockResolvedValueOnce({...order,providerTestAttempt:{state:'SUBMITTED'}});
 await expect(service.cancel(actor,'order1')).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketOrder.updateMany).not.toHaveBeenCalled();expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});

test('non-UTC DB connection cannot create a hold or move stock, and an existing owner receipt is still readable',async()=>{
 const {service,tx}=fixture();
 tx.$clockRows.mockResolvedValue([{zone:'Asia/Yekaterinburg'}]);
 await expect(service.reserve(actor,post)).rejects.toMatchObject({status:503,response:{code:'MARKET_RESERVATION_CLOCK_UNAVAILABLE'}});
 expect(tx.marketOrder.create).not.toHaveBeenCalled();expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
 tx.marketOrder.findUnique.mockResolvedValueOnce(order);
 await expect(service.reserve(actor,post)).resolves.toMatchObject({id:order.id});
 expect(tx.marketOrder.create).not.toHaveBeenCalled();expect(tx.$clockRows).toHaveBeenCalledTimes(1);
});


test('expiry locks and keeps a hold if provider payment starts after sweep selection',async()=>{
 const {tx,service}=fixture();const expired=new Date('2020-12-01T00:00:00Z');
 tx.marketOrder.findMany.mockResolvedValueOnce([{id:order.id,expiresAt:expired}]);
 tx.marketOrder.findFirst.mockResolvedValueOnce({...order,expiresAt:expired,providerTestAttempt:{state:'SUCCEEDED'},lines:[{inventoryId:'inv-a',quantity:1,inventory:{skuId:'a'}}]});
 await service.expireDue();
 expect(tx.marketOrder.updateMany).not.toHaveBeenCalled();
 expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
 expect(tx.$queryRaw).toHaveBeenCalledWith(expect.arrayContaining(['SELECT id FROM "MarketOrder" WHERE id=',' FOR UPDATE']),order.id);
});

test.each(['KZ','INT'])('foreign series %s cannot create stock hold even when CMS and sandbox agree',async(series)=>{
 const {tx,service}=fixture();configureEvent(tx);
 tx.$stageRows.mockImplementation(async(statement:string)=>statement.includes('JOIN "Season" s')&&statement.includes('"seriesCode" IS NULL')&&statement.includes('"seriesCode"=\'RU\'')&&series!=='RU'?[]:[{id:'published-event'}]);
 await expect(service.reserve(actor,eventReserve)).rejects.toMatchObject({response:{code:'MARKET_RECEIVING_UNAVAILABLE'}});
 expect(tx.marketInventory.findMany).not.toHaveBeenCalled();expect(tx.marketOrder.create).not.toHaveBeenCalled();expect(tx.marketStockMovement.create).not.toHaveBeenCalled();
});
