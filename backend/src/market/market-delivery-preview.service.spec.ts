import {jest} from '@jest/globals';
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
 const db={$transaction:async(fn:any)=>fn(tx),siteSettings:{findUnique:jest.fn<any>().mockResolvedValue({navigation:{featureControls:{marketPilot:true}}})}};
 return {service:new MarketDeliveryPreviewService(db as never),setup,order,locked,save};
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
