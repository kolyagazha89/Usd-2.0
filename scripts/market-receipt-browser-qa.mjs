// Real built UI on loopback; the only API responses are synthetic. No external requests.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const browserEngine=process.env.USD_BROWSER_ENGINE||'chromium';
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
  const posted=[],calls=[];let lost=true;
  const ctx=await browser.newContext({viewport:{width,height:920},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});
  try{
   await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname;
    if(url.origin===base)return route.continue();
    if(!isCandidateApiRequest(url))return route.abort();
    if(p==='/auth/refresh')return route.fulfill({json:{user,accessToken:'fixed-synthetic-token'}});
    if(p==='/auth/me')return route.fulfill({json:user});
    if(p==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
    if(p==='/market/status')return route.fulfill({json:{enabled:true,sandbox:true,offline:false,storefrontOpen:false}});
    if(p==='/market/admin')return route.fulfill({json:{products:[item],points:[point],hasMore:false}});
    if(p==='/market/admin/sandbox/receiving')return route.fulfill({json:{suppliers:[supplier],lots:[],hasMore:false,receiptDocuments:true}});
    if(p==='/market/admin/sandbox/receiving/skus')return route.fulfill({json:{items:[otherSku].filter(row=>row.code.toLowerCase().includes(url.searchParams.get('q').toLowerCase()))}});
    if(p==='/market/admin/sandbox/receiving/documents'){
     if(req.method()==='GET')return route.fulfill({json:{items:posted,hasMore:false}});
     const body=req.postDataJSON();calls.push(body);
     if(!posted.length)posted.push({id:'doc-1',batchCode:body.batchCode,receivedOn:body.receivedOn,lineCount:body.lines.length,
      totalQuantity:body.lines.reduce((a,b)=>a+b.quantity,0),warehouse:point,supplier,lines:body.lines.map((line,i)=>{const sku=[mainSku,otherSku][i];return {...line,lotId:'lot-'+i,code:sku.code,variant:sku.variant,title:'Футболка USD'};})});
     if(lost){lost=false;return route.abort('failed');}
     return route.fulfill({json:posted[0]});
    }
    return route.fulfill({json:[]});
   });
   const page=await ctx.newPage();page.setDefaultTimeout(7500);
   const errors=[];page.on('pageerror',error=>errors.push(String(error)));
   await page.goto(base+'/admin/market');
   const cookies=page.getByRole('button',{name:'Только необходимые',exact:true});if(await cookies.isVisible())await cookies.click();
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
   await form.screenshot({path:join(out,'document-'+width+'.png')});
   await form.getByRole('button',{name:'Провести накладную'}).click();
   await form.getByText('Ответ склада не получен.',{exact:false}).waitFor();
   assert.equal(await row2.getByLabel('Количество').isDisabled(),true);
   await form.getByRole('button',{name:'Проверить накладную'}).click();
   await form.getByText('Накладная № USD-014 проведена.',{exact:false}).waitFor();
   assert.equal(posted.length,1);assert.equal(calls.length,2);
   assert.deepEqual(calls[0],calls[1],'lost response must replay exactly the same document key and rows');
   assert.deepEqual(calls[0].lines,[{skuId:'sku-m',quantity:3,unitCostMinor:1251},{skuId:'sku-l',quantity:2,unitCostMinor:9999}]);
   const document=page.getByRole('region',{name:'Проведённые накладные'}).getByText('№ USD-014',{exact:true});
   await document.waitFor();assert.equal(await document.count(),1);
   await page.getByText('Состав накладной № USD-014',{exact:true}).click();
   await page.getByText('Белый · L · USD-TSHIRT-L',{exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(width,'multi-row receipt, remote SKU search and retry verified');
  }finally{await ctx.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
