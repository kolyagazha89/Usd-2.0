// Production React components and jsQR on loopback; API and video frames synthetic.
// Never contact a real USD service, payment provider, camera or stock database.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdtemp,mkdir,writeFile,rm,realpath} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const root=resolve('frontend'),tool=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const requireFrontend=createRequire(join(root,'package.json'));
const {build}=await import(pathToFileURL(requireFrontend.resolve('vite'))),{chromium,webkit}=tool('playwright');
const profile='c'.repeat(48),a='A'.repeat(43),b='B'.repeat(43),c='C'.repeat(43),d='D'.repeat(43);
const endpoint='/market/sandbox/desk/pickup-proof',api='https://candidate.invalid';
const scope={stageId:'fixture-stage',warehouseId:'fixture-point'};
const id='c702b471-3323-4635-be91-fb31a6e2aff2',outside='ee372739-1755-43e0-8d7f-8382d337e820';
const location={...scope,stageName:'Тестовый этап',warehouseName:'Точка у сцены'};
await mkdir(join(root,'node_modules','.cache'),{recursive:true});
const temp=await mkdtemp(join(await realpath(join(root,'node_modules','.cache')),'usd-event-pickup-'));
const evidence=process.env.USD_QA_ARTIFACT_DIR?resolve(process.env.USD_QA_ARTIFACT_DIR):null;
const events=[];
const remember=(event,details)=>{
 events.push({time:new Date().toISOString(),event,details});
 if(events.length>200)events.shift();
};
let browser,server,currentWidth,closingBrowser=false;
try{
 await writeFile(join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><div id=root></div><script type=module src="./fixture.tsx"></script>');
 await writeFile(join(temp,'fixture.tsx'),`
  import React,{useState} from 'react'; import {createRoot} from 'react-dom/client';
  import {logout} from '${join(root,'src/api.ts')}';window.signOut=logout;
  import UsdId from '${join(root,'src/participant/UsdIdCard.tsx')}';
  import {MarketPickupCode,MarketPickupDesk} from '${join(root,'src/market/MarketPickup.tsx')}';
  import {PremiumProvider} from '${join(root,'src/public/PremiumShell.tsx')}';
  import '${join(root,'src/participant/member-experience.css')}';
  import '${join(root,'src/market/market-event-pickup.css')}';
  import '${join(root,'src/market/market-retail.css')}';
  const args=new URLSearchParams(location.search);
  if(args.has('lan'))window.__USD_VENUE_MODE__=true;
  function CardFixture(){
   const [participantId,setParticipantId]=useState(args.has('athlete')?'synthetic-participant':undefined);
   window.setParticipantId=setParticipantId;
   return <UsdId participantId={participantId} defaultExpanded showWhenUnavailable/>;
  }
  createRoot(document.querySelector('#root')).render(args.has('desk')
   ?<div className="usd-market"><MarketPickupDesk eventProof operator onIssued={()=>{window.confirmed=(window.confirmed??0)+1}}/></div>
   :args.has('order')?<PremiumProvider go={()=>{}}><MarketPickupCode id={args.get('order')!} eventPilot/></PremiumProvider>
   :<CardFixture/>);`);
 await build({root:temp,configFile:false,plugins:[],logLevel:'warn',esbuild:{jsx:'automatic'},define:{'import.meta.env.VITE_API_URL':JSON.stringify(api)},
  build:{rollupOptions:{input:join(temp,'index.html')}}});
 const dist=join(temp,'dist');
 server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  const path=resolve(dist,'.'+url.pathname);
  res.on('finish',()=>remember('loopback response',{method:req.method,path:url.pathname,status:res.statusCode}));
  if(!path.startsWith(dist+sep)&&path!==dist){res.writeHead(404).end();return}
  try{
   const file=path===dist?join(dist,'index.html'):path;
   res.writeHead(200,{'Content-Type':({'.js':'application/javascript','.css':'text/css'}[extname(file)]??'text/html')}).end(await readFile(file));
  }catch{res.writeHead(404).end()}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port,engine=process.env.USD_QA_BROWSER??'chromium';
 if(evidence)await mkdir(evidence,{recursive:true});
 browser=await ({chromium,webkit})[engine].launch(getBrowserLaunchOptions());
 browser.on('disconnected',()=>{if(!closingBrowser)console.error(engine,currentWidth,'browser disconnected unexpectedly')});
 for(const width of (process.env.USD_QA_WIDTHS??'390,1440').split(',').map(Number)){
  currentWidth=width;events.length=0;
  const context=await browser.newContext({viewport:{width,height:820},serviceWorkers:'block'}),forbidden=[],errors=[];
  let tracing=false;
  try{
  if(evidence){await context.tracing.start({screenshots:true,snapshots:true,sources:false});tracing=true;}
  let active='',eligible=true,replacements=0,issued=0,readback=0,preview=0,mode='success',ready=false,scopeAllowed=true;
  let expires=Date.now()+60_000,last={},throttle='',throttleSeen=0,releaseThrottle;
  const gate=()=>({started:Promise.withResolvers(),reply:Promise.withResolvers()});
  const started=async g=>{
   let timer;
   try{await Promise.race([g.started.promise,new Promise((_,no)=>{timer=setTimeout(()=>no(new Error('expected pending request')),5_000)})])}
   finally{clearTimeout(timer)}
  };
  let holdPreview,holdIssue,holdSports,holdProof,sportsReads=0;
  const items=()=>[{id:'line-a',title:'Футболка',variant:'Чёрная M',quantity:2,issuedQuantity:issued}];
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url()),method=route.request().method();
   if(url.origin===origin)return route.continue();
   if(url.origin!==api){forbidden.push(url.href);return route.abort()}
   const cors={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type'};
   const json=(data,status=200)=>route.fulfill({json:data,status,headers:cors});
   if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
   const path=url.pathname;
   if(path==='/auth/logout'&&method==='POST')return json({});
   if(path==='/market/status')return json({enabled:true,storefrontOpen:true,sandbox:true,eventPickupProof:true});
   if(path==='/participants/me/usd-id'){
    sportsReads++;
    const held=holdSports;holdSports=undefined;
    if(held){held.started.resolve();await held.reply.promise}
    if(held?.fail)return json({message:'Спортивный USD ID временно недоступен'},503);
    const token=held?.token??profile;
    return json({path:'/usd-id/'+token,token});
   }
   if(path==='/market/sandbox/pickup-proof/status')return json({eligible});
   if(path==='/market/sandbox/pickup-proof'&&method==='POST'){
    if(throttle){const kind=throttle;throttleSeen++;
     if(kind==='delayed')await new Promise(resolve=>{releaseThrottle=resolve});
     return json({code:'MARKET_PICKUP_REMINT_COOLDOWN',message:'Подождите несколько секунд перед обновлением QR.',
      retryAfterMs:600,activeExpiresAt:kind==='other-point'?null:new Date(expires).toISOString()},429);
    }
    const held=holdProof;holdProof=undefined;
    if(held){held.started.resolve();await held.reply.promise}
    active=[a,b,c,d][replacements++]??d;
    return json({proof:active,simulation:true,expiresAt:new Date(expires).toISOString()},201);
   }
   if(path===endpoint+'/context')return scopeAllowed?json(location):json({message:'Not found'},404);
   if(path===endpoint+'/preview'&&method==='POST'){
    const body=route.request().postDataJSON();preview++;
    assert.deepEqual({stageId:body.stageId,warehouseId:body.warehouseId},scope);
    if(!scopeAllowed||body.proof!==active||Date.now()>=expires)return json({message:'Not found'},404);
    const held=holdPreview;holdPreview=undefined;
    const visibleItems=held?items().map(item=>({...item,title:'Предыдущий заказ'})):items();
    if(held){held.started.resolve();await held.reply.promise}
    return json({orders:[{id,location:location.warehouseName,method:'EVENT',items:visibleItems}],simulation:true,expiresAt:new Date(expires).toISOString()});
   }
   if(path===endpoint+'/issue'&&method==='POST'){
    last=route.request().postDataJSON();
    assert.equal(last.proof,active);assert.equal(last.orderId,id);assert.equal(last.confirmed,true);
    assert.deepEqual(last.items,[{lineId:'line-a',quantity:1}]);issued++;active='';
    const held=holdIssue;holdIssue=undefined;if(held){held.started.resolve();await held.reply.promise}
    return mode==='lost'?route.abort('failed'):json({issuedAt:null,partial:true,simulation:true});
   }
   if(path===endpoint+'/orders/'+id+'/ready'&&method==='POST'){
    assert.deepEqual(route.request().postDataJSON(),{...scope,confirmed:true});ready=true;
    return json({readyAt:new Date().toISOString(),simulation:true});
   }
   if((path==='/market/sandbox/desk/'+id||path==='/market/sandbox/desk/'+outside)&&method==='GET'){
    const inScope=path.endsWith(id);if(mode==='lost')readback++;
    return json({id:inScope?id:outside,location:location.warehouseName,method:'EVENT',items:items(),issuedAt:null,eligible:true,eventPickupProof:inScope,readyAt:inScope&&ready?new Date().toISOString():null});
   }
   if(path==='/market/sandbox/orders/'+id+'/issue'||path==='/market/sandbox/orders/'+outside+'/issue'){
    const inScope=path.includes(id);return json({eligible:true,issuedAt:null,eventPickupProof:inScope,readyAt:inScope?new Date().toISOString():null});
   }
   forbidden.push(path);return json({message:'Unexpected mock request'},404);
  });
  await context.addInitScript(()=>{
   let current=null;
   window.captureStarts=0;window.captureStops=0;window.deny=false;
   window.setQr=async svg=>{
    const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
    try{const img=new Image();img.src=url;await img.decode();current=img}finally{URL.revokeObjectURL(url)}
   };
   Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async constraints=>{
    if(window.deny)throw new DOMException('Denied','NotAllowedError');
    const track={stop:()=>window.captureStops++};window.captureStarts++;window.constraints=constraints;
    return {getTracks:()=>[track]};
   }},configurable:true});
   Object.defineProperties(HTMLVideoElement.prototype,{videoWidth:{get:()=>640},videoHeight:{get:()=>330},readyState:{get:()=>4},srcObject:{get(){return this.testStream},set(v){this.testStream=v}},play:{value:async()=>{}}});
   const original=CanvasRenderingContext2D.prototype.drawImage;
   CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
    if(source instanceof HTMLVideoElement){
     this.fillStyle='#fff';this.fillRect(0,0,this.canvas.width,this.canvas.height);
     if(current){this.imageSmoothingEnabled=false;return original.call(this,current,170,15,300,300)}
     return;
    }
    return original.call(this,source,...args);
   };
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}},configurable:true});
  });
  const spectator=await context.newPage(),athlete=spectator,desk=spectator;
  desk.on('pageerror',error=>{errors.push(String(error));remember('page error',String(error))});
  desk.on('crash',()=>remember('page crashed',{}));
  desk.on('framenavigated',frame=>{if(frame===desk.mainFrame())remember('navigation',frame.url())});
  desk.on('requestfailed',request=>remember('request failed',{method:request.method(),path:new URL(request.url()).pathname,error:request.failure()?.errorText}));
  await spectator.goto(origin);
  const old=await spectator.getByRole('img',{name:'USD ID для получения заказа'}).evaluate(el=>new XMLSerializer().serializeToString(el));
  assert.equal(await spectator.getByRole('img',{name:'Постоянный USD ID'}).count(),0);
  assert.equal(await spectator.getByRole('button',{name:'Скопировать ссылку'}).count(),0);
  const readCode=async locator=>{
   const matrix=await locator.evaluate(async element=>{
    const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(element)],{type:'image/svg+xml'}));
    try{
     const img=new Image();img.src=url;await img.decode();
     const canvas=document.createElement('canvas'),size=384;canvas.width=canvas.height=size;
     const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;ctx.drawImage(img,0,0,size,size);
     return {size,data:Array.from(ctx.getImageData(0,0,size,size).data)};
    }finally{URL.revokeObjectURL(url)}
   });
   return requireFrontend('jsqr')(Uint8ClampedArray.from(matrix.data),matrix.size,matrix.size)?.data;
  };
  assert.equal(await readCode(spectator.getByRole('img',{name:'USD ID для получения заказа'})),'USD-MARKET-PICKUP:'+a,'the true spectator keeps an order-only code');
  const waitSports=holdSports={...gate(),fail:true};
  const pickupArrived=athlete.waitForResponse(resp=>resp.url().endsWith('/pickup-proof')&&resp.request().method()==='POST');
  await athlete.goto(origin+'/?athlete');await started(waitSports);assert.equal((await pickupArrived).status(),201);
  await athlete.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal(await athlete.locator('svg[role=img]').count(),0,'a sport account must never show a spectator QR while its passport is loading');
  await athlete.getByRole('status').filter({hasText:'Подготавливаем ваш USD ID'}).waitFor();
  waitSports.reply.resolve();
  await athlete.getByRole('alert').filter({hasText:'Спортивный USD ID временно недоступен'}).waitFor();
  assert.equal(await athlete.locator('svg[role=img]').count(),0,'a failed passport request must never fall back to a spectator QR');
  await athlete.getByRole('button',{name:'Повторить',exact:true}).click();
  const liveAthlete=athlete.getByRole('img',{name:'USD ID для получения заказа'});
  const current=await liveAthlete.evaluate(el=>new XMLSerializer().serializeToString(el));
  assert.equal(await readCode(liveAthlete),origin+'/usd-id/'+profile+'#market-pickup='+b,'after retry both proofs form exactly one athlete QR');
  assert.equal(await athlete.locator('svg[role=img]').count(),1);
  await athlete.getByRole('button',{name:'Скопировать ссылку'}).click();
  assert.equal(await athlete.evaluate(()=>window.copied),origin+'/usd-id/'+profile);
  eligible=false;await athlete.reload();
  const publicId=await athlete.getByRole('img',{name:'Постоянный USD ID'}).evaluate(el=>new XMLSerializer().serializeToString(el));
  await athlete.getByRole('button',{name:'Проверить заказы'}).waitFor();
  assert.equal(await athlete.getByRole('img',{name:'Постоянный USD ID'}).count(),1);
  assert.equal(replacements,2,'no mint for ineligible user');
  await spectator.goto(origin+'/?order='+id);
  await spectator.getByRole('link',{name:'Открыть мой USD ID'}).waitFor();
  assert.equal(await spectator.getByRole('button',{name:'Показать QR и PIN'}).count(),0);
  await spectator.goto(origin+'/?order='+outside);
  await spectator.getByRole('button',{name:'Показать QR и PIN'}).waitFor();
  assert.equal(await spectator.getByRole('link',{name:'Открыть мой USD ID'}).count(),0);
  await desk.goto(origin+'/?desk');
  const prepare=desk.getByText('Подготовка заказа и обычный самовывоз',{exact:true});
  await prepare.click();
  const number=desk.getByRole('textbox',{name:'Номер или QR заказа'});
  await number.fill(id);await desk.getByRole('button',{name:'Найти тестовый заказ'}).click();
  await desk.getByRole('button',{name:'Отметить: заказ собран'}).click();
  await desk.getByRole('status').filter({hasText:/Заказ собран/}).waitFor();assert.equal(ready,true);
  assert.equal(await desk.getByRole('textbox',{name:/PIN/i}).count(),0);
  await number.fill(outside);await desk.getByRole('button',{name:'Найти тестовый заказ'}).click();await desk.getByRole('textbox',{name:/PIN/i}).waitFor();
  await prepare.click();
  const scan=desk.getByRole('button',{name:'Сканировать USD ID'});
  assert.ok(await scan.evaluate(el=>el.classList.contains('usd-retail-cta')&&el.getBoundingClientRect().height>=44&&getComputedStyle(el).backgroundColor!=='rgba(0, 0, 0, 0)'),'public scan uses the branded storefront CTA');
  await desk.evaluate(()=>{window.deny=true});await scan.click();
  await desk.getByRole('alert').filter({hasText:/Разрешите камеру/}).waitFor();
  await desk.evaluate(async svg=>{window.deny=false;await window.setQr(svg)},publicId);await scan.click();
  await desk.getByRole('alert').filter({hasText:/Это не QR для выдачи/}).waitFor();assert.equal(preview,0);
  await desk.evaluate(svg=>window.setQr(svg),old);
  await desk.getByRole('alert').filter({hasText:/QR устарел/}).waitFor();assert.equal(preview,1);assert.equal(issued,0);
  // A desk operator moves to another app while the scan is resolving. A late
  // read cannot restore the first customer's order when the operator returns.
  await desk.evaluate(svg=>window.setQr(svg),current);
  const hideAndReturn=()=>desk.evaluate(()=>{
   Object.defineProperty(document,'hidden',{value:true,configurable:true});
   document.dispatchEvent(new Event('visibilitychange'));
   delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));
  });
  const flushUI=()=>desk.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const delayed=holdPreview=gate();await scan.click();await started(delayed);await hideAndReturn();
  const slowReply=desk.waitForResponse(resp=>resp.url().endsWith('/pickup-proof/preview'));
  delayed.reply.resolve();await slowReply;await flushUI();
  assert.equal(await desk.getByRole('button',{name:'Подтвердить выдачу'}).count(),0,'returning to the desk must not restore a customer from a hidden scan');
  assert.equal(issued,0,'hiding the page must never trigger stock issuance');

  // A new read finishes before an older one. An old fulfillment must not
  // replace the next customer's lines or clear the current selection.
  const superseded=holdPreview=gate();await scan.click();await started(superseded);
  await desk.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await scan.click();
  const selected=desk.getByRole('spinbutton',{name:/Футболка/});await selected.fill('1');
  const lateReply=desk.waitForResponse(resp=>resp.url().endsWith('/pickup-proof/preview'));
  superseded.reply.resolve();await lateReply;await flushUI();
  assert.equal(await selected.inputValue(),'1');
  assert.equal(await desk.getByRole('spinbutton',{name:/Предыдущий заказ/}).count(),0);
  await desk.evaluate(()=>window.dispatchEvent(new Event('usd:auth-context-changed')));await flushUI();
  assert.equal(await selected.count(),0,'changing the staff identity clears the customer selection');
  await desk.evaluate(()=>window.setQr('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"/>'));
  await scan.click();await desk.getByRole('button',{name:'Закрыть камеру'}).waitFor();
  await desk.evaluate(()=>window.dispatchEvent(new Event('usd:auth-context-changed')));await scan.waitFor();
  await desk.waitForFunction(()=>window.captureStarts===window.captureStops);
  await desk.evaluate(svg=>window.setQr(svg),current);
  await scan.click();await desk.getByRole('button',{name:'Подтвердить выдачу'}).waitFor();
  assert.equal(await scan.evaluate(el=>el.classList.contains('usd-retail-cta')),false,'after scan confirmation is the only primary action');
  assert.equal(await desk.getByRole('button',{name:'Подтвердить выдачу'}).isEnabled(),false);assert.equal(issued,0);
  await desk.getByRole('spinbutton',{name:/Футболка/}).fill('1');await desk.getByRole('button',{name:'Подтвердить выдачу · 1 шт.'}).click();
  await desk.getByRole('status').filter({hasText:/Позиции выданы/}).waitFor();assert.equal(issued,1);assert.equal(last.stageId,scope.stageId);assert.equal(last.warehouseId,scope.warehouseId);
  await scan.click();await desk.getByRole('alert').filter({hasText:/QR устарел/}).waitFor();assert.equal(issued,1);
  assert.equal(await desk.evaluate(()=>window.captureStarts===window.captureStops),true);
  eligible=true;expires=Date.now()+5_000;await spectator.goto(origin);
  const expiring=await spectator.getByRole('img',{name:'USD ID для получения заказа'}).evaluate(el=>new XMLSerializer().serializeToString(el));
  await spectator.getByRole('status').filter({hasText:/Срок действия QR выдачи закончился/}).waitFor();
  assert.equal(await spectator.getByRole('img',{name:'USD ID для получения заказа'}).count(),0);
  await desk.goto(origin+'/?desk');
  assert.equal(active,c,'the server fixture still has the expired, not a rotated, token');
  await desk.evaluate(svg=>window.setQr(svg),expiring);await scan.click();await desk.getByRole('alert').filter({hasText:/QR устарел/}).waitFor();
  expires=Date.now()+60_000;await spectator.goto(origin);
  const lastQr=await spectator.getByRole('img',{name:'USD ID для получения заказа'}).evaluate(el=>new XMLSerializer().serializeToString(el));
  await desk.goto(origin+'/?desk');
  await desk.evaluate(svg=>window.setQr(svg),lastQr);await scan.click();await desk.getByRole('spinbutton',{name:/Футболка/}).fill('1');
  // The server accepted this write before the operator switched apps. Keep
  // it locked; after a lost response, reconcile it without issuing again.
  const accepted=holdIssue=gate();mode='lost';await desk.getByRole('button',{name:'Подтвердить выдачу · 1 шт.'}).click();
  await started(accepted);await hideAndReturn();await flushUI();
  assert.equal(await scan.isEnabled(),false);assert.equal(await selected.count(),0);
  assert.equal(issued,2);accepted.reply.resolve();
  await desk.getByRole('status').filter({hasText:/Количество сверено/}).waitFor();assert.equal(readback,1);assert.equal(issued,2);
  assert.equal(await desk.evaluate(()=>window.captureStarts===window.captureStops),true);
  assert.equal(await desk.getByRole('textbox',{name:/PIN/i}).count(),0);
  scopeAllowed=false;await scan.click();
  await desk.getByRole('status').filter({hasText:/Онлайн-выдача по USD ID недоступна/}).waitFor();
  assert.equal(await scan.count(),0,'definitely denied context must hide the scanner');
  scopeAllowed=true;await desk.getByRole('button',{name:'Проверить снова'}).click();await scan.waitFor();
  eligible=true;expires=Date.now()+60_000;
  await spectator.goto(origin);
  const qr=spectator.getByRole('img',{name:'USD ID для получения заказа'});
  const svg=()=>qr.evaluate(el=>new XMLSerializer().serializeToString(el));
  const refresh=spectator.getByRole('button',{name:'Обновить QR для выдачи'});
  const before=await svg();
  throttle='same';await refresh.click();
  await spectator.getByRole('status').filter({hasText:'Этот QR ещё действует'}).waitFor();
  assert.equal(await svg(),before,'remint cooldown keeps the same working code without a reflow');
  assert.equal(await refresh.isEnabled(),false);assert.equal(await spectator.getByRole('alert').count(),0);
  assert.equal(await spectator.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('D'.repeat(43))),false);
  await spectator.waitForFunction(()=>![...document.querySelectorAll('button')].find(el=>el.textContent.includes('Обновить QR'))?.disabled);
  throttle='other-point';await refresh.click();
  await spectator.getByRole('status').filter({hasText:'QR пока не обновлён'}).waitFor();
  assert.equal(await qr.count(),0,'different scope cannot keep an earlier code');
  await spectator.goto(origin+'/?order='+outside);
  await spectator.getByRole('button',{name:'Показать QR и PIN'}).waitFor();
  throttle='same';await spectator.goto(origin);
  await spectator.getByRole('status').filter({hasText:'QR пока не обновлён'}).waitFor();
  assert.equal(await qr.count(),0,'on re-entry a throttled first request does not restore an old proof');
  throttle='';await refresh.click();await qr.waitFor();
  throttle='delayed';const start=throttleSeen;await refresh.click();
  await new Promise((yes,no)=>{const end=Date.now()+5_000;const tick=()=>throttleSeen>start?yes():Date.now()>end?no(new Error('no pending remint')):setTimeout(tick,10);tick()});
  await spectator.evaluate(()=>window.signOut());
  assert.equal(await qr.count(),0,'sign-out immediately clears the visible live code');
  const reply=spectator.waitForResponse(resp=>resp.url().endsWith('/pickup-proof')&&resp.status()===429);
  releaseThrottle();await reply;await spectator.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal(await qr.count(),0,'late cooldown must not restore a signed-out code');
  // A slow response from an earlier mounted athlete cannot replace the
  // next athlete. While the fresh proof is pending, show the sports QR.
  throttle='';const older=holdSports={...gate(),token:'e'.repeat(48)};
  const previousProof=athlete.waitForResponse(resp=>resp.url().endsWith('/pickup-proof')&&resp.request().method()==='POST');
  await athlete.goto(origin+'/?athlete');await started(older);assert.equal((await previousProof).status(),201);
  await athlete.getByRole('status').filter({hasText:'Подготавливаем ваш USD ID'}).waitFor();
  const pendingOrder=holdProof=gate(),nextCard=holdSports={...gate(),token:'f'.repeat(48)};
  await athlete.evaluate(()=>window.setParticipantId('another-synthetic-participant'));
  await started(nextCard);nextCard.reply.resolve();await started(pendingOrder);
  const sportsOnly=athlete.getByRole('img',{name:'Постоянный USD ID'});
  await sportsOnly.waitFor();
  assert.equal(await readCode(sportsOnly),origin+'/usd-id/'+'f'.repeat(48));
  await athlete.getByRole('status').filter({hasText:'Проверяем заказы'}).waitFor();
  const supersededCard=athlete.waitForResponse(resp=>resp.url().endsWith('/participants/me/usd-id'));
  older.reply.resolve();await supersededCard;
  await athlete.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal(await readCode(sportsOnly),origin+'/usd-id/'+'f'.repeat(48),'an older participant response cannot replace the current sports QR');
  pendingOrder.reply.resolve();
  await liveAthlete.waitFor();assert.equal(await athlete.locator('svg[role=img]').count(),1);
  assert.equal(await readCode(liveAthlete),origin+'/usd-id/'+'f'.repeat(48)+'#market-pickup='+d);
  const sportsBeforeLan=sportsReads,mintsBeforeLan=replacements;
  remember('checkpoint','athlete to LAN navigation');
  await athlete.goto(origin+'/?athlete&lan');
  await athlete.getByText('На площадке покажите сохранённый USD ID или откройте офлайн-пропуск регистрации.').waitFor();
  assert.equal(await athlete.locator('svg[role=img]').count(),0);
  assert.deepEqual([sportsReads,replacements],[sportsBeforeLan,mintsBeforeLan],'LAN never calls either online identity or handoff mint');
  assert.deepEqual(forbidden,[]);assert.deepEqual(errors,[]);
  console.log(engine,width,'spectator and athlete USD ID; failed/late sports ID stays hidden, fresh sports QR survives delayed pickup/old identity response; public static/old/expired QR rejected; camera denial; late desk reads discarded across background/identity changes; confirmed stock write reconciled once; scoped explicit partial issue, no PIN, lost write readback, preserved on same-proof 429, cleared on scope/route/logout OK');
  if(tracing){await context.tracing.stop();tracing=false;}
  }catch(error){
   console.error(engine,width,'pickup QA failed',error);
   console.error(JSON.stringify(events,null,2));
   if(evidence){
    const prefix=join(evidence,`${engine}-${width}`);
    await writeFile(`${prefix}-events.json`,JSON.stringify(events,null,2)).catch(e=>console.error('Could not save event log',e));
    if(tracing)await context.tracing.stop({path:`${prefix}-trace.zip`}).catch(e=>console.error('Could not save browser trace (browser may have crashed)',e));
   }
   throw error;
  }finally{await context.close();}
 }
}finally{closingBrowser=true;await browser?.close();if(server)await new Promise(r=>server.close(r));await rm(temp,{recursive:true,force:true})}
