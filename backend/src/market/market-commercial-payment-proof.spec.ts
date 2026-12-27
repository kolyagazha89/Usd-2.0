import {buildCommercialPayment,fiscalPolicyDigest,sealCommercialPayment,openCommercialPayment,openCommercialPaymentBound,validateCommercialObservation,assertCommercialSnapshotOrder} from './market-commercial-payment-snapshot';
import {randomUUID} from 'node:crypto';
import {commercialFiscalRevision} from './market-commercial-fiscal-admission';
import {LEGACY_MARKET_RETURN_ORIGIN,prepareLivePayment,type LivePaymentObservation} from './provider-live/yookassa-live';
const order={id:'order',warehouseId:'wh',receivingMethod:'PICKUP' as const,stageId:null,goodsMinor:12345,feeMinor:0,totalMinor:12345,currency:'RUB',
 expiresAt:new Date('2026-01-01T10:05:00Z'),lines:[{inventory:{skuId:'sku'},title:'Товар',variant:'Чёрный · M',quantity:1,priceMinor:12345}]};
const merchant={shopId:'1001000',fiscalProvider:'yoo_receipt' as const,taxSystemCode:1,policyVersion:'approved',returnOrigin:'https://usd-russia.ru'};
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
test('new commercial orders refuse a legacy return origin; sealed historical snapshots remain byte-compatible',()=>{
 const previous=process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY;
 try{
  process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY=Buffer.alloc(32,7).toString('base64url');
  const oldMerchant={...merchant,returnOrigin:LEGACY_MARKET_RETURN_ORIGIN};
  expect(()=>buildCommercialPayment(order,operation,now,'fixture@example.invalid',{requestKey:randomUUID(),merchant:oldMerchant,classifications:[{skuId:'sku',vatCode:1,marking:'NOT_REQUIRED'}]})).toThrow('Фискальные настройки');
  const old=prepareLivePayment({...frozen,merchant:oldMerchant});
  const approvalRevision='a'.repeat(64),snapshotCipher=sealCommercialPayment(old,approvalRevision);
  const row={orderId:order.id,id:old.operationId,snapshotDigest:old.digest,snapshotCipher,shopId:oldMerchant.shopId,amountMinor:old.totalMinor,currency:'RUB',fiscalPolicyHash:fiscalPolicyDigest(old,approvalRevision)};
  expect(openCommercialPaymentBound(row)).toEqual({intent:old,approvalRevision});
  expect(openCommercialPayment(row).merchant.returnOrigin).toBe(LEGACY_MARKET_RETURN_ORIGIN);
  expect(old.digest).not.toBe(frozen.digest);expect(fiscalPolicyDigest(old)).not.toBe(fiscalPolicyDigest(frozen));
  expect(()=>openCommercialPayment({...row,snapshotDigest:frozen.digest})).toThrow('Снимок коммерческой');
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

test('accepted delivery contributes one exact service receipt line and its immutable server quote id',()=>{
 const courier={...order,receivingMethod:'COURIER' as const,deliveryQuoteId:'accepted-quote',deliveryQuoteExpiresAt:new Date('2026-01-01T10:06:00Z'),feeMinor:456,totalMinor:12801};
 const input={requestKey:randomUUID(),merchant,classifications:[{skuId:'sku',vatCode:1,marking:'NOT_REQUIRED' as const}],deliveryVatCode:2};
 const intent=buildCommercialPayment(courier,operation,now,'fixture@example.invalid',input);
 expect(intent.receiving).toEqual({method:'COURIER',warehouseId:'wh',deliveryQuoteId:'accepted-quote'});
 expect(intent.lines.find(line=>line.kind==='DELIVERY')).toEqual({kind:'DELIVERY',description:'Доставка заказа',quantity:1,unitMinor:456,vatCode:2,paymentSubject:'service',marking:'NOT_APPLICABLE'});
 expect(()=>assertCommercialSnapshotOrder(intent,courier)).not.toThrow();
 expect(()=>assertCommercialSnapshotOrder(intent,{...courier,deliveryQuoteId:'another'})).toThrow('Снимок коммерческой');
 expect(()=>assertCommercialSnapshotOrder(intent,{...courier,feeMinor:1})).toThrow('Снимок коммерческой');
 expect(()=>buildCommercialPayment(courier,operation,now,'fixture@example.invalid',{...input,deliveryVatCode:undefined})).toThrow('Фискальные настройки');
 expect(()=>buildCommercialPayment({...courier,deliveryQuoteExpiresAt:new Date(now)},operation,now,'fixture@example.invalid',input)).toThrow('Фискальные настройки');
 expect(()=>buildCommercialPayment(order,operation,now,'fixture@example.invalid',input)).toThrow('Фискальные настройки');
 const free={...courier,feeMinor:0,totalMinor:order.totalMinor};
 expect(buildCommercialPayment(free,operation,now,'fixture@example.invalid',{...input,deliveryVatCode:undefined}).lines).toHaveLength(1);
});

test('encrypted revision binding retains historical v1 readability but new v2 pins the exact approval IDs',()=>{
 const previous=process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY;
 try{
  process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY=Buffer.alloc(32,7).toString('base64url');
  const classifications=[{skuId:'sku',vatCode:1,marking:'NOT_REQUIRED' as const,fiscalApprovalId:'fiscal-1',markingApprovalId:'mark-1'}];
  const revision=commercialFiscalRevision({merchant,classifications},['sku'],0);
  expect(commercialFiscalRevision({merchant,classifications:[{...classifications[0],fiscalApprovalId:'fiscal-2'}]},['sku'],0)).not.toBe(revision);
  expect(commercialFiscalRevision({merchant,classifications:[{...classifications[0],markingApprovalId:'mark-2'}]},['sku'],0)).not.toBe(revision);
  expect(()=>commercialFiscalRevision({merchant,classifications:[{...classifications[0],marking:'REQUIRED'}]},['sku'],0)).toThrow('фискальные');
  expect(()=>commercialFiscalRevision({merchant,classifications},['sku'],1)).toThrow('фискальные');
  expect(()=>commercialFiscalRevision({merchant,classifications,deliveryVatCode:1},['sku'],0)).toThrow('фискальные');
  const row={orderId:order.id,id:frozen.operationId,snapshotDigest:frozen.digest,snapshotCipher:sealCommercialPayment(frozen,revision),
   shopId:merchant.shopId,amountMinor:order.totalMinor,currency:'RUB',fiscalPolicyHash:fiscalPolicyDigest(frozen,revision)};
  expect(openCommercialPaymentBound(row)).toEqual({intent:frozen,approvalRevision:revision});
  expect(openCommercialPayment(row)).toEqual(frozen);
  expect(()=>openCommercialPayment({...row,fiscalPolicyHash:fiscalPolicyDigest(frozen)})).toThrow('Снимок коммерческой');
  expect(()=>openCommercialPayment({...row,snapshotCipher:row.snapshotCipher.replace(/^v2/, 'v1')})).toThrow('Снимок коммерческой');
  expect(openCommercialPaymentBound({...row,snapshotCipher:sealCommercialPayment(frozen),fiscalPolicyHash:fiscalPolicyDigest(frozen)})).toEqual({intent:frozen,approvalRevision:undefined});
 }finally{if(previous===undefined)delete process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY;else process.env.USD_MARKET_PAYMENT_SNAPSHOT_KEY=previous}
});
