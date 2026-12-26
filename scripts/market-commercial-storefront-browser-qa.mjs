// Real MarketPage/Products/ProductView/Basket/history integration with fully intercepted HTTP.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const base=process.env.USD_COMMERCIAL_STOREFRONT_FIXTURE_URL??'http://127.0.0.1:5188';assert.equal(new URL(base).hostname,'127.0.0.1');
const engine=process.env.USD_QA_BROWSER??'chromium',browser=await createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright')[engine].launch(getBrowserLaunchOptions());
const out=resolve(process.env.USD_COMMERCIAL_STOREFRONT_SCREENSHOTS??'candidate-commercial-storefront');await mkdir(out,{recursive:true});
const prefix='/market/commercial',oid='72d44ebc-52e6-41ac-835d-82e74eb535af',wh='wh1',sku='sku1',pid='product1',buyer='fixture-buyer';
const cover='fixture-product-cover',coverSvg='<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#d5d4ce"/><rect x="160" y="200" width="480" height="600" fill="#252528"/></svg>';
const product={id:pid,title:'Футболка USD — коллекция чемпионата России',category:'CLOTHING',description:'Чёрная футболка USD',coverAssetId:cover,variants:[{id:sku,code:'USD-001',variant:'Чёрный · M',color:'Чёрный',size:'M',priceMinor:180000,points:[{id:wh,available:4}]}],colorMedia:[]};
const second={id:'product2',title:'Кепка USD',category:'CLOTHING',description:'Учебный товар',variants:[{id:'sku2',code:'USD-002',variant:'Один размер',priceMinor:90000,points:[{id:wh,available:2}]}]};
const items=[{skuId:sku,quantity:1,expectedPriceMinor:180000,expectedColor:'Чёрный',expectedSize:'M'}],legacyCartKey='usd:market:pilot-cart-v1',commercialKey='usd:market:commercial-cart-v1:buyer:'+buyer,latch='usd:market:commercial-mode-v1';
const oldCart={point:null,requestKey:null,lines:[{skuId:'old1',title:'Старый тестовый товар',variant:'L',priceMinor:120000,quantity:1,available:2}]};
const order=()=>({id:oid,state:'HELD',receivingMethod:'PICKUP',locationLabel:'Тюмень, склад USD',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+240000).toISOString(),goodsMinor:180000,feeMinor:0,totalMinor:180000,currency:'RUB',paymentStatus:'NOT_STARTED',canStartPayment:true,canCancel:true,fulfillmentStatus:'NOT_READY',refundStatus:'NONE',refundedMinor:0,lines:[{id:'line1',title:product.title,variant:product.variants[0].variant,skuCode:'USD-001',priceMinor:180000,quantity:1,subtotalMinor:180000}]});
function fixture(mode){const calls=[];let reserve=null,down=false,salesPaused=false,recoveryFound=false;
 const legacy=mode==='legacy',maintenance=mode==='maintenance',stockOff=mode==='stock-off',oldDisabled=mode==='old-disabled';
 const handle=async route=>{const req=route.request(),u=new URL(req.url()),p=u.pathname,m=req.method();if(u.origin===base)return route.continue();if(u.origin!=='https://api.usd-russia.ru')return route.abort();
  const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'};const answer=(json,status=200)=>route.fulfill({status,headers,json});if(m==='OPTIONS')return route.fulfill({status:204,headers});
  const body=m==='POST'?req.postDataJSON():null;calls.push({p,m,body});
  if(p==='/site-settings/public')return answer({settings:{branding:{siteName:'USD'},features:{marketPilot:!maintenance&&!oldDisabled,marketSandbox:legacy},market:{storefrontPaused:!legacy,commercialStorefrontOpen:false,catalogTitle:'Мерч USD'}}});
  if(p==='/market/status')return answer(legacy||down||oldDisabled?{enabled:true,storefrontOpen:true,sandbox:true}:{enabled:!maintenance,storefrontOpen:false,...(stockOff?{commercial:true}:{stockOperations:true}),sandbox:false});
  if(p===prefix+'/status'){if(legacy)throw Error('Legacy must never probe commercial');return down||oldDisabled?answer({},404):answer({enabled:!maintenance&&!stockOff&&!salesPaused,storefrontOpen:!maintenance&&!stockOff&&!salesPaused,commercial:true,sandbox:false});}
  if(p===prefix+'/catalog'||p==='/market/catalog'){assert.equal(p,legacy?'/market/catalog':prefix+'/catalog');return answer({enabled:true,items:[product,second],hasMore:false});}
  if(p==='/media/public-file/SITE_ASSET/'+cover)return route.fulfill({status:200,headers,contentType:'image/svg+xml',body:coverSvg});
  if(p===prefix+'/catalog/'+pid||p==='/market/catalog/'+pid){assert.equal(p,legacy?'/market/catalog/'+pid:prefix+'/catalog/'+pid);return answer(product);}
  if(p===prefix+'/points'||p==='/market/points'){assert.equal(p,legacy?'/market/points':prefix+'/points');return answer([{id:wh,name:'Тюмень',pickupNote:'Склад USD'}]);}
  if(p===prefix+'/receiving-options'){assert.deepEqual(body,{items,quotedGoodsMinor:180000});return answer({localOptions:[{method:'PICKUP',warehouseId:wh,label:'Тюмень, склад USD'}],deliveryWarehouses:[{warehouseId:wh,label:'Тюмень'}]});}
  if(p===prefix+'/orders'&&m==='POST'){assert.deepEqual(body,{requestKey:body.requestKey,warehouseId:wh,receivingMethod:'PICKUP',items,quotedTotalMinor:180000});if(!reserve){reserve=body;return route.abort('failed');}assert.deepEqual(body,reserve);return answer(order());}
  if(p.startsWith(prefix+'/orders/recovery/')){assert.equal(m,'GET');assert.ok(reserve);assert.equal(p,prefix+'/orders/recovery/'+reserve.requestKey);return recoveryFound?answer(order()):answer({},404);}
  if(p===prefix+'/orders/me')return answer({items:[order()],hasMore:false});
  if(p===prefix+'/orders/me/'+oid)return answer(order());
  if(p.startsWith('/market/sandbox/')&&legacy)return answer({enabled:false});
  if(p.startsWith('/market/')&&p!==prefix+'/status')throw Error('Unexpected market request: '+m+' '+p);
  return answer({},404);
 };
 return {calls,handle,closeCommercial:()=>{down=true;},pauseSales:()=>{down=false;salesPaused=true;},markRecoveryFound:()=>{recoveryFound=true;},openCommercial:()=>{down=false;salesPaused=false;}};
}
async function overflow(page){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow');}
async function viewPriceAlignment(page){
 const prices=page.locator('.usd-market-card > strong');await prices.last().waitFor();await page.evaluate(()=>document.fonts.ready);
 const positions=await prices.evaluateAll(nodes=>nodes.map(node=>({price:node.getBoundingClientRect().top,card:node.parentElement.getBoundingClientRect().top,title:node.parentElement.querySelector('h3 a').getBoundingClientRect().height})));
 assert.equal(positions.length,2);
 if(page.viewportSize().width===390)assert.ok(positions[0].title>positions[1].title,'fixture must exercise unequal title heights on the CI mobile viewport');
 if(Math.abs(positions[0].card-positions[1].card)<=1)assert.ok(Math.abs(positions[0].price-positions[1].price)<=1,'catalogue prices with unequal title lengths share a baseline');
 assert.equal(await page.getByRole('button',{name:'Найти',exact:true}).evaluate(node=>getComputedStyle(node).backgroundImage),'none','catalogue search uses the solid USD action color');
}
async function mobileBuyAction(page){
 await page.evaluate(()=>{window.scrollTo(0,0);return document.fonts.ready;});
 const cta=page.getByRole('button',{name:'В корзину',exact:true});assert.ok(await cta.isEnabled());
 assert.ok(await cta.evaluate(node=>{const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return window.scrollY===0&&r.top>=0&&r.bottom<=innerHeight&&r.height>=44&&Boolean(hit&&node.contains(hit));}),'long-title photo product has a reachable purchase action without scrolling');
}
async function tabletBasket(page){
 const previous=page.viewportSize();await page.setViewportSize({width:768,height:844});
 try{await overflow(page);const item=await page.locator('.usd-retail-line-item').boundingBox(),quantity=await page.locator('.usd-retail-line-quantity').boundingBox();
  assert.ok(item&&quantity&&quantity.y>=item.y+item.height-1,'tablet basket quantity controls are beneath the product, not squeezing its title');
 }finally{await page.setViewportSize(previous);}
}
try{for(const width of (process.env.USD_QA_WIDTHS??'390,1440').split(',').map(Number)){
 const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 try{const f=fixture('commercial');await ctx.route('**/*',f.handle);await ctx.addInitScript(({key,cart})=>{if(!sessionStorage.getItem(key))sessionStorage.setItem(key,JSON.stringify(cart));},{key:legacyCartKey,cart:oldCart});const page=await ctx.newPage();page.setDefaultTimeout(15000);const errs=[];page.on('pageerror',e=>errs.push(e.message));
 await page.goto(base+'/market');await page.getByRole('link',{name:product.title,exact:true}).waitFor();await viewPriceAlignment(page);await page.getByRole('link',{name:product.title,exact:true}).click();
 await page.waitForFunction(()=>{const photo=document.querySelector('.usd-retail-cover');return photo instanceof HTMLImageElement&&photo.complete&&photo.naturalWidth>0;});
 await page.locator('label.usd-retail-choice').filter({has:page.getByRole('radio',{name:'Чёрный',exact:true})}).click();await page.locator('label.usd-retail-choice').filter({has:page.getByRole('radio',{name:'M',exact:true})}).click();
 if(width>=375&&width<=430)await mobileBuyAction(page);
 await page.getByRole('button',{name:'В корзину',exact:true}).click();await page.getByRole('link',{name:'Открыть корзину',exact:true}).click();
 await page.getByRole('radio',{name:/Самовывоз/}).check();if(width===390||width===768)await tabletBasket(page);assert.ok(await page.getByRole('button',{name:'Оформить заказ',exact:true}).isEnabled());assert.equal(await page.getByText('Старый тестовый товар').count(),0);assert.equal(await page.getByText('Тестовый магазин',{exact:false}).count(),0);
 const storage=await page.evaluate(({legacy,commercial,latch})=>({legacy:JSON.parse(sessionStorage.getItem(legacy)),commercial:JSON.parse(sessionStorage.getItem(commercial)),latch:sessionStorage.getItem(latch)}),{legacy:legacyCartKey,commercial:commercialKey,latch});assert.deepEqual(storage.legacy,oldCart);assert.equal(storage.commercial.lines[0].skuId,sku);assert.equal(storage.latch,'1');await overflow(page);await page.screenshot({path:join(out,`${engine}-${width}-commercial-basket.png`)});
 await page.getByRole('button',{name:'Оформить заказ'}).click();await page.getByRole('button',{name:'Проверить заказ'}).waitFor();assert.ok(await page.getByRole('button',{name:/Увеличить количество/}).isDisabled());assert.equal(f.calls.filter(c=>c.p===prefix+'/orders').length,1);
 await page.evaluate(k=>sessionStorage.removeItem(k),latch);f.closeCommercial();await page.reload();await page.getByRole('button',{name:'Проверить заказ'}).click();
 await page.getByText('Заказ пока не найден. Магазин закрыт: новый запрос не отправлен.',{exact:true}).waitFor();
 assert.equal(f.calls.filter(c=>c.p===prefix+'/orders').length,1,'404 while closed must not replay POST');
 assert.equal(f.calls.filter(c=>c.p.startsWith(prefix+'/orders/recovery/')).length,1);
 if(width===390){
  // The committed order becomes readable while genuine commercial sales are still paused.
  f.markRecoveryFound();f.pauseSales();await page.reload();await page.getByRole('button',{name:'Проверить заказ'}).click();
  await page.getByText('Ожидает оплаты',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:/Оплатить/}).count(),0);
  assert.equal(f.calls.filter(c=>c.p===prefix+'/orders').length,1,'successful readback must never issue a second POST');
  f.openCommercial();await page.reload();
 }else{
  // With sales open and no committed order found, replay exactly the saved request.
  f.openCommercial();await page.reload();await page.getByRole('button',{name:'Проверить заказ'}).click();
 }
 await page.getByRole('button',{name:/Оплатить/}).waitFor();assert.ok(page.url().includes('/market/orders/'+oid));
 assert.equal(f.calls.filter(c=>c.p===prefix+'/orders').length,width===390?1:2);assert.equal(f.calls.filter(c=>c.p.startsWith(prefix+'/orders/recovery/')).length,2);
 await overflow(page);await page.screenshot({path:join(out,`${engine}-${width}-commercial-order.png`)});
 f.closeCommercial();await page.locator('main').getByRole('link',{name:'Мои заказы',exact:true}).click();await page.getByText('Заказ №'+oid.slice(0,8),{exact:true}).waitFor();await page.getByRole('link',{name:new RegExp('Заказ №'+oid.slice(0,8))}).click();await page.getByText('Ожидает оплаты',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:/Оплатить/}).count(),0);await page.reload();await page.getByText('Ожидает оплаты',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:/Оплатить/}).count(),0);
 assert.equal(f.calls.filter(c=>c.p.startsWith('/market/')&&!c.p.startsWith(prefix)&&c.p!=='/market/status').length,0,'commercial tab must never read old market');assert.deepEqual(errs,[]);console.log(`${engine} ${width}: forced legacy pause does not block admitted commercial, real catalog/cart/receiving/order, separate storage, lost reserve recovery, no fallback after withdrawal or reload`);
 }finally{await ctx.close()}}
 // New device/tab: CMS marketPilot is OFF after paid orders have accrued. Sale
 // admission must remain closed, but real private orders cannot disappear or be
 // silently redirected into the legacy sandbox. No carried session marker.
 for(const mode of ['maintenance','stock-off']){
 const maintenanceContext=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 try{
  const f=fixture(mode);await maintenanceContext.route('**/*',f.handle);
  const page=await maintenanceContext.newPage();await page.goto(base+'/market/orders');
  await page.getByText('Заказ №'+oid.slice(0,8),{exact:true}).waitFor();
  await page.getByRole('link',{name:new RegExp('Заказ №'+oid.slice(0,8))}).click();
  await page.getByText('Ожидает оплаты',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:/Оплатить/}).count(),0);
  assert.ok(f.calls.some(c=>c.p===prefix+'/status'&&c.m==='GET'));
  assert.ok(f.calls.some(c=>c.p===prefix+'/orders/me'&&c.m==='GET'));
  assert.ok(f.calls.some(c=>c.p===prefix+'/orders/me/'+oid&&c.m==='GET'));
  assert.equal(f.calls.filter(c=>c.p.startsWith('/market/')&&c.p!==prefix+'/status'&&!c.p.startsWith(prefix+'/orders/me')&&c.p!=='/market/status').length,0,'closed commercial history allows only private order and status reads');
  console.log(`${engine} 390: fresh session retains commercial order access in ${mode}, never opens payment or legacy orders`);
 }finally{await maintenanceContext.close()}}
 // Older server with no commercial controller: explicit CMS off must keep the
 // shop closed even if an old cached status claims the sandbox is open.
 const closedContext=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 try{
  const f=fixture('old-disabled');await closedContext.route('**/*',f.handle);
  const page=await closedContext.newPage();await page.goto(base+'/market/orders');
  await page.getByRole('heading',{name:/USD Market пока недоступен|Не удалось проверить|Витрина USD Market временно закрыта/}).waitFor();
  assert.equal(await page.getByText('Тестовый магазин.',{exact:false}).count(),0);
  assert.equal(await page.getByRole('button',{name:/Оплатить/}).count(),0);
  assert.ok(f.calls.some(c=>c.p===prefix+'/status'&&c.m==='GET'),'fresh order route must resolve commercial controller presence before any legacy fallback');
  assert.equal(f.calls.filter(c=>c.p.startsWith('/market/')&&c.p!==prefix+'/status'&&c.p!=='/market/status').length,0);
  console.log(`${engine} 390: absent commercial controller and stale open legacy status respect explicit CMS closure`);
 }finally{await closedContext.close()}
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});try{const f=fixture('legacy');await ctx.route('**/*',f.handle);const page=await ctx.newPage();await page.goto(base+'/market');await page.getByRole('link',{name:product.title,exact:true}).waitFor();assert.ok(await page.getByText('Тестовый магазин.',{exact:false}).count());assert.equal(f.calls.filter(c=>c.p.startsWith(prefix)).length,0);assert.equal(await page.evaluate(k=>sessionStorage.getItem(k),latch),null);console.log(`${engine} 390: explicit legacy sandbox still uses only legacy reads`);}finally{await ctx.close()}
}finally{await browser.close()}
