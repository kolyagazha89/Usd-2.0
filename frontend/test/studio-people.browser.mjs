// Isolated real Chromium/WebKit rendering of the two production identity components.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {getBrowserLaunchOptions} from '../../scripts/browser-qa-config.mjs';
const require=createRequire(resolve(process.env.USD_BROWSER_TOOLING??'node_modules','package.json'));
const engines=require('playwright');
const fixture=await readFile(new URL('../../scripts/qa-fixtures/studio-portrait.png',import.meta.url));
const id='studio-00000000-0000-4000-8000-000000000001',person='fixture-person';
const name='Очень Длинная Фамилия Проверенного Владельца Студии';
const owner={participantId:person,name,hasPhoto:true};
const code=await build({stdin:{resolveDir:resolve('src/studios'),loader:'tsx',contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {StudioApplicationSender,StudioPublicOwner} from './StudioPeople';
 import {AdminNavigationContext} from '../admin/AdminEntityLink';
 import {PremiumNavigation} from '../public/PremiumUI';
 const submitter={name:${JSON.stringify(name)},verifiedEmail:null,accountVerified:true,accountActive:true,participantId:'${person}',hasPhoto:true};
 const fallback={name:null,verifiedEmail:'synthetic@example.invalid',accountVerified:true,accountActive:true,participantId:null,hasPhoto:false};
 const navigate=href=>history.pushState({},'',href);
 createRoot(document.getElementById('root')).render(<main><PremiumNavigation.Provider value={navigate}><section className="fixture-card"><h1>Публичная студия</h1><StudioPublicOwner studioId="${id}"/></section></PremiumNavigation.Provider><AdminNavigationContext.Provider value={{go:navigate,path:'/admin/partners?section=usd-pro'}}><section className="fixture-card"><h2>Заявки студий</h2><StudioApplicationSender submitter={submitter}/><StudioApplicationSender submitter={fallback}/><StudioApplicationSender/></section></AdminNavigationContext.Provider></main>);
 `},bundle:true,format:'esm',jsx:'automatic',write:false,outdir:'fixture',plugins:[{name:'synthetic-studio-api',setup(b){
 b.onResolve({filter:/^\.\.\/api$/},()=>({path:'studio-people-api',namespace:'studio-people-fixture'}));
 b.onLoad({filter:/.*/,namespace:'studio-people-fixture'},()=>({loader:'js',contents:`
  export const apiReadStudioCatalog=path=>fetch(path,{cache:'no-store'}).then(response=>{if(!response.ok)throw Error('unavailable');return response.json()});
  export const getPublicEntityPhotoUrl=(_type,id)=>'/public-photo/'+encodeURIComponent(id);
  export const getMediaUrl=async(_type,id)=>'/admin-photo/'+encodeURIComponent(id);
  export const releasePrivateMediaUrl=()=>{};
 `}));
 }}]});
const script=code.outputFiles.find(file=>file.path.endsWith('.js')).contents,css=code.outputFiles.find(file=>file.path.endsWith('.css')).contents;
let state=owner,ownerReads=0,photos=[];
const server=createServer((req,res)=>{
 if(req.url===('/studios/public/'+id+'/owner')){ownerReads++;res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({owner:state}));return}
 if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'application/javascript'}).end(script);return}
 if(req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'}).end(css);return}
 if(req.url==='/public-photo/'+person||req.url==='/admin-photo/'+person){photos.push(req.url);res.writeHead(200,{'Content-Type':'image/png'}).end(fixture);return}
 res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>*{box-sizing:border-box}body{margin:0;background:#11141a;color:#e3e7ed;font:16px system-ui}main{max-width:920px;margin:auto;padding:16px}.fixture-card{background:#1b2029;padding:16px;border-radius:10px;margin-bottom:16px;min-width:0}h1,h2{font-size:20px;margin-top:0}.admin-entity-link{color:inherit}</style><div id="root"></div><script type="module" src="/fixture.js"></script>');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
try{
 for(const engine of (process.env.USD_QA_BROWSER??'chromium,webkit').split(',')){
  const browser=await engines[engine].launch(getBrowserLaunchOptions());
  try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){
   state=owner;ownerReads=0;photos=[];
   const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
   try{
    await page.goto(origin+'/admin/partners?section=usd-pro');
    const card=page.getByRole('region',{name:'Владелец студии'}),publicLink=card.getByRole('link',{name});
    await publicLink.waitFor();assert.equal(await publicLink.getAttribute('href'),'/participants/'+person);
    await card.locator('img').evaluate(img=>img.decode());
    const admin=page.getByText('Отправитель заявки',{exact:true});assert.equal(await admin.count(),3);
    const sender=page.locator('.studio-person-admin').first();
    await sender.getByRole('link',{name}).waitFor();assert.match(await sender.getByRole('link',{name}).getAttribute('href'),/^\/admin\/participants\?view=fixture-person/);
    await sender.locator('img').evaluate(img=>img.decode());
    await page.getByText('synthetic@example.invalid',{exact:true}).waitFor();
    assert.equal(await page.locator('.studio-person-admin').nth(1).locator('a').count(),0);
    assert.ok(photos.includes('/public-photo/'+person)&&photos.includes('/admin-photo/'+person));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    if(process.env.USD_QA_SHOTS&&[390,1440].includes(width)){await mkdir(process.env.USD_QA_SHOTS,{recursive:true});await page.screenshot({path:resolve(process.env.USD_QA_SHOTS,'studio-people-'+engine+'-'+width+'.png')})}
    // BFCache refresh must clear prior identity and fetch the current authorised DTO.
    state=null;
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    await card.getByText('Публичный профиль недоступен',{exact:true}).waitFor();
    assert.equal(await card.getByRole('link').count(),0);assert.equal(await card.locator('img').count(),0);assert.ok(ownerReads>=2);
    assert.equal(await sender.getByRole('link',{name}).count(),1,'admin applicant remains distinct');
    state={...owner,hasPhoto:false};
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    await publicLink.waitFor();assert.equal(await card.locator('img').count(),0);
    await publicLink.click();await page.waitForURL(origin+'/participants/'+person);
    console.log(engine+' '+width+': admin applicant + public owner, real avatars, no overflow, private/BFCache fail closed and link navigation');
   }finally{await page.close()}
  }}finally{await browser.close()}
 }
}finally{await new Promise(r=>server.close(r))}
