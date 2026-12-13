import {createHash,createHmac,createPublicKey,randomBytes,sign,timingSafeEqual,verify,type KeyObject} from 'node:crypto';

// Sandbox protocol only: this module exports no HTTP route and does not
// authorize issuing any real order. A durable, exclusive lease is still required.
const manifestDomain='USD_MARKET_OFFLINE_MANIFEST_V1';
const receiptDomain='USD_MARKET_OFFLINE_RECEIPT_V1';
const ttlMs=12*3_600_000;
const boundedId=/^[a-zA-Z0-9_-]{1,128}$/;
const sha=/^[a-f0-9]{64}$/;
const token=/^[a-zA-Z0-9_-]{43}$/;
const sig=/^[a-zA-Z0-9_-]{86}$/;
const maxOrders=500,maxLines=30;
type OfflineScope={leaseId:string;stageId:string;terminalId:string;warehouseId:string;stationPem:string;startsAt:string;expiresAt:string};
type PickupOrder={id:string;digest:string;lines:{id:string;label:string;quantity:number}[]};
type Manifest=OfflineScope&{format:1;orders:PickupOrder[]};
type Receipt={leaseId:string;stageId:string;terminalId:string;orderId:string;issuedAt:string;sequence:number;previous:string;
 lines:{id:string;quantity:number}[]};
export type SignedManifest={manifest:Manifest;signature:string};
export type SignedReceipt={receipt:Receipt;signature:string};
type ScopeLookup={stageId:string;terminalId:string};
const verified=Symbol('Verified Market manifest');
type Opened={readonly [verified]:true;readonly manifest:Manifest;readonly station:KeyObject};
const hash=(raw:string)=>createHash('sha256').update(raw,'utf8').digest('hex');
const bytes=(domain:string,value:unknown)=>Buffer.from(domain+'\n'+JSON.stringify(value),'utf8');

function shape(raw:unknown,keys:string[]){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==keys.length||
  !keys.every(key=>Object.hasOwn(raw,key)))throw new Error('В пакете недопустимые поля.');
}
function identifier(input:unknown):input is string{return typeof input==='string'&&boundedId.test(input)}
function id(input:unknown):asserts input is string{if(!identifier(input))throw new Error('В пакете недопустимый идентификатор.')}
function date(input:unknown){
 if(typeof input!=='string'||input.length!==24)throw new Error('Некорректное время пакета.');
 const out=new Date(input);
 if(!Number.isFinite(out.getTime())||out.toISOString()!==input)throw new Error('Некорректное время пакета.');
 return out.getTime();
}
function publicKey(value:KeyObject|string){
 const key=typeof value==='string'?createPublicKey(value):value;
 if(key.type!=='public'||key.asymmetricKeyType!=='ed25519')throw new Error('Некорректный публичный ключ.');
 return key;
}
function privateKey(key:KeyObject){
 if(key.type!=='private'||key.asymmetricKeyType!=='ed25519')throw new Error('Некорректный ключ подписи.');
 return key;
}
const stamped=(domain:string,payload:unknown,key:KeyObject)=>sign(null,bytes(domain,payload),privateKey(key)).toString('base64url');
function verifiedSignature(domain:string,payload:unknown,signature:unknown,key:KeyObject){
 if(typeof signature!=='string'||!sig.test(signature)||!verify(null,bytes(domain,payload),publicKey(key),Buffer.from(signature,'base64url'))){
  throw new Error('Некорректная подпись пакета или операции.');
 }
}
const claimHash=(leaseId:string,orderId:string,secret:string)=>hash('USD_MARKET_OFFLINE_CLAIM_V1\n'+leaseId+'\n'+orderId+'\n'+secret);
function forSecret(leaseId:string,orderId:string,secret:string){
 return {qr:'USD-MARKET-OFFLINE/1/'+leaseId+'/'+orderId+'/'+secret,digest:claimHash(leaseId,orderId,secret)};
}
export function createOfflineClaim(leaseId:string,orderId:string){
 id(leaseId);id(orderId);
 return forSecret(leaseId,orderId,randomBytes(32).toString('base64url'));
}
export function deriveOfflineClaim(leaseId:string,orderId:string,key:Buffer){
 id(leaseId);id(orderId);
 if(key.length!==32)throw new Error('Включите отдельный ключ тестовых QR.');
 const secret=createHmac('sha256',key).update('USD-MARKET-TEST-ORDER-TOKEN-V1\n'+leaseId+'\n'+orderId).digest('base64url');
 return forSecret(leaseId,orderId,secret);
}

function clean(input:Manifest):Manifest{
 shape(input,['format','leaseId','stageId','terminalId','warehouseId','stationPem','startsAt','expiresAt','orders']);
 if(input.format!==1)throw new Error('Неподдерживаемая версия пакета.');
 const {leaseId,stageId,terminalId,warehouseId,stationPem,startsAt,expiresAt,orders}=input;
 id(leaseId);id(stageId);id(terminalId);id(warehouseId);
 const start=date(startsAt),end=date(expiresAt);
 if(end<=start||end-start>ttlMs)throw new Error('Недопустимая смена выдачи.');
 if(typeof stationPem!=='string'||stationPem.length>1024)throw new Error('Неверный ключ терминала.');
 publicKey(stationPem);
 if(!Array.isArray(orders)||!orders.length||orders.length>maxOrders)throw new Error('Недопустимое число заказов.');
 const seen=new Set<string>();
 const normalized=orders.map(order=>{
  shape(order,['id','digest','lines']);id(order.id);
  if(seen.has(order.id)||typeof order.digest!=='string'||!sha.test(order.digest))throw new Error('Некорректная строка заказа.');
  seen.add(order.id);
  if(!Array.isArray(order.lines)||!order.lines.length||order.lines.length>maxLines)throw new Error('Некорректные позиции заказа.');
  const distinct=new Set<string>();let total=0;
  const lines=order.lines.map(line=>{
   shape(line,['id','label','quantity']);id(line.id);
   if(distinct.has(line.id)||typeof line.label!=='string'||!line.label.trim()||line.label.length>160||/[\x00-\x1f\x7f]/.test(line.label)
    ||!Number.isSafeInteger(line.quantity)||line.quantity<1||line.quantity>25)throw new Error('Некорректная позиция выдачи.');
   distinct.add(line.id);total+=line.quantity;
   return {id:line.id,label:line.label,quantity:line.quantity};
  });
  if(total>250)throw new Error('В заказе слишком много единиц.');
  return {id:order.id,digest:order.digest,lines};
 });
 return {format:1,leaseId,stageId,terminalId,warehouseId,stationPem,startsAt,expiresAt,orders:normalized};
}
function active(manifest:Manifest,now:Date){
 if(!Number.isFinite(now.getTime())||now.getTime()<date(manifest.startsAt)||now.getTime()>=date(manifest.expiresAt)){
  throw new Error('Тестовая смена выдачи закончилась, ещё не началась или часы неверны.');
 }
}
export function createOfflineManifest(scope:OfflineScope,orders:PickupOrder[],key:KeyObject):SignedManifest{
 const manifest=clean({format:1,...scope,orders});
 return {manifest,signature:stamped(manifestDomain,manifest,key)};
}
export function openOfflineManifest(value:SignedManifest,centre:KeyObject,expected:ScopeLookup,now:Date):Opened{
 shape(value,['manifest','signature']);
 const manifest=clean(value.manifest);
 verifiedSignature(manifestDomain,manifest,value.signature,centre);
 if(manifest.stageId!==expected.stageId||manifest.terminalId!==expected.terminalId)throw new Error('Пакет относится к другой точке выдачи.');
 active(manifest,now);
 for(const order of manifest.orders){for(const line of order.lines)Object.freeze(line);Object.freeze(order.lines);Object.freeze(order);}
 Object.freeze(manifest.orders);Object.freeze(manifest);
 return Object.freeze({[verified]:true as const,manifest,station:publicKey(manifest.stationPem)});
}
function requireOpened(value:Opened){
 if(value[verified]!==true)throw new Error('Сначала подтвердите подписанный пакет.');
}
function receiptHash(row:SignedReceipt){return hash(JSON.stringify([row.receipt,row.signature]))}
export function reviewOfflineJournal(local:Opened,rows:SignedReceipt[]){
 requireOpened(local);
 const {manifest}=local;
 if(!Array.isArray(rows)||rows.length>manifest.orders.length)throw new Error('Ошибка размера журнала.');
 const available=new Map(manifest.orders.map(item=>[item.id,item]));
 const seen=new Set<string>();
 let previous='',previousTime=date(manifest.startsAt);
 const issued:string[]=[];
 for(let index=0;index<rows.length;index++){
  const row=rows[index];
  shape(row,['receipt','signature']);
  const receipt=row.receipt;
  shape(receipt,['leaseId','stageId','terminalId','orderId','issuedAt','sequence','previous','lines']);
  id(receipt.leaseId);id(receipt.stageId);id(receipt.terminalId);id(receipt.orderId);
  if(!Array.isArray(receipt.lines)||!receipt.lines.length||receipt.lines.length>maxLines)throw new Error('Некорректные позиции журнала.');
  for(const line of receipt.lines){
   shape(line,['id','quantity']);id(line.id);
   if(!Number.isSafeInteger(line.quantity)||line.quantity<1||line.quantity>25)throw new Error('Некорректное количество в журнале.');
  }
  if(!Number.isSafeInteger(receipt.sequence)||typeof receipt.previous!=='string'||receipt.previous.length>64)throw new Error('Некорректный порядок журнала.');
  const timestamp=date(receipt.issuedAt);
  verifiedSignature(receiptDomain,receipt,row.signature,local.station);
  if(receipt.sequence!==index+1||receipt.previous!==previous||timestamp<previousTime)throw new Error('Неверный порядок записей журнала.');
  if(receipt.leaseId!==manifest.leaseId||receipt.stageId!==manifest.stageId||receipt.terminalId!==manifest.terminalId||
    timestamp>=date(manifest.expiresAt))throw new Error('Операция вне назначенной смены.');
  const expected=available.get(receipt.orderId);
  if(!expected||seen.has(receipt.orderId)||receipt.lines.length!==expected.lines.length||
    receipt.lines.some((item,n)=>item.id!==expected.lines[n].id||item.quantity!==expected.lines[n].quantity)){
   throw new Error('Запись не соответствует заказу или заказ уже выдан.');
  }
  seen.add(receipt.orderId);issued.push(receipt.orderId);previous=receiptHash(row);previousTime=timestamp;
 }
 return issued;
}
export function acceptOfflineClaim(local:Opened,history:SignedReceipt[],value:string,key:KeyObject,now:Date):SignedReceipt{
 requireOpened(local);active(local.manifest,now);
 if(createPublicKey(privateKey(key)).export({format:'der',type:'spki'}).compare(local.station.export({format:'der',type:'spki'}))!==0){
  throw new Error('Это не ключ назначенного терминала.');
 }
 const inspected=reviewOfflineJournal(local,history);
 const parts=typeof value==='string'&&value.length<=330?value.split('/'):[];
 const [scheme,version,leaseId,orderId,secret]=parts;
 const {manifest}=local;
 if(parts.length!==5||scheme!=='USD-MARKET-OFFLINE'||version!=='1'||leaseId!==manifest.leaseId||!identifier(orderId)||!token.test(secret)){
  throw new Error('Нужен QR этого заказа и этой смены.');
 }
 const order=manifest.orders.find(row=>row.id===orderId);
 if(!order||!timingSafeEqual(Buffer.from(order.digest,'hex'),Buffer.from(claimHash(leaseId,orderId,secret),'hex'))){
  throw new Error('Нужен QR этого заказа и этой смены.');
 }
 if(inspected.includes(orderId))throw new Error('Этот заказ уже выдан.');
 const last=history.at(-1),issuedAt=now.toISOString();
 if(last&&date(issuedAt)<date(last.receipt.issuedAt))throw new Error('Неверный порядок времени выдачи.');
 const receipt={leaseId,stageId:manifest.stageId,terminalId:manifest.terminalId,orderId,issuedAt,
  sequence:history.length+1,previous:last?receiptHash(last):'',lines:order.lines.map(({id,quantity})=>({id,quantity}))};
 return {receipt,signature:stamped(receiptDomain,receipt,key)};
}

export type MarketOfflineCheckpoint={leaseId:string;count:number;lastDigest:string};
export function planOfflineImport(local:Opened,checkpoint:MarketOfflineCheckpoint,journal:SignedReceipt[]){
 requireOpened(local);
 shape(checkpoint,['leaseId','count','lastDigest']);
 if(checkpoint.leaseId!==local.manifest.leaseId||!Number.isSafeInteger(checkpoint.count)||checkpoint.count<0||
  (checkpoint.count===0?checkpoint.lastDigest!=='':!sha.test(checkpoint.lastDigest))){
  throw new Error('Некорректная сверка локальной смены.');
 }
 const issued=reviewOfflineJournal(local,journal);
 if(journal.length<checkpoint.count||checkpoint.count>0&&receiptHash(journal[checkpoint.count-1])!==checkpoint.lastDigest){
  throw new Error('Начало журнала не совпадает с уже принятыми операциями.');
 }
 return {
  // The caller must commit this checkpoint and stock mutations in the same DB
  // transaction under the exclusive lease, never honor a proposed checkpoint alone.
  previous:checkpoint,
  next:{leaseId:checkpoint.leaseId,count:journal.length,lastDigest:journal.length?receiptHash(journal[journal.length-1]):''},
  add:issued.slice(checkpoint.count),
 };
}

const closureDomain='USD_MARKET_OFFLINE_CLOSURE_V1';
type Closure={leaseId:string;stageId:string;terminalId:string;count:number;lastDigest:string;closedAt:string};
export type SignedClosure={closure:Closure;signature:string};

export function sealOfflineJournal(local:Opened,rows:SignedReceipt[],key:KeyObject,now:Date):SignedClosure{
 requireOpened(local);
 const {manifest}=local;
 if(!Number.isFinite(now.getTime())||now.getTime()<date(manifest.expiresAt))throw new Error('Печать доступна после окончания смены.');
 if(createPublicKey(privateKey(key)).export({format:'der',type:'spki'}).compare(local.station.export({format:'der',type:'spki'}))!==0){
  throw new Error('Это не ключ назначенного терминала.');
 }
 reviewOfflineJournal(local,rows);
 const closure={leaseId:manifest.leaseId,stageId:manifest.stageId,terminalId:manifest.terminalId,
  count:rows.length,lastDigest:rows.length?receiptHash(rows[rows.length-1]):'',closedAt:now.toISOString()};
 return {closure,signature:stamped(closureDomain,closure,key)};
}
export function checkOfflineClosure(local:Opened,rows:SignedReceipt[],value:SignedClosure,now:Date){
 requireOpened(local);
 shape(value,['closure','signature']);shape(value.closure,['leaseId','stageId','terminalId','count','lastDigest','closedAt']);
 const {manifest}=local,{closure}=value;
 id(closure.leaseId);id(closure.stageId);id(closure.terminalId);
 const sealed=date(closure.closedAt),end=date(manifest.expiresAt);
 if(!Number.isFinite(now.getTime())||sealed<end||now.getTime()<end||sealed>now.getTime()){
  throw new Error('Сверка доступна только после окончания и подписанного закрытия смены.');
 }
 if(closure.leaseId!==manifest.leaseId||closure.stageId!==manifest.stageId||closure.terminalId!==manifest.terminalId||
  !Number.isSafeInteger(closure.count)||closure.count<0||
  (closure.count===0?closure.lastDigest!=='':typeof closure.lastDigest!=='string'||!sha.test(closure.lastDigest))){
  throw new Error('Подписанное закрытие относится к другой смене или повреждено.');
 }
 verifiedSignature(closureDomain,closure,value.signature,local.station);
 const issued=reviewOfflineJournal(local,rows);
 if(closure.count!==rows.length||closure.lastDigest!==(rows.length?receiptHash(rows[rows.length-1]):'')){
  throw new Error('Закрытие не совпадает с полным журналом.');
 }
 return issued;
}
