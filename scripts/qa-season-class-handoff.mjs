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
 const champions=title.locator('[data-medal="1"] li');
 await champions.first().waitFor();
 try{
  const initial={width,champions:await champions.count(),silver:await title.locator('[data-medal="2"] li').count(),
   bronze:await title.locator('[data-medal="3"] li').count(),globalProtocol:await title.locator('.usd-title-season>.usd-title-heading a').count(),
   ninthChampion:await title.locator('[data-class="spl-9"][data-place="1"]').count()};
  console.log('Late class, pending page:',JSON.stringify(initial));
  const firstName=champions.first().locator('.usd-title-podium__name');
  assert.match(await firstName.innerText(),/Преображенский-Нижегородский/);
  assert.ok(await firstName.evaluate(el=>{
   const range=document.createRange();range.selectNodeContents(el);
   const area=el.closest('li').getBoundingClientRect();
   return getComputedStyle(el).overflow==='visible'&&[...range.getClientRects()].every(r=>r.x>=area.x-1&&r.right<=area.right+1&&r.top>=area.top-1&&r.bottom<=area.bottom+1);
  }),'every line of a long name stays within its own entry without clipping');
  if(process.env.USD_SEASON_FINALS_SCREENSHOTS)await page.screenshot({path:process.env.USD_SEASON_FINALS_SCREENSHOTS+'/'+width+'-partial-long.png'});
  assert.equal(initial.champions,8);
  assert.equal(initial.silver,0,'must not publish lower places ahead of a still-unloaded champion');
  assert.equal(initial.bronze,0);assert.equal(initial.globalProtocol,0,'a partial season is not proof of a shared protocol');
  assert.equal(await title.locator('.usd-title-direction>.usd-title-heading a').count(),0);
  await title.getByRole('status').filter({hasText:'Не все классы'}).waitFor();
  assert.equal(await champions.first().getByRole('link',{name:/Протокол/}).getAttribute('href'),'/results?stageId=final-a');
  // No archive traversal for the direct class query, even when the previous view is still waiting.
  const finder=page.locator('.usd-filter-layout summary');
  assert.match(await finder.innerText(),/Найти класс/);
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
  assert.match(await finder.innerText(),/Класс: Класс 9 .*Любительский фронт/);
  const selectedSummary=await finder.boundingBox();
  assert.ok(selectedSummary&&selectedSummary.x>=0&&selectedSummary.x+selectedSummary.width<=width);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'long selected class must not widen the page');
  const late=title.locator('[data-class="spl-9"][data-place="1"]');
  await late.waitFor();assert.deepEqual(lookups,['spl-9'],'only the applied class is requested');
  assert.deepEqual(await title.locator('li[data-class]').evaluateAll(nodes=>nodes.map(el=>el.dataset.place)),['1','2','3']);
  assert.equal(await late.locator('.usd-title-measure').count(),0);
  assert.equal(await late.locator('.usd-title-identity').getAttribute('href'),'/participants/p-9-1');
  const picked=page.url();
  for(const [key,value] of [['year','2026'],['directionId','dir-spl'],['classId','spl-9'],['view','titles']])
   assert.equal(new URL(picked).searchParams.get(key),value);
  const external=late.getByRole('link',{name:'Утверждённый итоговый протокол'});
  assert.equal(await external.getAttribute('href'),manual);
  await external.click();await page.waitForURL(manual);await page.goBack();await page.waitForURL(picked);await late.waitFor();
  assert.equal(await page.locator('#sport-class').inputValue(),'spl-9');
  assert.match(await finder.innerText(),/Класс: Класс 9/);
  hold=false;release();outage=true;await navigate();
  await title.getByRole('button',{name:'Повторить загрузку'}).waitFor();
  assert.equal(await title.locator('[data-medal="2"]').count(),0);
  assert.equal(await title.locator('.usd-title-season>.usd-title-heading a').count(),0);
  outage=false;await title.getByRole('button',{name:'Повторить загрузку'}).click();await late.waitFor();
  assert.deepEqual(await title.locator('li[data-place]').evaluateAll(nodes=>nodes.map(el=>Number(el.dataset.place))),[1,2,3].flatMap(p=>Array(9).fill(p)));
  assert.equal(await title.locator('.usd-title-heading a').count(),0);
  assert.equal(await late.getByRole('link',{name:'Утверждённый итоговый протокол'}).getAttribute('href'),manual);
  const auto=title.locator('[data-place="1"][data-class="spl-1"]');
  const official=auto.getByRole('link',{name:/Протокол/});
  await official.click();await page.waitForURL(base+'/results?stageId=final-a');await page.goBack();await page.waitForURL(base+entry);
  await late.waitFor();assert.equal(await title.locator('li[data-class]').count(),27);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.ok(requests>=3);console.log('Verified 9 × 3, retry, exact manual and automatic sources + browser Back at '+width+'px');
 }finally{hold=false;release()}
}
