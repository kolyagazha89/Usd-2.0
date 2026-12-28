// Run only on a local built UI: application data and transport are synthetic.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const root=resolve('frontend/dist'),artifacts=process.env.USD_QA_ARTIFACTS&&resolve(process.env.USD_QA_ARTIFACTS);
if(artifacts)await mkdir(artifacts,{recursive:true});
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+sep))return res.writeHead(403).end();
 try{
  let body,type;
  try{body=await readFile(file);type=MIME[extname(file)]}catch{body=await readFile(join(root,'index.html'));type=MIME['.html']}
  res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const kind=process.env.USD_BROWSER_ENGINE??'chromium';
assert.ok(['chromium','webkit'].includes(kind));
const tooling=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const browser=await tooling('playwright')[kind].launch(getBrowserLaunchOptions());
const endpoint='/market/admin/stock/writeoffs';
const user={id:'fixture-operator',role:'ADMIN',email:'qa@example.invalid',participantId:null};
const points=[{id:'warehouse-a',name:'Основной склад',isActive:true,pickupNote:''},{id:'warehouse-b',name:'Резервный склад',isActive:true,pickupNote:''}];
const skus=[{id:'sku-outside-catalog-page',title:'Футболка USD',variant:'Чёрный · M',code:'USD-001-M',available:4},
 {id:'sku-outside-catalog-page-2',title:'Футболка USD',variant:'Чёрный · L',code:'USD-001-L',available:2}];
try {
 for(const width of getCandidateQaOptions().widths){
  const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  let writes=[],reads=[],committed=null,acceptNext=true,failMode='commit';
  await ctx.route('**/*',async r=>{
   const url=new URL(r.request().url()),p=url.pathname;
   if(url.origin===base)return r.continue();
   if(!isCandidateApiRequest(url))return r.abort();
   if(p==='/auth/refresh')return r.fulfill({json:{user,accessToken:'fixed-synthetic-token'}});
   if(p==='/auth/me')return r.fulfill({json:user});
   if(p==='/site-settings/public')return r.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true}}}});
   if(p==='/market/status')return r.fulfill({json:{enabled:true,sandbox:false,stockOperations:true,storefrontOpen:false}});
   if(p==='/market/admin')return r.fulfill({json:{products:[],points,hasMore:false}});
   if(p===endpoint+'/skus')return r.fulfill({json:{items:url.searchParams.get('warehouse')===points[0].id?skus:[]}});
   if(p===endpoint&&r.request().method()==='POST'){
    const request=r.request().postDataJSON();writes.push(request);
    const doc={id:'doc-qa-2026',warehouseId:request.warehouseId,warehouseName:points[0].name,actorLabel:'Дарья',reason:request.reason,
     createdAt:'2026-12-25T18:00:00Z',totalUnits:request.lines.reduce((a,l)=>a+l.quantity,0),
     lines:request.lines.map((l,i)=>{const sku=skus.find(s=>s.id===l.skuId);return {...l,skuCode:sku.code,title:sku.title,variant:sku.variant,
      movementId:'mov-'+i,onHandAfter:sku.available-l.quantity,reservedAfter:0}})};
    if(acceptNext){acceptNext=false;if(failMode==='commit')committed={requestKey:request.requestKey,document:doc};return r.abort('failed')}
    committed={requestKey:request.requestKey,document:doc};return r.fulfill({json:doc});
   }
   if(p.startsWith(endpoint+'/submitted/')){
    const requestKey=p.split('/').at(-1);reads.push(requestKey);
    return r.fulfill({json:committed?.requestKey===requestKey?committed:{requestKey,document:null}});
   }
   if(p===endpoint)return r.fulfill({json:{items:committed?[committed.document]:[],hasMore:false}});
   if(committed&&p===`${endpoint}/${committed.document.id}`)return r.fulfill({json:committed.document});
   return r.fulfill({json:[]});
  });
  const page=await ctx.newPage();page.setDefaultTimeout(7500);
  await page.goto(base+'/admin/market?tab=writeoffs');
  await page.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:1500}).catch(()=>{});
  const start=()=>page.getByRole('button',{name:'Новое списание',exact:true}).click();
  const before=async()=>{
   await start();
   const form=page.getByRole('form',{name:'Документ списания'});
   await form.getByLabel('Склад',{exact:true}).selectOption(points[0].id);
   await form.getByLabel('Причина').fill('Повреждение при хранении');
   const lookup=form.getByRole('combobox',{name:'Товар для списания'});
   await lookup.fill('USD-001-M');
   await form.getByRole('option',{name:/USD-001-M/u}).waitFor();
   await lookup.press('Enter');
   await form.getByRole('list',{name:'Позиции списания'}).getByText('Доступно: 4 шт.',{exact:false}).waitFor();
   assert.ok(await form.getByLabel('Склад',{exact:true}).isDisabled());
   await form.getByLabel('Количество USD-001-M').fill('2');
   if(artifacts)await page.screenshot({path:join(artifacts,kind+'-'+width+'-writeoff-form.png'),fullPage:true});
   await form.getByRole('button',{name:'Проверить списание'}).click();
   const confirm=page.getByRole('group',{name:'Подтвердите списание'});
   await confirm.getByRole('button',{name:'Провести списание'}).waitFor();
   if(artifacts)await page.screenshot({path:join(artifacts,kind+'-'+width+'-writeoff-confirm.png'),fullPage:true});
   await confirm.getByRole('button',{name:'Провести списание'}).click();
   await page.getByText('Склад не подтвердил списание.',{exact:false}).waitFor();
  };
  await before();
  assert.equal(writes.length,1);
  assert.equal(await page.getByRole('form',{name:'Документ списания'}).count(),0);
  await page.reload();
  await page.getByRole('button',{name:'Проверить документ',exact:true}).click();
  await page.getByRole('heading',{name:'Списание № DOC-QA-2'}).waitFor();
  assert.deepEqual(reads,[writes[0].requestKey]);assert.equal(writes.length,1);
  if(artifacts)await page.screenshot({path:join(artifacts,kind+'-'+width+'-writeoff-receipt.png'),fullPage:true});
  await page.getByRole('button',{name:'К истории',exact:true}).click();
  failMode='absent';acceptNext=true;
  await before();
  assert.equal(writes.length,2);
  await page.getByRole('button',{name:'Проверить документ',exact:true}).click();
  const repeat=page.getByRole('button',{name:'Повторить то же списание',exact:true});
  await repeat.waitFor();assert.equal(writes.length,2);
  await repeat.click();
  await page.getByRole('heading',{name:'Списание № DOC-QA-2'}).waitFor();
  assert.deepEqual(writes[1],writes[2]);assert.equal(writes.length,3);
  await page.goto(base+'/admin/market?tab=writeoffs&document='+encodeURIComponent(committed.document.id));
  await page.getByRole('heading',{name:'Списание № DOC-QA-2'}).waitFor();
  await page.getByRole('button',{name:'К истории',exact:true}).click();
  assert.equal(new URL(page.url()).searchParams.has('document'),false);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  console.log(kind+' '+width+': keyboard SKU, confirmation, committed lost response, exact retry after absent lookup, no horizontal overflow.');
  await ctx.close();
 }
} finally {await browser.close();await new Promise(r=>server.close(r))}
