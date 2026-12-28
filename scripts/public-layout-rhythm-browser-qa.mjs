// Actual candidate bundle, anonymous synthetic API fixtures. No live API.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const engine=process.env.USD_BROWSER_ENGINE||'chromium';
const {[engine]:browserType}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.USD_NAV_DIST||'frontend/dist');
const out=resolve(process.env.USD_QA_SHOTS||'public-layout-rhythm-shots');
await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=resolve(dist,'.'+(extname(path)?path:'/index.html'));
  if(!file.startsWith(dist+sep))return void res.writeHead(403).end();
  res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}).end(await readFile(file));
 }catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const links=[['/','Главная'],['/stages','Этапы'],['/results','Результаты'],['/records','Рекорды'],['/hall-of-fame','Зал славы'],['/participants','Участники'],['/teams','Команды'],['/news','Новости'],['/rules','Регламент'],['/documents','Документы'],['/partners','Партнёры'],['/about','О чемпионате'],['/contacts','Контакты']];
const settings={features:{usdPro:true},homepage:{blocks:[]},branding:{},partners:[],legal:{},navigation:{items:links.map(([path,label],sortOrder)=>({path,label,enabled:true,sortOrder}))},contacts:{email:'test@example.invalid'}};
const browser=await browserType.launch(getBrowserLaunchOptions());
async function contextFor(width,motion,video=false){
 const height=width>=1000?1080:844;
 const ctx=await browser.newContext({viewport:{width,height},reducedMotion:motion,serviceWorkers:'block',
  ...(video?{recordVideo:{dir:resolve(out,'video'),size:{width:1280,height:720}}}:{})});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin===base)return r.continue();
  if(!isCandidateApiRequest(u))return r.abort();
  const cors={'access-control-allow-origin':base,'access-control-allow-credentials':'true','cache-control':'no-store'};
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{...cors,'access-control-allow-methods':'GET,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'content-type'}});
  if(r.request().method()!=='GET'||u.pathname.startsWith('/auth/'))return r.fulfill({status:401,headers:cors,json:{}});
  const data=u.pathname==='/site-settings/public'?{settings}:u.pathname==='/stages/public'&&u.searchParams.get('view')==='calendar'?{data:[],nextCursor:null,seasons:[]}: [];
  return r.fulfill({headers:cors,json:data});
 });
 return ctx;
}
async function ready(page){
 await page.goto(base+'/about');await page.locator('.p-about-hero').waitFor();
 await page.evaluate(()=>document.fonts.ready);
}
const closeCookie=async page=>{const b=page.getByRole('button',{name:'Только необходимые',exact:true});if(await b.isVisible())await b.click()};
async function geometry(page){
 return page.evaluate(()=>{
  const hero=document.querySelector('.p-about-hero'),card=document.querySelector('.p-about-card'),logo=hero.querySelector('img');
  const h=hero.getBoundingClientRect(),c=card.getBoundingClientRect(),l=logo.getBoundingClientRect(),heading=document.querySelector('.public-page-heading').getBoundingClientRect();
  return {gap:c.top-h.bottom,heroHeight:h.height,logoWidth:l.width,headingGap:h.top-heading.bottom,
   overflow:document.documentElement.scrollWidth-innerWidth,heroX:h.x,heroWidth:h.width,heroTop:h.top,scrollY:scrollY};
 });
}
async function menu(page,width,motion,{shots=true,firstVisit=false}={}){
 const nav=page.getByRole('navigation',{name:'Основная навигация'}),toggle=nav.locator('.grouped-nav-toggle'),panel=nav.locator('.grouped-nav-panel');
 const scrim=page.locator('.grouped-public-scrim[data-open=true]');
 const start=await geometry(page),headerHeight=await page.locator('.p-public-header').evaluate(e=>e.getBoundingClientRect().height);
 await toggle.click();await scrim.waitFor();await panel.waitFor({state:'visible'});
 await page.waitForTimeout(motion==='reduce'?20:230);
 const result=await page.evaluate(()=>{
  const scrim=document.querySelector('.grouped-public-scrim[data-open=true]'),p=document.querySelector('.grouped-nav-panel[data-open=true]'),s=getComputedStyle(scrim),c=getComputedStyle(p),b=p.getBoundingClientRect();
  return {tint:s.backgroundColor,blur:s.backdropFilter||s.webkitBackdropFilter,transition:s.transitionDuration,panelTransition:c.transitionDuration,
   viewport:[innerWidth,innerHeight],panel:[b.x,b.y,b.right,b.bottom],
   inert:document.querySelector('#public-content').inert,footerInert:document.querySelector('.u-footer').inert,
   cookie:document.querySelector('.cookie-notice')?getComputedStyle(document.querySelector('.cookie-notice')).visibility:null,
   pwa:document.querySelector('.usd-install-hint')?getComputedStyle(document.querySelector('.usd-install-hint')).visibility:null,
   outside:document.elementFromPoint(3,250)?.className};
 });
 const after=await geometry(page);
 assert.ok(result.inert&&result.footerInert);assert.ok(result.panel[0]>=-1&&result.panel[2]<=width+1&&result.panel[3]<=result.viewport[1]+1,JSON.stringify(result));
 assert.ok(Math.abs(start.heroX-after.heroX)<1.1&&Math.abs(start.heroWidth-after.heroWidth)<1.1&&Math.abs(start.scrollY-after.scrollY)<1.1,JSON.stringify({start,after}));
 assert.match(String(result.outside),/grouped-public-scrim/,'scrim intercepts outside pointer');
 if(width>740){assert.match(result.tint,/0\.3\)/);assert.equal(result.blur,'blur(5px)')}
 else{assert.match(result.tint,/0\.77\)/);assert.ok(!result.blur||result.blur==='none')}
 if(motion==='reduce')assert.ok([...result.transition.split(','),...result.panelTransition.split(',')].every(t=>parseFloat(t)===0),JSON.stringify(result));
 if(firstVisit){assert.equal(result.cookie,'hidden');assert.equal(result.pwa,'hidden')}
 if(shots)await page.screenshot({path:resolve(out,`${engine}-${width}-menu.png`),animations:'disabled'});
 const focusable=nav.locator('a:visible,button:visible'),first=focusable.first(),last=focusable.last();
 await last.focus();await page.keyboard.press('Tab');assert.equal(await first.evaluate(e=>document.activeElement===e),true);
 await page.keyboard.press('Shift+Tab');assert.equal(await last.evaluate(e=>document.activeElement===e),true);
 await page.keyboard.press('Escape');
 assert.equal(await toggle.getAttribute('aria-expanded'),'false');assert.equal(await toggle.evaluate(e=>document.activeElement===e),true);
 assert.equal(await page.locator('#public-content').evaluate(e=>e.inert),false);
 // Sample real animation frames, not just settled geometry, to catch an
 // exiting panel unexpectedly re-entering header layout.
 const frames=await page.evaluate(async()=>{const result=[],start=performance.now();while(performance.now()-start<250){await new Promise(r=>requestAnimationFrame(r));result.push({height:document.querySelector('.p-public-header').getBoundingClientRect().height,top:document.querySelector('.p-about-hero').getBoundingClientRect().top,scroll:scrollY})}return result});
 assert.ok(frames.every(f=>Math.abs(f.height-headerHeight)<1.1&&Math.abs(f.top-start.heroTop)<1.1&&Math.abs(f.scroll-start.scrollY)<1.1),JSON.stringify(frames));
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.grouped-public-scrim')).visibility==='hidden',null,{timeout:1500});
 // A rapid re-open immediately after closing must not leave the background inert or menu invisible.
 await toggle.click();await toggle.click();await toggle.click();
 assert.equal(await toggle.getAttribute('aria-expanded'),'true');
 await page.waitForTimeout(230);
 await scrim.click({position:{x:3,y:250}});assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 await page.waitForTimeout(200);
 assert.equal(await page.locator('#public-content').evaluate(e=>e.inert),false);
 return result;
}
try{
 for(const width of [375,390,430,768,1024,1440,1920]){
  const ctx=await contextFor(width,'no-preference');
  try{
   const page=await ctx.newPage();page.setDefaultTimeout(10000);await ready(page);
   // Use a test-only prompt element to prove a late install prompt remains
   // visually absent while the menu covers the background.
   await page.evaluate(()=>{const e=document.createElement('div');e.className='usd-install-hint';e.dataset.testOnly='1';e.textContent='Тест установки';document.body.append(e)});
   if(width===1920)await menu(page,width,'no-preference',{shots:false,firstVisit:true});
   await page.locator('[data-test-only="1"]').evaluate(e=>e.remove());await closeCookie(page);
   const g=await geometry(page);
   assert.ok(g.gap>=16-0.1&&g.gap<=28.1&&g.overflow<=1&&g.headingGap>=10,JSON.stringify(g));
   assert.ok(g.logoWidth<=(width<=760?148.1:280.1),JSON.stringify(g));
   await page.screenshot({path:resolve(out,`${engine}-${width}-about.png`),animations:'disabled',fullPage:true});
   const m=await menu(page,width,'no-preference');
   console.log(engine,width,JSON.stringify(g),JSON.stringify(m));
   if(width===390||width===1920){
    await page.emulateMedia({reducedMotion:'reduce'});await menu(page,width,'reduce',{shots:false});
   }
  }finally{await ctx.close()}
 }
 if(process.env.USD_QA_VIDEO==='1'&&engine==='chromium'){
  const ctx=await contextFor(1920,'no-preference',true);
  try{
   const page=await ctx.newPage();await ready(page);await closeCookie(page);
   await page.waitForTimeout(1300);
   await page.locator('.p-about-hero .u-btn').first().hover();await page.waitForTimeout(550);
   await page.locator('.p-about-card').first().hover();await page.waitForTimeout(750);
   await page.locator('.grouped-nav-toggle').click();await page.waitForTimeout(1400);
   await page.keyboard.press('Escape');await page.waitForTimeout(550);
   await page.locator('.grouped-nav-toggle').click();await page.waitForTimeout(700);
   await page.locator('.grouped-nav-panel a[href="/contacts"]').click();await page.waitForURL(/\/contacts$/);await page.locator('.usd-contact-approved').waitFor();await page.waitForTimeout(1100);
   await page.goBack();await page.locator('.p-about-hero').waitFor();await page.waitForTimeout(1000);
  }finally{await ctx.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
