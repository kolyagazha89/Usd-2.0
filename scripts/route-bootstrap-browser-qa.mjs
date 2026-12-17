import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';

const {chromium}=createRequire(resolve(process.env.USD_BROWSER_TOOLING??'node_modules','package.json'))('playwright');
const output=resolve(process.env.USD_BOOT_QA_OUTPUT??'route-bootstrap-browser-qa');
const dist=resolve(process.env.USD_BOOT_QA_DIST??'frontend/dist');
await mkdir(output,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const file=resolve(dist,'.'+url.pathname);
 if(file!==dist&&!file.startsWith(dist+sep))return res.writeHead(404).end();
 const path=extname(file)?file:resolve(dist,'index.html');
 try{res.writeHead(200,{'content-type':mime[extname(path)]??'application/octet-stream'}).end(await readFile(path));}
 catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const person={id:'p1',firstName:'Иван',lastName:'Тестовый',city:'Тюмень',isPublic:true};
const admin={id:'qa-admin',email:'qa@example.test',role:'ADMIN',participantId:person.id};
const deferred=()=>{let release;const done=new Promise(resolve=>{release=resolve});return {done,release};};
const report=[];
const errors=[],mismatches=[];
const browser=await chromium.launch(getBrowserLaunchOptions());
async function setup(width,role='ADMIN',dashboardError=false){
 const context=await browser.newContext({viewport:{width,height:width<600?844:920},reducedMotion:'reduce',serviceWorkers:'block'});
 const gates={auth:deferred(),staff:deferred(),routes:deferred(),data:deferred()};
 const requested={auth:deferred(),staff:deferred(),routes:deferred(),data:deferred()};
 await context.route('**/*',async request=>{
  const url=new URL(request.request().url()),path=url.pathname,api=url.hostname==='api.usd-russia.ru'||path.startsWith('/api/');
  if(!api){
   if(url.origin!==base)return request.abort();
   const gate=path.match(/\/assets\/(StaffPortal|AdminRoutes)-.*\.js$/)?.[1];
   if(gate){const name=gate==='StaffPortal'?'staff':'routes';requested[name].release();await gates[name].done;}
   return request.continue();
  }
  const p=path.replace(/^\/api\//,'/');
  if(!['GET','OPTIONS','HEAD'].includes(request.request().method())&&p!=='/auth/refresh')return request.abort();
  let body=[];
  if(p==='/auth/refresh'){
   requested.auth.release();await gates.auth.done;
   if(role===null)return request.fulfill({status:401,json:{message:'No session'}});
   body={accessToken:'synthetic-fixture-only',user:{...admin,role}};
  }else if(p==='/participants/me'){
   requested.data.release();await gates.data.done;body={participant:person};
  }else if(p==='/statistics/dashboard'){
   requested.data.release();await gates.data.done;
   if(dashboardError)return request.fulfill({status:503,json:{message:'Данные пока недоступны'}});
   body={overview:{participants:1,cars:0,stages:0,registrations:0,results:0,records:0},attention:{},activeRegistrationStats:{},upcomingStages:[],recentStages:[]};
  }else if(p==='/site-settings/public')body={settings:{homepage:{blocks:[]}}};
  else if(p==='/participants/me/historical-final-configuration')body={required:false};
  else if(p==='/auth/me')body={...admin,role};
  return request.fulfill({json:body});
 });
 const page=await context.newPage();
 await page.addInitScript(()=>{
  localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');
  localStorage.setItem('usd_traffic_analytics_consent_v1','no');
  window.usdBootPaints=[];
  function sample(){
   const boot=[...document.querySelectorAll('.usd-route-boot')].find(el=>el.getClientRects().length);
   const item=boot&&[location.pathname,boot.dataset.tone,boot.querySelector('.usd-skeleton')?.dataset.layout];
   if(item&&window.usdBootPaints.at(-1)?.join()!==item.join()&&window.usdBootPaints.length<40)window.usdBootPaints.push(item);
   requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
 });
 page.setDefaultTimeout(7500);
 page.on('pageerror',error=>errors.push(error.message));
 return {context,gates,requested,page};
}
async function waitRequest(request){
 let timer;
 try{await Promise.race([request.done,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Expected route request not observed')),6000)})]);}
 finally{clearTimeout(timer);}
}
async function capture(page,name,width){
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const state=await page.evaluate(()=>{
  const root=document.querySelector('#root');
  const visible=(selector)=>[...root.querySelectorAll(selector)].find(el=>el.getClientRects().length>0);
  const boot=visible('.usd-route-boot'),shell=visible('.app-shell,.participant-portal'),skeleton=visible('.usd-skeleton');
  const box=element=>{const r=element?.getBoundingClientRect();return r&&[r.x,r.y,r.width,r.height].map(Math.round);};
  const sidebar=visible('.usd-route-boot-sidebar,.app-shell .sidebar');
  const swatch=skeleton?.querySelector('.usd-sk-panel,.usd-skeleton-card,.usd-skeleton-form,.usd-skeleton-row,.boot-reg-list>article,.participant-registration-list>article');
  const seat=skeleton?.querySelector('.usd-skeleton-row,.member-home-lead,.usd-skeleton-form,.usd-skeleton-content');
  const filter=skeleton?.querySelector('.boot-reg-filters,.member-registration-filters');
  const registration=filter?{filter:box(filter),columns:getComputedStyle(filter).gridTemplateColumns.split(' ').length}:null;
  const dock=[...document.querySelectorAll('.usd-route-boot-dock,.participant-dock-viewport>.participant-tabs')].find(el=>el.getClientRects().length);
  const paint=dock?getComputedStyle(dock,'::before'):null;
  const dockFrame=dock?{box:box(dock),radius:getComputedStyle(dock).borderRadius,paint:paint?.backgroundColor}:null;
  return {path:location.pathname+location.search,registration,dockFrame,boot:boot?.className,tone:boot?.dataset.tone,layout:skeleton?.dataset.layout,
   theme:getComputedStyle(boot??shell??root).backgroundColor,sidebar:box(sidebar),sidebarColor:sidebar?getComputedStyle(sidebar).backgroundColor:null,
   seat:box(seat),swatch:swatch?getComputedStyle(swatch).backgroundColor:null,activeControls:(boot??root).querySelectorAll('button:not(:disabled),a[href],input,select').length,
   animation:skeleton?.querySelector('.usd-skeleton-bar')?getComputedStyle(skeleton.querySelector('.usd-skeleton-bar')).animationName:null};
 });
 await page.screenshot({path:resolve(output,name+'-'+width+'.png')});
 report.push({name,width,...state});
 return state;
}
try{
 for(const width of (process.env.USD_BOOT_QA_WIDTHS??'390,1440').split(',').map(Number)){
  for(const workspace of ['participant','profile','registrations','admin']){
   for(const cold of ['profile','registrations'].includes(workspace)?[true]:[true,false]){
    const {context,gates,requested,page}=await setup(width);
    const registrations=workspace==='registrations';
    const target=workspace==='admin'?'/admin':registrations?'/participant?tab=registrations':workspace==='profile'?'/participant?tab=profile':cold?'/participant?tab=cars':'/participant';
    const name=workspace+(cold?'-cold':'-spa');
    try{
     let auth;
     if(cold){
      await page.goto(base+target,{waitUntil:'domcontentloaded'});
      await waitRequest(requested.auth);
      await page.locator('.usd-route-boot:visible').waitFor();
      auth=await capture(page,name+'-auth',width);
      gates.auth.release();
     }else{
      await page.goto(base+'/',{waitUntil:'domcontentloaded'});
      await waitRequest(requested.auth);
      await page.locator('.p-public-header').waitFor();
      assert.equal(await page.locator('.usd-route-boot:visible').count(),0,'public site remains usable with auth held');
      gates.auth.release();
      const consent=page.getByRole('button',{name:'Только необходимые',exact:true});if(await consent.isVisible())await consent.click();
      const link=page.locator('.usd-footer-account-links a[href="/'+workspace+'"]');
      await link.waitFor();
      await link.click();
     }
     await waitRequest(requested.staff);
     await page.locator('.usd-route-boot:visible').waitFor();
     const before=await capture(page,name+'-js',width);
     gates.staff.release();
     if(workspace==='admin'){
      await waitRequest(requested.routes);
      await page.locator('.app-shell').waitFor({state:'attached'});
      assert.equal(await page.locator('.app-shell:visible').count(),0,'outer admin skeleton owns the entire first render');
      await capture(page,name+'-admin-chunk',width);
      gates.routes.release();
     }
     await waitRequest(requested.data);
     const pending=await capture(page,name+'-api',width);
     if(workspace==='admin')assert.equal(await page.locator('.app-shell:visible').count(),0,'admin shell stays hidden during first data read');
     gates.data.release();
     await page.waitForFunction(()=>!Array.from(document.querySelectorAll('#root .usd-route-boot')).some(el=>el.getClientRects().length));
     await page.locator(workspace==='admin'?'.app-shell .page-heading h1':'.participant-portal-main h1').first().waitFor();
     const ready=await capture(page,name+'-ready',width);
     const expectedTone=workspace==='admin'?'light':'dark';
     const paints=await page.evaluate(()=>window.usdBootPaints);
     assert.equal(before.tone,expectedTone,name+' boot uses the destination theme');
     assert.ok(paints.every(([path,tone])=>path!==target.split('?')[0]||tone===expectedTone),name+' produced no intermediate frame in the wrong theme');
     if(auth)assert.deepEqual([auth.tone,auth.layout,auth.theme,auth.seat],
      [before.tone,before.layout,before.theme,before.seat],name+' session and JS loading look the same');
     assert.equal(before.activeControls,0,name+' placeholder is decorative and has no controls');
     assert.equal(before.animation,'none','reduced motion');
     assert.ok(before.seat && pending.seat,name+' has a rendered skeleton until data');
     if(workspace==='admin'){
      assert.equal(before.theme,pending.theme,'no dark or off-white full canvas before the light admin');
      assert.equal(before.boot,pending.boot,'no second admin shell while the dashboard data is pending');
      assert.equal(before.layout,pending.layout,'same page scaffold from JS to data');
      assert.deepEqual(before.seat,pending.seat,'same admin skeleton position, width and height');
      if(width>800)assert.equal(before.sidebarColor,pending.sidebarColor,'same dark admin sidebar');
     }else {
      if(width<=760){
       assert.ok(before.dockFrame&&pending.dockFrame&&ready.dockFrame,'mobile island present in all loading stages');
       assert.deepEqual(before.dockFrame,ready.dockFrame,'delayed bundle must not replace a full-width bottom strip with the island');
       assert.deepEqual(pending.dockFrame,ready.dockFrame,'first private read does not move or repaint the island');
       if(auth)assert.deepEqual(auth.dockFrame,ready.dockFrame,'cold auth starts with the same mobile island');
      }
      assert.equal(pending.boot,before.boot,'member presents one identical placeholder through the first read');
      assert.deepEqual(pending.seat,before.seat,'member scaffold geometry does not move while loading');
      assert.equal(pending.swatch,before.swatch,'member cards keep their tone as lazy CSS arrives');
      assert.equal(before.swatch,registrations?'rgb(20, 25, 32)':'rgb(29, 32, 39)','member cards must not use the white admin panels');
      if(registrations){
       assert.equal(before.layout,'member-registrations');
       assert.deepEqual(pending.registration,before.registration,'registration filter geometry remains stable through lazy CSS');
       assert.equal(pending.registration.columns,width<=760?2:4);
       await page.getByRole('heading',{name:'Регистраций пока нет',exact:true}).waitFor();
      }
     }
    }catch(error){mismatches.push({name,width,message:error.message});}
    finally{
     Object.values(gates).forEach(gate=>gate.release());
     await context.close();
    }
   }
  }
  const failed=await setup(width,'ADMIN',true);
  try{
   Object.values(failed.gates).forEach(gate=>gate.release());
   await failed.page.goto(base+'/admin');
   await failed.page.locator('.app-shell:visible .error-panel').waitFor();
   assert.equal(await failed.page.locator('.usd-route-boot:visible').count(),0,'dashboard failure reveals the retry screen rather than trapping the user');
  }finally{await failed.context.close();}
  const {context,gates,page}=await setup(width,null);
  try{
   Object.values(gates).forEach(gate=>gate.release());
   const deep='/participant/register?stageId=fixture';
   await page.goto(base+deep);
   await page.locator('.login-card').waitFor();
   assert.equal(new URL(page.url()).searchParams.get('next'),deep);
   assert.equal(await page.locator('.participant-portal').count(),0);
   await page.goto(base+'/');
   await page.locator('.p-public-header').waitFor();
   assert.equal(await page.locator('.usd-route-boot').count(),0,'public site never waits for private auth');
  }finally{await context.close();}
  const restricted=await setup(width,'PARTICIPANT');
  try{
   Object.values(restricted.gates).forEach(gate=>gate.release());
   await restricted.page.goto(base+'/admin');
   await restricted.page.waitForURL(/\/participant$/);
   await restricted.page.locator('.participant-portal-main h1').first().waitFor();
   assert.equal(await restricted.page.locator('.app-shell').count(),0);
   await restricted.page.goto(base+'/login?next=%2Fparticipant%3Ftab%3Dcars');
   await restricted.page.waitForURL(/\/participant\?tab=cars$/);
   await restricted.page.locator('.participant-portal-main h1').first().waitFor();
   assert.equal(await restricted.page.locator('.login-card:visible').count(),0,'active session goes straight to the permitted next route');
  }finally{await restricted.context.close();}
 }
 assert.deepEqual(errors,[]);
 assert.deepEqual(mismatches,[]);
 console.log('Route bootstrap frames checked:',report.length);
}finally{
 await writeFile(resolve(output,'report.json'),JSON.stringify({frames:report,errors,mismatches},null,2));
 await browser.close();await new Promise(resolve=>server.close(resolve));
}
