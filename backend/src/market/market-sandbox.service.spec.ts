import {jest} from '@jest/globals';
import {ConflictException,NotFoundException} from '@nestjs/common';
import {MarketSandboxService} from './market-sandbox.service';
import {MarketDeskService} from './market-desk.service';

const actor={sub:'buyer',role:'PARTICIPANT'} as const;
const order={id:'order',warehouseId:'wh',state:'HELD',totalMinor:170000,currency:'RUB',expiresAt:new Date('2099-12-13'),
 warehouse:{id:'wh',name:'Тестовая точка'},checkout:{id:'checkout',version:1,totalMinor:199000,currency:'RUB'}};
const event={id:'event-one',outcome:'APPROVED',totalMinor:199000,currency:'RUB',createdAt:new Date()};
const payment={requestKey:'d832d2f3-9a7e-473f-9120-2676c9c776ad',version:1,confirmed:true,status:'APPROVE',totalMinor:199000,currency:'RUB'} as const;
function fixture(){
 const tx={
  marketProviderTestAttempt:{findUnique:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue(null)},
  $executeRaw:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue(0),
  siteSettings:{findUnique:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue(null)},
  $queryRaw:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue([{id:'order'}]),
  stage:{findFirst:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({id:'s',name:'Тестовый этап'})},
  marketOrder:{findFirst:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue(order),updateMany:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({count:1})},
  marketSandboxCheckout:{upsert:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({id:'checkout',version:1,method:'COURIER',totalMinor:199000})},
  marketSandboxPaymentEvent:{findUnique:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue(null),create:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue(event)},
 };
 const db={...tx,$transaction:jest.fn<(...args:any[])=>Promise<any>>().mockImplementation(async run=>run(tx))};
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
 process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID='configured';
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
 process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID='new';
 const {tx,service}=fixture();
 tx.marketOrder.findFirst.mockResolvedValue({...order,checkout:{...order.checkout,method:'EVENT',eventId:'old'}});
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickup:{stageId:'new',warehouseId:'wh'}}});
 tx.stage.findFirst.mockResolvedValue({id:'new',name:'Новый этап'});
 await expect(service.simulate(actor,'order',payment)).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketOrder.updateMany).not.toHaveBeenCalled();
 tx.marketSandboxPaymentEvent.findUnique.mockResolvedValueOnce(event);
 await expect(service.simulate(actor,'order',payment)).resolves.toMatchObject({id:event.id});
});

test.each([undefined,'other'])('desk stage %s cannot quote or simulate the configured event; replay remains read-only',async active=>{
 const {tx,service}=fixture();
 if(active)process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID=active;
 else delete process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID;
 tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickup:{stageId:'configured',warehouseId:'wh'}}});
 tx.marketOrder.findFirst.mockResolvedValue({...order,checkout:{...order.checkout,method:'EVENT',eventId:'configured'}});
 tx.stage.findFirst.mockResolvedValue({id:'configured',name:'Кубок USD'});
 expect((await service.choices(actor,'order')).options.map(x=>x.method)).toEqual(['PICKUP','COURIER','COURIER']);
 await expect(service.plan(actor,'order',{method:'EVENT',expectedEventId:'configured',expectedTotalMinor:170000})).rejects.toBeInstanceOf(NotFoundException);
 await expect(service.simulate(actor,'order',payment)).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketSandboxCheckout.upsert).not.toHaveBeenCalled();
 expect(tx.marketOrder.updateMany).not.toHaveBeenCalled();expect(tx.marketSandboxPaymentEvent.create).not.toHaveBeenCalled();
 tx.marketSandboxPaymentEvent.findUnique.mockResolvedValueOnce(event);
 await expect(service.simulate(actor,'order',payment)).resolves.toMatchObject({id:event.id});
});

test('admin options mark only published rows accepted by the test desk without exposing its configuration',async()=>{
 const rows=[
  {id:'other',name:'Открытие',city:'Тюмень',date:new Date('2097-01-03')},
  {id:'s',name:'Финал',city:'Тюмень',date:new Date('2097-03-10')},
 ];
 const warehouses=[{id:'wh',name:'Склад'}];
 const db={
  stage:{findMany:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue(rows)},
  marketWarehouse:{findMany:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue(warehouses)},
 };
 const service=new MarketSandboxService(db as any);
 const expected=(eligible:boolean)=>({stages:[{...rows[0],sandboxEligible:false},{...rows[1],sandboxEligible:eligible}],warehouses});
 await expect(service.pickupSettingsOptions()).resolves.toEqual(expected(true));
 expect(db.stage.findMany).toHaveBeenCalledWith(expect.objectContaining({
  where:{season:{OR:[{seriesCode:'RU'},{seriesCode:null}]},isDeleted:false,status:{in:['PUBLISHED']}},
  select:{id:true,name:true,city:true,date:true},take:100,
 }));
 expect(db.marketWarehouse.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{isActive:true}}));
 process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID='not-in-list';
 await expect(service.pickupSettingsOptions()).resolves.toEqual(expected(false));
 process.env.USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID='s';
 process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='false';
 await expect(service.pickupSettingsOptions()).resolves.toEqual(expected(false));
 process.env.USD_MARKET_SANDBOX_CHECKOUT_ENABLED='true';
 process.env.USD_VENUE_LAN_MODE='true';
 await expect(service.pickupSettingsOptions()).resolves.toEqual(expected(false));
});

test('turning off the Market module stops a stale buyer tab before any order lookup or payment attempt',async()=>{
 const {tx,service}=fixture();
 let open=true;
 tx.$executeRaw.mockImplementation(async (parts:TemplateStringsArray)=>{
  expect(parts.join('?')).toContain("pg_advisory_xact_lock_shared(hashtext('usd-site-settings'))");
  open=false;return 0;
 });
 tx.siteSettings.findUnique.mockImplementation(async()=>({navigation:{featureControls:{marketPilot:open}}}));
 await expect(service.plan(actor,'order',{method:'PICKUP',expectedTotalMinor:170000})).rejects.toBeInstanceOf(NotFoundException);
 await expect(service.simulate(actor,'order',payment)).rejects.toBeInstanceOf(NotFoundException);
 await expect(service.choices(actor,'order')).resolves.toMatchObject({enabled:false,options:[],plan:null});
 expect(tx.$queryRaw).not.toHaveBeenCalled();expect(tx.marketOrder.findFirst).not.toHaveBeenCalled();
 expect(tx.marketSandboxCheckout.upsert).not.toHaveBeenCalled();expect(tx.marketSandboxPaymentEvent.create).not.toHaveBeenCalled();
});

test('provider test order cannot be simulated or repriced',async()=>{
 const {tx,service}=fixture();tx.marketProviderTestAttempt.findUnique.mockResolvedValue({id:'bound'});
 await expect(service.plan(actor,'order',{method:'COURIER',destination:'DEMO_CITY',expectedTotalMinor:199000})).rejects.toBeInstanceOf(ConflictException);
 await expect(service.simulate(actor,'order',payment)).rejects.toBeInstanceOf(ConflictException);
 expect(tx.marketSandboxCheckout.upsert).not.toHaveBeenCalled();expect(tx.marketOrder.updateMany).not.toHaveBeenCalled();
});
test('closed storefront still advertises owner test capability for existing-attempt lookup; normal deployments never advertise it',async()=>{
 const {tx,service}=fixture();tx.siteSettings.findUnique.mockResolvedValue({market:{storefrontPaused:true}});
 expect(await service.choices(actor,'order')).not.toHaveProperty('providerTest');
 process.env.USD_MARKET_YOOKASSA_TEST_ENABLED='true';try{expect(await service.choices(actor,'order')).toMatchObject({enabled:false,providerTest:true});}finally{delete process.env.USD_MARKET_YOOKASSA_TEST_ENABLED;}
});

test('EVENT plan takes stage row SHARE before locking order, retains legacy completed fallback and existing checkout shape',async()=>{
 const {tx,service}=fixture();const seen:string[]=[];
 tx.$queryRaw.mockImplementation(async (sql:TemplateStringsArray,...values:unknown[])=>{const query=sql.join('?');if(query.includes('FROM "Stage"')){seen.push('stage');expect(query).toContain('FOR SHARE OF g');expect(query).toContain("g.status='COMPLETED'");expect(values).toContain(true);return [{id:'s',name:'Тестовый этап'}]}if(query.includes('FROM "MarketOrder"'))seen.push('order');return [{id:'order'}]});
 await service.plan(actor,'order',{method:'EVENT',expectedEventId:'s',expectedTotalMinor:170000});expect(seen).toEqual(['stage','order']);expect(tx.marketSandboxCheckout.upsert).toHaveBeenCalledWith(expect.objectContaining({create:expect.objectContaining({method:'EVENT',eventId:'s',totalMinor:170000})}));expect(tx.stage.findFirst).not.toHaveBeenCalled();
});
test('EVENT preview uses ordinary read but an unavailable locked stage cannot create a stale plan',async()=>{
 const {tx,service}=fixture();tx.stage.findFirst.mockResolvedValue({id:'s',name:'Тестовый этап'});
 expect((await service.choices(actor,'order')).options).toContainEqual(expect.objectContaining({method:'EVENT',eventId:'s'}));
 expect(tx.$queryRaw.mock.calls.some((args:any[])=>String(args[0]).includes('FROM "Stage"'))).toBe(false);
 tx.$queryRaw.mockImplementation(async(sql:TemplateStringsArray)=>sql.join('?').includes('FROM "Stage"')?[]:[{id:'order'}]);
 await expect(service.plan(actor,'order',{method:'EVENT',expectedEventId:'s',expectedTotalMinor:170000})).rejects.toBeInstanceOf(NotFoundException);expect(tx.marketSandboxCheckout.upsert).not.toHaveBeenCalled();
});
test('configured EVENT write uses PUBLISHED only; warehouse recheck refuses stale preflight',async()=>{
 const {tx,service}=fixture();tx.siteSettings.findUnique.mockResolvedValue({market:{eventPickup:{stageId:'s',warehouseId:'wh'}}});
 tx.$queryRaw.mockImplementation(async(sql:TemplateStringsArray,...values:unknown[])=>{if(sql.join('?').includes('FROM "Stage"')){expect(values).toContain(false);return [{id:'s',name:'Тестовый этап'}]}return [{id:'order'}]});
 tx.marketOrder.findFirst.mockResolvedValueOnce(order).mockResolvedValueOnce({...order,warehouse:{id:'other',name:'Other'},warehouseId:'other'});
 await expect(service.plan(actor,'order',{method:'EVENT',expectedEventId:'s',expectedTotalMinor:170000})).rejects.toBeInstanceOf(ConflictException);expect(tx.marketSandboxCheckout.upsert).not.toHaveBeenCalled();
});
test('EVENT desk grant locks stage SHARE and declines when stage unavailable, unlike normal pickup',async()=>{
 const actor={sub:'admin',role:'ADMIN'} as const,events:string[]=[];
 const tx={user:{findFirst:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({id:'staff'})},marketWarehouse:{findFirst:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({id:'wh'})},stage:{findFirst:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({id:'s'})},$queryRaw:jest.fn<(...args:any[])=>Promise<any>>().mockImplementation(async(sql:TemplateStringsArray)=>{events.push('stage');expect(sql.join('?')).toContain('FOR SHARE OF g');return [{id:'s'}]}),marketIssueGrant:{upsert:jest.fn<(...args:any[])=>Promise<any>>().mockImplementation(async()=>{events.push('grant');return {id:'grant'}})},auditLog:{create:jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue({id:'audit'})}};
 const service=new MarketDeskService({$transaction:async(fn:any)=>fn(tx)} as any);
 await service.grant(actor,{email:'staff@example.invalid',warehouseId:'wh',method:'EVENT'});expect(events).toEqual(['stage','grant']);expect(tx.stage.findFirst).not.toHaveBeenCalled();tx.$queryRaw.mockResolvedValueOnce([]);await expect(service.grant(actor,{email:'staff@example.invalid',warehouseId:'wh',method:'EVENT'})).rejects.toBeInstanceOf(NotFoundException);expect(tx.marketIssueGrant.upsert).toHaveBeenCalledTimes(1);await service.grant(actor,{email:'staff@example.invalid',warehouseId:'wh',method:'PICKUP'});expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
});

test('EVENT preflight remains owner-scoped and never locks a stage for a foreign order',async()=>{const {tx,service}=fixture();tx.marketOrder.findFirst.mockResolvedValueOnce(null);await expect(service.plan({sub:'other',role:'PARTICIPANT'},'order',{method:'EVENT',expectedEventId:'s',expectedTotalMinor:170000})).rejects.toBeInstanceOf(NotFoundException);expect(tx.marketOrder.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'order',userId:'other'}}));expect(tx.$queryRaw.mock.calls.some((args:any[])=>String(args[0]).includes('FROM "Stage"'))).toBe(false);expect(tx.marketSandboxCheckout.upsert).not.toHaveBeenCalled();});
