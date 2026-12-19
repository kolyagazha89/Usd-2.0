import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const bundle=await build({entryPoints:[fileURLToPath(new URL('../src/garage-journal/unified-editor-recovery.ts',import.meta.url))],
 bundle:true,format:'esm',platform:'node',write:false});
const {adaptLegacyEditorRecovery,readUnifiedEditorRecovery,commitUnifiedEditorRecovery,clearUnifiedEditorRecovery}=
 await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const scope={accountId:'alice',carId:'car-1',entryId:'journal-1'};
const snapshot={requestKey:'draft-id',title:'Проект',article:{id:'journal-1',version:7},
 document:{format:2,blocks:[{kind:'paragraph',text:'Звук\nДополнительный абзац',runs:[{text:'Звук\n',italic:true},{text:'Дополнительный абзац'}]}]},
 pendingPhotos:[]};

test('legacy adaptation keeps safe text and image when the old pending metadata is malformed',()=>{
 const old={recoveryId:'left-tab',requestKey:'server-key',title:'Из старой вкладки',savedAt:1,reselectPhotos:true,
  article:{id:'journal-1',version:6},blocks:[
   {kind:'heading',text:'В автозвуке'},{kind:'link',href:'https://example.test/reader',text:'Проект'},
   {kind:'image',assetId:'original',alt:'Порт',caption:'Готовая установка'}],
  pendingPhotoGap:{at:-1,names:['missing.jpg'],sizes:[1024]}};
 const original=structuredClone(old);
 assert.deepEqual(adaptLegacyEditorRecovery(old),{requestKey:old.requestKey,title:old.title,
  article:old.article,needsPhotoReselection:true,pendingPhotos:[],document:{format:2,blocks:old.blocks}});
 assert.deepEqual(old,original);
});

test('legacy adapter never invents text for an unsupported schema or drops its original fields',()=>{
 const old={recoveryId:'left-tab',requestKey:'server-key',title:'Новая схема',savedAt:1,reselectPhotos:false,
  blocks:[{kind:'future-paragraph',text:'Оригинал'}]};
 const original=structuredClone(old);
 assert.equal(adaptLegacyEditorRecovery(old),null);
 assert.deepEqual(old,original);
});

test('inaccessible device storage is not reported as saved or as missing',async()=>{
 const options={factory:null};
 assert.deepEqual(await readUnifiedEditorRecovery(scope,options),{status:'unavailable'});
 assert.deepEqual(await commitUnifiedEditorRecovery(scope,null,snapshot,options),{status:'unavailable'});
 assert.deepEqual(await clearUnifiedEditorRecovery(scope,'abcdef'.repeat(5)+'12',options),{status:'unavailable'});
});

test('unexpected scope, malformed rich marks and overlong drafts fail before any storage access',async()=>{
 const unsaved={...snapshot,article:{id:'another-article',version:7}};
 assert.deepEqual(await commitUnifiedEditorRecovery(scope,null,unsaved,{factory:null}),{status:'invalid'});
 const nested={...snapshot,document:{format:2,blocks:[{kind:'list',items:['Один'],itemRuns:[[{
  text:'Другое',bold:true,
 }]]}]}};
 assert.deepEqual(await commitUnifiedEditorRecovery(scope,null,nested,{factory:null}),{status:'invalid'});
 const tooLong={...snapshot,document:{format:2,blocks:[{kind:'paragraph',text:'㐀'.repeat(220_000)}]}};
 assert.deepEqual(await commitUnifiedEditorRecovery(scope,null,tooLong,{factory:null}),{status:'limit'});
});
