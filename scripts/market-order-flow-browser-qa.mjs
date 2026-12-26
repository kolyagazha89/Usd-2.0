// Real built UI on loopback; the only API responses are synthetic. No external requests.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {verifyBuyerReturn} from './market-buyer-return-scenario.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const {chromium}=load('playwright'),{AxeBuilder}=load('@axe-core/playwright');
const root=resolve('frontend/dist'),out=resolve('candidate-market-flow');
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
  await verifyBuyerReturn(browser,base,out,width);
  const user={id:'fixture-admin',role:'ADMIN',email:'synthetic@example.invalid',participantId:null};
  const item={id:'test-shirt',title:'Тестовая футболка USD',description:'Синтетический товар',category:'CLOTHING',isActive:false,variants:[]};
  const point={id:'stock-point',name:'Учебный склад',isActive:true,pickupNote:''};

  const orderId='d832d2f3-9a7e-473f-9120-2676c9c776ad',createdAt='2026-12-14T06:00:00Z';
  const items=[{id:'item',title:item.title,variant:'Чёрный · M',quantity:1,issuedQuantity:0}];
  const steps=['AWAITING_PACK','PACKED','SENT','DELIVERED'],cases=['REQUESTED','QUARANTINED','TEST_REFUNDED'];
  let shipping=0,returns=0;
  const ctx=await browser.newContext({viewport:{width,height:920},reducedMotion:'reduce',serviceWorkers:'block'});
  await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname;
   if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   if(p==='/auth/refresh')return route.fulfill({json:{user,accessToken:'fixed-synthetic-token'}});
   if(p==='/auth/me')return route.fulfill({json:user});
   if(p==='/site-settings/public')return route.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
   if(p==='/market/status')return route.fulfill({json:{enabled:true,sandbox:true,offline:false,storefrontOpen:true}});

   if(p==='/market/admin')return route.fulfill({json:{products:[],points:[point],hasMore:false}});
   const prefix='/market/admin/sandbox/';
   if(p===prefix+'order-board')return route.fulfill({json:{total:1,hasMore:false,events:[],eventSummary:null,items:[{
    id:orderId,providerOrder:false,cdekOrder:false,warehouse:point.name,createdAt,state:'TEST_PAID',grossMinor:180000,expiresAt:null,
    method:'COURIER',pointLabel:'Учебный город',fulfillment:{status:steps[shipping],handed:shipping===3?1:0,total:1},
    returns:{pending:shipping===3&&returns<2?1:0,posted:returns===2?1:0,denied:0},items,
   }]}});
   if(p===prefix+'shipments/'+orderId||p===prefix+'returns/case'){
    assert.equal(req.method(),'PATCH');
    const {action,revision}=req.postDataJSON();
    if(p.endsWith(orderId)){
     assert.equal(revision,shipping);assert.equal(action,['PACK','SEND','DELIVER'][shipping]);shipping++;
     return route.fulfill({json:{}});
    }
    assert.equal(revision,returns);assert.equal(action,['RECEIVE','RESTOCK'][returns]);returns++;
    return route.fulfill({json:{state:cases[returns]}});
   }
   if(p===prefix+'shipments'||p===prefix+'returns'){
    assert.equal(url.searchParams.get('orderId'),orderId);
    assert.equal(url.searchParams.has('state'),false);
    const parcel={id:orderId,warehouse:point.name,location:'Учебный город',createdAt,items,
     shipment:shipping?{state:steps[shipping],revision:shipping,trackingCode:'USD-TEST-123'}:null};
    const request={id:'case',orderId,quantity:1,creditMinor:180000,reason:'Не подошёл размер',createdAt,
     revision:returns,state:cases[returns],line:items[0]};
    return route.fulfill({json:{items:[p.endsWith('returns')?request:parcel],hasMore:false}});
   }
   return route.fulfill({json:[]});
  });
  const a=await ctx.newPage();
  a.setDefaultTimeout(15000);
  await a.goto(base+'/admin/market');
  await a.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:1500}).catch(()=>{});

  const click=name=>a.getByRole('button',{name,exact:true}).click();
  async function check(name){
   assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
   assert.equal((await new AxeBuilder({page:a}).include('.usd-market-admin').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations.length,0);
   await a.evaluate(()=>scrollTo(0,0));
   await a.screenshot({path:join(out,name+'-'+width+'.png'),fullPage:true});
  }
  await click('Получение');await click('Заказы');
  const search=a.getByRole('searchbox',{name:'Номер заказа'});
  await search.fill(orderId.slice(0,8));await click('Найти заказы');
  await click('Открыть доставку');
  for(const label of ['Отметить сборку','Отметить отправку','Отметить получение']){
   await click(label);
   if(label==='Отметить отправку')await check('PACKED');
   await click('Подтвердить: '+label.toLowerCase());
  }
  await a.getByText('Статус: Доставлено').waitFor();
  await click('К списку заказов');
  assert.equal(await search.inputValue(),orderId.slice(0,8));
  await click('Открыть возвраты');
  for(const label of ['Принять в карантин','Годен: вернуть на склад']){
   await click(label);await click('Подтвердить: '+label);
  }
  await a.getByText('Тестовый возврат оформлен',{exact:true}).waitFor();
  await check('RETURNED');
  await click('К списку заказов');
  await a.getByText('В работе: 0 · Завершено: 1').waitFor();
  assert.equal(shipping,3);assert.equal(returns,2);
  await ctx.close();console.log(width+': order, pack, send, deliver, quarantine, restock, filters, scoped WCAG passed');
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
