import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-stage-host-country-qa');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch({headless:true});
const user={id:'synthetic-admin',email:'qa@example.invalid',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',emailVerifiedAt:'2026-01-01'};
const hostPath='/competition-contexts/admin/stages/s/host-country',stagePath='/entry-fees/admin/stages';
async function fixture(width,protectedHistory=false){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 let host=null,seasonId='season',conflict=true;const writes=[],reads=[],errors=[];
 const country={code:'KZ',name:'Казахстан',isEnabled:false,currencyCode:'KZT',currencyExponent:null,expectedCurrencyExponent:2,current:null};
 const stage=()=>({id:'s',name:'Тестовый этап Казахстана',stageNumber:1,status:'DRAFT',isDeleted:false,season:{id:seasonId,name:'2027',year:2027,seriesCode:'KZ'},hostCountryCode:host,country:host?country:null,override:null,inheritedCountryTariff:null,effective:null});
 const eligibility=()=>({stageId:'s',seasonId,seriesCode:'KZ',hostCountryCode:host,eligibleCountry:{code:'KZ',name:'Казахстан',isEnabled:false},canChange:!host&&!protectedHistory,reasonCode:protectedHistory?'STAGE_HOST_HISTORY_PROTECTED':host?'STAGE_HOST_ALREADY_CONFIGURED':null});
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url()),method=r.request().method(),p=u.pathname;if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
 reads.push(p);const json=(data,status=200)=>r.fulfill({status,json:data});
 if(p==='/auth/refresh')return json({accessToken:'synthetic',user});if(p==='/auth/me')return json(user);
 if(p==='/competition-contexts/admin/catalog')return json({version:1,capability:'DRAFT_ADMIN_ONLY',countries:[],internationalSeries:[]});
 if(p==='/entry-fees/admin/countries')return json({items:[country]});
 if(p===stagePath)return json({items:[stage()],pagination:{page:1,limit:20,total:1,pages:1}});
 if(p===stagePath+'/s')return json({stage:stage(),history:{items:[],nextBeforeRevision:null}});
 if(p===hostPath&&method==='GET')return json(eligibility());
 if(p===hostPath&&method==='PUT'){const body=r.request().postDataJSON();writes.push(body);assert.deepEqual(body,{expectedSeasonId:seasonId,expectedSeriesCode:'KZ',expectedHostCountryCode:null,hostCountryCode:'KZ'});if(conflict){conflict=false;seasonId='season2';return json({code:'STAGE_HOST_CONTEXT_CHANGED'},409)}host='KZ';return json({message:'Lost confirmation'},503)}
 if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});if(p==='/market/status')return json({enabled:false});if(p==='/admin/inbox/summary')return json({unread:0});if(method!=='GET')return r.abort();return json([]);
 });const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto(origin+'/admin/country-tariffs');await page.getByRole('button',{name:'Тарифы этапов',exact:true}).click();await page.getByRole('button',{name:/Тестовый этап Казахстана/}).click();return {ctx,page,writes,reads,errors};
}
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,1440').split(',').map(Number)){
 const {ctx,page,writes,reads,errors}=await fixture(width);const card=page.getByRole('region',{name:'Страна проведения'}),save=card.getByRole('button',{name:'Сохранить страну проведения'});await card.getByLabel('Подтверждённая страна').waitFor();assert.equal(await save.isDisabled(),true);await card.getByLabel('Подтверждённая страна').selectOption('KZ');assert.equal(await save.isDisabled(),true);await card.getByRole('checkbox').check();assert.equal(await save.isEnabled(),true);await card.scrollIntoViewIfNeeded();await card.screenshot({path:join(out,width+'-host-country.png')});
 if(width===390){await save.click();await card.getByText('Контекст этапа изменился.',{exact:false}).waitFor();await card.getByLabel('Подтверждённая страна').waitFor();assert.equal(writes.length,1);assert.equal(await card.getByRole('checkbox').isChecked(),false);assert.equal(await save.isDisabled(),true);await card.getByLabel('Подтверждённая страна').selectOption('KZ');await card.getByRole('checkbox').check();await save.click();await card.getByText('Страна проведения подтверждена актуальной карточкой сервера.',{exact:false}).waitFor();await card.getByText('Страна проведения уже указана и подтверждена.',{exact:true}).waitFor();assert.equal(writes.length,2);assert.equal(writes[1].expectedSeasonId,'season2');assert.equal(await save.count(),0);assert.ok(reads.filter(x=>x===stagePath+'/s').length>=3);await card.screenshot({path:join(out,width+'-host-country-confirmed.png')});}
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);await ctx.close();console.log(engine,width,'host country explicit selection/CAS/readback PASS');}
 const protectedPage=await fixture(390,true);const card=protectedPage.page.getByRole('region',{name:'Страна проведения'});await card.getByText('История этапа защищена.',{exact:false}).waitFor();assert.equal(await card.getByRole('button',{name:'Сохранить страну проведения'}).count(),0);assert.equal(protectedPage.writes.length,0);await protectedPage.ctx.close();console.log(engine,'history protected PASS');
}finally{await browser.close();await new Promise(r=>server.close(r))}
