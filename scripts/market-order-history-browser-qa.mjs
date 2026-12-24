// Real built UI on loopback; the only API responses are synthetic. No external requests.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const {chromium}=load('playwright');
const root=resolve('frontend/dist'),out=resolve('candidate-market-history');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{
  let body,type;
  try{body=await readFile(file);type=mime[extname(file)];}
  catch{body=await readFile(join(root,'index.html'));type=mime['.html'];}
  res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch(getBrowserLaunchOptions());
try{
 for(const width of [390,1440]){
  for(const paused of [false,true]){
   const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
   const id='fixture-order-1', history='/market/orders', target=history+'/'+id;
   const user={id:'fixture-owner',role:'PARTICIPANT',email:'buyer@example.invalid'};
   const session={user,accessToken:'synthetic-only'};
   const order={id,state:'HELD',receivingMethod:'PICKUP',createdAt:'2026-12-16T12:15:00Z',expiresAt:'2026-12-16T12:30:00Z',currency:'RUB',totalMinor:150000,warehouse:{id:'pickup',name:'Учебный склад'},lines:[]};
   const checkout='/market/sandbox/orders/'+id;
   const quote={method:'PICKUP',locationLabel:'Учебный склад',destination:null,goodsMinor:150000,feeMinor:0,totalMinor:150000,currency:'RUB'};
   let loggedIn=false,orderReads=0,offline=false,approvals=0;
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    if(url.origin===base)return route.continue();
    if(!isCandidateApiRequest(url))return route.abort();
    if(path==='/auth/login'){loggedIn=true;return route.fulfill({status:201,json:session})}
    if(path==='/auth/refresh')return loggedIn?route.fulfill({json:session}):route.fulfill({status:401,json:{}});
    if(path==='/auth/me')return route.fulfill({json:user});
    if(path==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:!paused},market:{storefrontPaused:paused}}}});
    if(path==='/market/status')return route.fulfill({json:{enabled:true,storefrontOpen:!paused,sandbox:!paused}});
    if(path===checkout){
     assert.ok(loggedIn);assert.ok(!paused);
     return offline?route.fulfill({status:503,json:{message:'Offline'}}):route.fulfill({json:{
      enabled:true,state:order.state,options:order.state==='HELD'?[quote]:[],plan:{...quote,id:'fixed',version:1},
     }});
    }
    if(path===checkout+'/simulate'){
     assert.equal(route.request().method(),'POST');assert.ok(loggedIn);assert.ok(!paused);
     approvals++;order.state='TEST_PAID';offline=true;return route.abort('failed');
    }
    if(path==='/market/orders/me/'+id){assert.ok(loggedIn);orderReads++;return route.fulfill({json:order})}
    if(path==='/market/orders/me')return route.fulfill({json:{enabled:true,items:[order],hasMore:false}});
    return route.fulfill({json:[]});
   });
   const page=await context.newPage();
   page.setDefaultTimeout(7500);
   await page.goto(base+target);
   await page.getByRole('link',{name:'Войти в USD',exact:true}).click();
   await page.waitForURL(base+'/login?next='+encodeURIComponent(target));
   assert.equal(orderReads,0);
   await page.getByLabel('Email',{exact:true}).fill(user.email);
   await page.getByLabel('Пароль',{exact:true}).fill('not-a-real-password');
   await page.locator('form').getByRole('button',{name:'Войти',exact:true}).click();
   await page.waitForURL(base+target);
   await page.getByRole('heading',{name:'Тестовый заказ №'+id.slice(0,8)}).waitFor();
   assert.ok(orderReads>0);
   const closed=page.getByText('Витрина закрыта. Новые заказы и оплата недоступны.');
   if(paused)await closed.waitFor();else assert.equal(await closed.count(),0);
   await page.screenshot({path:join(out,'order-'+width+(paused?'-paused':'-open')+'.png'),fullPage:true});
   if(!paused){
    const cookies=page.getByRole('button',{name:'Только необходимые',exact:true});if(await cookies.count())await cookies.click();
    await page.getByRole('checkbox',{name:/Подтверждаю тестовую операцию/}).check();
    await page.getByRole('button',{name:'Симулировать успех'}).click();
    const check=page.getByRole('button',{name:'Проверить статус',exact:true});
    await check.waitFor();assert.equal(approvals,1);
    assert.equal(await page.getByRole('button',{name:'Отменить резерв',exact:true}).count(),0);
    assert.equal(await page.getByText('Оплата не принималась.',{exact:true}).count(),0);
    const before=orderReads;offline=false;await check.click();
    await page.getByText('Симуляция завершена. Реальные деньги не списаны.',{exact:true}).waitFor();
    await page.getByText('Тестовая оплата прошла',{exact:true}).waitFor();
    assert.equal(approvals,1);assert.ok(orderReads>before);
   }
   await page.getByRole('link',{name:'К моим заказам',exact:true}).click();
   await page.waitForURL(base+history);
   await page.getByRole('link',{name:'Открыть заказ',exact:true}).click();
   await page.waitForURL(base+target);
   await context.close();
  }
  console.log(width+': guest → exact login return → order → history → same order; open and paused storefront passed');
 }
} finally {
 await browser.close();
 await new Promise(done=>server.close(done));
}
