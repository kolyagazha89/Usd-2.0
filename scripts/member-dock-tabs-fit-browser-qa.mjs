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
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true,isMobile:true});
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
    assert.ok(metrics.tabs.every(t=>t.w>=44&&t.h>=44&&t.fits),JSON.stringify(metrics));
   };
   const current=await snapshot();
   assert.deepEqual(current.tabs.map(t=>t.label),labels);
   assert.ok(current.tabs.every(t=>t.w>=44&&t.h>=44));
   for(const [i,tab] of tabs.entries()){
    await dock.getByRole('link',{name:labels[i],exact:true}).tap();
    await page.waitForURL(new RegExp('[?]tab='+tab+'$'));
    assert.equal(await dock.getByRole('link',{name:labels[i],exact:true}).getAttribute('aria-current'),'page');
   }
   await dock.getByRole('link',{name:labels[0],exact:true}).tap();
   if(width===390)await page.screenshot({path:resolve(out,engine+'-390-current.png')});
   // Visual-only overlay: measure whether five labels fit before proposing
   // changes to the separately accepted iOS PWA/keyboard dock contract.
   await page.addStyleTag({content:`
    body > .participant-dock-viewport > .participant-tabs {
     inset-inline:16px!important;bottom:8px!important;width:auto!important;max-width:none!important;
     height:60px!important;min-height:60px!important;max-height:60px!important;
     padding:2px!important;gap:0!important;
     border:1px solid #ffffff36!important;border-radius:22px!important;
     background:#0c1118df!important;box-shadow:0 4px 16px #03060a4d!important;
    }
    body > .participant-dock-viewport > .participant-tabs a {gap:2px!important;padding:1px!important;border-radius:17px!important;color:#d9dce4!important}
    body > .participant-dock-viewport > .participant-tabs a span{font-family:'Roboto Condensed', 'Arial Narrow', sans-serif;font-size:10px;overflow-wrap:anywhere;max-width:100%;}
    body > .participant-dock-viewport > .participant-tabs a[aria-current=page]{color:#ff879d!important;background:#f047601b!important;box-shadow:none!important}
   `});
   const preview=await snapshot();validate(preview);
   assert.equal(preview.w,width-32);assert.equal(preview.h,60);
   if(width===390)await page.screenshot({path:resolve(out,engine+'-390-preview.png')});
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({engine,width,current,preview}));
  }finally{await context.close()}
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
