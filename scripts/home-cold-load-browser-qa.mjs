// Isolated production bundle: explicitly hold each relevant resource before first paint.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const {chromium}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.DIST||'frontend/dist');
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
const out=resolve(process.env.DEST||'candidate-browser-qa/home-cold');
await mkdir(out,{recursive:true});
const stage={id:'spring',stageNumber:1,name:'Тестовый этап',city:'Тюмень',venue:'Тестовая площадка',date:'2099-12-10T10:00:00Z',status:'PUBLISHED',registrationOpen:true};
const subtitle='Официальный чемпионат по автозвуку';
const customTitle='Новый сезон автозвука: встречи в городах, сильные команды, новые классы и рекорды чемпионата USD';
const customSubtitle='Это длинный текст из админки. Участники могут заранее познакомиться с правилами, выбрать свой этап в календаре и посмотреть последние официальные результаты соревнований чемпионата.';
const customDetails='Программа соревнований';
const stageEmpty='Готовим сезон USD';
const boxes=(page)=>page.evaluate(()=>Object.fromEntries(Object.entries({hero:'.u-cinema-hero',title:'.u-wordmark-title',subtitle:'.u-cinema-copy>p',cta:'.u-cinema-copy>.u-actions',emblem:'.usd-hero-emblem',stage:'.u-next-event'}).map(([key,selector])=>{
 const node=document.querySelector(selector);
 if(!node)return [key,null];
 let y=0,el=node;while(el){y+=el.offsetTop;el=el.offsetParent;}
 return [key,{y,h:node.offsetHeight}];
})));
const quiet=(page)=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const assertHeroStable=(before,after,step)=>{
 for(const key of ['hero','title','subtitle','cta','emblem'])for(const axis of ['y','h'])
  assert.ok(Math.abs(before[key][axis]-after[key][axis])<=2,`${step}: ${key} ${axis} moved from ${before[key][axis]} to ${after[key][axis]}`);
};
const widths=(process.env.WIDTHS||'320,390,1440').split(',').map(Number);
const modes=(process.env.MOTIONS||'no-preference,reduce').split(',');
const cases=(process.env.SCENARIOS||'settings,fonts,stages,empty,error,custom').split(',');
try{
 for(const width of widths)for(const reducedMotion of modes)for(const scenario of cases){
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block',reducedMotion,hasTouch:width<600,isMobile:width<600});
  let release;
  const gate=new Promise(resolve=>{release=resolve});
  try{
   const custom=scenario==='custom';
   const empty=scenario==='empty';
   const error=scenario==='error';
   const firstDelay=empty||error?'stages':custom?'settings':scenario;
   const settings={homepage:{heroTitle:custom?customTitle:'',heroSubtitle:custom?customSubtitle:subtitle,heroWatchLabel:'Что такое USD',heroCalendarButtonLabel:'Календарь этапов',heroPrimaryButtonLabel:'Ближайший этап',showLiveResults:false,showLiveStream:false,copy:{nextStageDetailsButton:customDetails,nextStageEmptyTitle:stageEmpty}},
    news:[{id:'announcement',title:'Тестовая публикация USD'}],partners:[],branding:{}};
   let held=0;
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===base){
     if(firstDelay==='fonts'&&url.pathname.endsWith('.woff2')){held++;await gate}
     return route.continue();
    }
    if(!isCandidateApiRequest(url))return route.abort();
    if(route.request().method()!=='GET')return route.fulfill({status:401,json:{}});
    if((firstDelay==='settings'&&url.pathname==='/site-settings/public')||(firstDelay==='stages'&&url.pathname==='/stages/public')){
     held++;await gate;
    }
    if(error&&url.pathname==='/stages/public')return route.fulfill({status:503,json:{message:'Offline fixture'}});
    const json=url.pathname==='/site-settings/public'?{settings}:url.pathname==='/stages/public'?(empty?[]:[stage]):[];
    return route.fulfill({json});
   });
   await context.addInitScript(()=>localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2'));
   const page=await context.newPage();
   const errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.goto(base,{waitUntil:'domcontentloaded'});
   const hero=page.locator('.u-cinema-hero');
   await hero.waitFor();
   await page.locator('.usd-hero-emblem[data-hero-ready]').waitFor();
   if(firstDelay!=='fonts')await page.evaluate(()=>document.fonts.ready);
   if(firstDelay==='fonts')await page.waitForFunction(()=>document.fonts.status==='loading');
   if(['settings','fonts','stages'].includes(firstDelay))assert.ok(held>0,'resource was held when the hero was shown');
   const stageCard=page.locator('.u-next-event');
   if(firstDelay==='stages')await stageCard.getByRole('status',{name:'Загружаем этапы'}).waitFor();
   if(firstDelay==='settings')assert.ok(await hero.locator('a[href="/about"]').isVisible(),'fallback link is available before settings');
   const before=await boxes(page);
   if(firstDelay==='stages'){
    assert.ok(before.stage.h<=(width<600?300:220),`hero card, not whole calendar: wait was ${before.stage.h}px at ${width}px`);
    assert.equal(await stageCard.getByRole('link').count(),0,'loading is not a fake next-stage card');
   }
   if(width===390&&firstDelay!=='fonts')await page.screenshot({path:resolve(out,`${width}-${reducedMotion}-${scenario}-held.png`)});
   release();
   await page.evaluate(()=>document.fonts.ready);
   if(error){
    await page.getByText('Не удалось загрузить этапы.').waitFor();
    assert.equal(await stageCard.count(),0,'error must not be presented as an empty season');
   }else if(empty){
    await stageCard.getByRole('heading',{name:stageEmpty}).waitFor();
    assert.ok(await stageCard.getByRole('link',{name:'Все этапы чемпионата'}).count());
   }else{
    await stageCard.getByRole('link',{name:customDetails}).waitFor();
    assert.equal(await stageCard.getByRole('status',{name:'Загружаем этапы'}).count(),0);
   }
   await quiet(page);
   const after=await boxes(page);
   if(['settings','fonts','stages'].includes(scenario))assertHeroStable(before,after,scenario);
   if(custom){
    assert.equal(await hero.locator('h1').textContent(),customTitle);
    assert.equal(await hero.locator('.u-cinema-copy>p').textContent(),customSubtitle);
    assert.ok(after.subtitle.h>before.subtitle.h,'long CMS copy wraps without a line clamp');
    assert.ok(after.hero.h>before.hero.h,'editorial content can enlarge the first screen');
    assert.equal(await hero.evaluate(el=>el.clientHeight>=el.querySelector('.u-cinema-copy').getBoundingClientRect().bottom-el.getBoundingClientRect().top-2),true,'hero can grow for long editorial copy');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   }
   assert.deepEqual(errors,[]);
   if(width===390)await page.screenshot({path:resolve(out,`${width}-${reducedMotion}-${scenario}-ready.png`)});
   console.log(width,reducedMotion,scenario,JSON.stringify({before,after}));
  }finally{release();await context.close()}
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
