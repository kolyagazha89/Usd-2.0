// Real commercial operator component bundled on an isolated loopback fixture route only.
// Payloads are synthetic inputs to the actual backend projection; no production API or payment calls.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,extname} from 'node:path';
import {projectCommercialOperatorDetail,projectCommercialOperatorOrder} from '../backend/src/market/market-commercial-operator-model.ts';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';

const frontend=resolve('frontend'),bundle=await mkdtemp(join(tmpdir(),'usd-co-ui-bundle-'));
const require=createRequire(join(frontend,'package.json')),{build}=require('esbuild');
const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const engine=process.env.USD_BROWSER_ENGINE??'chromium';assert.ok(['chromium','webkit'].includes(engine));
const {AxeBuilder}=load('@axe-core/playwright');
const output=process.env.USD_QA_ARTIFACTS?resolve(process.env.USD_QA_ARTIFACTS):null;
if(output)await mkdir(output,{recursive:true});
const now=new Date('2026-12-26T01:00:00Z'),privateToken='b'.repeat(48);
const warehouses=[{id:'warehouse-main',name:'Основной склад',isActive:true},{id:'warehouse-stage',name:'Склад на соревнованиях',isActive:true},{id:'warehouse-archived',name:'Архивная точка с длинным названием',isActive:false}];
const fixtures=Array.from({length:23},(_,index)=>{
 const id=`${(0xca700001+index).toString(16)}-3323-4635-be91-fb31a6e2aff2`,event=index%3===0,wh=warehouses[index===22?2:event?1:0];
 const created=new Date(now.getTime()-index*1000),expires=new Date(now.getTime()+600_000),paymentState=index===0?'VERIFIED_PAID':index===1?'AWAITING_EVIDENCE':index===2?'VERIFIED_UNPAID':null;
 const source={id,state:index===0?'FUNDS_CONFIRMED':index===2?'CANCELLED':'HELD',currency:'RUB',goodsMinor:397800,feeMinor:0,totalMinor:397800,
  warehouseId:wh.id,warehouseLabel:wh.name,receivingMethod:event?'EVENT':'PICKUP',stageId:event?'stage-fixture':null,locationLabel:event?'Чемпионат по автозвуку — финал сезона в Екатеринбурге':wh.name,
  createdAt:created,expiresAt:expires,paidAt:index===0?now:null,closedAt:index===2?now:null,paymentIntent:paymentState?{state:paymentState,amountMinor:397800,currency:'RUB',providerId:paymentState==='AWAITING_EVIDENCE'?null:'private-provider-id',observedAt:now,reviewAt:null,reviewReason:null,dispatchState:'CLAIMED',claimedAt:created,notSentAt:null,lastOutcome:index===0?'SUCCEEDED':index===1?'UNKNOWN':'CANCELED'}:null,
  lines:[{inventoryId:'private-stock',skuCode:'USD-001-BLACK-XXL',title:'Премиальная толстовка USD Motorsport с очень длинным названием модели',variant:'Чёрный · XXL',color:'Чёрный',size:'XXL',priceMinor:198900,quantity:2,subtotalMinor:397800,stockLinks:[{kind:'RESERVE',movement:{inventoryId:'private-stock',kind:'RESERVE',reservedDelta:2,onHandDelta:0,quarantineDelta:0}},...(index===2?[{kind:'RELEASE',movement:{inventoryId:'private-stock',kind:'RELEASE',reservedDelta:-2,onHandDelta:0,quarantineDelta:0}}]:[])]}]};
 if(index===4||index===5){
  source.state='FUNDS_CONFIRMED';source.paidAt=now;source.lines[0].id=`line-${index}`;
  source.paymentIntent={state:'VERIFIED_PAID',amountMinor:397800,currency:'RUB',providerId:`private-payment-${index}`,shopId:'merchant-private',snapshotDigest:'digest-private',observedAt:now,reviewAt:null,reviewReason:null,dispatchState:'CLAIMED',claimedAt:created,notSentAt:null,lastOutcome:'SUCCEEDED'};
  const prepayment={orderId:id,kind:'PREPAYMENT',shopId:'merchant-private',paymentId:source.paymentIntent.providerId,providerReceiptId:`private-prepay-${index}`,snapshotDigest:'digest-private',amountMinor:397800,registeredAt:now};
  const handoverId=`private-handover-${index}`,fiscalProviderId=`private-settlement-${index}`;
  source.fulfillment={prepaymentState:'REGISTERED',prepaymentReceipt:prepayment,checkedAt:now,assembledAt:now};
  source.handovers=[{id:handoverId,amountMinor:397800,issuedAt:now,fiscalState:'REGISTERED',fiscalProviderId,fiscalObservedProviderId:null,fiscalReviewCode:null,fiscalReceipt:{...prepayment,kind:'SETTLEMENT',providerReceiptId:fiscalProviderId},lines:[{orderLineId:source.lines[0].id,quantity:2,movement:{inventoryId:'private-stock',kind:'ISSUE',reservedDelta:-2,onHandDelta:-2,quarantineDelta:0,operationKey:handoverId}}]}];
  if(index===5){const refundId='private-refund';source.refundIntents=[{id:refundId,sequence:1,kind:'POST_ISSUE_RETURN',state:'REGISTERED',amountMinor:198900,refundDelivery:false,createdAt:now,observedAt:now,reviewCode:null,providerRefundId:'private-refund-provider',refundReceipt:{...prepayment,kind:'REFUND',amountMinor:198900,providerReceiptId:'private-refund-receipt'},lines:[{orderLineId:source.lines[0].id,quantity:1,disposition:null,decidedAt:null,quarantineMovement:{inventoryId:'private-stock',kind:'QUARANTINE',reservedDelta:0,onHandDelta:0,quarantineDelta:1,operationKey:refundId},dispositionMovement:null}]}];}
 }
 return {source,belongs:index===0||index===2};
});
const list=fixtures.map(({source})=>projectCommercialOperatorOrder(source,now)),details=new Map(fixtures.map(({source})=>[source.id,projectCommercialOperatorDetail(source,now)]));
const requests=[],unexpected=[];let failList=false,failDetail=false,slowAll=false;
const json=(response,data,status=200)=>response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'private, no-store'}).end(JSON.stringify(data));
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1'),path=url.pathname;
 if(path==='/auth/refresh')return json(res,{user:{id:'fixture-admin',role:'ADMIN',email:'qa@example.invalid',emailVerifiedAt:now},accessToken:'synthetic-admin-fixture'});
 if(path.startsWith('/market/admin/commercial/orders')){
  assert.equal(url.search,'');assert.equal(req.headers.authorization,'Bearer synthetic-admin-fixture');
  if(path==='/market/admin/commercial/orders'&&req.method==='POST'){
   let body='';for await(const chunk of req)body+=chunk;const f=JSON.parse(body);requests.push({path,method:req.method,filter:f});
   if(slowAll&&f.queue==='ALL'){slowAll=false;await new Promise(r=>setTimeout(r,450));}
   if(failList){failList=false;return json(res,{message:'fixture unavailable'},503);}
   const rows=list.filter((row,index)=>(f.queue!=='RECONCILIATION'||row.reconciliation.length)&&(!f.orderRef||row.orderRef.startsWith(f.orderRef))&&(!f.usdId||f.usdId===privateToken&&fixtures[index].belongs)&&(!f.warehouseId||row.warehouse.id===f.warehouseId)&&(!f.receiving||row.receiving.code===f.receiving)&&(!f.state||row.order.code===f.state));
   const start=f.cursor==='fixture-next-page'?20:0;
   return json(res,{items:rows.slice(start,start+20),total:rows.length,nextCursor:rows.length>start+20?'fixture-next-page':null});
  }
  if(path.startsWith('/market/admin/commercial/orders/')&&req.method==='GET'){
   const id=path.slice('/market/admin/commercial/orders/'.length);requests.push({path,method:req.method});
   if(failDetail){failDetail=false;return json(res,{message:'fixture unavailable'},503);}
   return json(res,details.get(id)??{message:'Not found'},details.has(id)?200:404);
  }
  unexpected.push([path,req.method]);return json(res,{},404);
 }
 if(path==='/fixture' || path==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>USD Market – isolated operator fixture</title><link rel="stylesheet" href="/fixture.css"><style>.qa-shell{max-width:1240px;margin:0 auto;padding:18px 24px}.qa-shell>h1{font-size:14px;color:#536171;margin:0 0 16px;font-weight:700}@media(max-width:600px){.qa-shell{padding:14px 12px}}</style></head><body><main class="qa-shell"><h1>USD Market / Заказы</h1><div id="root"></div></main><script type="module" src="/fixture.js"></script></body></html>');
 const types={'.js':'text/javascript','.css':'text/css'};if(path==='/fixture.js'||path==='/fixture.css')return res.writeHead(200,{'Content-Type':types[extname(path)]}).end(await readFile(join(bundle,path.slice(1))));
 res.writeHead(404).end();
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import './src/styles.css';import './src/market/admin-market.css';import MarketCommercialOrders from './src/market/MarketCommercialOrders';import {refresh} from './src/api';
await refresh(); createRoot(document.getElementById('root')!).render(<div className="usd-market-admin"><MarketCommercialOrders warehouses={${JSON.stringify(warehouses)}}/></div>);`,resolveDir:frontend,sourcefile:'qa-commercial-operator.tsx',loader:'tsx'},bundle:true,format:'esm',target:'es2022',jsx:'automatic',outfile:join(bundle,'fixture.js'),define:{'import.meta.env':JSON.stringify({VITE_API_URL:base})},logLevel:'warning'});
const browser=await load('playwright')[engine].launch(getBrowserLaunchOptions());
const widths=(process.env.USD_QA_WIDTHS??'320,375,390,430,768,1024,1440,1920').split(',').map(Number);
try{
 for(const width of widths){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
  const errors=[];const page=await context.newPage();page.setDefaultTimeout(7500);page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const noOverflow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&Array.from(document.querySelectorAll('.usd-commercial-orders input,.usd-commercial-orders select,.usd-commercial-orders button')).filter(el=>el.getBoundingClientRect().width>0).every(el=>el.getBoundingClientRect().right<=innerWidth+1&&el.getBoundingClientRect().left>=-1)),`${engine} ${width}px overflow`);
  const setQueue=async(label)=>{await page.getByRole('button',{name:label,exact:true}).click();};
  await page.goto(base+'/fixture');await page.getByText('Найдено:',{exact:false}).waitFor();await page.getByRole('button',{name:/Открыть заказ №ca700001/i}).waitFor();
  assert.equal(await page.locator('.usd-co-order').count(),20);await noOverflow();
  assert.ok(await page.getByText('Чек ещё не подтверждён',{exact:true}).count());assert.ok(await page.getByText('Резерв учтён',{exact:true}).count());
  assert.equal(await page.getByRole('button',{name:/^(Оплатить|Выдать|Вернуть деньги|Создать возврат|Отменить заказ)$/}).count(),0);
  if(output&&[390,1440].includes(width))await page.screenshot({path:join(output,`${engine}-${width}-orders.png`)});
  if([390,1440].includes(width)){
   const axe=await new AxeBuilder({page}).include('.usd-commercial-orders').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();assert.deepEqual(axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),[]);
  }
  await page.getByRole('button',{name:'Дальше'}).click();await page.getByText('Страница 2',{exact:false}).waitFor();assert.equal(await page.locator('.usd-co-order').count(),3);
  await page.getByRole('button',{name:'Назад',exact:true}).click();await page.getByText('Страница 1',{exact:false}).waitFor();assert.equal(await page.locator('.usd-co-order').count(),20);
  // Detail and independent status fields; first failure recoverable.
  if(width===390)failDetail=true;
  const openButton=page.getByRole('button',{name:/Открыть заказ №ca700001/i});await openButton.click();
  if(width===390){await page.getByRole('alert').getByText('Сведения о заказе не загружены').waitFor();await page.getByRole('button',{name:'Повторить'}).click();}
  await page.getByRole('heading',{name:'Требуется сверка'}).waitFor();assert.ok(await page.getByText('Ожидает подтверждения чека предоплаты',{exact:true}).count());await noOverflow();
  assert.ok(await page.getByText('Премиальная толстовка USD Motorsport с очень длинным названием модели').count());assert.ok(await page.getByText('Чек не подтверждён',{exact:true}).count());
  if(output&&[390,1440].includes(width))await page.screenshot({path:join(output,`${engine}-${width}-detail.png`),fullPage:true});
  if([390,1440].includes(width)){const axe=await new AxeBuilder({page}).include('.usd-commercial-orders').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();assert.deepEqual(axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),[]);}
  await page.getByRole('button',{name:'К заказам'}).click();await openButton.waitFor();await page.waitForFunction(()=>document.activeElement?.hasAttribute('data-order-ref'));
  if([390,1440].includes(width)){
   await page.getByRole('button',{name:/Открыть заказ №ca700006/i}).click();await page.getByRole('heading',{name:'Возвраты'}).waitFor();await page.getByText('Частичный возврат подтверждён',{exact:true}).waitFor();
   assert.ok(await page.getByText('Товар передан',{exact:true}).count());assert.ok(await page.getByText('Чек передачи подтверждён',{exact:true}).count());assert.ok(await page.getByText('Определить судьбу товара в карантине',{exact:true}).count());
   if(output)await page.screenshot({path:join(output,`${engine}-${width}-returned.png`),fullPage:true});await noOverflow();
   await page.getByRole('button',{name:'К заказам'}).click();await openButton.waitFor();
  }
  await setQueue('Нужна сверка');await page.waitForFunction(()=>document.querySelectorAll('.usd-co-order').length===3);await noOverflow();
  await page.getByRole('button',{name:'Фильтры'}).click();await page.getByLabel('Статус заказа',{exact:true}).selectOption('FUNDS_CONFIRMED');await page.waitForFunction(()=>document.querySelectorAll('.usd-co-order').length===2);
  await page.getByLabel('Склад',{exact:true}).selectOption('warehouse-stage');await page.getByLabel('Получение',{exact:true}).selectOption('EVENT');await page.getByRole('button',{name:/Открыть заказ №ca700001/i}).waitFor();
  if(output&&[390,1440].includes(width))await page.screenshot({path:join(output,`${engine}-${width}-filters.png`),fullPage:true});await noOverflow();
  await page.getByRole('button',{name:'Сбросить фильтры'}).click();await page.waitForFunction(()=>document.querySelectorAll('.usd-co-order').length===3);
  await setQueue('Все заказы');await page.waitForFunction(()=>document.querySelectorAll('.usd-co-order').length===20);
  await page.getByLabel('Тип поиска').selectOption('usd');await page.getByLabel('Полный USD ID').fill('bad-code');await page.getByRole('button',{name:'Найти'}).click();await page.getByRole('alert').getByText('Вставьте полный USD ID из 48 символов.').waitFor();
  await page.getByLabel('Полный USD ID').fill(privateToken);await page.getByRole('button',{name:'Найти'}).click();await page.waitForFunction(()=>document.querySelectorAll('.usd-co-order').length===2);
  assert.equal(await page.getByLabel('Полный USD ID').inputValue(),'');assert.ok(!(await page.locator('body').innerText()).includes(privateToken));assert.ok(!page.url().includes(privateToken));
  assert.equal(await page.evaluate(token=>Object.values(localStorage).some(x=>x.includes(token))||Object.values(sessionStorage).some(x=>x.includes(token)),privateToken),false);
  await page.getByRole('button',{name:'Сбросить поиск'}).click();await page.waitForFunction(()=>document.querySelectorAll('.usd-co-order').length===20);
  await page.getByLabel('Тип поиска').selectOption('order');await page.getByLabel('Номер заказа').fill('ffff');await page.getByRole('button',{name:'Найти'}).click();await page.getByRole('heading',{name:'По заданным условиям заказов нет'}).waitFor();
  await page.getByRole('button',{name:'Сбросить поиск'}).click();await page.waitForFunction(()=>document.querySelectorAll('.usd-co-order').length===20);
  if(width===390){
   failList=true;await page.getByRole('button',{name:'Обновить'}).click();await page.getByRole('alert').getByText('Заказы не загружены').waitFor();await page.getByRole('button',{name:'Повторить'}).click();await page.waitForFunction(()=>document.querySelectorAll('.usd-co-order').length===20);
   slowAll=true;await page.getByRole('button',{name:'Обновить'}).click();await setQueue('Нужна сверка');await page.waitForFunction(()=>document.querySelectorAll('.usd-co-order').length===3);await page.waitForTimeout(500);assert.equal(await page.locator('.usd-co-order').count(),3);
   await page.evaluate(()=>window.dispatchEvent(new Event('usd:auth-context-changed')));await page.getByText('Сеанс изменился. Откройте раздел заказов заново.').waitFor();assert.equal(await page.locator('.usd-co-order').count(),0);
  }
  assert.deepEqual(errors,[]);await noOverflow();await context.close();console.log(`${engine} ${width}: real component rendered; list/paging/detail, independent statuses, queue/filter/search, keyboard focus and no overflow passed`);
 }
 const usdReads=requests.filter(r=>r.filter?.usdId);assert.ok(usdReads.length>=widths.length);assert.ok(usdReads.every(r=>r.method==='POST'&&!r.path.includes(privateToken)));assert.deepEqual(unexpected,[]);
 if(output)await writeFile(join(output,`${engine}-contract.json`),JSON.stringify({requests:requests.length,privateSearches:usdReads.length,unexpected:unexpected.length},null,2));
}finally{await browser.close();await new Promise(r=>server.close(r));await rm(bundle,{recursive:true,force:true});}
