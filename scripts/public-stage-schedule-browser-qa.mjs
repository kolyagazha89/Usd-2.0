import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-public-schedule-qa');await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch({headless:true,...(process.env.USD_BROWSER_EXECUTABLE?{executablePath:process.env.USD_BROWSER_EXECUTABLE}:{})});
const plain={id:'stage1',stageNumber:1,name:'Тестовый этап USD',city:'Тюмень',venue:'Тестовая площадка',date:'2027-01-02T12:00:00.000Z',startTimeMsk:'10:00',status:'PUBLISHED',registrationOpen:true,season:{id:'s',name:'2027',year:2027,seriesCode:'RU'}};
const valid={...plain,schedule:{status:'ZONED',calendarDate:'2027-01-02',timeZone:'Asia/Yekaterinburg',localTime:'00:30',startsAt:'2027-01-01T19:30:00.000Z'}};
const unavailable={...plain,schedule:{status:'UNAVAILABLE',calendarDate:'2027-01-02',timeZone:null,localTime:null,startsAt:null,reason:'ZONE_REQUIRED'}};
const invalid={...plain,schedule:{...valid.schedule,calendarDate:'2027-01-03'}};
async function fixture(stage,width,stageList=[stage]){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',timezoneId:'America/Los_Angeles',reducedMotion:'reduce',serviceWorkers:'block'});await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 const errors=[],blocked=[];await ctx.route('**/*',async r=>{const u=new URL(r.request().url()),method=r.request().method(),p=u.pathname;if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({message:'Anonymous fixture'},401);
  if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
  if(p==='/stages/public')return json(u.searchParams.get('view')==='calendar'?{data:stageList,nextCursor:null,seasons:[2027]}:stageList);
  if(p==='/stages/public/stage1')return json(stage);
  if(p==='/market/status')return json({enabled:false});
  if(method!=='GET'){blocked.push(method+' '+p);return r.abort();}return json([]);
 });const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.clock.setFixedTime(new Date('2027-01-01T19:00:00.000Z'));return {ctx,page,errors,blocked};
}
async function assertDateIcon(hero){
 const alignment=await hero.locator('.passport-hero-copy > p').first().evaluate(row=>{
  const icon=row.querySelector('svg'),walker=document.createTreeWalker(row,NodeFilter.SHOW_TEXT);let text;
  while(walker.nextNode()){const node=walker.currentNode;if(node.textContent?.trim()){text=node;break;}}
  if(!icon||!text)return null;const start=text.textContent.search(/\S/),range=document.createRange();range.setStart(text,start);range.setEnd(text,start+1);const first=range.getBoundingClientRect(),svg=icon.getBoundingClientRect(),bounds=row.getBoundingClientRect();return {first:{top:first.top,bottom:first.bottom,left:first.left},svg:{top:svg.top,bottom:svg.bottom,right:svg.right},overflow:row.scrollWidth-row.clientWidth,width:bounds.width};
 });
 assert.ok(alignment,'date and calendar icon must both be present');const center=(alignment.svg.top+alignment.svg.bottom)/2;
 assert.ok(center>=alignment.first.top-1&&center<=alignment.first.bottom+1&&alignment.svg.right<=alignment.first.left+1,'calendar icon aligns to first text line: '+JSON.stringify(alignment));
 assert.ok(alignment.overflow<=1,'date text not clipped or overflowing: '+JSON.stringify(alignment));
}
try{for(const width of (process.env.USD_QA_WIDTHS??'390,1440').split(',').map(Number)){
 const {ctx,page,errors,blocked}=await fixture(valid,width);await page.goto(origin+'/stages/stage1');const hero=page.locator('.passport-event-hero');await hero.getByText('00:30 · местное время (UTC+5)',{exact:false}).waitFor();assert.doesNotMatch(await hero.innerText(),/МСК|Asia\//);assert.match(await hero.locator('.passport-countdown').innerText(),/30/);assert.equal(await hero.getByRole('button',{name:'В календарь'}).count(),1);await assertDateIcon(hero);
 await page.waitForFunction(()=>JSON.parse(document.querySelector('#usd-public-structured-data')?.textContent||'{}').startDate==='2027-01-01T19:30:00.000Z');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await hero.screenshot({path:join(out,engine+'-'+width+'-event.png')});
 await page.goto(origin+'/');const next=page.locator('.u-next-event');await next.getByText('00:30 · местное время (UTC+5)',{exact:false}).waitFor();assert.match(await next.locator('.u-countdown').innerText(),/30/);assert.doesNotMatch(await next.innerText(),/МСК|Asia\//);await next.screenshot({path:join(out,engine+'-'+width+'-home.png')});assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);await ctx.close();console.log(engine,width,'zoned event, home countdown and SEO PASS');
 }
 const kaliningrad={...valid,id:'kaliningrad',name:'Калининград',schedule:{...valid.schedule,timeZone:'Europe/Kaliningrad',localTime:'23:00',startsAt:'2027-01-02T21:00:00.000Z'}};
 const vladivostok={...valid,id:'vladivostok',name:'Владивосток',date:'2027-01-03T12:00:00.000Z',schedule:{...valid.schedule,calendarDate:'2027-01-03',timeZone:'Asia/Vladivostok',localTime:'00:01',startsAt:'2027-01-02T14:01:00.000Z'}};
 const mixed=await fixture(valid,390,[kaliningrad,vladivostok]);await mixed.page.goto(origin+'/');await mixed.page.locator('.u-next-event').getByText('00:01 · местное время (UTC+10)',{exact:false}).waitFor();assert.deepEqual(mixed.errors,[]);await mixed.ctx.close();console.log(engine,'mixed zones choose earliest actual start PASS');
 for(const [name,stage,label] of [['unavailable',unavailable,'Время уточняется'],['invalid',invalid,'Дата и время уточняются'],['status-array',{...plain,schedule:{...valid.schedule,status:['ZONED']}},'Время уточняется'],['status-object',{...plain,schedule:{...valid.schedule,status:{toString:null,valueOf:null}}},'Время уточняется'],['partial-no-date',{...plain,date:undefined,schedule:{calendarDate:'2027-01-02'}},'Дата и время уточняются'],['legacy',plain,'10:00 МСК']]){
  const {ctx,page,errors,blocked}=await fixture(stage,390);await page.goto(origin+'/stages/stage1');const hero=page.locator('.passport-event-hero');await hero.getByText(label,{exact:false}).waitFor();await assertDateIcon(hero);if(name!=='legacy'){assert.equal(await hero.locator('.passport-countdown').count(),0);assert.equal(await hero.getByRole('button',{name:'В календарь'}).count(),0);assert.doesNotMatch(await hero.innerText(),/МСК/);await page.waitForFunction(()=>!document.querySelector('#usd-public-structured-data'));if(name==='partial-no-date'){assert.doesNotMatch(await hero.innerText(),/2 января/);assert.doesNotMatch(await page.locator('meta[name=description]').getAttribute('content'),/января/);}await hero.screenshot({path:join(out,engine+'-'+name+'.png')});await page.goto(origin+'/');await page.locator('.u-next-event[data-awaiting-stage=true]').waitFor();assert.equal(await page.locator('.u-next-event .u-countdown').count(),0);}else{assert.equal(await hero.locator('.passport-countdown').count(),1);assert.equal(await hero.getByRole('button',{name:'В календарь'}).count(),1);}
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);await ctx.close();console.log(engine,name,'explicit fail-closed / legacy compatibility PASS');
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
