import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-central-measurement-review-qa'),enabled=process.env.USD_QA_NATIONAL_MEASUREMENT_REVIEW_UI==='1';await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch(getBrowserLaunchOptions());
const admin={id:'synthetic-admin',email:'qa@example.invalid',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',emailVerifiedAt:'2026-01-01',customRoleId:null,customRole:null};
const endpoint='/competition-contexts/admin/national-measurements',route='/admin/national-measurements',scope={countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by'};
const flags={capability:'CENTRAL_PRIVATE_MEASUREMENT_REVIEW_READ_V1',snapshotOnly:true,canPromote:false,reviewDecisionAuthorized:false,resultWriteAuthorized:false,recordWriteAuthorized:false,rankingAuthorized:false,publicationAuthorized:false,financialAuthority:false,globalAuthority:false,externalNotificationDelivered:false};
const season={id:'season-by',seriesCode:scope.seriesCode,year:2027,name:'Сезон Беларуси',status:'ACTIVE',isActive:true,stageCount:2};
const stage={id:scope.stageId,seasonId:season.id,seriesCode:scope.seriesCode,stageNumber:1,name:'Минский этап',city:'Минск',date:'2027-05-10T12:00:00.000Z',hostCountryCode:'BY',status:'PUBLISHED',registrationOpen:true,kind:'REGULAR',isActiveFinal:false,schedule:null};
const row={operationId:'00000000-0000-4000-8000-000000000001',receiptDigest:'a'.repeat(64),createdAt:'2026-12-30T12:00:00.000Z',evidenceStatus:'EVIDENCE_CONSISTENT_SNAPSHOT',blockers:[],className:'SPL',stickerNumber:12,value:'145.125',unit:'DB'};
const hold={...row,evidenceStatus:'HOLD',blockers:['CURRENT_CONSENT_REQUIRED','HISTORICAL_AUTHORITY_ERASED'],className:null,stickerNumber:null,value:null,unit:null};
const second={...hold,operationId:'00000000-0000-4000-8000-000000000002',receiptDigest:'b'.repeat(64),createdAt:'2026-12-30T11:00:00.000Z',blockers:['REVIEW_COUNTRY_POLICY_MISSING']};
async function captureTop(page,file){
 await page.evaluate(()=>{window.scrollTo({top:0,behavior:'instant'});for(const element of document.querySelectorAll('.main,main.content'))element.scrollTo({top:0,behavior:'instant'});});
 await page.waitForFunction(()=>{const containers=[document.scrollingElement,...document.querySelectorAll('.main,main.content')].filter(Boolean);if(window.scrollY>1||containers.some(el=>el.scrollTop>1)){window.scrollTo({top:0,behavior:'instant'});for(const element of containers)element.scrollTo({top:0,behavior:'instant'});return false;}const top=document.querySelector('.topbar'),heading=document.querySelector('.page-heading h1'),intro=document.querySelector('.mr-intro'),button=intro?.querySelector('button');if(!top||!heading||!intro||!button)return false;const t=top.getBoundingClientRect(),h=heading.getBoundingClientRect(),i=intro.getBoundingClientRect(),a=button.getBoundingClientRect(),lines=[...button.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE&&n.textContent?.trim()).map(n=>{const range=document.createRange();range.selectNodeContents(n);return [...range.getClientRects()].filter(r=>r.width>0).length});return Math.abs(t.top)<=1&&h.top>=t.bottom-1&&h.right<=innerWidth+1&&a.left>=i.left-1&&a.right<=i.right+1&&a.top>=i.top-1&&a.bottom<=i.bottom+1&&a.width>=125&&(innerWidth>680||a.height>=43.5)&&button.scrollWidth<=button.clientWidth+1&&lines.length>0&&lines.every(n=>n===1);},null,{timeout:4000});
 await page.screenshot({path:file,fullPage:true});
}
async function run(width){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',serviceWorkers:'block'});await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 const reads=[],unexpected=[],errors=[];let redacted=false,wrong=false;
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});if(p==='/auth/refresh')return json({accessToken:'synthetic',user:admin});if(p==='/auth/me')return json(admin);
  if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
  if(p==='/market/status')return json({enabled:false});if(p==='/admin/inbox/summary')return json({unread:0});
  if(p==='/competition-contexts/admin/catalog'){reads.push(p);return json({version:1,capability:'DRAFT_ADMIN_ONLY',countries:[{countryCode:'BY',seriesCode:'USD_BY',seriesName:'USD Беларусь',countryEnabled:true,seriesEnabled:true},{countryCode:'RU',seriesCode:'RU',seriesName:'USD Россия',countryEnabled:true,seriesEnabled:true},{countryCode:'KZ',seriesCode:'USD_KZ',seriesName:'USD Казахстан',countryEnabled:false,seriesEnabled:false}],internationalSeries:[{code:'INT',name:'Международный'}]})}
  if(p==='/competition-contexts/admin/seasons/catalog'){reads.push(p);assert.equal(u.searchParams.get('seriesCode'),'USD_BY');return json({version:1,capability:'READ_ONLY_SEASON_CATALOG',readOnly:true,series:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY'},items:[season],pagination:{page:1,limit:30,total:1,pages:1}})}
  if(p==='/competition-contexts/admin/stages/catalog'){reads.push(p);assert.equal(u.searchParams.get('seriesCode'),'USD_BY');assert.equal(u.searchParams.get('seasonId'),season.id);return json({version:1,capability:'READ_ONLY_STAGE_CATALOG',readOnly:true,series:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY'},season:{id:season.id,year:season.year,seriesCode:'USD_BY'},items:[stage,{...stage,id:'wrong-host',name:'Не тот хозяин',stageNumber:2,hostCountryCode:'RU'}],pagination:{page:1,limit:30,total:2,pages:1}})}
  if(p===endpoint||p.startsWith(endpoint+'/')){assert.equal(m,'GET');reads.push(p);for(const[k,v]of Object.entries(scope))assert.equal(u.searchParams.get(k),v);
   if(p===endpoint)return json({...scope,...flags,...(wrong?{seriesCode:'USD_KZ'}:{}),items:[redacted?hold:row,second],nextCursor:null});
   assert.equal(p,endpoint+'/'+row.operationId);return json({...scope,...flags,item:redacted?hold:row});
  }
  if(m!=='GET'||/^\/(participants|cars|classes|registrations|results|records)(\/|$)/.test(p)){unexpected.push([m,p]);return r.abort()}return json([]);
 });
 try{
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto(origin+route);
 if(!enabled){await page.getByText('Раздел недоступен.',{exact:true}).waitFor();assert.equal(reads.length,0);return}
 await page.getByRole('combobox',{name:'Национальная серия'}).selectOption('USD_BY');assert.equal(await page.getByRole('combobox',{name:'Национальная серия'}).locator('option[value=RU],option[value=INT]').count(),0);
 await page.getByRole('combobox',{name:'Сезон',exact:true}).selectOption(season.id);
 await page.getByRole('combobox',{name:'Этап',exact:true}).selectOption(stage.id);assert.equal(await page.getByRole('combobox',{name:'Этап',exact:true}).locator('option[value=wrong-host]').count(),0);
 const queue=page.getByRole('region',{name:'Очередь черновых замеров'}),detail=page.getByRole('region',{name:'Деталь чернового замера'}),main=page.locator('.measurement-review');
 await queue.getByRole('button',{name:/SPL/}).waitFor();assert.match(await queue.innerText(),/145,125 дБ/);assert.match(await queue.innerText(),/Замер скрыт до проверки/);
 await main.getByText('Официальный результат недоступен',{exact:true}).waitFor();await queue.getByText('На проверке',{exact:true}).waitFor();assert.doesNotMatch(await main.innerText(),/\bHOLD\b/);
 assert.equal(await queue.locator('.mr-pill-hold').evaluate(badge=>{const row=badge.closest('.mr-row'),copy=row?.querySelector('.mr-row-copy'),value=badge.closest('.mr-row-value');if(!row||!copy||!value)return false;const b=badge.getBoundingClientRect(),r=row.getBoundingClientRect(),c=copy.getBoundingClientRect(),v=value.getBoundingClientRect();return b.left>=c.right-1&&b.right<=v.right+1&&v.right<=r.right+1&&badge.scrollWidth<=badge.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1}),true);
 assert.doesNotMatch(await main.innerText(),/00000000-0000|aaaaaaaaaaaaaaaa|stage-by|USD_BY/);
 await queue.getByRole('button',{name:/SPL/}).click();await detail.getByText('145,125 дБ',{exact:true}).waitFor();assert.match(await detail.innerText(),/не официальный результат/);
 assert.equal(await main.getByRole('button',{name:/Принять|Отклонить|Редактировать|Опубликовать|Экспорт|Оплатить/}).count(),0);
 if([390,1440].includes(width))await captureTop(page,join(out,width+'-measurement-review.png'));
 redacted=true;await queue.getByRole('button',{name:/SPL/}).click();await detail.getByText('Не подтверждены действующие согласия',{exact:true}).waitFor();
 assert.doesNotMatch(await main.innerText(),/145,125|Наклейка №12|\bSPL\b/);assert.match(await detail.innerText(),/Историческое полномочие обезличено/);
 if([390,1440].includes(width))await captureTop(page,join(out,width+'-measurement-hold.png'));
 wrong=true;await queue.getByRole('button',{name:'Обновить'}).click();await main.getByRole('alert').filter({hasText:'Не удалось подтвердить журнал'}).waitFor();assert.equal(await detail.count(),0);assert.equal(await queue.getByRole('button',{name:/Замер скрыт/}).count(),0);
 wrong=false;redacted=false;await queue.getByRole('button',{name:'Обновить'}).click();await queue.getByRole('button',{name:/SPL/}).waitFor();await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));assert.doesNotMatch(await main.innerText(),/145,125|\bSPL\b/);await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));assert.equal(await queue.count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 }finally{await ctx.close()}
}
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await run(width);console.log(engine,width,enabled?'gated':'normal','measurement review exact scope, redacted HOLD, no writes, BFCache PASS')}}finally{await browser.close();await new Promise(r=>server.close(r))}
