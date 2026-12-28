// Real editor, author cabinet, moderation and reader on synthetic loopback API.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {getBrowserLaunchOptions} from '../../scripts/browser-qa-config.mjs';
const require=createRequire(resolve(process.env.USD_BROWSER_TOOLING??'node_modules','package.json'));
const engines=require('playwright');
const id='bca94023-dbe4-433f-82cb-40a02cb367a1',photo='fa999888-2222-4222-8222-000000000001',participant='fixture-person';
const title='Практическое руководство по настройке',source='https://example.test/guide',author='Тестовый Автор';
const image=await readFile(new URL('../../scripts/qa-fixtures/studio-portrait.png',import.meta.url));
const code=await build({stdin:{resolveDir:resolve('src/wiki'),loader:'tsx',contents:`
 import React,{useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';
 import {WikiHub} from './PublicWiki';import {WikiForum} from '../wiki-forum/WikiForum';import {WikiModeration} from './WikiModeration';import {WikiContributionReader} from './WikiContributionReader';
 import {PremiumNavigation} from '../public/PremiumUI';import {AdminNavigationContext} from '../admin/AdminEntityLink';
 function App(){const [path,P]=useState(location.pathname+location.search);const go=p=>{history.pushState({},'',p);P(p)};useEffect(()=>{const back=()=>P(location.pathname+location.search);window.addEventListener('popstate',back);return()=>window.removeEventListener('popstate',back)},[]);
 return <PremiumNavigation.Provider value={go}><AdminNavigationContext.Provider value={{go,path}}><main className={path.startsWith('/admin')?'main':'main usd-live'}><nav className="fixture-nav"><button onClick={()=>go('/news?feed=wiki')}>База знаний</button><button onClick={()=>go('/admin/news?section=wiki')}>Рабочее место редакции</button></nav>
 {path.startsWith('/admin')?<WikiModeration/>:path.startsWith('/news/wiki-')?<WikiContributionReader id={path.split('?')[0].slice('/news/wiki-'.length)} legacyArticles={[]} path={path}/>:<WikiHub articles={[]} path={path} topic={new URLSearchParams(path.split('?')[1]||'').get('topic')||''} accountId="fixture-account" go={go} forum={<WikiForum path={path} accountId="fixture-account" go={go}/>}/>}</main></AdminNavigationContext.Provider></PremiumNavigation.Provider>}
 createRoot(document.getElementById('root')).render(<App/>);
 `},bundle:true,format:'esm',jsx:'automatic',write:false,outdir:'fixture',plugins:[{name:'synthetic-wiki-api',setup(b){
 b.onResolve({filter:/^\.\.\/api$/},()=>({path:'wiki-api',namespace:'wiki-fixture'}));
 b.onLoad({filter:/.*/,namespace:'wiki-fixture'},()=>({loader:'js',contents:`
 const read=async(path,init)=>{const response=await fetch(path,{...init,cache:'no-store'});const data=await response.json();if(!response.ok)throw Object.assign(Error(data.message||'Ошибка'),{status:response.status});return data};
 export const apiReadWiki=path=>read(path);export const apiGet=apiReadWiki;
 export const apiPost=(path,body)=>read(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 export const apiPostOnce=apiPost;export const apiPut=(path,body)=>read(path,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});export const apiDelete=path=>read(path,{method:"DELETE"});
 export const apiPatch=(path,body)=>read(path,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 export const uploadWikiContributionPhoto=async(id,file)=>{const body=new FormData();body.append('file',file);return read('/wiki/me/'+id+'/photos',{method:'POST',body})};
 export const getPrivateWikiContributionPhoto=async()=>'/fixture-image';
 export const getPublicWikiContributionPhoto=()=>'/fixture-image';
 export const releasePrivateMediaUrl=()=>{};
 export const getPrivateMediaObjectUrl=async()=>{throw Error('Legacy media must not be used')};
 export const uploadSiteAsset=async()=>{throw Error('Legacy upload must not be used')};
 export const getPublicGaragePhotoUrl=()=>{throw Error('Legacy public photo must not be used')};
 `}));
 }}]});
const script=code.outputFiles.find(file=>file.path.endsWith('.js')).contents,css=code.outputFiles.find(file=>file.path.endsWith('.css')).contents;
let row=null,published=null,publicAuthor=true,writes=[],searchWait=null,searchRelease=null,searchStarted=null,ownReadFailure=false;
const body=async req=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);return JSON.parse(Buffer.concat(chunks).toString()||'{}')};
const dto=()=>({...row,hasPublished:!!published,publishedAt:published?.publishedAt??null,publishedRevision:published?published.revision:null,withdrawn:false,sourceThreadId:null,canWrite:row.state!=='SUBMITTED'});
const pub=()=>({id,title:published.title,excerpt:published.excerpt,authorParticipantId:participant,publishedAt:published.publishedAt,wiki:{topic:published.topic,author,reviewedOn:'2026-12-28',sources:published.sources},articleFormat:2,blocks:published.blocks});
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1'),path=url.pathname,method=req.method;
 const json=(data,status=200)=>res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(data));
 if(path==='/fixture.js')return res.writeHead(200,{'Content-Type':'application/javascript'}).end(script);
 if(path==='/fixture.css')return res.writeHead(200,{'Content-Type':'text/css'}).end(css);
 if(path==='/fixture-image')return res.writeHead(200,{'Content-Type':'image/png'}).end(image);
 if(path==='/wiki/forum/categories')return json({items:[{id:'audio',slug:'installation',title:'Установка',description:'Монтаж оборудования',threads:1}]});
 if(path==='/wiki/forum/me')return json({canWrite:true});
 if(path==='/wiki/forum/me/notifications')return json({items:[],unread:0,hasMore:false});
 if(path==='/wiki/forum/threads')return json({items:[{id,category:'installation',categoryTitle:'Установка',title:'Как настроить систему?',excerpt:'Проверяем монтаж.',tags:['монтаж'],participantId:participant,author,createdAt:'2026-12-28T00:00:00Z',activityAt:'2026-12-28T00:00:00Z',answers:0,bestPostId:null,locked:false}],page:0,hasMore:false});
 if(path==='/wiki/forum/threads/'+id+'/me')return json({thread:{id,categoryTitle:'Установка',title:'Как настроить систему?',document:[{kind:'paragraph',text:'Проверяем монтаж.'}],tags:[],participantId:participant,author,createdAt:'2026-12-28T00:00:00Z',answers:0,bestPostId:null,locked:false},posts:[],bestAnswer:null,hasMore:false,canWrite:true,page:0});
 if(path==='/wiki/me'&&method==='GET')return json({enabled:true,canWrite:true,items:row?[dto()]:[],hasMore:false});
 if(path==='/wiki/me'&&method==='POST'){const input=await body(req);writes.push(['create',input]);row??={id,revision:1,state:'DRAFT',draft:{title:'',excerpt:'',topic:'BASICS',blocks:[],sources:[]},decisionReason:null};return json(dto(),201)}
 if(path==='/wiki/me/'+id&&method==='GET')return ownReadFailure?json({message:'Temporary network error'},503):json(dto());
 if(path==='/wiki/me/'+id&&method==='PATCH'){const input=await body(req);if(input.revision!==row.revision)return json({message:'Статья уже изменилась'},409);writes.push(['save',input]);row={...row,revision:row.revision+1,state:'DRAFT',draft:input.draft,decisionReason:null};return json(dto())}
 if(path==='/wiki/me/'+id+'/photos'&&method==='POST'){for await(const _ of req){}writes.push(['photo']);return json({id:photo},201)}
 if(path==='/wiki/me/'+id+'/revert'&&method==='POST'){const input=await body(req);assert.equal(input.revision,row.revision);assert.ok(published);writes.push(['revert',input]);const {publishedAt,revision,...accepted}=published;row={...row,revision:row.revision+1,state:'PUBLISHED',draft:accepted,decisionReason:null};return json(dto(),201)}
 if(path==='/wiki/me/'+id+'/submit'&&method==='POST'){const input=await body(req);assert.equal(input.revision,row.revision);writes.push(['submit',input]);row={...row,revision:row.revision+1,state:'SUBMITTED',decisionReason:null};return json(dto(),201)}
 if(path==='/wiki/admin'&&method==='GET')return json({enabled:true,items:row?.state==='SUBMITTED'?[{...dto(),author:{name:author,participantId:participant}}]:[],hasMore:false});
 if(path==='/wiki/admin/published'&&method==='GET')return json({items:published?[{id,revision:row.revision,title:published.title,publishedAt:published.publishedAt,state:row.state,author:{name:author,participantId:participant}}]:[],hasMore:false});
 if(path==='/wiki/admin/'+id+'/published'&&method==='GET'&&published){const {publishedAt,revision,...accepted}=published;return json({id,revision:row.revision,publishedRevision:revision,publishedAt,publishedReviewedAt:publishedAt,draft:accepted,withdrawn:false,author:{name:author,participantId:participant}})}
 if(path==='/wiki/admin/'+id&&method==='PATCH'){const input=await body(req);assert.equal(input.revision,row.revision);writes.push(['decision',input]);if(input.action==='ACCEPT'){assert.equal(input.sourcesChecked,true);published={...row.draft,publishedAt:'2026-12-28T00:00:00Z',revision:row.revision+1};row={...row,state:'PUBLISHED',revision:row.revision+1}}else row={...row,state:input.action==='RETURN'?'RETURNED':'REJECTED',decisionReason:input.reason,revision:row.revision+1};return json(dto())}
 if(path==='/wiki/public'){
  const query=url.searchParams.get('q')??'';
  if(query==='искать'){searchStarted?.();await searchWait;}
  return json({enabled:true,hasMore:!!published&&publicAuthor&&!query,items:published&&publicAuthor&&(!query||query==='искать')?[pub()]:[]});
 }
 if(path==='/wiki/public/'+id)return published&&publicAuthor?json(pub()):json({message:'Not found'},404);
 if(path.startsWith('/wiki/'))return json({message:'Unexpected '+method+' '+path},404);
 res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>*{box-sizing:border-box}body{margin:0;background:#0d131b;color:#f5f6f8;font:16px system-ui}main{max-width:920px;margin:auto;padding:16px}.fixture-nav{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}a{color:inherit}button{cursor:pointer;min-height:44px}input,textarea,select{max-width:100%}.panel,.u-panel{background:#151d27;padding:16px;border-radius:8px}.u-actions,.page-actions{display:flex;gap:8px;flex-wrap:wrap}.u-btn{display:inline-flex;align-items:center;min-height:44px;padding:8px 10px}.ProseMirror{min-height:100px;outline:1px solid #444}</style><div id="root"></div><script type="module" src="/fixture.js"></script>');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
try{for(const engine of (process.env.USD_QA_BROWSER??'chromium,webkit').split(',')){
 const browser=await engines[engine].launch(getBrowserLaunchOptions());
 try{for(const width of (process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number)){
  row=null;published=null;publicAuthor=true;writes=[];ownReadFailure=false;
  const page=await browser.newPage({viewport:{width,height:980},reducedMotion:'reduce'});page.setDefaultTimeout(15000);
  try{
   await page.goto(origin+'/news?feed=wiki');
   const wikiTabs=page.getByRole('navigation',{name:'Разделы базы знаний'});
   await wikiTabs.getByRole('link',{name:'Форум'}).click();await page.getByRole('link',{name:'Как настроить систему?'}).waitFor();
   assert.equal(await wikiTabs.getByRole('link',{name:'Форум'}).getAttribute('aria-current'),'page');
   assert.equal(await page.getByRole('link',{name:'Написать статью'}).count(),0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('body *')].map(e=>({tag:e.tagName,cls:e.getAttribute('class'),right:e.getBoundingClientRect().right,w:e.getBoundingClientRect().width})).filter(e=>e.right>innerWidth+1).slice(0,20))));
   if(process.env.USD_QA_SHOTS&&[390,1440].includes(width)){await mkdir(process.env.USD_QA_SHOTS,{recursive:true});await page.screenshot({path:resolve(process.env.USD_QA_SHOTS,'wiki-forum-hub-'+engine+'-'+width+'.png')})}
   await page.getByRole('link',{name:'Как настроить систему?'}).click();await page.getByRole('heading',{name:'Как настроить систему?'}).waitFor();
   await wikiTabs.getByRole('link',{name:'Статьи'}).click();await page.getByRole('region',{name:'База знаний USD'}).waitFor();
   assert.equal(await wikiTabs.getByRole('link',{name:'Статьи'}).getAttribute('aria-current'),'page');
   await page.getByRole('link',{name:'Написать статью'}).click();await page.getByRole('button',{name:'Новая статья'}).click();
   await page.getByRole('region',{name:'Редактор статьи базы знаний'}).waitFor();
   const headline=page.getByRole('textbox',{name:'Заголовок статьи'});assert.equal(await page.getByRole('button',{name:'Отправить редакции'}).isDisabled(),true);await headline.fill(title);
   const titleLayout=await headline.evaluate(e=>({width:e.getBoundingClientRect().width,paper:e.parentElement.getBoundingClientRect().width,color:getComputedStyle(e).color,background:getComputedStyle(e).backgroundColor}));
   assert.ok(titleLayout.width>=titleLayout.paper-2&&titleLayout.color==='rgb(244, 244, 245)'&&titleLayout.background==='rgba(0, 0, 0, 0)',JSON.stringify(titleLayout));
   await page.getByRole('textbox',{name:'Краткое описание'}).fill('Проверяемая инструкция');
   await page.getByLabel('Тема статьи',{exact:true}).selectOption('INSTALLATION');
   const editor=page.locator('.ProseMirror');await editor.click();await page.keyboard.insertText('Точный текст практической инструкции.');
   await page.getByLabel('Выбрать фотографии',{exact:true}).setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:image});
   await page.getByText('Фотографии добавлены.',{exact:true}).waitFor();await editor.locator('img').evaluate(img=>img.decode());
   await page.getByLabel('Название источника 1').fill('Документация');assert.equal(await page.getByRole('button',{name:'Отправить редакции'}).isDisabled(),true);await page.getByLabel('HTTPS-ссылка 1').fill(source);assert.equal(await page.getByRole('button',{name:'Отправить редакции'}).isEnabled(),true);
   await page.getByRole('button',{name:'Сохранить черновик'}).click();await page.getByText('Черновик сохранён.',{exact:true}).waitFor();
   assert.equal(row.draft.title,title);assert.match(JSON.stringify(row.draft.blocks),/Точный текст/);assert.ok(row.draft.blocks.some(b=>b.kind==='image'&&b.assetId===photo));assert.equal(row.draft.sources[0].href,source);
   // Simulate a separate tab saving the server revision while this browser edits.
   await headline.fill(title+' · локально');row={...row,revision:row.revision+1,draft:{...row.draft,title:title+' · другая вкладка'}};
   await page.getByRole('button',{name:'Сохранить черновик'}).click();await page.getByText('Статья уже изменилась',{exact:false}).waitFor();
   ownReadFailure=true;await page.getByRole('button',{name:'Получить актуальную версию'}).click();await page.getByRole('heading',{name:'Не удалось загрузить статью'}).waitFor();
   ownReadFailure=false;await page.getByRole('button',{name:'Повторить'}).click();await page.getByRole('region',{name:'Восстановление черновика'}).waitFor();
   assert.equal(await page.getByRole('textbox',{name:'Заголовок статьи'}).count(),0,'conflict must not overwrite recovery before decision');
   assert.equal(await page.getByRole('button',{name:'Сохранить черновик'}).count(),0);
   await page.getByRole('button',{name:'Восстановить местную копию'}).click();await page.getByRole('textbox',{name:'Заголовок статьи'}).waitFor();assert.equal(await page.getByRole('textbox',{name:'Заголовок статьи'}).inputValue(),title+' · локально');
   await page.getByRole('textbox',{name:'Заголовок статьи'}).fill(title);
   await page.getByRole('button',{name:'Сохранить черновик'}).click();await page.getByText('Черновик сохранён.',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Предпросмотр'}).click();await page.getByRole('heading',{name:title,exact:true}).waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(process.env.USD_QA_SHOTS&&[390,1440].includes(width)){await mkdir(process.env.USD_QA_SHOTS,{recursive:true});await page.screenshot({path:resolve(process.env.USD_QA_SHOTS,'wiki-author-'+engine+'-'+width+'.png')})}
   await page.getByRole('button',{name:'Отправить редакции'}).click();await page.getByRole('button',{name:'Подтвердить отправку'}).click();
   await page.getByText('Статья отправлена редакции.',{exact:false}).waitFor();assert.equal(row.state,'SUBMITTED');assert.equal(published,null);
   await page.getByRole('button',{name:'Рабочее место редакции'}).click();await page.getByRole('button',{name:'Проверить статью'}).click();
   const sendBack=page.getByRole('button',{name:'Вернуть на доработку'});assert.equal(await sendBack.isDisabled(),true);
   await page.getByRole('textbox',{name:'Комментарий для автора'}).fill('Проверьте, пожалуйста, ссылку.');
   await sendBack.click();await page.getByRole('button',{name:'Подтвердить решение'}).click();
   await page.getByText('Статья возвращена автору с комментарием.',{exact:true}).waitFor();assert.equal(row.state,'RETURNED');
   await page.getByRole('button',{name:'База знаний'}).click();await page.getByRole('link',{name:'Мои статьи'}).click();
   await page.getByRole('link',{name:title}).click();await page.getByText('Проверьте, пожалуйста, ссылку.',{exact:false}).waitFor();
   await page.getByRole('button',{name:'Отправить редакции'}).click();await page.getByRole('button',{name:'Подтвердить отправку'}).click();
   await page.getByText('Статья отправлена редакции.',{exact:false}).waitFor();
   await page.getByRole('button',{name:'Рабочее место редакции'}).click();await page.getByRole('button',{name:'Проверить статью'}).click();
   const approve=page.getByRole('button',{name:'Принять и опубликовать'});assert.equal(await approve.isDisabled(),true);
   await page.getByLabel('Источники проверены, содержание готово к публикации').check();await approve.click();await page.getByRole('button',{name:'Подтвердить решение'}).click();
   await page.getByText('Версия проверена и опубликована.',{exact:true}).waitFor();assert.equal(row.state,'PUBLISHED');
   await page.getByRole('button',{name:'База знаний'}).click();await page.getByRole('link',{name:'Мои статьи'}).click();await page.getByRole('link',{name:title}).click();
   await page.getByRole('textbox',{name:'Заголовок статьи'}).fill('Новая рабочая редакция');await page.getByRole('button',{name:'Сохранить черновик'}).click();await page.getByText('Черновик сохранён.',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Отменить рабочую редакцию'}).click();await page.getByRole('button',{name:'Оставить черновик'}).click();assert.equal(row.draft.title,'Новая рабочая редакция');
   await page.getByRole('button',{name:'Отменить рабочую редакцию'}).click();await page.getByRole('button',{name:'Подтвердить отмену редакции'}).click();await page.getByText('Рабочая редакция отменена.',{exact:false}).waitFor();assert.equal(row.state,'PUBLISHED');assert.equal(row.draft.title,title);assert.equal(published.title,title);
   await page.getByRole('button',{name:'База знаний'}).click();await page.getByRole('link',{name:title}).waitFor();
   await page.getByRole('link',{name:'Дальше',exact:true}).waitFor();const search=page.getByRole('searchbox',{name:'Поиск по базе знаний'});searchWait=new Promise(r=>{searchRelease=r});const oldRequest=new Promise(r=>{searchStarted=r});
   await search.fill('искать');await page.getByText('Ищем материалы…',{exact:true}).waitFor();
   assert.equal(await page.getByRole('link',{name:'Дальше',exact:true}).count(),0);assert.equal(await page.getByText('Найдено: 0',{exact:true}).count(),0);assert.equal(await page.getByText('Не нашли материалов по этому запросу',{exact:true}).count(),0);
   // Cancel an older in-flight query; a later completed empty result must be real,
   // and the older delayed response must not reintroduce a stale title.
   await oldRequest;await search.fill('нет совпадений');await page.getByText('Найдено: 0',{exact:true}).waitFor();await page.getByText('Не нашли материалов по этому запросу',{exact:true}).waitFor();
   const staleResponse=page.waitForResponse(response=>new URL(response.url()).searchParams.get('q')==='искать');searchRelease();await staleResponse;await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await page.getByText('Найдено: 0',{exact:true}).waitFor();assert.equal(await page.getByRole('link',{name:title,exact:true}).count(),0);
   await search.fill('');await page.getByText('Найдено: 1',{exact:true}).waitFor();await page.getByRole('link',{name:title}).click();
   await page.getByRole('heading',{name:title,exact:true}).waitFor();await page.getByRole('link',{name:author}).waitFor();
   assert.equal(await page.getByRole('link',{name:author}).getAttribute('href'),'/participants/'+participant);
   assert.equal(await page.getByRole('link',{name:'Документация'}).getAttribute('href'),source);
   await page.locator('.usd-wiki-reader img').evaluate(img=>img.decode());
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(process.env.USD_QA_SHOTS&&[390,1440].includes(width))await page.screenshot({path:resolve(process.env.USD_QA_SHOTS,'wiki-reader-'+engine+'-'+width+'.png')});
   publicAuthor=false;await page.evaluate(()=>window.dispatchEvent(new Event('usd:participant-publication-changed')));await page.getByRole('heading',{name:'Статья недоступна'}).waitFor();assert.equal(await page.getByRole('link',{name:author,exact:true}).count(),0);
   publicAuthor=true;await page.evaluate(()=>window.dispatchEvent(new Event('usd:participant-publication-changed')));await page.getByRole('heading',{name:title,exact:true}).waitFor();
   assert.deepEqual(writes.map(x=>x[0]),['create','photo','save','save','submit','decision','save','submit','decision','save','revert']);
   console.log(engine+' '+width+': integrated knowledge/forum tabs → actual unified editor → private draft → explicit moderation → accepted public reader and real author link');
  }finally{searchRelease?.();await page.close()}
 }}finally{await browser.close()}
}}finally{await new Promise(r=>server.close(r))}
