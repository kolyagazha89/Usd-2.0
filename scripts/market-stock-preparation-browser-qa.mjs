// Production UI bundle, loopback only. These fixtures mirror the CMS/status
// contract asserted against PostgreSQL by qa-market-stock-preparation-db.mjs.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const root=resolve('frontend/dist');
const out=process.env.USD_QA_ARTIFACTS&&resolve(process.env.USD_QA_ARTIFACTS);
if(out)await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 const file=resolve(root,'.'+path);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{
  const staticFile=path.startsWith('/market')||path==='/'?join(root,'index.html'):file;
  res.writeHead(200,{'Content-Type':types[extname(staticFile)]??'application/octet-stream'}).end(await readFile(staticFile));
 }catch{res.end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const kind=process.env.USD_BROWSER_ENGINE??'chromium';
assert.ok(['chromium','webkit'].includes(kind));
const browser=await createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright')[kind].launch(getBrowserLaunchOptions());
try{
 for(const width of getCandidateQaOptions().widths){
  const ctx=await browser.newContext({viewport:{width,height:860},serviceWorkers:'block',reducedMotion:'reduce'});
  const reads=[],commercialProbes=[],unexpected=[];
  const user={id:'fixture-owner',role:'PARTICIPANT',email:'buyer@example.invalid'};
  await ctx.route('**/*',async r=>{
   const url=new URL(r.request().url()),p=url.pathname;
   if(url.origin===base)return r.continue();
   if(!isCandidateApiRequest(url))return r.abort();
   if(p==='/auth/refresh')return r.fulfill({json:{user,accessToken:'synthetic-only'}});
   if(p==='/auth/me')return r.fulfill({json:user});
   if(p==='/site-settings/public')return r.fulfill({json:{settings:{features:{marketPilot:true},market:{storefrontPaused:false}}}}); // stale CMS
   if(p==='/market/status')return r.fulfill({json:{enabled:true,storefrontOpen:false,stockOperations:true,sandbox:false}});
   // Stock-only deployments have no commercial controller. Only its explicit
   // 404 allows this tab to use the independently paused legacy storefront.
   if(p==='/market/commercial/status'){
    commercialProbes.push(r.request().method());
    return r.fulfill({status:404,json:{statusCode:404,message:'Not Found'}});
   }
   if(p==='/market/orders/me'){reads.push(p);return r.fulfill({json:{enabled:true,items:[],hasMore:false}})}
   if(p.startsWith('/market/'))unexpected.push(p);
   return r.fulfill({json:[]});
  });
  const page=await ctx.newPage();page.setDefaultTimeout(7500);
  for(const endpoint of ['/market','/market/product/fixture','/market/cart']){
   await page.goto(base+endpoint);
   await page.getByRole('heading',{name:'Витрина USD Market временно закрыта'}).waitFor();
   assert.equal(await page.locator('.usd-retail-buy,.usd-retail-line,.usd-retail-method').count(),0);
   if(out&&endpoint==='/market')await page.screenshot({path:join(out,kind+'-'+width+'.png')});
  }
  await page.goto(base+'/market/orders');await page.getByText('Витрина закрыта. Новые заказы и оплата недоступны.').waitFor();
  await page.waitForFunction(()=>!document.querySelector('[aria-busy=true]'));
  assert.ok(reads.length>0);assert.ok(commercialProbes.length>=4);assert.ok(commercialProbes.every(method=>method==='GET'));assert.deepEqual(unexpected,[]);
  console.log(kind+' '+width+': direct catalog, product and cart closed; own order history remains available.');
  await ctx.close();
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
