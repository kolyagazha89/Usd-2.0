import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-regional-judge-measurement-authority-qa');
const enabled=process.env.USD_QA_JUDGE_MEASUREMENT_UI==='1';await mkdir(out,{recursive:true});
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
const measurementPath=base+'/measurement-capture-authority',measurementCapability='NATIONAL_STAGE_PRIVATE_MEASUREMENT_CAPTURE_V1',measurementFlags={capability:measurementCapability,pendingMeasurementOnly:true,resultWriteAuthorized:false,recordWriteAuthorized:false,rankingAuthorized:false,publicationAuthorized:false,globalAuthority:false,externalNotificationDelivered:false};
const calendarReceipt={...prepared,status:'ACTIVE_READ_ONLY',operationId:historicalId,generation:1,previousOperationId:null,previousReceiptDigest:null,activationReleaseSha:'e'.repeat(40),receiptDigest:'f'.repeat(64),createdAt:'2026-12-30T21:40:00.000Z',revokedSessionCount:2,replayed:false,capability,preparation:null,currentReadAuthority:'ELIGIBLE',releaseEnabled:true,...guard};
const inspectionOperationId='00112233-4455-4677-8899-aabbccddee04',inspectionReceiptDigest='7'.repeat(64),inspectionGuard={globalAuthority:false,resultWriteAuthorized:false};
const inspectionReceipt={countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageId:scope.stageId,draftRevision:revision,calendarOperationId:historicalId,calendarReceiptDigest:calendarReceipt.receiptDigest,policyDigest:'5'.repeat(64),activationReleaseSha:'6'.repeat(40),status:'ACTIVE_INSPECTION_CREATE',operationId:inspectionOperationId,generation:1,previousOperationId:null,previousReceiptDigest:null,receiptDigest:inspectionReceiptDigest,createdAt:'2026-12-30T21:41:00.000Z',revokedSessionCount:2,replayed:false,capability:'NATIONAL_STAGE_VEHICLE_INSPECTION_CREATE_V1',...inspectionGuard,releaseEnabled:true,currentInspectionAuthority:'ELIGIBLE',preparation:null};
const measurementPreparation={countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageId:scope.stageId,draftRevision:revision,inspectionOperationId,inspectionReceiptDigest,policyDigest:'9'.repeat(64),activationReleaseSha:'a'.repeat(40)};
function measurementReceipt(kind,operationId,prev=null){return {...measurementPreparation,status:kind,userId:target.id,operationId,generation:prev?2:1,previousOperationId:prev?.operationId??null,previousReceiptDigest:prev?.receiptDigest??null,receiptDigest:(prev?'2':'1').repeat(64),createdAt:'2026-12-30T21:42:00.000Z',revokedSessionCount:2,replayed:false,...measurementFlags}}
async function testMeasurementAdmin(width){
 const ctx=await context(width),requests=[],writes=[],unexpectedWrites=[],errors=[];let releaseEnabled=false,hasPreparation=false,mode='ok',current=null;
 const project=()=>current?{...current,preparation:null,releaseEnabled}:{status:'NONE',preparation:releaseEnabled&&hasPreparation?measurementPreparation:null,releaseEnabled,...measurementFlags};
 const hold={status:'STALE_HOLD',operationId:holdId,userId:target.id,generation:1,previousOperationId:null,previousReceiptDigest:null,...scope,policyDigest:'c'.repeat(64),receiptDigest:holdDigest,createdAt:'2026-12-30T21:40:00.000Z',observedSessionCount:2,observedFamilyCount:1,sessionObservationDigest:'d'.repeat(64),replayed:false,blocker:'EFFECTIVE_ACTIVATION_NOT_INSTALLED',preparationCandidate:null,activationAuthorized:false,readAuthorized:false,writeAuthorized:false,sessionRevocationPerformed:false};
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,method=r.request().method();if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:admin});if(p==='/auth/me')return json(admin);
  if(p==='/auth/admin/users')return json([{...target,sportAuthorityMode:'SCOPED',regionalStaffDraft:{role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:'stage-by',series:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY',country:{code:'BY',name:'Беларусь'}},stage:{id:'stage-by',isDeleted:false,status:'PUBLISHED',season:{seriesCode:'USD_BY'}}}}]);
  if(p==='/auth/admin/roles')return json([]);
  if(p===base&&method==='GET')return json({version:1,capability:'REGIONAL_STAFF_DRAFT_ONLY',activationAuthorized:false,userId:target.id,editable:false,roles,countries,assignment:{role:scope.role,countryCode:scope.countryCode,seriesCode:scope.seriesCode,stageId:scope.stageId,revision}});
  if(p===holdPath&&method==='GET')return json(hold);if(p===authorityPath&&method==='GET')return json(calendarReceipt);
  if(p===base+'/inspection-create-authority'&&method==='GET')return json(inspectionReceipt);
  if(p===base+'/event-draft-authority'&&method==='GET')return json({capability:'OWN_NATIONAL_EVENT_PROPOSAL_DRAFT_V1',stageCreationAuthorized:false,publishAuthorized:false,financialAuthority:false,globalAuthority:false,status:'NONE',userId:target.id,preparation:null,releaseEnabled:false});
  if(p===measurementPath){assert.equal(u.search,'');requests.push(method);if(mode==='denied')return json({message:'Forbidden'},403);if(method==='GET')return json(project());assert.equal(method,'POST');const body=r.request().postDataJSON();writes.push(body);assert.ok(uuid.test(body.operationId));const activating=body.kind==='ACTIVE_MEASUREMENT_CAPTURE';assert.ok(activating||body.kind==='REVOKED_MEASUREMENT_CAPTURE');if(activating)assert.ok(enabled&&releaseEnabled&&hasPreparation&&current===null);else assert.equal(current?.status,'ACTIVE_MEASUREMENT_CAPTURE');assert.deepEqual(body,{kind:body.kind,operationId:body.operationId,expectedGeneration:activating?0:1,previousOperationId:current?.operationId??null,previousReceiptDigest:current?.receiptDigest??null,inspectionOperationId,inspectionReceiptDigest,policyDigest:measurementPreparation.policyDigest});current=measurementReceipt(body.kind,body.operationId,current);if(mode==='lost'){mode='ok';return json({message:'Synthetic response lost after commit'},503);}return json(current);}
  if(p==='/competition-contexts/admin/seasons/catalog')return json({version:1,capability:'READ_ONLY_SEASON_CATALOG',readOnly:true,series,items:[season],pagination:{page:1,limit:30,total:1,pages:1}});
  if(method!=='GET'){unexpectedWrites.push([method,p]);return r.abort()}return common(p,json)??json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto(origin+'/admin/users');await page.getByRole('button',{name:'Региональная роль и страна '+target.email,exact:true}).click();
  const parent=page.getByRole('region',{name:'Региональное назначение'}),panel=parent.getByRole('region',{name:'Полномочие записи чернового замера'}),refresh=async()=>await panel.getByRole('button',{name:'Обновить допуск'}).click();
  const issue=panel.getByRole('button',{name:'Выдать допуск к замерам'}),revoke=panel.getByRole('button',{name:'Отозвать допуск к замерам'});
  await panel.getByText('Серверный выпуск черновых замеров отключён.',{exact:true}).waitFor();assert.equal(await issue.count(),0);releaseEnabled=true;hasPreparation=true;await refresh();
  if(enabled){await issue.waitFor();await issue.click();assert.equal(writes.length,0);await panel.getByText(/Прежние сеансы судьи будут завершены/).waitFor();if(width===390||width===1440)await capture(page,panel,join(out,width+'-measurement-confirm.png'));mode='lost';const before=requests.length;await panel.getByRole('button',{name:'Подтвердить выдачу допуска и завершение сеансов'}).click();await panel.getByText(/Допуск к черновым замерам записан. Прежние сеансы/).waitFor();assert.deepEqual(requests.slice(before),['POST','GET']);assert.equal(writes.length,1);}
  else{await panel.getByText(/Выдача новых допусков отключена в этой сборке/).waitFor();assert.equal(await issue.count(),0);current=measurementReceipt('ACTIVE_MEASUREMENT_CAPTURE','00112233-4455-4677-8899-aabbccddee05');assert.equal(writes.length,0);}
  releaseEnabled=false;await refresh();await panel.getByText(/Серверный выпуск выключен. Новые замеры недоступны/).waitFor();await revoke.click();await panel.getByText(/Записанные черновики сохраняются/).waitFor();if(width===390||width===1440)await capture(page,panel,join(out,width+'-measurement-revoke.png'));
  const before=requests.length;await panel.getByRole('button',{name:'Подтвердить отзыв допуска и завершение сеансов'}).click();await panel.getByText('Допуск отозван. Прежние сеансы судьи завершены.',{exact:true}).waitFor();assert.deepEqual(requests.slice(before),['POST','GET']);assert.equal(writes.length,enabled?2:1);assert.equal(await issue.count(),0);assert.equal(await revoke.count(),0);
  assert.equal(await parent.getByRole('button',{name:'Отозвать доступ к календарю'}).count(),1);assert.equal(await parent.getByRole('button',{name:'Отозвать допуск к инспекции'}).count(),1);
  if(width===390||width===1440)await capture(page,panel,join(out,width+'-measurement-revoked.png'));
  if(width===390){await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));assert.doesNotMatch(await panel.innerText(),/stage-by|Беларусь/);await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await panel.getByText(/Повторная выдача этой записи недоступна/).waitFor();}
  mode='denied';await refresh();await parent.getByText('Недостаточно прав для региональных назначений.',{exact:true}).waitFor();assert.equal(await panel.count(),0);assert.doesNotMatch(await parent.innerText(),/stage-by|Беларусь/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(unexpectedWrites,[]);
 }finally{await ctx.close()}
}
try{browser=await pw[engine].launch(getBrowserLaunchOptions());for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await testMeasurementAdmin(width);console.log(engine,width,enabled?'gated':'normal','separate real admin judge measurement authority PASS')}}finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
