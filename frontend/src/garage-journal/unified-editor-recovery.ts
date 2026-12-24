import type {RichArticleDocument} from './rich-article-types';
import type {JournalSnapshot} from './journal-recovery';

/**
 * Private, device-local recovery for the journal writer only. Call it after the
 * authenticated owner scope is known; use from the device-copy opt-in, not from
 * service workers or public readers. Nothing here publishes or uploads.
 */
export type RecoveryScope={accountId:string;carId:string;entryId:string|null};
export type RecoveryPhoto={
 id:string;
 /** Gap before this top-level document block; list order breaks ties. */
 at:number;
 name:string;
 size:number|null;
 /** Missing for legacy copies that stored a filename but not its bytes. */
 file?:File;
};
export type UnifiedRecoverySnapshot={
 document:RichArticleDocument;
 title:string;
 requestKey:string;
 article?:{id:string;version:number};
 pendingPhotos:RecoveryPhoto[];
 needsPhotoReselection?:true;
};
type Issue={status:'invalid'|'limit'|'quota'|'unavailable'};
type Conflict={status:'conflict';revision:string|null};
type ReadResult={status:'found';revision:string;snapshot:UnifiedRecoverySnapshot}|{status:'missing'}|Issue;
type CommitResult={status:'committed';revision:string}|Conflict|Issue;
type ClearResult={status:'cleared'}|{status:'missing'}|Conflict|Issue;
type LegacyResult={status:'found';source:'tab'|'device';snapshot:UnifiedRecoverySnapshot}|{status:'missing'|'unavailable'|'invalid'};
type RecoveryOptions={factory?:IDBFactory|null};

const DATABASE='usd-journal-recovery-v2';
const STORE='drafts';
const LEGACY_PREFIX='usd-journal-draft-v1:';
const LEGACY_MAX_AGE=7*86_400_000;
const LIMIT={
 documentBytes:512*1024,
 legacyLength:720*1024,
 blocks:256,
 draftNodes:4096,
 photoBytes:10*1024*1024,
 photos:8,
 title:2048,
};
const imageTypes=new Set(['image/jpeg','image/png','image/webp']);
const validId=(x:unknown):x is string=>typeof x==='string'&&/^[a-z0-9._-]{1,250}$/i.test(x);
const validRevision=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x);
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const text=(x:unknown,max=LIMIT.documentBytes):x is string=>typeof x==='string'&&x.length<=max;
const keys=(x:Record<string,unknown>,allowed:readonly string[])=>Object.keys(x).every(key=>allowed.includes(key));
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const validName=(x:unknown):x is string=>text(x,512)&&x.length>0&&!/[\u0000-\u001f\u007f/\\]/.test(x);
const validArticle=(x:unknown):x is NonNullable<UnifiedRecoverySnapshot['article']>=>record(x)&&
 keys(x,['id','version'])&&validId(x.id)&&integer(x.version,1,Number.MAX_SAFE_INTEGER);
const validLink=(x:unknown)=>{
 if(!text(x,1000)||/[\s\\\u0000-\u001f\u007f]/u.test(x))return false;
 try{const u=new URL(x);return u.protocol==='https:'&&Boolean(u.hostname)&&!u.username&&!u.password}
 catch{return false}
};
function scopeKey(scope:RecoveryScope){
 if(!validId(scope?.accountId)||!validId(scope?.carId)||scope.entryId!==null&&!validId(scope.entryId))return null;
 return JSON.stringify([scope.accountId,scope.carId,scope.entryId]);
}

export function validateDocument(doc:unknown,legacy=false):'ok'|'invalid'|'limit'{
 if(!record(doc)||doc.format!==2||!keys(doc,['format','blocks'])||!Array.isArray(doc.blocks))return 'invalid';
 if(doc.blocks.length>LIMIT.blocks)return 'limit';
 let remaining=LIMIT.draftNodes,remainingChars=LIMIT.documentBytes;
 const draftText=(x:unknown):x is string=>{
  if(typeof x!=='string')return false;
  remainingChars-=x.length;
  return remainingChars>=0;
 };
 const boundedFailure=()=>remaining<0||remainingChars<0?'limit':'invalid';
 const runs=(value:unknown,expected:string)=>{
  if(value===undefined)return true;
  if(legacy||!Array.isArray(value))return false;
  remaining-=value.length;
  if(remaining<0)return false;
  let content='';
  for(const run of value){
   if(!record(run)||!keys(run,['text','bold','italic','href'])||!draftText(run.text)||
    (run.bold!==undefined&&run.bold!==true)||(run.italic!==undefined&&run.italic!==true)||
    (run.href!==undefined&&(!draftText(run.href)||!validLink(run.href))))return false;
   content+=run.text;
   if(content.length>LIMIT.documentBytes)return false;
  }
  return content===expected||content.trim()===expected;
 };
 let photos=0;
 for(const block of doc.blocks){
  if(!record(block))return 'invalid';
  switch(block.kind){
  case 'paragraph':
  case 'heading':
  case 'quote': {
   const attrs=block.kind==='heading'?['kind','text','runs','level']:block.kind==='paragraph'?['kind','text','runs','variant']:['kind','text','runs'];
   if(!keys(block,legacy?['kind','text']:attrs)||!draftText(block.text)||
    (block.level!==undefined&&block.level!==2&&block.level!==3)||
    (block.variant!==undefined&&(block.variant!=='divider'||block.runs!==undefined))||
    !runs(block.runs,block.text))return boundedFailure();
   break;
  }
  case 'list':
   if(!keys(block,legacy?['kind','items']:['kind','items','ordered','itemRuns'])||!Array.isArray(block.items)||
    (block.ordered!==undefined&&block.ordered!==true))return 'invalid';
   remaining-=block.items.length;
   if(remaining<0)return 'limit';
   if(!block.items.every(draftText))return boundedFailure();
   if(block.itemRuns!==undefined){
    if(!Array.isArray(block.itemRuns)||block.itemRuns.length!==block.items.length)return 'invalid';
    for(let i=0;i<block.items.length;i++){
     if(!Array.isArray(block.itemRuns[i])||!runs(block.itemRuns[i],block.items[i]))return boundedFailure();
    }
   }
   break;
  case 'link':
   if(!keys(block,['kind','text','href'])||!draftText(block.text)||!draftText(block.href)||!validLink(block.href))return boundedFailure();
   break;
  case 'image':
   photos++;
   if(photos>LIMIT.photos)return 'limit';
   if(!keys(block,legacy?['kind','assetId','alt','caption','cover']:['kind','assetId','alt','caption','galleryId','cover'])||
    (block.cover!==undefined&&block.cover!==true)||!validId(block.assetId)||!draftText(block.alt)||!draftText(block.caption)||(block.galleryId!==undefined&&!validId(block.galleryId)))return boundedFailure();
   break;
  default:return 'invalid';
  }
 }
 return 'ok';
}

type StoredPhoto=Omit<RecoveryPhoto,'file'>&{bytes?:ArrayBuffer;mime?:string;lastModified?:number};
type DraftPhoto=StoredPhoto&{file?:File};
type StoredSnapshot=Omit<UnifiedRecoverySnapshot,'pendingPhotos'>&{pendingPhotos:StoredPhoto[]};
type DraftSnapshot=Omit<UnifiedRecoverySnapshot,'pendingPhotos'>&{pendingPhotos:DraftPhoto[]};
type Stored={revision:string;snapshot:StoredSnapshot};

function storedSnapshot(value:unknown,scope:RecoveryScope,direction:'write'|'read'):
 {status:'ok';snapshot:DraftSnapshot}|Issue {
 if(!record(value)||!keys(value,['document','title','requestKey','article','pendingPhotos','needsPhotoReselection'])||
  !text(value.title,LIMIT.title)||!validId(value.requestKey)||(value.needsPhotoReselection!==undefined&&value.needsPhotoReselection!==true)||
  (value.article!==undefined&&!validArticle(value.article))||!Array.isArray(value.pendingPhotos))return {status:'invalid'};
 if(scope.entryId!==null&&(!validArticle(value.article)||value.article.id!==scope.entryId))return {status:'invalid'};
 const valid=validateDocument(value.document);
 if(valid!=='ok')return {status:valid};
 if(value.pendingPhotos.length>LIMIT.photos)return {status:'limit'};
 const doc=value.document as RichArticleDocument;
 if(doc.blocks.filter(block=>block.kind==='image').length+value.pendingPhotos.length>LIMIT.photos)return {status:'limit'};
 const found=new Set<string>();
 const photos:DraftPhoto[]=[];
 for(const raw of value.pendingPhotos){
  if(!record(raw)||!keys(raw,direction==='write'?['id','at','name','size','file']:['id','at','name','size','bytes','mime','lastModified'])||
   !validId(raw.id)||found.has(raw.id)||!integer(raw.at,0,doc.blocks.length)||!validName(raw.name)||
   (raw.size!==null&&!integer(raw.size,1,Number.MAX_SAFE_INTEGER)))return {status:'invalid'};
  const size=typeof raw.size==='number'?raw.size:null;
  if(size!==null&&size>LIMIT.photoBytes)return {status:'limit'};
  const photo:DraftPhoto={id:raw.id,at:raw.at,name:raw.name,size};
  if(direction==='write'&&raw.file!==undefined){
   const file=raw.file;
   if(!(file instanceof File)||file.size!==size||file.name!==photo.name||!imageTypes.has(file.type)||
    !integer(file.lastModified,0,Number.MAX_SAFE_INTEGER))return {status:'invalid'};
   photo.file=file;
   photo.mime=file.type;
   photo.lastModified=file.lastModified;
  }else if(direction==='read'&&raw.bytes!==undefined){
   if(!(raw.bytes instanceof ArrayBuffer)||raw.bytes.byteLength!==size||typeof raw.mime!=='string'||
    !imageTypes.has(raw.mime)||!integer(raw.lastModified,0,Number.MAX_SAFE_INTEGER))return {status:'invalid'};
   photo.bytes=raw.bytes;
   photo.mime=raw.mime;
   photo.lastModified=raw.lastModified;
  }else if(raw.lastModified!==undefined||raw.mime!==undefined)return {status:'invalid'};
  found.add(raw.id);photos.push(photo);
 }
 const snapshot:DraftSnapshot={title:value.title,requestKey:value.requestKey,document:doc,pendingPhotos:photos,
  ...(validArticle(value.article)?{article:value.article}:{}),
  ...(value.needsPhotoReselection===true?{needsPhotoReselection:true}:{})};
 // Blob bytes use a separate MIME/size/count bound above. Count UTF-8 bytes of
 // structured text and metadata; never stringify files or erase older copies.
 const serialized=JSON.stringify({...snapshot,pendingPhotos:photos.map(({bytes:_,file:_file,...metadata})=>metadata)});
 if(new TextEncoder().encode(serialized).byteLength>LIMIT.documentBytes)return {status:'limit'};
 return {status:'ok',snapshot};
}

type DbFailure={status:'unavailable'|'quota'};
function dbFailure(error:unknown):DbFailure{
 return {status:record(error)&&error.name==='QuotaExceededError'?'quota':'unavailable'};
}
function openRecovery(options?:RecoveryOptions):Promise<IDBDatabase|DbFailure>{
 return new Promise(resolve=>{
  try{
   const factory=options?.factory===undefined?globalThis.indexedDB:options.factory;
   if(!factory){resolve({status:'unavailable'});return}
   const request=factory.open(DATABASE,1);
   let blocked=false;
   request.onblocked=()=>{blocked=true;resolve({status:'unavailable'})};
   request.onupgradeneeded=()=>{request.result.createObjectStore(STORE)};
   request.onerror=()=>resolve(dbFailure(request.error));
   request.onsuccess=()=>{
    const db=request.result;
    if(blocked){db.close();return}
    db.onversionchange=()=>db.close();resolve(db);
   };
  }catch(error){resolve(dbFailure(error))}
 });
}
async function withDraft<T>(key:string,mode:'readonly'|'readwrite',change:(store:IDBObjectStore,row:unknown)=>T,options?:RecoveryOptions):
 Promise<T|DbFailure>{
 const db=await openRecovery(options);
 if('status' in db)return db;
 return new Promise(resolve=>{
  let tx:IDBTransaction;
  try{
   if(mode==='readwrite'){
    try{tx=db.transaction(STORE,mode,{durability:'strict'})}
    catch(error){if(!(error instanceof TypeError))throw error;tx=db.transaction(STORE,mode)}
   }else tx=db.transaction(STORE,mode);
  }catch(error){db.close();resolve(dbFailure(error));return}
  let failure:DbFailure|undefined,result:T;
  tx.oncomplete=()=>{db.close();resolve(result)};
  tx.onerror=event=>{
   const requestError=(event.target as IDBRequest|null)?.error;
   failure=dbFailure(requestError??tx.error);
  };
  tx.onabort=()=>{db.close();resolve(failure??dbFailure(tx.error))};
  const store=tx.objectStore(STORE);
  const read=store.get(key);
  // All reads and writes for this CAS occur in the *same* transaction.
  // Never await between reading the previous revision and committing it.
  read.onsuccess=()=>{
   try{result=change(store,read.result)}
   catch(error){failure=dbFailure(error);tx.abort()}
  };
 });
}

const validRow=(row:unknown):row is Stored=>record(row)&&keys(row,['revision','snapshot'])&&validRevision(row.revision)&&
 record(row.snapshot)&&record(row.snapshot.document)&&row.snapshot.document.format===2;
const newRevision=()=>Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');

// WebKit can reject structured-cloned Blob/File values in IndexedDB even
// though writes of ordinary data work. Store bounded binary buffers with the
// File metadata, never base64. Keep bytes weakly tied to the original File so
// typing/autosave doesn't re-read the same pending picture on each commit.
const fileBytes=new WeakMap<File,Promise<ArrayBuffer>>();
function encodePhoto({file,...photo}:DraftPhoto):StoredPhoto|Promise<StoredPhoto>{
 if(!file)return photo;
 let bytes=fileBytes.get(file);
 if(!bytes){
  bytes=file.arrayBuffer().catch(error=>{fileBytes.delete(file);throw error});
  fileBytes.set(file,bytes);
 }
 return bytes.then(bytes=>({...photo,bytes}));
}

export async function readUnifiedEditorRecovery(scope:RecoveryScope,options?:RecoveryOptions):Promise<ReadResult>{
 const key=scopeKey(scope);
 if(!key)return {status:'invalid'};
 return withDraft<ReadResult>(key,'readonly',(_store,row)=>{
  if(row===undefined)return {status:'missing'};
  if(!validRow(row))return {status:'invalid'};
  const result=storedSnapshot(row.snapshot,scope,'read');
  if(result.status!=='ok')return result;
  const {pendingPhotos,...snapshot}=result.snapshot;
  return {status:'found',revision:row.revision,snapshot:{...snapshot,
   pendingPhotos:pendingPhotos.map(({bytes,mime,lastModified,file:_file,...photo})=>{
    if(!bytes)return photo;
    const file=new File([bytes],photo.name,{type:mime,lastModified});
    fileBytes.set(file,Promise.resolve(bytes));
    return {...photo,file};
   })}};

 },options);
}

/** expectedRevision null means create-only. Any loaded revision can be committed once. */
export async function commitUnifiedEditorRecovery(scope:RecoveryScope,expectedRevision:string|null,snapshot:UnifiedRecoverySnapshot,options?:RecoveryOptions):Promise<CommitResult>{
 const key=scopeKey(scope);
 if(!key||expectedRevision!==null&&!validRevision(expectedRevision))return {status:'invalid'};
 const checked=storedSnapshot(snapshot,scope,'write');
 if(checked.status!=='ok')return checked;
 // Detach from UI objects before async open: a later edit must not change
 // what the caller is about to acknowledge. No photo bytes are copied here.
 const stable={...checked.snapshot,document:JSON.parse(JSON.stringify(checked.snapshot.document)) as RichArticleDocument,
  ...(checked.snapshot.article?{article:{...checked.snapshot.article}}:{})};
 let photos:StoredPhoto[];
 try{photos=await Promise.all(stable.pendingPhotos.map(encodePhoto))}
 catch(error){return dbFailure(error)}
 return withDraft<CommitResult>(key,'readwrite',(store,row)=>{
  if(row!==undefined&&!validRow(row))return {status:'invalid'};
  const actual=validRow(row)?row.revision:null;
  if(actual!==expectedRevision)return {status:'conflict',revision:actual};
  const revision=newRevision();
  store.put({revision,snapshot:{...stable,pendingPhotos:photos}} satisfies Stored,key);
  return {status:'committed',revision};
 },options);
}

/** Manually confirmed discard / successful server save of the same copy only. */
export async function clearUnifiedEditorRecovery(scope:RecoveryScope,confirmedRevision:string,options?:RecoveryOptions):Promise<ClearResult>{
 const key=scopeKey(scope);
 if(!key||!validRevision(confirmedRevision))return {status:'invalid'};
 return withDraft<ClearResult>(key,'readwrite',(store,row)=>{
  if(row===undefined)return {status:'missing'};
  if(!validRow(row))return {status:'invalid'};
  if(row.revision!==confirmedRevision)return {status:'conflict',revision:row.revision};
  store.delete(key);
  return {status:'cleared'};
 },options);
}

/** Import v1 text, existing asset references, and ordered reselection hints.
 * The old writer used Web Storage and never persisted pending file bytes. */
export function adaptLegacyEditorRecovery(row:JournalSnapshot):UnifiedRecoverySnapshot|null{
 if(!record(row)||!validId(row.recoveryId)||!validId(row.requestKey)||!text(row.title,120)||
  (row.article!==undefined&&!validArticle(row.article))||!Array.isArray(row.blocks)||row.blocks.length>40||
  (row.origin!==undefined&&row.origin!=='new')||typeof row.reselectPhotos!=='boolean')return null;
 const doc={format:2 as const,blocks:row.blocks};
 if(validateDocument(doc,true)!=='ok')return null;
 const photos:RecoveryPhoto[]=[];
 const gap=row.pendingPhotoGap;
 // Legacy metadata was optional: an unreadable gap must not discard the text.
 if(record(gap)&&integer(gap.at,0,row.blocks.length)&&Array.isArray(gap.names)&&
  gap.names.length>0&&gap.names.length<=LIMIT.photos&&gap.names.every(validName)&&
  gap.names.length+row.blocks.filter(b=>b.kind==='image').length<=LIMIT.photos){
  const sizes=Array.isArray(gap.sizes)&&gap.sizes.length===gap.names.length?gap.sizes:[];
  gap.names.forEach((name,index)=>{
   const size=sizes[index];
   photos.push({id:'legacy-photo-'+index,at:gap.at,name,size:integer(size,1,LIMIT.photoBytes)?size:null});
  });
 }
 return {requestKey:row.requestKey,title:row.title,document:doc,pendingPhotos:photos,...(row.article?{article:row.article}:{}),
  ...(row.reselectPhotos||photos.length?{needsPhotoReselection:true}:{})};
}

/** Non-destructive v1 discovery. Keep the original value untouched even after
 * a successful v2 write: an older still-open tab may rely on that copy. */
export function readLegacyEditorRecovery(scope:RecoveryScope):LegacyResult{
 if(!scopeKey(scope))return {status:'invalid'};
 const prefix=LEGACY_PREFIX+encodeURIComponent(scope.accountId)+':'+encodeURIComponent(scope.carId)+':';
 let found:{snapshot:UnifiedRecoverySnapshot;savedAt:number;source:'tab'|'device'}|undefined;
 let browsable=0;
 for(const source of ['tab','device'] as const){
  try{
   const storage=source==='tab'?window.sessionStorage:window.localStorage;
   const length=storage.length;
   browsable++;
   for(let i=0;i<length;i++){
    const key=storage.key(i);
    if(!key?.startsWith(prefix))continue;
    const raw=storage.getItem(key);
    if(!raw||raw.length>LIMIT.legacyLength)continue;
    try{
     const row:JournalSnapshot=JSON.parse(raw);
     if(!record(row)||!validId(row.recoveryId)||key!==prefix+encodeURIComponent(row.recoveryId)||
      !integer(row.savedAt,0,Number.MAX_SAFE_INTEGER)||Date.now()-row.savedAt>LEGACY_MAX_AGE)continue;
     if(scope.entryId!==null?row.article?.id!==scope.entryId:row.article&&row.origin!=='new')continue;
     const snapshot=adaptLegacyEditorRecovery(row);
     if(snapshot&&(!found||row.savedAt>found.savedAt||row.savedAt===found.savedAt&&source==='device')){
      found={source,savedAt:row.savedAt,snapshot};
     }
    }catch{/* Leave unknown, future, or invalid text untouched. */}
   }
  }catch{/* Browser or one storage area may be unavailable. */}
 }
 return found?{status:'found',snapshot:found.snapshot,source:found.source}:{status:browsable?'missing':'unavailable'};
}
