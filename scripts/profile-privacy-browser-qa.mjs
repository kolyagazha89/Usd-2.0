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
const settings='/participant?tab=profile&section=consents';
const personal='/participant?tab=profile&section=personal';
const identityLabel='Публичный профиль: ФИО и публичный USD ID';
const saveLabel='Сохранить разрешения';
const warningLabel='Скрыть профиль и публичную активность?';
const consentChoices=identity=>({identity,city:false,team:false,results:false,car:false,profilePhoto:false,carPhoto:false,eventPhoto:false,promotionPhoto:false});
const privacy='.usd-profile-privacy-notice';
async function session({width,publicProfile=false,storedIdentity=publicProfile,guest=false,mismatch=false,reducedMotion='no-preference',cookie=true,mobile=false,record=false,protocolReady=false,focusNoticeOnMount=false}){
 const context=await browser.newContext({viewport:{width,height:900},reducedMotion,...(record?{recordVideo:{dir:output,size:{width,height:900}}}:{}),...(mobile?{hasTouch:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'}:{})});
 const state={profile:{...participant,isPublic:publicProfile},consent:{participantId:mismatch?'other-profile':participant.id,publicProfileEnabled:publicProfile,choices:consentChoices(storedIdentity),currentVersion:'fixture-v1',confirmed:true,recordedAt:'2026-12-27T00:00:00.000Z',restrictions:'',publicationPendingReview:false},patches:[],consentPatches:[],protocolPatches:[],consentWrites:0,beforeConsentPatch:null,errors:[],profileReads:0,consentReads:0};
 await context.addInitScript(({cookie,focusNoticeOnMount})=>{
  if(cookie){localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')}
  window.__publicationChanges=0;
  addEventListener('usd:participant-publication-changed',()=>window.__publicationChanges++);
  if(focusNoticeOnMount){
   // Focus the actual settings link as soon as the toast mounts. A busy
   // test driver may not return from navigation before its 5s lifetime ends.
   const observer=new MutationObserver(()=>{
    const link=document.querySelector('.usd-profile-privacy-notice a[href="/participant?tab=profile&section=consents"]');
    if(link){link.focus();if(document.activeElement===link)observer.disconnect()}
   });
   observer.observe(document,{subtree:true,childList:true});
  }
 },{cookie,focusNoticeOnMount});
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===base)return route.continue();
  if(isCandidateApiRequest(url)){
   const method=request.method(),p=url.pathname;
   let data={},status=200;
   if(p==='/auth/refresh')data=guest?{}:{accessToken:'synthetic-access',refreshToken:'synthetic-refresh',user};
   else if(p==='/participants/me'&&method==='GET'){state.profileReads++;data={participant:state.profile}}
   else if(p==='/participants/me'&&method==='PATCH'){const body=request.postDataJSON();state.patches.push(body);Object.assign(state.profile,body);data={participant:state.profile}}
   else if(p==='/participants/me/publication-consent'&&method==='GET'){state.consentReads++;data=state.consent}
   else if(p==='/participants/me/publication-consent'&&method==='PATCH'){
    const body=request.postDataJSON();state.consentPatches.push(body);
    state.beforeConsentPatch?.();
    if(body.expectedVersion!==state.consent.currentVersion||body.expectedPublicProfileEnabled!==state.consent.publicProfileEnabled||body.expectedRecordedAt!==state.consent.recordedAt){status=409;data={message:'Consent state changed'}}
    else if(Object.hasOwn(body,'identityVisibility')&&body.identityVisibility!==body.choices.identity){status=400;data={message:'Invalid visibility intent'}}
    else{
     state.consentWrites++;
     const enabled=body.choices.identity&&!body.restrictions.trim()&&(state.profile.isPublic||body.identityVisibility===true);
     state.profile.isPublic=enabled;
     state.consent={...state.consent,choices:body.choices,restrictions:body.restrictions.trim(),publicProfileEnabled:enabled,publicationPendingReview:!!body.restrictions.trim(),recordedAt:new Date(Date.parse(state.consent.recordedAt)+1000).toISOString()};
     data=state.consent;
    }
   }
   else if(p==='/site-settings/public')data={settings:{branding:{siteName:'USD'},homepage:{blocks:[]},catalogs:{},legal:{}}};
   else if(p==='/auth/protocol-consent'){if(method!=='GET')state.protocolPatches.push(request.postDataJSON());data={legalReady:protocolReady,accepted:false,version:protocolReady?'fixture-v1':null};}
   else if(p==='/auth/legal-consent')data={legalReady:false};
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
 // Geometry is assessed only after the actual entry animation finishes,
 // not an assumed wall-clock frame on a busy WebKit runner.
 await page.waitForFunction(selector=>{const el=document.querySelector(selector);if(!el)return false;const b=el.getBoundingClientRect(),h=[...document.querySelectorAll('header')].filter(e=>['fixed','sticky'].includes(getComputedStyle(e).position)).map(e=>e.getBoundingClientRect()).filter(r=>r.top<=2&&r.width>0);return Math.abs(b.y-Math.max(0,...h.map(r=>r.bottom))-12)<=2},privacy,{timeout:2500});
 const layout=await page.locator(privacy).evaluate(el=>{
  const b=el.getBoundingClientRect(),h=[...document.querySelectorAll('header')].filter(e=>['fixed','sticky'].includes(getComputedStyle(e).position)).map(e=>e.getBoundingClientRect()).filter(r=>r.top<=2&&r.width>0);
  return {x:b.x,y:b.y,w:b.width,h:b.height,vw:innerWidth,vh:innerHeight,headerBottom:Math.max(0,...h.map(r=>r.bottom)),overflow:document.documentElement.scrollWidth>innerWidth+1,visible:getComputedStyle(el).display!=='none'};
 });
 assert.ok(layout.visible&&!layout.overflow&&layout.x>=0&&layout.x+layout.w<=layout.vw+1&&layout.y>=layout.headerBottom&&layout.y+layout.h<layout.vh,JSON.stringify(layout));
 assert.ok(Math.abs(layout.y-layout.headerBottom-12)<=2,'toast must use the live header bottom + 12px: '+JSON.stringify(layout));
}
async function checkConsentSpacing(page,width){
 const layout=await page.locator('.publication-preferences').evaluate(section=>{
   const nav=document.querySelector('.participant-profile-nav'),box=section.getBoundingClientRect(),navBox=nav.getBoundingClientRect();
   const options=section.querySelector('.publication-options'),identity=options.querySelector('.publication-identity-option');
   const labels=[...options.querySelectorAll('label')];
   return {navColumns:getComputedStyle(nav).gridTemplateColumns.split(' ').length,navGap:Math.round(box.top-navBox.bottom),
     navItems:[...nav.children].map(c=>c.getBoundingClientRect().height),optionColumns:getComputedStyle(options).gridTemplateColumns.split(' ').length,
     optionHeight:labels.map(c=>c.getBoundingClientRect().height),identitySpan:getComputedStyle(identity).gridColumnEnd,
     padding:parseFloat(getComputedStyle(section).paddingLeft),sectionGap:parseFloat(getComputedStyle(section).rowGap),
     overflow:document.documentElement.scrollWidth>innerWidth+1};
 });
 assert.equal(layout.navColumns,width>=1200?6:width>760?3:2,JSON.stringify(layout));
 assert.equal(layout.optionColumns,width>=900?2:1,JSON.stringify(layout));
 assert.equal(layout.identitySpan,'-1');
 assert.ok(layout.optionHeight.every(h=>h>=43.5)&&layout.navItems.every(h=>h>=59)&&!layout.overflow,JSON.stringify(layout));
 assert.ok(layout.padding>=16&&layout.padding<=24&&layout.sectionGap>=12&&layout.sectionGap<=16&&layout.navGap>=10&&layout.navGap<=20,JSON.stringify(layout));
}
async function checkProtocolCheckbox(){
 for(const width of [390,1440])for(const ready of [false,true]){
  const {context,page,state}=await session({width,protocolReady:ready});
  try{
   await page.goto(base+settings);
   const section=page.getByRole('region',{name:'Отдельное согласие на публикацию официального протокола'});
   const submit=section.getByRole('button',{name:'Подтвердить публикацию ФИО и результата'});await submit.waitFor();
   const check=section.getByRole('checkbox');await check.scrollIntoViewIfNeeded();
   if(ready)await page.waitForFunction(()=>!document.querySelector('[aria-label="Отдельное согласие на публикацию официального протокола"] input').disabled);
   const capture=async(label)=>{await section.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await page.waitForTimeout(140);await page.screenshot({path:path.join(output,`${engine}-${width}-protocol-${label}.png`)});};
   const inspect=()=>check.evaluate(el=>{const before=getComputedStyle(el,'::before');return {checked:el.checked,indeterminate:el.indeterminate,disabled:el.disabled,content:before.content,display:before.display,bottom:before.borderBottomWidth,left:before.borderLeftWidth}});
   const empty=await inspect();assert.equal(empty.checked,false);assert.equal(empty.indeterminate,false);assert.equal(empty.disabled,!ready);assert.equal(empty.content,'none');assert.equal(empty.display,'none');assert.equal(await submit.isEnabled(),false);
   await capture(ready?'unchecked':'disabled');
   if(ready){
    await check.check();await page.waitForTimeout(170);const tick=await inspect();assert.equal(tick.checked,true);assert.equal(tick.indeterminate,false);assert.equal(tick.disabled,false);assert.notEqual(tick.content,'none');assert.notEqual(tick.display,'none');assert.equal(tick.bottom,'2px');assert.equal(tick.left,'2px');assert.equal(await submit.isEnabled(),true);
    await capture('checked');
    await check.uncheck();assert.equal((await inspect()).content,'none');assert.equal(await submit.isEnabled(),false);
   }
   assert.deepEqual(state.patches,[]);assert.deepEqual(state.consentPatches,[]);assert.deepEqual(state.protocolPatches,[]);assert.deepEqual(state.errors,[]);
   console.log(engine,width,ready?'protocol enabled empty/checked/uncheck PASS':'protocol disabled empty PASS');
  }finally{await context.close()}
 }
}
try{
 if(process.env.USD_PROFILE_PROTOCOL_CHECKBOX_ONLY==='1'){
  await checkProtocolCheckbox();
 }else if(process.env.USD_PROFILE_PRIVACY_RECORD==='1'){
  const first=await session({width:390,record:true});
  try{
   await first.page.goto(base+'/');
   const notice=first.page.locator(privacy);
   await notice.getByText('Ваш профиль скрыт',{exact:true}).waitFor();
   await notice.waitFor({state:'detached',timeout:7000});
   await first.page.waitForTimeout(600);
   await first.page.reload();await notice.getByText('Ваш профиль скрыт',{exact:true}).waitFor();
   await first.page.waitForTimeout(900);await notice.getByRole('link',{name:'Открыть настройки'}).click();
   await first.page.waitForURL('**'+settings);await first.page.getByRole('button',{name:saveLabel,exact:true}).waitFor();
   await first.page.waitForTimeout(900);
  }finally{const video=first.page.video();await first.context.close();await video.saveAs(path.join(output,'privacy-entry-mobile.webm'));}
  const second=await session({width:390,publicProfile:true,record:true});
  try{
   await second.page.goto(base+settings);
   const toggle=second.page.getByRole('checkbox',{name:identityLabel});
   const save=second.page.getByRole('button',{name:saveLabel,exact:true});
   const warning=second.page.getByRole('group',{name:warningLabel});
   await toggle.waitFor();await second.page.waitForFunction(()=>document.querySelector('[aria-labelledby=publication-consent-title] .member-profile-summary')?.textContent?.includes('Профиль открыт'));
   await toggle.scrollIntoViewIfNeeded();await second.page.waitForTimeout(600);
   await toggle.uncheck();await save.click();await warning.waitFor();await second.page.waitForTimeout(1800);
   await warning.getByRole('button',{name:'Отмена',exact:true}).click();
   await second.page.waitForTimeout(500);await toggle.uncheck();await save.click();
   await warning.getByRole('button',{name:'Скрыть профиль',exact:true}).click();
   await second.page.getByText('Разрешения отозваны. Публичный профиль скрыт.',{exact:true}).waitFor();await second.page.waitForTimeout(900);
   assert.equal(second.state.consentPatches.length,1);
  }finally{const video=second.page.video();await second.context.close();await video.saveAs(path.join(output,'privacy-confirmation-mobile.webm'));}
  console.log('Recorded actual silent privacy entry and explicit warning flows');
 }else{
 await checkProtocolCheckbox();
 for(const width of widths){
  const {context,page,state}=await session({width,focusNoticeOnMount:true});
  try{
   await page.goto(base+'/');
   const notice=page.locator(privacy);
   await notice.getByText('Ваш профиль скрыт',{exact:true}).waitFor();
   const settingsLink=notice.getByRole('link',{name:'Открыть настройки'});
   // The real focus event must pause the track before screenshot work.
   // Hold one focused case longer than the ordinary lifetime; the independent
   // unfocused cases below still assert the original 5s automatic expiry.
   await page.waitForFunction(()=>document.activeElement?.matches('.usd-profile-privacy-notice a')&&getComputedStyle(document.querySelector('.usd-profile-privacy-track>span')).animationPlayState==='paused');
   if(width===1440)await page.waitForTimeout(5500);
   assert.equal(await settingsLink.evaluate(link=>document.activeElement===link),true);
   await checkGeometry(page);
   assert.equal(await notice.locator('.usd-profile-privacy-track>span').evaluate(e=>getComputedStyle(e).animationDuration),'5s');
   await page.screenshot({path:path.join(output,`${engine}-${width}-public-notice.png`)});
   await settingsLink.click();
   await page.waitForURL('**'+settings);
   await page.getByRole('button',{name:saveLabel,exact:true}).waitFor();
   await checkConsentSpacing(page,width);
   await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await page.waitForTimeout(120);
   await page.screenshot({path:path.join(output,`${engine}-${width}-consent-layout.png`)});
   await page.getByRole('link',{name:'Обзор',exact:true}).click();
   await page.waitForURL('**/participant?tab=overview');
   await page.waitForTimeout(300);
   assert.equal(await page.locator(privacy).count(),0,'notice must not repeat after SPA navigation');
   assert.equal(state.patches.length,0);assert.equal(state.consentPatches.length,0);
   assert.deepEqual(state.errors,[]);
   console.log(engine,width,'private homepage→settings→overview, geometry, one notice PASS');
  }finally{await context.close()}
 }
 for(const width of [390,1440]){
  const {context,page,state}=await session({width,publicProfile:true});
  try{
   await page.goto(base+settings);
   const toggle=page.getByRole('checkbox',{name:identityLabel}),save=page.getByRole('button',{name:saveLabel,exact:true});
   const city=page.getByRole('checkbox',{name:'Город или населённый пункт'});
   await toggle.waitFor();await page.getByText('Профиль открыт',{exact:true}).waitFor();
   await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await page.waitForTimeout(120);
   await page.screenshot({path:path.join(output,`${engine}-${width}-consent-top.png`)});await city.check();
   await page.screenshot({path:path.join(output,`${engine}-${width}-consent-control.png`)});
   await toggle.uncheck();await save.click();
   const warning=page.getByRole('group',{name:warningLabel});
   await warning.waitFor();
   assert.equal(await page.locator('.publication-actions').isVisible(),false,'once confirmation opens, duplicate disabled action buttons leave the layout');
   const warningGeometry=await warning.evaluate(el=>({width:el.getBoundingClientRect().width,buttonHeights:[...el.querySelectorAll('button')].map(b=>b.getBoundingClientRect().height),padding:parseFloat(getComputedStyle(el).paddingLeft)}));
   assert.ok(warningGeometry.buttonHeights.every(h=>h>=43.5)&&warningGeometry.padding>=12,JSON.stringify(warningGeometry));
   assert.match(await warning.innerText(),/студии, работы, комментарии, ответы, реакции/);
   assert.match(await warning.innerText(),/не удаляются/);
   assert.match(await warning.innerText(),/Официальные протоколы соревнований и личная история/);
   assert.equal(state.consentPatches.length,0);
   await page.screenshot({path:path.join(output,`${engine}-${width}-warning.png`)});
   await warning.getByRole('button',{name:'Отмена',exact:true}).click();
   assert.equal(await toggle.isChecked(),true);assert.equal(await city.isChecked(),true);
   assert.equal(state.consentPatches.length,0);
   await toggle.uncheck();await save.click();await warning.getByRole('button',{name:'Скрыть профиль',exact:true}).click();
   await page.getByText('Разрешения сохранены. Публичный профиль скрыт.',{exact:true}).waitFor();
   assert.equal(state.consentPatches.length,1);assert.equal(state.consentPatches[0].identityVisibility,false);assert.equal(state.consentPatches[0].expectedVersion,'fixture-v1');assert.equal(state.consentPatches[0].choices.identity,false);assert.equal(state.consentPatches[0].choices.city,true);
   assert.equal(await page.evaluate(()=>window.__publicationChanges),1);
   await page.getByText('Профиль скрыт',{exact:true}).waitFor();
   await toggle.check();await save.click();
   await page.getByText('Разрешения сохранены. Публичный профиль открыт.',{exact:true}).waitFor();
   assert.equal(state.consentPatches.length,2);assert.equal(state.consentPatches[1].identityVisibility,true);
   assert.equal(await page.evaluate(()=>window.__publicationChanges),2);
   await page.getByRole('navigation',{name:'Настройки профиля USD'}).getByRole('link',{name:/Личные данные/}).click();
   await page.waitForURL('**'+personal);
   const name=page.getByRole('textbox',{name:'Имя',exact:true});await name.waitFor();
   assert.equal(await page.getByRole('checkbox',{name:'Показывать профиль в публичной части USD'}).count(),0);
   await page.getByRole('link',{name:'Настройки видимости'}).waitFor();
   const personalGeometry=await page.locator('.member-personal-profile .member-profile-summary').evaluate(el=>({display:getComputedStyle(el).display,overflow:el.scrollWidth>el.clientWidth+1,linkHeight:el.querySelector('a').getBoundingClientRect().height}));
   assert.equal(personalGeometry.display,'grid');assert.equal(personalGeometry.overflow,false);assert.ok(personalGeometry.linkHeight>=43.5);
   await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));await page.waitForTimeout(120);
   await page.screenshot({path:path.join(output,`${engine}-${width}-personal-top.png`)});
   await name.fill('Иван');await page.getByRole('button',{name:'Сохранить профиль',exact:true}).click();
   await page.getByText('Профиль сохранён.',{exact:true}).waitFor();
   assert.equal(state.patches.length,1);assert.equal(Object.hasOwn(state.patches[0],'isPublic'),false);
   await page.screenshot({path:path.join(output,`${engine}-${width}-personal-no-duplicate.png`)});
   assert.deepEqual(state.errors,[]);
   console.log(engine,width,'canonical consent warning/cancel/intent/reopen; Personal never changes privacy PASS');
  }finally{await context.close()}
 }
 // A legacy stored identity=true hidden by an administrator must never be
 // reopened by changing another publication category in the new UI.
 for(const publicProfile of [false,true]){
  const {context,page,state}=await session({width:390,publicProfile,storedIdentity:true});
  try{
   await page.goto(base+settings);
   const toggle=page.getByRole('checkbox',{name:identityLabel});
   await page.getByText(publicProfile?'Профиль открыт':'Профиль скрыт',{exact:true}).waitFor();
   assert.equal(await toggle.isChecked(),publicProfile);
   await page.getByRole('checkbox',{name:'Город или населённый пункт'}).check();
   await page.getByRole('button',{name:saveLabel,exact:true}).click();
   await page.getByText(publicProfile?'Разрешения сохранены. Публичный профиль открыт.':'Разрешения сохранены. Публичный профиль скрыт.',{exact:true}).waitFor();
   assert.equal(state.consentPatches.length,1);assert.equal(Object.hasOwn(state.consentPatches[0],'identityVisibility'),false);
   assert.equal(state.consentPatches[0].choices.identity,true);assert.equal(state.consent.publicProfileEnabled,publicProfile);
   assert.deepEqual(state.errors,[]);
  }finally{await context.close()}
 }
 console.log(engine,'unrelated consent saves preserve hidden legacy identity and omit open intent PASS');
 // Stale baseline after another tab changed visibility must never overwrite
 // that decision, including after the warning is already on screen.
 for(const afterWarning of [false,true]){
  const {context,page,state}=await session({width:390,publicProfile:afterWarning,storedIdentity:true});
  try{
   await page.goto(base+settings);await page.getByText(afterWarning?'Профиль открыт':'Профиль скрыт',{exact:true}).waitFor();
   const toggle=page.getByRole('checkbox',{name:identityLabel}),save=page.getByRole('button',{name:saveLabel,exact:true});
   const warning=page.getByRole('group',{name:warningLabel});
   if(afterWarning){await toggle.uncheck();await save.click();await warning.waitFor();}
   state.consent.publicProfileEnabled=!afterWarning;state.profile.isPublic=!afterWarning;
   state.consent.recordedAt='2026-12-27T00:01:00.000Z';
   if(afterWarning)await warning.getByRole('button',{name:'Скрыть профиль',exact:true}).click();
   else{await page.getByRole('checkbox',{name:'Город или населённый пункт'}).check();await save.click()}
   await page.getByText('Настройки изменились. Проверьте обновлённые разрешения и повторите сохранение.',{exact:true}).waitFor();
   assert.equal(state.consentPatches.length,0);assert.equal(await toggle.isChecked(),!afterWarning);
   assert.deepEqual(state.errors,[]);
  }finally{await context.close()}
 }
 console.log(engine,'stale cross-tab consent baseline and post-warning change refused PASS');
 // Even a concurrent change after the fresh GET cannot slip through the
 // server lock: a 409 re-reads current state, never retries the mutation.
 {
  const {context,page,state}=await session({width:390,publicProfile:false,storedIdentity:false});
  try{
   await page.goto(base+settings);await page.getByText('Профиль скрыт',{exact:true}).waitFor();
   await page.getByRole('checkbox',{name:'Город или населённый пункт'}).check();
   state.beforeConsentPatch=()=>{
    state.beforeConsentPatch=null;
    state.profile.isPublic=true;state.consent.publicProfileEnabled=true;
    state.consent.choices.identity=true;state.consent.recordedAt='2026-12-27T00:02:00.000Z';
   };
   await page.getByRole('button',{name:saveLabel,exact:true}).click();
   await page.getByText('Настройки изменились. Проверьте обновлённые разрешения и повторите сохранение.',{exact:true}).waitFor();
   assert.equal(state.consentPatches.length,1);assert.equal(state.consentWrites,0);
   assert.equal(state.consentPatches[0].expectedPublicProfileEnabled,false);
   assert.equal(state.consentPatches[0].expectedRecordedAt,'2026-12-27T00:00:00.000Z');
   assert.equal(await page.getByRole('checkbox',{name:identityLabel}).isChecked(),true);
   assert.equal(await page.evaluate(()=>window.__publicationChanges),0);
   assert.deepEqual(state.errors,[]);
  }finally{await context.close()}
 }
 console.log(engine,'atomic consent conflict 409 refreshes without retry or hidden change PASS');
 // Restrictions and explicit revoke also hide through the same warning.
 for(const revoke of [false,true]){
  const {context,page,state}=await session({width:390,publicProfile:true});
  try{
   await page.goto(base+settings);await page.getByText('Профиль открыт',{exact:true}).waitFor();
   if(revoke)await page.getByRole('button',{name:'Отозвать все разрешения'}).click();
   else{await page.getByRole('textbox',{name:/Дополнительные запреты/}).fill('Не публиковать фотографии');await page.getByRole('button',{name:saveLabel,exact:true}).click()}
   const warning=page.getByRole('group',{name:warningLabel});await warning.waitFor();assert.equal(state.consentPatches.length,0);
   await warning.getByRole('button',{name:'Скрыть профиль',exact:true}).click();
   await page.getByText('Профиль скрыт',{exact:true}).waitFor();assert.equal(state.consentPatches.length,1);
   assert.equal(state.consent.publicProfileEnabled,false);
   if(revoke){assert.equal(state.consentPatches[0].identityVisibility,false);assert.ok(Object.values(state.consent.choices).every(value=>value===false))}
   else{assert.equal(Object.hasOwn(state.consentPatches[0],'identityVisibility'),false);assert.equal(state.consentPatches[0].choices.identity,true)}
   assert.deepEqual(state.errors,[]);
  }finally{await context.close()}
 }
 console.log(engine,'restrictions and revoke use same explicit warning PASS');
 const deferred=await session({width:390,cookie:false});
 try{
  await deferred.page.goto(base+'/');
  const cookie=deferred.page.getByRole('button',{name:'Только необходимые',exact:true});
  await cookie.waitFor();await deferred.page.waitForTimeout(300);
  assert.equal(await deferred.page.locator(privacy).count(),0);
  deferred.state.profile.isPublic=true;deferred.state.consent.publicProfileEnabled=true; // User reopened profile in another tab behind consent.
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
   const start=Date.now();
   await checkGeometry(page);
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
   if(opts.guest)assert.equal(state.consentReads,0);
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
  const installEligible=await page.evaluate(()=>window.isSecureContext&&navigator.onLine!==false&&
    matchMedia('(max-width: 600px) and (pointer: coarse)').matches&&/iPhone|iPad|Android/i.test(navigator.userAgent)&&
    !matchMedia('(display-mode: standalone)').matches&&navigator.standalone!==true);
  if(installEligible)await page.locator('.usd-install-hint').waitFor({state:'visible',timeout:10000});
  assert.deepEqual(state.errors,[]);
  console.log(engine,'consent/PWA obstruction and close PASS');
 }finally{await context.close()}
 console.log(engine,'all privacy flows PASS');
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
