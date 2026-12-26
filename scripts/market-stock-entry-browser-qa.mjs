// Real admin UI, loopback and synthetic endpoints only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join,resolve,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const dir=resolve(process.env.USD_MARKET_QA_DIST??'frontend/dist');
const out=resolve(process.env.USD_QA_ARTIFACTS??'candidate-market-stock-entry');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(dir,'.'+new URL(req.url,'http://127.0.0.1').pathname);
 if(!file.startsWith(dir+sep)&&file!==dir){res.writeHead(403).end();return}
 try{
  let body,type;try{body=await readFile(file);type=mime[extname(file)]}catch{body=await readFile(join(dir,'index.html'));type=mime['.html']}
  res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const engine=process.env.USD_BROWSER_ENGINE??'chromium';
const browser=await createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright')[engine].launch(getBrowserLaunchOptions());
const gate=()=>({started:Promise.withResolvers(),reply:Promise.withResolvers()});
const point={id:'warehouse',name:'Центральный склад',isActive:true,pickupNote:''};
const secondary={id:'warehouse-b',name:'Другой склад',isActive:true,pickupNote:''};
const remote={id:'sku-21',code:'USD-DISTANT-XL',title:'Дальняя футболка',variant:'Красный · XL',isActive:false};
const activeSku={...remote,id:'sku-23',code:'USD-ACTIVE-XL',title:'Рабочая футболка',isActive:true};
const old={id:'sku-22',code:'USD-PREVIOUS-L',title:'Прошлая футболка',variant:'Синий · L',isActive:true};
const defaultProduct={id:'product-a',title:'Футболка USD',category:'CLOTHING',description:'Демо',isActive:true,variants:[{id:'sku-a',code:'USD-A-M',variant:'Чёрный · M',priceMinor:150000,isActive:true,inventory:[]}]};
const user={id:'fixture-admin',role:'ADMIN',email:'qa@example.invalid'};
try{for(const width of getCandidateQaOptions().widths)for(const mode of ['stock','sandbox']){
 const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 const scope='/market/admin/'+mode,reads=[],invalid=[],writes=[],held=gate(),warehouseHeld=gate();
 let supplier=null,fail=true,holdWarehouseQuery=false;
 try{
  await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
  await ctx.route('**/*',async r=>{
   const req=r.request(),url=new URL(req.url()),p=url.pathname,json=(body,status=200)=>r.fulfill({json:body,status});
   if(url.origin===origin)return r.continue();
   if(!isCandidateApiRequest(url))return r.abort();
   if(p==='/auth/refresh')return json({user,accessToken:'fixture-token'});
   if(p==='/auth/me')return json(user);
   if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:mode==='sandbox'}}});
   if(p==='/market/status')return json({enabled:true,stockOperations:mode==='stock',sandbox:mode==='sandbox',storefrontOpen:false});
   if(p==='/market/admin')return json({products:[defaultProduct],points:[point,secondary],hasMore:true});
   if(/^\/market\/admin\/(stock|sandbox)\/(receiving|counts|suppliers)/.test(p)&&!p.startsWith(scope+'/')){invalid.push(p);return json({},404)}
   if(p===scope+'/counts/skus'){
    const warehouse=url.searchParams.get('warehouse'),q=url.searchParams.get('q')??'';reads.push({warehouse,q});
    if(warehouse===secondary.id)return json({items:[]});
    assert.equal(warehouse,point.id);
    if(q==='Дальняя'&&holdWarehouseQuery){holdWarehouseQuery=false;warehouseHeld.started.resolve();await warehouseHeld.reply.promise;return json({items:[remote]}).catch(()=>{})}
    if(q==='Прошлая'){held.started.resolve();await held.reply.promise;return json({items:[old]}).catch(()=>{})}
    if(q==='DISTANT'&&fail){fail=false;return json({message:'Нет ответа'},503)}
    const text=q.toLowerCase();return json({items:[remote,activeSku].filter(x=>[x.title,x.code,x.variant].some(label=>label.toLowerCase().includes(text)))});
   }
   if(p==='/market/admin/sku-lookup'&&url.searchParams.get('value')===activeSku.code)return json({sku:activeSku,product:{id:'local-remote',title:activeSku.title,isActive:true}});
   if(p===scope+'/counts/'+point.id+'/'+remote.id)return json({stock:{id:'inventory-21',onHand:8,reserved:2,version:'synthetic-v1'},counts:[],hasMore:false});
   if(p===scope+'/receiving')return json({suppliers:supplier?[supplier]:[],lots:[],hasMore:false,receiptDocuments:true});
   if(p===scope+'/receiving/documents'&&req.method()==='GET')return json({items:[],hasMore:false});
   if(p===scope+'/suppliers'&&req.method()==='POST'){
    const submitted=req.postDataJSON();writes.push({p,submitted});supplier={id:'supplier-1',...submitted};return json(supplier,201);
   }
   if(req.method()!=='GET'){invalid.push(`${req.method()} ${p}`);return json({},404)}
   return json([]);
  });
  const page=await ctx.newPage();page.setDefaultTimeout(7500);
  const button=(name)=>page.getByRole('button',{name,exact:true});
  await page.goto(origin+'/admin/market?tab=counts');
  const select=page.getByRole('combobox',{name:'Товар',exact:true});
  await select.waitFor();assert.equal(await select.getAttribute('aria-autocomplete'),'list','must be searchable independently of catalog pagination');
  assert.equal(await select.isDisabled(),true,'warehouse must be chosen before searching');
  await page.getByRole('combobox',{name:mode==='stock'?'Склад':'Точка',exact:true}).selectOption(point.id);
  await select.fill('Прошлая');let timer;try{await Promise.race([held.started.promise,new Promise((_,no)=>{timer=setTimeout(()=>no(Error('search not sent')),5000)})])}finally{clearTimeout(timer)}
  await select.fill('Дальняя');const option=page.getByRole('option',{name:/Дальняя футболка.*USD-DISTANT-XL/});await option.waitFor();assert.match(await option.innerText(),/Не продаётся/);
  const oldResponse=page.waitForResponse(r=>new URL(r.url()).searchParams.get('q')==='Прошлая').catch(()=>{});held.reply.resolve();await oldResponse;
  assert.equal(await page.getByRole('option',{name:/Прошлая футболка/}).count(),0);
  if(width!==320){await select.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,`search-${mode}-${engine}-${width}.png`)});}
  await select.press('Enter');assert.match(await select.inputValue(),/Дальняя футболка.*USD-DISTANT-XL/);
  await button('Открыть сверку').click();
  const form=page.getByRole('form',{name:'Сверка физического остатка'});await form.waitFor();
  const selectedProduct=form.getByText('Дальняя футболка · Красный · XL · USD-DISTANT-XL · Не продаётся',{exact:true});
  const selectedWarehouse=form.getByText(point.name,{exact:true});
  assert.ok(await selectedProduct.isVisible(),'full selected product and SKU remain visible inside the count form');
  assert.ok(await selectedWarehouse.isVisible(),'count form identifies the exact warehouse');
  await form.getByLabel('Фактически на полке, шт.').fill('7');
  await select.fill('DISTANT');await page.getByRole('status').filter({hasText:'Не удалось найти товары.'}).waitFor();
  assert.equal(await form.getByLabel('Фактически на полке, шт.').inputValue(),'7');
  await button('Повторить поиск товаров').click();await select.focus();await option.waitFor();
  assert.equal(reads.filter(value=>value.q==='DISTANT'&&value.warehouse===point.id).length,2,'retry repeats the current search even after the combobox loses focus');
  await select.fill('Нет такого товара');await page.getByRole('status').filter({hasText:'Товары не найдены.'}).waitFor();
  await select.press('Escape');assert.match(await select.inputValue(),/Дальняя футболка/);
  assert.equal(await form.getByLabel('Фактически на полке, шт.').inputValue(),'7');
  assert.ok(await selectedProduct.isVisible()&&await selectedWarehouse.isVisible(),'search edits never relabel the open count form');
  holdWarehouseQuery=true;await select.fill('Дальняя');let warehouseTimer;try{await Promise.race([warehouseHeld.started.promise,new Promise((_,no)=>{warehouseTimer=setTimeout(()=>no(Error('warehouse search not sent')),5000)})])}finally{clearTimeout(warehouseTimer)}
  await page.getByRole('combobox',{name:mode==='stock'?'Склад':'Точка',exact:true}).selectOption(secondary.id);
  await select.fill('Дальняя');await page.getByRole('status').filter({hasText:'Товары не найдены.'}).waitFor();
  const staleWarehouseResponse=page.waitForResponse(r=>{const url=new URL(r.url());return url.pathname===scope+'/counts/skus'&&url.searchParams.get('warehouse')===point.id&&url.searchParams.get('q')==='Дальняя'});
  warehouseHeld.reply.resolve();await staleWarehouseResponse;
  assert.equal(await option.count(),0);assert.equal(await form.count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await button('Поставки').click();
  const newSupplier=page.getByRole('form',{name:'Новый поставщик'});
  await newSupplier.getByLabel('Название поставщика').waitFor({state:'visible'});
  assert.equal(await page.getByRole('form',{name:'Новая приходная накладная'}).count(),0);
  if(width!==320)await newSupplier.screenshot({path:join(out,`supplier-${mode}-${engine}-${width}.png`)});
  await newSupplier.getByLabel('Название поставщика').fill('Учебный поставщик');
  await button('Добавить поставщика').click();
  await page.getByRole('form',{name:'Новая приходная накладная'}).getByLabel('Поставщик',{exact:true}).locator('option[value="supplier-1"]').waitFor({state:'attached'});
  assert.deepEqual(writes,[{p:scope+'/suppliers',submitted:{name:'Учебный поставщик',isActive:true}}]);
  await button('Инвентаризация').click();
  const scan=page.getByRole('textbox',{name:'Артикул или штрихкод',exact:true});await scan.fill(activeSku.code);await scan.press('Enter');
  await page.getByText('Выбран товар: Рабочая футболка · Красный · XL · USD-ACTIVE-XL',{exact:true}).waitFor();
  assert.match(await select.inputValue(),/Рабочая футболка.*USD-ACTIVE-XL/);
  await page.getByRole('combobox',{name:mode==='stock'?'Склад':'Точка',exact:true}).selectOption(point.id);assert.match(await select.inputValue(),/Рабочая футболка.*USD-ACTIVE-XL/);
  assert.deepEqual(invalid,[]);assert.ok(reads.some(x=>x.warehouse===secondary.id&&x.q==='Дальняя'));assert.ok(reads.some(x=>x.q==='DISTANT'));
  console.log(`${engine} ${width} ${mode}: warehouse-scoped name/article search (inactive), stale response ignored, explicit retry, preserved selection/count draft, exact scan, first supplier, no wrong-scope requests`);
 }finally{held.reply.resolve();warehouseHeld.reply.resolve();await ctx.close()}
}}finally{await browser.close();await new Promise(r=>server.close(r))}
