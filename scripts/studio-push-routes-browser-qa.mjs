// Built application, exact notification destinations, private mock API.
// No service provider request and no content modification.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'));
const engine=process.env.USD_QA_BROWSER??'chromium';
const dist=resolve(process.env.USD_STUDIO_PUSH_DIST??'frontend/dist');
const out=resolve(process.env.PUSH_BROWSER_OUTPUT??'push-browser-qa');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(dist,'.'+new URL(req.url,'http://127.0.0.1').pathname);
 if(file!==dist&&!file.startsWith(dist+sep)){res.writeHead(403).end();return;}
 try{let body,type;try{body=await readFile(file);type=mime[extname(file)]}catch{body=await readFile(resolve(dist,'index.html'));type=mime['.html'];}
  res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await load('playwright')[engine].launch(getBrowserLaunchOptions());
const appId='a610630c-8e67-4314-a1cf-2d532c587244';
const profile={city:'Тюмень',services:['Установка'],verifiedOn:'2026-12-24',contactUrl:'https://example.test/contact',works:[]};
const app={id:appId,name:'Учебная студия',profile,description:'Учебный проект',state:'PENDING',partnerId:null,decisionReason:null,createdAt:'2026-12-24T11:00:00Z',resolvedAt:null};
const card={id:'studio-'+appId,name:'Подтверждённая учебная студия',description:'Учебный проект',profile,revision:'a'.repeat(64),isActive:true,isPublished:true,canComposeStudioWork:true,canManageStudioLogo:true,canManageStudioVisibility:true,ownerHidden:false,ownerVisibilityVersion:0,archivedWorks:[]};
try{
 for(const width of (process.env.USD_QA_WIDTHS??'390,1440').split(',').map(Number))for(const screen of ['admin','accepted','declined']){
  const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
  const faults=[],reads=[];
  try{
   const user={id:'fixture-studio-'+screen,email:'private@example.test',role:screen==='admin'?'ADMIN':'PARTICIPANT',participantId:'fixture-participant'};
   await ctx.route('**/*',async r=>{
    const url=new URL(r.request().url()),p=url.pathname;
    if(url.origin===base)return r.continue();
    if(!isCandidateApiRequest(url))return r.abort();
    const cors={'access-control-allow-origin':base,'access-control-allow-credentials':'true','cache-control':'no-store'};
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{...cors,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']??'*'}});
    const reply=json=>r.fulfill({json,headers:cors});
    if(p==='/auth/refresh')return reply({user,accessToken:'fixture-token'});
    if(p==='/auth/me')return reply(user);
    if(p==='/auth/legal-consent')return reply({legalReady:true});
    if(p==='/site-settings'||p==='/site-settings/public')return reply({settings:{branding:{siteName:'USD'},features:{usdPro:true},legal:{},homepage:{blocks:[]},partners:[],catalogs:{}}});
    if(p==='/studio-applications/admin'){assert.equal(screen,'admin');reads.push(p);return reply({items:[app],hasMore:false});}
    if(p==='/studio-applications/me/cabinet'){assert.notEqual(screen,'admin');reads.push(p);return reply({items:screen==='accepted'?[card]:[]});}
    if(p==='/studio-applications/me'){assert.notEqual(screen,'admin');reads.push(p);return reply({items:[{...app,state:'DECLINED',resolvedAt:'2026-12-24T11:01:00Z',decisionReason:'Учебная причина — только в кабинете.'}]});}
    if(r.request().method()!=='GET')return r.abort();
    return reply([]);
   });
   const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>faults.push(String(e)));
   const path=screen==='admin'?'/admin/partners?section=usd-pro':screen==='accepted'?'/usd-pro?view=studios&cabinet=1':'/usd-pro?view=studios&apply=1';
   await page.goto(base+path);
   await page.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:2000}).catch(()=>{});
   if(screen==='admin'){
    const queue=page.getByRole('region',{name:'Заявки студий автозвука'});
    await queue.getByRole('heading',{name:'Учебная студия · Тюмень'}).waitFor();
    assert.ok(reads.includes('/studio-applications/admin'));
   }else if(screen==='accepted'){
    const cabinet=page.getByRole('region',{name:'Кабинет студии',exact:true});
    await cabinet.getByText(card.name,{exact:true}).waitFor();
    assert.ok(reads.includes('/studio-applications/me/cabinet'));
   }else{
    await page.getByRole('heading',{name:'Мои заявки',exact:true}).waitFor();
    await page.getByText('Учебная причина — только в кабинете.',{exact:true}).waitFor();
    assert.ok(reads.includes('/studio-applications/me'));
   }
   assert.equal(new URL(page.url()).pathname+new URL(page.url()).search,path);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
   assert.deepEqual(faults,[]);
   await page.screenshot({path:resolve(out,engine+'-studio-push-'+screen+'-'+width+'.png')});
   console.log(engine+' '+width+' '+screen+': exact studio notification landing');
  }finally{await ctx.close();}
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
