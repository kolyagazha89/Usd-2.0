// Real built UI. Every remote request is blocked or answered from a synthetic fixture.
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
const root=resolve('frontend/dist'),out=resolve('candidate-market-provider-operator');await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{let body,type;try{body=await readFile(file);type=mime[extname(file)]}catch{body=await readFile(join(root,'index.html'));type=mime['.html']}
 res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body)}catch{res.writeHead(500).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
try{for(const width of (process.env.USD_QA_WIDTHS??'390,1440').split(',').map(Number)){for(const action of (process.env.USD_QA_ACTIONS??'refund,shipment,handover,handover-wrong-ack,cdek-refund,cdek-refund-conflict,cdek-refund-conflict-blocked').split(',')){
 const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});try{
 const id='fixture-admin-order',order='/market/admin/sandbox/orders/'+id,ship='/market/admin/sandbox/cdek/'+id,point={id:'wh',name:'Учебный склад',isActive:true};
 const providerId='39e94f35-0ba8-4efb-9254-abc2459f0859',sellerReference='USDT-123456789012345678901234567890ab',user={id:'fixture-admin',role:'ADMIN',email:'qa@example.invalid'};
 const combo=action.startsWith('cdek-refund');
 let refund=false,shipment=combo,applied=false,verified=combo,refundVerified=false,starts=0,applies=0,reconciles=0,waybill=false,cancel=combo,cancelVerified=combo,printPosts=0,deletes=0,preflightRefused=false,conflict=false;
 const docId='96596abb-8671-44ed-82cd-a3f0ae3ee11d';
 let handed=false,handoverPosts=0,hideHandover=false;
 let holdParent=false,releaseParent=null,staleShipment=null,queuedChecks=0,releaseFresh=null,holdChild=action.startsWith('cdek-refund-conflict'),releaseChild=null,forceBlocked=false;
 const docs=()=>({test:true,orderId:id,reviewOnly:conflict,canPrint:!cancel&&!conflict,canCancel:!handed&&!cancel&&!conflict,waybill:waybill?{kind:'WAYBILL',state:'ACCEPTED',documentId:docId}:null,cancel:cancel?{kind:'CANCEL',state:cancelVerified?'CONFIRMED':'UNKNOWN',documentId:null}:null});
 const refunded=()=>({test:true,state:refundVerified?'SUCCEEDED':'PENDING',fiscalState:refundVerified?'REGISTERED':'AWAITING',currency:'RUB',totalMinor:227010,applied});
 const shipped=()=>({test:true,orderId:id,documentsEnabled:true,handoverEnabled:action.startsWith('handover'),state:conflict?'REVIEW':verified?'TRACKING':'UNKNOWN',sellerReference,providerId:verified?providerId:null,trackingNumber:verified?'1234567890':null,carrierState:conflict?'DELIVERED':combo?'UNKNOWN':verified?'REGISTERED':null,carrierStatus:conflict?'DELIVERED':combo?'REMOVED':verified?'CREATED':null,observedAt:verified?'2026-12-24T11:00:00Z':null});
 await ctx.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url()),p=url.pathname;
  if(url.origin===base)return r.continue();if(!isCandidateApiRequest(url))return r.abort();
  if(p==='/auth/refresh')return r.fulfill({json:{user,accessToken:'fixture-token'}});
  if(p==='/auth/me')return r.fulfill({json:user});
  if(p==='/site-settings/public')return r.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
  if(p==='/market/status')return r.fulfill({json:{enabled:true,sandbox:true,offline:false,storefrontOpen:true}});
  if(p==='/market/admin')return r.fulfill({json:{products:[],points:[point],hasMore:false}});
  if(p==='/market/admin/sandbox/order-board')return r.fulfill({json:{total:1,hasMore:false,events:[],eventSummary:null,items:[{id,warehouse:point.name,createdAt:new Date().toISOString(),state:applied?'CANCELLED':'TEST_PAID',paidCancellation:null,grossMinor:227010,expiresAt:null,method:'COURIER',pointLabel:'Учебный пункт',providerOrder:true,cdekOrder:true,fulfillment:{status:'AWAITING_PACK',handed:0,total:1},returns:{pending:0,posted:0,denied:0},items:[{id:'one',title:'Футболка USD',variant:'Чёрная M',quantity:1,issuedQuantity:0}]}]}});
  if(p===order+'/provider-operations'){const payload={test:true,orderId:id,state:applied?'CANCELLED':'TEST_PAID',providerOrder:true,cdekOrder:true,refund:{available:!refund&&(!shipment||combo&&!conflict),existing:refund,version:1,totalMinor:227010,...(combo?{carrierCancellation:conflict||forceBlocked?'BLOCKED':'CONFIRMED'}:{})},shipment:{available:!refund&&!shipment,existing:shipment,version:1}};
   if(holdParent){holdParent=false;staleShipment=shipped();await new Promise(resolve=>{const timer=setTimeout(resolve,10000);releaseParent=()=>{clearTimeout(timer);resolve();};});}
   else if(releaseParent&&conflict){queuedChecks++;await new Promise(resolve=>{const timer=setTimeout(resolve,10000);releaseFresh=()=>{clearTimeout(timer);resolve();};});releaseParent=null;}
   return r.fulfill({json:payload});
  }
  if(p===order+'/provider-refund'){
   if(req.method()==='POST'){starts++;assert.equal(req.postDataJSON().expectedTotalMinor,227010);assert.equal(req.postDataJSON().version,1);refund=true;return r.abort('failed')}
   return r.fulfill({json:refunded()});
  }
  if(p===order+'/provider-refund/reconcile'){reconciles++;refundVerified=true;return r.fulfill({json:refunded()})}
  if(p===order+'/provider-refund/confirm-cancellation'){applies++;assert.deepEqual(req.postDataJSON(),{confirmed:true});applied=true;return r.abort('failed')}
  if(p===ship){if(req.method()==='POST'){starts++;assert.deepEqual(req.postDataJSON(),{version:1,confirmed:true});shipment=true;return r.abort('failed')}const result=staleShipment??shipped();staleShipment=null;return r.fulfill({json:result})}
  if(p===ship+'/handover'){
   assert.ok(action.startsWith('handover'));
   if(req.method()==='POST'){
    handoverPosts++;const b=req.postDataJSON();assert.equal(b.confirmed,true);assert.equal(b.version,1);assert.equal(b.documentId,docId);assert.equal(b.trackingNumber,'1234567890');assert.match(b.requestKey,/^[a-f0-9-]{36}$/);
    handed=true;hideHandover=true;
    if(action==='handover-wrong-ack')return r.fulfill({json:{test:true,orderId:id,version:1,documentId:docId,available:false,handover:{at:'2026-12-24T11:10:00Z',trackingNumber:'9876543210'}}});
    return r.abort('failed');
   }
   return r.fulfill({json:{test:true,orderId:id,version:1,documentId:waybill?docId:null,available:waybill&&(!handed||hideHandover),handover:handed&&!hideHandover?{at:'2026-12-24T11:10:00Z',trackingNumber:'1234567890'}:null}});
  }
  if(p===ship+'/actions'){
   if(holdChild){holdChild=false;await new Promise(resolve=>{const timer=setTimeout(resolve,20000);releaseChild=()=>{clearTimeout(timer);resolve();};});}
   return r.fulfill({json:docs()});
  }
  if(p===ship+'/waybill'){if(!preflightRefused){preflightRefused=true;return r.fulfill({status:409,json:{code:'CDEK_ACTION_NOT_SENT',message:'Запрос не отправлен.'}})}printPosts++;assert.deepEqual(req.postDataJSON(),{confirmed:true});waybill=true;return r.abort('failed');}
  if(p===ship+'/waybill/pdf'){assert.equal(req.method(),'GET');return r.fulfill({contentType:'application/pdf',body:'%PDF-1.4 fixture %%EOF'});}
  if(p===ship+'/cancel'){deletes++;assert.deepEqual(req.postDataJSON(),{confirmed:true});cancel=true;return r.abort('failed');}
  if(p===ship+'/cancel/reconcile'){cancelVerified=true;return r.fulfill({json:docs()});}
  if(p===ship+'/reconcile'){reconciles++;assert.deepEqual(req.postDataJSON(),{});if(action==='shipment'&&reconciles===1)return r.fulfill({status:503,json:{message:'Ответ СДЭК не подтверждён.'}});if(verified&&cancelVerified)conflict=true;verified=true;return r.fulfill({json:shipped()})}
  if(req.method()!=='GET')throw Error('Unexpected mutation '+p);
  return r.fulfill({json:[]});
 });
 const page=await ctx.newPage();page.setDefaultTimeout(12000);
 await page.goto(base+'/admin/market');await page.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:3000}).catch(()=>{});
 const button=name=>page.getByRole('button',{name,exact:true});
 await button('Получение').click();await button('Заказы').click();await button('Операции с заказом').click();
 assert.equal(await button('Отменить до отгрузки').count(),0);assert.equal(await button('Открыть доставку').count(),0);
 if(action==='refund'||combo){
  await page.getByLabel('Причина',{exact:true}).fill('Тестовый возврат');await page.getByRole('checkbox',{name:'Подтверждаю полный тестовый возврат'}).check();
  await button('Начать тестовый возврат').click();await button('Сверить возврат и чек').waitFor();
  assert.equal(starts,1);assert.equal(await button('Создать тестовое отправление').count(),0);
  await button('Сверить возврат и чек').click();await page.getByRole('checkbox',{name:'Подтверждаю отмену заказа и освобождение резерва'}).waitFor();
  if(action.startsWith('cdek-refund-conflict')){
   if(action.endsWith('-blocked')){
    forceBlocked=true;await button('Проверить состояние заказа').click();
    await page.getByText('Резерв заблокирован до подтверждённой СДЭК отмены без противоречий.',{exact:false}).waitFor();
    assert.equal(await button('Освободить складской резерв').count(),0);
    // Previous state may already be BLOCKED; a delayed parent read may nevertheless be stale-confirmed.
    forceBlocked=false;
   }
   // Parent reads CONFIRMED+old REMOVED, but its response is delayed. Child discovers REVIEW first.
   // The parent must queue one read and never enable the old release control after the conflict.
   holdParent=true;await button('Проверить состояние заказа').click();
   const parentLimit=Date.now()+5000;while(!releaseParent&&Date.now()<parentLimit)await new Promise(r=>setTimeout(r,10));assert.ok(releaseParent);
   conflict=true;assert.ok(releaseChild,'child read must already be in flight');releaseChild();
   await page.getByText('Конфликт статусов СДЭК · Ручная сверка',{exact:true}).waitFor();
   assert.equal(await button('Освободить складской резерв').count(),0);
   const staleRead=page.waitForResponse(r=>new URL(r.url()).pathname===ship&&r.request().method()==='GET');releaseParent();await staleRead;
   await page.getByText('Резерв заблокирован до подтверждённой СДЭК отмены без противоречий.',{exact:false}).waitFor();
   assert.equal(await button('Освободить складской резерв').count(),0);
   const max=Date.now()+5000;while(!releaseFresh&&Date.now()<max)await new Promise(r=>setTimeout(r,10));
   assert.ok(releaseFresh,'conflict must enqueue a fresh parent read');assert.equal(queuedChecks,1);
   assert.equal(await button('Освободить складской резерв').count(),0,'stale parent snapshot must not re-enable release while queued GET is held');
   assert.equal(await page.getByText('СДЭК подтвердил отмену отправления. Перед возвратом и снятием резерва подтверждение будет проверено заново.',{exact:false}).count(),0);releaseFresh();
   await page.getByText('Последнее сохранённое наблюдение СДЭК: Доставлено.',{exact:true}).waitFor();
   assert.equal(await button('Освободить складской резерв').count(),0);assert.equal(applies,0);
  }else{
   await page.getByRole('checkbox',{name:'Подтверждаю отмену заказа и освобождение резерва'}).check();
   await button('Освободить складской резерв').click();await page.getByText('Чек подтверждён. Заказ отменён, складской резерв освобождён.',{exact:false}).waitFor();assert.equal(applies,1);
  }
 }else{
  await page.getByRole('checkbox',{name:'Подтверждаю создание тестового отправления'}).check();await button('Создать тестовое отправление').click();
  await page.getByText('Сверка проверит этот номер запроса в СДЭК. Не создавайте отправление повторно.',{exact:true}).waitFor();
  assert.equal(await page.getByLabel(/UUID отправления/).count(),0);
  assert.equal(await button('Начать тестовый возврат').count(),0);
  await button('Сверить отправление').click();
  if(action==='shipment'){
   await page.getByText('СДЭК пока не подтвердил отправление по номеру запроса. Не создавайте его повторно.',{exact:true}).waitFor();
   assert.equal(await button('Создать тестовое отправление').count(),0);
   assert.equal(starts,1);assert.equal(reconciles,1);
   await button('Сверить отправление').click();
  }
  await page.getByText('1234567890',{exact:true}).waitFor();
  await button('Подготовить накладную').click();await page.getByText('Сверка отправления не пройдена. Запрос не отправлен. Проверьте документы.',{exact:true}).waitFor();
  await button('Проверить документы').click();assert.equal(printPosts,0);
  await button('Подготовить накладную').click();await button('Проверить документы').click();
  await button('Скачать накладную PDF').scrollIntoViewIfNeeded();
  await page.screenshot({path:join(out,engine+'-waybill-'+width+'.png')});
  const download=page.waitForEvent('download');await button('Скачать накладную PDF').click();
  const file=await download;assert.equal(file.suggestedFilename(),'USD-CDEK-test.pdf');assert.match((await readFile(await file.path())).toString(),/^%PDF/);
  if(action.startsWith('handover')){
   await page.getByRole('textbox',{name:'Трек с накладной'}).fill('9876543210');
   await page.getByRole('checkbox',{name:'Подтверждаю передачу всех тестовых посылок перевозчику'}).check();
   assert.ok(await button('Отметить тестовую передачу').isDisabled());
   await page.getByRole('textbox',{name:'Трек с накладной'}).fill('1234567890');
   await page.getByRole('checkbox',{name:'Подтверждаю передачу всех тестовых посылок перевозчику'}).check();
   await page.getByText('Передача перевозчику',{exact:true}).scrollIntoViewIfNeeded();
   await page.screenshot({path:join(out,engine+'-handover-form-'+width+'.png')});
   await button('Отметить тестовую передачу').click();
   await page.getByText('Передача пока не подтверждена. Проверьте запись, не повторяйте передачу.',{exact:true}).waitFor();
   assert.equal(handoverPosts,1);assert.equal(await button('Отметить тестовую передачу').count(),0);
   await page.reload();await button('Получение').click();await button('Заказы').click();await button('Операции с заказом').click();
   await page.getByText('Передача пока не подтверждена. Проверьте запись, не повторяйте передачу.',{exact:true}).waitFor();
   assert.equal(await button('Отметить тестовую передачу').count(),0);hideHandover=false;
   await button('Проверить передачу').click();
   await page.getByText('Передано перевозчику (тест)',{exact:true}).waitFor();
   assert.equal(await button('Отметить тестовую передачу').count(),0);
   await page.getByText('Товар списан из складского остатка. Получение покупателем и возврат средств не подтверждены.',{exact:true}).waitFor();
   assert.equal(handoverPosts,1);assert.equal(deletes,0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.screenshot({path:join(out,engine+'-handover-result-'+width+'.png')});
   console.log(engine+' '+width+' handover: one confirmed local action after lost response, no buyer receipt or cancellation');
   continue;
  }
  await page.getByText('Отменить отправление СДЭК',{exact:true}).click();
  await page.getByRole('checkbox',{name:'Подтверждаю отмену отправления'}).check();await button('Отменить тестовую доставку').click();
  await button('Проверить документы').click();assert.equal(await button('Скачать накладную PDF').count(),0);
  await button('Сверить отмену').click();await page.getByText('Отмена отправления подтверждена СДЭК.',{exact:false}).waitFor();assert.equal(printPosts,1);assert.equal(deletes,1);assert.equal(await button('Сверить отправление').count(),0);
  // Another operator records a fresh DELIVERED response contradicting the earlier REMOVED proof.
  conflict=true;await button('Проверить состояние заказа').click();
  await page.getByText('Конфликт статусов СДЭК · Ручная сверка',{exact:true}).waitFor();
  await page.getByText('Ранее СДЭК подтвердил отмену. Новый статус противоречит этому подтверждению.',{exact:false}).waitFor();
  assert.equal(await page.getByText('Отмена отправления подтверждена СДЭК.',{exact:false}).count(),0);
  assert.equal(await button('Скачать накладную PDF').count(),0);assert.equal(await button('Отменить тестовую доставку').count(),0);
  await page.screenshot({path:join(out,engine+'-cancellation-conflict-'+width+'.png')});
  const checked=page.waitForResponse(r=>new URL(r.url()).pathname===ship+'/reconcile'&&r.request().method()==='POST');
  await button('Сверить статус СДЭК').click();await checked;
  await page.getByText('Конфликт статусов СДЭК · Ручная сверка',{exact:true}).waitFor();assert.equal(deletes,1);

 }
 assert.equal(starts,1);assert.equal(reconciles,action==='shipment'?3:1);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:join(out,engine+'-'+action+'-'+width+'.png')});
 console.log(engine+' '+width+' '+action+': lost write readback, mutually exclusive operation, verified confirmation, no legacy writes');
 }finally{await ctx.close()}
}}}finally{await browser.close();await new Promise(r=>server.close(r))}
