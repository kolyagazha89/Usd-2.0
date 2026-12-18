import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('garage journal retries only unfinished photos and never publishes an incomplete selection',async t=>{
 const base=fileURLToPath(new URL('.',import.meta.url));
 const scratch=await mkdtemp(path.join(base,'.journal-recovery-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/participant/car?carId=car1'});
 dom.window.scrollTo=({top})=>Object.defineProperty(dom.window,'scrollY',{configurable:true,value:top});
 let reads=0,capabilityProbes=0,creates=0,entry=null,allowUpload=false,failSave=false,failRead=false;
 const uploads=[],actions=[];let heldUpload;
 const globals={window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true,
  __journalApi:{
   async readMountedJournalCapabilities(){capabilityProbes++;return {enabled:true,canSubmit:true,canPrepareDraft:true}},
   async apiGet(path){if(/^\/garage-journal\/cars\/[^/]+\/mine\/one$/.test(path))return entry;reads++;if(failRead)throw Object.assign(Error('Временно недоступно (503)'),{status:503});if(reads>1&&!actions.length)throw Error('offline');return {enabled:true,canSubmit:true,canPrepareDraft:true,items:entry?[entry]:[]}},
   async apiPost(url,value){creates++;entry={id:'one',status:'DRAFT',version:1,title:value.title,body:value.body};return entry},
   async apiPatch(url,value){if(failSave)throw Error('Временно недоступно (503)');actions.push(value.action);entry={...entry,...value,version:entry.version+1,status:value.action==='PUBLISH'?'PUBLISHED':'DRAFT'};return entry},
   async uploadGarageJournalPhoto(id,file){uploads.push(file.name);if(heldUpload)await heldUpload;if(file.name==='2.png'&&!allowUpload)throw Error('offline');return file.name},
  }};
 const previous=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 Object.assign(globalThis,globals);
 t.after(async()=>{
  dom.window.close();
  for(const [key,descriptor] of previous)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
  await rm(scratch,{recursive:true,force:true});
 });
 const outfile=path.join(scratch,'journal.mjs');
 await build({entryPoints:[path.join(base,'../src/garage-journal/MemberGarageJournal.tsx')],bundle:true,format:'esm',platform:'node',jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},
  plugins:[{name:'mock-journal',setup(b){
   b.onLoad({filter:/[\\/]api\.ts$/},()=>({loader:'ts',contents:`
    export const {apiGet,apiPost,apiPatch,readMountedJournalCapabilities,uploadGarageJournalPhoto}=globalThis.__journalApi;
    export const getPrivateMediaObjectUrl=async()=>'',releasePrivateMediaUrl=()=>{},getPublicGaragePhotoUrl=()=>'';
   `}));
  }}]});
 const {act,createElement,useState}=await import('react');
 const {createRoot}=await import('react-dom/client');
 const {default:Journal}=await import(pathToFileURL(outfile).href);
 function Garage({carId,accountId}){
  const [writer,setWriter]=useState(null),[notice,setNotice]=useState(undefined);
  return !writer?createElement(Journal,{carId,accountId,noticeFromWriter:notice,openEditor:(entryId,seed)=>setWriter({entryId,seed})}):
   createElement(Journal,{carId,accountId,writer:{...writer,close:(message)=>{setNotice(message);setWriter(null)}}});
 }
 const page=(carId,accountId)=>createElement(Garage,{carId,accountId,key:accountId+':'+carId});
 const root=createRoot(document.querySelector('#root'));
 const btn=pattern=>[...document.querySelectorAll('button')].find(el=>pattern.test(el.getAttribute('aria-label')||el.textContent));
 const click=async pattern=>{const el=btn(pattern);assert.ok(el,pattern.source);await act(async()=>el.click())};
 const fill=async(label,value)=>{
  const input=document.querySelector('[aria-label="'+label+'"]')??[...document.querySelectorAll('label')].find(el=>el.textContent.startsWith(label)).querySelector('input,textarea');
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value').set.call(input,value);
  await act(async()=>input.dispatchEvent(new window.Event('input',{bubbles:true})));
 };
 try{
  await act(async()=>root.render(page('car1','member-a')));
  await click(/Новая статья/);
  assert.equal(reads,1,'a verified Garage opens directly rather than refetching a complete list');
  assert.equal(capabilityProbes,1,'standalone writer rechecks feature and account access in the background');
  assert.equal(document.querySelector('.garage-journal-list'),null,'the writer must not mount the list');
  await fill('Заголовок статьи','Первый запуск');
  await fill('Абзац 1','Текст до загрузки');
  const input=document.querySelector('input[type=file]');
  Object.defineProperty(input,'files',{value:[1,2,3].map(n=>new window.File(['photo'],n+'.png',{type:'image/png'}))});
  await act(async()=>input.dispatchEvent(new window.Event('change',{bubbles:true})));
  assert.deepEqual(uploads,['1.png','2.png']);
  assert.ok(btn(/Опубликовать/).disabled);
  assert.ok(btn(/К списку статей/).disabled);
  assert.match(document.querySelector('[aria-label="Незагруженное фото"]').textContent,/2.png/);
  await fill('Подпись к фото','Первая подпись');
  await click(/Повторить загрузку/);
  assert.deepEqual(uploads,['1.png','2.png','2.png']);
  assert.deepEqual(actions,[]);
  failSave=true;
  await click(/Сохранить текст и загруженные фото/);
  assert.match(document.querySelector('[role=alert]').textContent,/503/);
  assert.equal(document.querySelector('[aria-label="Абзац 1"]').value,'Текст до загрузки');
  failSave=false;failRead=true;
  await click(/Сохранить текст и загруженные фото/);
  assert.equal(entry.status,'DRAFT');
  assert.equal(entry.blocks.at(-1).caption,'Первая подпись');
  assert.ok(btn(/Опубликовать/).disabled);
  assert.match(document.body.textContent,/Не загружено фото: 2/);
  assert.match(document.body.textContent,/Не удалось обновить список статей/);
  failRead=false;await click(/^Повторить$/);
  allowUpload=true;
  await click(/Повторить загрузку/);
  assert.deepEqual(uploads,['1.png','2.png','2.png','2.png','3.png']);
  assert.equal(creates,1);assert.equal(reads,3);
  await click(/Предпросмотр/);
  assert.equal(document.querySelector('figcaption').textContent,'Первая подпись');
  assert.match(document.body.textContent,/Текст до загрузки/);
  await click(/Сохранить черновик/);
  assert.equal(entry.status,'DRAFT');
  assert.deepEqual(entry.blocks.slice(1).map(block=>block.assetId),['1.png','2.png','3.png']);
  await click(/Редактировать/);await click(/Опубликовать/);
  assert.deepEqual(actions,['EDIT','EDIT','EDIT','PUBLISH']);
  assert.equal(entry.status,'PUBLISHED');
  await click(/Редактировать/);
  const second=document.querySelector('input[type=file]');
  allowUpload=false;
  Object.defineProperty(second,'files',{value:[2,4].map(n=>new window.File(['photo'],n+'.png',{type:'image/png'}))});
  await act(async()=>second.dispatchEvent(new window.Event('change',{bubbles:true})));
  await click(/Пропустить это фото/);
  assert.match(document.querySelector('[aria-label="Незагруженное фото"]').textContent,/4.png/);
  assert.ok(btn(/Сохранить изменения/).disabled);
  await click(/Повторить загрузку/);
  assert.equal(uploads.at(-1),'4.png');
  assert.equal(btn(/Сохранить изменения/).disabled,false);
  assert.deepEqual(actions,['EDIT','EDIT','EDIT','PUBLISH']);

  // Reload, another account/car, then an outdated local copy under the original account.
  await fill('Заголовок статьи','Черновик изменений');
  assert.equal(window.sessionStorage.length,1);
  assert.equal(window.localStorage.length,0);
  entry={...entry,version:entry.version+1,title:'Новая серверная версия'};
  await act(async()=>root.render(page('car1','member-b')));
  assert.equal(window.sessionStorage.length,1);
  assert.doesNotMatch(document.body.textContent,/Черновик изменений/);
  await act(async()=>root.render(page('car2','member-a')));
  assert.equal(window.sessionStorage.length,1);
  assert.doesNotMatch(document.body.textContent,/Черновик изменений/);
  await act(async()=>root.render(page('car1','member-a')));
  assert.match(document.body.textContent,/Новая серверная версия/);
  assert.equal(btn(/Восстановить черновик/),undefined);
  await click(/Посмотреть локальную копию/);
  assert.match(document.querySelector('.garage-editor-preview h3').textContent,/Черновик изменений/);
  assert.equal(document.querySelectorAll('figure').length,4);
  assert.equal(document.querySelector('figcaption').textContent,'Первая подпись');
  assert.equal(entry.title,'Новая серверная версия');
  await click(/Скрыть локальную копию/);
  assert.equal(window.sessionStorage.length,1);
  await click(/Удалить локальную копию/);
  assert.equal(window.sessionStorage.length,1);
  await click(/^Отмена$/);
  assert.equal(window.sessionStorage.length,1);
  await click(/Удалить локальную копию/);
  await click(/^Удалить копию$/);
  assert.equal(window.sessionStorage.length,0);

  // The initial upload needs an article id, not a publishable story.
  const remount=async()=>{await act(async()=>root.render(null));await act(async()=>root.render(page('car1','member-a')))};
  entry=null;
  await remount();
  await click(/Новая статья/);
  const journalTitle=document.querySelector('.garage-editor-title textarea');
  assert.ok(journalTitle,'long journal titles need room to wrap on mobile');
  await fill('Заголовок статьи','Короб\nдля Калины');
  assert.equal(journalTitle.value,'Короб для Калины','wrapping should not introduce newlines into saved titles');
  await act(async()=>journalTitle.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})));
  assert.equal(document.activeElement.getAttribute('aria-label'),'Абзац 1','Enter should move to the first paragraph');
  assert.ok(btn(/Опубликовать/).disabled);
  await fill('Абзац 1','\u200B  \u200D');
  assert.ok(btn(/Опубликовать/).disabled,'no invisible article');
  await fill('Абзац 1','Собрал новый корпус');
  const picker=document.querySelector('input[type=file]');
  Object.defineProperty(picker,'files',{value:[new window.File(['photo'],'one.png',{type:'image/png'})]});
  await act(async()=>picker.dispatchEvent(new window.Event('change',{bubbles:true})));
  await fill('Подпись к фото','После сборки');
  await fill('Описание фото для доступности','  ');
  assert.ok(btn(/Опубликовать/).disabled,'one good paragraph does not make an invalid photo publishable');
  await fill('Описание фото для доступности','Короб в багажнике');
  assert.equal(btn(/Опубликовать/).disabled,false);
  assert.equal(entry.body,'');
  await remount();
  assert.ok(btn(/Восстановить черновик/));
  assert.equal(btn(/Опубликовать/),undefined,'no publish shortcut if a local photo draft exists');
  assert.equal(document.querySelectorAll('.garage-journal-list li').length,0,'no duplicate server shell');
  await click(/Восстановить черновик/);
  assert.equal(document.querySelector('[aria-label="Абзац 1"]').value,'Собрал новый корпус');
  await click(/Предпросмотр/);
  assert.equal(document.querySelector('figcaption').textContent,'После сборки');
  await click(/Сохранить черновик/);
  assert.ok(btn(/Опубликовать/),'saved authored draft is ready');
  await click(/Редактировать/);
  await fill('Абзац 1','Дописал абзац');
  await remount();
  assert.equal(btn(/Опубликовать/),undefined,'a saved but outdated draft cannot be published over a recovered version');
  await click(/Восстановить черновик/);
  assert.equal(document.querySelector('[aria-label="Абзац 1"]').value,'Дописал абзац');
  await click(/Опубликовать/);
  assert.equal(entry.status,'PUBLISHED');
  assert.equal(entry.blocks[0].text,'Дописал абзац');
  assert.equal(entry.blocks[1].caption,'После сборки');

  entry={id:'one',title:'Старый черновик',status:'DRAFT',version:1,body:'Черновик статьи',blocks:null};
  await remount();
  assert.equal(btn(/Опубликовать/),undefined,'older API placeholder cannot be directly published');
  await click(/Редактировать/);
  assert.equal(document.querySelector('[aria-label="Абзац 1"]').value,'');
  assert.ok(btn(/Опубликовать/).disabled);
  await fill('Абзац 1','Черновик статьи');
  await click(/Сохранить черновик/);
  assert.ok(btn(/Опубликовать/),'authored paragraph is real content');
  entry={...entry,blocks:null,body:'Текст старой публикации',version:1};
  await remount();
  assert.ok(btn(/Опубликовать/),'legacy authored text still works');
  entry={...entry,blocks:[],body:''};
  await remount();
  assert.equal(btn(/Опубликовать/),undefined);
  await click(/Редактировать/);
  await fill('Абзац 1','Текст с прерванной загрузкой');
  allowUpload=false;
  const finalPicker=document.querySelector('input[type=file]');
  Object.defineProperty(finalPicker,'files',{value:[new window.File(['photo'],'2.png',{type:'image/png'})]});
  await act(async()=>finalPicker.dispatchEvent(new window.Event('change',{bubbles:true})));
  await remount();
  await click(/Восстановить черновик/);
  assert.ok(btn(/Опубликовать/).disabled,'reselect or explicitly skip incomplete photos after reload');
  const recovered=document.querySelector('[aria-label="Незагруженное фото"]');
  assert.ok(recovered,'reload restores the actual gap instead of appending the photo at the bottom');
  assert.match(recovered.textContent,/2.png/);
  const retryFile=document.querySelector('[aria-label="Выбрать файлы для восстановления"]');
  assert.ok(retryFile);
  await fill('Абзац 1','Текст после обновления во время восстановления');
  const choose=async(names)=>{
   Object.defineProperty(retryFile,'files',{configurable:true,value:names.map(n=>new window.File(['photo'],n,{type:'image/png'}))});
   await act(async()=>retryFile.dispatchEvent(new window.Event('change',{bubbles:true})));
  };
  const lastUpload=uploads.length;
  await choose(['other.png']);
  assert.match(document.body.textContent,/2.png/);
  assert.equal(uploads.length,lastUpload,'a different selection is not silently uploaded');
  allowUpload=true;
  await choose(['2.png']);
  assert.equal(uploads.length,lastUpload+1);
  assert.equal(document.querySelector('[aria-label="Незагруженное фото"]'),null);
  assert.equal(document.querySelector('[aria-label="Абзац 1"]').value,'Текст после обновления во время восстановления');
  assert.equal(btn(/Опубликовать/).disabled,false);
  // A slow upload must not lock typing or replace the latest local revision.
  {
   const writer={entryId:'',seed:{capabilities:{enabled:true,canSubmit:true,canPrepareDraft:true}},close:()=>{}};
   await act(async()=>root.render(createElement(Journal,{carId:'background',accountId:'member-a',writer})));
   await fill('Заголовок статьи','Кузов');
   await fill('Абзац 1','Текст до фото');
   let firstDone,secondDone;
   heldUpload=new Promise(resolve=>firstDone=resolve);
   const count=uploads.length;
   const picker=document.querySelector('[aria-label="Добавить фото"]');
   Object.defineProperty(picker,'files',{value:['first.png','second.png'].map(n=>new window.File(['photo'],n,{type:'image/png'}))});
   await act(async()=>picker.dispatchEvent(new window.Event('change',{bubbles:true})));
   assert.equal(uploads.length,count+1);
   const lead=document.querySelector('[aria-label="Абзац 1"]');
   assert.equal(lead.disabled,false,'typing stays available while the first upload awaits transfer');
   assert.ok(btn(/Сохранить черновик/).disabled,'no document mutation while media is pending');
   assert.ok(btn(/Опубликовать/).disabled);
   await fill('Заголовок статьи','Кузов и усилитель');
   await fill('Абзац 1','Новый текст до фото');
   await act(async()=>{heldUpload=new Promise(resolve=>secondDone=resolve);firstDone()});
   assert.equal(uploads.length,count+2);
   await fill('Абзац 1','Обновлённый текст после первого фото');
   await fill('Подпись к фото','Первая фотография');
   await act(async()=>{heldUpload=undefined;secondDone()});
   assert.equal(document.querySelector('[aria-label="Заголовок статьи"]').value,'Кузов и усилитель');
   assert.equal(document.querySelector('[aria-label="Абзац 1"]').value,'Обновлённый текст после первого фото');
   assert.equal([...document.querySelectorAll('figure')].length,2);
   const scopedSnapshot=()=>Array.from({length:window.sessionStorage.length},(_,idx)=>window.sessionStorage.key(idx))
    .filter(key=>key?.includes(':background:')).map(key=>JSON.parse(window.sessionStorage.getItem(key)))[0];
   assert.deepEqual(scopedSnapshot().article,{id:'one',version:1},'latest text and uploads retain the server draft reference');
   await act(async()=>root.render(null)); // Re-open this writer as after a fresh load.
   await act(async()=>root.render(createElement(Journal,{carId:'background',accountId:'member-a',writer})));
   await click(/Восстановить черновик/);
   assert.equal(document.querySelector('[aria-label="Абзац 1"]').value,'Обновлённый текст после первого фото');
   assert.equal([...document.querySelectorAll('figure')].length,2);
   const before=creates;
   await click(/Сохранить черновик/);
   assert.equal(creates,before,'recovery does not create another article');
   assert.deepEqual({id:entry.id,version:entry.version},{id:'one',version:2});
   assert.deepEqual(entry.blocks.map(block=>block.kind==='image'?block.caption:block.text),['Обновлённый текст после первого фото','Первая фотография','']);
  }
  // An old writer cannot start further file requests after a role/session change or Back.
  for(const scopeChange of ['unmount','expired']){
   const carId='guard-'+scopeChange;
   const writer={entryId:'',seed:{capabilities:{enabled:true,canSubmit:true,canPrepareDraft:true}},close:()=>{}};
   await act(async()=>root.render(createElement(Journal,{carId,accountId:'member-a',writer})));
   await fill('Заголовок статьи','Проверка очереди');
   await fill('Абзац 1','Текст');
   let release;
   heldUpload=new Promise(resolve=>release=resolve);
   const count=uploads.length;
   const picker=document.querySelector('[aria-label="Добавить фото"]');
   Object.defineProperty(picker,'files',{value:['first.png','must-not-start.png'].map(n=>new window.File(['photo'],n,{type:'image/png'}))});
   await act(async()=>picker.dispatchEvent(new window.Event('change',{bubbles:true})));
   assert.equal(uploads.length,count+1);
   await act(async()=>root.render(scopeChange==='expired'?createElement(Journal,{carId,accountId:'member-a',writer:{...writer,sessionExpired:true}}):null));
   await act(async()=>{heldUpload=undefined;release()});
   assert.deepEqual(uploads.slice(count),['first.png'],'no new file after '+scopeChange);
  }
 }finally{await act(async()=>root.unmount())}
});

test('pending photo boundary survives paragraph splits, inserted text and deletion without becoming a serialized block',async()=>{
 const {shiftPhotoGap}=await import('../src/garage-journal/journal-editing.ts');
 assert.equal(shiftPhotoGap(2,0,1,2),3);
 assert.equal(shiftPhotoGap(3,1,0,2),5);
 assert.equal(shiftPhotoGap(5,4,1,0),4);
 assert.equal(shiftPhotoGap(4,4,1,2),4);
});
