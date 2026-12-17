// Real built UI on loopback; the only API responses are synthetic. No external requests.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const {chromium}=load('playwright');
const root=resolve('frontend/dist'),out=resolve('candidate-market-receiving');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{
  let body,type;
  try{body=await readFile(file);type=mime[extname(file)];}
  catch{body=await readFile(join(root,'index.html'));type=mime['.html'];}
  res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const loopback='http://127.0.0.1:'+server.address().port;
const hostTest=process.env.USD_TEST_SEPARATE_MARKET==='1';
const sport='https://sports.usd.test:55443',base=hostTest?'https://market.usd.test:55443':loopback;
const browser=await chromium.launch(getBrowserLaunchOptions());

try{
 for(const width of [390,1440]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  const user={id:'fixture-owner',role:'PARTICIPANT',email:'buyer@example.invalid'};
  const point={id:'pickup',name:'Учебный склад',pickupNote:'Учебный вход'};
  const pickup={method:'PICKUP',warehouseId:point.id,label:point.name};
  const courier={method:'COURIER',warehouseId:point.id,label:point.name};
  const event={method:'EVENT',warehouseId:point.id,stageId:'fixture-stage',label:'Учебный этап'};
  const line={skuId:'fixture-shirt',title:'Футболка USD',variant:'M',priceMinor:150000,quantity:1,available:4};
  const product={id:'fixture-product',title:line.title,category:'CLOTHING',description:'Синтетический товар',
   variants:[{id:line.skuId,code:'SHIRT',variant:line.variant,priceMinor:line.priceMinor,points:[{id:point.id,available:4}]}]};
  const id='fixture-order-1',order={id,state:'HELD',createdAt:'2026-12-16T12:15:00Z',expiresAt:'2026-12-16T12:30:00Z',currency:'RUB',
   totalMinor:150000,warehouse:point,receivingMethod:'PICKUP',receivingStageId:null,
   lines:[{id:'fixture-line',...line,skuCode:'SHIRT',subtotalMinor:150000}]};
  const checkoutQuote={method:'PICKUP',destination:null,eventId:null,locationLabel:point.name,goodsMinor:150000,feeMinor:0,totalMinor:150000,currency:'RUB'};
  const destinations=['DEMO_CITY','DEMO_REGION'].map((destination,i)=>({...checkoutQuote,method:'COURIER',destination,
   locationLabel:i?'Тестовый регион':'Тестовый город',feeMinor:i?49000:29000,totalMinor:i?199000:179000}));
  let loggedIn=false,cancelled=false,lost=false,optionsRead=0,heldCourier=false,heldEvent=false,needsReview=false,activeUser=user,sandboxEnabled=true,marketEnabled=true;
  const posts=[];
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),path=url.pathname;
   if(url.origin===loopback)return route.continue();
   if(hostTest&&(url.origin===base||url.origin===sport)){
    const file=resolve(root,'.'+path);
    if(file!==root&&!file.startsWith(root+sep))return route.abort();
    try{
     if(request.isNavigationRequest())return route.fulfill({body:await readFile(join(root,'index.html')),contentType:mime['.html']});
     return route.fulfill({body:await readFile(file),contentType:mime[extname(file)]??'application/octet-stream'});
    }catch{return route.fulfill({status:404})}
   }
   if(!isCandidateApiRequest(url))return route.abort();
   if(path==='/auth/login'){loggedIn=true;return route.fulfill({status:201,json:{user,accessToken:'synthetic-only'}})}
   if(path==='/auth/refresh')return loggedIn?route.fulfill({json:{user:activeUser,accessToken:'synthetic-only'}}):route.fulfill({status:401,json:{}});
   if(path==='/auth/me')return route.fulfill({json:activeUser});
   if(path==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:marketEnabled,marketSandbox:sandboxEnabled},navigation:{items:[{id:'home',label:'Главная',path:'/',enabled:true},{id:'market',label:'USD Market',path:'/market',enabled:true}]}}}});
   if(path==='/market/status')return route.fulfill({json:{enabled:marketEnabled,storefrontOpen:marketEnabled,sandbox:sandboxEnabled}});
   if(path==='/market/points')return route.fulfill({json:[point]});
   if(path==='/market/catalog')return route.fulfill({json:{enabled:marketEnabled,items:[product,...Array.from({length:10},(_,i)=>({...product,id:'sku'+i,title:'Серия '+(i+1)}))],hasMore:false}});
   if(path==='/market/catalog/'+product.id)return route.fulfill({json:product});
   if(path==='/market/receiving-options'){
    optionsRead++;assert.match(url.searchParams.get('basket'),/^fixture-shirt:[12]$/);
    return route.fulfill({json:{options:!sandboxEnabled?[pickup]:cancelled?[pickup,courier]:[pickup,courier,event]}});
   }
   if(path==='/market/orders'&&request.method()==='POST'){
    assert.ok(loggedIn);const body=request.postDataJSON();posts.push(body);
    if(body.receivingMethod==='EVENT'){
     assert.equal(body.receivingStageId,event.stageId);
     cancelled=true;
     return route.fulfill({status:409,json:{code:'MARKET_RECEIVING_UNAVAILABLE',message:'На этом этапе больше нельзя получить заказ.'}});
    }
    assert.equal(body.receivingMethod,'PICKUP');assert.equal(body.receivingStageId,undefined);
    if(!lost){lost=true;return route.abort('failed')}
    return route.fulfill({status:201,json:order});
   }
   if(path==='/market/orders/me/'+id)return route.fulfill({json:heldCourier?{...order,receivingMethod:'COURIER'}:needsReview?{...order,receivingMethod:null,receivingStageId:null,receivingNeedsReview:true}:heldEvent?{...order,receivingMethod:'EVENT',receivingStageId:event.stageId}:order});
   if(path==='/market/sandbox/orders/'+id)return route.fulfill({json:{enabled:true,options:[checkoutQuote,...destinations],plan:needsReview?{...checkoutQuote,id:'existing-plan',version:1}:null,state:order.state}});
   return route.fulfill({json:[]});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  const header=page.locator('.usd-storefront-header');
  const cartKey='usd:market:pilot-cart-v1';
  if(hostTest){
   marketEnabled=false;await page.goto(sport+'/');
   await page.getByRole('button',{name:'Только необходимые',exact:true}).click();
   assert.equal(await page.getByRole('link',{name:'USD Market',exact:true}).count(),0);
   marketEnabled=true;await page.reload();
   const entry=page.locator('footer').getByRole('link',{name:'USD Market',exact:true});
   assert.equal(await entry.getAttribute('href'),'/market');
   await entry.click();await page.waitForURL(sport+'/market');
   await header.getByRole('link',{name:'Корзина',exact:true}).waitFor();
   await page.goto(base+'/');await page.waitForURL(base+'/market');
   await page.getByRole('button',{name:'Только необходимые',exact:true}).click();
   await header.getByRole('link',{name:'Корзина',exact:true}).waitFor();
   assert.equal(await page.getByRole('navigation',{name:'Основная навигация'}).count(),0);
   assert.equal(await page.getByRole('navigation',{name:'Быстрые переходы'}).count(),0);
   assert.ok(await header.evaluate(el=>Math.abs(el.getBoundingClientRect().top)<2),'no inherited sports header spacer');
   await page.evaluate(()=>window.scrollTo(0,600));await page.waitForFunction(()=>window.scrollY>=100);
   assert.ok(await header.evaluate(el=>Math.abs(el.getBoundingClientRect().top)<2));
   await page.evaluate(()=>window.scrollTo(0,0));
   if(width===390){
    const toggle=header.getByRole('button',{name:'Открыть меню магазина'});
    await toggle.click();
    const menu=header.getByRole('navigation',{name:'Меню USD Market'});
    assert.ok(await menu.getByRole('link',{name:'Мои заказы',exact:true}).isVisible());
    assert.equal(await menu.getByRole('link',{name:'Корзина'}).count(),0);
    await page.keyboard.press('Escape');
    assert.ok(await toggle.evaluate(el=>el===document.activeElement));
    await toggle.evaluate(el=>el.blur());
   }
   await page.screenshot({path:join(out,'shop-host-'+width+'.png')});
  }
  await page.goto(base+'/market/product/'+product.id);
  if(!hostTest)await page.getByRole('button',{name:'Только необходимые',exact:true}).click();
  const pdp=page.getByRole('region',{name:'Карточка товара'});
  const add=pdp.getByRole('button',{name:'В корзину',exact:true});
  await add.waitFor();
  assert.ok(await add.isEnabled());
  assert.equal(await pdp.getByRole('combobox',{name:'Способ получения'}).count(),0);
  assert.equal(await pdp.getByRole('combobox',{name:'Этап',exact:true}).count(),0);
  assert.equal(await pdp.getByText(point.pickupNote).count(),0);
  await add.click();
  const before=await page.evaluate(key=>JSON.parse(sessionStorage.getItem(key)),cartKey);
  assert.equal(before.point,null);assert.equal(before.receiving,undefined);
  await pdp.getByRole('link',{name:'Открыть корзину'}).click();
  const eventRadio=page.getByRole('radio',{name:'Получение на этапе · '+event.label});
  await eventRadio.waitFor();
  assert.equal(await page.getByRole('radio',{checked:true}).count(),0);
  await eventRadio.check();
  await page.getByRole('link',{name:'Войти для оформления'}).click();
  await page.getByLabel('Email',{exact:true}).fill(user.email);
  await page.getByLabel('Пароль',{exact:true}).fill('not-a-real-password');
  await page.locator('form').getByRole('button',{name:'Войти',exact:true}).click();
  await page.waitForURL(base+'/market/cart');
  await header.getByRole('link',{name:'Корзина, товаров: 1'}).waitFor();
  assert.ok(await page.getByRole('radio',{name:'Получение на этапе · '+event.label}).isChecked());
  const reserve=page.getByRole('button',{name:'Оформить тестовый резерв',exact:true});
  await reserve.click();
  await page.getByText('Выбранный способ недоступен. Товары остались в корзине.',{exact:false}).waitFor();
  await page.getByRole('radio',{name:'Тестовая доставка'}).waitFor();
  assert.ok(await reserve.isDisabled());assert.equal(posts.length,1);
  assert.equal(await page.getByRole('radio',{checked:true}).count(),0);
  assert.equal(await page.getByRole('radio',{name:'Получение на этапе · '+event.label}).count(),0);
  assert.ok(await page.getByRole('heading',{name:line.title}).isVisible());
  assert.equal(await page.locator('output[aria-label="Количество"]').textContent(),'1');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
  await page.screenshot({path:join(out,'event-withdrawn-'+width+'.png'),fullPage:true});
  await page.getByRole('radio',{name:'Самовывоз · '+point.name}).check();
  await reserve.click();
  await page.getByRole('button',{name:'Проверить статус резерва'}).waitFor();
  assert.ok(await page.getByRole('button',{name:'Очистить корзину'}).isDisabled());
  activeUser={...user,id:'fixture-other'};
  await page.reload();
  await page.getByText('Для проверки резерва войдите в тот аккаунт',{exact:false}).waitFor();
  assert.ok(await page.getByRole('button',{name:'Проверить статус резерва'}).isDisabled());
  assert.equal(posts.length,2);
  activeUser=user;
  await page.reload();
  await page.getByRole('button',{name:'Проверить статус резерва'}).click();
  await page.waitForURL(base+'/market/orders/'+id);
  await page.getByRole('heading',{name:'Тестовый заказ №'+id.slice(0,8)}).waitFor();
  assert.equal(posts.length,3);assert.notEqual(posts[0].requestKey,posts[1].requestKey);assert.equal(posts[1].requestKey,posts[2].requestKey);
  assert.ok(optionsRead>=3);
  const quote=page.getByRole('form',{name:'Способ получения'});
  await quote.getByText('Самовывоз',{exact:true}).waitFor();
  assert.equal(await quote.locator('select,input[type="radio"]').count(),0);
  assert.ok(await quote.getByRole('button',{name:'Подтвердить способ и сумму'}).isEnabled());

  // Courier is already known. Only the missing destination can be chosen.
  heldCourier=true;
  await page.reload();
  const city=quote.getByRole('radio',{name:/Тестовый город/});
  await city.waitFor();
  assert.equal(await quote.getByRole('radio').count(),2);
  assert.equal(await quote.getByRole('radio',{checked:true}).count(),0);
  assert.equal(await quote.locator('select').count(),0);
  assert.ok(await quote.getByRole('button',{name:'Подтвердить способ и сумму'}).isDisabled());
  const fee=quote.getByText(/290\s*₽/);
  const label=quote.getByText('Тестовый город',{exact:true});
  const priceRect=await fee.boundingBox(),labelRect=await label.boundingBox();
  assert.ok(priceRect.x>labelRect.x&&Math.abs(priceRect.y-labelRect.y)<5,'fee must stay alongside destination');
  await city.check();
  assert.match((await quote.innerText()).replace(/\s/g,''),/1790₽/);
  assert.equal(posts.length,3);
  heldCourier=false;

  // The participant saved an EVENT hold earlier, but that event was later
  // cancelled. On another visit the server still has the old selection.
  heldEvent=true;
  await page.reload();
  await page.getByText('Прежний способ недоступен. Резерв сохранён.',{exact:false}).waitFor();
  const receiving=page.getByRole('radio',{name:'Самовывоз · '+point.name,exact:true});
  const confirm=page.getByRole('button',{name:'Подтвердить способ и сумму'});
  assert.ok(!(await receiving.isChecked()));
  assert.ok(await confirm.isDisabled());
  await receiving.check();
  assert.ok(await confirm.isEnabled());
  needsReview=true;
  await page.reload();
  await page.getByText('Не удалось восстановить сохранённый способ.',{exact:false}).waitFor();
  assert.ok(!(await receiving.isChecked()));
  assert.ok(await confirm.isDisabled());
  needsReview=false;

  // If the buyer chose an event in the basket, visited a product, and
  // returned after cancellation, the old choice is never silently replaced.
  cancelled=false;
  await page.goto(base+'/market/product/'+product.id);await add.click();
  await pdp.getByRole('link',{name:'Открыть корзину'}).click();
  await eventRadio.check();
  await page.goto(base+'/market/product/'+product.id);
  await header.getByRole('link',{name:'Корзина, товаров: 1'}).waitFor();
  cancelled=true;
  await header.getByRole('link',{name:'Корзина, товаров: 1'}).click();
  await page.getByText('Выбранный способ недоступен. Товары остались в корзине.',{exact:false}).waitFor();
  assert.equal(await page.getByRole('radio',{checked:true}).count(),0);
  assert.ok(await reserve.isDisabled());
  assert.equal(posts.length,3);
  sandboxEnabled=false;cancelled=false;
  await page.reload();
  await page.getByRole('radio',{name:'Самовывоз · '+point.name}).waitFor();
  assert.equal(await page.getByRole('radio',{name:'Тестовая доставка'}).count(),0);
  assert.equal(await eventRadio.count(),0);
  if(hostTest){
   await page.goto(base+'/stages');await page.waitForURL(base+'/market');
   await header.getByRole('link',{name:'Корзина, товаров: 1'}).waitFor();
   assert.equal(await page.getByRole('navigation',{name:'Основная навигация'}).count(),0);
   await page.locator('footer').getByRole('link',{name:'К сайту чемпионата'}).click();
   await page.waitForURL(sport+'/');
   assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),cartKey),null);
   const legacy={point,lines:[{...line,skuId:'legacy-sku'}],requestKey:null};
   await page.evaluate(({key,value})=>sessionStorage.setItem(key,JSON.stringify(value)),{key:cartKey,value:legacy});
   await page.reload();
   const legacyEntry=page.locator('footer').getByRole('link',{name:'USD Market',exact:true});
   assert.equal(await legacyEntry.getAttribute('href'),'/market');
   await legacyEntry.click();await page.waitForURL(sport+'/market');
   await header.getByRole('link',{name:'Корзина, товаров: 1'}).waitFor();
   assert.equal(await page.locator('a[href^="'+base+'"]').count(),0);
   assert.equal((await page.evaluate(key=>JSON.parse(sessionStorage.getItem(key)),cartKey)).lines[0].skuId,'legacy-sku');
   await page.goto(base+'/market');
   assert.equal((await page.evaluate(key=>JSON.parse(sessionStorage.getItem(key)),cartKey)).lines[0].skuId,line.skuId);
   console.log(width+': admin-gated separate host, no sports chrome, sticky cart/menu, legacy and separate carts kept apart');
  }
  await context.close();
  console.log(width+': product add without a receiving choice; basket event survived login; cross-account replay blocked; pre-reserve cancellation preserved basket; cancellation during reservation preserved basket and forced explicit alternative, lost response recovered with same request key after reload; held order never substituted an unavailable event');
 }
} finally {
 await browser.close();
 await new Promise(done=>server.close(done));
}
