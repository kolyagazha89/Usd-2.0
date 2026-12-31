import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-country-judge-v2-browser'),enabled=process.env.USD_QA_JUDGE_V2==='1';
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://127.0.0.1');
 if(u.pathname==='/usd-maintenance-status'||u.pathname==='/usd-maintenance-ready')return res.writeHead(204,{'X-USD-Maintenance':'idle'}).end();
 const p=resolve(dist,'.'+decodeURIComponent(u.pathname));if(p!==dist&&!p.startsWith(dist+sep))return res.writeHead(403).end();
 const f=p===dist||!extname(p)?join(dist,'index.html'):p;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));
}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'chromium',browser=await pw[engine].launch(getBrowserLaunchOptions());
const uid=n=>'12345678-9abc-4def-8abc-'+String(n).padStart(12,'0'),uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const time='2026-12-31T12:00:00.000Z',release='a'.repeat(40);
const flags={capability:'JUDGE_ASSIGNMENT_CALENDAR_V2',calendarReadAuthorized:false,inspectionAuthorized:false,resultWriteAuthorized:false,globalAuthority:false},judgeFlags={...flags,calendarReadAuthorized:true};
const scope={countryCode:'KZ',seriesCode:'KZ'},by={countryCode:'BY',seriesCode:'USD_BY'};
const base='/competition-contexts/partner/judges',rosterPath=base+'/assignments',ownPath='/competition-contexts/judges/me/assignments',oldCalendar='/competition-contexts/regional-staff/read/calendar';
const partnerPath='/participant/partner-judges',judgePath='/participant/judge-calendar';
const user=(name)=>({id:'synthetic-'+name,email:name+'@example.invalid',role:'PARTICIPANT',sportAuthorityMode:'SCOPED',emailVerifiedAt:time,isActive:true,customRoleId:null,customRole:null,participantId:'profile-'+name});
const partner=user('partner'),judge=user('judge');
const choices=[{id:'stage-kz',seasonId:'season-kz',name:'Кубок Алматы',status:'PUBLISHED'},{id:'draft-kz',seasonId:'season-kz',name:'Осенний этап',status:'DRAFT'}];
const candidate={participantId:'judge-profile',displayName:'Иван Тестовый'};
const row=(values={})=>({...scope,...flags,assignmentId:uid(1),operationId:uid(2),generation:1,receiptDigest:'b'.repeat(64),createdAt:time,replayed:false,seasonId:null,stageId:null,status:'ACTIVE_JUDGE_CALENDAR',participantId:null,displayName:null,stageName:null,editable:true,...values});
const receipt=({participantId,displayName,stageName,editable,...core})=>core;
const assignment=(values={})=>({...scope,...judgeFlags,assignmentId:uid(21),operationId:uid(22),generation:1,receiptDigest:'c'.repeat(64),createdAt:time,replayed:false,seasonId:null,stageId:null,stageName:null,countryName:'Казахстан',status:'ACTIVE_JUDGE_CALENDAR',...values});
const kzAssignment=assignment(),byAssignment=assignment({...by,assignmentId:uid(31),operationId:uid(32),countryName:'Беларусь',stageId:'stage-by',seasonId:'season-by',stageName:'Кубок Минска'});
const calendarRow=(id,seasonId,name,city)=>({id,seasonId,seasonName:'Сезон 2027',year:2027,stageNumber:1,name,city,date:'2027-05-01T00:00:00.000Z',status:'PUBLISHED'});
async function context(width){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 return ctx;
}
function common(p,json,actor){
 if(p==='/auth/refresh')return json({accessToken:'synthetic',user:actor});
 if(p==='/auth/me')return json(actor);
 if(p==='/participants/me')return json({participant:{id:actor.participantId,user:{id:actor.id,email:actor.email},firstName:'Тестовый',lastName:'Участник',isPublic:true}});
 if(p==='/participants/me/publication-consent')return json({participantId:actor.participantId,publicProfileEnabled:true});
 if(p==='/participants/me/historical-final-configuration')return json({required:false});
 if(p==='/site-settings/public'||p==='/site-settings')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},catalogs:{},legal:{},features:{}}});
 if(p==='/auth/legal-consent'||p==='/auth/protocol-consent')return json({legalReady:false});
 if(p==='/auth/newsletter-consent')return json({consent:false});
 if(p==='/market/status')return json({enabled:false});
 return null;
}
const geometry=async page=>{
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.waitForFunction(()=>{const header=document.querySelector('.country-judge-workspace .regional-calendar-header'),main=document.querySelector('.country-judge-workspace main'),intro=document.querySelector('.country-judge-intro'),h=header?.getBoundingClientRect(),m=main?.getBoundingClientRect(),title=intro?.querySelector('h1'),t=title?.getBoundingClientRect();
  if(!h||!m||!t||!title)return false;const hit=document.elementFromPoint(t.left+t.width/2,t.top+t.height/2);
  return document.documentElement.scrollWidth<=innerWidth+1&&h.width>0&&header.scrollWidth<=header.clientWidth+1&&m.top>=h.bottom-1&&t.top>=h.bottom-1&&t.bottom<innerHeight&&!!hit&&intro.contains(hit)&&[...header.children].every(child=>{const r=child.getBoundingClientRect();return r.width>0&&r.left>=h.left-1&&r.right<=h.right+1&&r.top>=h.top-1&&r.bottom<=h.bottom+1})
 },null,{timeout:5000});
};
const saveShot=(page,width,name)=>page.screenshot({path:join(out,engine+'-'+width+'-'+name+'.png'),fullPage:true});
const restore=async(page)=>{await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})))};
async function partnerFlow(width){
 const ctx=await context(width),state={items:[row()],writes:[],reads:0,deny:false,lose:true,errors:[],unexpected:[]};
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
  if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();
  if(!isCandidateApiRequest(u))return r.abort();
  const json=(value,status=200)=>r.fulfill({status,json:value});
  const sorted=()=>state.items.slice().sort((a,b)=>a.assignmentId.localeCompare(b.assignmentId));
  if(p===oldCalendar)return json({capability:'NATIONAL_CALENDAR_READ_ONLY_V1',role:'PARTNER',...scope,stageId:null,readAuthorized:true,writeAuthorized:false,globalAuthority:false,stages:[]});
  if(p==='/competition-contexts/partner/stages')return json({message:'Not enabled'},503);
  if(p===ownPath)return json({message:'Not a judge'},403);
  if(p===rosterPath&&m==='GET'){state.reads++;assert.equal(u.search,'');return state.deny?json({message:'Denied'},403):json({...scope,...flags,items:sorted(),stages:choices,limit:128,nextCursor:null,release})}
  if(p.startsWith(base+'/candidates/'))return p.endsWith('/'+candidate.participantId)?json(candidate):json({message:'Not found'},404);
  if(p===rosterPath&&m==='POST'){
   const body=r.request().postDataJSON();state.writes.push(['grant',body]);assert.match(body.operationId,uuid);
   const prior=state.items.find(item=>item.participantId===candidate.participantId&&item.stageId===choices[0].id);
   assert.deepEqual(body,{operationId:body.operationId,participantId:candidate.participantId,stageId:choices[0].id,expectedGeneration:prior?.generation??0,previousOperationId:prior?.operationId??null,previousReceiptDigest:prior?.receiptDigest??null});
   const saved=row({assignmentId:prior?.assignmentId??body.operationId,operationId:body.operationId,generation:(prior?.generation??0)+1,receiptDigest:'d'.repeat(64),seasonId:choices[0].seasonId,stageId:choices[0].id,participantId:candidate.participantId,displayName:candidate.displayName,stageName:choices[0].name});
   state.items=[...state.items.filter(item=>item!==prior),saved];
   if(state.lose){state.lose=false;return json({message:'Lost after commit'},500)}
   return json(receipt(saved));
  }
  if(p.startsWith(rosterPath+'/')&&p.endsWith('/revoke')&&m==='POST'){
   const id=p.split('/').at(-2),prior=state.items.find(item=>item.assignmentId===id);assert.ok(prior);
   const body=r.request().postDataJSON();state.writes.push(['revoke',body]);assert.deepEqual(body,{operationId:body.operationId,expectedGeneration:prior.generation,previousOperationId:prior.operationId,previousReceiptDigest:prior.receiptDigest});
   const saved={...prior,status:'REVOKED_JUDGE_CALENDAR',operationId:body.operationId,generation:prior.generation+1,receiptDigest:'e'.repeat(64)};
   state.items=state.items.map(item=>item===prior?saved:item);return json(receipt(saved));
  }
  if(m!=='GET'&&p!=='/auth/refresh'){state.unexpected.push([m,p]);return json({message:'Blocked fixture'},400)}
  return common(p,json,partner)??json([]);
 });
 try{
  const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>state.errors.push(e.message));
  if(!enabled){await page.goto(origin+partnerPath);await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();assert.equal(state.reads,0);assert.equal(state.writes.length,0);return}
  if(width===390){await page.goto(origin+'/participant/regional-calendar');await page.getByRole('link',{name:'Открыть команду судей'}).click()}else await page.goto(origin+partnerPath);
  const roster=page.getByRole('region',{name:'Назначения судей'}),form=page.getByRole('region',{name:'Новое назначение судьи'});
  await roster.getByText('Профиль недоступен для просмотра',{exact:true}).waitFor();await geometry(page);
  assert.doesNotMatch(await roster.innerText(),/example\.invalid|12345678|synthetic-/);
  const search=async()=>{await form.getByLabel('Ссылка на профиль или ID').fill('https://usd-russia.ru/participants/'+candidate.participantId);await form.getByRole('button',{name:'Найти участника'}).click();await form.getByText(candidate.displayName,{exact:true}).waitFor();await form.getByRole('combobox',{name:'Область назначения'}).selectOption(choices[0].id)};
  await search();
  if(width===390||width===1440)await saveShot(page,width,'partner-roster');
  await form.getByRole('button',{name:'Назначить судью'}).click();await roster.getByText('Судья назначен. Запись подтверждена сервером.',{exact:true}).waitFor();
  assert.equal(state.writes.length,1);const active=roster.locator('.country-judge-row').filter({hasText:candidate.displayName});
  await active.getByRole('button',{name:'Отозвать',exact:true}).click();await active.getByRole('button',{name:'Отозвать доступ',exact:true}).click();
  await roster.getByText('Доступ отозван. Запись подтверждена сервером.',{exact:true}).waitFor();
  if(width===390){await search();await form.getByRole('button',{name:'Назначить судью'}).click();await roster.getByText('Судья назначен. Запись подтверждена сервером.',{exact:true}).waitFor();assert.equal(state.writes.length,3);assert.equal(state.writes[2][1].expectedGeneration,2)}
  state.deny=true;await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));assert.equal(await roster.count(),0);await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await page.getByRole('heading',{name:'Доступ не подтверждён'}).waitFor();assert.equal(await roster.count(),0);
  assert.deepEqual(state.errors,[]);assert.deepEqual(state.unexpected,[]);
 }finally{await ctx.close()}
}
async function judgeFlow(width){
 const ctx=await context(width),state={assignments:[kzAssignment,byAssignment],reads:0,calendars:[],errors:[],unexpected:[]};
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
  if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();
  if(!isCandidateApiRequest(u))return r.abort();
  const json=(value,status=200)=>r.fulfill({status,json:value});
  if(p===oldCalendar||p.startsWith(base))return json({message:'Denied'},403);
  if(p===ownPath){state.reads++;assert.equal(u.search,'');return json({...judgeFlags,items:state.assignments})}
  if(p.startsWith(ownPath+'/')&&p.endsWith('/calendar')){
   assert.equal(u.search,'');const id=p.split('/').at(-2);state.calendars.push(id);
   const item=state.assignments.find(row=>row.assignmentId===id);if(!item)return json({message:'Not found'},404);
   const stages=item===kzAssignment?[calendarRow('stage-kz','season-kz','Кубок Алматы','Алматы')]:[calendarRow('stage-by','season-by','Кубок Минска','Минск')];
   return json({...judgeFlags,assignmentId:id,countryCode:item.countryCode,seriesCode:item.seriesCode,stageId:item.stageId,stages});
  }
  if(m!=='GET'&&p!=='/auth/refresh'){state.unexpected.push([m,p]);return json({message:'Blocked fixture'},400)}
  return common(p,json,judge)??json([]);
 });
 try{
  const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>state.errors.push(e.message));
  if(!enabled){await page.goto(origin+judgePath);await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();assert.equal(state.reads,0);return}
  if(width===390){await page.goto(origin+'/participant');await page.getByRole('link',{name:'Открыть календарь судьи'}).click()}else await page.goto(origin+judgePath);
  const selector=page.getByRole('region',{name:'Выбор назначения'}),country=selector.getByRole('combobox',{name:'Страна судейства'});
  await country.waitFor();assert.deepEqual(await country.locator('option').evaluateAll(options=>options.map(o=>o.value)),['','KZ','BY']);
  assert.equal(state.calendars.length,0);
  await country.selectOption('KZ');await page.getByRole('heading',{name:'Кубок Алматы'}).waitFor();await geometry(page);
  const daylight=await page.locator('.judge-operational-scope').evaluate(shell=>{
   const main=shell.querySelector('main'),card=main?.querySelector('.participant-section'),header=shell.querySelector('header'),h=header?.getBoundingClientRect(),m=main?.getBoundingClientRect(),c=card?.getBoundingClientRect();
   const number=main?.querySelector('.regional-calendar-stage-number'),detail=main?.querySelector('.regional-calendar-stage time'),selection=main?.querySelector('.country-judge-calendar-selection>p');
   if(!h||!m||!c||!header||!card||!number||!detail||!selection)return false;
   return getComputedStyle(shell).colorScheme==='light'&&getComputedStyle(card).backgroundColor==='rgb(255, 255, 255)'&&getComputedStyle(header).position==='fixed'&&getComputedStyle(number).color==='rgb(20, 35, 56)'&&getComputedStyle(detail).color==='rgb(72, 88, 109)'&&getComputedStyle(selection).color==='rgb(72, 88, 109)'&&m.width<=1181&&c.left>=15&&c.right<=innerWidth-15&&Math.abs(m.left-(innerWidth-m.right))<=2;
  });
  assert.equal(daylight,true,'judge operational daylight layout');
  assert.equal(state.calendars.at(-1),kzAssignment.assignmentId);
  await country.selectOption('BY');await page.getByRole('heading',{name:'Кубок Минска'}).waitFor();assert.equal(await page.getByRole('heading',{name:'Кубок Алматы'}).count(),0);
  assert.equal(state.calendars.at(-1),byAssignment.assignmentId);
  if(width===390||width===1440)await saveShot(page,width,'judge-country-picker');
  state.assignments=[kzAssignment];await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));assert.equal(await selector.count(),0);assert.equal(await page.getByRole('heading',{name:'Кубок Минска'}).count(),0);
  const calendarReads=state.calendars.length;
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await country.waitFor();
  assert.deepEqual(await country.locator('option').evaluateAll(options=>options.map(o=>o.value)),['','KZ']);
  assert.equal(await country.inputValue(),'');assert.equal(state.calendars.length,calendarReads,'revoked selection never auto-falls back');
  assert.equal(await page.getByRole('heading',{name:'Кубок Алматы'}).count(),0);
  const reads=state.reads;await page.goto(origin+judgePath+'?countryCode=RU');await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();assert.equal(state.reads,reads);
  assert.deepEqual(state.errors,[]);assert.deepEqual(state.unexpected,[]);
 }finally{await ctx.close()}
}
try{
 for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await partnerFlow(width);await judgeFlow(width);console.log(engine,width,enabled?'gated':'normal',enabled?'partner roster and judge picker workflows, daylight, revocation PASS':'gate-off routes deny before API reads/writes PASS')}
}finally{await browser.close();await new Promise(r=>server.close(r))}
