// Exercise the real compiled USD app at an isolated loopback origin.
// All API responses, accounts, registrations, stock and camera frames are fixtures.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {extname,join,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';

const tool=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const browsers=tool('playwright');
const frontendTool=createRequire(resolve('frontend/package.json'));
const {createElement}=frontendTool('react');
const {renderToStaticMarkup}=frontendTool('react-dom/server');
const {QRCodeSVG}=frontendTool('qrcode.react');
const decodeQr=frontendTool('jsqr');
const cameraFrame=process.env.USD_VENUE_QA_FRAME==='1';
const engine=process.env.USD_QA_BROWSER??'chromium';
const dist=resolve(process.env.USD_VENUE_QA_DIST??'frontend/dist');
await readFile(join(dist,'index.html')); // Do not open a fake smoke page while the build is still running.
const evidence=resolve(process.env.USD_VENUE_QA_OUTPUT??'venue-inspection-pickup-qa');
const before=process.env.USD_VENUE_QA_BEFORE==='1';
const widths=(process.env.USD_QA_WIDTHS??'390,1440').split(',').map(Number);
const now='2026-11-21T11:00:00Z';
const expiresAt='2026-11-21T11:01:00Z';
const stage={id:'stage1',stageNumber:1,name:'Кубок USD',date:'2026-11-22T12:00:00Z',city:'Тюмень',status:'PUBLISHED',registrationOpen:true,season:{id:'s1',year:2026}};
const alternate={...stage,id:'stage2',stageNumber:2,name:'Финал USD'};
const participant={id:'participant-a',firstName:'Иван',lastName:'Тестовый',city:'Тюмень',cars:[]};
const visitor={id:'participant-b',firstName:'Мария',lastName:'Тестовая',cars:[]};
const car={id:'car1',brand:'Lada',model:'Vesta',registrationNumber:'A123AA72',registrationCountry:'RU',isActive:true};
const definition={id:'class1',name:'Limited 2.0',direction:{id:'dir1',name:'SPL',code:'SPL'},isActive:true};
const registration={id:'reg1',participantId:participant.id,participant,stageId:stage.id,stage,carId:car.id,car,participantNumber:7,source:'PRE_REGISTRATION',status:'ACTIVE',classes:[{id:'rc1',classId:definition.id,class:definition}],numbers:[{number:7}],registrations:[]};
const otherCar={...car,id:'car2',brand:'Lada',model:'Niva',registrationNumber:'A321AA72'};
const front={...definition,id:'class-front',name:'Front Light',direction:{id:'dir-front',name:'BFSPL',code:'BFSPL'}};
const existingVersion='config-version-niva';
const garageCar={...otherCar,configurations:[{name:'Действующая система Niva',versions:[
 {id:existingVersion,version:2,registrationEquipmentZones:['SUB']},
 {id:'draft-version-niva',version:1,additionalDescription:'USD_ON_SITE_DRAFT_PENDING',registrationEquipmentZones:[]},
]}]};
const otherRegistration={...registration,id:'reg-other-car',carId:otherCar.id,car:otherCar,participantNumber:12,numbers:[{number:12}],
 classes:[{id:'rc2',classId:definition.id,class:definition},{id:'rc3',classId:front.id,class:front}]};
const registrationOnSite={...registration,id:'reg2',participantId:visitor.id,participant:visitor,participantNumber:8,numbers:[{number:8}],source:'ON_SITE'};
const legal={legalApproved:true,legalVersion:'fixture',ipName:'fixture',privacyText:'fixture',consentText:'fixture',termsText:'fixture',
 documents:{officialProtocolConsent:{targetId:'legal-document-officialProtocolConsent-fixture',url:'/fixture'}}};
const orderId='d98f9788-424b-4786-ae65-ffc2c8a57210';
const itemId='edfd7052-511a-4341-b862-0bac4c523b77';
const sport='a'.repeat(48), sportNoReg='b'.repeat(48), athlete='c'.repeat(43), expired='d'.repeat(43), shopper='e'.repeat(43), completed='f'.repeat(43);
const desk='/market/sandbox/desk/pickup-proof';
const fixtureApi='https://api.usd-russia.ru';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(dist,'.'+new URL(req.url,'http://127.0.0.1').pathname);
  if(path!==dist&&!path.startsWith(dist+sep)){res.writeHead(404).end();return}
  let file=path,body;
  try{body=await readFile(file)}catch{file=join(dist,'index.html');body=await readFile(file)}
  res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end()}
});
await new Promise(ready=>server.listen(0,'127.0.0.1',ready));
const origin='http://127.0.0.1:'+server.address().port;
await mkdir(evidence,{recursive:true});
const browser=await browsers[engine].launch(getBrowserLaunchOptions());
const visits=[];
const writeReport=()=>writeFile(join(evidence,engine+'-report.json'),JSON.stringify(visits,null,2));
async function displayedQr(locator){
 const image=await locator.evaluate(async element=>{
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(element)],{type:'image/svg+xml'}));
  try{
   const bitmap=new Image();bitmap.src=url;await bitmap.decode();
   const size=256,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
   const pixels=canvas.getContext('2d');pixels.imageSmoothingEnabled=false;pixels.drawImage(bitmap,0,0,size,size);
   return {size,data:Array.from(pixels.getImageData(0,0,size,size).data)};
  }finally{URL.revokeObjectURL(url)}
 });
 return decodeQr(Uint8ClampedArray.from(image.data),image.size,image.size)?.data;
}
try{
 for(const width of widths){
  const selectedCases=process.env.USD_VENUE_QA_CASES?.split(',')??null;
  const cases=before?['before']:['combined','combined-scoped','multi-car','judge','wrong-stage','flag-off','spectator','expired','plain','old-registration','no-registration','already-issued','market-only','venue-lan','athlete-dashboard-profile-outage','register-another-car','register-another-car-stale-visit','register-another-car-view-only','register-another-car-no-garage','register-another-car-denied','register-another-car-policy','register-another-car-unknown'];
  for(const name of cases.filter(name=>!selectedCases||selectedCases.includes(name))){
   const context=await browser.newContext({viewport:{width,height:960},hasTouch:name==='athlete-dashboard-profile-outage'&&width<=760,serviceWorkers:'block',reducedMotion:'reduce'});
   const trace={name,width,errors:[],unknown:[],sport:[],scans:0,contextReads:0,writes:[]};
   const multi=name==='multi-car', combined=name==='combined'||name==='combined-scoped'||multi;
   const marketOn=name!=='flag-off', scopeAllowed=name!=='judge', lan=name==='venue-lan';
   const dashboardOutage=name==='athlete-dashboard-profile-outage';
   const extraCar=name.startsWith('register-another-car'),extraCarSuccess=name==='register-another-car';
   const staleVisit=name==='register-another-car-stale-visit',inspectViewOnly=name==='register-another-car-view-only';
   const registrationDenied=name==='register-another-car-denied',noGarage=name==='register-another-car-no-garage';
   const registrationPolicy=name==='register-another-car-policy',unknownConflict=name==='register-another-car-unknown';
   const rejection=registrationDenied?{status:403,message:'Нет прав регистрировать на этом этапе'}:
    registrationPolicy?{status:409,code:'PREVIOUS_CONFIGURATION_REQUIRED',message:'Служебное имя XYZ',
     notice:'Для новой регистрации участнику нужно заполнить конфигурацию с прошлого этапа.'}:
    unknownConflict?{status:409,code:'INTERNAL_FIXTURE_CONFLICT',message:'Приватный идентификатор XYZ',
     notice:'Дополнительная регистрация на этом этапе недоступна.'}:null;
   const user={id:'operator',email:'operator@example.test',role:['before','combined','wrong-stage','flag-off','spectator','expired','plain','old-registration','no-registration','already-issued','venue-lan'].includes(name)?'ADMIN':'PARTICIPANT',participantId:dashboardOutage?participant.id:null};
   if(name==='judge'||name==='combined-scoped'||multi||extraCar)Object.assign(user,{customRoleId:'judge',customRole:{
    id:'judge',key:'judge',name:'Судья',permissions:{registrations:(name==='judge'||inspectViewOnly)?['view']:['view','create'],inspections:['view','create','update'],stages:['view'],...(!noGarage?{participants:['view']}:{})},
   }});
   const settings={features:{marketPilot:marketOn,marketSandbox:marketOn},branding:{siteName:'USD'},homepage:{blocks:[]},contacts:{},legal,navigation:{},catalogs:{}};
   let issued=0,onSite=false,anotherCarRegistered=false;
   const releaseFirstAvailability=Promise.withResolvers(),releaseExtraRegistration=Promise.withResolvers();
   const staleAvailabilitySettled=Promise.withResolvers();
   if(extraCar){trace.availableCars=[];trace.generalProfileLookups=0}
   const additionalRegistration={...otherRegistration,source:'ON_SITE',configurationVersionId:existingVersion};
   let recoverPassport=false;
   if(dashboardOutage)trace.dashboard={profileFailures:0,publicationFailures:0,passportFailures:0,passportReads:0,proofMinted:0};
   const inspections=new Map(),eventRows=multi?[registration,otherRegistration]:[registration];
   const registrationReadback=Promise.withResolvers();
   await context.addInitScript(camera=>{
    if(!camera){
     Object.defineProperty(navigator,'mediaDevices',{value:undefined,configurable:true});return;
    }
    let framed=false;
    const stop=()=>window.fixtureCameraStops=(window.fixtureCameraStops??0)+1;
    const qr=new Image();
    if(camera.svg)qr.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(camera.svg);
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{
     if(camera.svg)await qr.decode();return {getTracks:()=>[{stop}]};
    }},configurable:true});
    Object.defineProperties(HTMLVideoElement.prototype,{readyState:{get:()=>4},videoWidth:{get:()=>640},videoHeight:{get:()=>360},
     srcObject:{get(){return this.fixtureStream},set(v){this.fixtureStream=v}},play:{value:async()=>{}}});
    if(camera.svg){
     // Use actual browser pixels and repository jsQR when there is no native detector.
     window.BarcodeDetector=undefined;
     const draw=CanvasRenderingContext2D.prototype.drawImage;
     CanvasRenderingContext2D.prototype.drawImage=function(image,...rest){
      if(!(image instanceof HTMLVideoElement))return draw.call(this,image,...rest);
      window.fixtureCameraReads=(window.fixtureCameraReads??0)+1;
      this.fillStyle='#fff';this.fillRect(0,0,this.canvas.width,this.canvas.height);
      return draw.call(this,qr,160,20,320,320);
     };
    }else window.BarcodeDetector=class{
     async detect(){
      if(framed)return [];
      framed=true;window.fixtureCameraReads=1;
      return [{rawValue:location.origin+'/usd-id/'+camera.sports+'#market-pickup='+camera.proof}];
     }
    };
   },combined?{sports:sport,proof:athlete,...(cameraFrame?{svg:renderToStaticMarkup(createElement(
    QRCodeSVG,{xmlns:'http://www.w3.org/2000/svg',value:origin+'/usd-id/'+sport+'#market-pickup='+athlete,size:320,marginSize:4,level:'M'},
   ))}:{})}:null);
   await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url()),method=request.method();
    if(lan&&url.origin===origin&&url.pathname==='/usd-venue-config.js')return route.fulfill({
     contentType:'text/javascript',body:await readFile('deploy/venue-lan/config/venue-config.js','utf8'),
    });
    if(url.origin===origin&&!url.pathname.startsWith('/venue-api/'))return route.continue();
    if(url.origin!==origin&&url.origin!==fixtureApi){trace.unknown.push(url.origin+url.pathname);return route.abort('blockedbyclient')}
    if(lan&&url.origin!==origin){trace.unknown.push('LAN attempted cloud API: '+url.pathname);return route.abort('blockedbyclient')}
    const path=url.pathname.replace(/^\/venue-api(?=\/)/,'');
    const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,PATCH,OPTIONS','cache-control':'no-store'};
    const json=(body,status=200)=>route.fulfill({status,headers,json:body});
    if(method==='OPTIONS')return route.fulfill({status:204,headers});
    if(path==='/auth/refresh')return json({accessToken:'browser-fixture-only',user});
    if(path==='/auth/me')return json(user);
    if(path==='/auth/legal-consent'||path==='/auth/protocol-consent')return json({legalReady:false});
    if(path==='/site-settings'||path==='/site-settings/public')return json({settings});
    if(path==='/site-settings/public/branding')return json({branding:settings.branding});
    if(path==='/admin/inbox/summary')return json({});
    if(path.startsWith('/media/'))return json({url:''});
    if(path==='/notifications/me/unread-count')return json({count:0});
    if(path==='/notifications/me')return json({items:[],hasMore:false});
    if(path==='/market/status')return json({enabled:marketOn,storefrontOpen:marketOn,sandbox:marketOn,eventPickupProof:marketOn});
    if(dashboardOutage){
     if(path==='/participants/me'){
      trace.dashboard.profileFailures++;return json({message:'Профиль временно недоступен'},503);
     }
     if(path==='/participants/me/publication-consent'&&method==='GET'){
      trace.dashboard.publicationFailures++;return json({message:'Разрешения профиля временно недоступны'},503);
     }
     if(path==='/participants/me/usd-id'){
      trace.dashboard.passportReads++;
      if(!recoverPassport){trace.dashboard.passportFailures++;return json({message:'Спортивный USD ID временно недоступен'},503)}
      return json({token:sport,path:'/usd-id/'+sport});
     }
     if(path==='/market/sandbox/pickup-proof/status')return json({eligible:true});
     if(path==='/market/sandbox/pickup-proof'&&method==='POST'){
      trace.dashboard.proofMinted++;return json({proof:athlete,expiresAt,simulation:true},201);
     }
     if(path==='/participants/me/cars')return json([car]);
     if(path==='/registrations/me')return json([registration]);
     if(path==='/auth/newsletter-consent')return json({consent:false});
     if(path==='/disqualifications/me')return json([]);
     if(path==='/configurations/me/final-2026')return json({items:[]});
    }
    if(path===desk+'/context'){
     trace.contextReads++;
     return scopeAllowed?json({stageId:name==='wrong-stage'?alternate.id:stage.id,stageName:stage.name,warehouseId:'point1',warehouseName:'Точка у сцены'}):json({message:'Нет назначения'},404);
    }
    if(path===desk+'/preview'&&method==='POST'){
     trace.scans++;
     const body=request.postDataJSON();
     if(!marketOn||!scopeAllowed||body.stageId!==stage.id||body.warehouseId!=='point1')return json({message:'Недоступно'},404);
     if(body.proof===expired||body.proof===completed)return json({message:'Код устарел или заказ уже выдан'},404);
     assert.deepEqual(body,body.proof===shopper?{stageId:stage.id,warehouseId:'point1',proof:shopper}:{stageId:stage.id,warehouseId:'point1',proof:athlete,sportsToken:name==='no-registration'?sportNoReg:sport});
     return json({orders:[{id:orderId,location:'Точка у сцены',method:'EVENT',items:[{id:itemId,title:'Футболка USD',variant:'Чёрная M',quantity:2,issuedQuantity:issued}]}],simulation:true,expiresAt});
    }
    if(path===desk+'/issue'&&method==='POST'){
     const body=request.postDataJSON();
     assert.deepEqual(body,{stageId:stage.id,warehouseId:'point1',proof:name==='spectator'?shopper:athlete,...(name==='spectator'?{}:{sportsToken:name==='no-registration'?sportNoReg:sport}),orderId,items:[{lineId:itemId,quantity:1}],confirmed:true});
     trace.writes.push('issue');issued++;
     return json({partial:true,simulation:true,issuedAt:null});
    }
    if(path==='/market/sandbox/desk/'+orderId&&method==='GET')return json({id:orderId,method:'EVENT',items:[{id:itemId,title:'Футболка USD',variant:'Чёрная M',quantity:2,issuedQuantity:issued}]});
    if(path==='/stages'||path==='/stages/public')return json([stage,alternate]);
    if(path==='/results/venue-live')return json({stage});
    if(path.endsWith('/classes')&&path.startsWith('/stages/'))return json([
     {stageId:stage.id,classId:definition.id,class:definition,...(extraCar?{registrationEquipmentZone:'SUB'}:{})},
     ...(extraCar?[{stageId:stage.id,classId:front.id,class:front,registrationEquipmentZone:'FRONT'}]:[]),
    ]);
    if(path==='/registrations/on-site/fee-quote'&&method==='POST'&&!lan)return json({status:'DISABLED'});
    if(path==='/entry-fees/inspection/access'&&method==='GET'&&!lan)return json({enabled:false});
    if(path==='/registrations/on-site/available-cars'&&method==='POST'){
     const body=request.postDataJSON();
     assert.equal(inspectViewOnly||noGarage||lan||!scopeAllowed||!marketOn||['spectator','market-only','wrong-stage','old-registration'].includes(name),false,
      'only the eligible online registrar may look up another car');
     const expectedParticipant=name==='no-registration'?visitor.id:participant.id;
     assert.deepEqual(body,{stageId:stage.id,participantId:staleVisit&&body.participantId===visitor.id?visitor.id:expectedParticipant});
     if(!extraCar)return json({carIds:[]});
     trace.availableCars.push({participantId:body.participantId,stageId:body.stageId});
     if(staleVisit&&body.participantId===visitor.id)return json({carIds:[]});
     if(rejection)return json({message:rejection.message,...(rejection.code?{code:rejection.code}:{})},rejection.status);
     if(trace.availableCars.length===1){
      await releaseFirstAvailability.promise;
      if(extraCarSuccess)return json({message:'Список автомобилей временно недоступен'},503);
      // The first browser request might be aborted on leaving the visit.
      // Either way the old positive response must not authorize the new visit.
      try{return await json({carIds:[otherCar.id]})}
      catch{return}
      finally{staleAvailabilitySettled.resolve()}
     }
     return json({carIds:anotherCarRegistered?[]:[otherCar.id]});
    }
    if(path==='/participants/lookup'){
     if(extraCar)trace.generalProfileLookups++;
     return json([participant,visitor]);
    }
    if(extraCar&&path==='/participants/'+participant.id+'/cars')return json([car,garageCar]);
    if(path==='/participants/'+visitor.id+'/cars')return json([{...car,configurations:[]}]);
    if(path==='/cars'||path.startsWith('/cars/'))return json([]);
    if(path==='/registrations'&&method==='GET')return json(name==='market-only'?[]:[...eventRows.map(row=>({...row,stageInspection:inspections.get(row.id)??null})),...(onSite?[registrationOnSite]:[])]);
    if(path==='/registrations'&&method==='POST'){
     const body=request.postDataJSON();
     if(extraCarSuccess){
      assert.deepEqual(body,{stageId:stage.id,participantId:participant.id,carId:otherCar.id,
       configurationVersionId:existingVersion,deferredEquipmentClassIds:[front.id],classIds:[definition.id,front.id],
       source:'ON_SITE',rulesAccepted:true,privacyConsent:true,termsAccepted:true,protocolConsent:true});
      trace.writes.push('registration');
      await releaseExtraRegistration.promise;
      if(!anotherCarRegistered){anotherCarRegistered=true;eventRows.push(additionalRegistration)}
      return json({id:additionalRegistration.id},201);
     }
     assert.equal(name,'no-registration');
     assert.deepEqual(body,{stageId:stage.id,participantId:visitor.id,carId:car.id,classIds:[definition.id],
      source:'ON_SITE',rulesAccepted:true,privacyConsent:true,termsAccepted:true,protocolConsent:true});
     trace.writes.push('registration');onSite=true;return json({id:registrationOnSite.id},201);
    }
    if(path==='/inspections/venue-pass'&&method==='GET'){
     assert.equal(lan,true,'portable sport pass can only be used on this LAN fixture');
     assert.deepEqual([...url.searchParams.entries()],[['stageId',stage.id]]);
     assert.equal(request.headers()['x-usd-sport-locator'],sport);
     assert.equal(request.headers().authorization,'Bearer browser-fixture-only');
     for(const token of [athlete,sport,shopper])assert.ok(!request.url().includes(token),'neither locator nor pickup proof is copied to LAN access-log URL');
     trace.sport.push('venue-pass');
     return json({...participant,registrations:[registration]});
    }
    if(path.startsWith('/inspections/usd-id/')){
     const id=path.slice('/inspections/usd-id/'.length);trace.sport.push('uid');
     assert.ok([sport,sportNoReg].includes(id),'only synthetic sports token reaches sports lookup');
     assert.equal(url.searchParams.get('stageId'),stage.id);
     if(id===sportNoReg&&onSite)await registrationReadback.promise;
     if(staleVisit&&id===sportNoReg)return json({...visitor,registrations:[registrationOnSite]});
     return id===sportNoReg?json({...visitor,registrations:onSite?[registrationOnSite]:[]}):json({...participant,registrations:eventRows});
    }
    if(path==='/inspections'&&method==='POST'){
     const body=request.postDataJSON();assert.equal(body.registrationId,multi?otherRegistration.id:registration.id);
     assert.equal(body.status,'PASSED');
     if(multi)trace.inspectedRegistrationId=body.registrationId;
     const inspection={id:'inspection1',status:'PASSED'};
     trace.writes.push('inspection');inspections.set(body.registrationId,inspection);
     return json(inspection,201);
    }
    if(path.startsWith('/inspections/registration/'))return json(inspections.get(path.split('/').at(-1))??{});
    if(method==='GET'){trace.unknown.push(path);return json([])}
    trace.writes.push('UNEXPECTED');return json({message:'Unexpected change'},409);
   });
   const page=await context.newPage();page.setDefaultTimeout(7500);
   page.on('pageerror',error=>trace.errors.push(error.message));
   await page.clock.setFixedTime(new Date(now));
   try{
    await page.goto(origin+(dashboardOutage?'/participant':'/admin/inspections?stageId=stage1'),{waitUntil:'domcontentloaded'});
    if(dashboardOutage){
     const outage=page.getByRole('alert').filter({hasText:'Не удалось загрузить обзор'});
     await outage.waitFor();
     const consent=page.getByRole('button',{name:'Только необходимые',exact:true});if(await consent.isVisible())await consent.click();
     assert.equal(await page.locator('.member-home,.member-pass-card,.member-usd-id-qr,.member-sport-overview').count(),0,'failed profile must not render stale private dashboard or QR');
     assert.equal(trace.dashboard.proofMinted,0);assert.equal(trace.dashboard.passportReads,0);
     const openId=outage.getByRole('link',{name:'Открыть USD ID',exact:true});await openId.waitFor();
     assert.equal(await openId.getAttribute('href'),'/participant/usd-id');
     await openId.focus();assert.equal(await openId.evaluate(el=>document.activeElement===el),true);
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
     await page.screenshot({path:join(evidence,`${engine}-athlete-overview-outage-${width}.png`)});
     const ready=page.waitForResponse(resp=>resp.url().endsWith('/market/sandbox/pickup-proof')&&resp.request().method()==='POST');
     if(width<=760)await openId.tap();else await openId.press('Enter');
     await page.waitForURL(origin+'/participant/usd-id');
     const card=page.locator('.member-usd-id');
     const renderedCode=card.locator('.member-usd-id-qr svg[role="img"]');
     await card.waitFor();
     assert.equal((await ready).status(),201);
     // The mock has already returned a valid proof. Let React commit or expose
     // a visitor QR before asserting that this known athlete sees no QR yet.
     await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
     const premature=await renderedCode.count();
     if(premature)trace.dashboard.unexpectedCode=(await displayedQr(renderedCode.first()))==='USD-MARKET-PICKUP:'+athlete?'spectator-only':'unknown';
     assert.equal(premature,0,'known athlete must not show a spectator QR when /participants/me returns 503');
     const passportFailure=card.getByRole('alert').filter({hasText:'Спортивный USD ID временно недоступен'});
     await passportFailure.waitFor();assert.ok(trace.dashboard.passportFailures>=1);
     await page.screenshot({path:join(evidence,`${engine}-athlete-dashboard-retry-${width}.png`)});
     recoverPassport=true;
     await passportFailure.getByRole('button',{name:'Повторить',exact:true}).click();
     const single=card.getByRole('img',{name:'USD ID для получения заказа'});
     await single.waitFor();
     assert.equal(await renderedCode.count(),1);
     assert.equal(await displayedQr(single),origin+'/usd-id/'+sport+'#market-pickup='+athlete);
     assert.equal(trace.dashboard.proofMinted,1,'sports retry does not regenerate the ready issue proof');
     assert.ok(trace.dashboard.profileFailures>=1&&trace.dashboard.passportReads>=2);
     assert.equal(await page.locator('.usd-profile-privacy-notice').count(),0,'unavailable consent must not fabricate a hidden-profile notice');
     assert.equal(page.url(),origin+'/participant/usd-id','the QR and proof must not enter the dedicated USD ID URL');
     const stored=await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,history.state]));
     assert.ok(!stored.includes(athlete)&&!stored.includes(sport),'the athlete locator and proof stay out of browser storage');
     assert.deepEqual(trace.writes,[]);
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
     await page.screenshot({path:join(evidence,`${engine}-athlete-dashboard-recovered-${width}.png`)});
    }else if(name==='market-only'){
     await page.waitForURL(/\/participant(?:\?|$)/);
     assert.equal(trace.sport.length,0);assert.equal(trace.contextReads,0);assert.equal(trace.writes.length,0);
    }else{
     const scanner=page.getByRole('button',{name:'Сканировать QR',exact:true});
     const pickupTab=page.getByRole('button',{name:'Выдача заказа',exact:true});
     const deskEntry=page.getByRole('button',{name:'Выдача на этапе',exact:true});
     await scanner.waitFor();
     const consent=page.getByRole('button',{name:'Только необходимые',exact:true});
     if(await consent.isVisible())await consent.click();
     if(before){
      assert.equal(await deskEntry.count(),0);
      await page.screenshot({path:join(evidence,`${engine}-before-${width}.png`)});
     }else{
      const noDesk=['judge','wrong-stage','flag-off','venue-lan'].includes(name);
      if(noDesk)assert.equal(await deskEntry.count(),0);else await deskEntry.waitFor();
      await scanner.click();
      const input=page.getByLabel('Или вставьте ссылку из QR-кода');
      const sportsOnly=origin+'/usd-id/'+sport;
      const scan=name==='spectator'?'USD-MARKET-PICKUP:'+shopper:
       name==='old-registration'?origin+'/admin/inspections?stageId=stage1&registrationId=reg1':
       name==='no-registration'?origin+'/usd-id/'+sportNoReg+'#market-pickup='+athlete:
       lan?'https://app.usd-russia.ru/usd-id/'+sport+'#market-pickup='+athlete:
       name==='plain'||(noDesk&&name!=='judge')?sportsOnly:sportsOnly+'#market-pickup='+(name==='expired'?expired:name==='already-issued'?completed:athlete);
      const availabilityRequest=request=>request.url().endsWith('/registrations/on-site/available-cars')&&request.method()==='POST';
      const firstCarsRequest=extraCar&&!inspectViewOnly&&!noGarage?page.waitForRequest(availabilityRequest,{timeout:3500}).catch(()=>null):null;
      const denial=rejection?page.waitForResponse(response=>availabilityRequest(response.request()),{timeout:5000}).catch(()=>null):null;
      if(!combined){
       await input.fill(scan);
       await page.getByRole('button',{name:/Найти по коду|Открыть регистрацию/}).click();
      }
      const region=page.getByRole('region',{name:'Приём на этапе'});
      const existing=page.getByText('Инспекция ожидает проверки',{exact:true});
      if(extraCar){
       const extra=region.getByRole('button',{name:'Зарегистрировать другой автомобиль',exact:true});
       const retryCars=region.getByRole('button',{name:'Повторить поиск автомобилей',exact:true});
       const settleUi=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
       const availability=response=>availabilityRequest(response.request());
       const enterVisit=async code=>{
        await scanner.click();await input.fill(code);
        await page.getByRole('button',{name:'Найти по коду',exact:true}).click();
       };
       await region.getByText('Регистрация № 7',{exact:true}).waitFor();
       if(inspectViewOnly||noGarage){
        await region.getByText('Готово к выдаче: 1',{exact:true}).waitFor();
        await settleUi();
        assert.equal(await extra.count(),0,'inspection alone or without garage view cannot start this registration');
        assert.equal(await retryCars.count(),0);
        assert.deepEqual(trace.availableCars,[]);
       }else{
        assert.ok(await firstCarsRequest,'Missing scoped available-cars request after scanning the already registered athlete');
        await settleUi();
        assert.deepEqual(trace.availableCars,[{participantId:participant.id,stageId:stage.id}]);
        assert.equal(await extra.count(),0,'a pending lookup cannot authorize another car');
        assert.equal(await retryCars.count(),0,'retry is only shown after failure');
        assert.deepEqual(trace.writes,[]);
        if(rejection){
         assert.equal((await denial)?.status(),rejection.status);
         await region.getByText('Готово к выдаче: 1',{exact:true}).waitFor();
         await settleUi();
         assert.equal(await page.getByText(rejection.message,{exact:false}).count(),0,'private server detail must not be rendered');
         assert.equal(await extra.count(),0,'a terminal rejection must not authorize another car');
         assert.equal(await retryCars.count(),0,'a terminal rejection is not a transient failure');
         assert.equal(await region.getByRole('button',{name:'Регистрация на месте',exact:true}).count(),0);
         if(rejection.notice){
          await region.getByRole('status').filter({hasText:rejection.notice}).waitFor();
          await page.screenshot({path:join(evidence,`${engine}-${name}-${width}.png`)});
         }else{
          assert.equal(await region.getByText(/Не удалось проверить другие автомобили|Дополнительная регистрация.*недоступна/).count(),0,
           'permission denial stays quiet');
         }
         assert.equal(trace.availableCars.length,1,'terminal rejection must not retry automatically');
         assert.deepEqual(trace.writes,[]);
        }else if(staleVisit){
         await region.getByRole('button',{name:'Следующий посетитель',exact:true}).click();
         const visitorCars=page.waitForResponse(availability);
         await enterVisit(origin+'/usd-id/'+sportNoReg);
         assert.deepEqual(await (await visitorCars).json(),{carIds:[]});
         await region.getByText('Тестовая Мария',{exact:true}).waitFor();
         await region.getByText('Регистрация № 8',{exact:true}).waitFor();
         await settleUi();
         assert.deepEqual(trace.availableCars.map(call=>call.participantId),[participant.id,visitor.id]);
         assert.equal(await extra.count(),0,'an empty new visit cannot offer another car');
         releaseFirstAvailability.resolve();await staleAvailabilitySettled.promise;await settleUi();
         assert.equal(await extra.count(),0,'the old positive reply cannot populate a new identity');
         assert.equal(await retryCars.count(),0);
         assert.deepEqual(trace.writes,[]);
        }else{
         const failed=page.waitForResponse(availability);
         releaseFirstAvailability.resolve();
         assert.equal((await failed).status(),503);
         await retryCars.waitFor();
         assert.equal(await extra.count(),0,'a failed lookup must not authorize another car');
         assert.equal(trace.availableCars.length,1,'no automatic retry after temporary failure');
         await page.screenshot({path:join(evidence,`${engine}-another-car-lookup-retry-${width}.png`)});
         const retried=page.waitForResponse(availability);
         await retryCars.click();assert.equal((await retried).status(),200);
         await extra.waitFor();
         assert.equal(trace.availableCars.length,2,'manual retry performs exactly one new lookup');
         assert.ok(await region.getByRole('button',{name:'Инспекция',exact:true}).isEnabled());
         await region.getByText('Готово к выдаче: 1',{exact:true}).waitFor();
         assert.equal(trace.scans,1,'the same scan still opens the existing order');
         await page.screenshot({path:join(evidence,`${engine}-another-car-action-${width}.png`)});
         await extra.click();
         await region.getByRole('heading',{name:'Регистрация другого автомобиля',exact:true}).waitFor();
         const identity=region.locator('#walk-in-identity');
         assert.equal(await identity.getByRole('button',{name:/Добавить автомобиль|Создать профиль/}).count(),0);
         assert.equal(await identity.getByRole('searchbox').count(),0,'additional registration keeps the scanned identity fixed');
         assert.equal(trace.generalProfileLookups,0,'additional registration does not fetch the general participants directory');
         const carChoice=identity.getByRole('combobox').first();
         await carChoice.click();
         const allowedOption=page.getByRole('option',{name:/Lada.*Niva/});
         await allowedOption.waitFor();
         assert.equal(await page.getByRole('option',{name:/Lada.*Vesta/}).count(),0,'already registered car is excluded even if still in garage response');
         await allowedOption.click();
         const configured=identity.getByLabel('Конфигурация оборудования (можно заполнить позже)');
         await configured.waitFor();
         await page.waitForFunction(([selector,value])=>document.querySelector(selector)?.value===value,
          ['#walk-in-identity select',existingVersion]);
         assert.equal(await configured.inputValue(),existingVersion);
         assert.equal(await configured.locator('option[value="draft-version-niva"]').count(),0);
         for(const box of await identity.locator('.consent-stack input[type=checkbox]').all())await box.check();
         await region.getByRole('button',{name:'Продолжить',exact:true}).click();
         const classes=region.locator('#walk-in-classes');
         await classes.getByRole('checkbox',{name:/Limited 2.0/}).check();
         await classes.getByRole('checkbox',{name:/Front Light/}).check();
         await classes.getByText('Не указана фронтальная акустика',{exact:false}).waitFor();
         assert.equal(await region.getByRole('button',{name:'Продолжить',exact:true}).isEnabled(),false);
         await classes.getByRole('checkbox',{name:'Оборудование для Front Light заполнить позже',exact:true}).check();
         await region.getByRole('button',{name:'Продолжить',exact:true}).click();
         await region.locator('#walk-in-review').getByText(/Действующая система Niva · v2/).waitFor();
         await page.screenshot({path:join(evidence,`${engine}-another-car-review-${width}.png`)});
         assert.deepEqual(trace.writes,[],'selecting existing configuration never creates a car, version or registration');
         const confirmed=region.getByRole('button',{name:'Подтвердить и зарегистрировать',exact:true});
         await confirmed.dblclick();
         await region.getByRole('button',{name:'Обрабатываем…',exact:true}).waitFor();
         assert.deepEqual(trace.writes,['registration'],'double-click sends one registration request');
         releaseExtraRegistration.resolve();
         await existing.waitFor();
         await region.getByRole('link',{name:'Lada Niva',exact:true}).waitFor();
         await region.getByRole('button',{name:'Назад к списку',exact:true}).click();
         await region.getByText('Регистраций на этапе: 2',{exact:true}).waitFor();
         assert.equal(await extra.count(),0,'newly registered car is removed from additional actions');
         await pickupTab.click();
         const item=region.getByRole('spinbutton',{name:/Футболка USD/});
         await item.waitFor();
         assert.equal(await item.inputValue(),'0','registration does not preselect or issue any merchandise');
         assert.equal(trace.scans,1,'returning to pickup retains the original scan');
         await region.getByRole('button',{name:'Следующий посетитель',exact:true}).click();
         const fresh=page.waitForResponse(availability);
         await enterVisit(sportsOnly);
         assert.deepEqual(await (await fresh).json(),{carIds:[]});
         await region.getByText('Регистраций на этапе: 2',{exact:true}).waitFor();
         await settleUi();
         assert.equal(await extra.count(),0,'a fresh scan cannot re-register either car');
         assert.equal(await retryCars.count(),0);
         await region.getByRole('button',{name:'Инспекция',exact:true}).click();
         await region.getByRole('button',{name:'№ 7 · Lada Vesta',exact:true}).waitFor();
         await region.getByRole('button',{name:'№ 12 · Lada Niva',exact:true}).waitFor();
         assert.deepEqual(trace.writes,['registration'],'registration does not admit a car or issue merchandise');
         assert.equal(trace.scans,1);
        }
       }
      }else if(noDesk||name==='old-registration')await existing.waitFor();
      else{
       await region.waitFor();
       if(combined){
        await region.getByText(multi?'Регистраций на этапе: 2':'Регистрация № 7',{exact:true}).waitFor();
        assert.equal(trace.writes.length,0,'scan never writes');
        assert.equal(trace.sport.length,1,'sports identity looked up once');
        assert.equal(await page.evaluate(()=>window.fixtureCameraReads),1,'same camera frame starts both lookups');
        await page.waitForFunction(()=>window.fixtureCameraStops===1);
        await page.screenshot({path:join(evidence,`${engine}-intake-${name}-${width}.png`)});
       }
       if(combined||['spectator','expired','plain','already-issued'].includes(name)){
        await pickupTab.click();
        if(combined||name==='spectator'){
         const confirm=page.getByRole('button',{name:/Подтвердить выдачу/});
         await confirm.waitFor();
         assert.equal(await confirm.isEnabled(),false);
         assert.deepEqual(trace.writes,[]);
         assert.equal(await page.getByRole('textbox',{name:/PIN/i}).count(),0);
         const quantity=page.getByRole('spinbutton',{name:/Футболка USD/});await quantity.fill('1');await quantity.blur();
         await page.screenshot({path:join(evidence,`${engine}-${name}-pickup-${width}.png`)});
         await confirm.click();
         await page.getByText(/Позиции выданы|Тестовая выдача подтверждена/).waitFor();
         assert.deepEqual(trace.writes,['issue']);
         assert.equal(trace.scans,1,'existing active code does not require second scan');
         if(name==='spectator'){
          assert.equal(trace.sport.length,0);
          assert.equal(await region.getByRole('button',{name:'Регистрация на месте',exact:true}).count(),0);
          assert.equal(await region.getByRole('button',{name:'Инспекция',exact:true}).count(),0);
         }else{
          await region.getByRole('button',{name:'Инспекция',exact:true}).click();
          const firstCar=region.getByRole('button',{name:'№ 7 · Lada Vesta',exact:true});
          const secondCar=region.getByRole('button',{name:'№ 12 · Lada Niva',exact:true});
          if(multi){
           await region.getByRole('heading',{name:'Выберите автомобиль',exact:true}).waitFor();
           assert.ok(await firstCar.isVisible());
           assert.ok(await secondCar.isVisible());
           assert.deepEqual(trace.writes,['issue'],'opening the chooser does not change either car');
           await page.screenshot({path:join(evidence,`${engine}-multi-car-chooser-${width}.png`)});
           await secondCar.click();
           await region.getByRole('link',{name:'Lada Niva',exact:true}).waitFor();
           await region.getByText('Front Light',{exact:true}).waitFor();
           await region.getByText('Limited 2.0',{exact:true}).waitFor();
           assert.equal(await region.getByText('A321AA72',{exact:false}).count(),1);
          }
          const pass=page.getByRole('button',{name:'Подтвердить: прошёл',exact:true});await pass.click();
          await page.getByText('Автомобиль допущен',{exact:true}).waitFor();
          assert.deepEqual(trace.writes,['issue','inspection'],'sport and stock changes have separate confirmations');
          await page.getByRole('button',{name:'Назад к списку',exact:true}).click();
          if(multi){
           assert.deepEqual([...inspections.keys()],[otherRegistration.id]);
           await region.getByRole('button',{name:'Инспекция',exact:true}).click();
           await firstCar.click();
           await existing.waitFor();
           assert.equal(await region.getByText('A123AA72',{exact:false}).count(),1);
           assert.equal(await region.getByText('Front Light',{exact:true}).count(),0);
           assert.deepEqual(trace.writes,['issue','inspection']);
           assert.equal(trace.scans,1);assert.equal(trace.sport.length,1);
           await page.getByRole('button',{name:'Назад к списку',exact:true}).click();
          }
          await region.getByRole('button',{name:'Следующий посетитель',exact:true}).click();
          await scanner.waitFor();
          assert.equal(await region.count(),0,'next visitor cannot see previous visitor state');
          assert.deepEqual(trace.writes,['issue','inspection']);
         }
        }else{
         assert.equal(await page.getByRole('button',{name:/Подтвердить выдачу/}).count(),0);
         await region.getByText(/обнови.*USD ID|живой QR|новый QR|готов.*заказ|действующий QR/i).first().waitFor();
         assert.deepEqual(trace.writes,[]);
         if(name==='expired'){
          await region.getByRole('button',{name:'Инспекция',exact:true}).click();
          await existing.waitFor();
          await page.getByRole('button',{name:'Назад к списку',exact:true}).click();
          await pickupTab.click();
          await region.getByRole('button',{name:'Сканировать новый USD ID',exact:true}).click();
          await input.fill(sportsOnly+'#market-pickup='+athlete);
          await page.getByRole('button',{name:'Найти по коду',exact:true}).click();
          await pickupTab.click();
          await page.getByRole('spinbutton',{name:/Футболка USD/}).waitFor();
          assert.deepEqual(trace.writes,[],'fresh buyer code restores explicit handoff but never writes');
          assert.equal(trace.scans,2);
         }
        }
       }
       if(name==='no-registration'){
        await region.getByRole('button',{name:'Регистрация на месте',exact:true}).click();
        const identity=page.locator('#walk-in-identity');
        await identity.getByText('Тестовая Мария',{exact:true}).first().waitFor();
        await identity.getByRole('combobox').click();await page.getByRole('option',{name:/Lada Vesta|Lada · Vesta/}).click();
        for(const box of await identity.locator('.consent-stack input[type=checkbox]').all())await box.check();
        await page.getByRole('button',{name:'Продолжить',exact:true}).click();
        await page.locator('#walk-in-classes').getByRole('checkbox',{name:/Limited 2.0/}).check();
        await page.getByRole('button',{name:'Продолжить',exact:true}).click();
        const review=page.locator('#walk-in-review');
        await review.getByText('Участник укажет в личном кабинете',{exact:true}).waitFor();
        assert.equal(await review.getByText(/Черновик/).count(),0);
        assert.deepEqual(trace.writes,[],'proceeding through a registration form never writes');
        await page.getByRole('button',{name:'Подтвердить и зарегистрировать',exact:true}).click();
        await existing.waitFor();
        assert.deepEqual(trace.writes,['registration']);
        await page.getByRole('button',{name:'Назад к списку',exact:true}).click();
        await pickupTab.click();
        await page.getByRole('spinbutton',{name:/Футболка USD/}).waitFor();
        assert.equal(trace.scans,1,'the same scan still opens the order after registration');
        assert.equal(await region.getByRole('button',{name:'Регистрация на месте',exact:true}).count(),0,'a successful registration cannot be repeated during readback');
        registrationReadback.resolve();
        await region.getByText('Регистрация № 8',{exact:true}).waitFor();
        await page.screenshot({path:join(evidence,`${engine}-registered-then-pickup-${width}.png`)});
        assert.deepEqual(trace.writes,['registration'],'returning to pickup should not write or lose new registration');
       }
      }
      if(noDesk){
       assert.equal(trace.scans,0);assert.deepEqual(trace.writes,[]);
       if(name==='flag-off'||lan)assert.equal(trace.contextReads,0);
       if(lan)assert.deepEqual(trace.sport,['venue-pass']);
      }
      if(name==='old-registration')assert.equal(trace.sport.length,0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      const saved=await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,history.state]));
      for(const token of [athlete,sport,sportNoReg,shopper,expired,completed]){
       assert.ok(!page.url().includes(token),'USD ID/proof not copied to the URL');
       assert.ok(!saved.includes(token),'USD ID/proof not persisted in browser state');
      }
     }
    }
    assert.deepEqual(trace.errors,[]);
    assert.deepEqual(trace.unknown,[],'all app endpoints explicitly isolated');
    trace.status='passed';
   }catch(error){
    trace.status='failed';trace.error=String(error);
    await page.screenshot({path:join(evidence,`${engine}-failed-${name}-${width}.png`)}).catch(()=>{});
   }finally{
    releaseFirstAvailability.resolve();releaseExtraRegistration.resolve();
    visits.push(trace);await writeReport();await context.close();
    console.log(JSON.stringify(trace));
   }
  }
 }
}finally{await browser.close();await new Promise(done=>server.close(done))}
assert.ok(visits.length&&visits.every(v=>v.status==='passed'), 'real-route venue QA failed');
