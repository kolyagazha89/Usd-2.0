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
  const mobile=width<=860;
  let paused=false,account=null;

  const points=[{id:'home',name:'Основной склад'},{id:'stage',name:'Тестовая точка этапа'}];
  const product={id:'shirt',title:'Футболка USD',category:'CLOTHING',description:'Синтетический пример',coverAssetId:'market-product-qa-shirt',
   variants:[{id:'m',code:'USD-M',variant:'Чёрный · M',priceMinor:180000,points:[{id:'home',available:1}]},
    {id:'xl',code:'USD-XL',variant:'Чёрный · XL',priceMinor:210000,points:[{id:'stage',available:4}]}]};
  const priced={...product,id:'hoodie',title:'Худи чемпионата USD · Тёмно-серый графит',coverAssetId:'market-product-qa-hoodie',
   variants:[{...product.variants[0],id:'sold',priceMinor:90000,points:[]},{...product.variants[1],id:'live',priceMinor:315000}]};
  const sold={...product,id:'cap',category:'ACCESSORIES',title:'Кепка USD',coverAssetId:null,
   variants:[{...product.variants[0],id:'cap',priceMinor:130000,points:[]}]};
  const patch={...sold,id:'patch',title:'Шеврон USD',coverAssetId:'market-product-qa-missing'};
  const rootPhoto=await readFile(new URL('./qa-fixtures/garage-speaker.png',import.meta.url));
  const ctx=await browser.newContext({viewport:{width,height:width===320?700:844},reducedMotion:'reduce',serviceWorkers:'block'});
  await ctx.route('**/*',async route=>{
   const url=new URL(route.request().url()),p=url.pathname;
   if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   if(p==='/auth/refresh')return route.fulfill({status:account?200:401,json:account?{accessToken:'fixture-only',user:account}:{}});
   if(p==='/auth/me')return route.fulfill({status:account?200:401,json:account??{}});
   if(p.startsWith('/auth/'))return route.fulfill({status:401,json:{}});
   if(p.startsWith('/media/public-file/SITE_ASSET/market-product-qa-')){
    return p.endsWith('-missing')?route.fulfill({status:404,json:{}}):route.fulfill({contentType:'image/png',body:rootPhoto});
   }
   if(p==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
   if(p==='/market/status')return route.fulfill({json:{enabled:true,sandbox:true,offline:false,storefrontOpen:!paused}});
   if(p==='/market/sandbox/desk')return route.fulfill({json:{enabled:account?.role==='ADMIN'}});
   if(p==='/market/sandbox/orders')return route.fulfill({json:{enabled:true,items:[],hasMore:false}});
   if(p==='/market/points')return route.fulfill({json:points});
   if(p==='/market/fulfillment')return route.fulfill({json:{delivery:true,events:[
    {stageId:'other-open-stage',warehouseId:'home',name:'Открытие',city:'Москва',date:'2027-04-10'},
    {stageId:'allowed-stage',warehouseId:'stage',name:'Финал',city:'Тюмень',date:'2027-09-10'},
   ]}});
   if(p==='/market/catalog/shirt')return route.fulfill({json:product});
   if(p==='/market/catalog'){
    const empty=url.searchParams.get('q')==='Ничего';
    return route.fulfill({json:{enabled:true,items:empty?[]:url.searchParams.get('q')?[product]:[product,priced,sold,patch],hasMore:!empty&&!url.searchParams.has('page')}});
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
  const title=catalog.getByRole('link',{name:product.title});
  async function check(name){
   assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
   const errors=(await new AxeBuilder({page:a}).include('.usd-market,.usd-storefront-header').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations;
   assert.deepEqual(errors.map(e=>[e.id,e.nodes.map(n=>n.target)]),[]);
   await a.screenshot({path:join(out,name+'-'+width+'.png')});
  }
  async function visible(el){
   return el.evaluate(node=>{
    const rect=node.getBoundingClientRect();
    return [rect.top+2,rect.bottom-2].every(y=>node.contains(document.elementFromPoint(rect.left+rect.width/2,y)));
   });
  }
  await title.waitFor();
  await check('CATALOG');
  const header=a.locator('.usd-storefront-header');
  const cart=header.getByRole('link',{name:'Корзина',exact:true});
  const orders=header.getByRole('link',{name:'Мои заказы',exact:true});
  const menuToggle=header.getByRole('button',{name:'Открыть меню магазина'});
  const dismiss=a.keyboard;
  assert.ok(await cart.isVisible());
  assert.equal(await a.locator('.u-mobile-dock,.p-public-header').count(),0);
  assert.equal(await menuToggle.isVisible(),mobile);
  if(mobile){
   assert.equal(await orders.isVisible(),false);
   await menuToggle.focus();await menuToggle.press('Enter');
   const menu=header.getByRole('navigation',{name:'Меню USD Market'});
   await menu.waitFor();await dismiss.press('Tab');
   assert.ok(await menu.getByRole('link',{name:'Каталог'}).evaluate(node=>node===document.activeElement));
   assert.equal(await menu.getByRole('link',{name:'Выдача'}).count(),0);assert.equal(await menu.getByRole('link',{name:'Управление'}).count(),0);
   assert.equal(await menu.getByRole('link',{name:'Сайт чемпионата'}).getAttribute('href'),'/');
   await check('MENU-OPEN');
   await dismiss.press('Escape');
   assert.equal(await menu.isVisible(),false);
   assert.ok(await menuToggle.evaluate(node=>node===document.activeElement));
   await menuToggle.click();await orders.click();
   await a.waitForURL(/market\/orders$/);assert.equal(await orders.isVisible(),false);
   await a.goBack();await title.waitFor();
   await menuToggle.click();
   await a.locator('.usd-catalog-intro h1').click({position:{x:4,y:8}});
   assert.equal(await orders.isVisible(),false);
   await menuToggle.click();await dismiss.press('Shift+Tab');
   assert.equal(await orders.isVisible(),false);assert.ok(await cart.evaluate(node=>node===document.activeElement));
  }else{
   await orders.waitFor();
   assert.equal(await header.getByRole('link',{name:'Каталог',exact:true}).getAttribute('aria-current'),'page');
  }
  const cards=catalog.locator('.usd-catalog-tile');
  assert.equal(await cards.count(),4);
  const card=catalog.getByRole('link',{name:new RegExp(priced.title)}),unavailable=catalog.getByRole('link',{name:/Кепка USD/});
  assert.match(await card.innerText(),/3\s150/);
  assert.doesNotMatch(await card.innerText(),/от |900/,'do not advertise a sold-out variant price');
  assert.match(await card.innerText(),/В наличии/);
  assert.match(await unavailable.innerText(),/Нет в наличии/);
  const photo=title.locator('img');
  await photo.evaluate(img=>img.decode());
  assert.equal(await photo.getAttribute('loading'),'eager');
  assert.equal(await photo.evaluate(img=>getComputedStyle(img).objectFit),'contain');
  const geometry=await cards.evaluateAll(tiles=>tiles.map(tile=>{
   const media=tile.querySelector('.usd-catalog-image').getBoundingClientRect();
   const price=tile.querySelector('.usd-catalog-price-row').getBoundingClientRect();
   return {x:Math.round(media.x),top:Math.round(media.y),price:Math.round(price.y),width:Math.round(media.width),height:Math.round(media.height)};
  }));
  assert.ok(geometry[0].top<(mobile?360:430),'catalogue starts on the first screen: '+geometry[0].top);
  assert.equal(new Set(geometry.map(row=>row.x)).size,width<=350?1:width<861?2:4);
  const firstRow=geometry.filter(row=>row.top===geometry[0].top);
  assert.ok(firstRow.every(row=>row.price===firstRow[0].price),'aligned price baselines');
  await check('CATALOG-TILES');
  assert.ok(await visible(find),'search action must be above dock');
  assert.ok(await visible(title),'first product title must be visible');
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
  await title.click();
  const detail=a.getByRole('region',{name:'Карточка товара'});
  await detail.waitFor();
  await detail.getByText('Тестовая точка этапа',{exact:true}).waitFor();
  assert.equal(await detail.getByRole('radio',{name:'Чёрный · XL',exact:true}).isChecked(),true);
  assert.equal(await detail.getByRole('combobox',{name:'Этап',exact:true}).count(),0);
  await detail.getByText('Доставка',{exact:true}).click();
  await detail.getByText(/стоимость доставки уточняются/).waitFor();
  await detail.getByText('Получить на этапе',{exact:true}).click();
  const stages=detail.getByRole('combobox',{name:'Этап',exact:true});
  const add=detail.getByRole('button',{name:'В корзину',exact:true});
  assert.deepEqual(await stages.getByRole('option').evaluateAll(rows=>rows.map(row=>row.value)),['','other-open-stage','allowed-stage']);
  assert.equal(await add.isDisabled(),true);
  await stages.selectOption('other-open-stage');
  await detail.getByText('Этого варианта сейчас нет.',{exact:true}).waitFor();
  assert.equal(await add.isDisabled(),true);
  await stages.selectOption('allowed-stage');
  await detail.getByText('В наличии: 4 шт.',{exact:true}).waitFor();
  assert.equal(await add.isEnabled(),true);
  await check('PRODUCT-EVENT');
  await a.goBack();await summary.waitFor();assert.equal(a.url(),filtered);
  await a.goForward();await detail.getByRole('link',{name:'К каталогу'}).click();
  await summary.waitFor();assert.equal(a.url(),filtered);
  assert.equal(await search.inputValue(),'XL');
  await search.fill('Ничего');await search.press('Enter');
  await catalog.getByText('Нет товаров по этим условиям',{exact:true}).waitFor();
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
  // A paused store keeps the owned shop header and history, but offers no checkout.
  paused=true;
  await a.evaluate(()=>sessionStorage.setItem('usd:market:pilot-cart-v1',JSON.stringify({point:null,requestKey:null,lines:[{skuId:'test',priceMinor:1,quantity:3}]})));
  await a.reload();
  await a.getByRole('heading',{name:'Витрина USD Market временно закрыта'}).waitFor();
  const badge=header.getByRole('link',{name:'Корзина, товаров: 3',exact:true});
  assert.ok(await badge.isVisible());
  await badge.click();await a.waitForURL(/market\/cart$/);
  await a.getByRole('heading',{name:'Витрина USD Market временно закрыта'}).waitFor();
  assert.equal(await a.getByRole('region',{name:'Корзина',exact:true}).count(),0);
  if(mobile)await menuToggle.click();
  await orders.click();await a.waitForURL(/market\/orders$/);
  await a.getByText('Витрина закрыта. Новые заказы и оплата недоступны.').waitFor();
  await check('PAUSED-HISTORY');
  account={id:'market-admin',role:'ADMIN',email:'qa@example.invalid'};
  await a.goto(base+'/market');
  await a.getByRole('heading',{name:'Витрина USD Market временно закрыта'}).waitFor();
  if(mobile)await menuToggle.click();
  const issue=header.getByRole('link',{name:'Выдача',exact:true});
  await issue.waitFor();
  assert.equal(await issue.getAttribute('href'),'/market/desk');
  assert.equal(await header.getByRole('link',{name:'Управление',exact:true}).getAttribute('href'),'/admin/market');
  assert.ok(await badge.isVisible());
  await check('PAUSED-ADMIN');
  await ctx.close();console.log(width+': header, desktop/mobile menu, cards, keyboard, filters, stock, SKU, history and pause verified');
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
