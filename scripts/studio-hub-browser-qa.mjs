import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const engine=process.env.USD_BROWSER_ENGINE||'chromium';
const {[engine]:browserType}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.USD_STUDIO_HUB_DIST||'frontend/dist');
const shots=process.env.USD_QA_SHOTS;
if(shots)await mkdir(shots,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);
  if(!path.startsWith(dist+sep)&&path!==dist){res.writeHead(403).end();return}
  const ext=extname(path)||'.html',data=await readFile(extname(path)?path:resolve(dist,'index.html'));
  res.writeHead(200,{'Content-Type':types[ext]||'application/octet-stream'}).end(data);
 }catch{res.writeHead(404).end()}
});
const id='studio-bca94023-dbe4-433f-82cb-40a02cb367a1';
const title='Шумоизоляция дверей и настройка фронта',workId='00b8a947-550c-4c78-a8b8-8ee780ff2ee2';
const photo='fa999888-2222-4222-8222-000000000001',fixture=await readFile(new URL('./qa-fixtures/garage-speaker.png',import.meta.url));
// By default use the checked-in QA illustration. A local QA-only photo
// may be supplied for an additional visual pass; never seed public records.
const installationFixture=process.env.USD_STUDIO_QA_WORK_PHOTO?await readFile(process.env.USD_STUDIO_QA_WORK_PHOTO):fixture;
const cabinetPhoto='fa999888-2222-4222-8222-000000000003';
const logoFixture=await readFile(new URL('./qa-fixtures/studio-mark.png',import.meta.url));
const portraitFixture=await readFile(new URL('./qa-fixtures/studio-portrait.png',import.meta.url));
const logoId='ba999888-2222-4222-8222-000000000001',replacementId='ba999888-2222-4222-8222-000000000002';
const projectUrl='https://example.test/project',portfolioUrl='https://example.test/portfolio';
const rareService='Калибровка тыла';
const work={id:workId,title,description:'Обработали двери в два слоя и установили акустику в штатные места.',url:projectUrl,photos:[{id:photo,caption:'Фронт после настройки'}]};
const profile={city:'Тюмень',verifiedOn:'2026-12-16',contactUrl:'https://example.test/studio',portfolioUrl};
const variant=(id,name,city,services,works=[])=>({id,name,description:'Настраиваем автомобильный звук.',tier:'STUDIO',studioPlacement:'USD_PRO',isActive:true,isPublished:true,studioProfile:{...profile,city,services,works}});
const rows=[
 variant(id,'Контур','Тюмень',['Установка автозвука','Шумоизоляция','Настройка DSP','Измерение АЧХ',rareService],[work]),
 variant('studio-aba94023-dbe4-433f-82cb-40a02cb367a1','Мастерская низких частот','Екатеринбург',['Сабвуферные короба','Шумоизоляция','Установка усилителей']),
 variant('studio-cba94023-dbe4-433f-82cb-40a02cb367a1','Точная настройка','Краснодар',['Настройка DSP','Измерение АЧХ'],[{id:workId,title:'Сабвуферный модуль в багажнике',photos:[{id:cabinetPhoto}]}]),
 variant('studio-dba94023-dbe4-433f-82cb-40a02cb367a1','Фронт Лаб','Тюмень',['Акустические подиумы','Диагностика']),
];
rows[0].studioProfile.logoPhotoId=logoId;
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port,catalogue='/usd-pro?view=studios';
// A full document navigation must not cancel an in-flight fixture response.
// Wait on the isolated fixture, not arbitrary sleep or engine-specific errors.
async function revisit(page,url){
 await page.waitForLoadState('networkidle');
 return url&&url!==page.url()?page.goto(url):page.reload();
}
const faults=[];
let browser;
try{
 browser=await browserType.launch(getBrowserLaunchOptions());
 for(const width of getCandidateQaOptions().widths){
  const mobile=width<=740,height=width===320?668:mobile?780:960;
  const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'});
  const check=(name,ok,details)=>{if(!ok)faults.push(JSON.stringify({engine,width,name,details}));};
  let signedInOwner=false,activeRows=rows,failPhoto=false,failCatalogue=false,gate;
  let revision=1,uploads=0,patches=0,activeLogo=logoId,mode='ok',portraitMode=false,ownerName=rows[0].name,publicWorkRequests=0;
  const rev=()=>revision.toString(16).padStart(64,'0');
  const current=()=>({...rows[0],name:ownerName,profile:{...rows[0].studioProfile,logoPhotoId:activeLogo??undefined},revision:rev(),
   canComposeStudioWork:true,canManageStudioLogo:true,canManageStudioVisibility:true,ownerHidden:false,ownerVisibilityVersion:0,archivedWorks:[]});
  const owner={id:'fixture-studio-owner',email:'studio-owner@example.test',role:'PARTICIPANT',participantId:'fixture-participant'};
  try{
   await context.route('**/*',async r=>{
    const url=new URL(r.request().url()),path=url.pathname;
    if(url.origin===base)return r.continue();
    if(!isCandidateApiRequest(url))return r.abort();
    const cors={'access-control-allow-origin':base,'access-control-allow-credentials':'true','cache-control':'no-store','vary':'origin'};
    const reply=options=>r.fulfill({...options,headers:{...cors,...options.headers}});
    if(r.request().method()==='OPTIONS')return reply({status:204,headers:{
     'access-control-allow-methods':'GET,POST,PATCH,OPTIONS',
     'access-control-allow-headers':r.request().headers()['access-control-request-headers']||'content-type,authorization'}});

    if(path==='/auth/refresh')return signedInOwner?reply({json:{accessToken:'studio-keyboard-qa-only',user:owner}}):reply({status:401,json:{}});
    if(path==='/auth/me')return signedInOwner?reply({json:owner}):reply({status:401,json:{}});
    if(path==='/studio-applications/me')return reply({json:width===390?{}:{items:[]}});
    if(path==='/studio-applications/me/cabinet')return reply({json:{items:signedInOwner?[current()]:[]}});
    if(path==='/studio-applications/me/cabinet/'+id+'/logo'){
     if(!signedInOwner)return reply({status:403,json:{}});
     if(r.request().method()==='POST'){uploads++;check('upload sends multipart',r.request().headers()['content-type'].startsWith('multipart/form-data;'));return reply({json:{id:replacementId}})}
     if(r.request().method()==='PATCH'){
      const input=r.request().postDataJSON();patches++;check('intent contains only identity and revision',Object.keys(input).sort().join(',')==='logoPhotoId,revision');
      if(mode==='conflict'||input.revision!==rev()){mode='ok';revision++;return reply({status:409,json:{}})}
      activeLogo=input.logoPhotoId;revision++;
      if(mode==='lost'){mode='ok';return r.abort('failed')}
      return reply({json:current()});
     }
    }
    if(path.endsWith('/photos/'+logoId)||path.endsWith('/photos/'+replacementId)){
     if(path.includes('/me/cabinet/')&&!signedInOwner)return reply({status:401,json:{}});
     return reply({contentType:'image/png',body:logoFixture});
    }
    if(path==='/studio-discussions/studios/'+id+'/works/'+workId+'/discussion')return reply({json:{enabled:true,items:[],hasMore:false,likes:0}});
    if(path==='/site-settings/public'){
     if(gate)await gate;
     return failCatalogue?reply({status:503,json:{}}):reply({json:{settings:{features:{usdPro:true},homepage:{blocks:[]},branding:{},partners:activeRows,legal:{}}}});
    }
    if(path.endsWith('/photos/'+cabinetPhoto))return reply({contentType:'image/png',body:portraitFixture});
    if(path.endsWith('/photos/'+photo)){publicWorkRequests++;return failPhoto?reply({status:404,headers:{'Cache-Control':'no-store'}}):reply({contentType:portraitMode||!process.env.USD_STUDIO_QA_WORK_PHOTO?'image/png':'image/webp',body:portraitMode?portraitFixture:installationFixture});}
    return reply({json:[]});
   });
   const page=await context.newPage();page.setDefaultTimeout(7500);
   page.on('pageerror',error=>faults.push(String(error)));
   const capture=async (label,screen=page)=>{
    if(!shots||(![390,1440].includes(width)&&!['catalogue','one-studio'].includes(label)&&!(width===320&&label.startsWith('long-portrait'))))return;
    await screen.evaluate(()=>document.fonts.ready);
    await screen.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await screen.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await screen.mouse.move(0,0);
    await screen.screenshot({path:resolve(shots,engine+'-'+label+'-'+width+'.png')});
   };
   const fit=()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1);
   const countLocator=(area,n)=>area.getByRole('status',{name:''}).filter({hasText:'Найдено: '+n});
   async function searchWithKeyboard(screen,area,phrase,count){
    const search=area.getByRole('searchbox',{name:'Название или услуга'});
    await search.fill(phrase);await search.press('Enter');
    await screen.waitForURL(url=>url.searchParams.get('q')===phrase);
    const status=countLocator(area,count);await status.waitFor();
    await screen.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    return status;
   }
   async function checkTabDestination(screen,expected,label){
    await screen.keyboard.press('Tab');
    const focused=await expected.evaluate(el=>document.activeElement===el);
    const current=await screen.evaluate(()=>document.activeElement?.textContent?.trim().slice(0,100));
    check(label,focused,current);
    return focused;
   }
   async function testEmpty(screen,area,label){
    const status=await searchWithKeyboard(screen,area,'Нет совпадений USD',0);
    if(label==='guest')await capture('empty',screen);
    check(label+' zero-result status receives focus',await status.evaluate(el=>document.activeElement===el));
    check(label+' has no false result links',await area.getByRole('link',{name:/Открыть карточку/}).count()===0);
    const reset=area.getByRole('link',{name:'Показать все студии',exact:true});
    const focused=await checkTabDestination(screen,reset,label+' next Tab offers to show all studios');
    if(focused)await screen.keyboard.press('Enter');
    else await reset.click();
    await countLocator(area,4).waitFor();
    check(label+' reset restores all studios',await area.getByRole('link',{name:/Открыть карточку/}).count()===4);
   }
   await page.goto(base+catalogue);
   const area=page.getByRole('region',{name:'Каталог студий автозвука'});
   const first=area.getByRole('article').filter({has:page.getByRole('heading',{name:'Контур',exact:true})});
   const plain=area.getByRole('article').filter({has:page.getByRole('heading',{name:'Мастерская низких частот',exact:true})});
   const open=first.getByRole('link',{name:/Открыть карточку/});await open.waitFor();
   const consent=page.getByRole('button',{name:'Только необходимые',exact:true});if(await consent.isVisible())await consent.click();
   await page.evaluate(()=>document.fonts.ready);
   const g=await first.evaluate(el=>{
    const rect=n=>n.getBoundingClientRect();
    const h=rect(el.querySelector('h2,h3')),a=rect(el.querySelector('.studio-feature-title')),nav=document.querySelector('.u-mobile-dock');
    return {headingBottom:h.bottom,actionBottom:a.bottom,actionX:a.left,actionH:a.height,fold:nav&&getComputedStyle(nav).display!=='none'?rect(nav).top:innerHeight};
   });
   const p=await plain.evaluate(el=>({height:el.getBoundingClientRect().height,actionX:el.querySelector('a').getBoundingClientRect().left,images:el.querySelectorAll('img').length}));
   if(shots&&[390,1440].includes(width))console.log(JSON.stringify({engine,width,...g,plain:p}));
   check('the first studio name and its 44px action appear before the viewport/dock',g.headingBottom<g.fold&&g.actionBottom<=g.fold-8&&g.actionH>=44,g);
   check('photo-less workshop is a compact identity card with no fake photo',p.images===0&&p.height<=260,p);
   const identity=await first.locator('img.studio-public-logo').evaluate(async img=>{
    await img.decode();const box=img.getBoundingClientRect();
    return {width:box.width,height:box.height,link:img.closest('article').querySelectorAll('a').length,fit:getComputedStyle(img).objectFit};
   });
   check('studio logo is square and contained',identity.width>=64&&Math.abs(identity.width-identity.height)<1&&identity.fit==='contain',identity);
   check('card has a single keyboard destination',identity.link===1,identity);
   check('catalogue never requests article photos',publicWorkRequests===0,publicWorkRequests);
   check('all peer studios use identity-only cards',await area.locator('.studio-identity-media,figcaption,.studio-feature-work').count()===0);
   const gridRows=await area.locator('.studio-hub-feature').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return {top:r.top,height:r.height}}));
   const firstRow=gridRows.filter(x=>Math.abs(x.top-gridRows[0].top)<2);
   const peers=width>=730?gridRows:firstRow;
   check('peer studios in desktop/tablet grid have consistent heights',Math.max(...peers.map(x=>x.height))-Math.min(...peers.map(x=>x.height))<2,gridRows);
   const aligned=await area.getByRole('search').evaluate(form=>{
    const f=form.querySelector('input').getBoundingClientRect(),c=form.querySelector('select').getBoundingClientRect();
    return Math.max(Math.abs(f.top-c.top),Math.abs(f.height-c.height))<=1&&f.height>=44;
   });
   check('search and city controls have aligned accessible targets',aligned);
   const defaultCity=await area.getByRole('combobox',{name:'Город'}).evaluate(el=>{
    const css=getComputedStyle(el),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    ctx.font=css.font;
    return {text:ctx.measureText(el.selectedOptions[0].textContent).width,available:el.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)};
   });
   check('default city label fits including narrow native select inset',defaultCity.text+(width<=360?16:0)<=defaultCity.available,defaultCity);
   check('directory does not overflow',await fit());
   check('catalogue contains the clear studio action, not article attribution',await first.getByText('Открыть студию',{exact:true}).isVisible()&&await first.getByText(title,{exact:true}).count()===0);
   const widths=await area.locator('.studio-hub-list > li').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().width));
   check('catalogue keeps peer studios on the same grid',Math.max(...widths)-Math.min(...widths)<2,widths);
   await capture('catalogue');
   const search=area.getByRole('searchbox',{name:'Название или услуга'});
   await search.fill('  КАЛИБРОВКА ТЫЛА  ');await search.press('Enter');
   await page.waitForURL(/q=/);
   const count=area.getByRole('status',{name:''}).filter({hasText:'Найдено: 1'});await count.waitFor();
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   check('Enter focuses the results count',await count.evaluate(el=>document.activeElement===el));
   check('fifth and otherwise hidden matched service is shown in its row',await first.getByText(rareService,{exact:true}).isVisible());
   const historyLength=await page.evaluate(()=>history.length);
   await search.press('Enter');
   check('Enter on the same query focuses the result without a duplicate history entry',await count.evaluate((el,len)=>document.activeElement===el&&history.length===len,historyLength));
   await capture('matched');
   const guestFocused=await checkTabDestination(page,open,'guest next Tab visits first matched studio');
   if(guestFocused)await page.keyboard.press('Enter');
   else await open.click();
   const studio=page.getByRole('article',{name:'Карточка студии'});
   const internal=studio.getByRole('link',{name:/К примерам работ/}),external=studio.getByRole('link',{name:/Портфолио на другом сайте/});
   await studio.waitFor();await capture('profile');
   check('own portfolio vs external studio portfolio are named separately',await internal.count()===1&&await external.count()===1&&await external.getAttribute('href')===portfolioUrl&&await external.getAttribute('target')==='_blank');
   if(await internal.count()){
    await internal.click();
    check('the jump points to and focuses the local work examples',await page.evaluate(()=>document.activeElement?.id==='studio-portfolio'));
   }
   await studio.getByRole('link',{name:'Открыть работу: '+title,exact:true}).click();
   await page.waitForURL(base+'/usd-pro/'+id+'/works/'+workId);
   const article=page.getByRole('article',{name:'Работа студии: '+title});
   const header=article.locator(':scope > header');await header.getByRole('heading',{name:title,level:1}).waitFor();
   const byline=header.getByRole('link',{name:'Контур',exact:true});
   const domainLink=article.getByRole('link',{name:/Проект на другом сайте/});
   check('public work author is discoverable in the header',await byline.count()===1&&/studio=/.test(await byline.getAttribute('href')));
   check('external project link stays distinct and on the same destination',await domainLink.count()===1&&await domainLink.getAttribute('href')===projectUrl&&await domainLink.getAttribute('target')==='_blank');
   // The discussion mounts lazily; its explicitly settled UI is stronger than
   // a page-level networkidle event from before that SPA transition.
   const guestDiscussion=page.getByRole('region',{name:'Обсуждение'});
   await guestDiscussion.getByText('Комментариев пока нет.',{exact:true}).waitFor();
   check('guest can sign in but cannot compose a comment',await guestDiscussion.getByRole('link',{name:/Войти и оценить/}).isVisible()
     &&await guestDiscussion.getByRole('form',{name:'Новый комментарий'}).count()===0);
   check('reader does not overflow',await fit());
   await capture('reader');
   await revisit(page,base+catalogue);await countLocator(area,4).waitFor();
   await testEmpty(page,area,'guest');
   signedInOwner=true;
   const ownerPage=await context.newPage();ownerPage.setDefaultTimeout(7500);
   ownerPage.on('pageerror',error=>faults.push(String(error)));
   await ownerPage.goto(base+catalogue);
   const ownerArea=ownerPage.getByRole('region',{name:'Каталог студий автозвука'});
   const cabinet=ownerArea.getByRole('link',{name:'Кабинет студии',exact:true});
   await cabinet.waitFor();
   check('the owner has one directory action leading straight to the cabinet',await ownerArea.getByRole('link',{name:'Добавить студию',exact:true}).count()===0);
   check('cabinet access needs no scroll even when more studios follow',await cabinet.evaluate(el=>el.getBoundingClientRect().bottom<innerHeight-60));
   const ownerStatus=await searchWithKeyboard(ownerPage,ownerArea,rareService,1);
   await cabinet.waitFor();
   check('owner matched-result status receives focus',await ownerStatus.evaluate(el=>document.activeElement===el));
   const ownerOpen=ownerArea.getByRole('link',{name:'Открыть карточку: Контур',exact:true});
   await checkTabDestination(ownerPage,ownerOpen,'owner next Tab visits first matched studio, not cabinet or apply');
   await testEmpty(ownerPage,ownerArea,'owner');
   await cabinet.click();const room=ownerPage.getByRole('region',{name:'Кабинет студии'});
   await room.getByRole('heading',{name:'Контур',exact:true}).waitFor();
   check('the owner can start a portfolio work, not a separate article',await room.getByRole('link',{name:'Добавить работу',exact:true}).isVisible());
   await capture('cabinet',ownerPage);
   const addAnother=room.getByRole('link',{name:'Добавить ещё студию'});
   check('additional workshops have a real application route',/apply=1/.test(await addAnother.getAttribute('href')));
   if(width===390||width===1440){
    const panel=room.getByRole('region',{name:'Логотип студии'});
    const upload=panel.getByLabel('Файл логотипа');
    const save=panel.getByRole('button',{name:'Сохранить логотип',exact:true});
    const beforeDraft='Несохранённое описание студии';
    await room.locator('form.usd-studio-cabinet-profile textarea').fill(beforeDraft);
    await upload.setInputFiles({name:'mark.png',mimeType:'image/png',buffer:logoFixture});
    await panel.getByAltText('Новый логотип, ещё не сохранён').evaluate(img=>img.decode());
    check('selecting a logo previews locally without publishing it',uploads===0&&patches===0);
    mode='conflict';await save.click();await panel.getByRole('alert').filter({hasText:'На сервере другой логотип'}).waitFor();
    check('conflict does not automatically overwrite the logo',uploads===1&&patches===1&&activeLogo===logoId);
    mode='lost';await save.click();await panel.getByRole('status').filter({hasText:'Логотип сохранён.'}).waitFor();
    check('fresh receipt confirms the saved logo without duplicate upload or write',uploads===1&&patches===2&&activeLogo===replacementId);
    check('logo revision preserves unsaved owner text',await room.locator('form.usd-studio-cabinet-profile textarea').inputValue()===beforeDraft);
    await panel.getByRole('button',{name:'Снять логотип'}).click();await panel.getByRole('button',{name:'Отмена',exact:true}).click();
    check('cancel never removes the logo',patches===2&&activeLogo===replacementId);
    await panel.getByRole('button',{name:'Снять логотип'}).click();await save.click();
    await panel.getByRole('status').filter({hasText:'Логотип снят.'}).waitFor();
    check('removing the logo affects no work or image',activeLogo===null&&patches===3&&await room.getByRole('link',{name:'Предпросмотр: '+title}).count()===1);
    await room.locator('form.usd-studio-cabinet-profile textarea').fill(rows[0].description);
    await addAnother.click();await ownerPage.getByRole('heading',{name:'Добавить студию в каталог'}).waitFor();
    if(width===390)await ownerPage.getByRole('alert').filter({hasText:'Заявки не загрузились.'}).waitFor();
    await capture('application',ownerPage);
   }
   await ownerPage.waitForLoadState('networkidle');await ownerPage.close();
   activeRows=[rows[0]];await revisit(page,base+catalogue);await countLocator(area,1).waitFor();
   await first.locator('img.studio-public-logo').evaluate(img=>img.decode());
   await capture('one-studio');
   const action=area.getByRole('link',{name:'Кабинет студии',exact:true});
   const reachable=await action.evaluate(el=>{const b=el.getBoundingClientRect();
    return b.bottom<innerHeight-60&&el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));});
   check('studio action is reachable above the fixed dock without scrolling',reachable);
   check('only studio identity displayed in catalogue, not work imagery',await first.locator('img.studio-public-logo').count()===1&&await first.locator('.studio-identity-media,figcaption').count()===0);
   failPhoto=true;const requestsBefore=publicWorkRequests;await revisit(page);await open.waitFor();
   check('broken work photo cannot affect catalogue or cause a work download',await open.isVisible()&&await first.locator('.studio-identity-media,figcaption').count()===0&&publicWorkRequests===requestsBefore);
   activeRows=[{...rows[0],studioProfile:{...rows[0].studioProfile,logoPhotoId:undefined},photoUrl:'https://api.usd-russia.ru/studio-applications/public/'+id+'/mark.png'}];
   await page.route('**/mark.png',route=>route.fulfill({contentType:'image/png',body:fixture}));
   await revisit(page);await first.locator('.studio-public-logo').evaluate(img=>img.decode());
   check('published emblem is not cut off like a work photo',await first.locator('.studio-public-logo').evaluate(img=>getComputedStyle(img).objectFit==='contain'));
   if([320,390,1440].includes(width)){
    portraitMode=true;failPhoto=false;activeLogo=logoId;
    ownerName='Студия установки и настройки автомобильного звука «Северная мастерская»';
    activeRows=[{...rows[0],name:ownerName},rows[1]];
    await revisit(page,base+catalogue);await countLocator(area,2).waitFor();
    const featured=area.getByRole('article').filter({has:page.getByRole('heading',{name:ownerName,exact:true})});
    const mark=featured.locator('img.studio-public-logo');await mark.evaluate(img=>img.decode());
    check('transparent logo stays contained, no article preview in directory',await mark.evaluate(img=>getComputedStyle(img).objectFit==='contain'&&img.naturalWidth>img.naturalHeight)&&await featured.locator('.studio-identity-media,figcaption').count()===0);
    check('long name and plain photo-less neighbour fit catalogue',await fit()&&await plain.locator('img').count()===0);
    await capture('long-portrait-catalogue');
    await featured.getByRole('link').click();await studio.getByRole('heading',{name:ownerName,exact:true}).waitFor();await studio.locator('.studio-public-logo').evaluate(img=>img.decode());
    const portrait=studio.locator('.usd-studio-work-cover[data-contain] img');await portrait.evaluate(img=>img.decode());
    const measured=await portrait.evaluate(img=>[img.naturalWidth,img.naturalHeight,getComputedStyle(img).objectFit]);
    check('portrait work survives whole inside profile only',measured[0]<measured[1]&&measured[2]==='contain',measured);
    check('profile has one contained mark, no distortion, no overflow',await studio.locator('.studio-public-logo').count()===1&&await fit());
    await capture('long-portrait-profile');
    await studio.getByRole('link',{name:'Все студии автозвука'}).click();await area.getByRole('link',{name:'Кабинет студии',exact:true}).click();
    const owners=page.getByRole('region',{name:'Кабинет студии'});
    await owners.getByRole('heading',{name:ownerName,exact:true}).waitFor();await owners.getByAltText('Текущий логотип студии').evaluate(img=>img.decode());
    check('long name and private logo fit owner cabinet',await fit());await capture('long-portrait-cabinet');
    ownerName=rows[0].name;portraitMode=false;
   }
   activeRows=[];await revisit(page,base+catalogue);await area.getByRole('heading',{name:'Проверенные карточки ещё не опубликованы'}).waitFor();
   check('empty directory invents neither listings nor stock photos',await area.getByRole('article').count()===0&&await area.locator('img').count()===0);
   await capture('unpublished');
   if(width===390||width===1440){
    failCatalogue=true;await revisit(page);
    const error=page.getByRole('alert').filter({hasText:'Не удалось проверить публикацию студий.'});
    await error.waitFor();check('a failed authoritative read is not an empty directory',await area.count()===0);
    await capture('error');
    let release;gate=new Promise(resolve=>{release=resolve});failCatalogue=false;activeRows=rows;
    try{
     await error.getByRole('button',{name:'Повторить загрузку'}).click();
     await page.getByRole('status',{name:'Проверяем публикацию студий'}).waitFor();
     check('pending publication never displays previous results',await area.count()===0);
     await capture('pending');
    }finally{release();gate=undefined;}
    await countLocator(area,4).waitFor();
   }
   await page.waitForLoadState('networkidle');
  }finally{await context.close()}
 }
 assert.deepEqual(faults,[]);
 console.log(engine+': reader-first catalogue, focus, matched services and work attribution passed at '+getCandidateQaOptions().widths.join(','));
}finally{await browser?.close();await new Promise(r=>server.close(r))}
