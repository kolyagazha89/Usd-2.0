// Built visual/interaction QA on loopback. Nothing is sent outside fixtures.
// Optional USD_MARKET_DEMO_IMAGE is an existing local demo render, never a production asset.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const {chromium}=load('playwright'),{AxeBuilder}=load('@axe-core/playwright');
const shortMode=process.env.USD_MARKET_SHORT_MODE;
const root=resolve(process.env.USD_MARKET_QA_DIST??'frontend/dist'),out=resolve('candidate-market-retail');
const image=process.env.USD_MARKET_DEMO_IMAGE?await readFile(process.env.USD_MARKET_DEMO_IMAGE):null;
const imageType=process.env.USD_MARKET_DEMO_IMAGE?.endsWith('.webp')?'image/webp':'image/png';
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{
  let body,type;
  try{body=await readFile(file);type=mime[extname(file)]}
  catch{body=await readFile(join(root,'index.html'));type=mime['.html']}
  res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end()}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch(getBrowserLaunchOptions());
const point={id:'fixture-point',name:'Учебный склад'};
const stage={id:'fixture-stage',name:'Учебный этап'};
const receiving=[
 {method:'PICKUP',warehouseId:point.id,label:point.name},
 {method:'COURIER',warehouseId:point.id,label:point.name},
 {method:'EVENT',warehouseId:point.id,stageId:stage.id,label:stage.name},
];
const demo={
 id:'visual-tee',title:'Тестовая футболка',category:'CLOTHING',description:'Иллюстрация для проверки интерфейса. Не товар в продаже.',
 coverAssetId:image?'visual-demo':null,variants:[
  {id:'tee-m',code:'TEE-M',variant:'Чёрный · M',priceMinor:150000,points:[{id:point.id,available:4}]},
  {id:'tee-l',code:'TEE-L',variant:'Чёрный · L',priceMinor:170000,points:[{id:point.id,available:3}]},
 ]};
const noPhoto={
 id:'no-photo',title:'Тестовая футболка',category:'CLOTHING',description:'Учебная карточка без фотографии.',
 variants:[{id:'one-sku',code:'ONE',variant:'Чёрный · M',priceMinor:150000,points:[{id:point.id,available:4}]}]};
const soldOut={...noPhoto,id:'sold-out',variants:noPhoto.variants.map(row=>({...row,points:[{id:point.id,available:0}]}))};
const user={id:'visual-buyer',email:'buyer@example.invalid',role:'PARTICIPANT'};
const screenshot=(page,name,width)=>page.screenshot({path:join(out,(shortMode?shortMode+'-':'')+name+'-'+width+'.png')});
function hitTarget(node){
 const r=node.getBoundingClientRect();
 const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
 return {top:Math.round(r.top),bottom:Math.round(r.bottom),height:Math.round(r.height),
  visible:r.top>=0&&r.left>=0&&r.bottom<=innerHeight&&r.right<=innerWidth&&Boolean(hit&&node.contains(hit))};
}
try{
 for(const width of [320,390,1440]){
  const height=shortMode?(width===320?568:width===390?667:900):900;
  let auth=false;
  const context=await browser.newContext({viewport:{width,height},hasTouch:width<600,reducedMotion:'reduce',serviceWorkers:'block'});
  await context.route('**/*',async route=>{
   const request=route.request(),u=new URL(request.url()),path=u.pathname;
   if(u.origin===base)return route.continue();
   if(!isCandidateApiRequest(u))return route.abort();
   if(path==='/auth/login'){auth=true;return route.fulfill({status:201,json:{user,accessToken:'visual-fixture'}})}
   if(path==='/auth/refresh')return route.fulfill(auth?{json:{user,accessToken:'visual-fixture'}}:{status:401,json:{}});
   if(path==='/auth/me')return route.fulfill({json:user});
   if(path==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
   if(path==='/market/status')return route.fulfill({json:{enabled:true,storefrontOpen:true,sandbox:true}});
   if(path==='/market/receiving-options')return route.fulfill({json:{options:receiving}});
   if(path==='/market/orders'&&request.method()!=='GET')throw Error('Visual QA does not create an order.');
   if(path==='/media/public-file/SITE_ASSET/visual-demo'&&image)return route.fulfill({body:image,contentType:imageType});
   for(const product of [demo,noPhoto,soldOut])if(path==='/market/catalog/'+product.id)return route.fulfill({json:product});
   return route.fulfill({json:[]});
  });
  const a=await context.newPage();a.setDefaultTimeout(7500);
  const pdp=a.getByRole('region',{name:'Карточка товара'}), basket=a.getByRole('region',{name:'Корзина'});
  const press=locator=>width<600?locator.tap():locator.click();
  const check=async selector=>{
   assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
   const errors=(await new AxeBuilder({page:a}).include(selector).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations;
   assert.deepEqual(errors.map(row=>row.id),[]);
  };
  await a.goto(base+'/market/cart');
  await press(a.getByRole('button',{name:'Только необходимые',exact:true}));
  await basket.getByRole('heading',{name:'Корзина пуста'}).waitFor();
  await check('.usd-retail-basket');await screenshot(a,'cart-empty',width);
  await a.goto(base+'/market/product/'+noPhoto.id);
  await pdp.getByText('Фото товара пока нет',{exact:true}).waitFor();
  assert.equal(await pdp.getByRole('combobox',{name:'Вариант'}).count(),0);
  assert.ok(await pdp.getByText('Чёрный · M',{exact:true}).isVisible());
  await check('.usd-retail-product');
  if(shortMode==='after'&&width<600)assert.ok((await pdp.getByRole('button',{name:'В корзину',exact:true}).evaluate(hitTarget)).visible,'photo-less primary action is reachable');
  await screenshot(a,'product-no-photo',width);
  await a.goto(base+'/market/product/'+soldOut.id);
  await pdp.getByText('Этого варианта сейчас нет в наличии.',{exact:true}).waitFor();
  assert.ok(await pdp.getByRole('button',{name:'В корзину',exact:true}).isDisabled());
  await a.goto(base+'/market/product/'+demo.id);
  await pdp.getByRole('heading',{name:demo.title,exact:true}).waitFor();
  if(image){
   const photo=pdp.getByRole('img',{name:demo.title});
   await a.waitForFunction(()=>Array.from(document.querySelectorAll('img')).some(img=>img.classList.contains('usd-retail-cover')&&img.complete&&img.naturalWidth>0));
   assert.ok(await photo.isVisible());
   if(shortMode){
    const geometry=await photo.evaluate(node=>{
     const r=node.getBoundingClientRect(),style=getComputedStyle(node);
     return {width:Math.round(r.width),height:Math.round(r.height),fit:style.objectFit,naturalWidth:node.naturalWidth,naturalHeight:node.naturalHeight};
    });
    assert.equal(geometry.fit,'contain');
    assert.ok(geometry.width>0&&geometry.height>0&&geometry.naturalWidth>0&&geometry.naturalHeight>0);
    console.log(JSON.stringify({shortMode,width,height,photo:geometry}));
   }
  }
  await press(pdp.locator('label.usd-retail-choice').filter({hasText:'Чёрный · L'}));
  assert.equal(await pdp.getByRole('spinbutton').count(),0);
  assert.equal(await pdp.getByRole('combobox',{name:'Способ получения'}).count(),0);
  assert.equal(await pdp.getByRole('group',{name:'Способ получения'}).count(),0);
  await check('.usd-retail-product');
  const cta=pdp.getByRole('button',{name:'В корзину',exact:true});
  assert.equal(await cta.evaluate(node=>getComputedStyle(node).backgroundImage),'none');
  await a.evaluate(()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();window.scrollTo(0,0)});
  if(shortMode){
   assert.equal(await cta.count(),1);
   const measure=await cta.evaluate(hitTarget);
   console.log(JSON.stringify({shortMode,width,height,cta:measure}));
   assert.ok(measure.height>=44);
   if(width<600)assert.equal(measure.visible,shortMode!=='before');
   if(shortMode!=='before'){
    await pdp.getByRole('radio',{name:'Чёрный · L'}).focus();
    await a.keyboard.press('Tab');
    assert.ok(await cta.evaluate(node=>document.activeElement===node),'native keyboard focus reaches the CTA');
    await a.evaluate(()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();window.scrollTo(0,0)});
   }
  }else if(width===390)assert.ok(await cta.evaluate(node=>node.getBoundingClientRect().bottom<=innerHeight),'primary purchase action fits first 390×900 viewport');
  await screenshot(a,image?'product-demo-render':'product-multi-variant',width);
  await press(pdp.getByRole('button',{name:'В корзину',exact:true}));
  const state=await a.evaluate(()=>JSON.parse(sessionStorage.getItem('usd:market:pilot-cart-v1')));
  assert.equal(state.point,null);assert.equal(state.receiving,undefined);assert.equal(state.lines[0].quantity,1);
  assert.equal(state.lines[0].skuId,'tee-l');
  if(image)assert.equal(state.lines[0].coverAssetId,'visual-demo');
  await press(pdp.getByRole('link',{name:'Открыть корзину'}));
  await press(basket.getByRole('button',{name:/Увеличить количество/}));
  const selected=basket.getByRole('radio',{name:'Получение на этапе · '+stage.name,exact:true});
  await selected.waitFor();
  assert.equal(await basket.getByRole('radio',{checked:true}).count(),0);
  if(width<600)await press(basket.locator('label.usd-retail-method').filter({hasText:stage.name}));
  else await selected.check();
  assert.ok(await selected.isChecked());
  await check('.usd-retail-basket');
  await a.evaluate(()=>window.scrollTo(0,0));await screenshot(a,'cart-receiving',width);
  await press(basket.getByRole('link',{name:'Войти для оформления'}));
  await a.waitForURL(base+'/login?next=%2Fmarket%2Fcart');
  await a.getByLabel('Email',{exact:true}).fill(user.email);
  await a.getByLabel('Пароль',{exact:true}).fill('not-a-real-password');
  await press(a.locator('form').getByRole('button',{name:'Войти',exact:true}));
  await a.waitForURL(base+'/market/cart');
  assert.ok(await selected.isChecked());
  assert.equal(await basket.locator('output[aria-label="Количество"]').textContent(),'2');
  if(shortMode){
   const footer=a.getByRole('link',{name:'К сайту чемпионата'});
   await footer.scrollIntoViewIfNeeded();
   assert.ok((await footer.evaluate(hitTarget)).visible,'footer remains reachable without a fixed purchase control');
  }
  await context.close();
  console.log(width+': photo/photo-less/empty/sold-out, checkout hierarchy and contrast; product add without receiving, explicit selection in basket survives login.');
 }
}finally{await browser.close();await new Promise(done=>server.close(done))}
