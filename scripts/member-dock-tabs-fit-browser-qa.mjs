// Local production bundle, anonymous fixtures; no requests or writes reach a live API.
import assert from 'node:assert/strict';
import {readIsland,checkCompactIsland} from './mobile-island-checks.mjs';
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
const user={id:'fixture-user',email:'fixture@example.invalid',role:process.env.ROLE==='ADMIN'?'ADMIN':'PARTICIPANT',participantId:'fixture-person'};
const userProfile={id:'fixture-person',firstName:'Тест',lastName:'Участник',isPublic:true};
const responseFor=pathname=>pathname==='/auth/refresh'?{accessToken:'synthetic-only',user}:
 pathname==='/participants/me'?{participant:userProfile}:
 pathname==='/participants/me/cars'?[{id:'car-a',brand:'Lada',model:'2107',isActive:true,isPublic:false,configurations:[]}]:
 pathname==='/participants/me/historical-final-configuration'?{required:false}:
 pathname==='/auth/legal-consent'?{legalReady:false}:
 pathname==='/site-settings/public'?{settings:{branding:{},catalogs:{},legal:{},homepage:{}}}:[];
try{
 for(const width of (process.env.WIDTHS||'320,390,430').split(',').map(Number)){
  for(const motion of (process.env.MOTION||'no-preference,reduce').split(',')){
  const context=await browser.newContext({viewport:{width,height:width===320?568:width===390?667:844},serviceWorkers:'block',reducedMotion:motion,hasTouch:true,isMobile:true});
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
   await page.waitForFunction(()=>document.querySelector('.usd-member-header')?.hasAttribute('data-header-glass')
    &&[...document.styleSheets].some(s=>s.href?.includes('mobile-header-glass')));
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
   assert.ok(await dock.evaluate(el=>{
    const active=el.querySelector('a[aria-current=page]');
    return getComputedStyle(active).color===getComputedStyle(active.querySelector('svg')).color;
   }),'active icon must keep the same contrast as its caption');
   const expandedIsland=await readIsland(dock);
   const header=page.locator('.participant-portal-header.usd-member-header');
   const measureHeader=()=>header.evaluate(h=>{
    const box=n=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
    const tint=getComputedStyle(h,'::after'),frost=getComputedStyle(h,'::before');
    return {box:box(h),controls:[...h.querySelectorAll('button')].filter(n=>n.getClientRects().length).map(box),
     tint:tint.backgroundColor,blur:frost.backdropFilter||frost.webkitBackdropFilter,opacity:frost.opacity,
     duration:tint.transitionDuration};
   });
   const top=await measureHeader();
   assert.equal(top.tint,'rgb(14, 18, 24)');
   assert.ok(top.controls.every(([x,y,w,h])=>x>=0&&x+w<=width+.1&&w>=44&&h>=44),JSON.stringify(top));
   assert.equal(current.w,width-2*(width<=360?12:16));assert.equal(current.h,60);
   const geometry=await dock.evaluate(el=>{
    const main=document.querySelector('.participant-portal-main'),bounds=main.getBoundingClientRect(),style=getComputedStyle(main);
    const bar=el.getBoundingClientRect();
    return {start:bounds.left+parseFloat(style.paddingLeft),end:bounds.right-parseFloat(style.paddingRight),
     left:bar.left,right:bar.right,bottom:innerHeight-bar.bottom,fill:getComputedStyle(el,"::before").backgroundColor};
   });
   assert.ok(Math.abs(geometry.start-geometry.left)<=1&&Math.abs(geometry.end-geometry.right)<=1,JSON.stringify(geometry));
   assert.equal(geometry.bottom,5,JSON.stringify(geometry));
   assert.equal(geometry.fill,'rgba(37, 49, 61, 0.8)');
   for(const [i,tab] of tabs.entries()){
    await dock.getByRole('link',{name:labels[i],exact:true}).tap();
    await page.waitForURL(new RegExp('[?]tab='+tab+'$'));
    assert.equal(await dock.getByRole('link',{name:labels[i],exact:true}).getAttribute('aria-current'),'page');
   }
   // Reproduce the reported Profile glow, not only the Overview tab.
   const profile=dock.getByRole('link',{name:'Профиль',exact:true});
   await profile.tap();
   await page.waitForURL(/tab=profile$/);
   await page.keyboard.press('Shift');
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
   await page.locator('body>.participant-dock-viewport>.participant-tabs[data-dock-compact]').waitFor();
   await page.waitForFunction(()=>parseFloat(getComputedStyle(document.querySelector('body>.participant-dock-viewport>.participant-tabs'),'::before').top)===4);
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('.usd-member-header'),'::before').opacity==='1');
   const scrolled=await measureHeader();
   assert.deepEqual(scrolled.box,top.box);
   assert.deepEqual(scrolled.controls,top.controls);
   assert.equal(scrolled.tint,'rgba(37, 49, 61, 0.8)');
   assert.equal(scrolled.blur,'blur(12px)');
   if(motion==='reduce')assert.equal(scrolled.duration,'0s');
   assert.deepEqual(await glow(),['4px','3px','4px',...expanded.slice(3)]);
   checkCompactIsland(expandedIsland,await readIsland(dock),motion);
   const shell=await dock.evaluate(el=>{const css=getComputedStyle(el,'::before');return [css.top,css.right,css.bottom,css.left]});
   assert.deepEqual(shell,['4px','2px','4px','2px']);
   assert.deepEqual(await snapshot(),current,'scroll must not resize or move hit targets');
   await page.screenshot({path:resolve(out,engine+'-'+width+'-'+motion+'-profile-island-scrolled.png')});
   if(width===320&&motion==='no-preference'){
    const links=dock.getByRole('link');
    const offset=await page.evaluate(()=>scrollY);
    await links.nth(1).focus();
    await page.keyboard.press('Shift+Tab');
    for(let i=0;i<labels.length;i++){
     if(i)await page.keyboard.press('Tab');
     const reached=await links.nth(i).evaluate(a=>({
      focused:document.activeElement===a,visible:a.matches(':focus-visible'),offset:scrollY,
     }));
     assert.deepEqual(reached,{focused:true,visible:true,offset},'keyboard must reach '+labels[i]+' without moving the page');
    }
   }
   await page.evaluate(()=>window.scrollTo({top:140,behavior:'instant'}));
   await page.locator('body>.participant-dock-viewport>.participant-tabs[data-dock-compact]').waitFor({state:'detached'});
   await page.waitForFunction(()=>parseFloat(getComputedStyle(document.querySelector('body>.participant-dock-viewport>.participant-tabs'),'::before').top)===-1);
   assert.deepEqual(await glow(),expanded,'both visual layers restore when returning to the top');
   assert.deepEqual(await readIsland(dock),expandedIsland,'restore labels and icons when scrolling up');
   assert.equal((await measureHeader()).opacity,'1','glass persists until the top of the page');
   await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('.usd-member-header'),'::before').opacity==='0');
   assert.deepEqual(await measureHeader(),top);
   await page.screenshot({path:resolve(out,engine+'-'+width+'-'+motion+'-member-island.png')});
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({engine,width,motion,current,geometry,scrolled}));
  }finally{await context.close()}
  }
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
