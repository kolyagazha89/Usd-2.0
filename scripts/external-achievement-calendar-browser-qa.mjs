// Actual candidate browser, synthetic account only. No write request allowed.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const playwright=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.DIST||'frontend/dist'),out=resolve(process.env.DEST||'external-achievement-calendar-browser-qa');
const engine=process.env.ENGINE||'chromium';
const files={'.css':'text/css','.js':'text/javascript','.html':'text/html','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer(async(req,res)=>{try{
 const pathname=new URL(req.url,'http://localhost').pathname,disk=resolve(dist,'.'+(extname(pathname)?pathname:'/index.html'));
 if(!disk.startsWith(dist+sep))return void res.writeHead(404).end();
 const content=await readFile(disk);res.writeHead(200,{'Content-Type':files[extname(disk)]??'application/octet-stream'}).end(content);
}catch{res.writeHead(404).end()}});
await mkdir(out,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await playwright[engine].launch(getBrowserLaunchOptions());
const participant={id:'fixture-person',firstName:'Тестовый',lastName:'Участник',city:'Тюмень',isPublic:true};
const user={id:'fixture-user',email:'fixture@example.invalid',role:'PARTICIPANT',participantId:participant.id};
const empty={data:[],nextCursor:null},cases=[];
try {
 for(const [index,width] of (process.env.WIDTHS||'375,390,430,768,1024,1440,1920').split(',').map(Number).entries()){
  const timezoneId=index%2===0?'Asia/Yekaterinburg':'America/Los_Angeles';
  const context=await browser.newContext({viewport:{width,height:900},timezoneId,serviceWorkers:'block',reducedMotion:'reduce'});
  try{
   const errors=[],writes=[];
   await context.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
   await context.route('**/*',async r=>{
    const request=r.request(),url=new URL(request.url()),p=url.pathname;
    if(url.origin===base)return r.continue();
    if(!isCandidateApiRequest(url))return r.abort();
    if(request.method()!=='GET'&&p!=='/auth/refresh'){writes.push(p);return r.fulfill({status:405,json:{}});}
    let value=[];
    if(p==='/auth/refresh')value={accessToken:'synthetic-only',user};
    else if(p==='/participants/me')value={participant};
    else if(p==='/participants/me/publication-consent')value={participantId:participant.id,publicProfileEnabled:true};
    else if(p==='/participants/me/historical-final-configuration')value={required:false};
    else if(p==='/auth/legal-consent'||p==='/auth/protocol-consent')value={legalReady:false};
    else if(p==='/site-settings'||p==='/site-settings/public')value={settings:{branding:{},catalogs:{},legal:{},homepage:{}}};
    else if(['/sport-achievements/me','/sport-achievements/classifications/me','/external-achievements/me'].includes(p))value=empty;
    else if(p.startsWith('/media/'))value={url:''};
    return r.fulfill({json:value});
   });
   const page=await context.newPage();page.setDefaultTimeout(18000);page.on('pageerror',e=>errors.push(e.message));
   await page.clock.setFixedTime(new Date('2026-12-31T23:59:59Z'));
   await page.goto(base+'/participant?tab=profile&section=achievements');
   const ext=page.locator('section[aria-labelledby="external-own-title"]');
   const add=ext.getByRole('button',{name:'Добавить достижение'}),year=ext.locator('#external-year'),date=ext.locator('#external-eventDate');
   await add.click();await year.waitFor();
   assert.equal(await year.inputValue(),'2026');assert.equal(await year.getAttribute('max'),'2026');
   assert.equal(await date.getAttribute('max'),'2026-12-31');
   assert.equal(await year.evaluate(e=>e.validity.valid),true);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await ext.getByRole('button',{name:'Отмена',exact:true}).click();
   // Remain in the same loaded JS module. A fresh form must not use a
   // year cached during import or the browser's local calendar date.
   await page.clock.setFixedTime(new Date('2027-01-01T00:00:01Z'));
   await add.click();await year.waitFor();
   assert.equal(await year.inputValue(),'2027');assert.equal(await year.getAttribute('max'),'2027');
   assert.equal(await date.getAttribute('max'),'2027-01-01');
   await date.fill('2027-01-02');
   assert.equal(await date.evaluate(e=>e.validity.rangeOverflow),true);
   await date.fill('2027-01-01');
   assert.equal(await date.evaluate(e=>e.validity.valid),true);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   if([390,1440].includes(width)){await page.evaluate(()=>document.fonts.ready);await ext.screenshot({path:resolve(out,engine+'-'+width+'.png')});}
   cases.push({engine,width,timezoneId,beforeYear:2026,afterYear:2027,passed:true});
   console.log(engine,width,timezoneId,'UTC new-year form and no synthetic writes PASS');
  }finally{await context.close();}
 }
}finally{await writeFile(resolve(out,engine+'-results.json'),JSON.stringify(cases,null,2));await browser.close();await new Promise(r=>server.close(r));}
