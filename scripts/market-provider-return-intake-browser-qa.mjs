// Real built UI. Every remote request is blocked or answered from a synthetic fixture.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
import {verifyPhysicalBuyer} from './market-buyer-return-scenario.mjs';
const engine=process.env.USD_QA_BROWSER??'chromium';
const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const browser=await load('playwright')[engine].launch(getBrowserLaunchOptions());
const root=resolve('frontend/dist'),out=resolve('candidate-market-return-intake-'+engine);await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{let body,type;try{body=await readFile(file);type=mime[extname(file)]}catch{body=await readFile(join(root,'index.html'));type=mime['.html']}
 res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body)}catch{res.writeHead(500).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
try{
 for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){
  await verifyPhysicalBuyer(browser,base,out,width);
  const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  try{
   await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
   const id='fixture-provider-intake',user={id:'fixture-admin',role:'ADMIN',email:'qa@example.invalid'};
   const point={id:'wh',name:'Учебный склад',isActive:true};
   let received=false,writes=0;
   const row=()=>({id:'claim-test',orderId:id,lineId:'one',providerIntake:true,intakeAvailable:true,state:received?'QUARANTINED':'REQUESTED',
    quantity:1,creditMinor:180000,revision:received?2:1,reason:'Не подошёл размер',createdAt:'2026-12-24T11:30:00Z',line:{title:'Футболка USD',variant:'Чёрная M'}});
   await ctx.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url()),p=url.pathname;
    if(base===url.origin)return r.continue();if(!isCandidateApiRequest(url))return r.abort();
    if(p==='/auth/refresh')return r.fulfill({json:{user,accessToken:'fixture-token'}});
    if(p==='/auth/me')return r.fulfill({json:user});
    if(p==='/site-settings/public')return r.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
    if(p==='/market/status')return r.fulfill({json:{enabled:true,sandbox:true,offline:false,storefrontOpen:false}});
    if(p==='/market/admin')return r.fulfill({json:{products:[],points:[point],hasMore:false}});
    if(p==='/market/admin/sandbox/order-board')return r.fulfill({json:{total:1,hasMore:false,events:[],eventSummary:null,items:[{id,warehouse:point.name,createdAt:'2026-12-24T11:30:00Z',state:'TEST_PAID',paidCancellation:null,grossMinor:360000,expiresAt:null,method:'PICKUP',pointLabel:point.name,providerOrder:true,cdekOrder:false,fulfillment:{status:'PARTIAL',handed:1,total:2},returns:{pending:1,posted:0,denied:0},items:[{id:'one',title:'Футболка USD',variant:'Чёрная M',quantity:2,issuedQuantity:1}]}]}});
    if(p==='/market/admin/sandbox/returns')return r.fulfill({json:{items:[row()],hasMore:false}});
    if(p==='/market/admin/sandbox/returns/claim-test'&&req.method()==='PATCH'){
     assert.deepEqual(req.postDataJSON(),{action:'RECEIVE',revision:1});writes++;received=true;return r.fulfill({json:row()});
    }
    return r.fulfill({json:[]});
   });
   const page=await ctx.newPage();page.setDefaultTimeout(7500);
   await page.goto(base+'/admin/market');
   const button=name=>page.getByRole('button',{name,exact:true});
   await button('Получение').click();await button('Заказы').click();await button('Открыть возвраты').click();
   await button('Принять в карантин').click();await button('Подтвердить: Принять в карантин').click();
   await page.getByText('На карантине. Проверьте возврат денег отдельно.', {exact:false}).waitFor();
   assert.equal(await button('Годен: вернуть на склад').count(),0);assert.equal(await button('Брак: списать').count(),0);
   assert.equal(writes,1);
   const area=page.getByRole('region',{name:'Возвраты магазина'});
   assert.ok(await area.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'case overflows viewport');
   await area.screenshot({path:join(out,'desk-quarantine-'+width+'.png')});
   console.log(engine+' '+width+': partial claim + warehouse intake, financial/saleable actions absent.');
  }finally{await ctx.close();}
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
