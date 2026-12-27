// Production frontend bundle on loopback with synthetic catalogue and no external network.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const root=resolve('frontend/dist');
const out=process.env.USD_QA_ARTIFACTS&&resolve(process.env.USD_QA_ARTIFACTS);
if(out)await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{
  let body,type;
  try{body=await readFile(file);type=mime[extname(file)]}
  catch{body=await readFile(join(root,'index.html'));type=mime['.html']}
  res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const kind=process.env.USD_BROWSER_ENGINE??'chromium';
assert.ok(['chromium','webkit'].includes(kind));
const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const browser=await load('playwright')[kind].launch(getBrowserLaunchOptions());
const {AxeBuilder}=load('@axe-core/playwright');
try{
 for(const width of getCandidateQaOptions().widths){
  const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
  const user={id:'fixture-admin',role:'ADMIN',email:'synthetic@example.invalid',participantId:null};
  const point={id:'warehouse-1',name:'Основной склад',isActive:true,pickupNote:''};
  const selected={id:'p-20',title:'Футболка USD · архивная коллекция',description:'Действующее описание',category:'CLOTHING',isActive:true,
   variants:[{id:'sku-m',code:'USD-001-M',variant:'Чёрный · M',color:'Чёрный',size:'M',barcode:null,priceMinor:180000,isActive:true,
    inventory:[{id:'qty-1',warehouseId:point.id,onHand:10,reserved:2}]}]};
  const products=Array.from({length:19},(_,i)=>({id:'p-'+i,title:'Учебный товар '+(i+1),description:'',category:'CLOTHING',isActive:false,variants:[]}));
  let readMode='normal',writes=0,unexpected=[];
  await ctx.route('**/*',async r=>{
   const req=r.request(),url=new URL(req.url()),p=url.pathname;
   if(url.origin===base)return r.continue();
   if(!isCandidateApiRequest(url)){unexpected.push(url.origin);return r.abort()}
   if(p==='/auth/refresh')return r.fulfill({json:{user,accessToken:'fixed-synthetic-token'}});
   if(p==='/auth/me')return r.fulfill({json:user});
   if(p==='/site-settings/public')return r.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true}}}});
   if(p==='/market/status')return r.fulfill({json:{enabled:true,sandbox:false,stockOperations:true,storefrontOpen:false}});
   if(req.method()!=='GET'){writes++;return r.fulfill({status:500,json:{message:'Unexpected write'}})}
   if(p==='/market/admin'){
    if(readMode==='failed')return r.fulfill({status:503,json:{message:'Тестовый сбой'}});
    if(readMode==='empty')return r.fulfill({json:{products:[],points:[point],hasMore:false}});
    const product=url.searchParams.get('product'),all=[...products,selected];
    return r.fulfill({json:{products:product?all.filter(row=>row.id===product):all,points:[point],hasMore:false}});
   }
   return r.fulfill({json:[]});
  });
  const a=await ctx.newPage();a.setDefaultTimeout(7500);
  const admin=a.locator('.usd-market-admin'),primary=()=>admin.locator('.primary-button:visible').allTextContents();
  const screenshot=async suffix=>{if(out)await a.screenshot({path:join(out,kind+'-'+width+'-'+suffix+'.png')})};
  const noOverflow=async()=>assert.equal(await a.evaluate(()=>document.documentElement.scrollWidth),width);
  const axes=async()=>{if(getCandidateQaOptions().axe)assert.deepEqual((await new AxeBuilder({page:a}).include('.usd-market-admin').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations.map(v=>v.id),[])};
  let dialogs=0;
  a.on('dialog',async dialog=>{dialogs++;await dialog.dismiss()});
  await a.goto(base+'/admin/market');
  await admin.getByRole('button',{name:'Добавить товар',exact:true}).waitFor();
  const consent=a.getByRole('button',{name:'Только необходимые',exact:true});
  if(await consent.isVisible())await consent.click();
  assert.deepEqual(await primary(),['Добавить товар']);
  assert.equal(await admin.getByText('Рабочий склад',{exact:true}).count(),1);
  assert.equal(await admin.getByRole('button',{name:'Изменить товар',exact:true}).count(),0);
  assert.equal(await admin.getByRole('button',{name:'Открыть товар:',exact:false}).count(),20);
  await noOverflow();await axes();await screenshot('01-catalog');
  await admin.getByRole('button',{name:'Добавить товар',exact:true}).click();
  await admin.getByRole('textbox',{name:'Название товара'}).fill('Новая тестовая позиция');
  await admin.getByRole('button',{name:'Склад',exact:true}).click();
  await admin.getByRole('button',{name:'Каталог',exact:true}).click();
  assert.equal(await admin.getByRole('textbox',{name:'Название товара'}).inputValue(),'Новая тестовая позиция');
  await admin.getByRole('button',{name:'Отмена',exact:true}).click();
  const row=admin.getByRole('button',{name:'Открыть товар: '+selected.title,exact:true});
  await row.click();
  const h=admin.getByRole('heading',{name:selected.title,exact:true});
  assert.equal(await h.evaluate(el=>document.activeElement===el),true);
  assert.deepEqual(await primary(),['Добавить размеры']);
  assert.equal(await admin.getByRole('button',{name:'Остатки: USD-001-M',exact:true}).count(),0);
  await noOverflow();await axes();await screenshot('02-product');
  await admin.locator('summary[aria-label="Действия: USD-001-M"]').click();
  await admin.getByRole('button',{name:'Остатки: USD-001-M',exact:true}).waitFor();
  await admin.getByRole('button',{name:'Этикетка: USD-001-M',exact:true}).waitFor();
  await admin.getByRole('button',{name:'Принять поставку: Чёрный · M',exact:true}).waitFor();
  await admin.getByRole('button',{name:'Изменить товар',exact:true}).click();
  const field=admin.getByRole('textbox',{name:'Название товара'});
  assert.equal(await field.evaluate(e=>document.activeElement===e&&e.getBoundingClientRect().top>=0&&e.getBoundingClientRect().bottom<=innerHeight),true);
  assert.deepEqual(await primary(),['Сохранить']);
  await field.fill('Сохранить ввод при смене вкладки');
  await admin.getByRole('textbox',{name:'Описание'}).fill('Данные находятся только в форме');
  await screenshot('03-editor');
  await admin.getByRole('button',{name:'Склад',exact:true}).click();
  await admin.getByRole('button',{name:'Склады',exact:true}).click(); // reloads catalogue from focused to all
  await admin.getByRole('heading',{name:point.name,exact:true}).waitFor();
  await admin.getByRole('button',{name:'Вернуться к редактированию',exact:true}).click();
  await field.waitFor();
  assert.equal(await field.inputValue(),'Сохранить ввод при смене вкладки');
  assert.equal(await admin.getByRole('textbox',{name:'Описание'}).inputValue(),'Данные находятся только в форме');
  // Historic links are read by popstate as elsewhere in the portal.
  await a.evaluate(()=>{history.pushState(null,'','?tab=stock');history.pushState(null,'','/admin/market')});
  await a.goBack();
  await admin.getByRole('heading',{name:'Остатки товара'}).waitFor();
  await a.goForward();
  await field.waitFor();
  assert.equal(await field.inputValue(),'Сохранить ввод при смене вкладки');
  await admin.getByRole('button',{name:'Отмена',exact:true}).click();
  assert.equal(await field.count(),0);
  assert.equal(dialogs,0);
  await admin.getByRole('button',{name:'Склад',exact:true}).click();
  await noOverflow();await screenshot('04-stock');
  readMode='failed';
  await a.reload();
  await admin.getByRole('alert').getByText('Управление магазином недоступно.',{exact:false}).waitFor();
  readMode='empty';
  await admin.getByRole('button',{name:'Повторить',exact:true}).click();
  await admin.getByRole('button',{name:'Каталог',exact:true}).click();
  await admin.getByText('Товаров пока нет.',{exact:true}).waitFor();
  await noOverflow();
  assert.equal(writes,0);assert.deepEqual(unexpected,[]);
  await ctx.close();
  console.log(kind+' '+width+': navigation hierarchy, 20-item deep edit, actual focus, 3 SKU shortcuts, draft after new catalogue request + back/forward, no writes, retry + empty');
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
