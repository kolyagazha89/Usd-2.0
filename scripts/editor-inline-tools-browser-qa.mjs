import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve,sep,extname,join} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const {chromium}=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve('frontend/dist');
const png=await readFile(resolve('frontend/public/usd/usd-social-preview-v1.png'));
const out=resolve(process.env.USD_EDITORIAL_QA_OUTPUT??'candidate-browser-qa/independent-editor-flow');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(dist,'.'+new URL(req.url,'http://127.0.0.1').pathname);
  if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(404).end();
  const file=await readFile(path).then(bytes=>({bytes,type:mime[extname(path)]})).catch(async()=>({bytes:await readFile(join(dist,'index.html')),type:'text/html'}));
  res.writeHead(200,{'Content-Type':file.type??'application/octet-stream'}).end(file.bytes);
 }catch{res.writeHead(404).end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch(getBrowserLaunchOptions());
try{
 for(const width of getCandidateQaOptions().widths){
  const legacy={id:'legacy',title:'Прежняя новость',body:'Первый старый абзац.\n\nВторой старый абзац.',isPublished:true,publishedAt:'2026-01-01T10:00:00Z'};
  const settings={features:{wiki:true},featureControls:{wiki:true},news:[legacy],branding:{},homepage:{blocks:[]},partners:[],legal:{},_newsRevision:'1'};
  const uploaded=new Set(),pending=new Map();
  let failUpload=false,failSave=false,wikiEnabled=true;
  const setup=async(admin)=>{
   const ctx=await browser.newContext({viewport:{width,height:960},serviceWorkers:'block',reducedMotion:'reduce',isMobile:width<=390,hasTouch:width<=390});
   await ctx.route('**/*',async r=>{
    const url=new URL(r.request().url()),p=url.pathname,m=r.request().method();
    if(url.origin===base)return r.continue();
    if(!isCandidateApiRequest(url))return r.abort();
    const user={role:'ADMIN',id:'editor',email:'qa@example.test',participantId:null};
    if(p==='/auth/refresh')return admin?r.fulfill({json:{accessToken:'qa-token',user}}):r.fulfill({status:401,json:{}});
    if(p==='/auth/me')return admin?r.fulfill({json:user}):r.fulfill({status:401,json:{}});
    if(p==='/wiki/public')return r.fulfill({json:{enabled:wikiEnabled,items:[],hasMore:false}});
    if(p==='/site-settings/public')return r.fulfill({json:{settings:{...settings,features:{wiki:wikiEnabled},news:settings.news.filter(n=>n.isPublished&&(wikiEnabled||!n.wiki))}}});
    if(admin&&p==='/site-settings'){
     if(m==='PATCH'){
      const d=r.request().postDataJSON();
      if(failSave||d._newsRevision!==settings._newsRevision){failSave=false;return r.fulfill({status:409,json:{message:'Новости изменились другим администратором'}});}
      settings.news=d.news;
      settings._newsRevision=String(Number(settings._newsRevision)+1);
     }
     return r.fulfill({json:{settings}});
    }
    if(admin&&p==='/media/prepare'){
     const key=r.request().postDataJSON().targetId;
     const token='upload-'+(pending.size+1);
     pending.set(token,key);
     return r.fulfill({json:{uploadToken:token}});
    }
    if(admin&&p==='/media/upload'){
     if(failUpload){failUpload=false;return r.fulfill({status:503,json:{message:'Не удалось загрузить фото'}});}
     const key=pending.get(r.request().headers()['x-upload-token']);
     if(!key)return r.abort();
     uploaded.add(key);return r.fulfill({json:{success:true,targetId:key}});
    }
    if(p.startsWith('/media/private-file/SITE_ASSET/')||p.startsWith('/media/public-file/SITE_ASSET/')){
     const id=p.split('/').at(-1);
     const visible=settings.news.some(n=>n.isPublished&&(wikiEnabled||!n.wiki)&&
      ((n.photoUrl??'').endsWith('/'+id)||n.blocks?.some(b=>b.kind==='image'&&b.assetId===id)));
     const allowed=p.includes('/private-file/')?admin:visible;
     return uploaded.has(id)&&allowed?r.fulfill({body:png,contentType:'image/png'}):r.fulfill({status:404,json:{}});
    }
    if(!['GET','HEAD','OPTIONS'].includes(m))return r.abort();
    return r.fulfill({json:[]});
   });
   const page=await ctx.newPage();page.setDefaultTimeout(10000);return {ctx,page};
  };
  const editor=await setup(true),reader=await setup(false);
  const a=editor.page,g=reader.page;
  const assertFit=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const consent=g.getByRole('button',{name:'Только необходимые',exact:true});
  await g.goto(base+'/news/legacy');
  if(await consent.isVisible())await consent.click();
  await g.getByText('Второй старый абзац.',{exact:true}).waitFor();
  await a.goto(base+'/admin/news');
  const adminConsent=a.getByRole('button',{name:'Только необходимые',exact:true});
  if(await adminConsent.isVisible())await adminConsent.click();
  await a.getByRole('button',{name:'Новости USD',exact:true}).click();
  await a.getByRole('button',{name:'Создать новость',exact:true}).click();
  const title=a.getByRole('textbox',{name:'Заголовок статьи'});
  await title.fill('Технический репортаж о монтаже');await title.press('Enter');
  const first=a.getByRole('textbox',{name:'Абзац 1',exact:true});
  assert.equal(await first.evaluate(el=>el===document.activeElement),true);
  const passage='На тестовом автомобиле доработали фронтальную акустику: измерили отклик, проверили проводку и закрепили элементы. '.repeat(16).trim();
  await first.fill(passage);
  await first.evaluate(el=>{el.focus();el.setSelectionRange(0,0);el.scrollIntoView({block:'center'});});
  const tools=a.getByRole('group',{name:'Вставка в статью'});
  const metrics=await first.evaluate(e=>{
   const field=e.getBoundingClientRect(),bar=e.closest('[data-composer-row]').querySelector('[role=group]').getBoundingClientRect();
   return {fieldTop:field.top,barBottom:bar.bottom,fieldHeight:field.height};
  });
  assert.ok(metrics.barBottom<=metrics.fieldTop&&metrics.fieldHeight<520,'insert actions must be above the long typing field: '+JSON.stringify(metrics));
  await first.press('Alt+i');
  const headingButton=tools.getByRole('button',{name:'Добавить подзаголовок',exact:true});
  assert.equal(await headingButton.evaluate(e=>document.activeElement===e),true);
  await headingButton.press('Escape');
  assert.equal(await first.evaluate(e=>document.activeElement===e),true);
  await a.screenshot({path:join(out,`long-paragraph-tools-${width}.png`)});
  if(width<=390){
   await a.setViewportSize({width,height:520});
   await first.evaluate(e=>e.scrollIntoView({block:'center'}));
   const controlBoxes=await tools.locator('button,label').evaluateAll(nodes=>nodes.map(e=>{const r=e.getBoundingClientRect();return {top:r.top,height:r.height}}));
   assert.ok(controlBoxes.every(r=>r.height>=44),'mobile-sized tools');
   if(width===390)assert.ok(controlBoxes.every(r=>Math.abs(r.top-controlBoxes[0].top)<2),'one compact row at 390');
   assert.ok(await headingButton.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}));
   assert.ok(await tools.locator('label').evaluate(e=>{
    const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   }),'mobile photo picker must be reachable');
   await first.press('Alt+i');assert.equal(await headingButton.evaluate(e=>document.activeElement===e),true);
   await headingButton.press('Escape');
   await a.screenshot({path:join(out,`short-viewport-tools-${width}.png`)});

   await a.setViewportSize({width,height:960});
  }
  const division=108;
  await first.evaluate((e,pos)=>e.setSelectionRange(pos,pos),division);
  await first.press('Alt+i');await headingButton.press('Enter');
  const heading=a.getByRole('textbox',{name:'Подзаголовок 2',exact:true});
  await heading.fill('Установка фронтальной акустики');
  const rest=a.getByRole('textbox',{name:'Абзац 3',exact:true});
  const photoPosition=115;
  await rest.focus();await rest.evaluate((e,pos)=>e.setSelectionRange(pos,pos),photoPosition);
  failUpload=true;
  await tools.getByLabel('Добавить фото').setInputFiles({name:'setup.png',mimeType:'image/png',buffer:png});
  const marker=a.getByRole('group',{name:'Незагруженное фото'});
  await marker.waitFor();
  await first.focus();await first.evaluate(e=>e.setSelectionRange(e.value.length,e.value.length));await first.press('Enter');
  await a.getByRole('textbox',{name:'Абзац 2',exact:true}).fill('Проверили питание.');
  assert.equal(await a.getByRole('button',{name:'Сохранить черновик',exact:true}).isDisabled(),true);
  await marker.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
  await a.getByRole('textbox',{name:'Подпись к фото'}).fill('Схема подключения');
  await a.getByRole('button',{name:'Предпросмотр',exact:true}).click();
  const preview=a.getByRole('region',{name:'Предпросмотр новости'});
  await preview.getByRole('img').waitFor();
  assert.match(await preview.innerText(),/Проверили питание[\s\S]*Установка фронтальной акустики[\s\S]*Схема подключения/);
  await preview.locator('figure').screenshot({path:join(out,`photo-preview-${width}.png`)});
  await a.getByRole('button',{name:'Сохранить черновик',exact:true}).click();
  await a.waitForFunction(()=>!document.querySelector('.garage-editor-composer'));
  const published=settings.news.find(item=>item.title==='Технический репортаж о монтаже');
  assert.equal(published.isPublished,false);
  assert.deepEqual(published.blocks.map(b=>b.kind),['paragraph','paragraph','heading','paragraph','image','paragraph']);
  assert.deepEqual(published.blocks.filter(b=>b.kind==='paragraph').map(b=>b.text),[
   passage.slice(0,division).trim(),'Проверили питание.',passage.slice(division,division+photoPosition).trim(),passage.slice(division+photoPosition).trim()]);
  assert.equal(published.blocks[4].caption,'Схема подключения');
  await assertFit(a);
  await editor.ctx.close();await reader.ctx.close();
  console.log(width,'PASS: keyboard return, caret position, retry, persisted article order and text');
 }
} finally {await browser.close();await new Promise(done=>server.close(done));}
