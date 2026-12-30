// Actual built USD frontend, entirely synthetic API responses. No external traffic or permission request.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
const requireTool=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const {chromium,webkit,devices}=requireTool('playwright');
const dist=resolve(process.env.USD_PWA_PREVIEW_DIST||'frontend/dist');
const shots=resolve(process.env.USD_PWA_SHOTS||'/tmp/usd-pwa-install-shots');
await mkdir(shots,{recursive:true});
const server=createServer(async(req,res)=>{
 try{const parsed=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+parsed.pathname);if(path!==dist&&!path.startsWith(dist+sep)){res.writeHead(404).end();return}
 const file=path===dist||!extname(path)?join(dist,'index.html'):path;
 const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
 res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream','Cache-Control':'no-store'});res.end(await readFile(file));}catch{res.writeHead(404).end();}
});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
const engine=process.env.USD_PWA_ENGINE||'chromium',browser=await (engine==='webkit'?webkit:chromium).launch({headless:true,...(process.env.USD_BROWSER_EXECUTABLE?{executablePath:process.env.USD_BROWSER_EXECUTABLE}:{}),...(engine==='chromium'?{args:['--no-sandbox']}:{})});
const mobile=(platform,width)=>({...(platform==='ios'?devices['iPhone 13']:devices['Pixel 7']),viewport:{width,height:844},screen:{width,height:844},deviceScaleFactor:1,hasTouch:true,isMobile:true,reducedMotion:'reduce',serviceWorkers:'block'});
async function contextFor(options,{installed=false,offline=false,cookie=true}={}){
 const context=await browser.newContext(options);
 await context.addInitScript(({installed,offline,cookie})=>{
  if(cookie)localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');
  localStorage.setItem('usd_traffic_analytics_consent_v1','false');
  window.__installPromptCalls=0;window.__pushPermissionCalls=0;
  if(window.Notification)try{Notification.requestPermission=()=>{window.__pushPermissionCalls++;return Promise.resolve('denied')}}catch{}
  if(installed)Object.defineProperty(navigator,'standalone',{configurable:true,value:true});
  if(offline)Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
 },{installed,offline,cookie});
 await context.route('**/*',async route=>{
  const parsed=new URL(route.request().url());if(parsed.origin===origin)return route.continue();
  if(parsed.hostname!=='api.usd-russia.ru')return route.abort();
  const path=parsed.pathname;const json=(value,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value),headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true'}});
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}});
  if(/\/auth\//.test(path))return json({message:'Not signed in'},401);
  if(path==='/site-settings/public'||path==='/site-settings/public-branding')return json({settings:{homepage:{blocks:[]},navigation:{},branding:{},features:{}}});
  if(path==='/release')return json({revision:'0'.repeat(40)});
  return json([]);
 });return context;
}
const hint=page=>page.getByRole('complementary',{name:'Веб-приложение USD'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function noBanner(page){await sleep(1900);assert.equal(await hint(page).count(),0);}
const menu=page=>page.getByRole('button',{name:'Открыть меню',exact:true});
const manual=page=>page.getByRole('button',{name:'Установить приложение',exact:true});
async function openManual(page){await menu(page).click();await manual(page).waitFor();await manual(page).click();await hint(page).waitFor({state:'visible',timeout:8000});await page.getByRole('heading',{name:'За пару шагов'}).waitFor();assert.equal(await menu(page).getAttribute('aria-expanded'),'false');await page.waitForFunction(()=>document.activeElement?.textContent==='За пару шагов');assert.equal(await page.evaluate(()=>document.body.style.overflow==='hidden'),false,'menu must unlock the page');}
async function noManual(page){await menu(page).click();assert.equal(await manual(page).count(),0);await page.getByRole('button',{name:'Закрыть меню',exact:true}).click();}
try{
 if(process.env.USD_PWA_MANUAL_ROUTE_ONLY==='1'){
  const context=await contextFor(mobile('ios',390));await context.addInitScript(()=>localStorage.setItem('usd_pwa_install_hint_v1',JSON.stringify({until:Date.now()+86400000})));const page=await context.newPage();await page.goto(origin+'/');await noBanner(page);await openManual(page);await menu(page).click();assert.equal(await hint(page).isVisible(),false);await page.locator('.grouped-nav-panel').getByRole('link',{name:'Этапы',exact:true}).click();await page.waitForURL(origin+'/stages');await hint(page).waitFor({state:'detached'});await noBanner(page);await context.close();console.log('manual guide route change: PASS');
 }else{
 for(const width of [375,390,430]){
  const platform=process.env.USD_PWA_PLATFORM||(engine==='webkit'?'ios':'android');const context=await contextFor(mobile(platform,width));const page=await context.newPage();await page.goto(origin+'/');
  await hint(page).waitFor({timeout:8000});assert.equal(await page.evaluate(()=>window.__pushPermissionCalls),0);
  const box=await hint(page).boundingBox();assert.ok(box&&box.x>=0&&box.x+box.width<=width&&box.y+box.height<844,JSON.stringify(box));
  if(width!==375)await page.screenshot({path:join(shots,`${platform}-${width}-banner.png`)});
  await page.getByRole('button',{name:'Как установить'}).click();await page.getByRole('heading',{name:'За пару шагов'}).waitFor();
  assert.ok(await hint(page).getByText(platform==='ios'?'«Поделиться»':'Откройте меню браузера',{exact:false}).count());
  assert.equal(await page.evaluate(()=>window.__pushPermissionCalls),0);
  if(width!==375)await page.screenshot({path:join(shots,`${platform}-${width}-guide.png`)});
  await page.getByRole('button',{name:'Закрыть подсказку об установке'}).click();await page.reload();await noBanner(page);
  const cooldown=await page.evaluate(()=>localStorage.getItem('usd_pwa_install_hint_v1'));await menu(page).click();await manual(page).waitFor();if(width===390)await page.screenshot({path:join(shots,`${platform}-${width}-manual-menu.png`)});await manual(page).click();await hint(page).waitFor({state:'visible',timeout:8000});await page.getByRole('heading',{name:'За пару шагов'}).waitFor();await page.waitForFunction(()=>document.activeElement?.textContent==='За пару шагов');assert.equal(await menu(page).getAttribute('aria-expanded'),'false');assert.equal(await page.evaluate(()=>document.body.style.overflow==='hidden'),false);assert.equal(await page.evaluate(()=>window.__pushPermissionCalls),0);assert.equal(await page.evaluate(()=>window.__installPromptCalls),0);if(width===390)await page.screenshot({path:join(shots,`${platform}-${width}-manual-guide.png`)});
  await page.getByRole('button',{name:'Закрыть инструкцию об установке',exact:true}).click();await hint(page).waitFor({state:'detached'});await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Открыть меню');assert.equal(await page.evaluate(()=>localStorage.getItem('usd_pwa_install_hint_v1')),cooldown,'manual close must not extend cooldown');await openManual(page);await page.keyboard.press('Escape');await hint(page).waitFor({state:'detached'});await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Открыть меню');
  if(width===390){await openManual(page);await menu(page).click();assert.equal(await hint(page).isVisible(),false,'manual guide must not overlap reopened site menu');await page.locator('.grouped-nav-panel').getByRole('link',{name:'Этапы',exact:true}).click();await page.waitForURL(origin+'/stages');await hint(page).waitFor({state:'detached'});}
  await noBanner(page);await context.close();
 }
 const desktop=await contextFor({viewport:{width:1440,height:900}});const dp=await desktop.newPage();await dp.goto(origin);await noBanner(dp);await noManual(dp);await desktop.close();
 const standalone=await contextFor(mobile('ios',390),{installed:true});const sp=await standalone.newPage();await sp.goto(origin);await noBanner(sp);await noManual(sp);await standalone.close();
 const offline=await contextFor(mobile('android',390),{offline:true});const op=await offline.newPage();await op.goto(origin);await noBanner(op);await noManual(op);await offline.close();
 // Country foundation: RU remains installable; unsupported and ambiguous scoped routes never offer install.
 const scopeContext=await contextFor(mobile('ios',390));await scopeContext.addInitScript(()=>localStorage.setItem('usd_pwa_install_hint_v1',JSON.stringify({until:Date.now()+86400000})));const scopePage=await scopeContext.newPage();await scopePage.goto(origin+'/stages?scope=RU');await noBanner(scopePage);await openManual(scopePage);await scopePage.getByRole('button',{name:'Закрыть инструкцию об установке'}).click();await hint(scopePage).waitFor({state:'detached'});for(const scope of ['KZ','INT','RU&scope=RU','BY']){await scopePage.goto(origin+'/stages?scope='+scope);await noBanner(scopePage);await noManual(scopePage);}await scopeContext.close();
 const rules=await contextFor(mobile('ios',390));const rp=await rules.newPage();await rp.goto(origin+'/rules');await noBanner(rp);await openManual(rp);await rp.getByRole('button',{name:'Закрыть инструкцию об установке'}).click();await hint(rp).waitFor({state:'detached'});await rules.close();
 const consent=await contextFor(mobile('ios',390),{cookie:false});const cp=await consent.newPage();await cp.goto(origin);await cp.getByRole('button',{name:'Только необходимые'}).waitFor();await noBanner(cp);await cp.getByRole('button',{name:'Только необходимые'}).click();await hint(cp).waitFor();await cp.evaluate(()=>{const input=document.createElement('input');input.id='synthetic-form-input';document.body.append(input);input.focus();});await hint(cp).waitFor({state:'detached'});await cp.evaluate(()=>document.getElementById('synthetic-form-input').blur());await hint(cp).waitFor();await cp.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));await hint(cp).waitFor({state:'detached'});await noManual(cp);await cp.reload();await noBanner(cp);await openManual(cp);await cp.getByRole('button',{name:'Закрыть инструкцию об установке'}).click();await hint(cp).waitFor({state:'detached'});assert.equal(await cp.evaluate(()=>JSON.parse(localStorage.getItem('usd_pwa_install_hint_v1')).installed),true,'stale persisted marker stays only an automatic suppression, manual remains available');await consent.close();
 if(engine==='chromium'||process.env.USD_PWA_PLATFORM==='android'){
  const context=await contextFor(mobile('android',390));const page=await context.newPage();await page.goto(origin);
  await page.evaluate(()=>{const e=new Event('beforeinstallprompt',{cancelable:true});Object.defineProperties(e,{prompt:{value:async()=>{window.__installPromptCalls++;window.dispatchEvent(new Event('appinstalled'));}},userChoice:{value:Promise.resolve({outcome:'accepted'})}});window.dispatchEvent(e);});
  await hint(page).waitFor();assert.equal(await page.evaluate(()=>window.__installPromptCalls),0);
  await page.getByRole('button',{name:'Закрыть подсказку об установке'}).click();await hint(page).waitFor({state:'detached'});await openManual(page);assert.equal(await page.evaluate(()=>window.__installPromptCalls),0);await page.getByRole('button',{name:'Установить USD'}).waitFor();await page.screenshot({path:join(shots,'android-390-native.png')});
  await page.getByRole('button',{name:'Установить USD'}).click();await hint(page).waitFor({state:'detached'});assert.equal(await page.evaluate(()=>window.__installPromptCalls),1);assert.equal(await page.evaluate(()=>window.__pushPermissionCalls),0);assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('usd_pwa_install_hint_v1')).installed),true);await noManual(page);await page.reload();await noBanner(page);await openManual(page);await page.getByRole('button',{name:'Закрыть инструкцию об установке'}).click();await hint(page).waitFor({state:'detached'});await context.close();
 }
 console.log(`${engine} (${process.env.USD_PWA_PLATFORM||'default platform'}): 375/390/430 banner+guide+cooldown; desktop/standalone/offline; no push permission${engine==='chromium'||process.env.USD_PWA_PLATFORM==='android'?'; explicit-only simulated native prompt':''} PASS`);
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
