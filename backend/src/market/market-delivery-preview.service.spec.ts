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
  marketDeliveryPreview:{upsert:save},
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
