// Actual compiled admin routes, synthetic API and private tab-local drafts only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const engine=process.env.USD_BROWSER_ENGINE||'chromium';
const browser=await createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright')[engine].launch(getBrowserLaunchOptions());
const dist=resolve('frontend/dist'),out=resolve(process.env.USD_QA_SHOTS??'wiki-admin-workspace-qa');await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.woff':'font/woff','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.json':'application/json'};
const server=createServer(async(req,res)=>{try{
 const path=resolve(dist,'.'+decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname));
 if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();
 res.writeHead(200,{'Content-Type':mime[extname(path)||'.html']||'application/octet-stream'}).end(await readFile(extname(path)?path:resolve(dist,'index.html')));
}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const widths=(process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number);
const ordinary={id:'ordinary-fixture',title:'Репортаж с чемпионата',body:'Итоги соревнований USD.',excerpt:'Новости прошедшего этапа.',isPublished:true,publishedAt:'2026-12-10T08:00:00Z'};
const editorial={id:'editorial-fixture',title:'Подключение усилителя',body:'Проверьте питание и массу.',excerpt:'Безопасная установка усилителя.',isPublished:true,publishedAt:'2026-12-11T08:00:00Z',wiki:{topic:'INSTALLATION',author:'Редакция USD',reviewedOn:'2026-12-10',sources:[{label:'Инструкция',href:'https://example.invalid/manual'}]}};
const draft={id:'editorial-draft',title:'Измерение напряжения',body:'Проверьте напряжение до измерений.',excerpt:'Редакционный черновик.',isPublished:false,wiki:{topic:'MEASUREMENTS',author:'Редакция USD',reviewedOn:'2026-12-11',sources:[]}};
const manuscript={id:'88111111-2222-4333-8444-555555555555',state:'SUBMITTED',revision:3,draft:{title:'Как выбрать акустику',topic:'COMPONENTS',excerpt:'Практические советы по выбору.',blocks:[{kind:'paragraph',text:'Проверьте технические характеристики и совместимость.'}],sources:[{label:'Руководство',href:'https://example.invalid/guide'}]},author:{name:'Тестовый Автор',participantId:'fixture-author'},hasPublished:false,withdrawn:false,publishedAt:null,publishedRevision:null,decisionReason:null,submittedAt:'2026-12-28T08:00:00Z',updatedAt:'2026-12-28T08:00:00Z',sourceThreadId:null,canWrite:false};
const report={id:'88111111-2222-4333-8444-555555555556',threadId:'88111111-2222-4333-8444-555555555557',postId:null,reason:'SPAM',note:'Проверьте сообщение.',createdAt:'2026-12-28T08:00:00Z',version:1,targetVersion:1,thread:{title:'Проверка подключения системы',state:'VISIBLE',locked:false,version:1,author:{name:'Тестовый Участник',participantId:'fixture-participant'}},post:null};
const settings={_newsArticleFormat:2,_newsRevision:'test-revision',featureControls:{wiki:false},features:{wiki:false},news:[ordinary,editorial,draft],branding:{},homepage:{blocks:[]},contacts:{},catalogs:{},legal:{},navigation:{items:[]},registration:{},partners:[],footer:{},seo:{}};
const admin={id:'fixture-editor',email:'editor@example.invalid',role:'ADMIN'};
const staff={id:'fixture-staff',email:'staff@example.invalid',role:'PARTICIPANT',customRoleId:'editor-role',customRole:{id:'editor-role',name:'Оператор сайта',permissions:{siteSettings:['view']}}};
async function setup(width,user=admin,venue=false,record=false,delayedSave,siteSettings=settings){
 const api=[],writes=[],errors=[];
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce',...(record?{recordVideo:{dir:out,size:{width,height:900}}}:{})});
 await context.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 await context.route('**/*',async r=>{
  const request=r.request(),url=new URL(request.url()),method=request.method();
  if(venue&&url.origin===base&&url.pathname==='/usd-venue-config.js')return r.fulfill({contentType:'text/javascript',body:"window.__USD_VENUE_MODE__=true;window.__USD_VENUE_API_BASE__='/venue-api';"});
  const lanApi=url.origin===base&&url.pathname.startsWith('/venue-api/');
  if(url.origin===base&&!lanApi&&!url.pathname.startsWith('/api/'))return r.continue();
  if(!lanApi&&url.hostname!=='api.usd-russia.ru'&&!url.pathname.startsWith('/api/'))return r.abort();
  const p=url.pathname.replace(/^\/(?:api|venue-api)\//,'/');api.push(p);
  const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true','cache-control':'no-store'};
  if(method==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'content-type,authorization'}});
  const reply=(value,status=200)=>r.fulfill({status,headers,json:value});
  if(p==='/auth/refresh')return reply({user,accessToken:'synthetic'});
  if(p==='/auth/me')return reply({...user,sub:user.id});
  if(p==='/site-settings'&&method==='PATCH'&&delayedSave){delayedSave.started();await delayedSave.gate;await reply({settings:{...settings,...request.postDataJSON()}});delayedSave.completed();return;}
  if(p==='/site-settings'||p==='/site-settings/public')return reply({settings:siteSettings});
  if(p==='/admin/inbox/summary')return reply({unread:1});
  if(p==='/admin/inbox')return reply({items:[{id:'88111111-2222-4333-8444-555555555558',kind:'WIKI_REVIEW',title:'Новая статья на проверке',body:'Проверьте источники',path:'/admin/news?section=wiki',createdAt:'2026-12-28T08:00:00Z',status:'UNREAD',completedAt:null}],counts:{unread:1,read:0,done:0,total:1},nextCursor:null});
  if(p==='/admin/inbox/read'&&method==='PATCH')return reply({message:'Old API requires single receipt'},404);
  if(p==='/admin/inbox/88111111-2222-4333-8444-555555555558'&&method==='PATCH'){assert.deepEqual(request.postDataJSON(),{status:'READ'});return reply({success:true})}
  if(p==='/wiki/admin')return reply({enabled:false,items:[manuscript],hasMore:false});
  if(p==='/wiki/admin/published')return reply({enabled:false,items:[],hasMore:false});
  if(p==='/wiki/forum/admin/reports')return reply({items:[report],hasMore:false});
  if(p==='/wiki/forum/admin/threads'||p==='/wiki/forum/admin/categories')return reply({items:[],hasMore:false});
  if(p==='/market/status')return reply({enabled:false});
  if(p==='/statistics/dashboard')return reply({success:true,currentStage:null,upcomingStages:[],recentStages:[],attention:{},overview:{}});
  if(method!=='GET'&&method!=='HEAD'){writes.push(p);return reply({message:'Unexpected write'},405)}
  return reply([]);
 });
 const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.stack||error.message));
 return {context,page,api,writes,errors};
}
const tabnav=page=>page.getByRole('navigation',{name:'Разделы базы знаний',exact:true});
const tab=(page,label)=>tabnav(page).getByRole('link',{name:new RegExp('^'+label)});
const menu=page=>page.getByRole('navigation',{name:'Основное меню',exact:true});
async function openMenu(page,width){if(width<=800)await page.getByRole('button',{name:'Меню',exact:true}).click();await menu(page).waitFor()}
async function selectSpace(page,width,label){
 await openMenu(page,width);
 const switcher=menu(page).getByRole('button',{name:/^Сменить направление:/});
 if(await switcher.isVisible())await switcher.click();
 await menu(page).getByRole('button',{name:label,exact:true}).click();
}
const goText=page=>page.getByRole('textbox',{name:'Заголовок статьи',exact:true});
const fit=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page has horizontal overflow');
const shot=async(page,width,name)=>{if([390,1440].includes(width))await page.screenshot({path:resolve(out,engine+'-'+width+'-'+name+'.png')})};
try{
 for(const width of widths){
  const record=process.env.USD_QA_RECORD==='1'&&engine==='chromium'&&width===1440;
  const {context,page,writes,errors}=await setup(width,admin,false,record);
  try{
   await page.goto(base+'/admin/news');
   await page.getByText(ordinary.title,{exact:true}).waitFor();
   assert.equal(await page.getByText(editorial.title,{exact:true}).count(),0,'ordinary news must not contain Wiki articles');
   assert.equal(await page.getByRole('navigation',{name:'Тип публикации'}).count(),0);
   await selectSpace(page,width,'База знаний');
   assert.deepEqual(await menu(page).locator('.nav-item').allTextContents(),['Статьи редакции','Заявки и редакция','Форум']);
   await shot(page,width,'menu');
   await menu(page).getByRole('button',{name:'Статьи редакции',exact:true}).click();
   await page.waitForURL(base+'/admin/wiki');await page.getByText(editorial.title,{exact:true}).waitFor();
   assert.equal(await page.getByText(ordinary.title,{exact:true}).count(),0);
   assert.equal(await tab(page,'Статьи редакции').getAttribute('aria-current'),'page');
   await page.getByText(/База знаний скрыта для посетителей/).waitFor();
   const geometry=await page.evaluate(()=>{
    const toolbar=document.querySelector('.news-workbench-toolbar'),search=toolbar.querySelector('input[type=search]');
    const title=document.querySelector('.news-workbench-results td[data-label="Заголовок"]');
    const actions=[...document.querySelectorAll('.news-workbench-results td.row-actions')];
    return {searchRatio:search.getBoundingClientRect().width/toolbar.getBoundingClientRect().width,
     titleOffset:Math.abs(title.querySelector('strong').getBoundingClientRect().left-title.querySelector('.table-sub').getBoundingClientRect().left),
     clipped:actions.some(cell=>[...cell.querySelectorAll('button')].some(button=>{const b=button.getBoundingClientRect(),c=cell.getBoundingClientRect();return b.left<c.left-1||b.right>c.right+1}))};
   });
   if(width<=750){assert.ok(geometry.searchRatio>.9,'mobile search must use full toolbar width');assert.ok(geometry.titleOffset<=1,'title and excerpt must align');}
   assert.equal(geometry.clipped,false,'all row actions fit their cell');
   await fit(page);await shot(page,width,'articles');if(record)await page.waitForTimeout(1000);
   await tab(page,'Заявки и редакция').click();await page.waitForURL(base+'/admin/wiki?tab=moderation');await page.getByRole('heading',{name:manuscript.draft.title,exact:true}).waitFor();
   await page.getByText(/База знаний отключена/).waitFor();await fit(page);await shot(page,width,'moderation');if(record)await page.waitForTimeout(1000);
   await page.getByRole('button',{name:'Проверить статью',exact:true}).click();
   await page.getByRole('checkbox',{name:/Источники проверены/}).check();
   assert.ok(await page.getByRole('button',{name:'Принять и опубликовать',exact:true}).isDisabled(),'paused public flag forbids participant publication');
   await page.getByRole('textbox',{name:'Комментарий для автора'}).fill('Проверьте источник');
   page.once('dialog',dialog=>dialog.dismiss());await tab(page,'Форум').click();
   assert.equal(page.url(),base+'/admin/wiki?tab=moderation');
   assert.equal(await page.getByRole('textbox',{name:'Комментарий для автора'}).inputValue(),'Проверьте источник');
   page.once('dialog',dialog=>dialog.accept());await tab(page,'Форум').click();
   await page.waitForURL(base+'/admin/wiki?tab=forum');await page.getByRole('heading',{name:/Спам.*Проверка подключения системы/}).waitFor();
   assert.ok(await page.getByRole('button',{name:'Жалобы',exact:true}).isVisible());
   await fit(page);await shot(page,width,'forum');if(record)await page.waitForTimeout(1000);
   await tab(page,'Статьи редакции').focus();await page.keyboard.press('Enter');await page.waitForURL(base+'/admin/wiki');
   await page.getByRole('button',{name:'Создать статью',exact:true}).click();
   assert.equal(await page.getByRole('combobox',{name:'Раздел публикации'}).count(),0);
   await goText(page).fill('Локальный черновик базы знаний');
   await page.getByRole('textbox',{name:'Имя автора для сайта'}).fill('Тестовый автор');
   await page.getByText(/Несохранённые правки остаются в этой вкладке/).waitFor();
   assert.equal(await page.getByRole('checkbox',{name:'Опубликована на сайте'}).isChecked(),false);
   await tab(page,'Заявки и редакция').click();await page.waitForURL(base+'/admin/wiki?tab=moderation');
   await tab(page,'Статьи редакции').click();await page.waitForURL(base+'/admin/wiki');
   await page.getByRole('button',{name:'Продолжить статью',exact:true}).click();
   assert.equal(await goText(page).inputValue(),'Локальный черновик базы знаний');
   assert.equal(await page.getByRole('textbox',{name:'Имя автора для сайта'}).inputValue(),'Тестовый автор');
   await tab(page,'Форум').click();await page.waitForURL(base+'/admin/wiki?tab=forum');
   await selectSpace(page,width,'Контент и студии');await menu(page).getByRole('button',{name:'Новости',exact:true}).click();await page.waitForURL(base+'/admin/news');
   await page.getByText(ordinary.title,{exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Продолжить статью',exact:true}).count(),0,'Wiki draft does not block news');
   await page.getByRole('button',{name:'Создать новость',exact:true}).click();await goText(page).fill('Отдельный черновик новости');
   assert.equal(await page.getByRole('combobox',{name:'Раздел публикации'}).count(),0);
   await page.getByText(/Несохранённые правки остаются в этой вкладке/).waitFor();
   assert.deepEqual(await page.evaluate(()=>['wiki','news'].map(scope=>JSON.parse(sessionStorage.getItem('usd-editorial-tab-v1:fixture-editor:'+scope)).editing.title)),['Локальный черновик базы знаний','Отдельный черновик новости']);
   await selectSpace(page,width,'База знаний');await menu(page).getByRole('button',{name:'Статьи редакции',exact:true}).click();
   await page.waitForURL(base+'/admin/wiki');await page.getByRole('button',{name:'Продолжить статью',exact:true}).waitFor();
   // Legacy routes are safe aliases and retain the correct active menu.
   await page.goto(base+'/admin/news?section=wiki');await page.getByText(editorial.title,{exact:true}).waitFor();
   assert.equal(await tab(page,'Статьи редакции').getAttribute('aria-current'),'page');
   await page.goto(base+'/admin/wiki-forum');await page.getByRole('heading',{name:/Спам.*Проверка подключения системы/}).waitFor();
   assert.equal(await tab(page,'Форум').getAttribute('aria-current'),'page');
   await page.goto(base+'/admin/inbox');await page.getByRole('heading',{name:'Новая статья на проверке',exact:true}).waitFor();
   const legacyNotice=page.locator('a.admin-inbox-card').filter({has:page.getByRole('heading',{name:'Новая статья на проверке',exact:true})});
   assert.equal(await legacyNotice.getAttribute('href'),'/admin/wiki?tab=moderation');
   await legacyNotice.click();await page.waitForURL(base+'/admin/wiki?tab=moderation');
   await page.getByRole('heading',{name:manuscript.draft.title,exact:true}).waitFor();
   assert.deepEqual(writes,[],'no changes to publication, forum or content from navigation');
   assert.deepEqual(errors,[]);await fit(page);
   console.log(engine,width,'distinct news/wiki, real moderation/flag, forum, draft recovery, legacy and notification routes: PASS');
  }finally{await context.close()}
 }
 // The old request must not destroy a newer local editor copy after A→B→A.
 let started,release,completed;
 const saveStarted=new Promise(r=>started=r),gate=new Promise(r=>release=r),saveCompleted=new Promise(r=>completed=r);
 const race=await setup(390,admin,false,false,{started,gate,completed});try{
  const {page}=race;
  await page.goto(base+'/admin/wiki');await page.getByRole('button',{name:'Создать статью',exact:true}).click();
  await goText(page).fill('Первый локальный черновик');
  await page.getByRole('textbox',{name:'Имя автора для сайта'}).fill('Редакция USD');
  await page.getByText(/Несохранённые правки остаются в этой вкладке/).waitFor();
  await page.getByRole('button',{name:'Сохранить черновик',exact:true}).click();await saveStarted;
  let saveExitWarning='';
  page.once('dialog',dialog=>{saveExitWarning=dialog.message();return dialog.dismiss()});
  await tab(page,'Форум').click();
  assert.match(saveExitWarning,/Сохранение ещё выполняется/);assert.equal(page.url(),base+'/admin/wiki');
  page.on('dialog',dialog=>dialog.accept());
  await tab(page,'Форум').click();await page.waitForURL(base+'/admin/wiki?tab=forum');
  await tab(page,'Статьи редакции').click();await page.waitForURL(base+'/admin/wiki');
  await page.getByRole('button',{name:'Продолжить статью',exact:true}).click();
  await goText(page).fill('Новейший локальный черновик');
  await page.getByText(/Несохранённые правки остаются в этой вкладке/).waitFor();
  release();await saveCompleted;await page.waitForTimeout(500);
  assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('usd-editorial-tab-v1:fixture-editor:wiki'))?.editing.title),'Новейший локальный черновик','late completion of previous editor must retain reopened draft');
  await tab(page,'Форум').click();await page.waitForURL(base+'/admin/wiki?tab=forum');
  await tab(page,'Статьи редакции').click();await page.getByRole('button',{name:'Продолжить статью',exact:true}).click();
  assert.equal(await goText(page).inputValue(),'Новейший локальный черновик');
  console.log(engine,'delayed editorial save A→B→A retains newest session draft: PASS');
 }finally{release();await race.context.close()}
 const enabled=await setup(390,admin,false,false,undefined,{...settings,featureControls:{wiki:true},features:{wiki:true},navigation:{items:[{id:'home',path:'/',label:'Главная',enabled:true,sortOrder:0},{id:'news',path:'/news',label:'Новости',enabled:false,sortOrder:1}]}});try{
  const {page}=enabled;await page.goto(base+'/admin/site-settings?section=featureControls');
  const status=page.locator('#state-wiki');await status.waitFor();
  assert.equal(await status.getAttribute('data-state'),'public','standalone Wiki is in public menu regardless of ordinary news preference');
  assert.equal(await page.getByRole('link',{name:'Открыть на сайте: База знаний USD',exact:true}).getAttribute('href'),'/wiki');
  console.log(engine,'Wiki feature card independent of ordinary news menu: PASS');
 }finally{await enabled.context.close()}
 const restricted=await setup(390,staff);try{
  await restricted.page.goto(base+'/admin/wiki?tab=moderation');await restricted.page.getByText('Доступно только ADMIN',{exact:true}).waitFor();
  assert.ok(!restricted.api.some(p=>p.startsWith('/wiki/admin')||p.startsWith('/wiki/forum/admin')),'denied before private API read');
  await openMenu(restricted.page,390);
  assert.equal(await menu(restricted.page).getByRole('button',{name:'Статьи редакции',exact:true}).count(),0);
 }finally{await restricted.context.close()}
 const venue=await setup(390,admin,true);try{
  await venue.page.goto(base+'/admin/wiki');await venue.page.waitForURL(base+'/admin/event-day');
  assert.ok(!venue.api.some(p=>p.startsWith('/wiki/admin')||p.startsWith('/wiki/forum/admin')),'LAN must not read knowledge APIs');
 }finally{await venue.context.close()}
}finally{await browser.close();await new Promise(r=>server.close(r))}
