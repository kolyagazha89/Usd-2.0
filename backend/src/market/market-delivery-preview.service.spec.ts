import {jest} from '@jest/globals';
import {MarketCdekSandbox} from './market-cdek';
import {MarketDeliveryPreviewService,marketDeliveryPreviewEnabled} from './market-delivery-preview.service';
const env={USD_MARKET_PILOT_ENABLED:'true',USD_SYNTHETIC_CANDIDATE:'true',USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true',USD_MARKET_DELIVERY_PREVIEW:'true'};
test('delivery fixture has a separate flag and cannot run in LAN mode',()=>{
 expect(marketDeliveryPreviewEnabled({})).toBe(false);
 expect(marketDeliveryPreviewEnabled(env)).toBe(true);
 expect(marketDeliveryPreviewEnabled({...env,USD_MARKET_DELIVERY_PREVIEW:'false'})).toBe(false);
 expect(marketDeliveryPreviewEnabled({...env,USD_VENUE_LAN_MODE:'true'})).toBe(false);
});
const buyer={sub:'buyer',role:'PARTICIPANT'} as never;
function fixture(){
 let snapshot:unknown=null;
 const setup={deliverySetup:{originCityCode:270,packages:[{skuCode:'MERCH-M',weightGrams:650,lengthCm:30,widthCm:20,heightCm:10}]}};
 const order={id:'fixture',state:'HELD',expiresAt:new Date('2026-12-15T08:38:00Z'),totalMinor:100000,currency:'RUB',warehouse:{isActive:true},
  checkout:null,commercialPayments:[],lines:[{skuCode:'MERCH-M',quantity:1}],
 };
 const locked=jest.fn<any>().mockResolvedValue([{id:'fixture'}]);
 const save=jest.fn<any>().mockImplementation(async ({update})=>{snapshot=update.snapshot});
 const tx={
  $executeRaw:jest.fn<any>(),$queryRaw:locked,
  siteSettings:{findUnique:jest.fn<any>().mockResolvedValue({market:setup})},
  marketOrder:{findUniqueOrThrow:jest.fn<any>().mockImplementation(async()=>({...order,deliveryPreview:snapshot?{snapshot}:null}))},
  marketDeliveryPreview:{upsert:save,deleteMany:jest.fn<any>().mockImplementation(async()=>{snapshot=null;return {count:1}})},
 };
 let inTx=false;
 const db={$transaction:async(fn:any)=>{inTx=true;try{return await fn(tx)}finally{inTx=false}},siteSettings:{findUnique:jest.fn<any>().mockResolvedValue({navigation:{featureControls:{marketPilot:true}}})}};
 return {service:new MarketDeliveryPreviewService(db as never),setup,order,locked,save,inTx:()=>inTx};
}
beforeEach(()=>{
 jest.useFakeTimers().setSystemTime(new Date('2026-12-15T08:30:00Z'));
 jest.replaceProperty(process,'env',{...process.env,...env,USD_MARKET_PILOT_ENABLED:'true',USD_VENUE_LAN_MODE:'false'});
});
afterEach(()=>{jest.useRealTimers();jest.restoreAllMocks()});
test('selects only a directory point, persists server totals and reloads them without a write',async()=>{
 const {service,save}=fixture();
 const open=await service.view(buyer,'fixture');
 expect(open.points).toHaveLength(2);
 expect(open.quote).toBeNull();
 await expect(service.select(buyer,'fixture','UNKNOWN')).rejects.toThrow('пункт');
 expect(save).not.toHaveBeenCalled();
 const selected=await service.select(buyer,'fixture',open.points[0].pointCode);
 expect(selected.quote).toMatchObject({feeMinor:32000,totalMinor:132000,expiresAt:'2026-12-15T08:38:00.000Z'});
 expect((await service.view(buyer,'fixture')).quote).toEqual(selected.quote);
 expect(save).toHaveBeenCalledTimes(1);
});
test('unknown owner, pause, changed packaging or expired order cannot reuse the quote',async()=>{
 const {service,save,locked,setup,order}=fixture();
 locked.mockResolvedValueOnce([]);
 await expect(service.view(buyer,'fixture')).rejects.toThrow('Заказ не найден');
 const open=await service.view(buyer,'fixture');
 const point=open.points[0].pointCode;
 await service.select(buyer,'fixture',point);
 setup.deliverySetup.packages[0].weightGrams++;
 expect((await service.view(buyer,'fixture')).quote).toBeNull();
 Object.assign(setup,{storefrontPaused:true});
 await expect(service.select(buyer,'fixture',point)).rejects.toThrow('закрыт');
 Object.assign(setup,{storefrontPaused:false});
 jest.setSystemTime(order.expiresAt);
 expect((await service.view(buyer,'fixture')).points).toEqual([]);
 await expect(service.select(buyer,'fixture',point)).rejects.toThrow();
 expect(save).toHaveBeenCalledTimes(1);
});
test('confirmation binds the exact quoted version and amount and can be reverted without payment',async()=>{
 const {service,save}=fixture();
 const a=(await service.select(buyer,'fixture','PREVIEW-NORTH')).quote!;
 const b=(await service.select(buyer,'fixture','PREVIEW-SOUTH')).quote!;
 await expect(service.confirm(buyer,'fixture',a.revision,a.totalMinor)).rejects.toThrow('расчёт');
 await expect(service.confirm(buyer,'fixture',b.revision,b.totalMinor-1)).rejects.toThrow('сумм');
 const confirmed=await service.confirm(buyer,'fixture',b.revision,b.totalMinor);
 expect(confirmed.selection).toMatchObject({revision:b.revision,label:b.label,confirmed:true});
 expect((await service.view(buyer,'fixture')).selection).toEqual(confirmed.selection);
 expect((await service.confirm(buyer,'fixture',b.revision,b.totalMinor)).selection).toEqual(confirmed.selection);
 expect(save).toHaveBeenCalledTimes(3);
 await expect(service.select(buyer,'fixture','PREVIEW-NORTH')).rejects.toThrow('отмените');
 expect((await service.clear(buyer,'fixture',b.revision)).selection).toBeNull();
});
test('a stale confirmed choice must be removed before starting a new quote', async()=>{
 const {service,setup}=fixture();
 const quote=(await service.select(buyer,'fixture','PREVIEW-NORTH')).quote!;
 await service.confirm(buyer,'fixture',quote.revision,quote.totalMinor);
 setup.deliverySetup.packages[0].weightGrams++;
 const current=await service.view(buyer,'fixture');
 expect(current.quote).toBeNull();
 expect(current.selection).toMatchObject({revision:quote.revision,valid:false});
 await service.clear(buyer,'fixture',quote.revision);
 expect((await service.select(buyer,'fixture','PREVIEW-NORTH')).quote?.revision).not.toBe(quote.revision);
});

function eduSetup(){
 const f=fixture();
 Object.assign(f.setup.deliverySetup,{cdekTariffCode:136,cdekEduPoint:{cityCode:44,pointCode:'PVZ-44'}});
 Object.assign(process.env,{USD_MARKET_CDEK_EDU_PREVIEW:'true',USD_MARKET_CDEK_EDU_ACCOUNT:'public-fixture',USD_MARKET_CDEK_EDU_SECRET:'public-fixture'});
 const quote=jest.spyOn(MarketCdekSandbox.prototype,'quote').mockImplementation(async request=>{
  expect(f.inTx()).toBe(false);
  return {request:{...request,destination:{...request.destination,label:'Город, адрес ПВЗ'}},
   rate:{tariffCode:136,feeMinor:51000,currency:'RUB',minDays:8,maxDays:14,cityCode:44,pointCode:'PVZ-44'}};
 });
 return {...f,quote};
}
test('opt-in exposes a separate CDEK choice and saves only an authenticated carrier result',async()=>{
 const {service,quote}=eduSetup();
 expect((await service.view(buyer,'fixture')).points).toHaveLength(3);
 const response=await service.select(buyer,'fixture','PREVIEW-CDEK');
 expect(response.quote).toMatchObject({source:'CDEK_EDU',pointCode:'PREVIEW-CDEK',feeMinor:51000,totalMinor:151000,label:'Город, адрес ПВЗ'});
 expect(quote).toHaveBeenCalledWith(expect.objectContaining({originCityCode:270,cdekTariffCode:136}));
 const chosen=await service.confirm(buyer,'fixture',response.quote!.revision,151000);
 expect(chosen.selection).toMatchObject({source:'CDEK_EDU',confirmed:true});
 process.env.USD_MARKET_CDEK_EDU_PREVIEW='false';
 const closed=await service.view(buyer,'fixture');
 expect(closed.quote).toBeNull();
 expect(closed.selection?.valid).toBe(false);
});
test('setting revision and current choice are verified again after the network round trip',async()=>{
 const {service,setup,quote,save}=eduSetup();
 const answer=quote.getMockImplementation()!;
 quote.mockImplementationOnce(async input=>{
  const result=await answer(input);
  setup.deliverySetup.packages[0].weightGrams++;
  return result;
 });
 await expect(service.select(buyer,'fixture','PREVIEW-CDEK')).rejects.toThrow('изменил');
 expect(save).not.toHaveBeenCalled();
 quote.mockImplementationOnce(async input=>{
  const result=await answer(input);
  await service.select(buyer,'fixture','PREVIEW-SOUTH');
  return result;
 });
 await expect(service.select(buyer,'fixture','PREVIEW-CDEK')).rejects.toThrow('изменил');
 expect((await service.view(buyer,'fixture')).quote?.pointCode).toBe('PREVIEW-SOUTH');
});
test('missing credentials or a carrier failure cannot publish a synthetic price for CDEK',async()=>{
 const {service,quote,save}=eduSetup();
 process.env.USD_MARKET_CDEK_EDU_ACCOUNT='';
 await expect(service.select(buyer,'fixture','PREVIEW-CDEK')).rejects.toThrow('СДЭК');
 expect(quote).not.toHaveBeenCalled();
 process.env.USD_MARKET_CDEK_EDU_ACCOUNT='public-fixture';
 quote.mockRejectedValueOnce(new Error('carrier offline'));
 await expect(service.select(buyer,'fixture','PREVIEW-CDEK')).rejects.toThrow('carrier offline');
 expect(save).not.toHaveBeenCalled();
});
test('a late CDEK reply cannot replace an already confirmed point with the same revision',async()=>{
 const {service,quote}=eduSetup();
 const selected=(await service.select(buyer,'fixture','PREVIEW-SOUTH')).quote!;
 const answer=quote.getMockImplementation()!;
 quote.mockImplementationOnce(async input=>{
  const result=await answer(input);
  await service.confirm(buyer,'fixture',selected.revision,selected.totalMinor);
  return result;
 });
 await expect(service.select(buyer,'fixture','PREVIEW-CDEK')).rejects.toThrow('отмените');
 expect((await service.view(buyer,'fixture')).selection?.pointCode).toBe('PREVIEW-SOUTH');
});
