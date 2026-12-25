// Run against a locally built release. Blocks external traffic; no real records are needed.
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
const tooling=createRequire(path.resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=path.resolve('frontend/dist');
const contentTypes={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  const file=path.resolve(dist,'.'+pathname);
  if(file!==dist&&!file.startsWith(dist+path.sep))return res.writeHead(403).end();
  let body,ext=path.extname(file);
  try{body=await readFile(file)}catch{body=await readFile(path.join(dist,'index.html'));ext='.html'}
  res.writeHead(200,{'content-type':contentTypes[ext]||'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end()}
});
const model={id:'fixture-model',brand:'Reference',model:'Twelve',category:'SUBWOOFER',specs:[],evidence:null};
const baseline=process.env.USD_ACTIONS_BASELINE==='1';
const output=process.env.USD_ACTIONS_SCREENSHOTS;
if(output)await mkdir(output,{recursive:true});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const engines=(process.env.USD_ACTIONS_ENGINES||'chromium,webkit').split(',');
try{for(const engine of engines){
 const executablePath=process.env['USD_'+engine.toUpperCase()+'_EXECUTABLE'];
 const browser=await tooling[engine].launch({headless:true,...(executablePath?{executablePath}:{})});
 try{
  const widths=(process.env.USD_ACTIONS_WIDTHS||'320,375,390,430,768,1024,1440,1920').split(',').map(Number);
  for(const width of widths){
   const context=await browser.newContext({viewport:{width,height:width<600?844:960},serviceWorkers:'block',reducedMotion:'reduce'});
   const page=await context.newPage();page.setDefaultTimeout(7500);
   let calculateCalls=0,equipmentCalls=0,audioToolsEnabled=true,publicEquipmentEnabled=true,apiCatalogEnabled=true;
   const errors=[];page.on('pageerror',e=>errors.push(String(e)));
   const fits=async(label)=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${engine} ${width}: ${label} must not scroll the page horizontally`);
   const targets=async(locator)=>{for(const r of await locator.evaluateAll(nodes=>nodes.map(el=>{const box=el.getBoundingClientRect();return {text:el.textContent,h:box.height,w:box.width,x:box.left,right:box.right}})))assert.ok(r.h>=44&&r.w>=44&&r.x>=-1&&r.right<=width+1,JSON.stringify({engine,width,r}));};
   await context.route('**/*',async r=>{
    const url=new URL(r.request().url()),p=url.pathname;
    if(url.origin===base)return r.continue();
    if(url.hostname!=='api.usd-russia.ru')return r.abort();
    if(p==='/equipment'||p.startsWith('/equipment/'))equipmentCalls++;
    if(p==='/auth/refresh')return r.fulfill({status:401,json:{}});
    let data=[];
    if(p==='/site-settings/public')data={settings:{features:{audioTools:audioToolsEnabled,publicEquipment:publicEquipmentEnabled},branding:{siteName:'USD'},homepage:{blocks:[]}}};
    if(!apiCatalogEnabled&&['/equipment','/equipment/brands'].includes(p))return r.fulfill({json:{enabled:false,total:0,items:[],hasMore:false}});
    if(p==='/equipment'){const matching=url.searchParams.get('q')==='absent'?[]:[model];data={enabled:true,total:matching.length,items:Number(url.searchParams.get('page'))>0?[]:matching,hasMore:false}}
    if(p==='/equipment/brands'){const matching=url.searchParams.get('q')==='absent'?[]:[{name:model.brand,models:1,categories:[model.category]}];data={enabled:true,total:matching.length,items:Number(url.searchParams.get('page'))>0?[]:matching,hasMore:false};}
    if(p==='/equipment/'+model.id)data={model,installations:[],results:[],moreInstallations:false,moreResults:false};
    if(p.endsWith('/reviews'))data={items:[],count:0,average:null,hasMore:false};
    if(p==='/audio-tools/calculate'){
      const input=r.request().postDataJSON();assert.equal(input.kind,'energy');calculateCalls++;
      data={kind:'energy',formulaVersion:'audio-tools-v1',inputs:input.inputs,values:{currentAmps:100},assumption:'Тестовый расчёт'};
    }
    await r.fulfill({json:data});
   });
   const check=async(nav,expectedPrimary)=>{
    await nav.locator('[aria-current="page"]').waitFor();await page.evaluate(()=>document.fonts.ready);
    const selected=await nav.locator('[aria-current="page"]').count();
    assert.equal(selected,1);
    const counts=await nav.evaluate((n)=>({selectedPrimary:!!n.querySelector('[aria-current].u-primary'),overflow:n.scrollWidth>n.clientWidth+1,small:[...n.querySelectorAll('a')].some(a=>a.getBoundingClientRect().height<44||a.getBoundingClientRect().width<44)}));
    if(!baseline){
     assert.equal(counts.selectedPrimary,false);assert.equal(counts.overflow,false);assert.equal(counts.small,false);assert.equal(await expectedPrimary.count(),1);
     await targets(nav.locator('a'));await fits('switcher');
     const tab=nav.locator('[aria-current=page]');assert.equal(await tab.evaluate(e=>getComputedStyle(e).backgroundImage),'none');
     assert.equal(await tab.evaluate(e=>getComputedStyle(e,'::after').height),'2px','current location remains visibly marked');
     if(width===390){await nav.locator('a').first().focus();await page.keyboard.press('Tab');assert.ok(await nav.locator('a').nth(1).evaluate(e=>e===document.activeElement&&getComputedStyle(e).outlineStyle==='solid'),'keyboard focus remains visible');await page.evaluate(()=>document.activeElement.blur());}
    }
    return counts;
   };
   await page.goto(base+'/equipment');
   const catalog=page.getByRole('region',{name:'Каталог оборудования',exact:true});
   const directory=page.getByRole('navigation',{name:'Разделы оборудования'});
   const search=catalog.getByRole('button',{name:'Найти',exact:true});
   await search.waitFor();const consent=page.getByRole('button',{name:'Только необходимые'});if(await consent.isVisible())await consent.click();
   const equipment=await check(directory,catalog.locator('.u-primary'));
   if(!baseline){assert.equal(await search.evaluate(n=>n.matches('.u-primary')),true);await targets(catalog.locator('form input,form select,form button'));}
   if(output&&[390,1440].includes(width))await page.screenshot({path:path.join(output,engine+'-'+width+'-equipment.png')});
   await directory.getByRole('link',{name:'Производители'}).click();await page.getByRole('button',{name:'Найти производителя'}).waitFor();
   assert.match(page.url(),/view=brands/);await check(directory,page.getByRole('region',{name:'Производители оборудования'}).locator('.u-primary'));
   await page.goBack();await search.waitFor();assert.equal(await directory.getByRole('link',{name:'Модели',exact:true}).getAttribute('aria-current'),'page','Back restores model navigation context');
   await page.goForward();await page.getByRole('button',{name:'Найти производителя'}).waitFor();
   await directory.getByRole('link',{name:'Модели',exact:true}).click();
   if(!baseline){
    await catalog.getByRole('searchbox').fill('absent');await search.click();await catalog.getByRole('heading',{name:'Моделей по запросу нет'}).waitFor();
    assert.equal(await catalog.getByRole('link',{name:/Сбросить/}).count(),1);await targets(catalog.getByRole('link',{name:'Сбросить',exact:true}));await fits('empty filtered catalogue');
    await catalog.getByRole('link',{name:'Сбросить',exact:true}).click();await page.waitForURL(u=>u.pathname==='/equipment'&&!u.search);
   }
   if(!baseline){
    const assertFirstPage=async(region,label,expectedParams)=>{
     const first=region.getByRole('link',{name:'К первой странице',exact:true});
     await region.getByRole('heading',{name:label,exact:true}).waitFor();
     assert.equal(await first.count(),1);await targets(first);await fits('empty page with matching results');
     assert.equal(await first.evaluate(el=>el.matches('.u-btn.u-quiet')&&!el.matches('.u-primary')),true);
     assert.equal(await region.getByRole('link',{name:'Назад',exact:true}).count(),0,'no competing pagination route on an invalid page');
     assert.equal(await region.locator('.u-primary').count(),1,'the search form remains the single primary action');
     const href=new URL(await first.getAttribute('href'),base);assert.equal(href.pathname,'/equipment');assert.deepEqual(Object.fromEntries(href.searchParams),expectedParams);
     return first;
    };
    await page.goto(base+'/equipment?brand=Reference&page=99');
    let first=await assertFirstPage(catalog,'На этой странице моделей нет',{brand:'Reference'});
    if(output&&[390,1440].includes(width))await page.screenshot({path:path.join(output,engine+'-'+width+'-empty-page.png')});
    assert.equal(await catalog.getByRole('link',{name:'Сбросить',exact:true}).count(),0,'brand-only filter is not reset to itself');
    await first.click();await catalog.getByRole('link',{name:'Карточка модели'}).waitFor();assert.equal(new URL(page.url()).search,'?brand=Reference');
    await page.goBack();await assertFirstPage(catalog,'На этой странице моделей нет',{brand:'Reference'});
    await page.goto(base+'/equipment?brand=Reference&category=SUBWOOFER&q=Reference&page=99');
    first=await assertFirstPage(catalog,'На этой странице моделей нет',{q:'Reference',brand:'Reference',category:'SUBWOOFER'});
    await first.click();await catalog.getByRole('link',{name:'Карточка модели'}).waitFor();assert.equal(await catalog.getByRole('searchbox').inputValue(),'Reference');assert.equal(await catalog.locator('select').inputValue(),'SUBWOOFER');
    await page.goBack();await assertFirstPage(catalog,'На этой странице моделей нет',{q:'Reference',brand:'Reference',category:'SUBWOOFER'});
    await catalog.getByRole('link',{name:'Сбросить',exact:true}).click();await catalog.getByRole('link',{name:'Карточка модели'}).waitFor();assert.equal(new URL(page.url()).search,'?brand=Reference');
    const brands=page.getByRole('region',{name:'Производители оборудования'});
    await page.goto(base+'/equipment?view=brands&q=Reference&page=99');
    const firstBrand=await assertFirstPage(brands,'На этой странице производителей нет',{view:'brands',q:'Reference'});
    await firstBrand.click();await brands.getByRole('link',{name:'Смотреть модели'}).waitFor();assert.equal(await brands.getByRole('searchbox').inputValue(),'Reference');
    const brandButton=brands.getByRole('button',{name:'Найти производителя',exact:true});await targets(brandButton);await targets(brands.getByRole('link',{name:'Сбросить',exact:true}));await fits('filtered manufacturer search');
    if(width>680){const buttonWidth=(await brandButton.boundingBox()).width,fieldWidth=(await brands.getByRole('searchbox').boundingBox()).width;assert.ok(buttonWidth<=260&&fieldWidth<=515,JSON.stringify({engine,width,buttonWidth,fieldWidth}));}
    if(output&&[390,1440].includes(width))await page.screenshot({path:path.join(output,engine+'-'+width+'-filtered-brands.png')});
    await page.goBack();await assertFirstPage(brands,'На этой странице производителей нет',{view:'brands',q:'Reference'});
    await brands.getByRole('link',{name:'Сбросить',exact:true}).click();await brands.getByRole('link',{name:'Смотреть модели'}).waitFor();assert.equal(new URL(page.url()).search,'?view=brands');
    await page.goto(base+'/equipment');await search.waitFor();
   }
   await catalog.getByRole('searchbox').fill('Reference');await search.click();await page.waitForURL(/q=Reference/);
   await catalog.getByRole('link',{name:'Карточка модели'}).click();
   const detail=page.locator('.public-equipment-detail');
   await detail.getByRole('heading',{name:'Reference Twelve'}).waitFor();
   if(!baseline){const actions=detail.locator('.equipment-detail-actions');assert.equal(await actions.locator('.u-primary').count(),1);await targets(actions.locator('a'));await fits('model detail');if(output&&[390,1440].includes(width))await page.screenshot({path:path.join(output,engine+'-'+width+'-detail.png')});}
   await detail.getByRole('link',{name:'Установки',exact:true}).click();assert.equal(new URL(page.url()).hash,'#equipment-installs');
   if(!baseline){await detail.getByRole('link',{name:'К каталогу оборудования'}).click();await search.waitFor();assert.equal(await catalog.getByRole('searchbox').inputValue(),'Reference','return preserves the active search');}
   await page.goto(base+'/tools?tool=energy');
   const tools=page.getByRole('region',{name:'Калькуляторы USD',exact:true});
   const kinds=tools.getByRole('navigation',{name:'Выбор калькулятора'}),run=tools.getByRole('button',{name:'Рассчитать',exact:true});
   const calculator=await check(kinds,tools.locator('.u-primary'));
   if(!baseline){assert.equal(await run.evaluate(n=>n.matches('.u-primary')),true);await targets(run);}
   if(output&&[390,1440].includes(width))await page.screenshot({path:path.join(output,engine+'-'+width+'-tools.png')});
   await run.click();const save=tools.getByRole('link',{name:'Войти, чтобы сохранить'});await save.waitFor();assert.equal(calculateCalls,1);
   await kinds.getByRole('link',{name:'Объём короба',exact:true}).click();await tools.getByRole('heading',{name:'Объём короба',exact:true}).waitFor();
   await fits('calculator selection');assert.deepEqual(errors,[]);
   if(!baseline){
    const energy=tools.getByRole('heading',{name:'Энергопотребление',exact:true});
    await page.goto(base+'/tools/?tool=energy');await energy.waitFor();
    await page.reload();await energy.waitFor();
    assert.equal(await page.title(),'Калькуляторы автозвука — USD');
    audioToolsEnabled=false;await page.reload();
    await page.getByRole('heading',{name:'Калькуляторы пока недоступны'}).waitFor();
    assert.equal(await run.count(),0);assert.equal(calculateCalls,1);
    publicEquipmentEnabled=false;
    const before=equipmentCalls;
    for(const entry of ['/equipment','/equipment/?view=brands','/equipment/fixture-model/']){
     await page.goto(base+entry);await page.getByRole('heading',{name:'Каталог пока недоступен'}).waitFor();
     assert.equal(await page.getByRole('search').count(),0);
     assert.equal(await page.getByRole('heading',{name:'Reference Twelve'}).count(),0);
    }
    assert.equal(equipmentCalls,before,'a disabled catalogue must not load model, brand, or review data');
    publicEquipmentEnabled=true;apiCatalogEnabled=false;
    await page.goto(base+'/equipment?view=brands');
    await page.getByRole('heading',{name:'Каталог пока недоступен'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Найти производителя'}).count(),0,'the API can disable an already-open directory');
    assert.deepEqual(errors,[]);
   }
   console.log(engine,width,JSON.stringify({equipment,calculator}));
   await context.close();
  }
 }finally{await browser.close()}
}}finally{server.closeAllConnections();server.close()}
