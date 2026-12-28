// Real built admin, synthetic split issue ledger and payment observations. No remote provider calls.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const engine=process.env.USD_QA_BROWSER??'chromium',load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const browser=await load('playwright')[engine].launch(getBrowserLaunchOptions());
const root=resolve('frontend/dist'),out=resolve('candidate-market-split-settlement-'+engine);await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{let body,type;try{body=await readFile(file);type=mime[extname(file)]}catch{body=await readFile(join(root,'index.html'));type=mime['.html']}res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body)}catch{res.writeHead(500).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
try{for(const width of (process.env.USD_QA_WIDTHS??'320,390,1440').split(',').map(Number)){
 const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});try{
 const id='fixture-split-order',one='01234567-aaaa-4bbb-8ccc-ddddeeeeeeee',two='87654321-aaaa-4bbb-8ccc-ddddeeeeeeee',total=360000;
 const endpoint='/market/admin/sandbox/orders/'+id+'/split-settlement-intents',user={id:'fixture-split-admin',role:'ADMIN',email:'qa@example.invalid'};
 let gate='off',version=2,listReads=0,local={one:0,two:0},writes={one:0,two:0},checks={one:0,two:0},state={one:'READY',two:'READY'},existing={one:false,two:false},hint={one:false,two:false};
 const which=key=>key===one?'one':key===two?'two':null;
 const row=key=>{const name=which(key),phase=state[name];return {test:true,targetId:id,kind:'SETTLEMENT',operationKey:key,version,totalMinor:name==='one'?120000:240000,quantity:name==='one'?1:2,currency:'RUB',state:phase,eligible:phase==='READY',existing:existing[name],canReconcile:true,externalVerified:false,hintReceived:hint[name]};};
 const payload=()=>({test:true,targetId:id,externalVerified:false,items:gate==='ambiguous'?[]:gate==='malformed'?[row(one),{...row(two),operationKey:one}]:gate==='stale'?[one,two].map(key=>({...row(key),state:'READY',eligible:true,existing:false,hintReceived:false})):[row(one),row(two)]});
 const orderRow=oid=>({id:oid,warehouse:'Учебный склад',createdAt:'2026-12-24T11:30:00Z',state:'TEST_PAID',grossMinor:total,expiresAt:null,method:'PICKUP',pointLabel:'Учебный склад',providerOrder:true,cdekOrder:false,fulfillment:{status:'ISSUED',handed:3,total:3},returns:{pending:0,posted:0,denied:0},items:[{id:'one',title:'Футболка USD',variant:'Чёрная M',quantity:3,issuedQuantity:3}]});
 await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 await ctx.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url()),p=url.pathname,m=req.method();if(url.origin===base)return r.continue();if(!isCandidateApiRequest(url))return r.abort();
  if(p==='/auth/refresh')return r.fulfill({json:{user,accessToken:'fixture-token'}});if(p==='/auth/me')return r.fulfill({json:user});
  if(p==='/site-settings/public')return r.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
  if(p==='/market/status')return r.fulfill({json:{enabled:true,sandbox:true,offline:false,storefrontOpen:false}});
  if(p==='/market/admin')return r.fulfill({json:{products:[],points:[{id:'wh',name:'Учебный склад',isActive:true}],hasMore:false}});
  if(p==='/market/admin/sandbox/order-board')return r.fulfill({json:{total:2,hasMore:false,events:[],eventSummary:null,items:[orderRow(id),orderRow('unopened-order')]}});
  if(p==='/market/admin/sandbox/orders/'+id+'/provider-operations')return r.fulfill({json:{test:true,orderId:id,state:'TEST_PAID',providerOrder:true,cdekOrder:false,refund:{available:false,existing:false,version,totalMinor:total},shipment:null}});
  // Single issue operation and ambiguous split cases never expose a writer concurrently.
  if(p==='/market/admin/sandbox/orders/'+id+'/settlement-intent/availability')return r.fulfill({json:{test:true,targetId:id,kind:'SETTLEMENT',state:'BLOCKED',eligible:false,existing:false,canReconcile:false,externalVerified:false}});
  if(p===endpoint+'/availability'&&m==='GET'){listReads++;if(gate==='off')return r.fulfill({status:404,json:{message:'Disabled'}});return r.fulfill({json:payload()});}
  if(p.startsWith(endpoint+'/')){
   const suffix=p.slice(endpoint.length+1),[key,action]=suffix.split('/'),name=which(key);assert.ok(name,'operation key must come from the actual list');
   if(m==='GET'&&!action){local[name]++;assert.ok(existing[name]||state[name]==='OBSERVED');return r.fulfill({json:row(key)});}
   if(m==='POST'&&!action){writes[name]++;assert.equal(writes[name],1,'one test writer per actual issue');assert.deepEqual(req.postDataJSON(),{confirmed:true,version,expectedTotalMinor:row(key).totalMinor});
    if(name==='one')return r.abort('failed'); // unknown transport, local slot not yet visible
    existing.two=true;state.two='SUBMITTED';hint.two=true;return r.fulfill({json:row(two)});
   }
   if(m==='POST'&&action==='reconcile'){
    checks[name]++;assert.deepEqual(req.postDataJSON(),{});
    if(name==='one'){
     if(checks.one===1)return r.fulfill({json:{...row(one),state:'AWAITING',eligible:false}}); // no slot or external evidence: read only
     if(checks.one===2)return r.fulfill({json:{...row(one),operationKey:two,state:'OBSERVED'}}); // wrong scope, same amount
     state.one='OBSERVED';state.two='READY';return r.fulfill({json:row(one)});
    }
    state.two='REGISTERED';return r.fulfill({json:row(two)});
   }
  }
  if(p.includes('/split-settlement-intents')||m!=='GET')throw Error('Unexpected request '+m+' '+p);return r.fulfill({json:[]});
 });
 const page=await ctx.newPage();page.setDefaultTimeout(10000);
 const btn=(name,where=page)=>where.getByRole('button',{name,exact:true}),list=()=>page.getByRole('region',{name:'Чеки раздельной выдачи',exact:true}),panel=()=>page.getByRole('region',{name:'Чек выбранной выдачи',exact:true});
 const start=()=>btn('Отправить тестовый чек',panel()),reconcile=()=>btn('Сверить чек зачёта',panel()),confirm=()=>panel().getByRole('checkbox',{name:'Подтверждаю отправку тестового чека'}),select=key=>list().getByRole('radio',{name:new RegExp('Выдача №'+key.slice(0,8))});
 async function open(){
  await page.goto(base+'/admin/market');await btn('Получение').click();await btn('Заказы').click();await btn('Операции с заказом').first().waitFor();assert.equal(await list().count(),0,'no list fanout before opening an order');
  const fetched=page.waitForResponse(r=>new URL(r.url()).pathname===endpoint+'/availability');await btn('Операции с заказом').first().click();await fetched;
 }
 await open();assert.equal(await list().count(),0);assert.equal(listReads,1);gate='ambiguous';await open();assert.equal(await list().count(),0);gate='malformed';await open();assert.equal(await list().count(),0);assert.deepEqual(local,{one:0,two:0});assert.deepEqual(writes,{one:0,two:0});
 gate='ready';await open();await list().waitFor();assert.equal(await panel().count(),0);assert.equal(await list().getByRole('radio').count(),2);assert.deepEqual(local,{one:0,two:0});
 await select(two).check();await panel().getByText('2 400 ₽',{exact:true}).waitFor();assert.ok(await start().isDisabled());assert.equal(await panel().getByText(two,{exact:false}).count(),1);assert.deepEqual(local,{one:0,two:0});
 await list().scrollIntoViewIfNeeded();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'split panel overflow');await list().screenshot({path:join(out,'selected-two-'+width+'.png')});
 await select(one).check();await panel().getByText('1 200 ₽',{exact:true}).waitFor();await confirm().check();version++;await start().click();await panel().getByRole('alert').filter({hasText:'Состояние изменилось.'}).waitFor();assert.deepEqual(writes,{one:0,two:0});assert.ok(await start().isDisabled());
 await confirm().check();await start().click();await panel().getByRole('alert').filter({hasText:'Запрос мог быть отправлен.'}).waitFor();assert.deepEqual(writes,{one:1,two:0});assert.equal(await start().count(),0);
 // The first unresolved operation locks other new writers even before the durable slot is visible.
 await select(two).check();await panel().getByText('Сначала завершите сверку другой выдачи.',{exact:false}).waitFor();assert.equal(await start().count(),0);assert.equal(await reconcile().count(),1);
 await open();await select(two).check();await panel().getByText('Сначала завершите сверку другой выдачи.',{exact:false}).waitFor();assert.deepEqual(writes,{one:1,two:0});
 await select(one).check();await panel().getByRole('alert').filter({hasText:'Запрос мог быть отправлен.'}).waitFor();await reconcile().click();await panel().getByText('Провайдер ещё не подтвердил операцию.',{exact:false}).waitFor();assert.equal(await start().count(),0);assert.deepEqual(writes,{one:1,two:0});
 existing.one=true;state.one='SUBMITTED';state.two='BLOCKED';await btn('Проверить сохранённое состояние',panel()).click();await panel().getByText('Запрос сохранён, подтверждение ещё не получено',{exact:true}).waitFor();assert.ok(local.one>0);assert.equal(local.two,0);
 // The local marker can be cleared after a durable slot. An older all-READY response still cannot resurrect another writer.
 gate='stale';await btn('Проверить сохранённое состояние',panel()).click();await panel().waitFor({state:'hidden'});assert.equal(await list().getByRole('radio').count(),0);assert.deepEqual(writes,{one:1,two:0});
 gate='ready';await btn('Обновить список выдач',list()).click();await select(one).check();await panel().getByText('Запрос сохранён, подтверждение ещё не получено',{exact:true}).waitFor();
 await reconcile().click();await panel().getByText('Ответ сверки не принят. Показано сохранённое состояние.',{exact:true}).waitFor();assert.equal(await panel().getByText('Совпадающий чек найден.',{exact:false}).count(),0);
 await reconcile().click();await panel().getByText('Совпадающий чек найден. Кто его отправил, не установлено',{exact:true}).waitFor();assert.equal(checks.one,3);assert.equal(await start().count(),0);
 await select(two).check();await confirm().check();await start().click();await panel().getByText('Запрос сохранён, подтверждение ещё не получено',{exact:true}).waitFor();assert.deepEqual(writes,{one:1,two:1});
 await reconcile().click();await panel().getByText('Чек подтверждён ЮKassa',{exact:true}).waitFor();assert.equal(checks.two,1);assert.equal(await start().count(),0);assert.ok(local.two>0);
 await list().screenshot({path:join(out,'verified-two-'+width+'.png')});
 // The list and confirmations disappear if a later gated read no longer authorizes this order.
 gate='off';await btn('Проверить сохранённое состояние',panel()).click();await panel().waitFor({state:'hidden'});assert.equal(await list().getByRole('radio').count(),0);assert.deepEqual(writes,{one:1,two:1});assert.equal(await page.getByRole('button',{name:'Отправить тестовый чек',exact:true}).count(),0);
 console.log(`${engine} ${width}: hidden/ambiguous/malformed list, no fanout, exact selected scope/amount, stale guard, lost response cross-scope and reload lock, wrong-key rejection, OBSERVED/REGISTERED, one test writer per UUID, revoked capability.`);
 }finally{await ctx.close()}
}}finally{await browser.close();await new Promise(r=>server.close(r))}
