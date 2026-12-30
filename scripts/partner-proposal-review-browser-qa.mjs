import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-partner-review-qa'),enabled=process.env.USD_QA_PARTNER_PROPOSAL_REVIEW_UI==='1';await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch(getBrowserLaunchOptions());
const uid=n=>'00112233-4455-4677-8899-'+String(n).padStart(12,'0'),uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const admin={id:'synthetic-admin',email:'qa@example.invalid',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',emailVerifiedAt:'2026-01-01',customRoleId:null,customRole:null};
const endpoint='/competition-contexts/admin/partner-event-proposals',route='/admin/partner-event-proposals',scope={countryCode:'BY',seriesCode:'USD_BY',seasonId:'season-by'};
const flags={publicationAuthorized:false,financialAuthority:false,registrationAuthorized:false,globalAuthority:false},gate={...flags,reviewEnabled:true,approvalPreflightRequired:true};
const season={id:scope.seasonId,seriesCode:scope.seriesCode,year:2027,name:'Сезон Беларуси',status:'ACTIVE',isActive:true,stageCount:0};
const proposal=n=>({...scope,id:uid(n),ownerId:'partner-a',name:n===1?'Весенняя заявка':'Летняя заявка',city:'Минск',calendarDate:'2027-05-10',revision:uid(n+10),generation:1,receiptDigest:'a'.repeat(64),updatedAt:'2026-12-30T12:00:00.000Z',review:null});
async function assertReviewGeometry(page){
 await page.evaluate(()=>{window.scrollTo({top:0,behavior:'instant'});for(const element of document.querySelectorAll('.main,main.content'))element.scrollTo({top:0,behavior:'instant'});});
 await page.waitForFunction(()=>{const containers=[document.scrollingElement,...document.querySelectorAll('.main,main.content')].filter(Boolean);if(window.scrollY>1||containers.some(el=>el.scrollTop>1)){window.scrollTo({top:0,behavior:'instant'});for(const element of containers)element.scrollTo({top:0,behavior:'instant'});return false;}const top=document.querySelector('.topbar'),heading=document.querySelector('.page-heading h1'),frame=document.querySelector('.page'),intro=document.querySelector('.proposal-review-intro'),button=intro?.querySelector('button');if(!top||!heading||!frame||!intro||!button)return false;
 const h=heading.getBoundingClientRect(),t=top.getBoundingClientRect(),i=intro.getBoundingClientRect(),a=button.getBoundingClientRect();const lines=[...button.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE&&n.textContent?.trim()).map(n=>{const range=document.createRange();range.selectNodeContents(n);return [...range.getClientRects()].filter(r=>r.width>0).length});return Number(getComputedStyle(frame).opacity)===1&&Math.abs(t.top)<=1&&h.top>=t.bottom-1&&h.right<=innerWidth+1&&a.left>=i.left-1&&a.right<=i.right+1&&a.top>=i.top-1&&a.bottom<=i.bottom+1&&a.width>=125&&(innerWidth>680||a.height>=43.5)&&button.scrollWidth<=button.clientWidth+1&&lines.length>0&&lines.every(n=>n===1);},null,{timeout:4000});
}
async function central(width){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',serviceWorkers:'block'});await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 let rows=[proposal(1),proposal(2)],block=true,readEnabled=true;const writes=[],reads=[],unexpected=[],errors=[];
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:admin});if(p==='/auth/me')return json(admin);
  if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
  if(p==='/market/status')return json({enabled:false});if(p==='/admin/inbox/summary')return json({unread:0});
  if(p==='/competition-contexts/admin/catalog'){reads.push(p);return json({version:1,capability:'DRAFT_ADMIN_ONLY',countries:[{countryCode:'BY',seriesCode:'USD_BY',seriesName:'USD Беларусь'},{countryCode:'RU',seriesCode:'RU',seriesName:'USD Россия'}],internationalSeries:[{code:'INT',name:'Международный'}]})}
  if(p==='/competition-contexts/admin/seasons/catalog'){reads.push(p);assert.equal(u.searchParams.get('seriesCode'),'USD_BY');return json({version:1,capability:'READ_ONLY_SEASON_CATALOG',readOnly:true,series:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY'},items:[season],pagination:{page:1,limit:30,total:1,pages:1}})}
  if(p===endpoint){reads.push(p);assert.equal(m,'GET');for(const[k,v]of Object.entries(scope))assert.equal(u.searchParams.get(k),v);
   const status=u.searchParams.get('status');return json({...gate,reviewEnabled:readEnabled,items:rows.filter(x=>status==='ALL'||(x.review?.decision??'PENDING')===status),nextCursor:null})}
  if(p.startsWith(endpoint+'/')){const row=rows.find(x=>p.split('/')[4]===x.id);assert.ok(row);
   if(m==='GET'){reads.push(p);return json({...row,...gate,reviewEnabled:readEnabled})}
   assert.equal(m,'POST');assert.equal(p,endpoint+'/'+row.id+'/review');const body=r.request().postDataJSON();writes.push(body);assert.ok(uuid.test(body.operationId));assert.deepEqual(body,{operationId:body.operationId,expectedRevision:row.revision,expectedReceiptDigest:row.receiptDigest,expectedCountryCode:scope.countryCode,expectedSeriesCode:scope.seriesCode,expectedSeasonId:scope.seasonId,decision:body.decision,reason:body.reason});
   if(block){block=false;return json({message:'Global contract remains'},409)}
   const review={...flags,decision:body.decision,operationId:body.operationId,proposalRevision:row.revision,proposalReceiptDigest:row.receiptDigest,receiptDigest:'b'.repeat(64),stageId:body.decision==='APPROVED_DRAFT'?uid(80):null,stageNumber:body.decision==='APPROVED_DRAFT'?5:null,reason:body.reason,createdAt:'2026-12-30T12:01:00.000Z'};
   rows=rows.map(x=>x.id===row.id?{...x,review}:x);return json({message:'Lost after commit'},500);
  }
  if(m!=='GET'){unexpected.push([m,p]);return r.abort()}return json([]);
 });
 try{
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto(origin+route);
 if(!enabled){await page.getByText('Раздел недоступен.',{exact:true}).waitFor();assert.equal(reads.length,0);return}
 await assertReviewGeometry(page);if([390,1440].includes(width))await page.screenshot({path:join(out,width+'-review-initial.png')});
 await page.getByLabel('Национальная серия').selectOption('USD_BY');assert.equal(await page.getByLabel('Национальная серия').locator('option[value=RU]').count(),0);
 await page.getByRole('combobox',{name:'Сезон',exact:true}).selectOption(season.id);const queue=page.locator('.proposal-review-queue');
 await queue.getByRole('button',{name:/Весенняя заявка/}).click();const detail=page.getByRole('region',{name:'Рассмотрение предложения'});
 await detail.getByRole('radio',{name:'Одобрить в неопубликованный черновик'}).check();assert.equal(await detail.getByRole('button',{name:'Подтвердить решение'}).isDisabled(),true);
 await detail.getByRole('checkbox').check();if([390,1440].includes(width))await detail.screenshot({path:join(out,width+'-review-before.png')});
 await detail.getByRole('button',{name:'Подтвердить решение'}).click();await page.getByRole('alert').filter({hasText:'HOLD:'}).waitFor();assert.equal(writes.length,1);assert.equal(rows[0].review,null);
 assert.equal(await detail.getByRole('button',{name:'Подтвердить решение'}).count(),0);
 const reconciliation=page.getByRole('region',{name:'Сверка решения'});await reconciliation.waitFor();
 assert.equal(await queue.getByRole('button',{name:'Обновить'}).isDisabled(),true);
 if(width===390){
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
  assert.equal(await page.getByText('Весенняя заявка',{exact:true}).count(),0);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await reconciliation.waitFor();await page.waitForFunction(()=>!document.querySelector('[aria-label="Сверка решения"] button')?.disabled);
 }
 const beforeReconcile=reads.length;
 await reconciliation.getByRole('button',{name:'Сверить решение с журналом'}).click();
 await page.getByText(/Очередь и деталь повторно сверены/).waitFor();
 assert.deepEqual(reads.slice(beforeReconcile),[endpoint+'/'+rows[0].id,endpoint]);assert.equal(writes.length,1);
 if(width===390){await page.getByLabel('Национальная серия').selectOption('USD_BY');await page.getByRole('combobox',{name:'Сезон',exact:true}).selectOption(season.id);await queue.getByRole('button',{name:/Весенняя заявка/}).click()}
 assert.equal(await detail.getByRole('checkbox').isChecked(),false);
 await detail.getByRole('radio',{name:'Одобрить в неопубликованный черновик'}).check();await detail.getByRole('checkbox').check();await detail.getByRole('button',{name:'Подтвердить решение'}).click();
 await page.getByText(/Решение сверено с журналом. Создан неопубликованный черновик этапа №5/).waitFor();assert.equal(writes.length,2);
 await queue.getByRole('button',{name:/Летняя заявка/}).click();await detail.getByRole('radio',{name:'Отклонить'}).check();assert.equal(await detail.getByRole('checkbox').isDisabled(),true);
 await detail.getByLabel(/Основание/).fill('Неподходящая дата');await detail.getByRole('checkbox').check();await detail.getByRole('button',{name:'Подтвердить решение'}).click();await page.getByText('Отклонение сверено с журналом.',{exact:true}).waitFor();assert.equal(writes.length,3);
 await page.getByRole('combobox',{name:'Решение',exact:true}).selectOption('ALL');await queue.getByRole('button',{name:/Весенняя заявка/}).waitFor();readEnabled=false;await queue.getByRole('button',{name:'Обновить'}).click();await page.getByText(/HOLD: рассмотрение отключено/).waitFor();assert.equal(writes.length,3);
 await assertReviewGeometry(page);if([390,1440].includes(width))await page.screenshot({path:join(out,width+'-review-queue.png'),fullPage:true});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 }finally{await ctx.close()}
}
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await central(width);console.log(engine,width,enabled?'gated':'normal','partner central review contract HOLD, CAS, receipt and terminal PASS')}}finally{await browser.close();await new Promise(r=>server.close(r))}
