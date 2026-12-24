// Standalone fixture for the built public shell. Only a loopback server and fixture API are allowed.
import assert from 'node:assert/strict';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {extname,resolve,sep} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';

const engine=process.env.ENGINE||'chromium',variant=process.env.GLASS_VARIANT||'release';
assert.ok(['chromium','webkit'].includes(engine));assert.ok(['base','direct','release'].includes(variant));
const dist=resolve(process.env.DIST||'frontend/dist');
const out=resolve(process.env.DEST||'header-glass-qa');
const lib=process.env.USD_BROWSER_TOOLING;
assert.ok(lib,'Set USD_BROWSER_TOOLING to the Playwright installation directory');
const playwright=createRequire(resolve(lib,'package.json'))('playwright');
const api='http://127.0.0.1:48252';
const types={'.css':'text/css','.js':'text/javascript','.html':'text/html','.woff':'font/woff','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  const file=resolve(dist,'.'+(extname(path)?path:'/index.html'));
  if(!file.startsWith(dist+sep)||!['GET','HEAD'].includes(req.method))return void res.writeHead(404).end();
  const data=await readFile(file);
  res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'}).end(req.method==='HEAD'?undefined:data);
 }catch{if(!res.headersSent)res.writeHead(404);res.end()}
});
const stage={id:'next-stage',stageNumber:1,name:'Тестовый этап',city:'Тюмень',venue:'Тестовая площадка',date:new Date(Date.now()+8*86400000).toISOString(),status:'PUBLISHED',registrationOpen:true};
const archived={id:'archive',name:'Финал USD',date:'2026-01-15T10:00:00Z',status:'COMPLETED',resultsPublishedAt:'2026-01-16T10:00:00Z'};
const rows=['SPL','SPL','SPL','BFSPL','BFSPL','BDW SPL'].map((direction,i)=>({id:'winner-'+i,place:1,unit:'DB',value:165-i,participant:{id:'public-'+i,publicProfileAvailable:true,firstName:'Спортсмен',lastName:'Тестовый'},registrationClass:{class:{id:'class-'+i,name:'Класс '+(i+1),unit:'DB',direction:{name:direction}}}}));
const records=rows.map(({registrationClass,...row})=>({...row,class:registrationClass.class}));
const settings={homepage:{showLiveResults:false,showLiveStream:false,blocks:['hero','next-stage','latest-results','records','teams','news','community','documents'].map(id=>({id,enabled:true}))},news:[{id:'announcement',title:'Тестовая публикация USD'}],partners:[],branding:{}};
const fixtures=p=>p==='/site-settings/public'?{settings}:p==='/stages/public'?[stage,archived]:p==='/records/current'?records:[];
const views=(process.env.WIDTHS||'320,390,740,741,1440').split(',').map(Number);
const modes=(process.env.MOTION||'no-preference,reduce').split(',');
const enhanced=variant!=='base';
const checkBox=(before,after,name)=>{
 assert.equal(before.pointer,after.pointer,name+' hit target moved');
 for(const axis of ['x','y','w','h']){
  assert.ok(Math.abs(before[axis]-after[axis])<=(name==='host'?.3:1.05),name+' geometry '+JSON.stringify({before,after}));
 }
};
const close=async()=>await new Promise(r=>{server.closeAllConnections();server.close(r)});
let browser;
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
await mkdir(out,{recursive:true});
try{
 browser=await playwright[engine].launch({headless:true,...(process.env.USD_BROWSER_EXECUTABLE?{executablePath:process.env.USD_BROWSER_EXECUTABLE}:{}),...(engine==='chromium'?{args:['--disable-dev-shm-usage','--disable-gpu']}: {})});
 const proof={engine,variant,browser:browser.version(),runs:[]};
 for(const width of views)for(const reducedMotion of modes){
  const mobile=width<=740,height=width===320?568:width<=740?844:930;
  const c=await browser.newContext({viewport:{width,height},serviceWorkers:'block',reducedMotion,hasTouch:mobile,isMobile:mobile,deviceScaleFactor:1,locale:'ru-RU'});
  const outside=[],calls=[],httpErrors=[];
  await c.route('**/*',async r=>{
   const url=new URL(r.request().url()),method=r.request().method();
   if(url.origin===base)return r.continue();
   if(url.origin!==api&&!isCandidateApiRequest(url)){outside.push(url.origin);return r.abort()}
   calls.push([method,url.pathname]);
   if(method!=='GET')return r.fulfill({status:401,headers:{'Access-Control-Allow-Origin':base,'Access-Control-Allow-Credentials':'true'},json:{}});
   return r.fulfill({status:200,headers:{'Access-Control-Allow-Origin':base,'Access-Control-Allow-Credentials':'true'},json:fixtures(url.pathname)});
  });
  const page=await c.newPage();page.setDefaultTimeout(10500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(new URL(r.url()).origin===base&&r.status()>=400)httpErrors.push([new URL(r.url()).pathname,r.status()])});
  try{
   await page.goto(base);
   await page.locator('.u-next-event .u-next-info h3').waitFor();
   await page.evaluate(()=>document.fonts.ready);
   const header=page.locator('header.u-header'),logo=header.locator('.u-logo'), menu=header.getByRole('button',{name:'Открыть меню',exact:true});
   const cookie=page.getByRole('button',{name:'Только необходимые',exact:true});
   if(await cookie.isVisible())await cookie.click();
   await logo.waitFor();await logo.evaluate(img=>img.decode());
   // Explicit keyboard input gives control to the real router's scroll restorer.
   await page.keyboard.press('Shift');
   if(variant==='release'&&mobile)await page.waitForFunction(()=>[...document.styleSheets].some(s=>s.href?.includes('mobile-header-glass')));
   const state=()=>header.evaluate(el=>{
    const rect=node=>{
     if(!node)return null;
     const r=node.getBoundingClientRect();
     const snap=n=>Math.round(n*20)/20;
     return {x:snap(r.x),y:snap(r.y),w:snap(r.width),h:snap(r.height),pointer:r.width>0&&r.height>0&&node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
    };
    const host=getComputedStyle(el),b=getComputedStyle(el,'::before'),a=getComputedStyle(el,'::after'),e=el.querySelector('img.u-logo');
    const dock=document.querySelector('.u-mobile-dock'),toggle=el.querySelector('.public-nav-toggle'),dockPaint=getComputedStyle(dock,'::before');
    return {y:Math.round(scrollY),glass:el.hasAttribute('data-header-scrolled'),host:{box:rect(el),background:host.backgroundColor,blur:host.backdropFilter||host.webkitBackdropFilter},
     layer:{opacity:Number(b.opacity),filter:b.backdropFilter||b.webkitBackdropFilter,duration:b.transitionDuration,transition:b.transitionProperty,tint:a.backgroundColor,tintDuration:a.transitionDuration,pointer:b.pointerEvents},
     logo:{box:rect(e),filter:getComputedStyle(e).filter},menu:{box:rect(toggle),filter:getComputedStyle(toggle).filter},
     dock:{box:rect(dock),items:[...dock.querySelectorAll('a')].map(a=>a.textContent.trim()),transform:getComputedStyle(dock).transform,tint:dockPaint.backgroundColor,blur:dockPaint.backdropFilter||dockPaint.webkitBackdropFilter},
     width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
     deferred:[...document.styleSheets].filter(s=>s.href?.includes('mobile-header-glass')).map(s=>new URL(s.href).pathname)};
   });
   const scroll=async top=>{
    await page.evaluate(top=>scrollTo({top,behavior:'instant'}),top);
    await page.waitForFunction(top=>Math.abs(scrollY-top)<1,top);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   };
   const show=active=>page.waitForFunction(active=>document.querySelector('header.u-header').hasAttribute('data-header-scrolled')===active,active);
   const settle=opaque=>page.waitForFunction(opaque=>Number(getComputedStyle(document.querySelector('header.u-header'),'::before').opacity)===Number(opaque),opaque);
   const shot=async label=>{if(reducedMotion==='no-preference'&&[320,390,1440].includes(width))await page.screenshot({path:resolve(out,variant+'-'+engine+'-'+width+'-'+label+'.png'),animations:'disabled'})};
   const top=await state();
   assert.equal(top.y,0);
   assert.equal(top.scrollWidth,width);
   assert.equal(top.glass,false);
   if(enhanced&&mobile){
    assert.equal(top.layer.opacity,0);
    assert.equal(top.layer.duration,reducedMotion==='reduce'?'0s':'0.18s');
    assert.equal(top.layer.tint,'rgba(6, 9, 13, 0.84)');
    assert.equal(top.layer.pointer,'none');
    await scroll(51);assert.equal((await state()).glass,false);
    await scroll(52);await show(true);
    await settle(true);
   }
   if(enhanced&&mobile){await scroll(0);await show(false);await settle(false)}
   await shot('top');
   await scroll(168);
   if(enhanced&&mobile){await show(true);await settle(true)}
   await page.waitForTimeout(320); // compare stable states of the existing animated dock, not their intermediate frames
   const down=await state();
   assert.equal(down.scrollWidth,width);
   assert.equal(down.glass,enhanced&&mobile);
   for(const key of ['host','logo','menu'])checkBox(top[key].box,down[key].box,key);
   assert.equal(down.logo.filter,top.logo.filter);assert.equal(down.menu.filter,top.menu.filter);
   assert.equal(down.logo.box.pointer,true);
   assert.equal(down.dock.items.join('|'),top.dock.items.join('|'));
   if(variant==='release')assert.equal(down.deferred.length,mobile?1:0,'optional CSS should only load on mobile');
   if(enhanced&&mobile){
    assert.equal(down.layer.filter,'blur(12px)');assert.equal(down.layer.tint,'rgba(37, 49, 61, 0.8)');
    assert.equal(down.layer.tint,down.dock.tint,'header and island use the same resting material');
    assert.equal(down.layer.filter,down.dock.blur,'header and island use the same backdrop softness');
    assert.equal(down.layer.tintDuration,reducedMotion==='reduce'?'0s':'0.18s');
    assert.equal(down.menu.box.pointer,true);assert.ok(down.menu.box.w>=44&&down.menu.box.h>=44);
   }
   await shot('scroll');
   if(mobile){
    await menu.tap();await header.locator('.public-nav-links[data-open=true]').waitFor();
    assert.equal(await header.getByRole('link',{name:'Личный кабинет',exact:true}).isVisible(),true);
    await header.getByRole('button',{name:'Закрыть меню',exact:true}).tap();await header.locator('.public-nav-links[data-open=false]').waitFor({state:'attached'});
   }
   let held=null,exit=null;
   if(enhanced&&mobile){
    await scroll(31);await show(true);held=await state();
    await scroll(30);await show(false);await settle(false);exit=await state();
   }
   await scroll(0);
   const returned=await state();
   if(enhanced&&mobile){assert.equal(returned.glass,false);assert.equal(returned.layer.opacity,0);assert.equal(returned.layer.tint,top.layer.tint)}
   for(const key of ['host','logo','menu'])checkBox(top[key].box,returned[key].box,key);
   assert.deepEqual(errors,[]);
   assert.deepEqual(httpErrors,[]);
   assert.ok(outside.every(url=>url==='null'),'unexpected attempted egress '+JSON.stringify(outside));
   proof.runs.push({viewport:[width,height],reducedMotion,top,down,held,exit,returned,apiCalls:calls.length,errors,httpErrors,outside});
   console.log(variant,engine,width,reducedMotion,'PASS',{height:down.host.box.h,active:down.glass,filter:down.layer.filter,duration:down.layer.duration,css:down.deferred.length});
  }finally{await c.close()}
 }
 await writeFile(resolve(out,variant+'-'+engine+'.json'),JSON.stringify(proof,null,2)+'\n');
}finally{await browser?.close();await close()}
