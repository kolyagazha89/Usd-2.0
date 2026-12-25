import {buildCommercialPayment,fiscalPolicyDigest,sealCommercialPayment,openCommercialPayment,validateCommercialObservation} from './market-commercial-payment-snapshot';
import {randomUUID} from 'node:crypto';
import type {LivePaymentObservation} from './provider-live/yookassa-live';
const order={id:'order',warehouseId:'wh',receivingMethod:'PICKUP' as const,stageId:null,goodsMinor:12345,feeMinor:0,totalMinor:12345,currency:'RUB',
 expiresAt:new Date('2026-01-01T10:05:00Z'),lines:[{inventory:{skuId:'sku'},title:'Товар',variant:'Чёрный · M',quantity:1,priceMinor:12345}]};
const merchant={shopId:'1001000',fiscalProvider:'yoo_receipt' as const,taxSystemCode:1,policyVersion:'approved',returnOrigin:'https://app.usd-russia.ru'};
const now=Date.parse('2026-01-01T10:00:00Z'),operation=randomUUID();
const frozen=buildCommercialPayment(order,operation,now,'fixture@example.invalid',{requestKey:randomUUID(),merchant,classifications:[{skuId:'sku',vatCode:1,marking:'NOT_REQUIRED'}]});
const evidence={state:'SUCCEEDED' as const,providerId:'payment',amountMinor:12345,refundedMinor:0,createdAtMs:now,capturedAtMs:now,
 confirmationUrl:null,observedAtMs:now};
test('canonical fiscal payload is encrypted at rest and bound to the exact order, provider shop, digest and amount',()=>{
 const previous=process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY;
 try{
  process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY=Buffer.alloc(32,7).toString('base64url');
  const snapshotCipher=sealCommercialPayment(frozen);
  const row={orderId:order.id,id:frozen.operationId,snapshotDigest:frozen.digest,snapshotCipher,shopId:merchant.shopId,amountMinor:order.totalMinor,currency:'RUB',fiscalPolicyHash:fiscalPolicyDigest(frozen)};
  expect(snapshotCipher.includes('fixture@example.invalid')).toBe(false);expect(openCommercialPayment(row)).toEqual(frozen);
  expect(()=>openCommercialPayment({...row,amountMinor:1})).toThrow('Снимок коммерческой');
  expect(()=>openCommercialPayment({...row,id:randomUUID()})).toThrow('Снимок коммерческой');
  expect(()=>openCommercialPayment({...row,snapshotDigest:'a'.repeat(64)})).toThrow('Снимок коммерческой');
 }finally{if(previous===undefined)delete process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY;else process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY=previous}
});
test('unclassified/marked SKUs or unrelated fiscal lines cannot create canonical intent',()=>{
 for(const classifications of [[{skuId:'sku',vatCode:1,marking:'REQUIRED'}],[{skuId:'unknown',vatCode:1,marking:'NOT_REQUIRED'}],[]]){
  expect(()=>buildCommercialPayment(order,operation,now,'fixture@example.invalid',{requestKey:randomUUID(),merchant,classifications:classifications as any})).toThrow('Фискальные настройки');
 }
});
test('bound strict on-time paid, late and unpaid observations have separate semantics',()=>{
 expect(()=>validateCommercialObservation(frozen,evidence,now)).not.toThrow();
 expect(()=>validateCommercialObservation(frozen,{...evidence,state:'CANCELED',capturedAtMs:null},now)).not.toThrow();
 expect(()=>validateCommercialObservation(frozen,{...evidence,state:'LATE_SUCCESS',capturedAtMs:order.expiresAt.getTime(),observedAtMs:order.expiresAt.getTime()},order.expiresAt.getTime())).not.toThrow();
});
test.each([
 {...evidence,amountMinor:1},{...evidence,providerId:''},{...evidence,refundedMinor:1},
 {...evidence,capturedAtMs:null},{...evidence,state:'LATE_SUCCESS'},{...evidence,state:'CANCELED'},
 {...evidence,capturedAtMs:now+60_000},{...evidence,observedAtMs:now+60_000},
])('incomplete or contradictory typed proof cannot authorize payment/release #%#',raw=>{
 expect(()=>validateCommercialObservation(frozen,raw as LivePaymentObservation,now)).toThrow('Снимок коммерческой');
});
