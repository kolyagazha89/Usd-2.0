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
const projectUrl='https://example.test/project',portfolioUrl='https://example.test/portfolio';
const rareService='Калибровка тыла';
const work={id:workId,title,description:'Обработали двери в два слоя и установили акустику в штатные места.',url:projectUrl,photos:[{id:photo,caption:'Фронт после настройки'}]};
const profile={city:'Тюмень',verifiedOn:'2026-12-16',contactUrl:'https://example.test/studio',portfolioUrl};
const variant=(id,name,city,services,works=[])=>({id,name,description:'Настраиваем автомобильный звук.',tier:'STUDIO',studioPlacement:'USD_PRO',isActive:true,isPublished:true,studioProfile:{...profile,city,services,works}});
const rows=[
 variant(id,'Контур','Тюмень',['Установка автозвука','Шумоизоляция','Настройка DSP','Измерение АЧХ',rareService],[work]),
 variant('studio-aba94023-dbe4-433f-82cb-40a02cb367a1','Мастерская низких частот','Екатеринбург',['Сабвуферные короба','Шумоизоляция','Установка усилителей']),
 variant('studio-cba94023-dbe4-433f-82cb-40a02cb367a1','Точная настройка','Краснодар',['Настройка DSP','Измерение АЧХ']),
 variant('studio-dba94023-dbe4-433f-82cb-40a02cb367a1','Фронт Лаб','Тюмень',['Акустические подиумы','Диагностика']),
];
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port,catalogue='/usd-pro?view=studios';
const faults=[];
let browser;
try{
 browser=await browserType.launch(getBrowserLaunchOptions());
 for(const width of getCandidateQaOptions().widths){
  const mobile=width<=740,height=width===320?668:mobile?780:960;
  const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'});
  const check=(name,ok,details)=>{if(!ok)faults.push(JSON.stringify({engine,width,name,details}));};
  let signedInOwner=false,activeRows=rows,failPhoto=false,failCatalogue=false,gate;
  const owner={id:'fixture-studio-owner',email:'studio-owner@example.test',role:'PARTICIPANT',participantId:'fixture-participant'};
  try{
   await context.route('**/*',async r=>{
    const url=new URL(r.request().url()),path=url.pathname;
    if(url.origin===base)return r.continue();
    if(!isCandidateApiRequest(url))return r.abort();
    if(path==='/auth/refresh')return signedInOwner?r.fulfill({json:{accessToken:'studio-keyboard-qa-only',user:owner}}):r.fulfill({status:401,json:{}});
    if(path==='/auth/me')return signedInOwner?r.fulfill({json:owner}):r.fulfill({status:401,json:{}});
    if(path==='/studio-applications/me/cabinet')return r.fulfill({json:{items:signedInOwner?[{...rows[0],profile:rows[0].studioProfile,revision:'studio-qa-1',canComposeStudioWork:true,canManageStudioVisibility:true,ownerHidden:false,ownerVisibilityVersion:0}]:[]}});
    if(path==='/site-settings/public'){
     if(gate)await gate;
     return failCatalogue?r.fulfill({status:503,json:{}}):r.fulfill({json:{settings:{features:{usdPro:true},homepage:{blocks:[]},branding:{},partners:activeRows,legal:{}}}});
    }
    if(path.endsWith('/photos/'+photo))return failPhoto?r.fulfill({status:404,headers:{'Cache-Control':'no-store'}}):r.fulfill({contentType:'image/png',body:fixture});
    return r.fulfill({json:[]});
   });
   const page=await context.newPage();page.setDefaultTimeout(7500);
   page.on('pageerror',error=>faults.push(String(error)));
   const capture=async (label,screen=page)=>{
    if(!shots||(![390,1440].includes(width)&&!['catalogue','one-studio'].includes(label)))return;
    await screen.evaluate(()=>document.fonts.ready);
    await screen.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await screen.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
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
   check('photo-less workshop has no fake media or empty frame',p.images===0&&p.height<=170,p);
   const portrait=await first.locator('.studio-identity-media img').evaluate(async img=>{
    await img.decode();const box=img.getBoundingClientRect();
    return {width:box.width,height:box.height,link:img.closest('article').querySelectorAll('a').length};
   });
   check('real cover leads the card at 4:3',portrait.width>=Math.min(250,width*.7)&&Math.abs(portrait.width/portrait.height-4/3)<.016,portrait);
   check('card has a single keyboard destination',portrait.link===1,portrait);
   const aligned=await area.getByRole('search').evaluate(form=>{
    const f=form.querySelector('input').getBoundingClientRect(),c=form.querySelector('select').getBoundingClientRect();
    return Math.max(Math.abs(f.top-c.top),Math.abs(f.height-c.height))<=1&&f.height>=44;
   });
   check('search and city controls have aligned accessible targets',aligned);
   check('directory does not overflow',await fit());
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
   check('reader does not overflow',await fit());
   await capture('reader');
   await page.goto(base+catalogue);await countLocator(area,4).waitFor();
   await testEmpty(page,area,'guest');
   signedInOwner=true;
   const ownerPage=await context.newPage();ownerPage.setDefaultTimeout(7500);
   ownerPage.on('pageerror',error=>faults.push(String(error)));
   await ownerPage.goto(base+catalogue);
   const ownerArea=ownerPage.getByRole('region',{name:'Каталог студий автозвука'});
   const cabinet=ownerArea.getByRole('link',{name:'Кабинет студии',exact:true});
   await cabinet.waitFor();
   await ownerArea.getByRole('link',{name:'Добавить студию',exact:true}).waitFor();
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
   await ownerPage.close();
   activeRows=[rows[0]];await page.goto(base+catalogue);await countLocator(area,1).waitFor();
   await first.locator('.studio-identity-media img').evaluate(img=>img.decode());
   await capture('one-studio');
   const add=area.getByRole('link',{name:'Добавить студию',exact:true});
   const reachable=await add.evaluate(el=>{
    el.scrollIntoView({block:'center',behavior:'instant'});const b=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
   });
   check('the add/cabinet footer is reachable above the fixed dock',reachable);
   failPhoto=true;await page.reload();await open.waitFor();
   await page.waitForFunction(()=>!document.querySelector('.studio-hub-feature img'));
   check('broken photo yields the same useful link without an empty rectangle',await open.isVisible()&&await first.locator('.studio-identity-media').count()===0);
   activeRows=[{...rows[0],photoUrl:'https://api.usd-russia.ru/studio-applications/public/'+id+'/mark.png'}];
   await page.route('**/mark.png',route=>route.fulfill({contentType:'image/png',body:fixture}));
   await page.reload();await first.locator('.studio-identity-mark img').evaluate(img=>img.decode());
   check('published emblem is not cut off like a work photo',await first.locator('.studio-identity-mark img').evaluate(img=>getComputedStyle(img).objectFit==='contain'));
   activeRows=[];await page.reload();await area.getByRole('heading',{name:'Проверенные карточки ещё не опубликованы'}).waitFor();
   check('empty directory invents neither listings nor stock photos',await area.getByRole('article').count()===0&&await area.locator('img').count()===0);
   await capture('unpublished');
   if(width===390||width===1440){
    failCatalogue=true;await page.reload();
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
  }finally{await context.close()}
 }
 assert.deepEqual(faults,[]);
 console.log(engine+': reader-first catalogue, focus, matched services and work attribution passed at '+getCandidateQaOptions().widths.join(','));
}finally{await browser?.close();await new Promise(r=>server.close(r))}
