import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-regional-calendar-authority-qa');
const enabled=process.env.USD_QA_REGIONAL_READ_UI==='1';await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit';
const admin={id:'synthetic-admin',email:'qa@example.invalid',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',emailVerifiedAt:'2026-01-01',customRoleId:null,customRole:null};
const target={id:'synthetic-regional',email:'regional@example.invalid',role:'PARTICIPANT',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:'2026-01-01',createdAt:'2026-01-01T10:00:00Z',customRoleId:null,customRole:null,participantId:null};
const base='/competition-contexts/admin/regional-staff/users/'+target.id,holdPath=base+'/activation-hold',authorityPath=base+'/calendar-authority',calendarPath='/competition-contexts/regional-staff/read/calendar',workspace='/participant/regional-calendar';
const revision='00112233-4455-4677-8899-aabbccddeeff',holdId='00112233-4455-4677-8899-aabbccddee01',historicalId='00112233-4455-4677-8899-aabbccddee02';
const scope={role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by',draftRevision:revision};
const holdDigest='a'.repeat(64),readPolicyDigest='b'.repeat(64),guard={writeAuthorized:false,globalAuthority:false},capability='NATIONAL_CALENDAR_READ_ONLY_V1';
const prepared={...scope,holdOperationId:holdId,holdReceiptDigest:holdDigest,readPolicyDigest};
const roles=[{role:'PARTNER',label:'Партнёр',permissions:['Подготовка черновиков']},{role:'JUDGE',label:'Судья',permissions:['Первичный ввод результатов']}];
const countries=[{countryCode:'RU',countryName:'Россия',seriesCode:'RU',seriesName:'USD Россия',enabled:true},{countryCode:'BY',countryName:'Беларусь',seriesCode:'USD_BY',seriesName:'USD Беларусь',enabled:true}];
const series={code:'USD_BY',kind:'NATIONAL',countryCode:'BY'},season={id:'season-by',year:2027,name:'Сезон Беларуси',status:'ACTIVE',isActive:true,seriesCode:'USD_BY',stageCount:1};
const stage={id:'stage-by',seasonId:'season-by',seasonName:'Сезон Беларуси',year:2027,stageNumber:1,name:'Назначенный национальный этап',city:'Минск',date:'2027-06-05T12:00:00.000Z',status:'PUBLISHED'};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
let browser;
async function context(width){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});return ctx;
}
function common(p,json){
 if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
 if(p==='/market/status')return json({enabled:false});
 if(p==='/admin/inbox/summary')return json({unread:0});
 return null;
}
async function capture(page,panel,file){
 const original=page.viewportSize(),height=await panel.evaluate(el=>Math.ceil(el.getBoundingClientRect().height));
 if(original&&height+160>original.height)await page.setViewportSize({width:original.width,height:height+160});
 try{await panel.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await panel.screenshot({path:file});}
 finally{if(original&&page.viewportSize()?.height!==original.height)await page.setViewportSize(original);}
}
async function testAdmin(width){
 const ctx=await context(width),requests=[],writes=[],unexpectedWrites=[],errors=[];
 let releaseEnabled=false,mode='ok',current=null,active=false;
 const project=()=>current?{...current,preparation:null,releaseEnabled,currentReadAuthority:current.status==='REVOKED_READ_ONLY'?'REVOKED':releaseEnabled?'ELIGIBLE':'DISABLED'}:{status:'NONE',preparation:releaseEnabled?prepared:null,releaseEnabled,...guard};
 const hold=()=>({status:active?'STALE_HOLD':'PREPARED_HOLD',operationId:holdId,userId:target.id,generation:1,previousOperationId:null,previousReceiptDigest:null,...scope,policyDigest:'c'.repeat(64),receiptDigest:holdDigest,createdAt:'2026-12-30T21:40:00.000Z',observedSessionCount:2,observedFamilyCount:1,sessionObservationDigest:'d'.repeat(64),replayed:false,blocker:'EFFECTIVE_ACTIVATION_NOT_INSTALLED',preparationCandidate:null,activationAuthorized:false,readAuthorized:false,writeAuthorized:false,sessionRevocationPerformed:false});
 function receipt(kind,operationId,prev=null){return {...prepared,status:kind,operationId,generation:prev?2:1,previousOperationId:prev?.operationId??null,previousReceiptDigest:prev?.receiptDigest??null,activationReleaseSha:'e'.repeat(40),receiptDigest:(kind==='ACTIVE_READ_ONLY'?'f':'9').repeat(64),createdAt:'2026-12-30T21:41:00.000Z',revokedSessionCount:2,replayed:false,capability,...guard}}
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,method=r.request().method();
  if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:admin});if(p==='/auth/me')return json(admin);
  if(p==='/auth/admin/users')return json([{...target,regionalStaffDraft:{role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by',series:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY',country:{code:'BY',name:'Беларусь'}},stage:{id:'stage-by',isDeleted:false,status:'PUBLISHED',season:{seriesCode:'USD_BY'}}}}]);
  if(p==='/auth/admin/roles')return json([]);
  if(p===base&&method==='GET')return json({version:1,capability:'REGIONAL_STAFF_DRAFT_ONLY',activationAuthorized:false,userId:target.id,editable:!active,roles,countries,assignment:{role:scope.role,countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageId:scope.stageId,revision}});
  if(p===holdPath&&method==='GET')return json(hold());
  if(p===base+'/measurement-capture-authority'&&method==='GET')return json({message:'Not found'},404);
  if(p===base+'/inspection-create-authority'&&method==='GET')return json({status:'NONE',preparation:null,releaseEnabled:false,globalAuthority:false,resultWriteAuthorized:false});
  if(p===base+'/event-draft-authority'&&method==='GET')return json({capability:'OWN_NATIONAL_EVENT_PROPOSAL_DRAFT_V1',stageCreationAuthorized:false,publishAuthorized:false,financialAuthority:false,globalAuthority:false,status:'NONE',userId:target.id,preparation:null,releaseEnabled:false});
  if(p===authorityPath){
   assert.equal(u.search,'');requests.push(method);
   if(mode==='denied')return json({message:'Forbidden'},width===390?401:403);
   if(method==='GET')return json(project());
   assert.equal(method,'POST');const body=r.request().postDataJSON();writes.push(body);assert.ok(uuid.test(body.operationId));
   const activating=body.kind==='ACTIVE_READ_ONLY';assert.ok(activating||body.kind==='REVOKED_READ_ONLY');
   if(activating)assert.ok(enabled&&releaseEnabled&&current===null);else assert.equal(current?.status,'ACTIVE_READ_ONLY');
   assert.deepEqual(body,{kind:body.kind,operationId:body.operationId,expectedGeneration:activating?0:1,previousOperationId:current?.operationId??null,previousReceiptDigest:current?.receiptDigest??null,holdOperationId:holdId,holdReceiptDigest:holdDigest,draftRevision:revision,readPolicyDigest});
   current=receipt(body.kind,body.operationId,current);active=true;
   if(mode==='lost'){mode='ok';return json({message:'Synthetic response lost after commit'},503);}
   return json({...current,releaseEnabled,currentReadAuthority:'NOT_EVALUATED'});
  }
  if(p==='/competition-contexts/admin/seasons/catalog')return json({version:1,capability:'READ_ONLY_SEASON_CATALOG',readOnly:true,series,items:[season],pagination:{page:1,limit:30,total:1,pages:1}});
  if(method!=='GET'){unexpectedWrites.push([method,p]);return r.abort()}return common(p,json)??json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto(origin+'/admin/users');
  await page.getByRole('button',{name:'Региональная роль и страна '+target.email,exact:true}).click();
  const parent=page.getByRole('region',{name:'Региональное назначение'}),panel=parent.getByRole('region',{name:'Полномочие чтения регионального календаря'});
  await parent.getByText('Сохранённый черновик',{exact:true}).waitFor();
  await panel.getByText('Доступ не выдан',{exact:true}).waitFor();assert.equal(writes.length,0);
  await panel.getByText('Серверный выпуск чтения отключён. Новую активацию выполнить нельзя.',{exact:true}).waitFor();assert.equal(await panel.getByRole('button',{name:'Включить календарь (только просмотр)'}).count(),0);
  releaseEnabled=true;await panel.getByRole('button',{name:'Обновить полномочие'}).click();
  if(enabled){
   await panel.getByRole('button',{name:'Включить календарь (только просмотр)',exact:true}).click();
   assert.match(await panel.innerText(),/Все её прежние сеансы будут отозваны/);assert.match(await panel.innerText(),/ограниченный режим SCOPED/);assert.equal(writes.length,0);
   if(width===390||width===1440)await capture(page,panel,join(out,width+'-activate-confirm.png'));
   mode='lost';const first=requests.length;await panel.getByRole('button',{name:'Подтвердить включение чтения и завершение сеансов'}).click();
   await panel.getByText('Включение календаря записано. Учётная запись переведена в SCOPED. Прежние сеансы завершены.',{exact:true}).waitFor();assert.deepEqual(requests.slice(first),['POST','GET']);assert.equal(writes.length,1);
   releaseEnabled=false;await panel.getByRole('button',{name:'Обновить полномочие'}).click();
  }else{
   await panel.getByText('Новые активации отключены в этой сборке. История и отзыв существующего доступа остаются доступными.',{exact:true}).waitFor();
   assert.equal(await panel.getByRole('button',{name:'Включить календарь (только просмотр)'}).count(),0);
   // A historic exact receipt is still administrable with both gates OFF.
   current=receipt('ACTIVE_READ_ONLY',historicalId);active=true;releaseEnabled=false;await panel.getByRole('button',{name:'Обновить полномочие'}).click();
  }
  await panel.getByText('Серверный выпуск выключен: календарь недоступен. Терминальный отзыв по-прежнему возможен.',{exact:true}).waitFor();
  assert.match(await panel.innerText(),/Судья · Беларусь \(BY\)/);assert.match(await panel.innerText(),/stage-by/);
  assert.equal(await parent.getByRole('button',{name:'Отозвать черновик',exact:true}).isDisabled(),true);
  assert.equal(await parent.getByRole('button',{name:'Отменить подготовку',exact:true}).count(),0);
  if(width===390||width===1440)await capture(page,panel,join(out,width+'-active-disabled.png'));
  const before=writes.length;await panel.getByRole('button',{name:'Отозвать доступ к календарю',exact:true}).click();assert.equal(writes.length,before);
  assert.match(await panel.innerText(),/прежний режим не восстанавливается/);
  const revokeReads=requests.length;await panel.getByRole('button',{name:'Подтвердить отзыв и завершение сеансов'}).click();
  await panel.getByText('Отзыв записан. Сеансы завершены; учётная запись остаётся SCOPED.',{exact:true}).waitFor();assert.deepEqual(requests.slice(revokeReads),['POST','GET']);assert.equal(writes.length,before+1);
  assert.equal(await panel.getByRole('button',{name:'Включить календарь (только просмотр)'}).count(),0);assert.equal(await panel.getByRole('button',{name:'Отозвать доступ к календарю'}).count(),0);
  assert.equal(await parent.getByRole('button',{name:'Отозвать черновик',exact:true}).isDisabled(),true);
  if(width===390||width===1440)await capture(page,panel,join(out,width+'-revoked.png'));
  mode='denied';await panel.getByRole('button',{name:'Обновить полномочие'}).click();await parent.getByText('Недостаточно прав для региональных назначений.',{exact:true}).waitFor();
  assert.doesNotMatch(await parent.innerText(),/stage-by|Беларусь/);assert.equal(await parent.getByLabel('Региональная роль').count(),0);assert.equal(await panel.count(),0);assert.equal(writes.length,before+1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(unexpectedWrites,[]);
 }finally{await ctx.close();}
}
async function verifyRegionalHeader(page){
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.waitForFunction(()=>{const header=document.querySelector('.regional-calendar-header'),main=document.querySelector('.regional-calendar-content');if(!header||!main)return false;
 const box=header.getBoundingClientRect();return header.scrollWidth<=header.clientWidth+1&&[...header.children].every(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1})&&main.getBoundingClientRect().top>=box.bottom-1;},null,{timeout:3000});
}
async function testRecipient(width,empty=false){
 const ctx=await context(width),errors=[],calendarReads=[],unexpectedWrites=[];let mode='ok';
 const user={...target,sportAuthorityMode:'SCOPED',id:empty?'synthetic-empty':'synthetic-reader',email:'reader@example.invalid'};
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url()),p=u.pathname,method=r.request().method();if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user});if(p==='/auth/me')return json(user);
  if(p===calendarPath){
   assert.equal(method,'GET');assert.equal(u.search,'');calendarReads.push(p);
   if(mode==='denied')return json({message:'Forbidden'},403);
   if(mode==='error')return json({message:'Temporary error'},500);
   return json({capability,role:empty?'PARTNER':'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:empty?null:'stage-by',readAuthorized:true,...guard,stages:empty?[]:[stage]});
  }
  if(p==='/participants/me')return json({participant:null});
  if(method!=='GET'){unexpectedWrites.push([method,p]);return r.abort()}return common(p,json)??json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
  if(empty){
   await page.goto(origin+workspace);const content=page.getByRole('region',{name:'Региональный календарь (только просмотр)'});
   await content.getByText('Беларусь',{exact:true}).waitFor();await page.getByText('Этапов пока нет',{exact:true}).waitFor();assert.equal(calendarReads.length,1);
   return;
  }
  await page.goto(origin+'/participant');
  const link=page.getByRole('link',{name:'Открыть региональный календарь'});
  if(enabled){await link.waitFor();await page.getByRole('heading',{name:/Все ваши выступления/}).waitFor();assert.equal(await link.getAttribute('href'),workspace);assert.equal(calendarReads.length,1);assert.deepEqual(unexpectedWrites,[]);const entry=page.getByRole('region',{name:'Доступный региональный календарь'});assert.equal(await entry.count(),1);assert.doesNotMatch(await entry.innerText(),/USD_BY|stage-by/);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);if(width===390||width===1440)await capture(page,entry,join(out,width+'-no-profile-entry.png'));await link.click();}
  else{await page.getByRole('button',{name:'Выйти',exact:true}).waitFor();await page.getByRole('heading',{name:/Все ваши выступления/}).waitFor();assert.equal(await link.count(),0);assert.equal(calendarReads.length,0);await page.goto(origin+workspace);}
  const content=page.getByRole('region',{name:'Региональный календарь (только просмотр)'});
  if(!enabled){await page.getByText('Календарь недоступен',{exact:true}).waitFor();await verifyRegionalHeader(page);assert.equal(calendarReads.length,0);return;}
  await content.getByText('Беларусь',{exact:true}).waitFor();await verifyRegionalHeader(page);await page.getByText('Назначенный национальный этап',{exact:true}).waitFor();assert.match(await page.locator('main').innerText(),/Минск/);assert.doesNotMatch(await page.locator('main').innerText(),/stage-by|USD_BY/);assert.match(await page.locator('main').innerText(),/Судья · Один назначенный этап/);if(width<=430)assert.ok(await page.locator('.regional-calendar-stage h3').evaluate(el=>el.getBoundingClientRect().top)<680,'Recipient stage below compact mobile target');assert.equal(await page.locator('time[datetime="2027-06-05"]').count(),1);
  assert.equal(await page.getByRole('button',{name:/админ-панель|редактировать|регистрация на этап/i}).count(),0);assert.equal(await page.getByRole('link',{name:/админ-панель|редактировать|регистрация на этап/i}).count(),0);
  if(width===390||width===1440)await capture(page,page.locator('main'),join(out,width+'-recipient-calendar.png'));
  if(width===390){
   const beforeRestore=calendarReads.length;
   await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:false})));
   assert.equal(calendarReads.length,beforeRestore);
   mode='denied';await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
   assert.equal(await page.getByText('Назначенный национальный этап',{exact:true}).count(),0);assert.doesNotMatch(await page.locator('main').innerText(),/Минск|stage-by|USD_BY|Беларусь/);
   await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
   await page.getByText('Доступ не подтверждён',{exact:true}).waitFor();assert.equal(calendarReads.length,beforeRestore+1);
   mode='ok';await content.getByRole('button',{name:'Обновить',exact:true}).click();await page.getByText('Назначенный национальный этап',{exact:true}).waitFor();
  }
  mode='error';await content.getByRole('button',{name:'Обновить',exact:true}).click();await page.getByText('Не удалось загрузить календарь',{exact:true}).waitFor();assert.equal(await page.getByText('Назначенный национальный этап',{exact:true}).count(),0);
  mode='ok';await content.getByRole('button',{name:'Обновить',exact:true}).click();await page.getByText('Назначенный национальный этап',{exact:true}).waitFor();
  mode='denied';await content.getByRole('button',{name:'Обновить',exact:true}).click();await page.getByText('Доступ не подтверждён',{exact:true}).waitFor();assert.equal(await page.getByText('Назначенный национальный этап',{exact:true}).count(),0);assert.doesNotMatch(await page.locator('main').innerText(),/Минск|stage-by|USD_BY|Беларусь/);
  const before=calendarReads.length;await page.goto(origin+workspace+'?seriesCode=RU');await page.getByText('Ссылка на этот раздел не должна содержать дополнительные параметры.',{exact:true}).waitFor();assert.equal(calendarReads.length,before);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);
 }finally{assert.deepEqual(unexpectedWrites,[]);assert.deepEqual(errors,[]);await ctx.close();}
}
try{browser=await pw[engine].launch(getBrowserLaunchOptions());for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await testAdmin(width);await testRecipient(width);if(enabled&&width===390)await testRecipient(width,true);console.log(engine,width,enabled?'gated':'normal','regional calendar actual admin/revoke and SCOPED recipient PASS')}}finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
