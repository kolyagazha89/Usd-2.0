// Production bundle on loopback, synthetic CMS menus only; all live requests blocked.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const engine=process.env.USD_BROWSER_ENGINE||'chromium';
const playwright=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.DIST||'frontend/dist');
const out=resolve(process.env.USD_NAV_QA_OUT||'candidate-nav-responsive',engine);
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.woff':'font/woff','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=resolve(dist,'.'+(extname(path)?path:'/index.html'));
  if(!file.startsWith(dist+sep))return void res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream'}).end(await readFile(file));
 }catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const menu=[
 ['/','Главная'],['/stages','Этапы'],['/results','Результаты'],['/records','Рекорды'],
 ['/hall-of-fame','Зал славы'],['/participants','Участники'],['/teams','Команды'],['/news','Новости'],
 ['/rules','Регламент'],['/documents','Документы'],['/partners','Партнёры'],['/cars','Автомобили'],
 ['/about','О чемпионате'],['/contacts','Контакты'],['/equipment','Оборудование'],['/tools','Калькуляторы'],['/market','USD Market'],
];
const widths=(process.env.USD_NAV_WIDTHS||'375,390,430,768,1024,1101,1440,1920').split(',').map(Number);
let browser;
try{
 browser=await playwright[engine].launch(getBrowserLaunchOptions());
 for(const width of widths){
  const mobile=width<=740;
  const context=await browser.newContext({viewport:{width,height:mobile?844:920},deviceScaleFactor:1,hasTouch:mobile,isMobile:mobile,serviceWorkers:'block',reducedMotion:'reduce'});
  try{
   let short=false;
   await context.route('**/*',async r=>{
    const url=new URL(r.request().url()),path=url.pathname;
    if(url.origin===base)return r.continue();
    if(!isCandidateApiRequest(url))return r.abort();
    if(r.request().method()!=='GET')return r.fulfill({status:401,json:{}});
    const rows=short?menu.slice(0,3):menu;
    const settings={branding:{},homepage:{showLiveResults:false,showLiveStream:false},features:{publicEquipment:true,audioTools:true,marketPilot:true},market:{storefrontPaused:false},navigation:{items:rows.map(([path,label],sortOrder)=>({path,label,enabled:true,sortOrder}))}};
    return r.fulfill({json:path==='/site-settings/public'?{settings}:[]});
   });
   const page=await context.newPage();page.setDefaultTimeout(15000);
   const failures=[];page.on('pageerror',err=>failures.push(err.message));
   const header=page.locator('.p-public-header'),nav=header.locator('.public-nav'),toggle=nav.locator('.public-nav-toggle'),links=nav.locator('.public-nav-links');
   const cookie=page.locator('.cookie-notice'),dock=page.locator('body>.u-mobile-dock');
   await page.goto(base);
   await links.locator('a[href="/market"]').waitFor({state:'attached'});
   await cookie.waitFor({state:'visible'});
   await page.evaluate(()=>document.fonts.ready);
   await page.waitForFunction(()=>document.querySelector('.p-public-header').getBoundingClientRect().height<=85);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
   assert.equal(await links.locator('a').count(),18,'a single canonical menu, no measurement duplicates');
   const compact=await nav.getAttribute('data-compact')==='true';
   if(width<=1440)assert.equal(compact,true,'crowded CMS menu should keep masthead in one row');
   if(compact){
    await toggle.click();
    await links.waitFor();
    assert.equal(await cookie.evaluate(e=>getComputedStyle(e).visibility),'hidden');
    if(mobile)assert.equal(await dock.evaluate(e=>getComputedStyle(e).visibility),'hidden');
    const box=await links.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1&&box.y+box.height<= (mobile?844:920));
    assert.ok(await page.locator('.public-nav-scrim').isVisible());
    assert.ok(await links.evaluate(el=>{
     const panel=el.getBoundingClientRect();
     return [...el.querySelectorAll('a')].every(a=>{
      const r=a.getBoundingClientRect();return r.width>0&&r.left>=panel.left-1&&r.right<=panel.right+1;
     });
    }),'every published link stays in the vertical menu rail, without desktop flex-column wrapping');
    const account=links.locator('.public-nav-login');await account.scrollIntoViewIfNeeded();await account.focus();
    await page.keyboard.press('Tab');assert.ok(await toggle.evaluate(el=>document.activeElement===el),'last link wraps keyboard focus');
    await page.screenshot({path:resolve(out,width+'-menu.png')});
    await page.keyboard.press('Escape');
    await links.waitFor({state:'hidden'});
    assert.equal(await cookie.evaluate(e=>getComputedStyle(e).visibility),'visible');
    if(mobile)assert.equal(await dock.evaluate(e=>getComputedStyle(e).visibility),'visible');
   }
   await page.screenshot({path:resolve(out,width+'-masthead.png')});
   if(width===1440){
    short=true;await page.reload();
    await page.waitForFunction(()=>document.querySelectorAll('.public-nav-links a').length===4&&document.querySelector('.public-nav').getAttribute('data-compact')==='false');
    assert.equal(await toggle.isVisible(),false,'short desktop menu stays inline');
    await page.setViewportSize({width:390,height:844});await toggle.waitFor();await toggle.click();await links.waitFor();
    await page.setViewportSize({width:1440,height:920});
    await page.waitForFunction(()=>document.querySelector('.public-nav').getAttribute('data-compact')==='false'&&document.querySelector('.public-nav-links').getAttribute('data-open')==='false');
    assert.equal(await page.locator('#public-content').evaluate(el=>el.inert),false,'resize restores background focus');
    assert.equal(await cookie.evaluate(el=>getComputedStyle(el).visibility),'visible');
   }
   assert.deepEqual(failures,[]);
   console.log(engine+' '+width+': complete CMS navigation, one-row masthead, overlay and keyboard checks passed');
  }finally{await context.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
