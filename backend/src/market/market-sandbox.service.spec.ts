import {jest} from '@jest/globals';
import {ConflictException,NotFoundException} from '@nestjs/common';
import {MarketSandboxService} from './market-sandbox.service';

const actor={sub:'buyer',role:'PARTICIPANT'} as const;
const order={id:'order',warehouseId:'wh',state:'HELD',totalMinor:170000,currency:'RUB',expiresAt:new Date('2099-12-13'),
 warehouse:{id:'wh',name:'Тестовая точка'},checkout:{id:'checkout',version:1,totalMinor:199000,currency:'RUB'}};
const event={id:'event-one',outcome:'APPROVED',totalMinor:199000,currency:'RUB',createdAt:new Date()};
const payment={requestKey:'d832d2f3-9a7e-473f-9120-2676c9c776ad',version:1,confirmed:true,status:'APPROVE',totalMinor:199000,currency:'RUB'} as const;
function fixture(){
 const tx={
  $executeRaw:jest.fn<any>().mockResolvedValue(0),
  siteSettings:{findUnique:jest.fn<any>().mockResolvedValue(null)},
  $queryRaw:jest.fn<any>().mockResolvedValue([{id:'order'}]),
  stage:{findFirst:jest.fn<any>().mockResolvedValue({id:'s',name:'Тестовый этап'})},
  marketOrder:{findFirst:jest.fn<any>().mockResolvedValue(order),updateMany:jest.fn<any>().mockResolvedValue({count:1})},
  marketCommercialPayment:{findFirst:jest.fn<any>().mockResolvedValue(null)},
  marketSandboxCheckout:{upsert:jest.fn<any>().mockResolvedValue({id:'checkout',version:1,method:'COURIER',totalMinor:199000})},
  marketSandboxPaymentEvent:{findUnique:jest.fn<any>().mockResolvedValue(null),create:jest.fn<any>().mockResolvedValue(event)},
 };
 const db={...tx,$transaction:jest.fn<any>().mockImplementation(async run=>run(tx))};
 return {tx,service:new MarketSandboxService(db as any)};
}
beforeEach(()=>{
 process.env.USD_MARKET_PILOT_ENABLED='true';process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='true';
 process.env.USD_SYNTHETIC_CANDIDATE='true';process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID='s';
});
afterEach(()=>{
 for(const key of ['USD_MARKET_PILOT_ENABLED','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID','USD_VENUE_LAN_MODE'])delete process.env[key];
});

test('plan freezes shipping method and the pre-confirmed total inside the buyer transaction',async()=>{
 const {tx,service}=fixture();
 await expect(service.plan(actor,'order',{method:'COURIER',destination:'DEMO_CITY',expectedTotalMinor:199000})).resolves.toMatchObject({method:'COURIER'});
 expect(tx.marketSandboxCheckout.upsert).toHaveBeenCalledWith(expect.objectContaining({where:{orderId:'order'},
  create:expect.objectContaining({orderId:'order',feeMinor:29000,goodsMinor:170000,totalMinor:199000,destination:'DEMO_CITY'})}));
});

test('wrong quote or a foreign order cannot change checkout details',async()=>{
 const {tx,service}=fixture();
 await expect(service.plan(actor,'order',{method:'PICKUP',expectedTotalMinor:1})).rejects.toBeInstanceOf(ConflictException);
 tx.$queryRaw.mockResolvedValueOnce([]);
 await expect(service.plan({sub:'other',role:'PARTICIPANT'},'order',{method:'PICKUP',expectedTotalMinor:170000}))
  .rejects.toBeInstanceOf(NotFoundException);
 expect(tx.marketSandboxCheckout.upsert).not.toHaveBeenCalled();
});

test('only approved test payment moves order once; duplicate approval returns receipt without touching stock',async()=>{
 const {tx,service}=fixture();
 await expect(service.simulate(actor,'order',payment)).resolves.toMatchObject({outcome:'APPROVED'});
 expect(tx.marketOrder.updateMany).toHaveBeenCalledWith(expect.objectContaining({
  where:expect.objectContaining({id:'order',userId:'buyer',state:'HELD',expiresAt:{gt:expect.any(Date)}}),
  data:{state:'TEST_PAID'},
 }));
 tx.marketSandboxPaymentEvent.findUnique.mockResolvedValueOnce(event);
 await expect(service.simulate(actor,'order',payment)).resolves.toMatchObject({outcome:'APPROVED'});
 expect(tx.marketOrder.updateMany).toHaveBeenCalledTimes(1);
 expect(tx.marketSandboxPaymentEvent.create).toHaveBeenCalledTimes(1);
});

test('losing expiry race cannot create an approved event',async()=>{
 const {tx,service}=fixture();
 tx.marketOrder.updateMany.mockResolvedValueOnce({count:0});
 await expect(service.simulate(actor,'order',payment)).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketSandboxPaymentEvent.create).not.toHaveBeenCalled();
});

test('forced storefront pause rejects new payment and plan, but never repeats an approved receipt',async()=>{
 const {tx,service}=fixture();
 tx.siteSettings.findUnique.mockResolvedValue({market:{storefrontPaused:true}});
 await expect(service.plan(actor,'order',{method:'PICKUP',expectedTotalMinor:170000})).rejects.toBeInstanceOf(ConflictException);
 await expect(service.simulate(actor,'order',payment)).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketSandboxPaymentEvent.create).not.toHaveBeenCalled();
 expect(tx.marketSandboxCheckout.upsert).not.toHaveBeenCalled();
 tx.marketSandboxPaymentEvent.findUnique.mockResolvedValueOnce(event);
 await expect(service.simulate(actor,'order',payment)).resolves.toMatchObject({id:event.id});
});

test('checkout offers the configured stage only at its warehouse; explicit off does not fall back',async()=>{
 const {tx,service}=fixture();
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickup:{stageId:'configured',warehouseId:'wh'}}});
 tx.stage.findFirst.mockResolvedValue({id:'configured',name:'Кубок USD'});
 const choice=await service.choices(actor,'order');
 expect(choice.options).toContainEqual(expect.objectContaining({method:'EVENT',eventId:'configured',locationLabel:'Кубок USD'}));
 expect(tx.stage.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({where:expect.objectContaining({id:'configured',status:{in:['PUBLISHED']}})}));
 await expect(service.plan(actor,'order',{method:'EVENT',expectedTotalMinor:170000,expectedEventId:'previous'})).rejects.toBeInstanceOf(ConflictException);
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickup:{stageId:'configured',warehouseId:'elsewhere'}}});
 expect((await service.choices(actor,'order')).options.map(x=>x.method)).not.toContain('EVENT');
 await expect(service.plan(actor,'order',{method:'EVENT',expectedTotalMinor:170000})).rejects.toBeInstanceOf(NotFoundException);
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickup:null}});
 expect((await service.choices(actor,'order')).options.map(x=>x.method)).not.toContain('EVENT');
 expect(tx.marketSandboxCheckout.upsert).not.toHaveBeenCalled();
});

test('moving event pickup blocks a new payment on an old plan but does not erase the existing receipt',async()=>{
 const {tx,service}=fixture();
 tx.marketOrder.findFirst.mockResolvedValue({...order,checkout:{...order.checkout,method:'EVENT',eventId:'old'}});
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickup:{stageId:'new',warehouseId:'wh'}}});
 tx.stage.findFirst.mockResolvedValue({id:'new',name:'Новый этап'});
 await expect(service.simulate(actor,'order',payment)).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketOrder.updateMany).not.toHaveBeenCalled();
 tx.marketSandboxPaymentEvent.findUnique.mockResolvedValueOnce(event);
 await expect(service.simulate(actor,'order',payment)).resolves.toMatchObject({id:event.id});
});

test('a provider attempt excludes the legacy simulator on the same order',async()=>{
 const {tx,service}=fixture();
 tx.marketCommercialPayment.findFirst.mockResolvedValue({id:'provider-attempt'});
 await expect(service.choices(actor,'order')).resolves.toMatchObject({enabled:false,options:[]});
 await expect(service.plan(actor,'order',{method:'PICKUP',expectedTotalMinor:170000})).rejects.toBeInstanceOf(ConflictException);
 await expect(service.simulate(actor,'order',payment)).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketSandboxCheckout.upsert).not.toHaveBeenCalled();
 expect(tx.marketSandboxPaymentEvent.create).not.toHaveBeenCalled();
});

test('confirmed pickup-point delivery cannot fall through to the legacy simulator',async()=>{
 const {tx,service}=fixture();
 tx.marketOrder.findFirst.mockResolvedValue({...order,deliveryPreview:{snapshot:{
  revision:'quote-one',goodsMinor:170000,destination:{pointCode:'PREVIEW-NORTH'},confirmedAt:'2026-12-15T10:00:00Z',
 }}});
 expect(await service.choices(actor,'order')).toMatchObject({enabled:false,options:[]});
 await expect(service.plan(actor,'order',{method:'PICKUP',expectedTotalMinor:170000})).rejects.toThrow('выбор доставки');
 await expect(service.simulate(actor,'order',payment)).rejects.toThrow('выбор доставки');
 expect(tx.marketSandboxCheckout.upsert).not.toHaveBeenCalled();
 expect(tx.marketSandboxPaymentEvent.create).not.toHaveBeenCalled();
});

test('multiple configured stages at the same warehouse require the exact chosen event',async()=>{
 const {tx,service}=fixture();
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickups:[
  {stageId:'first',warehouseId:'wh'},{stageId:'second',warehouseId:'wh'},{stageId:'remote',warehouseId:'other'},
 ]}});
 tx.stage.findFirst.mockImplementation(async ({where}:any)=>({id:where.id,name:where.id}));
 const choices=await service.choices(actor,'order');
 expect(choices.options.filter(x=>x.method==='EVENT').map(x=>x.eventId)).toEqual(['first','second']);
 await expect(service.plan(actor,'order',{method:'EVENT',expectedTotalMinor:170000})).rejects.toBeInstanceOf(ConflictException);
 await expect(service.plan(actor,'order',{method:'EVENT',expectedEventId:'remote',expectedTotalMinor:170000})).rejects.toBeInstanceOf(ConflictException);
 await service.plan(actor,'order',{method:'EVENT',expectedEventId:'second',expectedTotalMinor:170000});
 expect(tx.marketSandboxCheckout.upsert).toHaveBeenCalledWith(expect.objectContaining({
  create:expect.objectContaining({eventId:'second',warehouseId:'wh'}),
 }));
});

test('the frozen stage must still be allowed at the same pickup point before a new simulated payment',async()=>{
 const {tx,service}=fixture();
 tx.marketOrder.findFirst.mockResolvedValue({...order,checkout:{...order.checkout,method:'EVENT',eventId:'second'}});
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickups:[{stageId:'first',warehouseId:'wh'},{stageId:'second',warehouseId:'other'}]}});
 tx.stage.findFirst.mockImplementation(async ({where}:any)=>({id:where.id,name:where.id}));
 await expect(service.simulate(actor,'order',payment)).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketOrder.updateMany).not.toHaveBeenCalled();
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickups:[],eventPickup:{stageId:'second',warehouseId:'wh'}}});
 expect((await service.choices(actor,'order')).options.map(x=>x.method)).not.toContain('EVENT');
 await expect(service.simulate(actor,'order',payment)).rejects.toBeInstanceOf(ConflictException);
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickups:[{stageId:'second',warehouseId:'wh'}]}});
 await expect(service.simulate(actor,'order',payment)).resolves.toMatchObject({outcome:'APPROVED'});
});
