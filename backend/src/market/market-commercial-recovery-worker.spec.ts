import {jest} from '@jest/globals';
import type {PrismaService} from '../prisma/prisma.service';
import type {MarketCommercialOrderService} from './market-commercial-order.service';
import type {MarketCommercialFulfillmentService} from './market-commercial-fulfillment.service';
import type {MarketCommercialRefundService} from './market-commercial-refund.service';
import type {LiveYooKassaMerchant} from './provider-live/yookassa-live';
import {MarketCommercialRecoveryWorker} from './market-commercial-recovery-worker';

const env={
 NODE_ENV:'production',USD_MARKET_STOCK_OPERATIONS_ENABLED:'true',USD_MARKET_COMMERCIAL_RECOVERY_ENABLED:'true',
 USD_MARKET_COMMERCIAL_FULFILLMENT_ENABLED:'true',USD_MARKET_COMMERCIAL_REFUND_ENABLED:'true',
 USD_YK_LIVE_ENABLED:'false',USD_MARKET_COMMERCIAL_ENABLED:'false',
 USD_YK_LIVE_SHOP_ID:'1001000',USD_YK_LIVE_SECRET:'live_fixture_only_12345',USD_YK_LIVE_FISCAL_PROVIDER:'yoo_receipt',
 USD_YK_LIVE_TAX_SYSTEM_CODE:'1',USD_YK_LIVE_POLICY_VERSION:'reviewed',
};
const now=new Date('2026-12-26T07:00:00Z');
const candidate=(id:string)=>({id,orderId:'order-'+id,position:now});
const fixture=(overrides:Record<string,string|undefined>={},carrier?:{reconcileDue(limit:number):Promise<{checked:number;review:number}>})=>{
 const action=jest.fn().mockResolvedValue(null);
 const calls: {query:string;values:unknown[]}[]=[];
 const db={$queryRaw:jest.fn().mockImplementation((input:{text:string;values:unknown[]})=>{
   calls.push({query:input.text,values:input.values});
   if(input.text.includes('FROM "MarketCommercialPaymentIntent" i')&&input.text.includes('"position"'))return Promise.resolve([candidate('payment')]);
   if(input.text.includes('FROM "MarketCommercialOrder" o')&&input.text.includes('"position"'))return Promise.resolve([candidate('prepayment')]);
   if(input.text.includes('FROM "MarketCommercialHandover" h')&&input.text.includes('"position"'))return Promise.resolve([candidate('handover')]);
   if(input.text.includes('FROM "MarketCommercialRefundIntent" r')&&input.text.includes('"position"'))return Promise.resolve([candidate('refund')]);
   return Promise.resolve([]);
 }),$transaction:jest.fn().mockImplementation(fn=>fn({$queryRaw:async()=>[{zone:'UTC',now}]}))};
 const order={reconcilePayment:jest.fn().mockResolvedValue(null),dispatchPayment:action,expireDue:jest.fn().mockResolvedValue({released:2,skipped:0,needsReview:['not-for-output']})};
 const fulfillment={refreshPrepayment:jest.fn().mockResolvedValue(null),reconcileSettlement:jest.fn().mockResolvedValue(null),dispatchSettlement:action,handover:action};
 const refund={recoverClaimedRefund:jest.fn().mockResolvedValue(null),dispatch:action,intake:action,disposition:action,prepareCancellation:action};
 const merchant={} as LiveYooKassaMerchant,merchantFactory=jest.fn().mockReturnValue(merchant);
 const worker=new MarketCommercialRecoveryWorker(db as unknown as PrismaService,order as unknown as MarketCommercialOrderService,
   fulfillment as unknown as MarketCommercialFulfillmentService,refund as unknown as MarketCommercialRefundService,
   {env:{...env,...overrides},merchantFactory,carrier});
 return {worker,calls,db,order,fulfillment,refund,merchant,merchantFactory,action};
};

test('recovery is dormant without explicit opt-in and in synthetic, offline, checkout preview',async()=>{
 for(const overrides of [{USD_MARKET_COMMERCIAL_RECOVERY_ENABLED:undefined},{USD_VENUE_LAN_MODE:'true'},
  {USD_SYNTHETIC_CANDIDATE:'true'},{USD_MARKET_SANDBOX_CHECKOUT_ENABLED:'true'},{USD_CDEK_ORDER_PREVIEW:'true'}]){
  const {worker,db,merchantFactory,order}=fixture(overrides);
  await expect(worker.runOnce()).resolves.toEqual({attempted:0,failed:0,expired:0,expiryReview:0,carrierChecked:0,carrierReview:0});
  expect(db.$transaction).not.toHaveBeenCalled();expect(order.expireDue).not.toHaveBeenCalled();expect(merchantFactory).not.toHaveBeenCalled();
 }
});

test('rebuilds bounded work from durable candidates while sales are paused; never dispatches, creates or restocks',async()=>{
 const {worker,calls,order,fulfillment,refund,merchant,action}=fixture();
 await expect(worker.runOnce()).resolves.toEqual({attempted:4,failed:0,expired:2,expiryReview:1,carrierChecked:0,carrierReview:0});
 expect(order.reconcilePayment).toHaveBeenCalledWith('order-payment','payment',merchant);
 expect(fulfillment.refreshPrepayment).toHaveBeenCalledWith('order-prepayment',merchant);
 expect(fulfillment.reconcileSettlement).toHaveBeenCalledWith('order-handover','handover',merchant);
 expect(refund.recoverClaimedRefund).toHaveBeenCalledWith('order-refund','refund',merchant);
 expect(action).not.toHaveBeenCalled();
 expect(calls).toHaveLength(4);
 expect(calls.every(call=>call.query.includes('LIMIT 1'))).toBe(true);
 expect(calls.find(c=>c.query.includes('"MarketCommercialHandover" h'))?.query).not.toContain("'PREPARED'");
 expect(calls.find(c=>c.query.includes('"MarketCommercialRefundIntent" r')&&c.query.includes('"position"'))?.query).not.toContain("'PREPARED'");
});

test('non-overlap and cursor: failed oldest candidate does not starve other evidence',async()=>{
 const {worker,db,order,calls}=fixture();
 let release!:(v:unknown)=>void;
 order.reconcilePayment.mockReturnValueOnce(new Promise(resolve=>{release=resolve;}));
 const first=worker.runOnce();
 await expect(worker.runOnce()).resolves.toEqual({attempted:0,failed:0,expired:0,expiryReview:0,carrierChecked:0,carrierReview:0});
 for(let i=0;i<5 && !release;i++)await Promise.resolve();
 expect(release).toBeDefined();release(null);
 await first;
 order.reconcilePayment.mockRejectedValueOnce(new Error('supplier data must not be logged'));
 await expect(worker.runOnce()).resolves.toEqual({attempted:4,failed:1,expired:2,expiryReview:1,carrierChecked:0,carrierReview:0});
 expect(db.$transaction).toHaveBeenCalledTimes(2);
 expect(calls.some(({query,values})=>query.includes('>')&&values.includes('payment'))).toBe(true);
});

test('with missing live credentials only safe existing reservation expiry can run',async()=>{
 const {worker,order,fulfillment,refund,merchantFactory}=fixture({USD_YK_LIVE_SECRET:undefined});
 await expect(worker.runOnce()).resolves.toEqual({attempted:0,failed:0,expired:2,expiryReview:1,carrierChecked:0,carrierReview:0});
 expect(order.expireDue).toHaveBeenCalled();
 expect(order.reconcilePayment).not.toHaveBeenCalled();
 expect(fulfillment.refreshPrepayment).not.toHaveBeenCalled();
 expect(refund.recoverClaimedRefund).not.toHaveBeenCalled();
 expect(merchantFactory).not.toHaveBeenCalled();
});

test('carrier-only GET recovery works with YooKassa unavailable, receives a bounded limit, and refuses sandbox or writer impersonation',async()=>{
 const carrier={reconcileDue:jest.fn<(limit:number)=>Promise<{checked:number;review:number}>>().mockResolvedValue({checked:2,review:1})};
 const overrides={USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED:'true',USD_CDEK_LIVE_ENABLED:'true',USD_CDEK_LIVE_SHIPMENTS_ENABLED:'false',USD_YK_LIVE_SECRET:undefined};
 const {worker,merchantFactory}=fixture(overrides,carrier);
 await expect(worker.runOnce()).resolves.toMatchObject({attempted:0,carrierChecked:2,carrierReview:1});
 expect(carrier.reconcileDue).toHaveBeenLastCalledWith(4);
 expect(merchantFactory).not.toHaveBeenCalled();
 await fixture({...overrides,USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED:'false'},carrier).worker.runOnce();
 await fixture({...overrides,USD_CDEK_LIVE_ENABLED:'false'},carrier).worker.runOnce();
 await fixture({...overrides,USD_VENUE_LAN_MODE:'true'},carrier).worker.runOnce();
 expect(carrier.reconcileDue).toHaveBeenCalledTimes(1);
});

test('a slow carrier read does not block a later financial/expiry pass or duplicate an in-flight poll',async()=>{
 let finish!:(value:{checked:number;review:number})=>void;
 const carrier={reconcileDue:jest.fn<(limit:number)=>Promise<{checked:number;review:number}>>()
   .mockImplementation(()=>new Promise(resolve=>{finish=resolve;}))};
 const {worker,order}=fixture({USD_MARKET_COMMERCIAL_CDEK_TRACKING_ENABLED:'true',USD_CDEK_LIVE_ENABLED:'true'},carrier);
 const first=worker.runOnce();
 for(let i=0;i<20;i++)await Promise.resolve();
 await expect(worker.runOnce()).resolves.toMatchObject({attempted:4,expired:2,carrierChecked:0});
 expect(order.reconcilePayment).toHaveBeenCalledTimes(2);
 expect(carrier.reconcileDue).toHaveBeenCalledTimes(1);
 finish({checked:1,review:0});
 await expect(first).resolves.toMatchObject({carrierChecked:1});
});
