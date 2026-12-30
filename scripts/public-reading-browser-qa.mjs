import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,extname,sep} from 'node:path';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

// Built site, local and synthetic only. A baseline can be supplied for before/after screenshots.
const dist=resolve(process.env.USD_READING_BUILD??'frontend/dist');
const baseline=process.env.USD_READING_BASELINE==='1';
const knowledgeLabel=baseline?'USD Wiki':'База знаний';
const out=process.env.USD_READING_SCREENSHOTS;
const engine=process.env.USD_BROWSER_ENGINE??'chromium';
const {[engine]:type}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(dist,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
  if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();
  const file=extname(path)?path:resolve(dist,'index.html');
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream'}).end(bytes);
 }catch{res.writeHead(404).end()}
});
const athlete={id:'pilot',firstName:'Андрей',lastName:'Тестовый',city:'Тюмень',cars:[],registrations:[]};
const car={id:'fixture-car',brand:'Lada',model:'Веста',participant:athlete,configurations:[]};
const story={id:'fixture-story',title:'Как мы построили повседневную систему',publishedAt:'2026-12-11T12:00:00Z',description:'Сборка акустики: настройка, питание и установка.',car};
const entry={...story,body:'Длинная тестовая запись о подготовке автомобиля к соревнованиям.'};
const article={id:'fixture-wiki',isPublished:true,publishedAt:'2026-12-10T00:00:00Z',title:'Выбор кабеля для питания усилителя',excerpt:'Как определить безопасное сечение.',body:'Тестовая инструкция.',wiki:{topic:'INSTALLATION',author:'Алексей Тестовый',reviewedOn:'2026-12-10',sources:[{href:'https://example.test/guide',label:'Руководство'}]}};
const news={id:'fixture-news',title:'Подготовка к новому сезону USD',excerpt:'Официальные новости чемпионата.',body:'Тестовое сообщение редакции.'};
const b=await type.launch(getBrowserLaunchOptions());
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
if(out)await mkdir(out,{recursive:true});
try{
 for(const width of (process.env.USD_READING_WIDTHS||'320,375,390,430,768,1024,1440,1920').split(',').map(Number)){
  const c=await b.newContext({viewport:{width,height:width<600?844:920},reducedMotion:'reduce',serviceWorkers:'block',...(out&&width===390&&!baseline?{recordVideo:{dir:out,size:{width:390,height:844}}}:{})});
  await c.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
  let signedIn=false,feedEnabled=true,wikiEnabled=true,feedFailure=false,feedEmpty=false,wikiFailure=false,menuNewsHidden=false,catalogOnlyOff=false;const calls=[];
  const user={id:'fixture-account',email:'account@example.invalid',role:'PARTICIPANT',participantId:athlete.id};
  await c.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   const p=url.pathname;calls.push(p);const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':route.request().headers()['access-control-request-headers']??'content-type,authorization'}});
   if(p==='/auth/refresh')return signedIn?route.fulfill({headers,json:{accessToken:'synthetic-fixture',user}}):route.fulfill({headers,status:401,json:{}});
   if(p==='/auth/me')return route.fulfill({headers,json:user});
   if(p.endsWith('/follow'))return route.fulfill({headers,json:{following:route.request().method()==='PUT'}});
   if(p==='/garage-journal/public/feed'&&feedFailure)return route.fulfill({headers,status:503,json:{}});
   if(route.request().method()!=='GET')return route.abort();
   let data=[];
   if(p==='/site-settings/public'&&wikiFailure)return route.fulfill({status:503,headers,json:{}});
   if(p==='/site-settings/public')data={settings:{features:{wiki:wikiEnabled,communityFollows:true},homepage:{blocks:[]},branding:{},...(menuNewsHidden?{navigation:{items:[{id:'home',path:'/',label:'Главная',enabled:true,sortOrder:0},{id:'news',path:'/news',label:'Новости',enabled:false,sortOrder:1}]}}:{}),news:[news,article,{...article,id:'hidden-article',title:'Скрытый материал',isPublished:false}],partners:[],legal:{}}};
   else if(p==='/wiki/public')data={enabled:wikiEnabled&&!(catalogOnlyOff&&url.searchParams.get('topic')==='INSTALLATION'),items:[],hasMore:false};
   else if(p==='/wiki/me')data={enabled:wikiEnabled,canWrite:wikiEnabled,items:[{id:'12345678-aaaa-4bbb-8ccc-123456789012',state:'DRAFT',draft:{title:'Личный черновик автора'}}],hasMore:false};
   else if(p==='/wiki/forum/categories')data={items:[{id:'one',slug:'installation',title:'Установка',description:'Практические вопросы',threads:0}]};
   else if(p==='/wiki/forum/threads')data={items:[],hasMore:false,page:0};
   else if(p==='/cars/fixture-car')data=car;
   else if(p==='/participants/pilot')data=athlete;
   else if(p==='/garage-journal/public/feed'||p==='/garage-journal/feed/following')data={enabled:feedEnabled,items:feedEnabled&&!feedEmpty?[story]:[],hasMore:!url.searchParams.get('page')||url.searchParams.get('page')==='0'};
   else if(p==='/garage-journal/cars/fixture-car/public'||p==='/garage-journal/cars/fixture-car/public/fixture-story')data={enabled:feedEnabled,items:[entry],hasMore:false};
   else if(p.endsWith('/discussion')||p.endsWith('/discussion/me'))data={enabled:true,items:[],likes:0};
   else if(p.includes('/garage-journal/'))data={enabled:feedEnabled,items:[],hasMore:false};
   return route.fulfill({headers,json:data});
  });
  const page=await c.newPage();page.setDefaultTimeout(7500);
  const errors=[],pendingApi=new Set(),recentApi=[];
  let lastApi=Date.now();
  const apiEvent=(kind,request)=>{
   if(!isCandidateApiRequest(new URL(request.url())))return;
   lastApi=Date.now();
   if(kind==='start')pendingApi.add(request);else pendingApi.delete(request);
   recentApi.push({kind,url:new URL(request.url()).pathname+new URL(request.url()).search,method:request.method(),failure:request.failure()?.errorText??null,page:new URL(page.url()).pathname});
   if(recentApi.length>36)recentApi.shift();
  };
  page.on('request',req=>apiEvent('start',req));
  page.on('requestfinished',req=>apiEvent('finished',req));
  page.on('requestfailed',req=>apiEvent('failed',req));
  page.on('pageerror',err=>{errors.push(err.message);console.error('READER_PAGE_ERROR',JSON.stringify({page:page.url(),message:err.message,recentApi}));});
  // Playwright's load-state can belong to the already-idle document, even
  // after a fresh SPA effect just started the two-step publication fetch.
  // Wait for the actual synthetic API requests to settle before tearing down
  // the document in WebKit. Keep every pageerror assertion unchanged.
  const apiQuiet=async()=>{
   const started=Date.now(),deadline=started+7500;
   while(Date.now()<deadline){
    if(!pendingApi.size&&Date.now()-Math.max(started,lastApi)>=180)return;
    await page.waitForTimeout(50);
   }
   throw new Error('Public reader API did not settle: '+JSON.stringify(recentApi));
  };
  const navigate=async(...args)=>{await page.waitForLoadState('networkidle');await apiQuiet();return page.goto(...args)};
  const inspect=async(loc,slug)=>{
   const boxes=await loc.evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return [Math.round(r.height),Math.round(r.width),r.left,r.right]}));
   assert.ok(boxes.length>0,slug+' missing controls');
   if(!baseline){for(const [h,w,left,right] of boxes){assert.ok(h>=44&&w>=44,slug+' small target '+[h,w]);assert.ok(left>=0&&right<=width+1,slug+' clipped: '+[left,right,width]);}
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page overflow '+slug);}
   if(out){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(out,engine+'-'+width+'-'+slug+'.png')});}
  };
  const nav=page.getByRole('navigation',{name:'Ленты USD'}),topics=page.getByRole('navigation',{name:'Темы базы знаний'}),filters=page.getByRole('navigation',{name:'Показать бортжурналы'});
  const compactTopics=!baseline&&width<=600,topicSelect=page.getByRole('combobox',{name:'Тема',exact:true}),topicControl=compactTopics?topicSelect:topics;
  const selected=async(locator,name)=>{
   await locator.getByRole('link',{name,exact:true}).waitFor();
   assert.equal(await locator.locator('[aria-current=page]').count(),1);
   assert.equal(await locator.getByRole('link',{name,exact:true}).getAttribute('aria-current'),'page');
   if(!baseline){assert.equal(await locator.locator('.u-primary').count(),0);
    assert.equal(await locator.locator('[aria-current=page]').evaluate(el=>getComputedStyle(el).backgroundImage),'none');}
  };
  await navigate(base+'/news');
  const accept=page.getByRole('button',{name:'Только необходимые',exact:true});if(await accept.isVisible())await accept.click();
  await nav.getByRole('link',{name:'Бортжурналы'}).waitFor();
  await selected(nav,'Новости USD');if(!baseline)await page.getByRole('heading',{name:'Новости USD',exact:true,level:1}).waitFor();await page.locator('.p-news-card').waitFor();
  await inspect(nav.locator('a'),'official');
  await nav.getByRole('link',{name:'Бортжурналы'}).click();await page.locator('.garage-news-card').waitFor();
  await selected(nav,'Бортжурналы');await selected(filters,'Все статьи');if(!baseline)await page.getByRole('heading',{name:'Бортжурналы USD',exact:true,level:1}).waitFor();
  await inspect(page.locator('.garage-news-tabs a,.garage-feed-filter a,.garage-news-card a'),'feed');
  await filters.getByRole('link',{name:'Мои подписки'}).click();await selected(filters,'Мои подписки');
  const signIn=page.locator('.garage-feed-empty a');
  await signIn.waitFor();
  assert.equal(new URL(await signIn.getAttribute('href'),base).searchParams.get('next'),'/news?feed=garage&view=following');
  await inspect(page.locator('.garage-news-tabs a,.garage-feed-filter a,.garage-feed-empty a'),'guest-subscriptions');
  if(baseline){await nav.getByRole('link',{name:knowledgeLabel}).click();await selected(nav,knowledgeLabel)}else{
   assert.equal(await nav.getByRole('link',{name:knowledgeLabel}).count(),0,'knowledge base is not a news tab');
   await page.getByRole('button',{name:'Открыть меню',exact:true}).focus();await page.keyboard.press('Enter');
   const link=page.getByRole('navigation',{name:'Основная навигация'}).getByRole('link',{name:knowledgeLabel,exact:true});
   assert.equal(await link.getAttribute('href'),'/wiki');await link.click();await page.waitForURL(base+'/wiki');
   assert.equal(await nav.count(),0,'standalone knowledge base never mounts feed tabs');
   assert.equal(await page.locator('.public-page-kicker').count(),0);
  }
  if(compactTopics){await topicSelect.waitFor();assert.equal(await topicSelect.inputValue(),'');}else await selected(topics,'Все темы');if(!baseline)await page.getByRole('heading',{name:'База знаний USD',exact:true,level:1}).waitFor();
  await inspect(page.locator('.garage-news-tabs a,.usd-wiki-topics a:visible,.usd-wiki-topic-select select:visible'),'wiki');
  if(!baseline){
   await page.getByRole('link',{name:'Форум',exact:true}).click();await page.waitForURL(base+'/wiki?view=forum');await page.locator('.usd-wiki-hub').waitFor();
   assert.equal(await nav.count(),0);await inspect(page.locator('.usd-wiki-main-tabs a'),'forum');
   await page.getByRole('link',{name:'Статьи',exact:true}).click();await page.waitForURL(base+'/wiki');await page.getByText(article.title,{exact:true}).waitFor();
   await navigate(base+'/news?feed=wiki&topic=INSTALLATION',{waitUntil:'domcontentloaded'});await page.waitForURL(base+'/wiki?topic=INSTALLATION');await page.getByText(article.title,{exact:true}).waitFor();
   await navigate(base+'/news/fixture-wiki',{waitUntil:'domcontentloaded'});await page.waitForURL(base+'/wiki/fixture-wiki');await page.getByRole('heading',{name:article.title,exact:true}).waitFor();
   assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),base+'/wiki/fixture-wiki');
   await page.getByRole('link',{name:'К базе знаний',exact:true}).click();await page.waitForURL(base+'/wiki');await page.getByText(article.title,{exact:true}).waitFor();
   await navigate(base+'/news/fixture-news?feed=wiki');await page.getByRole('heading',{name:news.title,exact:true,level:1}).waitFor();assert.equal(await page.getByRole('heading',{name:'База знаний USD',exact:true}).count(),0);
   await navigate(base+'/wiki');await page.getByText(article.title,{exact:true}).waitFor();
  }
  if(compactTopics){await topicSelect.selectOption('INSTALLATION');assert.equal(await topicSelect.inputValue(),'INSTALLATION');}else {await topics.getByRole('link',{name:'Установка'}).click();await selected(topics,'Установка');}
  const search=page.getByRole('searchbox',{name:'Поиск по базе знаний'});
  await search.fill('Алексей');await page.getByText(article.title,{exact:true}).waitFor();
  await search.fill('нет совпадений');await page.getByRole('heading',{name:'Не нашли материалов по этому запросу'}).waitFor();
  if(baseline)await search.fill('');else {await page.getByRole('link',{name:'Сбросить фильтры',exact:true}).click();if(compactTopics)assert.equal(await topicSelect.inputValue(),'');else await selected(topics,'Все темы');assert.equal(await search.inputValue(),'');}
  await page.getByText(article.title,{exact:true}).waitFor();
  assert.equal(await page.getByText('Скрытый материал',{exact:true}).count(),0);
  if(!baseline&&width===390){
   await search.focus();await page.keyboard.press('Tab');
   assert.ok(await topicSelect.evaluate(e=>e===document.activeElement),'mobile topic select must follow search in keyboard order');
   await page.evaluate(()=>document.activeElement.blur());
  }
  await navigate(base+'/news?feed=garage&page=1');await page.locator('.garage-news-card').waitFor();
  const link=page.locator('.garage-news-card h3 a');
  assert.match(await link.getAttribute('href'),/journal=fixture-story&source=garage&feedPage=1/);
  await link.click();await page.getByRole('heading',{name:story.title,exact:true}).waitFor();
  const back=page.getByRole('link',{name:'В ленту бортжурналов',exact:true});
  assert.equal(await back.getAttribute('href'),'/news?feed=garage&page=1');await back.click();await page.locator('.garage-news-card').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('page'),'1');
  if(width===390&&!baseline){
   await navigate(base+'/cars/fixture-car?view=journal');await page.locator('.public-garage-journal article').waitFor();
   await inspect(page.locator('.public-garage-journal article a'),'car-journal');
   await navigate(base+'/news?feed=garage');await page.locator('.garage-news-card').waitFor();
   let permit,seen,served;const delayed=new Promise(resolve=>{permit=resolve});
   const requested=new Promise(resolve=>{seen=resolve}),fulfilled=new Promise(resolve=>{served=resolve});
   await filters.getByRole('link',{name:'Мои подписки'}).click();await signIn.waitFor();
   const delayedPattern='https://api.usd-russia.ru/garage-journal/public/feed?*';
   const network=async route=>{seen();await delayed;await route.fulfill({headers:{'access-control-allow-origin':base,'access-control-allow-credentials':'true'},json:{enabled:true,items:[story],hasMore:false}});served()};
   await page.route(delayedPattern,network);
   await nav.getByRole('link',{name:'Новости USD',exact:true}).click();await requested;
   assert.equal(await nav.getByRole('link',{name:'Бортжурналы'}).count(),1,'confirmed feed navigation does not jump away while changing editions');
   permit();await fulfilled;await page.unroute(delayedPattern,network);
   // Disabled feature and an empty / failed feed must not render stale published content.
   feedEmpty=true;await navigate(base+'/news?feed=garage');await page.getByText('Опубликованных статей пока нет.',{exact:true}).waitFor();
   assert.equal(await page.locator('.garage-news-card').count(),0);
   feedFailure=true;await apiQuiet();await page.reload();// wait for the real error, not timing
   const retry=page.getByRole('button',{name:'Повторить',exact:true});await retry.waitFor();
   feedFailure=false;feedEmpty=false;await retry.click();await page.locator('.garage-news-card').waitFor();
   // Change the feature while the published reader is mounted, with no reload.
   await navigate(base+'/wiki/fixture-wiki');await page.getByRole('heading',{name:article.title,exact:true}).waitFor();
   wikiEnabled=false;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await page.getByText('База знаний пока недоступна',{exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:article.title,exact:true}).count(),0);
   wikiEnabled=true;wikiFailure=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await page.getByText('Не удалось проверить доступность базы знаний.',{exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:article.title,exact:true}).count(),0);
   wikiFailure=false;await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();await page.getByRole('heading',{name:article.title,exact:true}).waitFor();
   wikiEnabled=false;await page.evaluate(()=>{const e=new Event('pageshow');Object.defineProperty(e,'persisted',{value:true});window.dispatchEvent(e)});await page.getByText('База знаний пока недоступна',{exact:true}).waitFor();
   wikiEnabled=true;menuNewsHidden=true;await navigate(base+'/');await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
   const menu=page.getByRole('navigation',{name:'Основная навигация'});const standalone=menu.getByRole('link',{name:knowledgeLabel,exact:true});await standalone.waitFor();assert.equal(await menu.getByRole('link',{name:'Новости',exact:true}).count(),0);await standalone.click();await page.waitForURL(base+'/wiki');
   await page.getByText(article.title,{exact:true}).waitFor();menuNewsHidden=false;
   catalogOnlyOff=true;await navigate(base+'/wiki?topic=INSTALLATION');await page.getByText('База знаний пока недоступна',{exact:true}).waitFor();assert.equal(await page.getByText(article.title,{exact:true}).count(),0);
   catalogOnlyOff=false;
   feedEnabled=false;wikiEnabled=false;const beforeDisabled=calls.length;await navigate(base+'/wiki');await page.getByText('База знаний пока недоступна',{exact:true}).waitFor();
   assert.equal(await page.locator('.usd-wiki-hub').count(),0);assert.ok(!calls.slice(beforeDisabled).some(p=>p.startsWith('/wiki/')));
   assert.equal(await page.locator('meta[name=robots]').getAttribute('content'),'noindex, nofollow');
   await page.getByRole('button',{name:'Открыть меню',exact:true}).click();assert.equal(await page.getByRole('navigation',{name:'Основная навигация'}).getByRole('link',{name:knowledgeLabel,exact:true}).count(),0);
   await navigate(base+'/wiki/fixture-wiki');await page.getByText('База знаний пока недоступна',{exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:article.title,exact:true}).count(),0);
   await navigate(base+'/news');await nav.waitFor();await page.locator('.p-news-card').waitFor();
   await nav.getByRole('link',{name:'Бортжурналы'}).waitFor({state:'hidden'});assert.equal(await nav.getByRole('link',{name:'Бортжурналы'}).count(),0);assert.equal(await nav.getByRole('link',{name:knowledgeLabel}).count(),0);
   await navigate(base+'/news?feed=garage');await page.getByText('Бортжурналы пока недоступны.',{exact:true}).waitFor();
   assert.equal(await page.locator('.garage-news-card').count(),0);
   signedIn=true;wikiEnabled=true;await navigate(base+'/wiki?view=write');await page.getByText('Личный черновик автора',{exact:true}).waitFor();
   wikiEnabled=false;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.getByText('Личный черновик автора',{exact:true}).waitFor();
   await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent?.trim()==='Новая статья'&&b.disabled));await page.getByText('Личный черновик автора',{exact:true}).waitFor();
   assert.equal(await page.locator('.usd-wiki-author').count(),1);
   feedEnabled=true;wikiEnabled=true;await navigate(base+'/news?feed=garage&view=following');
   await page.locator('.garage-news-card').waitFor();await selected(filters,'Мои подписки');assert.equal(await signIn.count(),0);
   await page.getByRole('button',{name:'Машины в подписках'}).click();await page.getByText('Пока нет открытых машин в подписках.').waitFor();
   await page.locator('.garage-news-card h3 a').first().click();await page.getByRole('heading',{name:story.title,exact:true}).waitFor();
   await page.getByRole('link',{name:'К подпискам',exact:true}).click();
   await page.waitForURL(base+'/news?feed=garage&view=following');
  }
  if(!baseline){for(const [route,title] of [['/privacy','Политика обработки персональных данных'],['/stages','Этапы чемпионата']]){
   await navigate(base+route);await page.getByRole('heading',{name:title,level:1,exact:true}).waitFor();assert.equal(await page.locator('.public-page-kicker').count(),0);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(out)await page.screenshot({path:resolve(out,engine+'-'+width+'-'+route.slice(1)+'.png')});
  }}
  await apiQuiet();
  assert.deepEqual(errors,[]);
  console.log(engine,width,'official news / garage feed / subscriptions / wiki / reader return: OK');
  const video=page.video();await c.close();if(video&&out){await video.saveAs(resolve(out,engine+'-390-standalone-wiki.webm'));await video.delete();}
 }
}finally{await b.close();await new Promise(r=>server.close(r))}
