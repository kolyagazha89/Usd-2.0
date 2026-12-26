import {randomUUID} from 'node:crypto';
import {LEGACY_MARKET_RETURN_ORIGIN,prepareLivePayment} from './yookassa-live';
import {YooKassaExternalFullRefundReader,type ExternalRefundScope} from './yookassa-external-full-refund';

const now=Date.parse('2026-12-26T07:15:00Z'),time=(d:number)=>new Date(now+d).toISOString();
const shopId='1001000',merchant={shopId,fiscalProvider:'yoo_receipt',taxSystemCode:1,policyVersion:'verified-policy',returnOrigin:'https://usd-russia.ru'} as const;
const policy={merchant:{...merchant,secret:'live_fixture_no_network'},reference:'seller-cash-policy-12',tender:'cashless',protocol:'USD_EXTERNAL_POST_ISSUE_RETURN_EVIDENCE_V1'} as const;
const amounts={value:'50.00',currency:'RUB'},paymentId=randomUUID(),refundId=randomUUID(),receiptId='rt-'+randomUUID(),prepayId='rt-'+randomUUID(),settlementId='rt-'+randomUUID();
const original=prepareLivePayment({version:1,orderId:'sale-1',operationId:randomUUID(),quoteVersion:1,preparedAtMs:now-120_000,expiresAtMs:now-50_000,
 receiving:{method:'PICKUP',warehouseId:'wh'},merchant,customer:{email:'fixture@example.invalid'},currency:'RUB',goodsMinor:5000,feeMinor:0,totalMinor:5000,
 lines:[{kind:'PRODUCT',skuId:'sku-1',description:'Fixture item',quantity:2,unitMinor:2500,vatCode:1,paymentSubject:'commodity',marking:'NOT_REQUIRED'}]});
const payment={id:paymentId,paid:true,test:false,status:'succeeded',recipient:{account_id:shopId},amount:amounts,refunded_amount:amounts,
 metadata:{market_order_id:original.orderId,market_attempt_id:original.operationId,market_quote_digest:original.digest},created_at:time(-100_000),captured_at:time(-99_000)};
const refund={id:refundId,payment_id:paymentId,status:'succeeded',created_at:time(-2000),amount:amounts,receipt_registration:'succeeded'};
const fiscalStorageNumber='1234567890123456';
const receipt=(id:string,type:'payment'|'refund',registration:number,tender:'cashless'|'prepayment',mode:'full_payment'|'full_prepayment',document:string)=>({
 id,type,...(type==='refund'?{refund_id:refundId}:{payment_id:paymentId}),status:'succeeded',registered_at:time(registration),
 fiscal_storage_number:fiscalStorageNumber,fiscal_document_number:document,fiscal_attribute:'12223333',tax_system_code:1,
 items:[{description:'Fixture item',quantity:2,amount:{value:'25.00',currency:'RUB'},vat_code:1,payment_subject:'commodity',payment_mode:mode}],
 settlements:[{type:tender,amount:amounts}],
});
const prepayment=receipt(prepayId,'payment',-98_000,'cashless','full_prepayment','101'),beforeReturn=receipt(settlementId,'payment',-25_000,'prepayment','full_payment','102');
const fullReturn=receipt(receiptId,'refund',-1000,'cashless','full_payment','103');
const preProof={providerReceiptId:prepayId,registeredAtMs:now-98_000,fiscalStorageNumber,fiscalDocumentNumber:'101',fiscalAttribute:'12223333',reportedTaxSystemCode:1};
const settleProof={...preProof,providerReceiptId:settlementId,registeredAtMs:now-25_000,fiscalDocumentNumber:'102'};
const scope:ExternalRefundScope={paymentId,original,intakeAtMs:now-10_000,localPaidAtMs:now-99_000,prepayment:preProof,settlement:settleProof};
function setup(change?: (path:string,body:unknown)=>unknown){
 const paths:string[]=[];
 const reader=new YooKassaExternalFullRefundReader(policy,(async(raw:string,init:RequestInit)=>{
  const u=new URL(raw);expect(u.origin).toBe('https://api.yookassa.ru');expect(init.method).toBe('GET');expect(init.body).toBeUndefined();
  paths.push(u.pathname+u.search);
  const responses:Record<string,unknown>={
   '/v3/me':{account_id:shopId,test:false,status:'enabled',fiscalization:{provider:'yoo_receipt',enabled:true}},
   ['/v3/payments/'+paymentId]:payment,
   ['/v3/refunds?payment_id='+paymentId]:{type:'list',items:[refund]},
   ['/v3/refunds/'+refundId]:refund,
   ['/v3/receipts?payment_id='+paymentId]:{type:'list',items:[prepayment,beforeReturn,fullReturn]},
   ['/v3/receipts?refund_id='+refundId]:{type:'list',items:[fullReturn]},
   ['/v3/receipts/'+prepayId]:prepayment,
   ['/v3/receipts/'+settlementId]:beforeReturn,
   ['/v3/receipts/'+receiptId]:fullReturn,
  };
  const path=u.pathname+u.search;expect(responses[path]).toBeDefined();
  const response=change?change(path,responses[path]):responses[path];return response instanceof Response?response:Response.json(response);
 }) as typeof fetch,()=>now);
 return {reader,paths};
}
it('recognizes exact independently observed post-issue evidence with GET only',async()=>{
 const {reader,paths}=setup(),result=await reader.read(scope);
 expect(result).toEqual({state:'EXACT_EXTERNAL_EVIDENCE',observedAtMs:now,refundId,receiptId,registerAtMs:now-1000,refundCreatedAtMs:now-2000,
  fiscalStorageNumber,fiscalDocumentNumber:'103',fiscalAttribute:'12223333',amountMinor:5000});
 expect(paths).toHaveLength(9);
 expect(JSON.stringify(result)).not.toContain('fixture@example.invalid');
});
it('reconciles an exact legacy-origin immutable order using current canonical merchant; never rewrites its provider metadata',async()=>{
 const historical=prepareLivePayment({...original,merchant:{...merchant,returnOrigin:LEGACY_MARKET_RETURN_ORIGIN}});
 const t=setup((path,obj)=>path==='/v3/payments/'+paymentId?{...payment,metadata:{...payment.metadata,market_quote_digest:historical.digest}}:obj);
 expect(await t.reader.read({...scope,original:historical})).toMatchObject({state:'EXACT_EXTERNAL_EVIDENCE',refundId,receiptId});expect(t.paths).toHaveLength(9);
 const wrong=setup();expect(await wrong.reader.read({...scope,original:prepareLivePayment({...historical,merchant:{...historical.merchant,policyVersion:'changed'}})})).toMatchObject({state:'REVIEW',reason:'LOCAL_SCOPE'});expect(wrong.paths).toHaveLength(0);
 expect(()=>new YooKassaExternalFullRefundReader({...policy,merchant:{...policy.merchant,returnOrigin:LEGACY_MARKET_RETURN_ORIGIN}},(() => {throw Error('network forbidden');}) as typeof fetch)).toThrow('EXTERNAL_REFUND_EVIDENCE_NOT_CONFIGURED');
});
it('native full prepayment return is a conflict even when money did return',async()=>{
 const {reader}=setup((path,obj)=>path==='/v3/receipts/'+receiptId?receipt(receiptId,'refund',-1000,'cashless','full_prepayment','103'):obj);
 expect(await reader.read(scope)).toMatchObject({state:'REVIEW',reason:'FISCAL_MISMATCH'});
});
it.each([
 ['/v3/me',{account_id:'999',test:false,status:'enabled',fiscalization:{provider:'yoo_receipt',enabled:true}}],
 ['/v3/payments/'+paymentId,{...payment,metadata:{...payment.metadata,market_quote_digest:'wrong'}}],
 ['/v3/refunds?payment_id='+paymentId,{type:'list',items:[refund,refund]}],
 ['/v3/refunds/'+refundId,{...refund,created_at:time(-60_000)}],
 ['/v3/refunds/'+refundId,{...refund,amount:{...amounts,value:'49.99'}}],
 ['/v3/refunds/'+refundId,{...refund,metadata:{market_refund_id:'foreign-native-attempt'}}],
 ['/v3/receipts?refund_id='+refundId,{type:'list',items:[fullReturn,{...fullReturn,id:'second'}]}],
 ['/v3/receipts/'+prepayId,{...prepayment,fiscal_document_number:'99'}],
 ['/v3/receipts/'+receiptId,{...fullReturn,fiscal_document_number:'000102'}],
 ['/v3/receipts/'+receiptId,{...fullReturn,settlements:[{type:'prepayment',amount:amounts}]}],
 ['/v3/receipts/'+receiptId,{...fullReturn,items:[{...fullReturn.items[0],quantity:1}]}],
 ['/v3/receipts/'+receiptId,{...fullReturn,registered_at:'2026-12-32T07:15:00Z'}],
 ])('keeps contradictory payment or fiscal history under review (%s)',async (route,bad)=>{
 const {reader}=setup((path,obj)=>path===route?bad:obj);
 expect((await reader.read(scope)).state).toBe('REVIEW');
});
it('keeps missing receipt, provider lag and unavailable service distinct from evidence',async()=>{
 const future=setup((path,obj)=>path==='/v3/receipts?refund_id='+refundId?{type:'list',items:[]}:obj);
 expect(await future.reader.read(scope)).toMatchObject({state:'PENDING',reason:'FISCAL_PENDING'});
 const down=setup((path,obj)=>path==='/v3/payments/'+paymentId?Response.json({secret:'redacted'},{status:503}):obj);
 expect(await down.reader.read(scope)).toMatchObject({state:'UNAVAILABLE',reason:'PROVIDER_UNAVAILABLE'});
 const notSeen=setup((path,obj)=>path==='/v3/refunds?payment_id='+paymentId?{type:'list',items:[]}:
  path==='/v3/payments/'+paymentId?{...payment,refunded_amount:{currency:'RUB',value:'0.00'}}:obj);
 expect(await notSeen.reader.read(scope)).toMatchObject({state:'PENDING',reason:'MONEY_NOT_OBSERVED'});
});
