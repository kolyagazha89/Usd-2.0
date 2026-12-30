// Built USD on loopback; all private/public responses are synthetic.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const revision=value=>String(value).padStart(64,'0');
// WebKit can quantize performance.timeOrigin differently across observations.
// A non-persisted, immutable per-document ID proves the exact same document
// (and therefore the same private-data MutationObserver), not clock proximity.
const installDocumentSentinel=context=>context.addInitScript(()=>Object.defineProperty(window,'__usdQaDocumentIdentity',{value:crypto.randomUUID(),writable:false,configurable:false}));
async function documentIdentity(page){const id=await page.evaluate(()=>window.__usdQaDocumentIdentity);assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i,'document sentinel was initialized');return id;}

const tool=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const {chromium,webkit}=tool('playwright');
const dist=resolve('frontend/dist');
const endpoint='/studio-applications/me/cabinet',studio='studio-00000000-0000-4000-8000-000000000001',work='00000000-0000-4000-8000-000000000002';
const cabinet='/usd-pro?view=studios&cabinet=1',catalog='/usd-pro?view=studios',publicWork='/usd-pro/'+studio+'/works/'+work;
const server=createServer(async(req,res)=>{
 const path=resolve(dist,'.'+new URL(req.url,'http://127.0.0.1').pathname);
 if(!path.startsWith(dist+sep)&&path!==dist){res.writeHead(404).end();return}
 try{
  const fallback=path===dist||!extname(path);
  const file=fallback?join(dist,'index.html'):path;
  const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp'};
  res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream'}).end(await readFile(file));
 }catch{res.writeHead(404).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port,engine=process.env.USD_QA_BROWSER??'chromium';
const browser=await ({chromium,webkit})[engine].launch(getBrowserLaunchOptions());
try{
 for(const width of (process.env.USD_QA_WIDTHS??'390,1440').split(',').map(Number)){
  const context=await browser.newContext({viewport:{width,height:980},serviceWorkers:'block',reducedMotion:'reduce'}),writes=[],profileWrites=[];
  const secondWork={id:"00000000-0000-4000-8000-000000000003",title:"Установка фронта",description:"Динамики",url:"https://example.test/second"},archived={id:"00000000-0000-4000-8000-000000000004",title:"Работа из архива"};
  const profile={city:'Тюмень',verifiedOn:'2026-01-01',contactUrl:'https://example.test/contact',services:['Настройка DSP'],works:[{id:work,title:'Система для Toyota',description:'Разбор настройки',photos:[],url:'https://example.test/first'},secondWork]};
  let row={id:studio,name:'Точный настрой',description:'Сохранённое описание',profile,isActive:true,isPublished:true,ownerHidden:false,ownerVisibilityVersion:0,revision:revision(0),canComposeStudioWork:true,canOrderStudioWorks:true,canManageStudioVisibility:true,archivedWorks:[archived]};
  const user={id:'fixture-account',email:'synthetic@example.test',role:'PARTICIPANT',participantId:'fixture-participant'},other={id:'fixture-other',email:'other@example.test',role:'PARTICIPANT',participantId:'fixture-other-participant'};
  const logoId='00000000-0000-4000-8000-000000000008',otherStudio='studio-00000000-0000-4000-8000-000000000009';
  const logoBytes=await readFile(new URL('./qa-fixtures/studio-mark.png',import.meta.url));let sessionIdentity='owner';
  let mode='ok',profileMode='ok',profileReads=0,readMode='ok',catalogMode='current',catalogReads=0,response,guestReads=0,guestMode='current',releaseGuest,holdOwner;
  const guest=await browser.newContext({viewport:{width,height:980},serviceWorkers:'block',reducedMotion:'reduce'});
  const publicPartner=()=>({id:studio,name:row.name,description:row.description,tier:'STUDIO',studioPlacement:'USD_PRO',isActive:true,isPublished:true,studioProfile:row.profile,ownerVisibilityVersion:row.ownerVisibilityVersion});
  const stalePartner=publicPartner();
  const configure=async (target,owner)=>target.route('**/*',async route=>{
   const url=new URL(route.request().url()),method=route.request().method();
   if(url.origin===origin)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   const cors={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,PATCH,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'};
   const json=(data,status=200)=>route.fulfill({json:data,status,headers:cors});
   if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
   if(url.pathname==='/auth/refresh')return owner&&sessionIdentity!=='guest'?json({user:sessionIdentity==='owner'?user:other,accessToken:sessionIdentity==='owner'?'fixed-synthetic-token':'other-synthetic-token'}):json({message:'Not signed in'},401);
   if(url.pathname==='/auth/me')return owner&&sessionIdentity!=='guest'?json(sessionIdentity==='owner'?user:other):json({message:'Not signed in'},401);
   if(url.pathname==='/auth/login'&&method==='POST'&&owner){assert.equal(route.request().postDataJSON().email,other.email);sessionIdentity='other';return json({user:other,accessToken:'other-synthetic-token'});}
   if(url.pathname==='/site-settings/public'){
    if(owner)catalogReads++;else guestReads++;
    const readMode=owner?catalogMode:guestMode;
    if(readMode==='failure')return json({message:'Temporary error'},503);
    if(readMode==='hold')await new Promise(r=>releaseGuest=r);
    const settings={partners:readMode==='stale'?[stalePartner]:!row.ownerHidden&&row.isActive&&row.isPublished?[publicPartner()]:[],
     features:{usdPro:true,studioComposer:true},homepage:{blocks:[]}};
    if(readMode==='hold-owner')await holdOwner();
    return json({settings});
   }
   if(url.pathname==='/studios/public/'+studio+'/owner')return json({owner:row.ownerHidden||!row.isActive||!row.isPublished?null:{participantId:'fixture-participant',name:'Владелец Тестовый',hasPhoto:false}});
   if((!owner||sessionIdentity==='guest')&&url.pathname.startsWith(endpoint))return json({message:'Not signed in'},401);
   if(owner&&sessionIdentity==='other'&&url.pathname.startsWith(endpoint)){
    if(route.request().headers().authorization!=='Bearer other-synthetic-token')return json({message:'Not signed in'},401);
    if(url.pathname===endpoint&&method==='GET')return json({items:[{...row,id:otherStudio,name:'Вторая приватная студия',description:'Профиль второго владельца',archivedWorks:[],profile:{...profile,works:[],services:['Работа второй студии']}}]});
    return json({message:'Not found'},404);
   }
   if(owner&&url.pathname===endpoint+'/'+studio+'/photos/'+logoId&&method==='GET')return route.fulfill({status:200,headers:{...cors,'content-type':'image/png'},body:logoBytes});
   if(url.pathname===endpoint&&method==='GET'){profileReads++;return readMode==='ok'?json({items:[row]}):json({message:'Temporary error'},503);}
   if(url.pathname===endpoint+'/'+studio+'/visibility'&&method==='PATCH'){
    const draft=route.request().postDataJSON();writes.push(draft);
    if(mode==='conflict'||draft.revision!==row.revision)return json({message:'Conflict'},409);
    if(mode==='unknown')return route.abort('failed');
    row={...row,ownerHidden:draft.hidden,ownerVisibilityVersion:row.ownerVisibilityVersion+1,revision:revision(writes.length)};
    if(mode==='lost')return route.abort('failed');
    if(mode==='partial')return json({...row,profile:{services:row.profile.services},archivedWorks:undefined});
    if(mode==='empty'||mode==='subset')return json({...row,profile:{...row.profile,works:mode==='empty'?[]:row.profile.works.filter(w=>w.id!==work)},archivedWorks:undefined});
    if(mode==='delay')await new Promise(r=>response=r);
    return json(row);
   }
   if(url.pathname===endpoint+'/'+studio+'/works/order'&&method==='PATCH'){
    const draft=route.request().postDataJSON();
    if(draft.revision!==row.revision)return json({message:'Conflict'},409);
    assert.deepEqual(draft.workIds,[secondWork.id,work]);
    row={...row,profile:{...row.profile,works:[...row.profile.works].reverse()},revision:revision(100)};
    return json(row);
   }
   if(url.pathname===endpoint+'/'+studio+'/works/'+archived.id+'/visibility'&&method==='PATCH'){
    const draft=route.request().postDataJSON();
    if(draft.revision!==row.revision)return json({message:'Conflict'},409);
    assert.equal(draft.action,'restore');
    row={...row,profile:{...row.profile,works:[...row.profile.works,{...archived,description:'',url:'https://example.test/archive'}]},archivedWorks:[],revision:revision(101)};
    return json(row);
   }
   if(url.pathname===endpoint+'/'+studio&&method==='PATCH'){
    const draft=route.request().postDataJSON();profileWrites.push(draft);
    if(draft.revision!==row.revision)return json({message:'Кабинет изменился'},409);
    row={...row,description:draft.description,profile:{...row.profile,services:draft.services},revision:revision(1000+profileWrites.length)};
    if(profileMode==='partial')return json({...row,profile:{...row.profile,works:[]},archivedWorks:undefined});
    if(profileMode==='lost-untouched'){row={...row,profile:{...row.profile,services:['После записи другой автор изменил услуги']},revision:revision(1800)};return route.abort('failed');}
    if(profileMode==='lost')return route.abort('failed');
    return json(row);
   }
   return json([]);
  });
  await configure(context,true);await configure(guest,false);
  await installDocumentSentinel(context);await installDocumentSentinel(guest);
  const page=await context.newPage();page.setDefaultTimeout(13_000);
  await page.addInitScript(()=>{window.visibilityCalls=[];window.addEventListener('usd:studio-visibility-changed',e=>window.visibilityCalls.push(e.detail))});
  await page.goto(origin+cabinet);
  const dismiss=page.getByRole('button',{name:'Только необходимые',exact:true});
  await dismiss.waitFor({timeout:1800}).then(()=>dismiss.click(),()=>{});
  const control=page.getByRole('region',{name:'Видимость студии'}),draft=page.getByRole('textbox',{name:'О студии'});
  const hide=control.getByRole('button',{name:'Скрыть студию',exact:true}),show=control.getByRole('button',{name:'Показать студию',exact:true});
  const visitor=await guest.newPage();visitor.setDefaultTimeout(13_000);
  const spa=async(path)=>visitor.evaluate(next=>{history.pushState({},'',next);dispatchEvent(new PopStateEvent('popstate'))},path);
  await visitor.goto(origin+catalog);
  await visitor.getByRole('heading',{name:row.name,exact:true}).waitFor();
  const visitStart=await documentIdentity(visitor);
  assert.notEqual(visitStart,await documentIdentity(page),'independent owner and visitor have distinct document IDs');
  await spa(catalog+'&studio='+studio);
  const ownerLink=visitor.getByRole('region',{name:'Владелец студии'}).getByRole('link',{name:'Владелец Тестовый'});
  await ownerLink.waitFor();assert.equal(await ownerLink.getAttribute('href'),'/participants/fixture-participant');
  await spa(publicWork);
  await visitor.getByRole('heading',{name:'Система для Toyota',exact:true}).waitFor();
  await spa('/partners');
  await visitor.getByRole('button',{name:'Открыть меню',exact:true}).click();
  await visitor.getByRole('navigation',{name:'Основная навигация'}).getByRole('link',{name:'Студии',exact:true}).waitFor();
  await visitor.evaluate(()=>{
   window.guestLeakedStudio=false;
   const inspect=()=>{if(/Точный настрой|Система для Toyota/.test(document.body.innerText+' '+document.title))window.guestLeakedStudio=true};
   new MutationObserver(inspect).observe(document.documentElement,{subtree:true,characterData:true,childList:true});
  });
  await draft.fill('Важно: сохранить мой несохранённый текст');
  await page.getByRole('link',{name:'Предпросмотр: Система для Toyota',exact:true}).click();
  await page.getByRole('heading',{name:'Предпросмотр работы',exact:true}).waitFor();
  await page.getByRole('button',{name:/В кабинет студии/}).click();
  await hide.waitFor();
  assert.equal(await draft.inputValue(),'Важно: сохранить мой несохранённый текст');
  await hide.click();await control.getByRole('button',{name:'Отмена',exact:true}).click();
  assert.equal(writes.length,0);
  assert.equal(await hide.evaluate(el=>document.activeElement===el),true);
  await hide.click();mode='delay';
  const confirm=control.getByRole('button',{name:'Подтвердить скрытие',exact:true});
  const readsBefore=catalogReads;
  await confirm.click();
  const waiting=control.getByRole('button',{name:'Сохраняем…',exact:true});
  await waiting.waitFor();assert.equal(await waiting.isEnabled(),false);assert.equal(await control.getByText('В каталоге',{exact:true}).count(),1);
  for(let i=0;!response&&i<100;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(typeof response,'function');response();
  await show.waitFor();
  assert.equal(await draft.inputValue(),'Важно: сохранить мой несохранённый текст');
  assert.equal(catalogReads,readsBefore,'no global skeleton over the dirty editor');
  assert.equal(await page.getByRole('link',{name:'Открыть публичную страницу'}).count(),0);
  assert.deepEqual(await page.evaluate(()=>window.visibilityCalls),[{id:studio,visible:false,ownerHidden:true,version:1}]);
  assert.deepEqual(writes,[{hidden:true,revision:revision(0)}]);
  const guestBefore=guestReads;
  guestMode='hold';
  const freshRequest=visitor.waitForRequest(result=>isCandidateApiRequest(result.url())&&new URL(result.url()).pathname==='/site-settings/public',{timeout:3500});
  await visitor.getByRole('navigation',{name:'Основная навигация'}).getByRole('link',{name:'Студии',exact:true}).click();
  await freshRequest;
  await visitor.getByLabel('Проверяем публикацию студий').waitFor();
  assert.equal(await visitor.getByRole('heading',{name:row.name,exact:true}).count(),0,'no stale studio even before the fresh response');
  for(let i=0;!releaseGuest&&i<100;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(typeof releaseGuest,'function');guestMode='current';releaseGuest();
  await visitor.getByText('Проверенные карточки ещё не опубликованы',{exact:true}).waitFor();
  assert.equal(guestReads,guestBefore+1);
  const guestCard=catalog+'&studio='+studio;
  await spa(guestCard);
  await visitor.getByText('Карточка студии недоступна',{exact:true}).waitFor();
  guestMode='failure';
  await spa(publicWork);
  await visitor.getByRole('alert').filter({hasText:'Не удалось проверить публикацию студий.'}).waitFor();
  assert.equal(await visitor.getByRole('heading',{name:'Система для Toyota',exact:true}).count(),0,'backend errors cannot revive a cached work');
  assert.equal(await visitor.evaluate(()=>window.guestLeakedStudio),false,'fresh entry never painted a revoked row, work or title');
  assert.equal(await documentIdentity(visitor),visitStart,'a different account stayed in its own warm SPA');
  guestMode='current';
  await visitor.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
  await visitor.getByText('Работа недоступна',{exact:true}).waitFor();
  await guest.close();

  const portfolio=page.getByRole('region',{name:'Портфолио',exact:true});
  await portfolio.getByRole('button',{name:'Порядок работ',exact:true}).click();
  const order=portfolio.getByRole('region',{name:'Изменение порядка работ',exact:true});
  assert.equal(await show.isDisabled(),true,'visibility cannot change during an unresolved ordering operation');
  await order.getByRole('button',{name:'Поднять: Установка фронта',exact:true}).click();
  await order.getByRole('button',{name:'Сохранить порядок',exact:true}).click();
  await portfolio.getByText('Порядок работ сохранён.',{exact:true}).waitFor();
  assert.equal(await show.isEnabled(),true);
  await portfolio.locator('summary').click();
  await portfolio.getByRole('button',{name:'Вернуть в портфолио',exact:true}).click();
  await portfolio.getByText('Работа возвращена в портфолио.',{exact:true}).waitFor();
  const titles=await portfolio.getByRole('list',{name:'Работы по порядку'}).locator('.usd-studio-cabinet-preview span').allTextContents();
  assert.deepEqual(titles,[secondWork.title,'Система для Toyota',archived.title]);
  assert.equal(await draft.inputValue(),'Важно: сохранить мой несохранённый текст');
  await page.getByRole('button',{name:'Сохранить профиль',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Профиль студии сохранён.'}).waitFor();
  assert.equal(profileWrites[0].revision,revision(101),'successive hide, order and archive safely advance the unchanged preview draft base');
  if(process.env.USD_VISIBILITY_PROOF_DIR){await mkdir(process.env.USD_VISIBILITY_PROOF_DIR,{recursive:true});await control.screenshot({path:join(process.env.USD_VISIBILITY_PROOF_DIR,engine+'-'+width+'.png')})}
  const warmOwnerDocument=await documentIdentity(page);
  catalogMode='stale';
  const warmRead=page.waitForResponse(result=>isCandidateApiRequest(result.url())&&new URL(result.url()).pathname==='/site-settings/public');
  await page.getByRole('link',{name:'Каталог студий автозвука'}).click();
  await page.waitForURL(origin+catalog);
  await warmRead;
  await page.getByText('Проверенные карточки ещё не опубликованы',{exact:true}).waitFor();
  assert.ok(catalogReads>readsBefore);assert.equal(await page.getByRole('heading',{name:row.name,exact:true}).count(),0);
  await page.evaluate(path=>{history.pushState({},'',path);dispatchEvent(new PopStateEvent('popstate'))},publicWork);
  await page.getByText('Работа недоступна',{exact:true}).waitFor();
  assert.equal(await documentIdentity(page),warmOwnerDocument,'reader stayed in the same warm document');
  // The same account can restore from a different browser. A's previously hidden
  // floor must not override a fresher authoritative publication or accept an
  // older response delivered after it.
  const second=await browser.newContext({viewport:{width,height:980},serviceWorkers:'block',reducedMotion:'reduce'});
  await configure(second,true);
  const remoteOwner=await second.newPage();remoteOwner.setDefaultTimeout(13_000);
  await remoteOwner.goto(origin+cabinet);
  const remoteConsent=remoteOwner.getByRole('button',{name:'Только необходимые',exact:true});
  await remoteConsent.waitFor({timeout:1800}).then(()=>remoteConsent.click(),()=>{});
  const remoteControl=remoteOwner.getByRole('region',{name:'Видимость студии'});
  await remoteControl.getByRole('button',{name:'Показать студию',exact:true}).waitFor();
  let unblockOld;
  mode='ok';catalogMode='hold-owner';
  const old=page.waitForRequest(result=>isCandidateApiRequest(result.url())&&new URL(result.url()).pathname==='/site-settings/public');
  const ownerSpa=async path=>page.evaluate(next=>{history.pushState({},'',next);dispatchEvent(new PopStateEvent('popstate'))},path);
  holdOwner=()=>new Promise(resolve=>unblockOld=resolve);
  await ownerSpa(catalog+'&from=older');
  const oldRequest=await old;
  await page.getByLabel('Проверяем публикацию студий').waitFor();
  await remoteControl.getByRole('button',{name:'Показать студию',exact:true}).click();
  await remoteControl.getByRole('button',{name:'Подтвердить показ',exact:true}).click();
  await remoteControl.getByRole('button',{name:'Скрыть студию',exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:row.name,exact:true}).count(),0);
  assert.deepEqual((await page.evaluate(()=>window.visibilityCalls)).map(x=>x.visible),[false],'the first document received no restore event');
  catalogMode='current';await ownerSpa(catalog);
  await page.getByRole('heading',{name:row.name,exact:true}).waitFor();
  await page.evaluate(()=>{
   window.newPublicationDisappeared=false;
   const node=document.querySelector('main');
   const observe=new MutationObserver(()=>{
    if(!Array.from(node.querySelectorAll('h2')).some(heading=>heading.textContent==='Точный настрой'))window.newPublicationDisappeared=true;
   });
   observe.observe(node,{subtree:true,characterData:true,childList:true});
   window.stopPublicationObserver=()=>observe.disconnect();
  });
  assert.equal(typeof unblockOld,'function');unblockOld();
  const oldResponse=await oldRequest.response();
  assert.ok(oldResponse);assert.deepEqual((await oldResponse.json()).settings.partners,[],'the old reply actually omits the studio');
  assert.equal(await page.evaluate(async ()=>{
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   window.stopPublicationObserver();return window.newPublicationDisappeared;
  }),false,'the delayed old omission never replaced the authoritative newer result');
  assert.equal(await page.getByRole('heading',{name:row.name,exact:true}).count(),1);
  catalogMode='stale';await ownerSpa(publicWork);
  await page.getByText('Работа недоступна',{exact:true}).waitFor();
  catalogMode='failure';await ownerSpa(catalog);
  await page.getByRole('alert').filter({hasText:'Не удалось проверить публикацию студий.'}).waitFor();
  assert.equal(await page.getByRole('heading',{name:row.name,exact:true}).count(),0);
  catalogMode='current';await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
  await page.getByRole('heading',{name:row.name,exact:true}).waitFor();
  await ownerSpa(publicWork);await page.getByRole('heading',{name:'Система для Toyota',exact:true}).waitFor();
  // Prepare the original lost-reply/readback scenarios without issuing a local
  // event for the remote visibility change.
  await remoteControl.getByRole('button',{name:'Скрыть студию',exact:true}).click();
  await remoteControl.getByRole('button',{name:'Подтвердить скрытие',exact:true}).click();
  await remoteControl.getByRole('button',{name:'Показать студию',exact:true}).waitFor();
  await second.close();
  await page.goto(origin+cabinet);await show.waitFor(); // server-authoritative hidden state survives reload
  await show.click();mode='lost';await control.getByRole('button',{name:'Подтвердить показ'}).click();
  await hide.waitFor();assert.equal(await page.getByRole('link',{name:'Открыть публичную страницу'}).count(),1);assert.equal(writes.length,4);
  mode='unknown';readMode='error';await hide.click();await confirm.click();
  await control.getByRole('alert').filter({hasText:/Не удалось подтвердить/}).waitFor();assert.equal(await hide.count(),0);
  readMode='ok';await control.getByRole('button',{name:'Проверить видимость'}).click();await hide.waitFor();
  // A 200 receipt can still be incomplete. Never discard the cabinet's
  // portfolio or advance its shared revision on that response alone.
  await draft.fill('Черновик при неполной квитанции');
  const workTitle=page.getByRole('link',{name:'Предпросмотр: Система для Toyota',exact:true});
  await workTitle.waitFor();
  for(const payload of ['partial','empty','subset']){
   const count=writes.length;
   mode=payload;readMode='error';await hide.click();await confirm.click();
   const verify=control.getByRole('button',{name:'Проверить видимость'});
   await verify.or(show).waitFor();
   assert.equal(await workTitle.count(),1,payload+': 200 must not erase the existing portfolio');
   assert.equal(await verify.count(),1,payload+': 200 is not a confirmed visibility snapshot');
   assert.equal(await draft.inputValue(),'Черновик при неполной квитанции');
   assert.equal(writes.length,count+1);
   readMode='ok';await verify.click();await show.waitFor();
   assert.equal(await workTitle.count(),1);
   assert.equal(writes.length,count+1,'reconciling the incomplete receipt is only a fresh private read');
   mode='ok';await show.click();await control.getByRole('button',{name:'Подтвердить показ'}).click();await hide.waitFor();
   assert.equal(await workTitle.count(),1);
  }
  await draft.fill('Мой локальный черновик');
  mode='conflict';row={...row,description:'Другой автор менял описание',ownerHidden:true,ownerVisibilityVersion:row.ownerVisibilityVersion+1,isActive:false,revision:revision(103)};
  await hide.click();await confirm.click();await control.getByRole('alert').filter({hasText:/Кабинет изменился/}).waitFor();
  await control.getByText('Публикация недоступна',{exact:true}).waitFor();
  await control.getByText(/Ваше скрытие тоже сохранено/).waitFor();
  assert.equal(await hide.count()+await show.count(),0);assert.equal(writes.length,12);
  assert.equal(await draft.inputValue(),'Мой локальный черновик');
  await page.getByText(/Профиль обновили в другой вкладке/).waitFor();
  assert.equal(profileWrites.length,1,'visibility conflict must not write or clear the profile');
  assert.equal(await page.getByRole('button',{name:'Сохранить профиль',exact:true}).count(),0);
  // A second external edit after the notice still cannot be overwritten.
  row={...row,description:'Ещё одна правка в другой вкладке',revision:revision(104)};
  await page.getByRole('button',{name:'Сохранить мои правки профиля',exact:true}).click();
  await page.getByRole('alert').filter({hasText:/Кабинет изменился/}).last().waitFor();
  assert.equal(profileWrites.at(-1).revision,revision(103),'the explicit review only applies to the reported revision');
  assert.equal(await draft.inputValue(),'Мой локальный черновик');
  assert.equal(row.description,'Ещё одна правка в другой вкладке');
  const servicesField=page.getByRole('textbox',{name:'Услуги',exact:true});
  const saveProfile=page.getByRole('button',{name:'Сохранить мои правки профиля',exact:true});
  const profileSection=page.getByRole('form',{name:'Профиль студии',exact:true});
  assert.equal(await saveProfile.isEnabled(),true,'409 allows explicit review without reloading');
  await profileSection.getByText('Текущий профиль на сервере',{exact:true}).click();
  await profileSection.getByText('О студии: Ещё одна правка в другой вкладке',{exact:true}).waitFor();
  if(process.env.USD_VISIBILITY_PROOF_DIR){await profileSection.screenshot({path:join(process.env.USD_VISIBILITY_PROOF_DIR,engine+'-profile-review-'+width+'.png')})}
  row={...row,profile:{...row.profile,services:['Новая услуга из другой вкладки']},revision:revision(105)};
  const count=profileWrites.length;await saveProfile.click();
  await profileSection.getByRole('alert').filter({hasText:/Кабинет изменился/}).waitFor();
  assert.equal(profileWrites.length,count+1,'409 sends only one PATCH before asking for review');
  assert.equal(await draft.inputValue(),'Мой локальный черновик');
  assert.equal(await servicesField.inputValue(),'Новая услуга из другой вкладки','untouched services follow the latest server value');
  assert.equal(await workTitle.count(),1);
  await saveProfile.click();await profileSection.getByRole('status').filter({hasText:'Профиль студии сохранён.'}).waitFor();
  assert.equal(row.description,'Мой локальный черновик');
  assert.deepEqual(row.profile.services,['Новая услуга из другой вкладки']);
  const allTitles=await portfolio.getByRole('list',{name:'Работы по порядку'}).locator('.usd-studio-cabinet-preview span').allTextContents();
  assert.deepEqual(allTitles,[secondWork.title,'Система для Toyota',archived.title]);
  await draft.fill('Сохранить при неполном ответе');
  profileMode='partial';readMode='error';const partialWrites=profileWrites.length, beforeReads=profileReads;
  await profileSection.getByRole('button',{name:'Сохранить профиль',exact:true}).click();
  const verifyProfile=profileSection.getByRole('button',{name:'Проверить сохранение профиля',exact:true});
  await verifyProfile.waitFor();assert.equal(await draft.inputValue(),'Сохранить при неполном ответе');
  assert.deepEqual(await portfolio.getByRole('list',{name:'Работы по порядку'}).locator('.usd-studio-cabinet-preview span').allTextContents(),allTitles,'incomplete receipt cannot hide existing works');
  assert.equal(profileReads,beforeReads+1);assert.equal(profileWrites.length,partialWrites+1);
  readMode='ok';await verifyProfile.click();await profileSection.getByRole('status').filter({hasText:'Профиль студии сохранён.'}).waitFor();
  assert.equal(profileWrites.length,partialWrites+1,'reconciliation never repeats the PATCH');
  assert.deepEqual(await portfolio.getByRole('list',{name:'Работы по порядку'}).locator('.usd-studio-cabinet-preview span').allTextContents(),allTitles);
  await draft.fill('Сохранить при потерянном ответе');profileMode='lost';const lostWrites=profileWrites.length;
  await profileSection.getByRole('button',{name:'Сохранить профиль',exact:true}).click();
  await profileSection.getByRole('status').filter({hasText:'Профиль студии сохранён.'}).waitFor();
  assert.equal(row.description,'Сохранить при потерянном ответе');assert.equal(profileWrites.length,lostWrites+1);
  await draft.fill('Сохранить, даже если изменились нетронутые услуги');profileMode='lost-untouched';const independentWrites=profileWrites.length;
  await profileSection.getByRole('button',{name:'Сохранить профиль',exact:true}).click();
  await profileSection.getByRole('status').filter({hasText:'Профиль студии сохранён.'}).waitFor();
  assert.equal(await servicesField.inputValue(),'После записи другой автор изменил услуги');assert.equal(profileWrites.length,independentWrites+1);
  assert.equal(await profileSection.getByRole('button',{name:'Сохранить профиль',exact:true}).isDisabled(),true);
  await draft.fill('Локальные правки, от которых откажусь');row={...row,description:'Серверная версия',revision:revision(2000)};profileMode='ok';
  await profileSection.getByRole('button',{name:'Сохранить профиль',exact:true}).click();
  await profileSection.getByRole('alert').filter({hasText:/Кабинет изменился/}).waitFor();
  await profileSection.getByText('Текущий профиль на сервере',{exact:true}).click();
  await profileSection.getByRole('button',{name:'Открыть текущий профиль',exact:true}).click();
  assert.equal(await draft.inputValue(),'Серверная версия');
  assert.equal(await profileSection.getByRole('button',{name:'Сохранить профиль',exact:true}).isDisabled(),true);
  row={...row,isActive:true,canManageStudioVisibility:false};const beforeReload=await documentIdentity(page);await page.reload();assert.notEqual(await documentIdentity(page),beforeReload,'explicit reload must replace the document sentinel');
  await page.getByText(/Карточка скрыта в кабинете/).waitFor();
  assert.equal(await control.count(),0,'writer off must not offer a control');
  assert.equal(await page.getByRole('link',{name:'Открыть публичную страницу'}).count(),0);
  // In the same browser document, expire the first private session through a
  // real 401/refresh failure, then use the real login UI as another account.
  // The previous account's mounted photo, work, draft and editor must disappear.
  row={...row,name:'Первая приватная студия',description:'Приватный профиль первого владельца',canManageStudioLogo:true,
   profile:{...row.profile,logoPhotoId:logoId,works:[{...row.profile.works[0],title:'Приватная работа первого владельца'}]}};
  await page.goto(origin+cabinet);
  const privateHeading=page.getByRole('heading',{name:row.name,exact:true});await privateHeading.waitFor();
  const privateLogo=page.getByRole('img',{name:'Текущий логотип студии',exact:true});await privateLogo.waitFor();
  const blob=await privateLogo.getAttribute('src');assert.ok(blob?.startsWith('blob:'));
  await page.waitForFunction(()=>Array.from(document.images).some(img=>img.alt==='Текущий логотип студии'&&img.complete&&img.naturalWidth>0));
  await page.getByRole('link',{name:'Предпросмотр: Приватная работа первого владельца',exact:true}).waitFor();
  await draft.fill('Неотправленный текст первого владельца');sessionIdentity='guest';
  await page.getByRole('button',{name:'Сохранить профиль',exact:true}).click();
  await page.getByRole('link',{name:'Войти в USD',exact:true}).waitFor();
  assert.equal(await privateHeading.count(),0);assert.equal(await privateLogo.count(),0);
  assert.equal(await page.getByText('Приватная работа первого владельца',{exact:true}).count(),0);
  assert.equal(await page.evaluate(async url=>{try{await fetch(url);return true}catch{return false}},blob),false,'private media Blob is revoked when the session expires');
  await page.evaluate(()=>{window.previousStudioVisible=false;const watch=()=>{if(/Первая приватная студия|Приватная работа первого владельца|Неотправленный текст первого владельца/.test(document.body.innerText)||document.querySelector('img[alt="Текущий логотип студии"]')||Array.from(document.querySelectorAll('textarea,input')).some(el=>el.value.includes('первого владельца')))window.previousStudioVisible=true};new MutationObserver(watch).observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});watch()});
  const documentBeforeLogin=await documentIdentity(page);
  await page.getByRole('link',{name:'Войти в USD',exact:true}).click();
  await page.getByLabel('Email',{exact:true}).fill(other.email);
  await page.getByLabel('Пароль',{exact:true}).fill('synthetic-password');
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  await page.getByRole('heading',{name:'Вторая приватная студия',exact:true}).waitFor();
  assert.equal(await draft.inputValue(),'Профиль второго владельца');
  assert.equal(await documentIdentity(page),documentBeforeLogin,'account changes without reloading the document');
  assert.equal(await page.evaluate(()=>window.previousStudioVisible),false,'previous private cabinet, draft and media never reappear after changing account');
  console.log(engine,width,'owner hide/show; preview draft survives order/archive; stale-write guard; profile conflict preserves text and latest untouched services; incomplete/lost profile receipt verified without repeating a mutation; warm owner→expired→other account discards private data and revokes authenticated media; independent warm guest fails closed; remote restore wins over hide only with a newer version; late response and errors cannot revive a cached row; admin precedence; writer OFF');
  await context.close();
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}

// Reuse the same browser job/tooling rather than adding another full build.
// The focused components additionally test both identity rows, long names,
// private/absent profiles and refresh during the unchanged studio route.
execFileSync(process.execPath,['test/studio-people.browser.mjs'],{cwd:resolve('frontend'),stdio:'inherit',
 env:{...process.env,...(process.env.USD_VISIBILITY_PROOF_DIR?{USD_QA_SHOTS:resolve(process.env.USD_VISIBILITY_PROOF_DIR,'people')}:{})}});
