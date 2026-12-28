import {jest} from '@jest/globals';
import {randomUUID} from 'node:crypto';
import type {PrismaService} from '../prisma/prisma.service';
import type {MarketCommercialFulfillmentService} from './market-commercial-fulfillment.service';
import type {MarketCommercialRefundService} from './market-commercial-refund.service';
import type {MarketCommercialOrderService} from './market-commercial-order.service';
import type {LiveYooKassaMerchant} from './provider-live/yookassa-live';
import {MarketCommercialOperatorActionService,commercialOperatorPolicy} from './market-commercial-operator-actions';
import {parseOperatorAssemble,parseOperatorHandover,parseOperatorIntake,parseOperatorReadback,parseOperatorScope} from './market-commercial-operator-input';

const admin={sub:'operator-a',role:'ADMIN'} as const;
const orderId=randomUUID(),lineId=randomUUID(),refundId=randomUUID();
const scope={warehouseId:'warehouse-a',stageId:'stage-a'};
const requestKey=randomUUID(),proof='a'.repeat(43),lines=[{lineId,quantity:1}];
const enabled={
 NODE_ENV:'production',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',
 USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',USD_YK_LIVE_ENABLED:'true',
 USD_YK_LIVE_SHOP_ID:'1001000',USD_YK_LIVE_SECRET:'live_fixture_only_12345',USD_YK_LIVE_FISCAL_PROVIDER:'yoo_receipt',
 USD_YK_LIVE_TAX_SYSTEM_CODE:'1',USD_YK_LIVE_POLICY_VERSION:'reviewed',
 USD_MARKET_LIVE_PARTIAL_RETURN_POLICY_VERSION:'reviewed',
};
const fixture=(active=true,env:Record<string,string|undefined>=enabled)=>{
 const findFirst=jest.fn().mockResolvedValue(active?{id:admin.sub}:null);
 const db={
  $queryRaw:jest.fn().mockResolvedValue([{zone:'UTC',now:new Date()}]),
  user:{findFirst},marketCommercialOrder:{findUnique:jest.fn().mockResolvedValue(null)},
  marketCommercialPaymentIntent:{findUnique:jest.fn().mockResolvedValue({id:'intent-a'})},
  marketCommercialHandover:{findFirst:jest.fn().mockResolvedValue(null)},
  marketCommercialRefundIntent:{findFirst:jest.fn().mockResolvedValue(null)},
  marketCommercialRefundLine:{findFirst:jest.fn().mockResolvedValue(null)},
  $transaction:jest.fn(),
 };
 db.$transaction.mockImplementation(fn=>fn(db));
 const orders={reconcilePayment:jest.fn().mockResolvedValue({order:{state:'HELD',paymentIntent:{state:'AWAITING_EVIDENCE',observedAt:null,shopId:'secret-in-internal-row'}},confirmationUrl:'https://example.com/private'})};
 const fulfillment={previewPickupProof:jest.fn().mockResolvedValue({orders:[]}),assemble:jest.fn(),handover:jest.fn().mockResolvedValue({handoverId:'safe',fiscalState:'PREPARED'}),
  dispatchSettlement:jest.fn(),reconcileSettlement:jest.fn(),refreshPrepayment:jest.fn()};
 const refunds={prepareCancellation:jest.fn(),intake:jest.fn(),dispatch:jest.fn(),reconcile:jest.fn(),disposition:jest.fn()};
 const merchant={} as LiveYooKassaMerchant,merchantFactory=jest.fn().mockReturnValue(merchant);
 const service=new MarketCommercialOperatorActionService(db as unknown as PrismaService,orders as unknown as MarketCommercialOrderService,
  fulfillment as unknown as MarketCommercialFulfillmentService,refunds as unknown as MarketCommercialRefundService,env,merchantFactory);
 return {db,orders,fulfillment,refunds,merchant,merchantFactory,service};
};

test('DTOs reject unknown money, caller actor, duplicate lines and unconfirmed physical acts',()=>{
 expect(parseOperatorAssemble({...scope,lines})).toEqual({scope,lines});
 for(const input of [{...scope,lines,totalMinor:100},{...scope,lines:[...lines,...lines]},{...scope,stageId:undefined,lines},{...scope,lines:[{lineId,quantity:'1'}]}])
  expect(()=>parseOperatorAssemble(input)).toThrow();
 expect(()=>parseOperatorHandover({...scope,requestKey,proof,lines,physicalHandoverConfirmed:'true'})).toThrow();
 expect(()=>parseOperatorIntake({requestKey,lines,physicalReceived:true,reason:'DAMAGED',refundDelivery:true})).toThrow();
 expect(()=>parseOperatorScope({warehouseId:'../wrong',stageId:null})).toThrow();
 expect(()=>parseOperatorReadback({action:'RESTOCK',refundId})).toThrow();
 expect(parseOperatorReadback({action:'RESTOCK',refundId,lineId})).toEqual({action:'RESTOCK',refundId,lineId});
});

test('operator grants fail closed on synthetic, LAN, missing merchant and missing real writer flags',()=>{
 expect(commercialOperatorPolicy({}).paymentReconcile).toBe(false);
 expect(commercialOperatorPolicy(enabled)).toMatchObject({available:true,paymentReconcile:true,fulfillment:true,refund:true,providerWrite:true});
 for(const flag of ['USD_VENUE_LAN_MODE','USD_SYNTHETIC_CANDIDATE','USD_MARKET_SANDBOX_CHECKOUT_ENABLED','USD_CDEK_ORDER_PREVIEW'])
  expect(commercialOperatorPolicy({...enabled,[flag]:'yes'})).toMatchObject({available:false,paymentReconcile:false,fulfillment:false,refund:false,providerWrite:false});
 expect(commercialOperatorPolicy({...enabled,USD_YK_LIVE_ENABLED:'false'})).toMatchObject({paymentReconcile:true,providerWrite:false});
 expect(commercialOperatorPolicy({...enabled,USD_YK_LIVE_SECRET:undefined})).toMatchObject({paymentReconcile:false,providerWrite:false});
});

test('active persisted ADMIN only; no POST authority due to generic/custom rights or unavailable flags',async()=>{
 const denied=fixture(false);
 await expect(denied.service.dispatchRefund(admin,orderId,refundId)).rejects.toMatchObject({status:403});
 expect(denied.merchantFactory).not.toHaveBeenCalled();
 const enabledFixture=fixture();
 await expect(enabledFixture.service.access({...admin,role:'PARTICIPANT',customRoleId:'even-admin-like'})).rejects.toMatchObject({status:403});
 const paused=fixture(true,{...enabled,USD_YK_LIVE_ENABLED:'false'});
 await expect(paused.service.dispatchRefund(admin,orderId,refundId)).rejects.toMatchObject({status:503});
 await expect(paused.service.dispatchSettlement(admin,orderId,randomUUID())).rejects.toMatchObject({status:503});
 expect(paused.merchantFactory).not.toHaveBeenCalled();
 expect(paused.refunds.dispatch).not.toHaveBeenCalled();
});

test('payment GET reconciliation accepts only a persisted locator and returns no internal order, URL or provider data',async()=>{
 const {service,orders,merchant}=fixture(true,{...enabled,USD_YK_LIVE_ENABLED:'false'});
 await expect(service.reconcilePayment(admin,orderId)).resolves.toEqual({orderState:'HELD',paymentState:'AWAITING_EVIDENCE',observedAt:null});
 expect(orders.reconcilePayment).toHaveBeenCalledWith(orderId,'intent-a',merchant);
});

test('handover uses bound desk, original key, proof and explicit physical act only',async()=>{
 const {service,fulfillment,merchant}=fixture();
 const input={...scope,requestKey,proof,lines,physicalHandoverConfirmed:true};
 await expect(service.handover(admin,orderId,input)).resolves.toEqual({handoverId:'safe',fiscalState:'PREPARED'});
 expect(fulfillment.handover).toHaveBeenCalledWith(admin,orderId,scope,{requestKey,proof,lines,physicalHandoverConfirmed:true},merchant);
 await expect(service.handover(admin,orderId,{...input,physicalHandoverConfirmed:false})).rejects.toMatchObject({status:400});
 expect(fulfillment.handover).toHaveBeenCalledTimes(1);
});

test('exact readback only reports original actor, order, local key, action and disposition line',async()=>{
 const {service,db}=fixture();
 await expect(service.readback(admin,orderId,requestKey,{action:'HANDOVER'})).resolves.toEqual({result:'NOT_OBSERVED'});
 expect(db.marketCommercialHandover.findFirst).toHaveBeenCalledWith({where:{orderId,requestKey,operatorId:admin.sub},select:{id:true}});
 db.marketCommercialRefundLine.findFirst.mockResolvedValue({orderLineId:lineId});
 await expect(service.readback(admin,orderId,requestKey,{action:'RESTOCK',refundId,lineId})).resolves.toEqual({result:'RECORDED'});
 expect(db.marketCommercialRefundLine.findFirst).toHaveBeenCalledWith({where:{refundId,orderLineId:lineId,
  decisionKey:requestKey,disposition:'RESTOCK',decidedById:admin.sub,refund:{orderId}},select:{orderLineId:true}});
});
