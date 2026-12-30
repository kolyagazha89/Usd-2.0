import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-regional-judge-inspection-recipient-qa');
const enabled=process.env.USD_QA_JUDGE_INSPECTION_UI==='1';await mkdir(out,{recursive:true});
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
const inspectionBase='/competition-contexts/regional-staff/judge/vehicle-inspections',inspectionCapabilityPath='/competition-contexts/regional-staff/judge/inspection-create-capability',inspectionCapability='NATIONAL_STAGE_VEHICLE_INSPECTION_CREATE_V1',inspectionGuard={globalAuthority:false,resultWriteAuthorized:false};
const own={capability:inspectionCapability,role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by',inspectionCreateCapability:true,requiresExactTarget:true,...inspectionGuard};
const targetSnapshot={capability:inspectionCapability,stageId:'stage-by',registrationId:'synthetic-registration',snapshotOnly:true,...inspectionGuard,canCreate:true,blocker:null,matchedNumber:125,participantNumber:122,car:{brand:'Lada',model:'Vesta'},inspection:null};
async function testInspectionRecipient(width){
 const ctx=await context(width),requests=[],writes=[],unexpectedWrites=[],errors=[];let mode='denied',current=null,role='JUDGE';
 const user={...target,id:'synthetic-judge',email:'judge@example.invalid',sportAuthorityMode:'SCOPED',participantId:null};
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,method=r.request().method();
  if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user});if(p==='/auth/me')return json(user);
  if(p===calendarPath){assert.equal(method,'GET');assert.equal(u.search,'');return json({capability,role,countryCode:'BY',seriesCode:'USD_BY',stageId:role==='JUDGE'?'stage-by':null,readAuthorized:true,...guard,stages:[stage]})}
  if(p.startsWith('/competition-contexts/partner/event-drafts')){if(role==='JUDGE'||method!=='GET')unexpectedWrites.push([method,p]);return json({message:'Forbidden'},403);}
  if(p===inspectionCapabilityPath){assert.equal(method,'GET');assert.equal(u.search,'');requests.push({method,p});return mode==='denied'?json({message:'Forbidden'},403):json(own)}
  if(p===inspectionBase+'/number/125'){
   assert.equal(method,'GET');assert.equal(u.search,'');requests.push({method,p});
   if(mode==='blocked')return json({...targetSnapshot,canCreate:false,blocker:'REGIONAL_JUDGE_CONSENT_REQUIRED',matchedNumber:null,participantNumber:null,car:null,inspection:null});
   if(current)return json({...targetSnapshot,canCreate:false,blocker:'REGIONAL_JUDGE_INSPECTION_ALREADY_EXISTS',inspection:{id:current.inspectionId,status:current.status,checkedAt:current.checkedAt}});
   return json(targetSnapshot);
  }
  if(p===inspectionBase&&method==='POST'){
   assert.equal(u.search,'');requests.push({method,p});const body=r.request().postDataJSON();writes.push(body);assert.ok(uuid.test(body.operationId));assert.deepEqual(body,{operationId:body.operationId,registrationId:'synthetic-registration',status:'FAILED',notes:'Причина отказа'});
   current={capability:inspectionCapability,...inspectionGuard,registrationId:body.registrationId,stageId:'stage-by',inspectionId:'synthetic-inspection',status:body.status,checkedAt:'2026-12-30T21:40:00.000Z',replayed:false,externalNotificationDelivered:false};return json({message:'Synthetic response lost after commit'},503);
  }
  if(p.startsWith(inspectionBase+'/operations/')){assert.equal(method,'GET');assert.equal(u.search,'');requests.push({method,p});assert.equal(p,inspectionBase+'/operations/'+writes.at(-1).operationId);if(mode==='unknown')return json({message:'Synthetic receipt unavailable'},500);return json({status:'COMMITTED',operationId:writes.at(-1).operationId,capability:inspectionCapability,inspection:{...current,replayed:true}});}
  if(method!=='GET'){unexpectedWrites.push([method,p]);return r.abort()}return common(p,json)??json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(origin+workspace);
  const desk=page.getByRole('region',{name:'Первичная инспекция автомобиля'}),calendarRegion=page.getByRole('region',{name:'Региональный календарь (только просмотр)'});
  if(!enabled){
   // Compatible with a normal build (calendar off) or calendar-only build.
   await calendarRegion.waitFor();assert.equal(await desk.count(),0);assert.equal(requests.length,0);return;
  }
  await page.getByText('Назначенный национальный этап',{exact:true}).waitFor();for(let i=0;i<30&&!requests.some(r=>r.p===inspectionCapabilityPath);i++)await page.waitForTimeout(50);
  assert.equal(await desk.count(),0);assert.ok(requests.some(r=>r.p===inspectionCapabilityPath));assert.equal(writes.length,0);
  mode='blocked';await page.reload();await desk.getByRole('heading',{name:'Инспекция автомобиля'}).waitFor();
  await desk.getByLabel('Номер наклейки').fill('125');await desk.getByRole('button',{name:'Найти автомобиль'}).click();await desk.getByText(/Не подтверждены необходимые согласия/).waitFor();assert.doesNotMatch(await desk.innerText(),/Lada|Vesta|ОСНОВНОЙ № 122/);
  mode='ok';await desk.getByRole('button',{name:'Найти автомобиль'}).click();await desk.getByText('Lada Vesta',{exact:true}).waitFor();assert.match(await desk.innerText(),/НАКЛЕЙКА № 125 · ОСНОВНОЙ № 122/);
  await desk.getByRole('radio',{name:'Не допущен'}).check();assert.equal(await desk.getByRole('button',{name:'Проверить и записать'}).isDisabled(),true);await desk.getByRole('textbox',{name:/Комментарий/}).fill('Причина отказа');
  await desk.getByRole('button',{name:'Проверить и записать'}).click();assert.equal(writes.length,0);await desk.getByText(/После создания изменить или удалить инспекцию/).waitFor();if(width===390||width===1440)await capture(page,desk,join(out,width+'-inspection-sticker-confirm.png'));
  mode='unknown';const before=requests.length;await desk.getByRole('button',{name:'Подтвердить запись инспекции'}).click();await desk.getByText('Операция ожидает подтверждения. Новая запись заблокирована.',{exact:true}).waitFor();assert.deepEqual(requests.slice(before).map(r=>r.method),['POST','GET']);assert.equal(writes.length,1);assert.equal(await desk.getByRole('button',{name:'Найти автомобиль'}).isDisabled(),true);
  mode='ok';const got=requests.length;await desk.getByRole('button',{name:'Сверить операцию'}).click();await desk.getByText('Инспекция записана',{exact:true}).waitFor();assert.deepEqual(requests.slice(got).map(r=>r.method),['GET']);assert.equal(writes.length,1);
  if(width===390||width===1440)await capture(page,desk,join(out,width+'-inspection-receipt.png'));
  await desk.getByRole('button',{name:'Найти автомобиль'}).click();await desk.getByText(/Инспекция уже выполнена/).waitFor();assert.equal(await desk.getByRole('button',{name:'Проверить и записать'}).count(),0);
  assert.equal(await page.getByRole('button',{name:/админ-панель|редактировать|регистрация на этап|оплатить|удалить/i}).count(),0);
  mode='denied';await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));assert.doesNotMatch(await page.locator('main').innerText(),/Lada|Vesta|Инспекция уже выполнена/);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await page.getByText('Назначенный национальный этап',{exact:true}).waitFor();await page.waitForTimeout(100);assert.equal(await desk.count(),0);
  const prior=requests.length;role='PARTNER';await page.reload();await page.getByText('Назначенный национальный этап',{exact:true}).waitFor();assert.equal(await desk.count(),0);assert.equal(requests.length,prior);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(unexpectedWrites,[]);assert.deepEqual(errors,[]);
 }finally{await ctx.close();}
}
try{browser=await pw[engine].launch(getBrowserLaunchOptions());for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await testInspectionRecipient(width);console.log(engine,width,enabled?'gated':'normal','actual SCOPED judge inspection recipient PASS')}}finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
