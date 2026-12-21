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
const live={...future,id:'live-stage',name:'Этап в эфире',date:'2026-06-15',startTimeMsk:'10:00',registrationOpen:false,resultsPublishedAt:'2026-06-15'};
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
 const page=await ctx.newPage();page.setDefaultTimeout(7500);await page.clock.setFixedTime(new Date('2026-06-15T08:30:00Z'));
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 for(const width of [320,375,390,430,768,1024,1440,1920]){
  await page.setViewportSize({width,height:900});
  for(const [stage,next] of [[future,'Зарегистрироваться на этап'],[final,'Результаты этапа'],[waiting,null],[live,'Смотреть трансляцию']]){
   await page.goto(base+'/stages/'+stage.id);
   const actions=page.locator('.passport-event-hero .public-stage-actions');
   await actions.waitFor();
   const cookie=page.getByRole('button',{name:'Только необходимые',exact:true});if(await cookie.isVisible())await cookie.click();
   assert.equal(await actions.locator('.event-action-main').count(),next?1:0);
   if(next){const main=actions.getByRole('link',{name:next,exact:true});assert.equal(await main.getAttribute('class'),'event-action event-action-main');if(stage===live){assert.equal(await main.getAttribute('href'),'https://example.test/stream');assert.equal(await actions.getByRole('link',{name:'Результаты этапа'}).getAttribute('class'),'event-action event-action-related')}else assert.ok((await main.getAttribute('href')).includes(stage.id))}
   const save=actions.getByRole('button',{name:'Сохранить этап',exact:true});
   const saved=actions.getByRole('button',{name:'Этап сохранён',exact:true});
   if(await saved.count())await saved.click();
   await save.click();assert.equal(await saved.getAttribute('aria-pressed'),'true');await saved.click();
   assert.equal(await actions.getByRole('button',{name:'В календарь'}).count(),Number(stage===future));
   for(const g of await actions.locator('a,button').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return {text:el.textContent,h:r.height,w:r.width,x:r.left,end:r.right}}))){
    assert.ok(g.h>=44&&g.w>=44&&g.x>=-1&&g.end<=width+1,JSON.stringify({engine,width,g}));
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'stage horizontal overflow at '+width);
   if(output&&[390,1440].includes(width)&&[future,final].includes(stage))await page.locator('.public-stage-detail').screenshot({path:resolve(output,engine+'-'+stage.id+'-'+width+'.png')});
  }
  await page.goto(base+'/stages/'+final.id);
  const stageResults=page.getByRole('link',{name:'Результаты этапа',exact:true});
  assert.equal(await stageResults.getAttribute('href'),'/results?stageId='+final.id);
  await stageResults.click();
  await page.waitForURL(base+'/results?stageId='+final.id);
  const links=page.locator('.score-stage-actions');await links.waitFor();
  assert.ok((await links.getByRole('link',{name:'Карточка этапа'}).getAttribute('href')).endsWith('/'+final.id));
  const share=links.getByRole('button',{name:'Поделиться',exact:true});
  assert.ok((await share.boundingBox()).height>=44);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'protocol horizontal overflow at '+width);
  if(output&&[390,1440].includes(width))await page.locator('.score-stage-hero').screenshot({path:resolve(output,engine+'-protocol-'+width+'.png')});
  await page.goto(base+'/hall-of-fame');
  const hall=page.getByRole('navigation',{name:'Разделы Зала славы'});await hall.waitFor();
  for(const name of ['Победы','Подиумы','Титулы сезонов','Сравнение']){
   const tab=hall.getByRole('button',{name,exact:true});await tab.click();assert.equal(await tab.getAttribute('aria-pressed'),'true');
   assert.equal(await hall.getByRole('button',{pressed:true}).count(),1);
   const css=await tab.evaluate(el=>({image:getComputedStyle(el).backgroundImage,h:el.getBoundingClientRect().height}));
   assert.ok(css.h>=44&&css.image==='none',JSON.stringify({name,engine,width,css}));
  }
 }
 assert.deepEqual(errors,[]);console.log(engine+': 8 widths × (open/finished/closed/live stage + official protocol) passed');
}finally{await browser?.close();await new Promise(r=>server.close(r))}
