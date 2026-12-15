// Local production bundle, anonymous fixtures; no requests or writes reach a live API.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const {chromium}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve('frontend/dist');
const files={'.css':'text/css','.js':'text/javascript','.html':'text/html','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  const disk=resolve(dist,'.'+(extname(path)?path:'/index.html'));
  if(!disk.startsWith(dist+sep))return void res.writeHead(404).end();
  const content=await readFile(disk);
  res.writeHead(200,{'Content-Type':files[extname(disk)]??'application/octet-stream'}).end(content);
 }catch{res.writeHead(404).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch(getBrowserLaunchOptions());
const out=resolve(process.env.DEST||'candidate-browser-qa/home-background-refresh');
await mkdir(out,{recursive:true});
const nextStage={id:'next-stage',stageNumber:1,name:'Тестовый этап',city:'Тюмень',venue:'Тестовая площадка',date:'2099-12-10T10:00:00Z',status:'PUBLISHED',registrationOpen:true};
const doneStage={id:'archive',name:'Финал USD',date:'2026-01-15T10:00:00Z',status:'COMPLETED',resultsPublishedAt:'2026-01-16T10:00:00Z'};
const rows=['SPL','SPL','SPL','BFSPL','BFSPL','BDW SPL'].map((direction,i)=>({
 id:'winner-'+i,place:1,unit:'DB',value:165-i,participant:{id:'public-'+i,publicProfileAvailable:true,firstName:'Спортсмен',lastName:'Тестовый'},
 registrationClass:{class:{id:'class-'+i,name:'Класс '+(i+1),unit:'DB',direction:{name:direction}}},
}));
const records=rows.map(({registrationClass,...row})=>({...row,class:registrationClass.class}));
const settings={homepage:{showLiveResults:false,showLiveStream:false,blocks:['hero','next-stage','latest-results','records','teams','news','community','documents'].map(id=>({id,enabled:true}))},
 news:[{id:'announcement',title:'Тестовая публикация USD'}],partners:[],branding:{}};

try{
 for(const width of (process.env.WIDTHS||'320,390,1440').split(',').map(Number))
 for(const reducedMotion of (process.env.MOTIONS||'no-preference,reduce').split(',')){
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block',reducedMotion,hasTouch:width<600,isMobile:width<600});
  try{
   let release;
   const refresh=new Promise(resolve=>{release=resolve});
   let hold=false;
   const requests=new Set();
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===base)return route.continue();
    if(!isCandidateApiRequest(url))return route.abort();
    if(route.request().method()!=='GET')return route.fulfill({status:401,json:{}});
    if(hold&&['/stages/public','/records/current','/teams/public','/results/stage/archive'].includes(url.pathname)){
     requests.add(url.pathname);
     await refresh;
    }
    const json=url.pathname==='/site-settings/public'?{settings}:
     url.pathname==='/stages/public'?[nextStage,doneStage]:
     url.pathname==='/results/stage/archive'?rows:
     url.pathname==='/records/current'?records:
     url.pathname==='/teams/public'?[{name:'Тестовая команда USD',isActive:true}]:[];
    return route.fulfill({json});
   });
   await context.addInitScript(()=>localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2'));
   const page=await context.newPage();
   const errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.goto(base);
   const ready=async()=>{
    await page.locator('.u-next-event .u-next-info h3').waitFor();
    await page.locator('[data-home-block="latest-results"] .usd-score-row').nth(5).waitFor();
    await page.locator('.usd-record-spotlight').waitFor();
    await page.locator('.u-mini-teams a').first().waitFor();
   };
   await ready();
   await page.evaluate(()=>document.fonts.ready);
   const box=()=>page.evaluate(()=>Object.fromEntries(['.u-next-event','[data-home-block="latest-results"]','[data-home-block="records"]','[data-home-block="teams"]'].map(selector=>[selector,document.querySelector(selector)?.offsetHeight])));
   const homeBox=await box();
   const link=page.locator('.u-home-news a[href="/news"]').first();
   await link.scrollIntoViewIfNeeded();
   const homeTop=await page.evaluate(()=>scrollY);
   await link.click();
   await page.waitForURL(/\/news$/);
   try{
    hold=true;
    await page.goBack();
    await page.waitForURL(base+'/');
    await page.waitForSelector('.u-cinema-hero');
    // rAF ensures the pending-resource effects have run after the route commit.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.screenshot({path:resolve(out,width+'-'+reducedMotion+'.png')});
    assert.ok(requests.has('/stages/public'),'Back revalidates the stage resource, it does not skip it');
    assert.equal(await page.locator('.u-next-event .u-next-info h3').count(),1,'Back keeps the confirmed next-stage card visible while the API is held');
    assert.equal(await page.locator('[data-home-block="latest-results"] .usd-score-row').count(),6);
    assert.equal(await page.locator('.usd-record-spotlight').count(),1);
    assert.equal(await page.locator('.u-mini-teams a').count(),1);
    assert.deepEqual(await box(),homeBox,'revalidation does not replace ready home geometry with skeletons');
    assert.ok(Math.abs((await page.evaluate(()=>scrollY))-homeTop)<=2,'Back restores the previous home scroll position while data refreshes');
   }finally{release()}
   await ready();
   assert.deepEqual(errors,[]);
   console.log(width,reducedMotion,'stable while delayed API refreshes',homeBox);
  }finally{await context.close()}
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
