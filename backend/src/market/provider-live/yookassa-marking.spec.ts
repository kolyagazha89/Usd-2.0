import {randomUUID} from 'node:crypto';
import {parseLightIndustryMark} from '../market-marking-policy';
import {AtolMarkedCashRegister, atolMarkedReceiptItem, type MarkVerificationCommand} from './yookassa-marking';

const NOW=Date.parse('2026-12-26T07:10:00.000Z');
const raw='010460123456789321SERIAL1234567\x1d91abcd\x1d92'+'m'.repeat(44);
const code=parseLightIndustryMark(raw),providerId='mcc-'+randomUUID(),chzId=randomUUID();
const shopId='12345';
const config={shopId,secret:'live_fixture_not_a_secret',provider:'atol',env:'PRODUCTION',protocol:'USD_ATOL_TS_PIOT_FFD12_V1',
 policyVersion:'usd-atol-v1',registeredFfd:'1.2',mode:'payment_then_receipt',registerRef:'kkt-acceptance-2026',piotRef:'registry-proof-9',
 acceptanceRef:'internal-acceptance-2026',warehouseId:'warehouse-id',sellerInn:'7707083893',fiscalStorageNumber:'9288000100115785',
 taxSystemCode:1,timezone:4} as const;
const item={mark_code_info:{gs_1m:Buffer.from(raw).toString('base64')},product_group:1,price:{value:'1499.99',currency:'RUB'}};
const settings={account_id:shopId,itn:config.sellerInn,status:'enabled',test:false,fiscalization:{enabled:true,provider:'atol'}};
const entry={...item,result:{decision:'allowed',verification_details:{request_id:chzId,request_timestamp:String(NOW)},
 product_details:{gtin:code.gtin,product_groups:[1],package_type:'unit',sale_status:'not_sold',blocking_details:{status:'not_blocked'}}}};
const response={id:providerId,status:'succeeded',created_at:new Date(NOW).toISOString(),items:[entry]};
function setup(reply:unknown=response,me:unknown=settings){
 const calls:{url:string;init:RequestInit}[]=[];
 const fetcher=((url:string,init:RequestInit)=>{
  calls.push({url,init});
  return Promise.resolve(url.endsWith('/me')?Response.json(me):reply instanceof Response?reply:Response.json(reply));
 }) as typeof fetch;
 const merchant=new AtolMarkedCashRegister(config,fetcher,()=>NOW);
 const input:MarkVerificationCommand={requestKey:randomUUID(),policyHash:merchant.policyHash,markCode:raw,codeHash:code.codeHash,
  unitMinor:149999,createdAtMs:NOW,dispatchUntilMs:NOW+30_000};
 return {calls,merchant,input};
}

describe('YooKassa official ATOL/TS PiOT marking preliminary verification',()=>{
 it('runs real documented wire, identifies exact mark and never yields its raw code or key in evidence',async()=>{
  const {calls,merchant,input}=setup();
  expect(await merchant.verify(input)).toEqual({state:'ALLOWED',providerId,requestId:chzId,requestTimestampMs:NOW,observedAtMs:NOW});
  expect(calls.map(c=>[c.url,c.init.method])).toEqual([['https://api.yookassa.ru/v3/me','GET'],['https://api.yookassa.ru/v3/mark_code_verifications','POST']]);
  const post=calls[1].init;
  expect(post.headers).toEqual({Accept:'application/json',Authorization:'Basic '+Buffer.from(shopId+':'+config.secret).toString('base64'),'Idempotence-Key':input.requestKey,'Content-Type':'application/json'});
  expect(JSON.parse(String(post.body))).toEqual({items:[item]});
  expect(post.redirect).toBe('error');
 });
 it.each([
  {...settings,test:true}, {...settings,account_id:'other'}, {...settings,status:'disabled'}, {...settings,fiscalization:{enabled:true,provider:'yoo_receipt'}},
  {...settings,fiscalization:{enabled:false,provider:'atol'}},
 ])('does not send a code without active same-merchant product mode',async me=>{
  const {merchant,input,calls}=setup(response,me);
  expect(await merchant.verify(input)).toEqual({state:'NOT_SENT'});
  expect(calls).toHaveLength(1);
 });
 it('requires an admitted real third-party cash register configuration and valid date window before any HTTP',async()=>{
  expect(()=>new AtolMarkedCashRegister({...config,secret:'test_fixture_not_a_secret'})).toThrow('MARKING_NOT_CONFIGURED');
  expect(()=>new AtolMarkedCashRegister({...config,piotRef:''})).toThrow('MARKING_NOT_CONFIGURED');
  expect(()=>new AtolMarkedCashRegister({...config,provider:'yoo_receipt'} as never)).toThrow('MARKING_NOT_CONFIGURED');
  const {merchant,input,calls}=setup();
  expect(await merchant.verify({...input,dispatchUntilMs:NOW})).toEqual({state:'NOT_SENT'});
  expect(await merchant.verify({...input,policyHash:'wrong'})).toEqual({state:'NOT_SENT'});
  expect(await merchant.verify({...input,markCode:'not-valid'})).toEqual({state:'NOT_SENT'});
  expect(calls).toHaveLength(0);
 });
 it('separates authoritative denial, cancellation, and upstream unknown',async()=>{
  const deny=setup({...response,items:[{...item,result:{decision:'prohibited',error:'mark_code_not_found'}}]});
  expect(await deny.merchant.verify(deny.input)).toEqual({state:'PROHIBITED',providerId,observedAtMs:NOW});
  const canceled=setup({id:providerId,status:'canceled',created_at:response.created_at,cancellation_details:{party:'yoo_money',reason:'mark_code_verification_expired'}});
  expect(await canceled.merchant.verify(canceled.input)).toEqual({state:'CANCELED',providerId,observedAtMs:NOW});
  const unknown=setup(Response.json({private_data:raw},{status:500}));
  expect(await unknown.merchant.verify(unknown.input)).toEqual({state:'UNKNOWN',retryable:true});
  expect(unknown.calls).toHaveLength(2); // Transport never auto-retries a POST.
 });
 it.each([
  {...response,items:[entry,entry]},
  {...response,items:[{...entry,price:{...item.price,value:'1500.00'}}]},
  {...response,items:[{...entry,mark_code_info:{gs_1m:'other'}}]},
  {...response,items:[{...entry,result:{...entry.result,verification_details:{request_id:chzId+'&extra',request_timestamp:String(NOW)}}}]},
  {...response,items:[{...entry,result:{...entry.result,verification_details:{request_id:chzId,request_timestamp:String(NOW-180_000)}}}]},
  {...response,items:[{...entry,result:{...entry.result,product_details:{sale_status:'sold'}}}]},
  {...response,items:[{...entry,result:{...entry.result,product_details:{blocking_details:{status:'blocked'}}}}]},
 ])('does not call incomplete or contradicted result a permission',async reply=>{
  const {merchant,input}=setup(reply);
  expect(await merchant.verify(input)).toEqual({state:'UNKNOWN',retryable:false});
 });
 it('binds per-unit industry fields to certified provider response and rejects expired or swapped marks',()=>{
  const {input,merchant}=setup();
  const proof={policyHash:merchant.policyHash,codeHash:code.codeHash,providerId,requestId:chzId,requestTimestampMs:NOW,observedAtMs:NOW,unitMinor:input.unitMinor};
  const line={markCode:raw,unitMinor:input.unitMinor,description:'USD футболка',vatCode:1};
  expect(atolMarkedReceiptItem(line,proof,merchant.policyHash,NOW)).toEqual({description:line.description,quantity:1,amount:item.price,vat_code:1,
   payment_subject:'marked',payment_mode:'full_payment',measure:'piece',mark_mode:'0',mark_code_info:item.mark_code_info,
   payment_subject_industry_details:[{federal_id:'030',document_number:'1944',document_date:'2023-11-21',value:'UUID='+chzId+'&Time='+NOW}]});
  expect(()=>atolMarkedReceiptItem({...line,markCode:raw.replace('SERIAL1234567','SERIAL1234568')},proof,merchant.policyHash,NOW)).toThrow('MARKING_INVALID_EVIDENCE');
  expect(()=>atolMarkedReceiptItem(line,proof,merchant.policyHash,NOW+60_001)).toThrow('MARKING_INVALID_EVIDENCE');
  expect(()=>atolMarkedReceiptItem(line,{...proof,unitMinor:100},merchant.policyHash,NOW)).toThrow('MARKING_INVALID_EVIDENCE');
 });
});

describe('ATOL marked settlement verification, read-only',()=>{
 function settlement(reply?:(receipt:Record<string,unknown>)=>unknown){
  const paymentId=randomUUID(),receiptId='rt-'+randomUUID(),prepayId='rt-'+randomUUID();
  const calls:string[]=[];
  const baseProof={codeHash:code.codeHash,providerId,requestId:chzId,requestTimestampMs:NOW,observedAtMs:NOW,unitMinor:149999};
  const merchant=new AtolMarkedCashRegister(config,(async(rawUrl:string,init:RequestInit)=>{
   const u=new URL(rawUrl);calls.push(u.pathname);
   expect(init.method).toBe('GET');
   if(u.pathname==='/v3/me')return Response.json(settings);
   if(u.pathname==='/v3/payments/'+paymentId)return Response.json({id:paymentId,
    status:'succeeded',paid:true,test:false,recipient:{account_id:shopId},metadata:{market_order_id:'fixture-order',market_quote_digest:'e'.repeat(64)},amount:item.price,refunded_amount:{value:'0.00',currency:'RUB'}});
   if(u.pathname==='/v3/receipts'&&u.searchParams.get('payment_id')===paymentId)return Response.json({type:'list',items:[prepayment,actual]});
   if(u.pathname==='/v3/receipts/'+receiptId)return Response.json(reply?reply(actual):actual);
   throw Error('unexpected fixture URL');
  }) as typeof fetch,()=>NOW);
  const proof={...baseProof,policyHash:merchant.policyHash},wire=atolMarkedReceiptItem({markCode:raw,unitMinor:149999,vatCode:1,description:'USD футболка'},proof,merchant.policyHash,NOW);
  const prepayment={id:prepayId,type:'payment',status:'succeeded',payment_id:paymentId,fiscal_storage_number:config.fiscalStorageNumber,fiscal_document_number:'123'};
  const actual={id:receiptId,type:'payment',status:'succeeded',payment_id:paymentId,fiscal_storage_number:config.fiscalStorageNumber,fiscal_document_number:'124',
   fiscal_attribute:'71234567',fiscal_provider_id:'atol-fixture-receipt',registered_at:'2026-12-26T12:10:00.000+05:00',tax_system_code:1,
   timezone:4,internet:true,settlements:[{type:'prepayment',amount:item.price}],items:[wire],fiscalization_process_options:{mark_code_verification_options:{mode:'preliminary_verification'}}};
  const input={policyHash:merchant.policyHash,orderId:'fixture-order',receiptId,paymentId,prepaymentReceiptId:prepayId,prepaymentFiscalDocument:'123',
   minimumRegisteredAtMs:NOW-1000,totalMinor:149999,items:[{...wire}],merchantSnapshotDigest:'e'.repeat(64)};
  return {calls,merchant,input,receiptId};
 }
 it('checks merchant + payment + unique addressed receipt, and returns redacted fiscal evidence',async()=>{
  const {merchant,input,calls,receiptId}=settlement();
  expect(await merchant.readMarkedSettlement(input)).toEqual({state:'REGISTERED',receiptId,registeredAtMs:NOW,fiscalStorageNumber:config.fiscalStorageNumber,
   fiscalDocumentNumber:'124',fiscalAttribute:'71234567'});
  expect(calls).toEqual(['/v3/me','/v3/payments/'+input.paymentId,'/v3/receipts','/v3/receipts/'+receiptId]);
 });
 it.each([
  (r:Record<string,unknown>)=>({...r,status:'pending'}),
  (r:Record<string,unknown>)=>({...r,fiscal_document_number:'000123'}),
  (r:Record<string,unknown>)=>({...r,registered_at:'2026-12-32T12:10:00.000+05:00'}),
  (r:Record<string,unknown>)=>({...r,items:[{...(r.items as object[])[0],mark_code_info:{gs_1m:'other'}}]}),
  (r:Record<string,unknown>)=>({...r,items:[{...(r.items as object[])[0],payment_subject_industry_details:undefined}]}),
  (r:Record<string,unknown>)=>({...r,settlements:[{type:'cashless',amount:item.price}]}),
 ])('never reports a competing, malformed, not yet registered or substituted receipt as settled',async alter=>{
  const {merchant,input}=settlement(alter);
  expect((await merchant.readMarkedSettlement(input)).state).not.toBe('REGISTERED');
 });
});
