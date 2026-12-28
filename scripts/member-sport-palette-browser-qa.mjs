// Synthetic participant and public passport data. All non-local traffic is blocked.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const playwright=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.DIST||'frontend/dist'),out=resolve(process.env.DEST||'member-sport-palette-browser-qa');
const engine=process.env.ENGINE||'chromium',baseline=process.env.BASELINE==='1';
const files={'.css':'text/css','.js':'text/javascript','.html':'text/html','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer(async(req,res)=>{try{
 const pathname=new URL(req.url,'http://localhost').pathname;
 const disk=resolve(dist,'.'+(extname(pathname)?pathname:'/index.html'));
 if(!disk.startsWith(dist+sep))return void res.writeHead(404).end();
 const content=await readFile(disk);res.writeHead(200,{'Content-Type':files[extname(disk)]??'application/octet-stream'}).end(content);
}catch{res.writeHead(404).end()}});
await mkdir(out,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await playwright[engine].launch(getBrowserLaunchOptions());
const participant={id:'fixture-person',firstName:'Тестовый',lastName:'Участник',city:'Тюмень',isPublic:true};
const user={id:'fixture-user',email:'fixture@example.invalid',role:'PARTICIPANT',participantId:participant.id};
const car={id:'fixture-car',brand:'Lada',model:'2107',isActive:true,isPublic:true,configurations:[]};
const klass={id:'fixture-spl',name:'SPL A',direction:{name:'SPL'},unit:'DB'};
const entry=(id,value,place,date)=>({id,status:'ACTIVE',participantNumber:35,carId:car.id,car,stageId:'stage-'+id,stage:{id:'stage-'+id,name:'Этап '+id,date,city:'Тюмень',status:'COMPLETED',resultsPublishedAt:date,season:{year:2026}},numbers:[{id:'num-'+id,number:35}],classes:[{id:'rc-'+id,class:klass}],results:[{id:'res-'+id,registrationClassId:'rc-'+id,registrationClass:{class:klass},value,unit:'DB',place}]});
const registrations=[entry('a',150.2,3,'2026-06-05'),entry('b',153.4,1,'2026-11-28')];
const snapshot=el=>{const s=getComputedStyle(el);return {background:s.backgroundImage,fill:s.backgroundColor,border:s.borderTopColor,radius:s.borderTopLeftRadius,color:s.color}};
const verify=(style,reference,label)=>{for(const key of ['background','fill','border','radius','color'])assert.equal(style[key],reference[key],label+' '+key)};
const all=[];
try{
 for(const width of (process.env.WIDTHS||'390,1440').split(',').map(Number)){
  const context=await browser.newContext({viewport:{width,height:width<600?844:1000},serviceWorkers:'block',reducedMotion:'reduce'});
  let populated=false;const errors=[];
  try{
   await context.addInitScript(()=>localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2'));
   await context.route('**/*',route=>{
    const request=route.request(),url=new URL(request.url()),p=url.pathname;
    if(url.origin===base)return route.continue();
    if(!isCandidateApiRequest(url))return route.abort();
    if(request.method()!=='GET'&&p!=='/auth/refresh')return route.fulfill({status:405,json:{}});
    let value=[];
    if(p==='/auth/refresh')value={accessToken:'synthetic-only',user};
    else if(p==='/participants/me')value={participant};
    else if(p==='/participants/me/cars')value=[car];
    else if(p==='/registrations/me')value=populated?registrations:[];
    else if(p==='/participants/me/historical-final-configuration')value={required:false};
    else if(p==='/auth/legal-consent')value={legalReady:false};
    else if(p==='/site-settings'||p==='/site-settings/public')value={settings:{branding:{},catalogs:{},legal:{},homepage:{}}};
    else if(p==='/participants/'+participant.id)value={...participant,cars:[car],registrations};
    else if(p.startsWith('/media/'))value={url:''};
    return route.fulfill({json:value});
   });
   const page=await context.newPage();page.setDefaultTimeout(16000);page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'/participant');const empty=page.locator('.member-sport-empty');await empty.waitFor();await page.evaluate(()=>document.fonts.ready);
   const reference=await page.locator('.member-readiness').evaluate(snapshot),metrics=await page.locator('.member-sport-metrics').evaluate(snapshot),emptyStyle=await empty.evaluate(snapshot);
   if(!baseline){verify(metrics,reference,'metrics');verify(emptyStyle,reference,'empty')}
   await page.locator('.member-sport-overview').screenshot({path:resolve(out,engine+'-'+width+'-empty.png')});
   populated=true;await page.reload();await page.getByRole('heading',{name:'Динамика результатов',exact:true}).waitFor();await page.evaluate(()=>document.fonts.ready);
   const panelStyles=await page.locator('.member-sport-overview .ath-panel').evaluateAll((els,fun)=>els.map(el=>{const s=getComputedStyle(el);return {background:s.backgroundImage,fill:s.backgroundColor,border:s.borderTopColor,radius:s.borderTopLeftRadius,color:s.color}}));
   const chart=await page.locator('.member-sport-overview .ath-chart').evaluate(snapshot),chartSurface=baseline?null:await page.locator('.member-sport-overview .member-progress-board').evaluate(snapshot),award=await page.locator('.ath-awards svg').first().evaluate(el=>getComputedStyle(el).color);
   if(!baseline){for(const [i,panel] of panelStyles.entries())verify(panel,reference,'populated panel '+i);const deep=await page.locator('.member-sport-overview').evaluate(el=>getComputedStyle(el).getPropertyValue('--usd-member-deep').trim());assert.equal(chartSurface.fill,'rgb('+[parseInt(deep.slice(1,3),16),parseInt(deep.slice(3,5),16),parseInt(deep.slice(5,7),16)].join(', ')+')');assert.equal(chart.fill,'rgba(0, 0, 0, 0)');assert.equal(chart.radius,'0px');assert.equal(award,'rgb(227, 186, 112)')}
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'dashboard overflow');
   await page.locator('.member-sport-overview').screenshot({path:resolve(out,engine+'-'+width+'-populated.png')});
   await page.goto(base+'/participant?tab=cars');const toggle=page.locator('.member-car-progress-toggle').first();await toggle.waitFor();await toggle.click();
   const carPanel=page.locator('.member-car-sport .ath-panel').first();await carPanel.waitFor();const carStyle=await carPanel.evaluate(snapshot),carChart=await page.locator('.member-car-sport .ath-chart').first().evaluate(snapshot),carSurface=baseline?null:await page.locator('.member-car-sport .member-progress-board').first().evaluate(snapshot);
   if(!baseline){verify(carStyle,reference,'garage progress');assert.equal(carChart.fill,chart.fill);assert.equal(carChart.radius,'0px');verify(carSurface,chartSurface,'garage progress board')}
   await carPanel.screenshot({path:resolve(out,engine+'-'+width+'-car.png')});
   await page.goto(base+'/participants/'+participant.id);const publicPanel=page.locator('.usd-live .ath-panel').first();await publicPanel.waitFor();await page.evaluate(()=>document.fonts.ready);
   const publicStyle=await publicPanel.evaluate(snapshot),publicChart=await page.locator('.usd-live .ath-chart').first().evaluate(snapshot);
   if(!baseline){assert.notDeepEqual(publicStyle,reference,'public passport style must not be changed into member skin');if(process.env.BASELINE_RESULTS){const prev=JSON.parse(await readFile(process.env.BASELINE_RESULTS,'utf8')).find(row=>row.width===width);assert.deepEqual(publicStyle,prev.publicStyle,'public panel unchanged');assert.deepEqual(publicChart,prev.publicChart,'public chart unchanged')}}
   assert.deepEqual(errors,[],'no page errors');
   await publicPanel.screenshot({path:resolve(out,engine+'-'+width+'-public.png')});
   all.push({width,reference,metrics,emptyStyle,panelStyles,chart,chartSurface,award,carStyle,carChart,carSurface,publicStyle,publicChart});console.log(engine,width,'member cards, complete sport, expanded car, unchanged public passport');
  }finally{await context.close()}
 }
 await writeFile(resolve(out,engine+'-results.json'),JSON.stringify(all,null,2));
}finally{await browser.close();await new Promise(r=>server.close(r))}
