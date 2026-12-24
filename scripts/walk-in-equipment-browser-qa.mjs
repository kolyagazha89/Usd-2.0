import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const engine=process.env.USD_BROWSER_ENGINE||'chromium';
if(!['chromium','webkit'].includes(engine))throw Error('Unsupported browser engine');
const pw=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const output=path.resolve(process.env.USD_WALK_IN_QA_OUTPUT||'candidate-browser-qa/walk-in-equipment');
await mkdir(output,{recursive:true});
const dist=fileURLToPath(new URL('../frontend/dist',import.meta.url));
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.zip':'application/zip','.json':'application/json'};
const server=createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  const file=path.resolve(dist,'.'+pathname);
  if(!file.startsWith(dist+path.sep)){res.writeHead(403).end();return;}
  let body,ext=path.extname(file);
  try{body=await readFile(file)}catch{
   if(pathname.startsWith('/downloads/')){res.writeHead(404).end();return;}
   body=await readFile(path.join(dist,'index.html'));ext='.html';
  }
  res.writeHead(200,{'Content-Type':types[ext]||'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await pw[engine].launch(getBrowserLaunchOptions());
const fixtureUser={id:'fixture-admin',role:'ADMIN',email:'synthetic@example.test'};
const stage={id:'stage',name:'Тестовый этап',city:'Тест',date:'2099-01-01',status:'PUBLISHED',stageNumber:1};
const person={id:'person',lastName:'Тестовый',firstName:'Спортсмен'};
const legal={legalApproved:true,legalVersion:'fixture',ipName:'fixture',privacyText:'fixture',consentText:'fixture',termsText:'fixture',documents:{officialProtocolConsent:{targetId:'legal-document-officialProtocolConsent-fixture',url:'/fixture'}}};
const makeClass=(id,name,zone)=>({classId:id,isActive:true,registrationEquipmentZone:zone,class:{id,name,isActive:true,direction:{id:id+'-dir',name:id==='sub'?'SPL':'BFSPL'},unit:'DB'}});
let count=0;
try{
 for(const width of (process.env.USD_CANDIDATE_QA_WIDTHS||'320,390,1440').split(',').map(Number)){
  for(const legacy of [false,true]){
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
   const writes=[],errors=[],api=[];
   const page=await context.newPage();page.setDefaultTimeout(7500);
   page.on('pageerror',e=>errors.push(String(e)));
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());if(url.origin===base)return route.continue();
    if(!isCandidateApiRequest(url))return route.abort();
    const p=url.pathname;api.push(p);let data=[];
    if(p==='/auth/me')data=fixtureUser;
    else if(p==='/auth/refresh')data={user:fixtureUser,accessToken:'synthetic'};
    else if(p==='/stages'||p==='/stages/public')data=[stage];
    else if(p==='/participants/lookup')data=[person];
    else if(p==='/site-settings/public')data={settings:{legal}};
    else if(p==='/stages/stage/classes')data=[makeClass('sub','Street',legacy?undefined:'SUB'),makeClass('front','BFSPL Light',legacy?undefined:'FRONT')];
    else if(p==='/participants/person/cars')data=[{id:'car',brand:'Lada',model:'Тестовая',configurations:[{name:'Сабвуфер',versions:[{id:'sub-v1',version:1,registrationEquipmentZones:legacy?undefined:['SUB']}]},{name:'Фронт',versions:[{id:'front-v1',version:1,registrationEquipmentZones:legacy?undefined:['FRONT']}]}]}];
    else if(p==='/registrations'&&route.request().method()==='POST'){writes.push(route.request().postDataJSON());return route.fulfill({status:200,json:{id:'fixture-created'}});}
    return route.fulfill({status:200,json:data});
   });
   try{
    await page.goto(base+'/admin/inspections?stageId=stage&register=1');
    await page.getByPlaceholder('Начните вводить фамилию или имя…').waitFor();
    const cookie=page.getByRole('button',{name:'Только необходимые',exact:true});if(await cookie.isVisible())await cookie.click();
    await page.getByPlaceholder('Начните вводить фамилию или имя…').fill('Тестовый');
    await page.getByRole('button',{name:/Тестовый Спортсмен/}).click();
    const identity=page.locator('#walk-in-identity');
    await identity.getByRole('combobox').click();await page.getByRole('option',{name:/Lada/}).click();
    const version=identity.locator('select').filter({has:page.locator('option[value="sub-v1"]')});
    await version.selectOption('sub-v1');
    assert.equal(await version.locator('option[value=""]').count(),0,'a car with a saved version must not offer a new draft');
    const summary=identity.getByRole('region',{name:'Готовность по направлениям'});
    await summary.waitFor();
    assert.match(await summary.innerText(),legacy?/SPL\s+Не проверено/:/SPL\s+Готово по оборудованию[\s\S]*BFSPL\s+Нужно заполнить/);
    for(const consent of await identity.locator('.consent-stack input[type=checkbox]').all())await consent.check();
    await page.getByRole('button',{name:'Продолжить',exact:true}).click();
    const classes=page.locator('#walk-in-classes'),sub=classes.getByRole('checkbox',{name:/^Street/}),front=classes.getByRole('checkbox',{name:/^BFSPL Light/});
    await sub.waitFor();assert.equal(await sub.isEnabled(),true);
    if(legacy){assert.equal(await front.isEnabled(),true);assert.equal(await classes.getByText('Не указана фронтальная акустика',{exact:false}).count(),0);count++;continue;}
    assert.equal(await front.isEnabled(),true);assert.match(await front.locator('..').innerText(),/Не указана фронтальная акустика/);
    await front.scrollIntoViewIfNeeded();
    const defer=classes.getByRole('checkbox',{name:'Оборудование для BFSPL Light заполнить позже'});
    assert.equal(await defer.isDisabled(),true);
    const geometry=()=>classes.locator('.stage-class-modal-list').evaluate(list=>({
     height:list.getBoundingClientRect().height,scroll:list.scrollTop,page:window.scrollY
    }));
    const before=await geometry();
    await front.check();
    await classes.getByRole('alert').waitFor();
    const after=await geometry();
    assert.equal(after.height,before.height,'class selection must not resize the list');
    assert.ok(Math.abs(after.scroll-before.scroll)<=1&&Math.abs(after.page-before.page)<=1,'class selection must not jump the list or page');
    await defer.check();assert.equal(await defer.isChecked(),true);
    await front.uncheck();assert.equal(await defer.isChecked(),false);
    await sub.check();const fast=page.getByRole('button',{name:'Зарегистрировать и к инспекции'});
    assert.equal(await fast.isEnabled(),true);
    await classes.getByRole('button',{name:'Изменить конфигурацию'}).click();await version.selectOption('front-v1');
    await page.getByRole('button',{name:'Продолжить',exact:true}).click();
    assert.equal(await sub.isChecked(),true);assert.equal(await sub.isEnabled(),true);assert.equal(await fast.isDisabled(),true);
    await classes.getByRole('alert').waitFor();
    await sub.uncheck();await front.check();assert.equal(await fast.isEnabled(),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    const heights=await front.locator('..').evaluate(label=>({name:label.querySelector('b').getBoundingClientRect().bottom,note:label.querySelector('small').getBoundingClientRect().top}));
    assert.ok(heights.note>=heights.name,'class name and equipment text must be on distinct lines');
    const contrast=await sub.locator('..').evaluate(label=>{
     const note=label.querySelector('small'),rgb=str=>str.match(/[\d.]+/g).slice(0,3).map(Number);
     const lum=values=>values.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
     let opacity=1;
     for(let el=note;el;el=el.parentElement)opacity*=Number(getComputedStyle(el).opacity);
     const bg=rgb(getComputedStyle(label).backgroundColor),fg=rgb(getComputedStyle(note).color);
     const text=lum(fg.map((c,i)=>c*opacity+bg[i]*(1-opacity))),back=lum(bg);
     return (Math.max(text,back)+.05)/(Math.min(text,back)+.05);
    });
    assert.ok(contrast>=4.5,'missing equipment explanation needs contrast >=4.5:1; actual '+contrast);
    console.log(engine,width,'reason contrast',contrast.toFixed(2));
    await classes.locator('.stage-class-modal-list').scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(output,engine+'-'+width+'.png')});
    await page.getByRole('button',{name:'Продолжить',exact:true}).click();
    await page.locator('#walk-in-review').getByText('Фронт · v1').waitFor();
    const submitted=page.waitForResponse(response=>new URL(response.url()).pathname==='/registrations'&&response.request().method()==='POST');
    await page.getByRole('button',{name:'Подтвердить и зарегистрировать'}).click();await submitted;
    assert.equal(writes.length,1);assert.deepEqual(writes[0].classIds,['front']);assert.equal(writes[0].configurationVersionId,'front-v1');
    assert.deepEqual(errors,[]);count++;
   }catch(error){console.error({url:page.url(),api,errors,view:(await page.locator('body').innerText()).slice(-1800)});throw error}
   finally{await context.close()}
  }
 }
 console.log(engine+': '+count+' passed');
}finally{await browser.close();await new Promise(r=>server.close(r))}
