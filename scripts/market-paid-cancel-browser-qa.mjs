// Real compiled admin/customer UI. All requests outside a local static server are mocked or aborted.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const {chromium,webkit}=load('playwright');
const root=resolve(process.env.USD_PAID_CANCEL_DIST??'frontend/dist'),out=resolve(process.env.USD_PAID_CANCEL_EVIDENCE??'candidate-paid-cancel');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{const [body,type]=await readFile(file).then(buf=>[buf,mime[extname(file)]]).catch(async()=>[await readFile(join(root,'index.html')),mime['.html']]);
  res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const id='d832d2f3-9a7e-473f-9120-2676c9c776ad',time='2026-12-14T06:00:00Z',quote={goodsMinor:150000,feeMinor:29000,totalMinor:179000,currency:'RUB',units:3};
const receipt={...quote,orderId:id,createdAt:time,reason:'Согласовано с покупателем',operator:{id:'test-staff-8451',name:'Оператор стенда'}},items=[{id:'item',title:'Футболка USD',variant:'Чёрный · M',quantity:3,priceMinor:50000,subtotalMinor:150000,issuedQuantity:0}];
const widths=process.env.USD_PAID_CANCEL_WIDTHS?.split(',').map(Number)??[320,375,390,430,768,1024,1440,1920];
try{
 for(const engine of (process.env.USD_PAID_CANCEL_ENGINES??'chromium,webkit').split(',')){
  const opts={headless:true,executablePath:engine==='webkit'?process.env.USD_WEBKIT_PATH:process.env.USD_CHROMIUM_PATH};
  for(const width of widths){
   const browser=await (engine==='webkit'?webkit:chromium).launch(opts);try{
   const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
   const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(7500);
   let writes=0,reads=0,committed=false,offline=false,participant=false,dropBeforeCommit=width===320;
   const posted=[];const point={id:'warehouse',name:'Учебный склад',isActive:true,pickupNote:''};
   await ctx.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url()),p=url.pathname;
    if(url.origin===base)return r.continue();
    if(!['https://api.usd.example.test','https://api.usd-russia.ru'].includes(url.origin))return r.abort();
    const user={id:'synthetic',role:participant?'PARTICIPANT':'ADMIN',email:'synthetic@example.invalid',participantId:null};
    if(p==='/auth/refresh')return r.fulfill({json:{user,accessToken:'fixed-synthetic-token'}});
    if(p==='/auth/me')return r.fulfill({json:user});
    if(p==='/site-settings/public')return r.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
    if(p==='/market/status')return r.fulfill({json:{enabled:true,sandbox:true,offline:false,storefrontOpen:true}});
    if(p==='/market/admin')return r.fulfill({json:{products:[],points:[point],hasMore:false}});
    if(p==='/market/admin/sandbox/order-board')return r.fulfill({json:{total:1,hasMore:false,events:[],eventSummary:null,items:[{id,providerOrder:false,cdekOrder:false,warehouse:point.name,createdAt:time,
     state:committed?'CANCELLED':'TEST_PAID',paidCancellation:committed?receipt:null,grossMinor:quote.totalMinor,expiresAt:null,method:'COURIER',pointLabel:'Учебный город',
     fulfillment:{status:committed?'NOT_READY':'PACKED',handed:0,total:3},returns:{pending:0,posted:0,denied:0},items}]}});
    if(p==='/market/admin/sandbox/orders/'+id+'/paid-cancellation'){
     if(req.method()==='POST'){
      writes++;posted.push(req.postDataJSON());if(!dropBeforeCommit||writes===2)committed=true;
      if(writes===1){offline=true;return r.abort('failed');}
      return r.fulfill({json:receipt});
     }
     reads++;if(offline)return r.abort('failed');
     return r.fulfill({json:{simulation:true,receipt:committed?receipt:null,quote:committed?null:quote,blocked:null}});
    }
    const order={id,state:'CANCELLED',payment:'SIMULATED',currency:'RUB',paidCancellation:{totalMinor:quote.totalMinor,createdAt:time},totalMinor:150000,
     warehouse:point,createdAt:time,expiresAt:time,closedAt:time,lines:items,receivingMethod:'COURIER',testPayment:{...quote,method:'COURIER',locationLabel:'Учебный город',approvedAt:time}};
    if(p==='/market/orders/me/'+id)return r.fulfill({json:order});
    if(p==='/market/orders/me')return r.fulfill({json:{enabled:true,items:[order],hasMore:false}});
    if(req.method()!=='GET')throw Error('Unexpected mutation: '+p);return r.fulfill({json:[]});
   });
   await page.goto(base+'/admin/market');
   await page.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:800}).catch(()=>{});
   const button=name=>page.getByRole('button',{name,exact:true});
   await button('Получение').click();await button('Заказы').click();await button('Отменить до отгрузки').click();
   await page.getByRole('form',{name:'Полная отмена заказа'}).waitFor();
   assert.equal(await button('Подтвердить полную отмену').isDisabled(),true);
   await page.getByLabel('Причина отмены').fill('Согласовано с покупателем');
   assert.equal(await button('Подтвердить полную отмену').isDisabled(),true);
   await page.getByRole('checkbox',{name:/согласована/}).check();
   assert.equal(await button('Подтвердить полную отмену').isEnabled(),true);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if([390,1440].includes(width)){await page.getByRole('form',{name:'Полная отмена заказа'}).screenshot({path:join(out,engine+'-'+width+'-form.png')});await page.screenshot({path:join(out,engine+'-'+width+'-confirm.png'),fullPage:true});}
   assert.equal(writes,0);await button('Подтвердить полную отмену').click();
   await button('Проверить состояние заказа').waitFor();await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Проверить состояние заказа')?.disabled);
   assert.equal(writes,1);assert.ok(reads>=2);offline=false;await button('Проверить состояние заказа').click();
   if(dropBeforeCommit){await button('Повторить ту же отмену').click();assert.deepEqual(posted[0],posted[1]);}
   await page.getByRole('heading',{name:'Отменён до отгрузки'}).waitFor();assert.equal(await page.getByText('Согласовано с покупателем',{exact:true}).isVisible(),true);assert.equal(await page.getByText(/Оператор стенда/).isVisible(),true);assert.equal(writes,dropBeforeCommit?2:1);
   await button('К списку заказов').click();await button('Квитанция отмены').waitFor();
   await button('Квитанция отмены').click();await page.getByRole('heading',{name:'Отменён до отгрузки'}).waitFor();
   assert.equal(writes,dropBeforeCommit?2:1);
   if([390,1440].includes(width))await page.getByRole('region',{name:'Квитанция отмены'}).screenshot({path:join(out,engine+'-'+width+'-receipt.png')});
   participant=true;await page.goto(base+'/market/orders/'+id);await page.getByText('Отменён до отгрузки',{exact:true}).waitFor();
   assert.equal(await page.getByText(/Тестовая оплата отменена полностью/).isVisible(),true);assert.equal(await button('Подтвердить полную отмену').count(),0);
   assert.equal(await page.getByText('Оплата не принималась.').count(),0);assert.equal(await page.getByText(/Согласовано с покупателем|Оператор стенда/).count(),0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   assert.deepEqual(errors,[]);await ctx.close();console.log(JSON.stringify({engine,width,writes,reads,mode:dropBeforeCommit?'unchanged-key-retry':'committed-lost-response',redelivery:false,passed:true}));
  }finally{await browser.close();}}
 }
}finally{await new Promise(r=>server.close(r));}
