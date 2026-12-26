// Actual standalone commercial components, not a production route. Every nonlocal request is blocked or mocked.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const base=process.env.USD_COMMERCIAL_CHECKOUT_FIXTURE_URL??'http://127.0.0.1:5187';
assert.equal(new URL(base).hostname,'127.0.0.1');
const engine=process.env.USD_QA_BROWSER??'chromium',load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const browser=await load('playwright')[engine].launch(getBrowserLaunchOptions());
const out=resolve(process.env.USD_COMMERCIAL_CHECKOUT_SCREENSHOTS??'candidate-commercial-checkout');await mkdir(out,{recursive:true});
const template='/test/fixtures/market-commercial-checkout.html',prefix='/market/commercial',draftId='05a5042e-39f8-4a2d-b7a5-09255f6b6b34',quoteId='d5d45536-dbe2-4cfd-a243-fdd57fe715af',orderId='1f607cc6-4680-44ab-b119-72cc753213db';
const city={code:44,label:'Тюмень, Тюменская область, Россия'},city2={code:77,label:'Екатеринбург, Свердловская область, Россия'},point={code:'TYU1',city:44,address:'ул. Республики, 204, корпус 2',name:'Пункт выдачи',workTime:'Пн–Пт 09:00–20:00'};
const expectedItems=[{skuId:'SKU-1',quantity:1,expectedPriceMinor:180000,expectedColor:'Чёрный',expectedSize:'M'}],item={id:'line1',title:'Футболка USD',variant:'Чёрный · M',skuCode:'USD-001',priceMinor:180000,quantity:1,subtotalMinor:180000};
const recipient={name:'Учебный Получатель',phone:'+79990112233'};
const expiry=()=>new Date(Date.now()+240000).toISOString();
function fixture(mode='pvz'){
 let d=null,q=null,created=false,accepted=false,reserved=false,payment='NOT_STARTED',reserveBody=null,firstQuoteExpired=false;
 const calls=[];
 const order=()=>({id:orderId,state:payment==='FUNDS_CONFIRMED'?'FUNDS_CONFIRMED':payment==='REFUNDED'?'REFUNDED':'HELD',receivingMethod:['local','redirect','evil'].includes(mode)?'PICKUP':'COURIER',locationLabel:['local','redirect','evil'].includes(mode)?'Тюмень, склад USD':mode==='courier'?'СДЭК · курьерская доставка':'СДЭК · ПВЗ TYU1',createdAt:new Date().toISOString(),expiresAt:d?.expiresAt??expiry(),goodsMinor:180000,feeMinor:['local','redirect','evil'].includes(mode)?0:48935,totalMinor:['local','redirect','evil'].includes(mode)?180000:228935,currency:'RUB',paymentStatus:payment,canStartPayment:['NOT_STARTED','PREPARED'].includes(payment),canCancel:['NOT_STARTED','PREPARED'].includes(payment),fulfillmentStatus:'NOT_READY',lines:[item]});
 const handle=async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname,m=req.method();
  if(u.origin===base)return route.continue();
  if(mode==='redirect'&&u.href==='https://yoomoney.ru/checkout/payments/v2/contract?orderId=exact-fixture')return route.fulfill({contentType:'text/html',body:'<h1>Isolated intercepted payment confirmation</h1>'});
  if(u.origin!=='https://api.usd-russia.ru')throw Error('Unexpected nonlocal request: '+u.origin);
  const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'};
  const answer=(json,status=200)=>route.fulfill({status,headers,json});
  if(m==='OPTIONS')return route.fulfill({status:204,headers});
  const body=m==='POST'?req.postDataJSON():null;calls.push({p,m,body,query:u.searchParams.toString()});
  if(p===prefix+'/delivery/drafts'&&m==='POST'){
   assert.deepEqual(Object.keys(body).sort(),['items','quotedGoodsMinor','requestKey','warehouseId']);assert.deepEqual(body.items,expectedItems);assert.equal(body.quotedGoodsMinor,180000);assert.equal(body.warehouseId,'warehouse-1');created=true;d={draftId,warehouseId:'warehouse-1',goodsMinor:180000,currency:'RUB',expiresAt:expiry(),accepted:false,consumed:false};return answer(d);
  }
  if(p===prefix+'/delivery/drafts/'+draftId&&m==='GET'){assert.ok(created);return answer(q?{...d,...q,accepted,consumed:reserved,...(reserved?{orderId}:{})}:d);}
  if(p.endsWith('/cities')){assert.equal(p,prefix+'/delivery/drafts/'+draftId+'/cities');const s=u.searchParams.get('q');if(mode==='search'&&s.startsWith('Тю'))await new Promise(r=>setTimeout(r,600));return answer(s.startsWith('Ек')?[city2]:[city]);}
  if(p.endsWith('/points')){assert.equal(p,prefix+'/delivery/drafts/'+draftId+'/points');const page=Number(u.searchParams.get('page'));assert.ok(page>=0);if(mode==='search'){assert.equal(u.searchParams.get('city'),'77');const points=Array.from({length:21},(_,i)=>({...point,code:`EKB${i+1}`,city:77,address:`ул. Учебная, дом ${i+1}`}));const q=u.searchParams.get('q');const filtered=q?points.filter(p=>p.address.endsWith('21')):points;return answer({items:filtered.slice(page*20,page*20+20),page,total:filtered.length,hasMore:(page+1)*20<filtered.length,compatibility:'PHYSICAL_LIMITS_ONLY'});}assert.equal(u.searchParams.get('city'),'44');return answer({items:[point],page,total:1,hasMore:false,compatibility:'PHYSICAL_LIMITS_ONLY'});}
  if(p===prefix+'/delivery/drafts/'+draftId+'/quote'&&m==='POST'){
   assert.ok(created);assert.deepEqual(body,mode==='courier'?{kind:'COURIER',city:44,address:'ул. Республики, дом 204, квартира 26'}:{kind:'PICKUP_POINT',city:44,pointCode:'TYU1'});q={quoteId,proof:'ESTIMATE_ONLY',destination:body,...(mode==='courier'?{}:{point}),workingDays:{min:3,max:7},deliveryMinor:48935,totalMinor:228935,quoteExpiresAt:mode==='expired'&&!firstQuoteExpired?new Date(Date.now()-1000).toISOString():d.expiresAt};firstQuoteExpired=true;return answer({...d,...q});
  }
  if(p===prefix+'/delivery/accept'&&m==='POST'){assert.deepEqual(body,{draftId,quoteId,quotedTotalMinor:228935,recipient});accepted=true;return mode==='pvz'?route.abort('failed'):answer({...d,...q,accepted:true});}
  if(p.startsWith(prefix+'/orders/recovery/')&&m==='GET'){
   assert.equal(decodeURIComponent(p.split('/').at(-1)),reserveBody?.requestKey);
   return reserved?answer(order()):answer({message:'not found'},404);
  }
  if(p===prefix+'/orders'&&m==='POST'){
   if(['local','redirect','evil'].includes(mode)){assert.deepEqual(body,{requestKey:body.requestKey,receivingMethod:'PICKUP',warehouseId:'warehouse-1',items:expectedItems,quotedTotalMinor:180000});}
   else{assert.ok(accepted,'accepted quote before reserve');assert.deepEqual(body,{requestKey:body.requestKey,receivingMethod:'COURIER',draftId,quoteId,quotedTotalMinor:228935});}
   if(reserveBody){assert.deepEqual(body,reserveBody);return answer(order());}reserveBody=body;reserved=true;return mode==='pvz'?route.abort('failed'):answer(order());
  }
  if(p===prefix+'/orders/me/'+orderId&&m==='GET')return answer(order());
  if(p===prefix+'/orders/'+orderId+'/payment'&&m==='POST'){assert.deepEqual(Object.keys(body),['requestKey']);assert.match(body.requestKey,/^[a-f0-9-]{36}$/);payment='CHECKING';if(mode==='redirect')return answer({order:order(),confirmationUrl:'https://yoomoney.ru/checkout/payments/v2/contract?orderId=exact-fixture'});if(mode==='evil')return answer({order:order(),confirmationUrl:'https://evil.invalid/pay'});return route.abort('failed');}
  if(p===prefix+'/orders/'+orderId+'/payment/reconcile'&&m==='POST'){assert.deepEqual(body,{});payment='FUNDS_CONFIRMED';return answer({order:order(),confirmationUrl:null});}
  if(p===prefix+'/orders/'+orderId+'/cancel'&&m==='POST'){payment='CANCELLED';return answer({...order(),state:'CANCELLED',canStartPayment:false,canCancel:false});}
  throw Error('Unexpected API '+m+' '+p);
 };
 return {handle,calls,order,setPayment:v=>{payment=v}};
}
const count=(f,p)=>f.calls.filter(x=>x.m==='POST'&&x.p===p).length;
async function noOverflow(page){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow');assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.usd-commercial-primary')].filter(e=>e.getBoundingClientRect().width>0).length<=1),'only one visible primary action');}
async function selectCity(page){await page.getByText('Доставка СДЭК',{exact:true}).click();const field=page.getByRole('searchbox',{name:'Город доставки'});await field.fill('Тюм');await page.getByRole('button',{name:city.label}).click();}
async function selectPoint(page){const field=page.getByRole('searchbox',{name:'Найдите удобный пункт выдачи'});await field.fill('Республики');await page.getByRole('button',{name:new RegExp(point.address)}).click();}
try{for(const width of (process.env.USD_QA_WIDTHS??'320,390,1440').split(',').map(Number)){
 const ctx=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
 try{
 const f=fixture(),page=await ctx.newPage();await ctx.route('**/*',f.handle);page.setDefaultTimeout(15000);const errs=[];page.on('pageerror',e=>errs.push(e.message));
 await page.goto(base+template);await page.getByRole('radio',{name:/Доставка СДЭК/}).waitFor();await noOverflow(page);await page.screenshot({path:join(out,`${engine}-${width}-01-receiving.png`)});
 await selectCity(page);await selectPoint(page);await noOverflow(page);await page.screenshot({path:join(out,`${engine}-${width}-02-points.png`)});
 await page.getByRole('button',{name:'Рассчитать доставку'}).click();await page.getByRole('button',{name:'Подтвердить и оформить'}).waitFor();await noOverflow(page);await page.screenshot({path:join(out,`${engine}-${width}-03-estimate.png`)});
 assert.equal(count(f,prefix+'/orders'),0);assert.ok(await page.getByRole('button',{name:'Подтвердить и оформить'}).isDisabled());
 await page.getByRole('textbox',{name:'Имя и фамилия получателя'}).fill(recipient.name);
 await page.getByRole('textbox',{name:'Телефон получателя'}).fill(recipient.phone);
 assert.ok(!(await page.evaluate(()=>JSON.stringify(sessionStorage))).includes(recipient.phone));
 await page.getByRole('button',{name:'Подтвердить и оформить'}).click();await page.getByRole('button',{name:'Проверить расчёт'}).click();await page.getByRole('button',{name:'Оформить заказ'}).click();
 await page.getByRole('button',{name:'Проверить заказ'}).waitFor();assert.equal(count(f,prefix+'/orders'),1);await page.reload();await page.getByRole('button',{name:'Проверить заказ'}).click();await page.getByRole('button',{name:/Оплатить/}).waitFor();assert.equal(count(f,prefix+'/orders'),1);assert.equal(f.calls.filter(x=>x.m==='GET'&&x.p.startsWith(prefix+'/orders/recovery/')).length,1);assert.equal(count(f,prefix+'/delivery/accept'),1);
 await noOverflow(page);await page.screenshot({path:join(out,`${engine}-${width}-04-payment.png`)});
 await page.getByRole('button',{name:/Оплатить/}).click();await page.getByRole('button',{name:'Проверить статус'}).waitFor();assert.equal(await page.getByRole('button',{name:/Оплатить/}).count(),0);await page.screenshot({path:join(out,`${engine}-${width}-05-checking.png`)});
 await page.getByRole('button',{name:'Проверить статус'}).click();await page.getByText('Оплата подтверждена',{exact:true}).waitFor();assert.equal(count(f,prefix+'/orders/'+orderId+'/payment'),1);assert.equal(count(f,prefix+'/orders/'+orderId+'/payment/reconcile'),1);assert.equal(await page.getByRole('button',{name:/Оплатить/}).count(),0);assert.equal(await page.getByText('Средства подтверждены. Заказ ещё не готов к выдаче.').count(),1);await noOverflow(page);await page.screenshot({path:join(out,`${engine}-${width}-06-confirmed.png`)});assert.deepEqual(errs,[]);
 console.log(`${engine} ${width}: actual PVZ city/search, fee and explicit acceptance, lost quote acceptance and read-only reserve recovery with exact request key after reload, one payment POST, read-only reconciliation, no overflow`);
 } finally {await ctx.close();}
 }
 // Dedicated courier and local cancellation paths and refunded order status.
 for(const mode of ['courier','local','expired','redirect','evil','search']){
 const ctx=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
 try{const f=fixture(mode),page=await ctx.newPage();await ctx.route('**/*',f.handle);page.setDefaultTimeout(15000);await page.goto(base+template);
 if(mode==='courier'){await selectCity(page);await page.getByRole('radio',{name:'Курьер',exact:true}).check();assert.ok(await page.getByRole('radio',{name:'Курьер',exact:true}).isChecked());await page.getByRole('textbox',{name:/Адрес доставки/}).fill('ул. Республики, дом 204, квартира 26');await page.getByRole('button',{name:'Рассчитать доставку'}).click();await page.getByRole('button',{name:'Подтвердить и оформить'}).waitFor();assert.ok(!(await page.evaluate(()=>JSON.stringify(sessionStorage))).includes('квартира 26'));await noOverflow(page);await page.screenshot({path:join(out,`${engine}-courier-390.png`)});}
 if(mode==='local'){await page.getByRole('radio',{name:/Самовывоз/}).check();await page.getByRole('button',{name:'Оформить заказ'}).click();await page.getByRole('button',{name:/Оплатить/}).waitFor();await page.getByRole('button',{name:'Отменить заказ'}).click();await page.getByRole('button',{name:'Подтвердить отмену'}).click();await page.getByText('Заказ отменён',{exact:true}).waitFor();assert.equal(count(f,prefix+'/orders/'+orderId+'/cancel'),1);f.setPayment('REFUNDED');await page.reload();await page.getByText('Возврат завершён',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:/Оплатить|Отменить заказ/}).count(),0);}
 if(mode==='redirect'||mode==='evil'){await page.getByRole('radio',{name:/Самовывоз/}).check();await page.getByRole('button',{name:'Оформить заказ'}).click();await page.getByRole('button',{name:/Оплатить/}).click();if(mode==='redirect'){await page.getByText('Isolated intercepted payment confirmation').waitFor();assert.equal(page.url(),'https://yoomoney.ru/checkout/payments/v2/contract?orderId=exact-fixture');}else{await page.getByRole('button',{name:'Проверить статус'}).waitFor();assert.equal(new URL(page.url()).origin,base);assert.equal(await page.getByRole('button',{name:/Оплатить/}).count(),0);}assert.equal(count(f,prefix+'/orders/'+orderId+'/payment'),1);}
 if(mode==='search'){await page.getByText('Доставка СДЭК',{exact:true}).click();const field=page.getByRole('searchbox',{name:'Город доставки'});await field.fill('Тюм');for(let n=0;n<40&&!f.calls.some(c=>c.p.endsWith('/cities')&&c.query.includes('%D0%A2'));n++)await new Promise(r=>setTimeout(r,30));assert.ok(f.calls.some(c=>c.p.endsWith('/cities')&&c.query.includes('%D0%A2')));await field.fill('Ек');await page.getByRole('button',{name:city2.label}).click();await page.getByRole('button',{name:'Дальше'}).click();await page.getByRole('button',{name:/ул. Учебная, дом 21/}).waitFor();await page.getByRole('searchbox',{name:'Найдите удобный пункт выдачи'}).fill('дом 21');await page.getByText('Найдено: 1',{exact:true}).waitFor();assert.ok(f.calls.some(c=>c.p.endsWith('/points')&&c.query.includes('page=1')));assert.ok(f.calls.some(c=>c.p.endsWith('/points')&&c.query.includes('page=0')&&c.query.includes('q=')));assert.equal(await page.getByRole('button',{name:city.label}).count(),0);await noOverflow(page);}
 if(mode==='expired'){await selectCity(page);await selectPoint(page);await page.getByRole('button',{name:'Рассчитать доставку'}).click();await page.getByRole('button',{name:'Рассчитать заново'}).waitFor();assert.equal(await page.getByRole('button',{name:'Подтвердить и оформить'}).count(),0);assert.equal(count(f,prefix+'/orders'),0);}
 console.log(`${engine} 390: ${mode} verified`);
 }finally{await ctx.close();}
 }
}finally{await browser.close()}
