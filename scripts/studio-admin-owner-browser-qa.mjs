// Built admin screens with isolated synthetic API fixtures; no production writes.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const engine=process.env.USD_BROWSER_ENGINE||'chromium',browser=await createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright')[engine].launch(getBrowserLaunchOptions());
const dist=resolve('frontend/dist'),out=resolve(process.env.USD_QA_SHOTS??'/tmp/usd-studio-admin-owner-shots');await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const server=createServer(async(req,res)=>{try{const file=resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(dist+sep)&&file!==dist)return res.writeHead(403).end();res.writeHead(200,{'Content-Type':mime[extname(file)||'.html']||'application/octet-stream'}).end(await readFile(extname(file)?file:resolve(dist,'index.html')))}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const canonical='studio-a610630c-8e67-4314-a1cf-2d532c587244',legacy='studio-b610630c-8e67-4314-a1cf-2d532c587244',manual='manual-studio',ownerPath='/studio-applications/admin/owner/';
const owner={participantId:'fixture-participant',name:'Александров Александр',hasPhoto:false,accountActive:true,publicProfile:false};
const profile={city:'Тюмень',services:['Настройка DSP'],verifiedOn:'2026-12-24',contactUrl:'https://example.test/contact',works:[]};
const studios=[{id:legacy,name:'Контур автозвука'},{id:manual,name:'Редакционная студия'}].map(row=>({...row,description:'Профессиональная настройка автомобильного звука',tier:'STUDIO',studioPlacement:'USD_PRO',isActive:true,isPublished:true,sortOrder:0,studioProfile:profile}));
const registry={id:canonical,name:'Акустическая мастерская',city:'Тюмень',description:'Проекты и настройка автомобильного звука',isPublished:true,isActive:true,ownerHidden:false,revision:'1'.repeat(64)};
const pending={id:'pending',name:'Новая заявка',profile,description:'Учебный проект',state:'PENDING',partnerId:null,decisionReason:null,submitter:{name:'Тестовый Отправитель',verifiedEmail:null,accountVerified:true,accountActive:true,participantId:'other-fixture',hasPhoto:false}};
const recording=process.env.USD_QA_RECORD==='1';
try{for(const width of getCandidateQaOptions().widths){
 const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});let release,cdp;const frames=[];
 try{
  let failCanonical=true,holdLegacy=true,ownerReads=0,writes=0;
  const user={id:'fixture-admin',email:'studio@example.invalid',role:'ADMIN'};
  await context.route('**/*',async r=>{
   const target=new URL(r.request().url()),path=target.pathname,method=r.request().method();if(target.origin===base)return r.continue();if(!isCandidateApiRequest(target))return r.abort();
   const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true','cache-control':'no-store','vary':'origin'};const reply=options=>r.fulfill({...options,headers:{...headers,...options.headers}});
   if(method==='OPTIONS')return reply({status:204,headers:{'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'content-type,authorization'}});
   if(path==='/auth/refresh')return reply({json:{user,accessToken:'fixture-token'}});if(path==='/auth/me')return reply({json:user});
   if(method!=='GET'){writes++;return reply({status:405,json:{}})}
   if(path==='/site-settings'||path==='/site-settings/public')return reply({json:{settings:{branding:{siteName:'USD'},features:{usdPro:true},legal:{},homepage:{blocks:[]},partners:studios,catalogs:{}}}});
   if(path==='/studio-applications/admin')return reply({json:{items:[pending],hasMore:false}});
   if(path==='/studio-applications/admin/registry')return reply({json:{enabled:true,items:[registry],page:Number(target.searchParams.get('page')),hasMore:false}});
   if(path.startsWith(ownerPath)){ownerReads++;const id=decodeURIComponent(path.slice(ownerPath.length));
    if(id===canonical&&failCanonical)return reply({status:503,json:{}});
    if(id===legacy&&holdLegacy)await new Promise(r=>release=r);
    return reply({json:{studioId:id,owner:id===manual?null:id===canonical?{...owner,publicProfile:true}:owner}});
   }
   return reply({json:[]});
  });
  const page=await context.newPage();page.setDefaultTimeout(15000);
  if(recording){
   assert.equal(engine,'chromium');cdp=await context.newCDPSession(page);
   cdp.on('Page.screencastFrame',event=>{frames.push({data:event.data,timestamp:Date.now()});void cdp.send('Page.screencastFrameAck',{sessionId:event.sessionId}).catch(()=>{})});
   await cdp.send('Page.startScreencast',{format:'jpeg',quality:80,maxWidth:width,maxHeight:900,everyNthFrame:1});
  }
  await page.goto(base+'/admin/partners?section=usd-pro');await page.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:1500}).catch(()=>{});
  const queue=page.getByRole('region',{name:'Заявки студий автозвука'});await queue.getByRole('link',{name:'Тестовый Отправитель'}).waitFor();
  assert.equal(await queue.getByRole('region',{name:'Владелец студии'}).count(),0,'pending sender is not an accepted owner');
  const canonicalCard=page.getByRole('region',{name:'Реестр самостоятельных студий'}).getByRole('region',{name:'Владелец студии'});
  await canonicalCard.getByRole('alert').waitFor();assert.equal(await canonicalCard.getByText('Владелец не привязан').count(),0,'failed read is not no owner');
  failCanonical=false;await canonicalCard.getByRole('button',{name:'Повторить'}).click();await canonicalCard.getByRole('link',{name:owner.name}).waitFor();
  assert.match(await canonicalCard.getByRole('link',{name:owner.name}).getAttribute('href'),/^\/admin\/participants\?view=fixture-participant/);
  await canonicalCard.getByText('Публичный профиль открыт').waitFor();
  if([390,1440].includes(width)){await canonicalCard.scrollIntoViewIfNeeded();await page.screenshot({path:resolve(out,engine+'-'+width+'-canonical.png')});}if(recording)await page.waitForTimeout(1400);
  await page.getByRole('button',{name:'Редактировать партнёра '+studios[0].name,exact:true}).click();
  const editor=page.getByRole('region',{name:'Владелец студии'});await editor.getByRole('status').waitFor();
  assert.equal(await editor.getByRole('link').count(),0,'loading must not show stale owner');
  for(let n=0;n<100&&!release;n++)await page.waitForTimeout(20);assert.ok(release,'owner request received');holdLegacy=false;release();release=null;
  await editor.getByRole('link',{name:owner.name}).waitFor();await editor.getByText('Публичный профиль закрыт').waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'legacy editor horizontal overflow');
  if([390,1440].includes(width)){await editor.scrollIntoViewIfNeeded();await page.screenshot({path:resolve(out,engine+'-'+width+'-legacy.png')});}
  if(recording)await page.waitForTimeout(1400);
  await page.getByRole('button',{name:'К списку',exact:true}).click();
  await page.getByRole('button',{name:'Редактировать партнёра '+studios[1].name,exact:true}).click();
  await page.getByRole('region',{name:'Владелец студии'}).getByText('Владелец не привязан',{exact:true}).waitFor();
  assert.equal(await page.getByRole('region',{name:'Владелец студии'}).getByRole('link').count(),0);assert.equal(writes,0);assert.ok(ownerReads>=4);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'manual editor horizontal overflow');
  if(recording)await page.waitForTimeout(1200);
  console.log(engine,width,'canonical error/retry/open + pending sender + legacy loading/private owner + manual no owner, no writes, no overflow PASS');
 }finally{
  if(release)release();
  if(cdp){await cdp.send('Page.stopScreencast').catch(()=>{});await cdp.detach().catch(()=>{});
   assert.ok(frames.length>4,'actual browser screencast captured');const tmp=await mkdtemp('/dev/shm/usd-studio-owner-record-');
   try{
    let manifest='';for(let i=0;i<frames.length;i++){const name='frame-'+i+'.jpg';await writeFile(resolve(tmp,name),Buffer.from(frames[i].data,'base64'));
     manifest+="file '"+name+"'\n"+"duration "+Math.max(.04,Math.min(3,((frames[i+1]?.timestamp??Date.now())-frames[i].timestamp)/1000)).toFixed(3)+"\n";}
    manifest+="file 'frame-"+(frames.length-1)+".jpg'\n";await writeFile(resolve(tmp,'frames.txt'),manifest);
    const video=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','concat','-safe','0','-i','frames.txt','-vf','fps=20,format=yuv420p','-an','-c:v','libx264','-movflags','+faststart',resolve(out,'USD-studio-owner-preview-'+width+'.mp4')],{cwd:tmp,encoding:'utf8'});assert.equal(video.status,0,video.stderr);
   }finally{await rm(tmp,{recursive:true,force:true})}
  }
  await context.close()
 }
}}finally{await browser.close();await new Promise(r=>server.close(r))}
