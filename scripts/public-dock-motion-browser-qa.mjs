// Local production bundle, anonymous fixtures; no requests or writes reach a live API.
import assert from 'node:assert/strict';
import {readIsland,checkCompactIsland} from './mobile-island-checks.mjs';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const playwright=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.DIST||'frontend/dist');
const files={'.css':'text/css','.js':'text/javascript','.html':'text/html','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  const disk=resolve(dist,'.'+(extname(path)?path:'/index.html'));
  if(!disk.startsWith(dist+sep))return void res.writeHead(404).end();
  const content=await readFile(disk);
  res.writeHead(200,{'Content-Type':files[extname(disk)]??'application/octet-stream'}).end(content);
 }catch{res.writeHead(404).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const engine=process.env.ENGINE||'chromium';
const browser=await playwright[engine].launch(getBrowserLaunchOptions());
const out=resolve(process.env.DEST||'candidate-browser-qa/public-dock-motion');
await mkdir(out,{recursive:true});
const nextStage={id:'next-stage',stageNumber:1,name:'Тестовый этап',city:'Тюмень',venue:'Тестовая площадка',date:new Date(Date.now()+8*86400000).toISOString(),status:'PUBLISHED',registrationOpen:true};
const doneStage={id:'archive',name:'Финал USD',date:'2026-01-15T10:00:00Z',status:'COMPLETED',resultsPublishedAt:'2026-01-16T10:00:00Z'};
const rows=['SPL','SPL','SPL','BFSPL','BFSPL','BDW SPL'].map((direction,i)=>({
 id:'winner-'+i,place:1,unit:'DB',value:165-i,participant:{id:'public-'+i,publicProfileAvailable:true,firstName:'Спортсмен',lastName:'Тестовый'},
 registrationClass:{class:{id:'class-'+i,name:'Класс '+(i+1),unit:'DB',direction:{name:direction}}},
}));
const records=rows.map(({registrationClass,...row})=>({...row,class:registrationClass.class}));
const settings={homepage:{showLiveResults:false,showLiveStream:false,blocks:['hero','next-stage','latest-results','records','teams','news','community','documents'].map(id=>({id,enabled:true}))},
 news:[{id:'announcement',title:'Тестовая публикация USD'}],partners:[],branding:{}};
const podiumRows=rows.slice(0,3).map((row,i)=>({...row,place:i+1,registrationClass:rows[0].registrationClass}));
try{
 for(const width of (process.env.WIDTHS||'320,390,740,741,1440').split(',').map(Number))
 for(const reducedMotion of ['no-preference','reduce']){
  const mobile=width<=740;
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block',reducedMotion,hasTouch:mobile,isMobile:mobile});
  try{
   await context.addInitScript(()=>{
    window.__motion=[];
    const animate=Element.prototype.animate;
    Element.prototype.animate=function(...args){
     if(this.closest('.u-home-content'))window.__motion.push({className:this.className,frames:args[0]});
     return animate.apply(this,args);
    };
   });
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===base)return route.continue();
    if(!isCandidateApiRequest(url))return route.abort();
    if(route.request().method()!=='GET')return route.fulfill({status:401,json:{}});
    const json=url.pathname==='/site-settings/public'?{settings}:
     url.pathname==='/stages/public'?[nextStage,doneStage]:
     url.pathname==='/results/stage/archive'?podiumRows:
     url.pathname==='/records/current'?records:
     url.pathname==='/teams/public'?[{name:'Тестовая команда USD',isActive:true}]:[];
    return route.fulfill({json});
   });
   const page=await context.newPage();
   page.setDefaultTimeout(7500);
   const errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.goto(base);
   await page.locator('.u-next-event .u-next-info h3').waitFor();
   await page.locator('.usd-record-spotlight').waitFor();
   await page.evaluate(()=>document.fonts.ready);
   const dock=page.locator('body>.u-mobile-dock');
   const g=await dock.evaluate(el=>{
    const rect=el.getBoundingClientRect(),css=getComputedStyle(el);
    return {x:rect.x,y:rect.y,h:rect.height,w:rect.width,offsetW:el.offsetWidth,right:rect.right,d:css.display,color:getComputedStyle(el,"::before").backgroundColor,
     labels:[...el.querySelectorAll('a')].map(a=>({name:a.textContent,w:a.offsetWidth,h:a.offsetHeight})),
     bottomHit:!!document.elementFromPoint(innerWidth/2,innerHeight-2)?.closest('.u-mobile-dock'),
     sideHit:!!document.elementFromPoint(2,rect.y+26)?.closest('.u-mobile-dock')};
   });
   if(mobile){
    const grid=await page.locator('.u-next-event').boundingBox();
    assert.equal(g.h,52);assert.ok(Math.abs(g.x-grid.x)<.2&&Math.abs(g.w-grid.width)<.2,JSON.stringify({g,grid}));
    assert.ok(width-g.right>=16&&Math.abs(g.y+g.h-839)<=1,JSON.stringify(g));
    assert.equal(g.color,'rgba(37, 49, 61, 0.8)');
    assert.ok(g.labels.every(a=>a.w>=44&&a.h>=44&&a.name),JSON.stringify(g.labels));
    assert.equal(g.bottomHit,false);assert.equal(g.sideHit,false);
    await dock.locator('a[aria-current=page]').waitFor();
    const cookie=page.locator('.cookie-notice');
    await cookie.waitFor();
    assert.ok((await cookie.boundingBox()).y+(await cookie.boundingBox()).height<=g.y-8);
    await page.evaluate(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2')});
    await page.reload();
    await page.locator('.u-next-event .u-next-info h3').waitFor();
    // Simulate an iPhone's bottom inset using the original emitted rules.
    const inset=await page.evaluate(()=>{
     const rules=[...document.styleSheets].flatMap(sheet=>[...sheet.cssRules])
      .filter(rule=>rule instanceof CSSMediaRule&&rule.conditionText.includes('740px'))
      .flatMap(rule=>[...rule.cssRules]).filter(rule=>rule.selectorText==='body > .u-mobile-dock'||rule.selectorText==='html:has(body > .u-mobile-dock)')
      .filter(rule=>rule.cssText.includes('safe-area-inset-bottom'));
     const style=document.createElement('style');style.textContent=rules.map(r=>r.cssText.replace(/env\(safe-area-inset-bottom,\s*0px\)/g,'34px')).join('\n');
     document.head.append(style);
     const nav=document.querySelector('body>.u-mobile-dock'),r=nav.getBoundingClientRect();
     const metrics={clearance:getComputedStyle(document.body).getPropertyValue('--usd-dock-height').trim(),
      bottom:innerHeight-r.bottom,buttonBottom:Math.max(...Array.from(nav.querySelectorAll('a'),a=>a.getBoundingClientRect().bottom)),height:innerHeight};
     style.remove();return metrics;
    });
    assert.equal(inset.bottom,31,JSON.stringify(inset));
    assert.ok(inset.buttonBottom<=inset.height-34+1,JSON.stringify(inset));
    assert.match(inset.clearance.replaceAll(' ',''),/83px|52px.*(31px|34px-3px)/);
    if(width===390&&reducedMotion==='no-preference')await page.screenshot({path:resolve(out,engine+'-390-top.png')});
   }else assert.equal(g.d,'none');
   const emblem=page.locator('.usd-hero-emblem[data-hero-ready]');
   await emblem.waitFor();
   const hero=await page.evaluate(()=>{
    const css=selector=>getComputedStyle(document.querySelector(selector));
    return {
     heading:css('.u-cinema-copy h1').animationName,actions:css('.u-cinema-copy .u-actions').animationName,
     art:css('.usd-hero-emblem-visual').animationName,
     glow:css('.usd-emblem-glow').animationName,
     visibility:css('.usd-hero-emblem-art').visibility,
    };
   });
   assert.deepEqual(hero,{heading:'none',actions:'none',art:'none',
    glow:reducedMotion==='reduce'?'none':'usd-emblem-resonance',visibility:'visible'});
   await page.evaluate(()=>document.fonts.ready);
   await emblem.scrollIntoViewIfNeeded();
   const emblemGeometry=()=>emblem.evaluate(node=>{
    const r=node.getBoundingClientRect();
    return {x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height};
   });
   const fixedBefore=await emblemGeometry();
   await emblem.evaluate(node=>{
    window.__emblemImpulse=null;
    const watch=new MutationObserver(()=>{
     const impulse=node.querySelector('.usd-hero-impulse');
     if(!impulse)return;
     // Record the transient effect in its mount microtask. Loaded CI browsers
     // can otherwise run the next locator call after its 650ms lifespan.
     const r=node.getBoundingClientRect();
     window.__emblemImpulse={animation:getComputedStyle(impulse).animationName,
      box:{x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height}};
     watch.disconnect();
    });
    watch.observe(node,{childList:true,subtree:true});
   });
   if(mobile)await emblem.tap();else await emblem.click();
   await page.waitForFunction(()=>window.__emblemImpulse!==null);
   const {box:fixedAfter,animation}=await page.evaluate(()=>window.__emblemImpulse);
   assert.ok(Object.keys(fixedBefore).every(key=>Math.abs(fixedBefore[key]-fixedAfter[key])<.2),
    'only the light, not the emblem, responds: '+JSON.stringify({fixedBefore,fixedAfter}));
   assert.equal(animation,reducedMotion==='reduce'?'none':'usd-hero-impulse');
   if(mobile){
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.waitForFunction(()=>parseFloat(getComputedStyle(document.querySelector('body>.u-mobile-dock'),'::before').top)===-1);
    await page.waitForFunction(()=>[...document.styleSheets].some(s=>s.href?.includes('mobile-header-glass')));
    const expanded=await readIsland(dock);
    await page.evaluate(async()=>{
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
     window.scrollTo({top:200,behavior:'instant'});
    });
    await page.waitForFunction(()=>window.scrollY>=100).catch(async error=>{
     throw Error(error.message+' '+JSON.stringify(await page.evaluate(()=>({y:scrollY,height:document.scrollingElement.scrollHeight,viewport:innerHeight}))));
    });
    await page.locator('body>.u-mobile-dock[data-dock-compact]').waitFor();
    await page.waitForFunction(()=>parseFloat(getComputedStyle(document.querySelector('body>.u-mobile-dock'),'::before').top)===4);
    checkCompactIsland(expanded,await readIsland(dock),reducedMotion);
    assert.deepEqual(await dock.evaluate(el=>[el.offsetWidth,el.offsetHeight,...Array.from(el.querySelectorAll('a'),a=>[a.offsetWidth,a.offsetHeight])]),[g.offsetW,g.h,...g.labels.map(a=>[a.w,a.h])]);
    const shell=await dock.evaluate(el=>{const css=getComputedStyle(el,'::before');return [css.top,css.right,css.bottom,css.left]});
    assert.deepEqual(shell,['4px','2px','4px','2px']);
    const activeGlow=await dock.locator('[aria-current=page]').evaluate(el=>{
     const layer=getComputedStyle(el,'::before');
     return [layer.top,layer.left,layer.bottom,layer.backgroundColor];
    });
    assert.deepEqual(activeGlow,['4px','3px','4px','rgba(240, 71, 96, 0.106)']);

    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.locator('body>.u-mobile-dock[data-dock-compact]').waitFor({state:'detached'});
    await page.waitForFunction(()=>parseFloat(getComputedStyle(document.querySelector('body>.u-mobile-dock'),'::before').top)===-1);
    assert.deepEqual(await readIsland(dock),expanded,'restore the public icons and labels');
   }
   const record=page.locator('[data-home-block=records] > .u-panel');
   await record.evaluate(el=>scrollTo({top:scrollY+el.getBoundingClientRect().top-470,behavior:'instant'}));
   await page.waitForTimeout(140);
   assert.equal(await record.evaluate(el=>getComputedStyle(el).transform),'none');
   assert.deepEqual(await page.evaluate(()=>window.__motion),[],'no scroll-triggered panel animation');
   const control=record.getByRole('button',{name:'Следующий слайд'});
   await control.waitFor();
   const recordCarousel=record.locator('.usd-record-carousel');
   const firstSlide=recordCarousel.locator('.usd-record-slide[aria-hidden=false]');
   const first=await firstSlide.textContent();
   await control.click();
   assert.notEqual(await firstSlide.textContent(),first,'record carousel still advances');
   await recordCarousel.getByRole('button',{name:'Предыдущий слайд'}).click();
   assert.equal(await firstSlide.textContent(),first,'record carousel still returns');
   if(mobile){
    const scrolled=await dock.boundingBox();assert.equal(scrolled.y,g.y);
    if(width===390&&reducedMotion==='no-preference')await page.screenshot({path:resolve(out,engine+'-390-home.png')});
    await page.keyboard.press('Tab');
    await dock.getByRole('link').first().focus();
    assert.equal(await dock.getByRole('link').first().evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
    await dock.getByRole('link').first().blur();
    const results=dock.locator('a[href="/results"]');await results.tap();await page.waitForURL(/\/results/);
    assert.equal(await results.getAttribute('aria-current'),'page');
   }
   const protocol=await context.newPage();protocol.setDefaultTimeout(7500);
   protocol.on('pageerror',error=>errors.push(error.message));
   await protocol.goto(base+'/results?stageId=archive');
   const summary=protocol.locator('.score-podium-panel summary').first();
   await summary.waitFor();
   if(mobile)await summary.tap();else{await summary.focus();await protocol.keyboard.press('Enter');}
   const podium=protocol.locator('.score-podium').first();
   const steps=await podium.locator('.score-step').evaluateAll(nodes=>nodes.map(el=>({
    label:el.querySelector('b').textContent,h:el.offsetHeight,animation:getComputedStyle(el).animationName,slotTop:el.parentElement.offsetTop
   })));
   assert.deepEqual(steps.map(s=>s.label),['2','1','3']);
   if(width<1024)assert.ok(steps[1].h>steps[0].h&&steps[0].h>steps[2].h,JSON.stringify(steps));
   else assert.ok(steps[1].slotTop<steps[0].slotTop&&steps[0].slotTop<steps[2].slotTop,JSON.stringify(steps));
   assert.ok(steps.every(s=>s.animation===(reducedMotion==='reduce'?'none':'usd-podium-lift')),JSON.stringify(steps));
   if(width===390&&reducedMotion==='no-preference'){
    await podium.evaluate(el=>el.scrollIntoView({block:'center'}));await page.waitForTimeout(320);
    await protocol.screenshot({path:resolve(out,engine+'-390-results.png')});
   }
   assert.deepEqual(errors,[]);
   console.log(engine,width,reducedMotion,JSON.stringify({hero:hero.glow,h:g.h,w:g.w,podium:steps.map(s=>s.h)}));
  }finally{await context.close()}
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
