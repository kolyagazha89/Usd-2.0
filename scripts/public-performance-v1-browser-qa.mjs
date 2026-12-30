import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_PERFORMANCE_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-public-performance-v1-qa');await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch(getBrowserLaunchOptions());
const calendar='/competition-contexts/public/calendar-v1',performance='/competition-contexts/public/performance-v1';
const flags={version:1,capability:'PUBLIC_CALENDAR_ONLY_V1',readOnly:true,calendarAuthorized:true,publicActivationAuthorized:false,registrationAuthorized:false};
const choices=[{code:'USD_BY',kind:'NATIONAL',countryCode:'BY',label:'USD Беларусь'},{code:'INT',kind:'INTERNATIONAL',countryCode:null,label:'Международный зачёт'}];
const series=code=>{const {label,...result}=choices.find(s=>s.code===code);return result};
const season=code=>({id:code+'-2027',year:2027,name:code==='INT'?'Международный сезон':'Сезон Беларуси',status:'ACTIVE',seriesCode:code});
const stage=(code,n)=>({id:code+'-stage-'+n,seasonId:season(code).id,seriesCode:code,stageNumber:n,name:code==='INT'?'Международный тестовый финал':'Беларусь · этап '+n,city:code==='INT'?'Алматы':'Минск',date:'2027-06-05T12:00:00.000Z',hostCountryCode:code==='INT'?'KZ':'BY',status:'COMPLETED',kind:code==='INT'?'FINAL':'REGULAR',schedule:code==='INT'?{status:'ZONED',calendarDate:'2027-06-05',timeZone:'Asia/Almaty',localTime:'10:00',startsAt:'2027-06-05T05:00:00.000Z',utcOffsetSeconds:18000}:{status:'UNAVAILABLE',calendarDate:'2027-06-05',timeZone:null,localTime:null,startsAt:null,reason:'ZONE_REQUIRED'}});
const resultFlags={version:1,capability:'PUBLIC_CONSENTED_PERFORMANCE_PARTIAL_V1',readOnly:true,publicActivationAuthorized:false,registrationAuthorized:false,officialProtocol:false,complete:false,storedPlacementNotRecomputed:true};
const href=(kind='results',scope='USD_BY',n=1)=>'/'+kind+'?performance=regional&scope='+scope+'&seasonId='+season(scope).id+'&stageId='+stage(scope,n).id;
const expectedOn=process.env.USD_PERFORMANCE_UI_GATE_EXPECTED!=='OFF';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function testWidth(width){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 const reads=[],writes=[],errors=[],violations=[];let delay=false,large=false,invalid=false,unavailable=false,empty=false;
 const page=await ctx.newPage();page.on('pageerror',err=>errors.push(String(err)));
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,method=r.request().method();
  if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();
  if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  reads.push(p+u.search);const json=(data,status=200)=>r.fulfill({status,json:data}).catch(()=>{});
  if(p==='/auth/refresh')return json({message:'Not signed in'},401);
  if(method!=='GET'){writes.push(p);return r.abort()}
  if(p.startsWith(calendar)||p.startsWith(performance)){
   if(r.request().headers().authorization||r.request().headers().cookie)violations.push('authenticated read '+p);
  }
  if(p===calendar+'/catalog')return json({...flags,items:choices});
  if(p===calendar+'/seasons'){const code=u.searchParams.get('seriesCode');return json({...flags,series:series(code),limit:30,items:[season(code)],nextCursor:null});}
  if(p===calendar+'/stages'){const code=u.searchParams.get('seriesCode');if(u.searchParams.get('seasonId')!==season(code).id)violations.push('calendar season mismatch');return json({...flags,series:series(code),season:season(code),limit:12,items:code==='INT'?[stage(code,1)]:[stage(code,1),stage(code,2)],nextCursor:null});}
  if(p.startsWith(performance+'/')){
   const code=u.searchParams.get('seriesCode'),stageId=u.searchParams.get('stageId'),seasonId=u.searchParams.get('seasonId'),pageNo=Number(u.searchParams.get('page')),kind=p.endsWith('/records')?'RECORDS':'RESULTS';
   const n=stageId===stage(code,2).id?2:1;
   if(!choices.some(row=>row.code===code)||seasonId!==season(code).id||stageId!==stage(code,n).id||pageNo<1||pageNo>20)violations.push('unproven selection '+u.search);
   if(delay&&code==='USD_BY'&&n===1){delay=false;await pause(450)}
   if(unavailable)return json({message:'Unavailable'},404);
   const name=code==='INT'?'Международный':n===2?'Второй':'Первый';
   const count=empty?0:large&&pageNo===1&&kind==='RESULTS'?50:4;
   const items=Array.from({length:count},(_,i)=>({classCode:'SPL-1',className:'Любитель · до 2 сабвуферов',directionName:'SPL',value:(150.500+i/10).toFixed(3),unit:'DB',athlete:{firstName:name,lastName:'Участник '+(pageNo===2?'Страница2':String(i+1))},...(kind==='RESULTS'?{place:i===0?1:i===1?3:i+3,isBest:i===0}:{isCurrent:i===0})}));
   if(invalid&&items.length)items[0].athlete.id='HIDDEN_IDENTIFIER';
   return json({...resultFlags,kind,seriesCode:code,seasonId,stageId,items,pagination:{page:pageNo,limit:50,hasMore:large&&pageNo===1&&kind==='RESULTS',windowLimitReached:false}});
  }
  if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
  return json([]);
 });
 async function rejectWrongMarkers(){
  const sportingRead=p=>/^\/(?:stages|results|records|seasons|statistics|history|sport-achievements|hall-of-fame|competition-contexts)(?:\/|\?|$)/.test(p);
  for(const path of ['/stages/ru-stage?calendar=regional','/?calendar=regional','/hall-of-fame?performance=regional','/results?calendar=regional','/records?performance=regional&calendar=regional','/stages?Calendar%5B%5D=regional','/news?calendar=regional','/participants?performance=regional','/Results?performance=regional']){
   const start=reads.length;
   await page.goto(origin+path);
   await page.getByRole('heading',{name:'Неверная спортивная серия'}).waitFor();
   assert.equal(await page.getByRole('link',{name:'К календарю России'}).getAttribute('href'),'/stages');
   await page.waitForTimeout(100);
   assert.deepEqual(reads.slice(start).filter(sportingRead),[],path+' reached a sporting reader');
  }
 }
 try{
  if(width===390)await rejectWrongMarkers();
  await page.goto(origin+href());
  if(!expectedOn){
   await page.getByRole('heading',{name:'Спортивная серия пока недоступна'}).waitFor();
   assert.equal(reads.some(p=>p.startsWith(performance)||p.startsWith(calendar)||p.startsWith('/stages/public')),false);
   console.log(engine,width,'performance default off PASS');return;
  }
  const main=page.getByRole('main');
  await main.getByText('Первый Участник 1',{exact:true}).waitFor();
  assert.match(await main.innerText(),/Частичная витрина, не официальный протокол/);
  assert.match(await main.innerText(),/Место в протоколе/);
  assert.equal(await main.locator('.usd-perf-row').nth(1).locator('.usd-perf-position>span').innerText(),'3','Stored placement gaps must not be re-ranked');
  assert.match(await main.innerText(),/150,500/);
  assert.equal(await main.locator('a[href^="/admin"],a[href^="/participant"],a[href^="/stages/"]').count(),0);
  assert.equal(await page.locator('meta[name=robots]').getAttribute('content'),'noindex,nofollow');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if(width<=430){
   await page.evaluate(()=>window.scrollTo(0,0));
   const layout=await page.evaluate(()=>{const rank=document.querySelector('.usd-perf-position small'),word=rank?.firstChild,range=document.createRange(),offset=word?.textContent?.lastIndexOf('протоколе')??-1;let rankWordFits=false;if(word&&offset>=0){range.setStart(word,offset);range.setEnd(word,offset+'протоколе'.length);const lines=range.getClientRects();rankWordFits=lines.length===1&&lines[0].right<=rank.getBoundingClientRect().right+1;}return {header:document.querySelector('.usd-perf-top')?.getBoundingClientRect().top,row:document.querySelector('.usd-perf-row')?.getBoundingClientRect().top,stage:document.querySelector('.usd-perf-stage-heading')?.getBoundingClientRect().top,rankWordFits};});
   assert.ok(typeof layout.header==='number'&&Math.abs(layout.header)<=4,'Custom header must not leave fixed-header gap: '+JSON.stringify(layout));
   assert.ok(typeof layout.row==='number'&&layout.row<950,'First result must be visible early on mobile: '+JSON.stringify(layout));
   assert.ok(typeof layout.stage==='number'&&layout.stage<760,'Stage title must be visible early on mobile: '+JSON.stringify(layout));
   assert.equal(layout.rankWordFits,true,'Rank word must stay intact inside its column: '+JSON.stringify(layout));
   console.log(engine,width,'performance geometry',JSON.stringify(layout));
  }
  if(width===390||width===1440){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:join(out,width+'-performance-results.png'),fullPage:true})}
  await main.getByRole('link',{name:'Рекорды',exact:true}).click();
  await main.getByText('Текущая запись',{exact:true}).waitFor();
  assert.equal(await main.getByText('Место в протоколе',{exact:true}).count(),0);
  await main.getByRole('link',{name:'Результаты',exact:true}).click();await main.getByText('Первый Участник 1',{exact:true}).waitFor();
  if(width===390){
   await page.goto(origin+'/stages?calendar=regional&scope=USD_BY&seasonId=USD_BY-2027');
   const stageCard=page.locator('.usd-regional-calendar-card').filter({hasText:'Беларусь · этап 1'});
   await stageCard.getByRole('link',{name:'Результаты этапа при публикации'}).click();
   await main.getByText('Первый Участник 1',{exact:true}).waitFor();assert.match(page.url(),/stageId=USD_BY-stage-1/);
   // Delay old stage results while switching stage, so stale response must not reappear.
   delay=true;const inflight=page.waitForRequest(r=>r.url().includes('/performance-v1/results')&&r.url().includes('USD_BY-stage-1'));
   await main.getByRole('button',{name:'Обновить'}).click();await inflight;
   await main.getByLabel('Этап',{exact:true}).selectOption('USD_BY-stage-2');
   await main.getByText('Второй Участник 1',{exact:true}).waitFor();await page.waitForTimeout(500);
   assert.equal(await main.getByText('Первый Участник 1',{exact:true}).count(),0);
   large=true;await main.getByRole('button',{name:'Обновить'}).click();await main.getByRole('button',{name:'Далее',exact:true}).waitFor();
   await main.getByRole('button',{name:'Далее',exact:true}).click();await main.getByText('Страница 2',{exact:true}).waitFor();
   await main.getByText('Второй Участник Страница2',{exact:true}).first().waitFor();
   assert.equal(await main.getByRole('button',{name:'Далее',exact:true}).isDisabled(),true);
   invalid=true;await main.getByRole('button',{name:'Обновить'}).click();await main.getByRole('alert').waitFor();
   assert.equal(await main.getByText('Второй Участник Страница2',{exact:true}).count(),0);assert.equal(await main.getByText('HIDDEN_IDENTIFIER',{exact:true}).count(),0);
   invalid=false;large=false;await main.getByRole('button',{name:'Повторить загрузку'}).click();await main.getByText('Второй Участник Страница2',{exact:true}).first().waitFor();
   // BFCache snapshot must lose the already displayed consented names before
   // storing; persisted restoration revalidates and must not show revoked names.
   await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
   assert.equal(await main.getByText('Второй Участник Страница2',{exact:true}).count(),0);
   empty=true;await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
   await main.getByRole('heading',{name:'Нет доступных результатов'}).waitFor();empty=false;
   await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   await main.getByText('Второй Участник Страница2',{exact:true}).first().waitFor();
   empty=true;await main.getByRole('button',{name:'Обновить'}).click();await main.getByRole('heading',{name:'Нет доступных результатов'}).waitFor();empty=false;
   unavailable=true;await main.getByRole('button',{name:'Обновить'}).click();await main.getByRole('alert').waitFor();unavailable=false;
   await main.getByLabel('Страна или международная серия').selectOption('INT');await main.getByLabel('Сезон',{exact:true}).selectOption('INT-2027');await main.getByLabel('Этап',{exact:true}).selectOption('INT-stage-1');
   await main.getByText('Международный Участник 1',{exact:true}).waitFor();assert.match(await main.innerText(),/Страна проведения: Казахстан/);assert.equal(await main.getByText('Первый Участник 1',{exact:true}).count(),0);
   const before=reads.filter(p=>p.startsWith(performance)).length;
   await page.goto(origin+'/results?performance=regional&scope=INT&seasonId=INT-2027&stageId=NOT-PUBLISHED');
   await page.getByRole('heading',{name:'Этап не подтверждён календарём'}).waitFor();assert.equal(reads.filter(p=>p.startsWith(performance)).length,before);
   await page.goto(origin+'/results?performance=regional&scope=RU');await page.getByRole('heading',{name:'Неверная спортивная серия'}).waitFor();
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  assert.equal(reads.some(p=>!p.startsWith(performance)&&!p.startsWith(calendar)&&(/^\/stages\/public|^\/results\/|^\/records\//.test(p))),false);
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);assert.deepEqual(violations,[]);
  console.log(engine,width,'partial performance, actual calendar evidence, exact scope, pagination and no RU fallback PASS');
 }finally{await ctx.close()}
}
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number))await testWidth(width)}finally{await browser.close();await new Promise(r=>server.close(r))}
