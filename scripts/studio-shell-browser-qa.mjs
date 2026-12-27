import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

// Only compiled assets and isolated synthetic studio rows; never real accounts or APIs.
const engine=process.env.USD_BROWSER_ENGINE||'chromium';
const {[engine]:browserType}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.USD_STUDIO_HUB_DIST||'frontend/dist'),shots=process.env.USD_QA_SHOTS;
if(shots)await mkdir(shots,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);
  if(!path.startsWith(dist+sep)&&path!==dist){res.writeHead(403).end();return}
  const type=extname(path)||'.html',data=await readFile(extname(path)?path:resolve(dist,'index.html'));
  res.writeHead(200,{'Content-Type':types[type]||'application/octet-stream'}).end(data);
 }catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const isStudioStyle=path=>/\/studio-route-shell-[^/]+\.css$/.test(path);
const id='studio-bca94023-dbe4-433f-82cb-40a02cb367a1',photo='fa999888-2222-4222-8222-000000000001';
const title='Тестовая мастерская 2412',workId='00b8a947-550c-4c78-a8b8-8ee780ff2ee2';
const cover=await readFile(new URL('./qa-fixtures/garage-speaker.png',import.meta.url));
const logo='fa999888-2222-4222-8222-000000000002',mark=await readFile(new URL('./qa-fixtures/studio-mark.png',import.meta.url));
const row={id,name:title,tier:'STUDIO',studioPlacement:'USD_PRO',isActive:true,isPublished:true,studioProfile:{logoPhotoId:logo,city:'Тюмень',verifiedOn:'2026-12-16',contactUrl:'https://example.test/contact',services:['Настройка DSP'],works:[{id:workId,title:'Тестовая работа',description:'Проверка',photos:[{id:photo}]}]}};
let browser;
try{
 browser=await browserType.launch(getBrowserLaunchOptions());
 for(const width of getCandidateQaOptions().widths){
  const context=await browser.newContext({viewport:{width,height:width<=740?780:960},reducedMotion:'reduce',serviceWorkers:'block'});
  let feature=true,gate=null,imageRequests=0,styleRequests=0,holdStyles=false,releaseStyles;
  const stylesGate=new Promise(r=>releaseStyles=r);
  try{
   // This is a new loopback-only browser context, not a production preference.
   await context.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
   await context.route('**/*',async r=>{
    const url=new URL(r.request().url()),path=url.pathname;
    if(url.origin===base){
     if(isStudioStyle(path)){styleRequests++;if(holdStyles)await stylesGate}
     return r.continue();
    }
    if(!isCandidateApiRequest(url))return r.abort();
    if(path==='/auth/refresh'||path==='/auth/me')return r.fulfill({status:401,json:{}});
    if(path==='/site-settings/public'){
     if(gate)await gate;
     const settings={features:feature===undefined?{}:{usdPro:feature},homepage:{blocks:[]},branding:{},partners:[row],legal:{}};
     return r.fulfill({json:{settings}});
    }
    if(path.endsWith('/photos/'+logo))return r.fulfill({contentType:'image/png',body:mark});
    if(path.endsWith('/photos/'+photo)){imageRequests++;return r.fulfill({contentType:'image/png',body:cover})}
    return r.fulfill({json:[]});
   });
   const home=await context.newPage();
   await home.goto(base+'/',{waitUntil:'load'});await home.locator('main.p-home-main').waitFor();
   assert.equal(styleRequests,0,'the homepage must not fetch studio route styles');
   const homePalette=await home.locator('.usd-live').evaluate(el=>({bg:getComputedStyle(el).backgroundColor,image:getComputedStyle(el).backgroundImage}));
   await home.close();
   holdStyles=true;
   const page=await context.newPage();page.setDefaultTimeout(7500);
   const main=page.locator('main#public-content');
   const capture=async name=>{if(shots){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(shots,engine+'-'+name+'-'+width+'.png')})}};
   const layout=async selector=>main.evaluate((el,selector)=>{
    const rect=n=>{const {top,left,width,height}=n.getBoundingClientRect();return {top,left,width,height}};
    return {heading:rect(el.querySelector('.public-page-heading h1')),search:rect(el.querySelector(selector)),bg:getComputedStyle(el.closest('.usd-live')).backgroundColor,image:getComputedStyle(el.closest('.usd-live')).backgroundImage,
      fits:document.documentElement.scrollWidth<=window.innerWidth+1};
   },selector);
   const catalogueGeometry=async pending=>main.evaluate((el,pending)=>{
    const grid=el.querySelector(pending?'.studio-load-catalogue-grid':'.studio-hub-list');
    const card=grid.firstElementChild,media=card.querySelector(pending?'.studio-load-logo':'.studio-public-logo');
    const {x,y,width}=card.getBoundingClientRect(),photo=media.getBoundingClientRect();
    return {x,y,width,columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,height:card.getBoundingClientRect().height,logoRatio:photo.width/photo.height};
   },pending);
   let release;
   gate=new Promise(r=>release=r);
   await Promise.all([
    page.waitForRequest(req=>isStudioStyle(new URL(req.url()).pathname)),
    page.goto(base+'/usd-pro?view=studios',{waitUntil:'domcontentloaded'})
   ]);
   const loading=main.getByRole('status',{name:'Проверяем публикацию студий'});
   try{
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.equal(await loading.isVisible(),false,'a delayed studio stylesheet must not reveal an unstyled shell');
    assert.equal(await main.getByText(title,{exact:true}).count(),0);
   }finally{releaseStyles()}
   await loading.waitFor();
   assert.equal(styleRequests,1,'studio entry should fetch its stylesheet only once');
   await page.evaluate(()=>document.fonts.ready);
   assert.equal(await main.getByText(title,{exact:true}).count(),0);
   assert.equal(imageRequests,0);
   const before=await layout('.studio-load-search'),pendingGrid=await catalogueGeometry(true);await capture('pending');
   gate=null;release();
   const card=main.getByRole('link',{name:'Открыть карточку: '+title});await card.waitFor();
   await card.locator('img.studio-public-logo').evaluate(img=>img.decode());
   assert.equal(imageRequests,0,'directory must not fetch article covers');
   const after=await layout('.studio-hub-search'),readyGrid=await catalogueGeometry(false);await capture('ready');
   for(const axis of ['top','left','width','height'])assert.ok(Math.abs(before.heading[axis]-after.heading[axis])<2,JSON.stringify({axis,before,after}));
   assert.ok(Math.abs(before.search.top-after.search.top)<4,JSON.stringify({before,after}));
   assert.equal(pendingGrid.columns,readyGrid.columns,'reserve the same number of columns as the real catalogue');
   for(const axis of ['x','y','width'])assert.ok(Math.abs(pendingGrid[axis]-readyGrid[axis])<4,JSON.stringify({axis,pendingGrid,readyGrid}));
   assert.ok(Math.abs(pendingGrid.logoRatio-1)<0.01&&Math.abs(readyGrid.logoRatio-1)<0.01,'both states reserve square studio identity');
   assert.ok(pendingGrid.height<240&&readyGrid.height<240,'catalogue uses compact cards, not article-sized skeletons');
   assert.equal(before.bg,homePalette.bg);assert.equal(before.image,homePalette.image);
   assert.equal(after.bg,homePalette.bg);assert.equal(after.image,homePalette.image);assert.ok(before.fits&&after.fits);
   await card.click();const profile=main.getByRole('article',{name:'Карточка студии'});await profile.waitFor();
   const logoBox=await profile.locator('.studio-public-logo').evaluate(async img=>{await img.decode();const r=img.getBoundingClientRect();return {width:r.width,height:r.height,fit:getComputedStyle(img).objectFit}});
   assert.ok(logoBox.width>=91&&Math.abs(logoBox.height-logoBox.width)<1&&logoBox.fit==='contain',JSON.stringify(logoBox));
   const profilePalette=await profile.evaluate(el=>({bg:getComputedStyle(el.closest('.usd-live')).backgroundColor,image:getComputedStyle(el.closest('.usd-live')).backgroundImage,fit:document.documentElement.scrollWidth<=innerWidth+1}));
   assert.equal(profilePalette.bg,homePalette.bg);assert.equal(profilePalette.image,homePalette.image);assert.ok(profilePalette.fit);
   assert.ok(await profile.getByRole('link',{name:'Связаться со студией'}).isVisible());
   await capture('profile');
   await profile.getByRole('link',{name:'Все студии автозвука'}).click();await card.waitFor();
   // A previous valid publication response is in the shared settings cache.
   // New authoritative direct-entry responses without the required boolean gate
   // must fail closed even if they contain otherwise renderable partner rows.
   for(const malformed of [undefined,'true',null]){
    feature=malformed;const previousRequests=imageRequests;
    await card.click();
    const error=main.getByRole('alert').filter({hasText:'Не удалось проверить публикацию студий.'});await error.waitFor();
    assert.equal(await main.getByText(title,{exact:true}).count(),0);
    assert.equal(await main.getByText('Тестовая работа',{exact:true}).count(),0);
    assert.equal(imageRequests,previousRequests);
    if(malformed===undefined)await capture('error');
    feature=true;await error.getByRole('button',{name:'Повторить загрузку'}).click();
    await main.getByRole('article',{name:'Карточка студии'}).waitFor();
    await main.getByRole('link',{name:'Все студии автозвука'}).click();await card.waitFor();
   }
   // The catalogue itself must also reject the malformed flag after a search.
   feature=undefined;
   const search=main.getByRole('searchbox',{name:'Название или услуга'});
   await search.fill('DSP');await search.press('Enter');
   const searchError=main.getByRole('alert').filter({hasText:'Не удалось проверить публикацию студий.'});await searchError.waitFor();
   assert.equal(await main.getByRole('link',{name:'Открыть карточку: '+title}).count(),0);
   await capture('catalogue-error');
   feature=true;await searchError.getByRole('button',{name:'Повторить загрузку'}).click();await card.waitFor();
   feature=false;
   await card.click();
   await main.getByText('Каталог студий автозвука пока недоступен',{exact:true}).waitFor();
   assert.equal(await main.getByText(title,{exact:true}).count(),0);
   console.log(JSON.stringify({engine,width,before,after}));
  }finally{await context.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
