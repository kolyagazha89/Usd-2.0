import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-country-tariff-admin-qa');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch({headless:true});
const tariff={id:'ru-v1',revision:1,currencyCode:'RUB',currencyExponent:2,enabled:true,baseMinor:'200000',additionalClassMinor:'200000',createdAt:'2026-12-30T00:00:00Z'};
const override={...tariff,id:'stage-v1',enabled:false,revision:1};
const baseUser={id:'synthetic-admin',email:'qa@example.invalid',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',emailVerifiedAt:'2026-01-01'};
const routes={catalog:'/competition-contexts/admin/catalog',draft:'/competition-contexts/admin/drafts',countries:'/entry-fees/admin/countries',stages:'/entry-fees/admin/stages'};
function countryFixture(){return [{countryCode:'RU',countryName:'Россия',currencyCode:'RUB',locales:['ru-RU'],countryEnabled:true,seriesCode:'RU',seriesName:'USD Россия',seriesEnabled:true,editable:false},{countryCode:'KZ',countryName:'Казахстан',currencyCode:'KZT',locales:['ru-KZ'],countryEnabled:false,seriesCode:'KZ',seriesName:'USD Казахстан',seriesEnabled:false,editable:true}];}
async function fixture(width,user=baseUser){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 const writes=[],errors=[],reads=[];const rows=countryFixture();let current=tariff,stageOverride=override,failOnce=true,conflictOnce=true;
 const countries=()=>[{code:'RU',name:'Россия',isEnabled:true,currencyCode:'RUB',currencyExponent:2,expectedCurrencyExponent:2,current}];
 const date='2027-01-02T12:00:00.000Z';
 const schedule=width===375?{status:'LEGACY_MSK',calendarDate:'2027-01-02',localTime:'11:15',timeZone:'Europe/Moscow',startsAt:'2027-01-02T08:15:00.000Z'}:width===430?{status:'UNAVAILABLE',calendarDate:'2027-01-02',timeZone:null,localTime:null,startsAt:null,reason:'INVALID_EXPLICIT_SCHEDULE'}:{status:'ZONED',calendarDate:'2027-01-02',localTime:'00:30',timeZone:'Asia/Yekaterinburg',startsAt:'2027-01-01T19:30:00.000Z'};
 const stage=()=>({id:'s',name:'Этап тестовый',stageNumber:1,status:'DRAFT',isDeleted:false,season:{id:'season',name:'2027',year:2027,seriesCode:'RU'},hostCountryCode:'RU',date,schedule,country:countries()[0],override:stageOverride,inheritedCountryTariff:current,effective:stageOverride??current});
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url()),method=r.request().method(),p=u.pathname;if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  reads.push(p);const req=()=>r.request().postDataJSON();const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user});if(p==='/auth/me')return json(user);
  if(p===routes.catalog)return json({version:1,capability:'DRAFT_ADMIN_ONLY',countries:rows,internationalSeries:[{code:'INT',name:'International',isEnabled:false}]});
  if(p==='/competition-contexts/admin/seasons/preflight'&&method==='GET'){const seriesCode=u.searchParams.get('seriesCode'),year=Number(u.searchParams.get('year'));assert.equal(year,2027);assert.ok(['USD_BY','KZ','RU'].includes(seriesCode));const countryCode=seriesCode==='USD_BY'?'BY':seriesCode;const blocked=seriesCode!=='RU';if(width===390&&seriesCode==='KZ')await new Promise(r=>setTimeout(r,350));return json({version:1,capability:'READ_ONLY_SEASON_YEAR_PREFLIGHT',readOnly:true,createAuthorized:false,foreignDraftWritesEnabled:false,seriesCode,seriesKind:'NATIONAL',countryCode,year,normalizedYearKeyPresent:true,globalYearKeyPresent:true,occupiedByOtherSeries:blocked,seriesEnabled:!blocked,countryEnabled:!blocked,exactSeason:null,status:blocked?'GLOBAL_YEAR_CONTRACT_REQUIRED':'RU_AVAILABLE'});}
  if(p===routes.draft&&method==='POST'){const body=req();writes.push({p,body});rows.push({...body,countryEnabled:false,seriesEnabled:false,editable:true});return json(rows.at(-1),201)}
  if(p.startsWith(routes.draft+'/')&&method==='PATCH'){const body=req();writes.push({p,body});Object.assign(rows.find(x=>x.countryCode===p.split('/').at(-1)),body);return json({ok:true})}
  if(p===routes.countries)return json({items:countries()});
  if(p===routes.countries+'/RU'&&method==='GET')return json({country:countries()[0],current,history:{items:[current],nextBeforeRevision:null}});
  if(p===routes.stages)return json({items:[stage()],pagination:{page:1,limit:20,total:1,pages:1}});
  if(p===routes.stages+'/s'&&method==='GET')return json({stage:stage(),history:{items:stageOverride?[stageOverride]:[],nextBeforeRevision:null}});
  if(p==='/competition-contexts/admin/stages/s/host-country'&&method==='GET')return json({stageId:'s',seasonId:'season',seriesCode:'RU',hostCountryCode:'RU',eligibleCountry:{code:'RU',name:'Россия',isEnabled:true},canChange:false,reasonCode:'STAGE_HOST_ALREADY_CONFIGURED'});
  if(method==='PUT'&&p===routes.countries+'/RU'){const body=req();writes.push({p,body});if(failOnce){failOnce=false;return json({message:'Temporary failure'},503)}current={...current,id:'ru-v2',revision:2,baseMinor:body.baseMinor,additionalClassMinor:body.additionalClassMinor,enabled:body.enabled};return json({operationId:body.operationId,mode:body.mode,originalVersionId:body.expectedCurrentVersionId,resultVersionId:current.id,version:current,createdAt:current.createdAt})}
  if(method==='PUT'&&p===routes.stages+'/s'){const body=req();writes.push({p,body});if(conflictOnce){conflictOnce=false;return json({message:'stale version'},409)}await new Promise(r=>setTimeout(r,350));stageOverride=null;return json({operationId:body.operationId,mode:'INHERIT',originalVersionId:body.expectedCurrentVersionId,resultVersionId:null,version:null,createdAt:tariff.createdAt})}
  if(method!=='GET')return r.abort();
  if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
  if(p==='/market/status')return json({enabled:false});
  if(p==='/admin/inbox/summary')return json({unread:0});return json([]);
 });const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto(origin+'/admin/country-tariffs');return {page,ctx,writes,reads,errors};
}
async function capture(page,path){
 await page.evaluate(()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();window.scrollTo({top:0,behavior:'instant'});for(const n of document.querySelectorAll('.admin-main,.admin-content'))if(n instanceof HTMLElement)n.scrollTop=0;});
 await page.waitForTimeout(100);
 const heading=await page.locator('.usd-country-tariff-page .page-heading').boundingBox();
 assert.ok(heading&&heading.y>=0,'page heading visible at top');
 await page.screenshot({path,fullPage:true});
}
try{
 for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,1440').split(',').map(Number)){
  const {page,ctx,writes,reads,errors}=await fixture(width);await page.getByRole('heading',{name:'Страны и тарифы участия'}).waitFor();
  await page.getByRole('button',{name:/Россия RU/}).waitFor();await page.getByRole('button',{name:/Россия RU/}).click();assert.equal(await page.getByRole('button',{name:'Сохранить черновик'}).count(),0);
  await page.getByRole('button',{name:'Добавить страну'}).click();await page.getByLabel('Код страны (ISO 3166-1)').fill('BY');await page.getByLabel('Название страны').fill('Беларусь');await page.getByLabel('Валюта (ISO 4217)').fill('BYN');await page.getByLabel('Код национальной серии').fill('USD_BY');await page.getByLabel('Название национальной серии').fill('USD Беларусь');await page.getByLabel('Языковые теги через запятую').fill('be-BY, ru-BY');
  if(width===390){await page.getByRole('button',{name:'Создать отключённый черновик'}).click();await page.getByRole('button',{name:/Беларусь BY/}).waitFor();assert.deepEqual(writes.at(-1).body,{countryCode:'BY',countryName:'Беларусь',currencyCode:'BYN',seriesCode:'USD_BY',seriesName:'USD Беларусь',locales:['be-BY','ru-BY']});}
  const readiness=page.locator('section[aria-label="Проверка сезона по серии"]');await readiness.waitFor();const beforePreflight=writes.length;
  await readiness.getByLabel('Спортивная серия').selectOption(width===390?'USD_BY':'KZ');await readiness.getByLabel('Год сезона').fill('2027');await readiness.getByRole('button',{name:'Проверить год'}).click();await readiness.getByText('Разделение сезонов ещё не включено',{exact:true}).waitFor();assert.equal(writes.length,beforePreflight);
  if(width===390){await readiness.getByLabel('Спортивная серия').selectOption('KZ');const stale=page.waitForResponse(r=>r.url().includes('/admin/seasons/preflight?seriesCode=KZ&year=2027'));await readiness.getByRole('button',{name:'Проверить год'}).click();await readiness.getByLabel('Спортивная серия').selectOption('RU');await stale;assert.equal(await readiness.getByText('Разделение сезонов ещё не включено',{exact:true}).count(),0);await readiness.getByRole('button',{name:'Проверить год'}).click();await readiness.getByText('Год 2027 свободен в России',{exact:true}).waitFor();assert.equal(writes.length,beforePreflight);}
  if(width===390||width===1440)await readiness.screenshot({path:join(out,width+'-season-readiness.png')});
  await capture(page,join(out,width+'-catalog.png'));
  await page.getByRole('button',{name:'Тарифы стран',exact:true}).click();await page.getByRole('button',{name:/Россия RU/}).click();await page.getByLabel('Первый класс').waitFor();
  await page.getByLabel('Первый класс').fill('2500,01');
  assert.match(await page.locator('.usd-fee-total strong').innerText(),/4\s500,01 RUB/);
  if(width===390){await page.getByRole('button',{name:'Сохранить новую редакцию'}).click();await page.getByRole('button',{name:'Повторить тот же запрос'}).waitFor();await page.getByRole('button',{name:'Повторить тот же запрос'}).click();await page.waitForFunction(()=>document.querySelector('.usd-fee-card')&&document.body.innerText.includes('Текущая редакция 2'));const sent=writes.filter(w=>w.p===routes.countries+'/RU');assert.equal(sent.length,2);assert.deepEqual(sent[0].body,sent[1].body);assert.equal(sent[0].body.baseMinor,'250001');assert.equal(sent[0].body.expectedCurrentVersionId,'ru-v1');}
  await capture(page,join(out,width+'-country-tariff.png'));
  await page.getByRole('button',{name:'Тарифы этапов',exact:true}).click();await page.getByRole('button',{name:/Этап тестовый/}).click();await page.getByRole('button',{name:'Вернуть тариф страны'}).waitFor();assert.match(await page.locator('.usd-fee-note').last().innerText(),/Выключен/);
  if(width===390){await page.getByRole('button',{name:'Вернуть тариф страны'}).click();assert.equal(writes.filter(w=>w.p===routes.stages+'/s').length,0);await page.getByRole('button',{name:'Подтвердить наследование'}).click();await page.getByRole('button',{name:'Обновить тариф с сервера'}).waitFor();assert.match(await page.getByRole('alert').last().innerText(),/изменился/);await page.getByRole('button',{name:'Обновить тариф с сервера'}).click();await page.getByRole('button',{name:'Вернуть тариф страны'}).waitFor();await page.getByRole('button',{name:'Вернуть тариф страны'}).click();await page.getByRole('button',{name:'Подтвердить наследование'}).click();await page.getByText('Собственная версия пока не задана.',{exact:false}).waitFor();await page.getByRole('button',{name:/Этап тестовый/}).getByText('Тариф страны',{exact:true}).waitFor();await page.getByLabel('Первый класс').waitFor();assert.equal(await page.getByRole('button',{name:'Вернуть тариф страны'}).count(),0);const sent=writes.filter(w=>w.p===routes.stages+'/s');assert.equal(sent.length,2);assert.equal(sent[0].body.mode,'INHERIT');assert.equal(sent[0].body.expectedHostCountryCode,'RU');assert.equal(sent[0].body.baseMinor,undefined);}
  await page.getByText('Страна проведения уже указана и подтверждена.',{exact:true}).waitFor();
  const time=page.locator('.usd-fee-schedule');await time.waitFor();assert.match(await time.innerText(),/02\.01\.2027/);
  if(width===430){assert.match(await time.innerText(),/Местное время не подтверждено/);assert.equal(await time.locator('time').count(),0);assert.doesNotMatch(await time.innerText(),/UTC[+-]/);}
  else if(width===375){assert.match(await time.innerText(),/11:15 · UTC\+3/);assert.match(await time.innerText(),/формату МСК/);assert.equal(await time.locator('time').getAttribute('datetime'),'2027-01-02T08:15:00.000Z');}
  else{assert.match(await time.innerText(),/00:30 · UTC\+5/);assert.match(await time.innerText(),/Asia\/Yekaterinburg/);assert.equal(await time.locator('time').getAttribute('datetime'),'2027-01-01T19:30:00.000Z');}
  if(width===390||width===1440)await page.locator('section[aria-label="Страна проведения"]').screenshot({path:join(out,width+'-schedule-card.png')});
  await capture(page,join(out,width+'-stage-tariff.png'));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'no horizontal overflow');assert.deepEqual(errors,[]);await ctx.close();console.log(engine,width,'catalog, price, stage PASS');
 }
 const {page,ctx,reads}=await fixture(390,{...baseUser,id:'staff',role:'PARTICIPANT',customRoleId:'staff',customRole:{id:'staff',name:'Staff',key:'staff',permissions:{siteSettings:['*'],stages:['view']}}});
 await page.getByRole('heading',{name:'Недостаточно прав'}).waitFor();assert.equal(reads.filter(x=>x.startsWith('/competition-contexts/admin')||x.startsWith('/entry-fees/admin')).length,0);await ctx.close();console.log(engine,'custom staff direct route denied PASS');
}finally{await browser.close();await new Promise(r=>server.close(r))}
