import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve, extname, sep} from 'node:path';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {verifyHomeLiveAuthority} from './home-live-authority-browser-qa.mjs';

// Run against the built frontend. All intercepted responses are synthetic.
const require = createRequire(resolve(process.env.USD_BROWSER_TOOLING ?? 'node_modules', 'package.json'));
const play = require('playwright');
const {devices} = play;
const screenshots=process.env.USD_HERO_QA_SCREENSHOTS;
if(screenshots)await mkdir(screenshots,{recursive:true});
const engine=process.env.USD_BROWSER_ENGINE??'chromium';
assert.ok(['chromium','firefox','webkit'].includes(engine),'supported Playwright engine');
// Serve only the built candidate; this regression suite never needs a deployed site.
const dist=resolve('frontend/dist');
const contentTypes={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff':'font/woff','.woff2':'font/woff2'};
const server=process.env.USD_QA_BASE?null:createServer(async(req,res)=>{
 try {
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  const file=resolve(dist,'.'+decodeURIComponent(pathname));
  if(file!==dist&&!file.startsWith(dist+sep)){res.writeHead(403).end();return;}
  let body,mime;
  try {body=await readFile(file);mime=contentTypes[extname(file)]??'application/octet-stream';}
  catch {if(extname(file)){res.writeHead(404).end();return;}body=await readFile(resolve(dist,'index.html'));mime=contentTypes['.html'];}
  res.writeHead(200,{'Content-Type':mime}).end(body);
 } catch {res.writeHead(500).end();}
});
if(server)await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base = process.env.USD_QA_BASE ?? 'http://127.0.0.1:'+server.address().port;
const stage = {id:'public-stage-fixture',name:'Аудит этапа USD',status:'COMPLETED',date:'2026-09-10',season:{year:2026},resultsPublishedAt:'2026-09-10'};
// The archived case uses the stable historical fixture. Only the explicit
// active case is published within its real Moscow 24-hour window.
const moscowRecent=new Date(Date.now()+2*60*60*1000).toISOString();
const currentLiveStage={...stage,status:'PUBLISHED',date:moscowRecent.slice(0,10),startTimeMsk:moscowRecent.slice(11,16)};
let stageLiveMode=false,stageLivePublished=true;
const liveStageFixture=()=>stageLiveMode?{...currentLiveStage,resultsPublishedAt:stageLivePublished?currentLiveStage.resultsPublishedAt:null}:stage;
const calendarStages=Array.from({length:25},(_,i)=>({...stage,id:i===0?stage.id:'calendar-'+i,name:i===24?'Уникальный этап поиска':'Аудит этапа '+i}));
const publicPerson = {id:'public-athlete',lastName:'Синтетический',firstName:'Спортсмен ДлинноеИмя',publicProfileAvailable:true,isPublic:true};
const carFixture={photoUrl:'synthetic-avatar',id:'synthetic-car',brand:'Lada',model:'Тестовый автомобиль',isActive:true,isPublic:true,configurations:[]};
const otherPerson={id:'other-participant',firstName:'Другой',lastName:'Спортсмен',isPublic:true,cars:[],registrations:[]};
const privatePerson = {id:'closed-athlete',lastName:'Архивный',firstName:'Спортсмен',isPublic:true};
const classRow = {id:'fixture-class',name:'Limited 2.0',direction:{name:'SPL'},unit:'DB'};
const rows = [publicPerson, privatePerson].map((participant, i) => ({
  id:'result-'+i,value:150-i,place:i+1,unit:'DB',registrationClass:{class:classRow},
  registration:{participant,stage},
}));
const hallAwards=Array.from({length:25},(_,i)=>({
 source:i===24?'result':'record',sourceId:'sport-award-'+i,kind:i===24?'STAGE_WINNER':'FORMER_RECORD',
 occurredAt:'2026-09-10T00:00:00.000Z',place:i===24?1:null,value:'155.0',unit:'DB',season:2026,
 participant:publicPerson,stage,class:{id:classRow.id,name:classRow.name,directionId:'spl',direction:'SPL'},historical:i===0,
}));
const record = {id:'fixture-record',class:classRow,value:160,stage,participant:privatePerson};
const people = Array.from({length:25}, (_,i)=>({ ...publicPerson, id:i===0?publicPerson.id:'athlete-'+i, cars:[] }));
let offline = false;
let holdSettings;
let holdCalendar;
let recordsFailed = false;
let awardsFailed = false;
let photoBroken=false,sitePosters=true,withdrawn=false,portraitWithdrawn=false;
let waitForPhoto,measuredPhotoAbsent=false;
let kingPublished=true;
let sessionUser=null;
let verifiedUser=undefined;
let documentsFailed = false;
let calendarFailed = false;
let stageListFailed = false;
let protocolHistory = false,holdArchive;
const archive={...stage,id:'archive',name:'Архивный этап',date:'2025-07-26',season:{year:2025},resultsPublishedAt:'2025-07-27'};
const upcoming={...stage,id:'next',date:'2027-03-20',season:{year:2027},status:'PUBLISHED',resultsPublishedAt:null};
const calendarCalls=[];
const calls = [];
let browser;
try {
 const executablePath=process.env.USD_BROWSER_EXECUTABLE??(engine==='chromium'?process.env.USD_CHROMIUM_PATH:undefined);
 browser=await play[engine].launch({executablePath,...engine==='chromium'?{args:['--no-sandbox']}:{}});

 const descriptor=devices[engine==='firefox'?'Pixel 7':'iPhone 13'];
 const context = await browser.newContext({...descriptor,...engine==='firefox'?{isMobile:false}:{},serviceWorkers:'block',reducedMotion:'reduce'});
 await context.route('**/*',async route=>{
  const request = route.request();
  const url = new URL(request.url());
  if (!['GET','HEAD','OPTIONS'].includes(request.method())&&!(url.pathname.endsWith('/auth/refresh')&&request.method()==='POST')) return route.abort();
  const apiPath=url.pathname.replace(/^\/api\//,'/');
  const isApi = url.hostname==='api.usd-russia.ru'||url.pathname.startsWith('/api/');
  if (!isApi) return url.origin===new URL(base).origin?route.continue():route.abort();
  // Match the API's authenticated cross-origin contract, including WebKit's
  // preflight for a passport opened from an authenticated session.
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':new URL(base).origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,HEAD,POST,OPTIONS','access-control-allow-headers':request.headers()['access-control-request-headers']??'content-type,authorization'}});
  calls.push(apiPath);
  let body = [];
  let status = 200;
  if (apiPath==='/auth/refresh') {
    if(sessionUser)body={user:sessionUser,accessToken:'synthetic-passport-session'};else status=401;
  } else if(apiPath==='/auth/me') {
    const current=verifiedUser===undefined?sessionUser:verifiedUser;
    if(current&&request.headers().authorization==='Bearer synthetic-passport-session')body={sub:current.id,participantId:current.participantId,role:current.role};else status=401;
  } else if(apiPath==='/participants/me'){
    if(sessionUser?.participantId)body={hasProfile:true,participant:{...publicPerson,id:sessionUser.participantId,user:{id:sessionUser.id}}};
    else body={hasProfile:false,participant:null};
  } else if (apiPath==='/site-settings/public') {
    if(holdSettings) await holdSettings;
    const documentSettings=['documents','compact-documents'].includes(url.searchParams.get('view'));
    body = {settings:{features:{sportShowcase:true,sportPosters:sitePosters},
      liveResults:{enabled:true,stageId:stage.id,refreshSeconds:5},homepage:{showLiveResults:true},
      navigation:{items:[['/','Главная'],['/stages','Этапы'],['/results','Результаты'],['/records','Рекорды'],['/participants','Участники'],['/news','Новости'],['/rules','Регламент'],['/documents','Документы'],['/partners','Партнёры'],['/contacts','Контакты']].map(([path,label],sortOrder)=>({path,label,enabled:true,sortOrder}))},
      ...(documentSettings?{legal:{legalApproved:true,privacyText:'1. Общие положения\n\nТекст политики.'}}:{})
    }};
    if(documentSettings&&documentsFailed)status=503;
  } else if(apiPath==='/site-settings/documents/personalDataConsent'){
    body={success:true,blocks:[{type:'table',rows:[
      Array.from({length:8},(_,i)=>'Столбец '+(i+1)),
      Array.from({length:8},(_,i)=>'Длинное••значение••поля••'+i),
    ]}]};
    if(documentsFailed)status=503;
  } else if (apiPath==='/stages/public'&&url.searchParams.get('view')==='calendar') {
    calendarCalls.push(Object.fromEntries(url.searchParams));
    if(holdCalendar)await holdCalendar;
    const query=url.searchParams.get('q')??'',cursor=url.searchParams.get('cursor')??'';
    const filtered=calendarStages.filter(row=>row.name.toLowerCase().includes(query.toLowerCase()));
    const start=cursor?filtered.findIndex(row=>row.id===cursor)+1:0;
    const data=filtered.slice(start,start+12);
    body={data,nextCursor:filtered.length>start+12?data.at(-1).id:null,seasons:[2026]};
    if(calendarFailed)status=503;
  } else if (apiPath==='/stages/public') {body=protocolHistory?[stage,archive,upcoming]:[liveStageFixture()];if(stageListFailed)status=503;}
  else if (apiPath==='/stages/public/'+stage.id) body=liveStageFixture();
  else if (protocolHistory && apiPath==='/results/stage/archive') {
   if(holdArchive)await holdArchive;
   body=rows.map((row,i)=>({...row,registration:{...row.registration,stage:archive},registrationClass:{
    class:{...classRow,id:'archive-class',direction:{name:'BFSPL'}},number:{number:i?17:7},
   }}));
  }
  else if (apiPath.startsWith('/results/stage/')) { body=rows; if(offline)status=503; }
  else if (apiPath==='/records/current') { body=[record]; if(recordsFailed)status=503; }
  else if (apiPath==='/participants/directory') {
    const cursor=url.searchParams.get('cursor'), direction=url.searchParams.get('directionId'), verified=url.searchParams.get('verified');
    const data=direction||verified?people.slice(0,1):people;
    body=cursor?{data:data.slice(24),nextCursor:null}:{data:data.slice(0,24),nextCursor:data.length>24?data[23].id:null};
  } else if (apiPath==='/sport-achievements/highlights') {
   body=url.searchParams.has('stageId')?[{id:'result-0',kind:'STAGE_WINNER'}]:
    url.searchParams.has('people')?[{id:publicPerson.id,kind:'CURRENT_RECORD'}]:[];
  } else if (apiPath==='/external-achievements/athlete/'+publicPerson.id) {
   body={data:[{id:'verified-external',format:'Тестовый формат',event:'Тестовое стороннее соревнование',
    year:2020,eventDate:null,direction:'SPL',className:'Synthetic SPL',result:'155 дБ',place:1,title:null}],nextCursor:null};
  } else if (apiPath==='/sport-achievements/filters') body={years:[2026],classes:[{id:classRow.id,name:classRow.name,direction:{id:'spl',name:'SPL'}}]};
  else if (apiPath==='/sport-achievements/classifications') {
   const champion={id:'synthetic-classification',year:2026,classId:classRow.id,className:classRow.name,
    direction:'SPL',participantId:publicPerson.id,firstName:publicPerson.firstName,lastName:publicPerson.lastName,
    protocolUrl:'https://example.invalid/synthetic-final.pdf',place:1,currentTeam:'Синтетический клуб',seasonCar:{id:carFixture.id,brand:'Lada',model:'Тестовый автомобиль'}};
   const king={...champion,id:'synthetic-king',classId:'king-of-bassrace',className:'King of BassRace',direction:'BassRace',
    nomination:'KING_OF_BASSRACE',sourceStageId:stage.id,sourceStageName:stage.name,protocolUrl:'/results?stageId='+stage.id};
   const noPhoto={...champion,id:'synthetic-final-no-photo',classId:'second-class',className:'Limited 3.0',place:2,
    seasonCar:null,sourceStageId:stage.id,sourceStageName:stage.name,protocolUrl:'/results?stageId='+stage.id};
   body={data:[champion,...(kingPublished?[king]:[]),...(url.searchParams.has('athleteId')?[noPhoto]:[])],nextCursor:null};
  }
  else if (apiPath==='/sport-achievements/totals') {
   const cursor=url.searchParams.get('cursor');
   body=cursor?{data:[{...people[24],total:1}],nextCursor:null}:{
    data:people.slice(0,24).map((person,i)=>({...person,total:i===0?2:1})),nextCursor:'totals-next',
   };
  }
  else if (apiPath==='/sport-achievements') {
   const kind=url.searchParams.get('kind');
   const data=kind==='RECORD_HISTORY'?hallAwards.filter(row=>row.source==='record').map(row=>({...row,rulesVersion:'2026',car:carFixture})):kind?hallAwards.filter(row=>row.kind===kind):hallAwards;
   const cursor=url.searchParams.get('cursor');
   body=cursor?{data:data.slice(24),nextCursor:null}:{data:data.slice(0,24),nextCursor:data.length>24?'sport-cursor':null};
   if(awardsFailed)status=503;
  } else if (apiPath==='/sport-achievements/athlete/'+publicPerson.id) {
   const historical={...hallAwards.at(-1),historical:true};
   const linked={...historical,sourceId:'career-record-2026',kind:'STAGE_PODIUM',place:2,historical:false};
   body={data:[historical,linked],nextCursor:null,summary:{wins:1,podiums:2,records:24}};
  } else if (apiPath==='/participants/'+publicPerson.id) body={...publicPerson,photoUrl:'synthetic-profile-portrait',cars:withdrawn?[]:[measuredPhotoAbsent?{...carFixture,photoUrl:null}:carFixture,{...carFixture,id:'synthetic-car2',model:'Вторая машина'}],registrations:[
   {id:'career-2025',car:carFixture,configurationVersion:{id:'version-1',configurationId:'sound-system',version:1},stage:{...stage,id:'sport-2025',date:'2025-08-20',season:{year:2025}},results:[rows[0]]},
   {id:'career-2026',car:carFixture,configurationVersion:{id:'version-2',configurationId:'sound-system',version:2},stage,results:[{...rows[0],id:'career-record-2026',value:155,place:2}]},
  ],sportAwardsVisible:true};
  else if(apiPath==='/participants/'+otherPerson.id) body=otherPerson;
  else if(apiPath==='/participants/historical-alias') body={...publicPerson,registrations:[]};
  else if(apiPath==='/participants/withdrawn-alias') {status=404;body={message:'Участник не найден'};}

  else if (apiPath==='/cars/'+carFixture.id) body={...carFixture,participant:publicPerson};
  else if(apiPath==='/media/public-file/PARTICIPANT_PHOTO/'+publicPerson.id){
   if(portraitWithdrawn)return route.fulfill({status:404,headers:{'access-control-allow-origin':'*'}});
   return route.fulfill({contentType:'image/svg+xml',headers:{'access-control-allow-origin':'*'},
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="360"><rect width="100%" height="100%" fill="#dd22aa"/><circle cx="150" cy="145" r="52" fill="#222"/><path d="M75 310q0-110 75-110t75 110" fill="#222"/></svg>'});
  }
  else if(apiPath.startsWith('/media/public-file/CAR_PHOTO/')){
   if(waitForPhoto)await waitForPhoto;
   if(photoBroken&&request.method()==='HEAD')return route.fulfill({status:404,headers:{'access-control-allow-origin':'*'}});
   if(photoBroken)return route.abort();
   return route.fulfill({contentType:'image/svg+xml',headers:{'access-control-allow-origin':'*'},body:'<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="660"><rect width="1000" height="660" fill="#04f9ba"/><path d="M0 450L600 50H1000V650H0Z" fill="#05756b"/><circle cx="500" cy="320" r="205" fill="#07373b"/><text x="365" y="350" fill="white" font-size="80">DEMO</text></svg>'});
  }else if (apiPath.startsWith('/media/')) return route.abort();
  await route.fulfill({status, json:body, headers:{'access-control-allow-origin':new URL(base).origin,'access-control-allow-credentials':'true'}});
 });
 for(const width of [390,1440]){
  const motion=await browser.newContext(width<740
   ? {...descriptor,...engine==='firefox'?{isMobile:false}:{},serviceWorkers:'block'}
   : {viewport:{width,height:900},serviceWorkers:'block'});
  const intro=await motion.newPage();
  const assets=[];
  intro.on('request',request=>assets.push(new URL(request.url()).pathname));
  let releaseSettings,releaseVisualScene;
  const settingsReady=new Promise(resolve=>{releaseSettings=resolve});
  const visualSceneReady=new Promise(resolve=>{releaseVisualScene=resolve;});
  const updatedSubtitle='Чемпионат по автозвуку. Обновлённые настройки.';
  await motion.route('**/*',async route=>{
   const url=new URL(route.request().url());
   const local=url.origin===new URL(base).origin;
   const api=url.hostname==='api.usd-russia.ru'||url.pathname.startsWith('/api/');
   if(api){
    const headers={'access-control-allow-origin':new URL(base).origin,'access-control-allow-credentials':'true'};
    if(url.pathname.endsWith('/site-settings/public')){
     await settingsReady;
     return route.fulfill({headers,json:{settings:{homepage:{heroSubtitle:updatedSubtitle}}}});
    }
    return route.fulfill({headers,json:[]});
   }
   if(!local)return route.abort();
   // Measure the artwork entrance even if GPU initialization is faster than the screenshot loop.
   if(width>=1024&&/\/LogoShowcase-[^/]+\.js$/.test(url.pathname))await visualSceneReady;
   // Slow the cold emblem response independently from CMS data.
   if(width<740&&url.pathname.startsWith('/usd/usd-emblem'))await new Promise(resolve=>setTimeout(resolve,300));
   return route.continue();
  });
  await intro.goto(base,{waitUntil:'domcontentloaded'});
  const emblem=intro.getByRole('button',{name:'Запустить визуальный импульс USD'});
  await emblem.waitFor();
  await intro.locator('.usd-hero-emblem[data-hero-ready]').waitFor();
  const stationary=await intro.evaluate(()=>{
   const selectors=['.u-header-inner','.u-cinema-copy h1','.u-cinema-copy p','.u-cinema-copy .u-actions','.usd-hero-emblem-visual'];
   return selectors.map(selector=>getComputedStyle(document.querySelector(selector)).animationName);
  });
  assert.deepEqual(stationary,['none','none','none','none','none'],'content and emblem must not wait for an intro');
  assert.equal(await emblem.locator('img').count(),1);
  const dismiss=intro.getByRole('button',{name:'Только необходимые',exact:true});
  if(await dismiss.isVisible())await dismiss.click();
  await emblem.locator('img').evaluate(img=>img.decode());
  await intro.evaluate(()=>document.fonts.ready);
  const clip=await emblem.boundingBox();
  assert.ok(clip&&clip.width>100&&clip.height>100);
  const glow=emblem.locator('.usd-emblem-glow');
  const opacities=[];
  for(const [frame,time] of [['before',0],['enter',1024],['ready',3200]]){
   const state=await glow.evaluate((el,time)=>{
    const animation=el.getAnimations().find(a=>a.animationName==='usd-emblem-resonance');
    if(!animation)throw Error('Missing finite emblem light animation');
    window.usdTestEmblemAnimation=animation;
    animation.pause();animation.currentTime=time;
    return {light:Number(getComputedStyle(el).opacity),visual:getComputedStyle(el.closest('.usd-hero-emblem-visual')).opacity};
   },time);
   assert.equal(state.visual,'1','the mark remains visible through the light pulse');
   assert.deepEqual(await emblem.boundingBox(),clip,'the mark does not move during its light effect');
   opacities.push(state.light);
   if(screenshots)await intro.screenshot({path:screenshots+'/'+engine+'-'+width+'-'+frame+'.png'});
  }
  assert.ok(opacities[1]>opacities[0]+.2&&Math.abs(opacities[2]-opacities[0])<.02,'only the light strengthens then returns');
  releaseVisualScene();
  releaseSettings();
  await intro.getByText(updatedSubtitle,{exact:true}).waitFor();
  assert.equal(await glow.evaluate(el=>el.getAnimations()[0]===window.usdTestEmblemAnimation),true,
   'CMS responses keep the same CSS animation');
  await glow.evaluate(el=>el.getAnimations()[0]?.finish());
  await emblem.focus();
  await intro.keyboard.press('Enter');
  await emblem.locator('.usd-hero-impulse').waitFor();
  await emblem.locator('.usd-hero-impulse').waitFor({state:'detached'});
  assert.equal(await emblem.evaluate(button=>document.activeElement===button),true);
  await intro.waitForTimeout(2600);
  if(width<740)assert.ok(!assets.some(path=>/LogoShowcase|three\.module/.test(path)), 'mobile must not load a desktop renderer');
  await intro.getByRole('link',{name:'Календарь этапов',exact:true}).first().click();
  await intro.waitForURL('**/stages');
  await intro.evaluate(()=>history.back());
  await intro.waitForURL(new URL('/',base).href);
  await emblem.waitFor();
  await intro.locator('.usd-hero-emblem[data-hero-ready]').waitFor();
  assert.equal(await intro.evaluate(()=>document.querySelector('.usd-emblem-glow').getAnimations()[0]!==window.usdTestEmblemAnimation),true,
   'returning to the homepage starts one new timeline');
  await intro.reload();
  await emblem.waitFor();
  await emblem.locator('img').evaluate(img=>img.decode());
  assert.equal(await emblem.locator('img').count(),1);
  await motion.close();
 }
 const page = await context.newPage();
 const errors = [];
 page.on('pageerror',error=>errors.push(error.message));
 let resolveSettings;
 holdSettings=new Promise(resolve=>{resolveSettings=resolve});
 await page.goto(base,{waitUntil:'domcontentloaded'});
 await page.getByRole('heading',{level:1}).waitFor();
 assert.equal(await page.locator('.usd-hero-emblem-visual').evaluate(element=>getComputedStyle(element).animationName),'none');
 assert.ok(await page.getByRole('link',{name:'Календарь этапов',exact:true}).isVisible());
 const accept=page.getByRole('button',{name:'Только необходимые',exact:true});
 if(await accept.isVisible())await accept.click();
 await page.getByRole('button',{name:'Запустить визуальный импульс USD'}).tap();
 assert.equal(await page.locator('.usd-hero-impulse').evaluate(element=>getComputedStyle(element).animationName),'none');
 resolveSettings();
 holdSettings=undefined;
 await page.locator('.public-live-freshness time').waitFor();
 const latestProtocol=page.getByRole('link',{name:'Последний протокол',exact:true});
 await latestProtocol.waitFor();
 assert.equal(await latestProtocol.getAttribute('href'),'/results?stageId='+stage.id,'homepage links directly to the confirmed published protocol');
 const homeLive=page.locator('[data-home-block="live-results"]');
 const captureHomeLive=async state=>{
  if(!screenshots)return;
  // Capture the real viewport with the fixed header in its normal position,
  // not a stitched element screenshot obscured by sticky overlays.
  await page.evaluate(()=>{
   if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
   const section=document.querySelector('[data-home-block="live-results"]');
   const header=document.querySelector('.u-header');
   window.scrollTo(0,section.getBoundingClientRect().top+window.scrollY-(header?.getBoundingClientRect().height||70)-18);
  });
  await page.waitForTimeout(300);
  await page.screenshot({path:screenshots+'/'+engine+'-390-'+state+'.png'});
 };
 assert.equal(await homeLive.getAttribute('data-live-state'),'archive');
 assert.ok(await homeLive.getByText('АРХИВ ЭТАПА',{exact:true}).count());
 assert.ok(await homeLive.getByText('Архивный Спортсмен',{exact:true}).count(),'archive retains official public results');
 const liveSummary=homeLive.locator('.usd-live-summary');
 assert.equal(await liveSummary.locator(':scope > li').count(),3,'summary stays a semantic list on the isolated home route');
 assert.ok(await liveSummary.evaluate(el=>{
  const style=getComputedStyle(el),box=el.getBoundingClientRect(),rows=[...el.querySelectorAll(':scope > li')].map(e=>e.getBoundingClientRect());
  return style.display==='flex'&&style.flexWrap==='wrap'&&parseFloat(style.gap)>=8&&rows.every(r=>r.left>=box.left-1&&r.right<=box.right+1)&&rows.every((r,i)=>rows.slice(i+1).every(q=>r.right<=q.left+1||q.right<=r.left+1||r.bottom<=q.top+1||q.bottom<=r.top+1));
 }),'summary chips have breathing room, wrap and do not overlap');
 const countStageReads=()=>calls.filter(path=>path==='/results/stage/'+stage.id).length;
 const archiveReads=countStageReads();
 await page.waitForTimeout(6200);
 assert.equal(countStageReads(),archiveReads,'completed stage must not poll every five seconds');
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.waitForFunction(()=>Boolean(document.querySelector('[data-live-state="archive"] .public-live-freshness time')));
 for(let attempt=0;attempt<30&&countStageReads()===archiveReads;attempt++)await page.waitForTimeout(100);
 assert.ok(countStageReads()>archiveReads,'archive refreshes when visitor returns');
 await captureHomeLive('archive');
 // The mounted homepage must see publication and phase authority change on
 // foreground return. Do not mask stale metadata by reloading the document.
 stageLiveMode=true;stageLivePublished=false;
 await page.waitForTimeout(300);
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.locator('[data-live-state="live"]').waitFor();
 await homeLive.getByText('ОЖИДАНИЕ ЗАМЕРОВ',{exact:true}).first().waitFor();
 assert.equal(await homeLive.getByText('Архивный Спортсмен',{exact:true}).count(),0,'unpublished live stage does not display prior result rows');
 stageLivePublished=true;
 await page.waitForTimeout(300);
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await homeLive.getByText('Архивный Спортсмен',{exact:true}).waitFor();
 assert.ok(await homeLive.getByText('ОБНОВЛЯЕТСЯ',{exact:true}).count());
 await captureHomeLive('active');
 offline=true;
 await page.locator('.public-live-freshness').getByText('Показаны данные последней успешной загрузки.').waitFor({timeout:15000});
 assert.ok(await page.locator('[data-home-block="live-results"]').getByText('Архивный Спортсмен',{exact:true}).count());
 const liveRetry=page.locator('.public-live-freshness').getByRole('button',{name:'Повторить загрузку'});
 const liveRead=page.waitForRequest(request=>new URL(request.url()).pathname.endsWith('/results/stage/'+stage.id));
 await liveRetry.click();
 await liveRead;
 offline=false;
 await page.locator('.public-live-freshness [role="status"]').waitFor({state:'hidden'});
 await context.setOffline(true);
 await page.locator('.public-live-freshness').getByText('Показаны данные последней успешной загрузки.').waitFor();
 await context.setOffline(false);
 await page.locator('.public-live-freshness [role="status"]').waitFor({state:'hidden'});
 stageLiveMode=false;
 await page.waitForTimeout(300);
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.locator('[data-live-state="archive"]').waitFor();
 // The transition stops short result polling without a page reload.
 await page.waitForTimeout(300);
 const completedReads=countStageReads();
 await page.waitForTimeout(6200);
 assert.equal(countStageReads(),completedReads,'mounted completed stage must no longer poll');
 stageListFailed=true;
 await page.goto(base);
 const stagesError=page.getByText('Не удалось загрузить этапы.',{exact:true});
 await stagesError.waitFor();
 assert.equal(await stagesError.count(),1,'dependent homepage blocks report a shared stage failure once');
 stageListFailed=false;
 await stagesError.locator('..').getByRole('button',{name:'Повторить загрузку'}).click();
 await page.locator('.public-live-freshness time').waitFor();
 // Skeleton articles deliberately share the layout classes of real cards.
 // Test the pending state separately, then count only actual stage cards.
 let releaseCalendar;
 holdCalendar=new Promise(resolve=>{releaseCalendar=resolve});
 await page.goto(base+'/stages',{waitUntil:'domcontentloaded'});
 const stageSkeleton=page.getByRole('status',{name:'Загружаем этапы'});
 const stageCards=page.locator('.public-stage-card:has(h2)');
 try {
  await stageSkeleton.waitFor({state:'visible'});
  assert.equal(await stageCards.count(),0,'loading placeholders must never count as stages');
  assert.equal(await stageSkeleton.locator('.public-stage-card').count(),4,'loading geometry remains present');
 } finally {releaseCalendar();holdCalendar=undefined;}
 await stageSkeleton.waitFor({state:'detached'});
 await stageCards.first().waitFor();
 assert.equal(await stageCards.count(),12,'calendar must initially show a bounded server page');
 assert.equal(calendarCalls.at(-1).cursor,'');
 await page.getByRole('button',{name:'Показать ещё этапы'}).click();
 await stageCards.nth(23).waitFor();
 await stageSkeleton.waitFor({state:'detached'});
 assert.equal(await stageCards.count(),24,'second page appends exactly twelve real stages');
 assert.equal(calendarCalls.at(-1).cursor,'calendar-11');
 const secondPageTitles=await stageCards.locator('h2').allTextContents();
 assert.equal(new Set(secondPageTitles).size,24,'no duplicate stages after paging');
 await page.getByRole('button',{name:'Показать ещё этапы'}).click();
 await stageCards.nth(24).waitFor();
 await stageSkeleton.waitFor({state:'detached'});
 assert.equal(await stageCards.count(),25,'last page contains the final stage');
 assert.equal(await page.getByRole('button',{name:'Показать ещё этапы'}).count(),0,'no load-more after final page');
 await page.getByRole('searchbox',{name:'Поиск этапа'}).fill('Уникальный');
 await page.getByRole('heading',{name:'Уникальный этап поиска'}).waitFor();
 await stageSkeleton.waitFor({state:'detached'});
 assert.equal(await stageCards.count(),1);
 assert.equal(calendarCalls.at(-1).cursor,'');
 assert.equal(calendarCalls.at(-1).q,'Уникальный');
 assert.equal(new URL(page.url()).searchParams.get('stageQuery'),'Уникальный');
 calendarFailed=true;
 await page.getByRole('searchbox',{name:'Поиск этапа'}).fill('Аудит');
 await page.getByText('Не удалось загрузить этапы.',{exact:true}).waitFor();
 calendarFailed=false;
 await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
 await stageCards.nth(11).waitFor();
 await stageSkeleton.waitFor({state:'detached'});
 assert.equal(await stageCards.count(),12);
 const stageDrawer=page.locator('.usd-calendar-filters details');
 const stageSummary=stageDrawer.locator('summary');
 if(screenshots)await page.locator('.usd-calendar-filters').screenshot({path:screenshots+'/'+engine+'-calendar-collapsed.png'});
 assert.equal(await stageDrawer.getAttribute('open'),null);
 assert.ok(await page.getByRole('searchbox',{name:'Поиск этапа'}).isVisible());
 await stageSummary.focus();
 await page.keyboard.press('Enter');
 const stageFilters=stageDrawer.locator('.usd-filter-content');
 assert.equal(await stageFilters.evaluate(el=>getComputedStyle(el).display),'grid');
 assert.equal(await stageFilters.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2,'mobile public filter grid has two columns');
 const stageStatus=stageDrawer.getByRole('combobox',{name:'Статус этапа'});
 await stageStatus.selectOption('completed');
 await stageSummary.click();
 assert.ok(await stageSummary.getByLabel('Активных фильтров: 1').isVisible());
 await stageSummary.click();
 assert.equal(await stageStatus.inputValue(),'completed');
 await page.getByRole('button',{name:'Сбросить фильтры',exact:true}).click();
 assert.equal(await stageStatus.inputValue(),'all');
 const toggle=page.getByRole('button',{name:'Открыть меню',exact:true});
 await toggle.click();
 const mobileHall=page.getByRole('navigation',{name:'Основная навигация'}).getByRole('link',{name:'Зал славы',exact:true});
 assert.ok(await mobileHall.isVisible(),'existing published menu shows Hall of Fame on mobile');
 if(screenshots)await page.locator('.public-nav-links[data-open=true]').screenshot({path:screenshots+'/'+engine+'-menu-mobile.png'});
 assert.equal(await page.locator('#public-content').evaluate(element=>element.inert),true);
 await page.keyboard.press('Escape');
 assert.equal(await toggle.evaluate(el=>document.activeElement===el),true);
 assert.equal(await page.locator('#public-content').evaluate(element=>element.inert),false);
 assert.equal(await page.locator('.public-stage-card[role="link"]').count(),0);
 const verifyStageActions=async()=>{
  const actions=stageCards.first().locator('.public-stage-actions');
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const details=actions.getByRole('link',{name:'Об этапе',exact:true});
  await details.waitFor({state:'visible'});
  await details.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
  const geometry=await stageCards.first().evaluate(card=>{
   const actions=[...card.querySelectorAll('.public-stage-actions > :is(a,button)')];
   return actions.map(action=>{
    const rect=action.getBoundingClientRect();
    const label=[...action.childNodes].find(node=>node.nodeType===Node.TEXT_NODE&&node.textContent.trim());
    const range=document.createRange();range.selectNodeContents(label);
    const text=range.getBoundingClientRect(),icon=action.querySelector('svg')?.getBoundingClientRect();
    const minX=Math.min(text.left,icon?.left??text.left),maxX=Math.max(text.right,icon?.right??text.right);
    return {text:label.textContent.trim(),height:rect.height,deltaY:Math.abs((text.top+text.bottom-rect.top-rect.bottom)/2),deltaX:Math.abs((minX+maxX-rect.left-rect.right)/2)};
   });
  });
  const primary=geometry.findIndex(action=>action.text==='Результаты этапа');
  const more=geometry.findIndex(action=>action.text==='Об этапе');
  assert.ok(primary>=0&&more>primary,'primary action appears before stage details in DOM and keyboard order');
  for(const action of geometry)assert.ok(action.height>=44&&action.deltaX<5&&action.deltaY<4,JSON.stringify(action));
 };
 await verifyStageActions();
 const mobileSize=page.viewportSize();
 await page.setViewportSize({width:1440,height:960});
 await verifyStageActions();
 if(screenshots)await stageCards.first().locator('.public-stage-actions').screenshot({path:screenshots+'/'+engine+'-stage-actions-desktop.png'});
 await page.setViewportSize(mobileSize);
 if(screenshots)await stageCards.first().locator('.public-stage-actions').screenshot({path:screenshots+'/'+engine+'-stage-actions-mobile.png'});
 await stageCards.first().getByRole('link',{name:'Об этапе'}).click();
 const stageActions=page.locator('.passport-event-hero .public-stage-actions');
 await stageActions.waitFor();
 await page.locator('.public-stage-detail-poster').waitFor();
 const stageOrder=await page.evaluate(()=>{
  const actions=document.querySelector('.passport-event-hero .public-stage-actions').getBoundingClientRect();
  const poster=document.querySelector('.public-stage-detail-poster').getBoundingClientRect();
  return {actionsBottom:actions.bottom,posterTop:poster.top};
 });
 assert.ok(stageOrder.actionsBottom<=stageOrder.posterTop+1,'stage actions precede the poster on mobile: '+JSON.stringify(stageOrder));
 // Deny only the synthetic favourite write. Consent and unrelated storage
 // continue to work so the test observes the real local error state.
 await page.evaluate(()=>{
  const original=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
   if(key==='usd:public-favorites:stages')throw new DOMException('Fixture storage disabled','QuotaExceededError');
   return original.call(this,key,value);
  };
 });
 const favorite=page.getByRole('button',{name:'Сохранить этап',exact:true});
 await favorite.click();
 await page.getByText('Не удалось сохранить на этом устройстве.',{exact:true}).waitFor();
 assert.equal(await favorite.getAttribute('aria-pressed'),'false','failed writes must not appear saved');

 documentsFailed=true;
 await page.goto(base+'/documents/personalDataConsent');
 await page.getByText('Не удалось загрузить текст документа.',{exact:false}).waitFor();
 assert.equal(await page.getByText('Документ не опубликован',{exact:true}).count(),0);
 documentsFailed=false;
 await page.locator('.public-legal-document').getByRole('button',{name:'Повторить загрузку'}).click();
 const scrollRegion=page.getByRole('region',{name:'Таблица документа с горизонтальной прокруткой'});
 await scrollRegion.waitFor();
 assert.equal(await scrollRegion.getAttribute('tabindex'),'0');
 await scrollRegion.focus();
 assert.equal(await scrollRegion.evaluate(el=>document.activeElement===el),true);
 await page.keyboard.press('ArrowRight');
 await page.waitForFunction(()=>document.querySelector('.public-rules-table-wrap')?.scrollLeft>0);
 await page.goto(base+'/results?stageId='+stage.id);
 await page.locator('.public-result-card:not(.usd-skeleton *)').first().waitFor();
 assert.ok(await page.locator('a[href="/participants/public-athlete"]').count());
 await page.locator('.public-result-card').getByText('Победитель этапа',{exact:true}).waitFor();
 assert.equal(await page.locator('a[href="/participants/closed-athlete"]').count(),0);
 const podium=page.locator('.score-podium-panel').first();
 await podium.locator('summary').click();
 const savedViewport=page.viewportSize();
 for(const width of [1440,1920]){
  await page.setViewportSize({width,height:900});
  assert.ok((await podium.locator('.score-podium').boundingBox()).height<=135,'compact desktop podium');
  const picker=await page.locator('.score-stage-picker label').evaluateAll(labels=>labels.map(el=>el.getBoundingClientRect().top));
  assert.ok(Math.abs(picker[0]-picker[1])<2,'season and stage labels align on desktop');
  const positions=await podium.locator('.score-podium-slot').evaluateAll(slots=>slots.map(el=>el.getBoundingClientRect().top));
  assert.ok(positions[1]<positions[0]&&positions[0]<positions[2],'desktop podium must step up to first and down to third');
  const podiumMax=await podium.locator('.score-podium-slot').evaluateAll(slots=>Math.max(...slots.map(el=>el.getBoundingClientRect().height)));
  assert.ok(podiumMax<=145,'desktop podium is compact at '+width+': '+podiumMax);
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await podium.locator('.score-step').first().evaluate(el=>getComputedStyle(el).animationName),'usd-podium-lift');
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await podium.locator('.score-step').first().evaluate(el=>getComputedStyle(el).animationName),'none');
 }
 await page.setViewportSize(savedViewport);
 await podium.locator('summary').click();
 const scoreDrawer=page.locator('.score-filters details');
 assert.equal(await scoreDrawer.getAttribute('open'),null);
 await scoreDrawer.locator('summary').click();
 await scoreDrawer.getByRole('combobox',{name:'Направление'}).selectOption('SPL');
 assert.equal(new URL(page.url()).searchParams.get('direction'),'SPL');
 await page.getByRole('searchbox',{name:'Поиск по измерениям'}).fill('архивный');
 await page.waitForURL(url=>url.searchParams.get('q')==='архивный');
 protocolHistory=true;
 await page.goto(base+'/results?stageId='+stage.id+'&direction=BFSPL&class=missing');
 const years=page.locator('.score-stage-picker select').first(),stages=page.locator('.public-stage-select select');
 await page.locator('.score-stage-hero h2').getByText(stage.name).waitFor();
 assert.equal(new URL(page.url()).searchParams.has('direction'),false);
 await page.locator('.score-filters summary').click();
 await page.locator('.score-filters select').first().selectOption('SPL');
 await page.locator('.score-filters select').last().selectOption({index:1});
 assert.ok(new URL(page.url()).searchParams.has('class'));
 await years.selectOption('2025');
 await page.locator('.score-stage-hero h2').getByText(archive.name).waitFor();
 assert.equal(new URL(page.url()).searchParams.has('direction'),false);
 assert.equal(new URL(page.url()).searchParams.has('class'),false);
 assert.equal(await stages.inputValue(),archive.id);
 assert.equal(new URL(page.url()).searchParams.get('stageId'),archive.id);
 const search=page.getByRole('searchbox',{name:'Поиск по измерениям'});
 if(engine==='chromium'){
  // Start with the next focus target inside the layout viewport, behind the fixed dock.
  await page.locator('.score-stage-actions button').focus();
  await search.evaluate(el=>{
   const dock=document.querySelector('.u-mobile-dock').getBoundingClientRect();
   window.scrollBy({top:el.getBoundingClientRect().top-dock.top-3,behavior:'instant'});
  });
  await page.keyboard.press('Tab');
  await page.waitForFunction(()=>{
   const el=document.activeElement,box=el.getBoundingClientRect();
   const dock=document.querySelector('.u-mobile-dock').getBoundingClientRect();
   return el.matches('.score-search input') && box.bottom<dock.top &&
    el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
  });
 }
 await search.fill('№ 007');
 await page.locator('.score-count').getByText('Найдено: 1',{exact:true}).waitFor();
 assert.match(await page.locator('.public-result-context').innerText(),/№ 007/);
 assert.equal(await page.locator('.score-class-heading>span').innerText(),'2 результата');
 await years.selectOption('2027');
 await page.locator('.public-results-workspace[data-results-state="empty"] .public-muted-empty').waitFor();
 assert.equal(await stages.isDisabled(),true);
 await page.waitForFunction(()=>document.querySelector('.score-stage-picker').getBoundingClientRect().top>=document.querySelector('.p-public-header').getBoundingClientRect().bottom);
 assert.equal(new URL(page.url()).searchParams.has('stageId'),false);
 await page.evaluate(()=>history.back());
 await page.locator('.score-stage-hero h2').getByText(archive.name).waitFor();
 assert.equal(await years.inputValue(),'2025');
 assert.equal(await search.inputValue(),'№ 007');
 await page.evaluate(()=>history.forward());
 await page.locator('.public-results-workspace[data-results-state="empty"]').waitFor();
 assert.equal(await years.inputValue(),'2027');
 // Foreign selection and a late response must never replace a newer protocol.
 let releaseArchive;
 holdArchive=new Promise(resolve=>{releaseArchive=resolve});
 const pending=page.waitForRequest(request=>new URL(request.url()).pathname.endsWith('/results/stage/archive'));
 await page.goto(base+'/results?season=2025&stageId='+stage.id);
 await pending;
 // A geometry-matching skeleton has the same hero class, but cannot expose a protocol.
 const waitingProtocol=page.locator('.public-results-workspace[data-results-state="loading"]');
 await waitingProtocol.locator('.usd-skeleton[data-layout="scoreboard"]').waitFor();
 assert.equal(await waitingProtocol.getAttribute('aria-busy'),'true');
 assert.equal(await page.locator('.score-stage-hero:not(.usd-skeleton *)').count(),0);
 assert.equal(await page.locator('.score-stage-hero h2').count(),0);
 assert.equal(await page.locator('.public-result-card:not(.usd-skeleton *)').count(),0);
 await years.selectOption('2026');
 await page.locator('.score-stage-hero h2').getByText(stage.name).waitFor();
 const late=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/results/stage/archive'));
 releaseArchive();
 const lateArchive=await late;
 await lateArchive.finished();
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await years.inputValue(),'2026');
 assert.equal(await stages.inputValue(),stage.id);
 assert.equal(await page.locator('.score-stage-hero h2').innerText(),stage.name);
 assert.equal(await page.locator('.score-stage-hero h2').getByText(archive.name,{exact:true}).count(),0);
 protocolHistory=false;
 recordsFailed=true;
 await page.goto(base+'/records');
 await page.getByText('Не удалось загрузить рекорды.',{exact:true}).waitFor();
 assert.equal(await page.getByText('Рекорды пока не опубликованы.',{exact:true}).count(),0);
 recordsFailed=false;
 await page.getByRole('button',{name:'Повторить загрузку'}).click();
 await page.locator('.public-record-card:not(.usd-skeleton *)').first().waitFor();
 assert.equal(await page.locator('a[href="/participants/closed-athlete"]').count(),0);
 awardsFailed=true;
 await page.locator('main').getByRole('link',{name:'Зал славы',exact:true}).click();
 await page.getByText('Не удалось загрузить достижения USD.').waitFor();
 awardsFailed=false;
 await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
 const awardCards=page.locator('.sport-award-card');
 await awardCards.nth(23).waitFor();
 assert.equal(await awardCards.count(),24);
 await page.getByRole('button',{name:'Показать ещё достижения'}).click();
 await awardCards.nth(24).waitFor();
 const hallDrawer=page.locator('.sport-hall details.usd-filter-drawer');
 assert.equal(await hallDrawer.getAttribute('open'),null);
 await hallDrawer.locator('summary').click();
 await hallDrawer.getByRole('combobox',{name:'Достижение',exact:true}).selectOption('STAGE_WINNER');
 await page.waitForURL(url=>url.searchParams.get('kind')==='STAGE_WINNER');
 if(engine==='chromium'){
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.getByRole('button',{name:'Скопировать ссылку на зачёт',exact:true}).click();
  await page.getByRole('status').getByText('Ссылка скопирована',{exact:true}).waitFor();
  assert.equal(new URL(await page.evaluate(()=>navigator.clipboard.readText())).searchParams.get('kind'),'STAGE_WINNER');
 }

 await page.getByText('Победитель этапа',{exact:true}).last().waitFor();
 assert.equal(await awardCards.count(),1);
 const basis=awardCards.first().locator('summary');
 await basis.focus();
 await page.keyboard.press('Enter');
 await awardCards.first().getByRole('link',{name:stage.name}).waitFor();
 for(const width of [320,375,390,430,768,1024,1101,1150,1280,1440,1920,2560]){
  await page.setViewportSize({width,height:900});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'hall of fame overflow '+width);
  if(width>1100){
   const rails=await page.evaluate(()=>({header:document.querySelector('.u-header-inner').getBoundingClientRect().left,page:document.querySelector('.p-inner-page').getBoundingClientRect().left}));
   assert.ok(Math.abs(rails.header-rails.page)<1,'public heading and header share the same rail at '+width);
  }
  {
   const menu=page.getByRole('navigation',{name:'Основная навигация'});
   const disclosure=menu.getByRole('button',{name:'Открыть меню',exact:true});
   await disclosure.click();
   const hall=menu.getByRole('link',{name:'Зал славы',exact:true});
   await hall.waitFor({state:'visible'});
   const box=await hall.boundingBox();
   assert.ok(box&&box.x>=0&&box.x+box.width<=width,'Hall of Fame link fits desktop menu '+width);
   assert.equal(await hall.getAttribute('aria-current'),'page');
   assert.equal(await hall.getAttribute('href'),'/hall-of-fame');
   await hall.click({trial:true});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'open desktop menu overflow '+width);
   await page.keyboard.press('Escape');
   await disclosure.waitFor({state:'visible'});
   assert.equal(await disclosure.getAttribute('aria-expanded'),'false');
   assert.equal(await disclosure.evaluate(el=>document.activeElement===el),true);
  }
  if(process.env.USD_HERO_QA_SCREENSHOTS&&[390,1440].includes(width)){
   await page.screenshot({path:process.env.USD_HERO_QA_SCREENSHOTS+'/'+engine+'-hall-'+width+'.png'});
  }
 }
 await page.getByRole('button',{name:'История рекордов',exact:true}).click();
 await page.locator('.sport-record-timeline').getByText('Редакция правил: 2026').waitFor();
 assert.equal(await page.locator('.sport-record-timeline li').count(),24);
 assert.equal(await page.locator('.sport-record-timeline a[href="/cars/synthetic-car"]').count(),24);
 await page.getByRole('button',{name:'Победы',exact:true}).click();
 await page.locator('.sport-hall-totals li').first().waitFor();
 assert.equal(await page.locator('.sport-hall-totals li').count(),24);
 assert.equal(new URL(page.url()).searchParams.get('view'),'wins');
 await page.getByRole('button',{name:'Показать ещё спортсменов'}).click();
 await page.locator('.sport-hall-totals li').nth(24).waitFor();
 await page.getByRole('button',{name:'Титулы сезонов',exact:true}).click();
 await page.getByRole('link',{name:'Утверждённый итоговый протокол'}).waitFor();
 const gallery=page.locator('.usd-title-gallery');
 const splTitles=gallery.locator('.usd-title-direction').filter({has:page.getByRole('heading',{name:'SPL',exact:true})});
 const winners=splTitles.locator('.usd-season-selected');
 await gallery.getByRole('heading',{name:'Чемпионы сезона 2026',exact:true}).waitFor();
 assert.equal(await winners.count(),1);
 assert.equal(await winners.getByRole('heading',{name:classRow.name,exact:true}).count(),1);
 const ordinaryChampion=winners.locator('.usd-title-result[data-place="1"]');
 assert.equal(await ordinaryChampion.count(),1);
 assert.equal(await ordinaryChampion.locator('.usd-title-measure').count(),0,'a manual edition has no linked final reading');
 const kingCard=gallery.locator('[data-nomination="KING_OF_BASSRACE"]');
 await ordinaryChampion.getByText('Сейчас в команде: Синтетический клуб').waitFor();
 assert.equal(await ordinaryChampion.locator('a[href="/cars/synthetic-car"]').count(),1);
 assert.equal(await kingCard.count(),1);
 assert.equal(await kingCard.locator('[aria-label="1-е место"]').count(),0);
 assert.equal(await kingCard.locator('a[href="/cars/synthetic-car"]').count(),1);
 for(const width of [320,390,1440,1920]){
  await page.setViewportSize({width,height:900});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'title gallery overflow '+width);
  if(screenshots)await gallery.screenshot({path:screenshots+'/'+engine+'-champions-'+width+'.png'});
 }
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Сравнение',exact:true}).click();
 await page.waitForURL(url=>url.searchParams.get('view')==='compare');
 const comparison=page.getByRole('region',{name:'Сравнение спортсменов USD',exact:true});
 const compareButton=comparison.getByRole('button',{name:'Сравнить результаты',exact:true});
 const comparisonSearch=comparison.getByRole('searchbox',{name:'Найти спортсмена для сравнения',exact:true});
 await comparisonSearch.waitFor();
 assert.equal(await compareButton.isDisabled(),true,'comparison starts without a selection');
 await comparisonSearch.fill('Спортсмен');
 const compareOptions=comparison.locator('.usd-compare-options>button');
 await compareOptions.nth(4).waitFor();
 await compareOptions.nth(0).click();
 assert.equal(await compareButton.isDisabled(),true,'one athlete cannot be compared');
 await compareOptions.nth(1).click();
 assert.equal(await compareButton.isEnabled(),true,'two athletes can be compared');
 await compareOptions.nth(2).click();
 await compareOptions.nth(3).click();
 await comparison.getByText('Выбрано 4 из 4',{exact:true}).waitFor();
 assert.equal(await compareOptions.nth(4).isDisabled(),true,'a fifth athlete cannot silently replace a selection');
 assert.equal(new URL(page.url()).searchParams.get('athletes'),'public-athlete,athlete-1,athlete-2,athlete-3');
 await comparison.getByRole('button',{name:'Убрать спортсмена 1',exact:true}).click();
 await compareOptions.nth(4).click();
 await comparison.getByText('Выбрано 4 из 4',{exact:true}).waitFor();
 assert.equal(new URL(page.url()).searchParams.get('athletes'),'athlete-1,athlete-2,athlete-3,athlete-4');
 assert.ok(await comparison.evaluate(node=>node.getBoundingClientRect().right<=innerWidth),'four athletes fit at 390px');
 if(screenshots)await comparison.locator('.usd-compare-selected').screenshot({path:screenshots+'/'+engine+'-compare-slots.png'});
 const comparisonCalls=calls.length;
 await page.goto(base+'/hall-of-fame?view=compare&athletes=historical-alias,other-participant,public-athlete');
 await comparison.getByRole('heading',{name:'Результаты сравнения',exact:true}).waitFor();
 await page.waitForURL(url=>url.searchParams.get('athletes')==='public-athlete,other-participant');
 assert.equal(await comparison.locator('.usd-compare-picked').count(),2);
 assert.equal(await comparison.locator('.usd-compare-overview a[href="/participants/public-athlete"]').count(),1);
 assert.equal(calls.slice(comparisonCalls).filter(p=>p.startsWith('/participants/')).length,3,'normalization must not fetch the same profiles again');
 await page.goto(base+'/hall-of-fame?view=compare&athletes=historical-alias,withdrawn-alias');
 await comparison.getByText('Профиль недоступен',{exact:true}).waitFor();
 assert.equal(await comparison.locator('.usd-compare-overview').count(),0);
 await page.goto(base+'/hall-of-fame?view=compare&athletes=historical-alias,public-athlete');
 await page.waitForURL(url=>url.searchParams.get('athletes')==='public-athlete');
 await comparison.getByText('Добавьте ещё одного спортсмена.',{exact:true}).waitFor();
 assert.equal(await compareButton.isDisabled(),true);

 await page.setViewportSize({width:2560,height:900});
 await page.goto(base+'/participants');
 const athleteCards=page.locator('a.ath-card[href]');
 await athleteCards.first().waitFor();
 assert.equal(await athleteCards.count(),24);
 await athleteCards.first().getByText('Действующий рекордсмен',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Показать ещё участников'}).click();
 await athleteCards.nth(24).waitFor();
 assert.equal(await athleteCards.count(),25);
 assert.equal(calls.includes('/participants'),false);
 const directoryDrawer=page.locator('.ath-filters details');
 assert.equal(await directoryDrawer.getAttribute('open'),null);
 assert.ok(await page.getByRole('searchbox',{name:'Поиск участника',exact:true}).isVisible());
 await directoryDrawer.locator('summary').click();
 await directoryDrawer.getByRole('combobox',{name:'Направление',exact:true}).selectOption('spl');
 await athleteCards.first().waitFor();
 await page.waitForFunction(()=>document.querySelectorAll('a.ath-card').length===1);
 assert.equal(new URL(page.url()).searchParams.get('directionId'),'spl');
 await directoryDrawer.getByRole('combobox',{name:'Сторонние достижения',exact:true}).selectOption('external');
 assert.equal(new URL(page.url()).searchParams.get('verified'),'external');
 await page.goto(base+'/participants/public-athlete');
 await page.locator('.ath-profile-info h1').waitFor();
 for (const width of [320,375,390,430,768,1024,1101,1150,1280,1440,1920,2560]) {
  await page.setViewportSize({width,height:900});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'profile overflow '+width);
  const identity=await page.locator('.ath-profile-info .ath-identity').boundingBox();
  assert.ok(identity.width>=120,'profile identity must have room at '+width);
  const tabs=await page.locator('.ath-tabs button').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().top));
  assert.equal(tabs.length,5);
  assert.equal(new Set(tabs).size,width<=600?2:1,'avoid an isolated awards tab at '+width);
  const cover=page.locator('.ath-profile-cover .ath-cover-img');
  assert.equal(await cover.evaluate(node=>getComputedStyle(node).objectFit),'contain');
  assert.ok((await cover.boundingBox()).height<=300,'compact passport image');
 }
 const passportCompare=page.getByRole('link',{name:'Сравнить результаты',exact:true});
 const compareTarget=new URL(await passportCompare.getAttribute('href'),base);
 assert.equal(compareTarget.pathname,'/hall-of-fame');
 assert.equal(compareTarget.searchParams.get('view'),'compare');
 assert.equal(compareTarget.searchParams.get('athletes'),publicPerson.id);
 await page.getByRole('button',{name:'Карьера',exact:true}).click();
 await page.getByRole('heading',{name:'Спортивная карьера'}).waitFor();
 await page.locator('.athlete-career').getByLabel('Сезон').selectOption('2025');
 assert.equal(await page.locator('.athlete-career__stages > li').count(),1);
 assert.ok(await page.locator('.athlete-career__stages > li').getByText(/2025/).first().isVisible());
 await page.getByRole('button',{name:'Обзор',exact:true}).click();
 const card=page.getByRole('region',{name:'Карточка для публикации',exact:true});
 const privateCabinet=base+'/participant?tab=profile&section=personal';
 const otherId=otherPerson.id;
 for(const width of (process.env.USD_POSTER_QA_WIDTHS??'390,1440').split(',').map(Number)){
  await page.setViewportSize({width,height:900});
  for(const role of ['guest','other','admin','owner']){
   const account=role==='guest'?null:{id:'fixture-'+role,role:role==='admin'?'ADMIN':'PARTICIPANT',email:role+'@example.invalid',emailVerifiedAt:'2026-01-01',participantId:role==='admin'?null:role==='owner'?publicPerson.id:otherId};
   sessionUser=account;
   await page.goto(base+'/participants/public-athlete');
   await page.locator('.ath-profile-info h1').waitFor();
   assert.equal(await card.count(),0,'no poster on public passport for '+role);
   assert.equal(await page.getByRole('button',{name:'Скачать PNG',exact:true}).count(),0);
   if(screenshots&&role==='guest')await page.screenshot({path:screenshots+'/'+width+'-public-no-poster.png'});
   // Even a direct URL with somebody else's ID never loads their poster in the cabinet.
   await page.goto(privateCabinet+'&participantId='+publicPerson.id);
   if(role==='guest'){
    await page.waitForURL(/\/login(?:\?|$)/);
    assert.equal(await card.count(),0);
   }else if(role==='admin'){
    await page.locator('#profile-match-title').waitFor();
    assert.equal(await card.count(),0);
   }else if(role==='other'){
    await page.getByRole('heading',{name:'Личные данные',exact:true}).waitFor();
    await card.waitFor();
    assert.equal(await card.getByLabel('Содержание').locator('option').count(),1);
    await card.getByRole('button',{name:'Предпросмотр',exact:true}).click();
    await card.getByRole('img',{name:/Другой/}).waitFor();
    assert.equal(await card.getByRole('img',{name:/Синтетический/}).count(),0);
    assert.equal(await card.getByRole('checkbox').count(),0);
   }else{
    await card.waitFor();
    assert.equal(await page.getByRole('heading',{name:'Карточка для публикации',exact:true}).count(),1);
    // The verified server identity can change after the form was mounted.
    verifiedUser={...account,participantId:otherId};
    await card.getByRole('button',{name:'Предпросмотр',exact:true}).click();
    await card.getByRole('status').getByText(/только владелец профиля/).waitFor();
    assert.equal(await card.getByRole('img').count(),0);
    verifiedUser=undefined;
    await card.getByLabel('Содержание').focus();
    assert.ok(await card.getByLabel('Содержание').evaluate(el=>el.clientHeight>=44&&document.activeElement===el));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'cabinet has no horizontal overflow');
    if(screenshots)await card.screenshot({path:screenshots+'/'+width+'-owner-cabinet.png'});
   }
  }
 }
 await card.getByLabel('Содержание').selectOption('result-sport-award-24');
 await card.getByRole('button',{name:'Предпросмотр',exact:true}).click();
 const preview=card.getByRole('img',{name:/Предпросмотр карточки/});
 await preview.waitFor();
 assert.equal(await preview.evaluate(img=>img.naturalWidth),1080);
 if(screenshots)await card.screenshot({path:screenshots+'/'+engine+'-share-preview.png'});
 await card.getByRole('button',{name:'Скрыть предпросмотр',exact:true}).click();
 await preview.waitFor({state:'detached'});
 for(const [format,height] of [['square',1080],['portrait',1920]]){
  await card.getByLabel('Формат').selectOption(format);
  const event=page.waitForEvent('download');
  await card.getByRole('button',{name:'Скачать PNG'}).click();
  const download=await event;
  const png=await readFile(await download.path());
  assert.equal(png.readUInt32BE(16),1080);
  assert.equal(png.readUInt32BE(20),height);
  if(process.env.USD_HERO_QA_SCREENSHOTS){
   await download.saveAs(process.env.USD_HERO_QA_SCREENSHOTS+'/'+engine+'-share-'+format+'.png');
  }
  await card.getByRole('status').getByText('Карточка скачана.').waitFor();
 }
 const {inspectPoster}=await import('./passport-poster-qa.mjs');
 const withPhoto=card.getByRole('checkbox',{name:/Добавить опубликованное фото автомобиля/});
 const content=card.getByLabel('Содержание');
 // Start with a deliberately selected different garage car.
 await content.selectOption('passport');
 await withPhoto.check();
 await card.getByLabel('Фото из гаража').selectOption('synthetic-car2');
 const inspectWithoutCar=async(id,status,filename)=>{
  await content.selectOption(id);
  assert.equal(await withPhoto.count(),0,'no replacement photograph is offered for '+id);
  await card.getByText(status).waitFor();
  const start=calls.length;
  await inspectPoster(page,card,base,'portrait',false,screenshots&&screenshots+'/'+engine+'-'+filename+'.png',true);
  assert.ok(!calls.slice(start).some(path=>path.startsWith('/media/public-file/CAR_PHOTO/')),'the output requests no car image for '+id);
 };
 await inspectWithoutCar('result-sport-award-24',/нет подтверждённого публичного фото автомобиля/,'poster-historical-award');
 assert.match(await content.locator('option[value="title-synthetic-classification"]').textContent(),/Чемпион сезона 2026/u);
 await inspectWithoutCar('title-synthetic-classification',/нет подтверждённого публичного фото автомобиля/,'poster-archived-title');
 await content.selectOption('result-career-record-2026');
 await card.getByLabel(/фото автомобиля из результата: Lada Тестовый автомобиль/).waitFor();
 assert.equal(await card.getByLabel('Фото из гаража').count(),0,'the exact published measurement provides the award car');
 const linkedStart=calls.length;
 await inspectPoster(page,card,base,'square',true,screenshots&&screenshots+'/'+engine+'-poster-linked-award.png',true);
 const linkedCarRequests=calls.slice(linkedStart).filter(path=>path.startsWith('/media/public-file/CAR_PHOTO/'));
 assert.ok(linkedCarRequests.length>=2&&linkedCarRequests.every(path=>path==='/media/public-file/CAR_PHOTO/synthetic-car'));
 await content.selectOption('passport');
 await inspectPoster(page,card,base,'square',true,screenshots&&screenshots+'/'+engine+'-poster-square.png');
 // A previously selected garage photo must not be attributed to a different car's personal best.
 await card.getByLabel('Фото из гаража').selectOption('synthetic-car2');
 await content.selectOption('personal-career-record-2026');
 assert.equal(await card.getByLabel('Фото из гаража').count(),0,'personal best must not offer unrelated garage cars');
 await card.getByLabel(/фото автомобиля из результата: Lada Тестовый автомобиль/).waitFor();
 for(const format of ['square','portrait']){
  const start=calls.length;
  await inspectPoster(page,card,base,format,true,screenshots&&screenshots+'/'+engine+'-personal-best-'+format+'.png',true);
  const loaded=calls.slice(start).filter(path=>path.startsWith('/media/public-file/CAR_PHOTO/'));
  assert.ok(loaded.length>=2&&loaded.every(path=>path==='/media/public-file/CAR_PHOTO/synthetic-car'),'preview and download use only the measured car');
 }
 // The other car remains public even when the measured car does not have a public photo.
 measuredPhotoAbsent=true;
 await page.reload();await card.waitFor();
 await withPhoto.check();
 await content.selectOption('personal-career-record-2026');
 await card.getByText(/У автомобиля из этого результата нет опубликованного фото/).waitFor();
 assert.equal(await withPhoto.count(),0,'no replacement car photo when the measured car has none');
 const withoutCarStart=calls.length;
 await inspectPoster(page,card,base,'portrait',false,screenshots&&screenshots+'/'+engine+'-personal-best-no-car.png',true);
 assert.ok(!calls.slice(withoutCarStart).some(path=>path.startsWith('/media/public-file/CAR_PHOTO/')),'the output requests no car image');
 measuredPhotoAbsent=false;
 await page.reload();await card.waitFor();await withPhoto.check();
 assert.equal(await content.locator('optgroup[label="Результаты"] option').count(),2);
 await content.selectOption('measurement-career-record-2026');
 await card.getByText(/фото автомобиля из результата: Lada Тестовый автомобиль/).waitFor();
 assert.equal(await card.getByLabel('Фото из гаража').count(),0,'result only permits the car used for that measurement');
 await inspectPoster(page,card,base,'portrait',true,screenshots&&screenshots+'/'+engine+'-poster-result-2026.png',true);
 await card.getByRole('button',{name:'Предпросмотр',exact:true}).click();
 await preview.waitFor();
 portraitWithdrawn=true;
 await card.getByRole('button',{name:'Скачать PNG'}).click();
 await card.getByText(/Не удалось загрузить фото/).waitFor();
 assert.equal(await preview.count(),0,'a withdrawn participant photo invalidates the combined preview');
 portraitWithdrawn=false;
 await content.selectOption('season-2026');
 assert.match(await content.locator('option[value="season-2026"]').textContent(),/Итоги сезона 2026.*Результатов: 1/);
 await withPhoto.uncheck();
 await inspectPoster(page,card,base,'square',false,screenshots&&screenshots+'/'+engine+'-poster-season-2026.png',true);
 await content.selectOption('passport');
 await withPhoto.check();
 const kingOption=card.getByLabel('Содержание').locator('option[value="title-synthetic-king"]');
 assert.equal(await kingOption.count(),1);
 assert.doesNotMatch(await kingOption.textContent(),/1-е место/);
 await card.getByLabel('Фото из гаража').selectOption('synthetic-car2');
 await card.getByLabel('Содержание').selectOption('title-synthetic-final-no-photo');
 assert.equal(await withPhoto.count(),0,'no garage photo can substitute for an unconfirmed final photo');
 await card.getByText(/нет подтверждённого публичного фото автомобиля/).waitFor();
 await inspectPoster(page,card,base,'square',false,screenshots&&screenshots+'/'+engine+'-poster-final-no-photo.png');
 await card.getByLabel('Содержание').selectOption('title-synthetic-king');
 assert.equal(await card.getByLabel('Фото из гаража').count(),0,'a later garage car is not a final photo');
 await card.getByText(/с финала: Lada Тестовый автомобиль/).waitFor();
 await inspectPoster(page,card,base,'portrait',true,screenshots&&screenshots+'/'+engine+'-poster-king.png');
 await card.getByRole('button',{name:'Предпросмотр',exact:true}).click();
 await preview.waitFor();
 kingPublished=false;
 await card.getByRole('button',{name:'Скачать PNG'}).click();
 await card.getByText(/Публичные данные изменились/).waitFor();
 assert.equal(await preview.count(),0);
 kingPublished=true;
 await content.selectOption('passport');
 await card.getByLabel('Фото из гаража').selectOption('synthetic-car2');
 photoBroken=true;
 await card.getByRole('button',{name:'Предпросмотр',exact:true}).click();
 await card.getByText(/Не удалось загрузить фото/).waitFor();
 assert.equal(await preview.count(),0);
 photoBroken=false;
 let releasePhoto;
 waitForPhoto=new Promise(resolve=>{releasePhoto=resolve});
 await card.getByRole('button',{name:'Предпросмотр',exact:true}).click();
 assert.ok(await card.getByRole('button',{name:'Готовим карточку'}).isDisabled());
 releasePhoto();waitForPhoto=null;
 await preview.waitFor();
 photoBroken=true;
 await card.getByRole('button',{name:'Скачать PNG'}).click();
 await card.getByText(/Не удалось загрузить фото/).waitFor();
 assert.equal(await preview.count(),0);
 photoBroken=false;
 await card.getByRole('button',{name:'Предпросмотр',exact:true}).click();
 await preview.waitFor();
 withdrawn=true;
 await card.getByRole('button',{name:'Скачать PNG'}).click();
 await card.getByText(/Публичные данные изменились/).waitFor();
 assert.equal(await preview.count(),0);
 withdrawn=false;
 sitePosters=false;
 await card.getByRole('button',{name:'Скачать PNG'}).click();
 await card.getByText(/временно отключены организатором/).waitFor();
 sitePosters=true;
 sessionUser=null;
 await page.goto(base+'/participants/public-athlete');
 await page.getByRole('button',{name:'Награды',exact:true}).click();
 await page.getByRole('heading',{name:'Официальные достижения USD'}).waitFor();
 await page.getByRole('heading',{name:'Личные достижения',exact:true}).waitFor();
 await page.locator('.sport-award-card').getByText('Победитель этапа').waitFor();
 const officialBasis=page.locator('.sport-award-card').filter({hasText:'Победитель этапа'}).locator('details');
 await officialBasis.locator('summary').click();
 assert.equal(await officialBasis.getByText('Исторический результат',{exact:false}).count(),0);
 assert.equal(await officialBasis.locator('time').count(),1);
 assert.equal(await officialBasis.getByRole('link').getAttribute('href'),'/results?stageId='+stage.id);
 await page.getByText('Тестовое стороннее соревнование',{exact:true}).waitFor();
 await page.getByText('Чемпион USD',{exact:true}).waitFor();
 const externalAwards=page.locator('section').filter({has:page.getByRole('heading',{name:'Подтверждённые достижения в других форматах'})});
 assert.equal(await externalAwards.locator('a[href*="example.invalid"]').count(),0);
 if(process.env.USD_HERO_QA_SCREENSHOTS){
  await page.setViewportSize({width:390,height:900});
  await page.getByRole('heading',{name:'Официальные достижения USD'}).scrollIntoViewIfNeeded();
  await page.screenshot({path:process.env.USD_HERO_QA_SCREENSHOTS+'/'+engine+'-passport-awards.png'});
 }

 await page.goto(base+'/cars/'+carFixture.id);
 await page.getByRole('heading',{name:'История конфигураций',exact:true}).waitFor();
 for(const width of [320,375,390,430,768,1024,1101,1150,1280,1440,1920,2560]){
  await page.setViewportSize({width,height:900});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'car history overflow '+width);
  const photo=page.locator('img.passport-car-photo');
  await photo.waitFor();
  assert.equal(await photo.evaluate(node=>getComputedStyle(node).objectFit),'contain');
  assert.ok((await photo.boundingBox()).height<=360,'compact car photograph at '+width);
 }
 await page.getByLabel('Сезон конфигурации').selectOption('2025');
 assert.equal(await page.locator('.usd-config-version').count(),1);
 assert.ok(await page.locator('.usd-config-version summary').getByText(/версия 1/).isVisible());
 await page.getByRole('button',{name:'Показать достижения',exact:true}).click();
 await page.locator('.passport-panel .sport-award-card').getByText('Победитель этапа',{exact:true}).waitFor();
 if(process.env.USD_HERO_QA_SCREENSHOTS){
  await page.setViewportSize({width:390,height:900});
  await page.getByRole('heading',{name:'История конфигураций'}).scrollIntoViewIfNeeded();
  await page.screenshot({path:process.env.USD_HERO_QA_SCREENSHOTS+'/'+engine+'-garage-history.png'});
 }
 // Verify the identity failure and recovery in real browsers against the built
 // candidate. The same mounted USD ID must revoke its old identity on focus.
 // Keep this separate from production and all other fixture traffic.
 if(server){
  const token='a'.repeat(48),path='/usd-id/'+token;
  for(const name of (engine==='chromium'?['chromium','webkit']:[engine])){
   const identityBrowser=name===engine?browser:await play[name].launch();
   try{
    for(const mobile of [true,false]){
     const widths=mobile?[390]:[375,430,768,1024,1440,1920];
     let responseStatus=503;
     const identityContext=await identityBrowser.newContext({
      viewport:{width:widths[0],height:844},serviceWorkers:'block',reducedMotion:'reduce',
      ...(mobile&&screenshots?{recordVideo:{dir:screenshots,size:{width:390,height:844}}}:{}),
     });
     const identityPage=await identityContext.newPage();
     const video=identityPage.video();
     try{
      await identityContext.route('**/*',async route=>{
       const req=route.request(),url=new URL(req.url());
       const api=url.hostname==='api.usd-russia.ru'||url.pathname.startsWith('/api/');
       if(!api)return url.origin===new URL(base).origin?route.continue():route.abort();
       const headers={'access-control-allow-origin':new URL(base).origin,'access-control-allow-credentials':'true'};
       if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':req.headers()['access-control-request-headers']??'content-type,authorization'}});
       const p=url.pathname.replace(/^\/api\//,'/');
       if(p==='/auth/refresh')return route.fulfill({status:401,headers,json:{}});
       if(req.method()!=='GET')return route.abort();
       if(p==='/participants/usd-id/'+token){
        return route.fulfill({status:responseStatus,headers,json:responseStatus===200?{id:'identity-fixture',firstName:'Тестовый',lastName:'Участник',city:'Тестовый город'}:{message:'Synthetic identity status'}});
       }
       return route.fulfill({headers,json:p.startsWith('/site-settings/public')?{settings:{}}:[]});
      });
      await identityPage.goto(base+path,{waitUntil:'domcontentloaded'});
      const panel=identityPage.locator('.usd-id-public-landing');
      const retry=panel.getByRole('button',{name:'Повторить загрузку'});
      const identity=panel.getByRole('heading',{name:'Тестовый Участник'});
      const missing=panel.getByText('Публичный профиль недоступен. Участник мог скрыть его или перевыпустить USD ID.');
      await retry.waitFor();
      const dismiss=identityPage.getByRole('button',{name:'Только необходимые',exact:true});
      if(await dismiss.isVisible())await dismiss.click();
      const capture=async(state)=>{
       for(const width of widths){
        await identityPage.setViewportSize({width,height:844});
        assert.ok(await identityPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'USD ID overflow '+name+' '+width);
        if(screenshots)await identityPage.screenshot({path:screenshots+'/'+name+'-usd-id-'+width+'-'+state+'.png'});
       }
       if(mobile&&screenshots)await identityPage.waitForTimeout(500); // leave each verified state readable in the actual recording
      };
      assert.equal(await missing.count(),0,'503 is not a hidden identity');
      await capture('retry');
      responseStatus=200;
      await retry.click();await identity.waitFor();
      await capture('ready');
      responseStatus=404;
      await identityPage.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await missing.waitFor();assert.equal(await identity.count(),0,'revoked identity must disappear on focus');
      assert.equal(await retry.count(),0,'404 is not a transient failure');
      await capture('hidden');
      responseStatus=200;
      await identityPage.evaluate(()=>{const event=new Event('pageshow');Object.defineProperty(event,'persisted',{value:true});window.dispatchEvent(event);});
      await identity.waitFor();
      if(mobile&&screenshots)await identityPage.waitForTimeout(500);
      console.log('USD_ID_PUBLIC_BROWSER_PASS '+name+' '+widths.join(','));
     }finally{
      await identityContext.close();
      if(video&&screenshots){await video.saveAs(screenshots+'/'+name+'-usd-id-recovery.webm');await video.delete();}
     }
    }
   }finally{if(identityBrowser!==browser)await identityBrowser.close();}
  }
 }
 if(server)await verifyHomeLiveAuthority(browser,base);
 assert.deepEqual(errors,[]);
 console.log(engine+': delayed settings, LIVE stale/retry/offline recovery, menu, stage ordering, document retry and keyboard scrolling, consent links, filters, pagination, Hall of Fame and Passport.');
} finally { if(browser)await browser.close(); if(server)await new Promise(resolve=>server.close(resolve)); }
