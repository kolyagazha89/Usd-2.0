import {projectCommercialOperatorOrder} from './market-commercial-operator-model';

const now=new Date('2026-12-26T01:00:00Z');
const order=()=>({id:'c702b471-3323-4635-be91-fb31a6e2aff2',state:'HELD',currency:'RUB',goodsMinor:600,feeMinor:0,totalMinor:600,
 warehouseId:'warehouse',warehouseLabel:'Склад',receivingMethod:'PICKUP',stageId:null,locationLabel:'Склад',createdAt:new Date('2026-12-26T00:55:00Z'),expiresAt:new Date('2026-12-26T01:05:00Z'),paidAt:null,closedAt:null,
 paymentIntent:null,lines:[{id:'secret-line',inventoryId:'stock-id',skuCode:'MERCH',title:'Футболка',variant:'Чёрная M',color:'Чёрный',size:'M',priceMinor:300,quantity:2,subtotalMinor:600,
 stockLinks:[{kind:'RESERVE',movement:{inventoryId:'stock-id',kind:'RESERVE',reservedDelta:2,onHandDelta:0,quarantineDelta:0}}]}]});
const paid=(opts:Record<string,unknown>={})=>({state:'VERIFIED_PAID',amountMinor:600,currency:'RUB',dispatchState:'CLAIMED',providerId:'provider-secret-id',observedAt:now,reviewAt:null,reviewReason:null,...opts});

test('funds, fiscal evidence, stock journal and ability to fulfill are independent; paid does not enable shipment',()=>{
 const raw={...order(),state:'FUNDS_CONFIRMED',paidAt:now,paymentIntent:paid(),ownerId:'private-owner-id',requestKey:'secret-request-key'};
 const result=projectCommercialOperatorOrder(raw as Parameters<typeof projectCommercialOperatorOrder>[0],now);
 expect(result.order.code).toBe('FUNDS_CONFIRMED');expect(result.payment.code).toBe('VERIFIED_PAID');
 expect(result.fiscal.code).toBe('AWAITING_CONFIRMATION');expect(result.stock.code).toBe('RESERVED');expect(result.fulfillment.code).toBe('AWAITING_PREPAYMENT');
 expect(result.reconciliation).toEqual(expect.arrayContaining([expect.objectContaining({code:'FISCAL_UNCONFIRMED'})]));
 expect(JSON.stringify(result)).not.toMatch(/provider-secret-id|private-owner-id|secret-request-key|stock-id|secret-line/);
});
test('unknown dispatched or prepared payment is never a cancellation; late success and conflicts remain visible',()=>{
 const unknown=projectCommercialOperatorOrder({...order(),paymentIntent:{...paid({state:'AWAITING_EVIDENCE',providerId:null,observedAt:null})}} as Parameters<typeof projectCommercialOperatorOrder>[0],now);
 expect(unknown.payment.code).toBe('AWAITING_EVIDENCE');expect(unknown.stock.code).toBe('RESERVED');expect(unknown.reconciliation[0].code).toBe('PAYMENT_UNCONFIRMED');
 const late=projectCommercialOperatorOrder({...order(),state:'FUNDS_CONFIRMED',paidAt:new Date('2026-12-26T01:08:00Z'),paymentIntent:paid({reviewAt:now,reviewReason:'LATE_SUCCESS'})} as Parameters<typeof projectCommercialOperatorOrder>[0],now);
 expect(late.payment.code).toBe('VERIFIED_PAID');expect(late.payment.reviewRequired).toBe(true);expect(late.reconciliation.map(x=>x.code)).toContain('LATE_PAYMENT');
});
test('stock release is verified from links, not inferred from order status; unavailable proof is fail closed',()=>{
 const raw=order();const closed={...raw,state:'CANCELLED',closedAt:now};
 expect(projectCommercialOperatorOrder(closed,now).stock.code).toBe('REVIEW');
 raw.lines[0].stockLinks.push({kind:'RELEASE',movement:{inventoryId:'stock-id',kind:'RELEASE',reservedDelta:-2,onHandDelta:0,quarantineDelta:0}});
 expect(projectCommercialOperatorOrder({...raw,state:'CANCELLED',closedAt:now},now).stock).toMatchObject({code:'RELEASED',orderedUnits:2,reservedUnits:0,releasedUnits:2});
 raw.lines[0].stockLinks[1].movement.reservedDelta=-1;
 expect(projectCommercialOperatorOrder({...raw,state:'CANCELLED',closedAt:now},now).stock).toMatchObject({code:'REVIEW',reservedUnits:null,releasedUnits:null});
});

test('prepared and locally unsubmitted payments distinguish pending from known cancellation; future state is unknown',()=>{
 const prepared=projectCommercialOperatorOrder({...order(),paymentIntent:paid({state:'AWAITING_EVIDENCE',dispatchState:'PREPARED',providerId:null,observedAt:null})} as Parameters<typeof projectCommercialOperatorOrder>[0],now);
 expect(prepared.payment.code).toBe('PREPARED');expect(prepared.payment.reviewRequired).toBe(false);expect(prepared.reconciliation).toEqual([]);
 const source=order();source.lines[0].stockLinks.push({kind:'RELEASE',movement:{inventoryId:'stock-id',kind:'RELEASE',reservedDelta:-2,onHandDelta:0,quarantineDelta:0}});
 const unsent=projectCommercialOperatorOrder({...source,state:'CANCELLED',paymentIntent:paid({state:'NOT_SENT',dispatchState:'NOT_SENT',providerId:null,observedAt:null,notSentAt:now})} as Parameters<typeof projectCommercialOperatorOrder>[0],now);
 expect(unsent.payment.code).toBe('NOT_SENT');expect(unsent.stock.code).toBe('RELEASED');expect(unsent.reconciliation).toEqual([]);
 const unknown=projectCommercialOperatorOrder({...order(),paymentIntent:paid({state:'PREPARED',providerId:null,observedAt:null})} as Parameters<typeof projectCommercialOperatorOrder>[0],now);
 expect(unknown.payment.code).toBe('UNKNOWN');expect(unknown.reconciliation.map(x=>x.code)).toContain('PAYMENT_UNCONFIRMED');
});


test('terminal cancellation with later conflicting payment evidence requires fiscal review, not an unpaid assurance',()=>{
 const source=order();source.lines[0].stockLinks.push({kind:'RELEASE',movement:{inventoryId:'stock-id',kind:'RELEASE',reservedDelta:-2,onHandDelta:0,quarantineDelta:0}});
 const result=projectCommercialOperatorOrder({...source,state:'CANCELLED',paymentIntent:paid({state:'VERIFIED_UNPAID',lastOutcome:'SUCCEEDED',reviewAt:now,reviewReason:'CONTRADICTORY_TERMINAL_READ'})} as Parameters<typeof projectCommercialOperatorOrder>[0],now);
 expect(result.payment.code).toBe('VERIFIED_UNPAID');expect(result.payment.label).toContain('требуется сверка');expect(result.payment.reviewRequired).toBe(true);
 expect(result.fiscal.code).toBe('REVIEW');expect(result.stock.code).toBe('RELEASED');expect(result.reconciliation.map(x=>x.code)).toContain('FISCAL_UNCONFIRMED');
});

test('new or malformed persisted dispatch/outcome values do not hide a historical terminal order from review',()=>{
 const source=order();source.lines[0].stockLinks.push({kind:'RELEASE',movement:{inventoryId:'stock-id',kind:'RELEASE',reservedDelta:-2,onHandDelta:0,quarantineDelta:0}});
 for(const opts of [{dispatchState:'NEW_DISPATCH'},{lastOutcome:'private_unrecognized_provider_text'}]){
  const result=projectCommercialOperatorOrder({...source,state:'CANCELLED',paymentIntent:paid({state:'VERIFIED_UNPAID',...opts})} as Parameters<typeof projectCommercialOperatorOrder>[0],now);
  expect(result.payment.reviewRequired).toBe(true);expect(result.fiscal.code).toBe('REVIEW');expect(result.reconciliation.map(x=>x.code)).toContain('PAYMENT_CONFLICT');
  expect(JSON.stringify(result)).not.toContain('private_unrecognized_provider_text');
 }
});

test('only exact bound receipt and assembly evidence changes readiness; physical ISSUE link independent of settlement receipt',()=>{
 const raw=order();const source={...raw,state:'FUNDS_CONFIRMED',paidAt:now,paymentIntent:paid({shopId:'merchant-private',snapshotDigest:'digest-private'})} as Parameters<typeof projectCommercialOperatorOrder>[0];
 const prepayment={orderId:source.id,kind:'PREPAYMENT',shopId:'merchant-private',paymentId:'provider-secret-id',providerReceiptId:'receipt-pre-private',snapshotDigest:'digest-private',amountMinor:600,registeredAt:now};
 source.fulfillment={prepaymentState:'REGISTERED',prepaymentReceipt:prepayment,checkedAt:now,assembledAt:null};
 let view=projectCommercialOperatorOrder(source,now);expect(view.fiscal.code).toBe('PREPAYMENT_REGISTERED');expect(view.fulfillment.code).toBe('WAITING_ASSEMBLY');expect(view.reconciliation).toEqual([]);
 source.fulfillment.assembledAt=now;view=projectCommercialOperatorOrder(source,now);expect(view.fulfillment.code).toBe('ASSEMBLED');
 source.fulfillment.prepaymentState='AWAITING';view=projectCommercialOperatorOrder(source,now);expect(view.fulfillment.code).toBe('REVIEW');expect(view.fiscal.prepayment.code).toBe('AWAITING');expect(view.fiscal.prepayment.registeredAt).toBeNull();
 source.fulfillment.prepaymentState='REGISTERED';source.handovers=[{id:'handover-private',amountMinor:600,issuedAt:now,fiscalState:'PREPARED',fiscalProviderId:null,fiscalObservedProviderId:null,fiscalReviewCode:null,fiscalReceipt:null,lines:[{orderLineId:'secret-line',quantity:2,movement:{inventoryId:'stock-id',kind:'ISSUE',reservedDelta:-2,onHandDelta:-2,quarantineDelta:0,operationKey:'handover-private'}}]}];
 view=projectCommercialOperatorOrder(source,now);expect(view.stock).toMatchObject({code:'ISSUED',reservedUnits:0,issuedUnits:2,releasedUnits:0});expect(view.fulfillment.code).toBe('ISSUED');expect(view.fiscal.code).toBe('SETTLEMENT_PENDING');expect(view.reconciliation.map(x=>x.code)).toContain('FISCAL_UNCONFIRMED');
 const h=source.handovers[0];h.fiscalState='REGISTERED';h.fiscalProviderId='settlement-private';h.fiscalReceipt={...prepayment,kind:'SETTLEMENT',providerReceiptId:'settlement-private'};
 view=projectCommercialOperatorOrder(source,now);expect(view.fiscal.code).toBe('REGISTERED');expect(view.fulfillment.code).toBe('ISSUED');expect(view.reconciliation).toEqual([]);
 expect(JSON.stringify(view)).not.toMatch(/provider-secret-id|merchant-private|digest-private|receipt-pre-private|handover-private|settlement-private|secret-line|stock-id/);
 h.lines[0].movement.reservedDelta=-1;view=projectCommercialOperatorOrder(source,now);expect(view.stock.code).toBe('REVIEW');expect(view.fulfillment.code).toBe('REVIEW');expect(view.reconciliation.map(x=>x.code)).toContain('STOCK_REVIEW');
});

test('registered pre-issue refund is historical paid but fully released; unverified refund and quarantine do not imply returned funds or stock',()=>{
 const raw=order();const source={...raw,state:'FUNDS_CONFIRMED',paidAt:now,paymentIntent:paid({shopId:'merchant-private',snapshotDigest:'digest-private'})} as Parameters<typeof projectCommercialOperatorOrder>[0];
 const prepayment={orderId:source.id,kind:'PREPAYMENT',shopId:'merchant-private',paymentId:'provider-secret-id',providerReceiptId:'receipt-pre-private',snapshotDigest:'digest-private',amountMinor:600,registeredAt:now};
 source.fulfillment={prepaymentState:'REGISTERED',prepaymentReceipt:prepayment,checkedAt:now,assembledAt:null};
 source.refundIntents=[{id:'refund-private',sequence:1,kind:'PRE_ISSUE_FULL',state:'PREPARED',amountMinor:600,refundDelivery:false,createdAt:now,observedAt:null,reviewCode:null,providerRefundId:null,refundReceipt:null,lines:[{orderLineId:'secret-line',quantity:2,disposition:null,decidedAt:null,quarantineMovement:null,dispositionMovement:null}]}];
 let view=projectCommercialOperatorOrder(source,now);expect(view.refund.code).toBe('IN_PROGRESS');expect(view.refund.confirmedMinor).toBe(0);expect(view.stock.code).toBe('RESERVED');expect(view.reconciliation.map(x=>x.code)).toContain('REFUND_REVIEW');
 source.state='REFUNDED';source.closedAt=now;source.lines[0].stockLinks.push({kind:'RELEASE',movement:{inventoryId:'stock-id',kind:'RELEASE',reservedDelta:-2,onHandDelta:0,quarantineDelta:0,operationKey:'refund-private'}});
 const r=source.refundIntents[0];r.state='REGISTERED';r.observedAt=now;r.providerRefundId='provider-refund-private';r.refundReceipt={...prepayment,kind:'REFUND',providerReceiptId:'receipt-refund-private'};
 view=projectCommercialOperatorOrder(source,now);expect(view.order.code).toBe('REFUNDED');expect(view.payment.code).toBe('VERIFIED_PAID');expect(view.payment.reviewRequired).toBe(false);expect(view.refund).toMatchObject({code:'FULL_REGISTERED',confirmedMinor:600,reviewRequired:false});expect(view.stock.code).toBe('RELEASED');expect(view.reconciliation).toEqual([]);
 expect(JSON.stringify(view)).not.toMatch(/refund-private|receipt-refund-private|provider-refund-private/);
 // Order REFUNDED cannot turn a missing fiscal proof into a verified monetary return.
 r.refundReceipt=null;view=projectCommercialOperatorOrder(source,now);expect(view.refund.code).toBe('REVIEW');expect(view.refund.confirmedMinor).toBeNull();expect(view.reconciliation.map(x=>x.code)).toContain('REFUND_REVIEW');
});

function courierSource(){
 const raw=order();
 const source={...raw,receivingMethod:'COURIER',state:'FUNDS_CONFIRMED',paidAt:now,paymentIntent:paid({shopId:'merchant-private',snapshotDigest:'digest-private'})} as Parameters<typeof projectCommercialOperatorOrder>[0];
 const pre={orderId:source.id,kind:'PREPAYMENT',shopId:'merchant-private',paymentId:'provider-secret-id',providerReceiptId:'receipt-pre-private',snapshotDigest:'digest-private',amountMinor:600,registeredAt:now};
 source.fulfillment={prepaymentState:'REGISTERED',prepaymentReceipt:pre,checkedAt:now,assembledAt:now};
 source.cdekShipment={orderId:source.id,bindingDigest:'d'.repeat(64),providerId:'fcb54e61-83d9-4ad9-9779-c566c52e800c',
  trackingNumber:'1485001234',createClaimedAt:now,cancelClaimedAt:null,carrierState:'IN_TRANSIT',carrierStatus:'ACCEPTED_AT_SEND_WAREHOUSE',
  carrierStatusAt:now,carrierCheckedAt:now,dispatchedAt:now,dispatchRequestKey:'d391aa9c-e74e-49af-871a-79da12ecf35b',reviewCode:null,
  lines:[{orderId:source.id,orderLineId:'secret-line',quantity:2,movementId:'movement-private',movement:{inventoryId:'stock-id',kind:'COURIER_SEND',
   reservedDelta:-2,onHandDelta:-2,quarantineDelta:0,operationKey:source.id}}]};
 return {source,pre};
}

test('verified CDEK custody removes reserved stock without claiming buyer issuance; delivery reuses exact original movement',()=>{
 const {source,pre}=courierSource(),shipment=source.cdekShipment!;
 let detail=projectCommercialOperatorOrder(source,now);
 expect(detail.stock).toMatchObject({code:'CARRIER_TRANSFERRED',reservedUnits:0,carrierTransferredUnits:2,issuedUnits:0});
 expect(detail.fulfillment.code).toBe('CARRIER_TRANSFERRED');
 expect(detail.fulfillment.issuedAt).toBeNull();
 expect(detail.reconciliation).toEqual([]);
 shipment.carrierStatus=shipment.carrierState='DELIVERED';
 detail=projectCommercialOperatorOrder(source,now);
 expect(detail.reconciliation.map(x=>x.code)).toContain('CARRIER_REVIEW');
 source.handovers=[{id:'handover-private',requestKey:shipment.dispatchRequestKey!,amountMinor:600,issuedAt:now,fiscalState:'REGISTERED',fiscalProviderId:'settlement-private',fiscalObservedProviderId:null,fiscalReviewCode:null,
  fiscalReceipt:{...pre,kind:'SETTLEMENT',providerReceiptId:'settlement-private'},lines:[{...shipment.lines[0]}]}];
 detail=projectCommercialOperatorOrder(source,now);
 expect(detail.stock).toMatchObject({code:'ISSUED',reservedUnits:0,carrierTransferredUnits:0,issuedUnits:2});
 expect(detail.fulfillment.code).toBe('ISSUED');
 expect(detail.reconciliation).toEqual([]);
 expect(JSON.stringify(detail)).not.toMatch(/1485001234|fcb54e61|d391aa9c|movement-private|secret-line/);
 source.handovers[0].lines[0].movementId='wrong-but-identical-quantity';
 expect(projectCommercialOperatorOrder(source,now).stock.code).toBe('REVIEW');
});

test('physically received CDEK refusal is a full pre-issue refund but does not release a nonexistent reserve',()=>{
 const {source,pre}=courierSource(),shipment=source.cdekShipment!;
 shipment.carrierState='NOT_DELIVERED';shipment.carrierStatus='NOT_DELIVERED';
 const refundId='refund-refused-private',reverseTracking='1495001234';
 source.state='REFUNDED';source.closedAt=now;
 source.refundIntents=[{id:refundId,sequence:1,kind:'PRE_ISSUE_FULL',state:'REGISTERED',amountMinor:600,refundDelivery:false,createdAt:now,observedAt:now,reviewCode:null,providerRefundId:'provider-refund-private',
  refundReceipt:{...pre,kind:'REFUND',providerReceiptId:'receipt-refund-private'},
  cdekReturn:{refundId,orderId:source.id,directProviderId:shipment.providerId!,bindingDigest:shipment.bindingDigest,
   reverseProviderId:'8a4c80f4-4d8c-4f4a-9d7f-9f7ce8c86d01',reverseTracking,kind:'REFUSAL_RETURN',deliveredAt:now,checkedAt:now,receivedAt:now,quantities:[{lineId:'secret-line',quantity:2}]},
  lines:[{orderLineId:'secret-line',quantity:2,disposition:null,decidedAt:null,quarantineMovement:{inventoryId:'stock-id',kind:'QUARANTINE',operationKey:refundId,
   reservedDelta:0,onHandDelta:0,quarantineDelta:2},dispositionMovement:null}]}];
 let view=projectCommercialOperatorOrder(source,now);
 expect(view.order.code).toBe('REFUNDED');expect(view.fulfillment.code).toBe('CLOSED');
 expect(view.stock.code).toBe('CARRIER_TRANSFERRED');
 expect(view.refund).toMatchObject({code:'FULL_REGISTERED',confirmedMinor:600,requiresDisposition:true,physical:{quarantinedUnits:2}});
 expect(view.reconciliation.map(x=>x.code)).toEqual(['RETURN_DISPOSITION']);
 expect(JSON.stringify(view)).not.toMatch(/1495001234|8a4c80f4|refund-refused-private/);
 source.refundIntents[0].cdekReturn!.quantities=[{lineId:'secret-line',quantity:1}];
 view=projectCommercialOperatorOrder(source,now);
 expect(view.refund.code).toBe('REVIEW');expect(view.refund.confirmedMinor).toBeNull();
 expect(view.reconciliation.map(x=>x.code)).toContain('REFUND_REVIEW');
});
