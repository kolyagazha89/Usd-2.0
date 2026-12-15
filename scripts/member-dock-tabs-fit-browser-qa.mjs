// Local production bundle, anonymous fixtures; no requests or writes reach a live API.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const playwright=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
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
const engine=process.env.ENGINE||'chromium';
const browser=await playwright[engine].launch(getBrowserLaunchOptions());
const out=resolve(process.env.DEST||'candidate-browser-qa/member-dock');
await mkdir(out,{recursive:true});
const labels=['Обзор','Профиль','Гараж','Регистрации','Команда'];
const tabs=['overview','profile','cars','registrations','team'];
const user={id:'fixture-user',email:'fixture@example.invalid',role:'PARTICIPANT',participantId:'fixture-person'};
const userProfile={id:'fixture-person',firstName:'Тест',lastName:'Участник',isPublic:true};
const responseFor=pathname=>pathname==='/auth/refresh'?{accessToken:'synthetic-only',user}:
 pathname==='/participants/me'?{participant:userProfile}:
 pathname==='/participants/me/cars'?[{id:'car-a',brand:'Lada',model:'2107',isActive:true,isPublic:false,configurations:[]}]:
 pathname==='/participants/me/historical-final-configuration'?{required:false}:
 pathname==='/auth/legal-consent'?{legalReady:false}:
 pathname==='/site-settings/public'?{settings:{branding:{},catalogs:{},legal:{},homepage:{}}}:[];
try{
 for(const width of (process.env.WIDTHS||'320,390,430').split(',').map(Number)){
  const motion=process.env.MOTION||'reduce';
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block',reducedMotion:motion,hasTouch:true,isMobile:true});
  try{
   await context.addInitScript(()=>localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2'));
   await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===base)return route.continue();
    if(!isCandidateApiRequest(url))return route.abort();
    if(route.request().method()!=='GET'&&url.pathname!=='/auth/refresh')return route.fulfill({status:405,json:{}});
    return route.fulfill({json:responseFor(url.pathname)});
   });
   const page=await context.newPage();page.setDefaultTimeout(7500);
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await page.goto(base+'/participant');
   await page.locator('.member-sport-overview').waitFor();
   const dock=page.locator('body>.participant-dock-viewport>.participant-tabs');
   await page.evaluate(()=>document.fonts.ready);
   const snapshot=()=>dock.evaluate(el=>({
    w:el.offsetWidth,h:el.offsetHeight,y:el.getBoundingClientRect().y,
    tabs:[...el.querySelectorAll('a')].map(a=>{const s=a.querySelector('span'),range=document.createRange();range.selectNodeContents(s);
     const bounds=range.getBoundingClientRect(),box=a.getBoundingClientRect();
     return {label:s.textContent,w:a.offsetWidth,h:a.offsetHeight,lineCount:range.getClientRects().length,
      fits:bounds.left>=box.left-1&&bounds.right<=box.right+1&&bounds.top>=box.top&&bounds.bottom<=box.bottom};
    }),
   }));
   const validate=(metrics)=>{
    assert.deepEqual(metrics.tabs.map(t=>t.label),labels);
    assert.ok(metrics.tabs.every(t=>t.w>=44&&t.h>=44&&t.fits&&t.lineCount===1),JSON.stringify(metrics));
   };
   const current=await snapshot();validate(current);
   assert.equal(current.w,width-2*(width<=360?12:16));assert.equal(current.h,60);
   const geometry=await dock.evaluate(el=>{
    const main=document.querySelector('.participant-portal-main'),bounds=main.getBoundingClientRect(),style=getComputedStyle(main);
    const bar=el.getBoundingClientRect();
    return {start:bounds.left+parseFloat(style.paddingLeft),end:bounds.right-parseFloat(style.paddingRight),
     left:bar.left,right:bar.right,bottom:innerHeight-bar.bottom,fill:getComputedStyle(el,"::before").backgroundColor};
   });
   assert.ok(Math.abs(geometry.start-geometry.left)<=1&&Math.abs(geometry.end-geometry.right)<=1,JSON.stringify(geometry));
   assert.equal(geometry.bottom,5,JSON.stringify(geometry));
   assert.match(geometry.fill,/rgba\(12, 17, 24, 0\.87/);
   for(const [i,tab] of tabs.entries()){
    await dock.getByRole('link',{name:labels[i],exact:true}).tap();
    await page.waitForURL(new RegExp('[?]tab='+tab+'$'));
    assert.equal(await dock.getByRole('link',{name:labels[i],exact:true}).getAttribute('aria-current'),'page');
   }
   // Reproduce the reported Profile glow, not only the Overview tab.
   const profile=dock.getByRole('link',{name:'Профиль',exact:true});
   await profile.tap();
   await page.waitForURL(/tab=profile$/);
   await page.evaluate(()=>document.querySelector('.participant-portal-main').style.minHeight='1200px');
   const glow=()=>profile.evaluate(link=>{
    const css=getComputedStyle(link,'::before');
    return [css.top,css.left,css.bottom,css.backgroundColor,getComputedStyle(link).backgroundColor];
   });
   const expanded=['0px','0px','0px','rgba(240, 71, 96, 0.106)','rgba(0, 0, 0, 0)'];
   assert.deepEqual(await glow(),expanded,'active fill must belong to the decorative layer, not the hit target');
   await page.evaluate(async()=>{
    window.scrollTo({top:0,behavior:'instant'});
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    window.scrollTo({top:200,behavior:'instant'});
   });
   await page.waitForFunction(()=>window.scrollY>=100);
   if(motion==='no-preference'){
    await page.locator('body>.participant-dock-viewport>.participant-tabs[data-dock-compact]').waitFor();
    await page.waitForFunction(()=>parseFloat(getComputedStyle(document.querySelector('body>.participant-dock-viewport>.participant-tabs'),'::before').top)===4);
   }else assert.equal(await dock.getAttribute('data-dock-compact'),null);
   if(motion==='no-preference')assert.deepEqual(await glow(),['4px','3px','4px',...expanded.slice(3)]);
   else assert.deepEqual(await glow(),expanded,'reduced motion leaves both layers expanded');
   const shell=await dock.evaluate(el=>{const css=getComputedStyle(el,'::before');return [css.top,css.right,css.bottom,css.left]});
   assert.deepEqual(shell,motion==='no-preference'?['4px','2px','4px','2px']:['-1px','-1px','-1px','-1px']);
   assert.deepEqual(await snapshot(),current,'scroll must not resize or move hit targets');
   await page.screenshot({path:resolve(out,engine+'-'+width+'-profile-island-scrolled.png')});
   await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
   await page.locator('body>.participant-dock-viewport>.participant-tabs[data-dock-compact]').waitFor({state:'detached'});
   await page.waitForFunction(()=>parseFloat(getComputedStyle(document.querySelector('body>.participant-dock-viewport>.participant-tabs'),'::before').top)===-1);
   assert.deepEqual(await glow(),expanded,'both visual layers restore when returning to the top');
   await page.screenshot({path:resolve(out,engine+'-'+width+'-member-island.png')});
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({engine,width,current,geometry}));
  }finally{await context.close()}
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
