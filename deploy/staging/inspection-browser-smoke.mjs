import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { origin, inspectionStage, inspectionClass, replacementClass, inspectionBrowserRoute } from './inspection-browser-routes.mjs';

const require=createRequire('/tooling/browser-test.cjs');
const {chromium}=require('playwright');
const pin=process.env.USD_CANDIDATE_TLS_SPKI;
const password=process.env.USD_CANDIDATE_JUDGE_PASSWORD;
const sha=process.env.USD_EXPECTED_CANDIDATE;
assert.match(pin??'',/^[A-Za-z0-9+/]{43}=$/);
assert.match(password??'',/^[a-f0-9]{48}$/);
assert.match(sha??'',/^[a-f0-9]{40}$/);
const base='http://stage-api:3000';
const email='candidate-judge@example.invalid';

function request(method,path,bearer,body){
 return fetch(base+path,{
  method, redirect:'error', signal:AbortSignal.timeout(10000),
  headers:{Origin:origin,...(bearer?{Authorization:bearer}:{}),...(body?{'Content-Type':'application/json'}:{})},
  body:body?JSON.stringify(body):undefined,
 });
}
async function json(method,path,status,bearer,body){
 const response=await request(method,path,bearer,body);
 assert.equal(response.status,status,method+' '+path+' returned an unexpected status');
 return response.json();
}
assert.equal((await json('GET','/release',200)).revision,sha);
const session=await json('POST','/auth/login',201,null,{email,password});
assert.equal(session.user.id,'candidate-staff-judge');
const bearer='Bearer '+session.accessToken;
const racer=await json('POST','/registrations/on-site/profile',201,bearer,{
 firstName:'Проверка',lastName:'Браузерная',brand:'Lada',model:'Granta',registrationCountry:'RU',
 registrationNumber:'А557ВС77',privacyConsent:true,termsAccepted:true,
});
assert.equal((await json('GET','/stages',200,bearer)).find(stage=>stage.id===inspectionStage)?.registrationOpen,false);
const feeQuotePath='/registrations/on-site/fee-quote';
const quoteInput={stageId:inspectionStage,participantId:racer.participantId,carId:racer.carId,classIds:[inspectionClass]};
// The real scoped quote API must work while central entry fees are disabled.
assert.deepEqual(await json('POST',feeQuotePath,200,bearer,quoteInput),{status:'DISABLED'});
const protocolPath='/results/admin/stage/'+inspectionStage;
const rosterPath='/registrations?stageId='+inspectionStage+'&status=ACTIVE';
assert.deepEqual(await json('GET',rosterPath,200,bearer),[],'fixture starts with no registration');
let registration;
const inspectionPath=()=>'/inspections/registration/'+(registration?.id??'');
const classPath=()=>inspectionPath()+'/classes';

const browser=await chromium.launch({args:['--disable-background-networking','--ignore-certificate-errors-spki-list='+pin]});
try{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'ru-RU',serviceWorkers:'block'});
 const external=new Set(), errors=[];
 let writes=0,readbacks=0,classWrites=0,classReadbacks=0,skippedRead=false,committedId='';
 let intakeWrites=0,intakeReadbacks=0,quoteReads=0;
 let scoreWrites=0,scoreReadbacks=0,scoreClassId='',scoreId='';
 await context.route('**/*',async route=>{
  const req=route.request(), url=new URL(req.url());
  if(url.origin!==origin){external.add(url.origin);return route.abort('blockedbyclient')}
  const method=req.method();
  const scopedWrite=method==='POST'&&['/__staging_api/registrations','/__staging_api/inspections','/__staging_api/results','/__staging_api'+feeQuotePath].includes(url.pathname)
    ||method==='PATCH'&&url.pathname==='/__staging_api'+classPath();
  const body=scopedWrite?req.postDataJSON():undefined;
  const target=inspectionBrowserRoute(method,url,registration?.id??'',body,scoreClassId,racer);
  if(!target)return route.continue();
  try{
   if(method==='POST'&&target==='/registrations'&&++intakeWrites!==1)throw new Error('browser attempted a second registration');
   if(method==='POST'&&target==='/inspections'&&++writes!==1)throw new Error('browser attempted a second decision');
   if(method==='POST'&&target==='/results'&&++scoreWrites!==1)throw new Error('browser attempted a second measurement');
   if(method==='PATCH'&&++classWrites!==1)throw new Error('browser attempted a second class update');
   if(target===inspectionPath()&&committedId&&!skippedRead){
    skippedRead=true;
    return route.abort('failed');
   }
   const authorization=(await req.allHeaders()).authorization;
   if(!authorization)throw new Error('browser did not use an authenticated session');
   const response=await request(method,target,authorization,body);
   if(method==='POST'&&target===feeQuotePath){
    assert.equal(response.status,200,'real judge fee quote API did not accept synthetic scope');
    const quote=await response.json();
    assert.deepEqual(quote,{status:'DISABLED'},'this legacy fixture requires explicit disabled fee response');
    quoteReads++;
    return route.fulfill({status:200,json:quote});
   }
   if(method==='POST'&&target==='/registrations'){
    assert.equal(response.status,201,'real API did not accept the on-site registration');
    registration=await response.json();
    assert.match(registration.id,/^[a-zA-Z0-9_-]+$/);
    assert.equal(registration.source,'ON_SITE');
    return route.abort('failed');
   }
   if(target==='/participants/lookup'&&response.ok){
    const people=await response.json();
    return route.fulfill({status:200,json:people.filter(person=>person.id===racer.participantId)});
   }
   if(method==='POST'&&target==='/results'){
    assert.equal(response.status,201,'real API did not accept the measurement');
    const score=await response.json();
    assert.equal(Number(score.value),153.125);
    assert.ok(score.id);
    scoreId=score.id;
    return route.abort('failed');
   }
   if(method==='POST'){
    assert.equal(response.status,201,'real API did not accept the browser decision');
    const stored=await response.json();
    assert.ok(stored.id,'real API did not return an inspection ID');
    assert.equal(stored.status,'PASSED');
    committedId=stored.id;
    return route.abort('failed');
   }
   if(method==='PATCH'){
    assert.equal(response.status,200,'real API did not accept the replacement class');
    const changed=await response.json();
    assert.equal(changed.registrationId,registration.id);
    assert.deepEqual(changed.classes.map(row=>row.id),[replacementClass]);
    return route.abort('failed');
   }
   if(target===inspectionPath()&&response.ok)readbacks++;
   if(target===rosterPath&&registration?.id&&response.ok)intakeReadbacks++;
   if(target===rosterPath&&classWrites===1&&response.ok)classReadbacks++;
   if(target===protocolPath&&scoreId&&response.ok)scoreReadbacks++;
   return route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
  }catch(error){errors.push(error.message);return route.abort('failed')}
 });
 const page=await context.newPage();page.setDefaultTimeout(15000);
 page.on('pageerror',error=>errors.push(error.message));
 const view='/admin/inspections?stageId='+inspectionStage+'&register=1';
 await page.goto(origin+'/login?next='+encodeURIComponent(view),{waitUntil:'domcontentloaded'});
 await page.locator('input[type="email"]').fill(email);
 await page.locator('input[type="password"]').fill(password);
 const auth=page.waitForResponse(response=>response.url()===origin+'/__staging_api/auth/login');
 const cookie=page.getByRole('button',{name:'Только необходимые',exact:true});
 if(await cookie.isVisible())await cookie.click();
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 assert.equal((await auth).status(),201);
 await page.waitForURL(url=>url.origin===origin&&url.pathname==='/admin/inspections');
 const intake=page.locator('.walk-in-journey');
 await intake.getByRole('searchbox',{name:'Поиск по ФИО, команде или телефону',exact:true}).fill('Браузерная');
 await intake.locator('.registration-profile-choice').click();
 await intake.getByRole('combobox',{name:'Автомобиль',exact:true}).click();
 await intake.getByRole('option',{name:/Granta/}).click();
 const consents=intake.locator('#walk-in-identity .consent-option input');
 await consents.first().waitFor();
 assert.equal(await consents.count(),4);
 for(const box of await consents.all())await box.check();
 await intake.getByRole('button',{name:'Продолжить',exact:true}).click();
 const quoteResponse=page.waitForResponse(response=>response.url()===origin+'/__staging_api'+feeQuotePath&&response.request().method()==='POST');
 await intake.locator('#walk-in-classes').getByRole('checkbox',{name:/Synthetic live class/}).check();
 const quoted=await quoteResponse;
 assert.equal(quoted.status(),200,'browser fee quote must reach real staging API, not fallback gateway');
 assert.deepEqual(await quoted.json(),{status:'DISABLED'});
 assert.ok(quoteReads>=1);
 await intake.getByRole('button',{name:'Зарегистрировать и к инспекции',exact:true}).click();
 await intake.getByText('Сервер подтвердил вашу регистрацию, состав классов и номер.',{exact:false}).waitFor();
 assert.equal(intakeWrites,1);
 assert.ok(intakeReadbacks>=1);
 const registered=await json('GET',rosterPath,200,bearer);
 assert.deepEqual(registered.map(row=>[row.id,row.status,row.source,row.carId,row.participantId,row.consentCapturedByUserId]),
  [[registration.id,'ACTIVE','ON_SITE',racer.carId,racer.participantId,session.user.id]]);
 assert.ok(registered[0].participantNumber>0);
 assert.equal((await request('GET','/registrations/'+registration.id,bearer)).status,403,
  'custom judge must not bypass the participant-ownership endpoint');
 const readPath=inspectionPath();
 assert.equal((await request('GET',readPath,bearer)).status,404,'fixture must start pending');
 await intake.getByRole('button',{name:'Открыть сохранённую регистрацию',exact:true}).click();
 const card=page.locator('.inspection-operation-detail');
 await card.getByText('Инспекция ожидает проверки',{exact:true}).waitFor();
 await card.getByRole('button',{name:'Подтвердить: прошёл',exact:true}).click();
 await card.getByText('Не удалось сверить допуск.',{exact:false}).waitFor();
 assert.equal(await card.getByRole('button',{name:'Подтвердить: прошёл',exact:true}).isDisabled(),true);
 await card.getByRole('button',{name:'Сверить сохранение инспекции',exact:true}).click();
 await card.getByText('Инспекция подтверждена сервером. Повторять запись не нужно.',{exact:true}).waitFor();
 await card.getByText('Автомобиль допущен',{exact:true}).waitFor();
 assert.equal(writes,1);
 assert.equal(skippedRead,true);
 assert.ok(readbacks>=1);
 const stored=await json('GET',readPath,200,bearer);
 assert.equal(stored.id,committedId);
 assert.equal(stored.status,'PASSED');
 assert.equal(stored.checkedByUserId,session.user.id);
 await card.getByRole('button',{name:'Изменить классы и направления',exact:true}).click();
 await card.getByRole('combobox',{name:'Класс направления SPL',exact:true}).selectOption('');
 await card.getByRole('combobox',{name:'Класс направления BFSPL',exact:true}).selectOption(replacementClass);
 await card.getByRole('button',{name:'Сохранить классы',exact:true}).click();
 await card.getByText('Сервер подтвердил обновлённые классы. Повторное сохранение не нужно.',{exact:true}).waitFor();
 await card.getByText('Synthetic replacement class',{exact:true}).waitFor();
 assert.equal(classWrites,1);
 assert.ok(classReadbacks>=1);
 const latest=(await json('GET',rosterPath,200,bearer)).find(row=>row.id===registration.id);
 assert.deepEqual(latest.classes.map(row=>row.classId),[replacementClass]);
 assert.equal(latest.inspection?.id,committedId,'changing class must preserve the admitted inspection');
 assert.equal(latest.inspection?.status,'PASSED');
 scoreClassId=latest.classes[0].id;
 assert.match(scoreClassId,/^[a-zA-Z0-9_-]+$/);
 await card.getByRole('button',{name:'Перейти к судейству этого участника',exact:true}).click();
 await page.waitForURL(url=>url.origin===origin&&url.pathname==='/admin/results');
 const wizard=page.locator('.judging-entry-wizard');
 await wizard.getByRole('heading',{name:'Замер BFSPL',exact:true}).waitFor();
 await wizard.getByRole('spinbutton',{name:'Значение результата'}).fill('153.125');
 await wizard.getByRole('button',{name:'Подтвердить и сохранить измерение',exact:true}).click();
 await page.getByText('Сервер подтвердил измерение в протоколе. Повторная запись не нужна.',{exact:true}).waitFor();
 assert.equal(scoreWrites,1);
 assert.ok(scoreReadbacks>=1);
 const scores=await json('GET',protocolPath,200,bearer);
 assert.deepEqual(scores.map(row=>[row.id,row.registrationId,row.registrationClassId,Number(row.value),row.createdByUserId]),
  [[scoreId,registration.id,scoreClassId,153.125,session.user.id]]);
 assert.deepEqual([...external],[]);
 assert.deepEqual(errors,[]);
 console.log('Private HTTPS judge UI recovered a committed registration, inspection, class change and measurement, with one write per action.');
}finally{await browser.close()}
