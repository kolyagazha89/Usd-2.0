// Built visual/interaction QA on loopback. Nothing is sent outside fixtures.
// Optional USD_MARKET_DEMO_IMAGE is an existing local demo render, never a production asset.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {testSoldOutPreorders} from './qa-fixtures/market-sold-out-preorder.mjs';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const engine=process.env.USD_MARKET_QA_ENGINE==='webkit'?'webkit':'chromium';
const {AxeBuilder}=load('@axe-core/playwright');
const shortMode=process.env.USD_MARKET_SHORT_MODE;
const root=resolve(process.env.USD_MARKET_QA_DIST??'frontend/dist'),out=resolve('candidate-market-structured-'+engine);
const image=process.env.USD_MARKET_DEMO_IMAGE?await readFile(process.env.USD_MARKET_DEMO_IMAGE):null;
const imageType=process.env.USD_MARKET_DEMO_IMAGE?.endsWith('.webp')?'image/webp':'image/png';
const exerciseColorMedia=process.env.USD_MARKET_QA_COLOR_MEDIA==='1';
const blackAsset='fixture-black-photo',redAsset='fixture-red-photo';
const colorArt={
 [blackAsset]:'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500" viewBox="0 0 400 500"><rect width="400" height="500" fill="#303744"/><path d="M92 159l66-42q42 43 84 0l66 42 39 64-69 41-21-26v154H143V238l-21 26-69-41Z" fill="#111622" stroke="#66788e" stroke-width="4"/><text x="200" y="457" text-anchor="middle" fill="#d0dfed" font-family="sans-serif" font-size="16">ДЕМО · ЧЁРНЫЙ</text></svg>',
 [redAsset]:'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500" viewBox="0 0 400 500"><rect width="400" height="500" fill="#422c37"/><path d="M84 160l74-43q42 43 84 0l74 43 33 60-73 44-18-26v153H142V238l-18 26-73-44Z" fill="#a02a3b" stroke="#e28c98" stroke-width="4"/><path d="M148 354h104" stroke="#cf5c71" stroke-width="4"/><text x="200" y="457" text-anchor="middle" fill="#ffd7dd" font-family="sans-serif" font-size="16">ДЕМО · КРАСНЫЙ</text></svg>',
};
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
const browser=await load('playwright')[engine].launch(getBrowserLaunchOptions());
const point={id:'fixture-point',name:'Учебный склад'};
const stage={id:'fixture-stage',name:'Учебный этап'};
const receiving=[
 {method:'PICKUP',warehouseId:point.id,label:point.name},
 {method:'COURIER',warehouseId:point.id,label:point.name},
 {method:'EVENT',warehouseId:point.id,stageId:stage.id,label:stage.name},
];
const demo={
 id:'fixture-shirt',title:'Тестовая футболка',category:'CLOTHING',description:'Учебные остатки и фото. Этот товар не продаётся.',
 coverAssetId:image?'visual-demo':null,
 ...(exerciseColorMedia?{colorMedia:[{color:'Чёрный',swatchHex:'#111622',photoAssetId:blackAsset},{color:'Красный',swatchHex:'#A02A3B',photoAssetId:redAsset},{color:'Серый',swatchHex:'#667085',photoAssetId:null}]}:{}),
 variants:[
  ['black-m','Чёрный','M',120000,2,4],['black-l','Чёрный','L',150000,0,0],
  ['red-l','Красный','L',220000,5,0],['red-xl','Красный','XL',240000,0,0],
  ['gray-m','Серый','M',190000,0,0],
 ].map(([id,color,size,priceMinor,q1,q2])=>({id,code:id,variant:'Устаревшее название',color,size,priceMinor,
  points:[{id:point.id,available:q1},{id:'different-warehouse',available:q2}]})),
};
const user={id:'fixture-buyer',email:'buyer@example.invalid',role:'PARTICIPANT'};
function hitTarget(node){
 const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
 return {bottom:Math.round(r.bottom),height:Math.round(r.height),visible:r.top>=0&&r.bottom<=innerHeight&&!!hit&&node.contains(hit)};
}
try{
 await testSoldOutPreorders({browser,base,out,demo,user});
 if(process.env.USD_MARKET_QA_SCENARIO!=='preorders')for(const [width,height] of [[320,568],[375,812],[390,667],[390,844],[1440,900]]){
  let auth=false,posted,failRed=false;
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
   if(path==='/market/points')return route.fulfill({json:[point,{id:'different-warehouse',name:'Другой склад'}]});
   if(path==='/market/orders'&&request.method()==='POST'){
    posted=request.postDataJSON();
    return route.fulfill({status:201,json:{id:'fixture-order',state:'HELD',payment:'TEST_DISABLED',totalMinor:440000,currency:'RUB',warehouse:point,createdAt:new Date().toISOString(),expiresAt:new Date().toISOString(),lines:[]}});
   }
   const assetId=path.split('/').pop();
   if(path.startsWith('/media/public-file/SITE_ASSET/')&&Object.hasOwn(colorArt,assetId)){
    await new Promise(resolve=>setTimeout(resolve,assetId===redAsset?190:95));
    if(assetId===redAsset&&failRed)return route.fulfill({status:404,json:{}});
    return route.fulfill({body:colorArt[assetId],contentType:'image/svg+xml',headers:{'Cache-Control':'no-store'}}).catch(()=>{});
   }
   if(path==='/media/public-file/SITE_ASSET/visual-demo'&&image)return route.fulfill({body:image,contentType:imageType});
   if(path==='/market/catalog/'+demo.id)return route.fulfill({json:demo});
   return route.fulfill({json:[]});
  });
  const a=await context.newPage();a.setDefaultTimeout(7500);
  await a.goto(base+'/market/product/'+demo.id);
  const press=locator=>width<600?locator.tap():locator.click();
  await press(a.getByRole('button',{name:'Только необходимые',exact:true}));
  const pdp=a.getByRole('region',{name:'Карточка товара'}),color=pdp.getByRole('group',{name:'Цвет'}),size=pdp.getByRole('group',{name:'Размер'}),buy=pdp.getByRole('button',{name:'В корзину',exact:true});
  const chip=(group,label)=>group.locator('label').filter({has:a.getByRole('radio',{name:label,exact:true})});
  await buy.waitFor();
  if(image)await a.waitForFunction(()=>[...document.images].some(img=>img.classList.contains('usd-retail-cover')&&img.complete&&img.naturalWidth>0));
  assert(await buy.isDisabled());
  assert.equal(await pdp.getByText('Способ получения').count(),0);
  assert.equal(await pdp.getByRole('combobox').count(),0);
  assert.equal(await pdp.getByRole('spinbutton').count(),0);
  assert(await color.getByRole('radio',{name:'Серый'}).isDisabled());
  assert(await size.getByRole('radio',{name:'L',exact:true}).isDisabled());
  await press(chip(color,'Чёрный'));
  const readyPhoto=async asset=>a.waitForFunction(key=>[...document.images].some(img=>img.classList.contains('usd-retail-cover')&&img.src.endsWith('/'+key)&&img.complete&&img.naturalWidth>0),asset);
  if(exerciseColorMedia){
   assert.equal(await chip(color,'Чёрный').innerText(),'');
   assert.equal(await chip(color,'Красный').innerText(),'');
   assert.equal(await chip(color,'Серый').innerText(),'');
   assert.equal(await chip(color,'Серый').locator('i').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(102, 112, 133)');
   assert.equal(await chip(color,'Чёрный').locator('i').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(17, 22, 34)');
   const redRequest=a.waitForRequest(req=>req.url().endsWith('/'+redAsset));
   await press(chip(color,'Красный'));
   await redRequest;
   await press(chip(color,'Чёрный'));
   await readyPhoto(blackAsset);
   await a.waitForTimeout(225); // Previous red response is deliberately slower.
   assert((await pdp.getByRole('img',{name:/Чёрный/}).getAttribute('src')).endsWith('/'+blackAsset));
   assert.equal(await size.getByRole('radio',{checked:true}).count(),0);
  }
  const soldOut=size.getByRole('radio',{name:'L',exact:true}),missing=size.getByRole('radio',{name:'XL',exact:true});
  assert(await soldOut.isDisabled());assert(await missing.isDisabled());
  assert.equal(await chip(size,'L').innerText(),'L');
  assert.equal(await chip(size,'XL').innerText(),'XL');
  assert.equal(await chip(size,'M').innerText(),'M');
  assert.equal(await soldOut.evaluate(node=>document.getElementById(node.getAttribute('aria-describedby'))?.textContent),'Распродан');
  assert.equal(await missing.evaluate(node=>document.getElementById(node.getAttribute('aria-describedby'))?.textContent),'Нет в этом цвете');
  assert.equal(await chip(size,'L').locator('strong').evaluate(node=>getComputedStyle(node).textDecorationLine),'line-through');
  assert.equal(await pdp.getByText('шт. в наличии').count(),0);
  assert.equal(await size.locator('.usd-retail-choice').evaluateAll(nodes=>new Set(nodes.map(node=>Math.round(node.getBoundingClientRect().width))).size),1);
  assert.match(await pdp.locator('.usd-retail-product-price').innerText(),/от\s*1\s*200/);
  const hits=await pdp.locator('label.usd-retail-choice').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().height));
  assert(hits.every(height=>height>=44),JSON.stringify(hits));
  assert(await a.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
  if(width===390)await a.screenshot({path:join(out,'black-l-sold-out-390.png')});
  await press(chip(size,'M'));
  await color.getByRole('radio',{name:'Чёрный'}).focus();
  await a.keyboard.press('ArrowRight');
  assert(await color.getByRole('radio',{name:'Красный'}).isChecked());
  assert.equal(await size.getByRole('radio',{checked:true}).count(),0);
  assert(await buy.isDisabled());
  assert.equal(await pdp.getByText('Этот размер недоступен для выбранного цвета. Выберите размер.').count(),1);
  await press(chip(size,'L'));
  if(exerciseColorMedia){await readyPhoto(redAsset);assert((await pdp.getByRole('img',{name:/Красный/}).getAttribute('src')).endsWith('/'+redAsset));}
  await size.getByRole('radio',{name:'L',exact:true}).focus();
  await a.keyboard.press('Tab');
  assert(await buy.evaluate(node=>document.activeElement===node));
  assert.match(await pdp.locator('.usd-retail-product-price').innerText(),/2\s*200/);
  assert.equal(await pdp.getByText('5 шт. в наличии',{exact:true}).count(),1);
  await a.evaluate(()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();window.scrollTo(0,0)});
  const geometry=await buy.evaluate(hitTarget);
  assert(geometry.height>=44,JSON.stringify({width,height,geometry}));
  if(exerciseColorMedia&&width<600){
   assert(geometry.visible,'short color and size rows should leave the mobile buy action visible');
   assert.equal(await size.locator('.usd-retail-choice').evaluateAll(nodes=>new Set(nodes.map(n=>n.getBoundingClientRect().top)).size),1);
  }
  if(!geometry.visible){await buy.scrollIntoViewIfNeeded();assert((await buy.evaluate(hitTarget)).visible);}
  if(width!==320)await a.evaluate(()=>window.scrollTo(0,0));
  await a.screenshot({path:join(out,`red-l-available-${width}.png`)});
  const accessibility=await new AxeBuilder({page:a}).include('.usd-retail-product').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  assert.deepEqual(accessibility.violations.map(({id})=>id),[]);
  await press(buy);
  if(exerciseColorMedia){
   await press(buy);
   await press(chip(color,'Чёрный'));
   await press(chip(size,'M'));
   await readyPhoto(blackAsset);
   await press(buy);
  }
  await a.getByRole('link',{name:'Открыть корзину'}).click();
  await a.getByRole('heading',{name:'Корзина',exact:true}).waitFor();
  // The pending basket skeleton already has the same heading; assert the count only after the actual list mounts.
  const basketLines=a.getByRole('list',{name:'Товары в корзине'});await basketLines.waitFor();
  const rows=basketLines.getByRole('listitem');
  const redLine=rows.filter({hasText:'Красный · L'});
  if(exerciseColorMedia){
   const blackLine=rows.filter({hasText:'Чёрный · M'});
   assert.equal(await rows.count(),2);
   assert((await redLine.locator('img').getAttribute('src')).endsWith('/'+redAsset));
   assert((await blackLine.locator('img').getAttribute('src')).endsWith('/'+blackAsset));
   if(width===390)await a.screenshot({path:join(out,'different-colors-basket-390.png')});
   await press(blackLine.getByRole('button',{name:'Убрать'}));
  }
  const increase=redLine.getByRole('button',{name:/Увеличить количество/}),decrease=redLine.getByRole('button',{name:/Уменьшить количество/});
  const quantity=redLine.locator('output[aria-label="Количество"]');
  const initialQuantity=exerciseColorMedia?2:1;
  assert.equal(await quantity.textContent(),String(initialQuantity));
  assert.equal(await decrease.isDisabled(),initialQuantity===1);
  for(let n=initialQuantity;n<5;n++)await press(increase);
  assert(await increase.isDisabled());
  for(let n=5;n>2;n--)await press(decrease);
  assert.equal(await quantity.textContent(),'2');
  const line=a.getByRole('list',{name:'Товары в корзине'});
  assert.match(await line.innerText(),/Красный · L/);
  assert.doesNotMatch(await line.innerText(),/Устаревшее название/);
  const basket=a.getByRole('region',{name:'Корзина'});
  const selected=basket.getByRole('radio',{name:'Получение на этапе · '+stage.name,exact:true});
  await selected.waitFor();
  assert.equal(await basket.getByRole('radio',{checked:true}).count(),0);
  if(width<600)await press(basket.locator('label.usd-retail-method').filter({hasText:stage.name}));else await selected.check();
  if(width===390){await a.evaluate(()=>window.scrollTo(0,0));await a.screenshot({path:join(out,'basket-quantity-390.png')});}
  await press(basket.getByRole('link',{name:'Войти для оформления'}));
  await a.waitForURL(base+'/login?next=%2Fmarket%2Fcart');
  await a.getByLabel('Email',{exact:true}).fill(user.email);
  await a.getByLabel('Пароль',{exact:true}).fill('not-a-real-password');
  await press(a.locator('form').getByRole('button',{name:'Войти',exact:true}));
  await a.waitForURL(base+'/market/cart');
  assert(await selected.isChecked());
  await press(basket.getByRole('button',{name:"Оформить тестовый резерв",exact:true}));
  await a.waitForURL(base+'/market/orders/fixture-order');
  assert.deepEqual(posted.items,[{skuId:'red-l',quantity:2,expectedColor:'Красный',expectedSize:'L'}]);
  assert.equal(posted.quotedTotalMinor,440000);
  if(exerciseColorMedia&&width===390&&image){
   failRed=true;
   await a.goto(base+'/market/product/'+demo.id);
   await press(chip(color,'Красный'));
   await pdp.getByText('Одежда · Общее фото товара',{exact:true}).waitFor();
   await readyPhoto('visual-demo');
  }
  // A location-filtered deep link must not show or enable inventory from another warehouse.
  await a.goto(base+'/market/product/'+demo.id+'?point='+point.id);
  await pdp.getByText('Наличие: '+point.name,{exact:false}).waitFor();
  await press(chip(color,'Чёрный'));await press(chip(size,'M'));
  assert.equal(await pdp.getByText('2 шт. в наличии',{exact:true}).count(),1);
  if(width===390)await a.screenshot({path:join(out,'point-scoped-stock-390.png')});
  await a.goto(base+'/market/product/'+demo.id+'?point=different-warehouse');
  await pdp.getByText('Наличие: Другой склад',{exact:false}).waitFor();
  assert(await color.getByRole('radio',{name:'Красный'}).isDisabled());
  await press(pdp.getByRole('link',{name:'Все точки'}));
  await a.waitForURL(base+'/market/product/'+demo.id);
  assert(!await color.getByRole('radio',{name:'Красный'}).isDisabled());
  console.log(`${width}×${height}: ${exerciseColorMedia?'merchant swatches, independent red/black photos, stale response ignored, distinct basket pictures, same SKU merge; ':''}exact stock, unavailable/missing distinction, explicit selection and quantity, price, basket label, no receiving in PDP, a11y, CTA=${JSON.stringify(geometry)}`);
  await context.close();
 }
 if(exerciseColorMedia&&image){
  await testAdminColorMedia();
 }
}finally{await browser.close();await new Promise(done=>server.close(done))}

async function testAdminColorMedia(){
 const ctx=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
 const admin={...user,role:'ADMIN'};
 let prepared=null,uploadCount=0,patches=0,cleared=false,coverAssetId=demo.coverAssetId;
 let published=[...demo.colorMedia,{color:'Зелёный',swatchHex:'#147557',photoAssetId:'dormant-photo',dormant:true}];
 const path='/market/admin/products/'+demo.id+'/color-media';
 await ctx.route('**/*',async route=>{
  const request=route.request(),u=new URL(request.url());
  if(u.origin===base)return route.continue();
  if(!isCandidateApiRequest(u))return route.abort();
  if(u.pathname==='/auth/me'||u.pathname==='/auth/refresh')return route.fulfill({json:{user:admin,accessToken:'fixture-admin'}});
  if(u.pathname==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
  if(u.pathname==='/market/status')return route.fulfill({json:{enabled:true,storefrontOpen:true,sandbox:true}});
  if(u.pathname==='/market/admin')return route.fulfill({json:{points:[{...point,isActive:true}],products:[{...demo,coverAssetId,colorMedia:published,isActive:true,
   variants:demo.variants.map(row=>({...row,barcode:null,inventory:[],isActive:true}))}],hasMore:false}});
  if(u.pathname==='/media/prepare'&&request.method()==='POST'){
   prepared=request.postDataJSON();return route.fulfill({json:{uploadToken:'fixture-upload'}});
  }
  if(u.pathname==='/media/upload'&&request.method()==='PUT'){uploadCount++;return route.fulfill({json:{ok:true}});}
  if(u.pathname.startsWith('/media/private-file/SITE_ASSET/'))return route.fulfill({body:image,contentType:imageType});
  if(u.pathname==='/market/admin/products/'+demo.id+'/cover'&&request.method()==='PATCH'){
   assert.deepEqual(request.postDataJSON(),{assetKey:prepared.targetId});
   coverAssetId=prepared.targetId;
   return route.fulfill({json:{id:demo.id,coverAssetId}});
  }
  if(u.pathname===path&&request.method()==='PATCH'){
   const data=request.postDataJSON();
   if(data.color==='Зелёный'){
    assert.deepEqual(data,{color:'Зелёный',swatchHex:null,photoAssetId:null});
    published=published.filter(row=>row.color!=='Зелёный');cleared=true;
    return route.fulfill({json:data});
   }
   patches++;
   assert.equal(prepared.targetType,'SITE_ASSET');
   assert.match(prepared.targetId,/^market-product-fixture-shirt-/);
   assert.equal(data.color,'Красный');
   assert.equal(data.swatchHex,'#B22D3A');
   assert.equal(data.photoAssetId,prepared.targetId);
   if(patches===1)return route.fulfill({status:503,json:{message:'Учебный сбой сохранения'}});
   published=published.map(entry=>entry.color===data.color?data:entry);
   return route.fulfill({json:data});
  }
  return route.fulfill({json:[]});
 });
 try{
  const a=await ctx.newPage();a.setDefaultTimeout(7500);
  await a.goto(base+'/admin/market');
  await a.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:400}).catch(()=>{});
  const panel=a.getByRole('region',{name:'Цвета и фото товара'});
  const redForm=a.getByRole('form',{name:'Цвет · Красный'});
  const open=async()=>{
   await a.getByRole('button',{name:'Открыть товар: '+demo.title,exact:true}).click();
   await a.getByRole('button',{name:'Цвета и фото',exact:true}).click();
   await panel.locator('summary').filter({hasText:'Красный'}).click();
  };
  await open();
  await redForm.getByLabel('Код цвета').fill('#B22D3A');
  await redForm.getByLabel('Фото этого цвета').setInputFiles({name:imageType==='image/webp'?'fixture.webp':'fixture.png',mimeType:imageType,buffer:image});
  await redForm.getByRole('button',{name:'Сохранить цвет'}).click();
  await redForm.getByRole('alert').getByText('Учебный сбой сохранения').waitFor();
  await redForm.getByRole('button',{name:'Сохранить цвет'}).click();
  await redForm.getByRole('status').getByText('Образец и фото цвета сохранены.').waitFor();
  assert.equal(uploadCount,1);assert.equal(patches,2);
  await redForm.getByRole('button',{name:'Сделать обложкой'}).click();
  await redForm.getByText('Обложка обновлена.').waitFor();
  assert.equal(coverAssetId,prepared.targetId);assert.equal(uploadCount,1);
  await a.reload();await open();
  await redForm.getByText('Это фото на обложке товара.').waitFor();
  assert.equal(await redForm.getByRole('button',{name:'Сделать обложкой'}).count(),0);
  assert.equal(await redForm.getByLabel('Код цвета').inputValue(),'#B22D3A');
  await a.screenshot({path:join(out,'admin-color-media-1440.png')});
  const dormant=panel.locator('summary').filter({hasText:'Зелёный · нет вариантов'});
  await dormant.click();
  await panel.getByRole('button',{name:'Убрать настройки цвета'}).click();
  await panel.getByRole('button',{name:'Подтвердить удаление настроек'}).click();
  await dormant.waitFor({state:'detached'});
  assert(cleared);
  console.log('Admin: product-scoped upload, failed save keeps the draft, retry and cover reuse one upload; swatch and cover retained after reload (intercepted API).');
 }finally{await ctx.close();}
}
