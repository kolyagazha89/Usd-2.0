import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {extname,resolve,sep} from 'node:path';
import {mkdir,readFile} from 'node:fs/promises';

const require=createRequire(resolve(process.env.USD_BROWSER_TOOLING??'node_modules','package.json'));
const {chromium}=require('playwright');
const dist=resolve('frontend/dist');
const screenshots=process.env.USD_SEASON_FINALS_SCREENSHOTS;
if(screenshots)await mkdir(screenshots,{recursive:true});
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
const titles=[1,2,3].map(place=>({id:'title-'+place,place,year:2026,participantId:'athlete-'+place,classId:'spl',className:'Limited 2.0',
 seasonCar:{id:'car-'+place,brand:'USD',model:place===1?'Машина с горизонтальным фото':place===2?'Машина с вертикальным фото':'Машина без доступного фото'},
 firstName:'Спортсмен '+place,lastName:'Синтетический',direction:'SPL',sourceStageId:stages[0].id,sourceStageName:stages[0].name,protocolUrl:'/results?stageId=final-a'}));
titles.push({...titles[0],id:'king-fixture',classId:'king-of-bassrace',className:'King of BassRace',direction:'BassRace',nomination:'KING_OF_BASSRACE'});
titles.push(
 {...titles[2],id:'other-spl',classId:'other-spl',className:'2x2',place:1,seasonCar:null},
 {...titles[2],id:'bass',classId:'bass',className:'BassRace 129.9',direction:'BassRace',place:1,seasonCar:null},
);
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.USD_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 for(const width of [320,390,1440]){
  const height=width===320?568:width===390?844:900;
  const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'});
  let role='ADMIN'; const writes=[],patches=[];
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   const api=url.pathname.replace(/^\/api\//,'/');
   if(url.origin===base&&!url.pathname.startsWith('/api/'))return route.continue();
   if(url.hostname!=='api.usd-russia.ru'&&!url.pathname.startsWith('/api/'))return route.abort();
   const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true'};
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET,POST,PUT,PATCH,OPTIONS','access-control-allow-headers':'authorization,content-type'}});
   if(api.startsWith('/media/public-file/CAR_PHOTO/')){
    const id=api.split('/').at(-1);
    if(id==='car-3')return route.fulfill({status:404,headers});
    const portrait=id==='car-2',w=portrait?300:640,h=portrait?640:300;
    return route.fulfill({headers,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><rect width="100%" height="100%" fill="#334257"/><path d="M25 180h230v60H25z M60 180l40-55h100l40 55" fill="#a3a9b5"/><circle cx="72" cy="235" r="20" fill="#18202c"/><circle cx="215" cy="235" r="20" fill="#18202c"/></svg>'});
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
    const dir=url.searchParams.get('directionId'),cls=url.searchParams.get('classId');
    body={data:titles.filter(row=>(!dir||row.direction===(dir==='dir-spl'?'SPL':'BassRace'))&&(!cls||row.classId===cls)),nextCursor:null};
   }
   else if(api==='/sport-achievements/filters')body={years:[2026],classes:catalog};
   else if(api.startsWith('/site-settings'))body={settings:{features:{automaticSeasonChampions:true,sportShowcase:true}}};
   else if(!['GET','HEAD'].includes(request.method()))return route.abort();
   return route.fulfill({status,json:body,headers});
  });
  const page=await context.newPage();page.setDefaultTimeout(12000);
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
  await next.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('alert').getByText('Заполните обязательное поле: Название этапа').waitFor();
  assert.ok(await name.evaluate(el=>document.activeElement===el),'first required field receives keyboard focus');
  const fieldBounds=await name.boundingBox();
  assert.ok(fieldBounds.y>=0&&fieldBounds.y+fieldBounds.height<=height,'focused field remains in the viewport');
  assert.ok(await name.evaluate(el=>{const box=el.getBoundingClientRect();return document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)===el}),'focused field is not covered');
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

  role=null;
  await page.goto(base+'/stages?season=2026');
  const finalCard=page.locator('.public-stage-card').filter({has:page.getByRole('heading',{name:stages[0].name,exact:true})});
  await finalCard.getByText('Этап №2 · Финал',{exact:false}).waitFor();
  const winterCard=page.locator('.public-stage-card').filter({has:page.getByRole('heading',{name:stages[1].name,exact:true})});
  assert.ok((await winterCard.textContent()).includes('Зимний кубок'));
  assert.doesNotMatch(await winterCard.textContent(),/Этап №/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'public calendar must fit '+width);
  await page.goto(base+'/hall-of-fame?view=titles');
  const podium=page.getByRole('region',{name:'Сезонные титулы'});
  await podium.getByText('Бронзовый призёр сезона 2026',{exact:true}).waitFor();
  const spl=podium.locator('.usd-title-direction').filter({has:page.getByRole('heading',{name:'SPL',exact:true})});
  assert.deepEqual(await podium.locator('.usd-title-direction>h3').allTextContents(),['SPL','BassRace']);
  assert.deepEqual(await spl.locator('h4').allTextContents(),['Limited 2.0','2x2']);
  const medals=spl.locator('.usd-title-class').first().locator('.usd-title-podium [data-place]');
  assert.ok(await medals.first().evaluate(el=>parseFloat(getComputedStyle(el).paddingInlineStart)>=12),
   'each award is a padded, readable editorial card');
  const screenshotOnly='.u-header,.u-mobile-dock,.u-skip{visibility:hidden!important}';
  const carLinks=medals.locator('.usd-title-car');
  await carLinks.first().scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>[...document.querySelectorAll('.usd-title-car img')].slice(0,2).every(img=>img.complete&&img.naturalWidth>0));
  await carLinks.nth(2).locator('.p-photo-fallback').waitFor({state:'attached'});
  const media=await carLinks.evaluateAll(links=>links.map(link=>{
   const img=link.querySelector('img');
   if(!img)return {fallback:!!link.querySelector('.p-photo-fallback'),hidden:link.querySelector('.p-photo-fallback')?.getClientRects().length===0};
   const rect=img.getBoundingClientRect();
   return {width:rect.width,height:rect.height,ratio:img.naturalWidth/img.naturalHeight,
    direct:img.parentElement===link,captionAfterPhoto:img.nextElementSibling?.tagName==='SPAN'};
  }));
  assert.equal(media.length,3);
  assert.ok(media[0].ratio>1&&media[1].ratio<1);
  assert.ok(media.slice(0,2).every(m=>m.direct&&m.captionAfterPhoto&&Math.abs(m.width/m.height-m.ratio)<.015),
   'show the complete image at its native aspect ratio, without a shared frame');
  assert.ok(media[0].width>=200&&media[1].height>=210,'both pictures must be comfortably visible on '+width);
  assert.ok(media[2].fallback&&media[2].hidden,'unavailable photo keeps the model link, without a fake picture');
  assert.equal(await medals.first().locator('.usd-title-car').getAttribute('href'),'/cars/car-1');
  const inViewport=await medals.evaluateAll(cards=>cards.every(card=>{
   const rect=card.getBoundingClientRect();
   return rect.left>=14&&innerWidth-rect.right>=14;
  }));
  assert.ok(inViewport,'cards must have visible page gutters at '+width);
  if(width>=1000){
   const heights=await medals.evaluateAll(cards=>cards.map(card=>card.getBoundingClientRect().height));
   assert.ok(Math.max(...heights)-Math.min(...heights)<1,'desktop podium cards share a common card height');
  }

  assert.deepEqual(await medals.evaluateAll(rows=>rows.map(row=>Number(row.dataset.place))),[1,2,3],
   'A different award ID for each place must not hide the first two athletes');
  for(const [index,label] of ['Чемпион сезона 2026','Вице-чемпион сезона 2026','Бронзовый призёр сезона 2026'].entries()){
   const medal=medals.nth(index);
   assert.ok(await medal.getByText(label,{exact:true}).isVisible());
   assert.equal(await medal.locator('.usd-title-identity').getAttribute('href'),'/participants/athlete-'+(index+1));
  }
  await podium.getByText('King of BassRace',{exact:true}).waitFor();
  const king=podium.locator('[data-nomination="KING_OF_BASSRACE"]');
  assert.equal(await king.count(),1);
  assert.equal(await king.locator('[aria-label="1-е место"]').count(),0);
  assert.ok(await king.getByText('Победа во всех классах финала').isVisible());
  assert.equal(await podium.getByRole('link',{name:/Протокол финала/}).count(),1,'one link per shared official final');
  assert.equal(await podium.getByRole('link',{name:/Протокол финала/}).first().getAttribute('href'),'/results?stageId=final-a');
  assert.ok(await podium.evaluate(el=>[...el.querySelectorAll('a')].every(a=>a.getBoundingClientRect().height>=44)),
   'each athlete and protocol must have a usable touch target');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'titles must fit '+width);
  await page.mouse.move(1,1);
  if(screenshots){
   await page.evaluate(()=>window.scrollTo(0,0));
   await page.screenshot({path:screenshots+'/'+width+'-titles-page.png',fullPage:true});
   await podium.screenshot({path:screenshots+'/'+width+'-official-final.png'});
   await spl.evaluate(el=>{const y=el.getBoundingClientRect().top+window.scrollY;window.scrollTo(0,Math.max(0,y-26))});
   await page.screenshot({path:screenshots+'/'+width+'-class-and-photos.png',style:screenshotOnly});
  }
  await page.goto(base+'/hall-of-fame?view=titles&year=2026&directionId=dir-spl&classId=other-spl');
  await podium.getByRole('heading',{name:'2x2',exact:true}).waitFor();
  assert.deepEqual(await podium.locator('.usd-title-direction>h3').allTextContents(),['SPL']);
  assert.deepEqual(await podium.locator('.usd-title-direction h4').allTextContents(),['2x2']);
  await context.close();
  console.log('Verified dashboard to shared stage form, focus, create/edit season, copy, calendar and official final at '+width+'px');
 }
} finally {await browser?.close();server.close()}
