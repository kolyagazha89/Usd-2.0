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
const root=resolve('frontend/dist'),out=resolve('candidate-market-provider-test');await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{let body,type;try{body=await readFile(file);type=mime[extname(file)]}catch{body=await readFile(join(root,'index.html'));type=mime['.html']}
 res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body)}catch{res.writeHead(500).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
try{for(const width of (process.env.USD_QA_WIDTHS??'390,1440').split(',').map(Number)){
 const ctx=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
 try{
 const id='fixture-provider-order',path='/market/sandbox/orders/'+id,provider=path+'/provider-attempt';
 const user={id:'fixture-owner',role:'PARTICIPANT',email:'buyer@example.invalid'};
 const order={id,state:'HELD',createdAt:'2026-12-23T12:00:00Z',expiresAt:'2026-12-23T13:59:00Z',totalMinor:180000,currency:'RUB',receivingMethod:'PICKUP',warehouse:{name:'Тестовый склад'},lines:[{id:'one',title:'Футболка USD',variant:'Чёрная M',quantity:1,subtotalMinor:180000,issuedQuantity:0}]};
 const quote={method:'PICKUP',destination:null,locationLabel:'Тестовый склад',goodsMinor:180000,feeMinor:0,totalMinor:180000,currency:'RUB'},plan={...quote,id:'fixture-plan',version:1};
 const makeAttempt=(state,link)=>({test:true,orderId:id,version:1,state,fiscalState:'UNVERIFIED',...(link?{confirmationUrl:link}:{})});let existing=false,paused=false,starts=0,reconciles=0,cancels=0,badAvailability=true,delayChoices=false,badChoices='',contradiction=false;
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),p=url.pathname;
  if(url.origin===base)return route.continue();if(!isCandidateApiRequest(url))return route.abort();
  if(p==='/auth/refresh')return route.fulfill({json:{user,accessToken:'fixture-token'}});
  if(p==='/auth/me')return route.fulfill({json:user});
  if(p==='/market/status')return route.fulfill({json:{enabled:true,sandbox:true,storefrontOpen:!paused}});
  if(p==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
  if(p==='/market/orders/me/'+id)return route.fulfill({json:{...order,providerAttemptExists:existing}});
  if(p==='/market/orders/me/'+id+'/cancel'){cancels++;return route.fulfill({status:409,json:{}})}
  if(p===path){if(delayChoices)await new Promise(r=>setTimeout(r,1500));const payload={enabled:!paused,options:paused?[]:[quote],plan,state:'HELD',providerTest:true};if(badChoices==='flag')payload.providerTest='true';if(badChoices==='option')payload.options=[null];if(badChoices==='downgrade')delete payload.providerTest;return route.fulfill({json:payload});}
  if(p===provider+'/availability')return route.fulfill({json:badAvailability?{}:contradiction?{available:true,existing:false}:{available:!existing&&!paused,existing}});
  if(p===provider&&req.method()==='POST'){
   starts++;assert.equal(req.postDataJSON().version,1);assert.match(req.postDataJSON().requestKey,/^[a-f0-9-]{36}$/i);
   existing=true;return route.abort('failed'); // Provider attempt was committed, reply was lost.
  }
  if(p===provider&&req.method()==='GET')return route.fulfill(existing?{json:makeAttempt('PENDING')}:{status:404,json:{}});
  if(p===provider+'/reconcile'){
   assert.equal(req.method(),'POST');reconciles++;
   return route.fulfill({json:reconciles===1?makeAttempt('PENDING','https://yookassa.ru/checkout/synthetic-preview'):reconciles===2?{}:makeAttempt('CANCELED')});
  }
  if(p===path+'/simulate')throw Error('Legacy simulation must not execute while provider test selected');
  return route.fulfill({json:[]});
 });
 const page=await ctx.newPage();page.setDefaultTimeout(12000);const dismiss=async()=>{await page.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:3000}).catch(()=>{})};await page.goto(base+'/market/orders/'+id);await dismiss();
 const start=page.getByRole('button',{name:'Открыть тестовую оплату'}),check=page.getByRole('button',{name:'Проверить состояние оплаты и чека'});
 await page.getByText('Не удалось проверить доступность тестовой оплаты.',{exact:false}).waitFor();badAvailability=false;await page.getByRole('button',{name:'Повторить',exact:true}).first().click();
 await start.waitFor();assert.equal(starts,0);assert.equal(await page.getByRole('button',{name:'Симулировать успех'}).count(),0);
 await start.click();await check.waitFor();assert.equal(starts,1);assert.equal(await page.getByRole('button',{name:'Отменить резерв'}).count(),0);
 paused=true;delayChoices=true;badChoices='flag';contradiction=true;await page.reload();await page.getByText('Загружаем тестовые способы получения…').waitFor();assert.equal(await page.getByRole('button',{name:'Отменить резерв'}).count(),0,'cancel must be hidden until an initial authenticated checkout read');await dismiss();delayChoices=false;
 for(const nextBad of ['option','downgrade','']){await page.getByText('Не удалось загрузить тестовое оформление.',{exact:false}).waitFor();assert.equal(await page.getByRole('button',{name:'Отменить резерв'}).count(),0);assert.equal(await page.getByRole('button',{name:'Симулировать успех'}).count(),0);badChoices=nextBad;await page.getByRole('button',{name:'Повторить',exact:true}).first().click();}
 await page.getByText('Не удалось проверить доступность тестовой оплаты.',{exact:false}).waitFor();assert.equal(await start.count(),0);assert.equal(await page.getByRole('button',{name:'Отменить резерв'}).count(),0,'contradictory availability cannot erase durable presence');contradiction=false;await page.getByRole('button',{name:'Повторить',exact:true}).first().click();
 await check.waitFor();assert.equal(starts,1,'reload never starts a second request');
 assert.equal(await page.getByRole('button',{name:'Отменить резерв'}).count(),0);
 await check.click();const link=page.getByRole('link',{name:'Перейти к тестовой оплате'});await link.waitFor();assert.equal(await link.getAttribute('href'),'https://yookassa.ru/checkout/synthetic-preview');assert.equal(starts,1);assert.equal(reconciles,1);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:join(out,engine+'-pending-'+width+'.png')});
 await check.click();await page.getByText('Не удалось подтвердить результат.',{exact:false}).waitFor();assert.equal(await link.count(),0,'malformed readback invalidates the previously returned checkout link');
 await check.click();await page.getByText('ЮKassa отменила тестовую операцию.',{exact:false}).waitFor();await page.getByRole('button',{name:'Отменить резерв'}).waitFor();
 assert.equal(await link.count(),0);assert.equal(starts,1);assert.equal(reconciles,3);assert.equal(cancels,0);
 console.log(`${engine} ${width}: explicit one start, lost reply, paused reload, readback link, canceled status, no legacy simulation or stock mutation`);
 }finally{await ctx.close()}
}}finally{await browser.close();await new Promise(r=>server.close(r))}
