import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {assertPartnerAdminLayout} from './partner-admin-browser-layout.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-partner-season-qa'),enabled=process.env.USD_QA_PARTNER_NATIONAL_SEASON_UI==='1';await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch(getBrowserLaunchOptions());
const target={id:'synthetic-partner',email:'partner@example.invalid',role:'PARTICIPANT',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:'2026-01-01',createdAt:'2026-01-01T10:00:00Z',customRoleId:null,customRole:null,participantId:null};
const base='/competition-contexts/partner/seasons',workspace='/participant/partner-seasons',calendar='/competition-contexts/regional-staff/read/calendar',scope={countryCode:'KZ',seriesCode:'USD_KZ'};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fixed={registrationAuthorized:false,resultsAuthorized:false,globalAuthority:false,replayed:false};
async function testRecipient(width){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 const reads=[],writes=[],errors=[],unexpected=[];let activation=false,deny=false,lose=true,tick=1;
 const availability=()=>({schemaContractObserved:true,operationsEnabled:true,activationReleaseEnabled:activation,activationRequiresEmptySeason:true,closureRequiresEmptySeason:true});
 const stamps=()=>({revision:String(++tick).padStart(64,'a'),updatedAt:'2026-12-30T12:'+String(tick).padStart(2,'0')+':00.000Z'});
 const raw=(year,status,historyEmpty,name=String(year)+' сезон')=>({id:'season-'+year,year,name,description:null,status,isActive:status==='ACTIVE',historyEmpty,...stamps()});
 let rows=[raw(2028,'DRAFT',true,'Казахстан 2028'),raw(2027,'ACTIVE',false,'Казахстан 2027'),raw(2026,'ARCHIVED',false,'Казахстан 2026')];
 const project=r=>({...scope,...availability(),...r,canEdit:r.status!=='ARCHIVED',canActivate:activation&&r.status==='DRAFT'&&r.historyEmpty,canClose:r.status!=='ARCHIVED'&&r.historyEmpty,...fixed});
 const list=()=>({...scope,...availability(),items:rows.map(project)});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:target});if(p==='/auth/me')return json(target);if(p==='/participants/me')return json({participant:null});
  if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
  if(p==='/market/status')return json({enabled:false});
  if(p===calendar)return json({capability:'NATIONAL_CALENDAR_READ_ONLY_V1',role:'PARTNER',...scope,stageId:null,readAuthorized:true,writeAuthorized:false,globalAuthority:false,stages:[]});
  // The regional calendar may legitimately probe independent partner entries;
  // they are deliberately denied in this season-specific fixture.
  if(p==='/competition-contexts/partner/stages'||p==='/competition-contexts/partner/tariffs'||p==='/competition-contexts/partner/event-drafts'||p.startsWith('/competition-contexts/regional-staff/judge/'))return json({message:'Not enabled'},403);
  if(p===base||p.startsWith(base+'/')){
   assert.equal(u.search,'');if(m==='GET'){reads.push(p);if(deny)return json({message:'Forbidden'},403);if(p===base)return json(list());const found=rows.find(x=>p===base+'/'+x.id);return found?json(project(found)):json({message:'Missing'},404)}
   const body=r.request().postDataJSON();writes.push([m,p,body]);assert.ok(uuid.test(body.operationId));assert.ok(!('countryCode' in body)&&!('seriesCode' in body)&&!('status' in body));
   if(p===base&&m==='POST'){
    assert.deepEqual(body,{operationId:body.operationId,year:2029,name:'Казахстан 2029',description:'Новый тестовый сезон'});assert.equal(rows.some(x=>x.year===body.year),false);
    const saved={...raw(body.year,'DRAFT',true,body.name),description:body.description};rows=[saved,...rows];
    if(lose){lose=false;return json({message:'Lost after commit'},500)}return json({...project(saved),operationId:body.operationId});
   }
   const prior=rows.find(x=>p.startsWith(base+'/'+x.id));assert.ok(prior);let saved;
   if(m==='PATCH'){assert.deepEqual(body,{operationId:body.operationId,expectedRevision:prior.revision,name:'Казахстан 2029 · новый',description:prior.description});saved={...prior,name:body.name,...stamps()};}
   else{assert.equal(m,'POST');assert.deepEqual(body,{operationId:body.operationId,expectedRevision:prior.revision});assert.equal(prior.historyEmpty,true);if(p.endsWith('/activate')){assert.equal(activation,true);assert.equal(prior.status,'DRAFT');saved={...prior,status:'ACTIVE',isActive:true,...stamps()};}else{assert.ok(p.endsWith('/close'));saved={...prior,status:'ARCHIVED',isActive:false,...stamps()};}}
   rows=rows.map(x=>x.id===saved.id?saved:x);return json({...project(saved),operationId:body.operationId});
  }
  if(m!=='GET'||p.startsWith('/admin/')||p.startsWith('/auth/admin/')||p.startsWith('/entry-fees/admin/')||p.startsWith('/competition-contexts/admin/')){unexpected.push([m,p]);return r.abort()}return json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
  if(enabled){
   await page.goto(origin+'/participant/regional-calendar');await page.getByRole('link',{name:'Открыть сезоны'}).click();
  }else{
   await page.goto(origin+workspace);await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();await assertPartnerAdminLayout(page);assert.equal(reads.length,0);assert.equal(writes.length,0);return;
  }
  const main=page.getByRole('main'),list=main.getByRole('region',{name:'Национальные сезоны'});
  await list.getByRole('heading',{name:'Казахстан 2027',exact:true}).waitFor();await page.evaluate(()=>window.scrollTo(0,0));
  await assertPartnerAdminLayout(page);
  if(width<=430)assert.ok(await list.getByRole('heading',{name:'Казахстан 2028',exact:true}).evaluate(el=>el.getBoundingClientRect().top)<820,'First season must be visible above mobile fold');
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('.season-management-actions>button,.season-refresh-button')].every(button=>{const box=button.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(button);const textRects=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0);return button.scrollWidth<=button.clientWidth+1&&textRects.every(r=>r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1)})),true,'Operation controls must never clip or overlap Russian labels');
  assert.equal(await page.evaluate(()=>{const intro=document.querySelector('.season-management-intro>.participant-section-head'),list=document.querySelector('.season-management-list>.participant-section-head');if(!intro||!list)return false;const a=intro.querySelector('div').getBoundingClientRect(),b=intro.querySelector('button').getBoundingClientRect(),c=list.querySelector('div').getBoundingClientRect(),d=list.querySelector('button').getBoundingClientRect();return b.left>=a.right+5&&Math.abs(b.top-a.top)<8&&(matchMedia('(max-width:760px)').matches?b.width<=46&&d.top>=c.bottom&&Math.abs(d.width-list.getBoundingClientRect().width)<2:d.left>=c.right+5)}),true,'Season headings and key actions must align in the visible responsive layout');
  assert.equal(await list.getByRole('button',{name:'Архивировать сезон 2027'}).isDisabled(),true);assert.equal(await list.getByRole('button',{name:'Активировать сезон 2028'}).isDisabled(),true);
  assert.equal(await list.getByRole('button',{name:'Редактировать сезон 2026'}).count(),0);
  assert.doesNotMatch(await main.innerText(),/USD_KZ|season-2027|synthetic-partner/);
  if(width===390||width===1440)await page.screenshot({path:join(out,width+'-season-list.png'),fullPage:true});
  await list.getByRole('button',{name:'Создать сезон'}).click();const form=main.getByRole('form',{name:'Новый сезон'});
  await form.getByLabel('Год',{exact:true}).fill('2028');await form.getByLabel('Название',{exact:true}).fill('Казахстан 2029');
  assert.equal(await form.getByRole('button',{name:'Сохранить черновик'}).isDisabled(),true);
  await form.getByLabel('Год',{exact:true}).fill('2029');await form.getByLabel('Описание (необязательно)').fill('Новый тестовый сезон');
  if(width===390||width===1440)await form.screenshot({path:join(out,width+'-season-create.png')});
  await form.getByRole('button',{name:'Сохранить черновик'}).click();await list.getByRole('button',{name:'Проверил список, продолжить'}).waitFor();assert.equal(writes.length,1);assert.equal(await list.getByRole('button',{name:'Создать сезон'}).isDisabled(),true);
  await list.getByRole('button',{name:'Проверил список, продолжить'}).click();
  await list.getByRole('button',{name:'Редактировать сезон 2029'}).click();const edit=main.getByRole('form',{name:'Редактирование сезона'});assert.equal(await edit.locator('input[pattern]').count(),0);
  await edit.getByLabel('Название',{exact:true}).fill('Казахстан 2029 · новый');await edit.getByRole('button',{name:'Сохранить сезон'}).click();await list.getByText('Изменение сохранено и подтверждено сервером.',{exact:true}).waitFor();assert.equal(writes.length,2);
  activation=true;await main.getByRole('button',{name:'Обновить сезоны'}).click();await list.getByRole('button',{name:'Активировать сезон 2029'}).click();
  const confirmation=main.getByRole('form',{name:'Подтверждение активации'});assert.equal(writes.length,2);assert.match(await confirmation.innerText(),/не включаются автоматически/);
  await confirmation.getByRole('button',{name:'Активировать',exact:true}).click();await list.getByText('Изменение сохранено и подтверждено сервером.',{exact:true}).waitFor();assert.equal(writes.length,3);
  assert.equal(await list.getByRole('button',{name:'Активировать сезон 2029'}).count(),0);
  await list.getByRole('button',{name:'Архивировать сезон 2029'}).click();const close=main.getByRole('form',{name:'Подтверждение архивирования'});
  assert.match(await close.innerText(),/Данные не удаляются/);await close.getByRole('button',{name:'Архивировать',exact:true}).click();await list.getByText('Изменение сохранено и подтверждено сервером.',{exact:true}).waitFor();assert.equal(writes.length,4);
  assert.equal(await list.getByRole('button',{name:'Редактировать сезон 2029'}).count(),0);
  if(width===390){deny=true;await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));assert.equal(await main.getByText('Казахстан 2029 · новый',{exact:true}).count(),0);await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await main.getByRole('heading',{name:'Доступ не подтверждён'}).waitFor();assert.equal(await main.getByText('Казахстан 2029 · новый',{exact:true}).count(),0);}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 }finally{await ctx.close();}
}
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await testRecipient(width);console.log(engine,width,enabled?'gated':'normal','direct national seasons, light workspace, gates, lost response, edit and explicit transitions PASS');}}finally{await browser.close();await new Promise(r=>server.close(r))}
