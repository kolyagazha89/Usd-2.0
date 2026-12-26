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
const root=resolve('frontend/dist'),out=resolve('candidate-market-provider-onboarding');await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{let body,type;try{body=await readFile(file);type=mime[extname(file)]}catch{body=await readFile(join(root,'index.html'));type=mime['.html']}
 res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body)}catch{res.writeHead(500).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
try {for (const width of (process.env.USD_QA_WIDTHS??'320,375,390,430,768,1024,1440,1920').split(',').map(Number)) {
 const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});try{
 const user={id:'fixture-admin',role:'ADMIN',email:'qa@example.invalid'};let state='partial',reads=0,unexpectedWrites=0;
 const model=(checks,eligibleForExternalRehearsal=false)=>({mode:'OFFLINE_CONFIGURATION_ONLY',checks,eligibleForExternalRehearsal,externalVerified:false,commercialReady:false});
 await ctx.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url()),p=url.pathname;
  if(url.origin===base)return r.continue(); if(!isCandidateApiRequest(url))return r.abort();
  if(p==='/auth/refresh')return r.fulfill({json:{user,accessToken:'fixture-token'}});
  if(p==='/auth/me')return r.fulfill({json:user});
  if(p==='/site-settings/public')return r.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}}});
  if(p==='/market/status')return r.fulfill({json:{enabled:true,sandbox:true,providerSetup:true,offline:false,storefrontOpen:false}});
  if(p==='/market/admin')return r.fulfill({json:{products:[],points:[],hasMore:false}});
  if(req.method()!=='GET'){unexpectedWrites++;return r.fulfill({status:405,json:{}});}
  if(p==='/market/admin/sandbox/provider-onboarding'){
   reads++;if(state==='error')return r.fulfill({status:503,json:{}});
   if(state==='malformed')return r.fulfill({json:model({shop:'READY',redirect:'READY',carrier:{toString:'invalid'},parcels:'READY'},true)});
   if(state==='ready')return r.fulfill({json:model({shop:'READY',redirect:'READY',carrier:'READY',parcels:'READY'},true)});
   return r.fulfill({json:model({shop:'DISABLED',redirect:'DISABLED',carrier:'MISSING',parcels:'INVALID'})});
  }
  return r.fulfill({json:[]});
 });
 const page=await ctx.newPage();page.setDefaultTimeout(9000);
 await page.goto(base+'/admin/market?tab=providerSetup');await page.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:1500}).catch(()=>{});
 const root=page.getByRole('region',{name:'Подключение оплаты и доставки'}), retry=root.getByRole('button',{name:'Повторить проверку'});
 await root.getByText('Не заполнено',{exact:true}).waitFor().catch(async e=>{console.error((await page.locator('body').innerText()).slice(0,2000));throw e});await root.getByText('Нужно исправить',{exact:true}).waitFor();
 assert.equal(await root.getByRole('button').count(),1);assert.equal(await root.locator('input').count(),0);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow at '+width);
 if(width===390||width===1440){await root.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,engine+'-'+width+'.png')});}
 state='ready';await retry.click();await root.getByText('Формат настроек проверен.',{exact:true}).waitFor();
 assert.equal(await root.getByText('Формат проверен',{exact:true}).count(),4);
 state='error';await retry.click();await root.getByRole('alert').waitFor();
 assert.equal(await root.getByText('Формат настроек проверен.',{exact:true}).count(),0);
 state='malformed';await retry.click();await root.getByRole('alert').waitFor();
 assert.equal(await root.getByText('Формат настроек проверен.',{exact:true}).count(),0);
 state='partial';await retry.click();await root.getByText('Не заполнено',{exact:true}).waitFor();assert.equal(reads,5);assert.equal(unexpectedWrites,0);
 console.log(engine,width+': remediation, read-only success, failure without stale green, invalid response, recovery, no overflow');
 }finally{await ctx.close();}
}}finally{await browser.close();await new Promise(r=>server.close(r));}
