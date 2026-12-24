import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';

const dist=resolve(process.env.USD_QA_DIST||'frontend/dist');
const engine=process.env.USD_BROWSER_ENGINE||'chromium';
const { [engine]:engineType }=createRequire(resolve(process.env.USD_BROWSER_TOOLING||'node_modules','package.json'))('playwright');
const output=process.env.USD_QA_SCREENSHOTS;
if(output)await mkdir(output,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);
  if(!path.startsWith(dist+sep)&&path!==dist){res.writeHead(403).end();return}
  const ext=extname(path)||'.html',body=await readFile(extname(path)?path:resolve(dist,'index.html'));
  res.writeHead(200,{'Content-Type':mime[ext]||'application/octet-stream'}).end(body);
 }catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const future={id:'open-stage',name:'Открытый этап USD',city:'Тюмень',date:'2026-06-30',season:{year:2026},status:'PUBLISHED',registrationOpen:true,resultsPublishedAt:null};
const final={...future,id:'final-stage',name:'Финал сезона USD',date:'2025-08-03',season:{year:2025},status:'COMPLETED',registrationOpen:false,resultsPublishedAt:'2025-08-04'};
const waiting={...final,id:'closed-stage',resultsPublishedAt:null,status:'PUBLISHED'};
const live={...future,id:'live-stage',name:'Этап в эфире',date:'2026-06-15',startTimeMsk:'10:00',registrationOpen:true,resultsPublishedAt:'2026-06-15'};
const stages=[future,final,waiting,live];
const result={id:'r-1',unit:'DB',value:150,place:1,registrationClass:{class:{id:'cl',name:'Стандарт',direction:{name:'SPL'},unit:'DB'}},registration:{participant:{id:'p-1',firstName:'Тестовый',lastName:'Спортсмен'},stage:final}};
let browser;
try{
 browser=await engineType.launch({headless:true,executablePath:process.env.USD_BROWSER_EXECUTABLE||undefined});
 const ctx=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
 await ctx.route('**/*',async r=>{
  const q=r.request(),url=new URL(q.url()),path=url.pathname.replace(/^\/api\//,'/');
  if(!url.pathname.startsWith('/api/')&&!['api.usd-russia.ru'].includes(url.hostname))return url.origin===base?r.continue():r.abort();
  let body=[],status=200;
  if(path==='/auth/refresh'||path==='/auth/me')status=401;
  else if(q.method()!=='GET')return r.abort();
  else if(path==='/site-settings/public')body={settings:{features:{sportShowcase:true},branding:{},homepage:{},liveResults:{enabled:true,stageId:live.id},stream:{enabled:true,url:'https://example.test/stream'}}};
  else if(path==='/sport-achievements/filters')body={classes:[],years:[]};
  else if(path==='/sport-achievements')body={data:[],nextCursor:null};
  else if(path==='/stages/public')body=stages;
  else if(path.startsWith('/stages/public/'))body=stages.find(x=>path.endsWith('/'+x.id))||{};
  else if(path==='/results/stage/'+final.id)body=[result];
  return r.fulfill({status,json:body});
 });
 const errors=[];
 const scenarioPage=async()=>{const p=await ctx.newPage();p.setDefaultTimeout(7500);await p.clock.setFixedTime(new Date('2026-06-15T08:30:00Z'));p.on('pageerror',e=>errors.push(String(e)));return p};
 let page=await scenarioPage();
 const baseline=process.env.USD_STAGE_BASELINE==='1';
 for(const width of (process.env.USD_STAGE_WIDTHS||'320,375,390,430,768,1024,1440,1920').split(',').map(Number)){
  await page.setViewportSize({width,height:width<600?844:960});
  for(const [stage,next] of [[future,'Зарегистрироваться на этап'],[final,'Результаты этапа'],[waiting,null],[live,'Смотреть трансляцию']]){
   await page.goto(base+'/stages/'+stage.id);
   const actions=page.locator('.passport-event-hero .public-stage-actions');
   await actions.waitFor();
   const cookie=page.getByRole('button',{name:'Только необходимые',exact:true});if(await cookie.isVisible())await cookie.click();
   await page.evaluate(()=>document.fonts.ready);
   if(output&&[390,1440].includes(width)&&[future,final].includes(stage))
    await page.locator('.passport-event-hero').screenshot({path:resolve(output,engine+'-'+stage.id+'-'+width+'.png')});
   if(baseline)continue;
   assert.equal(await actions.locator('.event-action-main').count(),next?1:0);
   if(next){
    const main=actions.getByRole('link',{name:next,exact:true});
    assert.ok((await main.getAttribute('class')).includes('event-action-main'));
    if(stage===live){
     assert.equal(await main.getAttribute('href'),'https://example.test/stream');
     assert.ok((await actions.getByRole('link',{name:'Результаты этапа'}).getAttribute('class')).includes('event-action-related'));
     assert.ok((await actions.getByRole('link',{name:'Зарегистрироваться на этап'}).getAttribute('class')).includes('event-action-related'));
     assert.equal(await main.getAttribute('target'),'_blank');
    }else if(stage===final)assert.equal(await main.getAttribute('href'),'/results?stageId='+stage.id);
    else assert.equal(await main.getAttribute('href'),'/login?next='+encodeURIComponent('/participant/register?stageId='+stage.id));
   }
   for(const g of await actions.locator('a,button').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return {text:el.textContent,h:r.height,w:r.width,x:r.left,end:r.right}})))
    assert.ok(g.h>=44&&g.w>=44&&g.x>=-1&&g.end<=width+1,JSON.stringify({engine,width,g}));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'stage horizontal overflow at '+width);
   const save=actions.getByRole('button',{name:'Сохранить этап',exact:true});
   const saved=actions.getByRole('button',{name:'Этап сохранён',exact:true});
   await save.click();assert.equal(await saved.getAttribute('aria-pressed'),'true');
   if(width===390&&stage===future){await page.reload();await saved.waitFor();assert.equal(await saved.getAttribute('aria-pressed'),'true');}
   await saved.click();
   const calendar=actions.getByRole('button',{name:'В календарь'});
   assert.equal(await calendar.count(),Number(stage===future));
   if(width===390&&stage===future){
    const file=page.waitForEvent('download');await calendar.click();assert.equal((await file).suggestedFilename(),'USD-stage.ics');
    const back=page.getByRole('link',{name:'Все этапы',exact:true}).filter({visible:true}).last();
    await back.focus();await page.keyboard.press('Tab');
    assert.ok(await actions.locator('.event-action-main').evaluate(e=>e===document.activeElement&&getComputedStyle(e).outlineStyle==='solid'));
   }
   if(width===390&&stage===final){
    await actions.getByRole('link',{name:'Результаты этапа'}).click();await page.waitForURL(base+'/results?stageId='+stage.id);
    await page.goBack();await actions.waitFor();
   }
  }
  console.log(engine+' '+width+' '+(baseline?'baseline':'verified')+' four stage states');
 }
 if(!baseline){
  // Separate independent document lifecycles: WebKit can deliver a late
  // navigation from the preceding stage after its final interaction.
  // Keep the shared context, cookies and all assertions, but retire that page.
  await page.close();page=await scenarioPage();
  // Test actual loading/error/retry and unavailable states without relying on fixed delays.
  await page.setViewportSize({width:390,height:844});
  let release,mode='failure';
  const gate=new Promise(resolve=>{release=resolve});
  await page.route('**/stages/public/qa-network',async route=>{
   await gate;
   if(mode==='ok')return route.fulfill({json:{...future,id:'qa-network'}});
   return route.fulfill({status:mode==='missing'?404:500,json:{}});
  });
  await page.goto(base+'/stages/qa-network',{waitUntil:'domcontentloaded'});
  await page.getByRole('status',{name:'Загружаем карточку этапа'}).waitFor();
  release();
  const retry=page.getByRole('button',{name:'Попробовать ещё раз',exact:true});await retry.waitFor();
  assert.equal(await page.locator('.event-action-main').count(),0);
  mode='ok';await retry.click();await page.getByRole('link',{name:'Зарегистрироваться на этап'}).waitFor();
  mode='missing';await page.reload();await page.getByRole('heading',{name:'Этап недоступен'}).waitFor();
  assert.equal(await page.locator('.event-action-main').count(),0);
  console.log(engine+' verified loading, failed read, retry, and unavailable stage');
  // An open spectator tab must not keep promoting yesterday's broadcast.
  await page.close();page=await scenarioPage();
  await page.setViewportSize({width:390,height:844});
  await page.clock.install({time:new Date('2026-06-15T08:30:00Z')});
  await page.goto(base+'/stages/'+live.id);
  await page.locator('.event-action-main').filter({hasText:'Смотреть трансляцию'}).waitFor();
  await page.clock.fastForward(24*60*60*1000);
  await page.locator('.event-action-main').filter({hasText:'Результаты этапа'}).waitFor({timeout:3000});
  assert.equal(await page.getByRole('link',{name:'Смотреть трансляцию',exact:true}).count(),0);
  console.log(engine+' long-open LIVE tab advanced to published results');
 }
 assert.deepEqual(errors,[]);
}finally{await browser?.close();await new Promise(r=>server.close(r))}
