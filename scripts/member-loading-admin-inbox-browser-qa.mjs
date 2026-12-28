import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const {chromium}=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=path.resolve('frontend/dist'),output=path.resolve('member-inbox-browser-qa');await mkdir(output,{recursive:true});
const server=createServer(async(req,res)=>{try{
 const pathname=new URL(req.url,'http://localhost').pathname,file=path.resolve(dist,'.'+pathname);
 if(!file.startsWith(dist+path.sep)&&file!==dist){res.writeHead(403).end();return}
 let body;try{body=await readFile(file)}catch{body=await readFile(path.join(dist,'index.html'))}
 const ext=path.extname(file),type={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'}[ext]??'text/html';res.writeHead(200,{'Content-Type':type}).end(body);
 }catch{res.writeHead(500).end()}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch(getBrowserLaunchOptions());const results=[];
try{
 for(const [width,standalone] of [[390,false],[390,true],[1440,false]]){
  // CSS test injects a 34px safe area in standalone; the painted edge can
  // sit 3px lower while the interactive row stays entirely above it.
  const dockInset=standalone?31:5;
  let role='ADMIN',receipt=false,done=false,releaseProfile;
  const writes=[],errors=[];
  const carA={id:'fixture-car-a',brand:'Lada',model:'2107',isActive:true,isPublic:false,configurations:[]};
  const carB={id:'fixture-car-b',brand:'BMW',model:'X5',isActive:true,isPublic:true,configurations:[]};
  const cls={id:'fixture-spl',name:'SPL A',direction:{name:'SPL'},unit:'DB'};
  const registration=(id,car,value,stageName,date)=>({id,status:'ACTIVE',participantNumber:35,carId:car.id,car,stageId:'stage-'+id,stage:{id:'stage-'+id,name:stageName,date,city:'Тюмень',status:'COMPLETED',resultsPublishedAt:date,season:{year:2026}},numbers:[{id:'num-'+id,number:35}],classes:[{id:'rc-'+id,class:cls}],results:[{id:'res-'+id,registrationClassId:'rc-'+id,value,unit:'DB',place:1}]});
  const registrations=[registration('a',carA,153.4,'Кубок Севера','2026-10-10'),registration('b',carB,147.2,'Финал','2026-11-28')];
  const notification={id:'123e4567-e89b-42d3-a456-426614174001',kind:'CATALOG_REQUEST',title:'Запрос на добавление комплектующего',body:'Проверьте запрос оборудования.',path:'/admin/components?tab=requests',createdAt:'2026-11-09T08:00:00Z'};
  const context=await browser.newContext({viewport:{width,height:844},reducedMotion:'no-preference',serviceWorkers:'block'});
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),p=url.pathname;
   if(url.origin===base){
    if(standalone&&p.endsWith('.css')){
     const response=await route.fetch();
     // Deterministic standalone CSS + WebKit's undersized svh (bug 254868).
     // This tests our layout contract, not native iOS compositor acceptance.
     const css=(await response.text()).replace(/\(display-mode:\s*standalone\)/g,'(min-width:0px)').replace(/100svh/g,'calc(100vh - 47px)')
      .replace(/env\(safe-area-inset-top(?:\s*,[^)]*)?\)/g,'47px').replace(/env\(safe-area-inset-bottom(?:\s*,[^)]*)?\)/g,'34px');
     return route.fulfill({response,body:css});
    }
    return route.continue();
   }
   if(request.resourceType()==='image')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"/>'});
   if(url.hostname!=='api.usd-russia.ru')return route.abort();
   const user={id:'fixture-user',email:'fixture@example.invalid',role,participantId:'fixture-person'};
   let value=[];
   if(p==='/auth/refresh')value={accessToken:'synthetic-only',user};
   else if(p==='/participants/me'){
    if(releaseProfile===null)await new Promise(resolve=>{releaseProfile=resolve});
    value={participant:{id:'fixture-person',firstName:'Тест',lastName:'Участник',isPublic:true}};
   }else if(p==='/participants/me/cars')value=[carA,carB];
   else if(p==='/registrations/me')value=registrations;
   else if(p==='/participants/me/historical-final-configuration')value={required:false};
   else if(p==='/auth/legal-consent')value={legalReady:false};
   else if(p==='/site-settings'||p==='/site-settings/public')value={settings:{branding:{},catalogs:{},legal:{},homepage:{}}};
   else if(p.startsWith('/media/'))value={url:''};
   else if(p==='/admin/inbox/summary')value={unread:!receipt&&!done?1:0};
   else if(p==='/admin/inbox'){
    const status=done?'DONE':receipt?'READ':'UNREAD',filter=url.searchParams.get('status');
    const items=!filter||filter==='all'||filter===status.toLowerCase()?[{...notification,status,readAt:receipt?'2026-11-09T08:01:00Z':null,completedAt:done?'2026-11-09T08:02:00Z':null}]:[];
    value={items,counts:{total:1,unread:!receipt&&!done?1:0,read:receipt&&!done?1:0,done:done?1:0},nextCursor:null};
   }else if(p.startsWith('/admin/inbox/')&&request.method()==='PATCH'){
    const payload=request.postDataJSON();writes.push(payload.status);receipt=true;if(payload.status==='DONE')done=true;value={success:true};
   }
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(value)});
  });
  try{
   await page.goto(base+'/admin/inbox');
   const cookie=page.getByRole('button',{name:'Только необходимые',exact:true});if(await cookie.isVisible())await cookie.click();
   await page.getByRole('heading',{name:notification.title,exact:true}).waitFor();
   await page.getByRole('link',{name:'Уведомления: 1 непросмотренных',exact:true}).waitFor();
   assert.equal(writes.length,0,'opening the inbox must not mark all events read');
   await page.getByRole('button',{name:'Отметить просмотренным',exact:true}).click();
   await page.waitForFunction(()=>document.querySelector('.admin-inbox-card.is-read'));
   await page.getByRole('link',{name:'Уведомления: 0 непросмотренных',exact:true}).waitFor();
   await page.getByRole('button',{name:'Отметить выполненным',exact:true}).click();
   await page.waitForFunction(()=>document.querySelector('.admin-inbox-card.is-done'));
   await page.getByRole('button',{name:/^Не просмотрено/}).click();await page.getByRole('heading',{name:'Уведомлений нет',exact:true}).waitFor();
   await page.getByRole('button',{name:/^Выполнено/}).click();await page.getByRole('heading',{name:notification.title,exact:true}).waitFor();
   assert.deepEqual(writes,['READ','DONE']);
   await page.getByRole('button',{name:/^Открыть раздел/}).click();
   await page.waitForFunction(()=>document.querySelector('.component-request-queue'));
   assert.ok(page.url().endsWith('/admin/components?tab=requests'),'notification must open the request queue directly');
   await page.goto(base+'/admin/inbox');await page.getByRole('heading',{name:notification.title,exact:true}).waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'inbox must not overflow on mobile');
   await page.screenshot({path:path.join(output,'inbox-'+width+'.png'),fullPage:true});
   role='PARTICIPANT';releaseProfile=null;
   await page.goto(base+'/participant');
   const dock=page.locator('.participant-tabs');await dock.waitFor();
   const initialSkeleton=page.locator('.usd-skeleton[data-layout="dashboard"]');
   await initialSkeleton.waitFor({state:'visible'});
   assert.equal(await page.locator('.member-home:not(.usd-skeleton .member-home)').count(),0,'unloaded dashboard must not render empty member data');
   assert.equal(await initialSkeleton.locator('button,input,select,a').count(),0,'loading placeholders must not be interactive');
   await page.waitForFunction(()=>document.querySelector('.usd-skeleton[data-layout="dashboard"]')?.getAttribute('role')==='status');
   const loading=await dock.boundingBox();assert.ok(loading);
   if(standalone){
    const host=page.locator('body > .participant-dock-viewport');
    assert.equal(await host.count(),1,'standalone dock needs a top-anchored full-height viewport independent of the short loading page');
    const frame=await host.boundingBox();assert.equal(frame.y,0);assert.equal(frame.height,844);
    assert.ok(await page.locator('.usd-route-boot.is-member').evaluate(e=>e.getBoundingClientRect().height>=844),'standalone short page must include the safe area, rather than undersized svh');
    assert.equal(await host.evaluate(e=>getComputedStyle(e).pointerEvents),'none','viewport host must not intercept page controls');
   }
   const verifyBootPaint=async()=>{
    if(width<=760)assert.deepEqual(await dock.evaluate(e=>[getComputedStyle(e).backdropFilter,getComputedStyle(e,'::before').backdropFilter]),
     ['none','none'],'the dock and its paint must not create a Safari backdrop layer during loading');
   };
   await verifyBootPaint();
   await page.screenshot({path:path.join(output,'member-loading-'+width+'-'+standalone+'.png')});
   if(width<=760)assert.ok(Math.abs(loading.y+loading.height-(844-dockInset))<1,'loading island must start at its fixed bottom inset');
   assert.equal(typeof releaseProfile,'function','profile data is still pending when geometry is sampled');
   releaseProfile();await initialSkeleton.waitFor({state:'detached'});
   await page.locator('.member-sport-overview').waitFor({state:'visible'});
   const loaded=await dock.boundingBox();
   if(width<=760){assert.ok(Math.abs(loaded.y-loading.y)<1,'dock top moved after profile data');assert.ok(Math.abs(loaded.height-loading.height)<1,'dock height changed after profile data')}
   assert.equal(await page.getByRole('link',{name:/^Уведомления:/}).count(),0,'participant cannot see ADMIN inbox controls');
   await page.screenshot({path:path.join(output,'member-loaded-'+width+'-'+standalone+'.png')});
   if(width<=760){
    // A held identity/resource refresh must not expose stale private sport
    // data before the response verifies the current linked participant.
    // The same navigation node must remain mounted and keep its geometry.
    await dock.evaluate(e=>{window.__loadingDock=e});releaseProfile=null;
    await page.getByRole('button',{name:'Обновить данные',exact:true}).click();
    const refreshSkeleton=page.locator('.usd-skeleton[data-layout="dashboard"][role="status"]');
    await refreshSkeleton.waitFor({state:'visible'});
    assert.equal(await refreshSkeleton.locator('button,input,select,a').count(),0,'refresh placeholders must not be interactive');
    assert.equal(await dock.evaluate(e=>e===window.__loadingDock),true,'refresh must retain the navigation element');
    assert.equal(await page.locator('.member-sport-overview').count(),0,'refresh must not render stale private sports overview');
    assert.deepEqual(await dock.boundingBox(),loading,'refresh must not lift the dock');
    await verifyBootPaint();
    for(const viewport of [{width:390,height:568},{width:740,height:390},{width:390,height:844}]){
     await page.setViewportSize(viewport);
     const box=await dock.boundingBox();assert.ok(Math.abs(box.y+box.height-(viewport.height-dockInset))<1,'pending island must keep its bottom inset across window size and orientation');
     const last=await dock.locator('a').last().boundingBox();
     assert.ok(last.y+last.height<=viewport.height-(standalone?34:0)+1,'buttons must clear the home indicator');
    }
    assert.equal(typeof releaseProfile,'function','refresh response remains held during safe-area assertions');
    releaseProfile();await refreshSkeleton.waitFor({state:'detached'});await page.locator('.member-sport-overview').waitFor({state:'visible'});
    await page.evaluate(()=>scrollTo(0,400));
    const scrolled=await dock.boundingBox();assert.ok(Math.abs(scrolled.y+scrolled.height-(844-dockInset))<1,'page scrolling must not move the dock hit areas');
   }
   // Owner-only statistics use the selected car, not other cars or public visibility.
   await dock.getByRole('link',{name:'Гараж',exact:true}).click();
   const lada=page.locator('.participant-car-card').filter({has:page.getByRole('heading',{name:'Lada 2107',exact:true})});
   const bmw=page.locator('.participant-car-card').filter({has:page.getByRole('heading',{name:'BMW X5',exact:true})});
   await lada.waitFor();
   assert.match(await lada.locator('.member-car-bests').innerText(),/153[,.]4/);
   assert.doesNotMatch(await lada.locator('.member-car-bests').innerText(),/147[,.]2/);
   assert.match(await bmw.locator('.member-car-bests').innerText(),/147[,.]2/);
   await lada.getByRole('button',{name:'Динамика и история замеров',exact:true}).click();
   await lada.locator('.ath-chart').waitFor();
   assert.ok(page.url().includes('tab=cars'),'opening the sports history must not navigate away');
   await dock.getByRole('link',{name:'Регистрации',exact:true}).click();
   await page.getByRole('button',{name:/^История/}).click();
   await page.getByRole('searchbox',{name:'Поиск регистрации'}).fill('Кубок Севера');
   const entries=page.locator('.participant-registration-list>article');
   assert.equal(await entries.count(),1);
   assert.match(await entries.first().innerText(),/153[,.]4/);
   assert.doesNotMatch(await entries.first().innerText(),/147[,.]2/);
   await page.getByRole('button',{name:'Сбросить',exact:true}).click();
   assert.equal(await entries.count(),2);
   // Reload a real registrations route with a held response. The skeleton and
   // final controls use identical horizontal grids, gutters and card columns.
   releaseProfile=null;
   const waitingForProfile=page.waitForRequest(request=>new URL(request.url()).pathname==='/participants/me');
   await page.goto(base+'/participant?tab=registrations');
   await waitingForProfile;
   // The route fallback itself must already use the registration list geometry.
   const registrationSkeleton=page.locator('.usd-route-boot.is-member .usd-skeleton[data-layout="member-registrations"]');
   await registrationSkeleton.waitFor({state:'visible'});
   const geometry=async()=>page.evaluate(()=>{
    const section=document.querySelector('.boot-reg,.member-registration-section');
    const filter=section.querySelector('.boot-reg-filters,.member-registration-filters');
    const card=section.querySelector('.boot-reg-list>article,.participant-registration-list>article');
    const search=section.querySelector('.boot-reg-search,.usd-discovery-search');
    const first=filter.children[0].getBoundingClientRect(),last=filter.children[3].getBoundingClientRect(),second=filter.children[1].getBoundingClientRect(),third=filter.children[2].getBoundingClientRect();
    const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,w:r.width,y:r.y}};
    return {section:rect(section),filter:rect(filter),search:rect(search),card:rect(card),columns:getComputedStyle(filter).gridTemplateColumns.split(' ').length,first:rect(filter.children[0]),second:rect(filter.children[1]),last:rect(filter.children[3]),third:rect(filter.children[2]),border:getComputedStyle(section).borderLeftWidth,overflow:document.documentElement.scrollWidth>innerWidth+1};
   });
   const pendingGeometry=await geometry();
   assert.equal(await registrationSkeleton.locator('button,input,select,a').count(),0);
   assert.equal(pendingGeometry.columns,width<=760?2:4);
   assert.equal(pendingGeometry.border,'0px');
   assert.equal(pendingGeometry.overflow,false);
   if(width<=760){assert.ok(Math.abs(pendingGeometry.first.y-pendingGeometry.second.y)<1);assert.ok(Math.abs(pendingGeometry.third.y-pendingGeometry.last.y)<1);assert.ok(pendingGeometry.third.y>pendingGeometry.first.y)}
   await page.screenshot({path:path.join(output,'registrations-loading-'+width+'-'+standalone+'.png')});
   assert.equal(typeof releaseProfile,'function');
   releaseProfile();await registrationSkeleton.waitFor({state:'detached'});
   await page.getByRole('searchbox',{name:'Поиск регистрации'}).waitFor();
   const readyGeometry=await geometry();
   assert.equal(readyGeometry.columns,pendingGeometry.columns);assert.equal(readyGeometry.border,'0px');assert.equal(readyGeometry.overflow,false);
   for(const key of ['section','filter','search','card','first','second','third','last']){assert.ok(Math.abs(pendingGeometry[key].x-readyGeometry[key].x)<=2,key+' x moved');assert.ok(Math.abs(pendingGeometry[key].w-readyGeometry[key].w)<=2,key+' width changed')}
   const activeFilter=page.locator('.member-registration-filters button[aria-pressed="true"]');
   assert.equal(await activeFilter.count(),1);
   assert.notEqual(await activeFilter.evaluate(e=>getComputedStyle(e).backgroundColor),await page.locator('.member-registration-filters button[aria-pressed="false"]').first().evaluate(e=>getComputedStyle(e).backgroundColor));
   await page.screenshot({path:path.join(output,'registrations-loaded-'+width+'-'+standalone+'.png')});
   releaseProfile=null;
   await page.goto(base+'/participant/registration-success?registrationId=missing');
   await page.locator('.usd-member main .usd-skeleton[data-layout="member-pass"]').waitFor({state:'visible'});
   assert.equal(await page.locator('.participant-portal-header').count(),1,'registration loading must retain the cabinet header');
   assert.equal(await page.locator('.participant-tabs').count(),1,'registration loading must retain cabinet navigation');
   releaseProfile();await page.getByRole('heading',{name:'Пропуск не найден',exact:true}).waitFor();
   assert.equal(await page.locator('.participant-tabs').count(),1,'missing registration must retain cabinet navigation');
   assert.deepEqual(errors,[]);results.push({width,standalone,status:'passed',loadingDock:loading,loadedDock:loaded});
  }catch(error){results.push({width,standalone,status:'failed',error:error.message});await page.screenshot({path:path.join(output,'failed-'+width+'.png')})}
  finally{if(typeof releaseProfile==='function')releaseProfile();await context.close()}
 }
}finally{await browser.close();server.close();await writeFile(path.join(output,'report.json'),JSON.stringify(results,null,2))}
console.log(JSON.stringify(results,null,2));if(results.some(row=>row.status==='failed'))process.exitCode=1;
