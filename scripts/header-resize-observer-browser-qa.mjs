import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';

// A fixed header can change height after fonts/CMS/navigation load without a
// window resize. Exercise its relationship with the observed root/body, just as
// reading progress and route-scroll restoration do in the actual public shell.
const play=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const {transform}=createRequire(path.resolve('frontend/package.json'))('esbuild');
const observer=await transform(await readFile('frontend/src/navigation/header-size.ts','utf8'),{loader:'ts',format:'iife',globalName:'HeaderSize'});
const engine=process.env.USD_BROWSER_ENGINE??'chromium';
assert.ok(['chromium','webkit','firefox'].includes(engine),'supported Playwright engine');
const browser=await play[engine].launch(getBrowserLaunchOptions());
try {
 for(const width of [320,375,390,430,768,1024,1440,1920]){
  const page=await browser.newPage({viewport:{width,height:900}});
  try{
   const errors=[];page.on('pageerror',err=>errors.push(err.message));
   await page.route('**/*',route=>route.abort());
   await page.setContent('<style>body{margin:0}.usd-live{padding-top:var(--usd-public-header-size,60px)} header{position:fixed;top:0;width:100%;height:60px} main{height:950px}</style><div id="root"><div class="usd-live"><header></header><main>USD</main></div></div>');
   await page.addScriptTag({content:observer.code});
   await page.evaluate(()=>{
    const root=document.querySelector('#root'),header=document.querySelector('header');
    window.stopHeader=window.HeaderSize.observeHeaderSize(header,'--usd-public-header-size');
    window.rootObservedHeight=0;
    window.rootObserver=new ResizeObserver(([entry])=>{window.rootObservedHeight=entry.contentRect.height;requestAnimationFrame(()=>{})});
    window.rootObserver.observe(root);
   });
   const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
   await settle();
   for(const height of [100,73,170,69]){
    await page.evaluate(height=>document.querySelector('header').style.height=height+'px',height);
    await page.waitForFunction(height=>getComputedStyle(document.querySelector('.usd-live')).paddingTop===height+'px'&&window.rootObservedHeight===height+950,height);
    await settle();
    assert.equal(await page.locator('main').evaluate(el=>el.getBoundingClientRect().top),height,'reservation follows the actual header');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,'header resizing cannot add horizontal overflow');
   }
   await page.evaluate(()=>{window.stopHeader();window.rootObserver.disconnect()});
   await settle();
   assert.deepEqual(errors,[],'header and root observers must not produce undelivered notifications at '+width);
  }finally{await page.close()}
 }
 console.log(engine+': header/root ResizeObserver delivery and header reservation at 320–1920px passed');
}finally{await browser.close()}
