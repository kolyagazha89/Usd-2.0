import {createPrivateKey,createPublicKey,generateKeyPairSync,randomUUID} from 'node:crypto';
import {closeSync,existsSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {acceptOfflineClaim,openOfflineManifest,sealOfflineJournal,type SignedClosure,type SignedManifest,type SignedReceipt} from './market-offline-proof';

// Standalone synthetic terminal storage. Not wired to the venue API,
// production keys, desktop distribution or a real stock operation.
type Configuration={stageId:string;terminalId:string;centrePem:string};
type Stored={signed:SignedManifest;journal:SignedReceipt[];seal?:SignedClosure};
const name=/^[A-Za-z0-9_-]{1,128}$/;
const maxBytes=2_000_000;
function syncDirectory(directory:string){
 if(process.platform==='win32')return; // Atomic replacement is used; Windows directory durability needs device acceptance.
 const fd=openSync(directory,'r');
 try{fsyncSync(fd)}finally{closeSync(fd)}
}
function scoped(directory:string,leaf:string){return join(directory,leaf)}
function boundedRead(path:string,max:number){
 const stat=lstatSync(path);
 if(!stat.isFile()||stat.size>max)throw new Error('Файл терминала недопустим.');
 return readFileSync(path,'utf8');
}
function newSync(path:string,value:string){
 const fd=openSync(path,'wx',0o600);
 try{writeFileSync(fd,value,'utf8');fsyncSync(fd)}finally{closeSync(fd)}
}
function replaceState(directory:string,value:Stored){
 const raw=JSON.stringify(value);
 if(Buffer.byteLength(raw)>maxBytes)throw new Error('Журнал терминала слишком большой.');
 const temporary=scoped(directory,'.state-'+randomUUID()+'.tmp');
 try{
  newSync(temporary,raw);
  renameSync(temporary,scoped(directory,'state.json'));
  syncDirectory(directory);
 }finally{if(existsSync(temporary))unlinkSync(temporary)}
}

export function createMarketTerminal(directory:string,config:Configuration){
 if(!name.test(config.stageId)||!name.test(config.terminalId)||config.centrePem.length>1024||
  createPublicKey(config.centrePem).asymmetricKeyType!=='ed25519')throw new Error('Недопустимая настройка тестового терминала.');
 mkdirSync(directory,{recursive:false,mode:0o700});
 const folder=realpathSync(directory),keys=generateKeyPairSync('ed25519');
 newSync(scoped(folder,'station.pem'),keys.privateKey.export({format:'pem',type:'pkcs8'}).toString());
 newSync(scoped(folder,'terminal.json'),JSON.stringify(config));
 syncDirectory(folder);
 return keys.publicKey.export({format:'pem',type:'spki'}).toString();
}

export class MarketOfflineTerminal{
 private readonly dir:string;
 constructor(directory:string){this.dir=realpathSync(directory);}
 private path(leaf:string){return scoped(this.dir,leaf)}
 private settings():Configuration{return JSON.parse(boundedRead(this.path('terminal.json'),4096)) as Configuration;}
 private station(){return createPrivateKey(boundedRead(this.path('station.pem'),2048));}
 private current():Stored{return JSON.parse(boundedRead(this.path('state.json'),maxBytes)) as Stored;}
 private synchronized<T>(run:()=>T){
  const guard=this.path('state.lock');
  let fd:number;
  try{fd=openSync(guard,'wx',0o600)}
  catch(e){if((e as {code?:string})?.code==='EEXIST')throw new Error('Терминал занят. Проверьте незавершённую операцию.');throw e}
  try{return run()}finally{closeSync(fd);unlinkSync(guard);}
 }
 load(signed:SignedManifest,now=new Date()){
  return this.synchronized(()=>{
   if(existsSync(this.path('state.json')))throw new Error('Пакет уже установлен. Не удаляйте журнал смены.');
   const settings=this.settings(),opened=openOfflineManifest(signed,createPublicKey(settings.centrePem),settings,now);
   const own=createPublicKey(this.station()).export({type:'spki',format:'der'});
   if(own.compare(opened.station.export({type:'spki',format:'der'}))!==0)throw new Error('Пакет подписан для другого терминала.');
   replaceState(this.dir,{signed,journal:[]});
   return {leaseId:opened.manifest.leaseId,count:opened.manifest.orders.length};
  });
 }
 claim(qr:string,now=new Date()){
  return this.synchronized(()=>{
   const state=this.current(),settings=this.settings();
   if(state.seal)throw new Error('Терминал закрыт. Журнал нельзя менять.');
   const opened=openOfflineManifest(state.signed,createPublicKey(settings.centrePem),settings,now);
   const event=acceptOfflineClaim(opened,state.journal,qr,this.station(),now);
   replaceState(this.dir,{signed:state.signed,journal:[...state.journal,event]});
   return {orderId:event.receipt.orderId,sequence:event.receipt.sequence,lines:event.receipt.lines};
  });
 }
 seal(now=new Date()){
  return this.synchronized(()=>{
   const state=this.current(),settings=this.settings(),trusted=createPublicKey(settings.centrePem);
   // A sealed batch remains verifiable after expiry; individual claims do not.
   const start=new Date(state.signed.manifest.startsAt);
   const opened=openOfflineManifest(state.signed,trusted,settings,start);
   if(state.seal)return {journal:state.journal,seal:state.seal};
   const seal=sealOfflineJournal(opened,state.journal,this.station(),now);
   replaceState(this.dir,{...state,seal});
   return {journal:state.journal,seal};
  });
 }
}
