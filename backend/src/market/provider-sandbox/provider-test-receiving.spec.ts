import {jest} from '@jest/globals';
import {MarketProviderTestService} from './provider-test.service';
import type {PrismaService} from '../../prisma/prisma.service';

type Method='PICKUP'|'EVENT'|'COURIER';
const key='a4633588-91fe-4820-80d5-107c568b7d46';
const env={NODE_ENV:'test',USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true',USD_MARKET_YOOKASSA_TEST_ENABLED:'true',USD_MARKET_STOCK_OPERATIONS_ENABLED:'false',USD_VENUE_LAN_MODE:'false',USD_CDEK_ORDER_PREVIEW:'false',USD_MARKET_SYNTHETIC_PICKUP_STAGE_ID:'stage',USD_YK_TEST_RETURN_ORIGIN:'https://synthetic.example.invalid',CORS_ORIGINS:'https://synthetic.example.invalid',USD_YK_TEST_SHOP_ID:'123456',USD_YK_TEST_SECRET:'test_synthetic_dummy',USD_YK_TEST_TAX_SYSTEM:'1',USD_YK_TEST_VAT:'1',USD_YK_TEST_RECEIPT_EMAIL:'qa@example.invalid'};
const saved=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
const mock=(result:unknown)=>jest.fn<(...args:any[])=>Promise<any>>().mockResolvedValue(result);
function order(method:Method='PICKUP',receivingMethod:Method|null=method,receivingStageId:string|null=receivingMethod==='EVENT'?'stage':null,eventId:string|null=method==='EVENT'?'stage':null){
 const goodsMinor=10000,feeMinor=method==='COURIER'?29000:0;
 return {id:'order',state:'HELD',currency:'RUB',totalMinor:goodsMinor,warehouseId:'wh',warehouse:{isActive:true},receivingMethod,receivingStageId,
 checkout:{id:'checkout',orderId:'order',warehouseId:'wh',version:1,method,eventId,destination:method==='COURIER'?'DEMO_CITY':null,locationLabel:'Synthetic',goodsMinor,feeMinor,totalMinor:goodsMinor+feeMinor,currency:'RUB',events:[]},
 lines:[{quantity:1,priceMinor:goodsMinor,subtotalMinor:goodsMinor,inventory:{skuId:'sku'}}]};
}
function fixture(current=order()){
 const tx={
  marketOrder:{findFirst:mock(current)},marketProviderTestAttempt:{findUnique:mock(null),create:jest.fn<(...args:any[])=>Promise<any>>().mockImplementation(async({data})=>({...data,state:'DISPATCHING',fiscalState:'UNVERIFIED'}))},
  $executeRaw:mock(0),$queryRaw:jest.fn<(...args:any[])=>Promise<any>>().mockImplementation(async(sql:TemplateStringsArray)=>sql.join('?').includes('FROM "Stage"')?[{id:'stage',name:'Synthetic stage'}]:[{id:'order',eligible:true,expiryMs:4070000000000n,nowMs:1000n}]),
  siteSettings:{findUnique:mock({navigation:{featureControls:{marketPilot:true}},market:{paymentProvider:'YOOKASSA',eventPickup:{stageId:'stage',warehouseId:'wh'}}})},
  stage:{findFirst:mock({id:'stage',name:'Synthetic stage'})},marketCommercialOrder:{findFirst:mock(null)},
 };
 const db={$transaction:jest.fn<(...args:any[])=>Promise<any>>().mockImplementation(async fn=>fn(tx)),marketOrder:{findFirst:mock(current)},marketProviderTestAttempt:{findUnique:mock(null)}};
 return {service:new MarketProviderTestService(db as unknown as PrismaService),db,tx};
}
const fakeFetch=jest.spyOn(globalThis,'fetch');
beforeEach(()=>{
 Object.assign(process.env,env);
 fakeFetch.mockReset();
 // This never forwards a network request. Only the harmless local attestation
 // response is simulated; a payment POST is caught and recorded as uncertain.
 fakeFetch.mockImplementation(async(input,options)=>{
  if(String(input).endsWith('/v3/me')&&options?.method==='GET')return new Response(JSON.stringify({test:true,account_id:'123456',status:'enabled',fiscalization:{enabled:true,provider:'yoo_receipt'}}),{status:200});
  throw Error('Synthetic test: no provider operation sent');
 });
});
afterEach(()=>{for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v}});
afterAll(()=>fakeFetch.mockRestore());
const rejected=[order('EVENT','PICKUP'),order('EVENT','EVENT','other'),order('PICKUP','EVENT','stage'),order('COURIER','PICKUP'),order('PICKUP',null),order('EVENT','EVENT',null,null),order('PICKUP','PICKUP','stage','stage')];
it.each(rejected)('does not advertise or start a provider attempt that fulfillment would reject: $receivingMethod/$checkout.method',async row=>{
 const {service,db,tx}=fixture(row);
 await expect(service.availability('buyer','order')).resolves.toEqual({available:false,existing:false});
 await expect(service.start('buyer','order',1,key)).rejects.toMatchObject({status:409});
 expect(tx.marketOrder.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'order',userId:'buyer'},select:expect.objectContaining({receivingMethod:true,receivingStageId:true})}));
 expect(db.marketOrder.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'order',userId:'buyer'},select:expect.objectContaining({receivingMethod:true,receivingStageId:true,checkout:{select:{method:true,eventId:true}}})}));
 expect(tx.marketProviderTestAttempt.create).not.toHaveBeenCalled();expect(fakeFetch).not.toHaveBeenCalled();
});
it.each(['PICKUP','COURIER','EVENT'] as const)('preserves approved %s quote through synthetic availability and admission without real provider contact',async method=>{
 const {service,tx}=fixture(order(method));
 await expect(service.availability('buyer','order')).resolves.toEqual({available:true,existing:false});expect(fakeFetch).not.toHaveBeenCalled();
 await expect(service.start('buyer','order',1,key)).resolves.toMatchObject({test:true,orderId:'order'});
 expect(tx.marketProviderTestAttempt.create).toHaveBeenCalledTimes(1);expect(fakeFetch.mock.calls.map(([,init])=>init?.method)).toEqual(['GET','POST']);
});
it('rechecks the actual locked order after a previously approved preflight and never creates a mismatched attempt',async()=>{
 const {service,tx}=fixture(order('PICKUP'));
 tx.marketOrder.findFirst.mockResolvedValueOnce(order('PICKUP','COURIER'));
 await expect(service.start('buyer','order',1,key)).rejects.toMatchObject({status:409});
 expect(tx.marketProviderTestAttempt.create).not.toHaveBeenCalled();expect(fakeFetch.mock.calls.map(([,init])=>init?.method)).toEqual(['GET']);
});
it('existing mismatched attempt remains readable and exact replay does not reach provider or create another',async()=>{
 const {service,db,tx}=fixture(order('EVENT','PICKUP'));
 db.marketProviderTestAttempt.findUnique.mockResolvedValueOnce({id:'existing',ownerId:'buyer',orderId:'order',requestKey:key,quoteVersion:1,state:'PENDING',fiscalState:'UNVERIFIED'});
 await expect(service.start('buyer','order',1,key)).resolves.toMatchObject({test:true,state:'PENDING',orderId:'order'});
 expect(fakeFetch).not.toHaveBeenCalled();expect(tx.marketProviderTestAttempt.create).not.toHaveBeenCalled();
});

it('synthetic provider remains unavailable in production before any database or network work',async()=>{
 process.env.NODE_ENV='production';const {service,db,tx}=fixture(order());
 await expect(service.availability('buyer','order')).rejects.toMatchObject({status:404});
 await expect(service.start('buyer','order',1,key)).rejects.toMatchObject({status:404});
 expect(db.$transaction).not.toHaveBeenCalled();expect(db.marketOrder.findFirst).not.toHaveBeenCalled();expect(tx.marketProviderTestAttempt.create).not.toHaveBeenCalled();expect(fakeFetch).not.toHaveBeenCalled();
});
