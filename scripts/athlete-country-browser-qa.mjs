import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-athlete-country-browser');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://127.0.0.1');
 if(u.pathname==='/usd-maintenance-status'||u.pathname==='/usd-maintenance-ready')return res.writeHead(204,{'X-USD-Maintenance':'idle'}).end();
 const p=resolve(dist,'.'+decodeURIComponent(u.pathname));if(p!==dist&&!p.startsWith(dist+sep))return res.writeHead(403).end();
 const f=p===dist||!extname(p)?join(dist,'index.html'):p;res.writeHead(200,{'Content-Type':mime[extname(f)]??'application/octet-stream'}).end(await readFile(f));
}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const pw=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright'),engine=process.env.USD_BROWSER_ENGINE??'chromium',browser=await pw[engine].launch(getBrowserLaunchOptions());
const uid='synthetic-country-user',pid='synthetic-country-athlete',token='a'.repeat(48);
const user={id:uid,email:'athlete@example.invalid',role:'PARTICIPANT',participantId:pid,emailVerifiedAt:'2026-01-01',isActive:true};
const countries=[{code:'RU',name:'Россия'},{code:'KZ',name:'Казахстан'}],kz=countries[1],ru=countries[0];
const profile={id:pid,user:{id:uid,email:user.email},firstName:'Алексей',lastName:'Тестовый',city:'Тюмень',team:'Bass Crew',birthDate:'1992-02-14',phone:'+79000000000',isPublic:true,cars:[],registrations:[],sportAwardsVisible:false,ownedStudios:[]};
const endpoint='/participants/me/represented-country',v='publication-v1@legal-document-photoProfileConsent-fixture',publicPath='/participants/'+pid,qrPath='/participants/usd-id/'+token;
const personal='/participant?tab=profile&section=personal';
async function session(width,authenticated){
 const context=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});
 await context.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 const state={enabled:true,published:kz,representation:kz,publish:true,private:false,revision:'a462ee6f-9806-44ce-80bd-685ea3b23ec4',reads:0,writes:[],unexpected:[],errors:[]};
 const data=()=>({enabled:state.enabled,participantId:pid,countries,representation:state.representation,revision:state.revision,publicationVersion:v,canPublish:true,publish:state.publish,publicVisible:state.publish});
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
  if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();
  if(!isCandidateApiRequest(u))return r.abort();
  const json=(value,status=200)=>r.fulfill({status,json:value});
  if(p==='/auth/refresh')return json(authenticated?{accessToken:'synthetic',user}:{});
  if(p==='/auth/me')return json(authenticated?user:{},authenticated?200:401);
  if(p==='/site-settings/public'||p==='/site-settings')return json({settings:{branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},catalogs:{},legal:{},features:{sportPosters:false}}});
  if(p===publicPath||p===qrPath)return state.private?json({message:'Not found'},404):json({...profile,...(state.enabled?{representedCountry:state.published}:{})});
  if(p==='/participants/me')return json({participant:{...profile,...(state.enabled?{representedCountry:state.representation}:{})}});
  if(p===endpoint&&m==='GET'){state.reads++;return json(data())}
  if(p===endpoint&&m==='PATCH'){
   const body=r.request().postDataJSON();state.writes.push(body);
   assert.deepEqual(body,{countryCode:'RU',publish:true,expectedRevision:state.revision,publicationVersion:v});
   state.representation=ru;state.published=ru;state.publish=true;state.revision='b462ee6f-9806-44ce-80bd-685ea3b23ec4';return json(data());
  }
  if(p==='/participants/me/publication-consent')return json({participantId:pid,publicProfileEnabled:true});
  if(p==='/participants/me/historical-final-configuration')return json({required:false});
  if(p==='/auth/legal-consent'||p==='/auth/protocol-consent')return json({legalReady:false});
  if(p==='/auth/newsletter-consent')return json({consent:false});
  if(p==='/market/status')return json({enabled:false});
  if(m!=='GET'){state.unexpected.push([m,p]);return json({message:'blocked fixture'},400)}
  return json([]);
 });
 const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>state.errors.push(e.message));return {context,page,state};
}
const geometry=async page=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
const shot=(page,width,name)=>page.screenshot({path:join(out,engine+'-'+width+'-'+name+'.png'),fullPage:true});
const restore=async(page)=>{await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));assert.equal(await page.locator('.ath-country-badge').count(),0);await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})))};
async function publicFlow(width){
 const {context,page,state}=await session(width,false);
 try{
  await page.goto(origin+publicPath);
  const badge=page.locator('.ath-profile .ath-country-badge');
  await badge.getByText('Казахстан',{exact:true}).waitFor();await geometry(page);
  if(width===390||width===1440)await shot(page,width,'public-passport');
  state.published=null;await restore(page);
  await badge.getByText('Страна не указана в публичном паспорте',{exact:true}).waitFor();
  assert.equal(await badge.getByText('Казахстан',{exact:true}).count(),0);
  state.published=kz;await page.goto(origin+'/usd-id/'+token);
  const qr=page.locator('.usd-id-public-landing .ath-country-badge');await qr.getByText('Казахстан',{exact:true}).waitFor();await geometry(page);
  if(width===390||width===1440)await shot(page,width,'usd-id');
  state.private=true;await restore(page);await page.getByText(/Публичный профиль недоступен/).waitFor();
  assert.equal(await qr.count(),0);assert.deepEqual(state.errors,[]);assert.deepEqual(state.unexpected,[]);
 }finally{await context.close()}
}
async function ownerFlow(width){
 const {context,page,state}=await session(width,true);
 try{
  await page.goto(origin+personal);
  const panel=page.getByRole('region',{name:'Страна представительства'});
  await panel.getByRole('combobox',{name:'Страна',exact:true}).waitFor();
  assert.equal(await panel.getByRole('combobox').inputValue(),'KZ');await panel.scrollIntoViewIfNeeded();
  await geometry(page);if(width===390||width===1440)await panel.screenshot({path:join(out,engine+'-'+width+'-owner-editor.png')});
  await panel.getByRole('combobox').selectOption('RU');
  const checkbox=panel.getByRole('checkbox');assert.equal(await checkbox.isChecked(),false);
  await checkbox.check();await panel.getByRole('button',{name:'Сохранить страну'}).click();
  await panel.getByText('Страна представительства сохранена.',{exact:true}).waitFor();
  await panel.locator('.ath-country-badge').getByText('Россия',{exact:true}).waitFor();assert.equal(state.writes.length,1);
  // A disabled old/new server does not expose a useless editor or request the endpoint.
  const reads=state.reads;state.enabled=false;await page.goto(origin+personal);
  await page.locator('.member-personal-profile').waitFor();
  assert.equal(await page.locator('.athlete-country-editor').count(),0);assert.equal(state.reads,reads);
  assert.deepEqual(state.errors,[]);assert.deepEqual(state.unexpected,[]);
 }finally{await context.close()}
}
try{
 for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){
  await publicFlow(width);await ownerFlow(width);
  console.log(engine,width,'passport and USD ID country, withdrawal/reload, explicit owner opt-in and disabled gate PASS');
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
