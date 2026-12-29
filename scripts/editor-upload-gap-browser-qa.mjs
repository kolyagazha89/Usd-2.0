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
   const ctx=await browser.newContext({viewport:{width,height:960},serviceWorkers:'block',reducedMotion:'reduce',isMobile:width===390,hasTouch:width===390});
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
  await first.press('End');await first.press('Enter');
  const second=a.getByRole('textbox',{name:'Абзац 2',exact:true});
  assert.equal(await second.evaluate(el=>el===document.activeElement),true);
  await second.fill('Итог монтажа и следующие замеры.');
  await first.focus();await a.getByRole('button',{name:'Добавить подзаголовок',exact:true}).click();
  const heading=a.getByRole('textbox',{name:'Подзаголовок 2',exact:true});
  assert.equal(await heading.evaluate(el=>el===document.activeElement),true);
  await heading.fill('Как меняли акустику');
  failUpload=true;
  await a.getByLabel('Добавить фото',{exact:true}).setInputFiles({name:'setup.png',mimeType:'image/png',buffer:png});
  await a.getByText(/Не загружено фото: 1/).waitFor();
  await first.focus();await first.press('End');
  const before=await a.locator('[data-composer-row]').count();
  await first.press('Enter');
  if(process.env.BASELINE==='1'){
   await a.getByText('Завершите или пропустите загрузку фото, чтобы добавить абзац.',{exact:true}).waitFor();
   assert.equal(await a.locator('[data-composer-row]').count(),before);
   console.log(width,'baseline reproduced');await editor.ctx.close();await reader.ctx.close();continue;
  }
  assert.equal(await a.locator('[data-composer-row]').count(),before+1);
  await a.getByRole('textbox',{name:'Абзац 2',exact:true}).fill('Что проверить перед монтажом.');
  const inserted=a.getByRole('textbox',{name:'Абзац 2',exact:true});
  await inserted.press('End');
  await inserted.evaluate(field=>{
   const clipboardData=new DataTransfer();
   clipboardData.setData('text/plain','\nПроверить питание перед запуском.\nЗамерить напряжение.');
   field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData}));
  });
  const third=a.getByRole('textbox',{name:'Абзац 3',exact:true});
  assert.equal(await third.inputValue(),'Проверить питание перед запуском.');
  await third.focus();await third.evaluate(e=>e.setSelectionRange(e.value.length,e.value.length));await a.getByRole('button',{name:'Добавить подзаголовок',exact:true}).click();
  await a.getByRole('textbox',{name:'Подзаголовок 4',exact:true}).fill('Проверки перед запуском');
  const marker=a.getByRole('group',{name:'Незагруженное фото'});
  assert.equal(await marker.evaluate(e=>e.previousElementSibling?.querySelector('input')?.value),'Как меняли акустику');
  assert.equal(await a.getByRole('button',{name:/Сохранить (и опубликовать|черновик)/}).isDisabled(),true);
  await marker.screenshot({path:join(out,`inline-503-${width}.png`)});
  await marker.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
  await a.getByRole('textbox',{name:'Подпись к фото'}).fill('Схема установки');
  assert.equal(await a.getByRole('textbox',{name:'Абзац 8',exact:true}).inputValue(),'Итог монтажа и следующие замеры.');
  await a.getByRole('button',{name:'Предпросмотр',exact:true}).click();
  const preview=a.getByRole('region',{name:'Предпросмотр новости'});
  await preview.getByRole('heading',{name:'Как меняли акустику',exact:true}).waitFor();
  assert.equal(await preview.locator('figure img').count(),1);
  assert.match(await preview.innerText(),/Как меняли акустику[\s\S]*Схема установки[\s\S]*Итог монтажа/);
  await preview.screenshot({path:join(out,`long-preview-${width}.png`)});
  await assertFit(a);
  await editor.ctx.close();await reader.ctx.close();
  console.log(width,'news + Wiki: authoring, upload retry, private preview, draft visibility, publish, public read, revocation, legacy');
 }
} finally {await browser.close();await new Promise(done=>server.close(done));}
