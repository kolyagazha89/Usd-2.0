import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const engine=process.env.USD_BROWSER_ENGINE||'chromium';
const {[engine]:browserType}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.USD_NAV_DIST||'frontend/dist');
const shots=process.env.USD_QA_SHOTS;
if(shots)await mkdir(shots,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const server=createServer(async(req,res)=>{
 try{const p=resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!p.startsWith(dist+sep)&&p!==dist){res.writeHead(403).end();return}
 const ext=extname(p)||'.html',data=await readFile(extname(p)?p:resolve(dist,'index.html'));res.writeHead(200,{'Content-Type':types[ext]||'application/octet-stream'}).end(data)}catch{res.writeHead(404).end()}
});
const studio={id:'studio-fixture-1',name:'Контур',description:'Настраиваем автомобильный звук.',tier:'STUDIO',studioPlacement:'USD_PRO',isActive:true,isPublished:true,studioProfile:{city:'Тюмень',verifiedOn:'2026-12-16',contactUrl:'https://example.test/studio',services:['Настройка DSP','Шумоизоляция'],works:[]}};
const links=[['/','Главная'],['/stages','Этапы'],['/results','Результаты'],['/records','Рекорды'],['/hall-of-fame','Зал славы'],['/participants','Участники'],['/teams','Команды'],['/news','Новости'],['/rules','Регламент'],['/documents','Документы'],['/partners','Партнёры']];
const settings={features:{usdPro:true},homepage:{blocks:[]},branding:{},partners:[studio,{...studio,id:"studio-fixture-2",name:"Мастерская низких частот",studioProfile:{...studio.studioProfile,city:"Екатеринбург",services:["Сабвуферные короба","Установка усилителей"]}},{...studio,id:"studio-fixture-3",name:"Точная настройка",studioProfile:{...studio.studioProfile,city:"Краснодар",services:["Измерение АЧХ","Настройка DSP"]}}],legal:{},navigation:{items:links.map(([path,label],sortOrder)=>({path,label,enabled:true,sortOrder}))}};
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await browserType.launch(getBrowserLaunchOptions());
try{for(const width of getCandidateQaOptions().widths){
 const mobile=width<=740,height=mobile?844:900;
 const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'});
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin===base)return r.continue();if(!isCandidateApiRequest(u))return r.abort();
  const cors={'access-control-allow-origin':base,'access-control-allow-credentials':'true','cache-control':'no-store'};
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{...cors,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'content-type'}});
  if(u.pathname==='/auth/refresh'||u.pathname==='/auth/me')return r.fulfill({status:401,headers:cors,json:{}});
  return r.fulfill({headers:cors,json:u.pathname==='/site-settings/public'?{settings}:[]});
 });
 const p=await context.newPage();p.setDefaultTimeout(12000);
 const nav=p.getByRole('navigation',{name:'Основная навигация'}),toggle=nav.getByRole('button',{name:'Открыть меню'}),panel=nav.locator('.grouped-nav-panel');
 const dismiss=async()=>{const cookie=p.getByRole('button',{name:'Только необходимые',exact:true});if(await cookie.isVisible())await cookie.click()};
 await p.goto(base+'/usd-pro');await p.getByRole('heading',{name:studio.name,exact:true}).waitFor();await dismiss();
 assert.equal(await p.locator('.studio-area-nav').count(),0,'studio catalogue independent');
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
 if(shots)await p.screenshot({path:resolve(shots,engine+'-'+width+'-studio.png')});
 await toggle.click();await panel.waitFor({state:'visible'});
 assert.equal(await nav.getByRole('link',{name:'Студии',exact:true}).getAttribute('aria-current'),'page');
 assert.equal(await nav.getByRole('link',{name:'Партнёры',exact:true}).getAttribute('aria-current'),null);
 assert.deepEqual(await panel.locator('section h2').allTextContents(),['Соревнования','Сообщество','Информация']);
 for(const [href,label] of links.filter(([href])=>href!=='/'))assert.equal(await panel.locator('a[href="'+href+'"]').textContent(),label);
 assert.equal(await p.locator('#public-content').evaluate(el=>el.inert),true);
 assert.equal(await p.evaluate(()=>document.body.style.overflow),'hidden');
 const toggleBounds=await nav.locator('.grouped-nav-toggle').boundingBox();assert.ok(toggleBounds.width>=78,'menu label and icon fit within button');
 assert.equal(await p.locator('.u-mobile-dock').evaluate(el=>getComputedStyle(el).visibility),'hidden');
 const b=await panel.boundingBox();assert.ok(b.x>=0&&b.x+b.width<=width+1&&b.y+b.height<=height+1,'menu within viewport '+JSON.stringify(b));
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
 if(shots)await p.screenshot({path:resolve(shots,engine+'-'+width+'-menu.png')});
 // Tab from final visible item wraps to the first, and reverse wrap returns.
 const focusable=nav.locator('a:visible,button:visible');
 const first=focusable.first(),last=focusable.last();
 await last.focus();await p.keyboard.press('Tab');assert.equal(await first.evaluate(el=>document.activeElement===el),true);
 await p.keyboard.press('Shift+Tab');assert.equal(await last.evaluate(el=>document.activeElement===el),true);
 await p.keyboard.press('Escape');assert.equal(await toggle.evaluate(el=>document.activeElement===el),true);
 assert.equal(await p.locator('#public-content').evaluate(el=>el.inert),false);
 await toggle.click();await p.locator('.grouped-public-scrim').click({position:{x:3,y:250}});
 assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 await toggle.click();await nav.getByRole('link',{name:'Партнёры',exact:true}).click();await p.waitForURL(/\/partners$/);
 assert.equal(await p.locator('.studio-area-nav').count(),0,'partners independent');
 await toggle.click();assert.equal(await nav.getByRole('link',{name:'Партнёры',exact:true}).getAttribute('aria-current'),'page');
 await nav.getByRole('link',{name:'Студии',exact:true}).click();await p.waitForURL(/\/usd-pro$/);
 await p.getByRole('heading',{name:studio.name,exact:true}).waitFor();
 await p.goto(base+'/partners?view=studios');await p.getByRole('heading',{name:studio.name,exact:true}).waitFor();
 await toggle.click();assert.equal(await nav.getByRole('link',{name:'Студии',exact:true}).getAttribute('aria-current'),'page');
 assert.equal(await nav.getByRole('link',{name:'Партнёры',exact:true}).getAttribute('aria-current'),null);
 await p.setViewportSize({width:mobile?1024:390,height:844});await panel.waitFor({state:'hidden'});
 assert.equal(await p.locator('#public-content').evaluate(el=>el.inert),false);
 // Explicit old and new detail/cabinet query forms keep navigating to their original screens.
 for(const path of ['/usd-pro?studio='+studio.id,'/partners?view=studios&studio='+studio.id]){
  await p.goto(base+path);await p.getByRole('article',{name:'Карточка студии'}).waitFor();
  await p.getByRole('heading',{name:studio.name,exact:true}).waitFor();
 }
 for(const path of ['/usd-pro?view=studios&cabinet=1','/partners?view=studios&cabinet=1']){
  await p.goto(base+path);await p.getByRole('heading',{name:'Кабинет студии',exact:true}).waitFor();
  assert.ok(await p.getByRole('link',{name:'Войти в USD',exact:true}).isVisible());
 }
 await context.close();console.log(engine,width,'groups, aliases, active state, focus, outside, resize, independent sections OK');
}}finally{await browser.close();await new Promise(r=>server.close(r))}
