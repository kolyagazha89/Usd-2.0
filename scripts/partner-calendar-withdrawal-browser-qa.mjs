import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-partner-calendar-withdrawal-qa'),enabled=process.env.USD_QA_PARTNER_CALENDAR_WITHDRAW_UI==='1',fixture=process.env.USD_QA_FIXTURE_URL;await mkdir(out,{recursive:true});
const allPartnerGatesOff=process.env.USD_QA_ALL_PARTNER_GATES_OFF==='1';
if(allPartnerGatesOff&&(enabled||fixture))throw new Error('Full-normal smoke requires all tested feature gates off and the actual App distribution');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=fixture?null:createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
if(server)await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=fixture?new URL(fixture).origin:'http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch(getBrowserLaunchOptions());
const uid=n=>'00112233-4455-4677-8899-'+String(n).padStart(12,'0');
const target={id:'synthetic-partner',email:'partner@example.invalid',role:'PARTICIPANT',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:'2026-01-01',createdAt:'2026-01-01T10:00:00Z',customRoleId:null,customRole:null,participantId:null};
const scope={countryCode:'KZ',seriesCode:'USD_KZ'},calendarPath='/competition-contexts/regional-staff/read/calendar',stagePath='/competition-contexts/partner/stages',stageId='stage-kz',publicationPath=stagePath+'/'+stageId+'/calendar-publication',withdrawalPath=stagePath+'/'+stageId+'/calendar-withdrawal',protectedPath=stagePath+'/historic-stage/calendar-withdrawal';
const flags={calendarOnly:true,registrationAuthorized:false,resultsAuthorized:false,financialAuthority:false,globalAuthority:false},policyRevision=uid(1),hash='a'.repeat(64),cancelHash='b'.repeat(64),date='2027-06-05',initialRevision='2026-12-31T08:30:00.001Z',newRevision='2026-12-31T08:30:00.002Z';
const publication={...flags,stageId,operationId:uid(2),revision:initialRevision,status:'PUBLISHED',calendarDate:date,localTime:'10:00',timeZone:'Asia/Almaty',startsAt:date+'T05:00:00.000Z',zonePolicyRevision:policyRevision,receiptDigest:hash,replayed:false,registrationOpen:false};
const season={id:'season-kz',year:2027,name:'Казахстан 2027',status:'ACTIVE',isActive:true};
const original={id:stageId,seasonId:season.id,stageNumber:1,name:'Открытие сезона',city:'Астана',calendarDate:date,status:'PUBLISHED',revision:initialRevision,editable:false};
const protectedStage={...original,id:'historic-stage',stageNumber:2,name:'Исторический этап'};
function common(p,json){
 if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
 if(p==='/market/status')return json({enabled:false});
 return null;
}
async function context(width){const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});return ctx;}
function routeInfo(r){const u=new URL(r.request().url());if(fixture&&u.origin===origin&&u.pathname.startsWith('/api/'))return {u,p:u.pathname.slice(4),m:r.request().method()};if(u.origin==='https://api.usd-russia.ru')return {u,p:u.pathname,m:r.request().method()};return null;}
async function run(width){
 const ctx=await context(width),writes=[],queries=[],unexpected=[],errors=[],stageReads=[];let stage={...original},receipt=null;
 await ctx.route('**/*',async r=>{
  const info=routeInfo(r);if(!info)return r.continue();const{p,m}=info,json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:target});if(p==='/auth/me')return json(target);if(p==='/participants/me')return json({participant:null});
  if(p===calendarPath)return json({capability:'NATIONAL_CALENDAR_READ_ONLY_V1',role:'PARTNER',...scope,stageId:null,readAuthorized:true,writeAuthorized:false,globalAuthority:false,stages:[]});
  if(p===stagePath){stageReads.push(p);assert.equal(m,'GET');return json({capability:'OWN_NATIONAL_STAGE_ADMIN_V1',globalAuthority:false,publishAuthorized:false,...scope,seasons:[season],stages:[stage,protectedStage],limit:500})}
  if(p===protectedPath){assert.equal(m,'GET');queries.push(p);return json({...flags,stageId:protectedStage.id,status:protectedStage.status,revision:protectedStage.revision,publicationReceiptDigest:null,withdrawAuthorized:false,blocker:'STAGE_HISTORY_PROTECTED',withdrawal:null})}
  if(p===withdrawalPath){
   if(m==='GET'){queries.push(p);return json({...flags,stageId,status:stage.status,revision:stage.revision,publicationReceiptDigest:hash,withdrawAuthorized:receipt===null,blocker:receipt?'ALREADY_WITHDRAWN':null,withdrawal:receipt})}
   assert.equal(m,'POST');const body=r.request().postDataJSON();writes.push(body);assert.match(body.operationId,/^[a-f0-9-]{36}$/);assert.deepEqual(body,{operationId:body.operationId,expectedRevision:initialRevision,publicationReceiptDigest:hash,reason:'Площадка закрыта'});
   stage={...stage,status:'CANCELLED',editable:false,revision:newRevision};receipt={...flags,stageId,operationId:body.operationId,revision:newRevision,status:'CANCELLED',publicationReceiptDigest:hash,reason:body.reason,receiptDigest:cancelHash,replayed:false,registrationOpen:false};
   return json({message:'Lost after actual commit'},500);
  }
  if(p===publicationPath){assert.equal(m,'GET');return json({...flags,stageId,status:stage.status,revision:stage.revision,calendarDate:date,zonePolicyRevision:policyRevision,zones:['Asia/Almaty'],publishAuthorized:false,blocker:receipt?'ALREADY_WITHDRAWN':'ALREADY_PUBLISHED',publication})}
  if(m!=='GET'||p.startsWith('/competition-contexts/admin/')||p.startsWith('/entry-fees/admin/')||p.includes('event-drafts')){unexpected.push([m,p]);return json({message:'Forbidden'},403)}
  return common(p,json)??json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
  if(fixture)await page.goto(fixture);else await page.goto(origin+'/participant/partner-stages');
  if(allPartnerGatesOff){await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();assert.equal(await page.getByRole('button',{name:'Проверить отмену'}).count(),0);assert.equal(stageReads.length,0);assert.equal(queries.length,0);assert.equal(writes.length,0);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);return}
  const list=page.getByRole('region',{name:'Национальные этапы'});await list.getByRole('heading',{name:'1. Открытие сезона'}).waitFor();
  if(!enabled){assert.equal(await page.getByRole('button',{name:'Проверить отмену'}).count(),0);assert.equal(queries.length,0);assert.equal(writes.length,0);return}
  const historic=list.locator('.partner-draft-row').filter({hasText:'Исторический этап'}),targetRow=list.locator('.partner-draft-row').filter({hasText:'Открытие сезона'});
  await historic.getByRole('button',{name:'Проверить отмену'}).click();const panel=page.getByRole('region',{name:'Отмена календарного этапа'});
  await panel.getByText(/История этапа защищена/).waitFor();assert.equal(await panel.getByRole('button',{name:'Отменить этап',exact:true}).count(),0);await panel.getByRole('button',{name:'Закрыть'}).click();
  await targetRow.getByRole('button',{name:'Проверить отмену'}).click();
  await panel.getByRole('textbox',{name:'Причина отмены',exact:true}).waitFor();assert.equal(await panel.getByRole('button',{name:'Отменить этап',exact:true}).isDisabled(),true);
  await panel.getByRole('textbox',{name:'Причина отмены',exact:true}).fill('Площадка\nзакрыта');assert.equal(await panel.getByRole('button',{name:'Отменить этап',exact:true}).isDisabled(),true);
  await panel.getByRole('textbox',{name:'Причина отмены',exact:true}).fill('  Площадка закрыта  ');
  assert.equal(await panel.getByRole('textbox',{name:'Причина отмены',exact:true}).evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  await panel.getByRole('button',{name:'Отменить этап',exact:true}).click();
  await panel.getByText('Подтвердить окончательную отмену?',{exact:true}).waitFor();assert.equal(writes.length,0);
  assert.match(await panel.innerText(),/без возможности возвращения в черновик/);
  if([390,1440].includes(width)){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:join(out,width+'-withdraw-confirm.png'),fullPage:true});}
  await panel.getByRole('button',{name:'Подтвердить отмену этапа',exact:true}).click();await list.getByText('Этап окончательно отменён. История сохранена.',{exact:true}).waitFor();assert.equal(writes.length,1);
  await targetRow.getByRole('button',{name:'Причина отмены'}).click();await panel.getByText('Окончательно отменён',{exact:true}).waitFor();assert.match(await panel.innerText(),/Площадка закрыта/);assert.equal(await panel.getByRole('button',{name:'Отменить этап',exact:true}).count(),0);
  if([390,1440].includes(width)){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:join(out,width+'-withdraw-receipt.png'),fullPage:true});}
  await panel.getByRole('button',{name:'Закрыть'}).click();await targetRow.getByRole('button',{name:'История расписания'}).click();const historical=page.getByRole('region',{name:'Публикация этапа в календаре'});
  await historical.getByText('История публикации отменённого этапа',{exact:true}).waitFor();assert.equal(await historical.getByRole('button',{name:'Опубликовать в календаре'}).count(),0);assert.equal(await targetRow.getByRole('button',{name:'Редактировать'}).count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if(width===390){await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));assert.equal(await historical.count(),0);await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await page.getByRole('heading',{name:'1. Открытие сезона'}).waitFor();assert.equal(writes.length,1);}
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 }finally{await ctx.close()}
}
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await run(width);console.log(engine,width,enabled?'gated':'normal','terminal calendar withdrawal, explicit reason, protected history, lost receipt, no restore PASS')}}finally{await browser.close();if(server)await new Promise(r=>server.close(r))}
