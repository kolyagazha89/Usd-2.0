import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const playwright=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.DIST||'frontend/dist'),out=resolve(process.env.DEST||'/tmp/usd-member-resource-state-qa');
const engine=process.env.ENGINE||'chromium',audit=process.env.AUDIT==='1';
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer(async(req,res)=>{try{
 const path=new URL(req.url,'http://localhost').pathname,disk=resolve(dist,'.'+(extname(path)?path:'/index.html'));
 if(!disk.startsWith(dist+sep))return void res.writeHead(404).end();
 const body=await readFile(disk);res.writeHead(200,{'Content-Type':types[extname(disk)]??'application/octet-stream'}).end(body);
}catch{res.writeHead(404).end()}});
await mkdir(out,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await playwright[engine].launch(getBrowserLaunchOptions());
const participant={id:'fixture-person',firstName:'Тестовый',lastName:'Участник',city:'Тюмень',phone:'+79000000000',isPublic:true};
const user={id:'fixture-user',email:'fixture@example.invalid',role:'PARTICIPANT',participantId:participant.id};
const car={id:'fixture-car',brand:'Lada',model:'2107',isActive:true,isPublic:true,configurations:[]};
const stage={id:'fixture-stage',name:'Тестовый этап',city:'Тюмень',date:'2027-01-15',registrationOpen:true,status:'REGISTRATION'};
const registration={id:'fixture-reg',status:'ACTIVE',participantNumber:35,carId:car.id,car,participant,stageId:stage.id,stage,numbers:[],classes:[],results:[]};
const routes=[['overview','/participant'],['personal','/participant?tab=profile&section=personal'],['consents','/participant?tab=profile&section=consents'],['security','/participant?tab=profile&section=security'],['sessions','/participant?tab=profile&section=sessions'],['achievements','/participant?tab=profile&section=achievements'],['notifications','/participant?tab=profile&section=notifications'],['garage','/participant?tab=cars'],['registrations','/participant?tab=registrations'],['team','/participant?tab=team']];
try{
 for(const width of (process.env.WIDTHS||'390,1440').split(',').map(Number)){
  participant.firstName='Тестовый';const context=await browser.newContext({viewport:{width,height:width<600?844:1000},serviceWorkers:'block',reducedMotion:'reduce'});
  const errors=[],failed=new Set();let populated=true,hold=null,release=null,observedHold=false,writes=0;
  try{
   await context.addInitScript(()=>localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2'));
   await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname;
    if(url.origin===base)return route.continue();
    if(!isCandidateApiRequest(url))return route.abort();
    if(req.method()!=='GET'&&p!=='/auth/refresh'){writes++;return route.fulfill({status:405,json:{}})}
    if(hold===p){observedHold=true;await new Promise(r=>release=r)}
    if(failed.has(p))return route.fulfill({status:503,json:{message:'Синтетическая ошибка чтения'}});
    if(p==='/participants/me'&&participant.id==='forbidden-fixture-person')return route.fulfill({status:403,json:{message:'Доступ запрещён'}});
    let data=[];
    if(p==='/auth/refresh')data={accessToken:'synthetic-only',user};
    else if(p==='/participants/me')data={participant};
    else if(p==='/participants/me/cars')data=populated?[car]:[];
    else if(p==='/registrations/me')data=populated?[registration]:[];
    else if(p==='/stages/public')data=[stage];
    else if(p==='/participants/me/historical-final-configuration')data={required:false};
    else if(p==='/auth/legal-consent')data={legalReady:true,version:'v-test',privacyAccepted:true,termsAccepted:true};
    else if(p==='/auth/protocol-consent')data={legalReady:true,version:'v-test',accepted:true};
    else if(p==='/auth/newsletter-consent')data={consent:true};
    else if(p==='/teams/mode')data={fullManagement:false};
    else if(p==='/teams/me/selection')data={team:null};
    else if(p==='/teams/options')data=[{name:'Тестовая команда'}];
    else if(p==='/auth/sessions')data=populated?[{id:'session-test',userAgent:'Mozilla/5.0',ipAddress:'192.0.2.1',createdAt:'2026-11-01T10:00:00Z',updatedAt:'2026-12-01T10:00:00Z',isCurrent:true}]:[];
    else if(p==='/participants/me/publication-consent')data={participantId:participant.id,publicProfileEnabled:true,legalReady:true,version:'v-test',recordedAt:'2026-12-01T10:00:00Z',choices:{identity:true},restrictions:''};
    else if(p==='/site-settings'||p==='/site-settings/public')data={settings:{branding:{},catalogs:{},legal:{},homepage:{}}};
    return route.fulfill({json:data});
   });
   const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
   const goto=async path=>{await page.goto(base+path);await page.locator('.participant-portal.usd-member').waitFor();await page.locator('.participant-portal-main h1').first().waitFor();await page.waitForTimeout(500);await page.evaluate(()=>document.fonts.ready)};
   const capture=async (name)=>{await page.screenshot({path:resolve(out,engine+'-'+width+'-'+name+'.png')});const data=await page.locator('.participant-portal-main').evaluate(el=>({overflow:document.documentElement.scrollWidth>innerWidth+1,panels:[...el.querySelectorAll('.participant-section,.account-security-card,.account-security-session-list>li,.member-readiness,.member-race-card,.member-sport-overview .ath-panel')].filter(el=>el.offsetWidth>0).slice(0,12).map(el=>{const s=getComputedStyle(el);return {class:el.className,fill:s.backgroundColor,image:s.backgroundImage,border:s.borderTopColor,radius:s.borderTopLeftRadius,padding:s.padding}})}));console.log(width,name,JSON.stringify(data));assert.equal(data.overflow,false,name+' horizontal overflow');return data};
   if(audit){
    const selected=process.env.AUDIT_ROUTES?routes.filter(([name])=>process.env.AUDIT_ROUTES.split(',').includes(name)):routes;
    for(const [name,path] of selected){await goto(path);await capture(name)}
    populated=false;
    for(const [name,path] of selected.filter(([name])=>['overview','sessions','achievements','garage','registrations','team','notifications'].includes(name))){await goto(path);await capture(name+'-empty')}
    if(!process.env.AUDIT_ROUTES){failed.add('/participants/me');await goto(routes[1][1]);await capture('personal-error');failed.clear();
    failed.add('/registrations/me');await goto(routes[8][1]);await capture('registrations-error');failed.clear();}
   }else{
    failed.add('/participants/me');await goto(routes[1][1]);
    await page.getByRole('heading',{name:'Не удалось загрузить данные профиля'}).waitFor({timeout:5000});
    assert.equal(await page.locator('.member-personal-profile input').count(),0,'failed profile must not show mutable blank form');
    await capture('personal-error');failed.clear();await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
    await page.locator('.member-personal-profile').waitFor();
    const cityInput=page.getByLabel('Город',{exact:true});await cityInput.fill('Черновик города');
    failed.add('/participants/me');await page.getByRole('button',{name:'Обновить данные'}).click();
    await page.getByRole('heading',{name:'Не удалось загрузить данные профиля'}).waitFor();assert.equal(await page.locator('.member-personal-profile input').count(),0);
    failed.clear();participant.firstName='Обновлённое имя';await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();await cityInput.waitFor();assert.equal(await cityInput.inputValue(),'Черновик города','manual refresh must not erase unsaved personal draft');assert.equal(await page.getByLabel('Имя',{exact:true}).inputValue(),'Обновлённое имя','fresh unedited fields must not be overwritten by draft');
    await page.locator('.member-personal-profile input[type=file]').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGPUMLRhIAUwkaR6VMOohiGlAQD7MQC1q+ZGiwAAAABJRU5ErkJggg==','base64')});await page.locator('[data-member-retained=photo]').waitFor();await page.locator('[data-member-retained=photo] img[src^="blob:"]').waitFor();
    failed.add('/participants/me');await page.getByRole('button',{name:'Обновить данные'}).click();await page.getByRole('heading',{name:'Не удалось загрузить данные профиля'}).waitFor();assert.equal(await page.locator('[data-member-retained=photo]').isVisible(),false);assert.equal(await page.locator('[data-member-retained=photo]').getAttribute('inert'),'');failed.clear();await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();await page.locator('[data-member-retained=photo]').waitFor();
    participant.id='other-fixture-person';await page.getByRole('button',{name:'Обновить данные'}).click();await page.getByRole('heading',{name:'Не удалось загрузить данные профиля'}).waitFor();assert.equal(await page.locator('[data-member-retained=photo]').count(),0,'identity drift clears pending photo and object URL owner');
    for(const path of ['/participant/registration?registrationId=fixture-reg','/participant/registration-success?registrationId=fixture-reg']){await page.goto(base+path);await page.getByRole('heading',{name:'Не удалось загрузить регистрацию'}).waitFor();assert.equal(await page.locator('.participant-registration-detail-card,.usd-pass-card').count(),0,'mismatched participant must not present prior registration/pass')}
    await goto(routes[0][1]);await page.getByRole('heading',{name:'Не удалось загрузить обзор'}).waitFor();assert.equal(await page.getByRole('link',{name:'Открыть USD ID',exact:true}).count(),0,'a positive identity mismatch must not offer outage USD ID fallback');assert.equal(await page.locator('.member-pass-card,.member-usd-id-qr').count(),0);
    participant.id='forbidden-fixture-person';await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();await page.getByRole('heading',{name:'Не удалось загрузить обзор'}).waitFor();assert.equal(await page.getByRole('link',{name:'Открыть USD ID',exact:true}).count(),0,'authorization denial must not offer outage fallback');
    participant.id=user.participantId;await goto(routes[1][1]);await page.locator('.member-personal-profile').waitFor();assert.equal(await page.locator('[data-member-retained=photo]').count(),0,'verified new read never restores prior selected photo');
    failed.add('/registrations/me');await goto(routes[8][1]);await page.getByRole('heading',{name:'Не удалось загрузить регистрации'}).waitFor();assert.equal(await page.locator('.participant-registration-list').count(),0);await capture('registrations-error');
    failed.clear();await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();await page.locator('.participant-registration-main').getByText('Тестовый этап',{exact:true}).waitFor();
    hold='/registrations/me';observedHold=false;await page.getByRole('button',{name:'Обновить данные'}).click();await page.locator('.usd-skeleton[data-layout=member-registrations]').waitFor();assert.equal(await page.locator('.participant-registration-main').getByText('Тестовый этап',{exact:true}).count(),0,'refresh must not present stale entries as current');for(let i=0;i<250&&!observedHold;i++)await page.waitForTimeout(20);assert.equal(observedHold,true,'refresh request reached fixture');failed.add('/registrations/me');hold=null;release();release=null;await page.getByRole('heading',{name:'Не удалось загрузить регистрации'}).waitFor();assert.equal(await page.locator('.participant-registration-main').getByText('Тестовый этап',{exact:true}).count(),0);
    for(const path of ['/participant/registration?registrationId=fixture-reg','/participant/registration-success?registrationId=fixture-reg']){await page.goto(base+path);await page.getByRole('heading',{name:'Не удалось загрузить регистрацию'}).waitFor();assert.equal(await page.getByText('Пропуск не найден',{exact:true}).count(),0)}failed.clear();
    failed.add('/participants/me/cars');await goto(routes[7][1]);await page.getByRole('heading',{name:'Не удалось загрузить гараж'}).waitFor();assert.equal(await page.locator('.participant-car-card').count(),0);await capture('garage-error');
    failed.clear();await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();await page.locator('.participant-car-card').first().waitFor();
    await page.getByRole('button',{name:'Объединить автомобили'}).click();await page.getByRole('button',{name:'Объединить автомобили'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Объединить автомобили'}).getAttribute('aria-expanded'),'true');
    failed.add('/participants/me/cars');await page.getByRole('button',{name:'Обновить данные'}).click();await page.getByRole('heading',{name:'Не удалось загрузить гараж'}).waitFor();assert.equal(await page.locator('[data-member-retained=garage]').getAttribute('inert'),'');assert.equal(await page.locator('[data-member-retained=garage]').isVisible(),false);failed.clear();await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();await page.getByRole('button',{name:'Объединить автомобили'}).waitFor();assert.equal(await page.getByRole('button',{name:'Объединить автомобили'}).getAttribute('aria-expanded'),'true','garage working state retained');
    await goto(routes[5][1]);await page.getByRole('button',{name:'Добавить достижение',exact:true}).click();await page.locator('#external-format').fill('Незавершённый формат');
    failed.add('/registrations/me');await page.getByRole('button',{name:'Обновить данные'}).click();await page.getByRole('heading',{name:'Не удалось загрузить достижения'}).waitFor();assert.equal(await page.locator('[data-member-retained=achievements]').getAttribute('inert'),'');assert.equal(await page.locator('#external-format').isVisible(),false);failed.clear();await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();await page.locator('#external-format').waitFor();assert.equal(await page.locator('#external-format').inputValue(),'Незавершённый формат','external achievement draft retained');
    participant.id='other-fixture-person';await page.getByRole('button',{name:'Обновить данные'}).click();await page.getByRole('heading',{name:'Не удалось загрузить достижения'}).waitFor();assert.equal(await page.locator('[data-member-retained=achievements]').count(),0,'identity drift purges retained private subtree');assert.equal(await page.locator('#external-format').count(),0,'identity drift purges private draft');
    participant.id=user.participantId;await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();await page.getByRole('button',{name:'Добавить достижение',exact:true}).waitFor();assert.equal(await page.locator('#external-format').count(),0,'verified new read never restores purged draft');
    await page.reload();await page.getByRole('button',{name:'Добавить достижение',exact:true}).waitFor();assert.equal(await page.locator('#external-format').count(),0,'new document never inherits private draft');
    failed.add('/auth/newsletter-consent');await goto(routes[2][1]);await page.getByRole('heading',{name:'Не удалось загрузить согласие на рассылку'}).waitFor();assert.equal(await page.locator('.profile-consents-newsletter input').count(),0);assert.ok(await page.locator('.publication-preferences').count(),'independent publication consent stays accessible');
    assert.equal(writes,0,'no write while recovering failed reads');
   }
   assert.deepEqual(errors,[],'no browser errors');
  }finally{if(release)release();await context.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
