// Built admin UI; only synthetic authentication/catalog responses, no server writes.
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const require=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const {chromium,webkit}=require('playwright');
const root=resolve('frontend/dist'),out=resolve(process.env.USD_QA_OUTPUT??'candidate-market-labels');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{let body,type;try{body=await readFile(file);type=mime[extname(file)]}catch{body=await readFile(join(root,'index.html'));type=mime['.html']}
 res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body)}catch{res.writeHead(500).end()}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const host='http://127.0.0.1:'+server.address().port;
const kind=process.env.USD_QA_ENGINE==='webkit'?'webkit':'chromium';
const browser=await (kind==='webkit'?webkit:chromium).launch(getBrowserLaunchOptions());
const skus=[['m','USD-CM123456-001','M',null],['l','CAP-L','L','4006381333931'],['xl','Z'+'X'.repeat(63),'XL',null],['s','A','S',null]];
const ean='4006381333931';
try{
 for(const width of (process.env.USD_QA_WIDTHS??'320,375,390,430,768,1024,1440,1920').split(',').map(Number)){
  const variants=skus.map(([id,code,size,barcode])=>({id,code,size,color:'Чёрный',variant:'Чёрный · '+size,barcode,isActive:true,inventory:[],priceMinor:165000}));
  const product={id:'p1',title:'Футболка USD',category:'CLOTHING',description:'',isActive:true};
  const writes=[],errors=[],lookups=[],ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'}),a=await ctx.newPage();
  a.on('pageerror',e=>errors.push(String(e)));
  const user={id:'fixture-admin',role:'ADMIN',email:'qa@example.invalid',participantId:null};
  await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url()),p=u.pathname;
   if(u.origin===host)return r.continue();
   if(!isCandidateApiRequest(u))return r.abort();
   if(p==='/auth/refresh')return r.fulfill({json:{user,accessToken:'fixed-synthetic-token'}});
   if(p==='/auth/me')return r.fulfill({json:user});
   if(r.request().method()!=='GET')writes.push(r.request().method()+' '+p);
   if(p==='/site-settings/public')return r.fulfill({json:{settings:{features:{marketPilot:true,marketSandbox:true}}}});
   if(p==='/market/status')return r.fulfill({json:{enabled:true,sandbox:true,offline:false,storefrontOpen:true}});
   if(p==='/market/admin')return r.fulfill({json:{products:[{...product,variants}],points:[],hasMore:false}});
   if(p==='/market/admin/sku-lookup'){
    const kind=u.searchParams.get('kind'),value=u.searchParams.get('value');
    lookups.push({kind,value});
    const sku=variants.find(row=>kind==='sku'?row.code===value:kind==='barcode'&&row.barcode===value);
    return sku?r.fulfill({json:{product,sku}}):r.fulfill({status:404,json:{message:'Не найдено'}});
   }
   return r.fulfill({json:[]});
  });
  await a.goto(host+'/admin/market?tab=labels');await a.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:1500}).catch(()=>{});
  const form=a.getByRole('form',{name:'Параметры этикетки'}),sel=form.getByLabel('Вариант для этикетки'),qty=form.getByLabel('Число копий'),print=form.getByRole('button',{name:'Печать этикеток',exact:true});
  assert.equal(await print.isDisabled(),true);
  await sel.selectOption('m');await qty.fill('2');assert.equal(await form.getByRole('img',{name:'Внутренний штрихкод USD:USD-CM123456-001'}).count(),1);
  await form.getByRole('button',{name:'Добавить ещё вариант'}).click();await sel.selectOption('l');
  const printed=form.getByRole('img',{name:'Внутренний штрихкод USD:CAP-L',exact:true});
  await printed.waitFor();
  // Save the data of the sticker printed before the supplier moves its EAN.
  const preprinted=(await printed.getAttribute('aria-label')).replace('Внутренний штрихкод ','');
  assert.equal(preprinted,'USD:CAP-L');
  assert.equal(await form.getByRole('img',{name:'Штрихкод EAN-13 '+ean,exact:true}).count(),0);
  await form.getByRole('radio',{name:'EAN-13 производителя',exact:true}).check();
  await form.getByRole('img',{name:'Штрихкод EAN-13 '+ean,exact:true}).waitFor();
  assert.equal(await a.locator('.usd-market-label-paper svg').count(),1,'manufacturer print excludes the saved warehouse run');
  await form.getByRole('button',{name:'Печать EAN-13',exact:true}).waitFor();
  if(kind==='chromium'&&width===390)await a.pdf({path:join(out,'manufacturer.pdf'),preferCSSPageSize:true,printBackground:true});
  await sel.selectOption('m');
  await form.getByText('У этого варианта нет действительного EAN-13.',{exact:false}).waitFor();
  assert.equal(await form.getByRole('button',{name:'Печать EAN-13',exact:true}).isDisabled(),true);
  assert.equal(await a.locator('.usd-market-label-paper').count(),0,'no fallback to stock code in manufacturer mode');
  await sel.selectOption('l');
  await form.getByRole('radio',{name:'Складской USD',exact:true}).check();
  await printed.waitFor();
  await form.getByRole('button',{name:'Добавить ещё вариант'}).click();await sel.selectOption('xl');
  await form.getByText('Складской QR:',{exact:false}).waitFor();
  assert.equal(await a.locator('.usd-market-label-paper svg').count(),4);await qty.fill('24');assert.equal(await print.isDisabled(),true);
  await qty.fill('1');await a.evaluate(()=>window.print=()=>document.body.dataset.printed='ok');await print.click();assert.equal(await a.locator('body').getAttribute('data-printed'),'ok');
  assert.equal(await a.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
  if(width===390||width===1440){
   if(kind==='chromium'&&width===390)await a.pdf({path:join(out,'a4.pdf'),preferCSSPageSize:true,printBackground:true});
   const card=form.getByRole('region',{name:'Предпросмотр этикетки'});
   // Strictly geometry: with print media the backend cannot be reached and only the paper is visible.
   await a.emulateMedia({media:'print'});assert.equal(await form.isVisible(),false);assert.equal(await a.locator('.usd-market-label-paper').isVisible(),true);await a.emulateMedia({media:'screen'});
   await sel.selectOption('s');await form.getByLabel('Рулон 58 × 40 мм').check();await form.getByRole('img',{name:'Внутренний штрихкод USD:A'}).waitFor();
   if(kind==='chromium'&&width===390){await a.emulateMedia({media:'print'});await a.pdf({path:join(out,'roll.pdf'),preferCSSPageSize:true,printBackground:true});await a.emulateMedia({media:'screen'})}
   await form.getByLabel('Рулон 80 × 40 мм').check();
   assert.equal(await a.locator('.market-print-paper--wide svg[aria-label="Внутренний штрихкод USD:USD-CM123456-001"]').count(),2);
   if(kind==='chromium'&&width===390){await a.emulateMedia({media:'print'});await a.pdf({path:join(out,'wide.pdf'),preferCSSPageSize:true,printBackground:true});await a.emulateMedia({media:'screen'})}
   await card.scrollIntoViewIfNeeded();await form.screenshot({path:join(out,'labels-'+kind+'-'+width+'.png')});
  }
  await form.getByRole('button',{name:'Убрать из тиража: CAP-L'}).click();assert.equal(await a.locator('.usd-market-label-paper svg').count(),3);
  if(width===390||width===1440){
   variants.find(row=>row.id==='l').barcode=null;
   variants.find(row=>row.id==='m').barcode=ean;
   await a.goto(host+'/admin/market?tab=stock');
   const scan=a.getByRole('region',{name:'Сканирование товара',exact:true}).getByRole('textbox',{name:'Артикул или штрихкод',exact:true});
   const stockSku=a.getByRole('form',{name:'Движение товара',exact:true}).getByLabel('Вариант товара',{exact:true});
   await scan.fill(preprinted);await scan.press('Enter');
   await a.getByText('Выбран товар: Футболка USD · Чёрный · L · CAP-L',{exact:true}).waitFor();
   assert.equal(await stockSku.inputValue(),'l');
   assert.deepEqual(lookups,[{kind:'sku',value:'CAP-L'}]);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);await ctx.close();
  console.log(kind+' '+width+': permanent stock labels, isolated manufacturer reprints, preserved queue and no stock writes');

 }
} finally{await browser.close();await new Promise(ok=>server.close(ok))}
