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
const out=resolve(process.env.USD_EDITORIAL_QA_OUTPUT??'candidate-browser-qa/news-editor');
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
   const ctx=await browser.newContext({viewport:{width,height:960},serviceWorkers:'block',reducedMotion:'reduce'});
   await ctx.route('**/*',async r=>{
    const url=new URL(r.request().url()),p=url.pathname,m=r.request().method();
    if(url.origin===base)return r.continue();
    if(!isCandidateApiRequest(url))return r.abort();
    const user={role:'ADMIN',id:'editor',email:'qa@example.test',participantId:null};
    if(p==='/auth/refresh')return admin?r.fulfill({json:{accessToken:'qa-token',user}}):r.fulfill({status:401,json:{}});
    if(p==='/auth/me')return admin?r.fulfill({json:user}):r.fulfill({status:401,json:{}});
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
  for(const wiki of [false,true]){
   const title=wiki?'Проверка усилителя':'Репортаж с площадки';
   await a.getByRole('button',{name:wiki?'USD Wiki':'Новости USD',exact:true}).click();
   await a.getByRole('button',{name:wiki?'Создать статью':'Создать новость',exact:true}).click();
   if(wiki){
    await a.getByRole('textbox',{name:'Имя автора для сайта'}).fill('Тестовый автор');
    await a.getByLabel('Дата проверки редакцией').fill('2026-01-01');
    await a.getByRole('button',{name:'Добавить источник',exact:true}).click();
    const sources=a.getByRole('textbox',{name:/Название источника/});
    await sources.first().fill('Инструкция производителя');
    await a.getByRole('textbox',{name:'HTTPS-ссылка 1',exact:true}).fill('https://example.test/guide');
    await a.getByRole('button',{name:'Убрать источник 2',exact:true}).click();
   }
   await a.getByRole('textbox',{name:'Заголовок статьи'}).fill(title);
   const first=a.getByRole('textbox',{name:'Абзац 1',exact:true});
   if(wiki){
    await first.fill('Вступление Продолжение');
    await first.evaluate(el=>el.setSelectionRange(11,11));
   }else{
    await first.fill('Вступление');
    await first.press('End');
    await first.press('Enter');
    await a.getByRole('textbox',{name:'Абзац 2',exact:true}).fill('Продолжение');
   }
   await first.focus();
   failUpload=true;
   await a.getByLabel('Добавить фото',{exact:true}).setInputFiles({name:'setup.png',mimeType:'image/png',buffer:png});
   await a.getByText(/Не загружено фото: 1/).waitFor();
   await a.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
   await a.getByRole('textbox',{name:'Подпись к фото'}).fill('Схема установки');
   assert.equal((await a.getByRole('textbox',{name:'Абзац 3',exact:true}).inputValue()).trim(),'Продолжение');
   if(!wiki){
    await a.getByText(/Несохранённые правки остаются в этой вкладке/).waitFor();
    a.once('dialog',dialog=>dialog.accept());
    await a.reload();
    await a.getByRole('button',{name:'Продолжить статью',exact:true}).click();
    assert.equal(await a.getByRole('textbox',{name:'Заголовок статьи'}).inputValue(),title);
    assert.equal(await a.getByRole('textbox',{name:'Подпись к фото'}).inputValue(),'Схема установки');
    assert.equal(await a.getByRole('textbox',{name:'Абзац 3',exact:true}).inputValue(),'Продолжение');
   }
   await a.getByLabel('Обложка новости').setInputFiles({name:'cover.png',mimeType:'image/png',buffer:png});
   await a.getByRole('button',{name:'Предпросмотр',exact:true}).click();
   const preview=a.getByRole('region',{name:'Предпросмотр новости'});
   await preview.getByText('Схема установки',{exact:true}).waitFor();
   await preview.locator('figure img').waitFor();
   await assertFit(a);
   await preview.screenshot({path:join(out,(wiki?'wiki':'news')+'-preview-'+width+'.png')});
   await a.locator('.editorial-composer').screenshot({path:join(out,(wiki?'wiki':'news')+'-editor-'+width+'.png')});
   if(!wiki){
    failSave=true;
    await a.getByRole('button',{name:'Сохранить черновик',exact:true}).click();
    await a.getByText('Новости изменились другим администратором',{exact:true}).waitFor();
    assert.equal(await first.inputValue(),'Вступление');
    assert.equal(await a.getByRole('textbox',{name:'Подпись к фото'}).inputValue(),'Схема установки');
   }
   if(wiki){
    settings.news=[{...legacy,excerpt:'Другое окно изменило старую новость'},...settings.news.filter(n=>n.id!==legacy.id)];
    settings._newsRevision=String(Number(settings._newsRevision)+1);
   }
   await a.getByRole('button',{name:'Сохранить черновик',exact:true}).click();
   if(wiki)assert.equal(settings.news.find(n=>n.id===legacy.id).excerpt,'Другое окно изменило старую новость');
   const row=a.getByRole('row').filter({hasText:title});
   await row.getByText('Черновик',{exact:true}).waitFor();
   const story=settings.news.find(n=>n.title===title);
   assert.deepEqual(story.blocks.map(b=>b.kind),['paragraph','image','paragraph']);
   const bodyUrl='https://api.usd-russia.ru/media/public-file/SITE_ASSET/'+story.blocks[1].assetId;
   const photoStatus=async url=>{
    const res=await g.evaluate(url=>fetch(url).then(r=>r.status),url);
    return res;
   };
   await g.goto(base+'/news/'+story.id);
   await g.getByText('Материал не найден',{exact:true}).waitFor();
   assert.equal(await photoStatus(bodyUrl),404);
   assert.equal(await photoStatus(story.photoUrl),404);
   await row.getByRole('button',{name:'Опубликовать',exact:true}).click();
   await row.getByText('Опубликована',{exact:true}).waitFor();
   await g.reload();
   await g.getByRole('heading',{name:title,exact:true}).waitFor();
   const caption=g.getByText('Схема установки',{exact:true});
   await caption.waitFor();
   assert.equal(await photoStatus(bodyUrl),200);
   assert.equal(await photoStatus(story.photoUrl),200);
   if(wiki){
    await g.getByText('Тестовый автор',{exact:false}).first().waitFor();
    await g.getByRole('link',{name:'Инструкция производителя',exact:true}).waitFor();
    wikiEnabled=false;await g.reload();
    await g.getByText('Материал не найден',{exact:true}).waitFor();
    assert.equal(await photoStatus(bodyUrl),404);
    wikiEnabled=true;await g.reload();await caption.waitFor();
   }
   await assertFit(g);
   await g.locator('article.p-article').screenshot({path:join(out,(wiki?'wiki':'news')+'-public-'+width+'.png')});
   await row.getByRole('button',{name:'Скрыть',exact:true}).click();
   await row.getByText('Черновик',{exact:true}).waitFor();
   await g.reload();await g.getByText('Материал не найден',{exact:true}).waitFor();
   assert.equal(await photoStatus(bodyUrl),404);
  }
  await editor.ctx.close();await reader.ctx.close();
  console.log(width,'news + Wiki: authoring, upload retry, private preview, draft visibility, publish, public read, revocation, legacy');
 }
} finally {await browser.close();await new Promise(done=>server.close(done));}
