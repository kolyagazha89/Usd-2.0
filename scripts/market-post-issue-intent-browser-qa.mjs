// Real built admin. Every API response is synthetic; zero external provider calls.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const engine=process.env.USD_QA_BROWSER??'chromium';
const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const browser=await load('playwright')[engine].launch(getBrowserLaunchOptions());
const root=resolve('frontend/dist'),out=resolve('candidate-market-post-issue-'+engine);await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{let body,type;try{body=await readFile(file);type=mime[extname(file)]}catch{body=await readFile(join(root,'index.html'));type=mime['.html']}
 res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body)}catch{res.writeHead(500).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
try{for(const width of (process.env.USD_QA_WIDTHS??'390,1440').split(',').map(Number)){for(const action of ['settlement','refund']){
 const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});try{
 const settlement=action==='settlement',kind=settlement?'SETTLEMENT':'PARTIAL_REFUND',targetId=settlement?'fixture-order-1':'fixture-return-1';
 const id='fixture-order-1',total=settlement?360000:180000;let user={id:'fixture-admin',role:'ADMIN',email:'qa@example.invalid'};
 const endpoint='/market/admin/sandbox/'+(settlement?'orders/':'returns/')+targetId+(settlement?'/settlement-intent':'/partial-refund-intent');
 let enabled=false,version=2,durable=false,phase='SUBMITTED',hint=false,reads=0,local=0,writes=0,externalChecks=0,providerWrites=0,otherReads=0,badIdentity=false;
 const terms=()=>({test:true,kind,targetId,currency:'RUB',totalMinor:total});
 const capability=()=>({...terms(),version,state:durable?phase:'READY',eligible:!durable,existing:durable,canReconcile:durable,externalVerified:false,hintReceived:hint});
 const receipt=()=>({...terms(),state:phase,hintReceived:hint});
 const row=(rid,outside=false)=>({id:rid,orderId:outside?'fixture-order-2':id,lineId:'one',quantity:1,creditMinor:180000,state:'QUARANTINED',revision:2,providerIntake:true,intakeAvailable:true,financeReview:'AVAILABLE',reason:'Не подошёл размер',createdAt:'2026-12-24T11:30:00Z',line:{title:'Футболка USD',variant:'Чёрная M'}});
 const orderRow=oid=>({id:oid,warehouse:'Учебный склад',createdAt:'2026-12-24T11:30:00Z',state:'TEST_PAID',paidCancellation:null,grossMinor:360000,expiresAt:null,method:'PICKUP',pointLabel:'Учебный склад',providerOrder:true,cdekOrder:false,fulfillment:{status:'ISSUED',handed:2,total:2},returns:{pending:1,posted:0,denied:0},items:[{id:'one',title:'Футболка USD',variant:'Чёрная M',quantity:2,issuedQuantity:2}]});
 await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 await ctx.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url()),p=url.pathname,m=req.method();
  if(url.origin===base)return r.continue();if(!isCandidateApiRequest(url))return r.abort();
  if(p==='/auth/refresh')return r.fulfill({json:{user,accessToken:'fixture-token'}});
  if(p==='/auth/me')return r.fulfill({json:user});
  if(p==='/site-settings/public')return r.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
  if(p==='/market/status')return r.fulfill({json:{enabled:true,sandbox:true,offline:false,storefrontOpen:false}});
  if(p==='/market/admin')return r.fulfill({json:{products:[],points:[{id:'wh',name:'Учебный склад',isActive:true}],hasMore:false}});
  if(p==='/market/admin/sandbox/order-board')return r.fulfill({json:{total:2,hasMore:false,events:[],eventSummary:null,items:[orderRow(id),orderRow('fixture-order-2')]}});
  if(p==='/market/admin/sandbox/orders/'+id+'/provider-operations')return r.fulfill({json:{test:true,orderId:id,state:'TEST_PAID',providerOrder:true,cdekOrder:false,refund:{available:false,existing:false,version,totalMinor:360000},shipment:null}});
  if(p==='/market/admin/sandbox/returns')return r.fulfill({json:{items:[row('fixture-return-1'),row('fixture-return-2',true)],hasMore:false}});
  if(p===endpoint+'/availability'&&m==='GET'){
   reads++;if(!enabled)return r.fulfill({status:404,json:{message:'Недоступно'}});
   return r.fulfill({json:badIdentity?{...capability(),targetId:'unrelated-id'}:capability()});
  }
  if(p===endpoint&&m==='GET'){local++;assert.ok(durable);return r.fulfill({json:receipt()});}
  if(p===endpoint&&m==='POST'){
   writes++;assert.deepEqual(req.postDataJSON(),{confirmed:true,version,expectedTotalMinor:total});
   if(writes===1)return r.fulfill({status:409,json:{code:'POST_ISSUE_NOT_SENT',message:'Состояние изменилось'}});
   providerWrites++;assert.equal(providerWrites,1);
   // A bad 2xx or a lost transport response cannot certify an operation; local slot is not yet visible.
   if(settlement)return r.fulfill({json:{...receipt(),targetId:'unrelated-id'}});
   return r.abort('failed');
  }
  if(p===endpoint+'/reconcile'&&m==='POST'){
   externalChecks++;assert.deepEqual(req.postDataJSON(),{});assert.ok(durable);
   if(externalChecks===1)return r.fulfill({json:{...receipt(),totalMinor:total+1,state:settlement?'REGISTERED':'VERIFIED'}});
   if(externalChecks===2)return r.fulfill({json:{...receipt(),state:'AWAITING'}});
   phase=settlement?'OBSERVED':'VERIFIED';
   return r.fulfill({json:{...receipt(),...(settlement?{}:{quantity:1,creditMinor:total})}});
  }
  if(p.includes('/settlement-intent')||p.includes('/partial-refund-intent')){otherReads++;throw Error('Request for unopened target '+p);}
  if(m!=='GET')throw Error('Unexpected mutation '+p);return r.fulfill({json:[]});
 });
 const page=await ctx.newPage();page.setDefaultTimeout(10000);
 const btn=(name,where=page)=>where.getByRole('button',{name,exact:true});
 const region=()=>page.getByRole('region',{name:settlement?'Тестовый чек зачёта':'Частичный тестовый возврат',exact:true});
 const start=()=>btn(settlement?'Отправить тестовый чек':'Начать частичный тестовый возврат',region());
 const confirm=()=>region().getByRole('checkbox',{name:settlement?'Подтверждаю отправку тестового чека':'Подтверждаю частичный тестовый возврат'});
 const reconcile=()=>btn(settlement?'Сверить чек зачёта':'Сверить частичный возврат и чек',region());
 async function open(){
  await page.goto(base+'/admin/market');try{await btn('Получение').click();await btn('Заказы').click()}catch(e){console.error('Admin navigation:',(await page.locator('body').innerText()).slice(0,2000));await page.screenshot({path:join(out,'navigation-failure-'+width+'.png')});throw e;}
  const openButton=settlement?'Операции с заказом':'Открыть возвраты';await btn(openButton).first().waitFor();const before=reads;assert.equal(otherReads,0);const probed=page.waitForResponse(r=>new URL(r.url()).pathname===endpoint+'/availability');await btn(openButton).first().click();
  if(!settlement){await btn('Финансовые подробности').waitFor();assert.equal(reads,before,'return list must not request capability per row');await btn('Финансовые подробности').click();}
  await probed;
 }
 await open();assert.equal(await region().count(),0);assert.equal(writes,0);assert.equal(otherReads,0);
 enabled=true;badIdentity=true;await open();assert.equal(await region().count(),0,'wrong target must never offer the writer');assert.equal(writes,0);
 badIdentity=false;await open();await start().waitFor();assert.ok(await start().isDisabled());assert.equal(writes,0);assert.equal(await reconcile().count(),0);
 assert.match(await region().getByText(settlement?'3 600 ₽':'1 800 ₽',{exact:true}).innerText(),/₽/);
 await region().scrollIntoViewIfNeeded();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'financial details overflow viewport');await region().screenshot({path:join(out,action+'-ready-'+width+'.png')});
 // A stale local amount/version is detected BEFORE mutation and requires confirmation anew.
 await confirm().check();await page.evaluate(()=>window.dispatchEvent(new Event('usd:auth-context-changed')));await start().waitFor({state:'hidden'});await region().getByText(settlement?'3 600 ₽':'1 800 ₽',{exact:true}).waitFor({state:'hidden'});assert.equal(writes,0);await open();await confirm().check();version++;await start().click();await region().getByRole('alert').filter({hasText:'Состояние изменилось.'}).waitFor();assert.equal(writes,0);assert.ok(await start().isDisabled());
 // A definitive rejection followed by exact empty local slot can be confirmed again.
 await confirm().check();await start().click();await region().getByRole('alert').filter({hasText:'Запрос отклонён до отправки.'}).waitFor();assert.equal(writes,1);assert.equal(providerWrites,0);assert.ok(await start().isDisabled());
 await confirm().check();await start().click();await region().getByRole('alert').filter({hasText:'Запрос мог быть отправлен.'}).waitFor();assert.equal(providerWrites,1);assert.equal(await start().count(),0);assert.equal(await reconcile().count(),0);
 // A different account on the same origin cannot read a stale operator marker or amount.
 const previousUser=user;user={...user,id:'another-qa-admin'};enabled=false;await open();assert.equal(await region().count(),0);assert.equal(writes,2);user=previousUser;enabled=true;
 // No new POST even on reload before a durable slot is visible.
 await open();await region().waitFor();await btn('Проверить сохранённое состояние',region()).click();await region().getByRole('alert').filter({hasText:'Запрос мог быть отправлен.'}).waitFor();assert.equal(await start().count(),0);assert.equal(writes,2);
 durable=true;await btn('Проверить сохранённое состояние',region()).click();await reconcile().waitFor();assert.ok(local>0);await region().getByText('Запрос сохранён, подтверждение ещё не получено',{exact:true}).waitFor();assert.equal(await start().count(),0);
 await reconcile().click();await region().getByText('Ответ сверки не принят. Показано сохранённое состояние.',{exact:true}).waitFor();assert.equal(externalChecks,1);
 assert.equal(await region().getByText(settlement?'Чек подтверждён ЮKassa':'Возврат и чеки подтверждены',{exact:true}).count(),0);
 await reconcile().click();await region().getByText('Провайдер ещё не подтвердил операцию.',{exact:false}).waitFor();assert.equal(externalChecks,2);
 await reconcile().click();await region().getByText(settlement?'Совпадающий чек найден. Кто его отправил, не установлено':'Возврат и чеки подтверждены',{exact:true}).waitFor();assert.equal(externalChecks,3);assert.equal(providerWrites,1);assert.equal(writes,2);assert.equal(otherReads,0);
 await region().screenshot({path:join(out,action+'-verified-'+width+'.png')});
 await open();await region().getByText(settlement?'Совпадающий чек найден. Кто его отправил, не установлено':'Возврат и чеки подтверждены',{exact:true}).waitFor();assert.equal(await start().count(),0);assert.equal(writes,2);
 console.log(`${engine} ${width} ${action}: hidden flag/foreign identity/no list fan-out, stale preflight, definite rejection, bad/lost write + reload, exact reconciliation, one provider write.`);
 }finally{await ctx.close()}
}}}finally{await browser.close();await new Promise(r=>server.close(r))}
