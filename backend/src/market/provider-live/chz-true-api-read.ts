import {randomUUID} from 'node:crypto';
import type {MarketMarkingVerificationPort,MarkingVerificationEvidence} from '../market-marking.service';
import type {MarketMarkingReceiptPort,MarkingReceiptEvidence} from '../market-marked-receipt';
import {markingHash,parseLightIndustryMark} from '../market-marking-policy';

// True API v777.0 (25.12.2026), sections 1, 2.2, 5.1.2, 5.1.7, 6.3, 7.1.
// https://docs.crpt.ru/gismt/True_API/
// No mutable URL, signing, dispatch, token generation or retail "codes/check" here.
// The caller supplies the registered participant's JWT and a certified GOST/TLS transport;
// ordinary Node fetch alone is NOT claimed to meet the operator's cryptographic requirements.
const ORIGIN='https://markirovka.crpt.ru',V3=ORIGIN+'/api/v3/true-api',V4=ORIGIN+'/api/v4/true-api';
const maxCodes=500,maxBytes=2*1024*1024,requestTimeoutMs=6000,minIntervalMs=2100,maxPending=4;
const fileId=/^ON_[A-Za-z0-9._-]{1,125}$/;
const uuid4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const identifier=/^[A-Za-z0-9._:-]{1,128}$/;
const hash=/^[0-9a-f]{64}$/;
type Parsed=ReturnType<typeof parseLightIndustryMark>&{cis:string};
type ReceiptInput=Parameters<MarketMarkingReceiptPort['read']>[0];
type State=MarkingVerificationEvidence['externalState'];
export type StockObservation={identityHash:string;codeHash:string;externalState:State;cryptoChecked:boolean;cryptoVerified:boolean;ownedByParticipant:boolean;observedAt:Date;reference:string};
type LegalBindings={supplierInn:string;warehouseInn:string};
// Read-only, independent of user-supplied legal identities. The actual configured USD legal
// entity and supplier/warehouse mappings must be approved and immutable during a launch.
export interface ChzReceiptBindings { resolve(supplierId:string,warehouseId:string):Promise<LegalBindings|null>; }
export interface ChzParticipantToken {
 get():Promise<{token:string;participantInn:string;expiresAtMs:number}>;
}
// A supervised, certified provider-side connector implementing these exact HTTPS semantics.
// It must enforce valid certificates, never follow redirects, never log secrets/bodies and
// honor AbortSignal. No implementation is registered in the app until verified for real.
export type ChzCertifiedTransport=(url:string,options:RequestInit)=>Promise<Response>;
export class ChzReadError extends Error {
 constructor(readonly code:'INVALID'|'NOT_CONFIGURED'|'UNAVAILABLE'|'EVIDENCE'|'RATE_LIMIT'){
  super(code);this.name='ChzReadError';
 }
}
const invalid=()=>new ChzReadError('INVALID'),badEvidence=()=>new ChzReadError('EVIDENCE');
function req(check:unknown):asserts check {if(!check)throw badEvidence();}
function record(v:unknown){return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};}
function match(v:unknown,re:RegExp):v is string{return typeof v==='string'&&re.test(v);}
function int(v:unknown,min:number,max:number):v is number{return Number.isSafeInteger(v)&&typeof v==='number'&&v>=min&&v<=max;}
function inn(v:unknown):v is string{return match(v,/^(?:\d{10}|\d{12})$/)&&!/^0+$/.test(v);}
function empty(v:unknown){return v===undefined||v===null||Array.isArray(v)&&v.length===0;}
function date(v:unknown):number|null{
 if(typeof v!=='string')return null;
 const parsed=/^(20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z$/.exec(v);
 if(!parsed)return null;
 const canonical=parsed[1]+'.'+(parsed[2]??'').padEnd(3,'0')+'Z',ms=Date.parse(canonical);
 return Number.isFinite(ms)&&new Date(ms).toISOString()===canonical?ms:null;
}
function parsed(raw:unknown):Parsed {
 try{const p=parseLightIndustryMark(raw);return {...p,cis:p.full.split('\x1d',1)[0]};}
 catch{throw invalid();}
}
function markSet(values:unknown):Parsed[]{
 if(!Array.isArray(values)||values.length<1||values.length>maxCodes)throw invalid();
 const scans=values.map(parsed);if(new Set(scans.map(x=>x.cis)).size!==scans.length)throw invalid();return scans;
}
const now=()=>Date.now();
const monotonic=()=>performance.now();
function localReference(){return 'trueapi-read:'+randomUUID();} // local trace, NOT an invented CRPT permission token
function responseRows(value:unknown,n:number){
 // §5.1.2 examples show an array and a single object for other groups.
 const rows=Array.isArray(value)?value:[value];req(rows.length===n);return rows.map(record);
}
function states(value:unknown,expected:Parsed[],sellerInn:string,observedAt:number){
 const rows=responseRows(value,expected.length),byCode=new Map(expected.map(x=>[x.cis,x])),seen=new Set<string>(),out=new Map<string,{state:State;owned:boolean}>();
 for(const row of rows){
  const c=record(row.cisInfo);req(typeof c.requestedCis==='string'&&byCode.has(c.requestedCis)&&!seen.has(c.requestedCis));
  const mark=byCode.get(c.requestedCis)!;seen.add(mark.cis);
  if(row.errorCode==='404'&&c.cis===mark.cis){out.set(mark.cis,{state:'NOT_FOUND',owned:false});continue;}
  req(empty(row.errorCode)&&empty(row.errorMessage)&&c.cis===mark.cis&&c.gtin===mark.gtin&&c.productGroup==='lp'&&
   (c.generalPackageType==='UNIT'||c.generalPackageType===undefined&&c.packageType==='UNIT')&&
   (c.packageType===undefined||c.packageType==='UNIT'));
  let state:State='UNKNOWN';
  if(c.markWithdraw===true||c.isMultipleSales===true||c.status==='RETIRED')state='SOLD';
  else if(c.status==='WRITTEN_OFF'||Array.isArray(c.ogvs)&&c.ogvs.length>0||
   Array.isArray(c.certDoc)&&c.certDoc.some(d=>[3,16,17,18,19,20].includes(Number(record(d).statusGroup))))state='BLOCKED';
  else if(['EMITTED','APPLIED'].includes(String(c.status)))state='NOT_INTRODUCED';
  else if(c.status==='INTRODUCED'){
   const applied=date(c.applicationDate),introduced=date(c.introducedDate),expiry=c.expirationDate===undefined||c.expirationDate===null?null:date(c.expirationDate);
   if(expiry!==null&&expiry<=observedAt)state='BLOCKED';
   else if(applied!==null&&introduced!==null&&applied<=introduced&&introduced<=observedAt+1000&&c.statusEx==='EMPTY'&&
    empty(c.ogvs)&&(c.markWithdraw===false||c.markWithdraw===undefined)&&(c.isMultipleSales===false||c.isMultipleSales===undefined)&&
    (c.expirationDate===undefined||c.expirationDate===null||expiry!==null)&&empty(c.partialSaleInfo))state='IN_CIRCULATION';
  }
  out.set(mark.cis,{state,owned:c.ownerInn===sellerInn});
 }
 return out;
}
function cryptoStatus(value:unknown,count:number){
 const r=record(value);req(typeof r.result==='boolean');
 if(r.result===true){req(r.quantity===count&&empty(r.codes));return true;}
 if(r.quantity===count&&empty(r.codes))return false;
 // Mixed/partial result can never accept an entire receipt.
 if(Array.isArray(r.codes)&&r.codes.length>0&&r.codes.length<count&&r.quantity===undefined)return false;
 throw badEvidence();
}
function receiptDoc(value:unknown,input:ReceiptInput,marks:Parsed[],parties:LegalBindings,observedAt:number){
 const [doc]=responseRows(value,1),b=record(doc.body),seller=record(b.sellerInfo),buyer=record(b.buyerInfo);
 const docDate=date(b.updDate),received=date(doc.receivedAt),d=typeof b.upd==='string'?b.upd.trim().toUpperCase():null;
 req(doc.number===input.externalDocumentId&&doc.type==='UNIVERSAL_TRANSFER_DOCUMENT'&&doc.status==='CHECKED_OK'&&doc.input===true&&
  doc.senderInn===parties.supplierInn&&doc.receiverInn===parties.warehouseInn&&seller.inn===parties.supplierInn&&buyer.inn===parties.warehouseInn&&
  Array.isArray(doc.productGroup)&&doc.productGroup.length===1&&doc.productGroup[0]==='lp'&&
  doc.turnoverType==='SELLING'&&empty(doc.errors)&&empty(doc.commonErrors)&&['ДОП','СЧФДОП'].includes(String(b.function))&&
  d===input.batchCode&&(doc.invoiceNumber===null||doc.invoiceNumber===undefined||doc.invoiceNumber===b.upd)&&
  docDate!==null&&new Date(docDate).toISOString().slice(0,10)<=input.receivedOn&&received!==null&&received<=observedAt+1000&&
  b.productsTotal===marks.length&&Array.isArray(b.products)&&b.products.length===marks.length);
 const wanted=new Set(marks.map(mark=>mark.cis));
 for(const item of b.products){const p=record(item);
  // Aggregates/OSU, corrections and partially returned docs need another documented workflow.
  req(p.codeType==='EXEMPLARY'&&typeof p.code==='string'&&wanted.delete(p.code));
 }
 req(wanted.size===0);
}
function receiptAccepted(value:unknown,id:string,observedAt:number){
 const r=record(value);req(r.state==='SUCCESS'&&r.code===0&&match(r.resultDocId,identifier)&&match(r.sourceDocId,identifier)&&
  int(r.resultDocDate,1,observedAt+1000)&&int(r.sourceDocDate,1,r.resultDocDate)&&Array.isArray(r.operations)&&r.operations.length>0&&r.operations.length<=30);
 const ops=r.operations.map(record),valid=ops.filter(op=>op.operationType==='DOCUMENT_VALIDATION'),routed=ops.filter(op=>op.operationType==='DOCUMENT_ROUTED'),
  processed=ops.filter(op=>op.operationType==='DOCUMENT_PROCESSED_AT_PRODUCT_GROUP_LP');
 req(valid.length===1&&routed.length===1&&processed.length===1);
 const v=record(valid[0].details),route=record(routed[0].details),p=record(processed[0].details);
 req((v.successful==='true'||v.successful===true)&&v.documentType==='UNIVERSAL_TRANSFER_DOCUMENT'&&v.documentName===id&&
  Array.isArray(route.productGroups)&&route.productGroups.length===1&&route.productGroups[0]==='lp'&&
  (p.successful==='true'||p.successful===true)&&ops.every(op=>empty(record(op.details).errors)));
}
async function limitedJson(response:Response){
 const size=response.headers.get('content-length'),type=response.headers.get('content-type');
 req(size===null||/^\d+$/.test(size)&&Number(size)<=maxBytes);
 req(type?.toLowerCase().split(';',1)[0].trim()==='application/json'&&response.body);
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;req(total<=maxBytes);chunks.push(value);}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,total))) as unknown;
 }catch{throw badEvidence();}finally{await reader.cancel().catch(()=>undefined);reader.releaseLock();}
}
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
async function boundedLocal<T>(fn:()=>Promise<T>){
 let timer:ReturnType<typeof setTimeout>|undefined;
 const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new ChzReadError('NOT_CONFIGURED')),requestTimeoutMs)});
 try{return await Promise.race([Promise.resolve().then(fn),deadline]);}finally{clearTimeout(timer);}
}
/** One shared instance per production participant. Multi-worker deployment needs a global rate gate.
 * All wire operations are the documented read-only methods, including read POSTs. */
export class MarketChzTrueApiReadAdapter implements MarketMarkingVerificationPort,MarketMarkingReceiptPort {
 readonly source='CHZ' as const;readonly environment='PRODUCTION' as const;
 private nextAt=0;private tail:Promise<unknown>=Promise.resolve();private pending=0;
 constructor(private readonly participantInn:string,private readonly tokenSource:ChzParticipantToken,
  private readonly transport:ChzCertifiedTransport,private readonly bindings?:ChzReceiptBindings){
  if(!inn(participantInn)||!tokenSource||typeof tokenSource.get!=='function'||typeof transport!=='function')throw new ChzReadError('NOT_CONFIGURED');
 }
 private async token(){
  try{const t=await boundedLocal(()=>this.tokenSource.get());
   if(t.participantInn!==this.participantInn||!match(t.token,jwt)||t.token.length>32_768||
    !int(t.expiresAtMs,now()+15_000,now()+10*60*60*1000+60_000))throw new ChzReadError('NOT_CONFIGURED');
   return t.token;
  }catch{throw new ChzReadError('NOT_CONFIGURED');}
 }
 private async readOnce(url:string,method:'GET'|'POST',body:unknown,token:string,allowed404:boolean){
  const abort=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(new ChzReadError('UNAVAILABLE'));},requestTimeoutMs)});
  const call=(async()=>{
   let r:Response;
   try{r=await this.transport(url,{method,headers:{accept:'application/json',authorization:'Bearer '+token,...(method==='POST'?{'content-type':'application/json'}:{})},
    ...(method==='POST'?{body:JSON.stringify(body)}:{}),redirect:'error',cache:'no-store',signal:abort.signal});}
   catch{throw new ChzReadError('UNAVAILABLE');}
   req(r.url===url&&!r.redirected);
   if(r.status===429)throw new ChzReadError('RATE_LIMIT');
   if([502,503,504].includes(r.status))throw new ChzReadError('UNAVAILABLE');
   if(r.status!==200&&!(allowed404&&r.status===404))throw badEvidence();
   const value=await limitedJson(r);
   if(r.status===404){const rows=Array.isArray(value)?value:[value];req(rows.length>0&&rows.every(row=>record(row).errorCode==='404'));}
   return value;
  })();
  try{return await Promise.race([call,deadline]);}
  finally{clearTimeout(timer);abort.abort();}
 }
 private request(url:string,method:'GET'|'POST',body:unknown,token:string,allowed404=false){
  if(this.pending>=maxPending)return Promise.reject(new ChzReadError('RATE_LIMIT'));
  this.pending++;
  const run=this.tail.then(async()=>{
   for(let tries=0;tries<2;tries++){
    const wait=this.nextAt-monotonic();if(wait>0)await sleep(wait);this.nextAt=monotonic()+minIntervalMs;
    try{return await this.readOnce(url,method,body,token,allowed404);}
    catch(e){if(!(e instanceof ChzReadError&&e.code==='UNAVAILABLE')||tries===1)throw new ChzReadError(e instanceof ChzReadError?e.code:'EVIDENCE');}
   }
   throw new ChzReadError('UNAVAILABLE');
  });
  this.tail=run.catch(()=>undefined);return run.finally(()=>{this.pending--});
 }
 private async check(marks:Parsed[],token:string){
  const started=monotonic();
  const stock=states(await this.request(V3+'/cises/info?pg=lp','POST',marks.map(m=>m.cis),token,true),marks,this.participantInn,now());
  // Negative stock status can be reported without wasting the expensive verification quota.
  const possible=marks.every(m=>stock.get(m.cis)?.state==='IN_CIRCULATION'&&stock.get(m.cis)?.owned);
  const crypto=possible&&cryptoStatus(await this.request(V3+'/cises/check','POST',{codes:marks.map(m=>m.full)},token),marks.length);
  if(monotonic()-started>30_000)throw new ChzReadError('UNAVAILABLE');
  const observedAt=new Date(),reference=localReference();
  return marks.map(m=>{const s=stock.get(m.cis)!;return {identityHash:m.identityHash,codeHash:m.codeHash,externalState:s.state,
   cryptoChecked:possible,cryptoVerified:crypto,ownedByParticipant:s.owned,observedAt,reference} satisfies StockObservation;});
 }
 matchesOwner(participantInn:string){return participantInn===this.participantInn;}
 /** Warehouse/reconciliation observation only. Do not call as a retail permission mechanism. */
 async readStockStatus(markCode:string):Promise<StockObservation>{
  const m=parsed(markCode),[result]=await this.check([m],await this.token());return result;
 }
 async verify(input:{markCode:string;requestKey:string}):Promise<MarkingVerificationEvidence>{
  if(!match(input.requestKey,uuid4))throw invalid();const m=parsed(input.markCode);
  try{
   const s=await this.readStockStatus(m.full);
   // Even successful True API checks are NOT a permission to sell. Cash register decisions
   // use the actual certified TS PIoT/fiscal scheme (or distance-sale withdrawal route).
   return {identityHash:s.identityHash,codeHash:s.codeHash,decision:(['SOLD','BLOCKED','NOT_FOUND','NOT_INTRODUCED'].includes(s.externalState)||s.cryptoChecked&&!s.cryptoVerified)?'PROHIBITED':'UNKNOWN',
    externalState:s.externalState,reference:s.reference,observedAt:s.observedAt};
  }catch{return {identityHash:m.identityHash,codeHash:m.codeHash,decision:'UNKNOWN',externalState:'UNKNOWN',reference:localReference(),observedAt:new Date()};}
 }
 /** Already accepted incoming domestic full per-unit UPD via GIS MT. No EDO signatures or mutation. */
 async read(input:ReceiptInput):Promise<MarkingReceiptEvidence>{
  if(!this.bindings||!match(input.externalDocumentId,fileId)||!match(input.scopeHash,hash)||!Array.isArray(input.lines)||input.lines.length<1||input.lines.length>30||
   !match(input.supplierId,identifier)||!match(input.warehouseId,identifier)||typeof input.batchCode!=='string'||input.batchCode.length>64||
   !match(input.receivedOn,/^20\d\d-\d\d-\d\d$/))throw invalid();
  const lines=input.lines.map(l=>{if(!match(l.skuId,identifier)||!int(l.quantity,1,maxCodes)||!Array.isArray(l.markCodes)||l.markCodes.length!==l.quantity||!int(l.unitCostMinor,0,10_000_000))throw invalid();
   return {skuId:l.skuId,quantity:l.quantity,unitCostMinor:l.unitCostMinor,marks:markSet(l.markCodes)};});
  if(new Set(lines.map(l=>l.skuId)).size!==lines.length)throw invalid();
  const marks=markSet(lines.flatMap(l=>l.marks.map(m=>m.full)));
  const identity={warehouseId:input.warehouseId,supplierId:input.supplierId,batchCode:input.batchCode,receivedOn:input.receivedOn};
  const scopeHash=markingHash(JSON.stringify([input.externalDocumentId,identity,[...lines].sort((a,b)=>a.skuId<b.skuId?-1:1)
    .map(l=>[l.skuId,l.quantity,l.unitCostMinor,l.marks.map(m=>m.codeHash).sort()])]));
  if(scopeHash!==input.scopeHash)throw invalid();
  let parties:LegalBindings|null;try{parties=await boundedLocal(()=>this.bindings!.resolve(input.supplierId,input.warehouseId));}catch{throw new ChzReadError('NOT_CONFIGURED');}
  if(!parties||!inn(parties.supplierInn)||parties.supplierInn===this.participantInn||parties.warehouseInn!==this.participantInn)throw new ChzReadError('NOT_CONFIGURED');
  const started=monotonic(),token=await this.token(),id=input.externalDocumentId;
  receiptDoc(await this.request(V4+'/doc/'+encodeURIComponent(id)+'/info?pg=lp&body=true&content=false&limit=501&pageNumber=1','GET',undefined,token),input,marks,parties,now());
  receiptAccepted(await this.request(V3+'/documents/edo/tpr/ud?fileId='+encodeURIComponent(id),'GET',undefined,token),id,now());
  const observed=await this.check(marks,token);
  req(monotonic()-started<=45_000&&observed.every(o=>o.cryptoVerified&&o.ownedByParticipant&&o.externalState==='IN_CIRCULATION'));
  // ChZ does not expose an authoritative per-SKU invoice price here. The local purchase
  // cost and actual warehouse date remain operator accounting inputs, not authority claims.
  return {externalDocumentId:id,scopeHash,ownershipTransferAccepted:true,observedAt:new Date()};
 }
}
