import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';

assert.ok(process.env.USD_BROWSER_TOOLING);
const engines=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const engine=process.env.USD_BROWSER_ENGINE||'chromium';
const widths=(process.env.USD_CANDIDATE_QA_WIDTHS||'375,390,430,768,1024,1440,1920').split(',').map(Number);
const output=path.resolve(process.env.USD_QA_SHOTS||'/tmp/usd-profile-privacy-browser-qa');
await mkdir(output,{recursive:true});
const dist=path.resolve('frontend/dist');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(pathname==='/usd-maintenance-status'){res.writeHead(204,{'X-USD-Maintenance':'idle'}).end();return}
    if(pathname==='/usd-maintenance-ready'){res.writeHead(204).end();return}
    let file=path.resolve(dist,'.'+pathname);
    if(!file.startsWith(dist+path.sep)&&file!==dist){res.writeHead(403).end();return}
    let body;
    try{body=await readFile(file)}catch{file=path.join(dist,'index.html');body=await readFile(file)}
    res.writeHead(200,{'Content-Type':types[path.extname(file)]??'application/octet-stream'}).end(body);
  }catch{res.writeHead(500).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await engines[engine].launch(getBrowserLaunchOptions());
const participant={id:'fixture-participant',user:{id:'fixture-user'},firstName:'Тест',lastName:'Участник',phone:'+79000000000',isPublic:true};
const user={id:'fixture-user',email:'fixture@example.test',role:'PARTICIPANT',participantId:participant.id};
const settings='/participant?tab=profile&section=personal';
const privacy='.usd-profile-privacy-notice';
async function session({width,publicProfile=false,guest=false,mismatch=false,reducedMotion='no-preference',cookie=true,mobile=false,record=false}){
 const context=await browser.newContext({viewport:{width,height:900},reducedMotion,...(record?{recordVideo:{dir:output,size:{width,height:900}}}:{}),...(mobile?{hasTouch:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'}:{})});
 const state={profile:{...participant,isPublic:publicProfile,id:mismatch?'other-profile':participant.id},patches:[],errors:[],profileReads:0};
 await context.addInitScript(({cookie})=>{
  if(cookie){localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')}
  window.__publicationChanges=0;
  addEventListener('usd:participant-publication-changed',()=>window.__publicationChanges++);
 },{cookie});
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===base)return route.continue();
  if(isCandidateApiRequest(url)){
   const method=request.method(),p=url.pathname;
   let data={},status=200;
   if(p==='/auth/refresh')data=guest?{}:{accessToken:'synthetic-access',refreshToken:'synthetic-refresh',user};
   else if(p==='/participants/me'&&method==='GET'){state.profileReads++;data={participant:state.profile}}
   else if(p==='/participants/me'&&method==='PATCH'){const body=request.postDataJSON();state.patches.push(body);Object.assign(state.profile,body);data={participant:state.profile}}
   else if(p==='/site-settings/public')data={settings:{branding:{siteName:'USD'},homepage:{blocks:[]},catalogs:{},legal:{}}};
   else if(p==='/auth/legal-consent'||p==='/auth/protocol-consent')data={legalReady:false};
   else if(['/participants/me/cars','/stages/public','/participants/teams','/registrations/me','/disqualifications/me','/records/current'].includes(p))data=[];
   else if(method!=='GET')return route.abort('blockedbyclient');
   return route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  }
  if(url.hostname==='fonts.googleapis.com')return route.fulfill({contentType:'text/css',body:''});
  if(request.resourceType()==='image')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80"><text x="5" y="60" fill="white" font-size="55">USD</text></svg>'});
  return route.abort('blockedbyclient');
 });
 const page=await context.newPage();page.on('pageerror',error=>state.errors.push(error.message));
 return {context,page,state};
}
async function checkGeometry(page){
 const layout=await page.locator(privacy).evaluate(el=>{
  const b=el.getBoundingClientRect(),h=[...document.querySelectorAll('header')].filter(e=>['fixed','sticky'].includes(getComputedStyle(e).position)).map(e=>e.getBoundingClientRect()).filter(r=>r.top<=2&&r.width>0);
  return {x:b.x,y:b.y,w:b.width,h:b.height,vw:innerWidth,vh:innerHeight,headerBottom:Math.max(0,...h.map(r=>r.bottom)),overflow:document.documentElement.scrollWidth>innerWidth+1,visible:getComputedStyle(el).display!=='none'};
 });
 assert.ok(layout.visible&&!layout.overflow&&layout.x>=0&&layout.x+layout.w<=layout.vw+1&&layout.y>=layout.headerBottom&&layout.y+layout.h<layout.vh,JSON.stringify(layout));
}
try{
 if(process.env.USD_PROFILE_PRIVACY_RECORD==='1'){
  const first=await session({width:390,record:true});
  try{
   await first.page.goto(base+'/');
   const notice=first.page.locator(privacy);
   await notice.getByText('Ваш профиль скрыт',{exact:true}).waitFor();
   await notice.waitFor({state:'detached',timeout:7000});
   await first.page.waitForTimeout(600);
   await first.page.reload();await notice.getByText('Ваш профиль скрыт',{exact:true}).waitFor();
   await first.page.waitForTimeout(900);await notice.getByRole('link',{name:'Открыть настройки'}).click();
   await first.page.waitForURL('**'+settings);await first.page.getByRole('button',{name:'Сохранить профиль',exact:true}).waitFor();
   await first.page.waitForTimeout(900);
  }finally{const video=first.page.video();await first.context.close();await video.saveAs(path.join(output,'privacy-entry-mobile.webm'));}
  const second=await session({width:390,publicProfile:true,record:true});
  try{
   await second.page.goto(base+settings);
   const toggle=second.page.getByRole('checkbox',{name:'Показывать профиль в публичной части USD'});
   const save=second.page.getByRole('button',{name:'Сохранить профиль',exact:true});
   const warning=second.page.getByRole('group',{name:'Скрыть профиль?'});
   await toggle.waitFor();await second.page.waitForFunction(()=>document.querySelector('.member-profile-summary')?.textContent?.includes('Публичный профиль'));
   await toggle.scrollIntoViewIfNeeded();await second.page.waitForTimeout(600);
   await toggle.uncheck();await save.click();await warning.waitFor();await second.page.waitForTimeout(1800);
   await warning.getByRole('button',{name:'Отмена',exact:true}).click();
   await second.page.waitForTimeout(500);await toggle.uncheck();await save.click();
   await warning.getByRole('button',{name:'Скрыть профиль',exact:true}).click();
   await second.page.getByText('Профиль сохранён.',{exact:true}).waitFor();await second.page.waitForTimeout(900);
   assert.equal(second.state.patches.length,1);
  }finally{const video=second.page.video();await second.context.close();await video.saveAs(path.join(output,'privacy-confirmation-mobile.webm'));}
  console.log('Recorded actual silent privacy entry and explicit warning flows');
 }else{
 for(const width of widths){
  const {context,page,state}=await session({width});
  try{
   await page.goto(base+'/');
   const notice=page.locator(privacy);
   await notice.getByText('Ваш профиль скрыт',{exact:true}).waitFor();
   await checkGeometry(page);
   assert.equal(await notice.locator('.usd-profile-privacy-track>span').evaluate(e=>getComputedStyle(e).animationDuration),'5s');
   await page.screenshot({path:path.join(output,`${engine}-${width}-public-notice.png`)});
   await notice.getByRole('link',{name:'Открыть настройки'}).click();
   await page.waitForURL('**'+settings);
   await page.getByRole('button',{name:'Сохранить профиль',exact:true}).waitFor();
   await page.getByRole('link',{name:'Обзор',exact:true}).click();
   await page.waitForURL('**/participant?tab=overview');
   await page.waitForTimeout(300);
   assert.equal(await page.locator(privacy).count(),0,'notice must not repeat after SPA navigation');
   assert.equal(state.patches.length,0);
   assert.deepEqual(state.errors,[]);
   console.log(engine,width,'private homepage→settings→overview, geometry, one notice PASS');
  }finally{await context.close()}
 }
 for(const width of [390,1440]){
  const {context,page,state}=await session({width,publicProfile:true});
  try{
   await page.goto(base+settings);
   const toggle=page.getByRole('checkbox',{name:'Показывать профиль в публичной части USD'});
   const save=page.getByRole('button',{name:'Сохранить профиль',exact:true});
   await toggle.waitFor();await page.waitForFunction(()=>document.querySelector('.member-profile-summary')?.textContent?.includes('Публичный профиль'));
   await page.getByRole('textbox',{name:'Имя',exact:true}).fill('Иван');
   await toggle.uncheck();await save.click();
   const warning=page.getByRole('group',{name:'Скрыть профиль?'});
   await warning.waitFor();
   assert.match(await warning.innerText(),/студии, работы, комментарии и ответы/);
   assert.match(await warning.innerText(),/скрыты, но не удалены/);
   assert.match(await warning.innerText(),/Официальные протоколы соревнований и личная история/);
   assert.equal(state.patches.length,0);
   await page.screenshot({path:path.join(output,`${engine}-${width}-warning.png`)});
   await warning.getByRole('button',{name:'Отмена',exact:true}).click();
   assert.equal(await toggle.isChecked(),true);
   assert.equal(await page.getByRole('textbox',{name:'Имя',exact:true}).inputValue(),'Иван');
   assert.equal(state.patches.length,0);
   await toggle.uncheck();await save.click();await warning.getByRole('button',{name:'Скрыть профиль',exact:true}).click();
   await page.getByText('Профиль сохранён.',{exact:true}).waitFor();
   assert.equal(state.patches.length,1);assert.equal(state.patches[0].isPublic,false);assert.equal(state.patches[0].firstName,'Иван');
   assert.equal(await page.evaluate(()=>window.__publicationChanges),1);
   await page.getByRole('link',{name:'Обзор',exact:true}).click();
   await page.waitForURL('**/participant?tab=overview');
   await page.waitForTimeout(250);assert.equal(await page.locator(privacy).count(),0,'no stale entry reminder immediately after acknowledged privacy change');
   assert.deepEqual(state.errors,[]);
   console.log(engine,width,'explicit confirmation/cancel/draft preservation/one PATCH PASS');
  }finally{await context.close()}
 }
 // Editing unrelated fields in a stale tab must never change visibility.
 for(const publicProfile of [false,true]){
  const {context,page,state}=await session({width:390,publicProfile});
  try{
   await page.goto(base+settings);
   const name=page.getByRole('textbox',{name:'Имя',exact:true});await name.waitFor();
   await page.waitForFunction(expected=>document.querySelector('.member-profile-summary')?.textContent?.includes(expected),publicProfile?'Публичный профиль':'Закрытый профиль');
   state.profile.isPublic=!publicProfile; // Another tab changed visibility after this tab loaded.
   await name.fill('Иван');
   await page.getByRole('button',{name:'Сохранить профиль',exact:true}).click();
   await page.getByText('Профиль сохранён.',{exact:true}).waitFor();
   assert.equal(state.patches.length,1);assert.equal(Object.hasOwn(state.patches[0],'isPublic'),false);
   assert.equal(state.profile.isPublic,!publicProfile);assert.equal(await page.evaluate(()=>window.__publicationChanges),0);
   assert.equal(await page.getByRole('group',{name:'Скрыть профиль?'}).count(),0);
   assert.deepEqual(state.errors,[]);
  }finally{await context.close()}
 }
 console.log(engine,'stale cross-tab ordinary saves preserve newer visibility PASS');
 const deferred=await session({width:390,cookie:false});
 try{
  await deferred.page.goto(base+'/');
  const cookie=deferred.page.getByRole('button',{name:'Только необходимые',exact:true});
  await cookie.waitFor();await deferred.page.waitForTimeout(300);
  assert.equal(await deferred.page.locator(privacy).count(),0);
  deferred.state.profile.isPublic=true; // User reopened profile in another tab behind consent.
  await cookie.click();await deferred.page.waitForTimeout(1500);
  assert.equal(await deferred.page.locator(privacy).count(),0,'no stale privacy verdict after an obstruction');
  assert.deepEqual(deferred.state.errors,[]);
 }finally{await deferred.context.close()}
 console.log(engine,'unobstructed current server visibility, no stale deferred toast PASS');
 for(const mode of ['no-preference','reduce']){
  const {context,page,state}=await session({width:390,reducedMotion:mode});
  try{
   await page.goto(base+'/participant');
   const notice=page.locator(privacy);
   await notice.getByText('Ваш профиль скрыт',{exact:true}).waitFor();
   await checkGeometry(page);
   const start=Date.now();
   if(mode==='reduce')assert.equal(await notice.locator('.usd-profile-privacy-track>span').evaluate(e=>getComputedStyle(e).animationName),'none');
   await notice.waitFor({state:'detached',timeout:7000});
   assert.ok(Date.now()-start>=4500&&Date.now()-start<6500,'5-second entry reminder lifetime');
   assert.deepEqual(state.errors,[]);
   console.log(engine,mode,'5-second expiry and reduced motion PASS');
  }finally{await context.close()}
 }
 for(const opts of [{publicProfile:true},{guest:true},{mismatch:true}]){
  const {context,page,state}=await session({width:390,...opts});
  try{
   await page.goto(base+'/');await page.waitForTimeout(1800);
   assert.equal(await page.locator(privacy).count(),0);
   if(opts.guest)assert.equal(state.profileReads,0);
   assert.deepEqual(state.errors,[]);
  }finally{await context.close()}
 }
 const {context,page,state}=await session({width:390,cookie:false,mobile:true});
 try{
  await page.goto(base+'/');
  const cookie=page.getByRole('button',{name:'Только необходимые',exact:true});
  await cookie.waitFor();assert.equal(await page.locator(privacy).count(),0,'consent overlay wins');
  await cookie.click();
  const notice=page.locator(privacy);await notice.getByText('Ваш профиль скрыт',{exact:true}).waitFor();
  await page.waitForTimeout(1800);assert.equal(await page.locator('.usd-install-hint').isVisible(),false,'PWA must not overlap privacy notice');
  await notice.getByRole('button',{name:'Закрыть уведомление'}).click();
  await notice.waitFor({state:'detached'});
  if(await page.evaluate(()=>matchMedia('(max-width: 600px) and (pointer: coarse)').matches))
   await page.locator('.usd-install-hint').waitFor({state:'visible',timeout:5000});
  assert.deepEqual(state.errors,[]);
  console.log(engine,'consent/PWA obstruction and close PASS');
 }finally{await context.close()}
 console.log(engine,'all privacy flows PASS');
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
