// Run against the built app on loopback with synthetic catalogue and order data only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const engine=process.env.USD_BROWSER_ENGINE??'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const playwright=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const root=resolve(process.env.USD_MARKET_QA_DIST??'frontend/dist');
const out=process.env.USD_MARKET_QA_SCREENSHOTS;
if(out)await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png'};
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
const size=async loc=>{
 const box=await loc.boundingBox();
 assert.ok(box&&box.width>=44&&box.height>=44,'reachable target >= 44px');
};
const ink=loc=>loc.evaluate(el=>getComputedStyle(el).backgroundColor);
const overflow=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow');
const widths=process.env.USD_MARKET_QA_WIDTHS?.split(',').map(Number)??[320,375,390,430,768,1024,1440,1920];
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const base='http://127.0.0.1:'+server.address().port;
const browser=await playwright[engine].launch(getBrowserLaunchOptions());
try{
 for(const width of widths){
  const ctx=await browser.newContext({viewport:{width,height:width<500?812:950},reducedMotion:'reduce',serviceWorkers:'block'});
  const product={id:'tee',title:'Футболка USD',category:'CLOTHING',description:'Спортивный мерч.',variants:[
   {id:'tee-m',code:'TEE-M',variant:'Чёрный · M',priceMinor:180000,points:[{id:'one',available:3}]}]};
  const order={id:'USD-0019',state:'HELD',createdAt:'2026-12-16T12:15:00Z',expiresAt:'2026-12-16T12:30:00Z',
   totalMinor:180000,warehouse:{id:'one',name:'Учебный склад'},lines:[]};
  const user={id:'qa-buyer',role:'PARTICIPANT',email:'qa@example.invalid'};
  let empty=false,sold=false;
  await ctx.route('**/*',async route=>{
   const url=new URL(route.request().url()),path=url.pathname;
   if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   const send=json=>route.fulfill({json});
   if(path==='/auth/refresh')return send({user,accessToken:'fixture-only'});
   if(path==='/auth/me')return send(user);
   if(path==='/site-settings/public')return send({settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}});
   if(path==='/market/status')return send({enabled:true,storefrontOpen:true,sandbox:true});
   if(path==='/market/catalog/tee')return send(sold?{...product,variants:product.variants.map(s=>({...s,points:[{id:'one',available:0}]}))}:product);
   if(path==='/market/catalog')return send({enabled:true,items:[product],hasMore:false});
   if(path==='/market/points')return send([{id:'one',name:'Учебный склад'}]);
   if(path==='/market/receiving-options')return send({options:[{method:'PICKUP',warehouseId:'one',label:'Учебный склад'}]});
   if(path==='/market/sandbox/products/tee/preorders')return send({items:[{id:'offer',skuId:'tee-m',variant:'Чёрный · M',available:3,closesOn:'2027-01-10',plannedOn:'2027-02-01'}]});
   if(path==='/market/sandbox/preorders/me')return send({items:[],hasMore:false});
   if(path==='/market/orders/me')return send({enabled:true,items:empty?[]:[order,{...order,id:'USD-0018',state:'CANCELLED'}],hasMore:false});
   if(path.endsWith('/'+order.id))return send(order);
   if(path.startsWith('/market/')&&route.request().method()!=='GET')throw Error('No order, payment or preorder may be submitted in this test.');
   return send([]);
  });
  const a=await ctx.newPage();a.setDefaultTimeout(7500);
  const photo=async name=>{if(out&&(width===390||width===1440))await a.screenshot({path:join(out,engine+'-'+name+'-'+width+'.png')})};
  await a.goto(base+'/market/orders');
  const consent=a.getByRole('button',{name:'Только необходимые',exact:true});await consent.click();
  const tabs=a.getByRole('navigation',{name:'История покупок и предзаказов'}),orders=tabs.getByRole('link',{name:'Заказы',exact:true});
  await orders.waitFor();await size(orders);await overflow(a);await photo('orders');
  assert.equal(await orders.getAttribute('aria-current'),'page');assert.equal(await ink(orders),'rgba(0, 0, 0, 0)');
  const open=a.getByRole('link',{name:'Открыть заказ',exact:true}).first();await size(open);
  await open.click();await a.getByRole('heading',{name:'Тестовый заказ №USD-0019'}).waitFor();
  await a.getByRole('link',{name:'К моим заказам'}).click();await tabs.getByRole('link',{name:'Предзаказы'}).click();
  await a.getByRole('heading',{name:'Мои предзаказы'}).waitFor();await overflow(a);
  empty=true;await a.goto(base+'/market/orders');await a.getByText('У вас пока нет заказов.').waitFor();
  await size(a.getByRole('link',{name:'К каталогу',exact:true}));
  await a.goto(base+'/market?q=USD');await size(a.getByRole('link',{name:'Сбросить',exact:true}));
  await a.getByRole('link',{name:'Сбросить',exact:true}).click();
  await a.goto(base+'/market/product/tee');
  const buy=a.getByRole('button',{name:'В корзину',exact:true}),interest=a.getByRole('button',{name:'Записать тестовую заявку'});
  await interest.waitFor();await size(buy);await size(interest);await overflow(a);await photo('product');
  const primary=await ink(buy);assert.notEqual(primary,await ink(interest));
  await buy.click();await a.getByRole('link',{name:'Открыть корзину'}).click();
  await a.getByText('Очистить корзину',{exact:true}).waitFor();await size(a.getByRole('button',{name:'Очистить корзину'}));await overflow(a);
  await a.getByRole('button',{name:'Очистить корзину'}).click();await a.getByRole('heading',{name:'Корзина пуста'}).waitFor();
  sold=true;await a.goto(base+'/market/product/tee');await interest.waitFor();
  assert.ok(await buy.isDisabled());assert.equal(await ink(interest),primary);await overflow(a);
  await ctx.close();console.log(engine,width,'order history, product/preorder, catalogue reset and cart OK');
 }
} finally {await browser.close();await new Promise(done=>server.close(done))}
