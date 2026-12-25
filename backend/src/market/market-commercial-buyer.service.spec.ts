import {jest} from '@jest/globals';
import {ForbiddenException,NotFoundException} from '@nestjs/common';
import {MarketCommercialBuyerService,commercialBuyerOrder} from './market-commercial-buyer.service';
const now=new Date('2026-12-26T00:00:00Z');
const held={id:'order-1',state:'HELD',receivingMethod:'PICKUP',locationLabel:'Основной склад',createdAt:now,expiresAt:new Date(now.getTime()+60000),paidAt:null,closedAt:null,currency:'RUB',goodsMinor:10000,feeMinor:0,totalMinor:10000,paymentIntent:null,lines:[{id:'one',skuCode:'TEE-M',title:'Футболка',variant:'Чёрный · M',color:'Чёрный',size:'M',photoAssetId:'photo-ref',priceMinor:10000,quantity:1,subtotalMinor:10000}]};
const intent={state:'AWAITING_EVIDENCE',dispatchState:'CLAIMED',lastOutcome:'UNKNOWN',reviewAt:null,snapshotCipher:'SECRET',providerId:'charge-private',shopId:'merchant-private',snapshotDigest:'private'};
const actor={role:'PARTICIPANT',sub:'buyer-one'} as any;
function fixture(){const tx={$queryRaw:jest.fn<any>().mockResolvedValue([{id:actor.sub}]),marketCommercialOrder:{findMany:jest.fn<any>().mockResolvedValue([held]),findFirst:jest.fn<any>().mockResolvedValue(held)}};const db={$transaction:jest.fn<any>().mockImplementation(async fn=>fn(tx))};return {tx,service:new MarketCommercialBuyerService(db as any)};}
test('buyer states are truthful while provider funds await fiscal receipt or reconciliation; no private evidence is projected',()=>{
 expect(commercialBuyerOrder(held as any,now)).toMatchObject({paymentStatus:'NOT_STARTED',canStartPayment:true,canCancel:true});
 const claimed=commercialBuyerOrder({...held,paymentIntent:intent} as any,now);
 expect(claimed).toMatchObject({paymentStatus:'CHECKING',canStartPayment:false,canCancel:false});
 expect(JSON.stringify(claimed)).not.toMatch(/SECRET|charge-private|merchant-private|snapshotDigest|providerId/);
 expect(commercialBuyerOrder({...held,state:'FUNDS_CONFIRMED',paymentIntent:{...intent,state:'VERIFIED_PAID',lastOutcome:'SUCCEEDED'}} as any,now)).toMatchObject({paymentStatus:'FUNDS_CONFIRMED',fulfillmentStatus:'NOT_READY',canStartPayment:false,canCancel:false});
 expect(commercialBuyerOrder({...held,state:'EXPIRED',paymentIntent:{...intent,reviewAt:now,state:'VERIFIED_PAID',lastOutcome:'LATE_SUCCESS'}} as any,now)).toMatchObject({paymentStatus:'REVIEW',canStartPayment:false,canCancel:false});
 expect(commercialBuyerOrder({...held,paymentIntent:{...intent,dispatchState:'PREPARED',lastOutcome:null}} as any,now)).toMatchObject({paymentStatus:'PREPARED',canStartPayment:true,canCancel:true});
 expect(commercialBuyerOrder(held as any,new Date(now.getTime()+60000)).canStartPayment).toBe(false);
});
test('authenticated active buyer sees only their own rows; missing order and ownership mismatch do not reveal existence',async()=>{
 const {tx,service}=fixture();const detail=await service.detail(actor,'order-1');expect(detail.id).toBe('order-1');
 expect(tx.marketCommercialOrder.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'order-1',ownerId:actor.sub}}));
 await service.list(actor,'1');expect(tx.marketCommercialOrder.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{ownerId:actor.sub},skip:20,take:21}));
 const select=tx.marketCommercialOrder.findFirst.mock.calls[0][0].select;
 expect(select.paymentIntent.select).not.toHaveProperty('snapshotCipher');expect(select.paymentIntent.select).not.toHaveProperty('providerId');
 tx.marketCommercialOrder.findFirst.mockResolvedValueOnce(null);await expect(service.detail(actor,'not-mine')).rejects.toBeInstanceOf(NotFoundException);
 tx.$queryRaw.mockResolvedValueOnce([]);await expect(service.list(actor)).rejects.toBeInstanceOf(ForbiddenException);
 await expect(service.list({role:'JUDGE',sub:'j'} as any)).rejects.toBeInstanceOf(ForbiddenException);
});
