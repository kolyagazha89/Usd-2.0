import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {resolve, sep, extname} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';

const root=process.cwd();
const output=resolve('home-logo-browser-qa');
await mkdir(output,{recursive:true});
const bundle=await mkdtemp(output+'/fixture-');
const {build}=createRequire(resolve(root,'frontend/package.json'))('esbuild');
await build({entryPoints:{fixture:resolve(root,'frontend/test/fixtures/logo-arrival.tsx')},bundle:true,splitting:true,jsx:'automatic',format:'esm',outdir:bundle,external:['/usd/*'],loader:{'.woff2':'file'},logLevel:'silent'});
const html='<!doctype html><html lang="ru"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body style="background:#0b0e13"><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>';
const publicFolder=resolve(root,'frontend/public');
const mime={'.woff2':'font/woff2','.png':'image/png','.webp':'image/webp','.css':'text/css','.js':'text/javascript'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html');return res.end(html);}
  const folder=path.startsWith('/usd/')?publicFolder:bundle;
  const file=resolve(folder,'.'+path);
  if(!file.startsWith(folder+sep)){res.writeHead(403).end();return;}
  const bytes=await readFile(file);
  res.setHeader('Content-Type',mime[extname(file)]??'application/octet-stream');
  res.end(bytes);
 }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const {chromium}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const browser=await chromium.launch(getBrowserLaunchOptions());
const report={cases:[]};
try{
 for(const width of [390,1440])for(const reducedMotion of ['no-preference','reduce']){
  const context=await browser.newContext({viewport:{width,height:844},reducedMotion});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const modelRequests=[];
  page.on('request',request=>{if(/LogoShowcase|three\.module/.test(request.url()))modelRequests.push(request.url())});
  let releaseArtwork;
  const artworkHeld=new Promise(resolve=>{releaseArtwork=resolve;});
  await page.route('**/usd/usd-emblem*.webp',async route=>{await artworkHeld;return route.continue()});
  await page.goto(base,{waitUntil:'domcontentloaded'});
  const reveal=page.getByRole('button',{name:'Reveal home',exact:true});
  const emblem=page.getByRole('button',{name:'Запустить визуальный импульс USD'});
  const art=page.locator('.usd-hero-emblem-art');
  const visual=page.locator('.usd-hero-emblem-visual');
  const currentAnimation=()=>visual.evaluate(element=>getComputedStyle(element).animationName);
  assert.equal(await currentAnimation(),'none','hidden home must not consume the intro');
  await reveal.click();
  assert.equal(await currentAnimation(),'none','slow artwork must not play an empty intro');
  assert.equal(await emblem.evaluate(element=>getComputedStyle(element).animationName),'none',
   'the outer emblem must not play a second legacy entrance');
  releaseArtwork();
  await art.evaluate(img=>img.decode());
  await page.locator('.usd-hero-emblem[data-hero-ready]').waitFor();
  const expected=reducedMotion==='reduce'?'none':'usd-home-emblem';
  assert.equal(await currentAnimation(),expected);
  if(reducedMotion==='no-preference'){
   await art.evaluate(async img=>await img.decode());
   await page.screenshot({path:resolve(output,width+'-visible-intro.png')});
   await visual.evaluate(element=>Promise.all(element.getAnimations().map(animation=>animation.finished)));
   assert.equal(await visual.evaluate(element=>element.getAnimations().some(animation=>animation.playState==='running')),false,'intro has a finite duration');
  }
  await emblem.focus();
  await page.keyboard.press('Enter');
  const impulse=emblem.locator('.usd-hero-impulse');
  await impulse.waitFor();
  assert.equal(await impulse.evaluate(element=>getComputedStyle(element).animationName),reducedMotion==='reduce'?'none':'usd-hero-impulse');
  await impulse.waitFor({state:'detached'});
  assert.equal(await emblem.evaluate(button=>document.activeElement===button),true);
  assert.equal(await emblem.locator('img').count(),1);
  if(width===1440&&reducedMotion==='no-preference')await page.waitForTimeout(3000);
  assert.deepEqual(modelRequests,[],'the original artwork must not be swapped by a delayed model');
  assert.equal(await emblem.locator('canvas').count(),0);
  assert.deepEqual(errors,[]);
  report.cases.push({width,reducedMotion,status:'passed'});
  await context.close();
 }
}finally{
 await browser.close();
 await new Promise(resolve=>server.close(resolve));
 await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));
}
console.log(JSON.stringify(report));
