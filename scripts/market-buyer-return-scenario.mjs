import assert from 'node:assert/strict';
import {join} from 'node:path';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

// A return can be committed even when the response never reaches the phone.
export async function verifyBuyerReturn(browser,base,out,width){
 for(const mode of ['confirmed','missing','stale','legacy','provider'])await verifyRecovery(browser,base,out,width,mode);
}
export const verifyPhysicalBuyer=(browser,base,out,width)=>verifyRecovery(browser,base,out,width,'provider');
async function verifyRecovery(browser,base,out,width,mode){
 const ctx=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
 try{
  const provider=mode==='provider';if(provider)await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
  const id='fixture-issued',issuedAt='2026-12-20T14:00:00Z',orderPath='/market/orders/'+id;
  const lines=[{id:'black-m',title:'Футболка USD',variant:'Чёрная M',priceMinor:180000},
   {id:'white-l',title:'Футболка USD',variant:'Белая L',priceMinor:195000}].map(s=>({...s,issuedQuantity:1,quantity:1,subtotalMinor:s.priceMinor}));
  const order={id,state:'TEST_PAID',createdAt:issuedAt,issuedAt,totalMinor:375000,currency:'RUB',warehouse:{name:'Тестовый склад'},lines};
  const user={id:'fixture-owner',role:'PARTICIPANT',email:'buyer@example.invalid'},calls=[],cases=[];
  await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname;
   if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   if(p==='/auth/refresh')return route.fulfill({json:{user,accessToken:'fixture-token'}});
   if(p==='/auth/me')return route.fulfill({json:user});
   if(p==='/market/status')return route.fulfill({json:{enabled:true,sandbox:true,storefrontOpen:false}});
   if(p==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
   if(p==='/market/orders/me/'+id)return route.fulfill({json:order});
   if(p==='/market/sandbox/orders/'+id+'/issue')return route.fulfill({json:{issuedAt}});
   if(p==='/market/sandbox/orders/'+id+'/shipment')return route.fulfill({json:{courier:false,shipment:null}});
   if(p==='/market/sandbox/orders/'+id+'/returns'){
    if(req.method()==='GET'){
     const visible=mode==='stale'&&calls.length===1?[]:cases; // server committed, replica/GET has not caught up yet
     return route.fulfill({json:{simulation:true,mode:provider?'PROVIDER_INTAKE':'SIMULATION',lines,sandboxReturns:visible}});
    }
    const original=req.postDataJSON();calls.push(original);
    const makeCase=()=>({id:'return-one',orderId:id,lineId:lines[0].id,quantity:1,creditMinor:180000,providerIntake:provider,state:'REQUESTED',revision:0,
     reason:original.reason,decisionReason:null,createdAt:issuedAt,line:lines[0],...(mode!=='legacy'&&{requestKey:original.requestKey})});
    if(calls.length===1){
     assert.equal(original.lineId,lines[0].id);assert.equal(original.quantity,1);assert.equal(original.reason,'Не подошёл размер');
     assert.ok(original.requestKey);
     if(mode!=='missing')cases.push(makeCase());
     return route.abort('failed');
    }
    assert.deepEqual(original,calls[0],'retry must not return another item or create a new request');
    if(!cases.length)cases.push(makeCase());
    return route.fulfill({status:201,json:cases[0]});
   }
   return route.fulfill({json:[]});
  });
  const page=await ctx.newPage();page.setDefaultTimeout(7500);
  await page.goto(base+orderPath);
  if(!provider)await page.getByRole('button',{name:'Только необходимые',exact:true}).click();
  const scope=page.getByRole('region',{name:'Тестовые возвраты заказа'}),form=scope.getByRole('form');
  await form.getByLabel('Причина').fill('Не подошёл размер');
  await form.getByRole('button',{name:provider?'Подать заявку на возврат':'Запросить тестовый возврат'}).click();
  const verify=scope.getByRole('button',{name:'Проверить отправленную заявку'});
  if(mode==='confirmed'||provider){
   await scope.getByText('Заявка на тестовый возврат отправлена.').waitFor();
   assert.equal(await verify.count(),0,'owner history confirms this exact request without a second POST');
   assert.equal(calls.length,1);
   await scope.screenshot({path:join(out,'buyer-return-'+mode+'-'+width+'.png')});
  }else{
   await verify.waitFor();
   assert.equal(await form.count(),0,'a different SKU must not silently inherit the first reason');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(mode==='missing')await scope.screenshot({path:join(out,'buyer-return-recovery-'+width+'.png')});
   // The old API does not expose a correlation key. A fresh tab after that lost response
   // uses server history and never carries over the reason or auto-submits an action.
   if(mode==='legacy'){
    const fresh=await ctx.newPage();await fresh.goto(base+orderPath);
    const reopened=fresh.getByRole('region',{name:'Тестовые возвраты заказа'});
    await reopened.getByText('Заявка на возврат ·',{exact:false}).waitFor();
    assert.equal(await reopened.locator('li').count(),1);
    assert.equal(await reopened.getByLabel('Товар').inputValue(),lines[1].id);
    assert.equal(await reopened.getByLabel('Причина').inputValue(),'');
    assert.equal(calls.length,1,'reopening must never submit a return');
    await fresh.close();
   }
   await verify.click();
  }
  await scope.getByText('Заявка на тестовый возврат отправлена.').waitFor();
  await scope.getByText('Заявка на возврат ·',{exact:false}).waitFor(); // the order refresh finishes after POST
  assert.equal(await form.getByLabel('Товар').inputValue(),lines[1].id);
  assert.equal(await form.getByLabel('Причина').inputValue(),'');
  await page.reload();await scope.getByText('Заявка на возврат ·',{exact:false}).waitFor();
  assert.equal(await scope.locator('li').count(),1);assert.equal(calls.length,mode==='confirmed'||provider?1:2);
  if(provider){
   cases[0].state='QUARANTINED';await page.reload();
   await scope.getByText('Товар принят на проверку. Статус возврата денег проверяется отдельно.').waitFor();
   assert.ok(await scope.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'no component overflow');
   await scope.screenshot({path:join(out,'buyer-physical-quarantine-'+width+'.png')});
  }
  console.log(width+': buyer return '+mode+' acknowledgement, reload and remaining SKU passed');
 }finally{await ctx.close()}
}
