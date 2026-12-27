import {jest} from "@jest/globals";
import {MarketChzTrueApiReadAdapter,ChzCertifiedTransport,ChzParticipantToken,ChzReceiptBindings} from './chz-true-api-read';
import {markingHash,parseLightIndustryMark} from '../market-marking-policy';
import type {MarketMarkingReceiptPort} from '../market-marked-receipt';

const instant=Date.parse('2026-12-25T18:00:00Z'),time='2026-12-25T12:00:00Z';
const seller='1234567890',supplier='2345678901',secret='synthetic.jwt.fixture',id='ON_SYNTHETIC_20261225';
const gtin='00000000000017',cis='01'+gtin+'21FIXTURE000001',full=cis+'\x1d91TEST\x1d92'+'x'.repeat(44),
 other=full.replace('FIXTURE000001','FIXTURE000002'),ref='4efc3ecf-3af8-4cf3-8db9-fdbd3fa5737d';
function stock(mark=full,overrides:Record<string,unknown>={}){
 const c=mark.split('\x1d')[0];
 return [{cisInfo:{requestedCis:c,cis:c,gtin,productGroup:'lp',packageType:'UNIT',generalPackageType:'UNIT',
  ownerInn:seller,status:'INTRODUCED',statusEx:'EMPTY',applicationDate:'2026-12-01T10:00:00Z',introducedDate:'2026-12-02T10:00:00Z',
  markWithdraw:false,...overrides}}];
}
function doc(marks=[full]){
 return [{number:id,type:'UNIVERSAL_TRANSFER_DOCUMENT',status:'CHECKED_OK',input:true,senderInn:supplier,receiverInn:seller,
  productGroup:['lp'],turnoverType:'SELLING',receivedAt:time,invoiceNumber:'BATCH1',body:{
   sellerInfo:{inn:supplier},buyerInfo:{inn:seller},upd:'BATCH1',updDate:time,function:'ДОП',productsTotal:marks.length,
   products:marks.map(m=>({codeType:'EXEMPLARY',code:m.split('\x1d')[0]}))}}];
}
function receipt(){
 return {resultDocId:'fixture-result',sourceDocId:'fixture-source',state:'SUCCESS',code:0,
  resultDocDate:instant-100000,sourceDocDate:instant-200000,operations:[
   {operationType:'DOCUMENT_VALIDATION',details:{successful:'true',documentName:id,documentType:'UNIVERSAL_TRANSFER_DOCUMENT'}},
   {operationType:'DOCUMENT_ROUTED',details:{productGroups:['lp']}},
   {operationType:'DOCUMENT_PROCESSED_AT_PRODUCT_GROUP_LP',details:{successful:true}}]};
}
type ReceiptInput=Parameters<MarketMarkingReceiptPort['read']>[0];
function input(marks=[full]):ReceiptInput{
 const identity={warehouseId:'warehouse',supplierId:'supplier',batchCode:'BATCH1',receivedOn:'2026-12-25'},
  lines=[{skuId:'shirt',quantity:marks.length,unitCostMinor:49000,markCodes:marks}];
 return {...identity,lines,externalDocumentId:id,
  scopeHash:markingHash(JSON.stringify([id,identity,lines.map(l=>[l.skuId,l.quantity,l.unitCostMinor,l.markCodes.map(m=>parseLightIndustryMark(m).codeHash).sort()])]))};
}
function response(url:string,body:unknown,status=200,extra:Record<string,string>={}){
 const r=new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json',...extra}});
 Object.defineProperty(r,'url',{value:url});return r;
}
type Reply=(url:string,options:RequestInit)=>Response|Promise<Response>;
const token:ChzParticipantToken={get:async()=>({token:secret,participantInn:seller,expiresAtMs:instant+3_600_000})};
const bindings:ChzReceiptBindings={resolve:async()=>({supplierInn:supplier,warehouseInn:seller})};
function harness(replies:Reply[],tokens=token,legal=bindings){
 const calls:{url:string;init:RequestInit;at:number}[]=[];
 const transport:ChzCertifiedTransport=async(url,init)=>{calls.push({url,init,at:Date.now()});const reply=replies.shift();if(!reply)throw Error('unexpected network');return reply(url,init);};
 return {calls,adapter:new MarketChzTrueApiReadAdapter(seller,tokens,transport,legal)};
}
const json=(data:unknown,status=200):Reply=>url=>response(url,data,status);
async function done<T>(promise:Promise<T>){
 const outcome=promise.then(value=>({value}),error=>({error}));await jest.runAllTimersAsync();const result=await outcome;
 if('error' in result)throw result.error;return result.value;
}
beforeEach(()=>jest.useFakeTimers({now:instant}));
afterEach(()=>jest.useRealTimers());

test('exact official status request without crypto tail, then exact crypto request, no retail permission manufactured',async()=>{
 const h=harness([json(stock()),json({result:true,quantity:1})]),v=await done(h.adapter.verify({markCode:full,requestKey:ref}));
 expect(v).toMatchObject({decision:'UNKNOWN',externalState:'IN_CIRCULATION',identityHash:parseLightIndustryMark(full).identityHash,codeHash:parseLightIndustryMark(full).codeHash});
 expect(v.reference).toMatch(/^trueapi-read:/);expect(JSON.stringify(v)).not.toContain('FIXTURE');
 expect(h.calls.map(c=>[c.url,c.init.method,JSON.parse(String(c.init.body))])).toEqual([
  ['https://markirovka.crpt.ru/api/v3/true-api/cises/info?pg=lp','POST',[cis]],
  ['https://markirovka.crpt.ru/api/v3/true-api/cises/check','POST',{codes:[full]}]]);
 expect(h.calls[1].at-h.calls[0].at).toBeGreaterThanOrEqual(2000);
 expect(h.calls.every(c=>c.init.redirect==='error'&&(c.init.headers as Record<string,string>).authorization==='Bearer '+secret)).toBe(true);
});
test('retired, explicit blocked, not applied and exact not found stay negative without crypto calls',async()=>{
 for(const [responseBody,status,expected] of [
  [stock(full,{status:'RETIRED'}),200,'SOLD'],
  [stock(full,{ogvs:['FNS']}),200,'BLOCKED'],
  [stock(full,{status:'WRITTEN_OFF'}),200,'BLOCKED'],
  [stock(full,{certDoc:[{statusGroup:3}]}),200,'BLOCKED'],
  [stock(full,{status:'APPLIED'}),200,'NOT_INTRODUCED'],
  [[{cisInfo:{requestedCis:cis,cis},errorCode:'404'}],404,'NOT_FOUND'],
 ] as const){
  const h=harness([json(responseBody,status)]);
  await expect(done(h.adapter.verify({markCode:full,requestKey:ref}))).resolves.toMatchObject({decision:'PROHIBITED',externalState:expected});
  expect(h.calls).toHaveLength(1);
 }
});
test('wrong exact identity, GTIN, package, unknown special state or other owner cannot be promoted',async()=>{
 for(const result of [stock(other),stock(full,{gtin:'00000000000024'}),stock(full,{packageType:'BOX'}),stock(full,{statusEx:'WAIT_TRANSFER_TO_OWNER'}),stock(full,{ownerInn:supplier})]){
  const h=harness([json(result)]);await expect(done(h.adapter.verify({markCode:full,requestKey:ref}))).resolves.toMatchObject({decision:'UNKNOWN'});expect(h.calls).toHaveLength(1);
 }
});
test('cryptographic mismatch is prohibited; partial/malformed proof is not accepted',async()=>{
 const h=harness([json(stock()),json({result:false,quantity:1})]);
 await expect(done(h.adapter.verify({markCode:full,requestKey:ref}))).resolves.toMatchObject({decision:'PROHIBITED',externalState:'IN_CIRCULATION'});
 const malformed=harness([json(stock()),json({result:true,quantity:2})]);
 await expect(done(malformed.adapter.verify({markCode:full,requestKey:ref}))).resolves.toMatchObject({decision:'UNKNOWN',externalState:'UNKNOWN'});
});
test('accepted matching incoming full domestic UPD, positive processing receipt and current owner/crypto for all units',async()=>{
 const h=harness([json(doc([full,other])),json(receipt()),json([...stock(other),...stock(full)]),json({result:true,quantity:2})]),
  wanted=input([full,other]),result=await done(h.adapter.read(wanted));
 expect(result).toMatchObject({externalDocumentId:id,scopeHash:wanted.scopeHash,ownershipTransferAccepted:true});
 expect(JSON.stringify(result)).not.toContain('FIXTURE');
 expect(h.calls.map(c=>c.url)).toEqual([
  'https://markirovka.crpt.ru/api/v4/true-api/doc/'+id+'/info?pg=lp&body=true&content=false&limit=501&pageNumber=1',
  'https://markirovka.crpt.ru/api/v3/true-api/documents/edo/tpr/ud?fileId='+id,
  'https://markirovka.crpt.ru/api/v3/true-api/cises/info?pg=lp','https://markirovka.crpt.ru/api/v3/true-api/cises/check']);
 const reordered=input([other,full]),otherAttempt=harness([json(doc([full,other])),json(receipt()),json([...stock(full),...stock(other)]),json({result:true,quantity:2})]);
 await expect(done(otherAttempt.adapter.read(reordered))).resolves.toMatchObject({scopeHash:wanted.scopeHash,ownershipTransferAccepted:true});
});
test('rejects outgoing, wrong seller, extra codes, aggregate, annulled and non-success receipt; no partial receipt',async()=>{
 const wrong=doc();wrong[0].senderInn='1111111111';
 const out=doc();out[0].input=false;
 const aggregate=doc();aggregate[0].body.products[0].codeType='OSU';
 const cancelled=doc();cancelled[0].status='CANCELLED';
 const extra=doc([full,other]);
 for(const value of [wrong,out,aggregate,cancelled,extra]){
  const h=harness([json(value)]);await expect(done(h.adapter.read(input()))).rejects.toThrow('EVIDENCE');expect(h.calls).toHaveLength(1);
 }
 const rejected=receipt();rejected.state='FAILED';
 const misbound=receipt();misbound.operations[0].details.documentName='ON_OTHER';
 for(const item of [rejected,misbound]){
  const h=harness([json(doc()),json(item)]);await expect(done(h.adapter.read(input()))).rejects.toThrow('EVIDENCE');expect(h.calls).toHaveLength(2);
 }
 const ownerMismatch=harness([json(doc()),json(receipt()),json(stock(full,{ownerInn:supplier}))]);
 await expect(done(ownerMismatch.adapter.read(input()))).rejects.toThrow('EVIDENCE');expect(ownerMismatch.calls).toHaveLength(3);
});
test('local scope and legal identity binding checked before any outbound request',async()=>{
 const h=harness([]);
 await expect(done(h.adapter.read({...input(),scopeHash:'0'.repeat(64)}))).rejects.toThrow('INVALID');
 await expect(done(h.adapter.read({...input(),externalDocumentId:'https://example.invalid/x'}))).rejects.toThrow('INVALID');
 const wrong=harness([],token,{resolve:async()=>({supplierInn:supplier,warehouseInn:'3456789012'})});
 await expect(done(wrong.adapter.read(input()))).rejects.toThrow('NOT_CONFIGURED');expect(wrong.calls).toHaveLength(0);
 const stale=harness([],{get:async()=>({token:secret,participantInn:seller,expiresAtMs:instant+1})});
 await expect(done(stale.adapter.verify({markCode:full,requestKey:ref}))).resolves.toMatchObject({decision:'UNKNOWN'});expect(stale.calls).toHaveLength(0);
 expect(h.calls).toHaveLength(0);
});
test('one bounded retry only for transient service read failures; 429, redirected URL, oversized and leaked errors fail closed',async()=>{
 const h=harness([json({},503),json(stock()),json({result:true,quantity:1})]);
 await expect(done(h.adapter.verify({markCode:full,requestKey:ref}))).resolves.toMatchObject({decision:'UNKNOWN',externalState:'IN_CIRCULATION'});
 expect(h.calls).toHaveLength(3);expect(h.calls[1].at-h.calls[0].at).toBeGreaterThanOrEqual(2000);
 const exceeded=harness([json({},503),json({},503)]);
 await expect(done(exceeded.adapter.verify({markCode:full,requestKey:ref}))).resolves.toMatchObject({decision:'UNKNOWN',externalState:'UNKNOWN'});expect(exceeded.calls).toHaveLength(2);
 for(const bad of [
  json({details:full},429),
  json(stock(),404),
  ()=>response('https://untrusted.invalid',stock()),
  (url:string)=>response(url,stock(),200,{'content-length':'9999999'}),
  json({secret,mark:full},401),
 ]){
  const r=harness([bad]);const result=await done(r.adapter.verify({markCode:full,requestKey:ref}));
  expect(result).toMatchObject({decision:'UNKNOWN',externalState:'UNKNOWN'});expect(JSON.stringify(result)).not.toContain(secret);
  expect(JSON.stringify(result)).not.toContain('FIXTURE');expect(r.calls).toHaveLength(1);
 }
 const leaking=harness([()=>{throw Error(secret+full)},()=>{throw Error(secret+full)}]);
 const result=await done(leaking.adapter.verify({markCode:full,requestKey:ref}));
 expect(JSON.stringify(result)).not.toContain(secret);expect(JSON.stringify(result)).not.toContain('FIXTURE');expect(leaking.calls).toHaveLength(2);
});
test('unresponsive transport aborts within bounded deadline, never becomes permission',async()=>{
 const h=harness([(_url,options)=>new Promise((_,reject)=>options.signal?.addEventListener('abort',()=>reject(Error(secret)))),(_url,options)=>new Promise((_,reject)=>options.signal?.addEventListener('abort',()=>reject(Error(secret))))]);
 await expect(done(h.adapter.verify({markCode:full,requestKey:ref}))).resolves.toMatchObject({decision:'UNKNOWN',externalState:'UNKNOWN'});
 expect(h.calls).toHaveLength(2);expect(h.calls.every(c=>c.init.signal?.aborted)).toBe(true);
});
