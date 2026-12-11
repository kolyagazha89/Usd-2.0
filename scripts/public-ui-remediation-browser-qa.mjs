import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve, extname, sep} from 'node:path';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';

// Run against the built frontend. All intercepted responses are synthetic.
const require = createRequire(resolve(process.env.USD_BROWSER_TOOLING ?? 'node_modules', 'package.json'));
const {chromium, devices} = require('playwright');
// Serve only the built candidate; this regression suite never needs a deployed site.
const dist=resolve('frontend/dist');
const contentTypes={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff':'font/woff','.woff2':'font/woff2'};
const server=process.env.USD_QA_BASE?null:createServer(async(req,res)=>{
 try {
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  const file=resolve(dist,'.'+decodeURIComponent(pathname));
  if(file!==dist&&!file.startsWith(dist+sep)){res.writeHead(403).end();return;}
  let body,mime;
  try {body=await readFile(file);mime=contentTypes[extname(file)]??'application/octet-stream';}
  catch {if(extname(file)){res.writeHead(404).end();return;}body=await readFile(resolve(dist,'index.html'));mime=contentTypes['.html'];}
  res.writeHead(200,{'Content-Type':mime}).end(body);
 } catch {res.writeHead(500).end();}
});
if(server)await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base = process.env.USD_QA_BASE ?? 'http://127.0.0.1:'+server.address().port;
const stage = {id:'public-stage-fixture',name:'Аудит этапа USD',status:'COMPLETED',date:'2026-09-10',season:{year:2026},resultsPublishedAt:'2026-09-10'};
const calendarStages=Array.from({length:25},(_,i)=>({...stage,id:i===0?stage.id:'calendar-'+i,name:i===24?'Уникальный этап поиска':'Аудит этапа '+i}));
const publicPerson = {id:'public-athlete',lastName:'Синтетический',firstName:'Спортсмен ДлинноеИмя',publicProfileAvailable:true,isPublic:true};
const privatePerson = {id:'closed-athlete',lastName:'Архивный',firstName:'Спортсмен',isPublic:true};
const classRow = {id:'fixture-class',name:'Limited 2.0',direction:{name:'SPL'},unit:'DB'};
const rows = [publicPerson, privatePerson].map((participant, i) => ({
  id:'result-'+i,value:150-i,place:i+1,unit:'DB',registrationClass:{class:classRow},
  registration:{participant,stage},
}));
const record = {id:'fixture-record',class:classRow,value:160,stage,participant:privatePerson};
const people = Array.from({length:25}, (_,i)=>({ ...publicPerson, id:i===0?publicPerson.id:'athlete-'+i, cars:[] }));
let offline = false;
let holdSettings;
let holdCalendar;
let recordsFailed = false;
let calendarFailed = false;
const calendarCalls=[];
const calls = [];
let browser;
try {
 browser=await chromium.launch({executablePath:process.env.USD_CHROMIUM_PATH, args:['--no-sandbox']});
 const context = await browser.newContext({...devices['iPhone 13'], serviceWorkers:'block', reducedMotion:'reduce'});
 await context.route('**/*',async route=>{
  const request = route.request();
  const url = new URL(request.url());
  if (!['GET','HEAD','OPTIONS'].includes(request.method())) return route.abort();
  const apiPath=url.pathname.replace(/^\/api\//,'/');
  const isApi = url.hostname==='api.usd-russia.ru'||url.pathname.startsWith('/api/');
  if (!isApi) return url.origin===new URL(base).origin?route.continue():route.abort();
  calls.push(apiPath);
  let body = [];
  let status = 200;
  if (apiPath==='/site-settings/public') {
    if(holdSettings) await holdSettings;
    body = {settings:{liveResults:{enabled:true,stageId:stage.id,refreshSeconds:5},homepage:{showLiveResults:true}}};
  } else if (apiPath==='/stages/public'&&url.searchParams.get('view')==='calendar') {
    calendarCalls.push(Object.fromEntries(url.searchParams));
    if(holdCalendar)await holdCalendar;
    const query=url.searchParams.get('q')??'',cursor=url.searchParams.get('cursor')??'';
    const filtered=calendarStages.filter(row=>row.name.toLowerCase().includes(query.toLowerCase()));
    const start=cursor?filtered.findIndex(row=>row.id===cursor)+1:0;
    const data=filtered.slice(start,start+12);
    body={data,nextCursor:filtered.length>start+12?data.at(-1).id:null,seasons:[2026]};
    if(calendarFailed)status=503;
  } else if (apiPath==='/stages/public') body=[stage];
  else if (apiPath==='/stages/public/'+stage.id) body=stage;
  else if (apiPath.startsWith('/results/stage/')) { body=rows; if(offline)status=503; }
  else if (apiPath==='/records/current') { body=[record]; if(recordsFailed)status=503; }
  else if (apiPath==='/participants/directory') {
    const cursor=url.searchParams.get('cursor');
    body=cursor?{data:people.slice(24),nextCursor:null}:{data:people.slice(0,24),nextCursor:people[23].id};
  } else if (apiPath==='/participants/'+publicPerson.id) body={...publicPerson,cars:[],registrations:[]};
  else if (apiPath.startsWith('/media/')) return route.abort();
  await route.fulfill({status, json:body, headers:{'access-control-allow-origin':new URL(base).origin,'access-control-allow-credentials':'true'}});
 });
 const page = await context.newPage();
 const errors = [];
 page.on('pageerror',error=>errors.push(error.message));
 let resolveSettings;
 holdSettings=new Promise(resolve=>{resolveSettings=resolve});
 await page.goto(base,{waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{level:1}).waitFor();
 assert.ok(await page.getByRole('link',{name:'Календарь этапов',exact:true}).isVisible());
 const accept=page.getByRole('button',{name:'Только необходимые',exact:true});
 if(await accept.isVisible())await accept.click();
 resolveSettings();
 holdSettings=undefined;
 await page.locator('.public-live-freshness time').waitFor();
 offline=true;
 await page.locator('.public-live-freshness').getByText('Показаны данные последней успешной загрузки.').waitFor({timeout:15000});
 assert.ok(await page.locator('[data-home-block="live-results"]').getByText('Архивный Спортсмен',{exact:true}).count());
 offline=false;
 await page.locator('.public-live-freshness').getByRole('button',{name:'Повторить загрузку'}).click();
 await page.locator('.public-live-freshness [role="status"]').waitFor({state:'hidden'});
 // Skeleton articles deliberately share the layout classes of real cards.
 // Test the pending state separately, then count only actual stage cards.
 let releaseCalendar;
 holdCalendar=new Promise(resolve=>{releaseCalendar=resolve});
 await page.goto(base+'/stages',{waitUntil:'domcontentloaded'});
 const stageSkeleton=page.getByRole('status',{name:'Загружаем этапы'});
 const stageCards=page.locator('.public-stage-card:has(h2)');
 try {
  await stageSkeleton.waitFor({state:'visible'});
  assert.equal(await stageCards.count(),0,'loading placeholders must never count as stages');
  assert.equal(await stageSkeleton.locator('.public-stage-card').count(),4,'loading geometry remains present');
 } finally {releaseCalendar();holdCalendar=undefined;}
 await stageSkeleton.waitFor({state:'detached'});
 await stageCards.first().waitFor();
 assert.equal(await stageCards.count(),12,'calendar must initially show a bounded server page');
 assert.equal(calendarCalls.at(-1).cursor,'');
 await page.getByRole('button',{name:'Показать ещё этапы'}).click();
 await stageCards.nth(23).waitFor();
 await stageSkeleton.waitFor({state:'detached'});
 assert.equal(await stageCards.count(),24,'second page appends exactly twelve real stages');
 assert.equal(calendarCalls.at(-1).cursor,'calendar-11');
 const secondPageTitles=await stageCards.locator('h2').allTextContents();
 assert.equal(new Set(secondPageTitles).size,24,'no duplicate stages after paging');
 await page.getByRole('button',{name:'Показать ещё этапы'}).click();
 await stageCards.nth(24).waitFor();
 await stageSkeleton.waitFor({state:'detached'});
 assert.equal(await stageCards.count(),25,'last page contains the final stage');
 assert.equal(await page.getByRole('button',{name:'Показать ещё этапы'}).count(),0,'no load-more after final page');
 await page.getByRole('searchbox',{name:'Поиск этапа'}).fill('Уникальный');
 await page.getByRole('heading',{name:'Уникальный этап поиска'}).waitFor();
 await stageSkeleton.waitFor({state:'detached'});
 assert.equal(await stageCards.count(),1);
 assert.equal(calendarCalls.at(-1).cursor,'');
 assert.equal(calendarCalls.at(-1).q,'Уникальный');
 assert.equal(new URL(page.url()).searchParams.get('stageQuery'),'Уникальный');
 calendarFailed=true;
 await page.getByRole('searchbox',{name:'Поиск этапа'}).fill('Аудит');
 await page.getByText('Не удалось загрузить этапы.',{exact:true}).waitFor();
 calendarFailed=false;
 await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
 await stageCards.nth(11).waitFor();
 await stageSkeleton.waitFor({state:'detached'});
 assert.equal(await stageCards.count(),12);
 const stageFilters=page.locator('.usd-discovery-controls .usd-discovery-filters');
 assert.equal(await stageFilters.evaluate(el=>getComputedStyle(el).display),'grid','guest calendar loads its mobile discovery styles without visiting the cabinet');
 assert.equal(await stageFilters.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2,'mobile public filter grid has two columns');
 const toggle=page.getByRole('button',{name:'Открыть меню',exact:true});
 await toggle.click();
 assert.equal(await page.locator('#public-content').evaluate(element=>element.inert),true);
 await page.keyboard.press('Escape');
 assert.equal(await toggle.evaluate(el=>document.activeElement===el),true);
 assert.equal(await page.locator('#public-content').evaluate(element=>element.inert),false);
 assert.equal(await page.locator('.public-stage-card[role="link"]').count(),0);
 await page.goto(base+'/results?stageId='+stage.id);
 await page.locator('.public-result-card:not(.usd-skeleton *)').first().waitFor();
 assert.ok(await page.locator('a[href="/participants/public-athlete"]').count());
 assert.equal(await page.locator('a[href="/participants/closed-athlete"]').count(),0);
 await page.getByRole('textbox',{name:'Поиск по измерениям'}).fill('архивный');
 await page.waitForURL(url=>url.searchParams.get('q')==='архивный');
 recordsFailed=true;
 await page.goto(base+'/records');
 await page.getByText('Не удалось загрузить рекорды.',{exact:true}).waitFor();
 assert.equal(await page.getByText('Рекорды пока не опубликованы.',{exact:true}).count(),0);
 recordsFailed=false;
 await page.getByRole('button',{name:'Повторить загрузку'}).click();
 await page.locator('.public-record-card:not(.usd-skeleton *)').first().waitFor();
 assert.equal(await page.locator('a[href="/participants/closed-athlete"]').count(),0);
 await page.goto(base+'/participants');
 const athleteCards=page.locator('a.ath-card[href]');
 await athleteCards.first().waitFor();
 assert.equal(await athleteCards.count(),24);
 await page.getByRole('button',{name:'Показать ещё участников'}).click();
 await athleteCards.nth(24).waitFor();
 assert.equal(await athleteCards.count(),25);
 assert.equal(calls.includes('/participants'),false);
 await page.goto(base+'/participants/public-athlete');
 await page.locator('.ath-profile-info h1').waitFor();
 for (const width of [320,375,390,430,768,1024,1280,1440,1920,2560]) {
  await page.setViewportSize({width,height:900});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'profile overflow '+width);
  const identity=await page.locator('.ath-profile-info .ath-identity').boundingBox();
  assert.ok(identity.width>=120,'profile identity must have room at '+width);
 }
 assert.deepEqual(errors,[]);
 console.log('Passed: delayed settings, LIVE stale/retry, inert menu, published links, URL filters, records retry, cursor pagination, Passport reflow.');
} finally { if(browser)await browser.close(); if(server)await new Promise(resolve=>server.close(resolve)); }
