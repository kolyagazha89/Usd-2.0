import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-partner-event-draft-qa'),enabled=process.env.USD_QA_PARTNER_EVENT_DRAFT_UI==='1';await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch(getBrowserLaunchOptions());
const uid=n=>'00112233-4455-4677-8899-'+String(n).padStart(12,'0'),uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const admin={id:'synthetic-admin',email:'qa@example.invalid',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',emailVerifiedAt:'2026-01-01',customRoleId:null,customRole:null};
const target={id:'synthetic-partner',email:'partner@example.invalid',role:'PARTICIPANT',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:'2026-01-01',createdAt:'2026-01-01T10:00:00Z',customRoleId:null,customRole:null,participantId:null};
const base='/competition-contexts/admin/regional-staff/users/'+target.id,holdPath=base+'/activation-hold',calendarAuthorityPath=base+'/calendar-authority',authorityPath=base+'/event-draft-authority',calendarPath='/competition-contexts/regional-staff/read/calendar',proposalPath='/competition-contexts/partner/event-drafts',workspace='/participant/partner-event-drafts';
const scope={role:'PARTNER',countryCode:'BY',seriesCode:'USD_BY',stageId:null,draftRevision:uid(1)};
const holdId=uid(2),calendarId=uid(3),holdDigest='a'.repeat(64),calendarDigest='b'.repeat(64),readPolicyDigest='c'.repeat(64),proposalPolicy='d'.repeat(64),releaseSha='e'.repeat(40);
const calendarGuard={writeAuthorized:false,globalAuthority:false},calendarCapability='NATIONAL_CALENDAR_READ_ONLY_V1';
const flags={capability:'OWN_NATIONAL_EVENT_PROPOSAL_DRAFT_V1',stageCreationAuthorized:false,publishAuthorized:false,financialAuthority:false,globalAuthority:false};
const preparation={calendarOperationId:calendarId,calendarReceiptDigest:calendarDigest,countryCode:'BY',seriesCode:'USD_BY',draftRevision:scope.draftRevision,policyDigest:proposalPolicy};
const roles=[{role:'PARTNER',label:'Партнёр',permissions:['Подготовка черновиков']},{role:'JUDGE',label:'Судья',permissions:['Первичный ввод результатов']}],countries=[{countryCode:'BY',countryName:'Беларусь',seriesCode:'USD_BY',seriesName:'USD Беларусь',enabled:true}];
const season={id:'season-by',year:2027,name:'Сезон Беларуси'};
const hold={status:'STALE_HOLD',operationId:holdId,userId:target.id,generation:1,previousOperationId:null,previousReceiptDigest:null,...scope,policyDigest:readPolicyDigest,receiptDigest:holdDigest,createdAt:'2026-12-30T21:40:00.000Z',observedSessionCount:2,observedFamilyCount:1,sessionObservationDigest:'a'.repeat(64),replayed:false,blocker:'EFFECTIVE_ACTIVATION_NOT_INSTALLED',preparationCandidate:null,activationAuthorized:false,readAuthorized:false,writeAuthorized:false,sessionRevocationPerformed:false};
const calendarReceipt={...scope,holdOperationId:holdId,holdReceiptDigest:holdDigest,readPolicyDigest,status:'ACTIVE_READ_ONLY',operationId:calendarId,generation:1,previousOperationId:null,previousReceiptDigest:null,activationReleaseSha:releaseSha,receiptDigest:calendarDigest,createdAt:'2026-12-30T21:41:00.000Z',revokedSessionCount:2,replayed:false,capability:calendarCapability,...calendarGuard,preparation:null,releaseEnabled:true,currentReadAuthority:'ELIGIBLE'};
function common(p,json){
 if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
 if(p==='/market/status')return json({enabled:false});
 if(p==='/admin/inbox/summary')return json({unread:0});
 return null;
}
async function context(width){const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});return ctx;}
function authorityReceipt(kind,operationId,previous=null){return {...flags,...preparation,status:kind,userId:target.id,operationId,generation:previous?2:1,previousOperationId:previous?.operationId??null,previousReceiptDigest:previous?.receiptDigest??null,activationReleaseSha:releaseSha,receiptDigest:(previous?'2':'1').repeat(64),revokedSessionCount:2,replayed:false,currentDraftAuthority:'NOT_EVALUATED'}}
async function testAdmin(width){
 const ctx=await context(width),writes=[],requests=[],errors=[],unexpected=[];
 let head=enabled?null:authorityReceipt('ACTIVE_DRAFT_ONLY',uid(6)),releaseEnabled=enabled,lose=enabled;
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:admin});if(p==='/auth/me')return json(admin);
  if(p==='/auth/admin/users')return json([{...target,regionalStaffDraft:{role:'PARTNER',countryCode:'BY',seriesCode:'USD_BY',stageId:null,series:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY',country:{code:'BY',name:'Беларусь'}}}}]);
  if(p==='/auth/admin/roles')return json([]);
  if(p===base&&m==='GET')return json({version:1,capability:'REGIONAL_STAFF_DRAFT_ONLY',activationAuthorized:false,userId:target.id,editable:false,roles,countries,assignment:{role:'PARTNER',countryCode:'BY',seriesCode:'USD_BY',stageId:null,revision:scope.draftRevision}});
  if(p===holdPath&&m==='GET')return json(hold);
  if(p===calendarAuthorityPath&&m==='GET')return json(calendarReceipt);
  if(p===base+'/measurement-capture-authority'&&m==='GET')return json({message:'Not found'},404);
  if(p===base+'/inspection-create-authority'&&m==='GET')return json({status:'NONE',preparation:null,releaseEnabled:false,globalAuthority:false,resultWriteAuthorized:false});
  if(p===authorityPath){
   requests.push(m);assert.equal(u.search,'');
   if(m==='GET')return json(head?{...head,releaseEnabled,preparation:null}:{...flags,status:'NONE',userId:target.id,releaseEnabled,preparation:releaseEnabled?preparation:null});
   assert.equal(m,'POST');const body=r.request().postDataJSON();writes.push(body);assert.ok(uuid.test(body.operationId));
   const grant=body.kind==='ACTIVE_DRAFT_ONLY';assert.ok(grant?enabled&&releaseEnabled&&head===null:body.kind==='REVOKED_DRAFT_ONLY'&&head?.status==='ACTIVE_DRAFT_ONLY');
   assert.deepEqual(body,{kind:body.kind,operationId:body.operationId,expectedGeneration:grant?0:1,previousOperationId:head?.operationId??null,previousReceiptDigest:head?.receiptDigest??null,calendarOperationId:calendarId,calendarReceiptDigest:calendarDigest,draftRevision:scope.draftRevision,policyDigest:proposalPolicy});
   head=authorityReceipt(body.kind,body.operationId,head);if(lose){lose=false;return json({message:'Lost after commit'},500)}
   return json({...head,releaseEnabled});
  }
  if(m!=='GET'){unexpected.push([m,p]);return r.abort()}return common(p,json)??json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto(origin+'/admin/users');
  await page.getByRole('button',{name:'Региональная роль и страна '+target.email,exact:true}).click();
  const panel=page.getByRole('region',{name:'Полномочие черновиков мероприятий'});
  await panel.waitFor();await page.getByRole('region',{name:'Полномочие создания инспекции автомобиля'}).waitFor({state:'hidden'});
  if(enabled){
   const grant=panel.getByRole('button',{name:'Разрешить собственные предложения'});await grant.click();assert.equal(writes.length,0);
   assert.match(await panel.innerText(),/Все прежние сеансы пользователя будут завершены/);
   if(width===390||width===1440)await panel.screenshot({path:join(out,width+'-partner-grant.png')});
   const before=requests.length;await panel.getByRole('button',{name:'Подтвердить выдачу и завершение сеансов'}).click();
   await panel.getByText('Право на собственные предложения записано. Прежние сеансы пользователя завершены.',{exact:true}).waitFor();assert.deepEqual(requests.slice(before),['POST','GET']);assert.equal(writes.length,1);
   releaseEnabled=false;await panel.getByRole('button',{name:'Сверить полномочие'}).click();
  }
  await panel.getByText('Право записано в журнале',{exact:true}).waitFor();assert.match(await panel.innerText(),/Запись не означает текущую доступность/);
  const revoke=panel.getByRole('button',{name:'Отозвать право на предложения'});await revoke.click();const before=writes.length;
  assert.match(await panel.innerText(),/Повторная выдача по этой записи недоступна/);
  await panel.getByRole('button',{name:'Подтвердить отзыв и завершение сеансов'}).click();await panel.getByText('Отзыв записан. Прежние сеансы пользователя завершены.',{exact:true}).waitFor();
  assert.equal(writes.length,before+1);assert.equal(await panel.getByRole('button',{name:'Разрешить собственные предложения'}).count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 }finally{await ctx.close()}
}
const reviewEnabled=process.env.USD_QA_PARTNER_PROPOSAL_REVIEW_UI==='1';
const row=(values={})=>({...flags,...(reviewEnabled?{review:null}:{}),id:uid(20),seasonId:season.id,countryCode:'BY',seriesCode:'USD_BY',name:'Весенний черновик',city:'Минск',calendarDate:'2027-05-10',revision:uid(21),generation:1,operationId:uid(22),receiptDigest:'3'.repeat(64),updatedAt:'2026-12-30T12:00:00.000Z',status:'PROPOSAL_DRAFT',replayed:false,...values});
async function verifyRegionalHeader(page){
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.waitForFunction(()=>{const header=document.querySelector('.regional-calendar-header'),main=document.querySelector('.regional-calendar-content');if(!header||!main)return false;
 const box=header.getBoundingClientRect();return header.scrollWidth<=header.clientWidth+1&&[...header.children].every(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1})&&main.getBoundingClientRect().top>=box.bottom-1;},null,{timeout:3000});
}
async function testRecipient(width){
 const ctx=await context(width),reads=[],writes=[],errors=[],unexpected=[];let items=[row()],deny=false,lose=true;
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:target});if(p==='/auth/me')return json(target);if(p==='/participants/me')return json({participant:null});
  if(p.startsWith('/competition-contexts/regional-staff/judge/')){unexpected.push([m,p]);return json({message:'Forbidden'},403);}
  if(p===calendarPath)return json({capability:calendarCapability,role:'PARTNER',countryCode:'BY',seriesCode:'USD_BY',stageId:null,readAuthorized:true,...calendarGuard,stages:[]});
  if(p===proposalPath||p.startsWith(proposalPath+'/')){
   assert.equal(u.search,'');if(m==='GET'){reads.push(p);if(deny)return json({message:'Forbidden'},403);return p===proposalPath?json({...flags,countryCode:'BY',seriesCode:'USD_BY',seasons:[season],items,limit:128}):json(items.find(x=>p.endsWith('/'+x.id))??{message:'missing'},items.some(x=>p.endsWith('/'+x.id))?200:404)}
   const body=r.request().postDataJSON();writes.push([m,p,body]);assert.ok(uuid.test(body.operationId));assert.ok(!('ownerId' in body)&&!('countryCode' in body)&&!('seriesCode' in body));
   if(m==='POST'){assert.deepEqual(body,{operationId:body.operationId,seasonId:season.id,name:'Летнее предложение',city:'Минск',calendarDate:'2027-07-01'});const saved=row({id:uid(30),revision:uid(31),operationId:body.operationId,name:body.name,city:body.city,calendarDate:body.calendarDate,receiptDigest:'4'.repeat(64)});items=[...items,saved];if(lose){lose=false;return json({message:'Lost after commit'},500)}return json(saved)}
   assert.equal(m,'PATCH');const prior=items.find(x=>p.endsWith('/'+x.id));assert.ok(prior);assert.deepEqual(body,{operationId:body.operationId,expectedRevision:prior.revision,name:'Летнее предложение 2',city:prior.city,calendarDate:prior.calendarDate});const saved={...prior,name:body.name,revision:uid(32),generation:2,operationId:body.operationId,receiptDigest:'5'.repeat(64),updatedAt:'2026-12-30T12:00:00.001Z'};items=items.map(x=>x.id===saved.id?saved:x);return json(saved);
  }
  if(m!=='GET'){unexpected.push([m,p]);return r.abort()}return common(p,json)??json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
  if(enabled){
   await page.goto(origin+'/participant');await page.getByRole('link',{name:'Открыть региональный календарь'}).click();
   await page.getByRole('link',{name:'Открыть предложения'}).click();
  }else{await page.goto(origin+workspace);await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();await verifyRegionalHeader(page);assert.equal(reads.length,0);assert.equal(writes.length,0);return;}
  const main=page.getByRole('main'),list=main.getByRole('region',{name:'Мои предложения'});
  await list.getByRole('heading',{name:'Весенний черновик'}).waitFor();await verifyRegionalHeader(page);assert.doesNotMatch(await main.innerText(),/USD_BY|season-by|00112233|synthetic-partner/);
  if(width<=430)assert.ok(await list.getByRole('heading',{name:'Весенний черновик'}).evaluate(el=>el.getBoundingClientRect().top)<680,'Actual proposals must appear above mobile fold');
  if(width===390||width===1440)await page.screenshot({path:join(out,width+'-partner-list.png'),fullPage:true});
  await list.getByRole('button',{name:'Создать черновик'}).click();const form=main.getByRole('form',{name:'Новое предложение'});
  await form.getByRole('combobox',{name:'Сезон',exact:true}).selectOption(season.id);await form.getByLabel('Название',{exact:true}).fill('Летнее предложение');await form.getByLabel('Город (необязательно)').fill('Минск');await form.getByLabel('Дата проведения').fill('2027-07-01');await form.getByText(/^Дата: 1 июля 2027/).waitFor();
  if(width===390||width===1440)await form.screenshot({path:join(out,width+'-partner-create.png')});
  await form.getByRole('button',{name:'Сохранить черновик'}).click();await list.getByText('Черновик подтверждён сервером. Этап не создан и не опубликован.',{exact:true}).waitFor();assert.equal(writes.length,1);
  const item=list.locator('.partner-draft-row').filter({hasText:'Летнее предложение'});await item.getByRole('button',{name:'Редактировать'}).click();
  const edit=main.getByRole('form',{name:'Редактирование предложения'});await edit.getByLabel('Название',{exact:true}).fill('Летнее предложение 2');assert.equal(await edit.locator('select').count(),0);
  await edit.getByRole('button',{name:'Сохранить черновик'}).click();await list.getByRole('heading',{name:'Летнее предложение 2'}).waitFor();assert.equal(writes.length,2);
  if(reviewEnabled){
   items=items.map(x=>x.name==='Летнее предложение 2'?{...x,review:{decision:'APPROVED_DRAFT',stageId:uid(81),reason:null}}:x);
   await main.getByRole('button',{name:'Обновить предложения'}).click();await list.getByText('Создан неопубликованный черновик этапа',{exact:true}).waitFor();assert.equal(await item.getByRole('button',{name:'Редактировать'}).isDisabled(),true);
   assert.doesNotMatch(await main.innerText(),/00112233|USD_BY/);
   items=items.map(x=>{const{review,...legacy}=x;return legacy});
   await main.getByRole('button',{name:'Обновить предложения'}).click();await list.getByText('Статус рассмотрения не подтверждён',{exact:true}).first().waitFor();assert.equal(await item.getByRole('button',{name:'Редактировать'}).isDisabled(),true);
  }
  if(width===390){
   deny=true;await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));assert.equal(await main.getByText('Летнее предложение 2',{exact:true}).count(),0);
   await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await main.getByRole('heading',{name:'Доступ не подтверждён'}).waitFor();assert.equal(await main.getByText('Летнее предложение 2',{exact:true}).count(),0);
   const before=reads.length;await page.goto(origin+workspace+'?seriesCode=RU');await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();assert.equal(reads.length,before);
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 }finally{await ctx.close()}
}
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await testAdmin(width);await testRecipient(width);console.log(engine,width,enabled?'gated':'normal','partner authority, own CAS proposal, scope, no profile and no stage operations PASS')}}finally{await browser.close();await new Promise(r=>server.close(r))}
