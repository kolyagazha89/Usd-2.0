import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-national-intake-qa'),enabled=process.env.USD_QA_NATIONAL_INTAKE_UI==='1';await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1'),path=resolve(dist,'.'+decodeURIComponent(u.pathname));if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();const f=path===dist||!extname(path)?join(dist,'index.html'):path;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'webkit',browser=await pw[engine].launch(getBrowserLaunchOptions());
const admin={id:'synthetic-admin',email:'qa@example.invalid',role:'ADMIN',sportAuthorityMode:'LEGACY_RU',emailVerifiedAt:'2026-01-01',customRoleId:null,customRole:null};
const endpoint='/competition-contexts/admin/national-registration-intake/readiness',lookupEndpoint='/competition-contexts/admin/national-registration-intake/lookup',route='/admin/national-registration-intake',scope={countryCode:'BY',seriesCode:'USD_BY',seasonId:'season-by',stageId:'stage-by'};
const flags={snapshotOnly:true,registrationAuthorized:false,numberReservationAuthorized:false,paymentAuthorized:false,staffAuthorityGranted:false,legalAcceptanceCaptured:false};
const season={id:scope.seasonId,seriesCode:scope.seriesCode,year:2027,name:'Сезон Беларуси',status:'ACTIVE',isActive:true,stageCount:2};
const stage={id:scope.stageId,seasonId:scope.seasonId,seriesCode:scope.seriesCode,stageNumber:1,name:'Минский этап',city:'Минск',date:'2027-05-10T12:00:00.000Z',hostCountryCode:'BY',status:'PUBLISHED',registrationOpen:true,kind:'REGULAR',isActiveFinal:false,schedule:null};
const base={...scope,...flags,selectedClassCount:2,numberPlan:{primaryClassCount:2,requiredNumberCount:1}};
const ready={...base,status:'EVIDENCE_READY',blockers:[],diagnosticAmount:{currencyCode:'BYN',currencyExponent:2,totalMinor:'35000',lines:[{kind:'BASE',quantity:1,unitMinor:'20000',totalMinor:'20000'},{kind:'ADDITIONAL_CLASS',quantity:1,unitMinor:'15000',totalMinor:'15000'}]}};
const token='a'.repeat(48),qrValue='https://app.usd-russia.ru/usd-id/'+token;
const frontendRequire=createRequire(resolve('frontend/package.json')),React=frontendRequire('react'),{renderToStaticMarkup}=frontendRequire('react-dom/server'),{QRCodeSVG}=frontendRequire('qrcode.react');
const qrMarkup=renderToStaticMarkup(React.createElement(QRCodeSVG,{value:qrValue,size:256,marginSize:4,level:'M'})).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ');
const lookupRaw={...scope,...flags,participant:{id:'person-known',displayName:'Тестовый Участник'},cars:[{id:'car-known',brand:'Lada',model:'Granta'}],classes:[{id:'class-one',name:'SPL'},{id:'class-two',name:'BFSPL'}]};
async function captureTop(page,file){
 await page.evaluate(()=>{window.scrollTo({top:0,behavior:'instant'});for(const element of document.querySelectorAll('.main,main.content'))element.scrollTo({top:0,behavior:'instant'});});
 await page.waitForFunction(()=>{const containers=[document.scrollingElement,...document.querySelectorAll('.main,main.content')].filter(Boolean);if(window.scrollY>1||containers.some(el=>el.scrollTop>1)){window.scrollTo({top:0,behavior:'instant'});for(const element of containers)element.scrollTo({top:0,behavior:'instant'});return false;}const top=document.querySelector('.topbar'),heading=document.querySelector('.page-heading h1');if(!top||!heading)return false;const t=top.getBoundingClientRect(),h=heading.getBoundingClientRect();return Math.abs(t.top)<=1&&h.top>=t.bottom-1&&h.right<=innerWidth+1;},null,{timeout:4000});
 await page.screenshot({path:file,fullPage:true});
}
async function run(width){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',serviceWorkers:'block'});await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 const reads=[],posts=[],lookups=[],unexpected=[],errors=[];let mode='hold',lookupMode='legal';
 if(width===390)await ctx.addInitScript(({qrMarkup})=>{
  // Deterministic local QR pixels with an isolated synthetic camera. Real decoder,
  // no physical camera hardware or media upload in this test.
  const source=document.createElement('canvas');source.width=256;source.height=256;
  const image=new Image();const ready=new Promise((ok,fail)=>{image.onload=()=>{source.getContext('2d').drawImage(image,0,0,256,256);ok()};image.onerror=fail});image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(qrMarkup);
  window.__qaCameraStopped=0;
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{await ready;const stream=new MediaStream();Object.defineProperty(stream,'getTracks',{value:()=>[{stop(){window.__qaCameraStopped++}}]});return stream}}});
  Object.defineProperty(HTMLMediaElement.prototype,'readyState',{configurable:true,get:()=>2});
  Object.defineProperty(HTMLVideoElement.prototype,'videoWidth',{configurable:true,get:()=>256});
  Object.defineProperty(HTMLVideoElement.prototype,'videoHeight',{configurable:true,get:()=>256});
  HTMLMediaElement.prototype.play=()=>Promise.resolve();
  const original=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(image,...args){return original.call(this,image instanceof HTMLVideoElement?source:image,...args)};
 },{qrMarkup});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(data,status=200)=>r.fulfill({status,json:data});if(p==='/auth/refresh')return json({accessToken:'synthetic',user:admin});if(p==='/auth/me')return json(admin);
  if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
  if(p==='/market/status')return json({enabled:false});if(p==='/admin/inbox/summary')return json({unread:0});
  if(p==='/competition-contexts/admin/catalog'){reads.push(p);return json({version:1,capability:'DRAFT_ADMIN_ONLY',countries:[{countryCode:'BY',seriesCode:'USD_BY',seriesName:'USD Беларусь',countryEnabled:true,seriesEnabled:true},{countryCode:'RU',seriesCode:'RU',seriesName:'USD Россия',countryEnabled:true,seriesEnabled:true},{countryCode:'KZ',seriesCode:'USD_KZ',seriesName:'USD Казахстан',countryEnabled:false,seriesEnabled:false}],internationalSeries:[{code:'INT',name:'Международный'}]})}
  if(p==='/competition-contexts/admin/seasons/catalog'){reads.push(p);assert.equal(u.searchParams.get('seriesCode'),'USD_BY');return json({version:1,capability:'READ_ONLY_SEASON_CATALOG',readOnly:true,series:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY'},items:[season],pagination:{page:1,limit:30,total:1,pages:1}})}
  if(p==='/competition-contexts/admin/stages/catalog'){reads.push(p);assert.equal(u.searchParams.get('seriesCode'),'USD_BY');assert.equal(u.searchParams.get('seasonId'),season.id);return json({version:1,capability:'READ_ONLY_STAGE_CATALOG',readOnly:true,series:{code:'USD_BY',kind:'NATIONAL',countryCode:'BY'},season:{id:season.id,year:season.year,seriesCode:'USD_BY'},items:[stage,{...stage,id:'wrong-host',name:'Не тот хозяин',stageNumber:2,hostCountryCode:'RU'}],pagination:{page:1,limit:30,total:2,pages:1}})}
  if(p===lookupEndpoint){assert.equal(m,'POST');assert.equal(u.search,'');const body=r.request().postDataJSON();lookups.push(body);assert.deepEqual(body,{stageId:scope.stageId,expectedCountryCode:scope.countryCode,expectedSeriesCode:scope.seriesCode,usdIdToken:token});
   if(lookupMode==='legal')return json({code:'NATIONAL_INTAKE_LOOKUP_LEGAL_HOLD',message:'Legal hold'},409);
   return json(lookupMode==='wrong'?{...lookupRaw,countryCode:'KZ'}:lookupRaw);
  }
  if(p===endpoint){assert.equal(m,'POST');assert.equal(u.search,'');const body=r.request().postDataJSON();posts.push(body);assert.deepEqual(body,{stageId:scope.stageId,participantId:'person-known',carId:'car-known',classIds:['class-one','class-two']});
   if(mode==='hold')return json({...base,status:'HOLD',blockers:['LEGAL_COUNTRY_POLICY_MISSING','FEE_RUNTIME_DISABLED'],diagnosticAmount:null});
   if(mode==='wrong')return json({...ready,countryCode:'KZ'});return json(ready);
  }
  if(/^\/(participants|cars|classes|registrations)(\/|$)/.test(p)||m!=='GET'){unexpected.push([m,p]);return r.abort()}return json([]);
 });
 try{
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto(origin+route);
 if(!enabled){await page.getByText('Раздел недоступен.',{exact:true}).waitFor();assert.equal(reads.length,0);assert.equal(posts.length,0);assert.equal(lookups.length,0);return}
 await page.getByRole('combobox',{name:'Национальная серия'}).selectOption('USD_BY');assert.equal(await page.getByRole('combobox',{name:'Национальная серия'}).locator('option[value=RU],option[value=USD_KZ],option[value=INT]').count(),0);
 await page.getByRole('combobox',{name:'Сезон',exact:true}).selectOption(season.id);
 await page.getByRole('combobox',{name:'Этап',exact:true}).selectOption(stage.id);assert.equal(await page.getByRole('combobox',{name:'Этап',exact:true}).locator('option[value=wrong-host]').count(),0);
 const form=page.getByRole('form',{name:'Диагностический запрос'});const submit=form.getByRole('button',{name:'Проверить готовность'});
 const tokenField=form.getByLabel('USD ID или ссылка из QR',{exact:true}),find=form.getByRole('button',{name:'Найти по USD ID',exact:true}),choices=page.getByRole('region',{name:'Подтверждённые варианты'});
 assert.equal(await submit.isDisabled(),true);
 await tokenField.fill('https://invalid.example/usd-id/'+token);assert.equal(await find.isDisabled(),true);assert.equal(lookups.length,0);
 await tokenField.fill(qrValue);await find.click();await page.getByText(/HOLD: документы страны/).waitFor();assert.equal(await tokenField.inputValue(),'');assert.equal(await choices.count(),0);assert.equal(lookups.length,1);assert.equal(posts.length,0);
 lookupMode='ready';await tokenField.fill(token);await find.click();await choices.getByText('Тестовый Участник',{exact:true}).waitFor();assert.equal(await tokenField.inputValue(),'');assert.doesNotMatch(await page.locator('.national-intake').innerText(),new RegExp(token));assert.equal(lookups.length,2);
 const choose=async()=>{await choices.getByLabel('Активный автомобиль').selectOption('car-known');await choices.getByRole('checkbox',{name:'SPL',exact:true}).check();await choices.getByRole('checkbox',{name:'BFSPL',exact:true}).check()};
 await choose();await submit.click();await page.getByRole('region',{name:'Результат диагностики'}).getByText('HOLD · Есть препятствия',{exact:true}).waitFor();assert.equal(await choices.count(),0,'legal HOLD must hide identity and options');assert.equal(posts.length,1);
 lookupMode='wrong';await tokenField.fill(token);await find.click();await page.getByText(/Не удалось подтвердить сведения по USD ID/).waitFor();assert.equal(await choices.count(),0);assert.equal(await tokenField.inputValue(),'');assert.equal(lookups.length,3);
 lookupMode='ready';if(width===390){await form.getByRole('button',{name:'Камера',exact:true}).click();await choices.getByText('Тестовый Участник',{exact:true}).waitFor({timeout:15000});assert.equal(await page.getByRole('region',{name:'Сканирование USD ID'}).count(),0);assert.ok(await page.evaluate(()=>window.__qaCameraStopped>=1),'camera tracks stopped after decoder accepted code')}else{await tokenField.fill(token);await find.click();await choices.waitFor()}
 await choose();mode='ready';await submit.click();await page.getByRole('region',{name:'Результат диагностики'}).getByText('Диагностические условия подтверждены',{exact:true}).waitFor();assert.equal(posts.length,2);assert.equal(lookups.length,4);
 if([390,1440].includes(width))await captureTop(page,join(out,width+'-intake-lookup.png'));
 await form.getByRole('button',{name:'Известные ID'}).click();assert.equal(await choices.count(),0);assert.equal(await page.getByRole('region',{name:'Результат диагностики'}).count(),0);mode='hold';const manualBase=posts.length;
 assert.equal(await submit.isDisabled(),true);await form.getByLabel('ID участника',{exact:true}).fill('person-known');await form.getByLabel('ID автомобиля',{exact:true}).fill('car-known');await form.getByLabel(/ID классов/).fill('class-one,class-one');assert.equal(await submit.isDisabled(),true);
 await form.getByLabel(/ID классов/).fill('class-one\nclass-two');await submit.click();const result=page.getByRole('region',{name:'Результат диагностики'});await result.getByText('HOLD · Есть препятствия',{exact:true}).waitFor();
 assert.equal(posts.length,manualBase+1);assert.match(await result.innerText(),/Нет утверждённого правового основания/);assert.match(await result.innerText(),/Сумма не выставляется/);assert.doesNotMatch(await result.innerText(),/350,00|person-known|car-known|class-one/);
 if([390,1440].includes(width))await captureTop(page,join(out,width+'-intake-hold.png'));
 mode='ready';await submit.click();await result.getByText('Диагностические условия подтверждены',{exact:true}).waitFor();assert.equal(posts.length,manualBase+2);assert.match(await result.innerText(),/350,00 BYN/);assert.match(await result.innerText(),/Без резерва/);assert.match(await result.innerText(),/не счёт, не платёж/);
 if([390,1440].includes(width))await captureTop(page,join(out,width+'-intake-ready.png'));
 mode='wrong';await submit.click();await page.getByRole('alert').filter({hasText:'Не удалось получить подтверждённый результат'}).waitFor();assert.equal(await result.count(),0);assert.equal(posts.length,manualBase+3);
 mode='ready';await submit.click();await result.waitFor();await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));assert.equal(await result.count(),0);assert.equal(await form.getByLabel('ID участника',{exact:true}).inputValue(),'');
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));assert.equal(await submit.isDisabled(),true);assert.equal(posts.length,manualBase+4);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 }finally{await ctx.close()}
}
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){await run(width);console.log(engine,width,enabled?'gated':'normal','national intake exact USD ID, local scan, legal HOLD, diagnostic amount, no writes or broad lookups PASS')}}finally{await browser.close();await new Promise(r=>server.close(r))}
