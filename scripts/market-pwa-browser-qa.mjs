// Exercise the built UI with the optional shop host enabled. All requests are
// intercepted. Display-mode emulation is not a physical home-screen install.
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {extname,join,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const engine=process.env.USD_MARKET_QA_ENGINE==='webkit'?'webkit':'chromium';
const dist=resolve(process.env.USD_MARKET_QA_DIST??'frontend/dist');
const out=resolve('candidate-market-pwa-'+engine);
const site='https://sports.usd.test:55443',shop='https://market.usd.test:55443';
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
const manifest=JSON.parse(await readFile(join(dist,'manifest.webmanifest'),'utf8'));
assert.deepEqual([manifest.id,manifest.start_url,manifest.scope,manifest.display],['/','/','/','standalone']);
const user={id:'fixture-buyer',role:'PARTICIPANT',email:'buyer@example.invalid'};
const point={id:'test-pickup',name:'Демо'};
const product={id:'demo-shirt',title:'Футболка USD',category:'CLOTHING',description:'Демо',
 variants:[{id:'demo-m',code:'DEMO-M',variant:'M',priceMinor:180000,points:[{id:point.id,available:4}]}]};
const link=(scope,name)=>scope.getByRole('link',{name,exact:true});
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const browser=await load('playwright')[engine].launch(getBrowserLaunchOptions());
await mkdir(out,{recursive:true});
try{
 for(const [width,mode] of [[320,'standalone'],[390,'ios'],[1440,'browser']]){
  const context=await browser.newContext({viewport:{width,height:width===320?640:844},hasTouch:width<800,
   isMobile:width<800,reducedMotion:'reduce',serviceWorkers:'block'});
  const documents=[],errors=[];
  let refreshes=0,logins=0,privateReads=0,enabled=true,paused=false,restoring;
  let settingsDown=false,staff=false;
  await context.addInitScript(mode=>{
   if(mode==='ios')Object.defineProperty(navigator,'standalone',{value:true});
   if(mode==='standalone'){
    const original=matchMedia.bind(window);
    window.matchMedia=query=>query==='(display-mode: standalone)'?{matches:true}:original(query);
   }
  },mode);
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),path=url.pathname;
   if(request.isNavigationRequest())documents.push(request.url());
   if(url.origin===site||url.origin===shop){
    const file=resolve(dist,'.'+(request.isNavigationRequest()?'/index.html':path));
    if(!file.startsWith(dist+sep))return route.abort();
    try{return await route.fulfill({body:await readFile(file),contentType:mime[extname(file)]??'application/octet-stream'})}
    catch{return route.fulfill({status:404})}
   }
   if(!isCandidateApiRequest(url))return route.abort();
   if(path==='/auth/refresh'){refreshes++;await restoring;return route.fulfill({json:{user:staff?{...user,role:'ADMIN'}:user,accessToken:'synthetic-only'}})}
   if(path==='/auth/login'){logins++;return route.fulfill({status:401,json:{}})}
   if(path==='/auth/me')return route.fulfill({json:user});
   if(path==='/site-settings/public'&&settingsDown)return route.fulfill({status:503,json:{}});
   if(path==='/market/sandbox/desk')return route.fulfill({json:{enabled:staff}});
   if(path==='/site-settings/public')return route.fulfill({json:{settings:{
    branding:{siteName:'USD'},features:{marketPilot:enabled,marketSandbox:staff},market:{storefrontPaused:paused},
    navigation:{items:[{path:'/',label:'Главная'},{path:'/market',label:'Магазин USD',enabled:true}]},
   }}});
   if(path==='/market/status')return route.fulfill({json:{enabled,storefrontOpen:enabled&&!paused}});
   if(path==='/market/points')return route.fulfill({json:[point]});
   if(path==='/market/catalog')return route.fulfill({json:{enabled,items:[product],hasMore:false}});
   if(path==='/market/catalog/'+product.id)return route.fulfill({json:product});
   if(path==='/market/receiving-options')return route.fulfill({json:{options:[{method:'PICKUP',warehouseId:point.id,label:point.name}]}});
   if(path==='/market/orders/me'){
    if(request.headers().authorization!=='Bearer synthetic-only')return route.fulfill({status:403,json:{}});
    privateReads++;return route.fulfill({json:{items:[],hasMore:false}});
   }
   return route.fulfill({json:[]});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror',error=>errors.push(error.message));
  const header=page.locator('.usd-storefront-header'),sportsMenu=page.locator('.public-nav'),footer=page.locator('footer');
  const cart=link(header,'Корзина, товаров: 1');
  const noOrders=page.getByText('У вас пока нет заказов.',{exact:true});
  const entry=scope=>link(scope,'Магазин USD');
  const openShopMenu=async()=>{
   if(width<=860)await button(header,'Открыть меню магазина').click();
   return header.getByRole('navigation',{name:width<=860?'Меню USD Market':'Магазин USD'});
  };
  await page.goto(site+'/');
  await button(page,'Только необходимые').click();
  await sportsMenu.locator('a[href="/participant"]').waitFor({state:'attached'});
  if(width<1101)await button(sportsMenu,'Открыть меню').click();
  const target=entry(sportsMenu);
  assert.equal(await target.getAttribute('href'),'/market','sports menu must stay inside the app');
  await target.click();await page.waitForURL(site+'/market');
  assert.equal(await sportsMenu.count(),0);
  await link(page,'Открыть товар: '+product.title).click();
  await page.waitForURL(site+'/market/product/'+product.id);
  await button(page,'В корзину').click();
  await cart.click();await page.waitForURL(site+'/market/cart');
  await button(page,'Оформить тестовый резерв').waitFor();
  assert.equal(await link(page,'Войти для оформления').count(),0);
  assert.equal(await page.locator('a[href^="'+shop+'"]').count(),0);
  await page.goBack();await page.waitForURL(site+'/market/product/'+product.id);
  await page.goBack();await page.waitForURL(site+'/market');
  await page.goBack();await page.waitForURL(site+'/');
  const entryAgain=entry(width<740?page.locator('.u-mobile-dock'):footer);
  assert.equal(await entryAgain.getAttribute('href'),'/market');
  await entryAgain.click();
  await cart.waitFor();
  await link(await openShopMenu(),'Мои заказы').click();
  await noOrders.waitFor();
  assert.equal(privateReads,1);
  const menu=await openShopMenu();
  const home=link(menu,'К чемпионату');
  assert.equal(await home.getAttribute('href'),'/');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
  await page.screenshot({path:join(out,'return-'+width+'.png')});
  await home.click();await page.waitForURL(site+'/');
  await entry(footer).click();
  await cart.click();await page.waitForURL(site+'/market/cart');
  assert.equal(await page.locator('output[aria-label="Количество"]').textContent(),'1');
  // Do not tear down the current document before the basket's read has completed.
  await page.locator('main .usd-retail-method').first().waitFor();
  assert.deepEqual(documents,[site+'/'],'one HTML document, including the return from Market');
  assert.equal(context.pages().length,1);assert.equal(refreshes,1);assert.equal(logins,0);
  console.log(engine,browser.version(),width,mode,'menu → product → basket → Back ×3 → re-entry → orders → USD → basket: 1 document / 1 boot / 0 logins');

  await page.goto(site+'/market/product/'+product.id);
  await button(page,'В корзину').waitFor();
  await cart.waitFor();
  await page.reload();
  await button(page,'В корзину').waitFor();
  await cart.waitFor();
  assert.equal(page.url(),site+'/market/product/'+product.id);
  // A slow session restore must not make an existing customer sign in again.
  for(const path of ['/market/orders','/market/cart']){
   let resume;
   restoring=new Promise(resolve=>{resume=resolve});
   await page.goto(site+path);
   try{
    await header.waitFor();
    if(path.endsWith('/orders')){
     await page.locator('main [role="status"]').waitFor();
     assert.equal(await page.locator('main a[href^="/login"]').count(),0);
    }else{
     await page.getByRole('status').filter({hasText:'Восстанавливаем корзину…'}).waitFor();
     assert.equal(await page.getByRole('heading',{name:'Корзина пуста'}).count(),0);
     assert.equal(await page.locator('output[aria-label="Количество"]').count(),0,'cart remains private until account restore');
     assert.equal(await link(page,'Войти для оформления').count(),0);
    }
   }finally{resume()}
   if(path.endsWith('/orders')){
    await noOrders.waitFor();
    assert.doesNotMatch(await page.locator('main').innerText(),/Новые материалы появятся/);
   }else{
    await button(page,'Оформить тестовый резерв').waitFor();
    assert.equal(await page.locator('output[aria-label="Количество"]').textContent(),'1');
   }
  }
  assert.equal(logins,0);
  console.log(engine,width,'slow session restore: no login prompt on orders or basket');
  // Positive control: this build really recognizes the separate domain.
  await page.goto(shop+'/');await page.waitForURL(shop+'/market');
  await button(page,'Только необходимые').click();
  await link(header,'Корзина').waitFor();
  assert.equal(await link(footer,'К сайту чемпионата').getAttribute('href'),site+'/');
  paused=true;
  await page.goto(site+'/market');
  await page.getByRole('heading',{name:'Витрина USD Market временно закрыта'}).waitFor();
  await link(page.locator('main'),'Мои заказы').click();
  await noOrders.waitFor();
  assert.equal(await link(page.locator('main'),'К каталогу').count(),0);
  await link(footer,'К сайту чемпионата').click();await sportsMenu.waitFor();
  await sportsMenu.locator('a[href="/participant"]').waitFor({state:'attached'});
  assert.equal(await page.locator('a[href*="/market"]').count(),0);
  enabled=false;paused=false;
  await page.goto(site+'/market');
  await page.getByRole('heading',{name:'USD Market пока недоступен'}).waitFor();
  assert.equal(await header.locator('a[href="/market/cart"]').count(),0);
  console.log(engine,width,'direct shop isolated; paused orders retained; disabled cart hidden');

  // A bad settings response must not strand the installed app on a retry screen.
  settingsDown=true;enabled=true;
  await page.goto(site+'/market');
  await button(page,'Повторить загрузку').waitFor();
  const exit=link(page,'К сайту чемпионата');
  assert.equal(await exit.count(),1);
  assert.equal(await exit.getAttribute('href'),'/');
  const docCount=documents.length;
  settingsDown=false;
  await exit.click();await page.waitForURL(site+'/');
  await sportsMenu.waitFor();
  assert.equal(documents.length,docCount);
  console.log(engine,width,'settings 503: same-document exit to USD');

  if(width===390){
   // The two extra staff actions must not double the sticky header's height
   // or push the return action off the bottom of a short landscape screen.
   // The next isolated scenario navigates away from the restored sports home.
   await page.waitForLoadState('networkidle');
   staff=true;
   await page.goto(site+'/market');
   await header.locator('.usd-storefront-nav-desk').first().waitFor({state:'attached'});
   await cart.waitFor();
   await page.evaluate(()=>document.fonts.ready);
   for(const w of [861,1024,1080,1920]){
    await page.setViewportSize({width:w,height:768});
    const nav=header.locator('.usd-storefront-nav');
    await link(nav,'Управление').waitFor();
    assert.equal(await nav.locator('a').evaluateAll(links=>new Set(links.map(a=>a.offsetTop)).size),1,'staff navigation wraps at '+w);
   }
   for(const [w,h] of [[768,1024],[667,275]]){
    await page.setViewportSize({width:w,height:h});
    const panel=await openShopMenu();
    await link(panel,'Управление').waitFor();
    assert.ok(await panel.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
    if(w===768)await button(header,'Закрыть меню магазина').click();
    else await link(panel,'К чемпионату').click();
   }
   await page.waitForURL(site+'/');
   console.log(engine,'staff menu: 667×275 landscape exit, 768, 861, 1024, 1080, 1920');
  }
  assert.deepEqual(errors,[]);
  await context.close();
 }
}finally{await browser.close()}
