// Real built UI on loopback; the only API responses are synthetic. No external requests.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const browserEngine=process.env.USD_BROWSER_ENGINE||'chromium',real=process.env.USD_QA_STOCK_PREPARATION==='1';
const { [browserEngine]:chromium }=load('playwright');
const root=resolve('frontend/dist'),out=resolve('candidate-market-receipt');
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
 for(const width of (process.env.USD_CANDIDATE_QA_WIDTHS||'320,390,1440').split(',').map(Number)){
  const user={id:'fixture-admin',role:'ADMIN',email:'synthetic@example.invalid',participantId:null};
  const point={id:'stock-point',name:'Центральный склад',isActive:true,pickupNote:''};
  const supplier={id:'supplier',name:'Тестовый поставщик',isActive:true};
  const mainSku={id:'sku-m',code:'USD-TSHIRT-M',variant:'Чёрный · M',size:'M',color:'Чёрный',priceMinor:180000,isActive:true,inventory:[]};
  const otherSku={id:'sku-l',code:'USD-TSHIRT-L',variant:'Белый · L',title:'Футболка USD'};
  const item={id:'test-shirt',title:'Футболка USD',description:'Синтетический товар',category:'CLOTHING',isActive:true,variants:[mainSku]};
  const posted=[],calls=[],lookups=[];let lost=true,inactiveSupplier=false;
  const rejectedOnRetry=width===375,missingOnFirstPost=width===390||rejectedOnRetry;
  const ctx=await browser.newContext({viewport:{width,height:920},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});
  try{
   await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),requestPath=url.pathname;
    const synthetic='/market/admin/sandbox/',working='/market/admin/stock/';
    if(real&&requestPath.startsWith(synthetic)||!real&&requestPath.startsWith(working))throw Error('Incorrect stock namespace: '+requestPath);
    // Keep a single fixture for equal business behaviour, but reject cross-mode requests first.
    const p=real&&requestPath.startsWith(working)?synthetic+requestPath.slice(working.length):requestPath;
    if(url.origin===base)return route.continue();
    if(!isCandidateApiRequest(url))return route.abort();
    if(p==='/auth/refresh')return route.fulfill({json:{user,accessToken:'fixed-synthetic-token'}});
    if(p==='/auth/me')return route.fulfill({json:user});
    if(p==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:!real,marketSandbox:!real}}}});
    if(p==='/market/status')return route.fulfill({json:{enabled:!real,sandbox:!real,stockOperations:real,offline:false,storefrontOpen:false}});
    if(p==='/market/admin')return route.fulfill({json:{products:[url.searchParams.get('product')===item.id?{...item,
     variants:[mainSku,{...otherSku,isActive:true,inventory:[{id:'stock-other',warehouseId:point.id,onHand:8,reserved:2}]}]}:item],points:[point],hasMore:false}});
    if(p==='/market/admin/adjust'&&req.method()==='POST')throw Error('Scanning must not post a stock adjustment');
    if(p==='/market/admin/inventory/stock-other'&&req.method()==='GET')return route.fulfill({json:{items:[],hasMore:false}});
    if(p==='/market/admin/sandbox/receiving')return route.fulfill({json:{suppliers:[{...supplier,isActive:!inactiveSupplier},{id:'supplier-2',name:'Другой поставщик',isActive:true}],lots:[],hasMore:false,receiptDocuments:true}});
    if(p==='/market/admin/sandbox/receiving/skus')return route.fulfill({json:{items:[otherSku].filter(row=>row.code.toLowerCase().includes(url.searchParams.get('q').toLowerCase()))}});
    if(p==='/market/admin/sandbox/counts/skus'){assert.equal(url.searchParams.get('warehouse'),point.id);return route.fulfill({json:{items:[{...otherSku,isActive:true}]}});}
    if(p==='/market/admin/sandbox/counts/'+point.id+'/'+otherSku.id&&req.method()==='GET')return route.fulfill({json:{
     stock:{id:'stock-other',onHand:8,reserved:2,version:'synthetic-v1'},counts:[],hasMore:false,
    }});
    if(p==='/market/admin/sandbox/counts'&&req.method()==='POST')throw Error('Scanning must not post a stock count');
    if(p==='/market/admin/sku-lookup'){
     const value=url.searchParams.get('value');
     if(value!==otherSku.code&&value!=='0123456789012')return route.fulfill({status:404,json:{message:'Товар не найден.'}});
     return route.fulfill({json:{product:{id:item.id,title:item.title,isActive:true},sku:{...otherSku,isActive:true}}});
    }
    if(p.startsWith('/market/admin/sandbox/receiving/documents/submitted/')){
     assert.equal(req.method(),'GET');
     const requestKey=p.split('/').pop();assert.equal(requestKey,calls[0].requestKey);lookups.push(requestKey);
     // A failed read or a response from an old backend is not permission to write.
     if(lookups.length===1)return route.fulfill({status:404,json:{message:'Endpoint unavailable'}});
     if(lookups.length===2)return route.fulfill({json:{requestKey,document:{...posted[0],totalCostMinor:'1'}}});
     return route.fulfill({json:{requestKey,document:posted[0]??null}});
    }
    if(p==='/market/admin/sandbox/receiving/documents'){
     if(req.method()==='GET')return route.fulfill({json:{items:posted,hasMore:false}});
     const body=req.postDataJSON();calls.push(body);
     if(rejectedOnRetry&&calls.length===2)return route.fulfill({status:404,json:{message:'unrecognized route'}});
     if(rejectedOnRetry&&calls.length===3)return route.fulfill({status:404,json:{code:'MARKET_RECEIPT_REJECTED',requestKey:body.requestKey,message:'Поставщик отключён.'}});
     if(!posted.length&&(!missingOnFirstPost||!lost))posted.push({id:'doc-1',warehouseId:body.warehouseId,supplierId:body.supplierId,currency:'RUB',totalCostMinor:String(body.lines.reduce((a,l)=>a+l.quantity*l.unitCostMinor,0)),batchCode:body.batchCode,receivedOn:body.receivedOn,lineCount:body.lines.length,
      totalQuantity:body.lines.reduce((a,b)=>a+b.quantity,0),warehouse:point,supplier,lines:body.lines.map((line,i)=>{const sku=[mainSku,otherSku][i];return {...line,lotId:'lot-'+i,code:sku.code,variant:sku.variant,title:'Футболка USD'};})});
     if(lost){lost=false;return route.abort('failed');}
     return route.fulfill({json:posted[0]});
    }
    return route.fulfill({json:[]});
   });
   const page=await ctx.newPage();page.setDefaultTimeout(20000);
   const errors=[];page.on('pageerror',error=>errors.push(String(error)));
   await page.goto(base+'/admin/market');
   await page.getByRole('button',{name:'Склад',exact:true}).waitFor();
   const cookies=page.getByRole('button',{name:'Только необходимые',exact:true});if(await cookies.isVisible())await cookies.click();
   if(real){
    await page.getByText('Рабочий склад',{exact:true}).waitFor();
    await page.getByText('Документы меняют фактические остатки. Витрина закрыта.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Оплаты',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Настройки витрины',exact:true}).count(),0);
   }
   await page.getByRole('button',{name:'Склад',exact:true}).click();
   await page.getByRole('button',{name:'Поставки',exact:true}).click();
   const form=page.getByRole('form',{name:'Новая приходная накладная'});
   await form.waitFor().catch(async error=>{console.error(await page.locator('body').innerText());throw error});
   await form.getByLabel('Поставщик',{exact:true}).selectOption(supplier.id);
   await form.getByLabel('Склад',{exact:true}).selectOption(point.id);
   await form.getByLabel('Номер накладной',{exact:true}).fill('USD-014');
   await form.getByLabel('Дата прихода',{exact:true}).fill('2026-12-20');
   await form.getByRole('combobox',{name:'Товар, строка 1'}).click();
   await page.getByRole('option',{name:/USD-TSHIRT-M/}).click();
   const row1=form.getByRole('group',{name:'Строка 1',exact:true});
   await row1.getByLabel('Количество').fill('3');
   await row1.getByLabel('Закупка').fill('12,51');
   await form.getByRole('button',{name:'Добавить товар'}).click();
   await form.getByRole('combobox',{name:'Товар, строка 2'}).fill('TSHIRT-L');
   await page.getByRole('option',{name:/USD-TSHIRT-L/}).click();
   const row2=form.getByRole('group',{name:'Строка 2',exact:true});
   await row2.getByLabel('Количество').fill('2');
   await row2.getByLabel('Закупка').fill('99,99');
   assert.match(await form.locator('footer').innerText(),/237,51|237[,.]51/);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'receipt must fit the viewport');
   await form.screenshot({path:join(out,'document-'+(real?'stock-':'')+browserEngine+'-'+width+'.png')});
   if(real){await form.locator('header').scrollIntoViewIfNeeded();await page.screenshot({path:join(out,'stock-desk-'+browserEngine+'-'+width+'.png')});}
   if(width===320){
    await page.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){
     if(k.includes('receipt:v1:')){Storage.prototype.setItem=original;throw new Error('test: storage unavailable')}
     return original.call(this,k,v);
    }});
    await form.getByRole('button',{name:'Провести накладную'}).click();
    await page.getByText('Накладная не отправлена.',{exact:false}).waitFor();assert.equal(calls.length,0);
   }
   await form.getByRole('button',{name:'Провести накладную'}).click();
   await page.getByText('Ответ склада не подтверждён.',{exact:false}).waitFor();
   if(width===430){
    user.id='another-admin';await page.reload();await form.waitFor();assert.equal(await page.getByRole('region',{name:'Сверка приходной накладной'}).count(),0);
    assert.equal(calls.length,1);assert.equal(lookups.length,0);user.id='fixture-admin';
   }
   inactiveSupplier=width===375;
   await page.reload();
   const panel=page.getByRole('region',{name:'Сверка приходной накладной'});
   await panel.getByText('Приходная накладная № USD-014',{exact:true}).waitFor();
   assert.equal(await form.count(),0,'no replacement receipt before reconciliation');
   assert.equal(calls.length,1);assert.equal(lookups.length,0,'reload does not send anything');
   if(inactiveSupplier){
    assert.equal(calls.length,1);inactiveSupplier=false;await page.reload();await panel.waitFor();
   }
   const check=panel.getByRole('button',{name:'Проверить накладную'});
   await check.click();
   await page.getByText('Не удалось сверить накладную.',{exact:false}).waitFor();
   assert.equal(calls.length,1);
   await check.click();
   await page.getByText('Состав ответа не совпал с накладной.',{exact:false}).waitFor();
   assert.equal(await panel.getByRole('button',{name:'Повторить отправку'}).count(),0);
   await panel.screenshot({path:join(out,'recover-'+(real?'stock-':'')+browserEngine+'-'+width+'.png')});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'recovery must fit the viewport');
   await check.click();
   if(missingOnFirstPost){
    const repeat=panel.getByRole('button',{name:'Повторить отправку'});
    await repeat.waitFor();assert.equal(calls.length,1,'absence does not trigger an automatic POST');
    await repeat.click();
    assert.deepEqual(calls[0],calls[1],'retry uses the original exact document and key');
    if(rejectedOnRetry){
     await panel.getByText('Склад отклонил повтор.',{exact:false}).waitFor();assert.equal(await form.count(),0);
     await check.click();await repeat.click();
     await page.getByText('Исправьте данные и проведите накладную снова.',{exact:false}).waitFor();
     assert.equal(await form.getByLabel('Номер накладной',{exact:true}).inputValue(),'USD-014');
     assert.equal(await form.getByLabel('Дата прихода',{exact:true}).inputValue(),'2026-12-20');
     assert.equal(await row2.getByLabel('Количество').inputValue(),'2');assert.equal(await row2.getByLabel('Закупка').inputValue(),'99,99');
     await form.getByLabel('Поставщик',{exact:true}).selectOption('supplier-2');
     await form.getByRole('button',{name:'Провести накладную'}).click();
     assert.deepEqual(calls[3],{...calls[0],supplierId:'supplier-2'});
    }
   }
   await page.getByText('Накладная № USD-014 проведена.',{exact:false}).waitFor();
   const expectedPosts=rejectedOnRetry?4:missingOnFirstPost?2:1;
   assert.equal(posted.length,1);assert.equal(calls.length,expectedPosts);assert.equal(lookups.length,rejectedOnRetry?5:3);
   assert.deepEqual(calls[0].lines,[{skuId:'sku-m',quantity:3,unitCostMinor:1251},{skuId:'sku-l',quantity:2,unitCostMinor:9999}]);
   const document=page.getByRole('region',{name:'Проведённые накладные'}).getByText('№ USD-014',{exact:true});
   await document.waitFor();assert.equal(await document.count(),1);
   await page.getByText('Состав накладной № USD-014',{exact:true}).click();
   await page.getByText('Белый · L · USD-TSHIRT-L',{exact:true}).waitFor();
   const scanner=page.getByRole('region',{name:'Сканирование товара',exact:true});
   const code=scanner.getByRole('textbox',{name:'Артикул или штрихкод',exact:true});
   await code.fill('0123456789012');
   await code.press('Enter');
   await scanner.getByText('Выбран товар: Футболка USD · Белый · L · USD-TSHIRT-L',{exact:true}).waitFor();
   await form.getByText('Артикул: USD-TSHIRT-L',{exact:true}).waitFor();
   assert.equal(await form.getByRole('group',{name:/^Строка /}).count(),1);
   await code.fill('USD-TSHIRT-L');
   await code.press('Enter');
   await scanner.getByText('Этот товар уже в накладной.',{exact:false}).waitFor();
   assert.equal(await form.getByRole('group',{name:/^Строка /}).count(),1);
   assert.equal(calls.length,expectedPosts,'scan and duplicate scan must not post a stock document');
   await page.getByRole('button',{name:'Инвентаризация',exact:true}).click();
   const counts=page.getByRole('region',{name:'Инвентаризация USD Market'});
   const countCode=counts.getByRole('textbox',{name:'Артикул или штрихкод',exact:true});
   await countCode.fill('USD-SKU:USD-TSHIRT-L');
   await countCode.press('Enter');
   await counts.getByText('Выбран товар: Футболка USD · Белый · L · USD-TSHIRT-L',{exact:true}).waitFor();
   const selection=counts.getByRole('form',{name:'Позиция для сверки'});
   assert.match(await selection.getByRole('combobox',{name:'Товар',exact:true}).inputValue(),/Белый · L · USD-TSHIRT-L/);
   await selection.getByRole('combobox',{name:real?'Склад':'Точка',exact:true}).selectOption(point.id);
   await selection.getByRole('button',{name:'Открыть сверку'}).click();
   const count=counts.getByRole('form',{name:'Сверка физического остатка'});
   await count.waitFor();
   assert.match(await count.locator('.usd-market-stock-summary dd').first().innerText(),/8/);
   assert.equal(await count.getByRole('button',{name:'Подтвердить сверку'}).isDisabled(),true);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'stock scanner and result must fit the viewport');
   await page.getByRole('button',{name:'Остатки',exact:true}).click();
   const stockCode=page.getByRole('region',{name:'Сканирование товара',exact:true}).getByRole('textbox',{name:'Артикул или штрихкод',exact:true});
   await stockCode.fill('USD:USD-TSHIRT-L');
   await stockCode.press('Enter');
   const stockForm=page.getByRole('form',{name:real?'Остатки товара':'Движение товара'});
   await stockForm.getByLabel('Вариант товара',{exact:true}).locator('option[value="sku-l"]').waitFor({state:'attached'});
   assert.equal(await stockForm.getByLabel('Вариант товара',{exact:true}).inputValue(),'sku-l');
   assert.equal(await stockCode.evaluate(node=>document.activeElement===node),true,'catalog reload must keep the stock scanner focused');
   await stockForm.getByLabel(real?'Склад':'Точка получения',{exact:true}).selectOption(point.id);
   await stockForm.getByText('На складе: 8 · В резерве: 2 · Доступно: 6',{exact:true}).waitFor();
   if(real){assert.equal(await stockForm.getByRole('button',{name:'Записать движение'}).count(),0);await page.getByRole('button',{name:'Склады',exact:true}).click();await page.getByRole('button',{name:'Добавить склад'}).waitFor();}
   assert.deepEqual(errors,[]);
   console.log(real?'stock':'sandbox',browserEngine,width,'one posted receipt; read-only status checks:',lookups.length,'writes:',calls.length,'scanning and inventory navigation passed');
  }finally{await ctx.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
