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
const root=resolve('frontend/dist'),out=resolve('candidate-market-cdek-checkout');await mkdir(out,{recursive:true});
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
 const id='fixture-carrier-order',path='/market/sandbox/orders/'+id,provider=path+'/provider-attempt',delivery='/market/sandbox/delivery/orders/'+id;
 const user={id:'fixture-owner',role:'PARTICIPANT',email:'buyer@example.invalid'};
 const expiry=new Date(Date.now()+240000).toISOString();
 const order={id,state:'HELD',createdAt:new Date().toISOString(),expiresAt:expiry,totalMinor:180000,currency:'RUB',receivingMethod:'COURIER',warehouse:{name:'Тестовый склад'},lines:[{id:'one',title:'Футболка USD',variant:'Чёрная M',quantity:1,subtotalMinor:180000,issuedQuantity:0}]};
 const point={code:'FIXTURE-PVZ',city:42,address:'Тестовый пункт выдачи'},quote={quoteId:'dd0e8058-f1a1-4ffe-bd27-3966e9a59625',environment:'sandbox',goodsMinor:180000,deliveryMinor:47010,totalMinor:227010,currency:'RUB',workingDays:{min:2,max:4},point,expiresAt:expiry};
 const plan={id:'fixture-plan',version:1,method:'COURIER',destination:'CDEK',locationLabel:'Тестовый пункт выдачи',goodsMinor:180000,feeMinor:47010,totalMinor:227010,currency:'RUB'};
 const quoteB={...quote,quoteId:'a9700afe-008d-4585-8e42-34432fafee14',deliveryMinor:48000,totalMinor:228000};
 const receipt={quoteId:quote.quoteId,expiresAt:expiry,point,workingDays:quote.workingDays,plan};
 let accepted=false,existing=false,paid=false,points=0,quotes=0,accepts=0,starts=0,confirms=0;
 const attempt={test:true,orderId:id,version:1,state:'SUCCEEDED',fiscalState:'REGISTERED',fulfillmentAvailable:true};
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),p=url.pathname;
  if(url.origin===base)return route.continue();if(!isCandidateApiRequest(url))return route.abort();
  if(p==='/auth/refresh')return route.fulfill({json:{user,accessToken:'fixture-token'}});
  if(p==='/auth/me')return route.fulfill({json:user});
  if(p==='/market/status')return route.fulfill({json:{enabled:true,sandbox:true,storefrontOpen:true}});
  if(p==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
  if(p==='/market/orders/me/'+id)return route.fulfill({json:{...order,state:paid?'TEST_PAID':'HELD',providerAttemptExists:existing}});
  if(p===path)return route.fulfill({json:{enabled:true,options:accepted?[plan]:[],plan:accepted?plan:null,state:paid?'TEST_PAID':'HELD',providerTest:true,deliveryTest:true,...(accepted?{acceptedDelivery:receipt}:{})}});
  if(p===delivery+'/availability')return route.fulfill({json:{environment:'sandbox',modes:['PICKUP_POINT','COURIER'],expiresAt:expiry}});
  if(p===delivery+'/points'){points++;return route.fulfill({json:[point]})}
  if(p===delivery+'/quotes'){quotes++;assert.deepEqual(req.postDataJSON(),{kind:'PICKUP_POINT',pointCode:point.code});return route.fulfill({json:quotes===1?quote:quoteB})}
  if(p===delivery+'/accept'){accepts++;
   if(accepts===1){assert.deepEqual(req.postDataJSON(),{quoteId:quote.quoteId,expectedVersion:0,expectedTotalMinor:227010});accepted=true;}
   else assert.deepEqual(req.postDataJSON(),{quoteId:quoteB.quoteId,expectedVersion:1,expectedTotalMinor:228000});
   return route.abort('failed')
  }
  if(p===delivery+'/accepted')return route.fulfill(accepted?{json:receipt}:{status:404,json:{}});
  if(p===provider+'/availability')return route.fulfill({json:{available:accepted&&!existing,existing}});
  if(p===provider&&req.method()==='POST'){starts++;assert.equal(req.postDataJSON().version,1);existing=true;return route.fulfill({json:attempt})}
  if(p===provider+'/confirm-fulfillment'){confirms++;assert.deepEqual(req.postDataJSON(),{version:1,confirmed:true});paid=true;return route.abort('failed')}
  if(p===provider&&req.method()==='GET')return route.fulfill({json:attempt});
  if(p===path+'/simulate'||p===path+'/plan')throw Error('Legacy payment or plan action must not execute for accepted carrier quote');
  return route.fulfill({json:[]});
 });
 const page=await ctx.newPage();page.setDefaultTimeout(12000);
 await page.goto(base+'/market/orders/'+id);
 await page.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:3000}).catch(()=>{});
 const find=page.getByRole('button',{name:'Найти пункты выдачи'});
 await find.waitFor();assert.equal(points,0);assert.equal(quotes,0);assert.equal(starts,0);
 await find.click();await page.getByRole('radio',{name:point.address,exact:true}).check();
 await page.getByRole('button',{name:'Рассчитать доставку'}).click();await page.getByRole('button',{name:'Подтвердить доставку и сумму'}).waitFor();
 assert.equal(quotes,1);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:join(out,engine+'-quote-'+width+'.png')});
 await page.getByRole('button',{name:'Подтвердить доставку и сумму'}).click();
 const start=page.getByRole('button',{name:'Открыть тестовую оплату'});await start.waitFor();
 assert.equal(accepts,1);assert.equal(starts,0);
 await page.getByRole('button',{name:'Изменить доставку'}).click();
 if(await find.count())await find.click();await page.getByRole('radio',{name:point.address,exact:true}).check();
 await page.getByRole('button',{name:'Рассчитать доставку'}).click();await page.getByRole('button',{name:'Подтвердить доставку и сумму'}).waitFor();
 assert.equal(await start.count(),0,'old payment must be hidden during new quote editing');
 await page.getByRole('button',{name:'Подтвердить доставку и сумму'}).click();
 await page.getByRole('button',{name:'Проверить сохранённый расчёт'}).click();
 await start.waitFor();assert.equal(accepts,2);assert.equal(starts,0);
 await start.click();await page.getByRole('button',{name:'Подтвердить тестовый заказ'}).waitFor();
 await page.getByRole('button',{name:'Подтвердить тестовый заказ'}).click();
 await page.getByText('Симуляция завершена. Реальные деньги не списаны.',{exact:false}).waitFor();
 assert.equal(starts,1);assert.equal(confirms,1);assert.equal(accepts,2);
 assert.equal(await page.getByRole('button',{name:'Проверить состояние заказа',exact:true}).count(),0);
 assert.equal(await page.getByText('Подтверждение заказа не получено.',{exact:false}).count(),0);
 assert.equal(await page.getByText('ЮKassa подтвердила тестовую операцию. Заказ USD и остатки не изменены.',{exact:false}).count(),0);
 console.log(engine+' '+width+': explicit PVZ quote, lost accepted response recovered, single payment, single fulfillment, no legacy writes');
 }finally{await ctx.close()}
}}finally{await browser.close();await new Promise(r=>server.close(r))}
