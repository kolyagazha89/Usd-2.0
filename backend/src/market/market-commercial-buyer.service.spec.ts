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
 const original=process.env.NODE_ENV;process.env.NODE_ENV='production';try{
 const {tx,service}=fixture();const detail=await service.detail(actor,'order-1');expect(detail.id).toBe('order-1');
 expect(tx.marketCommercialOrder.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'order-1',ownerId:actor.sub}}));
 await service.list(actor,'1');expect(tx.marketCommercialOrder.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{ownerId:actor.sub},skip:20,take:21}));
 const select=tx.marketCommercialOrder.findFirst.mock.calls[0][0].select;
 expect(select.paymentIntent.select).not.toHaveProperty('snapshotCipher');expect(select.paymentIntent.select).not.toHaveProperty('providerId');
 tx.marketCommercialOrder.findFirst.mockResolvedValueOnce(null);await expect(service.detail(actor,'not-mine')).rejects.toBeInstanceOf(NotFoundException);
 tx.$queryRaw.mockResolvedValueOnce([]);await expect(service.list(actor)).rejects.toBeInstanceOf(ForbiddenException);
 await expect(service.list({role:'JUDGE',sub:'j'} as any)).rejects.toBeInstanceOf(ForbiddenException);
 }finally{if(original===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=original;}
});

test('synthetic/test runtime cannot read real commercial history',async()=>{
 const original=process.env.NODE_ENV;process.env.NODE_ENV='test';try{const {tx,service}=fixture();await expect(service.list(actor)).rejects.toBeInstanceOf(NotFoundException);expect(tx.marketCommercialOrder.findMany).not.toHaveBeenCalled();}finally{if(original===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=original;}
});

test('physical issue and fiscal settlement are separate; an inconsistent handover never proves delivery',()=>{
 const line={...held.lines[0],inventoryId:'stock-1'},handover={issuedAt:now,amountMinor:10000,fiscalState:'CLAIMED',fiscalReceipt:null,lines:[{orderLineId:line.id,quantity:1,movement:{kind:'ISSUE',inventoryId:line.inventoryId,onHandDelta:-1,reservedDelta:-1}}]};
 const row={...held,state:'FUNDS_CONFIRMED',paymentIntent:{...intent,state:'VERIFIED_PAID',lastOutcome:'SUCCEEDED'},lines:[line],fulfillment:{prepaymentState:'REGISTERED',assembledAt:now,prepaymentReceipt:{kind:'PREPAYMENT',orderId:held.id,amountMinor:10000}},handovers:[]};
 expect(commercialBuyerOrder(row as any,now)).toMatchObject({fulfillmentStatus:'READY_FOR_PICKUP',prepaymentStatus:'REGISTERED',settlementStatus:'NOT_STARTED',issuedUnits:0});
 expect(commercialBuyerOrder({...row,handovers:[handover]} as any,now)).toMatchObject({fulfillmentStatus:'ISSUED',settlementStatus:'AWAITING',issuedUnits:1});
 expect(commercialBuyerOrder({...row,handovers:[{...handover,fiscalState:'REGISTERED',fiscalReceipt:{kind:'SETTLEMENT',orderId:held.id,amountMinor:999}}]} as any,now)).toMatchObject({fulfillmentStatus:'ISSUED',settlementStatus:'REVIEW'});
 expect(commercialBuyerOrder({...row,handovers:[handover,handover]} as any,now)).toMatchObject({fulfillmentStatus:'REVIEW',issuedUnits:null});
});

test('refunds require matching fiscal evidence; a full refund never offers payment or cancellation',()=>{
 const base={...held,state:'REFUNDED',paidAt:now,paymentIntent:{...intent,state:'VERIFIED_PAID',lastOutcome:'SUCCEEDED'},refundIntents:[{state:'REGISTERED',amountMinor:10000,refundReceipt:{kind:'REFUND',orderId:held.id,amountMinor:10000}}]};
 expect(commercialBuyerOrder(base as any,now)).toMatchObject({paymentStatus:'REFUNDED',refundStatus:'REFUNDED',refundedMinor:10000,canStartPayment:false,canCancel:false});
 expect(commercialBuyerOrder({...base,refundIntents:[{...base.refundIntents[0],refundReceipt:null}]} as any,now)).toMatchObject({paymentStatus:'REVIEW',refundStatus:'REVIEW',refundedMinor:null});
});

test('CDEK label or progress does not prove issue; buyer sees only tracked physical delivery and its independent receipt',()=>{
 const line={...held.lines[0], inventoryId:'stock-1'},m={id:'move-1',kind:'COURIER_SEND',operationKey:held.id,inventoryId:line.inventoryId,onHandDelta:-1,reservedDelta:-1};
 const row={...held,receivingMethod:'COURIER',state:'FUNDS_CONFIRMED',paymentIntent:{...intent,state:'VERIFIED_PAID',lastOutcome:'SUCCEEDED'},
  lines:[line],cdekShipment:{carrierState:'REGISTERED',createClaimedAt:now,dispatchedAt:null,carrierCheckedAt:now,cancelClaimedAt:null,trackingNumber:'1234567890',lines:[],bindingCipher:'PRIVATE-SHIPMENT'}};
 expect(commercialBuyerOrder(row as any,now)).toMatchObject({fulfillmentStatus:'DELIVERY_PREPARING',deliveryTracking:null,issuedUnits:0});
 const shipped={...row,cdekShipment:{...row.cdekShipment,dispatchedAt:now,carrierState:'IN_TRANSIT',lines:[{orderLineId:line.id,quantity:1,movementId:m.id}]}};
 expect(commercialBuyerOrder(shipped as any,now)).toMatchObject({fulfillmentStatus:'IN_DELIVERY',deliveryTracking:'1234567890',issuedUnits:0});
 const complete={...shipped,cdekShipment:{...shipped.cdekShipment,carrierState:'DELIVERED',carrierStatusAt:now},
  handovers:[{issuedAt:now,amountMinor:10000,fiscalState:'PREPARED',fiscalReceipt:null,lines:[{orderLineId:line.id,quantity:1,movement:m}]}]};
 expect(commercialBuyerOrder(complete as any,now)).toMatchObject({fulfillmentStatus:'DELIVERED',deliveryTracking:'1234567890',settlementStatus:'AWAITING',issuedUnits:1});
 expect(JSON.stringify(commercialBuyerOrder(complete as any,now))).not.toContain('PRIVATE-SHIPMENT');
 expect(commercialBuyerOrder({...complete,cdekShipment:{...complete.cdekShipment,lines:[]}} as any,now)).toMatchObject({fulfillmentStatus:'REVIEW',issuedUnits:null});
});
