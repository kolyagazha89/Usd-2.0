import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';

const {chromium,webkit}=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const engine=process.env.USD_RESULT_CARDS_ENGINE??'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const output=path.resolve(process.env.USD_RESULT_CARDS_OUT??'admin-result-cards-browser-qa');await mkdir(output,{recursive:true});
const dist=path.resolve('frontend/dist');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{const pathname=new URL(req.url,'http://localhost').pathname,file=path.resolve(dist,'.'+pathname);if(!file.startsWith(dist+path.sep))return res.writeHead(403).end();let body,ext=path.extname(file);try{body=await readFile(file)}catch{body=await readFile(path.join(dist,'index.html'));ext='.html'}res.writeHead(200,{'Content-Type':types[ext]??'application/octet-stream'}).end(body)}catch{res.writeHead(500).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
const stage={id:'stage-cards',stageNumber:1,name:'Проверочный этап USD',date:'2026-11-25T12:00:00Z',status:'PUBLISHED',venueActive:true,season:{id:'s1',year:2026}};
const alternate={...stage,id:'stage-other',name:'Второй проверочный этап USD'};
const completed={...stage,id:'stage-closed',status:'COMPLETED',venueActive:false};
const user={id:'qa-admin',email:'admin@example.test',role:'ADMIN'};
const specimens=[
 {value:'150.25',place:1,name:'Limited 2.0',unit:'DB',number:7},
 {value:'139.90',place:null,name:'Очень длинное название класса BassRace для проверки переносов',unit:'DB',number:101,long:true},
 {value:'0',place:12,name:'Открытый класс',unit:'MPS',number:82,isHistorical:true},
];
const entries=specimens.map((spec,index)=>{
 const participant={id:'p'+index,lastName:spec.long?'Тестовый-Длиннофамильный':'Тестовый',firstName:'Иван',middleName:'Александрович',team:'Проверочная команда'};
 const car={id:'car'+index,brand:spec.long?'Mercedes-Benz':'Lada',model:spec.long?'Очень длинное название модели автомобиля':'Vesta',registrationNumber:'А123АА123',participantId:participant.id,participant};
 const klass={id:'class'+index,name:spec.name,unit:spec.unit,direction:{id:index===1?'bass':'spl',name:index===1?'BassRace':'SPL'}};
 const registrationClass={id:'rc'+index,classId:klass.id,class:klass,number:{number:spec.number}};
 const registration={id:'reg'+index,stageId:stage.id,stage,participant,participantId:participant.id,car,carId:car.id,status:'ACTIVE',participantNumber:spec.long?99:spec.number,classes:[registrationClass],numbers:spec.long?[{number:99},{number:101}]:[{number:spec.number}],stageInspection:{status:'PASSED'}};
 return {id:'result'+index,value:spec.value,place:spec.place,isHistorical:Boolean(spec.isHistorical),registrationClassId:registrationClass.id,registrationClass,registration,notes:'Проверочная запись без реальных данных'};
});
const report=[];let failure;
const browser=engine==='webkit'?await webkit.launch({headless:true}):await chromium.launch(getBrowserLaunchOptions());
try{
 for(const width of [320,390,402,1024,1440]){
  const context=await browser.newContext({viewport:{width,height:960},reducedMotion:'reduce',serviceWorkers:'block'});
  const writes=[],errors=[],created=[],submitted=[];let paging=false,changedSpl=false,rejectedClassSave=false,rejectSingleOnce=false,omitSingleReceipt=false,failResultRead=false,failRoster=false;
  let bulkScenario=false,bulkCommitted=false,failClassRead=false,foreignRegistrationStage=false,emptyRegistrationStage=false;
  const bulkDecision={id:'fixture-inspection',status:'PASSED',checkedByUserId:user.id};
  const pagingEntries=Array.from({length:27},(_,index)=>{const source=entries[index%entries.length],id=String(index+1);const participant={...source.registration.participant,id:'paging-person-'+id,lastName:'Тестовый '+id};const car={...source.registration.car,id:'paging-car-'+id,participant,participantId:participant.id};const registrationClass={...source.registrationClass,id:'paging-class-'+id,number:{number:index+1}};const registration={...source.registration,id:'paging-reg-'+id,participant,participantId:participant.id,car,carId:car.id,participantNumber:index+1,classes:[registrationClass],numbers:[{number:index+1}]};return {...source,id:'paging-result-'+id,registrationClassId:registrationClass.id,registrationClass,registration}});
  const changedClass={id:'changed-spl-class',name:'Новый класс SPL',unit:'DB',direction:{id:'spl',name:'SPL'}};
  const registrations=()=>(paging?pagingEntries:entries).map((row,index)=>index<3&&paging?{...row.registration,classes:[...row.registration.classes,(index===1&&changedSpl?{id:'changed-registration-class',classId:changedClass.id,class:changedClass}:{id:'pending-class-'+index,classId:'pending-class-'+index,class:{id:'pending-class-'+index,name:'Свободный класс',unit:'DB',direction:{id:index===2?'bfspl':'spl',name:index===2?'BFSPL':'SPL'}}})]}:row.registration);
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin===base)return route.continue();
   if(url.origin!=='https://api.usd-russia.ru'){
    if(req.resourceType()==='image')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"><text y="50">USD</text></svg>'});
    return route.abort('blockedbyclient');
   }
   if(!['GET','HEAD','OPTIONS'].includes(req.method())&&url.pathname!=='/auth/refresh')writes.push({method:req.method(),path:url.pathname});
   const p=url.pathname;let data=[];
   if(req.method()==='POST'&&p.startsWith('/results/')&&p.endsWith('/delete')){
    assert.deepEqual(req.postDataJSON(),{confirmed:true,reason:'Проверочная причина'});
    return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({message:'Результат заблокирован'})});
   }
   if(req.method()==='PATCH'&&p==='/inspections/registration/paging-reg-2/classes'){
    assert.deepEqual([...req.postDataJSON().classIds].sort(),['changed-spl-class','class1']);if(!rejectedClassSave){rejectedClassSave=true;return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({message:'Не удалось изменить класс — повторите попытку'})});}changedSpl=true;failClassRead=true;return route.abort('failed');
   }
   else if(req.method()==='POST'&&p==='/results'){
    const body=req.postDataJSON(),registration=registrations().find(r=>r.id===body.registrationId),registrationClass=registration?.classes.find(c=>c.id===body.registrationClassId);
    if(rejectSingleOnce&&body.registrationClassId==='pending-class-2'){rejectSingleOnce=false;failResultRead=true;return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Нет подтверждения записи'})});}
    assert.ok(registrationClass&&body.confirmed===true);assert.ok(!created.some(r=>r.registrationClassId===body.registrationClassId));submitted.push(body);
    data={id:'created-'+created.length,value:body.value,registrationClassId:registrationClass.id,registrationClass,registration,createdByUserId:user.id};created.push(data);
    if(body.registrationClassId==='changed-registration-class'||
     (omitSingleReceipt&&body.registrationClassId==='pending-class-2')){
     omitSingleReceipt=false;return route.fulfill({status:201,contentType:'application/json',body:JSON.stringify({success:true})});
    }
   }
   else if(req.method()==='POST'&&p==='/inspections/stage/'+stage.id+'/pass-pending'&&bulkScenario){
    assert.equal(bulkCommitted,false,'bulk confirmation is submitted once');bulkCommitted=true;failRoster=true;return route.abort('failed');
   }
   else if(p==='/auth/refresh')data={accessToken:'qa-only',user};
   else if(p==='/auth/me')data=user;
   else if(p==='/stages')data=[stage,alternate,completed];
   else if(p.startsWith('/results/admin/stage/')&&failResultRead)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Протокол недоступен'})});
   else if(p.startsWith('/results/admin/stage/'))data=(paging?[...pagingEntries,...created]:entries).map(row=>({...row,registration:{...row.registration,stageId:p.endsWith(completed.id)?completed.id:stage.id,stage:p.endsWith(completed.id)?completed:stage}}));
   else if(p==='/registrations'&&(failRoster||failClassRead))return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Нет связи с сервером'})});
   else if(p==='/registrations'&&bulkScenario)data=entries.slice(0,bulkCommitted?3:2).map((entry,index)=>({
    ...entry.registration,stageInspection:bulkCommitted&&index===0?bulkDecision:null,
   }));
   else if(p==='/registrations'){
    const requestedStage=url.searchParams.get('stageId');
    // The real endpoint filters by stageId. Returning stage A rows on B now correctly fails closed.
    data=emptyRegistrationStage&&requestedStage===alternate.id?[]:registrations().map(row=>requestedStage===alternate.id&&!foreignRegistrationStage?{...row,id:'alternate-'+row.id,stageId:alternate.id,stage:alternate,participant:{...row.participant,lastName:'Другой этап '+row.participant.lastName}}:row);
   }
   else if(p.startsWith('/stages/')&&p.endsWith('/classes'))data=[...entries.map(row=>({classId:row.registrationClass.classId,class:row.registrationClass.class})),...Array.from({length:3},(_,i)=>({classId:'pending-class-'+i,class:{id:'pending-class-'+i,name:'Свободный класс',direction:{id:i===2?'bfspl':'spl',name:i===2?'BFSPL':'SPL'}}})),{classId:changedClass.id,class:changedClass}];
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
  });
  const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date(stage.date));
  const record={engine,width,status:'passed'};
  try{
   await page.goto(base+'/admin/results?stageId='+stage.id,{waitUntil:'networkidle'});
   const rows=page.locator('.judging-results-table tbody tr.clickable-row');await rows.first().waitFor();assert.equal(await rows.count(),3);
   const cookie=page.getByRole('button',{name:'Только необходимые',exact:true});if(await cookie.isVisible())await cookie.click();
   await rows.first().scrollIntoViewIfNeeded();
   await page.screenshot({path:path.join(output,engine+'-'+width+'-cards.png'),fullPage:true});
   const layout=await rows.evaluateAll(elements=>elements.map(el=>{
    const box=el.getBoundingClientRect(),cell=label=>el.querySelector('td[data-label="'+label+'"]');
    const number=cell('Результат').querySelector('strong');
    return {height:box.height,width:box.width,right:box.right,display:getComputedStyle(el).display,
     scoreFont:parseFloat(getComputedStyle(number).fontSize),participant:cell('Участник').textContent,car:cell('Авто').textContent,score:cell('Результат').textContent,place:cell('Место').textContent,
     overflow:[...el.querySelectorAll('td')].filter(td=>td.scrollWidth>td.clientWidth+2).map(td=>td.dataset.label)};
   }));record.layout=layout;
   if(width>=1200){const table=await page.locator('.judging-results-table').evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth}));assert.ok(table.scroll<=table.client+2,'desktop table does not need sideways scrolling: '+JSON.stringify(table))}
   if(width<1200){
    for(const row of layout){assert.equal(row.display,'grid','tablet and phone use cards');assert.ok(row.height<=340,'result card stays compact: '+JSON.stringify(row));assert.ok(row.scoreFont>=24,'measured value is prominent');assert.ok(row.right<=width+1,'card stays inside screen');assert.deepEqual(row.overflow,[],'no clipped card fields')}
   }
   assert.ok(layout.find(row=>row.score.includes('139.90')).participant.includes('№101'),'BassRace displays its assigned class number');
   assert.ok(layout.every(row=>row.car.includes('А123АА123')),'plate identifies each car');
   assert.ok(layout.some(row=>row.score.includes('139.90')),'decimal value is preserved');
   const historic=rows.filter({hasText:'Исторический'});assert.equal(await historic.locator('td[data-label="Результат"] strong').innerText(),'0','zero is not hidden');
   assert.ok(layout.some(row=>row.place==='—'),'unknown place is not fabricated');
   assert.equal(await historic.getByRole('button',{name:'Исправить результат',exact:true}).count(),0,'historic result cannot be edited');
   await rows.first().getByRole('button',{name:'Удалить результат',exact:true}).click();
   const confirmation=rows.first().getByRole('group',{name:'Удалить результат?'});await confirmation.getByRole('textbox',{name:'Причина удаления результата'}).waitFor();
   assert.equal(await confirmation.getByRole('button',{name:'Удалить',exact:true}).isDisabled(),true,'deletion still needs a reason');
   assert.equal(await page.locator('dialog.usd-action-confirmation').count(),0);
   const overflow=await confirmation.evaluate(el=>({width:el.getBoundingClientRect().width,scroll:el.scrollWidth,client:el.clientWidth}));assert.ok(overflow.scroll<=overflow.client+2,'delete confirmation fits: '+JSON.stringify(overflow));
   await page.screenshot({path:path.join(output,engine+'-'+width+'-delete.png'),fullPage:true});
   assert.deepEqual(writes,[],'opening the confirmation does not write results');
   await confirmation.getByRole('textbox',{name:'Причина удаления результата'}).fill('Проверочная причина');
   await confirmation.getByRole('button',{name:'Удалить',exact:true}).click();
   await confirmation.getByRole('alert').filter({hasText:'Результат заблокирован'}).waitFor();
   await confirmation.getByRole('button',{name:'Отмена',exact:true}).click();
   await rows.first().focus();await page.keyboard.press('Enter');await page.getByRole('heading',{name:'Результат',exact:true}).waitFor();
   await page.goto(base+'/admin/results?stageId='+completed.id,{waitUntil:'networkidle'});await rows.first().waitFor();
   assert.equal(await rows.getByRole('button',{name:'Исправить результат',exact:true}).count(),0,'completed stage is read-only');
   assert.equal(await rows.getByRole('button',{name:'Удалить результат',exact:true}).count(),0,'completed results cannot be deleted');
   await rows.first().getByRole('button',{name:'Открыть',exact:true}).click();await page.getByRole('heading',{name:'Результат',exact:true}).waitFor();
   paging=true;record.worklists=[];
   for(const desk of ['registrations','inspections','results']){
    const url=base+'/admin/'+desk+'?stageId='+stage.id;
    await page.goto(url,{waitUntil:'networkidle'});
    const list=page.locator('table.data-table tbody tr.clickable-row');await list.first().waitFor();assert.equal(await list.count(),10,desk+' starts with 10 records');
    const stageDrawer=page.locator('.event-ops-stage-drawer');
    if(await stageDrawer.getAttribute('open')===null)await stageDrawer.locator('summary').click();
    await page.screenshot({path:path.join(output,engine+'-'+width+'-'+desk+'-stage-picker.png')});
    const stageFields=await stageDrawer.locator('.stage-picker>label').evaluateAll(labels=>labels.map(label=>{const b=label.getBoundingClientRect();return {text:label.firstChild?.textContent,top:b.top,bottom:b.bottom,left:b.left,right:b.right}}));
    for(let i=0;i<stageFields.length;i++)for(let j=i+1;j<stageFields.length;j++){const a=stageFields[i],b=stageFields[j];assert.ok(a.bottom<=b.top+1||b.bottom<=a.top+1||a.right<=b.left+1||b.right<=a.left+1,'stage fields never overlap: '+JSON.stringify(stageFields))}
    assert.equal(await stageDrawer.locator('select').first().isVisible(),true,'stage selector is available when expanded');
    for(const next of [alternate,stage]){
     foreignRegistrationStage=desk==='registrations'&&width===390&&next.id===alternate.id;
     await stageDrawer.locator('select').first().selectOption(next.id);
     await page.waitForURL(url=>url.searchParams.get('stageId')===next.id);
     await page.waitForFunction(id=>document.querySelector('.event-ops-stage-drawer select')?.value===id,next.id);
     if(foreignRegistrationStage){
      await page.getByText('Получены регистрации другого этапа',{exact:true}).waitFor();
      assert.equal(await list.count(),0,'foreign-stage rows are never rendered');
      assert.equal(await page.locator('.event-ops-filter-count').innerText(),'Данные недоступны','failed snapshot is not a real zero');
      assert.equal(await page.locator('.event-ops-metrics-drawer summary').getAttribute('aria-label'),'Сводка недоступна');
      assert.equal(await page.locator('.event-ops-metrics').count(),0,'unknown metrics are never rendered');
      assert.equal(await page.getByRole('button',{name:'Регистрация на месте',exact:true}).isDisabled(),true,'unconfirmed stage cannot start registration');
      assert.equal(await page.getByRole('button',{name:'Сканировать QR',exact:true}).isDisabled(),true,'unconfirmed stage cannot start scan');
      await page.screenshot({path:path.join(output,engine+'-'+width+'-registrations-foreign-stage.png'),fullPage:true});
      foreignRegistrationStage=false;
      await page.getByRole('button',{name:'Повторить',exact:true}).click();
     }
     await list.first().waitFor();
     if(desk==='registrations'){
      await page.waitForFunction(isAlternate=>{
       const rows=[...document.querySelectorAll('table.data-table tbody tr.clickable-row')];
       return rows.length===10&&rows.every(row=>row.textContent.includes('Другой этап')===isAlternate);
      },next.id===alternate.id);
      if(width===390&&next.id===alternate.id){
       assert.equal(await page.locator('.event-ops-filter-count').innerText(),'Найдено 27 из 27');
       await page.screenshot({path:path.join(output,engine+'-'+width+'-registrations-recovered-stage.png'),fullPage:true});
       const actions=page.locator('.event-ops-actions-drawer');
       const wasOpen=await actions.evaluate(element=>element.open);
       if(!wasOpen)await actions.locator('summary').click();
       const refresh=actions.getByRole('button',{name:'Обновить',exact:true});
       emptyRegistrationStage=true;await refresh.click();
       await page.getByText('На этапе пока нет регистраций',{exact:true}).waitFor();
       assert.equal(await page.locator('.event-ops-filter-count').innerText(),'Найдено 0 из 0','successful empty stage is a real zero');
       assert.match(await page.locator('.event-ops-metrics-drawer summary').getAttribute('aria-label'),/0 активных/);
       assert.equal(await list.count(),0);assert.equal(await page.locator('.event-ops-metrics').count(),1);
       emptyRegistrationStage=false;await refresh.click();await list.first().waitFor();
       assert.equal(await page.locator('.event-ops-filter-count').innerText(),'Найдено 27 из 27');
       if(!wasOpen)await actions.locator('summary').click();
      }
     }
     assert.equal(await stageDrawer.locator('select').first().inputValue(),next.id,'select changes the working stage');
     assert.ok((await stageDrawer.locator('summary').innerText()).includes(next.name),'selected stage stays identifiable');
    }
    await stageDrawer.locator('summary').click();
    assert.equal(await page.locator('.usd-universal-pagination').count(),0,'no pagination panel');
    const primary=page.getByRole('group',{name:'Основные действия этапа'});await primary.waitFor();
    const bounds=await primary.locator('button').evaluateAll(els=>els.map(el=>({y:el.getBoundingClientRect().y,width:el.offsetWidth,height:el.offsetHeight})));
    assert.equal(bounds.length,2);assert.ok(Math.abs(bounds[0].y-bounds[1].y)<2,'primary actions share one line: '+JSON.stringify(bounds));assert.ok(bounds.every(box=>box.width>=44&&box.height>=44));
    assert.equal(await page.locator('.event-ops-actions-drawer .event-ops-primary-actions').count(),0,'primary actions are outside hidden tools');
    const searchStyle=await page.locator('.event-ops-primary-row input[type=search]').evaluate(el=>{const s=getComputedStyle(el);return {border:s.borderTopWidth,radius:s.borderRadius,padding:s.padding,shadow:s.boxShadow}});
    assert.deepEqual(searchStyle,{border:'0px',radius:'0px',padding:'0px',shadow:'none'},'search uses one outer frame instead of a nested field');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'shared desk stays inside viewport');
    await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(output,engine+'-'+width+'-'+desk+'-header.png')});
    const first=await list.allTextContents(),more=page.getByRole('button',{name:/^Загрузить ещё:/});
    const position=await more.boundingBox(),last=await list.last().boundingBox();assert.ok(position.y>=last.y+last.height,'load more follows records');
    await more.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,engine+'-'+width+'-'+desk+'-more.png')});
    await more.click();await page.waitForFunction(()=>document.querySelectorAll('table.data-table tbody tr.clickable-row').length===20);
    const expanded=await list.allTextContents();assert.ok(first.every(text=>expanded.includes(text)),'load more retains previously visible rows');
    await list.nth(14).scrollIntoViewIfNeeded();await page.mouse.wheel(0,10);await list.nth(14).focus();await page.waitForTimeout(150);const before=await page.evaluate(()=>scrollY);
    await page.keyboard.press('Enter');await page.locator('.operation-detail-card').waitFor();
    await page.waitForFunction(()=>window.scrollY===0,{},{timeout:1500});
    await page.screenshot({path:path.join(output,engine+'-'+width+'-'+desk+'-detail.png'),fullPage:true});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'opened card stays inside viewport');
    assert.ok(await page.locator('.operation-detail-identity').innerText(),'opened card identifies the participant');
    if(desk==='inspections'){
     await page.getByRole('button',{name:'Не прошёл',exact:true}).click();
     assert.equal(await page.getByRole('button',{name:'Подтвердить: не прошёл',exact:true}).isDisabled(),true,'rejection still requires a reason');
     await page.locator('.inspection-confirm-box').getByRole('button',{name:'Отмена',exact:true}).click();
    }
    await page.getByRole('button',{name:'Назад к списку',exact:true}).click();await list.first().waitFor();assert.equal(await list.count(),20,'return restores expanded list');
    await page.waitForTimeout(150);const after=await page.evaluate(()=>scrollY);assert.ok(Math.abs(before-after)<5,'return restores row position: '+JSON.stringify({desk,before,after}));
    await more.click();await page.waitForFunction(()=>document.querySelectorAll('table.data-table tbody tr.clickable-row').length===27);assert.equal(await more.count(),0,'no load button after all records');
    const query=page.getByRole('searchbox',{name:desk==='results'?'Поиск результата':desk==='inspections'?'Поиск участников инспекции':'Поиск регистраций',exact:true});
    await query.fill('Никого-нет');await page.waitForFunction(()=>document.querySelectorAll('table.data-table tbody tr.clickable-row').length===0);await query.fill('');await list.first().waitFor();assert.equal(await list.count(),10,'new query resets expansion');
    const create=primary.getByRole('button',{name:desk==='results'?'Внести результат':'Регистрация на месте',exact:true});await create.click();
    await page.locator(desk==='results'?'.judging-direction-picker':'.registration-profile-picker-heading').waitFor();
     if(desk==='results'){
      await page.getByRole('region',{name:'Выбор направления'}).getByRole('button',{name:/^SPL/}).click();
       const pair=page.locator('.spl-pair-editor'),first=pair.locator('.spl-pair-lane').first(),second=pair.locator('.spl-pair-lane').last();
      await first.getByRole('searchbox',{name:'Поиск по номеру или ФИО'}).fill('001');
       assert.equal(await first.locator('.spl-search-option').count(),1);
       assert.match(await first.locator('.spl-search-option').innerText(),/№1 ·|№1/);
       await first.locator('.spl-search-option').click();
       await second.getByRole('searchbox',{name:'Поиск по номеру или ФИО'}).fill('1');
       assert.equal(await second.locator('.spl-search-option').count(),0);
       await second.getByRole('searchbox',{name:'Поиск по номеру или ФИО'}).fill('2');
       assert.equal(await second.locator('.spl-search-option').count(),1);
       await second.locator('.spl-search-option').click();
       await first.getByRole('textbox',{name:'Результат, дБ'}).fill('150,25');
      assert.equal(await pair.getByRole('button',{name:'Сохранить оба результата'}).isDisabled(),true);
      await second.getByRole('button',{name:'К инспекции'}).click();
      const inspection=page.locator('.inspection-operation-detail');await inspection.waitFor();
      const back=inspection.getByRole('button',{name:'Вернуться к внесению результата'});
      await inspection.getByRole('button',{name:'Изменить классы и направления'}).click();
      assert.equal(await back.count(),0,'separate return hidden while editing classes');
      await inspection.getByRole('combobox',{name:'Класс направления SPL',exact:true}).selectOption('changed-spl-class');
      assert.equal(await inspection.getByRole('button',{name:'Сохранить классы',exact:true}).count(),0,'only one save-and-return action');
      const saveAndReturn=inspection.getByRole('button',{name:'Сохранить и вернуться',exact:true});
      await saveAndReturn.click();
      await inspection.getByText('Не удалось изменить класс — повторите попытку').waitFor();
      assert.equal(await inspection.isVisible(),true,'failed save keeps inspection open');
      assert.equal(await inspection.getByRole('combobox',{name:'Класс направления SPL',exact:true}).inputValue(),'changed-spl-class','failed save retains selected class');
      await saveAndReturn.click();
      await inspection.getByText('Не удалось сверить классы.',{exact:false}).waitFor();
      assert.equal(await saveAndReturn.isDisabled(),true,'unknown class update is not resubmitted');
      failClassRead=false;
      await inspection.getByRole('button',{name:'Сверить сохранение классов',exact:true}).click();
      await pair.waitFor();

      assert.equal(await first.getByRole('textbox',{name:'Результат, дБ'}).inputValue(),'150,25','other lane draft survives inspection');
      assert.match(await second.locator('.spl-auto-class').innerText(),/Новый класс SPL/,'edited class is refreshed before saving');
      await second.getByRole('textbox',{name:'Результат, дБ'}).fill('151.5');
      assert.equal(await pair.getByRole('button',{name:'Сохранить оба результата'}).isDisabled(),false);
      assert.ok(await pair.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'SPL editor has no horizontal overflow');
      await pair.getByRole('button',{name:'Сохранить оба результата'}).click();
      await pair.getByText('Протокол подтвердил все введённые замеры. Можно выбрать следующих участников.').waitFor();
      assert.equal(await pair.locator('.spl-selected-participant').count(),0,'pair resets without leaving SPL');
      assert.deepEqual(submitted.map(s=>s.registrationClassId),['pending-class-0','changed-registration-class']);
      await pair.getByRole('button',{name:'Сменить направление'}).click();
      await page.getByRole('region',{name:'Выбор направления'}).getByRole('button',{name:/^BFSPL/}).click();
      const wizard=page.locator('.judging-entry-wizard');
      await wizard.locator('.judging-roster-item').first().click();
      assert.equal(await wizard.getByRole('combobox',{name:'Доступный класс'}).count(),0,'unique class is not a visible selection');
      assert.match(await wizard.locator('.judging-entry-review').innerText(),/Свободный класс/);
      await wizard.getByRole('button',{name:'К инспекции'}).click();
      const singleInspection=page.locator('.inspection-operation-detail');
      await singleInspection.getByRole('button',{name:'Вернуться к внесению результата'}).click();
      await wizard.waitFor();
      assert.match(await wizard.getByRole('heading',{name:'Замер BFSPL'}).innerText(),/BFSPL/,'single inspection returns to the same direction');
      assert.match(await wizard.locator('.judging-entry-review').innerText(),/Свободный класс/);
      await wizard.getByRole('spinbutton',{name:'Значение результата'}).fill('151.1');
      assert.equal(await wizard.getByRole('button',{name:'Подтвердить и сохранить измерение'}).isDisabled(),false);
      rejectSingleOnce=true;
      await wizard.getByRole('button',{name:'Подтвердить и сохранить измерение'}).click();
      await wizard.getByText(/Не удалось сверить измерение/).waitFor();
      assert.equal(await wizard.getByRole('spinbutton',{name:'Значение результата'}).inputValue(),'151.1','failed write retains draft');
      assert.equal(await wizard.locator('[data-judging-confirm]').isDisabled(),true,'no second write on stale protocol');
      failResultRead=false;
      await wizard.getByRole('button',{name:'Сверить протокол'}).click();
      await page.waitForFunction(()=>!document.querySelector('.judging-entry-wizard [data-judging-confirm]')?.disabled);
      assert.equal(await wizard.getByRole('spinbutton',{name:'Значение результата'}).inputValue(),'151.1','refresh retains draft');
      omitSingleReceipt=true;
      await wizard.getByRole('button',{name:'Подтвердить и сохранить измерение'}).click();
      await page.getByText('Сервер подтвердил измерение в протоколе. Повторная запись не нужна.').waitFor();
      assert.match(await wizard.getByRole('heading',{name:'Замер BFSPL'}).innerText(),/BFSPL/);
      assert.equal(await wizard.getByRole('searchbox',{name:'Поиск участника по номеру или ФИО'}).inputValue(),'','single entry resets without leaving BFSPL');
      assert.deepEqual(submitted.map(s=>s.registrationClassId),['pending-class-0','changed-registration-class','pending-class-2']);
      assert.deepEqual(submitted.map(s=>s.value),[150.25,151.5,151.1]);
      created.length=0;
     }
    await page.goto(url,{waitUntil:'networkidle'});await list.first().waitFor();
    await primary.getByRole('button',{name:'Сканировать QR',exact:true}).click();await page.locator('.qr-scanner-page').waitFor();
    if(desk==='results'){
     await page.getByRole('textbox',{name:'Или вставьте ссылку из QR-кода',exact:true}).fill(base+'/admin/inspections?stageId='+stage.id+'&registrationId=paging-reg-1');
     await page.getByRole('button',{name:'Открыть регистрацию',exact:true}).click();await page.locator('.spl-pair-editor').waitFor();
    }else{
     await page.getByRole('button',{name:'К списку',exact:true}).click();await list.first().waitFor();assert.equal(new URL(page.url()).searchParams.has('scan'),false,'closing QR clears its one-shot URL intent');
    }
    record.worklists.push({desk,initial:10,expanded:20,total:27,scrollBefore:before,scrollAfter:after,primaryActions:'visible',status:'passed'});
   }
   await page.goto(base+'/admin/event-day?stageId='+stage.id,{waitUntil:'networkidle'});
   const roster=page.locator('.event-day-person');await roster.first().waitFor();
   const rosterCount=await roster.count();
   const refreshRoster=page.getByRole('button',{name:'Обновить список',exact:true});
   const reject=roster.first().getByRole('button',{name:'Отказать',exact:true});
   assert.equal(await reject.isDisabled(),false,'fresh roster permits inspection');
   failRoster=true;await refreshRoster.click();
   await page.getByText('Показан последний полученный список.',{exact:false}).waitFor();
   assert.equal(await roster.count(),rosterCount,'connection failure retains last roster');
   assert.equal(await reject.isDisabled(),true,'stale roster cannot change admission');
   const searchRoster=page.getByRole('searchbox',{name:'Поиск участника в день соревнований'});
   await searchRoster.fill('№1');assert.equal(await roster.count(),1,'stale roster remains searchable');
   await searchRoster.fill('');assert.equal(await roster.count(),rosterCount);
   failRoster=false;await refreshRoster.click();
   await page.waitForFunction(()=>Array.from(document.querySelectorAll('.event-day-person button')).some(b=>b.textContent.includes('Отказать')&&!b.disabled));
   assert.equal(await roster.count(),rosterCount,'successful refresh recovers the roster');
   record.connectionRecovery='verified last snapshot, write lock and fresh recovery';
   if(width===390){
    bulkScenario=true;
    await page.goto(base+'/admin/inspections?stageId='+stage.id,{waitUntil:'networkidle'});
    const actions=page.locator('.event-ops-actions-drawer');
    if(!await actions.evaluate(element=>element.open))await actions.locator('summary').click();
    await actions.getByRole('button',{name:'Прошли все (2)',exact:true}).click();
    await actions.getByRole('button',{name:'Подтвердить',exact:true}).click();
    const recheck=page.getByRole('button',{name:'Сверить массовую инспекцию',exact:true});
    await page.getByText('Не удалось сверить массовую инспекцию.',{exact:false}).waitFor();
    assert.equal(await actions.getByRole('button',{name:/Прошли все/}).count(),0,'no resend button for an uncertain batch');
    failRoster=false;await recheck.click();
    await page.getByText('Сверили исходный список: подтверждено 1 из 2, ожидают 1, другая отметка 0, недоступно 0.',{exact:false}).waitFor();
    assert.equal(await actions.getByRole('button',{name:'Прошли все (2)',exact:true}).count(),1,'new arrivals are visible only in the refreshed roster');
    record.bulkInspectionRecovery='partial write and late arrival distinguished without resubmitting';
   }
   assert.deepEqual(writes,[{method:'POST',path:'/results/'+entries[1].id+'/delete'},...Array.from({length:2},()=>({method:'PATCH',path:'/inspections/registration/paging-reg-2/classes'})),...Array.from({length:4},()=>({method:'POST',path:'/results'})),...(width===390?[{method:'POST',path:'/inspections/stage/'+stage.id+'/pass-pending'}]:[])],'only explicitly confirmed operations are attempted');assert.deepEqual(errors,[]);
  }catch(error){record.status='failed';record.error=error.message;failure??=error;await page.screenshot({path:path.join(output,engine+'-'+width+'-failure.png'),fullPage:true}).catch(()=>{})}
  report.push(record);await context.close();console.log(JSON.stringify(record));
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2))}
if(failure)throw failure;
