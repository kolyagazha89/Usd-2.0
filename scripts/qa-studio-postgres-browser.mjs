import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
const front=resolve('..');
const {chromium,webkit}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(front,'frontend/dist'),api='http://127.0.0.1:'+process.env.USD_SMOKE_PORT;
assert.match(api,/^http:\/\/127\.0\.0\.1:[1-9][0-9]+$/);
const owner=process.env.USD_SMOKE_OWNER,studio=process.env.USD_SMOKE_STUDIO,authority=process.env.USD_SMOKE_AUTH;
assert.equal(owner,'studio-owner');
assert.match(studio,/^studio-a000/);
const cabinet='/usd-pro?view=studios&cabinet=1',catalog='/usd-pro?view=studios';
const endpoints='/studio-applications/me/cabinet';
const user={id:owner,email:'fixture@example.invalid',role:'PARTICIPANT',participantId:null};
const server=createServer(async(req,res)=>{
 const requested=resolve(dist,'.'+new URL(req.url,'http://127.0.0.1').pathname);
 if(!requested.startsWith(dist+sep)&&requested!==dist){res.writeHead(404).end();return}
 try{
  const file=!extname(requested)?join(dist,'index.html'):requested;
  const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp'};
  const data=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream'}).end(data);
 }catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
try{for(const [engine,binary] of [[chromium,process.env.USD_CHROMIUM_PATH],[webkit,process.env.USD_WEBKIT_PATH]]){
 const browser=await engine.launch({executablePath:binary||undefined,headless:true});
 try{
  const actor=async(kind,width)=>{
   const ctx=await browser.newContext({viewport:{width,height:width<500?844:920},serviceWorkers:'block',reducedMotion:'reduce'});
   const token=kind==='owner'?authority:kind==='reader'?process.env.USD_SMOKE_OTHER:null;
   await ctx.route('**/*',async route=>{
    const rq=route.request(),url=new URL(rq.url()),method=rq.method();
    if(url.origin===origin)return route.continue();
    if(url.origin!=='https://api.usd-russia.ru')return route.abort();
    const cors={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,PATCH,POST,PUT,DELETE,OPTIONS','access-control-allow-headers':'content-type,authorization'};
    if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
    // Isolate login setup from product assertions: UI receives a fixture session. Every product endpoint below uses real Nest guards, bearer identity and PG18.
    if(url.pathname==='/auth/refresh'||url.pathname==='/auth/me'){
     const identity={...user,id:kind==='owner'?owner:'studio-stranger'};
     return route.fulfill({status:token?200:401,json:token?(url.pathname==='/auth/me'?identity:{user:identity,accessToken:'opaque-fixture-actor'}):{},headers:cors});
    }
    if(url.pathname.startsWith(endpoints)||url.pathname==='/site-settings/public'||url.pathname.startsWith('/studios/public')||url.pathname.startsWith('/studio-discussions/')||url.pathname.startsWith('/studio-applications/public/')){
     const reply=await fetch(api+url.pathname+url.search,{method,headers:{'content-type':rq.headers()['content-type']||'application/json',...(token?{authorization:token}:{})},body:['GET','HEAD'].includes(method)?undefined:rq.postDataBuffer()});
     if(process.env.USD_STUDIO_JOURNEY_TRACE==='1')console.log(engine.name(),kind,method,url.pathname,reply.status);
     return route.fulfill({status:reply.status,headers:{...cors,'content-type':reply.headers.get('content-type')||'application/json'},body:Buffer.from(await reply.arrayBuffer())});
    }
    return route.fulfill({json:[],headers:cors});
   });
   const page=await ctx.newPage();page.setDefaultTimeout(12000);
   if(process.env.USD_STUDIO_JOURNEY_TRACE==='1'){page.on('pageerror',e=>console.log('page error',kind,e.message));page.on('dialog',async d=>{console.log('native dialog',kind,d.type());await d.dismiss()});}
   return page;
  };
  const page=await actor('owner',390),reader=await actor('reader',1440),guest=await actor('guest',390);
  const dismiss=async p=>{const btn=p.getByRole('button',{name:'Только необходимые',exact:true});await btn.waitFor({timeout:1100}).then(()=>btn.click(),()=>{})};
  const real=async(path,token)=>{const r=await fetch(api+path,{headers:token?{authorization:token}:{}});return [r.status,await r.json()]};
  const getOwner=async()=>{const [rc,d]=await real(endpoints,authority);assert.equal(rc,200);return d.items.find(v=>v.id===studio)};
  const workTitle='Настройка фронта · '+engine.name(),body='Проверили частоту среза и заново выставили задержки.';
  const old=await getOwner(),count=old.profile.works.length;
  await page.goto(origin+cabinet);await dismiss(page);
  await page.getByRole('link',{name:'Добавить работу',exact:true}).click();
  const title=page.getByRole('textbox',{name:'Название работы'}),editor=page.locator('.ProseMirror');
  await title.fill(workTitle);await editor.click();await page.keyboard.insertText(body);
  await page.locator('summary').filter({hasText:'Фотографии и ссылка на проект'}).click();await page.getByRole('textbox',{name:'Ссылка на проект',exact:true}).fill('https://example.test/fixture-work-'+engine.name());
  await page.getByRole('button',{name:'Предпросмотр'}).click();await page.waitForURL(/\/participant\/studio\/draft-preview\?/);
  await page.getByRole('main').getByRole('heading',{name:workTitle}).waitFor();await page.getByRole('main').getByText(body,{exact:true}).waitFor();
  assert.equal((await getOwner()).profile.works.length,count);assert.equal(await page.getByRole('textbox',{name:'Название работы'}).count(),0);
  await page.getByRole('button',{name:/Вернуться к тексту/}).click();await page.waitForURL(/\/participant\/studio\/write\?/);assert.equal(await title.inputValue(),workTitle);
  await page.getByRole('button',{name:'Опубликовать работу'}).click();await page.getByText('Сохранено в портфолио студии.').waitFor();
  const updated=await getOwner(),work=updated.profile.works.find(v=>v.title===workTitle);assert.equal(updated.profile.works.length,count+1);assert.ok(work?.id);
  const href='/usd-pro/'+studio+'/works/'+work.id,discussion='/studio-discussions/studios/'+studio+'/works/'+work.id;
  assert.equal((await real(discussion+'/discussion/me'))[0],401,'anonymous users cannot read the private reaction projection');
  assert.equal((await real('/studio-discussions/admin/reports',process.env.USD_SMOKE_OTHER))[0],403,'reader cannot access moderation');
  await reader.goto(origin+href);await dismiss(reader);await reader.getByRole('heading',{name:workTitle,exact:true}).waitFor();
  const region=reader.getByRole('region',{name:'Обсуждение'}),storyLike=region.getByRole('button',{name:/Отметка «Нравится»/});
  await storyLike.click();await region.locator('button[aria-pressed=true]').first().waitFor();
  await region.getByRole('form',{name:'Новый комментарий'}).getByRole('textbox').fill('Какие настройки измеряли?');await region.getByRole('button',{name:'Отправить комментарий'}).click();
  await region.getByText('Какие настройки измеряли?',{exact:true}).waitFor();
  await page.goto(origin+href);const ownerThread=page.getByRole('region',{name:'Обсуждение'});await ownerThread.getByRole('button',{name:'Нравится комментарий'}).click();
  await ownerThread.getByRole('button',{name:'Ответить',exact:true}).click();await ownerThread.getByRole('form',{name:'Новый ответ'}).getByRole('textbox').fill('Смотрели фазу и задержки.');await ownerThread.getByRole('button',{name:'Отправить ответ'}).click();await ownerThread.getByText('Ответ опубликован.',{exact:true}).waitFor();
  const [ok,stored]=await real(discussion+'/discussion');assert.equal(ok,200);assert.equal(stored.likes,1);assert.equal(stored.items[0].likes,1);assert.equal(stored.items[0].replyCount,1);
  const publicGuest=async()=>{await guest.goto(origin+href);await dismiss(guest)};
  await publicGuest();await guest.getByRole('button',{name:'1 ответ',exact:true}).click();await guest.getByText('Смотрели фазу и задержки.',{exact:true}).waitFor();
  // A different signed-in reader cannot open the writer, nor make their own preview of the owner's draft.
  await reader.goto(origin+'/participant/studio/draft-preview?author='+studio+'&work='+work.id);await reader.getByText('Работа недоступна для редактирования.').waitFor();
  await page.goto(origin+cabinet);const visibility=page.getByRole('region',{name:'Видимость студии'});
  await visibility.getByRole('button',{name:'Скрыть студию',exact:true}).click();await visibility.getByRole('button',{name:'Подтвердить скрытие',exact:true}).click();await visibility.getByRole('button',{name:'Показать студию',exact:true}).waitFor();
  assert.equal((await real(discussion+'/discussion'))[0],404);await guest.reload();await guest.getByText('Работа недоступна',{exact:true}).waitFor();
  await page.getByRole('link',{name:'Редактировать: '+workTitle,exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Сохранить на сайте'}).count(),0);
  await page.getByRole('textbox',{name:'Название работы'}).fill(workTitle+' · итог');
  await page.getByRole('button',{name:'Сохранить работу',exact:true}).click();await page.getByText('Сохранено. Студия скрыта, работа не видна посетителям.').waitFor();
  assert.equal((await real(discussion+'/discussion'))[0],404);
  await page.goto(origin+cabinet);await visibility.getByRole('button',{name:'Показать студию',exact:true}).click();await visibility.getByRole('button',{name:'Подтвердить показ',exact:true}).click();
  await visibility.getByRole('button',{name:'Скрыть студию',exact:true}).waitFor();await guest.reload();await guest.getByRole('heading',{name:workTitle+' · итог'}).waitFor();
  const [restored,res]=await real(discussion+'/discussion');assert.equal(restored,200);assert.deepEqual(res,stored);
  // Exercise an actual private archive round-trip. Neither a guessed public path nor an HTTP 2xx
  // is a receipt: the exact work disappears from the portfolio and is present in the owner archive.
  await page.getByRole('link',{name:'Редактировать: '+workTitle+' · итог',exact:true}).click();
  await page.locator('summary').filter({hasText:'Публикация работы'}).click();
  await page.getByRole('button',{name:'Убрать в архив',exact:true}).click();
  await page.getByRole('button',{name:'Подтвердить перенос в архив',exact:true}).click();
  await page.locator('summary').filter({hasText:'Архив работ'}).click();
  const during=await getOwner();
  assert.ok(during.archivedWorks.some(v=>v.id===work.id));assert.ok(!during.profile.works.some(v=>v.id===work.id));
  assert.equal((await real(discussion+'/discussion'))[0],404);
  await page.locator('.usd-studio-cabinet-archive li').filter({hasText:workTitle+' · итог'}).getByRole('button',{name:'Вернуть в портфолио'}).click();
  await page.getByText('Работа возвращена в портфолио.',{exact:true}).waitFor();
  await guest.reload();await guest.getByRole('heading',{name:workTitle+' · итог'}).waitFor();
  const [unarchived,thread]=await real(discussion+'/discussion');assert.equal(unarchived,200);assert.deepEqual(thread,stored);
  const end=await getOwner();assert.ok(!end.archivedWorks.some(v=>v.id===work.id));assert.equal(end.profile.works.length,count+1);assert.deepEqual(end.profile.works.filter(v=>v.id!==work.id),old.profile.works);
  console.log(engine.name()+': owner create, separate unsaved preview+return+publish, signed reader, work/comment likes+threaded answers, guest reading, forbidden foreign preview, hide→private save→restore; archive→portfolio retain article ID and entire discussion; actual PG18.');
 }finally{await browser.close()}
}}finally{await new Promise(r=>server.close(r))}
