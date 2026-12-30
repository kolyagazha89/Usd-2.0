import {verifySeasonClassHandoff} from './qa-season-class-handoff.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {extname,resolve,sep} from 'node:path';
import {mkdir,readFile} from 'node:fs/promises';

const require=createRequire(resolve(process.env.USD_BROWSER_TOOLING??'node_modules','package.json'));
const {chromium,webkit}=require('playwright');
const engine=process.env.USD_WEBKIT_PATH?webkit:chromium;
const dist=resolve('frontend/dist');
const screenshots=process.env.USD_SEASON_FINALS_SCREENSHOTS;
if(screenshots)await mkdir(screenshots,{recursive:true});
// Optional synthetic demo portraits, never requested from the production site.
const demoSheet=process.env.USD_TITLE_DEMO_PORTRAITS?await readFile(process.env.USD_TITLE_DEMO_PORTRAITS):null;
const demoPortrait=(index)=>{
 const width=demoSheet.readUInt32BE(16),height=demoSheet.readUInt32BE(20);
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+(width/2)+'" height="'+height+'" viewBox="'+(index*width/2)+' 0 '+(width/2)+' '+height+'"><image width="'+width+'" height="'+height+'" href="data:image/png;base64,'+demoSheet.toString('base64')+'"/></svg>';
};

const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 const file=resolve(dist,'.'+decodeURIComponent(path));
 if(!file.startsWith(dist+sep)&&file!==dist)return res.writeHead(403).end();
 try{
  const fallback=!extname(path)||path==='/';
  res.setHeader('content-type',fallback?mime['.html']:mime[extname(path)]??'application/octet-stream');
  res.end(await readFile(fallback?resolve(dist,'index.html'):file));
 }catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const season={id:'season-a',year:2026,name:'USD 2026',status:'ACTIVE'};
const previous={id:'season-b',year:2025,name:'Сезон 2025',status:'ACTIVE'};
const stages=[
 {id:'final-a',name:'Финал на фестивале',stageNumber:97,calendarNumber:2,stageKind:'FINAL',status:'COMPLETED',city:'Тюмень',date:'2026-09-10T10:17:23.000Z',resultsPublishedAt:'2026-09-10',season,seasonId:season.id,startTimeMsk:null},
 {id:'cup-a',name:'Снежное соревнование',stageNumber:98,calendarNumber:null,stageKind:'WINTER_CUP',status:'PUBLISHED',city:'Тюмень',date:'2026-08-10',season},
 {id:'opening-a',name:'Открытие чемпионата',stageNumber:99,calendarNumber:1,stageKind:'OPENING',status:'PUBLISHED',city:'Тюмень',date:'2026-07-10',season},
];
const catalog=[
 {id:'spl',name:'Limited 2.0',direction:{id:'dir-spl',name:'SPL'}},
 {id:'other-spl',name:'2x2',direction:{id:'dir-spl',name:'SPL'}},
 {id:'bass',name:'BassRace 129.9',direction:{id:'dir-bass',name:'BassRace'}},
];
const titles=[1,2,3].map(place=>({id:'title-'+place,finalMeasure:place===1?{value:152.375,unit:'DB'}:null,place,year:2026,participantId:'athlete-'+place,classId:'spl',className:'Limited 2.0',
 seasonCar:{id:'car-'+place,brand:['Toyota','Honda','Lada'][place-1],model:['Celica','Civic','Kalina Sport'][place-1]},
 currentTeam:place===1?'Гараж Север':undefined,hasPhoto:place!==2,firstName:['Илья','Артём','Максим'][place-1],lastName:['Марков','Крылов','Воронов'][place-1],direction:'SPL',sourceStageId:stages[0].id,sourceStageName:stages[0].name,protocolUrl:'/results?stageId=final-a'}));
titles.push({...titles[0],id:'king-fixture',classId:'king-of-bassrace',className:'King of BassRace',direction:'BassRace',nomination:'KING_OF_BASSRACE'});
titles.push(
 {...titles[2],id:'other-spl',finalMeasure:{value:149.2,unit:'DB'},classId:'other-spl',className:'2x2',place:1,seasonCar:{id:'car-4',brand:'Lada',model:'2114'}},
 {...titles[0],id:'other-spl-second',finalMeasure:{value:148.54,unit:'DB'},classId:'other-spl',className:'2x2',place:2,seasonCar:null},
 {...titles[2],id:'bass',classId:'bass',className:'BassRace 129.9',direction:'BassRace',place:1,seasonCar:null},
);
let browser;
try{
 browser=await engine.launch({executablePath:process.env.USD_WEBKIT_PATH||process.env.USD_CHROMIUM_PATH||undefined,...(engine===chromium?{args:['--no-sandbox']}:{})});
 for(const width of (process.env.USD_TITLE_WIDTHS??'320,390,1440').split(',').map(Number)){
  const height=width===320?568:width===375?812:width<=430?844:900;
  const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'});
  const titlePhotoRequests=[];let inspectTitleMedia=false,missingPortrait=false,missingAll=false;
  let role='ADMIN'; const writes=[],patches=[];
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   const api=url.pathname.replace(/^\/api\//,'/');
   if(url.origin===base&&!url.pathname.startsWith('/api/'))return route.continue();
   if(url.hostname!=='api.usd-russia.ru'&&!url.pathname.startsWith('/api/'))return route.abort();
   const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true'};
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET,POST,PUT,PATCH,OPTIONS','access-control-allow-headers':'authorization,content-type'}});
   if(api.startsWith('/media/public-file/')){
    const id=api.split('/').at(-1),avatar=api.includes('/PARTICIPANT_PHOTO/');
    if(inspectTitleMedia)titlePhotoRequests.push(api);
    if(missingAll||id==='car-3'||(missingPortrait&&(id==='car-4'||(avatar&&id==='athlete-3'))))return route.fulfill({status:404,headers:{...headers,'cache-control':'no-store'}});
    if(avatar&&demoSheet&&['athlete-1','athlete-3'].includes(id))return route.fulfill({headers,contentType:'image/svg+xml',body:demoPortrait(id==='athlete-1'?0:1)});
    const [w,h]=avatar?[160,160]:id==='car-2'?[350,700]:id==='car-4'?[640,480]:[1200,400];
    const color=avatar?'#7b695d':id==='car-2'?'#293f45':'#344456';
    const figure=avatar?'<circle cx="50%" cy="40%" r="20%" fill="#d8c6ba"/><ellipse cx="50%" cy="100%" rx="45%" ry="40%" fill="#d8c6ba"/>':
     '<svg width="100%" height="100%" viewBox="0 0 300 150"><path fill="#c1ccd2" d="M17 90l40-9 31-29h71l27 27 69 14 12 12-10 7H15z"/><path fill="#33424d" d="M70 80l24-21h37v21zm67 0V59h19l23 21z"/><circle cx="63" cy="109" r="16" fill="#18202c"/><circle cx="211" cy="109" r="16" fill="#18202c"/></svg>';
    return route.fulfill({headers,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><rect width="100%" height="100%" fill="'+color+'"/>'+figure+'<rect x="1%" y="1%" width="98%" height="98%" fill="none" stroke="#91a2ad" stroke-width="3"/></svg>'});
   }
   let body=[],status=200;
   if(api==='/auth/refresh'){
    if(role) body={accessToken:'synthetic-fixture',user:{id:'admin-test',role,email:'admin@example.invalid'}};
    else status=401;
   }else if(api==='/statistics/dashboard')body={success:true,overview:{currentRecords:0},attention:{},currentStage:stages[2],upcomingStages:[stages[1]],recentStages:[stages[0]]};
   else if(api==='/stages/public')body=url.searchParams.has('view')?{data:stages,nextCursor:null,seasons:[2026]}:stages;
   else if(api==='/stages'&&request.method()==='POST'){
    const data=request.postDataJSON();
    writes.push(data);body={...data,id:'created-stage',season};status=201;
   }else if(api==='/stages')body=stages;
   else if(api==='/seasons')body=[season,previous];
   else if(api==='/stages/'+stages[0].id&&request.method()==='PATCH'){
    const data=request.postDataJSON();patches.push(data);body={...stages[0],...data};
   }else if(api==='/stages/'+stages[0].id)body={...stages[0],stageClasses:[{classId:'spl',class:{name:'Limited 2.0'}}]};
   else if(api==='/sport-achievements/classifications'){
    const dir=url.searchParams.get('directionId'),cls=url.searchParams.get('classId'),year=url.searchParams.get('year');
    body={data:titles.filter(row=>(!year||String(row.year)===year)&&(!dir||row.direction===(dir==='dir-spl'?'SPL':'BassRace'))&&(!cls||row.classId===cls)),nextCursor:null};
   }
   else if(api==='/sport-achievements/filters')body={years:[2026,2025],classes:catalog};
   else if(api.startsWith('/site-settings'))body={settings:{features:{automaticSeasonChampions:true,sportShowcase:true}}};
   else if(!['GET','HEAD'].includes(request.method()))return route.abort();
   return route.fulfill({status,json:body,headers});
  });
  const page=await context.newPage();page.setDefaultTimeout(12000);
  if(!process.env.USD_TITLE_ONLY){
  await page.goto(base+'/admin/stages');
  const table=page.locator('table[aria-label="Таблица: Этапы"]');
  await table.getByText('Зимний кубок',{exact:true}).waitFor();
  const cookies=page.getByRole('button',{name:'Только необходимые',exact:true});
  if(await cookies.isVisible())await cookies.click();
  const final=table.getByRole('row',{name:'Открыть этап: '+stages[0].name});
  assert.equal(await final.locator('td').first().textContent(),'2');
  await page.goto(base+'/admin');
  const currentMarker=page.locator('.dashboard-feature .stage-number');
  await currentMarker.waitFor();
  assert.equal(await currentMarker.textContent(),'1');
  const recentFinal=page.locator('button.stage-row').filter({hasText:stages[0].name});
  assert.equal(await recentFinal.locator('.stage-number').textContent(),'2');
  const unnumbered=page.locator('button.stage-row').filter({hasText:stages[1].name});
  assert.equal(await unnumbered.locator('.stage-number').textContent(),'');
  assert.match(await unnumbered.innerText(),/Зимний кубок/);
  await page.getByRole('button',{name:/Создать этап/}).click();
  await page.waitForURL(/\/admin\/stages\/new$/);
  const kind=page.getByLabel('Тип этапа');
  await kind.waitFor();
  await kind.click();
  const options=page.getByRole('listbox').getByRole('option');
  await options.first().waitFor();
  assert.deepEqual(await options.allTextContents(),['Открытие','Обычный','Финал','Зимний кубок']);
  await page.getByRole('option',{name:'Зимний кубок',exact:true}).click();
  assert.equal(await kind.inputValue(),'Зимний кубок');
  assert.equal(await page.getByLabel('Номер этапа',{exact:true}).count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'admin form must fit '+width);
  if(screenshots)await page.screenshot({path:screenshots+'/'+width+'-types.png'});
  const next=page.getByRole('button',{name:'Продолжить',exact:true});
  const name=page.getByRole('textbox',{name:'Название этапа',exact:true});
  const assertRequiredFocus=async()=>{
   await page.getByRole('alert').getByText('Заполните обязательное поле: Название этапа').waitFor();
   assert.ok(await name.evaluate(el=>document.activeElement===el),'first required field receives keyboard focus');
   const fieldBounds=await name.boundingBox();
   assert.ok(fieldBounds.y>=0&&fieldBounds.y+fieldBounds.height<=height,'focused field remains in the viewport');
   assert.ok(await name.evaluate(el=>{const box=el.getBoundingClientRect();return document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)===el}),'focused field is not covered');
  };
  await next.focus();
  await page.keyboard.press('Enter');
  await assertRequiredFocus();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await assertRequiredFocus();
  if(screenshots)await page.screenshot({path:screenshots+'/'+width+'-required-field.png'});
  // Submitting the same empty field again, now by pointer, must reveal it again.
  await next.click();await assertRequiredFocus();
  assert.equal(writes.length,0,'invalid required field cannot write');
  if(process.env.USD_STAGE_FOCUS_ONLY==='1'){
   console.log(`Verified required stage field remains visible and focused at ${width}px`);
   await context.close();continue;
  }
  await name.fill('Новый учебный этап');
  await page.getByLabel('Дата проведения',{exact:true}).fill('2025-11-15');
  await page.getByLabel('Время начала (МСК)',{exact:true}).fill('12:45');
  await next.click();
  const seasonChoice=page.getByRole('combobox',{name:'Сезон',exact:true});
  await seasonChoice.click();
  await page.getByRole('option',{name:'2025 · Сезон 2025',exact:true}).click();
  await page.getByRole('button',{name:'Проверить данные'}).click();
  const review=page.getByRole('region',{name:'Проверка перед сохранением'});
  await review.getByText('2025 · Сезон 2025',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Сохранить изменения'}).click();
  await page.waitForURL(/\/admin\/stages(?:\?|$)/);
  assert.equal(writes.length,1);
  assert.equal(writes[0].seasonId,previous.id);
  assert.equal(writes[0].stageKind,'WINTER_CUP');
  assert.equal(writes[0].stageNumber,undefined);
  assert.equal(writes[0].startTimeMsk,'12:45');
  writes.length=0;

  await page.goto(base+'/admin/stages/edit?id=final-a');
  await kind.click();
  await page.getByRole('option',{name:'Обычный',exact:true}).click();
  await next.click();
  const fixedSeason=page.getByRole('textbox',{name:'Сезон',exact:true});
  await fixedSeason.waitFor();
  assert.equal(await fixedSeason.inputValue(),'2026 · USD 2026');
  assert.equal(await fixedSeason.getAttribute('readonly'),'');
  assert.equal(await seasonChoice.count(),0);
  await page.getByText('Сезон выбирается при создании этапа и после сохранения не меняется.',{exact:true}).waitFor();
  await fixedSeason.focus();await page.keyboard.press('End');await page.keyboard.type('2025');
  assert.equal(await fixedSeason.inputValue(),'2026 · USD 2026');
  if(screenshots)await fixedSeason.locator('..').screenshot({path:screenshots+'/'+width+'-immutable-season.png'});
  await page.getByRole('button',{name:'Проверить данные'}).click();
  await review.getByText('2026 · USD 2026',{exact:true}).waitFor();
  assert.equal(await review.getByText('2025 · Сезон 2025',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Сохранить изменения'}).click();
  await page.waitForURL(/\/admin\/stages(?:\?|$)/);
  assert.deepEqual(patches,[{stageKind:'REGULAR'}],'changing type preserves the old date, time and season');

  await page.goto(base+'/admin/stages/new?templateId=final-a');
  await page.getByRole('heading',{name:'Новый этап по шаблону'}).waitFor();
  await kind.waitFor();
  assert.equal(await kind.inputValue(),'REGULAR','must not duplicate a final by default');
  await page.locator('form select').first().selectOption(season.id);
  await page.getByLabel('Новая дата',{exact:true}).fill('2026-11-13');
  await kind.selectOption('OPENING');
  await page.getByRole('button',{name:'Создать черновик и проверить классы'}).click();
  await page.waitForURL(/stageId=created-stage/);
  assert.equal(writes.length,1);
  assert.equal(writes[0].stageKind,'OPENING');
  assert.equal(writes[0].stageNumber,undefined);
  assert.equal(writes[0].status,'DRAFT');

  await page.goto(base+'/stages?season=2026');
  const finalCard=page.locator('.public-stage-card').filter({has:page.getByRole('heading',{name:stages[0].name,exact:true})});
  await finalCard.getByText('Этап №2 · Финал',{exact:false}).waitFor();
  const winterCard=page.locator('.public-stage-card').filter({has:page.getByRole('heading',{name:stages[1].name,exact:true})});
  assert.ok((await winterCard.textContent()).includes('Зимний кубок'));
  assert.doesNotMatch(await winterCard.textContent(),/Этап №/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'public calendar must fit '+width);
  }
  role=null;
  inspectTitleMedia=true;
  await page.goto(base+'/hall-of-fame?view=titles');
  const policyNotice=page.getByRole('button',{name:'Только необходимые',exact:true});
  const podium=page.getByRole('region',{name:'Сезонные титулы'});
  await podium.getByRole('heading',{name:'Архив чемпионов',exact:true}).waitFor();
  if(await policyNotice.isVisible())await policyNotice.click();
  const hallNav=page.getByRole('navigation',{name:'Разделы Зала славы'});
  assert.equal(await hallNav.getByRole('button').count(),5);
  assert.equal(await page.getByRole('button',{name:/Скопировать ссылку/}).count(),1,'only one exposed share control');
  const spl=podium.locator('.usd-title-direction').filter({has:page.getByRole('heading',{name:'SPL',exact:true})});
  const bass=podium.locator('.usd-title-direction').filter({has:page.getByRole('heading',{name:'BassRace',exact:true})});
  const selected=spl.locator('.usd-season-selected'), medals=selected.locator('li.usd-title-result[data-place]');
  const choices=spl.locator('.usd-season-class-list button');
  const choice=id=>spl.locator('.usd-season-class-list button[data-class="'+id+'"]');
  const directionTabs=podium.getByRole('navigation',{name:'Направления сезона 2026'});
  const rankTabs=spl.getByRole('navigation',{name:'Титулы выбранного направления'});
  const verifyPoster=async()=>assert.ok(await selected.locator('.usd-archive-poster').evaluate(el=>{
   const box=el.getBoundingClientRect(),h=el.querySelector('.usd-archive-poster__header').getBoundingClientRect(),g=el.querySelector('.usd-archive-poster__graphic').getBoundingClientRect(),f=el.querySelector('.usd-archive-poster__footer').getBoundingClientRect();
   return h.bottom<=g.top+1&&g.bottom<=f.top+1&&f.bottom<=box.bottom+1&&g.left>=box.left-1&&g.right<=box.right+1;
  }),'poster typography and footer cannot overlap at '+width+'px');
  const switchRank=async p=>{await rankTabs.getByRole('button',{name:['Чемпионы','Вице-чемпионы','Бронзовые призёры'][p-1],exact:true}).click();await selected.locator('li[data-place="'+p+'"]').waitFor();await verifyPoster();};
  const yearPicker=podium.getByRole('combobox',{name:'Сезон архива',exact:true});
  assert.deepEqual(await yearPicker.locator('option').allTextContents(),['Все сезоны','2026','2025']);
  if(width===390||width===1440){await yearPicker.focus();await yearPicker.evaluate(el=>{el.dataset.testWitness='stable-year-picker'});await yearPicker.selectOption('2025');await page.waitForURL(url=>url.searchParams.get('year')==='2025');await podium.getByText('Нет опубликованных сезонных титулов',{exact:true}).waitFor();assert.equal(await yearPicker.getAttribute('data-test-witness'),'stable-year-picker');assert.ok(await yearPicker.evaluate(el=>document.activeElement===el),'year focus survives empty archive');await yearPicker.selectOption('2026');await page.waitForURL(url=>url.searchParams.get('year')==='2026');await spl.getByRole('heading',{name:'Limited 2.0',exact:true}).waitFor();assert.ok(await yearPicker.evaluate(el=>document.activeElement===el),'year focus survives returning to loaded archive');await yearPicker.selectOption('');await page.waitForURL(url=>!url.searchParams.has('year'));await spl.getByRole('heading',{name:'Limited 2.0',exact:true}).waitFor();}
  assert.deepEqual(await directionTabs.getByRole('button').allTextContents(),['SPL','BassRace']);
  assert.deepEqual(await podium.locator('.usd-title-direction > .usd-title-heading h3').allTextContents(),['SPL'],'one current archive exhibit, not duplicate posters');
  await podium.getByRole('heading',{name:'Чемпионы сезона 2026',exact:true}).waitFor();
  assert.deepEqual(await choices.evaluateAll(buttons=>buttons.map(b=>b.dataset.class)),['spl','other-spl']);
  assert.equal(await choice('spl').getAttribute('aria-pressed'),'true');
  await selected.getByRole('heading',{name:'Limited 2.0',exact:true}).waitFor();
  assert.deepEqual(await medals.evaluateAll(rows=>rows.map(row=>[row.dataset.place,row.dataset.class])),[['1','spl']]);
  assert.match(await choice('spl').innerText(),/Илья Марков/);
  assert.match(await choice('other-spl').innerText(),/Максим Воронов/);
  if(width<=430){
   const nav=await hallNav.boundingBox();assert.ok(nav&&nav.height<=90,'all five sections must fit within two touch rows');
   const controls=await hallNav.getByRole('button').evaluateAll(buttons=>buttons.map(button=>button.getBoundingClientRect().toJSON()));
   assert.ok(controls.every(r=>r.height>=44&&r.width>=44&&r.left>=0&&r.right<=width));
   const rankBox=await rankTabs.boundingBox(),dock=await page.locator('.u-mobile-dock').boundingBox();
   assert.ok(rankBox&&dock&&rankBox.y>=0&&rankBox.y+rankBox.height<dock.y,'rank navigation is accessible on first mobile screen');
  }
  assert.ok(await medals.evaluateAll(rows=>rows.every(node=>{const box=node.getBoundingClientRect();return box.left>=12&&innerWidth-box.right>=12;})),'safe gutters on each rank');
  assert.ok(await podium.evaluate(el=>[...el.querySelectorAll('a,button')].every(a=>a.getBoundingClientRect().height>=44)),'real touch targets');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'titles must fit '+width);
  const carPhoto=selected.locator('.usd-archive-poster[data-photo="CAR_PHOTO"]');
  await selected.locator('.usd-archive-poster').scrollIntoViewIfNeeded();await carPhoto.waitFor();
  assert.ok(await carPhoto.locator('.usd-archive-poster__photo').evaluate(image=>image.complete&&image.naturalWidth>0&&getComputedStyle(image).objectFit==='contain'));await verifyPoster();
  assert.match(await medals.first().locator('.usd-title-measure').innerText(),/152,375 дБ/);
  for(const [index,name] of ['Toyota Celica','Honda Civic','Lada Kalina Sport'].entries()){
   await switchRank(index+1);const row=medals.first();assert.equal(await medals.count(),1);
   assert.equal(await row.locator('.usd-title-identity').getAttribute('href'),'/participants/athlete-'+(index+1));
   assert.equal(await row.getByRole('link',{name:'На финале: '+name}).getAttribute('href'),'/cars/car-'+(index+1));
   assert.equal(await row.getByRole('link',{name:/Протокол финала/}).getAttribute('href'),'/results?stageId=final-a');
   if(index>0)assert.equal(await row.locator('.usd-title-measure').count(),0,'no invented final score');
   if(index===1){await row.locator('.usd-archive-poster').scrollIntoViewIfNeeded();await row.locator('.usd-archive-poster[data-photo="CAR_PHOTO"]').waitFor();}
   if(index===2){
    await row.locator('.usd-archive-poster').scrollIntoViewIfNeeded();await row.locator('.usd-archive-poster[data-photo="PARTICIPANT_PHOTO"]').waitFor();
    await row.locator('.usd-title-identity').focus();await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('href')),'/cars/car-3');
   }
  }
  await switchRank(1);
  await directionTabs.getByRole('button',{name:'BassRace',exact:true}).click();await bass.getByRole('heading',{name:'BassRace 129.9',exact:true}).waitFor();
  assert.equal(await bass.locator('.usd-title-measure').count(),0,'no invented BassRace score/unit');
  assert.equal(await bass.locator('[data-class="bass"] .usd-title-car').count(),0,'no car link without an approved car');
  assert.equal(await bass.getByRole('link',{name:/Протокол финала/}).getAttribute('href'),'/results?stageId=final-a');
  const king=podium.locator('[data-nomination="KING_OF_BASSRACE"]');
  assert.equal(await king.count(),1);assert.equal(await king.getAttribute('data-place'),null);
  assert.equal(await bass.locator('.usd-season-class-list [data-class="king-of-bassrace"],.usd-season-selected [data-nomination]').count(),0);
  assert.ok(await king.getByText('Победа во всех классах финала').isVisible());
  await directionTabs.getByRole('button',{name:'SPL',exact:true}).click();await selected.getByRole('heading',{name:'Limited 2.0',exact:true}).waitFor();
  await spl.getByRole('button',{name:'Следующий класс'}).click();await selected.getByRole('heading',{name:'2x2',exact:true}).waitFor();
  assert.equal(await choice('other-spl').getAttribute('aria-pressed'),'true');assert.equal(new URL(page.url()).searchParams.get('podium'),'2026:other-spl');
  assert.equal(new URL(page.url()).searchParams.has('classId'),false,'a local class switch does not scope the whole server archive');
  assert.match(await medals.first().locator('.usd-title-measure').innerText(),/149,2 дБ/);
  await switchRank(2);assert.match(await medals.first().locator('.usd-title-measure').innerText(),/148,54 дБ/);await switchRank(1);
  const previousSelection=page.url();
  await medals.first().locator('.usd-title-identity').click();await page.waitForURL(base+'/participants/athlete-3');
  await page.goBack();await page.waitForURL(previousSelection);await selected.getByRole('heading',{name:'2x2',exact:true}).waitFor();
  assert.equal(await choice('other-spl').getAttribute('aria-pressed'),'true','class remains active after opening the athlete and returning');
  const disclosure=page.locator('.usd-filter-layout details');const rankGroup=page.getByRole('group',{name:'Титул',exact:true});const trigger=disclosure.locator('summary');
  await trigger.click();await rankGroup.getByRole('button').first().focus();await page.keyboard.press('Escape');
  assert.ok(await disclosure.evaluate(el=>!el.open&&document.activeElement===el.querySelector('summary')),'Escape closes filter and restores focus');
  for(const [value,name,ids] of [['2','Вице-чемпионы',['spl','other-spl']],['3','Бронзовые призёры',['spl']],['','Чемпионы',['spl','other-spl']]]){
   if(!await disclosure.evaluate(el=>el.open))await trigger.click();
   const rank=rankGroup.getByRole('button',{name,exact:true});assert.equal(await rankGroup.getByRole('button',{pressed:true}).count(),1);await rank.click();
   assert.ok(await disclosure.evaluate(el=>!el.open&&document.activeElement===el.querySelector('summary')),'one action applies rank and closes filter with focus restored');
   await rankTabs.getByRole('button',{name,exact:true,pressed:true}).waitFor();assert.equal(new URL(page.url()).searchParams.get('titlePlace'),value||null);
   assert.deepEqual(await choices.evaluateAll(nodes=>nodes.map(el=>el.dataset.class)),ids);
   assert.match(await choice('spl').innerText(),value==='2'?/Артём Крылов/:value==='3'?/Максим Воронов/:/Илья Марков/);
   if(value==='3'){await page.reload();await rankTabs.getByRole('button',{name,exact:true,pressed:true}).waitFor();assert.equal(await choices.count(),1);}
  }
  // Refused public car AND portrait: no extra IDs, no broken image or faux photo.
  missingPortrait=true;
  await page.goto(base+'/hall-of-fame?view=titles&year=2026&directionId=dir-spl&classId=other-spl');await selected.getByRole('heading',{name:'2x2',exact:true}).waitFor();
  assert.deepEqual(await podium.locator('.usd-title-direction > .usd-title-heading h3').allTextContents(),['SPL']);
  assert.deepEqual(await medals.evaluateAll(rows=>rows.map(row=>[row.dataset.place,row.dataset.class])),[['1','other-spl']]);
  await medals.first().scrollIntoViewIfNeeded();await selected.locator('.usd-archive-poster__photo').waitFor({state:'detached'});
  assert.ok(await selected.getByText('Декоративная сцена USD',{exact:true}).isVisible());
  assert.ok(await medals.first().locator('.usd-title-identity').isVisible(),'failed photo must not hide the athlete');
  assert.match(await medals.first().locator('.usd-title-measure').innerText(),/149,2 дБ/);
  assert.ok(!titlePhotoRequests.some(url=>url.includes('/PARTICIPANT_PHOTO/')&&url.endsWith('athlete-2')),'an unpublished portrait is never requested');
  const permittedIds=new Set(titles.flatMap(row=>[...(row.seasonCar?['CAR_PHOTO/'+row.seasonCar.id]:[]),...(row.hasPhoto?['PARTICIPANT_PHOTO/'+row.participantId]:[])]));
  assert.ok(titlePhotoRequests.every(url=>permittedIds.has(url.split('/media/public-file/')[1])),'no photo request outside explicitly published fixture IDs');
  if(screenshots){
   missingAll=true;await page.goto(base+'/hall-of-fame?view=titles&year=2026&directionId=dir-spl');await selected.getByRole('heading',{name:'Limited 2.0',exact:true}).waitFor();await selected.locator('.usd-archive-poster').scrollIntoViewIfNeeded();await selected.locator('.usd-archive-poster__photo').waitFor({state:'detached'});await page.evaluate(()=>document.fonts.ready);for(const p of [2,3,1]){await switchRank(p);await selected.locator('.usd-archive-poster__photo').waitFor({state:'detached'});await verifyPoster();}await page.evaluate(()=>window.scrollTo(0,0));await page.mouse.move(1,1);
   await page.screenshot({path:screenshots+'/'+width+'-archive-page.png',fullPage:true});
   await selected.screenshot({path:screenshots+'/'+width+'-archive-hero.png'});
   await page.evaluate(()=>window.scrollBy(0,document.querySelector('.usd-archive-ranks').getBoundingClientRect().top-80));await page.screenshot({path:screenshots+'/'+width+'-archive-focus.png'});
   if(width===1440&&process.env.USD_ARCHIVE_MOTION_FRAMES){
    const frames=process.env.USD_ARCHIVE_MOTION_FRAMES;await mkdir(frames,{recursive:true});await page.emulateMedia({reducedMotion:'no-preference'});
    for(let i=0;i<48;i++){if(i===12)await switchRank(2);if(i===26)await switchRank(1);if(i===37)await spl.getByRole('button',{name:'Следующий класс'}).click();await page.mouse.move(1,1);await page.screenshot({path:frames+'/'+String(i).padStart(3,'0')+'.png'});await page.waitForTimeout(42);}
    await page.emulateMedia({reducedMotion:'reduce'});
   }
  }
  // Actual same-card refresh: a cursor can return updated public media eligibility
  // for the same award. Hold both responses to prove the old DOM image disappears
  // instantly on revocation and the newly published image is attempted, without
  // a component/page reload or a stale attempt/ready flag.
  if(width===390||width===1440){
   missingAll=false;missingPortrait=false;
   let releaseRevoked,releaseReplacement;
   const revoked=new Promise(resolve=>{releaseRevoked=resolve}),replacement=new Promise(resolve=>{releaseReplacement=resolve});
   await context.route('**/sport-achievements/classifications**',async route=>{
    const cursor=new URL(route.request().url()).searchParams.get('cursor');
    const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true','cache-control':'no-store'};
    if(cursor==='media-revoked'){await revoked;return route.fulfill({headers,json:{data:[{...titles[0],seasonCar:null,hasPhoto:false}],nextCursor:'media-replaced'}});}
    if(cursor==='media-replaced'){await replacement;return route.fulfill({headers,json:{data:[{...titles[0],seasonCar:titles[1].seasonCar,hasPhoto:false}],nextCursor:null}});}
    return route.fulfill({headers,json:{data:[titles[0]],nextCursor:'media-revoked'}});
   });
   try{
    const refresh=await context.newPage();await refresh.setViewportSize({width,height});await refresh.goto(base+'/hall-of-fame?view=titles&year=2026&directionId=dir-spl');
    const card=refresh.locator('.usd-archive-stage');await card.waitFor();await card.locator('.usd-archive-poster').scrollIntoViewIfNeeded();
    await card.locator('.usd-archive-poster[data-photo="CAR_PHOTO"] .usd-archive-poster__photo[src$="/car-1"]').waitFor();
    await card.evaluate(el=>{el.dataset.testWitness='unchanged-row'});
    releaseRevoked();await card.getByText('Декоративная сцена USD',{exact:true}).waitFor();
    assert.equal(await card.locator('.usd-archive-poster__photo').count(),0,'same-row revoked source must disappear');
    assert.equal(await card.getAttribute('data-test-witness'),'unchanged-row','no page or award remount hides the stale-state bug');
    releaseReplacement();await card.locator('.usd-archive-poster[data-photo="CAR_PHOTO"] .usd-archive-poster__photo[src$="/car-2"]').waitFor();
    assert.equal(await card.getAttribute('data-test-witness'),'unchanged-row');assert.equal(await card.locator('.usd-archive-poster__photo[src$="/car-1"]').count(),0);
    await refresh.close();
   }finally{releaseRevoked();releaseReplacement();await context.unroute('**/sport-achievements/classifications**');}
  }
  if(!process.env.USD_TITLE_MATRIX_COMPACT||width===390||width===1440)await verifySeasonClassHandoff({context,page,base,width});
  await context.close();
  console.log((process.env.USD_TITLE_ONLY?'Verified official season titles':'Verified dashboard to stage form, calendar and official season titles')+' at '+width+'px');
 }
} finally {await browser?.close();server.close()}
