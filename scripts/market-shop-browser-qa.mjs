// Real built UI on loopback; the only API responses are synthetic. No external requests.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const {chromium}=load('playwright'),{AxeBuilder}=load('@axe-core/playwright');
const root=resolve('frontend/dist'),out=resolve('candidate-market-shop');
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
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch(getBrowserLaunchOptions());
try{
 for(const width of [320,390,1440]){

  const points=[{id:'home',name:'Основной склад'},{id:'stage',name:'Тестовая точка этапа',pickupNote:'Вход через центральные ворота'}];
  const product={id:'shirt',title:'Футболка USD',category:'CLOTHING',description:'Синтетический пример',
   variants:[{id:'m',code:'USD-M',variant:'Чёрный · M',priceMinor:180000,points:[{id:'home',available:1}]},
    {id:'xl',code:'USD-XL',variant:'Чёрный · XL',priceMinor:210000,points:[{id:'stage',available:4}]}]};
  const unavailable={id:'s',code:'USD-S',variant:'Чёрный · S',priceMinor:90000,points:[{id:'home',available:0}]};
  const listed={...product,coverAssetId:'shirt-cover',variants:[...product.variants,unavailable]};
  const soldOut={...product,id:'sold',title:'Распроданный мерч',variants:[unavailable]};
  const single={...product,id:'last',title:'Последний размер',thumbnailAssetId:'shirt-color-fallback',variants:[unavailable,product.variants[0]]};
  const earlier=Array.from({length:12},(_,i)=>({...listed,id:'shirt-'+i,title:'Футболка №'+i,coverAssetId:'shirt-'+i}));
  let noGoods=false;
  const ctx=await browser.newContext({viewport:{width,height:width===320?700:844},reducedMotion:'reduce',serviceWorkers:'block'});
  await ctx.route('**/*',async route=>{
   const url=new URL(route.request().url()),p=url.pathname;
   if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   if(p.startsWith('/auth/'))return route.fulfill({status:401,json:{}});
   if(p==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
   if(p==='/market/status')return route.fulfill({json:{enabled:true,sandbox:true,offline:false,storefrontOpen:true}});
   if(p==='/market/points')return route.fulfill({json:points});
   if(p.startsWith('/media/public-file/SITE_ASSET/shirt-'))return route.fulfill({
    contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="360" height="270"><rect fill="#31343b" width="360" height="270"/></svg>'});
   if(p==='/market/catalog/shirt')return route.fulfill({json:listed});
   if(p==='/market/receiving-options'){
    const [sku,quantity]=url.searchParams.get('basket').split(':');
    const storage=product.variants.find(row=>row.id===sku)?.points[0], place=points.find(row=>row.id===storage?.id);
    return route.fulfill({json:{options:place&&storage.available>=Number(quantity)?[
     {method:'PICKUP',warehouseId:place.id,label:place.name},
     ...(sku==='xl'?[{method:'EVENT',warehouseId:place.id,stageId:'fixture-event',label:'Этап USD'}]:[]),
    ]:[]}});
   }
   if(p==='/market/catalog'){
    const empty=url.searchParams.get('q')==='Ничего';
    const items=noGoods||empty?[]:url.searchParams.has('page')?[...earlier,listed]:[listed,soldOut,single];
    return route.fulfill({json:{enabled:true,items,hasMore:items.length>0&&!url.searchParams.has('page')}});
   }
   return route.fulfill({json:[]});
  });
  const a=await ctx.newPage();
  a.setDefaultTimeout(5000);
  await a.goto(base+'/market');
  await a.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:1500}).catch(()=>{});
  const catalog=a.getByRole('region',{name:'Каталог USD Market'});
  const search=catalog.getByRole('searchbox'),find=catalog.getByRole('button',{name:'Найти',exact:true});
  const toggle=catalog.getByRole('button',{name:/Фильтры/}),point=catalog.getByRole('combobox',{name:'Точка получения'});
  const category=catalog.getByRole('combobox',{name:'Категория'}),stock=catalog.getByRole('combobox',{name:'Наличие'});
  const title=catalog.getByRole('link',{name:product.title,exact:true});
  const card=catalog.getByRole('article').filter({has:a.getByRole('link',{name:product.title,exact:true})});
  const photo=card.locator('a.usd-market-card-icon');
  const amount=async el=>(await el.locator('strong').innerText()).replace(/\s/g,'');
  async function check(name){
   assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
   const errors=(await new AxeBuilder({page:a}).include('.usd-market').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations;
   assert.deepEqual(errors.map(e=>e.id),[]);
   await a.screenshot({path:join(out,name+'-'+width+'.png')});
  }
  async function visible(el){
   return el.evaluate(node=>{
    const rect=node.getBoundingClientRect();
    return [rect.top+2,rect.bottom-2].every(y=>node.contains(document.elementFromPoint(rect.left+rect.width/2,y)));
   });
  }
  await title.waitFor();
  assert.equal(await amount(card),'от1800₽','sold-out SKU must not lower the price');
  const unavailableCard=catalog.getByRole('article').filter({hasText:soldOut.title});
  assert.match(await unavailableCard.innerText(),/Нет в наличии/);
  assert.doesNotMatch(await unavailableCard.innerText(),/₽/);
  const singleCard=catalog.getByRole('article').filter({hasText:single.title});
  assert.equal(await amount(singleCard),'1800₽');
  await singleCard.locator('.usd-market-card-icon').scrollIntoViewIfNeeded();
  await singleCard.locator('img').evaluate(node=>node.decode());
  assert.match(await singleCard.locator('img').getAttribute('src'),/shirt-color-fallback$/);
  await a.evaluate(()=>scrollTo(0,0));
  await check('CATALOG');
  assert.ok(await visible(find),'search action must be above dock');
  assert.ok(await visible(title),'first product title must be visible');
  const box=await photo.boundingBox();
  assert.ok(box.width>=135&&box.height>=160,'merch must show a product photo rather than a tiny icon');
  assert.equal(await card.getByText(product.description).count(),0,'full description belongs on the product page');
  await search.fill('XL');
  await search.press('Tab');
  if(width<=520){
   assert.equal(await point.isVisible(),false);
   assert.ok(await toggle.evaluate(el=>el===document.activeElement));
   await toggle.press('Enter');await toggle.press('Tab');
  }
  assert.ok(await category.evaluate(el=>el===document.activeElement));
  if(width<=520){
   await check('EXPANDED');
   assert.ok(await visible(find),'expanded search action must be above dock');
  }
  await category.selectOption('CLOTHING');
  await point.selectOption('stage');
  assert.ok(await stock.isDisabled());
  await find.press('Enter');
  const summary=catalog.getByText('В наличии в точке «Тестовая точка этапа»',{exact:true});
  await summary.waitFor();await title.waitFor();
  assert.equal(await point.isVisible(),width>520);
  await a.evaluate(()=>scrollTo(0,0));await check('FILTERED');
  await catalog.getByRole('link',{name:'Дальше'}).click();
  await a.waitForURL(url=>url.searchParams.get('page')==='1');
  const filtered=a.url();
  await catalog.getByText('Футболка №11',{exact:true}).waitFor();
  assert.equal(await amount(card),'2100₽','only the selected point is eligible');
  await photo.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
  await photo.locator('img').evaluate(node=>node.decode());
  assert.equal(await photo.getAttribute('href'),await title.getAttribute('href'));
  const offset=await a.evaluate(()=>window.scrollY);
  assert.ok(offset>300);
  await photo.click();
  const detail=a.getByRole('region',{name:'Карточка товара'});
  await detail.waitFor();
  assert.equal(await detail.getByRole('combobox',{name:'Способ получения'}).count(),0);
  assert.equal(await detail.getByRole('combobox',{name:'Точка получения'}).count(),0);
  assert.equal(await detail.getByRole('radio',{name:'Чёрный · XL',exact:true}).isChecked(),true);
  assert.ok(await detail.getByRole('button',{name:'В корзину',exact:true}).isEnabled());
  await check('PRODUCT');
  await a.goBack();await summary.waitFor();assert.equal(a.url(),filtered);
  const atOffset=()=>a.waitForFunction(y=>Math.abs(window.scrollY-y)<2,offset);
  await atOffset();
  await a.goForward();await detail.getByRole('link',{name:'К каталогу'}).click();
  await summary.waitFor();assert.equal(a.url(),filtered);
  await title.waitFor();await atOffset();
  assert.equal(await search.inputValue(),'XL');
  await search.fill('Ничего');await search.press('Enter');
  await catalog.getByText('Товаров по запросу нет',{exact:true}).waitFor();
  assert.equal(new URL(a.url()).searchParams.has('page'),false);
  await check('EMPTY');
  await catalog.getByRole('link',{name:'Сбросить',exact:true}).click();
  await title.waitFor();assert.equal(new URL(a.url()).search,'');
  if(width<=520)await toggle.press('Space');
  await stock.selectOption('1');await find.press('Enter');
  await catalog.getByText('Товары в наличии',{exact:true}).waitFor();
  await title.click();await detail.getByRole('link',{name:'К каталогу'}).click();
  await catalog.getByText('Товары в наличии',{exact:true}).waitFor();
  assert.equal(new URL(a.url()).search,'?inStock=1');
  noGoods=true;await a.goto(base+'/market');
  await catalog.getByText('В каталоге пока нет товаров',{exact:true}).waitFor();
  assert.equal(await catalog.getByRole('link',{name:/Сбросить/}).count(),0);
  await ctx.close();console.log(width+': search, keyboard, filters, stock, point, SKU, history, reset, empty, scoped WCAG passed');
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
