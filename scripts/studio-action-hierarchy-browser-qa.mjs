import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,join,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const engine=process.env.USD_BROWSER_ENGINE||'chromium';
const {[engine]:browserType}=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const root=resolve(process.env.USD_PUBLIC_ACTION_DIST||'frontend/dist');
const out=resolve(process.env.USD_PUBLIC_ACTION_PROOF||'candidate-browser-qa/studio-actions');
const baseline=process.env.USD_PUBLIC_ACTION_BASELINE==='1';
await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const image=await readFile(new URL('./qa-fixtures/garage-speaker.png',import.meta.url));
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://127.0.0.1').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{
  let body,type;
  try{body=await readFile(file);type=types[extname(file)]}catch{body=await readFile(join(root,'index.html'));type=types['.html']}
  res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const studio={id:'fixture-studio-action',studioPlacement:'USD_PRO',tier:'STUDIO',name:'Аудиостудия «Точный настрой»',isActive:true,isPublished:true,
 studioProfile:{city:'Тюмень',verifiedOn:'2026-12-16',contactUrl:'https://example.invalid/studio/contact',portfolioUrl:'https://example.invalid/studio/portfolio',
  services:['Установка автозвука','Шумоизоляция','Настройка'],works:[{title:'Замена штатной акустики',description:'Новая акустика и настройка на каждый день.',photos:[{id:'audio-fixture',caption:'Обработка дверной карты'}]}]}};
const stage={id:'action-stage',name:'Лабораторный этап',city:'Тюмень',date:new Date(Date.now()+86400000*12).toISOString(),
 status:'PUBLISHED',registrationOpen:true,stageNumber:1,venue:'Тестовая площадка'};
const user={id:'fixture-admin',role:'ADMIN',email:'studio@example.invalid',participantId:null};
// Other public visual tests cover the emblem; this one measures action layout.
const browser=await browserType.launch({...getBrowserLaunchOptions(),...(engine==='chromium'?{args:['--disable-webgl']}:{})});
try{
 for(const width of getCandidateQaOptions().widths){
  const ctx=await browser.newContext({viewport:{width,height:925},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});
  let showHero=true, showCommunity=true, studioEnabled=true, hasUpcomingStage=true, settingsAvailable=true;
  const errors=[];
  try{
   await ctx.route('**/*',route=>{
    const url=new URL(route.request().url()),p=url.pathname;
    if(url.origin===base)return route.continue();
    if(!isCandidateApiRequest(url))return route.abort();
    if(p==='/auth/refresh')return route.fulfill({json:{accessToken:'fixture-token',user}});
    if(p==='/auth/me')return route.fulfill({json:user});
    if(p==='/site-settings/public')return settingsAvailable?route.fulfill({json:{settings:{features:{usdPro:studioEnabled},branding:{},partners:[studio],news:[],legal:{},homepage:{blocks:[{id:'hero',enabled:showHero},{id:'community',enabled:showCommunity}]}}}}):route.fulfill({status:503,json:{}});
    if(p==='/stages/public')return route.fulfill({json:hasUpcomingStage?[stage]:[]});
    if(p.includes('/photos/audio-fixture'))return route.fulfill({body:image,contentType:'image/png'});
    return route.fulfill({json:[]});
   });
   const page=await ctx.newPage();page.on('pageerror',err=>errors.push(err.message));
   const pagePath='/usd-pro?view=studios&studio='+studio.id;
   const cookies=page.getByRole('button',{name:'Только необходимые',exact:true});
   const assertFit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow');
   await page.goto(base+pagePath);
   if(!baseline){
    // A cold visit should present two equally prominent, independent consent choices.
    const allow=page.getByRole('button',{name:'Разрешить аналитику',exact:true});
    await cookies.waitFor();await allow.waitFor();
    // Read both buttons in one layout frame after lazy CSS and any initial paint settle.
    // Pin the intended final appearance: matching unstyled or still-fading values are not a pass.
    await page.mouse.move(0,0);
    await page.waitForFunction(()=>{
     const choices=[...document.querySelectorAll('.cookie-notice__actions button')];
     if(choices.length!==2)return false;
     const styles=choices.map(el=>getComputedStyle(el));
     return choices.every(el=>el.getBoundingClientRect().height>=44)
      &&styles.every(s=>s.backgroundColor==='rgb(41, 42, 48)'&&s.borderColor==='rgb(77, 78, 84)'&&s.color==='rgb(255, 255, 255)')
      &&styles[0].fontWeight===styles[1].fontWeight&&styles[0].minHeight===styles[1].minHeight;
    },null,{timeout:5000,polling:'raf'});
    // Each context is new. Alternate the choice at the smallest/desktop widths, then reload.
    if(width===390||width===1440){
     await page.getByRole('article',{name:'Карточка студии',exact:true}).waitFor();
     await page.screenshot({path:join(out,engine+'-'+width+'-first-visit.png')});
    }
    const analytics=width>=1024;
    await (analytics?allow:cookies).click();
    assert.equal(await page.evaluate(()=>localStorage.getItem('usd_traffic_analytics_consent_v1')),analytics?'yes':'no');
    await page.reload();
    await page.getByRole('article',{name:'Карточка студии',exact:true}).waitFor();
    assert.equal(await page.getByRole('region',{name:'Настройки cookie',exact:true}).count(),0);
   }else if(await cookies.isVisible())await cookies.click();
   const detail=page.getByRole('article',{name:'Карточка студии',exact:true});
   const contact=detail.getByRole('link',{name:'Связаться со студией',exact:true});
   await contact.waitFor();assert.equal(await contact.getAttribute('href'),studio.studioProfile.contactUrl);
   await page.getByRole('region',{name:'Примеры работ'}).getByRole('link',{name:'Открыть работу: Замена штатной акустики'}).waitFor();
   await assertFit();
   if(width===390||width===1440){
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:join(out,engine+'-'+width+(baseline?'-before':'-after')+'.png')});
   }
   if(baseline)continue;
   const links=detail.locator('.usd-studio-back,.usd-studio-contact-actions a');
   assert.equal(await links.count(),3);
   for(const link of await links.all())assert.ok((await link.boundingBox()).height>=44,'each studio link has a 44px target');
   assert.equal(await detail.locator('.u-btn:not(.u-quiet)').count(),1);
   assert.equal(await page.getByRole('heading',{level:1}).count(),1);
   assert.equal(await detail.getByRole('heading',{level:1}).textContent(),studio.name);
   assert.equal(await detail.getByRole('heading',{level:2,name:'Услуги',exact:true}).count(),1);
   assert.equal(await detail.getByRole('heading',{level:2,name:'Примеры работ',exact:true}).count(),1);
   assert.equal(await detail.getByRole('heading',{level:3,name:'Замена штатной акустики',exact:true}).count(),1);
   assert.equal(await page.locator('.usd-studio-tabs').count(),0);
   const services=detail.getByRole('heading',{name:'Услуги',exact:true});
   const first=detail.getByText('Установка автозвука',{exact:true});
   const h=await services.boundingBox(), chip=await first.boundingBox(), c=await contact.boundingBox();
   assert.ok(chip.y-(h.y+h.height)>=10,'space below services heading');
   assert.ok(h.y-(c.y+c.height)>=20,'distinct contact and services groups');
   const panel=page.getByRole('link',{name:'Перейти в админ-панель'});
   if(width<=1100){
    await panel.waitFor();
    assert.ok((await panel.boundingBox()).height>=44);
    assert.equal(await panel.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
    await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
    for(const item of await page.locator('.p-public-header .public-nav-links[data-open=true]>a').all()){
     assert.ok((await item.boundingBox()).height>=44,'each menu link has a 44px target');
    }
    await page.getByRole('button',{name:'Закрыть меню',exact:true}).click();
   }else{
    const account=page.locator('.p-public-header .public-nav-login');
    await account.waitFor();
    assert.equal(await account.evaluate(el=>getComputedStyle(el).backgroundImage),'none');
   }
   await page.goto(base+'/usd-pro?studio=');
   const tabs=page.getByRole('navigation',{name:'Партнёры и студии',exact:true});
   await tabs.getByRole('link',{name:'Студии автозвука',exact:true}).waitFor();
   assert.equal(await tabs.locator('.u-primary').count(),0);
   assert.equal(await page.getByRole('search',{name:'Поиск студий автозвука'}).locator('.u-btn:not(.u-quiet)').count(),1);
   await page.goto(base+'/usd-pro?studio=unknown');
   await page.getByRole('heading',{level:1,name:'Карточка студии недоступна',exact:true}).waitFor();
   await page.goto(base+'/usd-pro/'+studio.id+'/works/unknown');
   await page.getByRole('heading',{level:1,name:'Работа недоступна',exact:true}).waitFor();
   assert.equal(await page.getByRole('link',{name:'К студии',exact:true}).getAttribute('href'),pagePath);
   studioEnabled=false;
   await page.goto(base+pagePath);
   await page.getByText('Каталог студий автозвука пока недоступен',{exact:true}).waitFor();
   await tabs.getByRole('link',{name:'Партнёры USD',exact:true}).waitFor();
   assert.equal(await page.getByRole('heading',{level:1}).count(),1);
   await page.goto(base+'/');
   const next=page.locator('.u-next-center .u-actions');
   await next.locator('.u-btn').first().waitFor();
   assert.equal(await page.locator('.u-cinema-copy .u-btn:not(.u-quiet)').count(),1);
   assert.equal(await next.locator('.u-btn:not(.u-quiet)').count(),0);
   await assertFit();
   showHero=false;
   await page.reload();await next.locator('.u-btn').first().waitFor();
   assert.equal(await page.locator('.u-cinema-copy').count(),0);
   const promoted=next.locator('.u-btn:not(.u-quiet)');
   assert.equal(await promoted.count(),1);
   assert.equal(await promoted.getAttribute('href'),'/login?next='+encodeURIComponent('/participant/register?stageId='+stage.id));
   showCommunity=false;hasUpcomingStage=false;
   await page.reload();
   await page.locator('.u-next-event[data-awaiting-stage]').waitFor();
   assert.equal(await page.locator('main .u-btn:not(.u-quiet)').count(),1);
   assert.equal(await page.locator('main .u-btn:not(.u-quiet)').getAttribute('href'),'/stages');
   settingsAvailable=false;
   await page.goto(base+pagePath);
   await page.locator('main [role="alert"]').first().waitFor();
   assert.equal(await page.getByRole('heading',{level:1}).count(),1);

   assert.deepEqual(errors,[]);
   console.log(engine,width,'studio, navigation and home primary actions verified');
  }finally{await ctx.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
