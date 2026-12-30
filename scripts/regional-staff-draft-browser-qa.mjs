import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-regional-staff-draft-qa');await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit';
let browser;
const admin={id:'synthetic-admin',email:'qa@example.invalid',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',emailVerifiedAt:'2026-01-01'};
const target={id:'synthetic-target',email:'regional@example.invalid',role:'PARTICIPANT',sportAuthorityMode:'LEGACY_RU',isActive:true,emailVerifiedAt:'2026-01-01',createdAt:'2026-01-01T10:00:00Z',customRoleId:null,customRole:null};
const roles=[{role:'PARTNER',label:'Партнёр',permissions:['Сезоны и этапы своей страны','Подготовка черновиков этапов','Спортивная статистика своей страны']},{role:'JUDGE',label:'Судья',permissions:['Этапы в назначенной стране или конкретный этап','Регистрация и номера на этапе','Проведение инспекции','Первичный ввод результатов']}];
const countries=[{countryCode:'RU',countryName:'Россия',seriesCode:'RU',seriesName:'USD Россия',enabled:true},{countryCode:'BY',countryName:'Беларусь',seriesCode:'USD_BY',seriesName:'USD Беларусь',enabled:false}];
const path='/competition-contexts/admin/regional-staff/users/'+target.id;
const holdPath=path+'/activation-hold';
const holdGuard={activationAuthorized:false,readAuthorized:false,writeAuthorized:false,sessionRevocationPerformed:false};
const policyDigest='b'.repeat(64),observationDigest='c'.repeat(64);
const operationUuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

const series=code=>({code,kind:'NATIONAL',countryCode:code==='RU'?'RU':'BY'});
const season=code=>({id:code+'-2027',year:2027,name:code==='RU'?'Сезон России':'Сезон Беларуси',status:'DRAFT',isActive:false,seriesCode:code,stageCount:1});
const stage=code=>({id:code+'-stage',seasonId:season(code).id,seriesCode:code,stageNumber:1,name:code==='RU'?'Тестовый этап России':'Тестовый этап Беларуси',city:'Москва',date:'2027-06-05T12:00:00.000Z',hostCountryCode:'RU',status:'DRAFT',registrationOpen:false,kind:'REGULAR',isActiveFinal:false,schedule:null});
const rev=i=>'00112233-4455-4677-8899-aabbccddee'+String(i).padStart(2,'0');
async function capturePanel(page,panel,file){
 const original=page.viewportSize(),height=await panel.evaluate(el=>Math.ceil(el.getBoundingClientRect().height));
 // A long form is captured at the same responsive width with sufficient
 // viewport height to keep the sticky admin header from covering its title.
 if(original&&height+160>original.height)await page.setViewportSize({width:original.width,height:height+160});
 try{await panel.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await panel.screenshot({path:file});}
 finally{if(original&&page.viewportSize()?.height!==original.height)await page.setViewportSize(original);}
}
async function testWidth(width){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 const writes=[],holdWrites=[],errors=[],reads=[];let assignment=null,revision=0,mode='ok',delay=width===390,editable=true,registryEnabled=false,holdMode='disabled',holdHead=null,holdStale=false;
 const currentCountries=()=>countries.map(c=>c.countryCode==='BY'&&registryEnabled?{...c,enabled:true}:c);
 const currentSeason=code=>({...season(code),status:code==='USD_BY'&&registryEnabled?'ACTIVE':'DRAFT',isActive:code==='USD_BY'&&registryEnabled});
 const currentStage=code=>({...stage(code),status:code==='USD_BY'&&registryEnabled?'PUBLISHED':'DRAFT',hostCountryCode:code==='USD_BY'&&registryEnabled?'BY':'RU'});
 const projection=()=>({version:1,capability:'REGIONAL_STAFF_DRAFT_ONLY',activationAuthorized:false,userId:target.id,editable,roles,countries:currentCountries(),assignment});
 function candidate(){
  if(!registryEnabled||!assignment)return null;
  const c=currentCountries().find(row=>row.countryCode===assignment.countryCode&&row.seriesCode===assignment.seriesCode);
  if(!c?.enabled)return null;
  if(assignment.stageId!==null){const st=currentStage(assignment.seriesCode),se=currentSeason(assignment.seriesCode);if(assignment.role!=='JUDGE'||st.id!==assignment.stageId||st.status!=='PUBLISHED'||st.hostCountryCode!==assignment.countryCode||se.status!=='ACTIVE'||!se.isActive)return null;}
  return {role:assignment.role,countryCode:assignment.countryCode,seriesCode:assignment.seriesCode,stageId:assignment.stageId,draftRevision:assignment.revision,policyDigest};
 }
 const scopeOf=receipt=>({role:receipt.role,countryCode:receipt.countryCode,seriesCode:receipt.seriesCode,stageId:receipt.stageId,draftRevision:receipt.draftRevision,policyDigest:receipt.policyDigest});
 const holdProjection=()=>holdHead?{...holdHead,status:holdStale&&holdHead.status==='PREPARED_HOLD'?'STALE_HOLD':holdHead.status,preparationCandidate:holdHead.status==='CANCELLED_HOLD'?candidate():null}:{status:'NONE',preparationCandidate:candidate(),...holdGuard};

 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,method=r.request().method();
  if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();
  if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  reads.push([method,p]);const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:admin});
  if(p==='/auth/me')return json(admin);
  if(p==='/auth/admin/users'){const c=assignment&&countries.find(x=>x.countryCode===assignment.countryCode);return json([{...target,regionalStaffDraft:assignment&&c?{role:assignment.role,countryCode:assignment.countryCode,seriesCode:assignment.seriesCode,stageId:assignment.stageId,series:{code:c.seriesCode,kind:'NATIONAL',countryCode:c.countryCode,country:{code:c.countryCode,name:c.countryName}},stage:assignment.stageId?{id:assignment.stageId,isDeleted:false,status:currentStage(c.seriesCode).status,season:{seriesCode:c.seriesCode}}:null}:null}]);}
  if(p==='/auth/admin/roles')return json([]);
  if(p===path&&method==='GET')return json(projection());
  if(p===path+'/calendar-authority')return json({message:'Not found'},404);
  if(p===holdPath){
   assert.equal(u.search,'');
   if(holdMode==='disabled')return json({code:'REGIONAL_STAFF_DURABLE_HOLD_DISABLED',message:'Подготовка отключена'},503);
   if(holdMode==='unavailable')return json({message:'Temporary backend issue'},503);
   if(method==='GET')return json(holdProjection());
   assert.equal(method,'POST');
   const body=r.request().postDataJSON();holdWrites.push(body);
   assert.ok(operationUuid.test(body.operationId));assert.ok(!holdWrites.slice(0,-1).some(old=>old.operationId===body.operationId));
   const previous=holdHead,kind=body.kind;
   assert.ok(kind==='PREPARED_HOLD'||kind==='CANCELLED_HOLD');
   assert.equal(body.expectedGeneration,previous?.generation??0);
   assert.equal(body.previousOperationId,previous?.operationId??null);assert.equal(body.previousReceiptDigest,previous?.receiptDigest??null);
   const exact=kind==='PREPARED_HOLD'?candidate():scopeOf(previous);
   assert.ok(exact);assert.deepEqual(body,{kind,operationId:body.operationId,expectedGeneration:previous?.generation??0,previousOperationId:previous?.operationId??null,previousReceiptDigest:previous?.receiptDigest??null,...exact});
   if(kind==='CANCELLED_HOLD')assert.equal(previous.status,'PREPARED_HOLD');
   holdHead={status:kind,preparationCandidate:null,operationId:body.operationId,userId:target.id,generation:body.expectedGeneration+1,previousOperationId:body.previousOperationId,previousReceiptDigest:body.previousReceiptDigest,...exact,receiptDigest:(kind==='PREPARED_HOLD'?'a':'d').repeat(64),createdAt:'2026-12-30T21:40:00.000Z',observedSessionCount:2,observedFamilyCount:1,sessionObservationDigest:observationDigest,replayed:false,blocker:'EFFECTIVE_ACTIVATION_NOT_INSTALLED',...holdGuard};
   holdStale=false;
   // Commit first, then lose the first response. Only authoritative GET can
   // establish the durable head; a second POST fails the generation assertion.
   if(holdMode==='lost'){holdMode='ok';return json({message:'Synthetic response lost after commit'},503);}
   return json(holdHead);
  }

  if(p===path&&method==='PUT'){
   const body=r.request().postDataJSON();writes.push({method,path:p,body});
   assert.equal(body.expectedRevision,assignment?.revision??null);
   if(mode==='conflict'){mode='ok';return json({message:'changed'},409)}
   assignment={role:body.role,countryCode:body.countryCode,seriesCode:countries.find(x=>x.countryCode===body.countryCode).seriesCode,stageId:body.stageId,revision:rev(++revision)};
   if(mode==='lost'){mode='ok';return json({message:'network error'},503)}
   return json(projection());
  }
  if(p===path+'/withdraw'&&method==='POST'){
   const body=r.request().postDataJSON();writes.push({method,path:p,body});assert.deepEqual(body,{expectedRevision:assignment?.revision});assignment=null;return json(projection());
  }
  if(p===base('/seasons/catalog')){const code=u.searchParams.get('seriesCode');assert.ok(['RU','USD_BY'].includes(code));return json({version:1,capability:'READ_ONLY_SEASON_CATALOG',readOnly:true,series:series(code),items:[currentSeason(code)],pagination:{page:1,limit:30,total:1,pages:1}})}
  if(p===base('/stages/catalog')){const code=u.searchParams.get('seriesCode');assert.equal(u.searchParams.get('seasonId'),season(code).id);assert.equal(u.searchParams.get('page'),'1');if(code==='USD_BY'&&delay){delay=false;await new Promise(resolve=>setTimeout(resolve,300))}return json({version:1,capability:'READ_ONLY_STAGE_CATALOG',readOnly:true,series:series(code),season:currentSeason(code),items:[currentStage(code)],pagination:{page:1,limit:30,total:1,pages:1}})}
  if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
  if(p==='/market/status')return json({enabled:false});
  if(p==='/admin/inbox/summary')return json({unread:0});
  if(method!=='GET')return r.abort();return json([]);
 });
 const page=await ctx.newPage();page.on('pageerror',error=>errors.push(String(error)));await page.goto(origin+'/admin/users');
 const disabledHold=page.waitForResponse(r=>new URL(r.url()).pathname===holdPath&&r.request().method()==='GET');
 await page.getByRole('button',{name:'Региональная роль и страна '+target.email,exact:true}).click();const panel=page.getByRole('region',{name:'Региональное назначение'});
 const hold=panel.getByRole('region',{name:'Журнал подготовки регионального назначения'});
 assert.equal((await disabledHold).status(),503);assert.equal(await hold.count(),0);assert.equal(holdWrites.length,0);

 const role=panel.getByLabel('Региональная роль'),country=panel.getByLabel('Страна назначения'),save=panel.getByRole('button',{name:'Сохранить черновик'});
 try{await role.selectOption('PARTNER',{timeout:12000});}catch(error){console.error('Regional panel state',await page.locator('body').innerText(),JSON.stringify(reads),JSON.stringify(errors));await page.screenshot({path:join(out,width+'-initial-failed.png'),fullPage:true});throw error;}await country.selectOption('BY');
 assert.ok(await panel.locator('legend').evaluate(el=>el.getBoundingClientRect().width<=1&&el.getBoundingClientRect().height<=1),'screen-reader fieldset legend must not repeat visible heading');
 assert.match(await panel.innerText(),/Страна отключена/);assert.match(await panel.innerText(),/не выдаёт права/);
 assert.equal(await panel.getByLabel('Охват судейства').count(),0);
 if(width===390||width===1440)await capturePanel(page,panel,join(out,width+'-partner.png'));
 await save.click();await panel.getByText('Черновик сохранён. Действующие права не изменены.',{exact:true}).waitFor();
 assert.deepEqual(writes[0].body,{expectedRevision:null,role:'PARTNER',countryCode:'BY',stageId:null});
 await role.selectOption('JUDGE');assert.equal(await panel.getByLabel('Охват судейства').inputValue(),'');
 assert.equal(await save.isDisabled(),true);await panel.getByLabel('Охват судейства').selectOption('stage');
 await panel.getByLabel('Сезон',{exact:true}).selectOption('USD_BY-2027');
 if(width===390){
  const first=page.waitForResponse(r=>r.url().includes('/admin/stages/catalog?seriesCode=USD_BY'));
  await country.selectOption('RU');assert.equal(await panel.getByLabel('Охват судейства').inputValue(),'');assert.equal(await save.isDisabled(),true);
  await first;assert.equal(await panel.getByLabel('Этап',{exact:true}).count(),0);
  await country.selectOption('BY');await panel.getByLabel('Охват судейства').selectOption('stage');await panel.getByLabel('Сезон',{exact:true}).selectOption('USD_BY-2027');
 }
 await panel.getByLabel('Этап',{exact:true}).selectOption('USD_BY-stage');
 assert.equal(await save.isEnabled(),true);
 if(width===390||width===1440)await capturePanel(page,panel,join(out,width+'-judge.png'));
 if(width===390){mode='conflict';await save.click();await panel.getByText(/Назначение изменилось или заблокировано/).waitFor();assert.equal(await save.isDisabled(),true);await panel.getByRole('button',{name:'Сверить с сервером'}).click();await role.selectOption('JUDGE');await panel.getByLabel('Охват судейства').selectOption('stage');await panel.getByLabel('Сезон',{exact:true}).selectOption('USD_BY-2027');await panel.getByLabel('Этап',{exact:true}).selectOption('USD_BY-stage');mode='lost';}
 await save.click();
 if(width===390){await panel.getByText(/Сохранение не подтверждено/).waitFor();assert.equal(await save.isDisabled(),true);await panel.getByRole('button',{name:'Сверить с сервером'}).click();}
 await panel.getByText(/Только этап · ID:/).waitFor();assert.match(await panel.innerText(),/USD_BY-stage/);
 assert.equal(writes.length,width===390?3:2);assert.deepEqual(writes.at(-1).body,{expectedRevision:rev(1),role:'JUDGE',countryCode:'BY',stageId:'USD_BY-stage'});
 assert.equal(await save.isDisabled(),true);assert.equal(await panel.getByLabel('Охват судейства').inputValue(),'stage');
 // Explicitly reopen after the fixture's independent operator gate and
 // national registry/selected stage become eligible. The real UI never
 // activates anything; this synthetic evidence only permits a HOLD receipt.
 async function reopen(){
  await page.getByRole('button',{name:'Назад',exact:true}).click();
  await page.getByRole('button',{name:'Региональная роль и страна '+target.email,exact:true}).click();
 }
 registryEnabled=true;holdMode=width===390?'unavailable':'ok';await reopen();
 if(width===390){
  await hold.getByText('Не удалось подтвердить журнал подготовки. Операции недоступны.',{exact:true}).waitFor();
  assert.equal(await hold.getByRole('button',{name:'Записать подготовку'}).count(),0);
  holdMode='ok';await hold.getByRole('button',{name:'Обновить журнал'}).click();
 }
 await hold.getByText('Подготовка не записана',{exact:true}).waitFor();
 assert.match(await hold.innerText(),/Судья · Беларусь \(BY\)/);assert.match(await hold.innerText(),/USD_BY-stage/);
 assert.equal(await hold.getByRole('button',{name:/активир|выдать права/i}).count(),0);
 await hold.getByRole('button',{name:'Записать подготовку',exact:true}).click();assert.equal(holdWrites.length,0);
 holdMode='lost';const firstPrepareRead=reads.length;
 await hold.getByRole('button',{name:'Подтвердить подготовку',exact:true}).click();
 await hold.getByText('Подготовка записана. Действующие права и сеансы не изменены.',{exact:true}).waitFor();
 assert.equal(holdWrites.length,1);assert.deepEqual(reads.slice(firstPrepareRead).filter(([,p])=>p===holdPath).map(([m])=>m),['POST','GET']);
 assert.deepEqual(holdWrites[0],{kind:'PREPARED_HOLD',operationId:holdWrites[0].operationId,expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,...candidate()});
 assert.match(await hold.innerText(),/Подготовка записана · права не выданы/);assert.match(await hold.innerText(),/Ни один не отозван/);
 assert.equal(await hold.getByRole('button',{name:/активир|выдать права/i}).count(),0);
 assert.ok(await hold.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'hold panel overflow');
 if(width===390||width===1440)await capturePanel(page,hold,join(out,width+'-hold-prepared.png'));
 holdStale=true;await hold.getByRole('button',{name:'Обновить журнал'}).click();await hold.getByText('Подготовка устарела · права не выданы',{exact:true}).waitFor();
 assert.equal(await hold.getByRole('button',{name:'Записать подготовку'}).count(),0);
 if(width===390||width===1440)await capturePanel(page,hold,join(out,width+'-hold-stale.png'));
 await hold.getByRole('button',{name:'Отменить подготовку',exact:true}).click();assert.equal(holdWrites.length,1);
 const firstCancelRead=reads.length;await hold.getByRole('button',{name:'Подтвердить отмену подготовки',exact:true}).click();
 await hold.getByText('Отмена записана. Действующие права и сеансы не изменены.',{exact:true}).waitFor();
 assert.equal(holdWrites.length,2);assert.deepEqual(reads.slice(firstCancelRead).filter(([,p])=>p===holdPath).map(([m])=>m),['POST','GET']);
 assert.deepEqual(holdWrites[1],{kind:'CANCELLED_HOLD',operationId:holdWrites[1].operationId,expectedGeneration:1,previousOperationId:holdWrites[0].operationId,previousReceiptDigest:'a'.repeat(64),...scopeOf(holdHead)});
 assert.match(await hold.innerText(),/Подготовка отменена · права не выданы/);
 assert.equal(await hold.getByRole('button',{name:/активир|выдать права/i}).count(),0);

 if(width===390){await panel.getByRole('button',{name:'Назад',exact:true}).count();editable=false;await page.getByRole('button',{name:'Назад',exact:true}).click();await page.getByText('Судья · Беларусь',{exact:true}).waitFor();await page.getByText('Черновик · Один этап',{exact:true}).waitFor();
  await page.locator('.usd-filter-trigger').click();await page.getByLabel('Фильтр региональной роли').selectOption('JUDGE');await page.getByLabel('Фильтр страны назначения').selectOption('BY');assert.equal(await page.getByRole('row',{name:'Открыть пользователя '+target.email}).count(),1);
  await page.getByLabel('Фильтр региональной роли').selectOption('PARTNER');await page.getByText('Пользователи не найдены.',{exact:false}).first().waitFor();
  await page.getByRole('button',{name:'Сбросить фильтры пользователей'}).first().click();await page.getByRole('button',{name:'Региональная роль и страна '+target.email,exact:true}).click();await panel.getByText(/Новый черновик для этой учётной записи недоступен/).waitFor();assert.equal(await panel.getByLabel('Региональная роль').count(),0)}
 const before=writes.length;await panel.getByRole('button',{name:'Отозвать черновик'}).click();assert.equal(writes.length,before);
 await panel.getByRole('button',{name:'Подтвердить отзыв'}).click();await panel.getByText('Назначение пока не создано.',{exact:true}).waitFor();assert.equal(writes.length,before+1);await hold.getByText('Подготовка отменена · права не выданы',{exact:true}).waitFor();assert.equal(await hold.getByRole('button',{name:'Записать подготовку'}).count(),0);assert.equal(holdWrites.length,2);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.ok(reads.some(([method,p])=>method==='GET'&&p===path));assert.ok(writes.every(row=>row.path===path||row.path===path+'/withdraw'));await ctx.close();console.log(engine,width,'regional partner and judge draft, exact stage, withdraw, durable HOLD prepare/lost-response/stale/cancel PASS');
}
function base(suffix){return '/competition-contexts/admin'+suffix}
async function denyDelegated(){
 const ctx=await browser.newContext({viewport:{width:390,height:840},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});const staff={...admin,role:'PARTICIPANT',id:'staff',customRoleId:'staff-role',customRole:{id:'staff-role',key:'staff',name:'Оператор',permissions:{users:['view']}}};const reads=[];
 await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();reads.push(u.pathname);const json=data=>r.fulfill({json:data});if(u.pathname==='/auth/refresh')return json({accessToken:'synthetic',user:staff});if(u.pathname==='/auth/me')return json(staff);if(u.pathname==='/auth/admin/users')return json([target]);if(u.pathname==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});return json([])});
 const page=await ctx.newPage();await page.goto(origin+'/admin/users?view='+target.id);await page.waitForTimeout(500);assert.equal(await page.getByRole('region',{name:'Региональное назначение'}).count(),0);assert.ok(!reads.some(p=>p.startsWith('/competition-contexts/admin/regional-staff')));await ctx.close();console.log(engine,'delegated users:view has no regional planning UI or read PASS');
}
try{browser=await pw[engine].launch(getBrowserLaunchOptions());for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number))await testWidth(width);await denyDelegated()}finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
