import {jest} from '@jest/globals';
import {BadRequestException,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {MarketCommercialCheckoutService,parseCommercialReserveInput} from './market-commercial-checkout.service';
const uuid='00000000-0000-4000-8000-000000000001';
const input={requestKey:uuid,receivingMethod:'PICKUP',warehouseId:'wh',items:[{skuId:'s',quantity:1,expectedPriceMinor:10000}],quotedTotalMinor:10000};
const env={NODE_ENV:'production',USD_MARKET_PILOT_ENABLED:'true',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_COMMERCIAL_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',USD_YK_LIVE_SHOP_ID:'123456',USD_YK_LIVE_SECRET:'live_SYNTHETIC_merchant_only',USD_YK_LIVE_FISCAL_PROVIDER:'yoo_receipt',USD_YK_LIVE_TAX_SYSTEM_CODE:'2',USD_YK_LIVE_POLICY_VERSION:'seller-policy-2026'};
const actor={sub:'buyer',role:'PARTICIPANT'} as any;
function fixture(extra:Record<string,string>={}){
 const merchant={},order={id:'order-one',paymentStatus:'CHECKING'},authority={assertAcceptedForNewSales:jest.fn<any>().mockResolvedValue(undefined)},core={reserve:jest.fn<any>().mockResolvedValue(order),preparePayment:jest.fn<any>().mockResolvedValue({intent:{id:'intent-from-core'}}),dispatchPayment:jest.fn<any>().mockResolvedValue({confirmationUrl:'https://yookassa.ru/fixture'}),reconcilePayment:jest.fn<any>().mockResolvedValue({confirmationUrl:null}),cancel:jest.fn<any>()};
 const buyers={recover:jest.fn<any>().mockResolvedValue(order),detail:jest.fn<any>().mockResolvedValue(order),list:jest.fn<any>()},delivery={create:jest.fn<any>(),read:jest.fn<any>()},db={marketCommercialOrder:{findFirst:jest.fn<any>().mockResolvedValue({paymentIntent:{id:'intent-from-db'}})}};
 return {core,buyers,db,authority,delivery,merchant,service:new MarketCommercialCheckoutService(db as any,core as any,buyers as any,delivery as any,authority,{...env,...extra},()=>merchant as any)};
}
test('closed by default and rejects caller-supplied fiscal/merchant/provider data before charging',async()=>{
 const closed=fixture({USD_MARKET_COMMERCIAL_ENABLED:'false'});await expect(closed.service.reserve(actor,input)).rejects.toBeInstanceOf(ServiceUnavailableException);expect(closed.core.reserve).not.toHaveBeenCalled();
 const {service,core,authority}=fixture();authority.assertAcceptedForNewSales.mockRejectedValueOnce(new ServiceUnavailableException());await expect(service.reserve(actor,input)).rejects.toBeInstanceOf(ServiceUnavailableException);expect(core.reserve).not.toHaveBeenCalled();
 expect(()=>parseCommercialReserveInput({...input,merchant:{}})).toThrow(BadRequestException);
 expect(()=>parseCommercialReserveInput({...input,items:[{...input.items[0],vatCode:6}]})).toThrow(BadRequestException);
 await expect(service.startPayment(actor,'order-one',{requestKey:uuid,vatCode:6})).rejects.toBeInstanceOf(BadRequestException);expect(core.preparePayment).not.toHaveBeenCalled();
});
test('trusted core derives payment; no extra classification or price can enter it, and buyer-only projection is returned',async()=>{
 const {service,core,buyers,merchant}=fixture();await service.reserve(actor,input);expect(core.reserve).toHaveBeenCalledWith(actor,input);
 const result=await service.startPayment(actor,'order-one',{requestKey:uuid});expect(core.preparePayment).toHaveBeenCalledWith(actor,'order-one',{requestKey:uuid});
 expect(core.dispatchPayment).toHaveBeenCalledWith(actor,'order-one','intent-from-core',merchant);
 expect(result).toEqual({order:{id:'order-one',paymentStatus:'CHECKING'},confirmationUrl:'https://yookassa.ru/fixture'});
 buyers.detail.mockResolvedValueOnce({id:'order-one',paymentStatus:'FUNDS_CONFIRMED'});expect((await service.startPayment(actor,'order-one',{requestKey:uuid})).confirmationUrl).toBeNull();
});
test('reconciliation remains possible during storefront pause, never takes an external operation id and never crosses owner',async()=>{
 const {service,core,buyers,db,merchant}=fixture({USD_MARKET_COMMERCIAL_ENABLED:'false'});
 buyers.detail.mockRejectedValueOnce(new NotFoundException());await expect(service.reconcilePayment(actor,'foreign')).rejects.toBeInstanceOf(NotFoundException);expect(core.reconcilePayment).not.toHaveBeenCalled();
 await service.reconcilePayment(actor,'order-one');expect(db.marketCommercialOrder.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'order-one',ownerId:actor.sub}}));expect(core.reconcilePayment).toHaveBeenCalledWith('order-one','intent-from-db',merchant);
});

test('lost reserve response can be read back during maintenance without creating an order or contacting provider',async()=>{
 const {service,core,buyers,authority}=fixture({USD_MARKET_COMMERCIAL_ENABLED:'false'});
 expect(await service.recover(actor,uuid)).toEqual({id:'order-one',paymentStatus:'CHECKING'});
 expect(buyers.recover).toHaveBeenCalledWith(actor,uuid);expect(core.reserve).not.toHaveBeenCalled();expect(authority.assertAcceptedForNewSales).not.toHaveBeenCalled();
 buyers.recover.mockRejectedValueOnce(new NotFoundException());await expect(service.recover(actor,uuid)).rejects.toBeInstanceOf(NotFoundException);
});
