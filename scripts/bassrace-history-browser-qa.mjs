// Built public athlete passport and archive: no real data, API requests mocked.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const dist=resolve(process.env.USD_ADMIN_DIST??'frontend/dist'),out=resolve(process.env.USD_QA_OUT??'/tmp/usd-history-display-qa');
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
const cls=(id,name,code)=>({id,name,code,unit:'DB',direction:{id:'spl',name:'SPL'}});
const plain=cls('ordinary','Стрит','SPL_STREET'),named=cls('named','Басс-рейс 129.9','HISTORIC'),coded=cls('coded','139.9','BASS_RACE_139.9'),cached=cls('cached','149.9','Бас_рейс-149.9');
const {code:_,...cachedWithoutCode}=cached;
const classes=[plain,named,coded,cached];
const result=(c,value,place)=>({id:'measurement-'+c.id,value,unit:'DB',place,registrationClass:{class:c}});
const profile={id:'synthetic-athlete',firstName:'Алексей',lastName:'Тестовый',city:'Тюмень',isPublic:true,cars:[],sportAwardsVisible:true,registrations:[{
 id:'reg',stage:{id:'stage',date:'2026-09-10',name:'Тестовый этап',season:{year:2026}},classes:classes.map(c=>({class:c})),results:[result(plain,140,4),result(named,171,1),result(coded,172,2),result(cachedWithoutCode,173,3)]
}]};
const title=(c,place)=>({id:'award-'+c.id,year:2026,seasonId:'season',seriesCode:'RU',classId:c.id,className:c.name,classCode:c.code,direction:c.direction.name,participantId:profile.id,firstName:profile.firstName,lastName:profile.lastName,protocolUrl:'/results?stageId=stage',place,sourceStageId:'stage',sourceStageName:'Тестовый этап',finalMeasure:{value:c===plain?140:171,unit:'DB'}});
const titles=[title(plain,1),title(named,1),title(coded,1),title(cached,2)];
const settings={features:{sportShowcase:true},branding:{siteName:'USD'},homepage:{blocks:[]},navigation:{},catalogs:{},legal:{}};
try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){
 const context=await browser.newContext({viewport:{width,height:width<600?840:900},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});
 await context.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 const errors=[],unexpected=[];
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname,m=r.request().method();
  if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue();
  if(!isCandidateApiRequest(u))return r.abort();
  const json=(value,status=200)=>r.fulfill({status,json:value});
  if(p==='/auth/refresh')return json({});
  if(p==='/auth/me')return json({},401);
  if(p==='/site-settings/public'||p==='/site-settings')return json({settings});
  if(p==='/participants/'+profile.id)return json(profile);
  if(p==='/sport-achievements/classifications')return json({data:titles.filter(row=>!u.searchParams.get('classId')||row.classId===u.searchParams.get('classId')),nextCursor:null});
  if(p==='/sport-achievements/filters')return json({years:[2026],classes});
  if(p.startsWith('/sport-achievements'))return json({data:[],nextCursor:null});
  if(p==='/market/status')return json({enabled:false});
  if(m!=='GET'){unexpected.push([m,p]);return json({message:'blocked fixture'},400);}
  return json([]);
 });
 const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 const geometry=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 await page.goto(origin+'/participants/'+profile.id);
 await page.getByRole('heading',{name:'Лучшие измерения',exact:true}).waitFor();
 const best=page.locator('.ath-best-grid').first();assert.match(await best.innerText(),/140/);assert.doesNotMatch(await best.innerText(),/17[123]|BassRace|Басс-рейс/);
 await page.getByRole('button',{name:'Карьера',exact:true}).click();
 const career=page.locator('.athlete-career');await career.waitFor();await career.getByRole('combobox',{name:'Направление'}).selectOption('BassRace');
 assert.match(await career.innerText(),/171/);assert.match(await career.innerText(),/172/);assert.match(await career.innerText(),/173/);assert.doesNotMatch(await career.innerText(),/Стрит/);await geometry();
 if(width===390||width===1440)await page.screenshot({path:join(out,engine+'-'+width+'-career.png'),fullPage:true});
 await page.getByRole('button',{name:'Награды',exact:true}).click();
 assert.equal(await page.getByText('Клуб 150+',{exact:true}).count(),0);
 await page.goto(origin+'/hall-of-fame?view=titles');
 const gallery=page.locator('.usd-title-season');await gallery.waitFor();
 await gallery.getByRole("button",{name:"BassRace",exact:true}).click();
 const race=gallery.locator('.usd-title-direction').filter({has:page.getByRole('heading',{name:'BassRace',exact:true})});
 await race.waitFor();assert.equal(await race.locator('button[data-class="named"]').count(),1);assert.equal(await race.locator('button[data-class="coded"]').count(),1);
 await race.locator('button[data-class="coded"]').click();assert.equal(await race.locator('button[data-class="coded"]').getAttribute('aria-pressed'),'true');
 assert.doesNotMatch(await race.innerText(),/171\s*дБ/);await geometry();
 if(width===390||width===1440)await page.screenshot({path:join(out,engine+'-'+width+'-gallery.png'),fullPage:true});
 await page.goto(origin+'/hall-of-fame?view=titles&classId=coded');
 await page.locator('.usd-title-season').waitFor();
 assert.equal(await page.getByRole('heading',{name:'BassRace',exact:true}).count(),1);assert.equal(await page.locator('button[data-class="ordinary"]').count(),0);await geometry();
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);await context.close();console.log(engine+' '+width+'px: public passport, BassRace career filter, award exclusion, archive and exact class filter PASS');
}}finally{await browser.close();await new Promise(r=>server.close(r))}
