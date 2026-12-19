/** Synthetic IndexedDB checks in two real engines. Run from frontend with USD_BROWSER_TOOLING and engine binary paths. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {build} from 'esbuild';
const require=createRequire(resolve(process.env.USD_BROWSER_TOOLING??'node_modules','package.json'));
const {chromium,webkit}=require('playwright');
const pack=await build({stdin:{contents:`
import * as recovery from './src/garage-journal/unified-editor-recovery.ts';
window.recovery=recovery;
`,resolveDir:process.cwd()},bundle:true,format:'iife',write:false});
const server=createServer((req,res)=>{
 if(req.url==='/test.js'){
  res.setHeader('content-type','text/javascript');
  res.end(pack.outputFiles[0].contents);
 }else{
  res.setHeader('content-type','text/html; charset=utf-8');
  res.end('<!doctype html><meta charset=utf-8><title>Recovery fixture</title><script src="/test.js"></script>');
 }
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
const scope={accountId:'alice',carId:'first-car',entryId:null};
const otherScopes=[{...scope,accountId:'bob'},{...scope,carId:'second-car'},{...scope,entryId:'another-entry'}];
const snapshot={requestKey:'server-create-key',title:'Spl · Первая поездка',
 document:{format:2,blocks:[{kind:'paragraph',text:'Звук\nСабвуфер',runs:[{text:'Звук\n',bold:true},{text:'Сабвуфер'}]},
  {kind:'list',ordered:true,items:['Подключение',''],itemRuns:[[{text:'Подключение',italic:true}],[]]}]},
 pendingPhotos:[]};
try{
 for(const [name,type,path] of [['Chromium',chromium,process.env.USD_CHROMIUM_PATH],
  ...(process.env.USD_WEBKIT_PATH?[['WebKit',webkit,process.env.USD_WEBKIT_PATH]]:[])]){
  const browser=await type.launch({executablePath:path||undefined,...(type===chromium?{args:['--no-sandbox']}:{})});
  try{
   const context=await browser.newContext();
   const left=await context.newPage(),right=await context.newPage();
   await Promise.all([left.goto(url),right.goto(url)]);
   const read=(page,s=scope)=>page.evaluate(scope=>window.recovery.readUnifiedEditorRecovery(scope),s);
   const commit=(page,snapshot,expected=null,s=scope)=>page.evaluate(({scope,expected,snapshot})=>
    window.recovery.commitUnifiedEditorRecovery(scope,expected,snapshot),{scope:s,expected,snapshot});
   const clear=(page,revision,s=scope)=>page.evaluate(({scope,revision})=>
    window.recovery.clearUnifiedEditorRecovery(scope,revision),{scope:s,revision});

   assert.equal((await read(left)).status,'missing');
   const start=await left.evaluate(({scope,snapshot})=>{
    snapshot.pendingPhotos=[
     {id:'one',at:1,name:'штатная.jpg',size:3,file:new File([new Uint8Array([0,47,255])],'штатная.jpg',
       {type:'image/jpeg',lastModified:1700000000000})},
     {id:'two',at:1,name:'штатная.jpg',size:3,file:new File([new Uint8Array([111,222,10])],'штатная.jpg',
       {type:'image/jpeg',lastModified:1700000000001})},
    ];
    return window.recovery.commitUnifiedEditorRecovery(scope,null,snapshot);
   },{scope,snapshot});
   assert.equal(start.status,'committed');
   await context.route('**/offline-probe',route=>route.abort('internetdisconnected'));
   assert.equal(await left.evaluate(()=>fetch('/offline-probe').then(()=>false,()=>true)),true);
   const reloaded=await left.evaluate(async scope=>{
    const draft=await window.recovery.readUnifiedEditorRecovery(scope);
    const photos=await Promise.all(draft.snapshot.pendingPhotos.map(async photo=>({
     name:photo.file.name,at:photo.at,id:photo.id,lastModified:photo.file.lastModified,bytes:[...new Uint8Array(await photo.file.arrayBuffer())],
    })));
    return {revision:draft.revision,document:draft.snapshot.document,photos};
   },scope);
   await context.unroute('**/offline-probe');
   await left.reload();
   assert.equal((await read(right)).revision,start.revision);
   assert.equal((await read(left)).revision,start.revision);
   const bytesAfterReload=await left.evaluate(async scope=>{
    const row=await window.recovery.readUnifiedEditorRecovery(scope);
    return Promise.all(row.snapshot.pendingPhotos.map(async photo=>[...new Uint8Array(await photo.file.arrayBuffer())]));
   },scope);
   assert.deepEqual(bytesAfterReload,[[0,47,255],[111,222,10]]);
   assert.deepEqual(reloaded.document,snapshot.document);
   assert.deepEqual(reloaded.photos,[
    {name:'штатная.jpg',at:1,id:'one',lastModified:1700000000000,bytes:[0,47,255]},
    {name:'штатная.jpg',at:1,id:'two',lastModified:1700000000001,bytes:[111,222,10]},
   ]);
   for(const other of otherScopes) assert.equal((await read(right,other)).status,'missing');
   const unrelated=await commit(right,snapshot,null,otherScopes[0]);
   assert.equal(unrelated.status,'committed');
   console.log(name+': photos + ordered rich text + offline/read after reload + account/car/entry isolation PASS');

   const race=await Promise.all([commit(left,{...snapshot,title:'Левый'},start.revision),commit(right,{...snapshot,title:'Правый'},start.revision)]);
   assert.deepEqual(race.map(r=>r.status).sort(),['committed','conflict']);
   const latest=await read(left);
   const winning=race.find(r=>r.status==='committed');
   assert.equal(latest.revision,winning.revision);
   assert.ok(['Левый','Правый'].includes(latest.snapshot.title));
   assert.deepEqual(await clear(right,start.revision),{status:'conflict',revision:latest.revision});
   assert.deepEqual(await clear(right,latest.revision),{status:'cleared'});
   assert.equal((await read(left,otherScopes[0])).revision,unrelated.revision);
   const next=await commit(left,snapshot);
   assert.notEqual(next.revision,start.revision);
   assert.equal((await commit(right,snapshot,start.revision)).status,'conflict');
   console.log(name+': serializable cross-tab CAS, delayed clear and non-reused revisions PASS');

   const overFile=await left.evaluate(({scope,snapshot,revision})=>{
    const file=new File([new Uint8Array(10*1024*1024+1)],'large.jpg',{type:'image/jpeg'});
    return window.recovery.commitUnifiedEditorRecovery(scope,revision,{...snapshot,
     pendingPhotos:[{id:'large',name:file.name,size:file.size,at:0,file}]});
   },{scope,snapshot,revision:next.revision});
   assert.deepEqual(overFile,{status:'limit'});
   const oversized=structuredClone(snapshot);
   oversized.document.blocks=[{kind:'paragraph',text:'㐀'.repeat(220_000)}];
   assert.deepEqual(await commit(left,oversized,next.revision),{status:'limit'});
   assert.deepEqual(await commit(left,{...snapshot,document:{...snapshot.document,format:99}},next.revision),{status:'invalid'});
   assert.deepEqual(await commit(left,{...snapshot,pendingPhotos:[{id:'p',at:1,name:'private.webp',size:1},
    {id:'p',at:2,name:'same.webp',size:1}]},next.revision),{status:'invalid'});
   assert.equal((await read(left)).revision,next.revision);
   const storageErrors=await left.evaluate(async ({scope,snapshot})=>{
    const unavailable=await window.recovery.commitUnifiedEditorRecovery(scope,null,snapshot,{factory:null});
    const quota=await window.recovery.commitUnifiedEditorRecovery(scope,null,snapshot,{factory:{
     open(){throw new DOMException('Synthetic quota test','QuotaExceededError')},
    }});
    return [unavailable,quota];
   },{scope,snapshot});
   assert.deepEqual(storageErrors,[{status:'unavailable'},{status:'quota'}]);
   const quotaAtPut=await left.evaluate(async ({scope,snapshot,revision})=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=()=>{throw new DOMException('Synthetic disk cap','QuotaExceededError')};
    try{return await window.recovery.commitUnifiedEditorRecovery(scope,revision,{...snapshot,title:'Не записан'})}
    finally{IDBObjectStore.prototype.put=put}
   },{scope,snapshot,revision:next.revision});
   assert.deepEqual(quotaAtPut,{status:'quota'});
   assert.equal((await read(left)).snapshot.title,snapshot.title);
   assert.equal((await read(left)).revision,next.revision);
   console.log(name+': bounded payload, unsupported format, unavailable/quota outcomes; previous data intact PASS');

   const legacyScope={...scope,entryId:'legacy-entry'};
   const legacy=await left.evaluate(({legacyScope})=>{
    const prefix='usd-journal-draft-v1:alice:first-car:';
    const oldSnapshot={recoveryId:'old',requestKey:'old-key',savedAt:Date.now(),title:'Старый текст',
     blocks:[{kind:'paragraph',text:'Привет'},{kind:'image',assetId:'existing-photo',caption:'Гараж',alt:'Сабвуфер'}],
     article:{id:'legacy-entry',version:6},reselectPhotos:true,
     pendingPhotoGap:{at:1,names:['missing.jpg','missing.jpg'],sizes:[21,21]}};
    localStorage.setItem(prefix+'old',JSON.stringify(oldSnapshot));
    const future=JSON.stringify({...oldSnapshot,recoveryId:'future',blocks:[{kind:'future-format'}]});
    localStorage.setItem(prefix+'future',future);
    const before=[localStorage.getItem(prefix+'old'),localStorage.getItem(prefix+'future')];
    const recover=window.recovery.readLegacyEditorRecovery(legacyScope);
    const after=[localStorage.getItem(prefix+'old'),localStorage.getItem(prefix+'future')];
    return {before,after,recover};
   },{legacyScope});
   assert.equal(legacy.recover.status,'found');
   assert.equal(legacy.recover.source,'device');
   assert.deepEqual(legacy.recover.snapshot.document,{format:2,blocks:[{kind:'paragraph',text:'Привет'},
    {kind:'image',assetId:'existing-photo',caption:'Гараж',alt:'Сабвуфер'}]});
   assert.equal(legacy.recover.snapshot.needsPhotoReselection,true);
   assert.deepEqual(legacy.recover.snapshot.article,{id:'legacy-entry',version:6});
   assert.deepEqual(legacy.recover.snapshot.pendingPhotos.map(p=>[p.id,p.at,p.name,p.size,Boolean(p.file)]),[
    ['legacy-photo-0',1,'missing.jpg',21,false],['legacy-photo-1',1,'missing.jpg',21,false],
   ]);
   assert.deepEqual(legacy.before,legacy.after);
   const imported=await commit(left,legacy.recover.snapshot,null,legacyScope);
   assert.equal(imported.status,'committed');
   assert.equal((await commit(left,legacy.recover.snapshot,null,legacyScope)).status,'conflict');
   const legacyAfter=await left.evaluate(()=>['old','future'].map(k=>localStorage.getItem('usd-journal-draft-v1:alice:first-car:'+k)));
   assert.deepEqual(legacyAfter,legacy.before);
   console.log(name+': non-destructive v1 reads including future data and explicit v2 migration PASS');
  }finally{await browser.close()}
 }
}finally{await new Promise(r=>server.close(r))}
