/** Tests the real cabinet with an isolated, synthetic owner API. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'esbuild';
const require=createRequire(resolve(process.env.USD_BROWSER_TOOLING??'node_modules','package.json'));
const {chromium,webkit}=require('playwright');
const fixtures=[
 {id:'02ac70f8-8846-4564-9ed0-9f737704d1a1',title:'Монтаж усилителя',description:'Сохраняем старое описание.',url:'https://example.test/legacy'},
 {id:'02ac70f8-8846-4564-9ed0-9f737704d1a2',title:'Настройка DSP',description:'',articleFormat:2,articleBlocks:[{kind:'paragraph',text:'Исходный текст статьи'}],url:'https://example.test/article'},
 {id:'02ac70f8-8846-4564-9ed0-9f737704d1a3',title:'Подиум на соревнования',description:'',url:'https://example.test/third'},
];
const archivedWork={description:'',url:'https://example.test/archive',id:'02ac70f8-8846-4564-9ed0-9f737704d1a4',title:'Архивная работа'};
const archived={id:archivedWork.id,title:archivedWork.title};
const id='studio-bca94023-dbe4-433f-82cb-40a02cb367a1';
const base='/api/studio-applications/me/cabinet';
const cabinet='/usd-pro?cabinet=1';
const previewPath=(work)=>'/participant/studio/preview?'+new URLSearchParams({author:id,work:work.id});
let works,revision,description,currentServices,capability,failures,failedReads,requests,profileRequests,profileReads,pack,css;
const card=(withArchive=true)=>({id,name:'Студия «Контур»',description,isPublished:true,isActive:true,ownerHidden:false,canComposeStudioWork:true,
 ...(capability?{canOrderStudioWorks:true}:{}),...(withArchive?{archivedWorks:works.some(w=>w.id===archived.id)?[]:[archived]}:{}),revision:String(revision).padStart(64,'0'),
 profile:{city:'Тюмень',verifiedOn:'2025-01-01',contactUrl:'https://example.test/contact',services:currentServices,works}});
const end=(res,data,status=200)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
const server=createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 if(pathname==='/test.js')return res.writeHead(200,{'content-type':'text/javascript'}).end(pack);
 if(pathname==='/test.css')return res.writeHead(200,{'content-type':'text/css'}).end(css);
 if(pathname==='/api/auth/refresh')return end(res,{accessToken:'fixture-token',user:{id:'fixture',role:'PARTICIPANT'}});
 if(pathname==='/api/site-settings/public')return end(res,{settings:{features:{usdPro:true}}});
 if(pathname===base&&req.method==='GET'){
  profileReads++;
  if(failedReads>0){failedReads--;return end(res,{message:'Список временно недоступен'},503);}
  return end(res,{items:[card()]});
 }
 if(pathname===`${base}/${id}/works/order`&&req.method==='PATCH'){
  let body='';for await(const chunk of req)body+=chunk;
  const input=JSON.parse(body);requests.push(input);
  if(input.revision!==card().revision)return end(res,{message:'Список устарел.'},409);
  const failure=failures.shift();if(failure==='before')return end(res,{message:'Недоступно'},503);
  assert.deepEqual(Object.keys(input).sort(),['revision','workIds']);
  const byId=new Map(works.map(work=>[work.id,work]));
  assert.equal(input.workIds.length,byId.size);assert.equal(new Set(input.workIds).size,byId.size);
  works=input.workIds.map(workId=>{assert.ok(byId.has(workId));return byId.get(workId);});revision++;
  return failure==='after'?end(res,{message:'Ответ потерян'},503):end(res,card(false));
 }
 if(pathname===`${base}/${id}/works/${archived.id}/visibility`&&req.method==='PATCH'){
  let body='';for await(const chunk of req)body+=chunk;
  const input=JSON.parse(body);
  if(input.revision!==card().revision)return end(res,{message:'Архив изменился.'},409);
  assert.equal(input.action,'restore');works=[...works,archivedWork];revision++;
  return end(res,card(false));
 }
 if(pathname===`${base}/${id}`&&req.method==='PATCH'){
  let body='';for await(const chunk of req)body+=chunk;
  const input=JSON.parse(body);profileRequests.push(input);
  if(input.revision!==card().revision)return end(res,{message:'Профиль изменился. Обновите кабинет.'},409);
  assert.deepEqual(Object.keys(input).sort(),['description','revision','scope','services']);
  assert.equal(input.scope,'profile');assert.deepEqual(input.services,currentServices);currentServices=input.services;
  description=input.description;revision++;
  return end(res,card(false));
 }
 if(pathname.startsWith('/api/'))return end(res,{message:'Unexpected fixture route '+req.method+' '+pathname},404);
 return res.writeHead(200,{'content-type':'text/html;charset=utf-8'}).end('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/test.css"><div id="root"></div><script src="/test.js"></script>');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const titles=(page)=>page.getByRole('list',{name:'Работы по порядку'}).locator('.usd-studio-order-title, .usd-studio-cabinet-preview span').allTextContents();
const pauseOnSaved=(page)=>page.getByText('Порядок работ сохранён.',{exact:true}).waitFor();
try{
 const app=await build({stdin:{contents:`
 import React,{useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';import {StudioCabinet,useStudioCabinet} from './src/studios/StudioCabinet';
 import {PremiumNavigation} from './src/public/PremiumUI';import StudioPreviewRoute from './src/studios/StudioPreviewRoute';
 import './src/styles.css';import './src/premium-ui.css';import './src/public/premium-base.css';import './src/public/premium-public.css';import './src/dark-velocity-sitewide.css';import './src/studios/studios.css';
 function Cabinet(){const resource=useStudioCabinet('fixture');return <div className="usd usd-live"><main className="u-container"><StudioCabinet resource={resource} accountId="fixture"/></main></div>};
 const currentPath=()=>location.pathname+location.search;
 function App(){const [path,setPath]=useState(currentPath);useEffect(()=>{const onBack=()=>setPath(currentPath());window.addEventListener('popstate',onBack);return ()=>window.removeEventListener('popstate',onBack);},[]);
  const go=(next)=>{history.pushState(null,'',next);setPath(next);};
  return path.startsWith('/participant/studio/preview?')?<StudioPreviewRoute account="fixture" path={path} go={go}/>:<PremiumNavigation.Provider value={go}><Cabinet/></PremiumNavigation.Provider>;
 }
 createRoot(document.querySelector('#root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,external:['/usd/*'],loader:{'.woff2':'dataurl','.ttf':'dataurl','.svg':'dataurl'},jsx:'automatic',outfile:'studio-order-test.js',write:false,define:{'import.meta.env.VITE_API_URL':JSON.stringify(origin+'/api')}});
 pack=app.outputFiles.find(x=>x.path.endsWith('.js')).contents;css=app.outputFiles.find(x=>x.path.endsWith('.css')).contents;
 for(const [browserType,application] of [[chromium,process.env.USD_CHROMIUM_PATH],...(process.env.USD_WEBKIT_PATH?[[webkit,process.env.USD_WEBKIT_PATH]]:[])]){
  const browser=await browserType.launch({executablePath:application||undefined,...(browserType===chromium?{args:['--no-sandbox']}:{})});
  try{for(const width of (process.env.USD_TEST_WIDTHS??'320,390,1440').split(',').map(Number)){
   const context=await browser.newContext({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,reducedMotion:'reduce'});
   try{
    const page=await context.newPage();page.setDefaultTimeout(7500);
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    works=fixtures.slice(0,2);revision=1;description='Описание на сайте';currentServices=['DSP'];capability=true;failures=[];failedReads=0;requests=[];profileRequests=[];profileReads=0;
    await page.goto(origin+cabinet);
    const portfolio=page.getByRole('region',{name:'Портфолио',exact:true});
    const opener=portfolio.getByRole('button',{name:'Порядок работ',exact:true});
    const start=()=>opener.click();
    const save=()=>portfolio.getByRole('button',{name:/^(Сохранить порядок|Повторить сохранение)$/}).click();
    const order=page.getByRole('region',{name:'Изменение порядка работ'});
    await opener.waitFor();
    assert.match(await portfolio.getByRole('link',{name:'Добавить работу',exact:true}).getAttribute('href'),/work=new$/);
    assert.match(await portfolio.getByRole('link',{name:'Редактировать: Монтаж усилителя'}).getAttribute('href'),new RegExp(`work=${fixtures[0].id}$`));
    const preview=portfolio.getByRole('link',{name:'Предпросмотр: Монтаж усилителя'});
    assert.equal(await preview.getAttribute('href'),previewPath(fixtures[0]));
    // If someone tabs to a control as soon as the order list mounts, the
    // mode transition must not steal it on the next animation frame.
    const keptFirstControl=await opener.evaluate(button=>new Promise((resolve,reject)=>{
     const region=button.closest('[role="region"]')??button.closest('section');
     if(!region)throw new Error('Portfolio region was not mounted');
     const mounted=new MutationObserver(()=>{
      const control=region?.querySelector('button[aria-label="Опустить: Монтаж усилителя"]');
      if(!control)return;
      clearTimeout(deadline);mounted.disconnect();control.focus();
      requestAnimationFrame(()=>resolve(document.activeElement===control));
     });
     const deadline=setTimeout(()=>{mounted.disconnect();reject(new Error('Order controls did not mount'));},7500);
     mounted.observe(region,{childList:true,subtree:true});button.click();
    }));
    assert.equal(keptFirstControl,true,'opening the order editor must not steal focus on the next frame');
    await order.getByRole('button',{name:'Отмена',exact:true}).click();
    await opener.waitFor();
    await page.getByLabel('О студии').fill('Локальные правки профиля');
    await start();
    await order.getByRole('heading',{name:'Порядок работ',exact:true}).waitFor();
    assert.equal(await order.getByRole('button',{name:'Сохранить порядок'}).isDisabled(),true);
    const move=order.getByRole('button',{name:'Опустить: Монтаж усилителя'});
    await move.focus();await page.keyboard.press('Enter');
    await order.locator('button[aria-label="Опустить: Монтаж усилителя"][aria-disabled=true]').waitFor();
    assert.equal(await move.evaluate(el=>document.activeElement===el),true,'focus moves with the work');
    assert.equal(await move.getAttribute('aria-disabled'),'true');
    assert.deepEqual(await titles(page),[fixtures[1].title,fixtures[0].title]);
    assert.equal(requests.length,0,'ordering is not saved before confirmation');
    assert.ok(await order.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(process.env.USD_STUDIO_ORDER_PROOF&&[390,1440].includes(width)){
     await mkdir(process.env.USD_STUDIO_ORDER_PROOF,{recursive:true});
     await page.screenshot({path:resolve(process.env.USD_STUDIO_ORDER_PROOF,`${browserType.name()}-${width}.png`)});
    }
    await order.getByRole('button',{name:'Отмена',exact:true}).click();await opener.waitFor();
    assert.equal(requests.length,0);assert.equal(await page.getByLabel('О студии').inputValue(),'Локальные правки профиля');
    assert.match((await titles(page))[0],/Монтаж/);
    await start();await move.click();
    failures.push('before');await save();await portfolio.getByRole('alert').getByText(/Не удалось подтвердить сохранение/).waitFor();
    assert.deepEqual(await titles(page),[fixtures[1].title,fixtures[0].title]);
    await save();await pauseOnSaved(page);
    const originalProfileRevision=card().revision;
    assert.deepEqual(requests[1],requests[0],'retry uses the identical payload');
    assert.deepEqual(works,[fixtures[1],fixtures[0]],'raw work content is not changed');
    await portfolio.getByText('Архив работ',{exact:true}).click();await portfolio.getByText(archived.title,{exact:true}).waitFor();
    assert.equal(await page.getByLabel('О студии').inputValue(),'Локальные правки профиля');
    await start();await moveForFirst(page).click();
    description='Обновили в другом окне';revision++;await save();
    await portfolio.getByRole('alert').getByText(/Портфолио изменилось/).waitFor();
    const sent=requests.length;
    await order.getByRole('button',{name:'Сверить свежий список'}).click();
    await portfolio.getByText(/Проверьте и сохраните ваш порядок/).waitFor();
    assert.equal(requests.length,sent,'fresh snapshot is read-only');
    assert.equal(await page.getByLabel('О студии').inputValue(),'Локальные правки профиля');
    assert.equal(await page.getByRole('button',{name:'Сохранить мои правки профиля'}).count(),1);
    failures.push('after');await save();await portfolio.getByRole('alert').getByText(/Не удалось подтвердить сохранение/).waitFor();
    await save();await order.getByRole('button',{name:'Сверить свежий список'}).click();
    await portfolio.getByText('Этот порядок уже сохранён.',{exact:true}).waitFor();
    assert.equal(requests.at(-2).revision,requests.at(-1).revision);assert.equal(description,'Обновили в другом окне');
    await start();await moveForFirst(page).click();works=[...works,fixtures[2]];revision++;await save();
    await order.getByRole('button',{name:'Сверить свежий список'}).click();
    await portfolio.getByText(/Расставьте работы заново/).waitFor();
    assert.deepEqual(await titles(page),works.map(work=>work.title));
    assert.equal(await order.getByRole('button',{name:'Сохранить порядок'}).isDisabled(),true);
    assert.equal(await page.getByLabel('О студии').inputValue(),'Локальные правки профиля');
    await order.getByRole('button',{name:'Отмена',exact:true}).click();
    // A lost response might have committed, so Cancel must read the real
    // order before showing the ordinary portfolio. Reconciliation is read-only.
    await start();await moveForFirst(page).click();failures.push('after');await save();
    await portfolio.getByRole('alert').getByText(/Не удалось подтвердить сохранение/).waitFor();
    assert.equal(await moveForFirst(page).isDisabled(),true);
    const beforeCancelWrites=requests.length;
    failedReads=1;await order.getByRole('button',{name:'Отмена',exact:true}).click();
    await portfolio.getByRole('alert').getByText(/Не удалось обновить список/).waitFor();
    assert.equal(await order.isVisible(),true,'a failed read cannot hide unresolved order');
    assert.equal(await page.getByLabel('О студии').inputValue(),'Локальные правки профиля');
    await order.getByRole('button',{name:'Отмена',exact:true}).click();
    await portfolio.getByText('Этот порядок уже сохранён.',{exact:true}).waitFor();
    assert.equal(await order.count(),0);
    assert.deepEqual(await titles(page),works.map(work=>work.title));
    assert.equal(requests.length,beforeCancelWrites,'Cancel never re-sends an order');
    assert.equal(await preview.getAttribute('href'),previewPath(fixtures[0]));
    await preview.click();
    await page.waitForURL(origin+previewPath(fixtures[0]));
    await page.getByRole('heading',{name:fixtures[0].title,exact:true}).waitFor();
    assert.equal(await portfolio.count(),0,'preview is a separate document in the same tab');
    // While the author reads the preview, another tab changes an untouched profile field.
    currentServices=['DSP','Новая услуга'];revision++;
    await page.getByRole('button',{name:/В кабинет студии/}).click();
    await page.waitForURL(origin+cabinet);
    await preview.waitFor();
    assert.deepEqual(await titles(page),works.map(work=>work.title));
    assert.equal(await page.getByLabel('О студии').inputValue(),'Локальные правки профиля');
    assert.equal(await page.getByLabel('Услуги').inputValue(),'DSP; Новая услуга','preview return must not resurrect stale untouched services');
    const beforeProfileRead=profileReads,beforeProfileOrderWrites=requests.length;
    const conflictingRevision=card().revision,portfolioBeforeProfile=structuredClone(works);
    const profile=page.locator('.usd-studio-cabinet-profile');
    await page.getByRole('button',{name:'Сохранить профиль',exact:true}).click();
    // A 409 now reconciles with an authenticated GET and presents an explicit
    // choice; it must not blindly retry against a new portfolio revision.
    await profile.getByRole('alert').getByText(/Кабинет изменился или сохранение не подтвердилось/).waitFor();
    const confirmProfile=profile.getByRole('button',{name:'Сохранить мои правки профиля',exact:true});
    await confirmProfile.waitFor();
    assert.equal(profileRequests.length,1,'conflict must not trigger a second PATCH');
    assert.equal(profileRequests[0].revision,originalProfileRevision,'preview back never upgrades a conflicting draft revision silently');
    assert.deepEqual(profileRequests[0].services,['DSP','Новая услуга'],'the first stale PATCH does not carry old untouched services');
    assert.equal(profileReads,beforeProfileRead+1,'conflict reads the authoritative cabinet');
    assert.equal(await page.getByLabel('О студии').inputValue(),'Локальные правки профиля');
    assert.equal(description,'Обновили в другом окне');
    assert.equal(await page.getByLabel('Услуги').inputValue(),'DSP; Новая услуга','conflict read preserves latest untouched services');
    await profile.getByText('Текущий профиль на сервере',{exact:true}).click();
    await profile.getByText('О студии: Обновили в другом окне',{exact:true}).waitFor();
    await profile.getByRole('button',{name:'Открыть текущий профиль',exact:true}).waitFor();
    assert.deepEqual(await titles(page),portfolioBeforeProfile.map(work=>work.title));
    assert.deepEqual(works,portfolioBeforeProfile,'fresh profile read must preserve complete portfolio');
    assert.equal(profileRequests.length,1,'reviewing the current server values is read-only');
    await confirmProfile.click();
    await profile.getByRole('status').getByText('Профиль студии сохранён.',{exact:true}).waitFor();
    assert.equal(profileRequests.length,2,'only explicit confirmation may send the revised profile');
    assert.deepEqual(profileRequests[1],{scope:'profile',revision:conflictingRevision,description:'Локальные правки профиля',services:['DSP','Новая услуга']});
    assert.equal(description,'Локальные правки профиля');
    assert.deepEqual(currentServices,['DSP','Новая услуга']);
    assert.deepEqual(works,portfolioBeforeProfile,'profile save must not overwrite work order or content');
    assert.deepEqual(await titles(page),portfolioBeforeProfile.map(work=>work.title));
    assert.equal(requests.length,beforeProfileOrderWrites,'profile reconciliation does not write portfolio order');
    await portfolio.locator('summary').click();await portfolio.getByText(archived.title,{exact:true}).waitFor();
    // If only the work order changes after a preview round trip, the
    // restored profile draft can be saved against that newer revision.
    await page.reload();await preview.waitFor();
    await page.getByLabel('О студии').fill('Новый черновик без конфликта');
    await preview.click();await page.waitForURL(origin+previewPath(fixtures[0]));
    await page.getByRole('heading',{name:fixtures[0].title,exact:true}).waitFor();
    // Observe the first mounted, interactive field on return. Reading after
    // an arbitrary wait would hide a frame displaying the server's old text.
    await page.evaluate(()=>{
     window.firstReturnedProfile=new Promise((resolve,reject)=>{
      const mounts=new MutationObserver(()=>{
       const field=document.querySelector('.usd-studio-cabinet-profile textarea');
       if(!field)return;
       clearTimeout(timeout);mounts.disconnect();resolve(field.value);
      });
      const timeout=setTimeout(()=>{mounts.disconnect();reject(new Error('Returned profile not mounted'));},7500);
      mounts.observe(document.getElementById('root'),{childList:true,subtree:true});
     });
    });
    await page.getByRole('button',{name:/В кабинет студии/}).click();await page.waitForURL(origin+cabinet);
    assert.equal(await page.evaluate(()=>window.firstReturnedProfile),'Новый черновик без конфликта','the first mounted profile must already contain the draft');
    await opener.waitFor();assert.equal(await page.getByLabel('О студии').inputValue(),'Новый черновик без конфликта');
    const priorOrderRevision=card().revision;
    await start();await moveForFirst(page).click();await save();await pauseOnSaved(page);
    const afterOrderRevision=card().revision;assert.notEqual(priorOrderRevision,afterOrderRevision);
    await page.getByRole('button',{name:'Сохранить профиль',exact:true}).click();
    await page.getByRole('status').getByText('Профиль студии сохранён.',{exact:true}).waitFor();
    assert.equal(profileRequests.length,3);
    assert.equal(profileRequests[2].revision,afterOrderRevision,'order-only save safely advances the draft base');
    assert.equal(description,'Новый черновик без конфликта');
    // Returning an unchanged archived article is also a portfolio-only write.
    await page.getByLabel('О студии').fill('Черновик до возврата из архива');
    await preview.click();await page.waitForURL(origin+previewPath(fixtures[0]));
    await page.getByRole('heading',{name:fixtures[0].title,exact:true}).waitFor();
    await page.getByRole('button',{name:/В кабинет студии/}).click();await page.waitForURL(origin+cabinet);
    await portfolio.locator('summary').click();await portfolio.getByRole('button',{name:'Вернуть в портфолио'}).click();
    await portfolio.getByText('Работа возвращена в портфолио.',{exact:true}).waitFor();
    const afterRestoreRevision=card().revision;
    await page.getByRole('button',{name:'Сохранить профиль',exact:true}).click();
    await page.getByRole('status').getByText('Профиль студии сохранён.',{exact:true}).waitFor();
    assert.equal(profileRequests.at(-1).revision,afterRestoreRevision);
    assert.equal(description,'Черновик до возврата из архива');
    capability=false;await page.reload();await portfolio.getByRole('link',{name:'Добавить работу',exact:true}).waitFor();
    assert.equal(await opener.count(),0,'old backend never exposes the control');
    capability=true;works=[fixtures[0]];await page.reload();await portfolio.getByRole('link',{name:'Редактировать: Монтаж усилителя'}).waitFor();
    assert.equal(await opener.count(),0,'one work cannot be reordered');
    console.log(browserType.name(),width,'studio work order OK');
   }finally{await context.close();}
  }}finally{await browser.close();}
 }
}finally{await new Promise(r=>server.close(r));}
function moveForFirst(page){return page.getByRole('list',{name:'Работы по порядку'}).locator('li').first().getByRole('button',{name:/^Опустить:/});}
