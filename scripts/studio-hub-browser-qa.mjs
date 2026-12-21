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
  try{
   await context.route('**/*',async r=>{
    const url=new URL(r.request().url()),path=url.pathname;
    if(url.origin===base)return r.continue();
    if(!isCandidateApiRequest(url))return r.abort();
    if(path==='/auth/refresh')return r.fulfill({status:401,json:{}});
    if(path==='/site-settings/public')return r.fulfill({json:{settings:{features:{usdPro:true},homepage:{blocks:[]},branding:{},partners:rows,legal:{}}}});
    if(path.endsWith('/photos/'+photo))return r.fulfill({contentType:'image/png',body:fixture});
    return r.fulfill({json:[]});
   });
   const page=await context.newPage();page.setDefaultTimeout(7500);
   page.on('pageerror',error=>faults.push(String(error)));
   const capture=async (label)=>{
    if(!shots||![390,1440].includes(width))return;
    await page.evaluate(()=>document.fonts.ready);
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await page.screenshot({path:resolve(shots,engine+'-'+label+'-'+width+'.png')});
   };
   const fit=()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1);
   await page.goto(base+catalogue);
   const area=page.getByRole('region',{name:'Каталог студий автозвука'});
   const first=area.getByRole('article').filter({has:page.getByRole('heading',{name:'Контур',exact:true})});
   const plain=area.getByRole('article').filter({has:page.getByRole('heading',{name:'Мастерская низких частот',exact:true})});
   const open=first.getByRole('link',{name:/Открыть карточку/});await open.waitFor();
   const consent=page.getByRole('button',{name:'Только необходимые',exact:true});if(await consent.isVisible())await consent.click();
   await page.evaluate(()=>document.fonts.ready);
   const g=await first.evaluate(el=>{
    const rect=n=>n.getBoundingClientRect();
    const h=rect(el.querySelector('h2,h3')),a=rect(el.querySelector('a')),nav=document.querySelector('.u-mobile-dock');
    return {headingBottom:h.bottom,actionBottom:a.bottom,actionX:a.left,actionH:a.height,fold:nav&&getComputedStyle(nav).display!=='none'?rect(nav).top:innerHeight};
   });
   const p=await plain.evaluate(el=>({height:el.getBoundingClientRect().height,actionX:el.querySelector('a').getBoundingClientRect().left,images:el.querySelectorAll('img').length}));
   if(shots&&[390,1440].includes(width))console.log(JSON.stringify({engine,width,...g,plain:p}));
   check('the first studio name and its 44px action appear before the viewport/dock',g.headingBottom<g.fold&&g.actionBottom<=g.fold-8&&g.actionH>=44,g);
   check('photo-less row has no fake media or stretched tile',p.images===0&&p.height<=170&&(width<900||Math.abs(p.actionX-g.actionX)<2),p);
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
   await open.click();
   const studio=page.getByRole('article',{name:'Карточка студии'});
   const internal=studio.getByRole('link',{name:/К примерам работ/}),external=studio.getByRole('link',{name:/Портфолио на другом сайте/});
   await studio.waitFor();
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
  }finally{await context.close()}
 }
 assert.deepEqual(faults,[]);
 console.log(engine+': reader-first catalogue, focus, matched services and work attribution passed at '+getCandidateQaOptions().widths.join(','));
}finally{await browser?.close();await new Promise(r=>server.close(r))}
