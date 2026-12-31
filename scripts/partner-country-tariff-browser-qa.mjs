import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {assertPartnerAdminLayout} from './partner-admin-browser-layout.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-partner-country-tariff-qa'),enabled=process.env.USD_QA_PARTNER_COUNTRY_TARIFF_UI==='1';await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch(getBrowserLaunchOptions());
const target={id:'synthetic-partner',email:'partner@example.invalid',role:'PARTICIPANT',sportAuthorityMode:'SCOPED',isActive:true,emailVerifiedAt:'2026-01-01',createdAt:'2026-01-01T10:00:00Z',customRoleId:null,customRole:null,participantId:null};
const scope={countryCode:'KZ',seriesCode:'USD_KZ'};
const calendar={capability:'NATIONAL_CALENDAR_READ_ONLY_V1',role:'PARTNER',...scope,stageId:null,readAuthorized:true,writeAuthorized:false,globalAuthority:false,stages:[]};
const calendarPath='/competition-contexts/regional-staff/read/calendar',base='/entry-fees/partner',workspace='/participant/partner-tariffs';
const date='2026-12-31T12:00:00.000Z';
function fixture(){
 const version={id:'country01',countryCode:'KZ',revision:1,currencyCode:'KZT',currencyExponent:2,enabled:true,baseMinor:'1000000',additionalClassMinor:'250000',createdAt:date};
 const country={code:'KZ',name:'Казахстан',isEnabled:true,currencyCode:'KZT',currencyExponent:2,expectedCurrencyExponent:2,current:version};
 const override={...version,id:'stageversion01',stageId:'stage01',baseMinor:'1100000'};
 const stage={id:'stage01',name:'Алматы · Открытие сезона',stageNumber:1,status:'DRAFT',isDeleted:false,season:{id:'season01',name:'Сезон 2027',year:2027,seriesCode:scope.seriesCode},hostCountryCode:'KZ',country,override,inheritedCountryTariff:version,effective:override};
 return {version,country,stage,override};
}
function common(p,json){
 if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
 if(p==='/market/status')return json({enabled:false});
 return null;
}
async function testViewport(width){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'}),calls=[],unexpected=[],errors=[];
 await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 const f=fixture();let deny=false,rev=1;
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:target});if(p==='/auth/me')return json(target);if(p==='/participants/me')return json({participant:null});
  if(p.startsWith('/entry-fees/admin/')||p.startsWith('/competition-contexts/admin/')||p.startsWith('/competition-contexts/partner/event-drafts')){unexpected.push([m,p]);return json({message:'Forbidden'},403);}
  if(p===calendarPath)return json(calendar);
  if(p.startsWith(base+'/')){
   calls.push({p,m});
   if(deny)return json({message:'Denied'},403);
   if(p===base+'/countries')return json({items:[f.country]});
   if(p===base+'/countries/KZ'){
    if(m==='PUT'){const b=r.request().postDataJSON();assert.equal(b.currencyCode,'KZT');assert.equal(b.expectedCurrentVersionId,f.country.current.id);const old=f.country.current;f.country.current={...old,id:'version02',revision:++rev,baseMinor:b.baseMinor,additionalClassMinor:b.additionalClassMinor,enabled:b.enabled};f.stage.inheritedCountryTariff=f.country.current;return json({operationId:b.operationId,mode:b.mode,originalVersionId:old.id,resultVersionId:f.country.current.id,version:f.country.current,createdAt:date})}
    assert.equal(m,'GET');return json({country:f.country,current:f.country.current,history:{items:[f.country.current],nextBeforeRevision:null}});
   }
   if(p===base+'/stages'){assert.equal(m,'GET');assert.equal(u.search,'?page=1');return json({items:[f.stage],pagination:{page:1,limit:50,total:1,pages:1}});}
   if(p===base+'/stages/stage01'){
    if(m==='PUT'){const b=r.request().postDataJSON();assert.equal(b.mode,'INHERIT');assert.equal(b.expectedHostCountryCode,'KZ');assert.equal(b.expectedSeasonId,'season01');assert.equal(b.expectedSeriesCode,scope.seriesCode);assert.equal(b.expectedCurrentVersionId,f.override.id);f.stage.override=null;f.stage.effective=f.country.current;return json({operationId:b.operationId,mode:'INHERIT',originalVersionId:f.override.id,resultVersionId:null,version:null,createdAt:date})}
    assert.equal(m,'GET');return json({stage:f.stage,history:{items:[f.override],nextBeforeRevision:null}});
   }
   unexpected.push([m,p]);return json({message:'Unknown test-only path'},404);
  }
  if(m!=='GET'){unexpected.push([m,p]);return r.abort()}return common(p,json)??json([]);
 });
 try{
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
  if(!enabled){await page.goto(origin+workspace);await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();await assertPartnerAdminLayout(page);assert.equal(calls.length,0);assert.deepEqual(unexpected,[]);return;}
  await page.goto(origin+'/participant');await page.getByRole('link',{name:'Открыть региональный календарь'}).click();await page.getByRole('link',{name:'Открыть тарифы'}).click();
  await page.getByRole('button',{name:'Сохранить новую редакцию'}).waitFor();await assertPartnerAdminLayout(page);
  await page.getByLabel('Первый класс').fill('12000');await page.getByLabel('Каждый дополнительный класс').fill('3000');await page.getByRole('button',{name:'Сохранить новую редакцию'}).click();await page.getByText('Данные сверены с сервером.',{exact:false}).waitFor();await page.getByLabel('Первый класс').waitFor();
  assert.equal(await page.getByLabel('Первый класс').inputValue(),'12000,00');assert.equal(calls.filter(x=>x.m==='PUT').length,1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  if([390,1440].includes(width))await page.screenshot({path:join(out,width+'-country.png'),fullPage:true});
  await page.getByRole('button',{name:'Тарифы этапов',exact:true}).click();await page.getByRole('button',{name:/Алматы/}).click();await page.getByRole('button',{name:'Вернуть тариф страны'}).waitFor();
  assert.equal(await page.getByLabel('Первый класс').inputValue(),'11000,00');assert.equal(await page.getByText(/Международных этапов в списке нет/).count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await assertPartnerAdminLayout(page);
  if([390,1440].includes(width))await page.screenshot({path:join(out,width+'-stage.png'),fullPage:true});
  await page.getByRole('button',{name:'Вернуть тариф страны'}).click();await page.getByRole('button',{name:'Подтвердить наследование',exact:true}).click();
  await page.getByText('Данные сверены с сервером.',{exact:false}).waitFor();assert.equal(calls.filter(x=>x.m==='PUT').length,2);
  if(width===390){
   deny=true;await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();assert.equal(await page.getByText('Алматы · Открытие сезона',{exact:false}).count(),0);
   const count=calls.length;await page.goto(origin+workspace+'?countryCode=RU');await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();assert.equal(calls.length,count);
  }
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await ctx.close()}
}
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await testViewport(width);console.log(engine,width,enabled?'gated':'normal','partner tariffs full route, exact own country and stage, SET and INHERIT, no global authority PASS')}}finally{await browser.close();await new Promise(r=>server.close(r))}
