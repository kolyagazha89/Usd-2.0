// The production React bundle with a local, in-memory API contract; no production requests or data.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,join,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
import {verifyJournalWriterPresentation} from './journal-writer-presentation-qa.mjs';

const browsers=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.DIST||'frontend/dist'),out=process.env.USD_WRITER_QA_OUTPUT;
const types={'.css':'text/css','.js':'text/javascript','.html':'text/html','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 try{
  const p=new URL(req.url,'http://localhost').pathname;
  const disk=resolve(dist,'.'+(extname(p)?p:'/index.html'));
  if(!disk.startsWith(dist+sep))return void res.writeHead(404).end();
  const content=await readFile(disk);
  res.writeHead(200,{'content-type':types[extname(disk)]??'application/octet-stream'}).end(content);
 }catch{if(!res.headersSent)res.writeHead(404);res.end()}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+server.address().port;
const write='/participant/journal/write?carId=test-car',list='/participant/car?carId=test-car&section=journal';
const fixtureStoryId='8e3ce83a-8a19-4a22-b24c-37b471bc95d0';
const api='/garage-journal/cars/test-car',day='2026-12-17T14:00:00.000Z';
const owner={id:'test-owner',email:'owner@example.invalid',role:'PARTICIPANT',participantId:'test-person'};
const vehicle={id:'test-car',brand:'Lada',model:'Kalina',isPublic:true,isActive:true,configurations:[]};
const png=await readFile(resolve('frontend/public/usd/usd-social-preview-v1.png'));
const storyText=[
 'Первые замеры после сборки не показали стабильного результата.',
 'Убрали лишний шум, проверили герметичность корпуса и повторили замер.',
 'В первую поездку проверили салон на паразитные призвуки.',
 'Заменили клемму питания, чтобы исключить падение напряжения.',
 'Перепроверили пиковую частоту на длинном сигнале.',
 'Отключили всё лишнее перед повторным замером.',
 'Положение микрофона оставили прежним.',
 'После замера сохранили настройки.',
];
const seeded={id:'second-page-story',status:'DRAFT',title:'Калина: как звучит новая система',body:'Первые замеры после сборки.',blocks:storyText.map(text=>({kind:'paragraph',text})),
 version:7,reviewReason:null,publishedAt:null,updatedAt:day};
const pause=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done)))));
const isWriter=page=>page.locator('.journal-writer .garage-editor');
function contextConfig(width){
 return {viewport:{width,height:width>768?900:844},isMobile:width<=430,hasTouch:width<=430,serviceWorkers:'block',reducedMotion:'reduce'};
}
async function createFixture(browser,width){
 const context=await browser.newContext(contextConfig(width));
 let entries=new Map([[seeded.id,structuredClone(seeded)]]),mode='owner',active=true,uploadFails=0,failUploadNumber=0,listFails=0,lookupCode=200,uploadTarget='',mineCode=200,scheduledMine=null,scheduledWrite=null,writeCode=200;
 const calls={mine:0,detail:0,uploads:0,uploadedAssets:[],writes:[],other:[]};
 const photoUploadGates=new Map();
 await context.addInitScript(()=>localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2'));
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url()),p=url.pathname,m=request.method();
  if(url.origin===origin)return ['GET','HEAD'].includes(m)?route.continue():route.abort();
  if(!isCandidateApiRequest(url)){calls.other.push(url.origin);return route.abort()}
  if(m==='OPTIONS')return route.fulfill({status:204});
  const json=(value,status=200)=>route.fulfill({status,json:value});
  if(p==='/auth/refresh')return mode==='guest'?json({message:'Нет сессии'},401):json({user:owner,accessToken:'test-only'});
  if(p==='/auth/me')return json(owner);
  if(p==='/participants/me/cars')return json([vehicle]);
  if(p==='/site-settings/public')return json({settings:{features:{communityFollows:active},branding:{},homepage:{blocks:[]},legal:{}}});
  if(p.startsWith('/media/private-file/SITE_ASSET/garage-journal-'))return route.fulfill({contentType:'image/png',body:png});
  if(p==='/media/prepare'&&m==='POST'){uploadTarget=request.postDataJSON().targetId;return json({uploadToken:'fixture-upload'})}
  if(p==='/media/upload'&&m==='PUT'){
   const number=++calls.uploads,targetId=uploadTarget,gate=photoUploadGates.get(number);
   if(gate){gate.markArrived();await gate.waitForRelease}
   if(uploadFails||number===failUploadNumber){if(uploadFails)uploadFails--;return json({message:'Загрузка прервалась'},503)}
   calls.uploadedAssets.push(targetId);
   return json({success:true,targetId});
  }
  if(p===api+'/mine'&&m==='GET'){
   calls.mine++;
   if(scheduledMine){const wait=scheduledMine;scheduledMine=null;await wait}
   if(mineCode!==200)return json({message:'Права изменились'},mineCode);
   if(listFails){listFails--;return json({message:'Нет связи'},503)}
   if(!active)return json({enabled:false,items:[],hasMore:false});
   const page=url.searchParams.get('page');
   return json({enabled:true,canSubmit:true,canPrepareDraft:true,canPublishPhotos:true,hasMore:page==='0',items:page==='1'?[entries.get(seeded.id)]:[...entries.values()].filter(e=>e.id!==seeded.id)});
  }
  if(p.startsWith(api+'/mine/')&&m==='GET'){
   calls.detail++;
   const e=entries.get(p.split('/').at(-1));
   if(lookupCode!==200||!e)return json({message:'Запись недоступна'},lookupCode===200?404:lookupCode);
   return json(e);
  }
  if((p===api+'/entries'&&m==='POST'||p.startsWith(api+'/entries/')&&m==='PATCH')&&writeCode!==200){
   calls.writes.push(['refused',request.postDataJSON()]);return json({message:'Сеанс закончился'},writeCode);
  }
  if(p===api+'/entries'&&m==='POST'){
   const o=request.postDataJSON(),e={...o,id:fixtureStoryId,status:'DRAFT',version:1,reviewReason:null,publishedAt:null,updatedAt:day,blocks:[]};
   calls.writes.push(['create',o]);
   entries.set(e.id,e);return json(e,201)
  }
  if(p.startsWith(api+'/entries/')&&m==='PATCH'){
   const id=p.split('/').at(-1),o=request.postDataJSON(),e=entries.get(id);
   calls.writes.push([o.action,o]);
   if(scheduledWrite){const wait=scheduledWrite;scheduledWrite=null;await wait}
   if(!e||e.version!==o.version)return json({message:'Статья изменилась на сервере'},409);
   if(o.action==='EDIT'){e.title=o.title;e.blocks=o.blocks;}
   if(o.action==='PUBLISH'){e.status='PUBLISHED';e.publishedAt=day;}
   if(o.action==='WITHDRAW'){e.status='DRAFT';e.publishedAt=null;}
   e.version++;return json(e);
  }
  if(p.startsWith(api+'/public/')){
   const e=entries.get(p.split('/').at(-1));
   return e?.status==='PUBLISHED'?json({enabled:true,items:[{id:e.id,title:e.title,body:e.body,blocks:e.blocks,publishedAt:e.publishedAt}],hasMore:false}):
    json({message:'Статья недоступна'},404);
  }
  if(p==='/cars/test-car')return json({...vehicle,participant:{id:'test-person',name:'Тестовый участник'}});
  if(m==='GET')return json([]);
  return route.abort();
 });
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(8000);page.setDefaultNavigationTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
 return {context,page,calls,errors,entries,setMode:s=>mode=s,setActive:v=>active=v,failUpload:()=>uploadFails++,failUploadAt:n=>failUploadNumber=n,failList:()=>listFails++,lookup:v=>lookupCode=v,
  mineStatus:v=>mineCode=v,writeStatus:v=>writeCode=v,holdMine:()=>{let release;scheduledMine=new Promise(ok=>release=ok);return release},
  holdWrite:()=>{let release;scheduledWrite=new Promise(ok=>release=ok);return release},
  holdPhotoUpload:number=>{
   let markArrived,release;
   const began=new Promise(resolve=>{markArrived=resolve}),waitForRelease=new Promise(resolve=>{release=resolve});
   photoUploadGates.set(number,{markArrived,waitForRelease});
   return {release,arrived:async()=>{
    let timer;
    try{await Promise.race([began,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Photo PUT '+number+' did not start')),8000)})])}
    finally{clearTimeout(timer)}
   }};
  }};

}
async function restorePhotoGap(browser,engine,collision=false){
 const {context,page,calls,entries,errors,failUploadAt}=await createFixture(browser,375);
 // WebKit's intercepted binary PUT does not expose postDataBuffer. Observe the actual
 // outgoing File size on the page, without transforming the request or weakening order checks.
 await context.addInitScript(()=>{
  window.__journalTestUploadSizes=[];
  const fetch=window.fetch;
  window.fetch=function(input,init){
   if(init?.method==='PUT'&&init?.body instanceof Blob&&String(input).endsWith('/media/upload'))window.__journalTestUploadSizes.push(init.body.size);
   return fetch.call(this,input,init);
  };
 });
 try{
  await page.goto(origin+write);
  await page.getByLabel('Заголовок статьи').fill('Сборка по шагам');
  const lead=page.getByLabel('Абзац 1',{exact:true});
  await lead.fill('Начало.Финал.');
  await lead.evaluate(el=>{el.focus();el.setSelectionRange(7,7)});
  const files=['before','middle','last'].map(name=>({name:name+'.png',mimeType:'image/png',buffer:png}));
  if(collision){files[1].name=files[2].name='image.png'}
  else{files[2].name=files[1].name;files[2].buffer=Buffer.concat([files[2].buffer,Buffer.from([1])])}
  failUploadAt(2);
  await page.getByLabel('Добавить фото').setInputFiles(files);
  await page.getByRole('group',{name:'Незагруженное фото'}).waitFor();
  assert.equal(calls.uploads,2);await page.getByLabel('Подпись к фото').fill('Первый кадр');
  await page.reload();await page.getByRole('button',{name:'Восстановить черновик'}).click();
  const gap=page.getByRole('group',{name:'Незагруженное фото'});
  await gap.waitFor();assert.ok((await gap.textContent()).includes(files[1].name));
  assert.equal(await gap.evaluate(el=>el.nextElementSibling.querySelector('textarea').value),'Финал.');
  // The missing slot follows an author who inserts a new paragraph before it.
  await lead.focus();await lead.press('End');await lead.press('Enter');
  await page.getByLabel('Абзац 2',{exact:true}).fill('Перед фото дописал текст.');
  const picker=page.getByLabel('Выбрать файлы для восстановления');
  const chooser=page.waitForEvent('filechooser');await page.getByRole('button',{name:'Выбрать фото заново'}).click();
  await (await chooser).setFiles([files[0]]);
  await page.getByRole('alert').filter({hasText:'Этот файл не входит'}).waitFor();
  assert.equal(calls.uploads,2,'already uploaded photo is not uploaded again');
  await picker.setInputFiles([files[2],files[1]]);
  if(collision){
   await page.getByRole('alert').filter({hasText:'Выберите по одному'}).waitFor();
   assert.equal(calls.uploads,2,'ambiguous batch is never reordered or uploaded silently');
   await picker.setInputFiles(files[1]);
   await page.getByRole('group',{name:'Незагруженное фото'}).getByText(/Не загружено фото: 1/).waitFor();
   await picker.setInputFiles(files[2]);
  }
  await gap.waitFor({state:'detached'});
  await page.getByLabel('Подпись к фото').nth(2).waitFor();
  assert.equal(calls.uploads,4,'only unfinished files, once each');
  assert.deepEqual(await page.evaluate(()=>window.__journalTestUploadSizes),[files[1].buffer.length,files[2].buffer.length],'same-name photos keep source order regardless of file picker order');
  const cap=page.getByLabel('Подпись к фото');
  assert.equal(await cap.nth(0).inputValue(),'Первый кадр');
  await cap.nth(1).fill('Второй кадр');await cap.nth(2).fill('Третий кадр');
  await page.getByRole('button',{name:'Опубликовать',exact:true}).click();
  await page.getByText('Статья опубликована.',{exact:true}).waitFor();
  assert.deepEqual(entries.get(fixtureStoryId).blocks.map(b=>b.kind==='image'?b.caption:b.text),['Начало.','Перед фото дописал текст.','Первый кадр','Второй кадр','Третий кадр','Финал.']);
  assert.deepEqual(errors,[]);console.log(engine,375,collision?'same name+size':'same names, different sizes','PASS F5, exact failed photo slot, existing photo caption, intervening edits and selective retry through publication');
 }finally{await context.close()}
}
async function writeDuringPhotoUpload(browser,engine,width){
 const {context,page,calls,entries,errors,failUploadAt,holdPhotoUpload}=await createFixture(browser,width);
 const first=holdPhotoUpload(1),failed=holdPhotoUpload(2),retry=holdPhotoUpload(3),last=holdPhotoUpload(4);
 const gates=[first,failed,retry,last];
 await context.addInitScript(()=>{
  window.__journalBackgroundFiles=[];
  const fetch=window.fetch;
  window.fetch=function(input,init){
   if(init?.method==='PUT'&&init?.body instanceof File&&String(input).endsWith('/media/upload'))window.__journalBackgroundFiles.push(init.body.name);
   return fetch.call(this,input,init);
  };
 });
 const para=n=>page.getByRole('textbox',{name:'Абзац '+n,exact:true});
 const caps=page.getByLabel('Подпись к фото');
 const save=page.getByRole('button',{name:'Сохранить черновик',exact:true});
 const publish=page.getByRole('button',{name:'Опубликовать',exact:true});
 const type=async text=>{await page.keyboard.insertText(text);await pause(page)};
 const selection=()=>page.evaluate(()=>{
  const input=document.activeElement;
  return {text:input?.value,start:input?.selectionStart,end:input?.selectionEnd,direction:input?.selectionDirection};
 });
 const setSelection=(field,start,end)=>field.evaluate((el,[from,to])=>el.setSelectionRange(from,to,'backward'),[start,end]);
 const assertSaveGuard=async()=>{
  assert.equal(await save.isDisabled(),true,'no server save while a photo is outstanding');
  assert.equal(await publish.isDisabled(),true,'no publication while a photo is outstanding');
  assert.deepEqual(calls.writes.map(([action])=>action),['create'],'only the empty server draft used for uploads exists');
 };
 try{
  await page.goto(origin+write);
  await page.getByLabel('Заголовок статьи').fill('Работаю, пока грузятся фото');
  await para(1).fill('Начало.Финал.');
  await para(1).evaluate(el=>{el.focus();el.setSelectionRange(7,7)});
  failUploadAt(2);
  const files=['before','middle','last'].map(name=>({name:name+'.png',mimeType:'image/png',buffer:png}));
  await page.getByLabel('Добавить фото').setInputFiles(files);
  await first.arrived();
  await assertSaveGuard();
  assert.equal(await para(2).isEditable(),true,'the manuscript is editable while the PUT is in flight');
  await para(2).focus();await page.keyboard.press('End');
  await type(' Проверили.');
  await page.keyboard.press('Enter');
  await type('Замер на месте.');
  assert.equal(await para(3).inputValue(),'Замер на месте.');
  await setSelection(para(3),0,5);
  const beforeFirst=await selection();
  assert.equal(beforeFirst.text,'Замер на месте.');
  first.release();
  await failed.arrived();
  await caps.nth(0).waitFor();
  await pause(page);
  assert.deepEqual(await selection(),beforeFirst,'inserting a photo before the live paragraph preserves focus and selected text');
  await type('Результат');
  assert.equal(await para(4).inputValue(),'Результат на месте.','the next keystroke replaces only the intended selection');
  await assertSaveGuard();
  failed.release();
  const gap=page.getByRole('group',{name:'Незагруженное фото'});
  await gap.waitFor();
  await assertSaveGuard();
  assert.equal(await para(4).inputValue(),'Результат на месте.');
  await caps.nth(0).fill('Первый кадр');
  await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
  await retry.arrived();
  await assertSaveGuard();
  await para(4).focus();await page.keyboard.press('End');
  await page.keyboard.press('Enter');await type('Итог оставили.');
  retry.release();
  await last.arrived();
  await caps.nth(1).waitFor();
  await pause(page);
  assert.equal((await selection()).text,'Итог оставили.','resuming a failed photo cannot send focus back to its slot');
  assert.equal(await para(6).inputValue(),'Итог оставили.');
  await setSelection(para(6),5,13);
  const beforeLast=await selection();
  last.release();
  await gap.waitFor({state:'detached'});
  await caps.nth(2).waitFor();
  await pause(page);
  assert.deepEqual(await selection(),beforeLast,'last photo completion does not steal focus or selection');
  await type('сохранили');
  assert.equal(await para(7).inputValue(),'Итог сохранили.');
  assert.equal(await caps.nth(0).inputValue(),'Первый кадр','retry preserves edits to already uploaded photos');
  assert.equal(calls.uploads,4);
  assert.deepEqual(await page.evaluate(()=>window.__journalBackgroundFiles),['before.png','middle.png','middle.png','last.png']);
  assert.equal(await save.isEnabled(),true);
  await save.click();
  await page.getByText('Черновик сохранён.',{exact:true}).waitFor();
  assert.deepEqual(calls.writes.map(([action])=>action),['create','EDIT']);
  const blocks=entries.get(fixtureStoryId).blocks;
  assert.deepEqual(blocks.map(b=>b.kind==='image'?b.caption:b.text),['Начало.','Первый кадр','','','Финал. Проверили.','Результат на месте.','Итог сохранили.']);
  assert.deepEqual(blocks.filter(b=>b.kind==='image').map(b=>b.assetId),calls.uploadedAssets,'final save has each successful image once in selection order');
  assert.deepEqual(errors,[]);
  console.log(engine,width,'PASS writing and selection during delayed uploads, failed-photo retry, exact final save');
 }finally{
  for(const gate of gates)gate.release();
  await context.close();
 }
}

async function photoWhileKeyboardVisible(browser,engine,manualScroll=false){
 const {context,page,entries,errors,holdPhotoUpload}=await createFixture(browser,375);
 const held=holdPhotoUpload(1);
 let releasePreview;
 const previewGate=new Promise(ok=>releasePreview=ok);
 await context.route('**/media/private-file/SITE_ASSET/garage-journal-*',async route=>{if(route.request().method()==='GET')await previewGate;return route.fallback()});
 const where=()=>page.evaluate(()=>{
  const field=document.activeElement,box=field.getBoundingClientRect(),css=getComputedStyle(field);
  return {text:field.value,y:box.top+field.clientTop+parseFloat(css.paddingTop)+parseFloat(css.lineHeight),scroll:scrollY};
 });
 try{
  entries.set(fixtureStoryId,{...structuredClone(seeded),id:fixtureStoryId});
  await page.goto(origin+write+'&entryId='+fixtureStoryId);
  await page.getByLabel('Заголовок статьи').fill('Фото и клавиатура');
  const lead=page.getByRole('textbox',{name:'Абзац 1',exact:true});
  await lead.fill('Начало.Финал.');
  await lead.evaluate(el=>{el.focus();el.setSelectionRange(7,7)});
  await page.getByLabel('Добавить фото').setInputFiles({name:'ahead.png',mimeType:'image/png',buffer:png});
  await held.arrived();
  await page.evaluate(()=>{
   Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>410});
   visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.getByRole('textbox',{name:'Абзац 2',exact:true}).focus();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' Собрали.');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Замер.');
  await pause(page);
  // A slow response lands AFTER the normal post-keystroke follow window.
  await page.waitForTimeout(510);
  await page.evaluate(()=>window.scrollBy(0,42));
  if(manualScroll)await page.evaluate(()=>{
   window.dispatchEvent(new WheelEvent('wheel',{deltaY:-12}));window.scrollBy(0,-12);
  });
  const before=await where();
  assert.ok(before.y>108&&before.y<=263,JSON.stringify(before));
  assert.equal(before.text,'Замер.');
  held.release();
  await page.locator('.garage-editor-row--image').waitFor();
  await pause(page);
  const inserted=await where();
  if(!manualScroll)assert.ok(inserted.y>108&&inserted.y<=263,'the pending image frame must not cover the caret: '+JSON.stringify({before,inserted}));
  await page.waitForTimeout(500); // Decode/fallback is a second, independent layout change.
  releasePreview();
  await page.locator('.garage-editor-row--image img').waitFor();
  await page.waitForFunction(()=>document.querySelector('.garage-editor-row--image img')?.complete);
  await pause(page);
  const after=await where();
  assert.equal(after.text,before.text,'the active field survives the async photo');
  if(manualScroll)assert.ok(Math.abs(after.scroll-before.scroll)<=2,'do not snap to caret after a user scroll: '+JSON.stringify({before,after}));
  else assert.ok(after.y>108&&after.y<=263,'the async photo may not push the active row under the keyboard: '+JSON.stringify({before,after}));
  assert.deepEqual(errors,[]);
  console.log(engine,375,manualScroll?'PASS user scroll is not overridden by an async photo':'PASS caret stays above the keyboard after a slow photo');
 }finally{held.release();releasePreview();await context.close()}
}

async function distinguishAdjacentHeadings(browser,engine){
 const {context,page,errors,calls}=await createFixture(browser,375);
 try{
  await page.goto(origin+write);
  await page.getByLabel('Заголовок статьи').fill('Два соседних заголовка');
  const lead=page.getByRole('textbox',{name:'Абзац 1',exact:true});
  await lead.fill('Начало.');
  await lead.press('End');
  const insert=page.getByRole('button',{name:'Добавить подзаголовок',exact:true});
  const heading=n=>page.getByRole('textbox',{name:'Подзаголовок '+n,exact:true});
  await insert.click();await heading(2).fill('Исходный раздел');
  // Insert another heading ahead of a live heading (not a replacement).
  await lead.focus();await lead.press('End');await insert.click();
  await heading(2).fill('Вставленный раздел');
  assert.equal(await heading(3).inputValue(),'Исходный раздел');
  await heading(3).focus();
  await page.getByRole('button',{name:'Действия с фрагментом',exact:true}).click();
  assert.equal(await page.getByRole('group',{name:'Действия с фрагментом 3',exact:true}).count(),1,
   'adjacent same-kind blocks must have separate active identities');
  await page.getByRole('button',{name:'Удалить блок 3',exact:true}).click();
  assert.match(await page.locator('.journal-fragment-sheet small').textContent(),/Исходный раздел/);
  assert.deepEqual(errors,[]);assert.deepEqual(calls.writes,[]);
  console.log(engine,375,'PASS adjacent headings retain distinct identities and correct toolbar targets');
 }finally{await context.close()}
}

async function shell(browser,engine,width){
 const fx=await createFixture(browser,width),{page,calls,context,errors}=fx;
 try{
  await page.goto(origin+list);const next=page.getByRole('button',{name:'Дальше',exact:true});
  await next.waitFor();await next.click();
  await page.getByRole('button',{name:'Редактировать',exact:true}).click();
  await isWriter(page).waitFor();assert.equal(new URL(page.url()).pathname,'/participant/journal/write');
  assert.equal(new URL(page.url()).searchParams.get('entryId'),seeded.id);
  assert.equal(calls.detail,1,'edit older than the default page by ID');
  assert.equal(calls.mine,3,'a non-blocking permission check follows the two Garage reads');
  assert.equal(await page.locator('[data-usd-island], .participant-portal-header, .member-vehicle-workspace').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  const actions=await page.locator('.journal-writer-header button').evaluateAll(buttons=>buttons.map(b=>{
   const {left,right,width,height}=b.getBoundingClientRect();return {name:b.getAttribute('aria-label')||b.textContent,left,right,width,height,innerWidth,style:getComputedStyle(b).padding};
  }));
  if(out&&[390,1440].includes(width))await page.screenshot({path:join(out,`${engine}-${width}-writer.png`)});
  assert.ok(actions.every(b=>b.left>=0&&b.right<=b.innerWidth+1&&b.width>=44&&b.height>=44),'writer chrome geometry: '+JSON.stringify(actions));
  assert.equal(await page.getByLabel('Заголовок статьи').inputValue(),seeded.title);
  const row=page.getByLabel('Абзац 8',{exact:true});
  await row.focus();await page.evaluate(()=>document.activeElement.setSelectionRange(5,9));
  const before=await page.evaluate(()=>({y:scrollY,start:document.activeElement.selectionStart,end:document.activeElement.selectionEnd}));
  await page.getByRole('button',{name:'Предпросмотр',exact:true}).click();
  await page.locator('.garage-editor-preview').waitFor();
  await page.getByRole('button',{name:'К редактированию',exact:true}).click();await pause(page);
  assert.deepEqual(await page.evaluate(()=>({y:scrollY,start:document.activeElement.selectionStart,end:document.activeElement.selectionEnd})),before,'preview must preserve the selection and scroll position');
  if(out&&[390,1440].includes(width))await page.screenshot({path:join(out,`${engine}-${width}-writer.png`)});
  await page.getByRole('button',{name:'К списку статей',exact:true}).evaluate(button=>{button.click();button.click()});
  await page.getByRole('heading',{name:seeded.title,exact:true}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('journalPage'),'1');
  // Direct URL after entering from an unrelated page always goes to this car's journal.
  await page.goto(origin+'/404.html');await page.goto(origin+write+'&entryId='+seeded.id);
  await isWriter(page).waitFor();await page.getByRole('button',{name:'К списку статей',exact:true}).click();
  await page.getByRole('button',{name:'Новая статья',exact:true}).waitFor();
  assert.equal(page.url(),origin+list);
  assert.deepEqual(calls.writes,[]);
  assert.deepEqual(errors,[]);
  console.log(engine,width,'PASS route, exact car and entry, safe Back, no Garage docks, preview selection');
 }finally{await context.close()}
}
async function gatesAndSaving(browser,engine){
 const guest=await createFixture(browser,390);
 try{
  guest.setMode('guest');
  await guest.page.goto(origin+write,{waitUntil:'commit'}).catch(error=>{
   if(new URL(guest.page.url()).pathname!=='/login')throw error;
  });
  await guest.page.waitForURL('**/login?next=*',{waitUntil:'commit'});
  assert.equal(new URL(guest.page.url()).searchParams.get('next'),write);
  assert.equal(guest.calls.mine,0);
 }finally{await guest.context.close()}
 const {page,calls,errors,context,...fx}=await createFixture(browser,390);
 try{
  fx.setActive(false);
  await page.goto(origin+write);
  await page.getByRole('heading',{name:'Статья недоступна',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Заголовок статьи').count(),0);
  fx.setActive(true);fx.lookup(404);
  await page.goto(origin+write+'&entryId=unowned-story');
  await page.getByRole('heading',{name:'Статья недоступна',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Заголовок статьи').count(),0);
  const before=calls.mine;await page.goto(origin+'/participant/journal/write?carId=car%2Fid');
  await page.getByRole('heading',{name:'Редактор недоступен',exact:true}).waitFor();assert.equal(calls.mine,before);
  fx.lookup(200);fx.failList();await page.goto(origin+write);
  await page.getByRole('heading',{name:'Не удалось открыть редактор',exact:true}).waitFor();
  await page.getByRole('button',{name:'Повторить',exact:true}).click();
  await isWriter(page).waitFor();
  await page.getByLabel('Заголовок статьи').fill('Новый сабвуфер');
  await page.getByLabel('Абзац 1',{exact:true}).fill('Сравнили первый и повторный замеры.');
  await page.reload();await page.getByRole('button',{name:'Восстановить черновик',exact:true}).click();
  assert.equal(await page.getByLabel('Абзац 1',{exact:true}).inputValue(),'Сравнили первый и повторный замеры.');
  fx.failUpload();const a=page.getByLabel('Абзац 1',{exact:true});await a.focus();await a.press('End');
  await page.getByLabel('Добавить фото').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});
  await page.getByRole('group',{name:'Незагруженное фото'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Опубликовать',exact:true}).isDisabled(),true);
  await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
  await page.getByLabel('Подпись к фото').fill('Новая система после сборки');
  // F5 on the original "new" URL still reattaches to the same uploaded draft.
  await page.reload();await page.getByRole('button',{name:'Восстановить черновик',exact:true}).click();
  assert.equal(await page.getByLabel('Подпись к фото').inputValue(),'Новая система после сборки');
  await page.getByRole('button',{name:'Сохранить черновик',exact:true}).click();
  await page.getByText('Черновик сохранён.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Редактировать',exact:true}).click();
  await page.getByRole('button',{name:'Опубликовать',exact:true}).click();
  await page.getByText('Статья опубликована.',{exact:true}).waitFor();
  const link=page.getByRole('link',{name:'Открыть статью',exact:true}),readPath=await link.getAttribute('href');
  assert.equal(readPath,'/cars/test-car?journal='+fixtureStoryId);
  const reader=await browser.newContext(contextConfig(390));
  try{
   // Clear session by using an independent page context; apply only the local
   // public fixture contract, not the author's authenticated upload route.
   await reader.route('**/*',async route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    if(url.origin===origin)return route.continue();
    if(!isCandidateApiRequest(url))return route.abort();
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204});
    if(path.includes('/discussion')||path.includes('/comments')||path.includes('/follow'))
     return route.fulfill({json:{enabled:false,items:[],likes:0}});
    if(path==='/auth/refresh')return route.fulfill({status:401,json:{message:'Нет сессии'}});
    if(path==='/cars/test-car')return route.fulfill({json:vehicle});
    if(path==='/site-settings/public')return route.fulfill({json:{settings:{features:{communityFollows:true},homepage:{blocks:[]},branding:{}}}});
    if(path===api+'/public/'+fixtureStoryId){
     const e=fx.entries.get(fixtureStoryId);
     return e?.status==='PUBLISHED'?route.fulfill({json:{enabled:true,items:[{id:e.id,title:e.title,body:e.body,blocks:e.blocks,publishedAt:e.publishedAt}],hasMore:false}}):
      route.fulfill({status:404,json:{message:'Статья недоступна'}});
    }
    return route.fulfill({json:[]});
   });
   const published=await reader.newPage();published.setDefaultTimeout(8000);
   published.on('pageerror',error=>console.error('Public reader script:',error.message));
   await published.goto(origin+readPath);
   try{await published.getByRole('heading',{name:'Новый сабвуфер',exact:true}).waitFor()}
   catch(error){console.error('Public reader:',published.url(),(await published.locator('body').innerText()).slice(-1000));throw error;}
   assert.match(await published.locator('.garage-story-reader').innerText(),/Сравнили первый и повторный замеры/);
   assert.equal(await published.getByLabel('Заголовок статьи').count(),0);
   await page.getByRole('button',{name:'Снять с публикации',exact:true}).click();
   await page.getByText('Статья скрыта.',{exact:true}).waitFor();
   await published.reload();
   await published.getByRole('heading',{name:'Статья недоступна',exact:true}).waitFor();
   assert.equal(await published.getByText('Сравнили первый и повторный замеры.',{exact:true}).count(),0);
  }finally{await reader.close()}
  assert.equal(calls.uploads,2);
  assert.deepEqual(calls.writes.map(row=>row[0]),['create','EDIT','EDIT','PUBLISH','WITHDRAW']);
  assert.equal(calls.writes[1][1].blocks.at(-1).caption,'Новая система после сборки');
  assert.deepEqual(errors,[]);
  console.log(engine,390,'PASS guest, disabled, invalid, ownership 404, 503 retry, F5 draft, photo retry, save, publish, withdraw, public reader before/after');
 }catch(error){console.error('Gate test state at failure:',page.url(),(await page.locator('body').innerText()).slice(0,600));throw error}
 finally{await context.close()}
}
async function keyboard(browser,engine,width,mode){
 const {page,context,errors}=await createFixture(browser,width);
 try{
  await page.goto(origin+write+'&entryId='+seeded.id);await isWriter(page).waitFor();
  await page.evaluate(()=>{
   window.qaKeyboardHeight=410;Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>window.qaKeyboardHeight});
   const glass=document.createElement('div');glass.id='qa-keyboard';
   Object.assign(glass.style,{position:'fixed',inset:'270px 0 0',zIndex:9999,background:'#d3d8de',color:'#343b45',pointerEvents:'none',font:'13px system-ui',textAlign:'center',paddingTop:'16px'});
   glass.textContent='Область клавиатуры · имитация';document.body.append(glass);
   const field=document.querySelector('.garage-editor-row[data-composer-row="7"] textarea');
   field.focus({preventScroll:true});field.setSelectionRange(field.value.length,field.value.length);
  });
  if(mode==='layout')await page.setViewportSize({width,height:410});
  await pause(page);
  const visible=async name=>{
   const p=await page.evaluate(()=>{const el=document.activeElement,cs=getComputedStyle(el),box=el.getBoundingClientRect(),footer=document.getElementById('qa-keyboard').getBoundingClientRect();return {line:box.top+el.clientTop+parseFloat(cs.paddingTop)+parseFloat(cs.lineHeight),box:box.top,keyboard:footer.top,
    top:document.querySelector('.garage-editor-writer-tools').getBoundingClientRect().bottom,y:scrollY,text:el.value}});
   assert.ok(p.line>p.top&&p.line<=p.keyboard+1,engine+' '+width+' '+mode+' '+name+' '+JSON.stringify(p));
   return p;
  };
  await page.evaluate(()=>{const el=document.activeElement;el.setRangeText(' 152.8',el.selectionStart,el.selectionEnd,'end');el.dispatchEvent(new InputEvent('input',{data:' 152.8',inputType:'insertCompositionText',isComposing:true,bubbles:true}));});
  await pause(page);await visible('IME');
  await page.keyboard.press('Enter');await pause(page);await visible('Enter');
  await page.keyboard.insertText('Записываю итог.');await pause(page);await visible('input');
  // The keyboard/accessory frame can finish moving after Safari has delivered input.
  await page.evaluate(()=>{
   window.qaKeyboardHeight=380;document.getElementById('qa-keyboard').style.top='242px';
   visualViewport.dispatchEvent(new Event('resize'));
  });
  await pause(page);const settled=await visible('keyboard resizes shortly after input');
  await page.evaluate(()=>{window.dispatchEvent(new Event('touchmove'));window.scrollBy(0,-120);visualViewport.dispatchEvent(new Event('resize'))});await pause(page);
  assert.ok(Math.abs(await page.evaluate(()=>scrollY)-Math.max(0,settled.y-120))<=2,'resize must not undo manual scroll');
  await page.keyboard.insertText(' Замер без перегруза.');await pause(page);await visible('typing resumes after drag');
  if(out&&width===390&&mode==='visual')await page.screenshot({path:join(out,`${engine}-390-keyboard.png`)});
  // A short mobile keyboard can otherwise clamp the scroll after the preview hides
  // the original textarea and its temporary scroll tail.
  await page.evaluate(()=>{
   window.qaKeyboardHeight=250;document.getElementById('qa-keyboard').style.top='160px';
   visualViewport.dispatchEvent(new Event('resize'));
  });
  if(mode==='layout')await page.setViewportSize({width,height:250});
  await page.keyboard.insertText(' 152,8');await pause(page);await visible('short preview baseline');
  const caret=await page.evaluate(()=>({label:document.activeElement.getAttribute('aria-label'),start:document.activeElement.selectionStart,end:document.activeElement.selectionEnd}));
  await page.getByRole('button',{name:'Предпросмотр',exact:true}).click();
  await page.getByRole('button',{name:'К редактированию',exact:true}).click();
  await pause(page);await visible('preview return under short keyboard');
  assert.deepEqual(await page.evaluate(()=>({label:document.activeElement.getAttribute('aria-label'),start:document.activeElement.selectionStart,end:document.activeElement.selectionEnd})),caret);
  assert.deepEqual(errors,[]);console.log(engine,width,mode,'PASS actual writer keyboard geometry, IME, Enter, manual scroll, preview restoration');
 }finally{await context.close()}
}
async function guardAndStalePermissions(browser,engine){
 // A storage denial may not erase text when Back is clicked or a popstate arrives.
 const denied=await createFixture(browser,390);
 try{
  const {page,context,calls}=denied;
  await context.addInitScript(()=>{
   const set=Storage.prototype.setItem;
   Storage.prototype.setItem=function(key,value){
    if(key.startsWith('usd-journal-draft-v1:'))throw new DOMException('Quota exceeded','QuotaExceededError');
    return set.call(this,key,value);
   };
  });
  await page.goto(origin+list);
  await page.getByRole('button',{name:'Новая статья',exact:true}).click();
  await page.getByLabel('Заголовок статьи').fill('Копия недоступна');
  const text=page.getByLabel('Абзац 1',{exact:true});await text.fill('Этот текст нельзя потерять.');
  await page.getByText('Браузер не разрешил восстановление.',{exact:false}).waitFor();
  assert.equal(await page.evaluate(()=>dispatchEvent(new Event('beforeunload',{cancelable:true}))),false);
  let prompts=0;
  const dismiss=async dialog=>{prompts++;assert.match(dialog.message(),/Выйти без сохранения/);await dialog.dismiss()};
  page.on('dialog',dismiss);
  await page.getByRole('button',{name:'К списку статей',exact:true}).click();
  assert.equal(await text.inputValue(),'Этот текст нельзя потерять.');
  await page.evaluate(()=>history.back());
  await page.waitForFunction(()=>location.pathname==='/participant/journal/write'&&document.querySelector('.journal-writing-surface'));
  assert.equal(await text.inputValue(),'Этот текст нельзя потерять.');
  assert.equal(prompts,2);
  assert.equal(calls.writes.length,0);
  page.removeListener('dialog',dismiss);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'К списку статей',exact:true}).click();
  await page.getByRole('button',{name:'Новая статья',exact:true}).waitFor();
 }finally{await denied.context.close()}

 // An older server response may not clear a newer local revision of the same article.
 const delayed=await createFixture(browser,390);
 let releaseWrite;
 try{
  const {page,calls,entries}=delayed;
  await page.goto(origin+list);await page.getByRole('button',{name:'Дальше',exact:true}).click();
  await page.getByRole('button',{name:'Редактировать',exact:true}).click();
  const text=page.getByLabel('Абзац 1',{exact:true});
  await text.fill('Первое сохранение задерживается.');
  releaseWrite=delayed.holdWrite();
  await page.getByRole('button',{name:'Сохранить черновик',exact:true}).click();
  for(let i=0;i<50&&!calls.writes.length;i++)await new Promise(ok=>setTimeout(ok,50));
  assert.equal(calls.writes.length,1);
  await page.evaluate(()=>history.back());
  await page.getByRole('button',{name:'Восстановить черновик',exact:true}).click();
  await text.fill('Свежий текст после возврата.');
  releaseWrite();releaseWrite=undefined;
  for(let i=0;i<50&&entries.get(seeded.id).version===7;i++)await new Promise(ok=>setTimeout(ok,50));
  assert.equal(entries.get(seeded.id).version,8);
  await page.reload();
  await page.getByRole('button',{name:'Посмотреть локальную копию',exact:true}).click();
  assert.equal(await page.getByText('Свежий текст после возврата.',{exact:true}).count(),1);
  assert.equal(calls.writes.length,1);
 }finally{releaseWrite?.();await delayed.context.close()}

 // Rechecking a once-open journal must not silently send data or interrupt writing.
 const stale=await createFixture(browser,390);
 let releaseMine;
 try{
  const {page,calls}=stale;
  await page.goto(origin+list);const create=page.getByRole('button',{name:'Новая статья',exact:true});await create.waitFor();
  releaseMine=stale.holdMine();
  await create.click();
  const text=page.getByLabel('Абзац 1',{exact:true});await text.fill('Текст остаётся в открытом окне.');
  await page.getByLabel('Заголовок статьи').fill('Проверка доступа');
  assert.equal(await page.getByRole('button',{name:'Опубликовать',exact:true}).isDisabled(),true,'server status still pending');
  stale.setActive(false);releaseMine();releaseMine=undefined;
  await page.getByText('Бортжурнал отключён. Текст остался в редакторе.',{exact:false}).waitFor();
  assert.equal(await text.inputValue(),'Текст остаётся в открытом окне.');
  assert.equal(await page.getByRole('button',{name:'Опубликовать',exact:true}).isDisabled(),true);
  stale.setActive(true);stale.mineStatus(401);await page.getByRole('button',{name:'Проверить ещё раз',exact:true}).click();
  await page.getByText('Сеанс закончился. Текст остался в редакторе.',{exact:false}).waitFor();
  assert.equal(await text.inputValue(),'Текст остаётся в открытом окне.');
  assert.equal(calls.writes.length,0);
 }finally{releaseMine?.();await stale.context.close()}
 const expired=await createFixture(browser,390);
 try{
  const {page,context,calls}=expired;
  await context.addInitScript(()=>{
   const set=Storage.prototype.setItem;
   Storage.prototype.setItem=function(key,value){
    if(key.startsWith('usd-journal-draft-v1:'))throw new DOMException('Quota exceeded','QuotaExceededError');
    return set.call(this,key,value);
   };
  });
  await page.goto(origin+write);
  await page.getByLabel('Заголовок статьи').fill('Сеанс закончился');
  const sentence='При истёкшей сессии этот текст остаётся на экране.';
  await page.getByLabel('Абзац 1',{exact:true}).fill(sentence);
  expired.setMode('guest');expired.writeStatus(401);
  await page.getByRole('button',{name:'Сохранить черновик',exact:true}).click();
  await page.getByRole('button',{name:'Показать текст для копирования',exact:true}).click();
  assert.match(await page.getByLabel('Текст для копирования').inputValue(),/При истёкшей сессии этот текст остаётся на экране/);
  assert.equal(page.url(),origin+write);
  assert.equal(await page.getByRole('button',{name:'Сохранить черновик',exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'Опубликовать',exact:true}).isDisabled(),true);
  assert.equal(await page.getByLabel('Добавить фото').isDisabled(),true);
  assert.equal(calls.mine,1);
  assert.deepEqual(calls.writes.map(item=>item[0]),['refused']);
 }finally{await expired.context.close()}
 console.log(engine,390,'PASS quota denial and Back, late PATCH, OFF/401 and expired auth with no copy all preserve author text');
}

async function writeList(browser,engine,width){
 const {context,page,calls,errors}=await createFixture(browser,width);
 try{
  await page.goto(origin+write);
  await isWriter(page).waitFor();
  await page.getByLabel('Заголовок статьи').fill('Сборка: порядок работ');
  await page.getByRole('button',{name:'Добавить список'}).click();
  const first=page.getByRole('textbox',{name:'Пункт 1 блока 1',exact:true});
  await first.press('Backspace');
  assert.equal(await page.getByRole('textbox',{name:'Абзац 1',exact:true}).evaluate(el=>el===document.activeElement),true);
  await page.getByRole('button',{name:'Добавить список'}).click();
  await first.fill('Проверить питание');
  await first.dispatchEvent('keydown',{key:'Enter',code:'Enter',isComposing:true});
  assert.equal(await page.getByRole('textbox',{name:'Пункт 2 блока 1',exact:true}).count(),0,'IME confirmation is not a new list line');
  await first.press('End');
  await first.press('Enter');
  const second=page.getByRole('textbox',{name:'Пункт 2 блока 1',exact:true});
  assert.equal(await second.evaluate(el=>el===document.activeElement),true);
  await second.fill('Подключить усилитель');
  await second.press('End');
  await second.press('Enter');
  const third=page.getByRole('textbox',{name:'Пункт 3 блока 1',exact:true});
  await third.press('Backspace');
  assert.equal(await second.evaluate(el=>el===document.activeElement&&el.selectionStart===el.value.length),true);
  await second.press('Enter');
  await third.press('Enter');
  const prose=page.getByRole('textbox',{name:'Абзац 2',exact:true});
  assert.equal(await prose.evaluate(el=>el===document.activeElement),true);
  await prose.fill('После сборки проверили результат.');
  await page.getByRole('button',{name:'Предпросмотр',exact:true}).click();
  const preview=page.locator('.garage-editor-preview');
  assert.deepEqual(await preview.locator('li').allTextContents(),['Проверить питание','Подключить усилитель']);
  assert.equal(await preview.getByText('После сборки проверили результат.',{exact:true}).count(),1);
  assert.deepEqual(errors,[]);
  assert.deepEqual(calls.writes,[]);
  console.log(engine,width,'PASS native list keyboard flow, exact caret and reader preview');
 }finally{await context.close()}
}

async function enforceLength(browser,engine){
 const {context,page,calls}=await createFixture(browser,375);
 try{
  await page.goto(origin+write);
  await page.getByLabel('Заголовок статьи').fill('Отчёт о сборке');
  for(let i=1;i<=6;i++){
   const line=page.getByRole('textbox',{name:'Абзац '+i,exact:true});
   await line.fill('Ж'.repeat(2100));
   if(i<6){await line.press('End');await line.press('Enter');}
  }
  await page.getByText('В статье может быть до 12 000 знаков.',{exact:false}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Опубликовать',exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'Сохранить черновик',exact:true}).isDisabled(),true);
  assert.deepEqual(calls.writes,[]);
  await page.reload();await page.getByRole('button',{name:'Восстановить черновик'}).click();
  const last=page.getByRole('textbox',{name:'Абзац 6',exact:true});
  assert.equal((await last.inputValue()).length,2100,'excess survives reload');
  await last.fill('Ж'.repeat(1500));
  assert.equal(await page.getByRole('button',{name:'Опубликовать',exact:true}).isEnabled(),true);
  console.log(engine,375,'PASS article length feedback; no write, no text loss, 12,000 signs accepted');
 }finally{await context.close()}
}

if(out)await mkdir(out,{recursive:true});
try{
 for(const engine of (process.env.USD_WRITER_BROWSERS||'chromium,webkit').split(',')){
  const browser=await browsers[engine].launch(engine==='webkit'?{headless:true,...(process.env.USD_WEBKIT_EXECUTABLE?{executablePath:process.env.USD_WEBKIT_EXECUTABLE}:{})}:getBrowserLaunchOptions());
  try{
   for(const width of (process.env.USD_WRITER_WIDTHS||'320,375,390,430,768,1024,1440,1920').split(',').map(Number))await shell(browser,engine,width);
   await gatesAndSaving(browser,engine);
   await restorePhotoGap(browser,engine);
   await restorePhotoGap(browser,engine,true);
   for(const width of [375,1440])await writeDuringPhotoUpload(browser,engine,width);
   await distinguishAdjacentHeadings(browser,engine);
   for(const manual of [false,true])await photoWhileKeyboardVisible(browser,engine,manual);
   await enforceLength(browser,engine);
   await guardAndStalePermissions(browser,engine);
   for(const width of [320,1440])await writeList(browser,engine,width);
   for(const width of [320,375,1440]){
    await verifyJournalWriterPresentation(createFixture,browser,width,origin,write);
    console.log(engine,width,'PASS stable writer, explicit fragment selection, keyboard and safe deletion');
   }
   for(const width of (process.env.USD_WRITER_KEYBOARD_WIDTHS||'320,375,390,430').split(',').map(Number))for(const mode of ['visual','layout'])await keyboard(browser,engine,width,mode);
  }finally{await browser.close()}
 }
}finally{await new Promise(ok=>server.close(ok))}
