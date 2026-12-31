import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {assertPartnerAdminLayout} from './partner-admin-browser-layout.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-partner-national-stage-qa'),enabled=process.env.USD_QA_PARTNER_NATIONAL_STAGE_UI==='1';await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch(getBrowserLaunchOptions());
const uid=n=>'00112233-4455-4677-8899-'+String(n).padStart(12,'0'),uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const admin={id:'synthetic-admin',email:'qa@example.invalid',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',emailVerifiedAt:'2026-01-01',customRoleId:null,customRole:null};
const target={id:'synthetic-partner',email:'partner@example.invalid',role:'PARTICIPANT',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:'2026-01-01',createdAt:'2026-01-01T10:00:00Z',customRoleId:null,customRole:null,participantId:null};
const base='/competition-contexts/admin/regional-staff/users/'+target.id,holdPath=base+'/activation-hold',calendarAuthorityPath=base+'/calendar-authority',authorityPath=base+'/national-stage-admin-authority',historicalAuthorityPath=base+'/event-draft-authority',calendarPath='/competition-contexts/regional-staff/read/calendar',stagePath='/competition-contexts/partner/stages',oldPath='/competition-contexts/partner/event-drafts',workspace='/participant/partner-stages',oldWorkspace='/participant/partner-event-drafts';
const scope={role:'PARTNER',countryCode:'KZ',seriesCode:'USD_KZ',stageId:null,draftRevision:uid(1)};
const holdId=uid(2),calendarId=uid(3),holdDigest='a'.repeat(64),calendarDigest='b'.repeat(64),readPolicyDigest='c'.repeat(64),nationalPolicy='d'.repeat(64),releaseSha='e'.repeat(40);
const calendarGuard={writeAuthorized:false,globalAuthority:false},calendarCapability='NATIONAL_CALENDAR_READ_ONLY_V1';
const flags={capability:'OWN_NATIONAL_STAGE_ADMIN_V1',stageCreationAuthorized:false,publishAuthorized:false,financialAuthority:false,globalAuthority:false};
const preparation={calendarOperationId:calendarId,calendarReceiptDigest:calendarDigest,countryCode:'KZ',seriesCode:'USD_KZ',draftRevision:scope.draftRevision,policyDigest:nationalPolicy};
const roles=[{role:'PARTNER',label:'Партнёр',permissions:['Управление этапами своей страны']},{role:'JUDGE',label:'Судья',permissions:['Первичный ввод результатов']}],countries=[{countryCode:'KZ',countryName:'Казахстан',seriesCode:'USD_KZ',seriesName:'USD Казахстан',enabled:true}];
const season={id:'season-kz',year:2027,name:'Казахстан 2027',status:'ACTIVE',isActive:true};
const hold={status:'STALE_HOLD',operationId:holdId,userId:target.id,generation:1,previousOperationId:null,previousReceiptDigest:null,...scope,policyDigest:readPolicyDigest,receiptDigest:holdDigest,createdAt:'2026-12-30T21:40:00.000Z',observedSessionCount:2,observedFamilyCount:1,sessionObservationDigest:'a'.repeat(64),replayed:false,blocker:'EFFECTIVE_ACTIVATION_NOT_INSTALLED',preparationCandidate:null,activationAuthorized:false,readAuthorized:false,writeAuthorized:false,sessionRevocationPerformed:false};
const calendarReceipt={...scope,holdOperationId:holdId,holdReceiptDigest:holdDigest,readPolicyDigest,status:'ACTIVE_READ_ONLY',operationId:calendarId,generation:1,previousOperationId:null,previousReceiptDigest:null,activationReleaseSha:releaseSha,receiptDigest:calendarDigest,createdAt:'2026-12-30T21:41:00.000Z',revokedSessionCount:2,replayed:false,capability:calendarCapability,...calendarGuard,preparation:null,releaseEnabled:true,currentReadAuthority:'ELIGIBLE'};
function common(p,json){
 if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
 if(p==='/market/status')return json({enabled:false});
 if(p==='/admin/inbox/summary')return json({unread:0});
 return null;
}
async function context(width){const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});return ctx;}
function receipt(kind,operationId,previous=null){return {...flags,...preparation,status:kind,userId:target.id,operationId,generation:previous?previous.generation+1:1,previousOperationId:previous?.operationId??null,previousReceiptDigest:previous?.receiptDigest??null,activationReleaseSha:releaseSha,receiptDigest:(previous?'2':'1').repeat(64),revokedSessionCount:2,replayed:false,currentAuthority:'NOT_EVALUATED',preparation:null}}
const oldFlags={...flags,capability:'OWN_NATIONAL_EVENT_PROPOSAL_DRAFT_V1'};
function oldReceipt(kind,operationId,previous=null){return {...oldFlags,...preparation,status:kind,userId:target.id,operationId,generation:previous?2:1,previousOperationId:previous?.operationId??null,previousReceiptDigest:previous?.receiptDigest??null,activationReleaseSha:releaseSha,receiptDigest:(previous?'5':'4').repeat(64),revokedSessionCount:2,replayed:false,currentDraftAuthority:'NOT_EVALUATED'}}
async function testAdmin(width){
 const ctx=await context(width),writes=[],requests=[],errors=[],unexpected=[];
 let head=enabled?null:receipt('ACTIVE_COUNTRY_ADMIN',uid(6)),legacy=oldReceipt('ACTIVE_DRAFT_ONLY',uid(7)),releaseEnabled=enabled,lose=enabled;
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:admin});if(p==='/auth/me')return json(admin);
  if(p==='/auth/admin/users')return json([{...target,regionalStaffDraft:{role:'PARTNER',countryCode:'KZ',seriesCode:'USD_KZ',stageId:null,series:{code:'USD_KZ',kind:'NATIONAL',countryCode:'KZ',country:{code:'KZ',name:'Казахстан'}}}}]);
  if(p==='/auth/admin/roles')return json([]);
  if(p===base&&m==='GET')return json({version:1,capability:'REGIONAL_STAFF_DRAFT_ONLY',activationAuthorized:false,userId:target.id,editable:false,roles,countries,assignment:{role:'PARTNER',countryCode:'KZ',seriesCode:'USD_KZ',stageId:null,revision:scope.draftRevision}});
  if(p===holdPath&&m==='GET')return json(hold);
  if(p===calendarAuthorityPath&&m==='GET')return json(calendarReceipt);
  if(p===base+'/inspection-create-authority'&&m==='GET')return json({status:'NONE',preparation:null,releaseEnabled:false,globalAuthority:false,resultWriteAuthorized:false});
  if(p===historicalAuthorityPath){
   if(m==='GET')return json({...legacy,releaseEnabled:false,preparation:null});
   assert.equal(m,'POST');const body=r.request().postDataJSON();assert.equal(body.kind,'REVOKED_DRAFT_ONLY');
   legacy=oldReceipt(body.kind,body.operationId,legacy);return json({...legacy,releaseEnabled:false});
  }
  if(p===authorityPath){
   requests.push(m);assert.equal(u.search,'');
   if(m==='GET')return json(head?{...head,releaseEnabled,currentAuthority:head.status==='REVOKED_COUNTRY_ADMIN'?'REVOKED':releaseEnabled?'ELIGIBLE':'DISABLED',stageCreationAuthorized:head.status==='ACTIVE_COUNTRY_ADMIN'&&releaseEnabled}:{...flags,status:'NONE',userId:target.id,releaseEnabled,preparation:releaseEnabled?preparation:null,currentAuthority:'NOT_EVALUATED'});
   assert.equal(m,'POST');const body=r.request().postDataJSON();writes.push(body);assert.ok(uuid.test(body.operationId));
   const grant=body.kind==='ACTIVE_COUNTRY_ADMIN';assert.ok(grant?enabled&&releaseEnabled&&head===null:body.kind==='REVOKED_COUNTRY_ADMIN'&&head?.status==='ACTIVE_COUNTRY_ADMIN');
   assert.deepEqual(body,{kind:body.kind,operationId:body.operationId,expectedGeneration:grant?0:1,previousOperationId:head?.operationId??null,previousReceiptDigest:head?.receiptDigest??null,calendarOperationId:calendarId,calendarReceiptDigest:calendarDigest,draftRevision:scope.draftRevision,policyDigest:nationalPolicy});
   head=receipt(body.kind,body.operationId,head);if(lose){lose=false;return json({message:'Lost after commit'},500)}
   return json({...head,releaseEnabled});
  }
  if(m!=='GET'){unexpected.push([m,p]);return r.abort()}return common(p,json)??json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto(origin+'/admin/users');
  await page.getByRole('button',{name:'Региональная роль и страна '+target.email,exact:true}).click();
  const panel=page.getByRole('region',{name:'Полномочие управления национальными этапами'});
  await panel.waitFor();await page.getByRole('region',{name:'Полномочие создания инспекции автомобиля'}).waitFor({state:'hidden'});
  const historical=page.getByRole('region',{name:'Полномочие черновиков мероприятий'});
  await historical.waitFor();assert.equal(await historical.getByRole('button',{name:'Разрешить собственные предложения'}).count(),0);
  assert.equal(await historical.getByRole('button',{name:'Отозвать право на предложения'}).count(),1);
  if(enabled){
   const grant=panel.getByRole('button',{name:'Разрешить управление этапами'});await grant.click();assert.equal(writes.length,0);
   assert.match(await panel.innerText(),/без согласования/);
   if(width===390||width===1440)await panel.screenshot({path:join(out,width+'-partner-grant.png')});
   const before=requests.length;await panel.getByRole('button',{name:'Подтвердить выдачу и завершение сеансов'}).click();
   await panel.getByText('Право управления национальными этапами записано. Пользователю необходимо войти заново.',{exact:true}).waitFor();assert.deepEqual(requests.slice(before),['POST','GET']);assert.equal(writes.length,1);
   releaseEnabled=false;await panel.getByRole('button',{name:'Сверить полномочие'}).click();
  }
  await panel.getByText('Выпуск отключён',{exact:true}).waitFor();
  const revoke=panel.getByRole('button',{name:'Отозвать право управления этапами'});await revoke.click();const before=writes.length;
  assert.match(await panel.innerText(),/созданные этапы и история сохранятся/);
  await panel.getByRole('button',{name:'Подтвердить отзыв и завершение сеансов'}).click();await panel.getByText('Отзыв записан. Прежние сеансы пользователя завершены.',{exact:true}).waitFor();
  assert.equal(writes.length,before+1);assert.equal(await panel.getByRole('button',{name:'Разрешить управление этапами'}).count(),0);
  if(width===390){await historical.getByRole('button',{name:'Отозвать право на предложения'}).click();await historical.getByRole('button',{name:'Подтвердить отзыв и завершение сеансов'}).click();await historical.getByText('Отзыв записан. Прежние сеансы пользователя завершены.',{exact:true}).waitFor();assert.equal(legacy.status,'REVOKED_DRAFT_ONLY');assert.equal(await historical.getByRole('button',{name:'Разрешить собственные предложения'}).count(),0);}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 }finally{await ctx.close()}
}
const row=(values={})=>({id:uid(20),seasonId:season.id,stageNumber:1,name:'Весенний этап',city:'Астана',calendarDate:'2027-05-10',revision:'2026-12-30T12:00:00.000Z',status:'DRAFT',editable:true,...values});
async function testRecipient(width){
 const ctx=await context(width),reads=[],writes=[],errors=[],unexpected=[];let items=[row(),row({id:uid(21),stageNumber:2,name:'Кубок Алматы',city:'Алматы',status:'PUBLISHED',editable:false})],deny=false,lose=true;
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:target});if(p==='/auth/me')return json(target);if(p==='/participants/me')return json({participant:null});
  if(p.startsWith('/competition-contexts/regional-staff/judge/')||p===oldPath||p.startsWith(oldPath+'/')||p.startsWith('/entry-fees/admin/')||p.startsWith('/competition-contexts/admin/')){unexpected.push([m,p]);return json({message:'Forbidden'},403);}
  if(p===calendarPath)return json({capability:calendarCapability,role:'PARTNER',countryCode:'KZ',seriesCode:'USD_KZ',stageId:null,readAuthorized:true,...calendarGuard,stages:[]});
  if(p===stagePath||p.startsWith(stagePath+'/')){
   assert.equal(u.search,'');if(m==='GET'){reads.push(p);if(deny)return json({message:'Forbidden'},403);return p===stagePath?json({capability:flags.capability,globalAuthority:false,publishAuthorized:false,countryCode:'KZ',seriesCode:'USD_KZ',seasons:[season],stages:items,limit:500}):json(items.find(x=>p.endsWith('/'+x.id))??{message:'missing'},items.some(x=>p.endsWith('/'+x.id))?200:404)}
   const body=r.request().postDataJSON();writes.push([m,p,body]);assert.ok(uuid.test(body.operationId));assert.ok(!('ownerId' in body)&&!('countryCode' in body)&&!('seriesCode' in body));
   if(m==='POST'){assert.deepEqual(body,{operationId:body.operationId,seasonId:season.id,name:'Летний этап',city:'Астана',calendarDate:'2027-07-01'});const saved=row({id:uid(30),stageNumber:3,revision:'2026-12-30T12:01:00.000Z',name:body.name,city:body.city,calendarDate:body.calendarDate});items=[...items,saved];if(lose){lose=false;return json({message:'Lost after commit'},500)}return json({...saved,operationId:body.operationId,replayed:false})}
   assert.equal(m,'PATCH');const prior=items.find(x=>p.endsWith('/'+x.id));assert.ok(prior);assert.deepEqual(body,{operationId:body.operationId,expectedRevision:prior.revision,name:'Летний этап 2',city:prior.city,calendarDate:prior.calendarDate});const saved={...prior,name:body.name,revision:'2026-12-30T12:02:00.000Z'};items=items.map(x=>x.id===saved.id?saved:x);return json({...saved,operationId:body.operationId,replayed:false});
  }
  if(m!=='GET'){unexpected.push([m,p]);return r.abort()}return common(p,json)??json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
  if(enabled){
   await page.goto(origin+'/participant');await page.getByRole('link',{name:'Открыть региональный календарь'}).click();
   await page.getByRole('link',{name:'Открыть управление этапами'}).click();
  }else{
   await page.goto(origin+workspace);await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();await assertPartnerAdminLayout(page);
   await page.goto(origin+oldWorkspace);await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();await assertPartnerAdminLayout(page);
   assert.equal(reads.length,0);assert.equal(writes.length,0);assert.deepEqual(unexpected,[]);return;
  }
  const main=page.getByRole('main'),list=main.getByRole('region',{name:'Национальные этапы'});
  await list.getByRole('heading',{name:'1. Весенний этап'}).waitFor();await assertPartnerAdminLayout(page);
  if(width<=430)assert.ok(await list.getByRole('heading',{name:'1. Весенний этап'}).evaluate(el=>el.getBoundingClientRect().top)<680,'First direct stage must be visible above mobile fold');
  assert.doesNotMatch(await main.innerText(),/USD_KZ|season-kz|00112233|synthetic-partner/);
  assert.equal(await list.locator('.partner-draft-row').filter({hasText:'Кубок Алматы'}).getByRole('button',{name:'Редактировать'}).count(),0);
  assert.equal(await list.getByRole('button',{name:'Опубликовать'}).count(),0);
  if(width===390||width===1440)await page.screenshot({path:join(out,width+'-partner-list.png'),fullPage:true});
  await list.getByRole('button',{name:'Создать этап'}).click();const form=main.getByRole('form',{name:'Новый этап'});
  await form.getByRole('combobox',{name:'Сезон',exact:true}).selectOption(season.id);await form.getByLabel('Название',{exact:true}).fill('Летний этап');await form.getByLabel('Город (необязательно)').fill('Астана');await form.getByLabel('Дата проведения').fill('2027-07-01');
  if(width===390||width===1440)await form.screenshot({path:join(out,width+'-partner-create.png')});
  await form.getByRole('button',{name:'Сохранить этап'}).click();await list.getByRole('button',{name:'Проверил список, продолжить'}).waitFor();assert.equal(writes.length,1);
  assert.equal(await list.getByRole('button',{name:'Создать этап'}).isDisabled(),true);
  await list.getByRole('button',{name:'Проверил список, продолжить'}).click();
  const item=list.locator('.partner-draft-row').filter({hasText:'Летний этап'});await item.getByRole('button',{name:'Редактировать'}).click();
  const edit=main.getByRole('form',{name:'Редактирование этапа'});await edit.getByLabel('Название',{exact:true}).fill('Летний этап 2');assert.equal(await edit.locator('select').count(),0);
  await edit.getByRole('button',{name:'Сохранить этап'}).click();await list.getByText('Этап сохранён. Запись подтверждена сервером.',{exact:true}).waitFor();await list.getByRole('heading',{name:'3. Летний этап 2'}).waitFor();assert.equal(writes.length,2);
  if(width===390){
   deny=true;await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));assert.equal(await main.getByText('3. Летний этап 2',{exact:true}).count(),0);
   await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await main.getByRole('heading',{name:'Доступ не подтверждён'}).waitFor();assert.equal(await main.getByText('3. Летний этап 2',{exact:true}).count(),0);
   const before=reads.length;await page.goto(origin+workspace+'?seriesCode=RU');await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();assert.equal(reads.length,before);
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 }finally{await ctx.close()}
}
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await testAdmin(width);await testRecipient(width);console.log(engine,width,enabled?'gated':'normal','direct national stage admin, grant/revoke, exact CAS, lost response, history, scope & no global write PASS')}}finally{await browser.close();await new Promise(r=>server.close(r))}
