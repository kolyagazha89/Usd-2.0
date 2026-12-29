import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const {chromium,webkit}=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=path.join(root,'frontend/dist'),out=path.resolve(process.env.USD_NAV_QA_OUT??'admin-navigation-browser-qa');await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'};
const server=createServer(async(req,res)=>{try{const file=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(dist+path.sep))return res.writeHead(403).end();let body,ext=path.extname(file);try{body=await readFile(file)}catch{body=await readFile(path.join(dist,'index.html'));ext='.html'}res.writeHead(200,{'Content-Type':mime[ext]??'application/octet-stream'}).end(body)}catch{res.writeHead(500).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch(getBrowserLaunchOptions()),report=[];
try{
 for(const width of [390,1024,1366]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
  const participant={id:'person-1',photoUrl:'private-test-photo',lastName:'Тестовый',firstName:'Участник',isPublic:true};
  const cars=Array.from({length:60},(_,i)=>({id:'car-'+i,brand:'Lada',model:'Vesta '+i,participantId:participant.id,participant,registrationNumber:'А001АА181',registrationCountry:'RU',isActive:true,configurations:[]}));
  const stage={id:'stage-1',stageNumber:1,name:'Проверочный этап',date:'2026-11-29T12:00:00Z',status:'PUBLISHED',registrationOpen:true,season:{year:2026}};
  const otherStage={...stage,id:'stage-2',stageNumber:2,name:'Второй проверочный этап'};
  const news=Array.from({length:45},(_,i)=>({id:'news-'+i,title:'Проверочная новость '+i,excerpt:'Тестовая запись',body:'Текст новости',isPublished:false}));
  const registration={id:'reg-1',participantId:participant.id,participant,carId:cars[50].id,car:cars[50],stageId:stage.id,stage,participantNumber:1,status:'ACTIVE',classes:[]};
  const catalogBrands=Array.from({length:70},(_,i)=>({id:'brand-'+i,category:'HEAD_UNIT',name:'Марка '+String(i).padStart(2,'0'),isActive:true}));
  const catalogModels=catalogBrands.flatMap(b=>Array.from({length:45},(_,i)=>({id:b.id+'-model-'+i,category:b.category,brand:b.name,model:'Модель '+i,isActive:true})));
  let failCars=false,wrongStageDetail=false,delay=0;
  const handleRoute=async route=>{
   const url=new URL(route.request().url());if(url.origin===base)return route.continue();
   if(delay)await new Promise(r=>setTimeout(r,delay));
   if(url.pathname.startsWith('/media/private-file/'))return route.fulfill({contentType:'image/png',body:await readFile(path.join(dist,'usd/pwa-192.png'))});
   let data=[];
   if(url.pathname==='/auth/refresh')data={accessToken:'synthetic',user:{id:'fixture-admin',email:'admin@example.test',role:'ADMIN'}};
   else if(url.pathname==='/admin/participants')data=Array.from({length:80},(_,i)=>({...participant,id:i===50?participant.id:'person-'+(i+10),lastName:'Тестовый '+String(i).padStart(2,'0')}));
   else if(url.pathname==='/cars'){if(failCars)return route.fulfill({status:503,json:{message:'Временная ошибка'}});data=cars;}
   else if(url.pathname==='/stages'||url.pathname==='/stages/public')data=[stage,otherStage];
   // The real GET /stages/:id returns a stage object, not the list fallback.
   else if(url.pathname==='/stages/stage-1')data=wrongStageDetail?otherStage:stage;
   else if(url.pathname==='/stages/stage-2')data=otherStage;
   else if(url.pathname==='/statistics/stages/stage-1')data={stage,stats:{registrations:1,participants:1,cars:1,inspections:{},classResults:[]}};
   else if(url.pathname.includes('/participants/')&&url.pathname.endsWith('/cars'))data=[cars[50]];
   else if(url.pathname==='/history/participant/person-1')data={registrations:[registration]};
   else if(url.pathname.startsWith('/registrations'))data=url.searchParams.get('stageId')==='stage-2'?[{...registration,id:'reg-2',stageId:otherStage.id,stage:otherStage,carId:cars[51].id,car:cars[51]}]:[registration];
   else if(url.pathname==='/records/admin/current')data=[{id:'record',stage,stageId:stage.id,value:150,unit:'DB',achievedAt:stage.date,class:{id:'c',name:'Limited',direction:{name:'SPL'}},result:{registration}}];
   else if(url.pathname==='/seasons')data=[{id:'season',year:2026}];
   else if(url.pathname.startsWith('/site-settings'))data={settings:{catalogs:{componentBrands:catalogBrands,componentModels:catalogModels},branding:{},homepage:{blocks:[]},news,legal:{privacyText:Array.from({length:80},(_,i)=>'Раздел '+i+'\n'+('Текст политики обработки данных. '.repeat(20))).join('\n\n')}}};
   return route.fulfill({json:data});
  };
  await context.route('**/*',handleRoute);
  // Current built application, isolated synthetic stage data: reject a mismatched
  // detail response without exposing actions, then retry and show the right stage.
  // Run once across the supported viewport/engine matrix; preserve the original
  // connected-card and scroll tests below without relaxing their assertions.
  if(width===390){
   const stageReport=[];
   const wk=await webkit.launch(getBrowserLaunchOptions());
   try{
    for(const [engine,b] of [['chromium',browser],['webkit',wk]]){
     for(const w of [375,390,430,768,1024,1440,1920]){
      const proof=await b.newContext({viewport:{width:w,height:900},reducedMotion:'reduce',...(engine==='chromium'&&w===390?{recordVideo:{dir:path.join(out,'stage-authority-video'),size:{width:390,height:900}}}:{})});
      try{
       await proof.route('**/*',handleRoute);
       const p=await proof.newPage();
       wrongStageDetail=true;
       await p.goto(base+'/admin/stages/stage-1');
       const alert=p.getByRole('alert').filter({hasText:'Получены данные другого этапа'});
       await alert.waitFor();
       assert.equal(await p.locator('.page-actions').getByRole('button',{name:'Классы',exact:true}).count(),0);
       assert.equal(await p.getByRole('heading',{name:'Этап №1 · Проверочный этап',exact:true}).count(),0);
       const cookie=p.getByRole('button',{name:'Только необходимые',exact:true});
       if(await cookie.isVisible())await cookie.click();
       await p.screenshot({path:path.join(out,'stage-authority-error-'+engine+'-'+w+'.png'),fullPage:true});
       wrongStageDetail=false;
       await alert.getByRole('button',{name:'Повторить',exact:true}).click();
       await p.getByRole('heading',{name:'Этап №1 · Проверочный этап',exact:true}).waitFor();
       assert.ok(await p.locator('.page-actions').getByRole('button',{name:'Классы',exact:true}).isVisible());
       assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
       await p.screenshot({path:path.join(out,'stage-authority-recovered-'+engine+'-'+w+'.png'),fullPage:true});
       if(engine==='chromium'&&w===390)await p.waitForTimeout(800);
       stageReport.push({engine,width:w,wrongStageRejected:true,correctStageRecovered:true});
      }finally{wrongStageDetail=false;await proof.close()}
     }
    }
   }finally{await wk.close()}
   await writeFile(path.join(out,'stage-authority-report.json'),JSON.stringify(stageReport,null,2));
  }
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  const cookie=async()=>{const button=page.getByRole('button',{name:'Только необходимые',exact:true});if(await button.isVisible())await button.click()};
  const scroll=async top=>{await page.mouse.move(width/2,450);await page.mouse.wheel(0,top);await page.waitForTimeout(150)};
  const expectTop=async()=>{await page.waitForFunction(()=>window.scrollY<5)};
  await page.goto(base+'/admin/participants?view=person-1');await page.getByRole('button',{name:/Автомобили ·/}).click();await page.locator('.participant-car-list a').waitFor();await cookie();
  await page.locator('.participant-car-list a').click();await page.getByRole('heading',{name:'Автомобиль',exact:true}).waitFor();
  assert.ok(page.url().includes('carId=car-50'));assert.equal(await page.locator('a.admin-return-link').count(),1);
  await page.reload();await page.getByRole('heading',{name:'Автомобиль',exact:true}).waitFor();
  await page.getByRole('button',{name:'Открыть конфигурации',exact:true}).click();await page.getByRole('heading',{name:'Конфигурации автомобиля',exact:true}).waitFor();
  await page.getByRole('button',{name:'Назад к автомобилям',exact:true}).click();await page.getByRole('heading',{name:'Автомобиль',exact:true}).waitFor();assert.ok(page.url().includes('carId=car-50'));
  await page.goto(base+'/admin/participants?view=person-1');await page.getByRole('button',{name:/Выступления ·/}).click();await page.locator('.participant-history-event h4 a').waitFor();await page.locator('.participant-history-event h4 a').click();await page.getByRole('heading',{name:'Этап №1 · Проверочный этап',exact:true}).waitFor();assert.equal(new URL(page.url()).pathname,'/admin/stages/stage-1');
  await page.getByRole('link',{name:'← Вернуться к исходной карточке',exact:true}).click();await page.getByRole('button',{name:/Выступления ·/}).click();await page.locator('.participant-history-event h4 a').waitFor();
  await page.goto(base+'/admin/registrations?stageId=stage-1');await page.locator('tbody tr').waitFor();await page.locator('td[data-label="Автомобиль"] a').click();await page.getByRole('heading',{name:'Автомобиль',exact:true}).waitFor();assert.ok(page.url().includes('carId=car-50'));
  // Changing a selector via replaceState must retain the real stage in links,
  // selected registration cards and scroll memory, even with a stale App path.
  await page.goto(base+'/admin/registrations?stageId=stage-1');await page.locator('tbody tr').waitFor();await page.locator('.event-ops-stage-drawer>summary').click();await page.locator('.toolbar.stage-picker select').filter({has:page.locator('option[value="stage-2"]')}).selectOption('stage-2');const selectedCar=page.locator('td[data-label="Автомобиль"] a').filter({hasText:'Vesta 51'});await selectedCar.waitFor();await selectedCar.scrollIntoViewIfNeeded();await scroll(10);const stageBefore=await page.evaluate(()=>scrollY);assert.equal(new URL(await selectedCar.getAttribute('href'),base).searchParams.get('returnTo'),'/admin/registrations?stageId=stage-2');await selectedCar.click();await page.getByRole('heading',{name:'Автомобиль',exact:true}).waitFor();await page.getByRole('link',{name:'← Вернуться к исходной карточке',exact:true}).click();await page.locator('tbody tr').waitFor();await page.waitForTimeout(200);assert.equal(new URL(page.url()).searchParams.get('stageId'),'stage-2');const stageAfter=await page.evaluate(()=>scrollY);assert.ok(Math.abs(stageAfter-stageBefore)<5,JSON.stringify({stageBefore,stageAfter}));await page.locator('tbody .event-ops-open').click();await page.getByRole('heading',{name:'Регистрация',exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.get('stageId'),'stage-2');await page.locator('.operation-detail-car a[href^="/admin/cars?"]').click();await page.getByRole('heading',{name:'Автомобиль',exact:true}).waitFor();await page.getByRole('link',{name:'← Вернуться к исходной карточке',exact:true}).click();await page.getByRole('heading',{name:'Регистрация',exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.get('view'),'reg-2');assert.equal(new URL(page.url()).searchParams.get('stageId'),'stage-2');
  await page.goto(base+'/admin/records');await page.locator('td[data-label="Класс"]').click();await page.getByRole('heading',{name:'Рекорд',exact:true}).waitFor();await page.locator('.admin-related-entities a[href^="/admin/cars?"]').click();await page.getByRole('heading',{name:'Автомобиль',exact:true}).waitFor();await page.getByRole('link',{name:'← Вернуться к исходной карточке',exact:true}).click();await page.getByRole('heading',{name:'Рекорд',exact:true}).waitFor();assert.ok(page.url().includes('view=record'));
  await page.goto(base+'/admin/records');await page.locator('td[data-label="Этап"] a').click();await page.getByRole('heading',{name:'Этап №1 · Проверочный этап',exact:true}).waitFor();
  // Saving an edit opened deep down an admin list must return to that row.
  await page.goto(base+'/admin/participants');await page.locator('tbody tr').first().waitFor();
  // The shared resource list now pages by default. Expand the fixture to 100
  // before exercising the deep-row edit/return and scroll preservation path.
  while(await page.locator('.admin-load-more button').count())await page.locator('.admin-load-more button').click();
  assert.equal(await page.locator('tbody tr').count(),80);
  const row=page.locator('tbody tr').nth(50);await row.locator('button[title="Изменить"]').scrollIntoViewIfNeeded();await scroll(50);const before=await page.evaluate(()=>scrollY);
  assert.ok(before>500);await row.locator('button[title="Изменить"]').click();await page.locator('.entity-form-actions button[type="submit"]').waitFor();
  for(let step=0;step<5;step++){const save=page.locator('.entity-form-actions button[type="submit"]');if(!await save.count())break;await save.click();await page.waitForTimeout(100)}
  await page.waitForURL(base+'/admin/participants');await page.locator('tbody tr').nth(50).waitFor();await page.waitForTimeout(300);
  const after=await page.evaluate(()=>scrollY);assert.ok(Math.abs(after-before)<5,JSON.stringify({width,before,after}));
  // A car edited directly from its list must return to that list, not its card.
  await page.goto(base+'/admin/cars');await page.locator('tbody tr').first().waitFor();while(await page.locator('tbody tr').count()<56)await page.getByRole('button',{name:'Загрузить ещё: автомобилей',exact:true}).click();const carEdit=page.locator('tbody tr').nth(55).locator('button[title="Изменить"]');await carEdit.scrollIntoViewIfNeeded();await scroll(40);const carsBefore=await page.evaluate(()=>scrollY);await carEdit.click();assert.equal(new URL(page.url()).searchParams.get('returnTo'),'/admin/cars');await page.locator('.usd-car-editor-journey button[type="submit"]').waitFor();for(let step=0;step<3;step++){await page.locator('.usd-car-editor-journey button[type="submit"]').click();await page.waitForTimeout(80)}await page.waitForURL(base+'/admin/cars');await page.locator('tbody tr').nth(55).waitFor();assert.ok((await page.locator('tbody tr').nth(55).innerText()).includes('Vesta 55'));await page.waitForTimeout(200);const carsAfter=await page.evaluate(()=>scrollY);assert.ok(Math.abs(carsAfter-carsBefore)<5,JSON.stringify({carsBefore,carsAfter,stageBefore,stageAfter}));
  // An editor driven by local state must also restore its original list.
  await page.goto(base+'/admin/news');await page.locator('tbody tr').nth(35).getByRole('button',{name:'Изменить',exact:true}).scrollIntoViewIfNeeded();await scroll(40);const newsBefore=await page.evaluate(()=>scrollY);await page.locator('tbody tr').nth(35).getByRole('button',{name:'Изменить',exact:true}).click();await page.getByRole('button',{name:'Сохранить черновик',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.news-editor'));await page.waitForTimeout(200);const newsAfter=await page.evaluate(()=>scrollY);assert.ok(Math.abs(newsAfter-newsBefore)<5,JSON.stringify({newsBefore,newsAfter}));
  // Missing and failed direct targets must not silently show an unrelated list.
  await page.goto(base+'/admin/cars?carId=missing');await page.getByRole('alert').filter({hasText:'Автомобиль не найден'}).waitFor();
  failCars=true;await page.goto(base+'/admin/cars?carId=car-50');await page.getByRole('alert').filter({hasText:'Временная ошибка'}).waitFor();failCars=false;await page.getByRole('button',{name:'Повторить загрузку'}).click();await page.getByRole('heading',{name:'Автомобиль',exact:true}).waitFor();
  await page.screenshot({path:path.join(out,'car-'+width+'.png'),fullPage:true});
  // Participant photo and compact history are actual browser-rendered controls.
  await page.goto(base+'/admin/participants?view=person-1');await page.locator('.admin-profile-photo img').waitFor();
  await page.waitForFunction(()=>document.querySelector('.admin-profile-photo img')?.naturalWidth>0);
  await page.getByRole('button',{name:/Выступления ·/}).click();assert.equal(await page.locator('.participant-history-event[open]').count(),0);
  await page.screenshot({path:path.join(out,'participant-'+width+'.png'),fullPage:true});
  // Long brand lists must not push models below them on any screen.
  await page.goto(base+'/admin/components');await page.locator('.catalog-brands-pane .catalog-list-select').first().waitFor();assert.ok(await page.getByRole('combobox',{name:'Категория оборудования',exact:true}).isVisible());
  const brandViewport=await page.locator('.catalog-brands-pane .catalog-list').evaluate(el=>({height:el.clientHeight,scrollHeight:el.scrollHeight}));
  assert.ok(brandViewport.height<650&&brandViewport.scrollHeight>brandViewport.height);
  await page.locator('.catalog-brands-pane .catalog-list-select').first().click();
  assert.equal(await page.locator('.catalog-models-pane .catalog-list-row').count(),20);
  const catalogLayout=await page.evaluate(()=>{
   const brands=document.querySelector('.catalog-brands-pane'),models=document.querySelector('.catalog-models-pane'),list=brands.querySelector('.catalog-list');
   return {brandsVisible:getComputedStyle(brands).display!=='none',modelsVisible:getComputedStyle(models).display!=='none',brandsTop:brands.getBoundingClientRect().top,modelsTop:models.getBoundingClientRect().top,listHeight:list.clientHeight,listScrollHeight:list.scrollHeight,overflow:document.documentElement.scrollWidth-innerWidth};
  });
  assert.ok(catalogLayout.modelsVisible);assert.ok(catalogLayout.overflow<=1);
  if(width<=900){
   assert.equal(catalogLayout.brandsVisible,false);
   await page.getByRole('button',{name:'Марки',exact:true}).click();await page.locator('.catalog-brands-pane .catalog-list-select').first().click();
   assert.ok(await page.locator('.catalog-models-pane').isVisible(),'same brand reopens models');
  }else assert.ok(Math.abs(catalogLayout.brandsTop-catalogLayout.modelsTop)<3,'desktop panes stay aligned');
  await page.screenshot({path:path.join(out,'catalog-'+width+'.png'),fullPage:true});
  // Public transitions and history after asynchronously loading content.
  await page.goto(base+'/privacy');await page.locator('.usd-live').waitFor();await cookie();await page.waitForTimeout(150);await scroll(1400);const privacyTop=await page.evaluate(()=>scrollY);assert.ok(privacyTop>500);
  delay=200;
  const toggle=page.locator('.public-nav-toggle');if(await toggle.isVisible())await toggle.click();await page.getByRole('navigation',{name:'Основная навигация'}).getByRole('link',{name:'Этапы',exact:true}).click();await page.waitForURL(base+'/stages');await page.waitForTimeout(550);await expectTop();
  await page.goBack();await page.waitForURL(base+'/privacy');await page.waitForTimeout(600);const restored=await page.evaluate(()=>scrollY);assert.ok(Math.abs(restored-privacyTop)<5,JSON.stringify({privacyTop,restored}));
  await page.goForward();await page.waitForURL(base+'/stages');await page.waitForTimeout(500);await expectTop();
  assert.deepEqual(errors,[]);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  report.push({width,catalogLayout,adminScroll:{before,after,newsBefore,newsAfter,carsBefore,carsAfter,stageBefore,stageAfter},publicHistory:{before:privacyTop,after:restored},errors});await context.close();
 }
 await writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}catch(error){for(const context of browser.contexts())for(const page of context.pages()){await page.screenshot({path:path.join(out,'failure.png'),fullPage:true}).catch(()=>{});await writeFile(path.join(out,'failure.txt'),String(error)+'\n'+await page.locator('body').innerText().catch(()=>''));}throw error;}finally{await browser.close();await new Promise(r=>server.close(r))}
