// Production React component on loopback. Camera frames emulate a rear camera;
// independently encoded ReportLab fixtures exercise the *real bundled* pixel decoder,
// including the WebKit path without BarcodeDetector. Not a physical camera test.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';

const frontend=resolve('frontend'),tool=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const requireFrontend=createRequire(join(frontend,'package.json')), {build}=await import(pathToFileURL(requireFrontend.resolve('vite')));
const {chromium,webkit}=tool('playwright');
const rows=JSON.parse(await readFile('scripts/fixtures/market-product-camera.json','utf8'));
await mkdir(join(frontend,'node_modules','.cache'),{recursive:true});
const temp=await mkdtemp(join(frontend,'node_modules','.cache','usd-camera-'));
let browser,server;
try{
 await writeFile(join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><div id="root"></div><script type="module" src="./fixture.tsx"></script>');
 await writeFile(join(temp,'fixture.tsx'),`
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import Scanner from '${join(frontend,'src/market/MarketProductScanner.tsx')}';
  window.lookups=[]; const root=createRoot(document.querySelector('#root'));
  root.render(<Scanner onLookup={async key=>{window.lookups.push(key);await new Promise(r=>setTimeout(r,60));if(key.kind==='manual'&&key.value==='0000123456789')throw Object.assign(new Error('Неоднозначный код'),{status:409})}}/>);
  window.unmount=()=>root.unmount();
 `);
 await build({root:temp,configFile:false,plugins:[],logLevel:'warn',esbuild:{jsx:'automatic'},build:{rollupOptions:{input:join(temp,'index.html')}}});
 const dist=join(temp,'dist');
 server=createServer(async(req,res)=>{
  const path=resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);
  if(!path.startsWith(dist+sep)&&path!==dist){res.writeHead(404).end();return}
  try{const file=path===dist?join(dist,'index.html'):path;
   res.writeHead(200,{'Content-Type':extname(file)==='.js'?'application/javascript':'text/html'}).end(await readFile(file));
  }catch{res.writeHead(404).end()}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const engine=process.env.USD_QA_BROWSER??'chromium';
 browser=await ({chromium,webkit})[engine].launch(getBrowserLaunchOptions());
 for(const width of (process.env.USD_QA_WIDTHS??'375,1440').split(',').map(Number)){
  const context=await browser.newContext({viewport:{width,height:820},serviceWorkers:'block'}),page=await context.newPage();
  const external=[],errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await context.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();external.push(route.request().url());return route.abort()});
  await page.addInitScript(rowMap=>{
   window.calls=0;window.stops=0;window.frame='foreign';window.mode='allow';window.constraints=null;
   const fixture=document.createElement('canvas');fixture.width=640;fixture.height=330;
   const create=()=>{
    window.calls++;const track=new EventTarget();track.stop=()=>window.stops++;
    return {getTracks:()=>[track],getVideoTracks:()=>[track]};
   };
   const media={getUserMedia:async c=>{window.constraints=c;
    if(window.mode==='deny')throw new DOMException('Denied','NotAllowedError');
    const stream=create();if(window.mode==='delay')await new Promise(r=>window.releaseCamera=r);return stream;
   }};
   Object.defineProperty(navigator,'mediaDevices',{value:media,configurable:true});
   Object.defineProperty(window,'BarcodeDetector',{value:undefined,configurable:true});
   const proto=HTMLVideoElement.prototype;
   Object.defineProperties(proto,{videoWidth:{get:()=>640},videoHeight:{get:()=>330},readyState:{get:()=>4},srcObject:{get(){return this.testStream},set(v){this.testStream=v}},play:{value:async()=>{}}});
   const original=CanvasRenderingContext2D.prototype.drawImage;
   CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
    if(source instanceof HTMLVideoElement){
     const fg=fixture.getContext('2d');fg.fillStyle='#fff';fg.fillRect(0,0,640,330);
     const tile=rowMap[window.frame]??[],isBar=tile.length===1;
     const sx=isBar?2:6,sy=isBar?120:sx;
     const x=Math.floor((fixture.width-(tile[0]?.length??0)*sx)/2),y=Math.floor((fixture.height-tile.length*sy)/2);
     fg.fillStyle='#000';tile.forEach((row,iy)=>Array.from(row,(v,ix)=>{if(v==='1')fg.fillRect(x+ix*sx,y+iy*sy,sx,sy)}));
     return original.call(this,fixture,...args);
    }
    return original.call(this,source,...args);
   };
  },rows);
  await page.goto(origin);const open=page.getByRole('button',{name:'Сканировать товар'}),manual=page.getByLabel('Артикул или штрихкод');
  await open.waitFor();assert.equal(await page.evaluate(()=>window.calls),0);
  await manual.fill('TSHIRT-M');await manual.press('Enter');await page.waitForFunction(()=>window.lookups.length===1);
  assert.deepEqual(await page.evaluate(()=>window.lookups.pop()),{kind:'manual',value:'TSHIRT-M'});
  await page.getByRole('button',{name:'Ищем…'}).waitFor({state:'hidden'});
  assert.equal(await manual.evaluate(e=>document.activeElement===e),true,'handheld reader must keep the field focused after a successful lookup');
  await page.keyboard.type('SECOND-M');await page.keyboard.press('Enter');await page.waitForFunction(()=>window.lookups.length===1);
  assert.deepEqual(await page.evaluate(()=>window.lookups.pop()),{kind:'manual',value:'SECOND-M'});
  await page.getByRole('button',{name:'Ищем…'}).waitFor({state:'hidden'});
  for(const [button,kind] of [['Как штрихкод','barcode'],['Как артикул','sku']]){
   await manual.fill('0000123456789');await manual.press('Enter');
   await page.getByRole('button',{name:button,exact:true}).click();
   await page.waitForFunction(kind=>window.lookups.some(key=>key.kind===kind&&key.value==='0000123456789'),kind);
   await page.getByRole('button',{name:'Ищем…'}).waitFor({state:'hidden'});await page.evaluate(()=>{window.lookups=[]});
  }
  await manual.fill('0000123456789');await manual.press('Enter');await page.getByRole('button',{name:'Как артикул',exact:true}).waitFor();await manual.fill('NEW');
  assert.equal(await page.getByRole('button',{name:'Как артикул',exact:true}).count(),0);await page.evaluate(()=>{window.lookups=[]});
  await page.evaluate(()=>{window.mode='deny'});await open.click();await page.getByRole('alert').filter({hasText:'Нет доступа к камере'}).waitFor();
  assert.equal(await manual.evaluate(e=>document.activeElement===e),true);
  await page.evaluate(()=>{window.mode='allow'});await open.click();await page.getByRole('alert').filter({hasText:'Это не этикетка товара'}).waitFor();
  assert.equal(await page.evaluate(()=>window.lookups.length),0);
  await page.evaluate(()=>{window.frame='c128'});await page.waitForFunction(()=>window.lookups.length===1);await open.waitFor();
  assert.deepEqual(await page.evaluate(()=>window.lookups[0]),{kind:'sku',value:'TSHIRT-M'});
  assert.equal(await page.evaluate(()=>window.stops),1);
  for(const [frame,expected] of [['canonical',{kind:'sku',value:'TSHIRT-XL'}],['legacy',{kind:'sku',value:'TSHIRT-L'}],['ean',{kind:'barcode',value:'4006381333931'}]]){
   await page.evaluate(frame=>{window.frame=frame;window.lookups=[]},frame);await open.click();await page.waitForFunction(()=>window.lookups.length===1);await open.waitFor();
   assert.deepEqual(await page.evaluate(()=>window.lookups[0]),expected);
  }
  assert.equal(await page.evaluate(()=>window.constraints.audio),false);
  assert.equal(await page.evaluate(()=>window.constraints.video.facingMode.ideal),'environment');
  await page.evaluate(()=>{window.mode='delay';window.lookups=[]});await open.click();await page.getByRole('button',{name:'Закрыть камеру'}).click();
  await page.evaluate(()=>window.releaseCamera());await page.waitForFunction(()=>window.stops===5);assert.equal(await page.evaluate(()=>window.lookups.length),0);
  await page.evaluate(()=>{window.mode='allow';window.frame='blank'});await open.click();await page.getByRole('status').filter({hasText:'Наведите камеру'}).waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await open.waitFor();assert.equal(await page.evaluate(()=>window.stops),6);
  await open.click();await page.getByRole('status').filter({hasText:'Наведите камеру'}).waitFor();await page.evaluate(()=>window.unmount());
  assert.equal(await page.evaluate(()=>window.stops),7);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log(engine,width,'EAN13, canonical and original Code128, original QR, non-stock QR ignored, hardware Enter, denied/delayed permission, release, pagehide and unmount OK');await context.close();
 }
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await rm(temp,{recursive:true,force:true})}
