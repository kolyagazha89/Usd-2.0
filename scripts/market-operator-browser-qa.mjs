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
const root=resolve('frontend/dist'),out=resolve('candidate-market-operator');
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
  const user={id:'fixture-admin',role:'ADMIN',email:'synthetic@example.invalid',participantId:null};
  const item={id:'test-shirt',title:'Тестовая футболка USD',description:'Синтетический товар',category:'CLOTHING',isActive:false,variants:[]};
  const point={id:'stock-point',name:'Учебный склад',isActive:true,pickupNote:''};
  const supplier={id:'supplier',name:'Учебный поставщик',isActive:true};
  const lots=[],variantPayloads=[],receiptPayloads=[];
  let created=false;
  const orderId='d832d2f3-9a7e-473f-9120-2676c9c776ad';
  let issuedAt=null,ackLost=false,networkRestored=false,issueWrites=0;
  const ctx=await browser.newContext({viewport:{width,height:920},reducedMotion:'reduce',serviceWorkers:'block'});
  await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname;
   if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   if(p==='/auth/refresh')return route.fulfill({json:{user,accessToken:'fixed-synthetic-token'}});
   if(p==='/auth/me')return route.fulfill({json:user});
   if(p==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
   if(p==='/market/status')return route.fulfill({json:{enabled:true,sandbox:true,offline:false,storefrontOpen:true}});
   if(req.method()==='POST'&&p==='/market/admin/products'){
    assert.equal(req.postDataJSON().isActive,false);
    assert.equal(req.postDataJSON().title,item.title);
    created=true;return route.fulfill({json:{id:item.id}});
   }
   if(p==='/market/admin'){
    const focus=url.searchParams.get('product');
    const other={id:'other',title:'Другой товар',description:'Не относится к партии',category:'CLOTHING',isActive:true,variants:[]};
    return route.fulfill({json:{products:focus===item.id?(created?[item]:[]):[other,...created?[item]:[]],points:[point],hasMore:false}});
   }
   if(p.endsWith('/size-run/preview')){
    const run=req.postDataJSON();
    assert.deepEqual(run,{prefix:'USD-TSHIRT',color:'Чёрный',sizes:['S','M','L'],priceMinor:180000});
    const items=run.sizes.map(size=>({action:'create',row:{code:'USD-TSHIRT-'+size,variant:'Чёрный · '+size,size,color:run.color,priceMinor:180000}}));
    variantPayloads.push(run);
    return route.fulfill({json:{items,summary:{create:3,update:0,unchanged:0,conflicts:0},revision:'a'.repeat(64)}});
   }
   if(p.endsWith('/size-run')){
    assert.deepEqual(req.postDataJSON(),{...variantPayloads.at(-1),revision:'a'.repeat(64)});
    item.variants=['S','M','L'].map(size=>({id:'sku-'+size,code:'USD-TSHIRT-'+size,variant:'Чёрный · '+size,color:'Чёрный',size,priceMinor:180000,isActive:true,inventory:[]}));
    return route.fulfill({json:{summary:{create:3,update:0}}});
   }
   if(p==='/market/admin/sandbox/order-board')return route.fulfill({json:{total:1,hasMore:false,events:[],eventSummary:null,items:[{
    id:orderId,providerOrder:false,cdekOrder:false,warehouse:point.name,createdAt:'2026-12-14T06:00:00Z',state:'TEST_PAID',grossMinor:180000,expiresAt:null,
    method:'EVENT',pointLabel:'Учебный этап',fulfillment:{status:'AT_POINT',handed:0,total:1},returns:{pending:0,posted:0,denied:0},
    items:[{id:'item',title:item.title,variant:'Чёрный · M',quantity:1,issuedQuantity:0}],
   }]}});
   if(p==='/market/admin/sandbox/issue/'+orderId){
    if(req.method()==='POST'){
     issueWrites++;assert.equal(req.postDataJSON().confirmed,true);issuedAt='2026-12-14T06:10:00Z';ackLost=true;
     return route.abort('failed');
    }
    if(ackLost&&!networkRestored)return route.abort('failed');
    return route.fulfill({json:{eligible:!issuedAt,issuedAt,location:'Учебный этап',method:'EVENT',
     items:[{id:'item',title:item.title,variant:'Чёрный · M',quantity:1,issuedQuantity:issuedAt?1:0}]}});
   }
   if(p==='/market/admin/sandbox/receiving'){
    if(req.method()==='POST'){
     const receipt=req.postDataJSON();receiptPayloads.push(receipt);
     const sku=item.variants.find(row=>row.id===receipt.skuId);
     const lot={id:'lot-'+lots.length,batchCode:receipt.batchCode,quantity:receipt.quantity,unitCostMinor:receipt.unitCostMinor,
      receivedOn:receipt.receivedOn,sku:{...sku,product:{title:item.title}},warehouse:point,supplier};
     lots.unshift(lot);return route.fulfill({json:lot});
    }
    return route.fulfill({json:{suppliers:[supplier],lots,hasMore:false}});
   }
   return route.fulfill({json:[]});
  });
  const a=await ctx.newPage();
  a.setDefaultTimeout(15000);
  await a.goto(base+'/admin/market');
  await a.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:1500}).catch(()=>{});
  await a.getByRole('button',{name:'Добавить товар',exact:true}).click();
  await a.getByRole('textbox',{name:'Название товара'}).fill(item.title);
  await a.getByRole('button',{name:'Сохранить',exact:true}).click();
  await a.getByText('Карточка готова. Теперь добавьте размеры и фото.').waitFor();
  assert.equal(await a.getByRole('heading',{name:'Другой товар',exact:true}).count(),0);
  await a.getByRole('button',{name:'Добавить размеры'}).click();
  const bulk=a.getByRole('form',{name:'Добавить несколько вариантов'});
  await bulk.getByText('Свой префикс артикулов',{exact:true}).click();
  await bulk.getByRole('textbox',{name:'Префикс артикулов'}).fill('USD-TSHIRT');
  await bulk.getByRole('textbox',{name:'Размеры'}).fill('S, M, L');
  await bulk.getByRole('textbox',{name:'Цвет'}).fill('Чёрный');
  await bulk.getByRole('textbox',{name:'Цена за штуку, ₽'}).fill('1800');
  await bulk.getByRole('button',{name:'Проверить варианты'}).click();
  await bulk.getByRole('heading',{name:'Проверьте варианты'}).waitFor();
  assert.equal(await bulk.getByText(/Будет добавлен/).count(),3);
  assert.equal((await new AxeBuilder({page:a}).include('.usd-market-admin').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations.length,0);
  if(width!==320){await a.evaluate(()=>scrollTo(0,0));await a.screenshot({path:join(out,'VARIANTS-'+width+'.png'),fullPage:true});}
  await bulk.getByRole('button',{name:'Добавить варианты',exact:true}).click();
  await a.getByText('Вариантов добавлено: 3.').waitFor();
  await a.getByRole('form',{name:'Цвет · Чёрный'}).getByLabel('Фото этого цвета').waitFor();
  await a.locator('summary[aria-label="Действия: USD-TSHIRT-M"]').click();
  await a.getByRole('button',{name:'Остатки: USD-TSHIRT-M',exact:true}).click();
  const adjustForm=a.getByRole('form',{name:'Движение товара'});
  const selectedSku=adjustForm.getByLabel('Вариант товара');
  await selectedSku.waitFor();
  assert.equal(await selectedSku.inputValue(),'sku-M');
  assert.deepEqual(await selectedSku.locator('option:not([value=""])').evaluateAll(nodes=>nodes.map(node=>node.value)),['sku-S','sku-M','sku-L']);
  await a.getByRole('button',{name:'Каталог',exact:true}).click();
  assert.equal(await a.getByRole('heading',{name:'Другой товар',exact:true}).count(),0);
  await a.locator('summary[aria-label="Действия: USD-TSHIRT-M"]').click();
  await a.getByRole('button',{name:'Принять поставку: Чёрный · M',exact:true}).click();
  const receiving=a.getByRole('form',{name:'Приход новой партии'});
  const sku=receiving.getByLabel('Товар',{exact:true});
  await sku.waitFor();assert.equal(await sku.inputValue(),'sku-M');
  await receiving.getByLabel('Поставщик',{exact:true}).selectOption(supplier.id);
  await receiving.getByLabel('Склад',{exact:true}).selectOption(point.id);
  await receiving.getByLabel('Код партии',{exact:true}).fill('SHIRT-LOT');
  await receiving.getByLabel('Дата прихода',{exact:true}).fill('2026-12-14');
  await receiving.getByLabel('Количество',{exact:true}).fill('6');
  await receiving.getByLabel('Закупка за штуку, ₽',{exact:true}).fill('730');
  await receiving.getByRole('button',{name:'Записать тестовый приход'}).click();
  await a.getByRole('button',{name:'Ещё вариант этой партии'}).click();
  assert.equal(await sku.inputValue(),'');
  assert.equal(await receiving.getByLabel('Количество',{exact:true}).inputValue(),'');
  assert.equal(await receiving.getByLabel('Код партии',{exact:true}).inputValue(),'SHIRT-LOT');
  assert.equal(await receiving.getByLabel('Склад',{exact:true}).inputValue(),point.id);
  assert.equal(await receiving.getByLabel('Поставщик',{exact:true}).inputValue(),supplier.id);
  assert.equal(await receiving.getByLabel('Дата прихода',{exact:true}).inputValue(),'2026-12-14');
  await sku.selectOption('sku-L');
  await receiving.getByLabel('Количество',{exact:true}).fill('3');
  await receiving.getByRole('button',{name:'Записать тестовый приход'}).click();
  await a.getByText('Тестовый приход записан. Остаток обновлён один раз.').waitFor();
  assert.deepEqual(receiptPayloads.map(x=>[x.skuId,x.quantity,x.batchCode]),[['sku-M',6,'SHIRT-LOT'],['sku-L',3,'SHIRT-LOT']]);
  assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
  assert.equal((await new AxeBuilder({page:a}).include('.usd-market-admin').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations.length,0);
  if(width!==320){await a.evaluate(()=>scrollTo(0,0));await a.screenshot({path:join(out,'RECEIVING-'+width+'.png'),fullPage:true});}
  await a.getByRole('button',{name:'Получение',exact:true}).click();
  await a.getByRole('button',{name:'Заказы',exact:true}).click();
  await a.getByRole('button',{name:'Открыть в выдаче',exact:true}).click();
  const issue=a.getByRole('region',{name:'Тестовая выдача',exact:true});
  await issue.getByRole('heading',{name:/Выдача на этапе/}).waitFor();
  await issue.getByRole('textbox',{name:'PIN заказа',exact:true}).fill('1234567890');
  await issue.getByRole('button',{name:'Подтвердить тестовую выдачу'}).click();
  await issue.getByText('Не удалось сверить выдачу.',{exact:false}).waitFor();
  assert.equal(await issue.getByRole('button',{name:'Подтвердить тестовую выдачу'}).isDisabled(),true);
  assert.equal(issueWrites,1);
  networkRestored=true;
  await issue.getByRole('button',{name:'Сверить заказ',exact:true}).click();
  await issue.getByText('Тестовый заказ уже выдан',{exact:false}).waitFor();
  assert.equal(issueWrites,1);
  if(width!==320){await a.evaluate(()=>scrollTo(0,0));await a.screenshot({path:join(out,'ISSUED-'+width+'.png'),fullPage:true});}
  await ctx.close();
  console.log(width+': hidden product creation, focused card, 3 sizes, exact prefilled size, reused batch fields with fresh quantity, stage handoff restored after lost response without repeating write; scoped WCAG passed');
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
