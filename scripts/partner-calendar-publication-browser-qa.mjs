import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-partner-calendar-publication-qa'),enabled=process.env.USD_QA_PARTNER_CALENDAR_PUBLISH_UI==='1',zoneEnabled=process.env.USD_QA_PARTNER_CALENDAR_ZONE_POLICY_UI==='1',fixture=process.env.USD_QA_FIXTURE_URL;await mkdir(out,{recursive:true});
const allPartnerGatesOff=process.env.USD_QA_ALL_PARTNER_GATES_OFF==='1';
if(allPartnerGatesOff&&(enabled||fixture||zoneEnabled))throw new Error('Full-normal smoke requires all tested feature gates off and the actual App distribution');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=fixture?null:createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
if(server)await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=fixture?new URL(fixture).origin:'http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch(getBrowserLaunchOptions());
const uid=n=>'00112233-4455-4677-8899-'+String(n).padStart(12,'0');
const target={id:'synthetic-partner',email:'partner@example.invalid',role:'PARTICIPANT',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:'2026-01-01',createdAt:'2026-01-01T10:00:00Z',customRoleId:null,customRole:null,participantId:null};
const admin={id:'synthetic-admin',email:'admin@example.invalid',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',emailVerifiedAt:'2026-01-01',customRoleId:null,customRole:null};
const scope={countryCode:'KZ',seriesCode:'USD_KZ'},calendarPath='/competition-contexts/regional-staff/read/calendar',stagePath='/competition-contexts/partner/stages',stageId='stage-kz',publicationPath=stagePath+'/'+stageId+'/calendar-publication',optionsPath=publicationPath+'/options',zonePath='/competition-contexts/admin/countries/KZ/partner-calendar-zone-policy';
const flags={calendarOnly:true,registrationAuthorized:false,resultsAuthorized:false,financialAuthority:false,globalAuthority:false},policyRevision=uid(1),hash='a'.repeat(64),date='2027-06-05',initialRevision='2026-12-31T08:30:00.001Z',newRevision='2026-12-31T08:30:00.002Z';
const season={id:'season-kz',year:2027,name:'Казахстан 2027',status:'ACTIVE',isActive:true};
const original={id:stageId,seasonId:season.id,stageNumber:1,name:'Открытие сезона',city:'Астана',calendarDate:date,status:'DRAFT',revision:initialRevision,editable:true};
const protectedStage={...original,id:'historic-stage',stageNumber:2,name:'Исторический этап',editable:false};
const zones=['Asia/Almaty','Asia/Aqtobe'];
const localOption=(localTime,offset)=>{const hour=String(Math.abs(offset)).padStart(2,'0'),startsAt=date+'T'+localTime+':00'+(offset>=0?'+':'-')+hour+':00';return {startsAt,utcInstant:new Date(startsAt).toISOString(),utcOffsetSeconds:offset*3600}};
function common(p,json){
 if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
 if(p==='/market/status')return json({enabled:false});
 if(p==='/admin/inbox/summary')return json({unread:0});
 return null;
}
async function context(width){const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',timezoneId:'Europe/Paris',reducedMotion:'reduce',serviceWorkers:'block'});await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});return ctx;}
function routeInfo(r){const u=new URL(r.request().url());if(fixture&&u.origin===origin&&u.pathname.startsWith('/api/'))return {u,p:u.pathname.slice(4),m:r.request().method()};if(u.origin==='https://api.usd-russia.ru')return {u,p:u.pathname,m:r.request().method()};return null;}
async function partner(width){
 const ctx=await context(width),writes=[],queries=[],unexpected=[],errors=[],stageReads=[];let stage={...original},receipt=null,deny=false;
 await ctx.route('**/*',async r=>{
  const info=routeInfo(r);if(!info)return r.continue();const{u,p,m}=info,json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:target});if(p==='/auth/me')return json(target);if(p==='/participants/me')return json({participant:null});
  if(p===calendarPath)return json({capability:'NATIONAL_CALENDAR_READ_ONLY_V1',role:'PARTNER',...scope,stageId:null,readAuthorized:true,writeAuthorized:false,globalAuthority:false,stages:[]});
  if(p===stagePath){stageReads.push(p);assert.equal(m,'GET');return json({capability:'OWN_NATIONAL_STAGE_ADMIN_V1',globalAuthority:false,publishAuthorized:false,...scope,seasons:[season],stages:[stage,protectedStage],limit:500})}
  if(p===stagePath+'/historic-stage/calendar-publication'){assert.equal(m,'GET');return json({...flags,stageId:protectedStage.id,status:protectedStage.status,revision:protectedStage.revision,calendarDate:date,zonePolicyRevision:policyRevision,zones,publishAuthorized:false,blocker:'STAGE_HISTORY_PROTECTED',publication:null})}
  if(p===publicationPath){
   if(m==='GET'){queries.push(p);if(deny)return json({message:'Denied'},403);return json({...flags,stageId,status:stage.status,revision:stage.revision,calendarDate:date,zonePolicyRevision:policyRevision,zones,publishAuthorized:!receipt,blocker:receipt?'ALREADY_PUBLISHED':null,publication:receipt})}
   assert.equal(m,'POST');const body=r.request().postDataJSON();writes.push(body);assert.match(body.operationId,/^[a-f0-9-]{36}$/);assert.deepEqual(body,{operationId:body.operationId,expectedRevision:initialRevision,zonePolicyRevision:policyRevision,timeZone:'Asia/Almaty',localTime:'10:00',startsAt:date+'T10:00:00+05:00'});
   stage={...stage,status:'PUBLISHED',editable:false,revision:newRevision};receipt={...flags,stageId,operationId:body.operationId,revision:newRevision,status:'PUBLISHED',calendarDate:date,localTime:body.localTime,timeZone:body.timeZone,startsAt:date+'T05:00:00.000Z',zonePolicyRevision:policyRevision,receiptDigest:hash,replayed:false,registrationOpen:false};
   return json({message:'Lost after actual commit'},500);
  }
  if(p===optionsPath){assert.equal(m,'POST');const b=r.request().postDataJSON();queries.push(p);assert.deepEqual(b,{expectedRevision:initialRevision,zonePolicyRevision:policyRevision,timeZone:'Asia/Almaty',localTime:b.localTime});
   const options=b.localTime==='02:30'?[]:b.localTime==='03:30'?[localOption('03:30',6),localOption('03:30',5)]:[localOption(b.localTime,5)];
   return json({...flags,stageId,revision:initialRevision,zonePolicyRevision:policyRevision,timeZone:b.timeZone,calendarDate:date,localTime:b.localTime,options});
  }
  if(m!=='GET'||p.startsWith('/competition-contexts/admin/')||p.startsWith('/entry-fees/admin/')||p.includes('event-drafts')){unexpected.push([m,p]);return json({message:'Forbidden'},403)}
  return common(p,json)??json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
  if(fixture)await page.goto(fixture);else await page.goto(origin+'/participant/partner-stages');
  if(allPartnerGatesOff){await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();assert.equal(await page.getByRole('button',{name:'Проверить публикацию'}).count(),0);assert.equal(stageReads.length,0);assert.equal(queries.length,0);assert.equal(writes.length,0);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);return}
  const list=page.getByRole('region',{name:'Национальные этапы'});await list.getByRole('heading',{name:'1. Открытие сезона'}).waitFor();
  if(!enabled){assert.equal(await page.getByRole('button',{name:'Проверить публикацию'}).count(),0);assert.equal(queries.length,0);assert.equal(writes.length,0);return}
  const historic=list.locator('.partner-draft-row').filter({hasText:'Исторический этап'});
  await historic.getByRole('button',{name:'Проверить публикацию'}).click();const panel=page.getByRole('region',{name:'Публикация этапа в календаре'});
  await panel.getByText('История этапа защищена. Публикация недоступна для этого состояния.',{exact:true}).waitFor();assert.equal(await panel.getByRole('button',{name:'Опубликовать в календаре'}).count(),0);await panel.getByRole('button',{name:'Закрыть'}).click();
  await list.locator('.partner-draft-row').filter({hasText:'Открытие сезона'}).getByRole('button',{name:'Проверить публикацию'}).click();
  await panel.getByLabel('Часовой пояс').selectOption('Asia/Almaty');await panel.getByLabel('Местное время').fill('02:30');await panel.getByRole('button',{name:'Проверить время на сервере'}).click();await panel.getByText(/Такого местного времени/).waitFor();assert.equal(await panel.getByRole('button',{name:'Опубликовать в календаре'}).count(),0);
  await panel.getByLabel('Местное время').fill('03:30');await panel.getByRole('button',{name:'Проверить время на сервере'}).click();await panel.getByText(/Это время встречается дважды/).waitFor();assert.equal(await panel.getByRole('button',{name:'Опубликовать в календаре'}).count(),0);await panel.getByRole('radio',{name:/UTC\+05:00/}).check();await panel.getByRole('button',{name:'Опубликовать в календаре'}).click();assert.equal(writes.length,0);await panel.getByRole('button',{name:'Отмена',exact:true}).click();
  await panel.getByLabel('Местное время').fill('10:00');await panel.getByRole('button',{name:'Проверить время на сервере'}).click();await panel.getByText('Время подтверждено сервером',{exact:true}).waitFor();assert.match(await panel.innerText(),/UTC\+05:00/);assert.doesNotMatch(await panel.innerText(),/UTC\+06:00/);
  assert.equal(await panel.getByLabel('Местное время').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  assert.equal(await panel.getByLabel('Часовой пояс').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  if([390,1440].includes(width)){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:join(out,width+'-publication-form.png'),fullPage:true});}
  await panel.getByRole('button',{name:'Опубликовать в календаре'}).click();assert.equal(writes.length,0);
  await panel.getByRole('button',{name:'Подтвердить публикацию'}).click();await list.getByText('Этап опубликован в календаре. Регистрация закрыта.',{exact:true}).waitFor();assert.equal(writes.length,1);
  await list.locator('.partner-draft-row').filter({hasText:'Открытие сезона'}).getByRole('button',{name:'Расписание'}).click();await panel.getByText('Опубликовано в календаре',{exact:true}).waitFor();assert.match(await panel.innerText(),/10:00 местное время/);assert.equal(await panel.getByRole('button',{name:'Опубликовать в календаре'}).count(),0);
  if([390,1440].includes(width)){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:join(out,width+'-publication-receipt.png'),fullPage:true});}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 }finally{await ctx.close()}
}
async function central(width){
 const ctx=await context(width),writes=[],reads=[],unexpected=[],errors=[];let policy={...scope,revision:null,receiptDigest:null,generation:0,zones:[],releaseEnabled:true,calendarPublicationEnabled:false,replayed:false};
 await ctx.route('**/*',async r=>{
  const info=routeInfo(r);if(!info)return r.continue();const{p,m}=info,json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:admin});if(p==='/auth/me')return json(admin);
  if(p==='/competition-contexts/admin/catalog')return json({version:1,capability:'DRAFT_ADMIN_ONLY',countries:[{countryCode:'KZ',countryName:'Казахстан',currencyCode:'KZT',locales:['kk-KZ'],countryEnabled:false,seriesCode:'USD_KZ',seriesName:'USD Казахстан',seriesEnabled:false,editable:true,editVersion:hash}],internationalSeries:[]});
  if(p===zonePath){
   if(m==='GET'){reads.push(p);return json(policy)}
   assert.equal(m,'POST');const body=r.request().postDataJSON();writes.push(body);assert.deepEqual(body,{operationId:body.operationId,expectedRevision:policy.revision,expectedReceiptDigest:policy.receiptDigest,zones:writes.length===1?zones:[]});
   policy={...policy,revision:uid(writes.length+2),receiptDigest:String(writes.length).repeat(64),generation:policy.generation+1,zones:body.zones};
   return writes.length===1?json(policy):json({message:'Lost after actual commit'},500);
  }
  if(m!=='GET'){unexpected.push([m,p]);return json({message:'Forbidden'},403)}
  return common(p,json)??json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto(fixture?fixture+'?mode=central':origin+'/admin/country-tariffs');
  await page.getByRole('button',{name:/Казахстан.*KZT/}).first().click();const panel=page.getByRole('region',{name:'Часовые пояса национального календаря'});
  if(!zoneEnabled){assert.equal(await panel.count(),0);assert.equal(reads.length,0);return}
  await panel.getByLabel('Разрешённые часовые пояса').fill('Asia/Aqtobe\nAsia/Almaty');
  await panel.getByRole('button',{name:'Сохранить часовые пояса'}).click();assert.equal(writes.length,0);await panel.getByRole('button',{name:'Подтвердить изменение'}).click();await panel.getByText('Политика часовых поясов сохранена и подтверждена сервером.',{exact:true}).waitFor();assert.equal(writes.length,1);
  if([390,1440].includes(width))await panel.screenshot({path:join(out,width+'-zone-policy.png')});
  await panel.getByLabel('Разрешённые часовые пояса').fill('');await panel.getByRole('button',{name:'Сохранить часовые пояса'}).click();await panel.getByText('Отключить новые публикации календаря?',{exact:true}).waitFor();await panel.getByRole('button',{name:'Подтвердить изменение'}).click();await panel.getByText(/Ответ о сохранении не подтверждён/).waitFor();assert.equal(writes.length,2);assert.equal(await panel.getByLabel('Разрешённые часовые пояса').inputValue(),'');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 }finally{await ctx.close()}
}
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await partner(width);await central(width);console.log(engine,width,enabled?'gated':'normal','publication calendar only, server offset options, lost response, central timezone policy PASS')}}finally{await browser.close();if(server)await new Promise(r=>server.close(r))}
