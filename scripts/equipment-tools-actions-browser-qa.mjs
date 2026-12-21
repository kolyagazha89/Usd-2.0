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
   let calculateCalls=0;
   await context.route('**/*',async r=>{
    const url=new URL(r.request().url()),p=url.pathname;
    if(url.origin===base)return r.continue();
    if(url.hostname!=='api.usd-russia.ru')return r.abort();
    if(p==='/auth/refresh')return r.fulfill({status:401,json:{}});
    let data=[];
    if(p==='/site-settings/public')data={settings:{features:{audioTools:true,publicEquipment:true},branding:{siteName:'USD'},homepage:{blocks:[]}}};
    if(p==='/equipment'){const items=url.searchParams.get('q')==='absent'?[]:[model];data={enabled:true,total:items.length,items,hasMore:false}}
    if(p==='/equipment/brands')data={enabled:true,total:1,items:[{name:model.brand,models:1,categories:[model.category]}],hasMore:false};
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
    if(!baseline){assert.equal(counts.selectedPrimary,false);assert.equal(counts.overflow,false);assert.equal(counts.small,false);assert.equal(await expectedPrimary.count(),1)}
    return counts;
   };
   await page.goto(base+'/equipment');
   const catalog=page.getByRole('region',{name:'Каталог оборудования',exact:true});
   const directory=page.getByRole('navigation',{name:'Разделы оборудования'});
   const search=catalog.getByRole('button',{name:'Найти',exact:true});
   await search.waitFor();const consent=page.getByRole('button',{name:'Только необходимые'});if(await consent.isVisible())await consent.click();
   const equipment=await check(directory,catalog.locator('.u-primary'));
   if(!baseline)assert.equal(await search.evaluate(n=>n.matches('.u-primary')),true);
   if(output&&[390,1440].includes(width))await page.screenshot({path:path.join(output,engine+'-'+width+'-equipment.png')});
   await directory.getByRole('link',{name:'Производители'}).click();await page.getByRole('button',{name:'Найти производителя'}).waitFor();
   assert.match(page.url(),/view=brands/);await check(directory,page.getByRole('region',{name:'Производители оборудования'}).locator('.u-primary'));
   await directory.getByRole('link',{name:'Модели',exact:true}).click();
   if(!baseline){
    await catalog.getByRole('searchbox').fill('absent');await search.click();await catalog.getByRole('heading',{name:'Моделей по запросу нет'}).waitFor();
    assert.equal(await catalog.getByRole('link',{name:/Сбросить/}).count(),1);
    await catalog.getByRole('link',{name:'Сбросить',exact:true}).click();await page.waitForURL(u=>u.pathname==='/equipment'&&!u.search);
   }
   await catalog.getByRole('searchbox').fill('Reference');await search.click();await page.waitForURL(/q=Reference/);
   await catalog.getByRole('link',{name:'Карточка модели'}).click();
   const detail=page.locator('.public-equipment-detail');
   await detail.getByRole('heading',{name:'Reference Twelve'}).waitFor();
   await detail.getByRole('link',{name:'Установки',exact:true}).click();assert.equal(new URL(page.url()).hash,'#equipment-installs');
   await page.goto(base+'/tools?tool=energy');
   const tools=page.getByRole('region',{name:'Калькуляторы USD',exact:true});
   const kinds=tools.getByRole('navigation',{name:'Выбор калькулятора'}),run=tools.getByRole('button',{name:'Рассчитать',exact:true});
   const calculator=await check(kinds,tools.locator('.u-primary'));
   if(!baseline)assert.equal(await run.evaluate(n=>n.matches('.u-primary')),true);
   if(output&&[390,1440].includes(width))await page.screenshot({path:path.join(output,engine+'-'+width+'-tools.png')});
   await run.click();const save=tools.getByRole('link',{name:'Войти, чтобы сохранить'});await save.waitFor();assert.equal(calculateCalls,1);
   await kinds.getByRole('link',{name:'Объём короба',exact:true}).click();await tools.getByRole('heading',{name:'Объём короба',exact:true}).waitFor();
   console.log(engine,width,JSON.stringify({equipment,calculator}));
   await context.close();
  }
 }finally{await browser.close()}
}}finally{server.closeAllConnections();server.close()}
