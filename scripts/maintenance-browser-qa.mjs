import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';

assert.ok(process.env.USD_BROWSER_TOOLING,'Set USD_BROWSER_TOOLING to Playwright installation root');
const {chromium,webkit}=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const publicRoot=resolve('frontend/public');
const assets=new Map(await Promise.all([
 ['/usd/maintenance.js','text/javascript; charset=utf-8'],['/usd/maintenance.css','text/css'],
 ['/usd/usd-emblem.webp','image/webp'],['/usd/maintenance.html','text/html'],
].map(async([name,type])=>[name,[type,await readFile(join(publicRoot,name))]])));
const output=resolve(process.env.USD_MAINTENANCE_QA_OUTPUT??'/tmp/usd-maintenance-qa');
await mkdir(output,{recursive:true});
let planned=false,available=true,fault=false,polls=0,readiness=0,requests=[];
const home='<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/usd/maintenance.css"><script src="/usd/maintenance.js" defer></script></head><body><main><h1>USD fixture</h1><label>Черновик <input id="draft"></label></main></body></html>';
const server=createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/usd-maintenance-status'){
   polls++;requests.push({path,authorization:req.headers.authorization,cookie:req.headers.cookie});
   if(fault){res.writeHead(502,{'Cache-Control':'no-store'}).end();return}
   if(planned){res.writeHead(503,{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':'10','X-USD-Maintenance':'planned'}).end('{"state":"updating"}');return}
   res.writeHead(204,{'Cache-Control':'no-store','X-USD-Maintenance':'idle'}).end();return
 }
 if(path==='/usd-maintenance-ready'){
   readiness++;requests.push({path,authorization:req.headers.authorization,cookie:req.headers.cookie});
   res.writeHead(available&&!planned?204:503,{'Cache-Control':'no-store'}).end();return
 }
 if(assets.has(path)){const [type,body]=assets.get(path);res.writeHead(200,{'Content-Type':type}).end(body);return}
 if(planned&&path!=='/offline-event'){
   res.writeHead(503,{'Content-Type':'text/html','Cache-Control':'no-store','Retry-After':'10'}).end(assets.get('/usd/maintenance.html')[1]);return
 }
 res.writeHead(200,{'Content-Type':'text/html'}).end(home);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port;
const widths=[375,390,430,768,1024,1440,1920];
const report=[];
async function restartPoll(page){
 const before=polls;
 for(let i=0;i<50&&polls===before;i++){await page.evaluate(()=>window.dispatchEvent(new Event('online')));await page.waitForTimeout(60);}
 assert.ok(polls>before,'poll did not start');
}
try{
 for(const [engine,browserType] of [['chromium',chromium],['webkit',webkit]]){
  if(process.env.USD_QA_ENGINE&&process.env.USD_QA_ENGINE!==engine)continue;
  const browser=await browserType.launch({headless:true,...(engine==='chromium'&&process.env.USD_BROWSER_EXECUTABLE?{executablePath:process.env.USD_BROWSER_EXECUTABLE}:engine==='webkit'&&process.env.USD_WEBKIT_EXECUTABLE?{executablePath:process.env.USD_WEBKIT_EXECUTABLE}:{})});
  try{
   for(const width of widths){
    planned=true;fault=false;available=false;
    const context=await browser.newContext({viewport:{width,height:width>=768?900:844},reducedMotion:'reduce'});
    await context.addCookies([{name:'fixture-private',value:'synthetic',url}]);
    const page=await context.newPage();
    const response=await page.goto(url+'/news?filter=test');
    assert.equal(response.status(),503);
    await page.getByRole('heading',{name:'Идёт обновление'}).waitFor();
    assert.equal(await page.locator('.usd-maintenance-panel').evaluate(element=>{const box=element.getBoundingClientRect();return box.left>=0&&box.right<=innerWidth&&box.top>=0&&box.bottom<=innerHeight}),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:join(output,engine+'-'+width+'.png')});
    const beforeReady=readiness;planned=false;
    await restartPoll(page);
    await page.getByRole('heading',{name:'Проверяем доступность'}).waitFor();
    for(let i=0;i<100&&readiness===beforeReady;i++)await page.waitForTimeout(20);
    assert.ok(readiness>beforeReady,'actual not-ready probe missing');
    assert.equal(await page.locator('body').getAttribute('data-usd-maintenance-page'),'');
    // No false successful recovery while actual readiness is still 503.
    const expectedReadiness=readiness+1;available=true;
    await page.waitForTimeout(80);await restartPoll(page);
    await page.getByRole('heading',{name:'USD fixture'}).waitFor();
    assert.ok(readiness>=expectedReadiness);
    assert.equal(new URL(page.url()).search,'?filter=test');
    report.push({engine,width,static503:true,geometry:true,recovered:true});
    await context.close();
   }
   // Already-open app: generic 502 never becomes a planned-update modal;
   // explicit planned state blocks interaction but retains the user's draft.
   planned=false;available=true;fault=true;
   const page=await browser.newPage({viewport:{width:390,height:844}});
   await page.goto(url+'/participant');
   await page.locator('#draft').fill('Незавершённый черновик');
   await page.waitForTimeout(100);
   assert.equal(await page.locator('dialog[open]').count(),0);
   fault=false;planned=true;
   await restartPoll(page);
   await page.getByRole('heading',{name:'Идёт обновление'}).waitFor();
   assert.equal(await page.locator('dialog[open]').count(),1);
   await page.keyboard.press('Escape');
   assert.equal(await page.locator('dialog[open]').count(),1);
   planned=false;available=true;
   await page.waitForTimeout(80);await restartPoll(page);
   await page.getByText('Обновление завершено. Сайт снова доступен.').waitFor();
   assert.equal(await page.locator('dialog[open]').count(),0);
   assert.equal(await page.locator('#draft').inputValue(),'Незавершённый черновик');
   planned=true;available=false;
   await page.goto(url+'/offline-event');
   await page.getByRole('heading',{name:'USD fixture'}).waitFor();
   await page.waitForTimeout(100);
   assert.equal(await page.locator('dialog[open]').count(),0);
   report.push({engine,existingSpa:true,genericFailureUnchanged:true,draftPreserved:true,offlineIndependent:true});
  }finally{await browser.close()}
 }
 assert.ok(requests.length>0&&requests.every(r=>!r.authorization&&!r.cookie),'anonymous probes must never carry session credentials');
 await writeFile(join(output,'report.json'),JSON.stringify(report,null,2));
 console.log('Maintenance browser QA PASS',report.length,'cases');
}finally{await new Promise(resolve=>server.close(resolve))}
