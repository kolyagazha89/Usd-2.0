import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const engine=process.env.USD_BROWSER_ENGINE||'chromium';
const {[engine]:browserType}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.USD_NAV_DIST||'frontend/dist'),shots=process.env.USD_QA_SHOTS;
if(shots)await mkdir(shots,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const server=createServer(async(req,res)=>{
 try{const p=resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);
  if(!p.startsWith(dist+sep)&&p!==dist)return res.writeHead(403).end();
  const ext=extname(p)||'.html',data=await readFile(extname(p)?p:resolve(dist,'index.html'));
  res.writeHead(200,{'Content-Type':mime[ext]||'application/octet-stream'}).end(data)
 }catch{res.writeHead(404).end()}
});
const names=['Контур автозвука','Мастерская профессиональной настройки автомобильного звука'];
const studios=names.map((name,index)=>({id:'studio-a0000000-0000-4000-8000-00000000000'+(index+1),name,description:'Настраиваем автомобильный звук.',tier:'STUDIO',studioPlacement:'USD_PRO',isActive:true,isPublished:true,studioProfile:{city:'Тюмень',verifiedOn:'2025-01-01',contactUrl:'https://example.test/studio',services:['Настройка DSP'],works:[]}}));
const profile={id:'owner',firstName:'Александр',lastName:'Александров',city:'Тюмень',team:'Команда USD',cars:[],registrations:[],ownedStudios:studios.map(({id,name})=>({id,name}))};
const settings={features:{usdPro:true},homepage:{blocks:[]},branding:{},partners:studios,legal:{},navigation:{items:[]}};
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port,browser=await browserType.launch(getBrowserLaunchOptions());
try{for(const width of getCandidateQaOptions().widths){
 const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin===base)return r.continue();if(!isCandidateApiRequest(u))return r.abort();
  const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true','cache-control':'no-store'};
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'content-type'}});
  if(u.pathname==='/auth/refresh'||u.pathname==='/auth/me'||u.pathname==='/participants/private')return r.fulfill({status:u.pathname.endsWith('/private')?404:401,headers,json:{}});
  const data=u.pathname==='/site-settings/public'?{settings}:u.pathname==='/participants/owner'?profile:
   u.pathname==='/participants/regular'?{...profile,id:'regular',ownedStudios:[]}:u.pathname==='/participants/legacy'?{...profile,id:'legacy',ownedStudios:undefined}:[];
  return r.fulfill({headers,json:data});
 });
 const p=await context.newPage();p.setDefaultTimeout(15000);
 await p.goto(base+'/participants/owner');await p.getByRole('heading',{name:'Александров Александр',exact:true}).waitFor();
 const cookie=p.getByRole('button',{name:'Только необходимые',exact:true});if(await cookie.isVisible())await cookie.click();
 const badge=p.getByRole('region',{name:'Владелец студии'});await badge.waitFor();
 assert.equal(await badge.getByRole('link').count(),2);
 for(const studio of studios){
  const link=badge.getByRole('link',{name:studio.name,exact:true});
  assert.equal(await link.getAttribute('href'),'/usd-pro?view=studios&studio='+studio.id);
  const b=await link.boundingBox();assert.ok(b.height>=44&&b.x>=0&&b.x+b.width<=width+1,JSON.stringify(b));
 }
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
 if(shots)await p.screenshot({path:resolve(shots,engine+'-'+width+'.png')});
 await badge.getByRole('link',{name:names[0],exact:true}).click();
 await p.waitForURL(/\/usd-pro\?view=studios&studio=/);
 await p.getByRole('article',{name:'Карточка студии'}).waitFor();
 await p.getByRole('heading',{name:names[0],exact:true}).waitFor();
 for(const path of ['/participants/regular','/participants/legacy','/participants/private']){
  await p.goto(base+path);await p.getByRole('heading',{name:path.endsWith('private')?'Профиль недоступен':'Александров Александр',exact:true}).waitFor();
  assert.equal(await p.locator('.ath-studio-owner').count(),0);
 }
 await context.close();console.log(engine,width,'owner links, long names, private/nonowner absence and navigation OK');
}}finally{await browser.close();await new Promise(r=>server.close(r))}
