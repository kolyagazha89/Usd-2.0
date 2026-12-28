import assert from 'node:assert/strict';

/** Isolated regression journey; same (year DESC, classId, place)/24 contract as publicList.
 * No public traffic, real identities or classifications are used. */
export async function verifySeasonClassHandoff({context,page,base,width}){
 const year=2026, direction={id:'dir-spl',name:'SPL'};
 const classes=Array.from({length:9},(_,i)=>({id:`spl-${i+1}`,name:`Класс ${i+1}`+(i===8?' · Любительский фронт 4 × 20 сантиметров':''),direction}));
 const manual='https://protocol.example.invalid/final/almanac-9';
 const rows=classes.flatMap(({id,name},i)=>[1,2,3].map(place=>({
  id:i===8?'manual-9':`final-a-${id}-${place}`,year,classId:id,className:name,direction:direction.name,place,
  participantId:`p-${i+1}-${place}`, firstName:i===0?'Константин-Александр':'Спортсмен',lastName:i===0?'Преображенский-Нижегородский':`${i+1}:${place}`,
  protocolUrl:i===8?manual:'/results?stageId=final-a',sourceStageId:i===8?null:'final-a',
  sourceStageName:i===8?null:'Финал A',finalMeasure:i===8?null:{value:151+place/10,unit:'DB'},
 })));
 // Directly open the external manual protocol without leaving the isolated context.
 await context.route(manual,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<title>Итоговый протокол класса 9</title>'}));
 const cursor=Buffer.from('2026|spl-8|3').toString('base64url');
 let release; const gate=new Promise(resolve=>{release=resolve});
 let requests=0,outage=false,hold=true;const lookups=[];
 await context.route('**/sport-achievements/**',async route=>{
  const url=new URL(route.request().url()),args=url.searchParams;
  const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true'};
  if(url.pathname.endsWith('/filters'))return route.fulfill({headers,json:{years:[year],classes}});
  if(!url.pathname.endsWith('/classifications'))return route.fallback();
  assert.ok(!args.has('directionId')||args.get('directionId')===direction.id);
  if(args.get('classId')){lookups.push(args.get('classId'));return route.fulfill({headers,json:{data:rows.filter(r=>r.classId===args.get('classId')),nextCursor:null}});}
  if(args.has('cursor')){
   assert.equal(args.get('cursor'),cursor);requests++;if(hold)await gate;
   if(outage)return route.fulfill({headers,status:503,json:{message:'simulated outage'}});
   return route.fulfill({headers,json:{data:rows.slice(24),nextCursor:null}});
  }
  return route.fulfill({headers,json:{data:rows.slice(0,24),nextCursor:cursor}});
 });
 const entry='/hall-of-fame?view=titles&year=2026&directionId=dir-spl';
 const navigate=()=>page.goto(base+entry);
 await navigate();
 const title=page.getByRole('region',{name:'Сезонные титулы'});
 const choices=title.locator('.usd-season-class-list button');
 const choice=id=>title.locator('.usd-season-class-list button[data-class="'+id+'"]');
 const selected=title.locator('.usd-season-selected'), ranks=selected.locator('li[data-place]');
 const rankTabs=title.getByRole('navigation',{name:'Титулы выбранного направления'});
 const switchRank=async p=>{await rankTabs.getByRole('button',{name:['Чемпионы','Вице-чемпионы','Бронзовые призёры'][p-1],exact:true}).click();await selected.locator('li[data-place="'+p+'"]').waitFor();};
 const classContext=page.locator('.usd-title-filter-summary');
 const globalProtocol=title.locator('.usd-title-season>.usd-title-heading a,.usd-title-direction>.usd-title-heading a,.usd-season-protocol a');
 await ranks.first().waitFor();
 try{
  const available=await choices.evaluateAll(buttons=>buttons.map(button=>button.dataset.class));
  assert.deepEqual(available,classes.slice(0,8).map(c=>c.id));
  const firstName=ranks.first().locator('.usd-title-podium__name');
  assert.match(await firstName.innerText(),/Преображенский-Нижегородский/);
  assert.ok(await firstName.evaluate(el=>{
   const range=document.createRange();range.selectNodeContents(el);
   const area=el.closest('li').getBoundingClientRect();
   return [...range.getClientRects()].every(r=>r.x>=area.x-1&&r.right<=area.right+1&&r.top>=area.top-1&&r.bottom<=area.bottom+1)&&el.scrollWidth<=el.clientWidth+1;
  }),'every line of a long name stays within its own entry without clipping');
  if(process.env.USD_SEASON_FINALS_SCREENSHOTS)await page.screenshot({path:process.env.USD_SEASON_FINALS_SCREENSHOTS+'/'+width+'-partial-long.png'});
  assert.deepEqual(await ranks.evaluateAll(nodes=>nodes.map(el=>el.dataset.place)),['1']);
  assert.equal(await title.locator('[data-place="2"],[data-place="3"]').count(),0,'no lower medals while another class page is pending');
  assert.ok(await rankTabs.getByRole('button',{name:'Вице-чемпионы',exact:true}).isDisabled());
  assert.ok(await rankTabs.getByRole('button',{name:'Бронзовые призёры',exact:true}).isDisabled());
  assert.equal(await globalProtocol.count(),0,'no shared protocol can be inferred while page is partial');
  await title.getByRole('status').filter({hasText:'Не все классы'}).waitFor();
  assert.equal(await ranks.first().getByRole('link',{name:/Протокол/}).getAttribute('href'),'/results?stageId=final-a');
  // No archive traversal for the direct class query, even when the previous view is still waiting.
  const finder=page.locator('.usd-filter-layout summary');
  assert.match(await finder.innerText(),/Фильтры/);
  const area=await finder.boundingBox();const dock=await page.locator('.u-mobile-dock').boundingBox();
  assert.ok(area&&area.y>=0&&area.height>=44&&area.y+area.height<(dock?.y??900),'class finder is usable on first screen');
  await finder.click();
  const picker=page.getByRole('combobox',{name:'Класс',exact:true});await picker.focus();
  for(let n=1;n<=9;n++){
   await picker.press('ArrowDown');
   assert.equal(await picker.inputValue(),'spl-'+n);
   assert.ok(await picker.evaluate(el=>document.activeElement===el&&el.closest('details').open),'ArrowDown must keep the selector focused and open');
  }
  assert.deepEqual(lookups,[],'moving through nine native choices must not issue nine classification requests');
  assert.equal(new URL(page.url()).searchParams.has('classId'),false);
  await picker.press('Tab');
  const apply=page.getByRole('button',{name:'Показать класс'});
  assert.ok(await apply.evaluate(el=>document.activeElement===el));
  await apply.press('Enter');assert.equal(await picker.count(),0);
  assert.ok(await finder.evaluate(el=>document.activeElement===el));
  assert.match(await classContext.innerText(),/Класс: Класс 9 .*Любительский фронт/);
  const selectedSummary=await finder.boundingBox();
  assert.ok(selectedSummary&&selectedSummary.x>=0&&selectedSummary.x+selectedSummary.width<=width);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'long selected class must not widen the page');
  const late=title.locator('[data-class="spl-9"][data-place="1"]');
  await late.waitFor();assert.deepEqual(lookups,['spl-9'],'only the applied class is requested');
  assert.deepEqual(await title.locator('li[data-class]').evaluateAll(nodes=>nodes.map(el=>el.dataset.place)),['1']);
  for(const p of [2,3,1]){await switchRank(p);assert.equal(await ranks.count(),1);assert.equal(await ranks.locator('.usd-title-identity').getAttribute('href'),'/participants/p-9-'+p);assert.equal(await selected.locator('.usd-season-protocol .u-text-link').getAttribute('href'),manual);}
  assert.equal(await late.locator('.usd-title-measure').count(),0);
  assert.equal(await late.locator('.usd-title-identity').getAttribute('href'),'/participants/p-9-1');
  const picked=page.url();
  for(const [key,value] of [['year','2026'],['directionId','dir-spl'],['classId','spl-9'],['view','titles']])
   assert.equal(new URL(picked).searchParams.get(key),value);
  const external=selected.getByRole('link',{name:'Утверждённый итоговый протокол'});
  assert.equal(await external.getAttribute('href'),manual);
  await external.click();await page.waitForURL(manual);await page.goBack();await page.waitForURL(picked);await late.waitFor();
  assert.equal(await page.locator('#sport-class').inputValue(),'spl-9');
  assert.match(await classContext.innerText(),/Класс: Класс 9/);
  hold=false;release();outage=true;await navigate();
  const retry=title.getByRole('button',{name:'Повторить загрузку'});
  try{await retry.waitFor();}catch(error){throw new Error('Expected failed cursor at '+page.url()+' after '+requests+' requests; visible: '+(await title.innerText()).slice(0,800),{cause:error})}
  assert.equal(await title.locator('[data-place="2"],[data-place="3"]').count(),0,'retry must not expose lower medals');
  assert.equal(await globalProtocol.count(),0);
  outage=false;await title.getByRole('button',{name:'Повторить загрузку'}).click();await choice('spl-9').waitFor();
  const complete=await choices.evaluateAll(nodes=>nodes.map(el=>el.dataset.class));
  assert.deepEqual(complete,classes.map(c=>c.id));
  for(let n=1;n<=9;n++){
   const id='spl-'+n,button=choice(id);
   await button.click();
   assert.equal(await button.getAttribute('aria-pressed'),'true');
   assert.equal(await title.locator('.usd-season-class-list button[aria-pressed="true"]').count(),1);
   for(const p of [1,2,3,1]){
    await switchRank(p);
    assert.deepEqual(await ranks.evaluateAll(nodes=>nodes.map(el=>[el.dataset.class,el.dataset.place])),[[id,String(p)]]);
    assert.equal(await ranks.locator('.usd-title-identity').getAttribute('href'),'/participants/p-'+n+'-'+p);
    assert.equal(await selected.locator('.usd-season-protocol .u-text-link').getAttribute('href'),n===9?manual:'/results?stageId=final-a');
    assert.equal(new URL(page.url()).searchParams.get('titlePlace'),p===1?null:String(p));
   }
  }
  assert.equal(await title.locator('.usd-title-season>.usd-title-heading a,.usd-title-direction>.usd-title-heading a').count(),0,'mixed sources must not become one season/direction protocol');
  await choice('spl-1').click();
  const official=selected.getByRole('link',{name:/Протокол/});
  const officialPage=page.url();
  await official.click();await page.waitForURL(base+'/results?stageId=final-a');await page.goBack();await page.waitForURL(officialPage);
  await choice('spl-9').waitFor();await choice('spl-9').click();
  assert.equal(await selected.getByRole('link',{name:'Утверждённый итоговый протокол'}).getAttribute('href'),manual);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.ok(requests>=3);console.log('Verified 9 × 3, retry, exact manual and automatic sources + browser Back at '+width+'px');
 }finally{hold=false;release()}
}
