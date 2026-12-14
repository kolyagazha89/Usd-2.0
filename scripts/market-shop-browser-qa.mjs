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

  const points=[{id:'home',name:'Основной склад'},{id:'stage',name:'Тестовая точка этапа'}];
  const product={id:'shirt',title:'Футболка USD',category:'CLOTHING',description:'Синтетический пример',
   variants:[{id:'m',code:'USD-M',variant:'Чёрный · M',priceMinor:180000,points:[{id:'home',available:1}]},
    {id:'xl',code:'USD-XL',variant:'Чёрный · XL',priceMinor:210000,points:[{id:'stage',available:4}]}]};
  const ctx=await browser.newContext({viewport:{width,height:width===320?700:844},reducedMotion:'reduce',serviceWorkers:'block'});
  await ctx.route('**/*',async route=>{
   const url=new URL(route.request().url()),p=url.pathname;
   if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   if(p.startsWith('/auth/'))return route.fulfill({status:401,json:{}});
   if(p==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
   if(p==='/market/status')return route.fulfill({json:{enabled:true,sandbox:true,offline:false,storefrontOpen:true}});
   if(p==='/market/points')return route.fulfill({json:points});
   if(p==='/market/catalog/shirt')return route.fulfill({json:product});
   if(p==='/market/catalog'){
    const empty=url.searchParams.get('q')==='Ничего';
    return route.fulfill({json:{enabled:true,items:empty?[]:[product],hasMore:!empty&&!url.searchParams.has('page')}});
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
  await check('CATALOG');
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
  assert.equal(await detail.getByRole('combobox',{name:'Точка получения'}).inputValue(),'stage');
  assert.equal(await detail.getByRole('combobox',{name:'Вариант'}).inputValue(),'xl');
  await a.goBack();await summary.waitFor();assert.equal(a.url(),filtered);
  await a.goForward();await detail.getByRole('link',{name:'К каталогу'}).click();
  await summary.waitFor();assert.equal(a.url(),filtered);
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
  await ctx.close();console.log(width+': search, keyboard, filters, stock, point, SKU, history, reset, empty, scoped WCAG passed');
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
