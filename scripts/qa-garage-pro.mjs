import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const engine=process.env.USD_BROWSER_ENGINE||'chromium';
const { [engine]: browserType }=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const output=path.resolve('candidate-browser-qa/garage-pro');
await mkdir(output,{recursive:true});
const dist=path.resolve('frontend/dist');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  const file=path.resolve(dist,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(dist+path.sep))throw Error();
  const data=await readFile(file).catch(()=>readFile(path.join(dist,'index.html')));
  const contentType=types[path.extname(file)]??'text/html';
  res.writeHead(200,{'Content-Type':contentType});res.end(data);
 }catch{res.writeHead(404).end()}
});
const studio={id:'fixture-studio',studioPlacement:'USD_PRO',name:'Аудиостудия «Точный настрой»',tier:'STUDIO',isActive:true,isPublished:true,
 description:'Установка и настройка систем для повседнева. Измеряем результат и подбираем детали под вашу машину.',
 studioProfile:{city:'Тюмень',verifiedOn:'2026-12-11',services:['Установка', 'Настройка'],contactUrl:'https://example.invalid/studio/contact',portfolioUrl:'https://example.invalid/studio/portfolio'}};
const secondStudio={...studio,id:'fixture-city',name:'Южная студия',studioProfile:{...studio.studioProfile,city:'Краснодар'}};
const partner={id:'fixture-partner',name:'Партнёрская студия «Калибр»',tier:'STUDIO',isActive:true,isPublished:true};
const legacyBoth={...secondStudio,id:'fixture-legacy-studio',name:'Старая студия-партнёр',studioPlacement:undefined};
const hiddenStudio={...studio,id:'fixture-draft',name:'Черновик студии',isPublished:false};
const hiddenContact='https://example.invalid/private-draft';
hiddenStudio.studioProfile={...studio.studioProfile,contactUrl:hiddenContact};
const person={id:'fixture-person',lastName:'Тестовый',firstName:'Автор'};
const car={id:'fixture-car',brand:'Lada',model:'Vesta',participant:person,configurations:[]};
const title='Как мы собрали новый короб';
const photo={kind:'image',assetId:'garage-journal-fixture',alt:'Схема сборки',caption:'Готовый короб'};
const story={id:'fixture-post',title,publishedAt:'2026-12-11T12:00:00Z',description:'Доработка повседневной системы.',car,cover:photo};
const pageData=items=>({enabled:true,items,hasMore:false});
const studioPng=await readFile(new URL('./qa-fixtures/garage-speaker.png',import.meta.url));
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect fill="#1e293b" width="100%" height="100%"/><rect fill="#dc254c" x="30" y="270" width="580" height="20"/><text fill="white" x="30" y="120" font-size="48">USD · GARAGE</text></svg>';
const portrait='<svg xmlns="http://www.w3.org/2000/svg" width="946" height="2048"><rect fill="#172331" width="100%" height="100%"/><rect fill="#db264a" x="32" y="32" width="882" height="100"/><rect fill="#db264a" x="32" y="1916" width="882" height="100"/><text fill="white" x="60" y="400" font-size="70">USD · GARAGE</text></svg>';
const browser=await browserType.launch(getBrowserLaunchOptions());
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const baseline=process.env.USD_GARAGE_PRO_BASELINE==='1';
try{
 for(const width of getCandidateQaOptions().widths){
  const context=await browser.newContext({viewport:{width,height:960},serviceWorkers:'block',reducedMotion:'reduce'});
  let enabled=true,articleStatus=503,feedStatus=200,cmsStatus=200,longDirectory=false,role=null;
  const writes=[];
  const uploaded=[];let uploadAttempts=0,publicationAtUploads=0;
  const requestId='studio-request',partnerId='approved-studio';
  let studioWorkflow=false,application=null,approvedCard=null,editedPartner=partner,revision=1,queueClosed=false,failOpening=false;
  const settings=()=>({partners:approvedCard?[studio,approvedCard,editedPartner]:[studio,editedPartner],_partnersRevision:String(revision),featureControls:{usdPro:enabled}});
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   const target=url.pathname,method=route.request().method();
   const user={id:'fixture-user',email:'studio@example.test',role,participantId:role==='PARTICIPANT'?'fixture-person':null};
   if(studioWorkflow&&target==='/auth/refresh')return role?route.fulfill({json:{accessToken:'studio-qa-only',user}}):route.fulfill({status:401,json:{message:'Anonymous fixture'}});
   if(studioWorkflow&&target==='/auth/me')return route.fulfill({json:user});
    if(target==='/studio-applications/me'){
    if(method==='POST'){
     const data=route.request().postDataJSON();
     writes.push(data);application={id:requestId,name:data.name,state:'PENDING',description:data.description,
      partnerId:null,profile:{city:data.city,services:data.services,contactUrl:data.contactUrl,portfolioUrl:data.portfolioUrl}};
     return route.fulfill({status:201,json:application});
    }
    return route.fulfill({json:{items:application?[application]:[]}});
   }
   if(target.includes('/photos/')&&target.startsWith('/studio-applications/public/')){
    const photoId=target.split('/').at(-1);
    const published=enabled&&approvedCard?.isPublished&&approvedCard.studioProfile.works?.some(work=>work.photos?.some(photo=>photo.id===photoId));
    return published?route.fulfill({contentType:'image/png',body:studioPng}):route.fulfill({status:404,json:{message:'Фото не найдено'}});
   }
   if(target.startsWith('/studio-applications/me/cabinet')&&target.includes('/photos')){
    if(role!=='PARTICIPANT'||!approvedCard)return route.fulfill({status:404,json:{message:'Фото не найдено'}});
    if(method==='POST'){
     uploadAttempts++;
     assert.match(route.request().headers()['content-type'],/^multipart\/form-data; boundary=/);
     if(uploadAttempts===2)return route.fulfill({status:503,json:{message:'Тестовый сбой загрузки'}});
     const id='photo-'+(uploaded.length+1);uploaded.push(id);
     if(approvedCard.studioProfile.works?.length)publicationAtUploads++;
     return route.fulfill({status:201,json:{id}});
    }
    return route.fulfill({contentType:'image/png',body:studioPng});
   }
   if(target.startsWith('/studio-applications/me/cabinet')){
    const canEdit=role==='PARTICIPANT'&&Boolean(approvedCard);
    if(method==='PATCH'){
     if(!canEdit)return route.fulfill({status:404,json:{message:'Студия не найдена'}});
     const data=route.request().postDataJSON();writes.push(data);
     approvedCard={...approvedCard,description:data.description,studioProfile:{...approvedCard.studioProfile,services:data.services,works:data.works}};
     return route.fulfill({json:{...approvedCard,profile:approvedCard.studioProfile}});
    }
    return route.fulfill({json:{items:canEdit?[{...approvedCard,profile:approvedCard.studioProfile}]:[]}});
   }
   if(target==='/studio-applications/admin')return route.fulfill({json:{items:application&&!queueClosed?[application]:[],hasMore:false}});
   if(target==='/studio-applications/admin/'+requestId&&method==='PATCH'){
    writes.push(route.request().postDataJSON());queueClosed=true;
    approvedCard={id:partnerId,name:application.name,description:application.description,tier:'STUDIO',isActive:true,isPublished:true,studioPlacement:'USD_PRO',
     studioProfile:{...application.profile,verifiedOn:studio.studioProfile.verifiedOn}};
    application={...application,state:'ACCEPTED',partnerId,decisionReason:'Ссылка проверена'};
    revision++;return route.fulfill({json:application});
   }
   if(target==='/site-settings'){
    if(failOpening&&method==='GET')return route.fulfill({status:503,json:{message:'Список карточек временно недоступен'}});
    if(method==='PATCH'){
     const data=route.request().postDataJSON();
     assert.equal(data._partnersRevision,String(revision));
     const updated=data.partners.find(row=>row.id===partnerId);
     writes.push({id:updated.id,isPublished:updated.isPublished});approvedCard=updated;editedPartner=data.partners.find(row=>row.id===partner.id);revision++;
    }
    return route.fulfill({json:{settings:settings()}});
   }
   if(target.startsWith('/media/')&&target.includes('garage-journal-fixture'))return route.fulfill({contentType:'image/svg+xml',body:portrait});
   if(target.startsWith('/media/'))return route.fulfill({contentType:'image/svg+xml',body:svg});
   if(target==='/site-settings/public')return route.fulfill({status:cmsStatus,json:{settings:{features:{usdPro:enabled,communityFollows:true},homepage:{blocks:[]},branding:{},news:[],partners:[studio,hiddenStudio,partner,legacyBoth,...(longDirectory?Array.from({length:10},(_,i)=>({...secondStudio,id:'extra-studio-'+i,name:'Студия Краснодар '+(10+i)})):[secondStudio]),...(approvedCard?.isPublished?[approvedCard]:[])],legal:{}}}});
   if(target==='/garage-journal/public/feed')return route.fulfill({status:feedStatus,json:{...pageData([story]),hasMore:url.searchParams.get('page')==='0'}});
   if(target==='/cars/fixture-car')return route.fulfill({json:car});
   if(target==='/garage-journal/cars/fixture-car/public/fixture-post')return route.fulfill({status:articleStatus,json:pageData([{...story,blocks:[{kind:'paragraph',text:'После замены корпуса прибавили 1,2 дБ.'},photo]}])});
   if(target==='/garage-journal/cars/fixture-car/public')return route.fulfill({json:pageData([story])});
   if(target.startsWith('/garage-journal/cars/fixture-car/articles/'))return route.fulfill({json:{...pageData([]),likes:0}});
   return route.fulfill({json:[]});
  });
  const page=await context.newPage();page.setDefaultTimeout(4500);
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  const screenshot=label=>page.screenshot({path:path.join(output,`${baseline?'before':'after'}-${label}-${width}.png`)});
  const visible=(name)=>page.getByText(name,{exact:true}).isVisible();
  const assertFit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.goto(base+'/partners?view=studios&city='+encodeURIComponent('Тюмень')+'&q='+encodeURIComponent('настройка'));
  const consent=page.getByRole('button',{name:'Только необходимые',exact:true});if(await consent.isVisible())await consent.click();
  const studioRegion=page.getByRole('region',{name:'Каталог студий автозвука'});
  await studioRegion.getByRole('link',{name:/Открыть карточку/}).waitFor();
  await page.getByRole('heading',{level:1,name:'Студии автозвука',exact:true}).waitFor();
  const studioTab=page.getByRole('link',{name:'Студии автозвука',exact:true});
  assert.equal(await studioTab.getAttribute('aria-current'),'page');
  assert.match(await studioTab.getAttribute('href'),/^\/usd-pro\b/);
  await assertFit();await screenshot('studios');
  const studioLinks=studioRegion.getByRole('link',{name:/Открыть карточку/});
  assert.equal(await studioLinks.count(),1);
  assert.equal(await visible(hiddenStudio.name),false);
  await studioLinks.click();
  const detail=page.getByRole('article',{name:'Карточка студии'});
  await detail.getByRole('link',{name:'Связаться со студией'}).waitFor();
  assert.equal(await detail.getByRole('link',{name:'Связаться со студией'}).getAttribute('href'),studio.studioProfile.contactUrl);
  const link=detail.getByRole('link',{name:'Все студии автозвука'});
  const back=await link.getAttribute('href');
  await assertFit();await screenshot('studio-detail');
  if(baseline)console.log(width,'studio return loses q and city',back);
  else{
   assert.match(back,/city=/);assert.match(back,/q=/);
   await link.click();
   assert.equal(await studioRegion.getByRole('combobox',{name:'Город'}).inputValue(),'Тюмень');
   await page.goto(base+'/partners?view=studios&studio=fixture-draft');
   await page.getByText('Карточка студии недоступна').waitFor();
   assert.equal(await page.locator('a[href="'+hiddenContact+'"]').count(),0);
   longDirectory=true;
   const filteredDirectoryUrl=base+'/partners?view=studios&city='+encodeURIComponent('Краснодар');
   await page.goto(filteredDirectoryUrl);
   await page.waitForURL(filteredDirectoryUrl);
   await studioRegion.getByRole('link',{name:/Открыть карточку/}).last().waitFor();
   if(width<600){
    const last=studioRegion.getByRole('link',{name:/Открыть карточку/}).last();
    await last.waitFor();await last.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    const position=await page.evaluate(()=>window.scrollY);
    assert.ok(position>500);
    await last.click();
    const heading=detail.getByRole('heading',{name:/Студия Краснодар/});
    await heading.waitFor();
    await page.waitForFunction(()=>{const box=document.querySelector('[data-studio-heading]')?.getBoundingClientRect();return box&&box.top>=72&&box.bottom<innerHeight-60});
    await page.goBack();
    await studioRegion.waitFor();
    await page.waitForFunction(y=>Math.abs(window.scrollY-y)<15,position);
   }
  }
  await page.goto(base+'/news?feed=garage');
  await page.getByText(title,{exact:true}).waitFor();
  await assertFit();await screenshot('feed');
  await page.getByRole('link',{name:'Читать статью',exact:true}).click();
  if(baseline){
   await page.getByText('Статья недоступна',{exact:true}).waitFor();
   console.log(width,'503 presented as missing',await visible('Статья недоступна'),'retry',await page.getByRole('button',{name:'Повторить'}).count());
   await screenshot('article-503');
   articleStatus=200;await page.reload();
  }else{
   await page.getByText('Не удалось загрузить статью.',{exact:true}).waitFor();
   await screenshot('article-503');articleStatus=200;
   await page.getByRole('button',{name:'Повторить',exact:true}).click();
  }
  await page.getByRole('heading',{name:title,exact:true}).waitFor();
  assert.equal(await page.locator('.garage-story-reader figcaption').textContent(),'Готовый короб');
  if(!baseline){
   const image=page.getByRole('img',{name:'Схема сборки'});
   await image.scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>document.querySelector('.garage-story figure img')?.naturalHeight===2048);
   const fit=await image.evaluate(img=>{
    const b=img.getBoundingClientRect(),a=img.closest('figure').getBoundingClientRect(),css=getComputedStyle(img);
    return {inside:b.left>=a.left-1&&b.right<=a.right+1&&a.left>=0&&a.right<=innerWidth,fit:css.objectFit};
   });
   assert.deepEqual(fit,{inside:true,fit:'contain'},'portrait photo must fit the article without cropping or horizontal scroll');
  }
  await assertFit();await screenshot('article');
  if(!baseline){
   assert.equal(await page.getByRole('link',{name:'В ленту бортжурналов',exact:true}).getAttribute('href'),'/news?feed=garage');
   await page.getByRole('link',{name:'В ленту бортжурналов',exact:true}).click();
   await page.getByRole('link',{name:'Дальше',exact:true}).click();
   await page.waitForURL(/page=1$/);
   await page.getByRole('link',{name:'Читать статью',exact:true}).click();
   await page.getByRole('link',{name:'Все статьи машины',exact:true}).waitFor();
   assert.equal(await page.getByRole('link',{name:'В ленту бортжурналов',exact:true}).getAttribute('href'),'/news?feed=garage&page=1');
   await page.goBack();await page.waitForURL(/page=1$/);
   await page.getByRole('link',{name:'Читать статью',exact:true}).click();
   await page.getByRole('link',{name:'Все статьи машины',exact:true}).click();
   await page.getByRole('heading',{name:'Бортжурнал',exact:true}).waitFor();
   articleStatus=404;
   await page.goto(base+'/cars/fixture-car?journal=fixture-post&source=following&feedPage=2');
   await page.getByRole('heading',{name:'Статья недоступна',exact:true}).waitFor();
   assert.equal(await page.getByRole('link',{name:'К подпискам',exact:true}).getAttribute('href'),'/news?feed=garage&view=following&page=2');
   assert.equal(await page.getByRole('button',{name:'Повторить',exact:true}).count(),0);
   await page.goto(base+'/partners?view=studios&city='+encodeURIComponent('Тюмень')+'&q=idontexist');
   await page.getByText('Студий по запросу нет',{exact:true}).waitFor();
   await page.getByRole('link',{name:'Показать все студии',exact:true}).click();
   await studioRegion.getByRole('link',{name:/Открыть карточку/}).first().waitFor();
   await page.goto(base+'/partners');
   await page.getByRole('heading',{name:partner.name,exact:true}).waitFor();
   await page.getByRole('heading',{name:legacyBoth.name,exact:true}).waitFor();
   assert.equal(await page.getByRole('heading',{name:studio.name,exact:true}).count(),0);
   enabled=false;
   await page.goto(base+'/partners?view=studios&studio=fixture-studio');
   await page.getByText('Каталог студий автозвука пока недоступен',{exact:true}).waitFor();
   assert.equal(await page.locator('a[href="'+studio.studioProfile.contactUrl+'"]').count(),0);
   await page.goto(base+'/partners');
   await page.getByRole('heading',{name:partner.name,exact:true}).waitFor();
   await page.getByRole('heading',{name:legacyBoth.name,exact:true}).waitFor();
   assert.equal(await page.getByRole('heading',{name:studio.name,exact:true}).count(),0);
   await screenshot('partners-with-usd-pro-off');
   enabled=true;
   await page.goto(base+'/partners?view=studios');
   await studioRegion.getByRole('heading',{name:legacyBoth.name,exact:true}).waitFor();
   assert.equal(await studioRegion.getByRole('heading',{name:partner.name,exact:true}).count(),0);
   await screenshot('usd-pro-without-partner-only');
   await page.goto(base+'/partners?view=studios&studio='+partner.id);
   await page.getByText('Карточка студии недоступна',{exact:true}).waitFor();
   cmsStatus=503;
   await page.goto(base+'/partners?view=studios');
   await page.getByText(/Не удалось загрузить настройки сайта/).first().waitFor();
   assert.equal(await page.getByText('Проверенные карточки ещё не опубликованы',{exact:true}).count(),0);
   cmsStatus=200;feedStatus=503;
   await page.goto(base+'/news?feed=garage');
   await page.getByText('Не удалось загрузить ленту.',{exact:false}).first().waitFor();
   feedStatus=200;
   await page.getByRole('button',{name:'Повторить',exact:true}).click();
   await page.getByText(title,{exact:true}).waitFor();
  }
  if(!baseline){
   studioWorkflow=true;
   const applicationPath='/usd-pro?view=studios&apply=1';
   await page.goto(base+applicationPath);
   assert.match(await page.getByRole('link',{name:'Войти в USD',exact:true}).getAttribute('href'),/next=/);
   role='PARTICIPANT';
   await page.reload();
   const form=page.getByRole('region',{name:'Заявка на добавление студии'});
   await form.getByRole('textbox',{name:'Название студии',exact:true}).fill('Тестовая студия');
   await form.getByRole('textbox',{name:'Город',exact:true}).fill('Тюмень');
   await form.getByRole('textbox',{name:'Услуги студии',exact:true}).fill('Установка; Настройка');
   const contact=form.getByRole('textbox',{name:'Ссылка для связи со студией',exact:true});
   const portfolio=form.getByRole('textbox',{name:'Ссылка на примеры работ',exact:true});
   for(const [field,expected] of [[contact,'смогут перейти клиенты'],[portfolio,'Необязательно']]){
    const hint=await field.getAttribute('aria-describedby');
    assert.ok(hint);
    assert.ok((await field.evaluate((el,id)=>el.ownerDocument.getElementById(id)?.textContent,hint)).includes(expected));
   }
   await form.getByRole('textbox',{name:'О студии (необязательно)',exact:true}).fill('Установка\nНастройка');
   await contact.fill('http://example.test/contact');
   await form.getByRole('checkbox',{name:/Разрешаю редакции/}).check();
   const submit=form.getByRole('button',{name:'Отправить заявку',exact:true});
   const titleField=form.getByRole('textbox',{name:'Название студии',exact:true});
   const cityField=form.getByRole('textbox',{name:'Город',exact:true});
   const servicesField=form.getByRole('textbox',{name:'Услуги студии',exact:true});
   for(const [field,bad,good,error] of [
    [titleField,'   ','Тестовая студия','Укажите название студии.'],
    [cityField,'   ','Тюмень','Укажите город, где работает студия.'],
    [servicesField,'; ;','Установка; Настройка','Укажите от 1 до 8 услуг через точку с запятой.'],
    [servicesField,'А'.repeat(65),'Установка; Настройка','Сократите каждое название услуги до 64 символов.'],
    [servicesField,'Настройка; настройка','Установка; Настройка','Удалите повторяющиеся услуги.'],
   ]){
    await field.fill(bad);await submit.click();
    await form.getByRole('alert').getByText(error,{exact:true}).waitFor();
    assert.equal(await field.evaluate(el=>el.ownerDocument.activeElement===el),true);
    assert.equal(writes.length,0);
    await field.fill(good);
   }
   await submit.click();
   assert.equal(await contact.evaluate(el=>el.validity.patternMismatch&&el.ownerDocument.activeElement===el),true);
   await form.getByRole('alert').getByText('Укажите полную ссылку для связи, начиная с https://.',{exact:true}).waitFor();
   assert.equal(writes.length,0);
   await contact.fill('https://example.test/contact');
   await submit.evaluate(button=>button.scrollIntoView({block:'center',behavior:'instant'}));
   await submit.click();
   await form.getByText('Заявка передана редакции. Карточка пока не опубликована.',{exact:true}).waitFor();
   assert.deepEqual(writes[0],{name:'Тестовая студия',city:'Тюмень',services:['Установка','Настройка'],contactUrl:'https://example.test/contact',portfolioUrl:'',description:'Установка Настройка',acknowledged:true});
   await assertFit();await screenshot('studio-application');
   role='ADMIN';
   await page.goto(base+'/admin/partners?section=usd-pro');
   const review=page.getByRole('region',{name:'Заявки студий автозвука'});
   await review.getByRole('button',{name:'Подтвердить и опубликовать',exact:true}).click();
   await review.getByRole('textbox',{name:'Комментарий для студии'}).fill('Ссылка проверена');
   await review.getByRole('button',{name:'Сохранить решение'}).click();
   await review.getByText(/Заявка подтверждена/).waitFor();
   assert.deepEqual(writes[1],{action:'ACCEPT',reason:'Ссылка проверена'});
   await page.locator('tr').filter({hasText:'Тестовая студия'}).waitFor();
   role='PARTICIPANT';
   const applicant=await context.newPage();
   await applicant.goto(base+applicationPath);
   await applicant.getByRole('link',{name:'Кабинет студии',exact:true}).click();
   const cabinet=applicant.getByRole('region',{name:'Кабинет студии'});
   await cabinet.getByRole('button',{name:'Добавить работу',exact:true}).click();
   await cabinet.getByRole('textbox',{name:'Название',exact:true}).fill('Система в тестовом авто');
   await cabinet.getByRole('textbox',{name:'Что сделали',exact:true}).fill('Настроили DSP.\n\nУстановили сабвуфер.');
   await cabinet.getByLabel('Добавить фотографии').setInputFiles([
    {name:'project-before.png',mimeType:'image/png',buffer:studioPng},
    {name:'project-after.png',mimeType:'image/png',buffer:studioPng},
   ]);
   await cabinet.getByRole('textbox',{name:'Подпись к фото 1'}).fill('Готовая система');
   await cabinet.getByRole('textbox',{name:'Подпись к фото 2'}).fill('Настройка DSP');
   await cabinet.getByRole('textbox',{name:'Ссылка на фото, видео или проект',exact:true}).fill('https://example.test/work');
   const save=cabinet.getByRole('button',{name:'Сохранить страницу студии'});
   await save.click();
   await cabinet.getByRole('alert').getByText('Тестовый сбой загрузки').waitFor();
   assert.equal(uploaded.length,1);
   assert.equal(writes.length,2,'a failed upload must not publish the work');
   assert.equal(await cabinet.getByRole('textbox',{name:'Подпись к фото 2'}).inputValue(),'Настройка DSP');
   await save.click();
   await cabinet.getByText('Изменения сохранены.').waitFor();
   assert.deepEqual(uploaded,['photo-1','photo-2']);assert.equal(uploadAttempts,3);assert.equal(publicationAtUploads,0);
   const projectId=writes[2].works[0].id;assert.match(projectId,/^[0-9a-f-]{36}$/);
   assert.deepEqual(writes[2].works,[{id:projectId,title:'Система в тестовом авто',description:'Настроили DSP.\n\nУстановили сабвуфер.',url:'https://example.test/work',
    photos:[{id:'photo-1',caption:'Готовая система'},{id:'photo-2',caption:'Настройка DSP'}]}]);
   assert.ok(await applicant.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await applicant.screenshot({path:path.join(output,`studio-cabinet-${width}.png`)});
   const publicPath=await cabinet.getByRole('link',{name:'Открыть публичную страницу'}).getAttribute('href');
   role=null;
   const visitor=await context.newPage();
   await visitor.goto(base+publicPath);
   await visitor.getByRole('heading',{name:'Система в тестовом авто'}).waitFor();
   assert.equal(await visitor.getByRole('button',{name:'Сохранить страницу студии'}).count(),0);
   const projectLink=visitor.getByRole('link',{name:'Открыть работу: Система в тестовом авто'});
   const projectPath=await projectLink.getAttribute('href');
   assert.equal(projectPath,'/usd-pro/'+partnerId+'/works/'+projectId);
   await projectLink.click();
   await visitor.waitForURL(base+projectPath);
   const project=visitor.getByRole('article',{name:'Работа студии: Система в тестовом авто'});
   await project.getByRole('img',{name:'Готовая система'}).waitFor();
   await project.getByRole('img',{name:'Настройка DSP'}).scrollIntoViewIfNeeded();
   await project.getByText('Настроили DSP.',{exact:true}).waitFor();
   await project.getByText('Установили сабвуфер.',{exact:true}).waitFor();
   assert.equal(await project.getByRole('link',{name:'Ссылка на проект'}).getAttribute('href'),'https://example.test/work');
   assert.equal(await visitor.getByRole('dialog').count(),0);
   assert.equal(await project.getByRole('heading',{level:1}).count(),1);
   assert.equal(await visitor.getByRole('navigation',{name:'Партнёры и студии'}).count(),0);
   await visitor.reload();
   await project.getByRole('img',{name:'Готовая система'}).waitFor();
   await visitor.waitForFunction(()=>document.querySelector('.usd-studio-work-hero img')?.naturalWidth>0);
   assert.ok(await visitor.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await visitor.screenshot({path:path.join(output,`studio-project-${width}.png`),fullPage:true});
   await project.getByRole('link',{name:'Все работы студии'}).click();
   await visitor.getByRole('link',{name:'Открыть работу: Система в тестовом авто'}).waitFor();

   await visitor.goto(base+'/partners');
   await visitor.getByRole('heading',{name:partner.name,exact:true}).waitFor();
   assert.equal(await visitor.getByRole('heading',{name:'Тестовая студия'}).count(),0);
   await visitor.close();await applicant.close();
   role='ADMIN';await page.goto(base+'/admin/partners?section=usd-pro');
   await page.locator('tr').filter({hasText:'Тестовая студия'}).getByTitle('Изменить').click();
   await page.getByRole('button',{name:'Снять с публикации',exact:true}).click();
   await page.getByText('Карточка снята с публикации: Тестовая студия.',{exact:true}).waitFor();
   assert.deepEqual(writes[3],{id:partnerId,isPublished:false});
   role=null;const hiddenVisitor=await context.newPage();await hiddenVisitor.goto(base+projectPath);
   await hiddenVisitor.getByText('Работа недоступна',{exact:true}).waitFor();await hiddenVisitor.close();

   role='PARTICIPANT';await page.goto(base+applicationPath);
   await form.getByText(/Карточка пока недоступна в каталоге/).waitFor();
   assert.equal(await form.getByRole('link',{name:'Открыть карточку студии'}).count(),0);
   role='ADMIN';await page.goto(base+'/admin/partners');
   await page.locator('tr').filter({hasText:partner.name}).getByTitle('Изменить').click();
   const placement=page.getByRole('combobox',{name:'Где показывать студию',exact:true});
   assert.equal(await placement.inputValue(),'PARTNERS');
   await screenshot('admin-studio-placement');
   await placement.selectOption('BOTH');
   await page.getByRole('textbox',{name:'Город студии',exact:true}).waitFor();
   await placement.selectOption('PARTNERS');
   await page.getByRole('button',{name:'Сохранить партнёра'}).click();
   await page.locator('tr').filter({hasText:partner.name}).getByText('Только «Партнёры»',{exact:true}).waitFor();
   assert.equal(editedPartner.studioPlacement,'PARTNERS');
   role=null;
  }
  assert.deepEqual(errors,[]);
  console.log(width,'passed');
  await context.close();
 }
} finally { await browser.close();server.close(); }
