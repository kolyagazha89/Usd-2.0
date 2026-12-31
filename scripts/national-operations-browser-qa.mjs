import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-national-ops-evidence'),enabled=process.env.USD_QA_NATIONAL_OPERATIONS==='1';
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://127.0.0.1');
 if(u.pathname==='/usd-maintenance-status'||u.pathname==='/usd-maintenance-ready')return res.writeHead(204,{'X-USD-Maintenance':'idle'}).end();
 const p=resolve(dist,'.'+decodeURIComponent(u.pathname));if(p!==dist&&!p.startsWith(dist+sep))return res.writeHead(403).end();
 const f=p===dist||!extname(p)?join(dist,'index.html'):p;const bytes=await readFile(f);res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(bytes);
}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'chromium',browser=await pw[engine].launch(getBrowserLaunchOptions());
const uid=n=>'12345678-9abc-4def-8abc-'+String(n).padStart(12,'0'),uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const time='2027-05-01T10:00:00.000Z',scope={countryCode:'KZ',seriesCode:'KZ',stageId:'stage-kz'};
const initialStage={id:scope.stageId,seasonId:'season',stageNumber:1,name:'Кубок Алматы',city:'Алматы',calendarDate:'2027-05-01',status:'PUBLISHED',revision:time,editable:false};
const terminalStage={...initialStage,id:'terminal-stage',stageNumber:2,name:'Завершённый этап',status:'COMPLETED'};
const season={id:'season',year:2027,name:'Казахстан 2027',status:'ACTIVE',isActive:true};
const participant={id:'profile-self',displayName:'Тестовый спортсмен'},cars=[{id:'car',brand:'Lada',model:'Vesta',configurations:[{id:'config',name:'SPL',version:1}]}],classes=[{id:'class',name:'SPL A'}];
const fee={totalMinor:'200000',currencyCode:'KZT',currencyExponent:2,quoteDigest:'a'.repeat(64)};
const intake='/competition-contexts/partner/national-intake',self='/competition-contexts/national-intake/me',stageRoot='/competition-contexts/partner/stages',setup=stageRoot+'/'+scope.stageId+'/registration-setup';
const setupInitial={stageId:scope.stageId,revision:time,status:'UNCONFIGURED',canOpen:true,canClose:false,classes:[{classId:'class',name:'SPL A',direction:'SPL'}],registrationStartsAt:null,registrationEndsAt:null,onlinePayment:false,configuredClasses:[]};
const person=name=>({id:'synthetic-'+name,email:name+'@example.invalid',role:'PARTICIPANT',sportAuthorityMode:'SCOPED',emailVerifiedAt:time,isActive:true,customRoleId:null,customRole:null,participantId:'profile-'+name});
const judgeFlags={capability:'JUDGE_ASSIGNMENT_CALENDAR_V2',calendarReadAuthorized:true,inspectionAuthorized:false,resultWriteAuthorized:false,globalAuthority:false};
const assignment={...scope,...judgeFlags,assignmentId:uid(1),operationId:uid(2),generation:1,receiptDigest:'c'.repeat(64),createdAt:time,replayed:false,stageId:null,seasonId:null,stageName:null,countryName:'Казахстан',status:'ACTIVE_JUDGE_CALENDAR'};
const stageCal={id:scope.stageId,seasonId:'season',seasonName:'Казахстан 2027',year:2027,stageNumber:1,name:'Кубок Алматы',city:'Алматы',date:time,status:'PUBLISHED'};
const judgeBase='/competition-contexts/judges/me/assignments/'+assignment.assignmentId+'/stages/'+scope.stageId;
const inspection=judgeBase+'/inspection',measurement=judgeBase+'/measurements';
const iFlags={capability:'NATIONAL_STAGE_VEHICLE_INSPECTION_CREATE_V1',globalAuthority:false,resultWriteAuthorized:false};
const mFlags={capability:'NATIONAL_STAGE_PRIVATE_MEASUREMENT_CAPTURE_V1',pendingMeasurementOnly:true,resultWriteAuthorized:false,recordWriteAuthorized:false,rankingAuthorized:false,publicationAuthorized:false,globalAuthority:false,externalNotificationDelivered:false};
async function run(width,actor){
 const ctx=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'}),who=person(actor);
 await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 let stageSetup={...setupInitial},registration=null,paid=false,inspectionReceipt=null,measurementReceipt=null,inspectionOp=null,measurementOp=null,losePayment=true,judgeFeeReady=false,judgeAdmissionReady=false;
 const writes=[],errors=[],unauthorized=[];
 const details=()=>({...scope,...fee,registrationId:registration.operationId,participantNumber:125,assessmentRevision:1,paidMinor:paid?'200000':'0',dueMinor:paid?'0':'200000',paymentAuthorized:actor!=='self'&&!paid,onlinePaymentAuthorized:false});
 const options=()=>({...scope,participant,cars,classes,rulesSnapshot:{revisionId:'rules1',blocks:[{type:'paragraph',text:'Approved rules'}]},registrations:registration?[{...details(),carId:'car'}]:[]});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
  if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();
  if(u.origin!=='https://api.usd-russia.ru')return r.abort();
  const json=(value,status=200)=>r.fulfill({status,json:value});
  const body=()=>r.request().postDataJSON();
  if(p==='/auth/refresh')return json({accessToken:'synthetic',user:who});if(p==='/auth/me')return json(who);
  if(p==='/site-settings/public')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},features:{}}});
  if(p==='/participants/me')return json({participant:null});if(p==='/market/status')return json({enabled:false});
  if(actor==='partner'){
   if(p===stageRoot)return json({capability:'OWN_NATIONAL_STAGE_ADMIN_V1',globalAuthority:false,publishAuthorized:false,countryCode:'KZ',seriesCode:'KZ',seasons:[season],stages:[initialStage,terminalStage],limit:500});
   if(p===stageRoot+'/'+terminalStage.id+'/registration-setup'){assert.equal(m,'GET');return json({...setupInitial,stageId:terminalStage.id,status:'CLOSE',canOpen:false,canClose:false,configuredClasses:[{classId:'class',participantLimit:20}],registrationStartsAt:'2027-05-01T08:00:00.000Z',registrationEndsAt:'2027-05-01T18:00:00.000Z',officialProtocolPublished:true,officialProtocolPublishedAt:time});}
   if(p===setup){if(m==='GET')return json(stageSetup);const b=body();assert.match(b.operationId,uuid);assert.equal(b.expectedRevision,stageSetup.revision);writes.push(['setup',b]);
    stageSetup=b.action==='OPEN'?{...stageSetup,revision:'2027-05-01T10:01:00.000Z',status:'OPEN',canOpen:false,canClose:true,registrationStartsAt:b.registrationStartsAt,registrationEndsAt:b.registrationEndsAt,configuredClasses:b.classes}:{...stageSetup,revision:'2027-05-01T10:02:00.000Z',status:'CLOSE',canOpen:false,canClose:false};
    return json({stageId:scope.stageId,revision:stageSetup.revision,status:b.action,operationId:b.operationId,replayed:false,onlinePayment:false});}
   if(p===intake+'/capability')return json({...scope,registrationAuthorized:stageSetup.status==='OPEN',paymentAuthorized:stageSetup.status!=='UNCONFIGURED',onlinePaymentAuthorized:false});
   if(p===intake+'/lookup'){assert.equal(body().query,'a'.repeat(48));return json(options());}
   if(p===intake+'/details')return json(details());
   if(p===intake+'/payment'){const b=body();writes.push(['payment',b]);assert.equal(b.registrationId,registration.operationId);assert.equal(b.amountMinor,'200000');assert.equal(b.tender,'CASH');assert.equal(b.confirmed,true);assert.ok(!('evidenceRef'in b));paid=true;if(losePayment){losePayment=false;return json({message:'Lost after commit'},500)}return json({...details(),replayed:true,receiptId:b.operationId});}
  }
  if(actor==='self'&&p===self+'/options')return json({...options(),registrationAuthorized:true,paymentAuthorized:false,onlinePaymentAuthorized:false});
  if(p===(actor==='self'?self:intake)+'/quote'){const b=body();assert.deepEqual(b,{stageId:scope.stageId,participantId:participant.id,carId:'car',configurationVersionId:'config',classIds:['class']});return json({...scope,...b,...fee,lines:[{kind:'BASE',quantity:1,unitMinor:'200000',totalMinor:'200000'}]});}
  if(p===(actor==='self'?self:intake)+'/register'){const b=body();assert.equal(b.rulesAccepted,true);assert.equal(b.quoteDigest,fee.quoteDigest);assert.match(b.operationId,uuid);registration=b;writes.push(['register',b]);return json({...details(),replayed:false});}
  if(actor==='judge'){
   if(p==='/competition-contexts/judges/me/assignments')return json({...judgeFlags,items:[assignment]});
   if(p.endsWith('/'+assignment.assignmentId+'/calendar'))return json({...judgeFlags,...scope,stageId:null,assignmentId:assignment.assignmentId,stages:[stageCal]});
   if(p===inspection+'/capability')return json({...iFlags,...scope,role:'JUDGE',inspectionCreateCapability:true,requiresExactTarget:true});
   if(p===measurement+'/capability')return json({...mFlags,...scope,role:'JUDGE',measurementCaptureCapability:true,requiresExactTarget:true});
   if(p===inspection+'/number/125'&&!judgeAdmissionReady){judgeAdmissionReady=true;return json({...iFlags,stageId:scope.stageId,registrationId:'registration',snapshotOnly:true,canCreate:false,blocker:'COUNTRY_JUDGE_ADMISSION_WITNESS_REQUIRED',matchedNumber:null,participantNumber:null,car:null,inspection:null});}
   if(p===inspection+'/number/125'&&!judgeFeeReady){judgeFeeReady=true;return json({...iFlags,stageId:scope.stageId,registrationId:'registration',snapshotOnly:true,canCreate:false,blocker:'COUNTRY_JUDGE_FEE_NOT_SETTLED',matchedNumber:null,participantNumber:null,car:null,inspection:null});}
   if(p===inspection+'/number/125')return json({...iFlags,stageId:scope.stageId,registrationId:'registration',snapshotOnly:true,canCreate:!inspectionReceipt,blocker:inspectionReceipt?'REGIONAL_JUDGE_INSPECTION_ALREADY_EXISTS':null,matchedNumber:125,participantNumber:125,car:{brand:'Lada',model:'Vesta'},inspection:inspectionReceipt?{id:inspectionReceipt.inspectionId,status:inspectionReceipt.status,checkedAt:time}:null});
   if(p===inspection&&m==='POST'){const b=body();assert.deepEqual(b,{operationId:b.operationId,registrationId:'registration',status:'PASSED',notes:null});writes.push(['inspection',b]);inspectionOp=b.operationId;inspectionReceipt={...iFlags,registrationId:'registration',stageId:scope.stageId,inspectionId:'inspection',status:'PASSED',checkedAt:time,replayed:false,externalNotificationDelivered:false};return json(inspectionReceipt);}
   if(p===inspection+'/operations/'+inspectionOp)return json({status:'COMMITTED',operationId:inspectionOp,capability:iFlags.capability,inspection:{...inspectionReceipt,replayed:true}});
   if(p===measurement+'/number/125')return json({...mFlags,stageId:scope.stageId,registrationId:'registration',matchedNumber:125,classes:[{registrationClassId:'rc',classId:'class',className:'SPL A',unit:'DB',canCapture:true,blockedReason:null,measurement:null}],snapshotOnly:true});
   if(p===measurement&&m==='POST'){const b=body();assert.equal(b.confirmed,true);assert.equal(b.value,'145.125');writes.push(['measurement',b]);measurementOp=b.operationId;measurementReceipt={...mFlags,status:'PENDING_MEASUREMENT',operationId:b.operationId,registrationId:'registration',registrationClassId:'rc',stageId:scope.stageId,value:b.value,unit:'DB',createdAt:time,receiptDigest:'b'.repeat(64),replayed:false};return json(measurementReceipt);}
   if(p===measurement+'/operations/'+measurementOp)return json({...mFlags,status:'COMMITTED',operationId:measurementOp,measurement:{...measurementReceipt,replayed:true}});
  }
  if(m!=='GET'){unauthorized.push([p,m]);return json({message:'Unexpected mutation'},400)}
  return json([]);
 });
 try{
  const page=await ctx.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  const shot=async label=>{if([390,1440].includes(width)){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:join(out,engine+'-'+width+'-'+label+'.png'),fullPage:true})}};
  const form=async panel=>{
   await panel.getByLabel('Автомобиль',{exact:true}).selectOption('car');
   await panel.locator('select').nth(1).selectOption('config');
   await panel.getByRole('checkbox',{name:'SPL A'}).check();
   await panel.getByRole('button',{name:'Рассчитать взнос'}).click();
   await panel.getByText('2 000,00 KZT',{exact:true}).first().waitFor();
  };
  if(actor==='partner'){
   await page.goto(origin+'/participant/partner-stages');
   if(!enabled){await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();assert.equal(writes.length,0);console.log(engine,width,actor,'DEFAULT OFF PASS');return;}
   await page.getByLabel('Этап',{exact:true}).selectOption(scope.stageId);
   const p=page.getByRole('region',{name:'Настройка регистрации этапа'});
   await p.getByRole('checkbox',{name:'SPL · SPL A'}).check();
   await p.getByLabel('Начало (UTC, не местное время)').fill('2027-05-01T08:00');
   await p.getByLabel('Окончание (UTC, не местное время)').fill('2027-05-01T18:00');
   await p.getByRole('button',{name:'Проверить открытие'}).click();await p.getByRole('button',{name:'Подтвердить',exact:true}).click();
   await p.getByText('Регистрация открыта.',{exact:true}).waitFor();await shot('setup');
   const setupTab=page.getByRole('button',{name:'Настройка этапа',exact:true}),intakeTab=page.getByRole('button',{name:'Регистрация и взносы',exact:true});
   await intakeTab.click();assert.equal(await setupTab.getAttribute('aria-pressed'),'false');assert.equal(await p.count(),0);
   const intakePanel=page.getByRole('region',{name:'Регистрация и взносы на месте'});
   await intakePanel.getByLabel('USD ID или ссылка QR').fill('a'.repeat(48));
   await intakePanel.getByRole('button',{name:'Найти участника'}).click();await form(intakePanel);
   await intakePanel.getByRole('checkbox',{name:'Участник подтвердил ознакомление с правилами этапа'}).check();
   await setupTab.click();assert.equal(await intakePanel.count(),0);await intakeTab.click();assert.equal(await intakePanel.getByRole('checkbox',{name:'Участник подтвердил ознакомление с правилами этапа'}).isChecked(),true);
   await shot('partner-intake');
   await intakePanel.getByRole('button',{name:'Подтвердить регистрацию'}).click();
   await intakePanel.getByText('Регистрация подтверждена сервером.',{exact:true}).waitFor();
   if(width===390){await setupTab.click();await p.getByRole('button',{name:'Проверить закрытие'}).click();await p.getByRole('button',{name:'Подтвердить',exact:true}).click();await p.getByText('Регистрация окончательно закрыта.',{exact:true}).waitFor();await intakeTab.click();
    await intakePanel.getByLabel('USD ID или ссылка QR').fill('a'.repeat(48));await intakePanel.getByRole('button',{name:'Найти участника'}).click();
    await intakePanel.getByRole('button',{name:/№ 125.*к оплате/}).click();assert.equal(await intakePanel.getByRole('button',{name:'Рассчитать взнос'}).count(),0);
   }
   await intakePanel.getByLabel('Форма полученной оплаты').selectOption('CASH');
   await intakePanel.getByRole('checkbox',{name:'Оплата в указанной сумме действительно получена на месте'}).check();
   await shot('partner-payment');
   await intakePanel.getByRole('button',{name:'Зафиксировать факт оплаты'}).click();
   await intakePanel.getByRole('button',{name:'Сверить ту же операцию'}).waitFor();assert.equal(await setupTab.isDisabled(),true);assert.equal(await page.getByLabel('Этап',{exact:true}).isDisabled(),true);await intakePanel.getByRole('button',{name:'Сверить ту же операцию'}).click();
   await intakePanel.getByText('Факт оплаты на месте зафиксирован сервером.',{exact:true}).waitFor();assert.equal(writes.length,width===390?5:4);assert.deepEqual(writes.at(-2),writes.at(-1));
   if(width===390){await page.getByLabel('Этап',{exact:true}).selectOption(terminalStage.id);await page.getByText(/Официальный протокол опубликован/).first().waitFor();assert.equal(await page.getByRole('button',{name:'Регистрация и взносы',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'Подтвердить',exact:true}).count(),0);await page.getByLabel('Этап',{exact:true}).selectOption(scope.stageId);await intakePanel.getByLabel('USD ID или ссылка QR').waitFor();assert.equal(await intakeTab.getAttribute('aria-pressed'),'true');}

  }else if(actor==='self'){
   await page.goto(origin+'/participant/national-register?stageId=stage-kz&country=KZ&series=KZ');
   if(!enabled){await page.getByRole('heading',{name:'Регистрация недоступна'}).waitFor();assert.equal(writes.length,0);console.log(engine,width,actor,'DEFAULT OFF PASS');return}
   const panel=page.locator('.national-self');await form(panel);
   await panel.getByRole('checkbox',{name:'Ознакомился с утверждёнными правилами выбранного этапа'}).check();await shot('self');
   await panel.getByRole('button',{name:'Подтвердить заявку'}).click();await panel.getByRole('heading',{name:'Заявка подтверждена'}).waitFor();assert.equal(writes.length,1);
  }else{
   await page.goto(origin+'/participant/judge-calendar');
   if(!enabled){await page.getByRole('heading',{name:'Раздел недоступен'}).waitFor();assert.equal(writes.length,0);console.log(engine,width,actor,'DEFAULT OFF PASS');return}
   await page.getByLabel('Этап для судейства').selectOption(scope.stageId);
   const ip=page.getByRole('region',{name:'Первичная инспекция автомобиля'});
   await ip.getByLabel('Номер наклейки').fill('125');await ip.getByRole('button',{name:'Найти автомобиль'}).click();
   await ip.getByText('Не подтверждена история оформления регистрации. Обратитесь к организатору.',{exact:true}).waitFor();assert.equal(await ip.getByRole('button',{name:'Проверить и записать'}).count(),0);await ip.getByRole('button',{name:'Найти автомобиль'}).click();
   await ip.getByText('Факт полной оплаты взноса на месте не подтверждён. Обратитесь к организатору.',{exact:true}).waitFor();assert.equal(await ip.getByRole('button',{name:'Проверить и записать'}).count(),0);await ip.getByRole('button',{name:'Найти автомобиль'}).click();
   await ip.getByRole('radio',{name:'Допущен',exact:true}).check();await shot('judge-inspection');
   await ip.getByRole('button',{name:'Проверить и записать'}).click();await ip.getByRole('button',{name:'Подтвердить запись инспекции'}).click();await ip.getByText('Инспекция записана',{exact:true}).waitFor();
   const inspectionTab=page.getByRole('button',{name:/^Инспекция Допуск/}),measurementTab=page.getByRole('button',{name:/^Замеры Допуск/});await measurementTab.click();assert.equal(await ip.count(),0);const mp=page.getByRole('region',{name:'Черновые замеры'});await mp.getByLabel('Номер наклейки').fill('125');await mp.getByRole('button',{name:'Найти классы'}).click();
   await mp.locator('#regional-measurement-value').fill('145,125');await inspectionTab.click();await ip.getByText('Инспекция записана',{exact:true}).waitFor();await measurementTab.click();assert.equal(await mp.locator('#regional-measurement-value').inputValue(),'145,125');await shot('judge-measurement');
   await mp.getByRole('button',{name:'Проверить и записать'}).click();await mp.getByRole('button',{name:'Подтвердить запись замера'}).click();await mp.getByText('Черновик записан',{exact:true}).waitFor();assert.equal(writes.length,2);
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  assert.deepEqual(errors,[]);assert.deepEqual(unauthorized,[]);
  console.log(engine,width,actor,'PASS');
 }catch(e){const page=ctx.pages()[0];console.error('failure',actor,width,await page?.url(),await page?.locator('body').innerText());console.error('page errors',errors);if(page)await page.screenshot({path:join(out,engine+'-'+width+'-'+actor+'-failure.png'),fullPage:true});throw e}finally{await ctx.close()}
}
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){for(const actor of ['partner','self','judge'])await run(width,actor)}}finally{await browser.close();server.close()}
