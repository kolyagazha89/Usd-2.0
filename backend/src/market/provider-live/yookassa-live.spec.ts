import {describe,expect,it,jest} from '@jest/globals';
import {LEGACY_MARKET_RETURN_ORIGIN,LIVE_MARKET_RETURN_ORIGIN,sameLiveMerchantPolicyForEvidence,prepareLivePayment,LiveYooKassaMerchant,type LivePaymentInput,type LivePaymentIntent,type LiveMerchantConfig} from './yookassa-live';

const now=Date.parse('2026-12-26T00:00:00.000Z');
const op='3fa85f64-5717-4562-b3fc-2c963f66afa6';
const paymentId='24e89cb0-000f-5000-9000-1de77fa0d6df';
const receiptId='rt-2da5c87d-0384-50e8-a7f3-8d5646dd9e10';
const policy={shopId:'100500',fiscalProvider:'yoo_receipt',taxSystemCode:2,policyVersion:'approved-v1',returnOrigin:'https://usd-russia.ru'} as const;
const config:LiveMerchantConfig={...policy,secret:'live_fixture_not_a_real_secret'};
function input():LivePaymentInput{return {version:1,orderId:'order-001',operationId:op,quoteVersion:3,preparedAtMs:now,expiresAtMs:now+60_000,
 receiving:{method:'COURIER',warehouseId:'wh-1',deliveryQuoteId:'quote-1'},merchant:policy,customer:{email:'fixture@example.invalid',phone:'+79000000000'},currency:'RUB',goodsMinor:20000,feeMinor:3000,totalMinor:23000,
 lines:[{kind:'PRODUCT',skuId:'sku-1',description:'Держатель USD',quantity:2,unitMinor:10000,vatCode:11,paymentSubject:'commodity',marking:'NOT_REQUIRED'},
  {kind:'DELIVERY',description:'Доставка заказа',quantity:1,unitMinor:3000,vatCode:1,paymentSubject:'service',marking:'NOT_APPLICABLE'}]};}
const prepare=()=>prepareLivePayment(input());
const me={account_id:config.shopId,status:'enabled',test:false,fiscalization:{enabled:true,provider:'yoo_receipt'}};
function payment(i:LivePaymentIntent,extra:Record<string,unknown>={}){return {id:paymentId,status:'succeeded',paid:true,amount:{value:'230.00',currency:'RUB'},captured_at:new Date(now+1000).toISOString(),created_at:new Date(now).toISOString(),recipient:{account_id:config.shopId},metadata:{market_order_id:i.orderId,market_attempt_id:i.operationId,market_quote_digest:i.digest},refunded_amount:{value:'0.00',currency:'RUB'},test:false,...extra};}
function receipt(i:LivePaymentIntent,extra:Record<string,unknown>={}){return {id:receiptId,type:'payment',payment_id:paymentId,status:'succeeded',registered_at:new Date(now+2000).toISOString(),fiscal_document_number:'3997',fiscal_storage_number:'9288000100115786',fiscal_attribute:'2617603922',tax_system_code:2,
 items:i.lines.map(l=>({description:l.description,quantity:l.quantity,amount:{value:(l.unitMinor/100).toFixed(2),currency:'RUB'},vat_code:l.vatCode,payment_subject:l.paymentSubject,payment_mode:'full_prepayment'})),settlements:[{type:'cashless',amount:{value:'230.00',currency:'RUB'}}],...extra};}
function transport(...responses:(unknown|Error|Response)[]){const calls:{url:string;init:RequestInit}[]=[];
 const http=jest.fn(async (url:URL|RequestInfo,init?:RequestInit)=>{calls.push({url:String(url),init:init??{}});if(responses.length===0)throw new Error('unexpected network request');const next=responses.shift();if(next instanceof Error)throw next;if(next instanceof Response)return next;return new Response(JSON.stringify(next),{headers:{'content-type':'application/json'}});});
 return {calls,http: http as typeof fetch};}
const clock=(value=now+2000)=>()=>value;

describe('live YooKassa immutable payment foundation',()=>{
 it('creates a deterministic, deeply frozen independent snapshot, preserving explicit taxes and contacts',()=>{
  const data=input(),i=prepareLivePayment(data);expect(i.digest).toMatch(/^[a-f0-9]{64}$/);expect(prepareLivePayment({...data,lines:[...data.lines].reverse()}).digest).toBe(i.digest);
  expect(Object.isFrozen(i)).toBe(true);expect(Object.isFrozen(i.lines[0])).toBe(true);expect(Object.isFrozen(i.merchant)).toBe(true);
  data.lines[0].description='edited after placement';expect(i.lines.find(l=>l.kind==='PRODUCT')?.description).toBe('Держатель USD');expect(prepareLivePayment(data).digest).not.toBe(i.digest);
 });
 it.each([
  (v:LivePaymentInput)=>{v.goodsMinor=1;}, (v:LivePaymentInput)=>{v.currency='USD' as 'RUB';}, (v:LivePaymentInput)=>{v.customer.email='';},
  (v:LivePaymentInput)=>{v.lines[0].marking='REQUIRED';}, (v:LivePaymentInput)=>{v.lines[0].marking='UNCLASSIFIED';},
  (v:LivePaymentInput)=>{v.lines[0].vatCode=undefined as unknown as number;}, (v:LivePaymentInput)=>{v.lines[0].paymentSubject='service';},
  (v:LivePaymentInput)=>{v.lines[0].quantity=1.5;}, (v:LivePaymentInput)=>{v.merchant={...v.merchant,returnOrigin:'https://evil.invalid'};},
  (v:LivePaymentInput)=>{v.merchant={...v.merchant,taxSystemCode:0};}, (v:LivePaymentInput)=>{v.operationId='another-key';},
  (v:LivePaymentInput)=>{v.receiving={method:'PICKUP',warehouseId:'wh-1'};}, (v:LivePaymentInput)=>{v.receiving={...v.receiving,stageId:'unexpected'} as LivePaymentInput['receiving'];},
  (v:LivePaymentInput)=>{v.customer.email='fixture\u0000@example.invalid';}, (v:LivePaymentInput)=>{v.lines.push({...v.lines[0]});},
 ])('rejects invalid/incomplete or unsupported trusted inputs before any transport', mutate=>{const v=input();mutate(v);expect(()=>prepareLivePayment(v)).toThrow();});
 it('refuses a test key before network and requires current live shop and fiscal attestation',async()=>{
  const i=prepare(),t=transport({...me,test:true});expect(()=>new LiveYooKassaMerchant({...config,secret:'test_fixture_not_a_real_secret'},t.http,clock())).toThrow();
  await expect(new LiveYooKassaMerchant(config,t.http,clock()).dispatch(i)).rejects.toMatchObject({code:'NOT_SENT'});expect(t.calls.map(c=>c.init.method)).toEqual(['GET']);
 });
 it.each([{account_id:'other'},{status:'disabled'},{fiscalization:{enabled:true,provider:'atol'}},{fiscalization:{enabled:false,provider:'yoo_receipt'}}])('rejects mismatched merchant or fiscal settings',async extra=>{
  const i=prepare(),t=transport({...me,...extra});await expect(new LiveYooKassaMerchant(config,t.http,clock()).dispatch(i)).rejects.toMatchObject({code:'NOT_SENT'});expect(t.calls).toHaveLength(1);
 });
 it('sends one immutable native receipt POST using only the fixed provider and independently GET-verifies it',async()=>{
  const i=prepare(),p=payment(i),t=transport(me,p,p),m=new LiveYooKassaMerchant(config,t.http,clock());expect(await m.dispatch(i)).toMatchObject({state:'SUCCEEDED',providerId:paymentId,capturedAtMs:now+1000});
  expect(t.calls.map(c=>[c.init.method,c.url])).toEqual([['GET','https://api.yookassa.ru/v3/me'],['POST','https://api.yookassa.ru/v3/payments'],['GET','https://api.yookassa.ru/v3/payments/'+paymentId]]);
  const {init}=t.calls[1];const headers=new Headers(init.headers);expect(headers.get('Idempotence-Key')).toBe(op);expect(headers.get('authorization')).toBe('Basic '+Buffer.from(config.shopId+':'+config.secret).toString('base64'));expect(init.redirect).toBe('error');
  expect(JSON.parse(String(init.body))).toEqual({amount:{currency:'RUB',value:'230.00'},capture:true,confirmation:{type:'redirect',return_url:'https://usd-russia.ru/market/orders/order-001'},description:'Заказ USD order-001',metadata:{market_order_id:i.orderId,market_attempt_id:op,market_quote_digest:i.digest},receipt:{customer:{email:'fixture@example.invalid',phone:'79000000000'},items:expect.arrayContaining([{description:'Держатель USD',quantity:'2.000',amount:{value:'100.00',currency:'RUB'},vat_code:11,payment_subject:'commodity',payment_mode:'full_prepayment'},{description:'Доставка заказа',quantity:'1.000',amount:{value:'30.00',currency:'RUB'},vat_code:1,payment_subject:'service',payment_mode:'full_prepayment'}])}});
 });
 it('retains the exact previously saved app-origin digest for read/recovery, but never sends a new payment from it',async()=>{
  const old=prepareLivePayment({...input(),merchant:{...policy,returnOrigin:LEGACY_MARKET_RETURN_ORIGIN}});
  // Fixed digest from the predecessor implementation, not derived from canonical replacement.
  expect(old.digest).toBe('ee0d024dc9ba1f4e2c92e55ad0b0b1899e43236e25fcaa2ced1293e835c92b0c');
  expect(prepareLivePayment(old)).toEqual(old);expect(old.digest).not.toBe(prepare().digest);
  const blocked=transport();expect(()=>new LiveYooKassaMerchant({...config,returnOrigin:LEGACY_MARKET_RETURN_ORIGIN},blocked.http,clock())).toThrow('INVALID_CONFIG');
  await expect(new LiveYooKassaMerchant(config,blocked.http,clock()).dispatch(old)).rejects.toMatchObject({code:'NOT_SENT'});
  const tampered={...old,merchant:{...old.merchant,returnOrigin:LIVE_MARKET_RETURN_ORIGIN}};
  await expect(new LiveYooKassaMerchant(config,blocked.http,clock()).dispatch(tampered)).rejects.toMatchObject({code:'NOT_SENT'});
  expect(await new LiveYooKassaMerchant(config,blocked.http,clock()).readPayment(tampered,paymentId)).toMatchObject({state:'UNKNOWN'});
  expect(blocked.calls).toHaveLength(0);
  const p=payment(old),read=transport(me,p),lost=transport(me,{type:'list',items:[p]},p);
  expect(await new LiveYooKassaMerchant(config,read.http,clock()).readPayment(old,paymentId)).toMatchObject({state:'SUCCEEDED',providerId:paymentId});
  expect(await new LiveYooKassaMerchant(config,lost.http,clock()).recoverPayment(old)).toMatchObject({state:'SUCCEEDED',providerId:paymentId});
  expect([...read.calls,...lost.calls].every(c=>c.init.method==='GET')).toBe(true);
  const mismatch=transport(me,payment(prepare()));expect(await new LiveYooKassaMerchant(config,mismatch.http,clock()).readPayment(old,paymentId)).toMatchObject({state:'UNKNOWN'});
 });
 it('read-only evidence matching permits only the known old origin while retaining exact merchant fiscal fields',()=>{
  expect(sameLiveMerchantPolicyForEvidence(policy,policy)).toBe(true);
  expect(sameLiveMerchantPolicyForEvidence({...policy,returnOrigin:LEGACY_MARKET_RETURN_ORIGIN},policy)).toBe(true);
  for(const other of [{shopId:'999'},{policyVersion:'new-policy'},{taxSystemCode:3},{fiscalProvider:'avanpost' as const},
   {returnOrigin:'https://market.usd-russia.ru'},{returnOrigin:LIVE_MARKET_RETURN_ORIGIN+'/'},{returnOrigin:'https://usd-russia.ru.evil.invalid'}])
   expect(sameLiveMerchantPolicyForEvidence({...policy,...other},policy)).toBe(false);
  expect(sameLiveMerchantPolicyForEvidence(policy,{...policy,returnOrigin:LEGACY_MARKET_RETURN_ORIGIN})).toBe(false);
 });
 it.each(['https://market.usd-russia.ru','https://usd-russia.ru/','https://usd-russia.ru:443','https://usd-russia.ru.evil.invalid','https://attacker@usd-russia.ru','http://usd-russia.ru','https://usd-russia.ru/?next=x'])(
  'refuses a different current or historical origin %s',origin=>{
   const t=transport();expect(()=>prepareLivePayment({...input(),merchant:{...policy,returnOrigin:origin}})).toThrow('INVALID_INTENT');
   expect(()=>new LiveYooKassaMerchant({...config,returnOrigin:origin},t.http,clock())).toThrow('INVALID_CONFIG');expect(t.calls).toHaveLength(0);
  });
 it('refuses oversized or corrupt JSON response without leaking provider body',async()=>{
  const i=prepare();for(const malformed of [new Response('x'.repeat(512*1024+1)),new Response('{bad-json'),new Response(null,{status:200})]){
   const t=transport(me,malformed);expect(await new LiveYooKassaMerchant(config,t.http,clock()).dispatch(i)).toMatchObject({state:'UNKNOWN',providerId:null});expect(t.calls).toHaveLength(2);}
 });
 it('never sends POST after the merchant attestation consumes the remaining reservation time',async()=>{
  const i=prepare(),t=transport(me);let n=now;const http=t.http;const delaying=(async (url:URL|RequestInfo,init?:RequestInit)=>{n=i.expiresAtMs;return http(url,init);}) as typeof fetch;
  await expect(new LiveYooKassaMerchant(config,delaying,()=>n).dispatch(i)).rejects.toMatchObject({code:'NOT_SENT'});expect(t.calls).toHaveLength(1);
 });
 it('does not trust a successful POST; a GET mismatch returns UNKNOWN and never another POST',async()=>{
  const i=prepare(),t=transport(me,payment(i),payment(i,{amount:{value:'239.00',currency:'RUB'}}));const r=await new LiveYooKassaMerchant(config,t.http,clock()).dispatch(i);expect(r).toMatchObject({state:'UNKNOWN',providerId:paymentId});expect(t.calls.filter(c=>c.init.method==='POST')).toHaveLength(1);
 });
 it('HTTP 500 and network loss are uncertain after one dispatch, never automatically retrying',async()=>{
  for(const failed of [new Response('provider uncertain',{status:500}),new Error('socket reset')]){const i=prepare(),t=transport(me,failed);expect(await new LiveYooKassaMerchant(config,t.http,clock()).dispatch(i)).toMatchObject({state:'UNKNOWN',providerId:null});expect(t.calls).toHaveLength(2);}
 });
 it('rejects expired dispatch, altered persisted snapshot, or changed policy without network',async()=>{
  const i=prepare(),t=transport();await expect(new LiveYooKassaMerchant(config,t.http,clock(now+60_000)).dispatch(i)).rejects.toMatchObject({code:'NOT_SENT'});
  await expect(new LiveYooKassaMerchant(config,t.http,clock()).dispatch({...i,totalMinor:1})).rejects.toMatchObject({code:'NOT_SENT'});
  await expect(new LiveYooKassaMerchant({...config,policyVersion:'changed'},t.http,clock()).dispatch(i)).rejects.toMatchObject({code:'NOT_SENT'});expect(t.calls).toHaveLength(0);
 });
 it.each([{test:true},{metadata:{}},{recipient:{account_id:'123'}},{paid:false},{id:'different'},{amount:{value:'230.00',currency:'USD'}},{created_at:'bad-date'}])('does not recognize unbound or malformed payment evidence',async extra=>{
  const i=prepare(),t=transport(me,payment(i,extra));expect(await new LiveYooKassaMerchant(config,t.http,clock()).readPayment(i,paymentId)).toMatchObject({state:'UNKNOWN',providerId:paymentId});
 });
 it('distinguishes captured after expiry, late observation of on-time payment, and already refunded money',async()=>{
  const i=prepare();const later=clock(now+90_000);
  for(const [extra,state] of [[{captured_at:new Date(now+60_001).toISOString()},'LATE_SUCCESS'],[{},'SUCCEEDED'],[{refunded_amount:{value:'10.00',currency:'RUB'}},'REVIEW'],[{captured_at:null},'REVIEW']] as const){
   const t=transport(me,payment(i,extra));expect(await new LiveYooKassaMerchant(config,t.http,later).readPayment(i,paymentId)).toMatchObject({state});}
 });
 it('normalizes offset timestamps across date boundaries and compares capture to the exact UTC expiry',async()=>{
  const i=prepare();const t=transport(me,payment(i,{created_at:'2026-12-25T19:00:00.000-05:00',captured_at:'2026-12-26T03:00:01.000+03:00'}));expect(await new LiveYooKassaMerchant(config,t.http,clock()).readPayment(i,paymentId)).toMatchObject({state:'SUCCEEDED',createdAtMs:now,capturedAtMs:now+1000});
  const late=transport(me,payment(i,{captured_at:'2026-12-26T14:01:00+14:00'}));expect(await new LiveYooKassaMerchant(config,late.http,clock(now+90_000)).readPayment(i,paymentId)).toMatchObject({state:'LATE_SUCCESS',capturedAtMs:now+60_000});
 });
 it.each(['2026-02-30T03:00:01+03:00','2026-12-26T24:00:00Z','2026-12-26T00:00:60Z','2026-12-26T14:00:01+14:01','2026-12-26T00:00:01+03:60','2026-12-26T00:00:01+24:00','2026-12-26T00:00:01-00:00','2026-12-26T00:00:01','2026-12-26T00:00:01.1234Z','9999-12-31T23:59:59-14:00'])('fails closed on ambiguous or impossible capture timestamp %s',async timestamp=>{
  const i=prepare(),t=transport(me,payment(i,{captured_at:timestamp}));expect((await new LiveYooKassaMerchant(config,t.http,clock()).readPayment(i,paymentId)).state).toBe('REVIEW');
 });
 it('returns only safe hosted pending confirmation URL; unknown host produces review instead of redirect',async()=>{
  const i=prepare();for(const [url,state] of [['https://yoomoney.ru/checkout/payments/v2/contract?orderId=token','PENDING'],['https://evil.invalid/pay','REVIEW']]){
   const t=transport(me,payment(i,{status:'pending',paid:false,captured_at:undefined,confirmation:{type:'redirect',confirmation_url:url}}));const observed=await new LiveYooKassaMerchant(config,t.http,clock()).readPayment(i,paymentId);expect(observed.state).toBe(state);expect(observed.confirmationUrl).toBe(state==='PENDING'?url:null);}
 });
 it('recovers lost locator by exact metadata on a full bounded list and separately verifies GET',async()=>{
  const i=prepare(),p=payment(i),t=transport(me,{type:'list',items:[{...p,metadata:{}}],next_cursor:'page-2'},{type:'list',items:[p]},p);const r=await new LiveYooKassaMerchant(config,t.http,clock()).recoverPayment(i);expect(r).toMatchObject({state:'SUCCEEDED',providerId:paymentId});expect(t.calls.every(c=>c.init.method==='GET')).toBe(true);expect(t.calls[3].url).toBe('https://api.yookassa.ru/v3/payments/'+paymentId);
 });
 it.each(['absent','duplicate','foreign'])('absence or ambiguous matching list never permits new charge',async mode=>{
  const i=prepare(),p=payment(i),items=mode==='duplicate'?[p,{...p,id:'a4e89cb0-000f-5000-9000-1de77fa0d6df'}]:mode==='foreign'?[{...p,metadata:{...p.metadata,market_quote_digest:'different'}}]:[];const t=transport(me,{type:'list',items});expect(await new LiveYooKassaMerchant(config,t.http,clock()).recoverPayment(i)).toMatchObject({state:'UNKNOWN'});expect(t.calls.every(c=>c.init.method==='GET')).toBe(true);
 });
 it('bounds pagination and rejects looping cursors without treating incomplete recovery as absence',async()=>{
  const i=prepare(),p=payment(i),t=transport(me,{type:'list',items:[p],next_cursor:'page-2'},{type:'list',items:[],next_cursor:'page-2'});
  expect(await new LiveYooKassaMerchant(config,t.http,clock()).recoverPayment(i)).toMatchObject({state:'UNKNOWN',providerId:null});expect(t.calls.every(c=>c.init.method==='GET')).toBe(true);
  const max=transport(me,...Array.from({length:5},(_,idx)=>({type:'list',items:[],next_cursor:'page-'+(idx+2)})));expect(await new LiveYooKassaMerchant(config,max.http,clock()).recoverPayment(i)).toMatchObject({state:'UNKNOWN',reason:'SCAN_LIMIT'});expect(max.calls).toHaveLength(6);
 });
 it('allows readback after shop is disabled but still requires exact live identity',async()=>{
  const i=prepare(),t=transport({...me,status:'disabled'},payment(i));expect(await new LiveYooKassaMerchant(config,t.http,clock()).readPayment(i,paymentId)).toMatchObject({state:'SUCCEEDED'});expect(t.calls.every(c=>c.init.method==='GET')).toBe(true);
 });
 it.each([{fiscalization:{enabled:false,provider:'yoo_receipt'},fiscalization_enabled:false},{fiscalization:undefined},{fiscalization:{enabled:true,provider:'atol'}}])('continues exact same-shop payment observation and blocks writes after fiscal readiness changes',async fiscal=>{
  const i=prepare(),current={...me,...fiscal},read=transport(current,payment(i));expect(await new LiveYooKassaMerchant(config,read.http,clock()).readPayment(i,paymentId)).toMatchObject({state:'SUCCEEDED'});expect(read.calls.map(c=>c.init.method)).toEqual(['GET','GET']);
  const write=transport(current);await expect(new LiveYooKassaMerchant(config,write.http,clock()).dispatch(i)).rejects.toMatchObject({code:'NOT_SENT'});expect(write.calls.map(c=>c.init.method)).toEqual(['GET']);
 });
 it('reconciles an older fiscal snapshot under the same live shop even after policy revision',async()=>{
  const i=prepare(),p=payment(i),current={...me,fiscalization:{enabled:false,provider:'atol'}},newCfg={...config,policyVersion:'approved-v2',taxSystemCode:3,fiscalProvider:'avanpost'} as const;
  const read=transport(current,{type:'list',items:[p]},p);expect(await new LiveYooKassaMerchant(newCfg,read.http,clock()).recoverPayment(i)).toMatchObject({state:'SUCCEEDED',providerId:paymentId});
  const r=receipt(i),fiscal=transport(current,p,{type:'list',items:[r]},r);expect(await new LiveYooKassaMerchant(newCfg,fiscal.http,clock()).readPrepaymentReceipt(i,paymentId)).toMatchObject({state:'REGISTERED',reportedTaxSystemCode:2});
  const conflict=transport(current,p,{type:'list',items:[{...r,tax_system_code:3}]},{...r,tax_system_code:3});expect((await new LiveYooKassaMerchant(newCfg,conflict.http,clock()).readPrepaymentReceipt(i,paymentId)).state).toBe('REVIEW');
  const denied=transport();await expect(new LiveYooKassaMerchant(newCfg,denied.http,clock()).dispatch(i)).rejects.toMatchObject({code:'NOT_SENT'});expect(denied.calls).toHaveLength(0);
 });
 it.each([{account_id:'other'},{test:true}])('never relaxes shop identity or live mode during readback',async changed=>{
  const i=prepare(),t=transport({...me,fiscalization:undefined,...changed});expect(await new LiveYooKassaMerchant(config,t.http,clock()).readPayment(i,paymentId)).toMatchObject({state:'UNKNOWN'});expect(t.calls).toHaveLength(1);
 });
 it('refuses different current shop or tampered historical snapshot before a read request',async()=>{
  const i=prepare(),t=transport();expect(await new LiveYooKassaMerchant({...config,shopId:'100501'},t.http,clock()).readPayment(i,paymentId)).toMatchObject({state:'UNKNOWN'});expect(await new LiveYooKassaMerchant(config,t.http,clock()).readPayment({...i,totalMinor:1},paymentId)).toMatchObject({state:'UNKNOWN'});expect(t.calls).toHaveLength(0);
 });
 it('independently verifies full fiscal receipt evidence via payment GET, list and detail',async()=>{
  const i=prepare(),r=receipt(i),summary={id:r.id,type:'payment',payment_id:paymentId,status:'succeeded',items:r.items};const t=transport(me,payment(i),{type:'list',items:[summary]},r);const result=await new LiveYooKassaMerchant(config,t.http,clock()).readPrepaymentReceipt(i,paymentId);expect(result).toMatchObject({state:'REGISTERED',receiptId:receiptId});expect(t.calls.map(c=>c.url)).toEqual(['https://api.yookassa.ru/v3/me','https://api.yookassa.ru/v3/payments/'+paymentId,'https://api.yookassa.ru/v3/receipts?payment_id='+paymentId,'https://api.yookassa.ru/v3/receipts/'+receiptId]);
 });
 it.each([['2026-12-26T03:00:02.000+03:00','2026-12-26T00:00:02.000Z'],['2026-12-26T00:00:02.000Z','2026-12-25T19:00:02-05:00']])('accepts equal receipt registration instants in list and detail',async (summaryTime,detailTime)=>{
  const i=prepare(),summary=receipt(i,{registered_at:summaryTime}),detail=receipt(i,{registered_at:detailTime});const t=transport(me,payment(i),{type:'list',items:[summary]},detail);expect(await new LiveYooKassaMerchant(config,t.http,clock()).readPrepaymentReceipt(i,paymentId)).toMatchObject({state:'REGISTERED',registeredAtMs:now+2000});
 });
 it.each(['2026-12-26T03:00:01.999+03:00','2026-02-30T03:00:02+03:00','2026-12-26T03:00:02+03:60'])('rejects contradictory or invalid listed fiscal registration timestamp',async summaryTime=>{
  const i=prepare(),summary=receipt(i,{registered_at:summaryTime}),detail=receipt(i);const t=transport(me,payment(i),{type:'list',items:[summary]},detail);expect((await new LiveYooKassaMerchant(config,t.http,clock()).readPrepaymentReceipt(i,paymentId)).state).toBe('REVIEW');
 });
 it('ordinary merchant /me access or missing optional receipt proof cannot be assumed',async()=>{
  const i=prepare(),unavailable=transport(new Response('not authorized',{status:403}));await expect(new LiveYooKassaMerchant(config,unavailable.http,clock()).dispatch(i)).rejects.toMatchObject({code:'NOT_SENT'});expect(unavailable.calls).toHaveLength(1);
  const r=receipt(i,{settlements:undefined}),t=transport(me,payment(i),{type:'list',items:[r]},r);expect((await new LiveYooKassaMerchant(config,t.http,clock()).readPrepaymentReceipt(i,paymentId)).state).toBe('REVIEW');
 });
 it('native tax regime may be omitted by provider; contradictory reported tax never passes',async()=>{
  const i=prepare();for(const tax of [undefined,1]){const r=receipt(i,{tax_system_code:tax});const t=transport(me,payment(i),{type:'list',items:[r]},r);expect((await new LiveYooKassaMerchant(config,t.http,clock()).readPrepaymentReceipt(i,paymentId)).state).toBe(tax===undefined?'REGISTERED':'REVIEW');}
 });
 it('does not accept duplicate receipts or a conflicting tax/line amount by selecting a convenient record',async()=>{
  const i=prepare(),r=receipt(i);const duplicate=transport(me,payment(i),{type:'list',items:[r,{...r,id:'rt-other'}]});expect((await new LiveYooKassaMerchant(config,duplicate.http,clock()).readPrepaymentReceipt(i,paymentId)).state).toBe('REVIEW');
  const wrongLine=receipt(i,{items:r.items.map((row,index)=>index?row:{...row,vat_code:12})});const t=transport(me,payment(i),{type:'list',items:[wrongLine]},wrongLine);expect((await new LiveYooKassaMerchant(config,t.http,clock()).readPrepaymentReceipt(i,paymentId)).state).toBe('REVIEW');
 });
 it.each([{payment_id:'foreign'},{settlements:[]},{fiscal_attribute:undefined},{items:[]},{status:'canceled'}])('rejects contradictory or incomplete fiscal detail',async extra=>{
  const i=prepare(),r=receipt(i);const t=transport(me,payment(i),{type:'list',items:[r]},receipt(i,extra));expect((await new LiveYooKassaMerchant(config,t.http,clock()).readPrepaymentReceipt(i,paymentId)).state).not.toBe('REGISTERED');
 });
});
