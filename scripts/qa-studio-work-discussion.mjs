import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const browsers=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const engine=process.env.USD_BROWSER_ENGINE||'chromium';
if(engine!=='chromium'&&engine!=='webkit')throw new Error('Unsupported browser engine');
const output=path.resolve('candidate-browser-qa','studio-discussion'+(engine==='chromium'?'':'-'+engine));
await mkdir(output,{recursive:true});
const dist=path.resolve('frontend/dist');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  const file=path.resolve(dist,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(dist+path.sep))throw Error();
  const data=await readFile(file).catch(()=>readFile(path.join(dist,'index.html')));
  const contentType=types[path.extname(file)]??'text/html';
  res.writeHead(200,{'Content-Type':contentType});res.end(data);
 }catch{res.writeHead(404).end()}
});


const studioId='studio-620a890e-da82-4c28-a7a2-306a05bacfba',workId='02ac70f8-8846-4564-9ed0-9f737704d1a1',date='2026-01-02T12:00:00Z';
const user={id:'fixture-reader',email:'studio@example.invalid',role:'PARTICIPANT',participantId:'fixture-person'};
const work={id:workId,title:'Тихий монтаж усилителя',description:'Сняли обшивку и подобрали крепления.',url:'https://example.test/work'};
const studio={id:studioId,name:'Мастерская на Севере',tier:'STUDIO',isActive:true,isPublished:true,studioPlacement:'USD_PRO',
 studioProfile:{city:'Тюмень',verifiedOn:'2025-01-01',services:['Монтаж акустики'],contactUrl:'https://example.test/contact',works:[work]}};
const api='/studio-discussions/studios/'+studioId+'/works/'+workId,visit='/usd-pro/'+studioId+'/works/'+workId;
const browser=await browsers[engine].launch(getBrowserLaunchOptions());
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
try{
 for(const width of getCandidateQaOptions().widths){
  const c=await browser.newContext({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,reducedMotion:'reduce',serviceWorkers:'block'});
  try{
   const root={id:'fixture-comment',createdAt:date,updatedAt:date,body:'Какие крепления подошли для усилителя?',author:'Денис',authorParticipantId:'fixture-public-denis',likes:2,liked:false,replyCount:0};
   const replies=[];let signedIn=true,privateProfile=false,published=true,loginAttempts=0,memberReads=0;
   await c.addInitScript(()=>localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2'));
   await c.route('**/*',route=>{
    const url=new URL(route.request().url()),path=url.pathname,method=route.request().method();
    if(url.origin===origin)return route.continue();
    if(!isCandidateApiRequest(url))return route.abort();
    const send=(json,status=200)=>route.fulfill({json,status});
    if(method==='OPTIONS')return route.fulfill({status:204});
    if(path==='/auth/refresh')return signedIn?send({accessToken:'synthetic-fixture',user}):send({},401);
    if(path==='/auth/me')return signedIn?send(user):send({},401);
    if(path==='/auth/login'&&method==='POST'){
     assert.equal(route.request().postDataJSON().email,user.email);
     loginAttempts++;signedIn=true;
     return send({accessToken:'synthetic-fixture',user},201);
    }
    if(path==='/site-settings/public')return send({settings:{partners:published?[studio]:[],features:{usdPro:true},homepage:{blocks:[]}}});
    if(path===api+'/discussion'||path===api+'/discussion/me'){
     if(path.endsWith('/me'))memberReads++;
     return published?send({enabled:true,items:[{...root,replyCount:replies.length}],hasMore:false,likes:0,liked:false,canComment:signedIn&&!privateProfile}):send({},404);
    }
    if(path===api+'/comments/'+root.id+'/replies/me')return send({enabled:true,items:replies,hasMore:false});
    if(path===api+'/comments'&&method==='POST'){
     const msg=route.request().postDataJSON(); assert.equal(msg.replyToId,root.id);
     replies.push({...root,id:'fixture-reply',author:'Николай',authorParticipantId:user.participantId,likes:0,body:msg.body,mine:true,version:1});
     return send({id:'fixture-reply',version:1},201);
    }
    if(path===api+'/reaction'&&method==='PUT')return send({liked:true,likes:1});
    if(path===api+'/comments/'+root.id+'/reaction'&&method==='PUT')return send({liked:true,likes:3});
    return send([]);
   });
   const p=await c.newPage();p.setDefaultTimeout(9000);
   await p.goto(origin+visit);
   const area=p.getByRole('region',{name:'Обсуждение'});
   assert.equal(await area.getByRole('link',{name:'Денис',exact:true}).getAttribute('href'),'/participants/fixture-public-denis');
   await area.getByRole('button',{name:'Отметка «Нравится», 0'}).click();
   const workLike=area.getByRole('button',{name:'Отметка «Нравится», 1'});
   await workLike.waitFor();
   assert.equal(await workLike.getAttribute('aria-pressed'),'true');
   assert.equal(await workLike.evaluate(el=>el.classList.contains('u-primary')),false,'the like remains secondary to writing a comment');
   const heart=area.getByRole('button',{name:'Нравится комментарий',exact:true});
   await heart.click(); await area.getByRole('button',{name:'Нравится комментарий',pressed:true}).waitFor();
   await area.getByRole('button',{name:'Ответить',exact:true}).click();
   const form=area.getByRole('form',{name:'Новый ответ'});
   await form.getByRole('textbox').fill('Съёмный подиум под полом.');await form.getByRole('button',{name:'Отправить ответ'}).click();
   await area.getByText('Съёмный подиум под полом.',{exact:true}).first().waitFor();
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow at '+width);
   if(width===390||width===1440){
    const bounds=await area.evaluate(node=>{
     const h=document.querySelector('.p-public-header').getBoundingClientRect().bottom;
     window.scrollBy({top:node.getBoundingClientRect().top-h-30,behavior:'instant'});
     return {heading:node.querySelector('h2').getBoundingClientRect().top,head:h,
      form:node.querySelector('textarea').getBoundingClientRect().width};
    });
    assert.ok(bounds.heading>=bounds.head,'discussion heading is behind sticky header: '+JSON.stringify(bounds));
    assert.ok(bounds.form<=740,'desktop discussion field too wide: '+JSON.stringify(bounds));
    await p.screenshot({path:path.join(output,width+'.png')});
   }
   if(width===390||width===1440){
    privateProfile=true;await p.reload();
    await area.getByRole('link',{name:'Настройки профиля'}).waitFor();
    const profileLinks=area.locator('.garage-discussion-profile-links');
    for(const [name,href] of [['Настройки профиля','/participant?tab=profile&section=personal'],['Согласия на публикацию','/participant?tab=profile&section=consents']]){
     const link=profileLinks.getByRole('link',{name,exact:true});
     assert.equal(await link.getAttribute('href'),href);
     assert.ok(await link.evaluate(el=>el.getBoundingClientRect().height>=44&&getComputedStyle(el).textDecorationLine.includes('underline')));
     await p.keyboard.press('Tab');await link.focus();
     assert.equal(await link.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
    }
    await p.evaluate(()=>document.activeElement?.blur());
    await area.evaluate(node=>{const header=document.querySelector('.p-public-header').getBoundingClientRect().bottom; window.scrollBy({top:node.getBoundingClientRect().top-header-20,behavior:'instant'})});
    await p.screenshot({path:path.join(output,width+'-private-profile.png')});
    assert.equal(await area.getByRole('form',{name:'Новый комментарий'}).count(),0);
    assert.equal(await area.getByRole('button',{name:'Ответить',exact:true}).count(),0);
    assert.equal(await area.getByRole('button',{name:'Нравится комментарий',exact:true}).count(),0);
    assert.equal(await area.getByRole('button',{name:/Отметка «Нравится»/}).count(),0);
    privateProfile=false;
    signedIn=false;await p.reload();
    const link=area.getByRole('link',{name:/Войти и оценить/});await link.waitFor();
    assert.equal(new URL(await link.getAttribute('href'),origin).searchParams.get('next'),visit);
    assert.equal(await area.getByRole('button',{name:'Ответить',exact:true}).count(),0);
    published=false;
    await p.reload();await p.getByRole('heading',{name:'Работа недоступна'}).waitFor();
    assert.equal(await area.count(),0,'hidden work never mounts public discussion');
    published=true;
    await p.goto(origin+visit+'?utm_source=fixture');await link.waitFor();
    assert.equal(new URL(await link.getAttribute('href'),origin).searchParams.get('next'),visit);
    const beforeLoginReads=memberReads;
    await link.click();
    await p.waitForURL(url=>url.pathname==='/login'&&url.searchParams.get('next')===visit);
    await p.getByLabel('Email',{exact:true}).fill(user.email);
    await p.getByLabel('Пароль',{exact:true}).fill('not-a-real-password');
    await p.locator('form').getByRole('button',{name:'Войти',exact:true}).click();
    await p.waitForURL(origin+visit,{timeout:4500}).catch(()=>{
     assert.equal(p.url(),origin+visit,'successful login must return to the exact original work');
    });
    await area.getByRole('button',{name:'Ответить',exact:true}).waitFor();
    assert.equal(loginAttempts,1);
    assert.ok(memberReads>beforeLoginReads,'sign-in loads the exact work discussion as a member');
   }
   console.log(engine,width,'OK');
  } finally {await c.close();}
 }
} finally {await browser.close();await new Promise(r=>server.close(r));}
