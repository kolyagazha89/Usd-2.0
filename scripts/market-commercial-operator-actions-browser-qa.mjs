// Real Admin Market, Inspection and owner USD ID routes against a local, synthetic HTTP contract.
// This intentionally never contacts provider endpoints or the production application.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {projectCommercialOperatorOrder,projectCommercialOperatorDetail} from '../backend/src/market/market-commercial-operator-model.ts';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';

const frontend=resolve('frontend'),tool=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const {build}=createRequire(join(frontend,'package.json'))('esbuild'),{AxeBuilder}=tool('@axe-core/playwright');
const decodeQr=createRequire(join(frontend,'package.json'))('jsqr');
const out=process.env.USD_QA_ARTIFACTS&&resolve(process.env.USD_QA_ARTIFACTS),engine=process.env.USD_BROWSER_ENGINE??'chromium';
if(out)await mkdir(out,{recursive:true});
const temp=await mkdtemp(join(tmpdir(),'usd-market-operator-ui-'));
const buyer='a'.repeat(48),proof='v'.repeat(43),orderId='ca700001-3323-4635-be91-fb31a6e2aff2',order2='ca700002-3323-4635-be91-fb31a6e2aff2';
const actor={id:'fixture-admin',role:'ADMIN',email:'qa@example.invalid',emailVerifiedAt:new Date().toISOString()};
const point={id:'warehouse-fixture',name:'Пункт выдачи на финале',isActive:true,pickupNote:''};
const stage={id:'stage-fixture',name:'Финал чемпионата',city:'Екатеринбург',stageNumber:7,status:'PUBLISHED',date:'2030-07-14T05:00:00Z',startDate:'2030-07-14T05:00:00Z',dateStart:'2030-07-14T05:00:00Z',venueActive:true};
const scope={warehouseId:point.id,stageId:stage.id},line={lineId:'line-fixture',skuCode:'USD-001-BLACK-L',quantity:2,returnableQuantity:0};
const prefix='/market/admin/commercial/orders',orderPath=prefix+'/'+orderId;
const externalRefundId='external-fixture-refund',externalPath=orderPath+'/refunds/'+externalRefundId+'/external-evidence';
let externalMismatch=false,externalEligible=false,externalRequestKey='',externalRecorded=false;
const now=new Date('2026-12-26T01:00:00Z');
const movement={inventoryId:'stock-fixture',kind:'RESERVE',onHandDelta:0,reservedDelta:2,quarantineDelta:0};
const receipt={orderId,kind:'PREPAYMENT',shopId:'merchant-fixture',paymentId:'payment-fixture',providerReceiptId:'prepayment-fixture',snapshotDigest:'digest-fixture',amountMinor:398000,registeredAt:now};
let phase='unassembled',accessible=true,allowReadback=true,unknownNextReturn=false,returnKey='',apiCalls=[],unexpected=[];
let courier=false,courierState='NEW',docReady=false,providerDelivered=false,reverseRequested=false,refusalRequested=false;
const forward='00000000721',reverse='00000000722',shippingPath=prefix+'/'+orderId+'/delivery';
const courierFlags={assemble:false,submit:false,reconcile:false,cancel:false,dispatch:false,requestWaybill:false,downloadWaybill:false,requestBarcode:false,downloadBarcode:false,returnIntake:false,returnRefusal:false,requestRefusal:false,requestFullCustomerReturn:false};
const syntheticPdf='%PDF-1.4\n% Synthetic loopback QA bytes, not a waybill.\n%%EOF';
function shipment(){return courierState==='NEW'?null:{state:courierState,tracking:['REGISTERED','CARRIER_CUSTODY_REVIEW','DISPATCHED','DELIVERED'].includes(courierState)?forward:null,reviewCode:null,carrierState:({REGISTERED:'REGISTERED',CARRIER_CUSTODY_REVIEW:'IN_TRANSIT',DISPATCHED:'IN_TRANSIT',DELIVERED:'DELIVERED'})[courierState]??null,carrierStatusAt:now.toISOString(),carrierCheckedAt:now.toISOString(),dispatchedAt:['DISPATCHED','DELIVERED'].includes(courierState)?now.toISOString():null,confirmedRemoval:false,refusalRequested,clientReturnRequested:reverseRequested,waybill:docReady?'READY_TO_CHECK':'NOT_REQUESTED',barcode:'NOT_REQUESTED'};}
const issuedRequests=new Map();
function order(orderRef=orderId){
 return {id:orderRef,state:phase==='external-registered'?'REFUNDED':'FUNDS_CONFIRMED',currency:'RUB',goodsMinor:398000,feeMinor:0,totalMinor:398000,warehouseId:point.id,warehouseLabel:point.name,receivingMethod:courier?'COURIER':'EVENT',stageId:courier?null:stage.id,locationLabel:courier?'Доставка · Екатеринбург':point.name,createdAt:now,expiresAt:new Date(now.getTime()+600_000),paidAt:now,closedAt:phase==='external-registered'?now:null,
 paymentIntent:{state:'VERIFIED_PAID',amountMinor:398000,currency:'RUB',providerId:receipt.paymentId,shopId:receipt.shopId,snapshotDigest:receipt.snapshotDigest,observedAt:now,reviewAt:null,reviewReason:null,dispatchState:'CLAIMED',claimedAt:now,notSentAt:null,lastOutcome:'SUCCEEDED'},
 lines:[{id:line.lineId,inventoryId:movement.inventoryId,skuCode:line.skuCode,title:'Толстовка USD Motorsport с очень длинным названием',variant:'Чёрный · L',color:'Чёрный',size:'L',priceMinor:199000,quantity:2,subtotalMinor:398000,stockLinks:[{kind:'RESERVE',movement}]}],
 fulfillment:{prepaymentState:'REGISTERED',prepaymentReceipt:{...receipt,orderId:orderRef},checkedAt:now,assembledAt:phase==='unassembled'?null:now},
 ...(['issued','settled','returned','external-review','external-registered'].includes(phase)&&orderRef===orderId?{handovers:[{id:'handover-fixture',amountMinor:398000,issuedAt:now,fiscalState:phase==='issued'?'AWAITING':'REGISTERED',fiscalProviderId:phase==='issued'?null:'settlement-fixture',fiscalObservedProviderId:null,fiscalReviewCode:null,fiscalReceipt:phase==='issued'?null:{...receipt,kind:'SETTLEMENT',providerReceiptId:'settlement-fixture'},lines:[{orderLineId:line.lineId,quantity:2,movement:{...movement,kind:'ISSUE',reservedDelta:-2,onHandDelta:-2,operationKey:'handover-fixture'}}]}]}:{}),
 ...(['external-review','external-registered'].includes(phase)?{refundIntents:[{id:externalRefundId,sequence:1,kind:'POST_ISSUE_RETURN',state:phase==='external-registered'?'REGISTERED':'EXTERNAL_FISCAL_RECONCILIATION',amountMinor:398000,
 refundDelivery:false,createdAt:now,observedAt:phase==='external-registered'?now:null,reviewCode:phase==='external-registered'?null:'FULL_AFTER_ISSUE_UNSUPPORTED',providerRefundId:phase==='external-registered'?'synthetic-external-provider':null,refundReceipt:phase==='external-registered'?{...receipt,kind:'REFUND',providerReceiptId:'synthetic-external-registered-receipt'}:null,
 lines:[{orderLineId:line.lineId,quantity:2,disposition:null,decidedAt:null,quarantineMovement:{...movement,kind:'QUARANTINE',reservedDelta:0,
 quarantineDelta:2,operationKey:externalRefundId},dispositionMovement:null}]}]}:{})};
}
function flags(){if(courier)return {paymentReconcile:false,prepaymentRefresh:false,assemble:false,handover:false,settlementDispatch:false,settlementReconcile:false,cancelBeforeIssue:false,returnIntake:false,handoverId:null,orderLines:[{...line,returnableQuantity:courierState==='DELIVERED'?returnKey?1:2:0}],refunds:[]};return {paymentReconcile:false,prepaymentRefresh:false,assemble:phase==='unassembled',handover:phase==='assembled',settlementDispatch:false,settlementReconcile:phase==='issued',handoverId:['issued','settled','returned','external-review','external-registered'].includes(phase)?'handover-fixture':null,cancelBeforeIssue:false,returnIntake:phase==='settled',orderLines:[{...line,returnableQuantity:phase==='settled'?2:0}],refunds:phase==='external-review'?[{id:externalRefundId,sequence:1,dispatch:false,reconcile:false,externalEvidence:true,externalAdjudicationAvailable:externalEligible,dispositionLineIds:[]}]:phase==='external-registered'?[{id:externalRefundId,sequence:1,dispatch:false,reconcile:false,externalEvidence:false,externalAdjudicationAvailable:false,dispositionLineIds:[line.lineId],dispositionLines:[{lineId:line.lineId,skuCode:line.skuCode,quantity:2}]}]:[]};}
const json=(res,data,status=200)=>res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'private, no-store'}).end(JSON.stringify(data));
function reset(){externalMismatch=false;externalEligible=false;externalRequestKey='';externalRecorded=false;courier=false;courierState='NEW';docReady=false;providerDelivered=false;reverseRequested=false;refusalRequested=false;phase='unassembled';accessible=true;allowReadback=true;unknownNextReturn=false;returnKey='';apiCalls=[];unexpected=[];issuedRequests.clear();}
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://127.0.0.1'),path=url.pathname;
  if(path==='/fixture.js'||path==='/fixture.css')return res.writeHead(200,{'Content-Type':path.endsWith('.js')?'application/javascript':'text/css'}).end(await readFile(join(temp,path.slice(1))));
  if(req.method==='GET'&&['/identity','/admin/market','/admin/inspections'].includes(path))return res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><html lang="ru"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><title>USD · проверка интерфейса</title></head><body><main id="root"></main><script type="module" src="/fixture.js"></script></body></html>');
  if(path==='/auth/refresh')return json(res,{user:actor,accessToken:'synthetic-operator-only'});
  assert.equal(req.headers.authorization,'Bearer synthetic-operator-only');
  let body=null;if(req.method==='POST'){let text='';for await(const chunk of req)text+=chunk;body=JSON.parse(text||'{}');}
  apiCalls.push({path,body,method:req.method,query:Object.fromEntries(url.searchParams)});
  if(path==='/market/status')return json(res,{enabled:true,storefrontOpen:false,stockOperations:true,sandbox:false});
  if(path==='/market/admin')return json(res,{products:[],points:[point],hasMore:false});
  if(path===prefix+'/access')return json(res,{available:accessible});
  if(path===prefix&&req.method==='POST')return json(res,{items:[projectCommercialOperatorOrder(order(),now)],total:1,nextCursor:null});
  if(path===orderPath&&req.method==='GET'){
   const detail=projectCommercialOperatorDetail(order(),now);
   if(externalRecorded&&phase==='external-registered')detail.refundItems=detail.refundItems.map(item=>({...item,proofKind:'EXTERNAL'}));
   return json(res,detail);
  }
  if(path===orderPath+'/actions'&&req.method==='GET')return json(res,flags());
  if(path===externalPath&&req.method==='POST'){
   assert.equal(phase,'external-review');assert.equal(externalEligible,true);assert.equal(externalMismatch,false);
   assert.equal(Object.keys(body).join(','),'requestKey');assert.match(body.requestKey,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i);
   if(!externalRequestKey){externalRequestKey=body.requestKey;return json(res,{message:'upstream result unknown'},503);}
   assert.equal(body.requestKey,externalRequestKey);externalRecorded=true;phase='external-registered';return json(res,{message:'upstream result unknown'},503);
  }
  if(path===externalPath+'/submitted/'+externalRequestKey&&req.method==='GET'){
   if(!externalRecorded)return json(res,{message:'not observed'},404);
   return json(res,{orderId,refundId:externalRefundId,state:'REGISTERED',proofKind:'EXTERNAL',amountMinor:398000,registeredAt:now.toISOString(),confirmedAt:now.toISOString(),canDispatch:false,canRestock:false});
  }
  if(path===externalPath){
   assert.equal(req.method,'GET');assert.equal(body,null);assert.equal(phase,'external-review');
   const common={orderId,refundId:externalRefundId,checkedAt:now.toISOString(),canDispatch:false,canRestock:false,ledgerState:'EXTERNAL_FISCAL_RECONCILIATION'};
   return json(res,externalMismatch?{...common,state:'REVIEW',reason:'FISCAL_MISMATCH'}:{...common,state:'EXACT_EXTERNAL_EVIDENCE',amountMinor:398000,receiptRegisteredAt:now.toISOString()});
  }
  if(courier&&path===shippingPath)return json(res,{shipment:shipment(),actions:{...courierFlags,assemble:courierState==='NEW',submit:courierState==='PACKED',reconcile:!['NEW','PACKED'].includes(courierState),cancel:courierState==='REGISTERED',dispatch:courierState==='CARRIER_CUSTODY_REVIEW',requestWaybill:courierState==='REGISTERED'&&!docReady,downloadWaybill:docReady,returnIntake:courierState==='DELIVERED'&&!returnKey,requestRefusal:courierState==='DISPATCHED'&&!refusalRequested,requestFullCustomerReturn:courierState==='DELIVERED'&&!returnKey&&!reverseRequested}});
  if(courier&&path===shippingPath+'/assemble'){
   assert.deepEqual(body,{warehouseId:point.id,lines:[{lineId:line.lineId,quantity:2,netWeightGrams:675}]});assert.equal(courierState,'NEW');courierState='PACKED';return json(res,shipment());
  }
  if(courier&&path===shippingPath+'/submit'){assert.deepEqual(body,{});assert.equal(courierState,'PACKED');courierState='REGISTERING';return json(res,shipment());}
  if(courier&&path===shippingPath+'/reconcile'){
   assert.deepEqual(body,{});
   if(courierState==='REGISTERING')courierState='REGISTERED';
   else if(courierState==='REGISTERED')courierState='CARRIER_CUSTODY_REVIEW';
   else if(courierState==='DISPATCHED'&&providerDelivered)courierState='DELIVERED';
   return json(res,shipment());
  }
  if(courier&&path===shippingPath+'/documents/waybill'){
   if(req.method==='POST'){assert.deepEqual(body,{});docReady=true;return json(res,shipment());}
   assert.equal(docReady,true);return res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'private, no-store'}).end(syntheticPdf);
  }
  if(courier&&path===shippingPath+'/dispatch'){
   assert.deepEqual({...body,requestKey:undefined},{warehouseId:point.id,tracking:forward,physicalTransferred:true,requestKey:undefined});assert.equal(courierState,'CARRIER_CUSTODY_REVIEW');courierState='DISPATCHED';issuedRequests.set(body.requestKey,'CARRIER_DISPATCH');return json(res,{message:'gateway did not receive upstream response'},503);
  }
  if(courier&&path.startsWith(shippingPath+'/requests/'))return json(res,{result:issuedRequests.get(path.split('/').at(-1))==='CARRIER_DISPATCH'?'RECORDED':'NOT_OBSERVED'});
  if(courier&&path===shippingPath+'/request-customer-return'){assert.deepEqual(body,{});assert.equal(courierState,'DELIVERED');assert.equal(reverseRequested,false);reverseRequested=true;return json(res,{message:'gateway did not receive upstream response'},503);}
  if(courier&&path===shippingPath+'/request-refusal'){assert.deepEqual(body,{});assert.equal(courierState,'DISPATCHED');assert.equal(refusalRequested,false);refusalRequested=true;return json(res,shipment());}
  if(courier&&path===shippingPath+'/return-intake'){
   assert.deepEqual({...body,requestKey:undefined},{warehouseId:point.id,reverseTracking:reverse,physicalReceived:true,reason:'CUSTOMER_RETURN',lines:[{lineId:line.lineId,quantity:1}],requestKey:undefined});assert.equal(returnKey,'');returnKey=body.requestKey;issuedRequests.set(returnKey,'RETURN_INTAKE');return json(res,{message:'gateway did not receive upstream response'},503);
  }
  if(path===orderPath+'/assemble'){
   assert.deepEqual(body,{...scope,lines:[{lineId:line.lineId,quantity:2}]});assert.equal(phase,'unassembled');phase='assembled';return json(res,{assembledAt:now});
  }
  if(path===prefix+'/pickup/context'){assert.equal(url.searchParams.get('stageId'),stage.id);return json(res,{...scope,stageName:stage.name,warehouseName:point.name});}
  if(path===prefix+'/pickup/preview'){
   assert.deepEqual(body,{...scope,proof,sportsToken:buyer});
   assert.equal(phase,'assembled');
   return json(res,{orders:[orderId,order2].map(id=>({id,location:point.name,method:'EVENT',items:[{id:line.lineId,title:'Толстовка USD Motorsport с очень длинным названием',variant:'Чёрный · L',quantity:2,issuedQuantity:0}]})),expiresAt:new Date(Date.now()+110_000).toISOString()});
  }
  if(path===orderPath+'/handover'){
   assert.deepEqual({...body,requestKey:undefined},{...scope,proof,sportsToken:buyer,requestKey:undefined,lines:[{lineId:line.lineId,quantity:2}],physicalHandoverConfirmed:true});
   assert.match(body.requestKey,/^[a-f0-9-]{36}$/);assert.equal(phase,'assembled');phase='issued';
   issuedRequests.set(body.requestKey,'HANDOVER');return json(res,{message:'gateway did not receive upstream response'},503);
  }
  if(path===orderPath+'/settlement/handover-fixture/reconcile'){assert.deepEqual(body,{});phase='settled';return json(res,{fiscalState:'REGISTERED'});}
  if(path===orderPath+'/refunds/intake'){
   assert.deepEqual({...body,requestKey:undefined},{requestKey:undefined,reason:'CUSTOMER_RETURN',physicalReceived:true,lines:[{lineId:line.lineId,quantity:1}]});
   assert.match(body.requestKey,/^[a-f0-9-]{36}$/);returnKey=body.requestKey;
   if(unknownNextReturn){allowReadback=false;unknownNextReturn=false;return json(res,{message:'gateway did not receive upstream response'},503);}
   throw new Error('Second physical intake submitted');
  }
  if(path.startsWith(orderPath+'/requests/')){
   const requestKey=path.split('/').at(-1);
   return json(res,{result:allowReadback&&issuedRequests.get(requestKey)===url.searchParams.get('action')?'RECORDED':'NOT_OBSERVED'});
  }
  if(path==='/market/commercial/pickup-proof/status')return json(res,{enabled:true,scopes:[{...scope,label:point.name},{warehouseId:'shop-fixture',stageId:null,label:'Магазин USD'}]});
  if(path==='/market/commercial/pickup-proof'){
   assert.deepEqual(body,scope);return json(res,{proof,expiresAt:new Date(Date.now()+110_000).toISOString()});
  }
  if(path==='/participants/me/usd-id')return json(res,{token:buyer,path:'/usd-id/'+buyer});
  if(path==='/stages')return json(res,[stage]);
  if(path===`/inspections/usd-id/${buyer}`)return json(res,{id:'participant-fixture',firstName:'Никита',lastName:'Проверочный',registrations:[]});
  if(path==='/registrations')return json(res,{items:[],total:0});
  if(path==='/favicon.ico')return res.writeHead(204).end();
  unexpected.push({path,method:req.method});return json(res,{message:'unknown fixture route'},404);
 }catch(error){unexpected.push(error.message);return json(res,{message:'fixture assertion failed'},500);}
});
await new Promise(ready=>server.listen(0,'127.0.0.1',ready));
const origin='http://127.0.0.1:'+server.address().port;
const idUrl=origin+'/usd-id/'+buyer+'#market-live-pickup='+proof;
await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import './src/styles.css';
 import AdminMarket from './src/market/AdminMarket';import UsdIdCard from './src/participant/UsdIdCard';import {InspectionsPage} from './src/admin/InspectionsPage';import {refresh} from './src/api';
 const PageFrame=({children,title,subtitle}:any)=><><h1>{title}</h1>{subtitle&&<p>{subtitle}</p>}{children}</>;
 const go=(path:string)=>{location.href=path};const session=await refresh(); const render=location.pathname==='/identity'?<UsdIdCard participantId="participant-fixture" defaultExpanded showWhenUnavailable allowPermanentDownload/>:location.pathname==='/admin/inspections'?<InspectionsPage user={session!.user} go={go} PageFrame={PageFrame} Empty={({text}:any)=><p>{text}</p>} LoadingPage={()=><p>Загрузка…</p>} SearchableSelect={()=>null} displayCarName={()=>'Lada'} enumLabel={String}/>:<AdminMarket PageFrame={PageFrame} operatorId="fixture-admin" routePath="/admin/market" go={go}/>;
 createRoot(document.getElementById('root')!).render(render);`,resolveDir:frontend,sourcefile:'fixture-operator-actions.tsx',loader:'tsx'},bundle:true,format:'esm',target:'es2022',jsx:'automatic',outfile:join(temp,'fixture.js'),define:{'import.meta.env':JSON.stringify({VITE_API_URL:origin})},logLevel:'warning'});
const browser=await tool('playwright')[engine].launch(getBrowserLaunchOptions());
async function qrValue(svg){
 const image=await svg.evaluate(async el=>{
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(el)],{type:'image/svg+xml'}));
  try{const img=new Image();img.src=url;await img.decode();const canvas=document.createElement('canvas');canvas.width=canvas.height=256;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,256,256);return Array.from(ctx.getImageData(0,0,256,256).data);}finally{URL.revokeObjectURL(url);}
 });
 return decodeQr(Uint8ClampedArray.from(image),256,256)?.data;
}
const widths=(process.env.USD_QA_WIDTHS??'320,375,390,430,768,1024,1440,1920').split(',').map(Number);
const evidence=[];
try{
 for(const width of widths){
  reset();const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(7500);page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const button=(name,element=page)=>element.getByRole('button',{name,exact:true});
  const status=(text)=>page.getByText(text,{exact:true});
  const noOverflow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&Array.from(document.querySelectorAll('.usd-co-action-panel :is(button,input,select),.venue-entry :is(button,input,select)')).filter(el=>el.getBoundingClientRect().width>0).every(el=>el.getBoundingClientRect().right<=innerWidth+1&&el.getBoundingClientRect().left>=-1)),`${engine} ${width}px overflow`);
  const guard=async()=>assert.equal(await page.evaluate(({proof,buyer})=>[location.href,...Object.values(localStorage),...Object.values(sessionStorage)].some(value=>value.includes(proof)||value.includes(buyer)),{proof,buyer}),false);
  const capture=async(name)=>{if(out&&[390,1440].includes(width))await page.screenshot({path:join(out,`${engine}-${width}-${name}.png`),fullPage:true});};
  accessible=false;await page.goto(origin+'/admin/market?tab=orders');await page.getByText('Коммерческие заказы сейчас недоступны.',{exact:false}).first().waitFor();
  assert.equal(apiCalls.filter(e=>e.path===prefix).length,0);
  accessible=true;await page.reload();await page.getByRole('heading',{name:'Коммерческие заказы'}).waitFor();
  await page.getByRole('button',{name:/Открыть заказ №ca700001/i}).click();
  await button('Подтвердить сборку').click();
  assert.ok(await button('Подтвердить сборку').isDisabled());
  await page.getByLabel('Все позиции собраны и сверены.').check();await button('Подтвердить сборку').click();
  await button('Выдать по USD ID').click();await noOverflow();
  await page.getByText('Вставить ссылку или код',{exact:true}).click();
  const paste=page.getByLabel('Ссылка или код USD ID');
  await paste.fill(origin+'/usd-id/'+buyer+'#market-pickup='+proof);await button('Проверить USD ID').click();
  await status('Нужен свежий USD ID для получения заказа. Постоянный или тестовый QR не подходит.').waitFor();
  assert.equal(apiCalls.filter(e=>e.path.endsWith('/pickup/preview')).length,0);
  await paste.fill(idUrl);await button('Проверить USD ID').click();
  await page.getByLabel('Все позиции фактически переданы покупателю.').waitFor();assert.equal(await page.getByLabel('Готовый заказ',{exact:true}).count(),0);
  assert.ok(await button('Подтвердить выдачу').isDisabled());await noOverflow();await capture('handover');
  if([390,1440].includes(width)){
   const axe=await new AxeBuilder({page}).include('.usd-co-action-panel').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();assert.deepEqual(axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),[]);
  }
  await page.getByLabel('Все позиции фактически переданы покупателю.').check();await button('Подтвердить выдачу').click();
  await button('Сверить чек передачи').click();assert.equal(apiCalls.filter(e=>e.path===orderPath+'/handover').length,1);await guard();
  await button('Принять возврат').click();
  await page.getByRole('spinbutton',{name:/Толстовка/}).fill('1');await page.getByLabel('Эти позиции действительно приняты от покупателя.').check();
  unknownNextReturn=true;await button('Принять возврат').click();await status('Запись не подтверждена. Не повторяйте операцию и не передавайте товар повторно до сверки.').waitFor();
  await page.reload();await status('Операция ожидает сверки').waitFor();assert.equal(await button('Принять возврат').count(),0);await guard();await capture('uncertainty');
  await button('Сверить запись').click();await status('Запись не подтверждена. Не повторяйте операцию и не передавайте товар повторно до сверки.').waitFor();
  assert.equal(apiCalls.filter(e=>e.path===orderPath+'/refunds/intake').length,1);
  issuedRequests.set(returnKey,'RETURN_INTAKE');allowReadback=true;phase='returned';await button('Сверить запись').click();await status('Сервер подтвердил операцию. Не повторяйте её.').waitFor();await guard();
  await noOverflow();
  if([390,1440].includes(width)){
   // Drain the verified readback-triggered refresh before intentionally replacing
   // the whole document. WebKit otherwise reports a cancelled intercepted fetch.
   await status('Нет доступных действий. Для операций на складе, оплаты и чеков действуют независимые условия.').waitFor();
   await page.waitForLoadState('networkidle');
   phase='external-review';externalMismatch=false;
   await button('Обновить').click();
   const external=button('Сверить внешний возврат №1');
   await external.waitFor();assert.equal(await external.evaluate(el=>el.classList.contains('usd-co-primary')),false);
   const writes=apiCalls.filter(e=>e.method==='POST'&&e.path.startsWith(orderPath+'/refunds/')).length;
   await external.click();
   await page.getByText('В ЮKassa найдены совпадающие внешний возврат',{exact:false}).waitFor();await external.waitFor();
   assert.equal(await status('Сервер подтвердил операцию. Не повторяйте её.').count(),0);
   assert.equal(await button('Отправить возврат №1').count(),0);assert.equal(await button('Учесть подтверждённый возврат №1').count(),0);
   assert.equal(await button('Обработать карантин · №1').count(),0);
   assert.equal(apiCalls.filter(e=>e.method==='GET'&&e.path===externalPath).length,1);await noOverflow();await capture('external-refund-evidence');
   externalMismatch=true;await external.click();
   await page.getByText('Кассовый чек не подтверждает корректный возврат после выдачи.',{exact:false}).waitFor();await external.waitFor();
   assert.equal(apiCalls.filter(e=>e.method==='POST'&&e.path.startsWith(orderPath+'/refunds/')).length,writes);
   assert.equal(apiCalls.filter(e=>e.method==='GET'&&e.path===externalPath).length,2);
   // The new local ledger action is independently gated, and a fresh exact
   // observation is required before the operator can deliberately confirm it.
   externalEligible=true;await button('Обновить').click();await external.waitFor();
   const adjudicate=button('Учесть подтверждённый возврат №1');
   assert.equal(await adjudicate.count(),0);await external.click();await external.waitFor();assert.equal(await adjudicate.count(),0);
   externalMismatch=false;await external.click();await adjudicate.waitFor();await adjudicate.click();assert.ok(await adjudicate.isDisabled());
   assert.equal(apiCalls.filter(e=>e.method==='POST'&&e.path===externalPath).length,0);
   await noOverflow();await capture('external-refund-adjudication');
   await page.getByLabel('Подтверждаю учёт уже совершённого возврата и зарегистрированного чека. Деньги и товар не перемещаются.').check();await adjudicate.click();
   await status('Операция ожидает сверки').waitFor();await page.getByText('Запись внешнего возврата не подтверждена.',{exact:false}).waitFor();
   assert.equal(apiCalls.filter(e=>e.method==='POST'&&e.path===externalPath).length,1);assert.equal(apiCalls.filter(e=>e.method==='GET'&&e.path.includes('/external-evidence/submitted/')).length,1);
   assert.equal(await button('Обработать карантин · №1').count(),0);
   await page.reload();await status('Операция ожидает сверки').waitFor();await button('Сверить запись').click();
   await button('Снова сверить внешние сведения').click();
   const retry=button('Повторить учёт с тем же номером');await retry.waitFor();assert.ok(await retry.isDisabled());await noOverflow();await capture('external-refund-recovery');
   await page.getByLabel('Подтверждаю повтор учёта с прежним номером. Деньги и товар не перемещаются.').check();await retry.click();
   await page.getByText('Внешний возврат и чек учтены в USD.',{exact:false}).waitFor();await button('Обработать карантин · №1').waitFor();
   const submissions=apiCalls.filter(e=>e.method==='POST'&&e.path===externalPath);
   assert.equal(submissions.length,2);assert.equal(submissions[0].body.requestKey,submissions[1].body.requestKey);
   assert.equal(apiCalls.filter(e=>e.path.endsWith('/disposition')).length,0);assert.equal(await adjudicate.count(),0);
   await page.getByText('Учтён внешний возврат · отдельное подтверждение',{exact:true}).waitFor();
   await noOverflow();await capture('external-refund-registered');

   await page.waitForLoadState('networkidle');
   await page.goto(origin+'/identity');await page.getByLabel('Точка выдачи',{exact:true}).waitFor();assert.equal(apiCalls.filter(e=>e.path==='/market/commercial/pickup-proof').length,0);
   await page.getByLabel('Точка выдачи',{exact:true}).selectOption({label:point.name});const buyerQr=page.getByRole('img',{name:'USD ID для получения заказа'});await buyerQr.waitFor();assert.equal(await qrValue(buyerQr),idUrl);await guard();await capture('identity');
   await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));await buyerQr.waitFor({state:'detached'});assert.equal(await buyerQr.count(),0);
   phase='assembled';await page.goto(origin+'/admin/inspections?stageId='+stage.id);await button('Сканировать USD ID').click();
   await page.getByLabel('Или вставьте ссылку из QR-кода').fill(idUrl);await button('Найти по коду').click();
   await page.getByRole('heading',{name:'Проверочный Никита'}).waitFor();await status('Готово к выдаче: 2').waitFor();
   await button('Выдача заказа').click();await page.getByLabel('Готовый заказ',{exact:true}).selectOption(orderId);await noOverflow();await capture('inspection');
   await page.getByLabel('Все позиции фактически переданы покупателю.').check();await button('Подтвердить выдачу').click();
   await status('Готово к выдаче: 1').waitFor();assert.equal(await page.getByRole('heading',{name:/Заказ №CA700002/}).count(),1);await guard();
  }
  if(process.env.USD_COMMERCIAL_QA_COURIER==='1'){
   await page.waitForLoadState('networkidle');
   courier=true;phase='unassembled';returnKey='';await page.goto(origin+'/admin/market?tab=orders&order='+orderId);
   const ship=page.getByRole('region',{name:'Доставка СДЭК'});
   await button('Зафиксировать сборку',ship).click();await ship.getByRole('spinbutton',{name:/Толстовка/}).fill('675');
   await ship.getByLabel('Посылки собраны, товар и вес сверены.').check();await button('Зафиксировать сборку',ship).click();
   await button('Зарегистрировать отправление',ship).click();await ship.getByLabel('Подтверждаю операцию по этому отправлению.').check();await button('Зарегистрировать отправление',ship).click();
   await ship.getByText('Регистрация в СДЭК проверяется',{exact:true}).waitFor();await button('Сверить отправление',ship).click();
   await button('Подготовить накладную',ship).click();const download=page.waitForEvent('download');await button('Скачать накладную PDF',ship).click();assert.equal((await download).suggestedFilename(),'USD-CDEK-waybill.pdf');
   await button('Сверить отправление',ship).click();await button('Учесть передачу СДЭК',ship).click();
   await ship.getByLabel('Номер с накладной СДЭК').fill(reverse);await ship.getByLabel('Все посылки фактически переданы СДЭК.').check();assert.ok(await button('Учесть передачу СДЭК',ship).isDisabled());
   await ship.getByLabel('Номер с накладной СДЭК').fill(forward);await ship.getByLabel('Все посылки фактически переданы СДЭК.').check();await noOverflow();await capture('courier-handover');
   await button('Учесть передачу СДЭК',ship).click();await ship.getByText('Передача СДЭК учтена',{exact:true}).waitFor();
   assert.equal(apiCalls.filter(e=>e.path===shippingPath+'/dispatch').length,1);assert.equal(apiCalls.filter(e=>e.path.startsWith(shippingPath+'/requests/')).length,1);
   providerDelivered=true;await button('Сверить отправление',ship).click();
   await button('Принять возврат СДЭК',ship).click();await ship.getByRole('spinbutton',{name:/Толстовка/}).fill('1');await ship.getByLabel('Номер обратной накладной').fill(forward);await ship.getByLabel('Указанные позиции фактически получены.').check();assert.ok(await button('Принять возврат СДЭК',ship).isDisabled());await ship.getByLabel('Номер обратной накладной').fill(reverse);await ship.getByLabel('Указанные позиции фактически получены.').check();await button('Принять возврат СДЭК',ship).click();
   await status('Сервер подтвердил операцию. Не повторяйте её.').waitFor();assert.equal(apiCalls.filter(e=>e.path===shippingPath+'/return-intake').length,1);
   await ship.getByText('Вручение подтверждено СДЭК',{exact:true}).waitFor();
   assert.equal(await page.evaluate(({forward,reverse})=>[location.href,...Object.values(localStorage),...Object.values(sessionStorage)].some(value=>value.includes(forward)||value.includes(reverse)),{forward,reverse}),false);
   // Separate synthetic order state: actual request buttons are not physical intake or a refund.
   await page.waitForLoadState('networkidle');returnKey='';reverseRequested=false;refusalRequested=false;courierState='DELIVERED';await page.goto(origin+'/admin/market?tab=orders&order='+orderId);
   await button('Оформить обратную доставку',ship).click();await ship.getByLabel('Подтверждаю операцию по этому отправлению.').check();await button('Оформить обратную доставку',ship).click();
   await ship.getByText('Запрос обратной доставки зарегистрирован.',{exact:false}).waitFor();assert.equal(await button('Оформить обратную доставку',ship).count(),0);assert.equal(apiCalls.filter(e=>e.path===shippingPath+'/request-customer-return').length,1);
   await page.waitForLoadState('networkidle');courierState='DISPATCHED';reverseRequested=false;refusalRequested=false;await page.goto(origin+'/admin/market?tab=orders&order='+orderId);
   await button('Запросить возврат невручённой посылки',ship).click();await ship.getByLabel('Подтверждаю операцию по этому отправлению.').check();await button('Запросить возврат невручённой посылки',ship).click();await ship.getByText('Запрос обратной доставки зарегистрирован.',{exact:false}).waitFor();assert.equal(await button('Запросить возврат невручённой посылки',ship).count(),0);assert.equal(apiCalls.filter(e=>e.path===shippingPath+'/request-refusal').length,1);
  }
  await noOverflow();assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  assert.equal(apiCalls.filter(e=>e.path.startsWith('/market/sandbox')).length,0);
  evidence.push({engine,width,handoverWrites:apiCalls.filter(e=>e.path.endsWith('/handover')).length,refundIntakes:apiCalls.filter(e=>e.path.endsWith('/refunds/intake')).length,scopedInspection:[390,1440].includes(width)});
  console.log(`${engine} ${width}: admitted admin UI, stock assembly, live USD ID, exact custody recovery and no horizontal overflow`);
  await context.close();
 }
 if(out)await writeFile(join(out,`${engine}-contract.json`),JSON.stringify(evidence,null,2));
}finally{await browser.close();await new Promise(r=>server.close(r));await rm(temp,{recursive:true,force:true});}
