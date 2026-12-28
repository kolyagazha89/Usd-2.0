/** Synthetic accepted-owner journey through the real cabinet, document editor and public reader. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'esbuild';
const require=createRequire(resolve(process.env.USD_BROWSER_TOOLING??'node_modules','package.json'));
const {chromium,webkit}=require('playwright');
const id='studio-bca94023-dbe4-433f-82cb-40a02cb367a1',photo='fa999888-2222-4222-8222-000000000001';
const image=await readFile(new URL('../../scripts/qa-fixtures/garage-speaker.png',import.meta.url));
const cabinet='/usd-pro?view=studios&cabinet=1',stats=[];
let movementStarted,releaseMovement,movementFault,movementWrites,malformedRead,dropBeforeWrite,truncateFirstSave,failReadback,saved,archived,requests,profileWrites,description,services,revision,pack,css,fail,catalogEnabled,ownerHidden,ownerPublicProfile;
const card=()=>({id,ownerHidden,name:'Студия «Контур»',description,isPublished:true,isActive:true,tier:'STUDIO',ownerPublicProfile,canComposeStudioWork:ownerPublicProfile,archivedWorks:archived?[{id:archived.id,title:archived.title}]:[],
 revision:revision.toString().padStart(64,'0'),profile:{city:'Тюмень',verifiedOn:'2025-01-01',contactUrl:'https://example.test/contact',services,works:saved?[{description:'',...saved}]:[]}});
const end=(res,data,status=200)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/test.js')return res.writeHead(200,{'content-type':'text/javascript'}).end(pack);
 if(path==='/test.css')return res.writeHead(200,{'content-type':'text/css'}).end(css);
 if(!path.startsWith('/api/'))return res.writeHead(200,{'content-type':'text/html;charset=utf-8'}).end('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/test.css"><div id=root></div><script src="/test.js"></script>');
 if(path==='/api/auth/refresh')return end(res,{accessToken:'fixture-token',user:{id:'fixture',role:'PARTICIPANT'}});
 if(path==='/api/studio-applications/me')return end(res,{items:[],ownerPublicProfile});
 if(path==='/api/studio-applications/me/cabinet'){
  if(failReadback){failReadback=false;return end(res,{message:'Соединение прервалось'},503)}
  if(malformedRead){const damaged=malformedRead;malformedRead=null;return end(res,{items:[damaged]})}
  return end(res,{items:[card()],ownerPublicProfile});
 }
 if(path==='/api/studio-applications/me/cabinet/'+id&&req.method==='PATCH'){
  let data='';for await(const b of req)data+=b;
  const input=JSON.parse(data);profileWrites.push(input);
  if(input.revision!==card().revision)return end(res,{message:'Кабинет изменился.'},409);
  if(input.scope!=='profile'||'works' in input)return end(res,{message:'Профиль не может менять работы.'},400);
  description=input.description;services=input.services;revision++;return end(res,card());
 }
 if(path==='/api/site-settings/public')return end(res,{success:true,settings:{features:{usdPro:catalogEnabled}}});
 if(path==='/api/public-study-fixture'){const c=card();return end(res,ownerPublicProfile?[{...c,studioProfile:c.profile}]:[])}
 if(path.endsWith('/photos/'+photo))return res.writeHead(200,{'content-type':'image/png'}).end(image);
 if(path.endsWith('/photos')&&req.method==='POST'){
  for await(const b of req)void b;
  if(fail){fail=false;return end(res,{message:'Сбой загрузки.'},503)}
  return end(res,{id:photo});
 }
 if(path.endsWith('/visibility')&&req.method==='PATCH'){
  let data='';for await(const b of req)data+=b;
  const input=JSON.parse(data);
  if(input.revision!==card().revision)return end(res,{message:'Кабинет изменился.'},409);
  movementWrites.push(input.action);
  if(movementStarted){await new Promise(resolve=>{releaseMovement=resolve;movementStarted();movementStarted=undefined;});}
  if(movementFault==='empty-success'){movementFault='';return end(res,{success:true});}
  if(input.action==='withdraw'){archived=saved;saved=null}else{saved=archived;archived=null}
  revision++;
  if(movementFault==='lost'){movementFault='';failReadback=true;return end(res,{message:'Соединение прервалось'},503);}
  const {archivedWorks:privateIndex,...legacyResponse}=card();return end(res,legacyResponse);
 }
 if(path.endsWith('/document')&&req.method==='PATCH'){
  let data='';for await(const b of req)data+=b;
  const input=JSON.parse(data);requests.push(input);
  if(dropBeforeWrite){dropBeforeWrite=false;return end(res,{message:'Сохранение не дошло'},503)}
  if(input.revision!==card().revision)return end(res,{message:'Кабинет изменился.'},409);
  const workId=path.split('/').at(-2);
  saved={title:input.title,id:workId,articleFormat:2,articleBlocks:input.blocks,url:input.url,photos:input.blocks.filter(b=>b.kind==='image').map(b=>({id:b.assetId,caption:b.caption}))};
  revision++;
  if(truncateFirstSave){truncateFirstSave=false;failReadback=true;return res.writeHead(200,{'content-type':'application/json'}).end('{')}
  return end(res,card());
 }
 return end(res,{message:'Unknown test route '+path},404);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
try{
 const out=await build({stdin:{contents:`
 import React,{useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';
 import {PremiumNavigation} from './src/public/PremiumUI';
 import {StudioDirectory} from './src/studios/StudioDirectory';import StudioWriterRoute from './src/studios/StudioWriterRoute';
 import './src/styles.css';import './src/ui-consistency.css';import './src/premium-ui.css';import './src/public/premium-base.css';import './src/public/premium-public.css';import './src/approved-public-refresh.css';import './src/dark-velocity-sitewide.css';import './src/sitewide-finish.css';import './src/sitewide-premium-2026.css';import './src/studios/studios.css';
 function App(){const [rows,set]=useState([]);useEffect(()=>{fetch('/api/public-study-fixture').then(r=>r.json()).then(set)},[]);
 const [path,route]=useState(location.pathname+location.search);
 useEffect(()=>{const read=()=>route(location.pathname+location.search);addEventListener('popstate',read);return()=>removeEventListener('popstate',read)},[]);
 const go=p=>{if(location.pathname.startsWith('/participant/studio/')&&p.startsWith('/participant/studio/')){history.pushState({},'',p);route(p)}else location.assign(p)};
 if(['/participant/studio/write','/participant/studio/draft-preview'].includes(path.split('?')[0]))return <StudioWriterRoute account="fixture" path={path} go={go}/>;return <PremiumNavigation.Provider value={go}><div className="usd usd-live"><main className="u-container public-page p-inner-page public-page-community"><StudioDirectory rows={rows} path={location.pathname+location.search} go={go} accountId="fixture"/></main></div></PremiumNavigation.Provider>}
 createRoot(document.querySelector('#root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,external:['/usd/*'],loader:{'.woff2':'dataurl','.ttf':'dataurl','.svg':'dataurl'},jsx:'automatic',outfile:'studio-test.js',write:false,define:{'import.meta.env.VITE_API_URL':JSON.stringify(origin+'/api')}});
 pack=out.outputFiles.find(f=>f.path.endsWith('.js')).contents;css=out.outputFiles.find(f=>f.path.endsWith('.css')).contents;
 for(const [browserType,application] of [[chromium,process.env.USD_CHROMIUM_PATH],...(process.env.USD_WEBKIT_PATH?[[webkit,process.env.USD_WEBKIT_PATH]]:[])]){
 const browser=await browserType.launch({executablePath:application||undefined,...(browserType===chromium?{args:['--no-sandbox']}:{})});
 try{for(const width of (process.env.USD_TEST_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){
  movementFault="";movementWrites=[];malformedRead=null;dropBeforeWrite=false;truncateFirstSave=true;failReadback=false;saved=archived=null;revision=1;requests=[];profileWrites=[];description='';services=['Настройка DSP'];fail=true;catalogEnabled=true;ownerHidden=false;ownerPublicProfile=false;
  const page=await browser.newPage({viewport:{width,height:width<500?812:920}});page.setDefaultTimeout(7500);
  try{
   await page.goto(origin+cabinet);await page.getByRole('heading',{name:'Студия «Контур»',exact:true}).waitFor();
   await page.getByText('Нужен открытый профиль участника',{exact:true}).waitFor();
   assert.equal(await page.getByRole('link',{name:'Добавить работу',exact:true}).count(),0);
   assert.equal(await page.getByRole('link',{name:'Открыть публичную страницу'}).count(),0);
   assert.equal(await page.getByRole('link',{name:'Открыть согласия'}).getAttribute('href'),'/participant?tab=profile&section=consents');
   assert.equal(await page.getByRole('status').filter({hasText:'Нужен открытый профиль участника'}).getByRole('link').count(),1);
   assert.match(await page.getByRole('article',{name:'Студия «Контур»'}).textContent(),/Карточка скрыта из-за закрытого профиля/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
   if(process.env.USD_QA_SHOTS&&(width===390||width===1440)){await mkdir(process.env.USD_QA_SHOTS,{recursive:true});await page.screenshot({path:resolve(process.env.USD_QA_SHOTS,'studio-profile-closed-'+browserType.name()+'-'+width+'.png')})}
   await page.goto(origin+'/usd-pro?view=studios&apply=1');
   await page.getByText('Нужен открытый профиль участника',{exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Отправить заявку'}).count(),0);
   ownerPublicProfile=true;
   await page.goto(origin+cabinet);await page.getByRole('heading',{name:'Студия «Контур»',exact:true}).waitFor();
   const add=page.getByRole('link',{name:'Добавить работу',exact:true});
   const assertCabinetControls=async()=>{
    assert.equal(await add.count(),1,'one authoring CTA goes directly to the document');
    const settings=page.getByRole('region',{name:'Настройки студии',exact:true});
    assert.equal(await settings.count(),1,'settings remain accessible independently of the portfolio');
    assert.equal(await add.evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('.studio-cabinet-settings'))&Node.DOCUMENT_POSITION_FOLLOWING)),true,'primary authoring action precedes settings in reading and keyboard order');
    await page.getByRole('button',{name:'Настройки студии',exact:true}).click();
    assert.equal(await settings.evaluate(el=>document.activeElement===el),true,'settings shortcut focuses its section');

    assert.equal(await page.getByRole('button',{name:'Добавить работу',exact:true}).count(),0);
    assert.equal(await page.getByRole('link',{name:'Написать о работе',exact:true}).count(),0);
    assert.equal(await page.getByRole('textbox',{name:'Что сделали',exact:true}).count(),0);
    assert.equal(await page.locator('input[type=file]').count(),0);
   };
   const writerPath=work=>'/participant/studio/write?author='+id+'&work='+work;
   const editWork=name=>page.getByRole('link',{name:'Редактировать: '+name,exact:true});
   const openWork=async name=>{
    const edit=editWork(name);
    await edit.waitFor();assert.equal(await edit.count(),1);
    assert.equal(await edit.getAttribute('href'),writerPath(saved.id));
    await edit.click();await page.waitForURL(origin+writerPath(saved.id));
   };
   await assertCabinetControls();
   assert.equal(await add.getAttribute('href'),writerPath('new'));
   await add.click();await page.waitForURL(origin+writerPath('new'));
   await page.getByRole('textbox',{name:'Название работы'}).fill('Как мы настроили фронт');
   const editor=page.locator('.ProseMirror');await editor.click();await page.keyboard.insertText('Замерили салон до настройки.');await page.keyboard.press('Enter');
   await page.getByRole('button',{name:'Полужирный'}).click();await page.keyboard.insertText('После настройки сцена стала ровнее.');
   await page.reload();await page.getByText('Восстановлен черновик этой вкладки.').waitFor();
   assert.match(await editor.textContent(),/После настройки/);
   await editor.click();await page.keyboard.press('Control+End');
   const upload=()=>page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/photos'),{timeout:7500});
   const firstPhoto=await Promise.all([upload(),page.getByLabel('Выбрать фотографии',{exact:true}).setInputFiles({name:'front.png',mimeType:'image/png',buffer:image})]);
   assert.equal(firstPhoto[0].status(),503,'the synthetic service really rejected the first upload');
   const retry=page.getByRole('button',{name:'Повторить загрузку'});await retry.waitFor();
   // A pending photo must not block writing or discard new text when finally inserted.
   const later=' Дописано, пока фото ждало повтора.';
   await editor.locator('p').first().click();await page.keyboard.press('End');await page.keyboard.insertText(later);
   const recovered=await Promise.all([upload(),retry.click()]);assert.equal(recovered[0].status(),200);
   await editor.locator('figure img').waitFor();assert.ok((await editor.textContent()).includes(later));
   await editor.locator('figcaption').click();await page.keyboard.insertText('Сабвуфер в тестовом корпусе');
   const caretMark=()=>editor.evaluate(el=>{const s=window.getSelection();return {inside:!!s?.anchorNode&&el.contains(s.anchorNode),text:s?.anchorNode?.textContent??'',offset:s?.anchorOffset,focus:s?.focusOffset,collapsed:s?.isCollapsed}});
   const beforeCaret=await caretMark();assert.equal(beforeCaret.inside,true,'caption caret exists before preview');
   await editor.evaluate(el=>el.dataset.previewRoundTrip='same-document');
   await page.getByRole('button',{name:'Предпросмотр'}).click();const previewUrl=origin+'/participant/studio/draft-preview?author='+id+'&work=new';
   await page.waitForURL(previewUrl);
   const reading=page.getByRole('main');
   await reading.getByRole('heading',{name:'Как мы настроили фронт'}).waitFor();
   await reading.locator('strong').filter({hasText:'После настройки'}).waitFor();
   await reading.locator('figcaption').filter({hasText:'Сабвуфер в тестовом корпусе'}).waitFor();
   await reading.locator('img').evaluate(img=>img.decode());
   assert.equal(await page.getByRole('textbox',{name:'Название работы'}).count(),0);
   assert.equal(await page.getByRole('button',{name:'Опубликовать работу'}).count(),0);
   assert.equal(requests.length,0,'previewing new work does not publish or save it on the server');
   if(process.env.USD_QA_SHOTS&&(width===390||width===1440)){await mkdir(process.env.USD_QA_SHOTS,{recursive:true});await page.screenshot({path:resolve(process.env.USD_QA_SHOTS,'studio-draft-preview-'+browserType.name()+'-'+width+'.png')})}
   await page.getByRole('button',{name:/Вернуться к тексту/}).click();await page.waitForURL(origin+writerPath('new'));
   assert.deepEqual(await caretMark(),beforeCaret,'return restores native selection at the same offset in the caption');
   assert.equal(await editor.getAttribute('data-preview-round-trip'),'same-document','native editor stays mounted, even if storage is unavailable');
   assert.equal(await editor.locator('figcaption').textContent(),'Сабвуфер в тестовом корпусе');
   await page.goForward();await page.waitForURL(previewUrl);await page.goBack();await page.waitForURL(origin+writerPath('new'));
   await page.locator('summary').filter({hasText:'Фотографии и ссылка'}).click();
   await page.getByLabel('Описание фото 1 для незрячих').fill('Сабвуфер в корпусе со снятой защитной решёткой');
   await page.locator('summary').filter({hasText:'Фотографии и ссылка'}).click();
   if(process.env.USD_QA_SHOTS&&(width===390||width===1440)){await mkdir(process.env.USD_QA_SHOTS,{recursive:true});await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await page.screenshot({path:resolve(process.env.USD_QA_SHOTS,'studio-work-'+browserType.name()+'-'+width+'.png')})}
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
   await page.getByRole('button',{name:'Опубликовать работу'}).click();
   await page.getByRole('alert').filter({hasText:'Не удалось проверить сохранение'}).waitFor();
   const persistedId=saved.id;
   await page.reload();
   await page.getByRole('button',{name:'Проверить сохранение'}).waitFor();
   assert.match(await editor.textContent(),/После настройки/);
   assert.match(await editor.locator('figcaption').textContent(),/Сабвуфер в тестовом корпусе/);
   if(process.env.USD_QA_SHOTS&&(width===390||width===1440)){await mkdir(process.env.USD_QA_SHOTS,{recursive:true});await page.screenshot({path:resolve(process.env.USD_QA_SHOTS,'studio-save-check-'+browserType.name()+'-'+width+'.png')})}
   malformedRead={...card(),profile:{...card().profile,works:[{id:saved.id,title:saved.title}]}};
   await page.getByRole('button',{name:'Проверить сохранение'}).click();
   await page.getByRole('alert').filter({hasText:'Не удалось проверить сохранение'}).waitFor();
   assert.equal(await page.getByRole('button',{name:/Отказаться от моих правок/}).count(),0);
   assert.equal(await page.getByRole('button',{name:/Оставить мою версию/}).count(),0);
   assert.equal(requests.length,1);
   await page.reload();await page.getByRole('button',{name:'Проверить сохранение'}).waitFor();
   assert.match(await editor.textContent(),/После настройки/);
   await page.getByRole('button',{name:'Проверить сохранение'}).click();
   await page.getByText('Сохранено в портфолио студии.').waitFor();
   assert.equal(saved.id,persistedId);
   assert.equal(new URL(page.url()).searchParams.get('work'),persistedId);

   assert.equal(requests.length,1);assert.equal(requests[0].mode,'create');
   assert.ok(requests[0].blocks.some(b=>b.runs?.some(r=>r.bold)));
   assert.ok(requests[0].blocks.some(b=>b.kind==='image'&&b.caption.includes('корпусе')));
   assert.deepEqual(Object.keys(requests[0]).sort(),['blocks','mode','revision','title']);
   assert.match(saved.id,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
   await page.goto(origin+cabinet);await editWork(saved.title).waitFor();await assertCabinetControls();
   const snapshot=structuredClone(saved),profileRevision=card().revision;
   await page.getByRole('textbox',{name:'О студии'}).fill('Новый профиль мастерской');
   await page.getByRole('textbox',{name:'Услуги',exact:true}).fill('Настройка DSP; Установка');
   await page.getByRole('button',{name:'Сохранить профиль',exact:true}).click();
   await page.getByText('Профиль студии сохранён.',{exact:true}).waitFor();
   assert.deepEqual(profileWrites,[{scope:'profile',revision:profileRevision,description:'Новый профиль мастерской',services:['Настройка DSP','Установка']}]);
   assert.deepEqual(saved,snapshot,'a profile write must retain the saved work byte for byte');
   assert.equal(requests.length,1,'profile edits must not call the document endpoint');
   await openWork(saved.title);
   assert.equal(await page.getByRole('textbox',{name:'Название работы'}).inputValue(),saved.title);
   dropBeforeWrite=true;const originalTitle=saved.title,originalId=saved.id,countBefore=requests.length;
   await page.getByRole('textbox',{name:'Название работы'}).fill('Проверка второго замера');
   await page.getByRole('button',{name:'Сохранить на сайте'}).click();
   await page.getByText('На сервере этой версии пока нет. Можно повторить сохранение.').waitFor();
   assert.equal(saved.title,originalTitle);assert.equal(requests.length,countBefore+1,'readback never retries a write on its own');
   await page.getByRole('button',{name:'Сохранить на сайте'}).click();
   await page.getByText('Сохранено в портфолио студии.').waitFor();
   assert.equal(saved.id,originalId);assert.equal(saved.title,'Проверка второго замера');
   assert.equal(requests.length,countBefore+2);
   let name=saved.title;revision++;await page.getByRole('textbox',{name:'Название работы'}).fill('Конфликт версий');
   await page.getByRole('button',{name:'Сохранить на сайте'}).click();await page.getByRole('alert').filter({hasText:'Кабинет изменился'}).waitFor();
   assert.equal(saved.title,name);
   await page.getByRole('heading',{name:'Сейчас на сайте: '+name}).waitFor();await page.getByRole('button',{name:'Оставить мою версию для сохранения'}).click();
   await page.getByRole('button',{name:'Сохранить на сайте'}).click();await page.getByText('Сохранено в портфолио студии.').waitFor();
   name='Конфликт версий';assert.equal(saved.title,name);
   await page.goto(origin+'/usd-pro/'+id+'/works/'+saved.id);await page.getByRole('heading',{name}).waitFor();await page.locator('strong').filter({hasText:'После настройки'}).waitFor();
   const publicId=saved.id;
   await page.goto(origin+cabinet);await openWork(saved.title);
   await page.locator('summary').filter({hasText:'Публикация работы'}).click();await page.getByRole('button',{name:'Убрать в архив'}).click();const archive=page.getByRole('button',{name:'Подтвердить перенос в архив'});
   movementFault='empty-success';await archive.click();
   await page.getByText('Работа осталась в портфолио.',{exact:true}).waitFor();await editor.waitFor();
   assert.equal(saved.id,publicId);assert.deepEqual(movementWrites,['withdraw']);
   await page.getByRole('button',{name:'Убрать в архив'}).click();movementFault='lost';const firstReceipt=new Promise(resolve=>{movementStarted=resolve;});await archive.click();await firstReceipt;
   try{assert.equal(await page.getByRole('button',{name:'Оставить в портфолио'}).isDisabled(),true,'an in-flight withdrawal cannot be cancelled like a local prompt');}
   finally{releaseMovement();}
   const checkMovement=page.getByRole('button',{name:'Проверить, где работа',exact:true});await checkMovement.waitFor();
   assert.equal(await page.getByRole('button',{name:'Сохранить на сайте'}).isDisabled(),true);
   if(process.env.USD_STUDIO_MOVEMENT_PROOF){await mkdir(process.env.USD_STUDIO_MOVEMENT_PROOF,{recursive:true});await checkMovement.scrollIntoViewIfNeeded();await page.screenshot({path:resolve(process.env.USD_STUDIO_MOVEMENT_PROOF,browserType.name()+'-'+width+'-archive.png')});}
   await checkMovement.click();
   await page.locator('summary').filter({hasText:'Архив работ'}).click();assert.equal(saved,null);assert.deepEqual(movementWrites,['withdraw','withdraw']);
   const profileDescription=page.getByRole('textbox',{name:'О студии'});
   await profileDescription.fill('Несохранённое описание кабинета');
   movementFault='lost';await page.getByRole('button',{name:'Вернуть в портфолио'}).click();await checkMovement.waitFor();
   assert.equal(await page.getByRole('button',{name:'Вернуть в портфолио'}).count(),0);
   await checkMovement.click();await editWork(name).waitFor();
   assert.deepEqual(movementWrites,['withdraw','withdraw','restore'],'checks only read; no duplicate movement');assert.equal(saved.title,name);assert.equal(saved.id,publicId);
   assert.equal(await profileDescription.inputValue(),'Несохранённое описание кабинета');
   assert.equal(profileWrites.length,1,'restoring an article must not save unsaved profile form fields');
   // The old description-only work opens in the same writer. Save only its title
   // and prove the legacy narrative, project link, cover and public URL survive.
   saved={id:publicId,title:'Работа прежнего формата',description:'Собрали подиумы.\n\nЗамерили результат.',url:'https://example.test/legacy',photos:[{id:photo,caption:'Фронт после настройки'}]};
   await page.goto(origin+cabinet);await editWork(saved.title).waitFor();await assertCabinetControls();await openWork(saved.title);
   assert.match(await editor.textContent(),/Собрали подиумы.*Замерили результат/s);
   assert.equal(await editor.locator('figcaption').textContent(),'Фронт после настройки');
   await page.getByRole('textbox',{name:'Название работы'}).fill('Работа после обновления');
   await page.getByRole('button',{name:'Сохранить на сайте'}).click();await page.getByText('Сохранено в портфолио студии.').waitFor();
   assert.equal(saved.id,publicId);assert.equal(saved.url,'https://example.test/legacy');
   assert.equal(requests.at(-1).mode,'edit');
   assert.deepEqual(saved.articleBlocks.filter(b=>b.kind==='paragraph').map(b=>b.text),['Собрали подиумы.','Замерили результат.']);
   assert.deepEqual(saved.articleBlocks.find(b=>b.kind==='image'),{kind:'image',assetId:photo,alt:'Фронт после настройки',caption:'Фронт после настройки',cover:true});
   const legacyPublicPath='/usd-pro/'+id+'/works/'+publicId;
   await page.goto(origin+legacyPublicPath);
   await page.getByRole('heading',{name:'Работа после обновления',exact:true}).waitFor();
   await page.getByText('Замерили результат.',{exact:true}).waitFor();
   await page.getByRole('img',{name:'Фронт после настройки',exact:true}).waitFor();
   assert.equal(await page.getByRole('link',{name:/Проект на другом сайте/,exact:true}).getAttribute('href'),'https://example.test/legacy');
   // Link-only legacy entries had no body. Opening one seeds the link locally
   // and editing its project URL should update, not duplicate, that seeded block.
   const oldProject='https://example.test/only-link',newProject='https://example.test/updated-project';
   saved={id:publicId,title:'Работа только со ссылкой',url:oldProject,photos:[]};
   const writesBeforeOpening=requests.length;
   await page.goto(origin+cabinet);await openWork(saved.title);
   const sourceLink=editor.getByText('Открыть проект',{exact:true}),newParagraph='Добавили замеры после настройки.';
   await sourceLink.waitFor();
   assert.equal(requests.length,writesBeforeOpening,'opening a legacy URL must not write a draft to the server');
   await sourceLink.click();await page.keyboard.press('End');await page.keyboard.press('Enter');
   await page.keyboard.insertText(newParagraph);
   await editor.getByText(newParagraph,{exact:true}).waitFor();
   await page.locator('summary').filter({hasText:'Фотографии и ссылка на проект'}).click();
   const projectField=page.getByRole('textbox',{name:'Ссылка на проект',exact:true});
   assert.equal(await projectField.inputValue(),oldProject);await projectField.fill(newProject);
   await page.getByRole('button',{name:'Сохранить на сайте'}).click();await page.getByText('Сохранено в портфолио студии.').waitFor();
   assert.equal(saved.id,publicId);assert.equal(saved.url,newProject);
   assert.deepEqual(requests.at(-1).blocks,[{kind:'link',text:'Открыть проект',href:newProject},{kind:'paragraph',text:newParagraph}]);
   await page.goto(origin+legacyPublicPath);
   assert.equal(await page.getByRole('link',{name:'Открыть проект',exact:true}).getAttribute('href'),newProject);
   await page.getByText(newParagraph,{exact:true}).waitFor();
   // Previous gallery cover does not have to be the first image inside an old v1 article.
   const img2='bddddd22-3333-4444-8999-222222222222';
   saved={id:publicId,title:'Архив',articleBlocks:[{kind:'image',assetId:photo,caption:'А',alt:'А'},{kind:'image',assetId:img2,caption:'Б',alt:'Б'}],photos:[{id:img2,caption:'Б'},{id:photo,caption:'А'}]};
   await page.goto(origin+cabinet);await openWork(saved.title);
   await page.getByRole('textbox',{name:'Название работы'}).fill('Новый заголовок');await page.getByRole('button',{name:'Сохранить на сайте'}).click();await page.getByText('Сохранено в портфолио студии.').waitFor();
   assert.deepEqual(saved.articleBlocks.map(b=>b.assetId),[photo,img2]);assert.equal(saved.articleBlocks.find(b=>b.cover)?.assetId,img2);
   await page.getByRole('textbox',{name:'Название работы'}).fill('Локальный рассказ');
   archived=saved;saved=null;revision++;
   malformedRead={...card(),profile:undefined};await page.reload();
   await page.getByRole('alert').filter({hasText:'Не удалось загрузить кабинет'}).waitFor();
   await page.getByRole('button',{name:'Повторить',exact:true}).click();
   await page.getByRole('button',{name:'Сравнить с текущей версией'}).waitFor();
   malformedRead={...card(),profile:undefined};
   await page.getByRole('button',{name:'Сравнить с текущей версией'}).click();
   await page.getByRole('alert').filter({hasText:'Кабинет сейчас недоступен'}).waitFor();
   assert.equal(await page.getByRole('button',{name:/Отказаться от моих правок/}).count(),0);
   assert.equal(await page.getByRole('textbox',{name:'Название работы'}).inputValue(),'Локальный рассказ');
   await page.getByRole('button',{name:'Сравнить с текущей версией'}).click();
   await page.getByText('Работа теперь в архиве. Ваш текст остался в черновике.').waitFor();
   await page.getByRole('button',{name:'Подготовить как новую работу'}).click();
   await page.reload();assert.equal(await page.getByRole('textbox',{name:'Название работы'}).inputValue(),'Локальный рассказ');
   await page.getByRole('button',{name:'Опубликовать работу'}).click();await page.getByText('Сохранено в портфолио студии.').waitFor();
   assert.equal(saved.title,'Локальный рассказ');assert.notEqual(saved.id,publicId);assert.equal(archived.id,publicId);
   ownerHidden=true;await page.reload();
   assert.equal(await page.getByRole('button',{name:'Сохранить на сайте'}).count(),0);
   await page.getByRole('textbox',{name:'Название работы'}).fill('Приватная версия проекта');
   await page.getByRole('button',{name:'Сохранить работу',exact:true}).click();
   await page.getByText('Сохранено. Студия скрыта, работа не видна посетителям.',{exact:true}).waitFor();
   ownerHidden=false;
   // The live settings contract wraps its flags; disabling the catalog closes even an existing editor URL.
   catalogEnabled=false;await page.reload();await page.getByText('Работа недоступна для редактирования.').waitFor();
   assert.equal(await page.getByRole('textbox',{name:'Название работы'}).count(),0);
   stats.push([browserType.name(),width]);console.log('Authoring journey passed:',browserType.name(),width);
  }catch(err){console.error('Studio author journey failed:',browserType.name(),width);throw err}finally{await page.close()}
 }}finally{await browser.close()}}
 console.log('Verified cabinet → writer → recover → upload retry → save → conflict → public reader:',stats);
}finally{await new Promise(r=>server.close(r))}
