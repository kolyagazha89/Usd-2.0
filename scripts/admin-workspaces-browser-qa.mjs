// Built, real admin shell. All identities and API responses below are local fixtures.
// Run with USD_BROWSER_TOOLING (Playwright directory), USD_BROWSER_ENGINE=chromium|webkit;
// optionally USD_ADMIN_WORKSPACES_DIST, USD_QA_WIDTHS, USD_ADMIN_QA_OUT and USD_BROWSER_EXECUTABLE.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {extname,join,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const engine=process.env.USD_BROWSER_ENGINE||'chromium';
assert.ok(['chromium','webkit'].includes(engine),'select Chromium or WebKit');
const playwright=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.USD_ADMIN_WORKSPACES_DIST||'frontend/dist');
const out=resolve(process.env.USD_ADMIN_QA_OUT||'/tmp/usd-admin-workspaces',engine);
const widths=(process.env.USD_QA_WIDTHS||'320,375,390,430,768,1024,1440,1920').split(',').map(Number);
assert.ok(widths.length&&widths.length<=8&&widths.every(w=>Number.isInteger(w)&&w>=320&&w<=3840));
await mkdir(out,{recursive:true});
await readFile(join(dist,'index.html'),'utf8');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff':'font/woff','.woff2':'font/woff2','.json':'application/json','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=resolve(dist,'.'+decodeURIComponent(path));
  if(!['GET','HEAD'].includes(req.method)||(file!==dist&&!file.startsWith(dist+sep)))return res.writeHead(403).end();
  if(req.headers.accept?.includes('text/html')&&!extname(path))return res.writeHead(200,{'Content-Type':'text/html'}).end(await readFile(join(dist,'index.html')));
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'}).end(bytes);
 }catch{res.writeHead(404).end();}
});
await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)});
const base='http://127.0.0.1:'+server.address().port;

// Frozen pre-redesign inventory: don't derive expected links from the new component.
const pages={
 'Уведомления':'inbox','Панель управления':'','День соревнований':'event-day','Офлайн-сервер':'venue-server','Этапы':'stages','Регистрации':'registrations','Инспекции':'inspections','Результаты':'results',
 'Участники':'participants','Привязка профилей':'profile-links','Команды':'teams','Автомобили':'cars','Рекорды':'records','Спортивные достижения':'external-achievements','Статистика':'statistics','Отчёты по этапам':'stage-report','Отчёт по сезону':'season-report','Дисквалификации':'disqualifications',
 'Бортжурнал':'garage-journal','USD Market':'market','Новости':'news','Партнёры':'partners','Регламент и правила':'rules','Юридические документы':'legal-documents','Сезоны':'seasons','Классы':'classes','Справочник автомобилей':'vehicle-catalog','Виброизоляция':'vibration','Комплектующие и запросы':'components',
 'Импорт':'import','История результатов':'historical-results','Контроль данных':'data-quality','Состояние системы':'system-health','Пользователи и доступы':'users','Медиатека':'media','Роли и права':'roles','Аудит действий':'audit','Шаблоны писем':'email-templates','Тестирование писем':'email-testing','Push-уведомления':'notifications','Настройки сайта':'site-settings',
 'Студии автозвука':'partners?section=usd-pro','Объединение автомобилей':'car-merges',
 'Статьи редакции':'wiki','Заявки и редакция':'wiki?tab=moderation','Форум':'wiki?tab=forum',
};
const departments=['Рабочий стол','Соревнования и судейство','Участники и автомобили','Контент и студии','База знаний','USD Market','Аналитика и отчёты','Система и настройки'];
const lanNames=['День соревнований','Регистрации','Инспекции','Результаты','Участники','Автомобили'];
const urls=Object.fromEntries(Object.entries(pages).map(([label,tail])=>[label,'/admin'+(tail?'/'+tail:'')]));
const admin={id:'synthetic-admin',email:'qa@example.invalid',role:'ADMIN'};
const judge={...admin,id:'synthetic-operator',role:'PARTICIPANT',customRoleId:'fixture-role',customRole:{id:'fixture-role',name:'Оператор автопарка',key:'synthetic',permissions:{participants:['*'],cars:['view']}}};
const fixtureCar={id:'synthetic-car',brand:'Lada',model:'Vesta',registrationCountry:'RU',isActive:true,configurations:[]};
const dashboard={success:true,currentStage:null,upcomingStages:[],recentStages:[],attention:{pendingInspections:0,failedInspections:0,unresolvedImports:0,activeDisqualifications:0,resultsToday:0},overview:{currentRecords:0}};
const settings={branding:{siteName:'USD'},homepage:{blocks:[]},contacts:{},catalogs:{},legal:{},navigation:{},registration:{},features:{},partners:[],news:[],footer:{},seo:{}};
const reports=[];
let browser;
async function session(width,{user=admin,venue=false,market=true,stock=false}={},work){
 const mobile=width<=800,ctx=await browser.newContext({viewport:{width,height:width===320?568:width===375?667:width<=430?812:920},locale:'ru-RU',hasTouch:mobile,reducedMotion:'reduce',serviceWorkers:'block'});
 const writes=[],errors=[],api=[];
 await ctx.addInitScript(()=>{
  localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');
  localStorage.setItem('usd_traffic_analytics_consent_v1','no');
 });
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),method=r.request().method();
  // Match the mounted LAN bootstrap rather than variables which the real
  // public bootstrap intentionally resets before React starts.
  if(venue&&u.origin===base&&u.pathname==='/usd-venue-config.js')return r.fulfill({contentType:'text/javascript',body:"window.__USD_VENUE_MODE__=true;window.__USD_VENUE_API_BASE__='/venue-api';"});
  const lanApi=u.origin===base&&u.pathname.startsWith('/venue-api/');
  if(u.origin===base&&!lanApi)return r.continue();
  if(!lanApi&&!isCandidateApiRequest(u))return r.abort();
  const p=lanApi?u.pathname.slice('/venue-api'.length):u.pathname;api.push(p);
  if(p==='/auth/refresh'&&method==='POST')return r.fulfill({json:{accessToken:'synthetic',user}});
  if(method!=='GET'){writes.push(method+' '+p);return r.abort();}
  const fixtures={
   '/auth/me':user,'/market/status':{enabled:market,stockOperations:stock,sandbox:true,storefrontOpen:false},
   '/market/admin':{products:[],points:[],catalogs:[],hasMore:false},
   '/statistics/dashboard':dashboard,'/cars':[fixtureCar],'/admin/participants':[],
   '/admin/inbox/summary':{unread:0},'/admin/inbox':{items:[],counts:{unread:0,read:0,done:0,total:0},nextCursor:null},
   '/site-settings':{settings},'/site-settings/public':{settings},
   '/stages':[],'/stages/public':[],'/seasons':[],'/teams':[],
  };
  if(Object.hasOwn(fixtures,p))return r.fulfill({json:fixtures[p]});
  // The target here is the navigation contract, not data in every module. Do
  // not fabricate an all-purpose "successful" object that crashes real pages.
  return r.fulfill({status:404,json:{message:'Данные отсутствуют в тестовом наборе'}});
 });
 const page=await ctx.newPage();page.setDefaultTimeout(7500);page.on('pageerror',e=>errors.push(String(e)));
 try{await work(page,{mobile,api});assert.deepEqual(errors,[],'no uncaught page errors');assert.deepEqual(writes,[],'navigation must not mutate data');}
 catch(e){await page.screenshot({path:join(out,'failure-'+width+'.png')}).catch(()=>{});await writeFile(join(out,'failure-'+width+'.txt'),String(e)+'\n'+page.url()+'\n'+errors.join('\n')+'\n'+await page.locator('body').innerText({timeout:1500}).catch(()=>''));throw e;}
 finally{await ctx.close();}
}
const nav=p=>p.getByRole('navigation',{name:'Основное меню',exact:true});
const button=(inScope,name)=>inScope.getByRole('button',{name,exact:typeof name==='string'});
const entry=(p,name)=>button(nav(p),name).or(nav(p).getByRole('link',{name,exact:true}));
const switcher=p=>button(nav(p),/^Сменить направление:/);
async function open(p,mobile){
 if(mobile){
  const opener=p.locator('button[aria-controls="usd-admin-sidebar"]');
  if(await opener.getAttribute('aria-expanded')!=='true')await button(p,'Меню').click();
  await p.waitForFunction(()=>document.querySelector('[aria-controls="usd-admin-sidebar"]')?.getAttribute('aria-expanded')==='true');
 }
 await nav(p).waitFor();
}
async function select(p,dept,mobile,keyboard=false){
 await open(p,mobile);
 const choice=button(nav(p),dept);
 // The Market workspace and its first page deliberately share a display name;
 // discriminate the picker by a different workspace, never by its own name.
 if(!await button(nav(p),'Соревнования и судейство').isVisible())await switcher(p).click();
 const before=p.url();if(keyboard){await choice.focus();await p.keyboard.press('Enter');}else await choice.click();
 if(dept==='USD Market')await p.waitForURL(base+'/admin/market');
 else assert.equal(p.url(),before,'browsing a workspace must not navigate away from an unfinished form');
}
async function selected(p,label){
 const el=nav(p).locator('[aria-current="page"]');
 await el.waitFor();assert.equal((await el.innerText()).trim(),label,'selected item must reflect the URL');
}
async function fit(p){
 const box=await p.evaluate(()=>{
  const nav=document.querySelector('#usd-admin-sidebar');
  const box=nav?.getBoundingClientRect();
  const spills=box?.width?[...nav.querySelectorAll('button,a')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().right>box.right+1).map(e=>e.textContent):[];
  return {viewport:innerWidth,document:document.documentElement.scrollWidth,spills};
 });
 assert.ok(box.document<=box.viewport+1,JSON.stringify(box));assert.deepEqual(box.spills,[],'all menu controls fit inside the drawer');
}
async function checkCensus(p,enabled=true){
 const inventory=new Map();
 for(const dept of departments.filter(x=>enabled||x!=='USD Market')){
  await select(p,dept,false);
  const showing=await Promise.all(Object.keys(pages).map(async label=>await entry(p,label).isVisible()?label:null));
  const names=showing.filter(Boolean);assert.ok(names.length>0&&names.length<20,'only local pages appear in '+dept);
  for(const name of names){assert.ok(!inventory.has(name),'duplicate page across workspaces: '+name);inventory.set(name,dept);}
 }
 assert.deepEqual([...inventory.keys()].sort(),Object.keys(pages).filter(x=>enabled||x!=='USD Market').sort(),'every original destination and both direct links remain discoverable');
 // Assert the real target of every item with a click, not only its label.
 for(const [name,dept] of inventory){
  if(process.env.USD_QA_DEBUG==='1')console.log(engine,'navigation:',name);
  await select(p,dept,false);await entry(p,name).click();
  await p.waitForURL(u=>u.pathname+u.search===urls[name]);await selected(p,name);
 }
 return inventory.size;
}
try{
 browser=await playwright[engine].launch(getBrowserLaunchOptions());
 await session(1024,{},async p=>{
  await p.goto(base+'/admin/inbox');await nav(p).waitFor();
  const fullCensus=await checkCensus(p);reports.push({fullCensus});
 });
 for(const width of widths){
  await session(width,{},async(p,{mobile})=>{
   const deep='/admin/cars?carId=synthetic-car';await p.goto(base+deep);
   await p.getByRole('heading',{name:'Автомобиль',exact:true}).first().waitFor();await p.evaluate(()=>document.fonts.ready.then(()=>true));
   const barFit=await p.locator('.topbar').evaluate(el=>{
    const bar=el.getBoundingClientRect();
    const actions=[...el.querySelectorAll('.topbar-actions > *')].filter(n=>getComputedStyle(n).display!=='none'&&n.getBoundingClientRect().width>0);
    return {right:bar.right,spills:actions.filter(n=>n.getBoundingClientRect().right>bar.right+1||n.getBoundingClientRect().left<bar.left-1).map(n=>n.textContent||n.getAttribute('title')),exit:el.querySelector('button[title="Выйти"]')?.getBoundingClientRect().right};
   });
   assert.deepEqual(barFit.spills,[],'topbar actions must stay inside the content pane '+JSON.stringify(barFit));
   assert.ok(barFit.exit<=barFit.right+1,'logout must not be clipped by the sidebar breakpoint');
   await open(p,mobile);
   await selected(p,'Автомобили');await fit(p);
   if([390,1440].includes(width))await p.screenshot({path:join(out,'people-'+width+'.png')});
   if(mobile){
    await p.keyboard.press('Escape');
    await button(p,'Меню').waitFor();
    assert.equal(await button(p,'Меню').getAttribute('aria-expanded'),'false');
    assert.equal(await button(p,'Меню').evaluate(el=>el===document.activeElement),true,'Escape returns focus to opener');
    await open(p,true);await switcher(p).click();
   }else await switcher(p).click();
   await button(nav(p),'Соревнования и судейство').waitFor();await fit(p);
   const count=await nav(p).getByRole('button').count();assert.equal(count,departments.length,'picker shows just the eight directions, not all destinations');
   const metrics=await nav(p).evaluate(el=>({h:el.clientHeight,scroll:el.scrollHeight}));
   if(width!==320)assert.ok(metrics.scroll<=metrics.h+1,'direction picker should fit without scrolling: '+JSON.stringify(metrics));
   await p.screenshot({path:join(out,'directions-'+width+'.png')});
   await button(nav(p),'Рабочий стол').click();assert.equal(p.url(),base+deep);
   if(mobile)await entry(p,'Уведомления').click();
   else{await entry(p,'Уведомления').focus();await p.keyboard.press('Enter');}
   await p.waitForURL(base+'/admin/inbox');
   if(mobile)assert.equal(await button(p,'Меню').getAttribute('aria-expanded'),'false','navigation closes drawer');
   await p.getByRole('heading',{name:'Уведомления',exact:true}).waitFor();await fit(p);
   if(!mobile)assert.ok(await p.evaluate(()=>document.activeElement?.matches('[aria-current="page"],main,main h1,main h2,[role="main"]')),'keyboard navigation keeps focus on the active destination');
   await p.goBack();await p.waitForURL(base+deep);await open(p,mobile);
   await selected(p,'Автомобили');
   if(mobile)await button(p,'Закрыть меню').click();
   await p.goForward();await p.waitForURL(base+'/admin/inbox');await p.getByRole('heading',{name:'Уведомления',exact:true}).waitFor();await open(p,mobile);
   await selected(p,'Уведомления');
   await p.screenshot({path:join(out,'workspace-'+width+'.png')});
   if(mobile){
    await button(p,'Закрыть меню').click();await p.goto(base+'/admin');await open(p,true);
    await button(nav(p),'Система и настройки').waitFor();
   }
   await select(p,'Система и настройки',mobile);await entry(p,'Пользователи и доступы').click();await p.waitForURL(base+'/admin/users');
   await select(p,'Соревнования и судейство',mobile);await entry(p,'День соревнований').click();await p.waitForURL(base+'/admin/event-day');
   await p.goBack();await p.waitForURL(base+'/admin/users');await open(p,mobile);await selected(p,'Пользователи и доступы');
   if(mobile)await button(p,'Закрыть меню').click();
   await p.goForward();await p.waitForURL(base+'/admin/event-day');await open(p,mobile);await selected(p,'День соревнований');
   await select(p,'USD Market',mobile,!mobile);await p.waitForURL(base+'/admin/market');
   if(!mobile){await selected(p,'USD Market');assert.ok(await nav(p).locator('[aria-current="page"]').evaluate(el=>el===document.activeElement),'single-hop shortcut transfers keyboard focus to the selected Market page');}
   if(mobile)assert.equal(await button(p,'Меню').getAttribute('aria-expanded'),'false','single-item direction navigates in one tap and closes drawer');
   reports.push({width,deepLink:true,history:true,drawer:mobile,picker:metrics});
  });
 }
 await session(1440,{market:false,stock:true},async p=>{
  // A stock-only rollout is an admin workspace, not a public storefront.
  await p.goto(base+'/admin');await switcher(p).focus();await p.keyboard.press('Enter');
  const target=button(nav(p),'USD Market');await target.waitFor();
  for(let i=0;i<departments.length&&!await target.evaluate(el=>el===document.activeElement);i++)await p.keyboard.press('Tab');
  assert.ok(await target.evaluate(el=>el===document.activeElement),'Market is reachable by Tab in a stock-only rollout');
  await p.keyboard.press('Enter');await p.waitForURL(base+'/admin/market');await selected(p,'USD Market');
  assert.ok(await nav(p).locator('[aria-current="page"]').evaluate(el=>el===document.activeElement),'keyboard shortcut from dashboard transfers focus inside Market');
 });
 for(const width of [390,1440])await session(width,{},async(p,{mobile})=>{
  const deep=base+'/admin/market?tab=stock';await p.goto(deep);const previous=await p.evaluate(()=>history.length);
  await open(p,mobile);await selected(p,'USD Market');await switcher(p).click();
  await button(nav(p),'USD Market').click();
  if(mobile){await button(p,'Меню').waitFor();await open(p,true);}
  await selected(p,'USD Market');assert.equal(p.url(),deep,'reselecting current direction preserves selected Market tab');
  await entry(p,'USD Market').click();
  if(mobile)await button(p,'Меню').waitFor();
  assert.equal(p.url(),deep,'reselecting current Market page preserves selected tab');
  assert.equal(await p.evaluate(()=>history.length),previous,'reselecting current tab must not add another Back step');
 });
 // Verify restricted menus and a protected direct URL apart from the selection
 // tests. These fixtures assert UI boundary only, not server-side authorization.
 await session(1024,{user:judge,market:false,stock:true},async(p,{api})=>{
  await p.goto(base+'/admin');await p.waitForURL(base+'/admin/participants');await nav(p).waitFor();
  await selected(p,'Участники');await entry(p,'Автомобили').waitFor();assert.equal(await switcher(p).count(),0);
  assert.deepEqual((await nav(p).getByRole('button').allTextContents()).map(s=>s.trim()).filter(s=>Object.hasOwn(pages,s)).sort(),['Автомобили','Участники']);
  await p.goto(base+'/admin/market');await p.getByText('Раздел доступен только ADMIN',{exact:true}).waitFor();
  assert.ok(!api.includes('/market/admin'));assert.equal(await entry(p,'USD Market').count(),0);
 });
 await session(1024,{venue:true},async(p,{api})=>{
  await p.goto(base+'/admin/market');await p.waitForURL(base+'/admin/event-day');await nav(p).waitFor();
  assert.equal(await switcher(p).count(),0);await selected(p,'День соревнований');
  const showing=(await Promise.all(Object.keys(pages).map(async name=>await entry(p,name).isVisible()?name:null))).filter(Boolean);
  assert.deepEqual(showing.sort(),[...lanNames].sort());
  await entry(p,'Автомобили').click();await p.waitForURL(base+'/admin/cars');await selected(p,'Автомобили');
  assert.ok(!api.includes('/market/status')&&!api.includes('/market/admin'));
 });
 await session(1024,{market:false},async(p)=>{
  // Established behavior: don't advertise a disabled pilot in other modules;
  // an admin following its exact internal link can still configure it.
  await p.goto(base+'/admin/inbox');await nav(p).waitFor();await switcher(p).click();
  assert.equal(await button(nav(p),'USD Market').count(),0);
  await p.goto(base+'/admin/market');await nav(p).waitFor();await selected(p,'USD Market');
 });
 reports.push({customRole:true,venueOnly:lanNames.length,marketFlag:true,stockOnly:true,marketTabRestored:true});
 await writeFile(join(out,'report.json'),JSON.stringify({engine,reports},null,2));console.log(JSON.stringify({engine,reports}));
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
