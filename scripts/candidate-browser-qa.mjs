import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {verifyAdminSearch,verifySelectTextSpace} from './admin-search-browser-qa.mjs';
import {isCandidateApiRequest,getCandidateQaOptions} from './candidate-browser-qa-config.mjs';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';

const {chromium}=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const qaOptions=getCandidateQaOptions();
const output=path.resolve(qaOptions.axe?'candidate-browser-a11y':'candidate-browser-qa');
const AxeBuilder=qaOptions.axe?createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('@axe-core/playwright').AxeBuilder:null;await mkdir(output,{recursive:true});
const dist=path.resolve('frontend/dist');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{
  const rawPath=new URL(req.url,'http://localhost').pathname;let pathname=rawPath;try{pathname=decodeURIComponent(rawPath)}catch{/* Serve the SPA so it can explain malformed deep links. */}
  const file=path.resolve(dist,'.'+pathname);if(!file.startsWith(dist+path.sep)&&file!==dist){res.writeHead(403).end();return}
  let body,ext=path.extname(file);
  try{body=await readFile(file)}catch{body=await readFile(path.join(dist,'index.html'));ext='.html'}
  res.writeHead(200,{'Content-Type':types[ext]??'application/octet-stream'});res.end(body);
 }catch{res.writeHead(500).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const participant={id:'p1',firstName:'Иван',lastName:'Тестовый',city:'Тюмень',phone:'+79000000000',team:'USD Team',isPublic:true};
const season={id:'s1',name:'Сезон 2026',year:2026,status:'ACTIVE'};
const stage={id:'stage1',stageNumber:1,name:'Кубок USD',date:'2026-11-21T12:00:00Z',city:'Тюмень',venue:'Арена',address:'Тестовая улица, 1',status:'PUBLISHED',registrationOpen:true,seasonId:'s1',season,classes:[]};
const klass={id:'class1',name:'Limited 2.0',unit:'DB',isActive:true,directionId:'dir1',direction:{id:'dir1',name:'SPL',code:'SPL'}};
const version={id:'v1',version:1,name:'Соревновательная сборка',createdAt:'2026-10-01T10:00:00Z',vibrationIsolation:'STP',headUnits:[{id:'hu1',brand:'Pioneer',model:'MVH-S520BT',quantity:1}],audioComponents:[{id:'ac1',type:'SUBWOOFER',direction:'SUB',brand:'Alphard',model:'Machete',size:12,quantity:2}],amplifiers:[{id:'amp1',brand:'Deaf Bonce',model:'AAB-2900.1D',quantity:1,power:2900,componentLinks:[{componentId:'ac1',quantity:2}]}],batteries:[{id:'battery1',brand:'LTO',model:'100',quantity:2}],generators:[{id:'generator1',model:'200',quantity:1}]};
const configuration={id:'config1',name:'Соревновательная сборка',carId:'car1',currentVersionId:'v1',currentVersion:1,versions:[version]};
const car={id:'car1',brand:'Lada',model:'Vesta',registrationCountry:'RU',registrationNumber:'A123AA72',color:'Графит',isPublic:true,isActive:true,participantId:'p1',participant,configurations:[configuration]};
const registration={id:'reg1',participantId:'p1',participant,carId:'car1',car,stageId:'stage1',stage,participantNumber:7,source:'PRE_REGISTRATION',status:'ACTIVE',registeredAt:'2026-10-01T12:00:00Z',numbers:[{id:'n1',number:7}],classes:[{id:'rc1',classId:'class1',class:klass}],results:[],configurationVersion:version};
const result={id:'r1',value:150.25,unit:'DB',place:1,classId:'class1',class:klass,participant,registrationClassId:'rc1',registration:{...registration}};
const rulesBlocks=[
 {type:'heading',level:2,text:'Раздел А'},
 {type:'list-item',ordered:true,level:0,text:'Первое условие'},
 {type:'list-item',ordered:true,level:0,text:'Второе условие'},
 {type:'list-item',ordered:true,level:1,text:'Вложенное условие'},
 {type:'list-item',ordered:true,level:0,text:'Третье условие'},
 {type:'heading',level:2,text:'Раздел Б'},
 {type:'list-item',ordered:true,level:0,text:'Новый список'},
];
const settings={features:{communityFollows:true,audioTools:true,marketPilot:true,marketSandbox:true},news:[{id:'news-image-fixture',title:'Проверка полного отображения постера USD',excerpt:'Фотография должна быть видна целиком',body:'Текст новости',photoUrl:'/__qa_news_portrait.svg',publishedAt:'2026-11-01T12:00:00Z',isPublished:true}],branding:{siteName:'USD'},homepage:{blocks:[]},legal:{},registration:{rulesDocument:{published:{id:'rules-fixture',fileName:'regulation-fixture.docx',createdAt:'2026-10-01T00:00:00Z',blocks:rulesBlocks}}},catalogs:{componentBrands:[{id:'fixture-brand-alphard',category:'SUBWOOFER',name:'Alphard',isActive:true},{id:'fixture-brand-pride',category:'SUBWOOFER',name:'Pride',isActive:false}],componentModels:[{id:'00000000-0000-4000-8000-000000000001',category:'SUBWOOFER',brand:'Alphard',model:'Machete',isActive:true},{id:'fixture-model-pride',category:'SUBWOOFER',brand:'Pride',model:'Black 15',isActive:false}],vehicleDirectory:{brands:[],models:[{id:'seed-model:toyota|camry',brandId:'seed-brand:toyota',name:'Camry',isActive:false}]},batteryTypes:[{code:'AGM',name:'AGM (свинцово-кислотный)',isActive:true}],vibrationBrands:[]},contacts:{},partners:[{id:'pg',name:'Генеральный тестовый',tier:'GENERAL',isActive:true,sortOrder:1},{id:'pp',name:'Премиальный тестовый',tier:'PREMIUM',isActive:true,sortOrder:1},{id:'pr',name:'Обычный тестовый',tier:'REGULAR',isActive:true,sortOrder:1},{id:'ph',name:'Скрытый тестовый',tier:'GENERAL',isActive:false,sortOrder:0}]};
settings.news.push({id:'wiki-fixture',title:'Расчёт объёма короба',excerpt:'Практическая инструкция редакции.',body:'Проверьте внутренние размеры и полезный объём.',
 isPublished:true,publishedAt:'2026-11-18T10:00:00Z',wiki:{topic:'INSTALLATION',author:'Редакция USD',reviewedOn:'2026-11-17',
 sources:[{label:'Технический источник USD',href:'https://example.invalid/fixture-wiki'}]}});
const studioFixture={id:'studio-fixture',name:'Тестовая студия USD',tier:'STUDIO',isActive:true,isPublished:true,
 description:'Синтетическое портфолио, не реальная студия.',studioProfile:{city:'Тюмень',verifiedOn:'2026-12-11',
 services:['Установка','Настройка'],contactUrl:'https://example.invalid/studio/contact',portfolioUrl:'https://example.invalid/studio/portfolio'}};
stage.rulesSnapshot={revisionId:'rules-fixture',publishedAt:'2026-10-01T00:00:00Z',blocks:rulesBlocks};
const dashboard={success:true,generatedAt:new Date().toISOString(),overview:{participants:1,cars:1,stages:1,registrations:1,results:1,records:0,currentRecords:0},currentStage:stage,attention:{openStages:1,pendingInspections:1,failedInspections:0,resultsToday:0,activeDisqualifications:0,unresolvedImports:0},activeRegistrationStats:{registrations:1,participants:1,cars:1},upcomingStages:[stage],recentStages:[]};
const user=role=>({id:'fixture-user',email:'fixture@example.test',role:role==='ONBOARDING'?'PARTICIPANT':role,participantId:role==='PARTICIPANT'?'p1':null});
const externalFixture={id:'external-fixture',format:'Синтетический формат',event:'Тестовый чемпионат',
 year:2020,eventDate:'2020-06-17T00:00:00Z',direction:'SPL',className:'Long class name '+ 'А'.repeat(32),
 result:'155 дБ',place:1,title:'Победитель',evidenceUrl:'https://example.invalid/synthetic-proof.pdf',
 status:'PENDING',publish:true,rejectionReason:null,revision:1,user:{participant}};
const seasonEdition={id:'season-edition',season:{year:2026},class:klass,protocolUrl:'https://example.invalid/synthetic-final.pdf',
 currentId:null,publishedAt:null,closedAt:null,entries:[{place:1,participant}]};
const requests=new Set(),blocked=[];
function dataFor(url,role){
 const p=url.pathname;
 requests.add(p);
 if(p==='/auth/refresh')return role?{accessToken:'browser-fixture-only',user:user(role)}:null;
 if(p==='/auth/me')return user(role);
 if(p==='/auth/profile/historical-candidates'&&role==='ONBOARDING')return {candidates:[{...participant,id:'p1',lastName:'Иванов',firstName:'Иван',canSelfLink:true,cars:[car],_count:{registrations:3}},{...participant,id:'p2',lastName:'Иванов',firstName:'Иван',canSelfLink:false,cars:[car],_count:{registrations:2}}]};
 if(p==='/sport-achievements/me')return {data:[],nextCursor:null,summary:{wins:0,podiums:0,records:0}};
 if(p==='/sport-achievements/filters')return {years:[2026],classes:[{id:klass.id,name:klass.name,direction:klass.direction}]};
 if(p==='/sport-achievements')return {data:[{
  source:'result',sourceId:'r1',kind:'STAGE_WINNER',occurredAt:stage.date,place:1,value:'150.25',unit:'DB',season:2026,
  participant,stage,class:{id:klass.id,name:klass.name,directionId:klass.direction.id,direction:klass.direction.name},historical:false,
 }],nextCursor:null};
 if(p==='/external-achievements/me')return {data:[],nextCursor:null};
 if(p==='/admin/external-achievements')return {data:[externalFixture],nextCursor:null};
 if(p==='/participants/me')return {participant};
 if(p==='/participants/me/usd-id')return {token:'b'.repeat(48),path:'/usd-id/'+'b'.repeat(48)};
 if(p==='/participants/me/historical-final-configuration')return {required:false};
 if(p==='/auth/legal-consent')return {legalReady:false};
 if(p==='/auth/protocol-consent')return {legalReady:true,version:'fixture',accepted:false};
 if(p==='/auth/newsletter-consent')return {consent:false};
 if(p==='/auth/sessions')return {sessions:[]};
 if(p==='/cars'&&role==='ADMIN')return Array.from({length:63},(_,index)=>({...car,id:'car'+(index+1),model:'Vesta '+String(index+1).padStart(2,'0')}));
 if(p==='/participants/me/cars'||p==='/cars'||p==='/participants/p1/cars')return [car];
 if(p==='/registrations/me'||p==='/registrations')return [registration];
 if(p==='/cars/car1/configurations')return [configuration];
 if(p==='/configurations/config1')return configuration;
 if(p==='/site-settings'||p==='/site-settings/public')return {settings};
 if(p.startsWith('/media/'))return {url:''};
 if(p==='/records/current')return Array.from({length:7},(_,index)=>({
  id:'record'+(index+1),value:190-index*3.25,unit:'DB',
  class:{...klass,id:'record-class-'+index,
   name:['NoLim','Limited 2.0','Wall','Gate 1-6','Wicket 6-10','Wall+','Mad-X'][index],
   direction:{...klass.direction,name:index<3?'SPL':'BFSPL'}},
  result:{...result,registration:{...registration,participant}},
  stage,isCurrent:true,
 }));
 if(p==='/statistics/dashboard')return dashboard;
 if(p==='/statistics/data-quality/report')return {issues:[],counts:{total:0,error:0,warning:0,info:0},healthy:true};
 if(p==='/statistics/stages/stage1')return {stage:{...stage,resultsPublishedAt:null},stats:{teamParticipation:{totalParticipants:1,preliminaryParticipants:1,teams:[{key:'id:team-fixture',name:'USD Team',participants:1,preliminaryParticipants:1}]},registrations:1,participants:1,cars:1,appearances:1,inspections:{total:0,pending:1,passed:0,failed:0},registrationClasses:[{class:klass,registrations:1,participants:1,cars:1}],pendingConfigurations:[],inspectionDetails:[],pendingRegistrations:[{registrationId:'reg1',participantNumber:1,participant}],classResults:[{class:klass,results:[{id:'result1',place:1,value:'151.2',unit:'DB',participant,participantNumber:1,car,teamAtInspection:'USD Team'}]}]}};
 if(p==='/statistics/season-report/s1'){
  const allStages=[{id:'stage1',name:'Кубок USD',stageNumber:1,registered:2,actual:2},{id:'stage2',name:'Финал USD',stageNumber:2,registered:1,actual:1}];
  const selection=url.searchParams.get('stages'),direction=url.searchParams.get('direction'),klass=url.searchParams.get('class'),team=url.searchParams.get('team');
  assert.ok(selection===null||selection==='2','admin selects only the requested stage for analytics and print');
  const spl={id:'dir1',name:'SPL'},bfspl={id:'dir2',name:'BFSPL'},limited={id:'class1',name:'Limited 2.0',directionId:spl.id},gate={id:'class2',name:'Gate 1',directionId:bfspl.id},club={id:'team1',name:'USD Team'};
  if(direction||klass||team)assert.deepEqual([selection,direction,klass,team],['2',spl.id,limited.id,club.id],'all selected filters reach the same server request');
  const stages=(selection?allStages.slice(1):allStages).map(stage=>team?{...stage,actual:0}:stage);
  const registered=selection?1:2,actual=team?0:stages.length,unique=selection?actual:2;
  const appearances=stages.reduce((sum,stage)=>sum+stage.actual,0);
  const stageTrends={
   completedStages:stages.length,stagesWithResults:actual,appearances,averagePerStage:actual?appearances/actual:null,
   frequency:{one:team?0:1,two:selection?0:1,threePlus:0},
   stages:stages.map(row=>({name:row.name,stageNumber:row.stageNumber,athletes:row.actual||null})),
   transitions:selection?[]:[{fromStageNumber:1,toStageNumber:2,base:2,returned:1,percent:50}],
  };
  const report={
   season:{id:'s1',name:'Сезон 2026',year:2026},generatedAt:'2026-11-09T10:00:00.000Z',
   totals:{stages:stages.length,registered,registrations:selection?1:3,classEntries:selection?1:3,actualParticipants:unique,results:appearances,teams:1,podiums:Math.min(1,actual),records:0},
   stages,stageTrends,retention:{measuredAthletes:unique,withPriorResult:team?null:1,withoutPriorResult:team?null:unique-1,priorStageCount:4,priorStagesWithResults:2},directions:[
    {...spl,athletes:1,classEntries:stages.length,actualAthletes:actual?1:0,results:actual,
     classes:[{...limited,athletes:1,classEntries:stages.length,actualAthletes:actual?1:0,results:actual,
      detail:{stagesWithResults:actual,averageAthletesPerStage:actual?1:null,winningAppearances:actual?1:null,best:actual?[{unit:'DB',value:selection?151.2:152.8}]:[],bassRace:false}}]},
    ...(!selection?[{...bfspl,athletes:1,classEntries:1,actualAthletes:1,results:1,
     classes:[{...gate,athletes:1,classEntries:1,actualAthletes:1,results:1,
      detail:{stagesWithResults:1,averageAthletesPerStage:1,winningAppearances:1,best:[{unit:'DB',value:145.4}],bassRace:false}}]}]:[]),
   ],
   notes:['Только опубликованные исходные данные USD. Не отображать фиктивные платежи.'],
  };
  const result={success:true,availableStages:allStages,facets:{directions:[spl,bfspl],classes:[limited,gate],teams:[club]},
   appliedFilters:{direction:direction?spl:undefined,class:klass?limited:undefined,team:team?club:undefined},report};
  if(url.searchParams.get('compare')!=='s0')return result;
  assert.equal(selection,null);
  const oldStages=[{stageNumber:1,name:'Открытие 2025',athletes:2},{stageNumber:2,name:'Финал 2025',athletes:null}];
  const baseline={...report,season:{id:'s0',name:'Сезон 2025',year:2025},
   totals:{...report.totals,actualParticipants:2},
   retention:{measuredAthletes:2,withPriorResult:null,withoutPriorResult:null,priorStageCount:1,priorStagesWithResults:0},
   directions:[{...report.directions[0],athletes:2,classEntries:2,actualAthletes:2,classes:report.directions[0].classes.map(row=>({...row,athletes:2,actualAthletes:2}))}],
   stageTrends:{
   completedStages:2,stagesWithResults:1,appearances:2,averagePerStage:2,frequency:{one:2,two:0,threePlus:0},
   stages:oldStages,transitions:[{fromStageNumber:1,toStageNumber:2,base:2,returned:null,percent:null}],
  }};
  return {...result,comparison:{baseline,current:report,changes:Object.fromEntries(Object.keys(report.totals).map(key=>{
   const difference=report.totals[key]-baseline.totals[key];
   return [key,{difference,percent:baseline.totals[key]?Math.round(10000*difference/baseline.totals[key])/100:null}];
  }))}};
 }
 if(p==='/statistics/participants')return [participant];
 if(p==='/statistics/participants/p1')return {participant,stats:{registrations:1}};
 if(p==='/statistics/overview')return {stats:dashboard.overview};
 if(p.startsWith('/statistics/seasons/'))return {registrations:{total:1,withTeam:1,withoutTeam:0,withoutTeamPercent:0},teams:[{name:'USD Team',registrations:1,percent:100,participants:1}],vibrationIsolation:[],configurationBrands:[]};
 if(p.startsWith('/statistics/audit'))return {items:[],total:0,page:1,totalPages:1};
 if(p==='/stages/public'&&url.searchParams.get('view')==='calendar')return {data:[stage],nextCursor:null,seasons:[2026]};
 if(p==='/stages'||p==='/stages/public')return [stage];
 if(p.endsWith('/classes'))return p.startsWith('/stages/')?[{id:'sc1',classId:'class1',class:klass}]:[klass];
 if(p==='/stages/stage1'||p==='/stages/public/stage1')return stage;
 if(p==='/seasons')return [season,{id:'s0',name:'Сезон 2025',year:2025,status:'ARCHIVED'}];
 if(p==='/directions')return [klass.direction];
 if(p==='/admin/participants')return [participant,{...participant,id:'p2',firstName:'Пётр',lastName:'Петров'}];
 if(p==='/admin/profile-links')return [];
 if(p==='/admin/profile-links/duplicates/preview')return {
  state:'DRY_RUN_ONLY',canMerge:false,source:{id:'p1',name:'Тестовый Иван'},
  target:{id:'p2',name:'Петров Пётр'},
  counts:{source:{cars:2,registrations:3,results:4},target:{cars:1,registrations:2,results:3}},
  conflicts:[{code:'SAME_STAGE',description:'Профили имеют активные заявки на одном этапе.'}],
  constraints:['Предпросмотр не изменяет данные.'],
 };

 if(p==='/admin/profile-links/duplicates/readiness')return {
  state:'READ_ONLY',canMergeNow:false,
  conflicts:[{code:'STAGE_OVERLAP',description:'Заявки обоих профилей относятся к одному этапу.'}],
 };
 if(p==='/participants'||p==='/participants/lookup'||p==='/participants/public')return [{...participant,cars:[car]}];
 if(p==='/participants/p1')return {...participant,photoUrl:'https://private-object-store.invalid/usd/participants/p1/opaque-photo',cars:[car],registrations:[{...registration,results:[{id:'r1',value:150.25,unit:'DB',place:1,registrationClass:{class:klass}}]}]};
 if(p==='/cars/car1')return {...car,photoUrl:'https://private-object-store.invalid/usd/cars/car1/opaque-photo'};
 if(p==='/results/registration/reg1')return [result];
 if(p==='/participants/teams')return [{name:'USD Team'}];
 if(p==='/teams/admin')return {teams:[],users:[]};
 if(p==='/teams/public/standings')return {
  scope:{type:url.searchParams.has('stageId')?'STAGE':'SEASON',id:url.searchParams.get('stageId')??url.searchParams.get('seasonId')},
  total:2,truncated:false,order:'FIRST_PLACES_THEN_PODIUMS_THEN_RESULTS',
  teams:[{teamId:'team-1',name:'USD Team',performances:2,participants:1,firstPlaces:1,podiums:2,
   results:[
    {id:'r1',participant:{id:'p1',firstName:'Иван',lastName:'Тестовый'},
     stage:{id:'stage1',name:'Кубок USD',date:'2026-11-21T12:00:00.000Z',seasonId:'s1'},
     direction:'SPL',classId:'class1',className:'Limited 2.0',unit:'DB',value:'150.250',place:1},
    {id:'r2',participant:{id:'p1',firstName:'Иван',lastName:'Тестовый'},
     stage:{id:'stage1',name:'Кубок USD',date:'2026-11-21T12:00:00.000Z',seasonId:'s1'},
     direction:'BDW SPL',classId:'class-bdw',className:'BDW',unit:'MPS',value:'30.500',place:3},
   ]}],
 };
 if(p==='/teams/public')return [{id:null,name:'USD Team',description:'',isActive:false,members:[],historicalMembers:[{id:participant.id,firstName:participant.firstName,lastName:participant.lastName,city:participant.city}],posts:[]}];
 if(p==='/results/admin/stage/stage1'||p.startsWith('/results/stage/')||p==='/results/public')return [result];
 if(p==='/results/public/latest')return [result];
 if(p==='/auth/admin/users')return Array.from({length:12},(_,index)=>({...user('PARTICIPANT'),id:'fixture-user-'+index,email:index?'other-'+index+'@example.test':'fixture@example.test',participantId:index?null:'p1',participant:index?null:participant}));
 if(p==='/mail/journal')return {entries:[{id:'mail-1',type:'AUTH_EMAIL_VERIFICATION',recipient:'fixture@example.test',status:'PROVIDER_ACCEPTED',attempts:1,createdAt:'2026-11-18T09:00:00Z',providerAcceptedAt:'2026-11-18T09:00:03Z'}],nextCursor:null};
 if(p==='/push/admin/messages')return {enabled:true,subscribers:1,messages:[]};
 if(p==='/push/admin/templates')return {revision:'a'.repeat(64),templates:[{key:'profileLinkRequest',label:'Заявка на привязку',description:'Администраторам',enabled:true,title:'Новая заявка',body:'Проверьте заявку'}]};
 return [];
}
const publicRoutes=['/','/offline-event','/stages','/stages/stage1','/results?stageId=stage1','/records','/hall-of-fame','/hall-of-fame?view=compare','/rules','/privacy','/terms','/consent','/login','/login?next=%2Fparticipant%2Fregister%3FstageId%3Dstage1','/participants/missing','/cars/missing','/stages/missing','/participants/offline','/stages/offline','/stages/%E0%A4%A','/unknown-page','/reset-password','/confirm-email-change','/participants','/participants/p1','/teams','/teams/USD%20Team','/cars','/cars/car1','/equipment','/equipment?category=GENERATOR','/equipment?view=brands','/partners?view=studios','/tools?tool=energy','/market','/market?fixture=empty-catalog','/market?category=CLOTHING','/market/desk','/news','/news?feed=garage','/news?feed=garage&view=following','/news?feed=wiki','/news/news-image-fixture','/partners','/contacts','/documents','/about'];
const participantRoutes=['/participant?tab=profile&section=achievements',...publicRoutes.filter(route=>!['/login','/reset-password','/confirm-email-change'].includes(route.split('?')[0])),'/participant','/participant?tab=profile','/participant?tab=profile&section=consents','/participant?tab=profile&section=security','/participant?tab=profile&section=sessions','/participant?tab=profile&section=notifications','/participant?tab=cars','/participant?tab=registrations','/participant/car?carId=car1','/participant/car/new','/participant/configurations?carId=car1','/participant/configurations?carId=car1&view=config1','/participant/configurations?carId=car1&edit=config1','/participant/registration?registrationId=reg1','/participant/registration-success?registrationId=reg1','/participant/register?stageId=stage1','/participant/register?stageId=missing','/participant/register','/participant/register?stageId=outage'];
participantRoutes.push('/equipment/candidate-equipment-model');
participantRoutes.push('/participants/p1?community=1','/teams/USD%20Follow%20Team');
participantRoutes.push('/market/orders/fixture-return-order');
participantRoutes.push('/market/orders/fixture-courier-order','/market/orders/fixture-offline-order');
participantRoutes.push('/market/product/fixture-shirt','/market/orders?view=preorders');
participantRoutes.push('/partners?view=studios&apply=1','/partners?view=studios&cabinet=1');
const adminRoutes=['/admin','/admin/external-achievements','/admin/event-day?stageId=stage1','/admin/stages','/admin/stages/new','/admin/registrations','/admin/inspections','/admin/inspections?stageId=stage1','/admin/inspections?stageId=stage1&registrationId=reg1','/admin/results','/admin/results?stageId=stage1','/admin/results?stageId=stage1&registrationId=reg1&entry=1','/admin/participants','/admin/profile-links','/admin/teams','/admin/cars','/admin/cars/new','/admin/garage-journal','/admin/market','/admin/cars/configurations?carId=car1','/admin/records','/admin/statistics','/admin/stage-report?stageId=stage1','/admin/season-report','/admin/disqualifications','/admin/news','/admin/partners','/admin/rules','/admin/legal-documents','/admin/seasons','/admin/classes','/admin/vibration','/admin/components','/admin/vehicle-catalog','/admin/historical-results','/admin/data-quality','/admin/users','/admin/roles','/admin/media','/admin/audit','/admin/site-settings','/admin/site-settings?section=homepage&step=hero','/admin/site-settings?section=homepage&step=copy','/admin/site-settings?section=homepage&step=blocks','/admin/site-settings?section=legal','/admin/email-testing','/admin/email-templates','/admin/notifications','/admin/assistant'];
adminRoutes.push('/admin/components?tab=reviews');
const report={scope:'Built candidate JavaScript and CSS; all remote requests mocked; synthetic records only; no production access',motion:'Reduced-motion responsive layout; normal-motion WebGL graphics require separate browser acceptance',startedAt:new Date().toISOString(),pages:[],failures:[],blocked};
const browser=await chromium.launch(getBrowserLaunchOptions());
try{
 for(const width of qaOptions.widths){
  for(const [role,routeSet]of [[null,publicRoutes],['PARTICIPANT',participantRoutes],['ONBOARDING',['/participant']],['ADMIN',adminRoutes]]){
   const routes=[1440,390].includes(width)?(role===null?[...routeSet,'/participant/register?stageId=stage1']:[...routeSet]):(role===null?['/','/stages','/results?stageId=stage1','/login','/login?next=%2Fparticipant%2Fregister%3FstageId%3Dstage1','/participant/register?stageId=stage1','/consent','/participants/missing','/participants/offline','/stages/offline','/stages/%E0%A4%A']:role==='PARTICIPANT'?['/participants','/participants/p1','/participants/missing','/participants/offline','/stages/offline','/teams/USD%20Team','/cars','/cars/car1','/stages','/results?stageId=stage1','/participant','/participant?tab=profile','/participant/registration-success?registrationId=reg1','/participant/configurations?carId=car1&edit=config1','/participant/register?stageId=stage1']:role==='ONBOARDING'?['/participant']:['/admin','/admin/event-day?stageId=stage1','/admin/registrations','/admin/inspections','/admin/results?stageId=stage1','/admin/notifications','/admin/stage-report?stageId=stage1','/admin/season-report','/admin/garage-journal','/admin/data-quality','/admin/site-settings','/admin/site-settings?section=homepage&step=hero','/admin/cars/new','/admin/components','/admin/vehicle-catalog']);
   // Layout checks exercise the supported accessible experience. Software WebGL
   // can starve the CI renderer; graphics acceptance needs a separate browser.
   if(![390,1440].includes(width)){
    if(role===null)routes.push('/hall-of-fame?view=compare','/market?category=CLOTHING');
    if(role==='PARTICIPANT')routes.push('/hall-of-fame?view=compare','/market/orders/fixture-courier-order');
    if(role==='ADMIN')routes.push('/admin/market');
   }
   if(role==='PARTICIPANT'&&[390,1440].includes(width))routes.push('/participant/configurations?carId=car1&stageId=stage1');
   if(role==='PARTICIPANT'&&[390,1440].includes(width)){
    for(const preview of ['/market/orders/fixture-provider-order','/market/orders/fixture-provider-late','/market/orders/fixture-delivery-preview']){
     if(!routes.includes(preview))routes.push(preview);
    }
   }
   if(role==='PARTICIPANT'&&width===320)routes.push('/participant/configurations?carId=car1','/participant?tab=registrations');
   if(role==='ADMIN')routes.push('/admin/site-settings?section=featureControls','/admin/site-settings?section=market','/admin/market?tab=settings');
   const reducedMotion='reduce';
   const context=await browser.newContext({viewport:{width,height:960},reducedMotion,serviceWorkers:'block'});
   const failuresSeen=new Set();
   let deliveryPreviewQuote=null,deliveryPreviewSelection=null;
   let marketCatalogEmptyFixture=false;
   let storefrontFixture={catalogTitle:'Собственный мерч USD',catalogIntro:'',reserveMinutes:15,storefrontPaused:false,paymentProvider:'NONE'};
   let storefrontRevision='market-fixture-v1';
   let featureFixture={communityFollows:true,publicEquipment:false,audioTools:false,marketPilot:true};
   const providerPreview={phase:'NOT_STARTED',late:'PENDING',resolveCalls:0,lossInjected:false};
   let registrationCalendarFailures=0;
   let classificationEdition;
   let proofAttempts=0,submissionAttempts=0;
   let failJournalPhoto=false;
   const registrationWrites=[];
   let journalOwner=null,garageUpload='',following=false,athleteFollowing=false,teamFollowing=false,projectStep=null,labPending=null,liked=false,ownComment=null,reportOpen=true,savedTool=null,marketOrder=null,marketAvailable=2,marketPlan=null,marketCount=null,marketGrant=null,marketShipment=null,marketCustody=null,marketPreorder=null,preorderListing=null;
   let calculationCreates=0,calculationPatches=0,secondCarVisible=false;
   const calculationCar={...car,id:'calc-second-car',brand:'Toyota',model:'Crown'};
   const firstRevision='a'.repeat(64),nextRevision='b'.repeat(64);
   const articleId='ed1882ca-fc8e-41eb-960a-2db582917f88';
   const imageId='garage-journal-'+articleId+'-5f5797cc-9b5b-44dd-9b0a-3cedee5496a0';
   const pngFixture=await readFile(new URL('./qa-fixtures/garage-speaker.png',import.meta.url));
   const article={id:articleId,title:'Первый этап сборки',body:'Проверили крепление и питание.',
    blocks:[{kind:'heading',text:'После установки'},{kind:'image',assetId:imageId,alt:'Тестовый сабвуфер',caption:'Новый корпус'},
     {kind:'paragraph',text:'Проверили крепление и питание. <em>Только текст</em>'}],publishedAt:stage.date};
   let journalReview={...article,status:'PUBLISHED',version:2,updatedAt:stage.date,reviewReason:null,car:{id:'car1',brand:'Lada',model:'Vesta'}};
   const dashboardCarWrites=[];
   let profileLinkRows=[
    {id:'link-1',status:'PENDING',createdAt:stage.date,note:'Документы первого участника',claimant:{id:'u1',email:'first@example.test'},participant},
    {id:'link-2',status:'PENDING',createdAt:stage.date,note:'Проверить прежнюю привязку',claimant:{id:'u2',email:'second@example.test',participantId:'p3'},participant:{...participant,id:'p2',firstName:'Пётр',lastName:'Петров'}},
   ];
   await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    // Tall synthetic artwork intentionally exposes portrait cropping on mobile.
    if(url.pathname==='/__qa_news_portrait.svg')return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><rect width="800" height="1200" fill="#1b2934"/><rect y="1050" width="800" height="150" fill="#ec2949"/><text x="50" y="1140" font-size="65" fill="white">END OF PHOTO</text></svg>'});
    if(url.origin===base)return route.continue();
    if(url.pathname.startsWith('/media/public-file/SITE_ASSET/market-product-'))return route.fulfill({contentType:'image/png',body:pngFixture});
    if(url.pathname.startsWith('/media/public-file/SITE_ASSET/garage-journal-'))return route.fulfill({contentType:'image/png',body:pngFixture});
    if(request.resourceType()==='image')return route.fulfill({contentType:'image/svg+xml',body:url.pathname.includes('SITE_ASSET')?'<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80"><text x="0" y="64" fill="#fff" font-family="Arial,sans-serif" font-weight="800" font-size="76">USD</text></svg>':'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="#171d28"/><text x="60" y="130" fill="#fff" font-size="70">USD</text></svg>'});
    if(isCandidateApiRequest(url)){
     const method=request.method(),routePath=url.pathname;
     const comparisonScreen=new URL(context.pages()[0]?.url()??base,base);
     if(method==='GET'&&comparisonScreen.pathname==='/hall-of-fame'&&comparisonScreen.searchParams.get('view')==='compare'){
      const comparisonProfiles=[
       {id:'p1',firstName:'Иван',lastName:'Тестовый',city:'Тюмень',value:150.25,year:2026,rulesVersion:'2026-A'},
       {id:'p2compare',firstName:'Пётр',lastName:'Тестовый',city:'Казань',value:152.1,year:2026,rulesVersion:'2026-A'},
       {id:'p3compare',firstName:'Антон',lastName:'Тестовый',city:'Тюмень',value:0,year:2026,rulesVersion:'2026-A'},
       {id:'p4compare',firstName:'Олег',lastName:'Тестовый',city:'Омск',value:160,year:2025,rulesVersion:'2025-B'},
      ];
      if(routePath==='/participants/directory')return route.fulfill({json:{data:comparisonProfiles.map(({id,firstName,lastName,city})=>({id,firstName,lastName,city}))}});
      const match=comparisonProfiles.find(row=>routePath==='/participants/'+row.id);
      if(match){
       const {id,firstName,lastName,city,value,year,rulesVersion}=match;
       return route.fulfill({json:{id,firstName,lastName,city,registrations:[{...registration,rulesVersion,
        stage:{...stage,season:{...season,year}},
        results:[{id:'comparison-'+id,value,unit:'DB',place:1,registrationClass:{class:klass}}]}]}});
      }
     }
     if(role==='ADMIN'&&method==='GET'&&routePath==='/market/admin/event-pickup-options'){
      return route.fulfill({json:{stages:[{id:stage.id,name:stage.name,city:stage.city,date:stage.date},{id:'second-stage',name:'Второй этап USD',city:'Пермь',date:'2027-05-01'}],warehouses:[{id:'pickup-fixture',name:'Точка выдачи USD'},{id:'second-point',name:'Точка выдачи в Перми'}]}});
     }
     if(role==='ADMIN'&&routePath==='/site-settings'){
      if(method==='PATCH'){
       const input=request.postDataJSON();
       if(Object.hasOwn(input,'featureControls')){
        assert.deepEqual(Object.keys(input),['featureControls']);
        assert.deepEqual(Object.keys(input.featureControls),['audioTools']);
        assert.equal(typeof input.featureControls.audioTools,'boolean');
        featureFixture={...featureFixture,...input.featureControls};
       }else{
        assert.deepEqual(Object.keys(input).sort(),['_marketRevision','market']);
        assert.equal(input._marketRevision,storefrontRevision);
        storefrontFixture=input.market;
        storefrontRevision='market-fixture-v2';
       }
      }
      if(method==='GET'||method==='PATCH')return route.fulfill({json:{settings:{...settings,featureControls:featureFixture,market:storefrontFixture,_marketRevision:storefrontRevision}}});
     }
     if(method==='GET'&&routePath==='/site-settings/public'){
      const active=new URL(context.pages()[0]?.url()??base,base);
      if(active.pathname==='/partners'&&active.searchParams.get('view')==='studios'){
       return route.fulfill({json:{settings:{...settings,partners:[...(settings.partners??[]),studioFixture]}}});
      }
     }
     if(role==='ADMIN'&&method==='POST'&&routePath==='/media/prepare'){
      const input=request.postDataJSON();
      if(input.targetId?.startsWith('market-product-'))return route.fulfill({json:{uploadToken:'demo-market-cover'}});
     }
     if(role==='ADMIN'&&method==='PUT'&&routePath==='/media/upload'&&request.headers()['x-upload-token']==='demo-market-cover'){
      return route.fulfill({json:{success:true}});
     }
     if(role==='ADMIN'&&routePath.startsWith('/media/private-file/SITE_ASSET/market-product-')){
      return route.fulfill({contentType:'image/png',body:pngFixture});
     }
     if(role==='PARTICIPANT'&&method==='POST'&&routePath==='/media/prepare'){
      const input=JSON.parse(request.postData()||'{}');
      if(input.targetType==='SITE_ASSET'&&input.targetId.startsWith('garage-journal-')){
       garageUpload=input.targetId;
       return route.fulfill({json:{uploadToken:'demo-garage-upload'}});
      }
     }
     if(role==='PARTICIPANT'&&method==='PUT'&&routePath==='/media/upload'&&request.headers()['x-upload-token']==='demo-garage-upload'){
      if(failJournalPhoto){failJournalPhoto=false;return route.fulfill({status:503,json:{message:'Загрузка временно недоступна'}})}
      return route.fulfill({json:{success:true,targetId:garageUpload}});
     }
     if(routePath.startsWith('/media/private-file/SITE_ASSET/garage-journal-'))return route.fulfill({contentType:'image/png',body:pngFixture});
     if(routePath.startsWith('/market/')){
      const point={id:'fixture-point',name:'Тестовая точка USD',pickupNote:'Выдача отключена'};
      const variant={id:'fixture-sku',code:'USD-SHIRT-M',variant:'Чёрная · M',priceMinor:170000,points:[{id:point.id,available:marketAvailable}]};
      const product={id:'fixture-shirt',title:'Футболка USD',description:'Демонстрационная карточка собственного мерча',category:'CLOTHING',variants:[variant],coverAssetId:'market-product-12345678-9abc-4def-8abc-123456789abc-12345678-9abc-4def-8abc-123456789ab1'};
      if(role==='PARTICIPANT'&&routePath==='/market/orders/me/fixture-return-order'){
       return route.fulfill({json:{id:'fixture-return-order',state:'TEST_PAID',issuedAt:stage.date,payment:'SIMULATED',currency:'RUB',
        totalMinor:170000,warehouse:point,createdAt:stage.date,expiresAt:stage.date,
        lines:[{id:'return-buyer-line',title:product.title,variant:variant.variant,skuCode:variant.code,
         quantity:1,issuedQuantity:1,priceMinor:170000,subtotalMinor:170000}]}});
      }
      if(role==='PARTICIPANT'&&routePath==='/market/sandbox/orders/fixture-return-order'){
       return route.fulfill({json:{enabled:true,options:[],state:'TEST_PAID',plan:null}});
      }
      if(role==='PARTICIPANT'&&routePath==='/market/sandbox/orders/fixture-return-order/issue'){
       return route.fulfill({json:{eligible:true,issuedAt:stage.date}});
      }
      if(role==='PARTICIPANT'&&routePath==='/market/sandbox/orders/fixture-return-order/returns'){
       const line={id:'return-buyer-line',title:product.title,variant:variant.variant,priceMinor:170000,issuedQuantity:1};
       if(method==='POST'){
        const requestBody=request.postDataJSON();
        assert.equal(requestBody.lineId,line.id);
        assert.equal(requestBody.quantity,1);assert.equal(requestBody.reason,'Тестовый возврат покупателя');
        return route.fulfill({status:201,json:{id:'buyer-return',state:'REQUESTED'}});
       }
       return route.fulfill({json:{simulation:true,sandboxReturns:[],lines:[line]}});
      }
      if(role==='PARTICIPANT'&&method==='GET'&&routePath==='/market/sandbox/orders/fixture-courier-order/returns'){
       return route.fulfill({json:{simulation:true,sandboxReturns:[],
        lines:[{id:'one',title:product.title,variant:variant.variant,priceMinor:170000,issuedQuantity:1}]}});
      }
      if(role==='PARTICIPANT'&&method==='GET'&&routePath==='/market/sandbox/orders/fixture-courier-order'){
       return route.fulfill({json:{enabled:true,options:[],state:'TEST_PAID',
        plan:{method:'COURIER',locationLabel:'Демо-город',feeMinor:29000,goodsMinor:170000,totalMinor:199000,currency:'RUB',version:1,destination:'DEMO_CITY'}}});
      }
      if(role==='PARTICIPANT'&&method==='GET'&&routePath==='/market/sandbox/orders/fixture-courier-order/issue'){
       return route.fulfill({json:{eligible:false,issuedAt:null,partial:false}});
      }
      if(role==='PARTICIPANT'&&method==='GET'&&routePath==='/market/sandbox/orders/fixture-courier-order/shipment'){
       return route.fulfill({json:{courier:true,location:'Демо-город',simulation:true,shipment:{state:'DELIVERED',revision:3,
        trackingCode:'USD-TST-ABBABBABBABB',packedAt:stage.date,sentAt:stage.date,deliveredAt:stage.date}}});
      }
      if(role==='PARTICIPANT'&&method==='GET'&&routePath==='/market/orders/me/fixture-courier-order'){
       return route.fulfill({json:{id:'fixture-courier-order',state:'TEST_PAID',payment:'SIMULATED',currency:'RUB',totalMinor:170000,
        warehouse:point,createdAt:stage.date,expiresAt:stage.date,deliveredAt:stage.date,
        testPayment:{method:'COURIER',locationLabel:'Тестовый город',goodsMinor:170000,feeMinor:29000,totalMinor:199000,currency:'RUB',approvedAt:stage.date},
        lines:[{id:'one',skuCode:variant.code,title:product.title,variant:variant.variant,priceMinor:170000,quantity:1,issuedQuantity:1,subtotalMinor:170000}]}});
      }
      if(role==='ADMIN'&&method==='GET'&&routePath==='/market/admin/sandbox/order-board'){
       const q=url.searchParams.get('q'),event=url.searchParams.get('event');
       if(q)assert.deepEqual([q,url.searchParams.get('method'),url.searchParams.get('state')],['1234','EVENT','TEST_PAID']);
       if(event)assert.deepEqual([event,url.searchParams.get('unissued')],['stage1','1']);
       const order={id:'12345678-9abc-4def-8abc-123456789abc',state:'TEST_PAID',method:'EVENT',grossMinor:170000,createdAt:stage.date,
        warehouse:point.name,pointLabel:'Тестовый этап USD',eventId:'stage1',fulfillment:{status:'AT_POINT',handed:0,total:2},returns:{pending:1,posted:0,denied:0},
        items:[{id:'one',title:product.title,variant:variant.variant,quantity:2,issuedQuantity:0}]};
       const eventSummary=event?{paidOrders:1,unissuedOrders:1,orderedUnits:2,issuedUnits:0,remainingUnits:2}:null;
       return route.fulfill({json:{items:[order],total:1,hasMore:false,simulation:true,eventSummary,
        events:[{id:'stage1',label:'Тестовый этап USD',date:stage.date}]}});
      }
      if(role==='ADMIN'&&routePath.startsWith('/market/admin/sandbox/settlement')){
       const day={date:'2026-11-20',approved:3,declined:2,grossMinor:469000,refunds:1,refundMinor:50000};
       if(routePath.endsWith('/export'))return route.fulfill({json:{csv:'Дата (МСК);Оплаты (тест)\r\n2026-11-20;4690,00\r\n',rows:1,from:'2026-11-01',to:'2026-11-21',simulation:true}});
       const from=url.searchParams.get('from')??'2026-11-01',to=url.searchParams.get('to')??'2026-11-21';
       const preceding=to<'2026-11-20';
       if(routePath.endsWith('/demand')){
        const counts=preceding?{reservations:0,converted:0,awaiting:0,paidOrders:0,knownBuyers:0,repeatBuyers:0,conversionPct:null,repeatPct:null}
         :{reservations:5,converted:3,awaiting:1,paidOrders:4,knownBuyers:3,repeatBuyers:2,conversionPct:60,repeatPct:66.7};
        return route.fulfill({json:{from,to,timeZone:'Europe/Moscow',simulation:true,...counts}});
       }
       return route.fulfill({json:{from,to,days:21,daily:preceding?[]:[day],simulation:true,
        totals:preceding?{approved:0,declined:0,grossMinor:0,refunds:0,refundMinor:0,netTestMinor:0,meanMinor:null}:
         {...day,netTestMinor:419000,meanMinor:156333}}});
      }
      if(role==='ADMIN'&&routePath.startsWith('/market/admin/sandbox/shipments')){
       if(method==='GET'){
        const state=url.searchParams.get('state');
        const parcel={id:'fixture-courier-order',warehouse:point.name,location:'Демо-город',createdAt:stage.date,shipment:marketShipment,
         items:[{id:'fixture-courier-line',title:product.title,variant:variant.variant,quantity:1}]};
        return route.fulfill({json:{items:state===(marketShipment?.state??'AWAITING')?[parcel]:[],hasMore:false,simulation:true}});
       }
       assert.equal(routePath,'/market/admin/sandbox/shipments/fixture-courier-order');
       const {action,revision,requestKey}=request.postDataJSON();
       assert.match(requestKey,/^[a-f0-9-]{36}$/);
       assert.equal(revision,marketShipment?.revision??0);
       assert.equal(action,['PACK','SEND','DELIVER'][revision]);
       marketShipment={trackingCode:'USD-TST-ABBABBABBABB',state:['PACKED','SENT','DELIVERED'][revision],revision:revision+1,
        packedAt:stage.date,sentAt:revision>=1?stage.date:null,deliveredAt:revision>=2?stage.date:null};
       return route.fulfill({json:{shipment:marketShipment,simulation:true}});
      }
      if(method==='GET'&&routePath==='/market/sandbox/desk'){
       return route.fulfill({json:{enabled:role==='PARTICIPANT'&&new URL(context.pages()[0]?.url()??base,base).pathname==='/market/desk'}});
      }
      if(role==='PARTICIPANT'&&routePath==='/market/sandbox/desk/12345678-9abc-4def-8abc-123456789abc'){
       const lineId='12345678-9abc-4def-8abc-123456789ab1';
       if(method==='GET')return route.fulfill({json:{eligible:true,issuedAt:null,partial:false,method:'EVENT',location:'Тестовый этап USD',
        items:[{id:lineId,title:product.title,variant:variant.variant,quantity:1,issuedQuantity:0}]}});
       assert.deepEqual(request.postDataJSON(),{pin:'0123456789',confirmed:true});
       return route.fulfill({status:201,json:{issuedAt:stage.date,partial:false,simulation:true}});
      }
      if(role==='ADMIN'&&routePath.startsWith('/market/admin/sandbox/issue-grants')){
       if(method==='GET')return route.fulfill({json:{items:marketGrant?[marketGrant]:[],eventAvailable:true,hasMore:false}});
       if(method==='POST'){
        const data=request.postDataJSON();
        assert.deepEqual(data,{email:'staff@example.invalid',warehouseId:point.id,method:'EVENT'});
        marketGrant={id:'fixture-grant',user:{name:'Тестовый сотрудник',email:data.email},warehouse:{name:point.name},
         method:'EVENT',expiresAt:new Date(Date.parse(stage.date)+86400000).toISOString(),revokedAt:null};
        return route.fulfill({status:201,json:marketGrant});
       }
       assert.equal(routePath,'/market/admin/sandbox/issue-grants/fixture-grant/revoke');
       marketGrant={...marketGrant,revokedAt:stage.date};
       return route.fulfill({json:marketGrant});
      }
      if(role==='PARTICIPANT'&&routePath==='/market/orders/me/fixture-offline-order'){
       return route.fulfill({json:{id:'fixture-offline-order',state:'TEST_PAID',payment:'SIMULATED',currency:'RUB',totalMinor:170000,
        warehouse:point,createdAt:stage.date,expiresAt:stage.date,
        lines:[{id:'one',skuCode:variant.code,title:product.title,variant:variant.variant,priceMinor:170000,quantity:1,issuedQuantity:0,subtotalMinor:170000}]}});
      }
      if(method==='GET'&&routePath==='/market/sandbox/products/fixture-shirt/preorders'){
       return route.fulfill({json:{simulation:true,items:[{id:'test-interest',skuId:variant.id,variant:variant.variant,available:4,
        closesOn:'2026-11-26',plannedOn:'2026-12-02'}]}});
      }
      if(role==='PARTICIPANT'&&method==='POST'&&routePath==='/market/sandbox/preorders'){
       const body=request.postDataJSON();
       assert.equal(body.offerId,'test-interest');assert.equal(body.quantity,1);assert.match(body.requestKey,/^[a-f0-9-]{36}$/);
       marketPreorder={id:'fixture-request',quantity:1,plannedOn:'2026-12-02',state:'REQUESTED',
        offer:{closesOn:'2026-11-26',isActive:true,sku:{variant:variant.variant,product:{title:product.title}}}};
       return route.fulfill({status:201,json:marketPreorder});
      }
      if(role==='PARTICIPANT'&&method==='GET'&&routePath==='/market/sandbox/preorders/me'){
       return route.fulfill({json:{simulation:true,items:marketPreorder?[marketPreorder]:[],hasMore:false}});
      }
      if(role==='PARTICIPANT'&&method==='PATCH'&&routePath==='/market/sandbox/preorders/me/fixture-request/cancel'){
       assert.ok(marketPreorder);
       marketPreorder={...marketPreorder,state:'CANCELLED'};
       return route.fulfill({json:marketPreorder});
      }
      if(role==='ADMIN'&&routePath.startsWith('/market/admin/sandbox/preorders')){
       if(method==='GET')return route.fulfill({json:{items:preorderListing?[preorderListing]:[],hasMore:false,simulation:true}});
       if(method==='POST'){
        const data=request.postDataJSON();
        assert.deepEqual(data,{skuId:variant.id,limit:10,closesOn:'2026-11-26',plannedOn:'2026-12-02',isActive:true});
        preorderListing={id:'test-interest',...data,claimed:0,sku:{code:variant.code,variant:variant.variant,product:{title:product.title}}};
        return route.fulfill({status:201,json:preorderListing});
       }
       assert.equal(routePath,'/market/admin/sandbox/preorders/test-interest/stop');
       preorderListing={...preorderListing,isActive:false};
       return route.fulfill({json:preorderListing});
      }
      if(role==='PARTICIPANT'&&routePath.startsWith('/market/sandbox/orders/fixture-offline-order')){
       if(routePath.endsWith('/offline-claim'))return route.fulfill({json:{simulation:true,expiresAt:'2026-11-21T18:00:00.000Z',
        qr:'USD-MARKET-OFFLINE/1/fixture-batch/fixture-offline-order/'+'o'.repeat(43)}});
       if(routePath.endsWith('/issue'))return route.fulfill({json:{eligible:false,issuedAt:null,partial:false,offlineCustody:true}});
       if(routePath.endsWith('/shipment'))return route.fulfill({json:{courier:false,shipment:null,simulation:true}});
       return route.fulfill({json:{enabled:false,options:[],state:'TEST_PAID'}});
      }
      if(role==='ADMIN'&&routePath.startsWith('/market/admin/sandbox/offline-custody')){
       const stageCard={id:'stage1',name:'Тестовый этап USD'};
       if(routePath.endsWith('/options'))return route.fulfill({json:{stage:stageCard,
        items:url.searchParams.get('warehouse')&&!marketCustody?[{id:'fixture-batch-order',lines:[{title:product.title,variant:variant.variant,quantity:1}]}]:[]}});
       if(method==='GET')return route.fulfill({json:{items:marketCustody?[marketCustody]:[],hasMore:false,simulation:true}});
       if(method==='POST'){
        const data=request.postDataJSON();
        assert.equal(data.stageId,stageCard.id);assert.equal(data.warehouseId,point.id);assert.equal(data.terminalId,'stage-terminal-1');
        assert.equal(data.stationPem,'SYNTHETIC PUBLIC KEY');assert.deepEqual(data.orderIds,['fixture-batch-order']);
        marketCustody={id:'fixture-batch',expiresAt:data.expiresAt,closedAt:null,warehouse:{name:point.name},
         orders:[{orderId:'fixture-batch-order',state:'HELD'}]};
        return route.fulfill({status:201,json:{id:marketCustody.id,manifest:{fixture:true},publicKey:'DEMO ONLY',simulation:true}});
       }
       assert.equal(routePath,'/market/admin/sandbox/offline-custody/fixture-batch/close');
       assert.deepEqual(request.postDataJSON(),{journal:[],seal:{fixture:true}});
       marketCustody={...marketCustody,closedAt:stage.date,orders:[{orderId:'fixture-batch-order',state:'RELEASED'}]};
       return route.fulfill({json:{issued:0,released:1,simulation:true}});
      }
      const providerActive=comparisonScreen.pathname.startsWith('/market/orders/fixture-provider-');
      if(method==='GET'&&routePath==='/market/status')return route.fulfill({json:{
       enabled:true,sandbox:true,offline:role==='ADMIN',...(providerActive?{providerPreview:true}:{}),
       ...(comparisonScreen.pathname==='/market/orders/fixture-delivery-preview'?{providerPreview:true,deliveryPreview:true}:{})
      }});
      if(role==='PARTICIPANT'&&routePath==='/market/orders/me/fixture-delivery-preview')return route.fulfill({json:{
       id:'fixture-delivery-preview',state:'HELD',currency:'RUB',totalMinor:170000,payment:'TEST_DISABLED',warehouse:point,
       createdAt:stage.date,expiresAt:new Date(Date.now()+900000).toISOString(),testPayment:null,lines:[{id:'delivery-line',
        skuCode:variant.code,title:product.title,variant:variant.variant,priceMinor:170000,quantity:1,subtotalMinor:170000}],
      }});
      if(role==='PARTICIPANT'&&routePath==='/market/provider-preview/orders/fixture-delivery-preview')return route.fulfill({json:{
       enabled:true,state:'NOT_STARTED',orderState:'HELD',receipt:'UNKNOWN',totalMinor:170000,
       canStart:!deliveryPreviewSelection,canResolve:false,options:[{method:'PICKUP',eventId:null,label:'Склад стенда'}],selected:null,
      }});
      if(role==='PARTICIPANT'&&routePath.startsWith('/market/delivery-preview/orders/fixture-delivery-preview')){
       const points=[{pointCode:'PREVIEW-NORTH',label:'Стенд · Северный пункт'},{pointCode:'PREVIEW-SOUTH',label:'Стенд · Южный пункт'},
        {pointCode:'PREVIEW-CDEK',label:'Учебный пункт СДЭК'}];
       if(method==='POST'){
        const action=routePath.split('/').at(-1),input=request.postDataJSON();
        if(action==='quote'){
         assert.deepEqual(Object.keys(input),['pointCode']);
         const selected=points.find(p=>p.pointCode===input.pointCode);
         assert.ok(selected);
         const edu=selected.pointCode==='PREVIEW-CDEK';
         const feeMinor=edu?51000:selected===points[0]?32000:44000;
         deliveryPreviewQuote={...selected,source:edu?'CDEK_EDU':'FIXTURE',
          label:edu?'Учебный адрес пункта СДЭК':selected.label,revision:selected.pointCode,valid:true,goodsMinor:170000,feeMinor,totalMinor:170000+feeMinor,
          minDays:edu?8:2,maxDays:edu?14:4,expiresAt:new Date(Date.now()+600000).toISOString()};
        }else if(action==='confirm'){
         assert.deepEqual(input,{revision:deliveryPreviewQuote.revision,expectedTotalMinor:deliveryPreviewQuote.totalMinor});
         deliveryPreviewSelection=deliveryPreviewQuote;
        }else{
         assert.equal(action,'clear');
         assert.deepEqual(input,{revision:deliveryPreviewSelection.revision});
         deliveryPreviewSelection=null;
         deliveryPreviewQuote=null;
        }
       }
       return route.fulfill({json:{points,quote:deliveryPreviewQuote,selection:deliveryPreviewSelection}});
      }

      const providerFixture=role==='PARTICIPANT'&&routePath.match(/^\/market\/(?:orders\/me|provider-preview\/orders)\/(fixture-provider-(?:order|late))(?:\/(start|resolve))?$/);
      if(providerFixture){
       const [,id,action]=providerFixture,late=id.endsWith('-late');
       const state=()=>late?providerPreview.late:providerPreview.phase;
       const orderState=()=>late?'EXPIRED':state()==='SUCCEEDED'?'PAID':'HELD';
       if(routePath.startsWith('/market/orders/me/'))return route.fulfill({json:{
        id,state:orderState(),currency:'RUB',totalMinor:170000,payment:'TEST_DISABLED',warehouse:point,
        createdAt:stage.date,expiresAt:'2026-11-21T12:15:00Z',testPayment:null,lines:[{id:'provider-line',skuCode:variant.code,
         title:product.title,variant:variant.variant,priceMinor:170000,quantity:1,subtotalMinor:170000}],
       }});
       const view=()=>({enabled:true,state:state(),orderState:orderState(),totalMinor:170000,
        receipt:['SUCCEEDED','LATE_SUCCESS'].includes(state())?'REGISTERED':'UNKNOWN',
        canStart:state()==='NOT_STARTED',canResolve:state()==='PENDING',
        options:late?[]:[{method:'PICKUP',eventId:null,label:point.name},{method:'EVENT',eventId:stage.id,label:stage.name}],
        selected:state()==='NOT_STARTED'?null:{method:'PICKUP',eventId:null,label:point.name},
       });
       if(method==='POST'&&action==='start'){
        assert.deepEqual(request.postDataJSON(),{method:'PICKUP',eventId:null,expectedTotalMinor:170000});
        providerPreview.phase='PENDING';
       }
       if(method==='POST'&&action==='resolve'){
        ++providerPreview.resolveCalls;
        assert.deepEqual(request.postDataJSON(),{decision:'APPROVE'});
        if(late)providerPreview.late='LATE_SUCCESS';
        else{
         providerPreview.phase='SUCCEEDED';
         if(!providerPreview.lossInjected){providerPreview.lossInjected=true;return route.abort('failed');}
        }
       }
       return route.fulfill({json:view()});
      }

      const filteredMerch=comparisonScreen.searchParams.get('category')==='CLOTHING';
      const stagePoint={id:'fixture-stage-point',name:'Тестовая точка этапа',pickupNote:'Выдача отключена'};
      const xl={id:'fixture-sku-xl',code:'USD-SHIRT-XL',variant:'Чёрная · XL',priceMinor:210000,points:[{id:stagePoint.id,available:4}]};
      if(method==='GET'&&routePath==='/market/catalog'){
       if(marketCatalogEmptyFixture)return route.fulfill({json:{enabled:true,items:[],hasMore:false}});
       const filterPoint=url.searchParams.get('point');
       if(filterPoint){
        assert.equal(filterPoint,stagePoint.id);assert.equal(url.searchParams.get('q'),'XL');
        assert.equal(url.searchParams.get('category'),'CLOTHING');
        return route.fulfill({json:{enabled:true,items:[{...product,variants:[xl]}],hasMore:false}});
       }
       return route.fulfill({json:{enabled:true,items:[filteredMerch?{...product,variants:[variant,xl]}:product],hasMore:false}});
      }
      if(method==='GET'&&routePath==='/market/catalog/fixture-shirt')return route.fulfill({json:filteredMerch?{...product,variants:[variant,xl]}:product});
      if(method==='GET'&&routePath==='/market/points')return route.fulfill({json:filteredMerch?[point,stagePoint]:[point]});
      if(method==='GET'&&routePath==='/market/fulfillment')return route.fulfill({json:{delivery:true,events:[
       {stageId:'other-open-stage',warehouseId:point.id,name:'Другой доступный этап',city:'Тюмень',date:stage.date},
       {stageId:'stage1',warehouseId:point.id,name:'Тестовый этап USD',city:'Тюмень',date:stage.date},
      ]}});
      if(role==='PARTICIPANT'&&method==='POST'&&routePath==='/market/orders'){
       const body=JSON.parse(request.postData()||'{}');
       assert.deepEqual(body.items,[{skuId:variant.id,quantity:1}]);assert.equal(body.quotedTotalMinor,170000);assert.equal(body.warehouseId,point.id);
       marketOrder={id:'fixture-order',state:'HELD',payment:'TEST_DISABLED',currency:'RUB',totalMinor:170000,warehouse:point,
        createdAt:stage.date,expiresAt:'2026-11-21T12:15:00Z',lines:[{id:'one',skuCode:variant.code,title:product.title,variant:variant.variant,
         priceMinor:170000,quantity:1,subtotalMinor:170000}]};
       return route.fulfill({status:201,json:marketOrder});
      }
      const quote=(delivery,locationLabel,feeMinor,destination=null)=>({
       method:delivery,locationLabel,feeMinor,goodsMinor:170000,totalMinor:170000+feeMinor,currency:'RUB',destination,
       warehouseId:'fixture-point',eventId:delivery==='EVENT'?'stage1':null,
      });
      if(role==='PARTICIPANT'&&method==='GET'&&routePath==='/market/sandbox/orders/fixture-order'&&marketOrder){
       return route.fulfill({json:{enabled:true,options:marketOrder.state==='HELD'?[
        quote('PICKUP','Тестовая точка USD',0),{...quote('EVENT','Другой доступный этап',0),eventId:'other-open-stage'},
        quote('EVENT','Тестовый этап USD',0),quote('COURIER','Тестовый город',29000,'DEMO_CITY'),
       ]:[],plan:marketPlan,state:marketOrder.state}});
      }
      if(role==='PARTICIPANT'&&method==='POST'&&routePath==='/market/sandbox/orders/fixture-order/plan'){
       const body=JSON.parse(request.postData()||'{}');
       assert.deepEqual(body,{method:'EVENT',expectedTotalMinor:170000,expectedEventId:'stage1'});
       marketPlan={...quote('EVENT','Тестовый этап USD',0),id:'market-plan',version:1};
       return route.fulfill({status:201,json:marketPlan});
      }
      if(role==='PARTICIPANT'&&method==='POST'&&routePath==='/market/sandbox/orders/fixture-order/simulate'&&marketPlan){
       const body=JSON.parse(request.postData()||'{}');
       assert.equal(body.confirmed,true);assert.equal(body.totalMinor,170000);assert.equal(body.version,1);
       const outcome=body.status==='APPROVE'?'APPROVED':'DECLINED';
       if(outcome==='APPROVED')marketOrder={...marketOrder,state:'TEST_PAID',payment:'SIMULATED',testPayment:{method:marketPlan.method,
        locationLabel:marketPlan.locationLabel,goodsMinor:marketPlan.goodsMinor,feeMinor:marketPlan.feeMinor,totalMinor:marketPlan.totalMinor,
        currency:marketPlan.currency,approvedAt:stage.date}};
       return route.fulfill({status:201,json:{id:'event-fixture',outcome,totalMinor:170000,currency:'RUB',simulation:true}});
      }
      if(role==='PARTICIPANT'&&method==='GET'&&routePath==='/market/sandbox/orders/fixture-order/issue'){
       return route.fulfill({json:{eligible:marketOrder?.state==='TEST_PAID',issuedAt:null}});
      }
      if(role==='PARTICIPANT'&&method==='POST'&&routePath==='/market/sandbox/orders/fixture-order/issue-code'){
       return route.fulfill({status:201,json:{pin:'0123456789',expiresAt:'2026-11-21T12:15:00Z',simulation:true}});
      }
      if(role==='PARTICIPANT'&&method==='GET'&&routePath==='/market/orders/me')return route.fulfill({json:{enabled:true,items:marketOrder?[marketOrder]:[],hasMore:false}});
      if(role==='PARTICIPANT'&&method==='GET'&&routePath==='/market/orders/me/fixture-order'&&marketOrder)return route.fulfill({json:marketOrder});
      if(role==='PARTICIPANT'&&method==='PATCH'&&routePath==='/market/orders/me/fixture-order/cancel'&&marketOrder){
       marketOrder={...marketOrder,state:'CANCELLED'};return route.fulfill({json:marketOrder});
      }
      if(role==='ADMIN'&&routePath.startsWith('/market/admin/sandbox/products/fixture-shirt/variants.csv')){
       const uploaded=request.postDataJSON?.();
       const header='SKU;Вариант;Штрихкод;Цена_коп;Активен\r\n';
       const row={code:'USD-SHIRT-NEW',variant:'Чёрная · S',priceMinor:145000,isActive:true};
       const summary={create:1,update:0,unchanged:0,conflicts:0};
       if(method==='GET')return route.fulfill({json:{csv:header+'USD-SHIRT-M;Чёрная M;;170000;1\r\n',rows:1,truncated:false,simulation:true}});
       assert.equal(uploaded.csv,header+'USD-SHIRT-NEW;Чёрная · S;;145000;1\r\n');
       if(routePath.endsWith('/preview'))return route.fulfill({status:201,json:{title:product.title,items:[{action:'create',row,before:null}],
        summary,revision:'b'.repeat(64),simulation:true}});
       assert.equal(uploaded.revision,'b'.repeat(64));
       return route.fulfill({status:201,json:{summary,simulation:true}});
      }
      if(role==='ADMIN'&&method==='PATCH'&&routePath==='/market/admin/products/fixture-shirt/cover'){
       const {assetKey}=request.postDataJSON();
       if(assetKey!==null)assert.match(assetKey,/^market-product-fixture-shirt-[0-9a-f-]{36}$/);
       return route.fulfill({json:{id:'fixture-shirt',coverAssetId:assetKey}});
      }
      if(role==='ADMIN'&&routePath.startsWith('/market/admin/sandbox/counts')){
       const version='2026-12-13T10:00:00.000Z',next='2026-12-13T10:03:00.000Z';
       if(method==='POST'){
        const data=request.postDataJSON();
        assert.equal(data.inventoryId,'fixture-inventory');assert.equal(data.version,version);
        assert.equal(data.expectedOnHand,4);assert.equal(data.expectedReserved,2);assert.equal(data.countedOnHand,3);
        assert.equal(data.reason,'Сверка тестовой полки');assert.match(data.requestKey,/^[0-9a-f-]{36}$/);
        marketCount={id:'fixture-count',actorLabel:'Тестовый сотрудник',expectedOnHand:4,reserved:2,countedOnHand:3,
         reason:data.reason,createdAt:next};
        return route.fulfill({status:201,json:marketCount});
       }
       assert.equal(routePath,'/market/admin/sandbox/counts/'+point.id+'/'+variant.id);
       return route.fulfill({json:{stock:{id:'fixture-inventory',onHand:marketCount?3:4,reserved:2,version:marketCount?next:version},
        counts:marketCount?[marketCount]:[],hasMore:false}});
      }
      if(role==='ADMIN'&&routePath==='/market/admin/sandbox/receiving'){
       const supplier={id:'fixture-supplier',name:'Тестовый поставщик USD',isActive:true};
       if(method==='POST'){
        const data=request.postDataJSON();
        assert.equal(data.skuId,variant.id);assert.equal(data.warehouseId,point.id);assert.equal(data.supplierId,supplier.id);
        assert.equal(data.batchCode,'LOT-23');assert.equal(data.receivedOn,'2026-12-13');assert.equal(data.quantity,2);
        assert.equal(data.unitCostMinor,60000);
        return route.fulfill({status:201,json:{id:'fixture-lot'}});
       }
       return route.fulfill({json:{suppliers:[supplier],lots:[],hasMore:false}});
      }
      if(role==='ADMIN'&&routePath.startsWith('/market/admin/sandbox/stock-journal')){
       const from=url.searchParams.get('from')??'2026-12-01',to=url.searchParams.get('to')??'2026-12-13';
       const matches=url.searchParams.get('sku')===variant.code&&url.searchParams.get('kind')==='CYCLE_COUNT'
        &&url.searchParams.get('warehouse')===point.id;
       if(routePath.endsWith('/export')){
        assert.equal(matches,true,'CSV must use the applied filters, not an unsaved search field');
        assert.equal(url.searchParams.has('page'),false);
        return route.fulfill({json:{csv:'Точка;Операция\r\nСклад;Сверка инвентаризации\r\n',rows:1,truncated:false,simulation:true}});
       }
       const kinds=[{id:'CYCLE_COUNT',label:'Сверка инвентаризации'}];
       const items=!url.searchParams.has('sku')||matches?[{id:'journal-fixture',createdAt:'2026-12-13T10:00:00Z',
        label:kinds[0].label,warehouse:point.name,code:variant.code,title:product.title,variant:variant.variant,
        reason:'Фактически на полке три единицы',operator:'Тестовый сотрудник',
        onHandDelta:-1,reservedDelta:0,quarantineDelta:0,onHandAfter:3,reservedAfter:2}]:[];
       return route.fulfill({json:{items,kinds,from,to,hasMore:false,simulation:true}});
      }
      if(role==='ADMIN'&&routePath.startsWith('/market/admin/sandbox/stock-report')){
       const counts={onHand:3,reserved:2,available:1,quarantine:1,incoming:4};
       if(routePath.endsWith('/export'))return route.fulfill({json:{csv:'Точка;Доступно\r\nSynthetic;1\r\n',rows:1,truncated:false,simulation:true}});
       const items=url.searchParams.get('lowAt')==='0'?[]:[{...counts,skuId:variant.id,warehouseId:point.id,
        code:variant.code,title:product.title,variant:variant.variant,warehouse:point.name,active:true}];
       return route.fulfill({json:{items,summary:{rows:items.length,...counts},hasMore:false,simulation:true}});
      }
      if(role==='ADMIN'&&routePath.startsWith('/market/admin/sandbox/transfers')){
       const syntheticTransfer={id:'transfer-fixture',state:'IN_TRANSIT',quantity:1,sku:{code:variant.code,variant:variant.variant,product:{title:product.title}},
        from:{name:point.name},to:{name:'Тестовая вторая точка'},reason:'Тестовая отправка',createdAt:stage.date,closedAt:null,closedReason:null};
       if(method==='GET')return route.fulfill({json:{items:[syntheticTransfer],hasMore:false}});
       if(method==='PATCH'){
        assert.deepEqual(request.postDataJSON(),{action:'RECEIVE',reason:'Сверено тестовое количество'});
        return route.fulfill({json:{...syntheticTransfer,state:'RECEIVED',closedAt:stage.date}});
       }
      }
      if(role==='ADMIN'&&routePath.startsWith('/market/admin/sandbox/returns')){
       const syntheticReturn={id:'return-fixture',orderId:'12345678-fixture',lineId:'line-fixture',quantity:1,creditMinor:170000,
        reason:'Тестовый возврат',state:'REQUESTED',revision:1,decisionReason:null,disposition:null,createdAt:stage.date,
        line:{title:product.title,variant:variant.variant}};
       if(method==='GET')return route.fulfill({json:{items:[syntheticReturn],hasMore:false}});
       assert.deepEqual(request.postDataJSON(),{action:'RECEIVE',revision:1});
       return route.fulfill({json:{...syntheticReturn,state:'QUARANTINED',revision:2}});
      }
      if(role==='ADMIN'&&routePath==='/market/admin/sandbox/issue/12345678-9abc-4def-8abc-123456789abc'){
       const lineId='12345678-9abc-4def-8abc-123456789ab1';
       if(method==='GET')return route.fulfill({json:{method:'EVENT',location:'Тестовый этап USD',eligible:true,issuedAt:null,
        items:[{id:lineId,title:product.title,variant:variant.variant,quantity:2,issuedQuantity:0}]}});
       if(method==='POST'){
        const data=request.postDataJSON();
        assert.deepEqual(data,{pin:'0123456789',confirmed:true,items:[{lineId,quantity:1}]});
        return route.fulfill({status:201,json:{issuedAt:null,partial:true,simulation:true}});
       }
      }
      if(role==='ADMIN'&&method==='GET'&&routePath==='/market/admin')return route.fulfill({json:{points:[{...point,isActive:true}],hasMore:false,
       products:[{...product,isActive:true,variants:[{...variant,isActive:true,inventory:[{id:'fixture-inventory',warehouseId:point.id,onHand:marketAvailable,reserved:0}]},{...variant,id:'fixture-label-ean',code:'USD-SHIRT-L',variant:'Чёрная · L',barcode:'4006381333931',isActive:true,inventory:[]}]}],
      }});
      if(role==='ADMIN'&&method==='GET'&&routePath==='/market/admin/inventory/fixture-inventory')return route.fulfill({json:{hasMore:false,items:marketAvailable>2?[{
       id:'fixture-move',kind:'ADJUSTMENT',reason:'Тестовый приход',onHandAfter:marketAvailable,reservedAfter:0,createdAt:stage.date}]:[],
      }});
      if(role==='ADMIN'&&method==='POST'&&routePath==='/market/admin/adjust'){
       const body=JSON.parse(request.postData()||'{}');
       assert.equal(body.skuId,variant.id);assert.equal(body.warehouseId,point.id);assert.equal(body.delta,1);assert.equal(body.reason,'Тестовый приход');
       marketAvailable++;return route.fulfill({status:201,json:{id:'fixture-move',onHandAfter:marketAvailable,reservedAfter:0}});
      }
     }
     if(method==='POST'&&routePath==='/audio-tools/calculate'){
      const input=JSON.parse(request.postData()||'{}');
      const samples={
       energy:{inputs:{outputWatts:1000,voltage:12.5,efficiencyPct:80,runHours:0.5},
        values:{inputWatts:1250,currentAmps:100,energyWh:625,chargeAh:50},assumption:'continuous-output'},
       impedance:{inputs:{wiring:'series',groups:[{wiring:'parallel',coils:[4,4]}]},
        values:{ohms:2,groupOhms:[2]},assumption:'nominal-load'},
       'box-volume':{inputs:{widthCm:50,heightCm:40,depthCm:30,panelMm:18,driverLitres:0,portLitres:0,bracingLitres:0},
        values:{netLitres:44.589,grossLitres:44.589,displacedLitres:0},assumption:'rectangular-net-volume'},
       port:{inputs:{netLitres:70,diameterCm:10,frequencyHz:35},values:{physicalLengthCm:19.995,endCorrectionCm:7.3},assumption:'one-flanged-round-port'},
      };
      const sample=input.kind==='energy'&&input.inputs.voltage===10?{...samples.energy,
       inputs:{...samples.energy.inputs,voltage:10},values:{inputWatts:1250,currentAmps:125,energyWh:625,chargeAh:62.5}}:samples[input.kind];
      assert.deepEqual(input.inputs,sample.inputs);
      return route.fulfill({json:{...input,formulaVersion:'usd-audio-v1',values:sample.values,assumption:sample.assumption}});
     }
     const legacyTool=savedTool?{...savedTool,id:'legacy-tool',title:'Прежний расчёт без параметров',input:{},revision:firstRevision,editable:false}:null;
     if(role==='PARTICIPANT'&&routePath==='/audio-tools/cars/car1/saved'){
      if(method==='GET')return route.fulfill({json:{enabled:true,items:savedTool?[savedTool,legacyTool]:[],hasMore:false}});
      if(method==='POST'){
       calculationCreates++;
       const body=JSON.parse(request.postData()||'{}');
       assert.equal(body.kind,'energy');assert.equal(body.title,'Расчёт тока');
       assert.deepEqual(body.inputs,{outputWatts:1000,voltage:12.5,efficiencyPct:80,runHours:0.5});
       savedTool={id:'saved-tool',title:body.title,kind:body.kind,input:body.inputs,createdAt:stage.date,formulaVersion:'usd-audio-v1',
        output:{inputWatts:1250,currentAmps:100,energyWh:625,chargeAh:50},assumption:'continuous-output',revision:firstRevision,editable:true};
       return route.fulfill({status:201,json:savedTool});
      }
     }
     if(role==='PARTICIPANT'&&routePath==='/audio-tools/cars/car1/saved/saved-tool'&&savedTool){
      if(method==='GET')return route.fulfill({json:savedTool});
      if(method==='PATCH'){
       calculationPatches++;
       const body=request.postDataJSON();
       assert.deepEqual(body,{kind:'energy',title:'Уточнённый расчёт тока',inputs:{outputWatts:1000,voltage:10,efficiencyPct:80,runHours:0.5},revision:firstRevision});
       savedTool={...savedTool,title:body.title,input:body.inputs,revision:nextRevision,output:{inputWatts:1250,currentAmps:125,energyWh:625,chargeAh:62.5}};
       if(calculationPatches===1)return route.fulfill({status:503,json:{message:'Ответ не получен. Повторите сохранение.'}});
       return route.fulfill({json:savedTool});
      }
     }
     if(role==='PARTICIPANT'&&routePath==='/audio-tools/cars/car1/saved/legacy-tool'&&legacyTool&&method==='GET')return route.fulfill({json:legacyTool});
     if(role==='PARTICIPANT'&&routePath==='/audio-tools/cars/calc-second-car/saved'&&method==='GET')return route.fulfill({json:{enabled:true,items:[],hasMore:false}});
     if(role==='PARTICIPANT'&&routePath==='/cars/calc-second-car'&&method==='GET')return route.fulfill({json:calculationCar});
     if(role==='PARTICIPANT'&&routePath==='/participants/me/cars'&&method==='GET'&&secondCarVisible)return route.fulfill({json:[car,calculationCar]});
     if(routePath.startsWith('/equipment/candidate-equipment-model/reviews')||routePath==='/equipment/admin/reviews'||routePath==='/equipment/admin/reviews/review-draft'){
      const published={id:'review-live',rating:5,body:'Тестовый опыт использования модели в автомобиле.',publishedAt:stage.date};
      const draft={id:'review-draft',rating:4,body:'Тестовый опыт установки в двери автомобиля.',modelName:'Alphard Reference 12',state:'PENDING',revision:1,decisionReason:null,publishedAt:null};
      if(routePath==='/equipment/candidate-equipment-model/reviews/me'){
       if(method==='PUT'){
        const data=request.postDataJSON();
        assert.deepEqual(data,{rating:4,body:draft.body,consent:true});
        return route.fulfill({json:draft});
       }
       return route.fulfill({json:{review:null}});
      }
      if(routePath==='/equipment/admin/reviews/review-draft'&&method==='PATCH'){
       assert.deepEqual(request.postDataJSON(),{action:'PUBLISH',revision:1});
       return route.fulfill({json:{id:draft.id,state:'PUBLISHED'}});
      }
      if(routePath==='/equipment/admin/reviews')return route.fulfill({json:{items:[draft],hasMore:false}});
      return route.fulfill({json:{items:[published],count:1,average:5,hasMore:false}});
     }
     if(role==='PARTICIPANT'&&routePath==='/studio-applications/me/cabinet'&&method==='GET'){
      // Incompatible payloads must not blank the directory or imply no approved studios.
      const key='cabinet-retry';
      if(new URL(request.frame().url()).searchParams.get('cabinet')==='1'){
       if(failuresSeen.has(key))return route.fulfill({json:{items:[]}});
       failuresSeen.add(key);
      }
      return route.fulfill({json:[]});
     }
     if(routePath.startsWith('/studio-applications/')){
      const profile={city:'Тюмень',services:['Установка'],contactUrl:'https://example.invalid/pro-applicant'};
      const draft={id:'studio-application-fixture',name:'Заявка студии USD',profile,state:'PENDING',partnerId:null,
       description:'Синтетическое портфолио.',decisionReason:null};
      if(role==='PARTICIPANT'&&routePath==='/studio-applications/me'){
       if(method==='GET')return route.fulfill({json:{items:[]}});
       assert.deepEqual(request.postDataJSON(),{name:draft.name,city:profile.city,services:profile.services,
        contactUrl:profile.contactUrl,portfolioUrl:'',description:'',acknowledged:true});
       return route.fulfill({status:201,json:draft});
      }
      if(role==='ADMIN'&&routePath==='/studio-applications/admin')return route.fulfill({json:{items:[draft],hasMore:false}});
      if(role==='ADMIN'&&routePath==='/studio-applications/admin/studio-application-fixture'){
       assert.deepEqual(request.postDataJSON(),{action:'ACCEPT',reason:'Тестовая проверка контакта.'});
       return route.fulfill({json:{...draft,state:'ACCEPTED',partnerId:'studio-partner-fixture'}});
      }
     }
     if(routePath==='/equipment/brands'){
      const items=url.searchParams.get('q')&&!('alphard'.includes(url.searchParams.get('q').toLowerCase()))?[]:[{name:'Alphard',models:1,categories:['SUBWOOFER']}];
      return route.fulfill({json:{enabled:true,items,total:items.length,hasMore:false}});
     }
     if(routePath==='/equipment/candidate-power-device'||(routePath==='/equipment'&&url.searchParams.get('category')==='GENERATOR')){
      const model={id:'candidate-power-device',brand:'Synthetic power',model:'Тестовый генератор',category:'GENERATOR',evidence:null,specs:[]};
      if(routePath==='/equipment')return route.fulfill({json:{enabled:true,items:[model],total:1,hasMore:false}});
      return route.fulfill({json:{model,evidenceScope:'CATALOG_ONLY',installations:[],results:[],moreInstallations:false,moreResults:false}});
     }
     if(routePath==='/equipment/candidate-power-device/reviews')return route.fulfill({json:{items:[],count:0,average:null,hasMore:false}});
     if(routePath==='/equipment'||routePath==='/equipment/candidate-equipment-model'){
      const model={id:'candidate-equipment-model',brand:'Alphard',model:'Reference 12',category:'SUBWOOFER',
       evidence:{url:'https://manufacturer.example/reference',checkedOn:'2026-12-13'},specs:[{name:'Размер',value:'12 дюймов'}]};
      const params=url.searchParams;
      if(routePath==='/equipment'){
       const items=!params.get('q')||'alphard reference 12'.includes(params.get('q').toLowerCase())?[model]:[];
       return route.fulfill({json:{enabled:true,items,total:items.length,hasMore:false}});
      }
      const resultRows=params.get('unit')==='MPS'?[]:[{
       id:'fixture-equipment-score',stageId:'stage1',stageName:stage.name,date:stage.date,classId:'class1',className:'Limited 2.0',
       direction:'SPL',unit:'DB',value:'154.120',carId:'car1',brand:'Lada',model:'Vesta',
      }];
      return route.fulfill({json:{model,installations:[{id:'car1',brand:'Lada',model:'Vesta'}],results:resultRows,moreInstallations:false,moreResults:false}});
     }
     if(role==='PARTICIPANT'&&context.pages()[0]?.url().includes('/teams/USD%20Follow%20Team')){
      if(routePath==='/teams/mode')return route.fulfill({json:{fullManagement:true}});
      if(routePath==='/teams/public')return route.fulfill({json:[{id:'team-follow',name:'USD Follow Team',isActive:true,
       description:'Синтетическая команда',members:[],historicalMembers:[],posts:[]}]});
     }
     if(routePath.startsWith('/garage-journal/')){
      const journalPath='/garage-journal/cars/car1';
      const payload=['POST','PATCH'].includes(method)?JSON.parse(request.postData()||'{}'):null;
      const response=(items,extra={})=>route.fulfill({json:{enabled:true,items,hasMore:false,...extra}});
      const discussionPath=journalPath+'/articles/'+articleId;
      const sampleComment={id:'comment-fixture',author:'Участник USD',body:'Как закрепили корпус?',createdAt:stage.date,updatedAt:stage.date};
      if(method==='GET'&&(routePath===discussionPath+'/discussion'||routePath===discussionPath+'/discussion/me')){
       return response([...(ownComment?[ownComment]:[]),sampleComment],{likes:liked?1:0,...(role?{liked}:{})});
      }
      if(role==='PARTICIPANT'&&routePath===discussionPath+'/reaction'&&['PUT','DELETE'].includes(method)){
       liked=method==='PUT';return route.fulfill({json:{liked,likes:liked?1:0}});
      }
      if(role==='PARTICIPANT'&&method==='POST'&&routePath===discussionPath+'/comments'){
       assert.equal(payload.body,'Подскажите объём короба.');
       ownComment={...sampleComment,id:'my-comment',mine:true,version:1,body:payload.body};
       return route.fulfill({status:201,json:{id:ownComment.id,version:1}});
      }
      if(role==='PARTICIPANT'&&method==='PATCH'&&routePath===discussionPath+'/comments/my-comment'){
       assert.deepEqual(payload,{action:'EDIT',version:1,body:'Какой итоговый объём короба?'});
       ownComment={...ownComment,body:payload.body,version:2};
       return route.fulfill({json:{id:ownComment.id,version:2}});
      }
      if(role==='PARTICIPANT'&&method==='POST'&&routePath===discussionPath+'/reports'){
       assert.deepEqual(payload,{commentId:'comment-fixture',reason:'OTHER',note:'Тестовая жалоба'});
       return route.fulfill({status:201,json:{received:true}});
      }
      if(role==='ADMIN'&&method==='GET'&&routePath==='/garage-journal/admin/reports')return response(reportOpen?[{
       id:'discussion-report',reason:'SPAM',note:'Проверка очереди модератора',createdAt:stage.date,commentId:sampleComment.id,
       entry:{id:articleId,title:article.title,version:2,status:'PUBLISHED',car:{id:'car1',brand:'Lada',model:'Vesta'}},
       comment:{body:sampleComment.body,state:'VISIBLE'},
      }]:[]);
      if(role==='ADMIN'&&method==='PATCH'&&routePath==='/garage-journal/admin/reports/discussion-report'){
       assert.deepEqual(payload,{action:'HIDE',note:'Тестовое решение'});reportOpen=false;
       return route.fulfill({json:{resolved:true}});
      }
      if(method==='GET'&&(routePath===journalPath+'/public'||routePath===journalPath+'/public/'+articleId))return response([article]);
      const card={id:articleId,title:article.title,description:article.body,cover:article.blocks[1],publishedAt:article.publishedAt,car:{id:'car1',brand:'Lada',model:'Vesta'}};
      if(method==='GET'&&routePath==='/garage-journal/public/feed')return response([card]);
      if(role==='PARTICIPANT'){
       if(method==='GET'&&routePath==='/garage-journal/feed/following/cars')return response(following?[card.car]:[]);
       if(method==='GET'&&routePath==='/garage-journal/feed/following')return response(following||athleteFollowing?[card]:[]);
       if(method==='GET'&&routePath==='/garage-journal/feed/following/teams')return response(teamFollowing?[{
        id:'team-post-follow',kind:'NEWS',title:'Тестовая новость команды',excerpt:'Открытая публикация USD.',publishedAt:stage.date,
        team:{id:'team-follow',name:'USD Follow Team'},
       }]:[]);
       if(routePath==='/garage-journal/community/athletes/p1/follow'){
        if(method==='PUT')athleteFollowing=true;
        if(method==='DELETE')athleteFollowing=false;
        return route.fulfill({json:{following:athleteFollowing}});
       }
       if(routePath==='/garage-journal/community/teams/team-follow/follow'){
        if(method==='PUT')teamFollowing=true;
        if(method==='DELETE')teamFollowing=false;
        return route.fulfill({json:{following:teamFollowing}});
       }
       if(routePath===journalPath+'/follow'){
        if(method==='PUT')following=true;
        if(method==='DELETE')following=false;
        return route.fulfill({json:{following}});
       }
       if(routePath===journalPath+'/project/step-fixture/lab'){
        if(method==='POST'){
         assert.deepEqual(payload,{version:2,side:'AFTER',evidenceUrl:'https://example.invalid/synthetic-proof',note:'',acknowledged:true});
         labPending={id:'lab-fixture',side:'AFTER',state:'PENDING',reading:projectStep.after,systemLabel:projectStep.afterVersionLabel};
         return route.fulfill({status:201,json:labPending});
        }
        return route.fulfill({json:{items:labPending?[labPending]:[]}});
       }
       if(method==='GET'&&routePath===journalPath+'/project/versions')return response([
        {id:'version-before',label:'SPL · версия 1'},{id:'version-after',label:'SPL · версия 2'},
       ]);
       if(method==='GET'&&routePath===journalPath+'/project')return response(projectStep?[projectStep]:[]);
       if(method==='POST'&&routePath===journalPath+'/project'){
        assert.equal(payload.title,'Новый короб');
        assert.equal(payload.beforeVersionId,'version-before');
        assert.equal(payload.afterVersionId,'version-after');
        assert.deepEqual(payload.before,{value:150.1,unit:'DB',frequency:41,device:'Term-LAB',conditions:'Двери закрыты'});
        assert.deepEqual(payload.after,{...payload.before,value:152.38});
        projectStep={...payload,id:'step-fixture',version:1,beforeVersionLabel:'SPL · версия 1',
         afterVersionLabel:'SPL · версия 2',delta:{value:2.28,unit:'DB'}};
        return route.fulfill({status:201,json:projectStep});
       }
       if(method==='PATCH'&&routePath===journalPath+'/project/step-fixture'){
        assert.equal(payload.version,1);
        assert.equal(payload.after.conditions,'Открыта дверь');
        projectStep={...projectStep,...payload,version:2,delta:null};
        return route.fulfill({json:projectStep});
       }
       if(method==='GET'&&routePath===journalPath+'/mine')return response(journalOwner?[journalOwner]:[],{canSubmit:true});
       if(method==='GET'&&routePath===journalPath+'/mine/'+articleId)return journalOwner?route.fulfill({json:journalOwner}):route.fulfill({status:404,json:{message:'Статья недоступна'}});
       if(method==='POST'&&routePath===journalPath+'/entries'){
        assert.match(payload.requestKey,/^[a-f0-9-]{36}$/);
        assert.equal(payload.title,'Тестовая статья');
        journalOwner={id:articleId,title:payload.title,body:'Черновик статьи',version:1,status:'DRAFT',updatedAt:stage.date};
        return route.fulfill({status:201,json:journalOwner});
       }
       if(method==='PATCH'&&routePath===journalPath+'/entries/'+articleId){
        if(payload.action==='EDIT'){
         assert.equal(payload.version,1);
         assert.deepEqual(payload.blocks.map(block=>block.kind),['paragraph','image','paragraph','heading','quote','list','link','paragraph','paragraph']);
         assert.deepEqual(payload.blocks[5].items,['Короб','Усилитель']);
         assert.equal(payload.blocks[6].href,'https://example.invalid/fixture-build');
         assert.equal(payload.blocks[1].caption,'Фото корпуса');
         journalOwner={...journalOwner,body:payload.blocks[0].text,blocks:payload.blocks,version:2};
        }else{
         assert.deepEqual(payload,{action:'PUBLISH',version:2});
         journalOwner={...journalOwner,version:3,status:'PUBLISHED',publishedAt:stage.date};
        }
        return route.fulfill({json:journalOwner});
       }
      }
      if(role==='ADMIN'){
       if(method==='GET'&&routePath==='/garage-journal/admin/lab')return route.fulfill({json:{items:[{
        id:'lab-fixture',side:'AFTER',state:'PENDING',stepVersion:2,evidenceUrl:'https://example.invalid/synthetic-proof',
        step:{title:'Новый короб',version:2,car:{brand:'Lada',model:'Vesta'},happenedOn:'2026-12-13'},
        reading:{value:152.38,unit:'DB',frequency:41,device:'Term-LAB',conditions:'Открыта дверь'},
        systemLabel:'SPL · версия 2',contextNote:'',
       }],hasMore:false}});
       if(method==='PATCH'&&routePath==='/garage-journal/admin/lab/lab-fixture'){
        assert.deepEqual(payload,{state:'CONFIRMED',note:'Сверен тестовый замер.'});
        return route.fulfill({json:{id:'lab-fixture',state:'CONFIRMED'}});
       }
       if(method==='GET'&&routePath==='/garage-journal/admin')return response(journalReview.status==='PUBLISHED'?[journalReview]:[]);
       if(method==='PATCH'&&routePath==='/garage-journal/admin/'+articleId){
        assert.deepEqual(payload,{action:'HIDE',version:2,reason:'Тестовое снятие'});
        journalReview={...journalReview,version:3,status:'DRAFT'};
        return route.fulfill({json:journalReview});
       }
      }
      return route.fulfill({status:404,json:{message:'Не найдено'}});
     }
     // Registration writes in this QA are synthetic, not forwarded to production.
     const isStageRegistration=role==='PARTICIPANT'&&request.frame().url().includes('/participant/register?stageId=stage1');
     if(isStageRegistration&&((request.method()==='PATCH'&&url.pathname==='/auth/protocol-consent')||(request.method()==='POST'&&url.pathname==='/registrations/me'))){
      const body=JSON.parse(request.postData()||'{}');
      registrationWrites.push({method:request.method(),path:url.pathname,body});
      const response=url.pathname==='/auth/protocol-consent'?{accepted:true,legalReady:true,version:'fixture'}:{id:'reg1'};
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(response)});
     }
     if(role==='PARTICIPANT'&&request.method()==='POST'&&url.pathname==='/media/prepare'&&JSON.parse(request.postData()||'{}').targetType==='EXTERNAL_ACHIEVEMENT_PROOF'){
      return route.fulfill({json:{uploadToken:'synthetic-proof-upload'}});
     }
     if(role==='PARTICIPANT'&&request.method()==='PUT'&&url.pathname==='/media/upload'&&request.headers()['x-upload-token']==='synthetic-proof-upload'){
      proofAttempts++;
      return proofAttempts===1?route.fulfill({status:503,json:{message:'Загрузка прервалась. Повторите отправку.'}})
       :route.fulfill({json:{proofUploadId:'00000000-0000-4000-8000-000000000001'}});
     }
     if(role==='PARTICIPANT'&&request.method()==='POST'&&url.pathname==='/external-achievements/me'){
      const submitted=JSON.parse(request.postData());
      assert.equal(submitted.year,2020);
      assert.equal(submitted.publish,true);
      assert.equal(submitted.evidenceUrl,externalFixture.evidenceUrl);
      assert.equal(submitted.proofUploadId,'00000000-0000-4000-8000-000000000001');
      submissionAttempts++;
      if(submissionAttempts===1)return route.fulfill({status:409,json:{code:'ACHIEVEMENT_SIMILAR',achievementId:'older-application',message:'Есть похожая заявка.',
       existing:{id:'older-application',event:'Похожий этап за пределами списка',eventDate:'2020-06-18T00:00:00Z',className:externalFixture.className}}});
      assert.equal(submitted.confirmSeparateEvent,true);
      assert.equal(submitted.eventDate,'2020-06-17');
      assert.equal(proofAttempts,2,'already uploaded proof is not uploaded again after a business conflict');
      return route.fulfill({status:201,json:{...externalFixture,...submitted}});
     }
     const seasonPath='/sport-achievements/classifications';
     if(role==='ADMIN'&&url.pathname.startsWith(seasonPath)){
      if(url.pathname===seasonPath+'/editions')return route.fulfill({json:classificationEdition?[classificationEdition]:[]});
      if(request.method()==='POST'&&url.pathname===seasonPath+'/preview'){
       const body=JSON.parse(request.postData());
       assert.deepEqual(body,{year:'2026',classId:klass.id,protocolUrl:seasonEdition.protocolUrl,
        entries:[{participantId:participant.id,place:1}]});
       classificationEdition={...seasonEdition};
       return route.fulfill({json:classificationEdition});
      }
      if(request.method()==='POST'&&url.pathname===seasonPath+'/season-edition/publish'){
       assert.deepEqual(JSON.parse(request.postData()),{confirmed:true,currentId:null});
       classificationEdition={...seasonEdition,publishedAt:stage.date};
       return route.fulfill({json:classificationEdition});
      }
      if(request.method()==='POST'&&url.pathname===seasonPath+'/season-edition/withdraw'){
       assert.deepEqual(JSON.parse(request.postData()),{reason:'Тестовая замена протокола'});
       classificationEdition={...classificationEdition,closedAt:stage.date};
       return route.fulfill({json:classificationEdition});
      }
     }
     if(role==='ADMIN'&&request.method()==='GET'&&url.pathname==='/admin/search'){
      return route.fulfill({json:{participants:[participant],cars:[],teams:[],stages:[],registrations:[]}});
     }
     if(role==='ADMIN'&&request.method()==='POST'&&url.pathname==='/sport-achievements/admin/recheck'){
      assert.deepEqual(JSON.parse(request.postData()),{});
      return route.fulfill({status:201,json:{wins:1,podiums:2,records:3,checkedAt:stage.date}});
     }
     if(role==='ADMIN'&&request.method()==='PATCH'&&url.pathname==='/admin/external-achievements/external-fixture/review'){
      const decision=JSON.parse(request.postData());
      assert.deepEqual(decision,{decision:'REJECTED',reason:'Уточнить протокол',revision:1});
      return route.fulfill({json:{...externalFixture,status:'REJECTED',rejectionReason:decision.reason,revision:2}});
     }
     if(role==='ADMIN'&&request.method()==='POST'&&url.pathname==='/participants/p1/cars'){
      dashboardCarWrites.push(JSON.parse(request.postData()||'{}'));
      return route.fulfill({json:{...car,id:'car63'}});
     }
     if(role==='ADMIN'&&request.method()==='GET'&&url.pathname==='/admin/profile-links')return route.fulfill({json:profileLinkRows});
     if(role==='ADMIN'&&request.method()==='PATCH'&&url.pathname==='/admin/profile-links/link-1'){
      const body=JSON.parse(request.postData()||'{}');
      if(body.decision!=='APPROVE')return route.fulfill({status:400,json:{message:'Unexpected decision'}});
      profileLinkRows=profileLinkRows.filter(item=>item.id!=='link-1');
      return route.fulfill({json:{success:true}});
     }
     if(!['GET','HEAD','OPTIONS'].includes(request.method())&&url.pathname!=='/auth/refresh'&&!(role==='ONBOARDING'&&request.method()==='POST'&&url.pathname==='/auth/profile/historical-candidates')){
      let source='unavailable';try{const frameUrl=new URL(request.frame().url());source=frameUrl.pathname+frameUrl.search}catch{/* keep diagnostics bounded */}blocked.push({method:request.method(),path:url.pathname,source,role,width});return route.abort('blockedbyclient');
     }
     if(url.pathname==='/seasons/public')return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({message:'Сезон не найден'})});
     if(['/participants/missing','/cars/missing','/stages/public/missing'].includes(url.pathname))return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({message:'Не найдено'})});
     if(['/participants/offline','/stages/public/offline'].includes(url.pathname)){
      if(!failuresSeen.has(url.pathname)){failuresSeen.add(url.pathname);return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Synthetic outage'})})}
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(url.pathname.startsWith('/participants/')?{...participant,id:'offline',cars:[],registrations:[]}:{...stage,id:'offline'})});
     }
     if(role==='PARTICIPANT'&&request.frame().url().includes('stageId=outage')&&url.pathname==='/stages/public'){
      // The API client now retries transient public GETs once. Keep two
      // consecutive fixture failures to verify the visible manual retry path.
      if(++registrationCalendarFailures<=2)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Synthetic calendar outage'})});
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{...stage,id:'outage'}])});
     }
     const frameUrl=new URL(request.frame().url()||base);
     const resumeFromEquipment=frameUrl.pathname==='/participant/configurations'&&frameUrl.searchParams.has('stageId');
     const registrationFlow=role==='PARTICIPANT'&&(frameUrl.pathname==='/participant/register'||resumeFromEquipment);
     const judgingFlow=role==='ADMIN'&&request.frame().url().includes('/admin/results');
     const data=judgingFlow&&url.pathname==='/registrations'?[{...registration,stageInspection:{status:'PASSED'}}]:judgingFlow&&url.pathname==='/results/admin/stage/stage1'?[]:registrationFlow&&url.pathname==='/registrations/me'?[]:registrationFlow&&url.pathname==='/auth/legal-consent'?{legalReady:true,version:'fixture',privacyAccepted:true,termsAccepted:true}:registrationFlow&&url.pathname==='/auth/protocol-consent'?{legalReady:true,version:'fixture',accepted:false}:dataFor(url,role);
     return route.fulfill({status:data===null?401:200,contentType:'application/json',body:JSON.stringify(data??{message:'Anonymous fixture'})});
    }
    // Images, fonts and third-party embeds must never contact a live service.
    
    return route.abort('blockedbyclient');
   });
   const page=await context.newPage();page.setDefaultTimeout(10000);
   // The competition-day fixtures must stay active when CI runs after the event.
   await page.clock.setFixedTime(new Date(stage.date));
   for(const route of routes){
    marketCatalogEmptyFixture=role===null&&route==='/market?fixture=empty-catalog';
    const errors=[],onError=error=>errors.push(error.message);page.on('pageerror',onError);
    const row={role:role??'PUBLIC',width,route,reducedMotion};
    const startedAt=Date.now();
    console.log('CANDIDATE_QA_START '+JSON.stringify(row));
    try{
     await page.goto(base+route,{waitUntil:'networkidle'});
     await page.locator('.usd-live,.public-site,.login-page,.participant-portal,.profile-match-page,.app-shell,.usd-offline-page').first().waitFor();
     await page.waitForTimeout(100);
     if(route.includes('/configurations')&&route.includes('&view=')){await page.getByRole('button',{name:route.startsWith('/participant')?'Состав и история':'Подробнее',exact:true}).click();await page.locator('.configuration-details-page .configuration-subpage-header').getByRole('heading',{level:1,name:/Соревновательная сборка/}).waitFor();row.configurationView='opened through UI'}
     if(route.includes('/configurations')&&route.includes('&edit=')){await page.getByRole('button',{name:'Редактировать',exact:true}).click();await page.locator('.configuration-editor-page').waitFor();row.configurationEditor='opened through UI; no saving'}
     Object.assign(row,await page.evaluate(()=>{
      const controls=[...document.querySelectorAll('input,select,textarea')].filter(e=>!['hidden','checkbox','radio','file'].includes(e.type)&&e.getBoundingClientRect().width>0);
      const heading=document.querySelector('main h1,.content h1,h1');
      return {heading:heading?.textContent??'',documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,smallControls:controls.filter(e=>parseFloat(getComputedStyle(e).fontSize)<16).map(e=>({tag:e.tagName,type:e.type,font:getComputedStyle(e).fontSize})),overflowing:[...document.body.querySelectorAll('*')].map(e=>({e,r:e.getBoundingClientRect()})).filter(({e,r})=>r.width>0&&(r.right>innerWidth+1||r.left< -1)&&!e.closest('.sidebar')&&getComputedStyle(e).position!=='fixed').slice(0,10).map(({e,r})=>({class:e.className,left:Math.round(r.left),right:Math.round(r.right),text:e.textContent?.slice(0,60)}))};
     }));
     if(role===null&&route==='/'){
      await page.locator('.p-home-main h1').waitFor({state:'visible'});
      assert.equal(await page.locator('.usd-home-boot-overlay').count(),0,'USD homepage must not be blocked by a global splash');
      assert.notEqual(await page.locator('.p-home-main').getAttribute('aria-busy'),'true','the main surface stays interactive while independent blocks load');
      row.sitewideHome='first screen visible without a global loading overlay';
      const podium=page.locator('[data-home-block="records"] .usd-record-podium');
      await podium.waitFor({state:'visible'});
      const expectedColumns=width<=680?2:3;
      assert.equal(Number(await podium.getAttribute('data-columns')),expectedColumns,
       'record carousel must show two cards on phones and three on wider screens');
      const currentSlide=page.locator('.usd-record-podium__grid[aria-hidden="false"]');
      assert.equal(await currentSlide.locator('.usd-record-podium__card').count(),expectedColumns,
       'each visible record slide must contain exactly the responsive number of cards');
      const columns=await currentSlide.evaluate(element=>getComputedStyle(element).gridTemplateColumns.split(' ').filter(Boolean).length);
      assert.equal(columns,expectedColumns,'record cards must be side by side, not stacked');
      assert.match(await page.locator('.usd-record-spotlight__meta strong').innerText(),/Тестовый Иван/,
       'champion must display public participant full name');
      assert.match(await currentSlide.locator('.usd-record-podium__holder').first().innerText(),/Тестовый Иван/,
       'smaller records must display public participant full name');
      const carouselControls=podium.getByRole('group',{name:'Листать рекорды'});
      const nextSlide=carouselControls.getByRole('button',{name:'Следующий слайд'});
      const previousSlide=carouselControls.getByRole('button',{name:'Предыдущий слайд'});
      await nextSlide.click();
      assert.match(await carouselControls.locator('span').innerText(),/^2 \/ /,'button advances records');
      await previousSlide.click();
      assert.match(await carouselControls.locator('span').innerText(),/^1 \/ /,'button returns to first records');
      const swipeViewport=podium.locator('.usd-record-viewport');
      await swipeViewport.dispatchEvent('pointerdown',{pointerId:11,pointerType:'touch',clientX:300,clientY:100,button:0});
      await swipeViewport.dispatchEvent('pointerup',{pointerId:11,pointerType:'touch',clientX:100,clientY:105,button:0});
      assert.match(await carouselControls.locator('span').innerText(),/^2 \/ /,'swipe advances the record carousel');
      assert.equal(await page.locator('.usd-record-podium__grid[aria-hidden="false"] .usd-record-podium__card').count(),expectedColumns,
       'swiped carousel page must preserve responsive grid');
      await swipeViewport.focus();
      await page.keyboard.press('ArrowLeft');
      assert.match(await carouselControls.locator('span').innerText(),/^1 \/ /,'keyboard goes to previous records');
      row.recordPodium='hero + '+expectedColumns+' visible cards; participant name, swipe and keyboard navigation';

     }
     if(role===null&&['/','/news','/news/news-image-fixture'].includes(route)){
      const article=route==='/news/news-image-fixture';
      const selector=article?'.p-article > img.p-article-cover':route==='/'?'.u-home-news .p-news-card .p-news-media > img.p-news-cover':'.p-news-card .p-news-media > img.p-news-cover';
      // Below-the-fold cards request their images when the reader scrolls to them.
      await page.locator(selector).first().scrollIntoViewIfNeeded();
      await page.waitForFunction(query=>{
       const image=document.querySelector(query);
       return image instanceof HTMLImageElement&&image.complete&&image.naturalWidth>0;
      },selector);
      const image=await page.locator(selector).first().evaluate(img=>{
       const rect=img.getBoundingClientRect(),style=getComputedStyle(img),frame=img.parentElement.getBoundingClientRect();
       return {naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,
        width:rect.width,height:rect.height,fit:style.objectFit,
        frameWidth:frame.width,frameHeight:frame.height};
      });
      assert.equal(image.fit,'contain','news posters must never be cropped in previews or articles');
      assert.ok(Math.abs(image.width/image.height-image.naturalWidth/image.naturalHeight)<.03,
       'news image must preserve source aspect ratio: '+JSON.stringify(image));
      if(article){
       assert.ok(image.width<=761&&image.height<=521,
        'full article image must be bounded smaller than the article width: '+JSON.stringify(image));
      }else{
       assert.ok(Math.abs(image.width-image.frameWidth)<=2,
        'mobile/desktop news photo must use full available card width: '+JSON.stringify(image));
       assert.ok(Math.abs(image.height-image.frameHeight)<=2,
        'news card media must grow to the entire photo instead of cropping its bottom: '+JSON.stringify(image));
       assert.ok(image.naturalHeight>image.naturalWidth,
        'this is a portrait fixture, otherwise this check cannot reproduce the bug');
      }
      row.newsPhotoFit=article?'article dimensions bounded with natural aspect':'home/list preview contains full image';
     }
     if(role===null&&route==='/teams'){
      // The approved public directory opens on the catalog tab. The season
      // comparison is intentionally lazy-mounted on its own accessible tab.
      const tabs=page.getByRole('group',{name:'Раздел команд'});
      const catalogTab=tabs.getByRole('button',{name:'Каталог команд'});
      const resultsTab=tabs.getByRole('button',{name:'Результаты по этапам и сезонам'});
      const directory=page.locator('.team-public-directory');
      const comparison=page.locator('.team-standings');
      await catalogTab.waitFor({state:'visible'});
      assert.equal(await catalogTab.getAttribute('aria-pressed'),'true',
       'public teams first shows a compact, searchable directory');
      await directory.locator('.p-team-card').first().waitFor({state:'visible'});
      assert.equal(await directory.locator('.p-team-card').count(),1,
       'catalog must render the real team before switching tabs');
      assert.equal(await comparison.count(),0,'do not render standings behind the catalog');
      await resultsTab.click();
      assert.equal(await resultsTab.getAttribute('aria-pressed'),'true',
       'the chosen results tab must be announced to assistive technologies');
      await comparison.getByRole('button',{name:/Показать выступления · USD Team/}).waitFor({state:'visible'});
      assert.equal(await comparison.getByRole('radio',{name:'Сезон'}).isChecked(),true,
       'team comparison opens on the latest published season');
      assert.equal(await comparison.locator('.team-standings-list>li').count(),1,
       'team comparison lists actual teams, not points/fictional ranks');
      await comparison.getByRole('button',{name:/Показать выступления · USD Team/}).click();
      assert.equal(await comparison.locator('.team-standings-performances>li').count(),2,
       'expanded team comparison retains the original class protocol rows');
      assert.equal(await comparison.locator('.team-standings-performances a[href^="/participants/"]').count(),2,
       'both performances link to the original athlete');
      assert.equal(await comparison.locator('.team-standings-performances a[href^="/results?stageId="]').count(),2,
       'each result links to its primary stage protocol');
      assert.match(await comparison.innerText(),/30,?\.500|30\.500/,'MPS values remain distinct from dB values');
      await comparison.getByRole('radio',{name:'Этап'}).check();
      await comparison.locator('select[aria-label="Выберите этап"]').waitFor();
      await comparison.getByRole('button',{name:/Показать выступления · USD Team/}).waitFor();
      await catalogTab.click();
      assert.equal(await catalogTab.getAttribute('aria-pressed'),'true',
       'returning to catalog switches the selected tab back');
      await directory.locator('.p-team-card').first().waitFor({state:'visible'});
      assert.equal(await comparison.count(),0,'results should unmount when returning to catalog');
      row.teamComparison='compact directory -> live season/stage results -> catalog; original protocol drilldown and no points';
     }
     if(role===null&&(route==='/cars/car1'||route==='/participants/p1')){
      const carPhoto=route==='/cars/car1';
      const photo=page.locator(carPhoto?'.passport-car-photo':'.ath-profile-avatar');
      await photo.waitFor({state:'visible'});
      const src=await photo.getAttribute('src');
      assert.ok(src,'fixture with photo must render an image, not the placeholder');
      const resolved=new URL(src,base);
      assert.equal(resolved.pathname,carPhoto?'/media/public-file/CAR_PHOTO/car1':'/media/public-file/PARTICIPANT_PHOTO/p1',
       'public pages must use privacy-checked media API, never private object storage');
      assert.match(resolved.searchParams.get('v')??'',/^[a-f0-9]{8}$/,'replaced photos must invalidate browser image caches');
      assert.ok(!src.includes('private-object-store.invalid'));
      row.publicPhoto='protected proxy and versioned image URL';
     }
     if(role===null&&['/stages','/records','/rules','/privacy','/teams','/participants'].includes(route)){
      const pageHeading=page.locator('.public-page-heading');
      await pageHeading.waitFor({state:'visible'});
      assert.equal(await pageHeading.locator('h1').count(),1,'shared premium page title on every public inner route');
      assert.equal(await pageHeading.locator('.public-page-kicker').count(),1,'shared official site kicker');
      const tone=await pageHeading.locator('h1').evaluate(el=>getComputedStyle(el).color);
      assert.equal(tone,'rgb(247, 248, 250)','public inner heading stays light on dark graphite');
      row.sitewideInnerPages='shared graphite header and CMS body';
     }
     if(role==='PARTICIPANT'&&route.startsWith('/participant?tab=profile')){
      const selector=page.locator('.participant-profile-nav');
      await selector.waitFor({state:'visible'});
      const profileSections=await selector.locator('a').evaluateAll(elements=>elements.map(link=>
       new URL(link.href).searchParams.get('section')).sort());
      assert.deepEqual(profileSections,['achievements','consents','notifications','personal','security','sessions'],
       'existing profile sections and sporting achievements each have a separate destination');
      const currentSection=new URL('https://usd.test'+route).searchParams.get('section')||'personal';
      assert.equal(await selector.locator('[aria-current="page"]').count(),1);
      assert.ok((await selector.locator('[aria-current="page"]').getAttribute('href')).endsWith('section='+currentSection));
      if(currentSection==='personal')assert.equal(await page.locator('.participant-account-security').count(),0);
      if(currentSection==='security'){
       await page.getByRole('heading',{name:'Безопасность аккаунта'}).waitFor();
       assert.equal(await page.locator('.account-security-sessions').count(),0);
      }
      if(currentSection==='sessions'){
       await page.locator('#account-security-heading').getByText('Сеансы входа',{exact:true}).waitFor();
       assert.equal(await page.locator('#account-current-password').count(),0);
      }
      if(currentSection==='consents'){
       assert.equal(await page.locator('section[aria-label="Отдельное согласие на публикацию официального протокола"]').count(),1);
       assert.equal(await page.locator('.newsletter-settings input[type="checkbox"]').count(),1,'newsletter consent is managed separately on this page');
       assert.equal(await page.locator('a[href="/documents/photoProfileConsent"]').count(),1);
      }
      if(currentSection==='personal')assert.equal(await page.locator('section[aria-label="Отдельное согласие на публикацию официального протокола"]').count(),0);
      if(currentSection==='notifications')assert.equal(await page.locator('.newsletter-settings').count(),0,'PUSH settings must not duplicate marketing consent');
      row.profileSections='separate personal, consents, credentials, devices, achievements and notification screens';
     }
     if(role==='PARTICIPANT'&&route==='/participant?tab=profile'){
      const surface=await page.locator('.participant-portal.usd-member').evaluate(el=>getComputedStyle(el).backgroundColor);
      assert.equal(surface,'rgb(13, 19, 27)','member account must not fall back to the legacy near-black canvas');
      row.sitewideMember='graphite account and consistent form design';
     }
     if(role==='ADMIN'&&route==='/admin/assistant'){
      await page.getByRole('heading',{name:'Страница не найдена',exact:true}).waitFor();
      assert.equal(await page.locator('.assistant-chat').count(),0,'retired assistant must not render');
      assert.equal(await page.getByText('Ассистент USD',{exact:true}).count(),0,'retired assistant must not be in navigation');
      row.retiredAssistant='old URL has no assistant or navigation entry';
     }
     if(role==='ADMIN'&&route==='/admin/market?tab=settings'){
      await page.getByRole('button',{name:'К управлению магазином'}).waitFor();
      const pause=page.getByRole('checkbox',{name:/Принудительно закрыть витрину/});
      const provider=page.getByRole('combobox',{name:/Провайдер онлайн-оплаты/});
      const marketTitle=page.getByRole('textbox',{name:'Заголовок витрины'});
      const reserveTime=page.getByRole('spinbutton',{name:'Срок резерва, минут'});
      const readiness=page.getByRole('region',{name:'Готовность к продажам',exact:true});
      await readiness.getByText('Рабочие продажи не запущены',{exact:true}).waitFor();
      await readiness.getByText('Провайдер не выбран',{exact:true}).waitFor();
      await readiness.getByText('Упаковка не настроена',{exact:true}).waitFor();
      await provider.selectOption('YOOKASSA');
      await pause.check();
      await marketTitle.fill('Тестовая коллекция USD');
      await reserveTime.fill('25');
      await readiness.getByText('Провайдер не выбран',{exact:true}).waitFor();
      assert.equal(await readiness.getByText('ЮKassa выбрана в настройках',{exact:true}).count(),0,'unsaved selection is not readiness');
      await page.getByRole('button',{name:'Сохранить изменения',exact:true}).click();
      await page.getByRole('status').filter({hasText:'Сохранено'}).waitFor();
      await page.reload({waitUntil:'domcontentloaded'});
      await pause.waitFor();
      assert.equal(await pause.isChecked(),true);
      assert.equal(await provider.inputValue(),'YOOKASSA');
      assert.equal(await marketTitle.inputValue(),'Тестовая коллекция USD');
      assert.equal(await reserveTime.inputValue(),'25');
      await readiness.getByText('ЮKassa выбрана в настройках',{exact:true}).waitFor();
      await readiness.getByText('Рабочие продажи не запущены',{exact:true}).waitFor();
      await readiness.getByText('Принудительная пауза сохранена',{exact:true}).waitFor();
      const eventPickup=page.getByRole('group',{name:'Получение мерча на этапе'});
      const switchPickup=eventPickup.getByRole('checkbox',{name:/Предлагать выдачу на этапе/});
      const stagePicker=eventPickup.getByRole('combobox',{name:'Этап выдачи',exact:true});
      const warehousePicker=eventPickup.getByRole('combobox',{name:'Точка выдачи',exact:true});
      const save=page.getByRole('button',{name:'Сохранить изменения',exact:true});
      await switchPickup.check();
      await stagePicker.selectOption(stage.id);
      await warehousePicker.selectOption('pickup-fixture');
      await eventPickup.getByRole('button',{name:'Добавить этап',exact:true}).click();
      const secondStage=eventPickup.getByRole('combobox',{name:'Этап выдачи № 2',exact:true});
      const secondWarehouse=eventPickup.getByRole('combobox',{name:'Точка выдачи № 2',exact:true});
      assert.equal(await secondStage.locator('option[value="'+stage.id+'"]').count(),0);
      await secondStage.selectOption('second-stage');
      await secondWarehouse.selectOption('second-point');
      await save.click();
      await page.getByRole('status').filter({hasText:'Сохранено'}).waitFor();
      assert.deepEqual(storefrontFixture.eventPickups,[
       {stageId:stage.id,warehouseId:'pickup-fixture'},{stageId:'second-stage',warehouseId:'second-point'},
      ]);
      await page.reload({waitUntil:'domcontentloaded'});
      await warehousePicker.getByRole('option',{name:'Точка выдачи USD',exact:true}).waitFor({state:'attached'});
      assert.equal(await stagePicker.inputValue(),stage.id);
      assert.equal(await warehousePicker.inputValue(),'pickup-fixture');
      assert.equal(await secondStage.inputValue(),'second-stage');
      assert.equal(await secondWarehouse.inputValue(),'second-point');
      await eventPickup.getByText('Пермь · 1 мая 2027 г.',{exact:true}).waitFor();
      await switchPickup.uncheck();
      await save.click();
      await page.getByRole('status').filter({hasText:'Сохранено'}).waitFor();
      assert.deepEqual(storefrontFixture.eventPickups,[]);
      row.marketPause='dedicated settings, pause and provider persisted; two event pickup assignments saved, reopened and switched off';
      const delivery=page.getByRole('group',{name:'Доставка в пункт выдачи',exact:true});
      await delivery.getByText('Приём заказов на доставку выключен.',{exact:false}).waitFor();
      await delivery.getByRole('button',{name:'Настроить отправление'}).click();
      await delivery.getByLabel(/Код города отправления/).fill('270');
      await delivery.getByLabel(/Код тарифа СДЭК для ПВЗ/).fill('136');
      await delivery.getByRole('checkbox',{name:/Подготовить учебный пункт/}).check();
      await delivery.getByLabel('Код города учебного ПВЗ',{exact:true}).fill('44');
      await delivery.getByLabel('Код учебного ПВЗ',{exact:true}).fill('PVZ-44');
      await delivery.getByLabel('Артикул из каталога').fill('MERCH-M');
      await delivery.getByLabel('Вес с упаковкой, г').fill('650');
      await delivery.getByLabel('Длина, см').fill('30');
      await delivery.getByLabel('Ширина, см').fill('20');
      await delivery.getByLabel('Высота, см').fill('10');
      await save.click();
      await page.getByRole('status').filter({hasText:'Сохранено'}).waitFor();
      assert.deepEqual(storefrontFixture.deliverySetup,{originCityCode:270,cdekTariffCode:136,cdekEduPoint:{cityCode:44,pointCode:'PVZ-44'},packages:[{skuCode:'MERCH-M',weightGrams:650,lengthCm:30,widthCm:20,heightCm:10}]});
      await page.reload({waitUntil:'domcontentloaded'});
      await delivery.getByLabel('Артикул из каталога').waitFor();
      assert.equal(await delivery.getByLabel('Артикул из каталога').inputValue(),'MERCH-M');
      assert.equal(await delivery.getByLabel(/Код тарифа СДЭК для ПВЗ/).inputValue(),'136');
      assert.equal(await delivery.getByLabel('Код учебного ПВЗ',{exact:true}).inputValue(),'PVZ-44');
      assert.equal(await delivery.getByLabel('Вес с упаковкой, г').inputValue(),'650');
      await readiness.getByText('Упаковка сохранена: 1 артикул',{exact:true}).waitFor();
      await readiness.getByText('Доставка недоступна покупателям',{exact:true}).waitFor();
      await readiness.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
      await readiness.screenshot({path:path.join(output,`MARKET-READINESS-${width}.png`)});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,'package editor must stay inside the viewport');
      await delivery.getByRole('button',{name:'Очистить настройки доставки'}).click();
      await save.click();
      await page.getByRole('status').filter({hasText:'Сохранено'}).waitFor();
      assert.equal(storefrontFixture.deliverySetup,null);
      await readiness.getByText('Упаковка не настроена',{exact:true}).waitFor();
      row.marketReadiness='saved configuration and launch blockers stay separate before and after reload';
      row.marketDeliverySettings='disabled checkout, saves and reloads package data, then clears the draft';

     }
     if(role==='ADMIN'&&route.startsWith('/admin/site-settings')){
      const journey=page.locator('.usd-editor-section-nav');
      await journey.waitFor({state:'visible'});
      assert.deepEqual(await journey.locator('button strong').allTextContents(),
       ['Бренд','Заглушки','Главная','Функции сайта','Меню','Трансляция','LIVE','Контакты','SEO','Документы','Регистрация','USD Market','Подвал'],
       'existing independent CMS screens and Market are discoverable');
      const expected=new URL('https://usd.test'+route).searchParams.get('section')||'branding';
      if(expected==='featureControls'){
       const card=page.locator('.usd-feature-publishing-card').filter({has:page.getByRole('checkbox',{name:/Калькуляторы/})});
       const opener=card.getByRole('link',{name:/Открыть на сайте/});
       assert.equal(await opener.count(),0,'preview is not advertised before saving');
       await card.getByRole('checkbox',{name:/Калькуляторы/}).check();
       await card.getByText('Будет открыт после сохранения',{exact:true}).waitFor();
       assert.equal(await opener.count(),0);
       await page.getByRole('button',{name:'Сохранить изменения',exact:true}).click();
       await opener.waitFor();
       assert.equal(await opener.getAttribute('href'),'/tools');
       await card.getByText('Доступен по ссылке, не в шапке',{exact:true}).waitFor();
       await card.getByRole('checkbox',{name:/Калькуляторы/}).uncheck();
       await page.getByRole('button',{name:'Сохранить изменения',exact:true}).click();
       await card.getByText('Посетители не видят раздел',{exact:true}).waitFor();
      }

      const selected=journey.locator('[aria-current="step"]');
      assert.equal(await selected.count(),1,'only current CMS screen is selected');
      if(expected==='homepage'){
       assert.equal(await page.locator('.usd-home-step-nav button').count(),3,'home editor has three short step pages');
       const step=new URL('https://usd.test'+route).searchParams.get('step')||'hero';
       const title=await page.locator('.usd-home-step-nav [aria-current="step"]').innerText();
       assert.ok(title.includes(({hero:'Первый экран',copy:'Тексты и карточки',blocks:'Блоки и LIVE'})[step]),'homepage displays correct step');
       if(step==='hero'){
        assert.equal(await page.locator('.homepage-hero-upload').count(),1);
        assert.equal(await page.locator('.block-sort-list').count(),0);
       }
       if(step==='copy'){
        assert.equal(await page.locator('.homepage-hero-upload').count(),0);
        assert.equal(await page.locator('.block-sort-list').count(),0);
       }
       if(step==='blocks')assert.equal(await page.locator('.block-sort-list').count(),1);
      }
      if(expected==='featureControls'){
       assert.equal(await selected.locator('strong').innerText(),'Функции сайта');
       const tools=page.getByRole('checkbox',{name:/Калькуляторы/});
       const market=page.getByRole('checkbox',{name:/USD Market/});
       assert.equal(await tools.isChecked(),false);
       assert.equal(await market.isChecked(),true);
       await tools.check();
       await page.getByRole('button',{name:'Сохранить изменения',exact:true}).click();
       await page.getByText('Сохранено',{exact:true}).waitFor();
       await page.reload({waitUntil:'domcontentloaded'});
       await tools.waitFor();
       assert.equal(await tools.isChecked(),true);
       assert.equal(await market.isChecked(),true);
       await tools.uncheck();
       await page.getByRole('button',{name:'Сохранить изменения',exact:true}).click();
       await page.getByText('Сохранено',{exact:true}).waitFor();
       row.featureControls='calculator switch stays set after reopening and can be restored independently of Market';
      }
      if(expected==='market'){
       assert.equal(await selected.locator('strong').innerText(),'USD Market');
       assert.equal(await page.getByRole('textbox',{name:'Заголовок витрины'}).count(),0,'avoid duplicate store settings');
       await page.getByRole('button',{name:'Открыть настройки магазина',exact:true}).click();
       await page.waitForURL(url=>url.pathname==='/admin/market'&&url.searchParams.get('tab')==='settings');
       await page.getByRole('textbox',{name:'Заголовок витрины'}).waitFor();
       row.marketCms='old settings section opens the dedicated Market settings';
      }
      if(route==='/admin/site-settings'){
       await journey.getByRole('button',{name:/Главная/}).click();
       await page.locator('.usd-home-step-nav').waitFor({state:'visible'});
       const editor=page.getByLabel('Заголовок',{exact:true});
       await editor.fill('Тест черновика USD');
       await page.getByText('Есть несохранённые изменения',{exact:true}).waitFor();
       await page.locator('.usd-home-step-nav').getByRole('button',{name:/Тексты и карточки/}).click();
       assert.equal(await page.locator('.homepage-hero-upload').count(),0);
       await page.locator('.usd-home-step-nav').getByRole('button',{name:/Первый экран/}).click();
       assert.equal(await page.getByLabel('Заголовок',{exact:true}).inputValue(),'Тест черновика USD','unsaved CMS edits survive screen transitions');
       assert.equal(await page.getByRole('button',{name:/Сохранить изменения/}).isEnabled(),true,'user can explicitly publish edits');
       row.cmsDraft='three-step CMS navigation keeps unsaved work and surfaces save action';
      }
      row.cmsJourney='independent settings including Market, 3 homepage steps and saved-state overview';
     }
     if(role==='ADMIN'&&route==='/admin/vehicle-catalog'){
      const summary=page.locator('.vehicle-catalog-summary');
      await summary.waitFor({state:'visible'});
      await summary.getByText('308',{exact:true}).waitFor();
      await summary.getByText('4347',{exact:true}).waitFor();
      const brands=page.locator('.vehicle-catalog-brand-list .catalog-manage-row');
      const models=page.locator('.vehicle-catalog-model-list .catalog-manage-row');
      assert.equal(await brands.count(),308,'all seed makes are accessible');
      assert.equal(await models.count(),20,'large model directory is paginated instead of rendering all 4,347 rows');
      const first=brands.first();
      await first.getByRole('button',{name:'Редактировать'}).click();
      await first.getByLabel('Название марки').fill('QA only — unsaved');
      await first.getByRole('button',{name:'Отмена'}).click();
      assert.equal(await first.getByLabel('Название марки').count(),0,'editing never saves without confirmation');
      const bulk=page.locator('.vehicle-catalog-bulk');
      await bulk.getByRole('button',{name:/Включить все марки и модели/}).click();
      await bulk.getByRole('group').getByText(/Подтвердить включение/).waitFor();
      await bulk.getByRole('button',{name:'Отмена'}).click();
      row.vehicleCatalog='308 makes and 4,347 models; pagination, inline edit/cancel, scoped bulk confirmation';
     }
     if(role==='ADMIN'&&route==='/admin/email-templates'){
      const journal=page.locator('#mail-journal');
      await journal.getByText('fixture@example.test').waitFor({state:'visible'});
      const search=journal.getByRole('searchbox',{name:'Поиск по журналу писем'});
      await search.fill('неизвестный адрес');
      await journal.getByText(/По запросу ничего не найдено среди загруженных писем/).waitFor({state:'visible'});
      await journal.getByRole('button',{name:'Очистить поиск'}).click();
      assert.equal(await search.inputValue(),'');
      await journal.getByText('fixture@example.test').waitFor({state:'visible'});
      row.mailJournal='read-only provider acceptance, local search, clear without data loss';
     }
     if(role==='ADMIN'&&route==='/admin/notifications'){
      const nav=page.getByRole('navigation',{name:'Разделы PUSH-уведомлений'});
      await nav.waitFor({state:'visible'});
      const editor=page.locator('#push-templates');
      await editor.getByRole('heading',{name:'Шаблоны автоматических PUSH'}).waitFor();
      const title=editor.getByRole('textbox',{name:/Заголовок/}).first();
      const old=await title.inputValue();
      await title.fill('Новый тестовый заголовок');
      await editor.getByText('Несохранённые изменения').waitFor();
      assert.equal(await editor.getByRole('button',{name:'Обновить'}).isDisabled(),true,'refresh cannot discard unsaved text');
      await editor.getByRole('button',{name:'Отменить изменения шаблонов'}).click();
      assert.equal(await title.inputValue(),old,'discard restores server snapshot without writing');
      row.pushTemplates='pending changes warning, explicit discard, no accidental broadcast';
     }
     if(role==='ADMIN'&&route==='/admin/news'){
      const drawer=page.locator('.news-workbench-toolbar .usd-filter-drawer');
      assert.equal(await drawer.getAttribute('open'),null,'news filters are compact by default');
      await drawer.locator('summary').click();
      const filter=page.getByRole('combobox',{name:'Статус публикации новости'});
      await filter.selectOption('draft');
      await page.getByText('По выбранным фильтрам новости не найдены.').waitFor({state:'visible'});
      await page.getByRole('button',{name:'Показать все новости'}).click();
      assert.equal(await filter.inputValue(),'all');
      const search=page.getByRole('searchbox',{name:'Поиск новостей'});
      await search.fill('нет такой новости');
      await page.getByRole('button',{name:'Сбросить фильтры новостей'}).click();
      assert.equal(await search.inputValue(),'');
      row.newsFilters='draft/published filter, search, reset; no publication changes';
      const create=page.getByRole('button',{name:'Создать новость',exact:true});
      await create.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await create.click();
      await page.getByRole('combobox',{name:'Раздел публикации'}).selectOption('wiki');
      await page.getByRole('textbox',{name:'Имя автора для сайта'}).fill('Редакция USD');
      await page.getByRole('button',{name:'Добавить источник'}).click();
      await page.getByRole('textbox',{name:'HTTPS-ссылка 2'}).waitFor();
      assert.equal(await page.getByRole('checkbox',{name:'Опубликована на сайте'}).isChecked(),false);
      row.wikiEditor='existing editor, Wiki topic, byline, source fields and private draft by default';
     }
     if(role==='ADMIN'&&route==='/admin/partners'){
      const drawer=page.locator('.partner-workbench-toolbar .usd-filter-drawer');
      assert.equal(await drawer.getAttribute('open'),null,'partner filters are compact by default');
      await drawer.locator('summary').click();
      const visibility=page.getByRole('combobox',{name:'Видимость партнёров'});
      await visibility.selectOption('hidden');
      await page.getByText('Скрытый тестовый').waitFor({state:'visible'});
      assert.equal(await page.locator('.data-table tbody tr').count(),1);
      await page.getByRole('button',{name:'Сбросить фильтры партнёров'}).click();
      assert.equal(await visibility.inputValue(),'all');
      row.partnerFilters='hidden/published partner filtering without write';
      await page.getByRole('link',{name:'Студии USD Pro',exact:true}).click();
      const reviews=page.getByRole('region',{name:'Заявки студий USD Pro',exact:true});
      await reviews.getByRole('button',{name:'Подтвердить и опубликовать',exact:true}).click();
      await reviews.getByRole('textbox',{name:'Комментарий для студии'}).fill('Тестовая проверка контакта.');
      await reviews.getByRole('button',{name:'Сохранить решение'}).click();
      await reviews.getByText('Заявка подтверждена. Кабинет доступен владельцу, карточка опубликована в USD Pro, если каталог включён.',{exact:true}).waitFor();
     }
     if(role==='ADMIN'&&['/admin/stages','/admin/participants','/admin/cars'].includes(route)){
      const table=page.locator('.usd-universal-table').first();
      await table.waitFor({state:'visible'});
      if(route!=='/admin/cars'){
       const sort=page.getByRole('combobox',{name:'Сортировка записей'}).first();
       const column=await sort.locator('option:not([value=""])').first().getAttribute('value');
       assert.ok(column,'resource lists expose at least one sortable column');
       await sort.selectOption(column);
       assert.equal(await table.locator('th[aria-sort="ascending"]').count(),1,'one active ascending sort header');
       await page.getByRole('button',{name:'Изменить порядок сортировки'}).first().click();
       assert.equal(await table.locator('th[aria-sort="descending"]').count(),1,'sort direction is reversible');
      }
      if(width<=760){
       const card=table.locator('tbody tr').first();
       await card.waitFor({state:'visible'});
       const responsive=await table.evaluate(element=>{
        const table=element.getBoundingClientRect();
        const card=element.tBodies[0]?.rows[0]?.getBoundingClientRect();
        return {display:getComputedStyle(element).display,cardDisplay:element.tBodies[0]?.rows[0]?getComputedStyle(element.tBodies[0].rows[0]).display:'',right:table.right,cardRight:card?.right,width:innerWidth,scrollWidth:element.scrollWidth,clientWidth:element.clientWidth};
       });
       assert.equal(responsive.display,'block','resource table must become a mobile card list');
       assert.equal(responsive.cardDisplay,'grid','mobile list record must be a readable card');
       assert.ok(responsive.right<=width+2&&responsive.cardRight<=width+2,'resource cards stay inside phone width '+JSON.stringify(responsive));
       row.universalTable='shared responsive cards, keyboard-sortable resource list';
      }else row.universalTable='resource sort columns and direction available on desktop';
     }
     if(role==='ADMIN'&&width<=760&&['/admin/registrations','/admin/inspections','/admin/results'].includes(route.split('?')[0])&&await page.locator('.stage-picker').count()){
      const stageDrawer=page.locator('.event-ops-stage-drawer');const wasClosed=await stageDrawer.count()&&await stageDrawer.getAttribute('open')===null;
      if(wasClosed)await stageDrawer.locator('summary').first().click();
      const stageLayout=await page.locator('.stage-picker').evaluate(element=>{
       const stage=element.querySelector(':scope > label')?.getBoundingClientRect();
       const filters=element.querySelector(':scope > label:nth-of-type(2),:scope > .usd-filter-drawer')?.getBoundingClientRect();
       const outer=element.getBoundingClientRect();
       return {stageWidth:stage?.width,stageTop:stage?.top,filtersTop:filters?.top,outerWidth:outer.width};
      });
      assert.ok(stageLayout.stageWidth>=stageLayout.outerWidth-32&&stageLayout.stageTop<=stageLayout.filtersTop,
       'stage selection must be full width and above optional filters on phones '+JSON.stringify(stageLayout));
      row.stagePicker='full-width selector inside optional collapsed stage controls';
      row.stageSelects=await verifySelectTextSpace(page);if(wasClosed)await stageDrawer.locator('summary').first().click();
     }
     if(role==='ADMIN'&&route==='/admin/components'){
      const categoryPicker=page.getByRole('combobox',{name:'Категория оборудования'});
      assert.ok(await categoryPicker.isVisible(),'category selection is available at every width');
      await categoryPicker.selectOption('SUBWOOFER');
      assert.equal(await categoryPicker.inputValue(),'SUBWOOFER');
      const brands=page.locator('.catalog-two-column .panel').first().locator('.catalog-manage-row');
      assert.equal(await brands.count(),2,'component catalog includes enabled and disabled brands');
      const first=brands.first();
      await first.getByRole('button',{name:'Редактировать'}).click();
      await first.getByLabel('Название марки').fill('Fixture edit — unsaved');
      await first.getByRole('button',{name:'Отмена'}).click();
      assert.equal(await first.getByLabel('Название марки').count(),0);
      const consentCatalog=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await consentCatalog.isVisible())await consentCatalog.click();
      const modelPane=page.getByRole('navigation',{name:'Разделы справочника'}).getByRole('button',{name:'Модели',exact:true});
      if(await modelPane.isVisible())await modelPane.click();
      const modelLine=page.locator('.catalog-models-pane .catalog-manage-row').first();
      await modelLine.getByRole('button',{name:'Редактировать',exact:true}).click();
      await modelLine.getByText('Публичные характеристики и источник',{exact:true}).click();
      await modelLine.getByRole('textbox',{name:'Ссылка на источник',exact:true}).fill('https://manufacturer.example/fixture');
      await modelLine.getByRole('textbox',{name:'Характеристики',exact:true}).fill('Размер: 12 дюймов');
      await modelLine.getByRole('button',{name:'Отмена',exact:true}).click();
      assert.equal(await page.locator('.public-equipment-evidence-editor').count(),0,'evidence editor closes without committing changes');

      const workspace=page.getByRole('group',{name:'Рабочие вкладки каталога'});
      assert.equal(await workspace.getByRole('button',{name:'Каталог',exact:true}).getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.catalog-import-panel').count(),0,'CSV import is not mixed into the catalog list');
      await workspace.getByRole('button',{name:'Управление',exact:true}).click();
      const bulk=page.locator('.catalog-bulk-panel');
      await bulk.getByRole('button',{name:/Включить все в категории/}).click();
      await bulk.getByRole('group',{name:'Подтверждение массового включения'}).getByText(/включить 1 марок и 1 моделей/).waitFor();
      await bulk.getByRole('button',{name:'Отмена'}).click();
      assert.equal(await page.locator('.catalog-merge').count(),1,'brand merging has its own workspace');
      await workspace.getByRole('button',{name:'Импорт CSV',exact:true}).click();
      assert.equal(await page.locator('.catalog-bulk-panel').count(),0,'destructive bulk management is hidden on import');
      assert.equal(await page.getByRole('button',{name:/Подготовить базовый каталог USD/}).count(),1,'official 3388-model seed is available without manual CSV download');
      await workspace.getByRole('button',{name:'Каталог',exact:true}).click();
      assert.equal(await page.locator('.catalog-two-column').count(),1,'browse list returns with category choice intact');
      const catalogSearch=page.getByRole('textbox',{name:'Поиск по брендам и моделям'});
      await catalogSearch.fill('Случайная несуществующая марка USD');
      await page.getByRole('button',{name:'Сбросить фильтры комплектующих'}).click();
      assert.equal(await catalogSearch.inputValue(),'','catalog reset must clear search');
      row.componentCatalog='browse/management/CSV workspaces, resettable filters, seed and bulk confirmation without writes';
     }
     if(route==='/offline-event'){
      await page.getByRole('heading',{name:'День соревнований'}).waitFor();
      await page.getByRole('heading',{name:'Пакет ещё не подготовлен'}).waitFor();
      assert.equal(await page.getByRole('heading',{name:'Регистрации и осмотр'}).count(),0,'no personal roster renders before vault unlock');
      row.offlineDesk='locked offline desk exposes no participant data';
     }
     if(role==='ADMIN'&&route.startsWith('/admin/event-day')){
      const desk=page.locator('.event-day-page');
      await desk.getByRole('heading',{name:'Рабочая площадка'}).waitFor();
      await desk.getByRole('heading',{name:'Активные'}).waitFor();
      await desk.locator('.event-day-person').first().waitFor({state:'visible'});
      assert.equal(await desk.locator('.event-day-person').count(),1,'one active registration renders without scrolling table');
      if(width<=760){
       assert.equal(await desk.locator('.event-day-overview').isVisible(),false,'duplicate mobile status cards are hidden');
       assert.equal(await desk.locator('.event-day-filter-count:visible').count(),6,'six mobile roster filters show live counts');
       const labels=await desk.locator('.event-day-filter-tabs button').evaluateAll(nodes=>nodes.map(el=>({
        text:el.innerText.replace(/\s+/g,' ').trim(),content:el.textContent.replace(/\s+/g,' ').trim(),name:el.getAttribute('aria-label'),
       })));
       for(const filter of labels){
        assert.equal(filter.name,filter.text,'mobile status name matches visible count');
        assert.equal(filter.name,filter.content,'count is separated from label in DOM text');
       }
       const bounds=await desk.locator('.usd-stage-control header>strong').evaluate(el=>{
        const original=el.textContent;
        try{
         el.textContent='12 / 248';
         const range=document.createRange();range.selectNodeContents(el);
         const text=range.getBoundingClientRect(),cell=el.getBoundingClientRect(),panel=el.closest('section').getBoundingClientRect();
         return [cell,panel].every(box=>text.left>=box.left-1&&text.right<=box.right+1);
        }finally{el.textContent=original}
       });
       assert.ok(bounds,'stage counter must fit its cell and stay inside the progress panel');
       const jump=desk.getByRole('button',{name:/К списку участников/});
       await jump.waitFor({state:'visible'});
       await jump.click();
       const mobileSearch=desk.getByRole('searchbox',{name:'Поиск участника в день соревнований'});
       await mobileSearch.fill('несуществующий номер');
       const clear=desk.getByRole('button',{name:'Очистить поиск'});
       const clearSize=await clear.boundingBox();
       assert.ok(clearSize&&clearSize.width>=43&&clearSize.height>=43,`search clear is a 44px accessible target: ${JSON.stringify(clearSize)}`);
       await clear.click();
       assert.equal(await mobileSearch.inputValue(),'','one tap restores the full roster');
       row.eventDayMobile='no duplicate metrics, counted filters, roster jump and 44px search clear';
      }
      if(width<=760){
       const extra=desk.getByRole('button',{name:'Ещё действия',exact:true});
       await extra.waitFor({state:'visible'});
       assert.equal(await extra.getAttribute('aria-expanded'),'false');
       await extra.click();
       await desk.getByRole('button',{name:'Все инспекции',exact:true}).waitFor({state:'visible'});
       assert.equal(await desk.getByRole('button',{name:'Скрыть действия'}).getAttribute('aria-expanded'),'true');
       await desk.getByRole('button',{name:'Скрыть действия'}).click();
       assert.equal(await desk.getByRole('button',{name:'Ещё действия'}).getAttribute('aria-expanded'),'false');
      }
      await desk.getByRole('button',{name:'Допустить'}).click();
      const confirm=desk.getByRole('group',{name:/Подтверждение допуска/});
      await confirm.waitFor({state:'visible'});
      await confirm.getByRole('button',{name:'Отмена'}).click();
      assert.equal(await confirm.count(),0);
      await desk.getByRole('button',{name:'Отказать'}).click();
      const failed=desk.getByRole('group',{name:/Причина отказа/});
      assert.equal(await failed.getByRole('button',{name:'Подтвердить отказ'}).isDisabled(),true,'failure always requires a reason');
      await failed.getByLabel('Причина отказа в допуске').fill('Проверка не пройдена');
      assert.equal(await failed.getByRole('button',{name:'Подтвердить отказ'}).isEnabled(),true);
      await failed.getByRole('button',{name:'Отмена'}).click();
      const admittedFilter=desk.getByRole('group',{name:'Статус допуска'}).getByRole('button',{name:/^Допущены \d+$/});
      await admittedFilter.click();
      assert.equal(await admittedFilter.getAttribute('aria-pressed'),'true','admission filter is selected, not a duplicate metric card');
      await desk.getByText('По текущему фильтру участники не найдены').waitFor({state:'visible'});
      assert.equal(await desk.locator('.event-day-person').count(),0,'no pending registration may enter the admitted-only final list');
      await desk.getByRole('button',{name:'Сбросить поиск и статус'}).click();
      assert.equal(await desk.locator('.event-day-person').count(),1,'one click restores the active event roster');
      await desk.getByRole('search').getByRole('searchbox',{name:'Поиск участника в день соревнований'}).fill('№7');
      assert.equal(await desk.locator('.event-day-person').count(),1,'operator finds exact participant number');
      await desk.getByRole('search').getByRole('searchbox',{name:'Поиск участника в день соревнований'}).fill('№8');
      await desk.locator('.event-day-person').first().waitFor({state:'detached'});
      assert.equal(await desk.locator('.event-day-person').count(),0,'exact number search does not match another number');
      // Keyboard shortcuts are a fast-path for desktop operators; Escape clears
      // the query, and typing '/' in an input must remain ordinary text input.
      await desk.getByRole('button',{name:'Сбросить поиск и статус'}).click();
      await page.keyboard.press('/');
      const shortcutSearch=desk.getByRole('searchbox',{name:'Поиск участника в день соревнований'});
      assert.equal(await shortcutSearch.evaluate(el=>el===document.activeElement),true,'/ focuses roster search from a non-editor');
      await shortcutSearch.fill('№8');
      await page.keyboard.press('Escape');
      assert.equal(await shortcutSearch.inputValue(),'','Escape clears the active roster lookup');
      await shortcutSearch.fill('/');
      assert.equal(await shortcutSearch.inputValue(),'/','slash typed inside input does not trigger the global shortcut');
      await shortcutSearch.fill('');
      row.eventDay='integrated roster, admission, reason-required failure, counted final list, number search and keyboard shortcuts';
     }
     if(role==='ADMIN'&&route==='/admin/stages/new'){
      const form=page.locator('.entity-form-journey');
      await form.waitFor({state:'visible'});
      assert.equal(await form.locator('.entity-form-step').count(),3,'stage editor has two data pages and a separate review screen');
      assert.match(await form.locator('.entity-form-step').last().innerText(),/Проверка/,'final confirmation is a distinct screen');
      await form.getByRole('button',{name:/Продолжить/}).click();
      await form.getByRole('alert').filter({hasText:'Номер этапа'}).waitFor();
      await form.getByLabel('Номер этапа',{exact:true}).fill('2');
      await form.getByLabel('Название этапа',{exact:true}).fill('Тестовый этап USD');
      await form.getByLabel('Дата проведения',{exact:true}).fill('2026-11-22');
      assert.equal(await form.getByLabel('Время начала (МСК)',{exact:true}).inputValue(),'10:00','new stages start at 10 MSK by default');
      await form.getByRole('button',{name:/Продолжить/}).click();
      assert.equal(await form.getByLabel('Сезон',{exact:true}).count(),1,'stage editor exposes season only on second screen');
      assert.match(await form.locator('.entity-form-journey-progress').innerText(),/Шаг 2 из 3/,'progress includes the review step');
      assert.equal(await form.locator('[role="progressbar"]').getAttribute('aria-valuenow'),'4','stage time and other required fields count in progress');
      await form.getByRole('button',{name:/Назад/}).click();
      assert.equal(await form.getByLabel('Название этапа',{exact:true}).inputValue(),'Тестовый этап USD');
      row.dynamicFormJourney='two data screens and final review; retains values, validates before advancement';
     }
     if(role==='ADMIN'&&route==='/admin/cars/new'){
      const flow=page.locator('.usd-car-editor-journey');
      await flow.waitFor({state:'visible'});
      assert.equal(await flow.locator('.usd-car-editor-step').count(),3,'car form must be 3 distinct pages');
      await flow.getByRole('button',{name:/Продолжить/}).click();
      await flow.getByRole('alert').filter({hasText:'марку и модель'}).waitFor();
      await flow.getByLabel('Участник',{exact:true}).selectOption('p1');
      // Support both mobile native selectors and searchable catalog comboboxes.
      for(const [label,value] of [['Марка','Лада'],['Модель','Веста']]){
       const field=flow.getByLabel(label,{exact:true});
       if(await field.evaluate(element=>element.tagName.toLowerCase()==='select')){
        await field.selectOption({label:value});
       }else{
        await field.fill(value);
       }
      }
      await flow.getByRole('button',{name:/Продолжить/}).click();
      assert.equal(await flow.getByLabel('Госномер',{exact:true}).count(),1);
      await flow.getByLabel('Госномер',{exact:true}).fill('А123АА72');
      await flow.getByRole('button',{name:/Продолжить/}).click();
      await flow.getByRole('heading',{name:'Проверьте карточку'}).waitFor();
      assert.equal(await flow.getByRole('button',{name:'Сохранить автомобиль'}).count(),1);
      assert.equal(await flow.locator('[role="progressbar"]').getAttribute('aria-valuenow'),'2');
      row.carWizard='identity validation, registration number, final review without backend mutation';
     }
     if(role==='ADMIN'){
      const shell=await page.evaluate(()=>{
       const bounds=selector=>{const rect=document.querySelector(selector)?.getBoundingClientRect();return rect?{x:rect.x,width:rect.width,right:rect.right}:null};
       const sidebar=document.querySelector('.app-shell > .sidebar');
       const content=document.querySelector('.app-shell .main > .content');
       const style=content?getComputedStyle(content):null;
       const available=content?content.getBoundingClientRect().width-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight):null;
       return {viewportClient:document.documentElement.clientWidth,
        root:bounds('.app-shell'),main:bounds('.app-shell > .main'),
        content:bounds('.app-shell .main > .content'),topbar:bounds('.app-shell .main > .topbar'),
        page:bounds('.app-shell .main .content > .page, .app-shell .main .content > .admin-configurations-shell'),
        availableWidth:available,
        sidebarBorder:sidebar?getComputedStyle(sidebar).borderRightColor:null,
        sidebarBackground:sidebar?getComputedStyle(sidebar).backgroundImage:null};
      });
      row.adminShell=shell;
      const expected=width<=800?shell.viewportClient:shell.viewportClient-268;
      assert.ok(Math.abs(shell.root.width-shell.viewportClient)<=1,'admin root fills viewport '+JSON.stringify(shell));
      for(const key of ['main','content','topbar']){
       assert.ok(shell[key]&&Math.abs(shell[key].width-expected)<=1,
        'admin '+key+' fills work area '+JSON.stringify({route,width,expected,shell}));
      }
      if(shell.page)assert.ok(Math.abs(shell.page.width-shell.availableWidth)<=1,
       'admin page fills work area '+JSON.stringify({route,width,expected,shell}));
      if(route.startsWith('/admin/cars/configurations'))assert.ok(shell.page,
       'standalone configuration editor must fill admin workspace');
      assert.equal(shell.sidebarBorder,'rgb(44, 44, 49)','sidebar must be graphite, not navy');
      if(width<=800&&['/admin/notifications','/admin/registrations','/admin/inspections'].includes(route)){
       await page.getByRole('button',{name:'Меню',exact:true}).click();
       await page.locator('.sidebar.open').waitFor();
       assert.ok(await page.locator('.sidebar.open .mobile-close').evaluate(el=>document.activeElement===el),'drawer receives keyboard focus');
       const drawer=await page.locator('.sidebar.open').evaluate(element=>{
        const rect=element.getBoundingClientRect();
        const active=element.querySelector('.nav-item[aria-current="page"]');
        return {x:rect.x,right:rect.right,width:rect.width,
         activeBackground:active?getComputedStyle(active).backgroundColor:null};
       });
       assert.ok(Math.abs(drawer.x)<=1&&drawer.width<=Math.min(320,width-48)+1,
        'drawer stays on left without resizing page '+JSON.stringify(drawer));
       assert.equal(drawer.activeBackground,'rgb(50, 24, 30)','active menu stays dark red');
       const stillFull=await page.locator('.app-shell > .main').evaluate(element=>element.getBoundingClientRect().width);
       assert.ok(Math.abs(stillFull-shell.viewportClient)<=1,'opening drawer never narrows main');
       await page.screenshot({path:path.join(output,'ADMIN-'+width+'-'+route.replaceAll('/','_')+'-drawer.png')});
       await page.locator('.sidebar.open .mobile-close').click();
       await page.locator('.sidebar.open').waitFor({state:'detached'});
       assert.ok(await page.locator('#usd-admin-sidebar').evaluate(el=>el.inert),'closed mobile drawer skipped by Tab');
       assert.ok(await page.locator('.menu-button').evaluate(el=>document.activeElement===el),'return focus to Menu');
       row.adminDrawer='open/close, graphite, no shell shrink';
      }
     }
     if(role==='ADMIN'&&route==='/admin/season-report'){
      const doc=page.locator('.season-report-document');
      await doc.waitFor({state:'visible'});
      const sections=doc.getByRole('navigation',{name:'Разделы отчёта',exact:true});
      await sections.getByRole('link',{name:'Этапы',exact:true}).click();
      assert.equal(new URL(page.url()).hash,'#season-stages','report links jump to actual sections');

      assert.equal(await doc.getByRole('region',{name:'Итоги выбранного сезона',exact:true}).locator('.season-report-metric').count(),9,'season report retains all real KPI slots');
      if(width<=390){
       const card=doc.locator('.season-report-table-wrap table').first();
       const mobileMetrics=await card.evaluate(table=>({
        display:getComputedStyle(table).display,
        firstCellLabel:table.querySelector('tbody td')?.getAttribute('data-label'),
        fullWidth:table.getBoundingClientRect().width,
        viewport:document.documentElement.clientWidth,
       }));
       assert.equal(mobileMetrics.display,'block','phone reports use stacked cards instead of scrolling tables');
       assert.equal(mobileMetrics.firstCellLabel,'С заявками');
       assert.ok(mobileMetrics.fullWidth<=mobileMetrics.viewport,'report card stays within iPhone viewport');
      }
      const directionTable=doc.getByRole('table',{name:'Участие по направлениям'});
      const splDirection=directionTable.getByRole('row',{name:/^SPL/});
      await splDirection.getByText('50%',{exact:true}).waitFor();
      assert.equal(await splDirection.locator('svg rect').last().getAttribute('width'),'50');
      const retention=doc.getByRole('region',{name:'Возвращаемость между сезонами'});
      const retentionTable=retention.getByRole('table',{name:'Спортсмены по истории результатов'});
      const past=retentionTable.getByRole('row',{name:/С результатом в более раннем сезоне/});
      const noPast=retentionTable.getByRole('row',{name:/Без более ранней записи в архиве/});
      assert.equal(await past.locator('td').first().innerText(),'1');
      assert.equal(await noPast.locator('td').first().innerText(),'1');
      const classTable=doc.getByRole('table',{name:'Классы SPL'});
      await classTable.getByText('152,8 дБ',{exact:true}).waitFor();
      assert.equal(await classTable.locator('tbody td[data-label="Этапов с результатами"]').innerText(),'2');
      for(const scrollRegion of [directionTable.locator('..'),classTable.locator('..')]){
       assert.equal(await scrollRegion.getAttribute('tabindex'),'0','wide table overflow is keyboard-accessible');
      }
      if(width<=390){
       const dimensions=await classTable.evaluate(table=>[getComputedStyle(table).display,table.getBoundingClientRect().right,document.documentElement.clientWidth]);
       assert.equal(dimensions[0],'block');
       assert.ok(dimensions[1]<=dimensions[2],'expanded class detail fits a phone without sideways scrolling');
      }
      const printButton=page.getByRole('button',{name:/Печать \/ PDF/});
      assert.equal(await printButton.isDisabled(),false,'print action only enabled after report is ready');
      await page.emulateMedia({media:'print'});
      const printed=await page.evaluate(()=>({
       sidebar:getComputedStyle(document.querySelector('.app-shell > .sidebar')).display,
       overflow:getComputedStyle(document.querySelector('.season-report-table-wrap')).overflowX,
       heading:getComputedStyle(document.querySelector('.usd-season-report-page > .page-heading')).display,
      }));
      assert.equal(printed.sidebar,'none','ADMIN sidebar must disappear from PDF');
      assert.equal(printed.heading,'none','interactive heading must not print');
      assert.equal(printed.overflow,'visible','season tables must not clip in PDF');
      assert.equal(await directionTable.locator('thead th').first().evaluate(el=>getComputedStyle(el).position),'static',
       'sticky headers must not move or cover data rows when a scrolled page prints');
      assert.equal(await doc.locator('.season-report-table-wrap table').first().evaluate(el=>getComputedStyle(el).display),
       'table','print stylesheet must restore real table layout after mobile card CSS');
      await page.emulateMedia({media:'screen'});
      const stageFilter=page.locator('.season-stage-filter');
      await stageFilter.locator('summary').click();
      await stageFilter.getByRole('checkbox',{name:'2. Финал USD'}).check();
      assert.equal(await printButton.isDisabled(),true,'pending stage changes cannot print a stale snapshot');
      const request=page.waitForRequest(req=>new URL(req.url()).searchParams.get('stages')==='2');
      await stageFilter.getByRole('button',{name:'Применить фильтры'}).click();
      await request;
      await doc.getByText('Этапы: 2. Финал USD',{exact:true}).waitFor();
      assert.equal(await doc.getByText('1. Кубок USD',{exact:true}).count(),0);
      assert.equal(await doc.locator('.season-report-metric').filter({hasText:'Уникальных спортсменов с заявкой'}).locator('strong').innerText(),'1');
      assert.equal(await printButton.isDisabled(),false,'the matching report can be printed');
      assert.equal(await classTable.getByText('151,2 дБ',{exact:true}).isVisible(),true,'stage scope applies to the class maximum');
      await page.emulateMedia({media:'print'});
      assert.equal(await doc.getByText('Этапы: 2. Финал USD',{exact:true}).isVisible(),true,'PDF includes the applied stage scope');
      assert.equal(await stageFilter.isVisible(),false,'PDF omits interactive filters');
      await page.emulateMedia({media:'screen'});
      const direction=stageFilter.getByRole('combobox',{name:'Направление',exact:true});
      const reportClass=stageFilter.getByRole('combobox',{name:'Класс',exact:true});
      await direction.selectOption('dir2');
      await reportClass.selectOption('class2');
      await direction.selectOption('dir1');
      assert.equal(await reportClass.inputValue(),'','class from a different direction is cleared');
      await reportClass.selectOption('class1');
      await stageFilter.getByRole('combobox',{name:'Команда',exact:true}).selectOption('team1');
      assert.equal(await printButton.isDisabled(),true);
      await stageFilter.getByRole('button',{name:'Применить фильтры'}).click();
      await doc.getByText('Команда: USD Team',{exact:true}).waitFor();
      assert.equal(await doc.locator('.season-report-metric').filter({hasText:'Спортсменов с результатами'}).locator('strong').innerText(),'0');
      assert.equal(await directionTable.locator('tbody td[data-label="Доля с результатами"]').innerText(),'н/д','without measured athletes there is no denominator');
      assert.equal(await classTable.locator('tbody td[data-label="Лучший замер"]').innerText(),'н/д','empty team scope hides the unfiltered class maximum');
      assert.equal(await past.locator('td').first().innerText(),'н/д','no measured athletes cannot be classified');
      await page.screenshot({path:path.join(output,`ADMIN-${width}-season-report-filtered.png`),fullPage:true});
      await page.emulateMedia({media:'print'});
      assert.equal(await doc.getByText('Направление: SPL',{exact:true}).isVisible(),true);
      assert.equal(await doc.getByText('Класс: Limited 2.0',{exact:true}).isVisible(),true);
      assert.equal(await doc.getByText('Команда: USD Team',{exact:true}).isVisible(),true);
      if(width===1440){
       const pdf=await page.pdf({path:path.join(output,'USD-season-report-synthetic.pdf'),preferCSSPageSize:true,printBackground:true});
       assert.equal(pdf.subarray(0,5).toString(),'%PDF-','Chromium exports the filtered, synthetic report as PDF');
      }
      await page.emulateMedia({media:'screen'});
      await stageFilter.getByRole('button',{name:'Сбросить фильтры',exact:true}).click();
      await doc.getByText('Этапы: весь сезон',{exact:true}).waitFor();
      assert.equal(await doc.getByText('1. Кубок USD',{exact:true}).isVisible(),true);
      const trends=doc.getByRole('region',{name:'Динамика и возвращаемость'});
      await trends.getByRole('table',{name:'Переходы между этапами'}).getByText('50%',{exact:true}).waitFor();
      await page.getByRole('combobox',{name:'Сравнить с',exact:true}).selectOption('s0');
      const ordinal=trends.getByRole('table',{name:'Сравнение посещаемости по номерам этапов'});
      await ordinal.waitFor();
      const last=ordinal.getByRole('row',{name:/Этап № 2/});
      assert.match(await last.innerText(),/н\/д/,'archive without results must not look like zero attendance');
      await directionTable.getByText('-1 · -50%',{exact:true}).waitFor();
      assert.deepEqual(await past.locator('td').allInnerTexts(),['1','н/д','н/д'],'missing prior protocols never show fabricated changes');
      assert.match(await retention.innerText(),/2025: результаты есть у 0 из 1/);
      await retention.screenshot({path:path.join(output,`ADMIN-${width}-season-report-retention.png`)});

      const returning=trends.getByRole('table',{name:'Переходы между этапами'});
      assert.match(await returning.innerText(),/н\/д[\s\S]*50%/,'return rates render side by side for the same adjacent stages');
      await doc.getByRole('region',{name:'Сводка по направлениям'}).screenshot({path:path.join(output,`ADMIN-${width}-season-report-directions.png`)});
      await classTable.screenshot({path:path.join(output,`ADMIN-${width}-season-report-classes.png`)});
      await page.screenshot({path:path.join(output,`ADMIN-${width}-season-report-trends.png`),fullPage:true});
      await page.emulateMedia({media:'print'});
      assert.equal(await directionTable.getByText('-1 · -50%',{exact:true}).isVisible(),true,'direction comparison remains in PDF');
      assert.equal(await retentionTable.isVisible(),true,'archived participation cohorts and coverage stay in print');
      assert.equal(await classTable.getByText('152,8 дБ',{exact:true}).isVisible(),true,'class maximum remains visible in PDF');
      assert.equal(await returning.isVisible(),true,'the comparison is preserved in the printable document');
      if(width===1440){
       await page.pdf({path:path.join(output,'USD-season-trends-synthetic.pdf'),preferCSSPageSize:true,printBackground:true});
      }
      await page.emulateMedia({media:'screen'});
      row.seasonReport='filters scope KPIs and PDF; ordinal comparison distinguishes no data from observed returns';
     }
     if(role==='ADMIN'&&route.startsWith('/admin/stage-report')){
      await page.locator('.usd-report-document').waitFor({state:'visible'});
      const summary=page.getByRole('region',{name:'Сводные показатели'});
      assert.equal(await summary.locator('.usd-report-summary-block').count(),3,'three concise summaries instead of duplicate KPI cards');
      assert.match(await summary.innerText(),/Не приехали/);
      assert.equal(await page.locator('.usd-report-fold[open]').count(),0,'all detailed lists start collapsed');
      const roster=page.locator('details.usd-report-fold').filter({has:page.locator('summary').filter({hasText:'Полный реестр этапа'})});
      await roster.locator('summary').click();
      assert.match(await roster.getByRole('table',{name:'Полный реестр этапа'}).innerText(),/Тестовый/);
      await roster.locator('summary').click();
      await page.locator('summary').filter({hasText:'Спортивная статистика и команды'}).click();
      assert.equal(await page.locator('.usd-report-table:not(.usd-report-detail-table)').count(),3,'class, podium and registered team people remain independent');
      const headingOverflow=await page.locator('.usd-report-heading>span').evaluateAll(nodes=>nodes.some(el=>el.getBoundingClientRect().right>document.documentElement.clientWidth+1));
      assert.equal(headingOverflow,false,'detail headings stay within the viewport');
      const teamPeople=page.getByRole('table',{name:'Количество зарегистрированных людей по командам'});
      assert.match(await teamPeople.innerText(),/USD Team/);
      assert.equal(await teamPeople.locator('tbody tr').count(),1);
      assert.equal(await teamPeople.locator('tbody td').last().innerText(),'1','team counts people independently of medals');
      await page.emulateMedia({media:'print'});
      assert.equal(await teamPeople.evaluate(el=>getComputedStyle(el).display),'table','team enrolment remains a real table in PDF');
      await page.emulateMedia({media:'screen'});
      await page.locator('summary').filter({hasText:'Спортивная статистика и команды'}).click();
      assert.equal(await page.locator('.usd-report-fold[open]').count(),0);
      await page.emulateMedia({media:'print'});
      assert.equal(await page.locator('.usd-report-lists').isVisible(),false,'collapsed participant lists are excluded entirely from the short printout');
      const pdf=await page.pdf({format:'A4',preferCSSPageSize:true,printBackground:true});
      const printedPages=(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)??[]).length;
      assert.equal(printedPages,1,'compact fixture stage report fits one A4 page');
      await page.emulateMedia({media:'screen'});
      assert.match(await page.locator('.usd-report-hero').innerText(),/Этап №1/);
      assert.match(await page.locator('.usd-report-warnings').innerText(),/Результаты не опубликованы/);
      const bg=await page.locator('.usd-report-document').evaluate(el=>getComputedStyle(el).backgroundColor);
      assert.equal(bg,'rgb(255, 255, 255)','printed stage report must not inherit dark public surfaces');
      row.stageReport='read-only stage snapshot, print-ready, white surface';
     }
     // Screen-wide CSS cascade acceptance: same solid graphite throughout the
     // admin menu, white editable panels and symmetric public page gutters.
     const paint=await page.evaluate(()=>{
      const pick=selector=>[...document.querySelectorAll(selector)].find(el=>el.getBoundingClientRect().width>0)??null;
      const style=selector=>{const el=pick(selector);if(!el)return null;const c=getComputedStyle(el),r=el.getBoundingClientRect();return {background:c.backgroundColor,image:c.backgroundImage,color:c.color,x:r.x,right:r.right,width:r.width}};
      const sidebar=style('.app-shell > .sidebar');
      const header=style('.app-shell > .sidebar .sidebar-top');
      const nav=style('.app-shell > .sidebar > nav');
      const groups=style('.app-shell > .sidebar .sidebar-section');
      const footer=style('.app-shell > .sidebar .sidebar-bottom');
      const eventDesk=style('.app-shell .main .event-ops-workflow-context');
      const active=style('.app-shell > .sidebar .nav-item[aria-current="page"]');
      const content=pick('.app-shell .main > .content');
      const padding=content?getComputedStyle(content):null;
      const fields=[...document.querySelectorAll('.app-shell .main .content input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]),.app-shell .main .content select,.app-shell .main .content textarea')]
       .filter(el=>el.getBoundingClientRect().width>0&&getComputedStyle(el).visibility==='visible')
       .slice(0,50).map(el=>({tag:el.tagName,bg:getComputedStyle(el).backgroundColor}));
      const surfaceSelectors=[
       '.app-shell .main .content .panel',
       '.app-shell .main .content .resource-editor-page',
       '.app-shell .main .content .admin-card',
       '.app-shell .main .content .stat-card',
       '.app-shell .main .content .metric-card',
       '.app-shell .main .content .settings-section',
       '.app-shell .main .content .form-intro',
       '.app-shell .main .content .dashboard-feature',
       '.app-shell .main .content .dashboard-stage-card',
       '.app-shell .main .content .notification-overview',
       '.app-shell .main .content .notification-composer',
       '.app-shell .main .content .notification-history',
       '.app-shell .main .content .mail-channel-status',
       '.app-shell .main .content .mail-test-result',
       '.app-shell .main .content .role-permission-card',
       '.app-shell .main .content .record-visibility-panel',
       '.app-shell .main .content .normalization-finding',
      ];
      const surfaces=surfaceSelectors.flatMap(sel=>[...document.querySelectorAll(sel)].filter(el=>el.getBoundingClientRect().width>0).slice(0,10).map(el=>({selector:sel,bg:getComputedStyle(el).backgroundColor})));
      const darkSelectors=[
       '.usd-live .ath-profile','.usd-live .p-car-banner','.usd-live .p-system',
       '.usd-live .p-history-row','.usd-live .p-document-intro','.usd-live .p-contact-story',
       '.usd-live .p-about-hero','.usd-live .p-partner-card','.usd-live .p-news-card',
       '.usd-live .p-team-card','.usd-live .public-stage-card','.usd-live .public-record-card',
       '.usd-member .member-race-card','.usd-member .member-pass-card',
       '.usd-member .member-garage-panel','.usd-member .member-results-panel',
       '.usd-member .member-vehicle-surface','.usd-member .member-readiness',
      ];
      const darkSurfaces=darkSelectors.flatMap(sel=>[...document.querySelectorAll(sel)]
       .filter(el=>el.getBoundingClientRect().width>0)
       .slice(0,4).map(el=>({selector:sel,bg:getComputedStyle(el).backgroundColor,
        image:getComputedStyle(el).backgroundImage})));
      return {sidebar,header,nav,groups,footer,eventDesk,active,fields,surfaces,darkSurfaces,
       publicContainer:style('.usd-live .u-container'),memberContent:style('.usd-member .participant-portal-main'),
       padding:padding?{left:parseFloat(padding.paddingLeft),right:parseFloat(padding.paddingRight)}:null};
     });
     if(role!=='ADMIN'){
      // Detect opaque black cards not caught by viewport geometry checks.
      for(const surface of paint.darkSurfaces){
       const channels=surface.bg.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
       const veryBlack=Boolean(channels)&&Math.max(...channels.slice(1,4).map(Number))<=14;
       assert.ok(surface.image!=='none'||!veryBlack,
        'opaque legacy black card background: '+JSON.stringify({route,width,...surface}));
      }
      row.darkSurfacesChecked=paint.darkSurfaces.length;
     }
     if(role==='ADMIN'){
      assert.ok(paint.sidebar,'admin sidebar must exist');
      assert.equal(paint.sidebar.background,'rgb(23, 24, 29)','admin menu has one graphite canvas, not uneven black or blue');
      assert.equal(paint.sidebar.image,'none','sidebar has no gradient or pattern');
      for(const key of ['header','nav','groups','footer']){
       if(paint[key])assert.equal(paint[key].background,'rgba(0, 0, 0, 0)','menu '+key+' must share sidebar background');
      }
      if(paint.active)assert.equal(paint.active.background,'rgb(50, 24, 30)','active menu is understated red, not blue');
      if(paint.eventDesk){
       assert.match(paint.eventDesk.image,/rgb\(255,\s*255,\s*255\)/,'event workflow context must be pearl, not a leftover black rectangle');
       assert.equal(paint.eventDesk.color,'rgb(35, 39, 48)','event workflow context has readable graphite typography');
      }
      assert.ok(paint.padding.left>=9&&Math.abs(paint.padding.left-paint.padding.right)<=2,
       'admin has balanced page gutters '+JSON.stringify(paint.padding));
      const isLight=c=>{
       // RGB first-channel checks accidentally accepted deep burgundy/black cards.
       // Use perceptual luminance instead; transparent containers inherit paper.
       const channels=c.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/);
       if(!channels)return true;
       if(channels[4]!==undefined&&Number(channels[4])===0)return true;
       const [r,g,b]=channels.slice(1,4).map(Number);
       return .2126*r+.7152*g+.0722*b>=185;
      };
      for(const field of paint.fields)assert.ok(isLight(field.bg),'dark admin form input: '+JSON.stringify(field));
      for(const surface of paint.surfaces)assert.ok(isLight(surface.bg),'stray black admin panel: '+JSON.stringify(surface));
      row.cssAudit={sidebar:paint.sidebar.background,innerTransparent:true,panelCount:paint.surfaces.length,fieldCount:paint.fields.length};
     }else if(paint.publicContainer&&paint.publicContainer.width>0){
      const box=paint.publicContainer;
      assert.ok(box.x>=9&&box.right<=width-9,'public container fits consistent gutters '+JSON.stringify(box));
      assert.ok(Math.abs(box.x-(width-box.right))<=3,'public container has centered horizontal spacing '+JSON.stringify(box));
      row.cssAudit={gutter:Math.round(box.x),width:Math.round(box.width)};
     }else if(paint.memberContent&&paint.memberContent.width>0){
      const box=paint.memberContent;
      assert.ok(box.x>=-1&&box.right<=width+1,'member screen fits viewport '+JSON.stringify(box));
      row.cssAudit={memberWidth:Math.round(box.width)};
     }
     assert.ok(row.documentWidth<=width+1,'document overflow '+JSON.stringify(row.overflowing));
     assert.equal(row.smallControls.length,0,'readable controls '+JSON.stringify(row.smallControls));
     assert.equal(errors.length,0,'runtime errors '+errors.join(';'));
     assert.ok((await page.locator('body').innerText()).length>100,'page must contain actual UI');
     const isPublicContent=publicRoutes.includes(route)&&!['/login','/reset-password','/confirm-email-change','/offline-event'].includes(route.split('?')[0]);
     if(isPublicContent){
      if(route!=='/'){
       // SEO titles are intentionally distinct from the marketing H1.
       const title=await page.title();
       assert.ok(title.includes('USD')&&title!=='USD — Ultimate Sound Destruction',
        'public title identifies the current section: '+title);
       const canonical=await page.locator('link[rel="canonical"]').getAttribute('href');
       assert.ok(canonical,'public route has a canonical URL');
       assert.equal(new URL(canonical).pathname,new URL(page.url()).pathname,'canonical points to current public route');
      }
      assert.equal(await page.locator('.participant-portal').count(),0,'public content stays public in a member session');
      if(!route.endsWith('/offline'))assert.equal(await page.locator('.p-error').count(),0,'public requests must not fail silently');
     }
     if(role===null&&route==='/participant/register?stageId=stage1'){
      const current=new URL(page.url());assert.equal(current.pathname,'/login');assert.equal(current.searchParams.get('next'),route);
      assert.match(await page.locator('.usd-auth-context').innerText(),/Кубок USD/);row.guestRegistration='login preserves chosen stage';
     }
     if(role===null&&route==='/login'){
      await page.getByRole('button',{name:'Нет аккаунта? Зарегистрироваться',exact:true}).click();
      assert.equal(await page.locator('input[autocomplete="new-password"]').count(),2);
      assert.match(await page.locator('#signup-password-hint').innerText(),/8/);
      assert.equal(await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).isEnabled(),false,'legal documents not ready: account creation remains blocked');
      row.accountCreation='form inspected; no consent accepted or account submitted';
     }
     if(role===null&&route.startsWith('/login?'))assert.match(await page.locator('.usd-auth-context').innerText(),/Кубок USD/);
     if(route.endsWith('/missing')){assert.match(await page.locator('main').innerText(),/не найден/);assert.equal(await page.locator('.p-error').count(),0)}
     if(route.endsWith('/offline')){
      assert.match(await page.locator('main .p-error[role="alert"]').innerText(),/Не удалось/);
      await page.screenshot({path:path.join(output,`${role??'PUBLIC'}-${width}-${route.replaceAll('/','_')}-error.png`)});
      await page.getByRole('button',{name:route.startsWith('/participants/')?'Повторить загрузку':'Попробовать ещё раз',exact:true}).click();
      await page.locator(route.startsWith('/participants/')?'.ath-profile':'.public-stage-detail').waitFor();
      assert.equal(await page.locator('main .p-error[role="alert"]').count(),0);row.errorRecovery='503 shown as failure, retry loaded entity';
     }
     if(route==='/stages/%E0%A4%A'||route==='/unknown-page')assert.match(await page.locator('main').innerText(),/не найдена/i);
     if(route==='/partners'){
      for(const tier of ['general','premium','regular'])assert.equal(await page.locator('.usd-partner-tier--'+tier+' .usd-partner-card').count(),1,'partner tier '+tier);
      assert.equal(await page.getByText('Скрытый тестовый').count(),0,'hidden partner must not appear');
      row.partnerHierarchy='all three CMS tiers rendered; hidden partner excluded';
     }
     if(route==='/'&&role===null){
      assert.equal(await page.locator('.u-home-partners .usd-partner-tier').count(),3,'homepage partner tiers');
      row.homePartnerHierarchy='all three sponsor levels present';
     }

     if(role==='PARTICIPANT'&&['/participant/register?stageId=missing','/participant/register'].includes(route)){
      assert.equal(await page.locator('.participant-loading').count(),0,'missing registration stage never spins forever');
      assert.ok(await page.getByRole('button',{name:'Выбрать этап',exact:true}).isVisible());row.registrationMissing='calendar recovery available';
     }
     if(role==='PARTICIPANT'&&route==='/participant/register?stageId=outage'){
      assert.match(await page.locator('main').innerText(),/Не удалось загрузить этапы/);
      assert.equal(await page.locator('.participant-loading').count(),0);
      await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
      await page.getByRole('button',{name:'Перейти к классам',exact:true}).waitFor();row.registrationRecovery='503 calendar retry restores registration';
     }
     if(role===null&&route==='/hall-of-fame?view=compare'){
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await essential.isVisible())await essential.click();
      const sections=page.getByRole('navigation',{name:'Разделы Зала славы'});
      for(const name of ['Победы','Сравнение']){
       const tab=sections.getByRole('button',{name,exact:true});
       await tab.press('Enter');
       await sections.getByRole('button',{name,exact:true,pressed:true}).waitFor();
       assert.equal(await sections.locator('[aria-pressed=true]').count(),1);
       const colors=await sections.locator('button').evaluateAll(nodes=>nodes.map(el=>{
        const s=getComputedStyle(el);
        return {active:el.getAttribute('aria-pressed')==='true',paint:[s.backgroundImage,s.backgroundColor,s.borderColor,s.color].join('|')};
       }));
       assert.ok(colors.every(row=>row.active||row.paint!==colors.find(item=>item.active).paint),'active section must differ without relying on focus');
      }
      const compare=page.getByRole('region',{name:'Сравнение спортсменов USD',exact:true});
      await compare.getByRole('searchbox',{name:'Найти спортсмена для сравнения',exact:true}).fill('Тестовый');
      for(const name of ['Иван','Пётр','Антон','Олег']){
       const options=compare.getByRole('group',{name:'Найденные спортсмены',exact:true});
       await options.getByRole('button',{name:new RegExp(name)}).click();
      }
      await compare.getByText('Выбрано 4 из 4',{exact:true}).waitFor();
      const selection=compare.getByRole('group',{name:'Выбрано спортсменов',exact:true});
      assert.equal(await selection.getByRole('button',{name:/Убрать спортсмена/}).count(),4);
      assert.equal(new URL(page.url()).searchParams.get('athletes'),'p1,p2compare,p3compare,p4compare');
      await compare.getByRole('button',{name:'Сравнить результаты',exact:true}).press('Enter');
      const heading=compare.getByRole('heading',{name:'Результаты сравнения',exact:true});
      await heading.waitFor();
      await page.waitForFunction(()=>document.activeElement?.textContent==='Результаты сравнения');
      assert.ok(await heading.evaluate(node=>{
       const r=node.getBoundingClientRect();
       return r.top>=0&&r.bottom<=innerHeight&&node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      }),'keyboard focus must land above the dock, clear of the header');

      const results=compare.getByRole('region',{name:'Лучшие сопоставимые замеры',exact:true});
      await results.getByText('Н/д',{exact:true}).waitFor();
      await results.getByText('0',{exact:true}).waitFor();
      assert.equal(await results.getByText('160',{exact:true}).count(),0);
      assert.equal(await results.getByRole('link',{name:'Кубок USD',exact:true}).count(),3);
      await compare.getByRole('combobox',{name:'Сезон сравнения',exact:true}).selectOption('2025');
      await results.getByText('Нет сопоставимых опубликованных результатов.',{exact:true}).waitFor();
      await compare.getByRole('combobox',{name:'Сезон сравнения',exact:true}).selectOption('2026');
      await results.getByText('0',{exact:true}).waitFor();
      await compare.screenshot({path:path.join(output,`USD-COMPARE-${width}.png`)});
      await results.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
      if(width<=600){
       const visible=await results.evaluate(node=>{
        const dock=document.querySelector('.u-mobile-dock');
        return !dock||node.getBoundingClientRect().bottom<=dock.getBoundingClientRect().top;
       });
       assert.ok(visible,'comparison card is fully readable above the mobile navigation');
      }
      await results.screenshot({path:path.join(output,`USD-COMPARE-RESULTS-${width}.png`)});
      const names=await selection.locator('strong').allTextContents();
      for(const link of [compare.locator('.usd-compare-overview a').first(),results.getByRole('link',{name:'Кубок USD',exact:true}).first()]){
       const destination=await link.getAttribute('href');
       await link.click();
       await page.waitForURL(url=>url.pathname+url.search===destination);
       await page.goBack();
       await results.getByText('0',{exact:true}).waitFor();
       assert.equal(await compare.getByRole('combobox',{name:'Сезон сравнения',exact:true}).inputValue(),'2026');
       assert.deepEqual(await selection.locator('strong').allTextContents(),names);
       assert.equal(new URL(page.url()).searchParams.get('view'),'compare');
      }
      await compare.getByRole('button',{name:'Убрать спортсмена 4',exact:true}).click();
      await compare.getByText('Выбрано 3 из 4',{exact:true}).waitFor();
     }
     if(route==='/participants/p1'){
      assert.match(await page.locator('.ath-profile').innerText(),/Тестовый Иван/);
      assert.match(await page.locator('.ath-best').innerText(),/150,25/);
      await page.getByRole('button',{name:'Награды',exact:true}).click();
      assert.match(await page.locator('.ath-awards').innerText(),/Победитель/);
      await page.getByRole('button',{name:'Результаты',exact:true}).click();
      await page.getByRole('button',{name:'Показать результаты',exact:true}).click();
      await page.locator('.p-entry-results strong').waitFor();
      assert.match(await page.locator('.p-entry-results').innerText(),/150,25/);
      assert.match(await page.locator('.p-entry-results').innerText(),/1 место/);
      row.publicAchievements='published results expanded; stage protocol link available';
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'expanded achievements fit viewport');
     }
     if(route==='/rules'&&role===null){
       await page.locator('.public-rules-list-item').first().waitFor();
       assert.deepEqual(await page.locator('.public-rules-list-item>span:first-child').allInnerTexts(),['1.','2.','1.','3.','1.'],'official DOCX lists keep nested numbering');
       const search=page.getByRole('textbox',{name:'Поиск по регламенту'});
       await search.fill('Раздел Б');
       assert.equal(await page.locator('.public-rules-list-item').count(),5,'search keeps every approved clause visible');
       assert.deepEqual(await page.locator('.public-rules-list-item>span:first-child').allInnerTexts(),['1.','2.','1.','3.','1.'],'search retains original document numbering');
       assert.equal(await page.locator('.public-rules-sidebar nav a').count(),2,'contents retains both source sections');
       assert.equal(await page.locator('.public-rules-rich-document mark').innerText(),'Раздел Б','search highlights the matching source heading');
       const toggle=page.getByRole('button',{name:/Оглавление ·/});
       if(await toggle.isVisible())await toggle.click();
       const link=page.locator('.public-rules-sidebar nav a').last();
       const anchor=await link.getAttribute('href');
       assert.equal(await page.locator(anchor).count(),1,'table of contents anchor resolves after search');
       await link.focus();
       await page.keyboard.press('Tab');
       await page.keyboard.press('Shift+Tab');
       const focus=await link.evaluate(element=>({active:document.activeElement===element,outline:getComputedStyle(element).outlineStyle,width:parseFloat(getComputedStyle(element).outlineWidth)}));
       assert.ok(focus.active&&focus.outline!=='none'&&focus.width>=2,'keyboard contents navigation has a visible focus indicator');
       await page.keyboard.press('Enter');
       await page.waitForURL(url=>url.hash===anchor);
       assert.equal(new URL(page.url()).hash,anchor,'keyboard activation reaches the matching heading');
       await page.getByRole('button',{name:'Сбросить поиск'}).click();
       assert.deepEqual(await page.locator('.public-rules-list-item>span:first-child').allInnerTexts(),['1.','2.','1.','3.','1.'],'reset restores the original list markers');
       row.rulesNumbering='nested ordered markers, full-context search, keyboard focus and anchor passed';
      }
      if(route==='/admin/rules'&&role==='ADMIN'){
       await page.getByRole('button',{name:'Просмотреть содержимое'}).click();
       const markers=await page.locator('.rules-admin-list-item').evaluateAll(items=>items.map(item=>item.textContent.trim().match(/^(?:\d+\.|•)/)?.[0]));
       assert.deepEqual(markers,['1.','2.','1.','3.','1.'],'light admin DOCX preview uses public numbering');
       row.rulesAdminPreview='numbered DOCX preview passed';
      }
      if(route==='/records')assert.equal(await page.locator('.public-record-card').count(),7,'all seven published synthetic record fixtures are rendered');
     if(route==='/cars'){
      assert.equal(await page.locator('.p-car-card').count(),0,'separate public vehicle catalog is retired');
      assert.ok(await page.locator('main a[href="/participants?garage=1"]').count(),'legacy URL offers the participant directory filtered to public garages');
     }
     if(route==='/participants/p1'&&role===null){
      await page.getByRole('button',{name:'Гараж',exact:true}).click();
      await page.locator('.passport-car-card').first().click();
      assert.match(await page.locator('.passport-car-hero').innerText(),/Lada Vesta/);
      assert.match(await page.locator('.passport-panel').first().innerText(),/Pioneer/);
      assert.match(await page.locator('.passport-car-best').innerText(),/150,25/);
      assert.equal(new URL(page.url()).pathname,'/participants/p1');
      await page.getByRole('button',{name:'Все автомобили участника'}).click();
      assert.equal(await page.locator('.passport-car-card').count(),1);
      row.publicGarage='inline vehicle passport, equipment, measured results, return to garage';
     }
     if(route==='/cars/car1'){
      assert.match(await page.locator('.p-car-banner').innerText(),/Lada Vesta/);
      const journal=page.getByRole('region',{name:'Бортжурнал автомобиля'});
      await journal.getByRole('heading',{name:'Первый этап сборки'}).waitFor();
     }
     if(role==='PARTICIPANT'&&route==='/cars/car1'){
      const journal=page.getByRole('region',{name:'Бортжурнал автомобиля'});
      const follow=journal.getByRole('button',{name:'Подписка на машину',exact:true});
      const keepEssential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await keepEssential.isVisible())await keepEssential.click();
      await follow.evaluate(node=>node.scrollIntoView({block:'center'}));
      await follow.click();
      await follow.and(page.locator('[aria-pressed="true"]')).waitFor();
      await journal.getByRole('link',{name:'Мои подписки',exact:true}).click();
      const feed=page.getByRole('region',{name:'Лента бортжурналов'});
      await feed.getByRole('heading',{name:'Первый этап сборки'}).waitFor();
      await feed.getByRole('button',{name:'Машины в подписках'}).click();
      await feed.getByRole('region',{name:'Машины в подписках'}).getByRole('link',{name:'Lada Vesta'}).waitFor();
      await feed.screenshot({path:path.join(output,`GARAGE-${width}-following.png`)});
      await feed.getByRole('link',{name:'Читать статью',exact:true}).click();
      await follow.and(page.locator('[aria-pressed="true"]')).waitFor();
      const discussion=page.getByRole('region',{name:'Обсуждение',exact:true});
      const discuss=async el=>{await el.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await el.click()};
      await discuss(discussion.getByRole('button',{name:'Отметка «Нравится», 0'}));
      await discussion.getByRole('button',{name:'Отметка «Нравится», 1'}).and(page.locator('[aria-pressed="true"]')).waitFor();
      await discussion.getByLabel('Комментарий',{exact:true}).fill('Подскажите объём короба.');
      await discuss(discussion.getByRole('button',{name:'Отправить комментарий'}));
      await discussion.getByText('Подскажите объём короба.',{exact:true}).waitFor();
      await discuss(discussion.getByRole('button',{name:'Изменить комментарий'}));
      await discussion.getByRole('textbox',{name:'Текст комментария',exact:true}).fill('Какой итоговый объём короба?');
      await discuss(discussion.getByRole('button',{name:'Сохранить',exact:true}));
      await discussion.getByText('Какой итоговый объём короба?',{exact:true}).waitFor();
      await discussion.screenshot({path:path.join(output,`GARAGE-${width}-discussion.png`)});
      await discuss(discussion.getByRole('button',{name:'Пожаловаться на комментарий'}));
      await discussion.getByRole('combobox',{name:'Причина жалобы',exact:true}).selectOption('OTHER');
      await discussion.getByLabel('Дополнение',{exact:true}).fill('Тестовая жалоба');
      await discuss(discussion.getByRole('button',{name:'Отправить жалобу',exact:true}));
      await discussion.getByText('Жалоба отправлена модератору.',{exact:true}).waitFor();
      await follow.evaluate(node=>node.scrollIntoView({block:'center'}));
      await follow.click();
      await follow.and(page.locator('[aria-pressed="false"]')).waitFor();
      await journal.getByRole('link',{name:'Мои подписки',exact:true}).click();
      await feed.getByText('В подписках пока нет опубликованных статей.').waitFor();
     }
     if(role===null&&route==='/market?category=CLOTHING'){
      const consentMarket=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await consentMarket.isVisible())await consentMarket.click();
      const catalog=page.getByRole('region',{name:'Каталог USD Market'});
      const click=async locator=>{await locator.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await locator.click()};
      const search=catalog.getByRole('searchbox',{name:'Товар, вариант или артикул',exact:true});
      const point=catalog.getByRole('combobox',{name:'Точка получения',exact:true});
      await search.fill('XL');
      const filters=catalog.getByRole('button',{name:/^Фильтры/});
      if(await filters.isVisible())await click(filters);
      await point.selectOption('fixture-stage-point');
      assert.equal(await catalog.getByRole('combobox',{name:'Наличие',exact:true}).isDisabled(),true);
      await click(catalog.getByRole('button',{name:'Найти',exact:true}));
      await catalog.getByText('В наличии в точке «Тестовая точка этапа»',{exact:true}).waitFor();
      await catalog.getByText(/2.100.*₽/).waitFor();
      await catalog.screenshot({path:path.join(output,`USD-MARKET-FILTERED-${width}.png`)});
      await click(catalog.getByRole('link',{name:/Футболка USD/}));
      const detail=page.getByRole('region',{name:'Карточка товара'});
      await detail.getByText('В наличии: 4 шт.',{exact:false}).waitFor();
      assert.equal(await detail.getByRole('radio',{name:'Чёрная · XL',exact:true}).isChecked(),true);
      assert.equal(await detail.getByRole('radio',{name:'Самовывоз',exact:true}).isChecked(),true);
      await detail.getByText('Тестовая точка этапа',{exact:true}).waitFor();
      await click(detail.getByRole('link',{name:'К каталогу',exact:true}));
      await catalog.getByText('В наличии в точке «Тестовая точка этапа»',{exact:true}).waitFor();
      assert.equal(await search.inputValue(),'XL');
      await click(catalog.getByRole('link',{name:'Сбросить',exact:true}));
      await page.waitForURL(url=>url.pathname==='/market'&&!url.search);
      await page.waitForFunction(()=>document.querySelector('.usd-market-search input[type="search"]')?.value==='');
     }
     if(role===null&&route==='/market?fixture=empty-catalog'){
      const catalog=page.getByRole('region',{name:'Каталог USD Market'});
      const consent=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await consent.isVisible())await consent.click();
      await catalog.getByRole('heading',{name:'В продаже пока нет товаров'}).waitFor();
      assert.equal(await catalog.getByRole('link',{name:'Сбросить фильтры',exact:true}).count(),0);
      assert.equal(await catalog.getByText('Новые материалы появятся после публикации организаторами.',{exact:true}).count(),0);
      await catalog.getByRole('searchbox').fill('Ничего');
      await catalog.getByRole('button',{name:'Найти',exact:true}).click();
      await catalog.getByRole('heading',{name:'Нет товаров по этим условиям'}).waitFor();
      await catalog.getByRole('link',{name:'Сбросить фильтры',exact:true}).click();
      await catalog.getByRole('heading',{name:'В продаже пока нет товаров'}).waitFor();
      row.marketEmpty='empty store has no reset action; empty search does and returns to catalogue';
     }
     if((role===null||role==='PARTICIPANT')&&route==='/market'){
      const shopHeader=page.locator('.usd-storefront-header');
      const shopToggle=shopHeader.getByRole('button',{name:'Открыть меню магазина'});
      const mobileShop=await shopToggle.isVisible();
      if(mobileShop)await shopToggle.click();
      const shopMenu=shopHeader.getByRole('navigation',{name:mobileShop?'Меню USD Market':'Магазин USD'});
      await shopMenu.getByRole('link',{name:'Каталог',exact:true}).waitFor();
      assert.equal(await shopMenu.getByRole('link',{name:'Каталог',exact:true}).getAttribute('aria-current'),'page');
      await shopHeader.getByRole('link',{name:/Корзина/}).waitFor();
      await shopMenu.getByRole('link',{name:'Мои заказы',exact:true}).waitFor();
      assert.equal(await shopHeader.getByRole('link',{name:'Сайт чемпионата',exact:true}).getAttribute('href'),'/');
      if(mobileShop)await page.keyboard.press('Escape');
      assert.equal(await page.locator('.p-public-header').count(),0,'sports navigation is not mounted in the store');
      assert.equal(await page.locator('.u-mobile-dock').count(),0,'sports dock is not mounted in the store');
      row.marketOwnShell='shop navigation only and explicit return to the championship';
      const tile=page.locator('.usd-catalog-tile').first();
      await tile.getByRole('heading',{name:'Футболка USD'}).waitFor();
      assert.equal(await tile.getByRole('link').count(),1,'one focus stop per product card');
      const tileImage=tile.locator('.usd-catalog-image');
      const tileBox=await tile.boundingBox(),imageBox=await tileImage.boundingBox();
      assert.ok(imageBox.width >= tileBox.width-2,'catalogue photo is full width');
      assert.ok(width<=350?imageBox.height>=imageBox.width*.7:width<=1020?imageBox.height>=imageBox.width:imageBox.height<=420,'catalogue balances portrait mobile photos with visible prices on desktop');
      assert.equal(await tileImage.locator('img').evaluate(node=>getComputedStyle(node).objectFit),'contain');
      const consentMarket=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await consentMarket.isVisible())await consentMarket.click();
      const clickMarket=async button=>{await button.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await button.click()};
      const catalog=page.getByRole('region',{name:'Каталог USD Market'});
      await clickMarket(catalog.getByRole('link',{name:/Футболка USD/}));
      const product=page.getByRole('region',{name:'Карточка товара'});
      await product.getByRole('img',{name:'Футболка USD',exact:true}).evaluate(node=>node.decode());
      await product.getByRole('heading',{name:'Футболка USD',level:1}).waitFor();
      assert.equal(await product.getByRole('combobox',{name:'Этап',exact:true}).count(),0);
      if(role==='PARTICIPANT'){
       await clickMarket(product.getByText('Получить на этапе',{exact:true}));
       const stages=product.getByRole('combobox',{name:'Этап',exact:true});
       assert.deepEqual(await stages.getByRole('option').evaluateAll(rows=>rows.map(row=>row.value)),['','other-open-stage','stage1']);
       assert.equal(await product.getByRole('button',{name:'В корзину',exact:true}).isDisabled(),true);
       await stages.selectOption('stage1');
      }else{
       await clickMarket(product.getByText('Доставка',{exact:true}));
       await product.getByText('Пункт выдачи и стоимость доставки уточняются при оформлении.').waitFor();
       assert.equal(await product.getByRole('combobox',{name:'Этап',exact:true}).count(),0);
       await clickMarket(product.getByText('Самовывоз',{exact:true}));
      }
      await clickMarket(product.getByRole('button',{name:'В корзину',exact:true}));
      await clickMarket(product.getByRole('link',{name:'Открыть корзину',exact:true}));
      const cart=page.getByRole('region',{name:'Корзина',exact:true});
      await cart.getByRole('heading',{name:'Футболка USD'}).waitFor();
      if(role==='PARTICIPANT'){
       await cart.getByText(/Способ получения:.*Получить на этапе.*Тестовый этап USD/).waitFor();
       await page.reload();
       await cart.getByText(/Способ получения:.*Получить на этапе.*Тестовый этап USD/).waitFor();
      }
      assert.equal(await shopHeader.getByRole('link',{name:'Корзина, товаров: 1',exact:true}).getAttribute('aria-current'),'page');
      if(role===null){
       await cart.getByRole('link',{name:'Войти для оформления'}).waitFor();
      }else{
       await clickMarket(cart.getByRole('button',{name:'Оформить тестовый резерв',exact:true}));
       const order=page.getByRole('region',{name:'Тестовый заказ'});
       await order.getByText('В тестовом резерве',{exact:true}).waitFor();
       await order.getByText('Оплата не принималась.',{exact:true}).waitFor();
       await order.screenshot({path:path.join(output,`GARAGE-${width}-market.png`)});
       if(width===390||width===1440){
        const sandbox=order.getByRole('region',{name:'Тестовая оплата и получение'});
        assert.equal(await sandbox.getByRole('combobox',{name:'Как получить тестовый заказ',exact:true}).inputValue(),'EVENT:stage1:');
        await clickMarket(sandbox.getByRole('button',{name:'Подтвердить способ и сумму',exact:true}));
        const confirm=sandbox.getByRole('checkbox',{name:/Подтверждаю тестовую операцию/});
        await confirm.check();
        await clickMarket(sandbox.getByRole('button',{name:'Симулировать отказ',exact:true}));
        await sandbox.getByText(/Симуляция отклонена/).waitFor();
        await confirm.check();
        await clickMarket(sandbox.getByRole('button',{name:'Симулировать успех',exact:true}));
        await sandbox.getByText('Симуляция завершена. Реальные деньги не списаны.',{exact:true}).waitFor();
        await order.getByRole('region',{name:'Сумма тестового заказа',exact:true}).getByText('Без доплаты',{exact:true}).waitFor();
        await sandbox.screenshot({path:path.join(output,`GARAGE-${width}-market-sandbox.png`)});
        await clickMarket(order.getByRole('button',{name:'Показать QR и PIN',exact:true}));
        await order.getByRole('img',{name:'Одноразовый QR-код тестового заказа'}).waitFor();
        await order.getByText('0123456789',{exact:true}).waitFor();
        await order.getByRole('region',{name:'Код тестовой выдачи',exact:true}).screenshot({path:path.join(output,`GARAGE-${width}-market-pickup.png`)});
       }else{
        await clickMarket(order.getByRole('button',{name:'Отменить резерв',exact:true}));
        await clickMarket(order.getByRole('button',{name:'Подтвердить отмену',exact:true}));
        await order.getByText('Отменён',{exact:true}).waitFor();
       }
      }
     }
     if(role==='PARTICIPANT'&&route==='/market/orders/fixture-delivery-preview'){
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await essential.isVisible())await essential.click();
      const quote=page.getByRole('region',{name:'Доставка в пункт выдачи',exact:true});
      await quote.getByRole('radio',{name:'Стенд · Северный пункт'}).check();
      const calculate=quote.getByRole('button',{name:'Рассчитать доставку'});
      await calculate.click();
      await quote.getByText('320 ₽',{exact:true}).waitFor();
      await page.reload({waitUntil:'domcontentloaded'});
      await quote.getByText('320 ₽',{exact:true}).waitFor();
      assert.equal(await quote.getByRole('radio',{name:'Стенд · Северный пункт'}).isChecked(),true);
      await quote.getByRole('radio',{name:'Стенд · Южный пункт'}).check();
      assert.equal(await quote.getByText('320 ₽',{exact:true}).count(),0);
      await calculate.click();
      await quote.getByText('440 ₽',{exact:true}).waitFor();
      await quote.getByRole('radio',{name:'Учебный пункт СДЭК',exact:true}).check();
      assert.equal(await quote.getByText('440 ₽',{exact:true}).count(),0);
      await calculate.click();
      await quote.getByText('510 ₽',{exact:true}).waitFor();
      await quote.getByText('Учебный API СДЭК',{exact:true}).waitFor();
      await quote.getByText('Учебный адрес пункта СДЭК',{exact:true}).waitFor();
      await quote.getByText(/Оплата и отправка с доставкой пока недоступны/).waitFor();
      const pickupPay=page.getByRole('button',{name:'Начать тестовую оплату',exact:true});
      await pickupPay.waitFor();
      await quote.getByRole('button',{name:'Подтвердить пункт и сумму'}).click();
      await quote.getByText('Пункт выдачи подтверждён',{exact:true}).waitFor();
      await pickupPay.waitFor({state:'hidden'});
      await page.reload({waitUntil:'domcontentloaded'});
      await quote.getByText('Пункт выдачи подтверждён',{exact:true}).waitFor();
      await quote.getByText('Учебный API СДЭК',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await quote.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
      await quote.screenshot({path:path.join(output,`MARKET-DELIVERY-${width}.png`)});
      await quote.getByRole('button',{name:'Отменить выбор доставки'}).click();
      await pickupPay.waitFor();
      row.deliveryPreview='exact point and fee confirmed and restored, pickup payment blocked until clear';
     }
     if(role==='PARTICIPANT'&&route.startsWith('/market/orders/fixture-provider-')){
      const consent=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await consent.isVisible())await consent.click();
      const panel=page.getByRole('region',{name:'Оплата заказа',exact:true});
      const late=route.endsWith('-late'),initialResolveCount=providerPreview.resolveCalls;
      const click=async button=>{await button.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await button.click();};
      await panel.getByText('Стенд USD Market · без списаний',{exact:true}).waitFor();
      if(!late){
       await click(panel.getByRole('button',{name:'Начать тестовую оплату',exact:true}));
       await panel.getByText('Ждём ответ платёжного стенда',{exact:true}).waitFor();
      }
      await click(panel.getByRole('button',{name:'Имитировать оплату',exact:true}));
      if(late)await panel.getByText('Ответ пришёл поздно. Заказ не передан в выдачу',{exact:true}).waitFor();
      else{
       await panel.getByRole('alert').getByText(/Ответ не пришёл/).waitFor();
       assert.equal(await panel.getByRole('button',{name:'Имитировать оплату',exact:true}).count(),0);
       await click(panel.getByRole('button',{name:'Проверить состояние',exact:true}));
       await panel.getByText('Тестовая оплата подтверждена',{exact:true}).waitFor();
      }
      await panel.getByText('Зарегистрирован на стенде',{exact:true}).waitFor();
      assert.equal(providerPreview.resolveCalls,initialResolveCount+1,'read-back must not repeat payment');
      assert.equal(await panel.getByRole('link').count(),0,'no external checkout links in preview');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await panel.screenshot({path:path.join(output,`MARKET-PROVIDER-${width}-${late?'expired':'recovered'}.png`)});
      row.providerPreview=late?'late response: no release':'lost response recovered by read-back without repeat';
     }
     if(role==='PARTICIPANT'&&route==='/market/orders/fixture-return-order'){
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await essential.isVisible())await essential.click();
      const returns=page.getByRole('region',{name:'Тестовые возвраты заказа',exact:true});
      const form=returns.getByRole('form',{name:'Заявка на тестовый возврат',exact:true});
      await form.getByRole('textbox',{name:'Причина',exact:true}).fill('Тестовый возврат покупателя');
      const send=form.getByRole('button',{name:'Запросить тестовый возврат',exact:true});
      await send.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await send.click();
      await returns.getByText('Заявка на тестовый возврат отправлена.',{exact:true}).waitFor();
      await returns.screenshot({path:path.join(output,`MARKET-${width}-returns.png`)});
      row.marketReturn='issued-item-only return request, no real refund';
     }
     if(role==='PARTICIPANT'&&route==='/market/orders/fixture-courier-order'){
      const summary=page.getByRole('region',{name:'Сумма тестового заказа',exact:true});
      await summary.getByText(/1.700.*₽/).waitFor();
      await summary.getByText(/290.*₽/).waitFor();
      await summary.getByText(/1.990.*₽/).waitFor();
      await summary.getByText(/Это не кассовый чек/).waitFor();
      await summary.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
      await summary.screenshot({path:path.join(output,`USD-MARKET-BUYER-PAYMENT-${width}.png`)});
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await essential.isVisible())await essential.click();
      const tracked=page.getByRole('region',{name:'Тестовая доставка заказа',exact:true});
      await tracked.getByRole('status').getByText('Доставлено',{exact:true}).waitFor();
      await tracked.getByText('USD-TST-ABBABBABBABB',{exact:true}).waitFor();
      await tracked.getByRole('button',{name:'Обновить статус доставки',exact:true}).click();
      await tracked.getByRole('status').getByText('Доставлено',{exact:true}).waitFor();
      await tracked.screenshot({path:path.join(output,`MARKET-COURIER-${width}.png`)});
     }
     if(role==='PARTICIPANT'&&route==='/market/orders/fixture-offline-order'){
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await essential.isVisible())await essential.click();
      const offline=page.getByRole('region',{name:'Локальный тестовый QR',exact:true});
      await offline.getByRole('button',{name:'Показать локальный QR',exact:true}).click();
      await offline.getByRole('img',{name:'Локальный QR-код тестового заказа',exact:true}).waitFor();
      assert.equal(await offline.getByRole('button',{name:'Показать QR и PIN',exact:true}).count(),0);
      await offline.screenshot({path:path.join(output,`MARKET-OFFLINE-QR-${width}.png`)});
     }
     if(role==='PARTICIPANT'&&route==='/market/product/fixture-shirt'){
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await essential.isVisible())await essential.click();
      const offered=page.getByRole('region',{name:'Тестовый предзаказ',exact:true});
      await offered.getByRole('button',{name:'Записать тестовую заявку',exact:true}).click();
      await offered.getByText('Заявка записана.',{exact:false}).waitFor();
      await offered.screenshot({path:path.join(output,`MARKET-PREORDER-${width}.png`)});
     }
     if(role==='PARTICIPANT'&&route==='/market/orders?view=preorders'){
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await essential.isVisible())await essential.click();
      const own=page.getByRole('region',{name:'Мои тестовые предзаказы',exact:true});
      await own.getByRole('button',{name:'Отозвать заявку',exact:true}).click();
      await own.getByText('Заявка отменена.',{exact:true}).waitFor();
     }
     if((role===null||role==='PARTICIPANT')&&route==='/market/desk'){
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await essential.isVisible())await essential.click();
      if(role===null){
       await page.getByRole('link',{name:'Войти в USD',exact:true}).waitFor();
       assert.equal(await page.getByRole('textbox',{name:'Номер или QR заказа',exact:true}).count(),0);
      }else{
       const desk=page.getByRole('region',{name:'Тестовая выдача',exact:true});
       await desk.getByRole('textbox',{name:'Номер или QR заказа',exact:true}).fill('USD-MARKET/1/12345678-9abc-4def-8abc-123456789abc/0123456789');
       await desk.getByRole('button',{name:'Найти тестовый заказ',exact:true}).click();
       await desk.getByText('Выдача на этапе · Тестовый этап USD',{exact:true}).waitFor();
       assert.equal(await page.getByRole('link',{name:'Управление',exact:true}).count(),0);
       await desk.getByRole('button',{name:'Подтвердить тестовую выдачу',exact:true}).click();
       await desk.getByText(/Тестовый заказ уже выдан/).waitFor();
       await desk.screenshot({path:path.join(output,`MARKET-DESK-${width}.png`)});
      }
     }
     if(role==='ADMIN'&&route==='/admin/market'){
      const consentMarket=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await consentMarket.isVisible())await consentMarket.click();
      const areas=page.getByRole('navigation',{name:'Области управления USD Market',exact:true});
      const chooseArea=async label=>{
       const item=areas.getByRole('button',{name:label,exact:true});
       await item.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
       await item.click();
      };
      assert.equal(await page.getByRole('button',{name:'Автономная выдача',exact:true}).count(),0,'catalog does not render unrelated market actions');
      await chooseArea('Склад');
      await page.getByRole('button',{name:'Остатки',exact:true}).click();
      const stock=page.getByRole('form',{name:'Движение товара',exact:true});
      await stock.getByRole('combobox',{name:'Точка получения',exact:true}).selectOption('fixture-point');
      await stock.getByRole('combobox',{name:'Вариант товара',exact:true}).selectOption('fixture-sku');
      await stock.getByRole('spinbutton',{name:'Количество',exact:true}).fill('1');
      await stock.getByRole('textbox',{name:'Причина',exact:true}).fill('Тестовый приход');
      await stock.getByRole('button',{name:'Записать движение',exact:true}).click();
      await page.getByRole('region',{name:'История движений',exact:true}).getByText(/Тестовый приход/).waitFor();
      await chooseArea('Получение');
      await page.getByRole('button',{name:'Заказы',exact:true}).click();
      const board=page.getByRole('region',{name:'Тестовые заказы USD Market',exact:true});
      const filters=board.getByRole('form',{name:'Фильтры тестовых заказов',exact:true});
      await filters.getByRole('searchbox',{name:'Номер заказа',exact:true}).fill('1234');
      await filters.getByRole('combobox',{name:'Оплата и резерв',exact:true}).selectOption('TEST_PAID');
      await filters.getByRole('combobox',{name:'Способ получения',exact:true}).selectOption('EVENT');
      await filters.getByRole('button',{name:'Найти заказы',exact:true}).click();
      await board.getByRole('heading',{name:'Заказ №12345678',exact:true}).waitFor();
      await board.getByText('В работе: 1 · Завершено: 0',{exact:true}).waitFor();
      await filters.getByRole('combobox',{name:'Этап',exact:true}).selectOption('stage1');
      assert.equal(await filters.getByRole('combobox',{name:'Способ получения',exact:true}).isDisabled(),true);
      await filters.getByRole('combobox',{name:'Выдача на этапе',exact:true}).selectOption('1');
      assert.equal(await filters.getByRole('combobox',{name:'Оплата и резерв',exact:true}).isDisabled(),true);
      await filters.getByRole('button',{name:'Найти заказы',exact:true}).click();
      const summary=board.getByRole('region',{name:'Сводка выдачи по этапу',exact:true});
      await summary.getByText('1 заказ · остаток 2 шт.',{exact:true}).waitFor();
      await summary.getByText(/до загрузки журнала/).waitFor();
      await summary.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
      await summary.screenshot({path:path.join(output,`MARKET-STAGE-HANDOFF-${width}.png`)});
      await board.screenshot({path:path.join(output,`MARKET-ORDER-BOARD-${width}.png`)});
      await board.getByRole('button',{name:'Открыть в выдаче',exact:true}).click();
      assert.equal(new URL(page.url()).searchParams.get('tab'),'issue');
      const desk=page.getByRole('region',{name:'Тестовая выдача',exact:true});
      assert.equal(await desk.getByRole('textbox',{name:'Номер или QR заказа'}).inputValue(),'12345678-9abc-4def-8abc-123456789abc');
      await desk.getByRole('textbox',{name:'Номер или QR заказа'}).fill('USD-MARKET/1/12345678-9abc-4def-8abc-123456789abc/0123456789');
      await desk.getByRole('button',{name:'Найти тестовый заказ'}).click();
      await desk.getByRole('spinbutton',{name:/К выдаче:/}).fill('1');
      await desk.getByRole('button',{name:'Подтвердить тестовую выдачу'}).click();
      await desk.getByText(/Часть тестового заказа выдана/).waitFor();
      await desk.getByText(/выдано 1 из 2/).waitFor();
      const returnsTab=page.getByRole('button',{name:'Тестовые возвраты',exact:true});
      await returnsTab.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await returnsTab.click();
      const returns=page.getByRole('region',{name:'Возвраты магазина',exact:true});
      await returns.getByRole('button',{name:'Принять в карантин',exact:true}).click();
      await returns.getByRole('button',{name:'Подтвердить: Принять в карантин',exact:true}).click();
      await returns.getByRole('status').getByText('Принят в карантин.',{exact:true}).waitFor();
      await chooseArea('Склад');
      const transferTab=page.getByRole('button',{name:'Перемещения',exact:true});
      await transferTab.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await transferTab.click();
      const transit=page.getByRole('region',{name:'Перемещения товара',exact:true});
      await transit.getByText('В пути',{exact:false}).first().waitFor();
      await transit.getByRole('button',{name:'Принять на точке',exact:true}).click();
      await transit.getByRole('textbox',{name:'Причина завершения',exact:true}).fill('Сверено тестовое количество');
      await transit.getByRole('button',{name:'Подтвердить приёмку',exact:true}).click();
      await transit.getByText('Принято на точке.',{exact:true}).waitFor();
      await transit.screenshot({path:path.join(output,`MARKET-TRANSFER-${width}.png`)});
      const reports=page.getByRole('button',{name:'Отчёт по складу',exact:true});
      await reports.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await reports.click();
      const stockReport=page.getByRole('region',{name:'Складской отчёт',exact:true});
      await stockReport.getByRole('region',{name:'Таблица складских остатков'}).getByText(/Футболка USD/).waitFor();
      const downloadIntent=page.waitForEvent('download');
      await stockReport.getByRole('button',{name:'Скачать CSV по фильтрам'}).click();
      assert.equal((await downloadIntent).suggestedFilename(),'USD-Market-остатки-тест.csv');
      await stockReport.getByRole('checkbox',{name:'Только низкий остаток',exact:true}).check();
      await stockReport.getByRole('spinbutton',{name:'Доступно не больше, шт.',exact:true}).fill('0');
      await stockReport.getByRole('button',{name:'Показать остатки',exact:true}).click();
      await stockReport.getByText('Для выбранных условий остатков нет.',{exact:true}).waitFor();
      const journalTab=page.getByRole('button',{name:'Журнал движений',exact:true});
      await journalTab.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await journalTab.click();
      const journal=page.getByRole('region',{name:'Журнал складских движений'});
      const journalEntries=journal.getByRole('region',{name:'Записи складских движений'});
      await journalEntries.getByText('Фактически на полке три единицы',{exact:true}).waitFor();
      await journal.getByLabel('С даты',{exact:true}).fill('2026-12-11');
      await journal.getByLabel('Точка',{exact:true}).selectOption('fixture-point');
      const skuFilter=journal.getByLabel('Артикул варианта',{exact:true});
      await skuFilter.fill(await journalEntries.getByText(/^USD-SHIRT-/).innerText());
      await journal.getByLabel('Тип движения',{exact:true}).selectOption('CYCLE_COUNT');
      await journal.getByRole('button',{name:'Показать движения',exact:true}).click();
      await journalEntries.getByText('Сотрудник: Тестовый сотрудник',{exact:true}).waitFor();
      if(AxeBuilder){
       const axe=await new AxeBuilder({page}).include('section[aria-label="Журнал складских движений"]')
        .withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
       assert.deepEqual(axe.violations.map(item=>item.id),[],'stock journal has no scoped WCAG A/AA violations');
      }
      await journalEntries.screenshot({path:path.join(output,`USD-MARKET-JOURNAL-${width}.png`)});
      await skuFilter.fill('NO-MATCH');
      const journalDownload=page.waitForEvent('download');
      await journal.getByRole('button',{name:'Скачать CSV журнала',exact:true}).click();
      assert.equal((await journalDownload).suggestedFilename(),'USD-Market-движения-тест.csv');
      await journal.getByRole('button',{name:'Показать движения',exact:true}).click();
      await journal.getByText('За выбранный период таких движений нет.',{exact:true}).waitFor();
      const receivingTab=page.getByRole('button',{name:'Поставки',exact:true});
      await receivingTab.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await receivingTab.click();
      const receiving=page.getByRole('region',{name:'Поставщики и приходные партии',exact:true});
      const lotForm=receiving.getByRole('form',{name:'Приход новой партии'});
      await lotForm.getByRole('combobox',{name:'Поставщик',exact:true}).selectOption('fixture-supplier');
      await lotForm.getByRole('combobox',{name:'Товар',exact:true}).selectOption('fixture-sku');
      await lotForm.getByRole('combobox',{name:'Склад',exact:true}).selectOption('fixture-point');
      await lotForm.getByRole('textbox',{name:'Код партии'}).fill('LOT-23');
      await lotForm.getByLabel('Дата прихода',{exact:true}).fill('2026-12-13');
      await lotForm.getByRole('spinbutton',{name:'Количество'}).fill('2');
      await lotForm.getByRole('textbox',{name:'Закупка за штуку, ₽'}).fill('600');
      const saveLot=lotForm.getByRole('button',{name:'Записать тестовый приход',exact:true});
      await saveLot.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await saveLot.click();
      await receiving.getByText('Тестовый приход записан. Остаток обновлён один раз.',{exact:true}).waitFor();

      const countTab=page.getByRole('button',{name:'Инвентаризация',exact:true});
      await countTab.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await countTab.click();
      const countPanel=page.getByRole('region',{name:'Инвентаризация USD Market',exact:true});
      const picker=countPanel.getByRole('form',{name:'Позиция для сверки',exact:true});
      await picker.getByRole('combobox',{name:'Точка',exact:true}).selectOption('fixture-point');
      await picker.getByRole('combobox',{name:'Товар',exact:true}).selectOption('fixture-sku');
      await picker.getByRole('button',{name:'Открыть сверку',exact:true}).click();
      const countForm=countPanel.getByRole('form',{name:'Сверка физического остатка',exact:true});
      const shelf=countForm.getByRole('spinbutton',{name:'Фактически на полке, шт.',exact:true});
      await shelf.fill('1');
      await countForm.getByRole('textbox',{name:'Причина сверки',exact:true}).fill('Сверка тестовой полки');
      await countForm.getByText('Насчитано меньше резерва. Проверьте полку и заказы.',{exact:true}).waitFor();
      const submitCount=countForm.getByRole('button',{name:'Подтвердить сверку',exact:true});
      assert.equal(await submitCount.isDisabled(),true);
      await shelf.fill('3');
      await countForm.getByText('Изменение на полке: -1 шт. Резерв не изменится.',{exact:true}).waitFor();
      await submitCount.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await submitCount.click();
      await countPanel.getByText('Сверка записана. Изменение на полке: -1 шт.',{exact:true}).waitFor();
      await countPanel.getByText('Сверка тестовой полки',{exact:true}).waitFor();
      await countPanel.screenshot({path:path.join(output,`MARKET-COUNT-${width}.png`)});

      await chooseArea('Каталог');
      const labelTab=page.getByRole('button',{name:'Этикетки',exact:true});
      await labelTab.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await labelTab.click();
      const labels=page.getByRole('region',{name:'Этикетки USD Market',exact:true});
      const format=labels.getByRole('form',{name:'Параметры этикетки',exact:true});
      await format.getByRole('combobox',{name:'Вариант для этикетки',exact:true}).selectOption('fixture-sku');
      await format.getByRole('spinbutton',{name:'Число копий',exact:true}).fill('2');
      const labelPreview=labels.getByRole('region',{name:'Предпросмотр этикетки',exact:true});
      await labelPreview.getByText('USD-SHIRT-M',{exact:true}).waitFor();
      assert.equal(await page.locator('.usd-market-label-paper svg').count(),2);
      assert.equal(await page.locator('.usd-market-label-paper').isVisible(),false);
      await page.evaluate(()=>{window.print=()=>document.body.dataset.marketPrint='called'});
      await format.getByRole('button',{name:'Печать этикеток',exact:true}).click();
      assert.equal(await page.locator('body').getAttribute('data-market-print'),'called');
      await page.emulateMedia({media:'print'});
      assert.equal(await page.locator('.usd-market-label-paper').isVisible(),true);
      assert.equal(await labels.isVisible(),false,'the admin interface must not appear on the print sheet');
      const pdf=await page.pdf({path:path.join(output,`MARKET-LABEL-${width}.pdf`),format:'A4',printBackground:true});
      assert.ok(pdf.length>3000);
      await page.emulateMedia({media:'screen'});
      await labelPreview.screenshot({path:path.join(output,`MARKET-LABEL-${width}.png`)});
      await format.getByRole('combobox',{name:'Вариант для этикетки',exact:true}).selectOption('fixture-label-ean');
      await labelPreview.getByRole('img',{name:'Штрихкод EAN-13 4006381333931',exact:true}).waitFor();
      await labelPreview.getByText('USD-SHIRT-L',{exact:true}).waitFor();
      await labelPreview.screenshot({path:path.join(output,`MARKET-EAN-${width}.png`)});

      await chooseArea('Получение');
      const accessTab=page.getByRole('button',{name:'Сотрудники выдачи',exact:true});
      await accessTab.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await accessTab.click();
      const access=page.getByRole('region',{name:'Сотрудники тестовой выдачи',exact:true});
      const grant=access.getByRole('form',{name:'Выдать доступ сотруднику',exact:true});
      await grant.getByRole('textbox',{name:'Почта аккаунта USD',exact:true}).fill('staff@example.invalid');
      await grant.getByRole('combobox',{name:'Точка выдачи',exact:true}).selectOption('fixture-point');
      await grant.getByRole('combobox',{name:'Способ получения',exact:true}).selectOption('EVENT');
      await grant.getByRole('button',{name:'Открыть доступ на 24 часа',exact:true}).click();
      await access.getByText('Доступ к тестовой выдаче открыт на 24 часа.',{exact:true}).waitFor();
      await access.getByRole('button',{name:'Отозвать доступ',exact:true}).click();
      await access.getByText('Доступ к тестовой выдаче отозван.',{exact:true}).waitFor();

      const shippingTab=page.getByRole('button',{name:'Доставка',exact:true});
      await shippingTab.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await shippingTab.click();
      const courier=page.getByRole('region',{name:'Тестовые отправления',exact:true});
      for(const [label,result] of [
       ['Отметить сборку','Тестовый заказ: собрано.'],
       ['Отметить отправку','Тестовый заказ: в пути.'],
       ['Отметить получение','Тестовый заказ: доставлено.'],
      ]){
       await courier.getByRole('button',{name:label,exact:true}).click();
       await courier.getByRole('button',{name:'Подтвердить: '+label.toLowerCase(),exact:true}).click();
       await courier.getByText(result,{exact:true}).waitFor();
      }
      await courier.getByText('USD-TST-ABBABBABBABB',{exact:true}).waitFor();

      await chooseArea('Оплаты');
      assert.equal(new URL(page.url()).searchParams.get('tab'),'settlement');
      await page.reload();
      const settle=page.getByRole('region',{name:'Сверка тестовых оплат',exact:true});
      await settle.getByRole('region',{name:'Дни тестовой сверки',exact:true}).getByRole('table').waitFor();
      const demand=settle.getByRole('region',{name:'Резервы и повторные покупки',exact:true});
      await demand.getByText('3 · 60%',{exact:true}).waitFor();
      await demand.getByText('2 · 66,7%',{exact:true}).waitFor();
      if(AxeBuilder){
       const axe=await new AxeBuilder({page}).include('section[aria-label="Резервы и повторные покупки"]')
        .withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
       assert.deepEqual(axe.violations.map(item=>item.id),[],'Market demand has no scoped WCAG violations');
      }
      await demand.screenshot({path:path.join(output,`USD-MARKET-DEMAND-${width}.png`)});
      const exportIntent=page.waitForEvent('download');
      await settle.getByRole('button',{name:'Скачать CSV сверки',exact:true}).click();
      assert.equal((await exportIntent).suggestedFilename(),'USD-Market-тестовые-оплаты.csv');
      await settle.screenshot({path:path.join(output,`MARKET-SETTLEMENT-${width}.png`)});
      await settle.getByLabel('По дату',{exact:true}).fill('2026-11-19');
      await settle.getByRole('button',{name:'Показать сверку',exact:true}).click();
      await settle.getByText('За выбранный период тестовых операций нет.',{exact:true}).waitFor();
      await demand.getByText('0 · Н/д',{exact:true}).last().waitFor();

      await chooseArea('Получение');
      const offlineTab=page.getByRole('button',{name:'Автономная выдача',exact:true});
      await offlineTab.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await offlineTab.click();
      const offlineAdmin=page.getByRole('region',{name:'Репетиция автономной выдачи',exact:true});
      const pack=offlineAdmin.getByRole('form',{name:'Пакет тестового терминала',exact:true});
      await pack.getByRole('combobox',{name:'Точка этапа',exact:true}).selectOption('fixture-point');
      await pack.getByRole('textbox',{name:'Имя терминала',exact:true}).fill('stage-terminal-1');
      await pack.getByRole('textbox',{name:'Открытый ключ тестового терминала',exact:true}).fill('SYNTHETIC PUBLIC KEY');
      await pack.getByRole('checkbox',{name:/Футболка USD/}).check();
      const batchDownload=page.waitForEvent('download');
      const packButton=pack.getByRole('button',{name:'Скачать пакет и закрепить заказы',exact:true});
      await packButton.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await packButton.click();
      assert.match((await batchDownload).suggestedFilename(),/^USD-Market-репетиция-.*\.json$/);
      await offlineAdmin.getByText('Пакет скачан. Выбранные заказы остались в резерве у терминала.',{exact:true}).waitFor();
      await offlineAdmin.getByRole('button',{name:'Принять журнал',exact:true}).click();
      const receipt=offlineAdmin.getByRole('form',{name:'Импорт подписанного журнала',exact:true});
      await receipt.getByLabel('Журнал с подписью закрытия',{exact:true}).setInputFiles({name:'fixture-journal.json',mimeType:'application/json',
       buffer:Buffer.from(JSON.stringify({journal:[],seal:{fixture:true}}))});
      await receipt.getByRole('button',{name:'Подтвердить сверку журнала',exact:true}).click();
      await offlineAdmin.getByText('Журнал принят. Выдано: 0. Возвращено в онлайн-выдачу: 1.',{exact:true}).waitFor();

      await chooseArea('Каталог');
      await areas.screenshot({path:path.join(output,`MARKET-AREAS-${width}.png`)});
      const preorderTab=page.getByRole('button',{name:'Предзаказы',exact:true});
      await preorderTab.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await preorderTab.click();
      const preorders=page.getByRole('region',{name:'Тестовые предзаказы магазина',exact:true});
      const terms=preorders.getByRole('form',{name:'Настроить сбор предзаказов',exact:true});
      await terms.getByRole('combobox',{name:'Вариант для предзаказа',exact:true}).selectOption('fixture-sku');
      await terms.getByRole('spinbutton',{name:'Лимит единиц под заявки, шт.',exact:true}).fill('10');
      await terms.getByLabel('Принимать заявки до',{exact:true}).fill('2026-11-26');
      await terms.getByLabel('Ориентир поступления',{exact:true}).fill('2026-12-02');
      await terms.getByRole('button',{name:'Открыть сбор заявок',exact:true}).click();
      await preorders.getByText('Сбор тестовых заявок открыт. Остатки не изменились.',{exact:true}).waitFor();
      await preorders.getByRole('button',{name:'Закрыть сбор заявок',exact:true}).click();
      await preorders.getByText('Сбор закрыт. Принятые заявки остались в истории.',{exact:true}).waitFor();

      const items=page.getByRole('button',{name:'Товары',exact:true});
      await items.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await items.click();
      const variantsCsv=page.getByRole('button',{name:'Варианты CSV',exact:true});
      await variantsCsv.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await variantsCsv.click();
      const batchCsv=page.getByRole('region',{name:'CSV вариантов товара',exact:true});
      const templateLink=page.waitForEvent('download');
      await batchCsv.getByRole('button',{name:'Скачать шаблон',exact:true}).click();
      assert.equal((await templateLink).suggestedFilename(),'USD-Market-шаблон-CSV.csv');
      await batchCsv.getByLabel('Файл вариантов CSV',{exact:true}).setInputFiles({name:'fixture-variants.csv',mimeType:'text/csv',
       buffer:Buffer.from('SKU;Вариант;Штрихкод;Цена_коп;Активен\r\nUSD-SHIRT-NEW;Чёрная · S;;145000;1\r\n')});
      await batchCsv.getByText('Добавим: 1. Обновим: 0. Без изменений: 0. Конфликты: 0.',{exact:true}).waitFor();
      await batchCsv.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
      await batchCsv.screenshot({path:path.join(output,`MARKET-CSV-${width}.png`)});
      await batchCsv.getByRole('button',{name:'Применить изменения',exact:true}).click();
      await batchCsv.getByText('Импорт готов. Добавлено: 1. Обновлено: 0. Остатки не менялись.',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Фото товара',exact:true}).click();
      const cover=page.getByRole('form',{name:'Обложка товара',exact:true});
      await cover.getByLabel('Выбрать фото товара',{exact:true}).setInputFiles({name:'fixture-merch.png',mimeType:'image/png',buffer:pngFixture});
      await cover.getByRole('img',{name:'Предпросмотр фото товара',exact:true}).evaluate(node=>node.decode());
      await cover.getByRole('button',{name:'Сохранить фото',exact:true}).click();
      await cover.getByText('Фото товара сохранено.',{exact:true}).waitFor();
      await cover.getByRole('button',{name:'Убрать фото',exact:true}).click();
      await cover.getByText('Фото убрано из карточки.',{exact:true}).waitFor();
     }
     if((role===null||role==='PARTICIPANT')&&route==='/tools?tool=energy'){
      const panel=page.getByRole('region',{name:'Калькуляторы USD'});
      const consentTool=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await consentTool.isVisible())await consentTool.click();
      if(role==='PARTICIPANT'){
       await page.goto(base+'/equipment?category=GENERATOR');
       const model=page.getByRole('link',{name:'Карточка модели',exact:true});
       await model.click();
       await page.getByRole('heading',{name:'Synthetic power Тестовый генератор',level:1}).waitFor();
       await page.getByRole('link',{name:'Оценить потребление системы',exact:true}).click();
       await page.waitForURL(address=>address.pathname==='/tools'&&address.searchParams.get('tool')==='energy');
       const guide=panel.getByRole('link',{name:'USD Wiki: Установка',exact:true});
       await guide.click();
       await page.getByRole('navigation',{name:'Темы базы знаний'}).getByRole('link',{name:'Установка',exact:true}).waitFor();
       assert.equal(await page.getByRole('navigation',{name:'Темы базы знаний'}).getByRole('link',{name:'Установка',exact:true}).getAttribute('aria-current'),'page');
       await page.goBack();
      }
      const calculator=panel.getByRole('form',{name:'Энергопотребление',exact:true});
      await calculator.getByRole('textbox',{name:'Напряжение источника, В',exact:true}).fill('12,5');
      const calculate=calculator.getByRole('button',{name:'Рассчитать',exact:true});
      await calculate.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
      await calculate.click();
      const resultRegion=panel.getByRole('region',{name:'Результат расчёта',exact:true});
      await resultRegion.getByText('100 А',{exact:true}).waitFor();
      await resultRegion.getByText('625 Вт·ч',{exact:true}).waitFor();
      if(role==='PARTICIPANT'){
       const store=resultRegion.getByRole('form',{name:'Сохранение расчёта',exact:true});
       await store.getByRole('combobox',{name:'Автомобиль',exact:true}).selectOption('car1');
       await store.getByRole('textbox',{name:'Название расчёта',exact:true}).fill('Расчёт тока');
       const submit=store.getByRole('button',{name:'Сохранить в гараже',exact:true});
       await submit.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
       await submit.click();
       const openSaved=store.getByRole('link',{name:'Открыть расчёты в гараже',exact:true});
       await openSaved.waitFor();
       await panel.screenshot({path:path.join(output,`GARAGE-${width}-tools.png`)});
       await openSaved.click();
       await page.waitForURL(address=>address.pathname==='/participant/car'&&address.searchParams.get('carId')==='car1'&&address.searchParams.get('section')==='calculations');
       const saved=page.getByRole('region',{name:'Расчёты в гараже',exact:true});
       await saved.getByRole('heading',{name:'Расчёт тока',exact:true}).waitFor();
       const entry=saved.getByRole('listitem').filter({has:page.getByRole('heading',{name:'Расчёт тока',exact:true})});
       await entry.getByText('100 А',{exact:true}).waitFor();
       const editLink=entry.getByRole('link',{name:'Открыть и пересчитать',exact:true});
       await entry.getByText('Исходные параметры',{exact:true}).click();
       await entry.getByText('12,5',{exact:true}).waitFor();
       await editLink.click();
       const savedEditor=page.getByRole('region',{name:'Сохранённый расчёт',exact:true});
       const savedVoltage=savedEditor.getByRole('textbox',{name:'Напряжение источника, В',exact:true});
       assert.equal(await savedVoltage.inputValue(),'12,5');
       assert.equal(await savedEditor.getByRole('combobox',{name:'Автомобиль',exact:true}).count(),0);
       await savedVoltage.fill('10');
       await savedEditor.getByRole('button',{name:'Рассчитать',exact:true}).click();
       await savedEditor.getByText('125 А',{exact:true}).waitFor();
       await savedEditor.getByRole('textbox',{name:'Название расчёта',exact:true}).fill('Уточнённый расчёт тока');
       const update=savedEditor.getByRole('button',{name:'Сохранить изменения',exact:true});
       await update.click();
       await savedEditor.getByText('Ответ не получен. Повторите сохранение.',{exact:true}).waitFor();
       await update.click();
       await savedEditor.getByText('Изменения расчёта сохранены.',{exact:false}).waitFor();
       await savedEditor.getByRole('heading',{name:'Уточнённый расчёт тока',exact:true}).waitFor();
       assert.equal(calculationCreates,1);
       assert.equal(calculationPatches,2);
       await page.reload({waitUntil:'networkidle'});
       assert.equal(await savedVoltage.inputValue(),'10');
       await savedEditor.getByText('125 А',{exact:true}).waitFor();
       await savedEditor.screenshot({path:path.join(output,`GARAGE-${width}-reopened-calculation.png`)});
       await savedEditor.getByRole('link',{name:'К расчётам в гараже',exact:true}).click();
       await saved.getByRole('listitem').filter({hasText:'Уточнённый расчёт тока'}).getByText('125 А',{exact:true}).waitFor();
       const old=saved.getByRole('listitem').filter({hasText:'Прежний расчёт без параметров'});
       await old.getByRole('link',{name:'Открыть сохранённый результат',exact:true}).click();
       await page.getByText('Исходные параметры этой записи недоступны. Сохранённый результат не изменён.',{exact:true}).waitFor();
       assert.equal(await page.getByRole('button',{name:'Сохранить изменения',exact:true}).count(),0);
       secondCarVisible=true;
       await page.goto(base+'/participant/car?carId=calc-second-car&section=calculations');
       await page.getByRole('heading',{name:'Toyota Crown',exact:true}).waitFor();
       await saved.getByText('Сохранённых расчётов пока нет.',{exact:true}).waitFor();
       assert.equal(await saved.getByRole('heading',{name:'Расчёт тока',exact:true}).count(),0);
       assert.equal(calculationCreates,1);
       secondCarVisible=false;
       row.savedCalculation='reopen inputs, edit same id with lost-response retry, refresh, preserved legacy, second vehicle isolated';
      }else{
       await resultRegion.getByRole('link',{name:'Войти, чтобы сохранить',exact:true}).waitFor();
       assert.equal(await resultRegion.getByRole('form',{name:'Сохранение расчёта',exact:true}).count(),0);
       for(const [kind,label,value] of [
        ['impedance','Сопротивление','2 Ом'],['box-volume','Объём короба','44,589 л'],['port','Фазоинвертор','19,995 см'],
       ]){
        const tab=panel.getByRole('navigation',{name:'Выбор калькулятора'}).getByRole('link',{name:label,exact:true});
        await tab.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await tab.click();
        await page.waitForURL(address=>address.searchParams.get('tool')===kind);
        const button=panel.getByRole('form',{name:label,exact:true}).getByRole('button',{name:'Рассчитать',exact:true});
        await button.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await button.click();
        await resultRegion.getByText(value,{exact:true}).first().waitFor();
       }

      }
     }
     if(role===null&&route==='/equipment'){
      const catalog=page.getByRole('region',{name:'Каталог оборудования',exact:true});
      const keepEssential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await keepEssential.isVisible())await keepEssential.click();
      await catalog.getByRole('searchbox',{name:'Модель или марка',exact:true}).fill('Reference');
      await catalog.getByRole('combobox',{name:'Категория',exact:true}).selectOption('SUBWOOFER');
      await catalog.getByRole('button',{name:'Найти',exact:true}).click();
      await page.waitForURL(address=>address.searchParams.get('q')==='Reference'&&address.searchParams.get('category')==='SUBWOOFER');
      await catalog.getByRole('link',{name:'Карточка модели',exact:true}).click();
      await page.getByRole('heading',{name:'Alphard Reference 12',level:1}).waitFor();
      await page.getByRole('region',{name:'Характеристики',exact:true}).getByText('12 дюймов',{exact:true}).waitFor();
      await page.getByRole('region',{name:'Установки',exact:true}).getByRole('link',{name:'Lada Vesta'}).waitFor();
      const scores=page.getByRole('region',{name:'Официальные замеры',exact:true});
      await scores.getByText('154,12 дБ',{exact:true}).waitFor();
      await page.locator('.public-equipment-detail').screenshot({path:path.join(output,`GARAGE-${width}-equipment.png`)});
      await scores.getByRole('link',{name:'м/с',exact:true}).click();
      await scores.getByText('Для выбранных условий опубликованных замеров нет.',{exact:true}).waitFor();
      assert.equal(await scores.getByText('154,12 дБ',{exact:true}).count(),0);
      await page.getByRole('link',{name:'Рассчитать сопротивление',exact:true}).waitFor();
      await page.getByRole('link',{name:'К каталогу оборудования',exact:true}).click();
      await page.waitForURL(address=>address.pathname==='/equipment'&&address.searchParams.get('q')==='Reference'&&address.searchParams.get('category')==='SUBWOOFER');
      assert.equal(await catalog.getByRole('searchbox',{name:'Модель или марка',exact:true}).inputValue(),'Reference');
     }
     if(role===null&&route==='/equipment?category=GENERATOR'){
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});if(await essential.isVisible())await essential.click();
      const catalog=page.getByRole('region',{name:'Каталог оборудования',exact:true});
      await catalog.getByRole('heading',{name:'Synthetic power Тестовый генератор'}).getByRole('link').click();
      await page.getByRole('region',{name:'Данные об установках',exact:true}).getByRole('heading',{name:'Пока только характеристики'}).waitFor();
      assert.equal(await page.getByRole('region',{name:'Официальные замеры',exact:true}).count(),0);
      row.powerCatalog='catalog-only no derived sports evidence';
     }
     if(role===null&&route==='/equipment?view=brands'){
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});if(await essential.isVisible())await essential.click();
      const brands=page.getByRole('region',{name:'Производители оборудования',exact:true});
      await brands.getByRole('searchbox',{name:'Название производителя'}).fill('Alphard');
      await brands.getByRole('button',{name:'Найти производителя'}).click();
      await page.waitForURL(/q=Alphard/);
      await brands.getByRole('heading',{name:'Alphard',exact:true}).waitFor();
      await brands.screenshot({path:path.join(output,`BRANDS-${width}.png`)});
      await brands.getByRole('link',{name:'Смотреть модели',exact:true}).click();
      await page.waitForURL(/brand=Alphard/);
      await page.getByRole('region',{name:'Каталог оборудования',exact:true}).getByText('Производитель:',{exact:false}).first().waitFor();
     }
     if(role==='PARTICIPANT'&&route==='/partners?view=studios'){
      await page.getByRole('region',{name:'Каталог студий USD Pro'}).waitFor();
      assert.equal(await page.getByRole('link',{name:'Кабинет студии',exact:true}).count(),0);
     }
     if(role==='PARTICIPANT'&&route==='/partners?view=studios&cabinet=1'){
      const cabinet=page.getByRole('region',{name:'Кабинет студии USD Pro'});
      await cabinet.getByRole('alert').getByRole('button',{name:'Повторить'}).click();
      await cabinet.getByText('Подтверждённых студий пока нет.',{exact:false}).waitFor();
      assert.equal(await cabinet.getByRole('alert').count(),0);
     }
     if(role==='PARTICIPANT'&&route==='/partners?view=studios&apply=1'){
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});if(await essential.isVisible())await essential.click();
      const form=page.getByRole('region',{name:'Заявка студии USD Pro',exact:true});
      await form.getByRole('textbox',{name:'Название студии',exact:true}).fill('Заявка студии USD');
      await form.getByRole('textbox',{name:'Город',exact:true}).fill('Тюмень');
      await form.getByRole('textbox',{name:'Услуги студии',exact:true}).fill('Установка');
      await form.getByRole('textbox',{name:'Ссылка для связи со студией',exact:true}).fill('https://example.invalid/pro-applicant');
      await form.getByRole('checkbox',{name:/Разрешаю редакции/}).check();
      const submit=form.getByRole('button',{name:'Отправить заявку',exact:true});
      await submit.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await submit.click();
      await form.getByText('Заявка передана редакции. Карточка пока не опубликована.',{exact:true}).waitFor();
      await form.screenshot({path:path.join(output,`STUDIO-APPLICATION-${width}.png`)});
     }
     if(role===null&&route==='/partners?view=studios'){
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});if(await essential.isVisible())await essential.click();
      const studios=page.getByRole('region',{name:'Каталог студий USD Pro'});
      await studios.getByRole('combobox',{name:'Город',exact:true}).selectOption('Тюмень');
      await studios.getByRole('button',{name:'Найти студию'}).click();
      await page.waitForURL(url=>url.searchParams.get('city')==='Тюмень');
      await studios.getByRole('link',{name:'Открыть карточку'}).click();
      await page.getByRole('heading',{name:'Тестовая студия USD'}).waitFor();
      const studio=page.getByRole('article',{name:'Карточка студии'});
      assert.equal(await studio.getByRole('link',{name:'Связаться со студией'}).getAttribute('href'),'https://example.invalid/studio/contact');
      await studio.screenshot({path:path.join(output,`STUDIOS-${width}.png`)});
      await studio.getByRole('link',{name:'Все студии USD Pro'}).click();
      await studios.waitFor();
     }
     if(role==='PARTICIPANT'&&['/participants/p1?community=1','/teams/USD%20Follow%20Team'].includes(route)){
      const team=route.startsWith('/teams');
      const section=page.getByRole('region',{name:team?'Обновления команды':'Обновления спортсмена',exact:true});
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await essential.isVisible())await essential.click();
      const f=section.getByRole('button',{name:team?'Подписка на команду':'Подписка на спортсмена',exact:true});
      await f.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await f.click();
      await section.getByText('Вы подписаны',{exact:true}).waitFor();
      const subscribed=section.getByRole('link',{name:'Мои подписки',exact:true});
      await subscribed.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await subscribed.click();
      if(team)await page.getByRole('region',{name:'Новости команд в подписках'}).getByRole('heading',{name:'Тестовая новость команды'}).waitFor();
      else await page.getByRole('region',{name:'Лента бортжурналов'}).getByRole('heading',{name:'Первый этап сборки'}).waitFor();
      row.communityFollow=team?'published team news in private account feed':'individual athlete updates in private account feed';
      await page.getByRole('region',{name:team?'Новости команд в подписках':'Лента бортжурналов'}).screenshot({path:path.join(output,`COMMUNITY-${width}-${team?'team':'athlete'}.png`)});
     }
     if(role==='PARTICIPANT'&&route==='/equipment/candidate-equipment-model'){
      const reviews=page.getByRole('region',{name:'Отзывы об оборудовании',exact:true});
      const essential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await essential.isVisible())await essential.click();
      await reviews.getByText('Тестовый опыт использования модели в автомобиле.',{exact:true}).waitFor();
      const open=reviews.getByRole('button',{name:'Мой отзыв',exact:true});
      await open.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await open.click();
      const form=reviews.getByRole('form',{name:'Ваш отзыв об оборудовании'});
      await form.getByRole('combobox',{name:'Оценка'}).selectOption('4');
      await form.getByRole('textbox',{name:'Опыт использования'}).fill('Тестовый опыт установки в двери автомобиля.');
      await form.getByRole('checkbox',{name:/После проверки отзыв/}).check();
      const submit=form.getByRole('button',{name:'Отправить редакции',exact:true});
      await submit.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await submit.click();
      await reviews.getByText('Отзыв отправлен редакции.',{exact:true}).waitFor();
      await reviews.screenshot({path:path.join(output,`EQUIPMENT-${width}-reviews.png`)});
      row.equipmentReview='review is separate from results and publication is explicit';
     }
     if(role==='ADMIN'&&route==='/admin/components?tab=reviews'){
      const desk=page.getByRole('region',{name:'Модерация отзывов',exact:true});
      await desk.getByRole('heading',{name:'Alphard Reference 12',exact:true}).waitFor();
      const publish=desk.getByRole('button',{name:'Опубликовать отзыв',exact:true});
      await publish.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await publish.click();
      await desk.getByText('Отзыв опубликован.',{exact:true}).waitFor();
      row.equipmentReviewModeration='existing catalog moderation and explicit publication';
     }
     if(role===null&&route==='/news?feed=wiki'){
      const wiki=page.getByRole('region',{name:'База знаний USD',exact:true});
      const search=wiki.getByRole('searchbox',{name:'Поиск по базе знаний'});
      await search.fill('объема');
      const story=wiki.getByRole('link',{name:'Расчёт объёма короба'});
      await story.waitFor();
      await search.fill('нет такого запроса');
      await wiki.getByText('Не нашли материалов по этому запросу').waitFor();
      await search.clear();
      await wiki.getByRole('link',{name:'Установка',exact:true}).click();
      await page.waitForURL(/topic=INSTALLATION/);
      await wiki.screenshot({path:path.join(output,`WIKI-${width}-catalog.png`)});
      await story.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await story.click();
      await page.getByRole('heading',{name:'Расчёт объёма короба',exact:true}).waitFor();
      await page.getByText('Редакция USD',{exact:false}).first().waitFor();
      const sources=page.getByRole('region',{name:'Источники статьи',exact:true});
      assert.equal(await sources.getByRole('link',{name:'Технический источник USD'}).getAttribute('href'),'https://example.invalid/fixture-wiki');
      await page.locator('.p-article').screenshot({path:path.join(output,`WIKI-${width}-article.png`)});
      await page.getByRole('link',{name:'К базе знаний',exact:true}).click();
      await wiki.waitFor();
      row.wiki='shareable topic, Russian search, authored article with verified date and source';
     }
     if(role===null&&route==='/news?feed=garage&view=following'){
      const feed=page.getByRole('region',{name:'Лента бортжурналов'});
      await feed.getByRole('link',{name:'Войти в USD',exact:true}).waitFor();
      assert.equal(await feed.getByRole('heading',{name:'Первый этап сборки'}).count(),0);
     }
     if(role===null&&route==='/news?feed=garage'){
      const feed=page.getByRole('region',{name:'Лента бортжурналов'});
      await feed.getByRole('heading',{name:'Первый этап сборки'}).waitFor();
      await feed.getByRole('img',{name:'Тестовый сабвуфер'}).waitFor();
      const keepEssential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await keepEssential.isVisible())await keepEssential.click();
      await feed.screenshot({path:path.join(output,`GARAGE-${width}-feed.png`)});
      await feed.getByRole('link',{name:'Читать статью',exact:true}).click();
      const article=page.getByRole('region',{name:'Бортжурнал автомобиля'});
      await article.getByRole('heading',{name:'После установки'}).waitFor();
      assert.equal(await article.locator('em').count(),0,'authored article blocks render as plain text');
      assert.match(await article.innerText(),/Только текст/);
      await article.getByRole('img',{name:'Тестовый сабвуфер'}).waitFor();
      await article.screenshot({path:path.join(output,`GARAGE-${width}-public.png`)});
      const discussion=article.getByRole('region',{name:'Обсуждение',exact:true});
      await discussion.getByText('Как закрепили корпус?',{exact:true}).waitFor();
      await discussion.getByRole('link',{name:/Войти и оценить/}).waitFor();
      assert.equal(await discussion.getByRole('textbox').count(),0,'guest thread is read-only');
     }
     if(role==='PARTICIPANT'&&route==='/participant/car?carId=car1'){
      const keepEssential=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await keepEssential.isVisible())await keepEssential.click();
      const workspace=page.getByRole('navigation',{name:'Разделы автомобиля',exact:true});
      await workspace.getByRole('button',{name:/Бортжурнал/}).click();
      assert.match(page.url(),/section=journal/);
      const journal=page.getByRole('region',{name:'Бортжурнал',exact:true});
      const activate=async control=>{
       await control.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
       await control.click();
      };
      await activate(journal.getByRole('button',{name:'Новая статья'}));
      await journal.getByLabel('Заголовок статьи',{exact:true}).fill('Тестовая статья');
      await journal.getByLabel('Абзац 1',{exact:true}).fill('Поставил новый корпус и проверил крепление.');
      await workspace.getByRole('button',{name:/Данные авто/}).click();
      await page.getByLabel('Государственный номер',{exact:true}).waitFor();
      await workspace.getByRole('button',{name:/Бортжурнал/}).click();
      assert.equal(await journal.getByLabel('Заголовок статьи',{exact:true}).inputValue(),'Тестовая статья','switching vehicle panels preserves an open article draft');

      await page.reload();
      await activate(journal.getByRole('button',{name:'Восстановить черновик',exact:true}));
      assert.equal(await journal.getByLabel('Абзац 1',{exact:true}).inputValue(),'Поставил новый корпус и проверил крепление.');
      const paragraph=journal.getByLabel('Абзац 1',{exact:true});
      assert.equal(await paragraph.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
      assert.equal(await paragraph.evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
      assert.ok(await journal.getByLabel('Заголовок статьи',{exact:true}).evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>20));

      await paragraph.evaluate(el=>{el.focus();el.setSelectionRange(el.value.length,el.value.length)});
      await paragraph.press('Enter');
      const continuation=journal.getByLabel('Абзац 2',{exact:true});
      assert.equal(await continuation.evaluate(el=>document.activeElement===el),true);
      await continuation.evaluate(el=>{
       const data=new DataTransfer();
       data.setData('text/plain','Вторая часть истории.\n\nТретья часть истории.');
       data.setData('text/html','<img src=x onerror=alert(1)>');
       el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
      });
      assert.equal(await journal.getByLabel('Абзац 3',{exact:true}).inputValue(),'Третья часть истории.');

      await paragraph.focus();
      await activate(journal.getByRole('button',{name:'Добавить подзаголовок'}));
      const heading=journal.getByLabel('Подзаголовок 2',{exact:true});
      await heading.fill('Что изменилось');
      failJournalPhoto=true;
      await paragraph.evaluate((el,png)=>{
       const pos=el.value.indexOf('и проверил');
       el.focus();el.setSelectionRange(pos,pos);
       const data=new DataTransfer();
       data.items.add(new File([Uint8Array.from(png)],'fixture.png',{type:'image/png'}));
       el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
      },Array.from(pngFixture));
      const failedPhoto=journal.getByRole('group',{name:'Незагруженное фото',exact:true});
      await failedPhoto.getByRole('status').getByText(/Не загружено фото: 1\.\s*fixture\.png/).waitFor();
      await journal.getByRole('alert').getByText(/Перед публикацией загрузите или пропустите/).waitFor();
      assert.equal(await journal.getByRole('region',{name:'Редактор статьи'}).getByRole('button',{name:'Опубликовать',exact:true}).isDisabled(),true);
      assert.equal(await journal.getByLabel('Абзац 1',{exact:true}).inputValue(),'Поставил новый корпус ');
      const afterFailedPhoto=journal.getByLabel('Абзац 2',{exact:true});
      const originalContinuation='и проверил крепление.';
      assert.equal(await afterFailedPhoto.inputValue(),originalContinuation);
      await afterFailedPhoto.fill(originalContinuation+' Продолжил писать после сбоя.');
      await failedPhoto.getByRole('status').getByText(/fixture\.png/).waitFor();
      assert.equal(await afterFailedPhoto.inputValue(),originalContinuation+' Продолжил писать после сбоя.');
      await afterFailedPhoto.fill(originalContinuation);
      await activate(failedPhoto.getByRole('button',{name:'Повторить загрузку',exact:true}));
      await failedPhoto.waitFor({state:'hidden'});
      await journal.getByLabel('Подпись к фото',{exact:true}).fill('Фото корпуса');
      await journal.getByRole('img',{name:/Фото к статье/}).evaluate(img=>img.decode());
      assert.equal(await journal.getByLabel('Абзац 3',{exact:true}).inputValue(),'и проверил крепление.');
      assert.equal(await journal.getByLabel('Абзац 5',{exact:true}).inputValue(),'Вторая часть истории.');
      await journal.getByLabel('Подзаголовок 4',{exact:true}).focus();
      await activate(journal.getByRole('button',{name:'Добавить цитату',exact:true}));
      await journal.getByLabel('Цитата 5',{exact:true}).fill('Сборка стала тише на ходу.');
      await activate(journal.getByRole('button',{name:'Добавить список',exact:true}));
      await journal.getByLabel('Пункт 1 блока 6',{exact:true}).fill('Короб');
      await activate(journal.getByRole('button',{name:'Добавить пункт',exact:true}));
      await journal.getByLabel('Пункт 2 блока 6',{exact:true}).fill('Усилитель');
      await activate(journal.getByRole('button',{name:'Добавить ссылку',exact:true}));
      await journal.getByLabel('Текст ссылки 7',{exact:true}).fill('Документы сборки');
      await journal.getByLabel('Адрес ссылки 7',{exact:true}).fill('https://example.invalid/fixture-build');
      await page.reload();
      await activate(journal.getByRole('button',{name:'Восстановить черновик',exact:true}));
      assert.equal(await journal.getByLabel('Подпись к фото',{exact:true}).inputValue(),'Фото корпуса');
      assert.equal(await journal.getByLabel('Абзац 9',{exact:true}).inputValue(),'Третья часть истории.');
      const editor=journal.getByRole('region',{name:'Редактор статьи'});
      await editor.getByRole('img',{name:/Фото к статье/}).waitFor();
      await editor.evaluate(node=>window.scrollTo(0,node.getBoundingClientRect().top+scrollY-85));
      await page.screenshot({path:path.join(output,`GARAGE-${width}-editor.png`)});
      await activate(journal.getByRole('button',{name:'Предпросмотр'}));
      await journal.getByRole('heading',{name:'Что изменилось',exact:true}).waitFor();
      await journal.locator('blockquote').getByText('Сборка стала тише на ходу.').waitFor();
      await journal.locator('.garage-article-points').getByText('Усилитель',{exact:true}).waitFor();
      assert.equal(await journal.getByRole('link',{name:'Документы сборки',exact:true}).getAttribute('href'),'https://example.invalid/fixture-build');
      await editor.screenshot({path:path.join(output,`GARAGE-${width}-rich-preview.png`)});

      await activate(journal.getByRole('region',{name:'Редактор статьи'}).getByRole('button',{name:'Опубликовать',exact:true}));
      await journal.getByText('Статья опубликована.',{exact:true}).waitFor();
      await journal.getByText(/Опубликована ·/).waitFor();
      await workspace.getByRole('button',{name:/^Проект /}).click();
      assert.match(page.url(),/section=project/);
      const project=page.getByRole('region',{name:'Проект машины',exact:true});
      await activate(project.getByRole('button',{name:'Новый этап',exact:true}));
      await project.getByLabel('Название этапа',{exact:true}).fill('Новый короб');
      await project.getByLabel('Дата этапа',{exact:true}).fill('2026-12-13');
      await project.getByLabel('Что изменили',{exact:true}).fill('Заменили корпус. Сравнили на одной частоте.');
      const before=project.getByRole('group',{name:'До',exact:true});
      const after=project.getByRole('group',{name:'После',exact:true});
      await before.getByLabel('Версия системы до',{exact:true}).selectOption('version-before');
      await after.getByLabel('Версия системы после',{exact:true}).selectOption('version-after');
      await activate(before.getByRole('button',{name:'Добавить замер до',exact:true}));
      await before.getByLabel('Значение до',{exact:true}).fill('150,1');
      await before.getByLabel('Прибор до',{exact:true}).fill('Term-LAB');
      await before.getByLabel('Частота до',{exact:true}).fill('41');
      await before.getByLabel('Условия до',{exact:true}).fill('Двери закрыты');
      await activate(after.getByRole('button',{name:'Добавить замер после',exact:true}));
      await activate(after.getByRole('button',{name:'Повторить условия «до»',exact:true}));
      await after.getByLabel('Значение после',{exact:true}).fill('152,38');
      await activate(project.getByRole('button',{name:'Сохранить этап',exact:true}));
      await project.getByText('+2,28 дБ',{exact:true}).waitFor();
      await project.screenshot({path:path.join(output,`GARAGE-${width}-project.png`)});
      await activate(project.getByRole('button',{name:'Изменить этап: Новый короб',exact:true}));
      await after.getByLabel('Условия после',{exact:true}).fill('Открыта дверь');
      await activate(project.getByRole('button',{name:'Сохранить этап',exact:true}));
      await project.getByText(/Без сравнения/).waitFor();
      assert.equal(await project.getByText('+2,28 дБ',{exact:true}).count(),0);
      await activate(project.getByRole('button',{name:'Подтверждение замеров',exact:true}));
      const lab=project.getByRole('region',{name:'Подтверждение замеров USD Lab',exact:true});
      const labForm=lab.getByRole('form',{name:'Передать личный замер'});
      await labForm.getByRole('combobox',{name:'Какой замер'}).selectOption('AFTER');
      await labForm.getByRole('textbox',{name:'HTTPS-ссылка на подтверждение'}).fill('https://example.invalid/synthetic-proof');
      await labForm.getByRole('checkbox',{name:/Передаю организатору/}).check();
      await activate(labForm.getByRole('button',{name:'Передать организатору',exact:true}));
      await lab.getByText('Замер передан организатору. В зачёт USD он не пойдёт.',{exact:true}).waitFor();
      await lab.screenshot({path:path.join(output,`LAB-${width}-owner.png`)});

     }
     if(role==='ADMIN'&&route==='/admin/garage-journal'){
      await page.getByRole('heading',{name:'Первый этап сборки'}).waitFor();
      await page.getByRole('button',{name:'Снять с публикации',exact:true}).click();
      await page.getByLabel('Причина для владельца').fill('Тестовое снятие');
      await page.getByRole('button',{name:'Снять статью',exact:true}).click();
      await page.getByText('Статья снята с публикации.',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Жалобы',exact:true}).click();
      await page.getByText('Проверка очереди модератора',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Скрыть комментарий',exact:true}).click();
      await page.getByLabel('Причина решения',{exact:true}).fill('Тестовое решение');
      await page.screenshot({path:path.join(output,`GARAGE-${width}-report.png`)});
      await page.getByRole('button',{name:'Подтвердить скрытие',exact:true}).click();
      await page.getByText('Открытых жалоб нет.',{exact:true}).waitFor();
      const tab=page.getByRole('button',{name:'Замеры Lab',exact:true});
      await tab.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));await tab.click();
      const lab=page.getByRole('region',{name:'Проверка замеров USD Lab',exact:true});
      await lab.getByRole('heading',{name:'Lada Vesta · Новый короб',exact:true}).waitFor();
      await lab.getByRole('button',{name:'Подтвердить вне зачёта',exact:true}).click();
      await lab.getByRole('textbox',{name:'Основание решения',exact:true}).fill('Сверен тестовый замер.');
      await lab.getByRole('button',{name:'Сохранить решение',exact:true}).click();
      await lab.getByText('Замер подтверждён вне зачёта.',{exact:true}).waitFor();
      await lab.screenshot({path:path.join(output,`LAB-${width}-admin.png`)});
     }
     if(route==='/stages/stage1'){
      const labels=await page.locator('.public-stage-poster-placeholder').evaluateAll(posters=>posters.flatMap(poster=>[...poster.children].map(child=>{const r=child.getBoundingClientRect();return {top:r.top,bottom:r.bottom}})));
      assert.equal(labels.length,5,'stage fixture must render all five fallback poster labels');
      for(let i=1;i<labels.length;i++)assert.ok(labels[i].top>=labels[i-1].bottom,'fallback poster labels must not overlap');
      await page.locator('.public-stage-rules>summary').click();
      assert.deepEqual(await page.locator('.public-stage-rules .public-rules-list-item>span:first-child').allInnerTexts(),['1.','2.','1.','3.','1.'],'saved stage regulation keeps the same numbering');
      row.stageRules='saved revision expanded with nested ordered numbering';
     }

     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'interactive state fits viewport');
     const notice=page.locator('.cookie-notice');
     if(await notice.isVisible()){
      const overflow=await notice.locator('.cookie-notice__copy').evaluate(element=>({scroll:element.scrollWidth,width:element.clientWidth,whiteSpace:getComputedStyle(element.querySelector('p')).whiteSpace}));
      assert.ok(overflow.scroll<=overflow.width+1,'cookie notice copy must wrap '+JSON.stringify(overflow));
     }
     if(width<=760&&role==='PARTICIPANT'){
      for(const selector of ['.participant-refresh','.participant-logout']){
       const control=page.locator(selector);if(await control.count()){
        const size=await control.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));assert.ok(size.scroll<=size.width+1,'account control content fits its button');
        assert.ok(await control.locator('svg').isVisible(),'account icon remains visible');
       }
      }
     }
     if(width<=760&&role==='PARTICIPANT'&&route.includes('/participant/configurations')){
      const nav=page.locator('.participant-tabs');
      assert.equal(await nav.locator('[aria-current="page"]').innerText(),'Гараж','configuration pages keep garage navigation');
      const header=await page.locator('.participant-portal-header').boundingBox();
      assert.ok(header.height<=80,'mobile account header stays one row');
      const actions=await page.locator('.participant-header-actions').boundingBox();assert.ok(actions.x+actions.width<=width,'account actions fit the mobile viewport');
      assert.ok(await page.getByRole('button',{name:'Выйти из аккаунта',exact:true}).isVisible(),'logout remains accessible');
      const routeContent=page.locator('.configuration-editor-page,.configuration-details-page,.configurations-page-top').first();
      if(await routeContent.count()){
       await page.evaluate(()=>window.scrollTo(0,0));
       const distance=await page.evaluate(()=>{
        const header=document.querySelector('.participant-portal-header');
        const content=document.querySelector('.configuration-editor-page,.configuration-details-page,.configurations-page-top');
        return {gap:content.getBoundingClientRect().top-header.getBoundingClientRect().bottom,
          contentTop:content.getBoundingClientRect().top,headerBottom:header.getBoundingClientRect().bottom};
       });
       assert.ok(distance.gap>=-4&&distance.gap<=84,'configuration content must start just below the mobile header: '+JSON.stringify(distance));
       row.configurationTopGap=Math.round(distance.gap);
      }
      assert.equal(await page.locator('.member-config-zone-overview').count(),0,'duplicate Bass Front Rear tile navigation must not render');
     }
     if(width<=740&&role===null&&['/','/stages','/results?stageId=stage1'].includes(route)){
      assert.equal(await page.locator('.u-mobile-dock [aria-current="page"]').count(),1,'public dock marks one current section');
     }
     if(width<=740&&((role===null&&route==='/stages')||(role==='PARTICIPANT'&&route==='/participant?tab=profile'))){
      await page.evaluate(()=>scrollTo(0,0));
      const publicPage=role===null;
      const headerSelector=publicPage?'.p-public-header':'.participant-portal-header';
      const shellSelector=publicPage?'.usd-live':'.participant-portal.usd-member';
      const reserved=()=>page.waitForFunction(({headerSelector,shellSelector})=>{
       const header=document.querySelector(headerSelector),shell=document.querySelector(shellSelector);
       return header&&shell&&Math.abs(parseFloat(getComputedStyle(shell).paddingTop)-header.getBoundingClientRect().height)<=1;
      },{headerSelector,shellSelector});
      await reserved();
      // Font scaling, safe-area changes and wrapped controls may grow a header.
      const grow=await page.addStyleTag({content:`body ${shellSelector} ${headerSelector}{min-height:112px!important}`});
      await reserved();
      assert.ok((await page.locator(headerSelector).boundingBox()).height>=112);
      await grow.evaluate(element=>element.remove());
      await reserved();
      row.headerReservation='actual border-box height before and after resize';
     }
     if(width<=740&&role===null&&route==='/stages'){
      const card=page.locator('.public-stage-grid .usd-stage-card-approved').first();
      await card.waitFor();
      assert.equal(await page.locator('.usd-stage-geography, .usd-geography-list').count(),0,'calendar must not render the duplicate geography panel');
      const geometry=await card.evaluate(element=>{
       const box=selector=>element.querySelector(selector)?.getBoundingClientRect().toJSON();
       return {card:element.getBoundingClientRect().toJSON(),poster:box('.usd-stage-poster'),
        info:box('.usd-stage-card-info'),actions:box('.public-stage-actions'),
        copyDisplay:getComputedStyle(element.querySelector('.usd-stage-card-copy')).display};
      });
      assert.equal(geometry.copyDisplay,'contents','mobile stage copy must expose a three-row layout');
      assert.ok(geometry.poster&&geometry.info&&geometry.actions,'stage poster, summary, and actions are present');
      assert.ok(geometry.actions.top>=Math.max(geometry.poster.bottom,geometry.info.bottom)-2,'stage actions must sit below poster and details: '+JSON.stringify(geometry));
      assert.ok(geometry.actions.width>geometry.info.width+30,'stage buttons must use the full card width: '+JSON.stringify(geometry));
      assert.ok(geometry.poster.width<geometry.info.width,'stage poster should be smaller than text column: '+JSON.stringify(geometry));
      row.mobileStageGeometry={posterWidth:Math.round(geometry.poster.width),actionsWidth:Math.round(geometry.actions.width)};
      row.mobileChrome=[];
      for(const height of [568,844,960]){
       await page.setViewportSize({width,height});
       await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
       await page.waitForFunction(()=>{
        const notice=document.querySelector('.cookie-notice')?.getBoundingClientRect();
        const dockElement=document.querySelector('body>.u-mobile-dock');
        const dock=dockElement?.getBoundingClientRect();
        const inset=dockElement?parseFloat(getComputedStyle(dockElement).bottom):0;
        return notice&&dock&&notice.top>=0&&notice.bottom<=dock.top+1&&inset>=5&&Math.abs(dock.bottom-(innerHeight-inset))<=1;
       });
       row.mobileChrome.push({height,...await page.evaluate(()=>({noticeBottom:document.querySelector('.cookie-notice').getBoundingClientRect().bottom,dockTop:document.querySelector('body>.u-mobile-dock').getBoundingClientRect().top}))});
      }
      await page.evaluate(()=>scrollTo(0,0));
     }
     if(width<=760&&await notice.isVisible()){
      const chrome=await page.evaluate(()=>{
       const rect=selector=>{const e=document.querySelector(selector);if(!e||!e.getClientRects().length)return null;return e.getBoundingClientRect().toJSON()};
       return {notice:rect('.cookie-notice'),dock:rect('.participant-tabs,.u-mobile-dock'),save:rect('.config-editor-actions')};
      });
      if(chrome.dock&&chrome.dock.height)assert.ok(chrome.notice.bottom<=chrome.dock.top+1,'cookie notice leaves bottom navigation reachable: '+JSON.stringify(chrome));
      await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
      if(role==='PARTICIPANT'&&route==='/participant?tab=registrations'){
      const card=await page.locator('.participant-registration-list>article').first().boundingBox();
      const main=await page.locator('.participant-registration-main').first().boundingBox();
      assert.ok(main.width>=card.width-50,'registration content uses the card width instead of squeezing beside cancel');
      assert.ok(await page.getByRole('button',{name:/Открыть карточку регистрации/}).isVisible());
     }
     if(role==='PARTICIPANT'&&route==='/participant/registration-success?registrationId=reg1'){
      assert.equal(await page.locator('.usd-registration-success h1').innerText(),'Регистрация успешно сохранена');
      assert.ok(await page.locator('.usd-pass-qr-frame svg').isVisible(),'inspection QR is visible');
      assert.ok(await page.getByRole('button',{name:'Сохранить QR-код'}).isVisible());
      assert.ok(await page.getByRole('button',{name:'Скопировать USD ID'}).isEnabled());
      assert.equal(await page.locator('.usd-pass-id').innerText(),'b'.repeat(48));
      assert.ok(await page.getByText(/№ 007/).isVisible(),'assigned participant number is preserved');
      await context.grantPermissions(['clipboard-read','clipboard-write']);
      await page.getByRole('button',{name:'Скопировать USD ID'}).click();
      await page.getByText('USD ID скопирован',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'b'.repeat(48),'copy exports the permanent participant ID');
      await page.getByRole('button',{name:'Скопировать QR-ссылку'}).click();
      await page.getByText('QR-ссылка скопирована',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),new URL(base).origin+'/admin/inspections?stageId=stage1&registrationId=reg1','copy exports the exact judge QR URL without granting write access');
      // Observe the export anchor and fetch its real blob; isolated Chromium
      // environments do not consistently emit a download event for SVG blobs.
      await page.evaluate(()=>{
       const original=HTMLAnchorElement.prototype.click;
       HTMLAnchorElement.prototype.click=function(){
        if(this.download?.startsWith('USD-pass-')){
         window.__usdQrDownload={filename:this.download,href:this.href};return;
        }
        return original.call(this);
       };
      });
      await page.getByRole('button',{name:'Сохранить QR-код'}).click();
      const download=await page.evaluate(async()=>{
       const entry=window.__usdQrDownload;
       return entry?{filename:entry.filename,svg:await(await fetch(entry.href)).text()}:null;
      });
      assert.ok(download,'export creates a downloadable QR blob');
      assert.match(download.filename,/^USD-pass-.*\.svg$/);
      assert.match(download.svg,/<svg\b/);
      assert.match(download.svg,/<path\b/);
      row.registrationPass='persisted registration, exact USD ID clipboard copy, inspection QR and SVG export';
     }
     if(role==='PARTICIPANT'&&route==='/participant?tab=profile')assert.equal(await page.locator('main h1').innerText(),'Мой профиль');
     if(role==='PARTICIPANT'&&route.includes('&edit=')){
       const save=await page.locator('.config-editor-actions').boundingBox(),cookie=await notice.boundingBox();
       assert.ok(save.y+save.height<=cookie.y,'save button remains above the cookie notice');
      }
      await page.evaluate(()=>scrollTo(0,0));
     }
     if(role==='PARTICIPANT'&&route==='/participant?tab=profile&section=achievements'){
      const consentChoice=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await consentChoice.isVisible())await consentChoice.click();
      const title=page.getByRole('heading',{name:'Достижения в других форматах',exact:true});
      await title.waitFor();
      await page.getByRole('button',{name:'Добавить достижение',exact:true}).click();
      const form=page.locator('.external-achievements .usd-sport-form');
      await form.evaluate(el=>el.scrollIntoView({block:'center'}));
      await form.screenshot({path:path.join(output,`PARTICIPANT-${width}-1-event.png`)});
      for(const [label,value] of [['Название формата',externalFixture.format],['Соревнование',externalFixture.event],['Год','2020']])await form.getByLabel(label,{exact:true}).fill(value);
      await form.getByRole('button',{name:'Далее',exact:true}).click();
      await form.evaluate(el=>el.scrollIntoView({block:'center'}));
      await form.screenshot({path:path.join(output,`PARTICIPANT-${width}-2-result.png`)});
      for(const [label,value] of [['Направление',externalFixture.direction],['Класс',externalFixture.className],['Результат',externalFixture.result]])await form.getByLabel(label,{exact:true}).fill(value);
      await form.getByRole('button',{name:'Назад',exact:true}).click();
      assert.equal(await form.getByLabel('Соревнование',{exact:true}).inputValue(),externalFixture.event);
      await form.getByRole('button',{name:'Далее',exact:true}).click();
      assert.equal(await form.getByLabel('Результат',{exact:true}).inputValue(),externalFixture.result);
      await form.getByRole('button',{name:'Далее',exact:true}).click();
      await form.getByLabel('HTTPS-ссылка на протокол или документ',{exact:true}).fill(externalFixture.evidenceUrl);
      await form.getByLabel('Файл подтверждения',{exact:true}).setInputFiles({name:'Протокол.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF synthetic browser fixture')});
      await page.getByRole('checkbox',{name:'Показывать подтверждённое достижение в публичном паспорте'}).check();
      await form.evaluate(el=>el.scrollIntoView({block:'center'}));
      await form.screenshot({path:path.join(output,`PARTICIPANT-${width}-3-proof.png`)});
      const submit=page.getByRole('button',{name:'Отправить на проверку',exact:true});
      await submit.click();
      await form.getByRole('alert').getByText('Загрузка прервалась. Повторите отправку.').waitFor();
      await submit.click();
      await form.getByText('Похожий этап за пределами списка',{exact:false}).waitFor();
      assert.equal(await submit.isEnabled(),false);
      await form.getByRole('button',{name:'Указать дату соревнования',exact:true}).click();
      await form.getByLabel('Дата (необязательно)',{exact:true}).fill('2020-06-17');
      await form.getByRole('button',{name:'Далее',exact:true}).click();
      await form.getByRole('button',{name:'Далее',exact:true}).click();
      await form.getByRole('checkbox',{name:'Это другое соревнование',exact:true}).check();
      await submit.click();
      await page.getByText('Достижение отправлено на проверку.',{exact:false}).waitFor();
      await page.locator('.external-achievements').screenshot({path:path.join(output,`PARTICIPANT-${width}-4-submitted.png`)});
     }
     if(role==='ADMIN'&&route==='/admin/external-achievements'){
      const consentChoice=page.getByRole('button',{name:'Только необходимые',exact:true});
      if(await consentChoice.isVisible())await consentChoice.click();
      await page.getByRole('button',{name:'Сезонные титулы',exact:true}).click();
      const classification=page.getByRole('region',{name:'Итоговые классификации'});
      await classification.getByLabel('Сезон',{exact:true}).selectOption('2026');
      await classification.getByLabel('Класс',{exact:true}).selectOption(klass.id);
      await classification.getByLabel('Ссылка на утверждённый итоговый протокол').fill(seasonEdition.protocolUrl);
      await classification.screenshot({path:path.join(output,`ADMIN-${width}-1-season-source.png`)});
      await classification.getByRole('button',{name:'Далее',exact:true}).click();
      await classification.getByLabel('1-е место · спортсмен').fill(participant.lastName);
      await classification.getByRole('button',{name:/Тестовый Иван/}).click();
      const titlePalette=await classification.locator('.usd-sport-form').evaluate(form=>({background:getComputedStyle(form).backgroundColor,color:getComputedStyle(form).color}));
      assert.deepEqual(titlePalette,{background:'rgb(246, 248, 252)',color:'rgb(24, 35, 56)'},'season editor must remain light with dark text');
      await classification.screenshot({path:path.join(output,`ADMIN-${width}-2-podium.png`)});
      await classification.getByRole('button',{name:'Сохранить черновик и проверить'}).click();
      await classification.getByRole('heading',{name:/Предпросмотр/}).waitFor();
      await classification.screenshot({path:path.join(output,`ADMIN-${width}-season-classification-preview.png`)});
      const publish=classification.getByRole('button',{name:'Опубликовать титулы'});
      assert.equal(await publish.isEnabled(),false);
      await classification.getByRole('checkbox',{name:'Подтверждаю места по утверждённому протоколу USD'}).check();
      await publish.click();
      await classification.getByText('Классификация опубликована.',{exact:true}).waitFor();
      await classification.getByRole('button',{name:'Снять публикацию'}).click();
      await classification.getByLabel('Причина снятия публикации').fill('Тестовая замена протокола');
      await classification.getByRole('button',{name:'Подтвердить снятие'}).click();
      await classification.getByText('Публикация снята.',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Сверка USD',exact:true}).click();
      await page.getByRole('button',{name:'Сверить достижения',exact:true}).click();
      await page.getByText(/Победы — 1 · Подиумы — 2 · Рекорды — 3/).waitFor();
      await page.getByRole('button',{name:'Заявки спортсменов',exact:true}).click();
      await page.getByRole('heading',{name:'Тестовый чемпионат'}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Отклонить',exact:true}).count(),0);
      await page.locator('[aria-label="Проверка достижений"]').screenshot({path:path.join(output,`ADMIN-${width}-3-queue.png`)});
      await page.getByRole('button',{name:'Открыть заявку на проверку',exact:true}).click();
      await page.getByRole('button',{name:'Отклонить',exact:true}).click();
      assert.equal(await page.getByRole('button',{name:'Отправить решение'}).isEnabled(),false);
      await page.getByLabel('Причина отклонения').fill('Уточнить протокол');
      await page.getByRole('region',{name:'Карточка проверки'}).screenshot({path:path.join(output,`ADMIN-${width}-4-decision.png`)});
      await page.getByRole('button',{name:'Отправить решение'}).click();
      await page.getByText('Решение сохранено.',{exact:true}).waitFor();
     }
     if(role==='ADMIN'&&route==='/admin'&&[1440,390].includes(width)){
      await page.getByRole('button',{name:/Добавить автомобиль/}).click();
      const owner=page.getByRole('combobox',{name:'Владелец автомобиля'});
      await owner.fill('Тестовый');
      await page.getByRole('option',{name:/Тестовый Иван/}).click();
      await page.getByRole('combobox',{name:'Марка',exact:true}).fill('Lada');
      await page.getByRole('combobox',{name:'Модель',exact:true}).fill('Vesta');
      await page.getByLabel('Госномер').fill('А123ВС72');
      await page.getByRole('button',{name:'Создать',exact:true}).click();
      await page.waitForURL(url=>url.pathname==='/admin/cars'&&url.searchParams.get('carId')==='car63');
      await page.getByText('Vesta 63',{exact:false}).first().waitFor();
      assert.equal(dashboardCarWrites.length,1);
      assert.equal(dashboardCarWrites[0].model,'Vesta');
      row.dashboardQuickCar='owner lookup, one write and exact car opened';
      await page.goto(base+route,{waitUntil:'networkidle'});
     }
     if(role==='ADMIN'&&route==='/admin/profile-links'){
      const requestTitle=page.locator('#profile-link-review-title');
      await requestTitle.getByText('Тестовый Иван',{exact:true}).waitFor();
      await page.locator('.profile-link-row').getByText('У заявителя уже есть профиль').waitFor();
      await page.getByRole('button',{name:'Подтвердить привязку'}).click();
      await requestTitle.getByText('Петров Пётр',{exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Подтвердить привязку'}).isDisabled(),true);
      assert.equal(await page.locator('.profile-link-row').count(),1);
      row.profileLinkQueue='decision removes the reviewed item and opens the next, with its blocker visible';
      const extraTools=page.locator('details.profile-link-advanced-tools');
      assert.equal(await extraTools.getAttribute('open'),null,'advanced tools should be collapsed initially');
      await extraTools.locator('summary').click();
      await page.getByRole('heading',{name:'Проверка дублирующихся профилей'}).waitFor({state:'visible'});
      const selectors=page.locator('.duplicate-choose-profile input');
      await selectors.nth(0).fill('Тестовый');
      await page.locator('.duplicate-choose-profile').nth(0).locator('li button').first().click();
      await selectors.nth(1).fill('Петров');
      await page.locator('.duplicate-choose-profile').nth(1).locator('li button').first().click();
      await page.getByRole('button',{name:'Проверить конфликты и историю'}).click();
      // API-backed preview is asynchronous, even with a local route fixture.
      // isVisible() is an instantaneous snapshot and races the React render.
      await page.locator('.duplicate-preview-result > p.duplicate-preview-warning').waitFor({state:'visible',timeout:6000});
       await page.locator('.duplicate-preview-result > [role="alert"]').waitFor({state:'visible',timeout:6000});
      await page.getByText(/Профили имеют активные заявки/).waitFor({state:'visible',timeout:6000});
      assert.equal(await page.getByRole('button',{name:/Подтвердить атомарное объединение/}).count(),0,'a blocked merge cannot expose confirmation');
      row.duplicatePreview='read-only conflicting historical profiles, no merge controls';
     }
     if(role==='ADMIN'){
      const mainColor=await page.locator('.main').evaluate(e=>getComputedStyle(e).backgroundColor);
      assert.equal(mainColor,'rgb(243, 245, 248)','admin workspace stays light');
      assert.equal(await page.locator('.menu-button').isVisible(),width<=800,'responsive admin menu control');
      const menuTheme=await page.locator('.sidebar > nav').evaluate(el=>{
       const css=getComputedStyle(el),active=el.querySelector('.nav-item.active');
       const button=active&&getComputedStyle(active);
       return {scrollbarColor:css.scrollbarColor,scrollbarGutter:css.scrollbarGutter,activeBackground:button?.backgroundColor,activeImage:button?.backgroundImage};
      });
      assert.ok(menuTheme.scrollbarColor.includes('rgb(86, 86, 94)'),'sidebar uses neutral graphite scrollbar, not blue: '+menuTheme.scrollbarColor);
      assert.equal(menuTheme.scrollbarGutter,'auto','sidebar does not reserve a permanent right-hand scrollbar stripe');
      if(route==='/admin/assistant'){
       assert.equal(await page.locator('.sidebar > nav .nav-item.active').count(),0,'removed route has no active navigation item');
       assert.equal(menuTheme.activeBackground,undefined,'removed route cannot have an active menu background');
      }else{
       assert.equal(menuTheme.activeBackground,'rgb(50, 24, 30)','active menu link is dark graphite/red, not bright blue/white');
       assert.equal(menuTheme.activeImage,'none','active menu link has no blue-gray gradient');
      }
      if(route==='/admin'&&width===390){
       await page.getByRole('button',{name:'Меню',exact:true}).click();
       await page.locator('.sidebar.open').waitFor({state:'visible'});
       const adminBackdrop=page.locator('.app-shell .mobile-backdrop');
       await adminBackdrop.waitFor({state:'visible'});
       const adminAlpha=await adminBackdrop.evaluate(el=>parseFloat(getComputedStyle(el).backgroundColor.split(',').at(-1)));
       assert.ok(adminAlpha>=.7,'admin drawer dark backdrop must obscure background');
       assert.equal(await page.evaluate(()=>document.body.style.overflow),'hidden','admin drawer locks page scroll');
       await adminBackdrop.click({position:{x:width-12,y:240}});
       await adminBackdrop.waitFor({state:'detached'});
       assert.notEqual(await page.evaluate(()=>document.body.style.overflow),'hidden','admin drawer restores page scroll after dismissal');
       await page.getByRole('button',{name:'Меню',exact:true}).click();
       // Sidebar sections are collapsed by default; open the cars section as a real user would.
       const carsSection=page.locator('.sidebar-section-toggle').filter({hasText:'Участники и автопарк'});
       if(await carsSection.getAttribute('aria-expanded')==='false')await carsSection.click();
       await page.getByRole('button',{name:'Автомобили',exact:true}).click();
       await page.waitForURL(/\/admin\/cars$/);
       row.mobileAdminNavigation='passed';
       await page.goto(base+route,{waitUntil:'networkidle'});
      }
     }
     // An actual saved registration's QR points to this same-origin deep link.
     // Check that it opens the correct stage and participant without any POST.
     if(role==='ADMIN'&&route==='/admin/inspections?stageId=stage1&registrationId=reg1'){
      const detail=page.locator('.resource-editor-page');
      await detail.waitFor({state:'visible'});
      assert.match(await detail.locator('.resource-editor-heading').innerText(),/Тестовый Иван/,'registration QR selects the actual participant');
      assert.match(await detail.locator('.resource-editor-heading').innerText(),/007/,'QR retains the correct primary number');
      assert.equal(await detail.locator('.admin-related-entities').count(),0,'the inspection does not duplicate the linked identity in another panel');
      assert.equal(await detail.locator('.operation-detail-identity a[href^="/admin/participants"]').count(),1,'participant remains available in the compact card heading');
      assert.equal(await detail.locator('.operation-detail-car a[href^="/admin/cars"]').count(),1,'car remains available in the card heading');
      assert.equal(await detail.locator('.resource-editor-heading a.admin-entity-link').count(),2,'heading contains only one participant and one car link');
      assert.equal(new URL(page.url()).searchParams.get('registrationId'),'reg1','QR deep link preserves registration ID');
      row.registrationQrInspection='same-origin QR -> stage-specific inspection detail; read-only';
      const desk=page.getByRole('navigation',{name:'Рабочие разделы этапа'});
      await desk.getByRole('button',{name:'Регистрации'}).click();
      await page.waitForURL(url=>url.pathname==='/admin/registrations'&&url.searchParams.get('view')==='reg1');
      assert.match(await page.locator('.operation-detail-numbers').innerText(),/007/,'registration keeps the selected participant number');
      await desk.getByRole('button',{name:'Результаты'}).click();
      await page.waitForURL(url=>url.pathname==='/admin/results'&&url.searchParams.get('registrationId')==='reg1');
      await page.locator('.spl-pair-editor').waitFor();
      await desk.getByRole('button',{name:'Инспекция въезда'}).click();
      await page.waitForURL(url=>url.pathname==='/admin/inspections'&&url.searchParams.get('stageId')==='stage1'&&url.searchParams.get('registrationId')==='reg1');
      await detail.getByRole('heading',{name:'Инспекция',exact:true}).waitFor();
      assert.match(await detail.locator('.operation-detail-identity').innerText(),/Тестовый Иван/,'returning through desks keeps the same participant');
      row.registrationDeskContext='same registration from inspection to registration to judging and back';
      await page.getByRole('button',{name:/Назад/}).first().click();
      assert.equal(new URL(page.url()).searchParams.has('registrationId'),false,'returning to queue clears deep-link selection');
     }
     if(role==='ADMIN'&&route.startsWith('/admin/results')){
      const board=page.locator('.judging-page');
      await board.waitFor({state:'visible'});
      const nav=page.getByRole('navigation',{name:'Рабочие разделы этапа'});
      await nav.waitFor({state:'visible'});
      assert.equal(await nav.locator('.event-ops-workflow-step').count(),3,'three stage-scoped desks');
      if(route.includes('entry=1'))assert.equal(await nav.getByRole('button',{name:'Все участники и допуски'}).count(),1,'entry retains its stage context');
      else assert.equal(await page.locator('.event-ops-actions-drawer button').filter({hasText:'Участники и допуски'}).count(),1,'secondary roster action is retained');
      assert.equal(await nav.locator('[aria-current="page"]').getAttribute('aria-label'),'Результаты');
      const judgingMetrics=page.locator('details.event-ops-metrics-drawer');
      if(!route.includes('entry=1')){
       assert.equal(await page.locator('.judging-summary-card').count(),4,'four judge KPIs retained inside summary');
       if(await judgingMetrics.getAttribute('open')===null)await judgingMetrics.locator('summary').first().click();
       await page.locator('.judging-summary-card').first().waitFor({state:'visible'});
       assert.match(await page.locator('.judging-context').innerText(),/1 допущены/);
      }
      if(route.includes('?stageId=stage1')&&!route.includes('entry=1')){
       const searchBox=board.getByRole('searchbox',{name:'Поиск результата'});
       await searchBox.fill('нет такого участника');
       const reset=board.getByRole('button',{name:'Сбросить фильтры результатов'});
       const secondary=page.locator('.event-ops-actions-drawer');if(await secondary.getAttribute('open')===null)await secondary.locator('summary').first().click();
       assert.equal(await reset.isVisible(),true,'judge can reset search through secondary actions');
       await reset.click();
       assert.equal(await searchBox.inputValue(),'','one tap resets search and all filters');
       await searchBox.fill('№7');
       const clear=board.getByRole('button',{name:'Очистить поиск результатов'});
       const bounds=await clear.boundingBox();
       assert.ok(bounds&&bounds.width>=43&&bounds.height>=43,'judge search clear is a 44px target: '+JSON.stringify(bounds));
       await clear.click();
       assert.equal(await searchBox.inputValue(),'','search clear must restore the protocol without writes');
       row.judgeSearch='search clear 44px and one-tap reset with no backend writes';
      }
      if(route.includes('entry=1')){
        const pair=page.locator('.spl-pair-editor');
        await pair.waitFor({state:'visible'});
        const lane=pair.locator('.spl-pair-lane').first(),other=pair.locator('.spl-pair-lane').last();
        assert.match(await lane.locator('.spl-selected-participant').innerText(),/№7 · Тестовый Иван/,'QR preselects the admitted SPL participant');
        assert.match(await lane.locator('.spl-auto-class').innerText(),/Limited 2.0/,'only available SPL class is preselected');
        assert.equal(await lane.getByRole('combobox',{name:'Класс SPL'}).count(),0,'no manual class selection');
        await other.getByRole('searchbox',{name:'Поиск по номеру или ФИО'}).fill('7');
         assert.equal(await other.locator('.spl-search-option').count(),0,'same participant cannot occupy both lanes');
         assert.match(await other.locator('.spl-search-results').innerText(),/Участники не найдены/);
        await lane.getByRole('textbox',{name:'Результат, дБ'}).fill('152,34');
        assert.equal(await pair.getByRole('button',{name:'Сохранить результат',exact:true}).isDisabled(),false,'one lane is allowed');
        row.judgeDeeplink='approved SPL athlete and class preselected; no implicit save';
       }else if(route.includes('?stageId=stage1')){
        assert.equal(await page.getByRole('button',{name:'SPL · два участника',exact:true}).count(),0,'no duplicate protocol action');
         assert.equal(await page.getByRole('button',{name:'Другие направления · один участник',exact:true}).count(),0,'no duplicate single entry action');
         await page.getByRole('button',{name:'Внести результат',exact:true}).click();
         await page.getByRole('region',{name:'Выбор направления'}).getByRole('button',{name:/^SPL/}).click();
        const pair=page.locator('.spl-pair-editor');
        await pair.waitFor({state:'visible'});
        const lane=pair.locator('.spl-pair-lane').first();
        const query=lane.getByRole('searchbox',{name:'Поиск по номеру или ФИО'});
         await query.fill('9999');
         assert.match(await lane.locator('.spl-search-results').innerText(),/Участники не найдены/);
         await query.fill('007');
         assert.equal(await lane.locator('.spl-search-option').count(),1,'exact stage participant number lookup with leading zeros');
         assert.match(await lane.locator('.spl-search-option').innerText(),/№7/);
         await query.fill('Тестовый Иван');
         assert.equal(await lane.locator('.spl-search-option').count(),1,'visible full name search result');
         await lane.locator('.spl-search-option').click();
         assert.match(await lane.locator('.spl-selected-participant').innerText(),/Тестовый Иван/);
         await lane.getByRole('textbox',{name:'Результат, дБ'}).fill('151.1');
        assert.equal(await pair.getByRole('button',{name:'Сохранить результат',exact:true}).isDisabled(),false);
        await pair.getByRole('button',{name:'К протоколу'}).click();
        row.judgeNewEntry='SPL search; two lanes; explicit save; safe cancellation';
       }
       const surface=await board.evaluate(el=>({
       documentWidth:document.documentElement.scrollWidth,viewport:innerWidth,
       background:getComputedStyle(el.querySelector('.judging-summary-card,.judging-entry-wizard,.spl-pair-editor')).backgroundColor,
      }));
      assert.equal(surface.background,'rgb(255, 255, 255)','admin judging cards stay white');
      assert.ok(surface.documentWidth<=surface.viewport+1,'judging does not overflow '+JSON.stringify(surface));
      row.judgeLayout='three connected desks, white admin and responsive controls';
     }
     if(role==='ADMIN'&&['/admin/registrations','/admin/inspections'].includes(route)){
      const actions=page.locator('.event-ops-actions-drawer');
      if(await actions.getAttribute('open')===null)await actions.locator('summary').first().click();
      const root=page.locator('.event-ops-page');
      await root.waitFor();
      const geometry=await root.evaluate(el=>{
       const main=el.closest('.content'),content=main.getBoundingClientRect(),css=getComputedStyle(main);
       const body=el.getBoundingClientRect(),first=el.querySelector('.event-ops-overview')?.getBoundingClientRect();
       return {left:body.left,right:body.right,expectedLeft:content.left+parseFloat(css.paddingLeft),expectedRight:content.right-parseFloat(css.paddingRight),overviewRight:first?.right,viewport:innerWidth,scroll:document.documentElement.scrollWidth};
      });
      assert.ok(Math.abs(geometry.right-geometry.expectedRight)<=2,'event operations must fill available space, no blank right rail '+JSON.stringify(geometry));
      assert.ok(Math.abs(geometry.left-geometry.expectedLeft)<=2,'event operations must not have an extra left rail '+JSON.stringify(geometry));
      assert.ok(geometry.right<=geometry.viewport+1,'event operations must not leave a viewport-overhanging right strip '+JSON.stringify(geometry));
      assert.ok(geometry.scroll<=geometry.viewport+1,'event operations cannot horizontally scroll the page '+JSON.stringify(geometry));
      assert.ok(!geometry.overviewRight||Math.abs(geometry.overviewRight-geometry.right)<=2,'event overview must use the working width '+JSON.stringify(geometry));
      await page.locator('.event-ops-results .data-table tbody tr').first().waitFor();
      if(width<=760){
       const display=await page.locator('.event-ops-results .data-table tbody tr').first().evaluate(el=>getComputedStyle(el).display);
       assert.equal(display,'grid','event registrations/inspections render compact mobile cards');
      }else if(width<1200){
       const tablet=await page.locator('.event-ops-results .data-table').evaluate(el=>{
        const row=el.querySelector('tbody tr');
        return {display:getComputedStyle(el).display,minWidth:getComputedStyle(el).minWidth,
         rowDisplay:row?getComputedStyle(row).display:null,
         scrollWidth:el.scrollWidth,clientWidth:el.clientWidth};
       });
       assert.equal(tablet.display,'block','tablet event desk uses full-width cards '+JSON.stringify(tablet));
       assert.equal(tablet.rowDisplay,'grid','tablet operator row is a card '+JSON.stringify(tablet));
       assert.ok(tablet.scrollWidth<=tablet.clientWidth+1,'no horizontal tablet table scroll '+JSON.stringify(tablet));
       row.eventDeskTablet='no sideways table scroll at '+width+'px';
      }
      const metricsDrawer=page.locator('details.event-ops-metrics-drawer');
      // Explicit expansion is restored on return; fresh desks start collapsed (runtime unit coverage).
      assert.ok(await page.locator('#event-ops-records').count(),'records have a stable jump target');
      if(await metricsDrawer.getAttribute('open')===null)await metricsDrawer.locator('summary').first().click();
      if(route==='/admin/registrations'){
       assert.match(await page.locator('.event-ops-metrics').innerText(),/всего записей/);
       assert.equal(await page.locator('.event-ops-filter-count').innerText(),'Найдено 1 из 1');
      }else{
       assert.equal(await page.locator('.event-ops-inspection-metrics button[aria-pressed="true"]').count(),1);
       assert.equal(await page.getByRole('button',{name:/Итоговый список допущенных/}).isDisabled(),true,'cannot finalize roster with pending entrants');
       await page.getByRole('button',{name:/ожидают/i}).click();
       assert.equal(await page.locator('.event-ops-results .data-table tbody tr').count(),1,'pending queue includes unchecked registrations');
      }
      if(route==='/admin/inspections'){
       assert.equal(await page.locator('.page-heading-actions').getByRole('button',{name:'Сканировать QR'}).count(),0,'QR no longer takes over page heading');
       assert.equal(await page.locator('.event-ops-primary-actions').getByRole('button',{name:'Сканировать QR'}).count(),1,'QR remains visible beside primary registration');
       const search=page.getByRole('searchbox',{name:'Поиск участников инспекции'});
       await search.fill('Тест');
       const clear=page.getByRole('button',{name:'Очистить поиск'});
       const shape=await clear.evaluate(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,writingMode:getComputedStyle(el).writingMode}));
       assert.ok(shape.width>=40&&shape.height>=40&&shape.width<150,'mobile search clear must be horizontal and touch-sized '+JSON.stringify(shape));
       assert.equal(shape.writingMode,'horizontal-tb','clear label must not stack letters');
       await clear.click();
       assert.equal(await search.inputValue(),'');
      }
      const workflow=page.getByRole('navigation',{name:'Рабочие разделы этапа'});
      await workflow.waitFor({state:'visible'});
      assert.equal(await workflow.locator('.event-ops-workflow-context').count(),0,'list navigation consists of the three work sections');
      assert.match(await page.locator('.event-ops-stage-drawer>summary').innerText(),/Кубок USD/,'selected stage stays visible in the collapsed controls');
      const activeLabel=route==='/admin/registrations'?'Регистрации':'Инспекция въезда';
      const nextLabel=route==='/admin/registrations'?'Инспекция въезда':'Регистрации';
      const nextPath=route==='/admin/registrations'?'/admin/inspections':'/admin/registrations';
      assert.equal(await workflow.locator('[aria-current="page"]').getAttribute('aria-label'),activeLabel);
      assert.equal(await workflow.locator('.event-ops-workflow-step').count(),3,'three connected event-day steps');
       assert.equal(await actions.getByRole('button',{name:'Участники и допуски',exact:true}).count(),1,'unified roster remains inside actions');
      await workflow.getByRole('button',{name:nextLabel,exact:true}).click();
      await page.waitForURL(url=>url.pathname===nextPath&&url.searchParams.get('stageId')==='stage1');
      await page.locator('.event-ops-workflow-step.is-active').waitFor();
      assert.equal(await page.locator('.event-ops-workflow-step.is-active').getAttribute('aria-label'),nextLabel);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'workflow switching preserves mobile width');
      row.adminEventWorkflow='stage ID deep-link and active step preserved';
      await page.goto(base+route,{waitUntil:'networkidle'});
      row.adminEventOperations='full-width responsive roster and status controls';
      if(route==='/admin/inspections'){
       if(await page.locator('.event-ops-actions-drawer').getAttribute('open')===null)await page.locator('.event-ops-actions-drawer>summary').click();
       await page.getByRole('button',{name:'Регистрация на месте',exact:true}).click();
       await page.getByRole('button',{name:'Новый участник на въезде'}).click();
       const brandInput=page.getByRole('combobox',{name:'Марка автомобиля'});
       await brandInput.fill('Toy');
       await page.getByRole('option',{name:'Toyota',exact:true}).click();
       const modelInput=page.getByRole('combobox',{name:'Модель автомобиля'});
       await modelInput.fill('Corolla');
       await page.getByRole('option',{name:'Corolla',exact:true}).click();
       assert.equal(await brandInput.inputValue(),'Toyota','inspection make is chosen from catalog');
       assert.equal(await modelInput.inputValue(),'Corolla','inspection model is filtered by make');
       row.inspectionVehiclePicker='Toyota > Corolla searchable catalog selection; no live writes';
      }
     }
     if(role==='ADMIN'&&route==='/admin/stage-report?stageId=stage1'){
      const header=page.locator('.usd-report-hero');
      await header.waitFor({state:'visible'});
      const headerStyle=await header.evaluate(element=>({image:getComputedStyle(element).backgroundImage,color:getComputedStyle(element).color}));
      assert.match(headerStyle.image,/rgb\(255, 255, 255\)/,'report header must be white, not charcoal');
      const sportsSummary=page.locator('summary').filter({hasText:'Спортивная статистика и команды'});
      await sportsSummary.click();
      assert.equal(await page.locator('.usd-report-group-row:visible').count(),2,'class and podium directions get separate group headings when expanded');
      assert.equal(await page.locator('.usd-report-group-row:visible').first().innerText(),'SPL');
      await sportsSummary.click();
      row.stageReport='white heading; grouped class and podium rows';
     }
     if(role==='ONBOARDING'&&route==='/participant'){
      const onboarding=page.locator('.profile-match-page.usd-member');
      await onboarding.waitFor({state:'visible'});
      assert.equal(await page.locator('.participant-account-security').count(),0,'security settings must not interrupt first login');
      const firstLoginSurface=await onboarding.evaluate(el=>getComputedStyle(el).backgroundColor);assert.ok(['rgb(8, 11, 16)','rgb(7, 9, 13)'].includes(firstLoginSurface),'first-login backdrop must stay dark graphite, never white: '+firstLoginSurface);
      const header=page.locator('.profile-match-hero h1');
      assert.match(await header.innerText(),/Один профиль USD/);
      await page.locator('#historical-profile-name').fill('Иванов Иван');
      await page.getByRole('button',{name:/Найти профиль/}).click();
      await page.locator('.historical-match-card').first().waitFor({state:'visible'});
      assert.equal(await page.locator('.historical-match-card').count(),2,'protected and eligible candidates should both appear');
      assert.equal(await page.locator('.historical-match-card .profile-match-action').count(),1,'only eligible candidate can self-link');
      assert.match(await page.locator('.historical-match-unavailable').innerText(),/Требуется подтверждение/);
      await page.getByRole('button',{name:/Я не участвовал ранее.*создать новый профиль/i}).click();
      assert.equal(await page.getByRole('button',{name:/Подтвердить создание профиля/}).isDisabled(),true,'newcomer action requires explicit FIO');
      await page.getByPlaceholder('Иванов',{exact:true}).fill('Иванов');
      await page.getByPlaceholder('Иван',{exact:true}).fill('Иван');
      assert.equal(await page.getByRole('button',{name:/Подтвердить создание профиля/}).isEnabled(),true);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'expanded newcomer fields fit viewport');
      row.firstLogin='dark premium identity matching, protected profile, explicit new profile, no security panel';
     }
     if(role==='ADMIN'&&route==='/admin/cars/configurations?carId=car1'){
      const editorButton=page.getByRole('button',{name:'Редактировать',exact:true});
      await editorButton.click();
      await page.locator('.configuration-editor-page .config-editor-intro').waitFor({state:'visible'});
      assert.equal(await page.locator('.catalog-request-inline,.catalog-request-form').count(),0,
       'manual equipment must not require a catalog approval request');
      const samples=await page.evaluate(()=>{
       const selectors=[
        '.configuration-editor-page .config-editor-intro',
        '.configuration-editor-page .configuration-admission-guide',
        '.configuration-editor-page .config-section',
        '.configuration-editor-page .config-basic-grid > label',
       ];
       const luminance=color=>{
        const match=color.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        return match?(Number(match[1])+Number(match[2])+Number(match[3]))/3:null;
       };
       return selectors.map(selector=>{
        const node=document.querySelector('.admin-configurations-shell '+selector);
        if(!node)return {selector,missing:true};
        const style=getComputedStyle(node);
        const image=style.backgroundImage;
        const imageColors=[...image.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)/g)].map(m=>(Number(m[1])+Number(m[2])+Number(m[3]))/3);
        return {selector,background:style.backgroundColor,image,backgroundLight:luminance(style.backgroundColor),textLight:luminance(style.color),imageColors};
       });
      });
      for(const sample of samples){
       assert.equal(sample.missing,undefined,'required admin car control missing: '+sample.selector);
       if(sample.selector.endsWith('> label')){
        assert.ok(sample.textLight!==null&&sample.textLight<150,'admin editor labels must have dark ink: '+JSON.stringify(sample));
       }else{
        assert.ok((sample.backgroundLight??0)>=235,'admin editor has a dark surface: '+JSON.stringify(sample));
        assert.ok(sample.imageColors.every(value=>value>=210),'admin editor uses dark gradient: '+JSON.stringify(sample));
       }
      }
      row.adminCarPalette='light configuration editor backgrounds and readable labels';
     }
     if(role==='ADMIN'&&route==='/admin/cars/new'){
      const fields=await page.evaluate(()=>{
       const names=['.usd-car-editor-journey','.usd-car-editor-step','.usd-car-editor-panel'];
       return names.map(selector=>{
        const node=document.querySelector(selector);
        if(!node)return {selector,missing:true};
        const style=getComputedStyle(node);
        return {selector,bg:style.backgroundColor,color:style.color};
       });
      });
      for(const field of fields){
       assert.equal(field.missing,undefined,'admin vehicle editor field exists: '+field.selector);
       assert.match(field.bg,/rgb\(2(?:[3-5]\d|[4-5]\d),/,'admin car editor must have light panels: '+JSON.stringify(field));
      }
      row.adminCarCreationPalette='light wizard panels and steps';
     }
     if(width<=760&&role==='PARTICIPANT'&&route==='/participant'){
      let delay=true;
      await page.route('**/participants/me',async request=>{
       if(delay){delay=false;await new Promise(resolve=>setTimeout(resolve,650))}
       await request.fallback();
      });
      await page.reload({waitUntil:'domcontentloaded'});
      const dock=page.locator('body > .participant-dock-viewport > .participant-tabs');
      await dock.waitFor({state:'visible'});
      const observe=()=>dock.evaluate(element=>{
       const rect=element.getBoundingClientRect(),style=getComputedStyle(element);
       return {parent:element.parentElement?.parentElement===document.body,position:style.position,
        bottom:rect.bottom,viewport:innerHeight,height:rect.height,background:style.backgroundColor};
      });
      const initial=await observe();
      await page.waitForTimeout(800);
      const loaded=await observe();
      for(const [label,value] of [['loading',initial],['loaded',loaded]]){
       assert.equal(value.parent,true,'member dock must be portaled before paint: '+label);
       assert.equal(value.position,'fixed','member dock must be fixed: '+label);
       assert.ok(Math.abs(value.bottom-(value.viewport-5))<=1,'member island does not retain its bottom inset: '+label+' '+JSON.stringify(value));
      }
      assert.ok(Math.abs(initial.height-loaded.height)<=1,'bottom navigation jumps during data load: '+JSON.stringify({initial,loaded}));
      await page.unroute('**/participants/me');
      row.memberDockStability='mobile dock is bottom-fixed and unchanged during delayed first data load';
     }
     if(route==='/admin/participants'&&role==='ADMIN'){
      const participants=page.locator('.panel.table-wrap[data-resource="/admin/participants"]');
      const rows=participants.locator('.data-table tbody tr');
      await rows.first().waitFor({state:'visible'});
      assert.equal(await rows.first().getAttribute('tabindex'),'0','participant list has keyboard focusable cards');
      const search=page.getByRole('searchbox',{name:'ФИО, город, команда'});
      await search.fill('Случайный несуществующий участник USD 999');
      await page.getByText('Ничего не найдено по запросу').waitFor({state:'visible'});
      await page.getByRole('button',{name:'Показать всех участников'}).click();
      assert.equal(await search.inputValue(),'');
      await rows.first().waitFor({state:'visible'});
      row.participantSearchRecovery='clear no-match filter, restore participant cards and keyboard focus';
     }
     if(route==='/admin/cars'&&role==='ADMIN'){
      assert.equal(await page.locator('.data-table tbody tr').count(),10);
      await page.getByRole('button',{name:'Загрузить ещё: автомобилей',exact:true}).click();
      assert.equal(await page.locator('.data-table tbody tr').count(),20);
      assert.match(await page.locator('.data-table tbody tr').nth(10).innerText(),/Vesta 11/);
      const carSearch=page.getByRole('searchbox',{name:'Поиск автомобилей'});
      await carSearch.fill('Случайная несуществующая модель USD 999');
      await page.getByText('По запросу ничего не найдено').waitFor({state:'visible'});
      assert.equal(await page.locator('.usd-admin-cars-list .data-table tbody tr').count(),0);
      await page.getByRole('button',{name:'Показать все автомобили'}).click();
      assert.equal(await carSearch.inputValue(),'');
      assert.equal(await page.locator('.usd-admin-cars-list .data-table tbody tr').count(),10);
      assert.equal(await page.locator('.usd-admin-cars-list .data-table tbody tr').first().getAttribute('tabindex'),'0','car card can receive keyboard focus');
      row.carSearchRecovery='no-match state recovers to all 10 visible cars with keyboard focusable rows';
      row.carPagination='10 rows per page; next and previous passed';
     }
     if(route==='/participant'&&role==='PARTICIPANT'){
      await page.locator('.participant-tabs').getByRole('link',{name:'Гараж',exact:true}).click();await page.waitForURL(/tab=cars/);
      await page.goBack();assert.equal(await page.locator('.participant-tabs [aria-current="page"]').innerText(),'Обзор');
      if(width<=760){
       const box=await page.locator('.participant-tabs').boundingBox();
       const height=await page.evaluate(()=>innerHeight);
       assert.ok(Math.abs(box.y+box.height-(height-5))<=1,'member island must keep its bottom inset after Back');
      }
      if([390,1440].includes(width)){
       const secondCar={...car,id:'qa-granta',model:'Granta',configurations:[]};
       const carFixture=async intercepted=>intercepted.request().method()==='GET'?intercepted.fulfill({json:[car,secondCar]}):intercepted.fallback();
       const carList='**/participants/me/cars';
       await page.route(carList,carFixture);
       const newWrites=[];
       const watch=request=>{if(isCandidateApiRequest(request.url())&&request.method()==='POST'&&new URL(request.url()).pathname==='/registrations/me')newWrites.push(request.url());};
       page.on('request',watch);
       try{
        await page.reload({waitUntil:'domcontentloaded'});
        const mainAction=page.locator('.member-race-card .primary-button');
        await page.getByRole('button',{name:'Lada Granta',exact:true}).click();
        await mainAction.filter({hasText:'Подать заявку'}).click();
        await page.waitForURL(url=>url.pathname==='/participant/register'&&url.searchParams.get('stageId')==='stage1'&&url.searchParams.get('resumeCar')===secondCar.id);
        const selectedCar=page.getByRole('combobox',{name:'Ваш автомобиль',exact:true});
        const waitForCar=()=>page.waitForFunction(value=>[...document.querySelectorAll('select')].some(node=>node.value===value),secondCar.id);
        await waitForCar();assert.equal(await selectedCar.inputValue(),secondCar.id);
        assert.equal(await page.getByRole('button',{name:'Перейти к классам',exact:true}).isEnabled(),false,'the second car must use its own equipment');
        await page.screenshot({path:path.join(output,'dashboard-selected-car-'+width+'.png')});
        await page.reload({waitUntil:'domcontentloaded'});
        await waitForCar();assert.equal(await selectedCar.inputValue(),secondCar.id);
        assert.deepEqual(newWrites,[],'selecting or reloading a car must not submit an application');
        row.dashboardSelectedCar='the dashboard vehicle, admission gate and chosen stage survive refresh';
       }finally{
        page.off('request',watch);
        await page.unroute(carList,carFixture);
        await page.goto(base+route,{waitUntil:'networkidle'});
       }
      }
      row.participantHistory='passed';
     }
     if(role===null&&route==='/'&&width<=1100){
      const toggle=page.locator('.public-nav-toggle');await toggle.click();
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      const publicBackdrop=page.locator('.usd-live > .public-nav-scrim');
      await publicBackdrop.waitFor({state:'visible'});
      const backdropAlpha=await publicBackdrop.evaluate(el=>parseFloat(getComputedStyle(el).backgroundColor.split(',').at(-1)));
      assert.ok(backdropAlpha>=.7,'public menu must dim the full viewport');
      const menuBackground=await page.locator('.public-nav-links[data-open="true"]').evaluate(el=>getComputedStyle(el).backgroundColor);
      assert.equal(menuBackground,'rgb(18, 19, 22)','public mobile menu background must be opaque graphite');
      assert.equal(await page.evaluate(()=>document.body.style.overflow),'hidden','public menu locks page scroll');
      await page.keyboard.press('Escape');assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      assert.equal(await publicBackdrop.count(),0,'Escape removes public scrim');
      assert.notEqual(await page.evaluate(()=>document.body.style.overflow),'hidden','public menu restores scrolling');
      await toggle.click();
      await publicBackdrop.click({position:{x:5,y:250}});
      assert.equal(await toggle.getAttribute('aria-expanded'),'false','public backdrop dismisses menu');
      await toggle.click();await page.keyboard.press('Escape');
      await toggle.click();await page.getByRole('navigation',{name:'Основная навигация'}).getByRole('link',{name:'Этапы',exact:true}).click();await page.waitForURL(/\/stages$/);
      assert.equal(await page.getByRole('button',{name:'Открыть меню',exact:true}).getAttribute('aria-expanded'),'false');
      row.mobilePublicNavigation='passed';
      await page.goto(base+route,{waitUntil:'networkidle'});
     }
     if(role==='PARTICIPANT'&&route==='/participant?tab=registrations'){
      const card=await page.locator('.participant-registration-list>article').first().boundingBox();
      const main=await page.locator('.participant-registration-main').first().boundingBox();
      assert.ok(main.width>=card.width-50,'registration content uses the card width instead of squeezing beside cancel');
      assert.ok(await page.getByRole('button',{name:/Открыть карточку регистрации/}).isVisible());
     }
     const dockAction=route==='/participant/configurations?carId=car1'?'Новая версия':route==='/participant?tab=registrations'?'Мой QR-пропуск USD':null;
     if(role==='PARTICIPANT'&&width<=390&&dockAction){
      await page.setViewportSize({width,height:844});
      await page.evaluate(()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();scrollTo(0,0)});
      const keyboardFocus=page.locator('button:focus-visible').filter({hasText:dockAction});
      for(let step=0;step<24&&!(await keyboardFocus.count());step++)await page.keyboard.press('Tab');
      assert.equal(await keyboardFocus.count(),1,'Tab must reach '+dockAction);
      const isUnobscured=()=>page.waitForFunction(()=>{
       const control=document.activeElement,dock=document.querySelector('body > .participant-dock-viewport > .participant-tabs');
       if(!control||!dock)return false;
       const rect=control.getBoundingClientRect();
       return rect.top>=0&&rect.bottom<=dock.getBoundingClientRect().top-2&&[rect.top+4,rect.bottom-4].every(y=>control.contains(document.elementFromPoint(rect.left+rect.width/2,y)));
      });
      await isUnobscured();
      await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
      assert.equal(await keyboardFocus.count(),1,'Shift+Tab returns to the same action');
      await isUnobscured();
      row.memberDockKeyboard='Tab and Shift+Tab reveal the whole action above the dock';
      await page.setViewportSize({width,height:960});
     }
     if(role==='PARTICIPANT'&&route==='/participant?tab=profile')assert.equal(await page.locator('main h1').innerText(),'Мой профиль');
     if(role==='PARTICIPANT'&&route==='/participant/configurations?carId=car1&stageId=stage1'){
      await page.getByRole('button',{name:'Вернуться к заявке на этап',exact:true}).click();
      await page.waitForURL(/participant\/register\?stageId=stage1&resumeCar=car1/);
      const car=page.getByRole('combobox',{name:'Ваш автомобиль',exact:true});
      await car.waitFor();
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('select')).some(node=>node.value==='car1'));
      assert.equal(await car.inputValue(),'car1');
      await page.reload({waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('select')).some(node=>node.value==='car1'));
      assert.equal(await car.inputValue(),'car1');
      row.returnFromEquipment='same stage and owned vehicle survive refresh without a second write';
     }
     if(role==='PARTICIPANT'&&route==='/participant/register?stageId=stage1'){
      const next=page.getByRole('button',{name:'Перейти к классам',exact:true});
      assert.equal(await next.isEnabled(),false,'cannot skip vehicle selection');
      assert.equal(await page.getByRole('button',{name:'03 Подтверждение',exact:true}).isEnabled(),false);
      await page.getByLabel('Ваш автомобиль',{exact:true}).selectOption('car1');
      await page.getByLabel('Сохранённое оборудование',{exact:true}).selectOption('v1');
      assert.equal(await next.isEnabled(),true);
      await page.screenshot({path:path.join(output,'registration-step1-'+width+'.png'),fullPage:true});
      await next.click();
      await page.getByRole('heading',{name:'В каких классах участвуете?',exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Проверить заявку',exact:true}).isEnabled(),false,'requires a class');
      await page.locator('.registration-class-option').filter({hasText:'Limited 2.0'}).click();
      await page.screenshot({path:path.join(output,'registration-step2-'+width+'.png'),fullPage:true});
      await page.getByRole('button',{name:'Проверить заявку',exact:true}).click();
      await page.getByRole('heading',{name:'Проверьте вашу заявку',exact:true}).waitFor();
      assert.equal(await page.locator('.registration-submit').isEnabled(),false,'requires rule consent');
      await page.locator('.registration-rules-consent input').check();
      assert.equal(await page.locator('.registration-submit').isEnabled(),false,'first-time registration still requires independent protocol consent');
      const protocol=page.locator('.registration-protocol-block .consent-option input');
      assert.equal(await protocol.isChecked(),false,'official protocol opt-in must start unchecked');
      assert.equal(await page.locator('.registration-protocol-block a[href="/documents/officialProtocolConsent"]').count(),1,'the separate published protocol must be readable');
      await protocol.check();
      assert.equal(await page.locator('.registration-submit').isEnabled(),true);
      await page.getByRole('button',{name:'Изменить классы',exact:true}).click();
      assert.equal(await page.locator('.registration-class-option input').first().isChecked(),true,'back preserves class selection');
      await page.getByRole('button',{name:'Назад',exact:true}).click();
      assert.equal(await page.getByLabel('Ваш автомобиль',{exact:true}).inputValue(),'car1');
      assert.equal(await page.getByLabel('Сохранённое оборудование',{exact:true}).inputValue(),'v1');
      await page.getByRole('button',{name:'Перейти к классам',exact:true}).click();
      await page.getByRole('button',{name:'Проверить заявку',exact:true}).click();
      row.registrationFlow='three steps; back preserves choices; separate protocol consent and rules gates';
      const end=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(end.scroll<=end.width+1,'confirmation fits viewport');
      if(width===390){
       assert.equal(await page.locator('.registration-submit').isEnabled(),true,'consents and choices persist across steps');
       await page.locator('.registration-submit').click();
       await page.waitForURL(url=>url.pathname==='/participant/registration-success');
       await page.getByRole('heading',{name:'Регистрация успешно сохранена'}).waitFor();
       assert.deepEqual(registrationWrites.map(entry=>entry.method+' '+entry.path),[
        'PATCH /auth/protocol-consent','POST /registrations/me'
       ],'versioned consent must be saved before registration POST');
       assert.deepEqual(registrationWrites[0].body,{consent:true,version:'fixture'});
       assert.deepEqual(registrationWrites[1].body.classIds,['class1']);
       assert.equal(registrationWrites[1].body.carId,'car1');
       row.registrationFlow+='; consent→registration→QR success using mocked writes';
      }
      assert.equal(errors.length,0,'flow has no runtime errors');
     }
     if(role==='PARTICIPANT'&&route.includes('&edit=')){
      assert.equal(await page.locator('.catalog-request-inline,.catalog-request-form').count(),0,
       'adding a model never requires catalog approval');
      const nav=page.getByRole('navigation',{name:'Разделы конфигуратора'});
      for(const key of ['FRONT','REAR','POWER','BOX','NOTES','SETUP','SUB']){
       const tab=nav.locator('[data-section="'+key+'"]');await tab.click();
       assert.equal(await tab.getAttribute('aria-pressed'),'true');
      }
      if(width<=390){
       await page.getByRole('button',{name:'Действия с оборудованием'}).click();
       const actions=page.locator('.member-config-actions-sheet');
       assert.equal(await actions.getAttribute('role'),'region',
        'mobile configuration actions must appear inline, never as a bottom sheet');
       assert.equal(await actions.getAttribute('aria-modal'),null,
        'mobile actions must not mark other page sections as modal');
       assert.equal(await actions.evaluate(node=>getComputedStyle(node.parentElement).position),'static');
       await actions.getByRole('button',{name:'Закрыть меню действий'}).click();
      }
      const workspace=page.locator('.config-direction-workspace[data-direction="SUB"]');
      const before=await workspace.locator('.config-row').count();
      await workspace.getByRole('button',{name:'Добавить',exact:true}).first().click();
      const picker=page.locator('.member-config-picker-screen');
      assert.equal(await picker.getAttribute('role'),width<=600?'region':'dialog',
       'mobile equipment editing must be part of the page, not a modal');
      // Partial brand input suggests brands only, never their entire model list.
      const brandInput=picker.getByRole('searchbox',{name:'Бренд'});
      const modelInput=picker.getByRole('searchbox',{name:'Модель'});
      const suggestionList=picker.locator('.member-config-picker-list');
      await brandInput.fill('Alp');
      await suggestionList.getByRole('button',{name:/Alphard/}).waitFor({state:'visible',timeout:10000});
      assert.equal(await suggestionList.getByRole('button',{name:/Machete/}).count(),0,
       'typing a partial brand must show brands first, not matching model cards');
      await suggestionList.getByRole('button',{name:/Alphard/}).click();
      assert.equal(await brandInput.inputValue(),'Alphard','the selected brand populates the brand field');
      await modelInput.fill('missing-fixture');
      assert.equal(await picker.getByRole('button',{name:'Добавить в бас',exact:true}).isEnabled(),true,
       'unlisted models are still saved without admin approval');
      await picker.getByRole('button',{name:'Добавить в бас',exact:true}).click();
      assert.equal(await workspace.locator('.config-row').count(),before+1,'manual equipment appears in the chosen direction');
      assert.match(await workspace.locator('.member-equipment-item').last().innerText(),/Alphard missing-fixture/);
      await workspace.getByRole('button',{name:'Добавить',exact:true}).first().click();
      await brandInput.fill('Alp');
      await suggestionList.getByRole('button',{name:/Alphard/}).click();
      await modelInput.fill('Machete');
      await suggestionList.getByRole('button',{name:/Machete/}).click();
      const pickerBox=await picker.boundingBox(),footBox=await picker.locator('.member-config-picker-foot').boundingBox();
      assert.ok(footBox.y+footBox.height<=pickerBox.y+pickerBox.height+1,'catalog actions stay inside the dialog');
      await picker.getByRole('button',{name:'Добавить в бас',exact:true}).click();
      assert.equal(await workspace.locator('.config-row').count(),before+2,'catalog and manual equipment appear in the chosen direction');
      const equipment=workspace.locator('.member-equipment-item').last();
      const summary=equipment.locator('summary');
      const opened=equipment.and(page.locator('details[open]'));
      const closed=equipment.and(page.locator('details:not([open])'));
      const quantity=equipment.getByLabel('Общее количество сабвуферов в системе',{exact:true});
      // Put the header in the usable viewport before the real pointer click.
      // Scrolling only into view can leave it at the fixed mobile dock.
      const clickEquipmentSummary=async()=>{
       await summary.evaluate(element=>element.scrollIntoView({block:'center',behavior:'instant'}));
       await summary.click();
      };
      await closed.waitFor({state:'attached',timeout:3000});
      await clickEquipmentSummary();
      await opened.waitFor({state:'attached',timeout:3000});
      await quantity.fill('3');
      assert.equal(await equipment.locator('.member-equipment-quantity').innerText(),'3 шт.');
      await clickEquipmentSummary();
      await closed.waitFor({state:'attached',timeout:3000});
      await equipment.locator('input').first().waitFor({state:'hidden',timeout:3000});
      await quantity.waitFor({state:'hidden',timeout:3000});
      await clickEquipmentSummary();
      await opened.waitFor({state:'attached',timeout:3000});
      await quantity.waitFor({state:'visible',timeout:3000});
      assert.equal(await quantity.inputValue(),'3','equipment count survives collapsing and reopening the card');
      await clickEquipmentSummary();
      await closed.waitFor({state:'attached',timeout:3000});
      await quantity.waitFor({state:'hidden',timeout:3000});
      if(width<=390){
       await page.setViewportSize({width,height:568});
       await workspace.getByRole('button',{name:'Добавить',exact:true}).first().click();
       const shortDialog=page.locator('.member-config-picker-screen');
       assert.equal(await shortDialog.getAttribute('role'),'region',
        'the mobile form is inline and accessible as a region');
       assert.equal(await shortDialog.getAttribute('aria-modal'),null,
        'inline mobile editing does not block the rest of the page');
       // Keyboard-sized screen: the document scrolls, not a nested modal body.
       await page.setViewportSize({width,height:355});
       const footer=shortDialog.locator('.member-config-picker-foot');
       await footer.scrollIntoViewIfNeeded();
       const layout=await shortDialog.evaluate(node=>{
        const overlay=node.closest('.member-config-picker-overlay');
        const body=node.querySelector('.member-config-picker-body');
        const list=node.querySelector('.member-config-picker-list');
        const foot=node.querySelector('.member-config-picker-foot').getBoundingClientRect();
        return {position:getComputedStyle(overlay).position,
         bodyOverflow:getComputedStyle(body).overflowY,
         listOverflow:getComputedStyle(list).overflowY,
         panelOverflow:getComputedStyle(node).overflowY,
         pageScrollHeight:document.scrollingElement.scrollHeight,
         viewportHeight:innerHeight,scrollTop:scrollY,footerBottom:foot.bottom};
       });
       assert.equal(layout.position,'static','mobile editor must not float over the page');
       assert.equal(layout.bodyOverflow,'visible','no nested scrollable form on iPhone');
       assert.equal(layout.listOverflow,'visible','no nested scrollable suggestion list on iPhone');
       assert.equal(layout.panelOverflow,'visible','the mobile form expands in document flow');
       assert.ok(layout.pageScrollHeight>layout.viewportHeight,'the document provides the native scrolling surface');
       assert.ok(layout.scrollTop>0,'scrolling to save action moves the page, not a modal');
       assert.ok(layout.footerBottom<=layout.viewportHeight+2,
        'add action remains reachable by native scrolling: '+JSON.stringify(layout));
       await page.setViewportSize({width,height:568});
       await shortDialog.getByRole('button',{name:'Закрыть выбор оборудования',exact:true}).click();
       await page.setViewportSize({width,height:960});
       row.shortMobileCatalog='inline native-page editor at 568px/355px; keyboard scroll uses document, not a modal';
      }
      row.configuratorInteraction='brand first, model second; manual names and catalog models added to SUB without saving';
      await page.evaluate(()=>scrollTo(0,0));
     }
     if(role==='ADMIN')await verifyAdminSearch(page,route,width,output);
     row.selectTextSpace=await verifySelectTextSpace(page);
     if(AxeBuilder){
      const brandedControls=page.locator('.profile-match-logo, .participant-portal-header .public-brand');
      if(await brandedControls.count()){
       const name=await brandedControls.locator('strong').isVisible()?/личный кабинет/i:/USD/;
       await brandedControls.and(page.getByRole('button',{name})).waitFor();
      }
      const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
      row.axe={violations:axe.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),incomplete:axe.incomplete.length,passes:axe.passes.length};
      assert.equal(row.axe.violations.length,0,'WCAG A/AA violations: '+JSON.stringify(row.axe.violations));
     }
     row.status='passed';
    }catch(error){row.status='failed';row.error=error.message;row.runtimeErrors=errors;report.failures.push({role:row.role,width,route,error:error.message})}
    const name=row.role+'-'+width+'-'+route.replace(/[^a-zA-Z0-9]/g,'_');
    await page.screenshot({path:path.join(output,name+'.png'),fullPage:true,timeout:10000}).catch(error=>{row.screenshotError=error.message});
    row.durationMs=Date.now()-startedAt;
    page.off('pageerror',onError);report.pages.push(row);console.log(JSON.stringify(row));
    await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));
   }
   await context.close();
  }
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));report.finishedAt=new Date().toISOString();report.requests=[...requests];await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2))}
console.log('CANDIDATE_QA_SUMMARY '+JSON.stringify({pages:report.pages.length,passed:report.pages.filter(p=>p.status==='passed').length,failures:report.failures,blocked}));
if(report.failures.length||blocked.length)process.exitCode=1;
