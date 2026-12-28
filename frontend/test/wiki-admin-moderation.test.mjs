import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

const date='2026-12-28T10:00:00Z';
const article={id:'article-a',revision:4,state:'SUBMITTED',draft:{title:'Новая редакция',excerpt:'Описание',topic:'BASICS',blocks:[{kind:'paragraph',text:'Текст'}],sources:[{href:'https://example.test/source',label:'Документ'}]},author:{name:'Автор',participantId:'person'},hasPublished:true,publishedRevision:2,publishedAt:date,submittedAt:date};
const report={id:'report-a',threadId:'thread-a',postId:null,reason:'SPAM',note:'Причина',createdAt:date,version:1,targetVersion:5,thread:{title:'Тема A',state:'VISIBLE',locked:false,version:5,author:{participantId:'person',name:'Автор темы'}},post:null};
const thread={id:'thread-a',title:'Тема A',state:'VISIBLE',locked:false,version:5,createdAt:date,category:{title:'Монтаж'},author:{participantId:'person',name:'Автор темы'},document:[{kind:'paragraph',text:'Текст темы'}]};
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}};
const stale=()=>Object.assign(new Error('Запись уже изменилась'),{status:409});

test('moderation binds UI and write authority to the exact fresh record',async t=>{
 const dir=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(dir,'.wiki-admin-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/admin'});
 const globals={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,location:dom.window.location,history:dom.window.history,HTMLElement:dom.window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true,__wikiAdminGet:null,__wikiAdminWrite:null};
 const prev=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 let root,act;
 try{
  for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  const api=await readFile(path.join(dir,'../src/api.ts'),'utf8'),names=[...api.matchAll(/export (?:async )?function (\w+)/g)].map(m=>m[1]);
  const mock=names.map(name=>'export const '+name+'='+(['apiGet','apiReadWiki'].includes(name)?'async path=>globalThis.__wikiAdminGet(path)':['apiPatch','apiPost','apiPostOnce','apiPut'].includes(name)?'async (path,body)=>globalThis.__wikiAdminWrite(path,body)':'async()=>({})')+';').join('\n');
  const outfile=path.join(scratch,'admin.mjs');await build({stdin:{contents:`export {WikiModeration} from './wiki/WikiModeration';export {WikiForumAdmin} from './wiki-forum/WikiForumAdmin';`,resolveDir:path.join(dir,'../src'),loader:'tsx'},bundle:true,format:'esm',platform:'node',jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},plugins:[{name:'mock-wiki-admin-api',setup(b){b.onLoad({filter:/[\\/]api\.ts$/},()=>({loader:'ts',contents:mock}))}}]});
  const React=await import('react');act=React.act;const {createRoot}=await import('react-dom/client');const {WikiModeration,WikiForumAdmin}=await import(pathToFileURL(outfile).href);root=createRoot(document.getElementById('root'));
  const text=()=>document.body.textContent;const buttons=(name)=>[...document.querySelectorAll('button')].filter(e=>e.textContent.trim()===name);const button=(name)=>{const all=buttons(name);assert.equal(all.length,1,`${name}: ${text()}`);return all[0]};
  const click=async e=>act(async()=>e.click());const fill=async(e,value)=>act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype,'value').set.call(e,value);e.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});
  const mount=async element=>{await act(async()=>root.render(element))};const writes=[];const PageFrame=({children})=>React.createElement('main',null,children);
  await t.test('Wiki stale revision cancels confirmation and only explicit fresh decision can write',async()=>{
   let current=article,conflict=true;globalThis.__wikiAdminGet=async()=>({items:current?[current]:[],hasMore:false,enabled:true});globalThis.__wikiAdminWrite=async(path,body)=>{writes.push({path,body});if(conflict){current={...article,revision:5};throw stale()}current=null;return {}};
   await mount(React.createElement(WikiModeration));assert.match(text(),/Версия заявки №4/);assert.match(text(),/Подана:/);assert.equal(buttons('Посмотреть принятую статью (версия №2)').length,1);
   await click(button('Проверить статью'));assert.equal(button('Вернуть на доработку').disabled,true);
   await fill(document.querySelector('textarea'),'  \n  ');assert.equal(button('Вернуть на доработку').disabled,true);
   await fill(document.querySelector('textarea'),' Причина ');assert.equal(button('Вернуть на доработку').disabled,false);
   await click(button('Вернуть на доработку'));assert.equal(document.querySelector('textarea').disabled,true);await click(button('Подтвердить решение'));
   assert.equal(writes.length,1);assert.deepEqual(writes[0].body,{revision:4,action:'RETURN',reason:'Причина'});assert.match(text(),/Повторно откройте актуальную статью/);assert.match(text(),/Версия заявки №5/);assert.equal(buttons('Подтвердить решение').length,0);
   await click(button('Проверить статью'));assert.equal(document.querySelector('textarea').value,'');assert.equal(button('Принять и опубликовать').disabled,true);assert.equal(button('Вернуть на доработку').disabled,true);conflict=false;await fill(document.querySelector('textarea'),'Повторная проверка');await click(button('Вернуть на доработку'));await click(button('Подтвердить решение'));assert.equal(writes.length,2);assert.equal(writes[1].body.revision,5);assert.match(text(),/Статья возвращена автору с комментарием/);assert.match(text(),/Нет заявок на проверку/);
  });
  await t.test('independent approved snapshot comparison and withdrawal fail closed on mismatched revision',async()=>{
   writes.length=0;let fail=false,revision=4,withdrawn=false;const approved={id:article.id,revision:4,publishedRevision:2,publishedAt:date,publishedReviewedAt:date,draft:{...article.draft,title:'Принятый текст',blocks:[{kind:'paragraph',text:'Прежняя версия'}]},author:article.author,withdrawn:false};
   globalThis.__wikiAdminGet=async route=>{if(route.includes('/article-a/published')){if(fail)throw Error('Сеть недоступна');return {...approved,revision,withdrawn}}if(route.includes('/admin/published?'))return {items:withdrawn?[]:[{...article,title:'Принятый текст',draft:undefined,revision:4,state:'PUBLISHED'}].map(({draft,...x})=>x),hasMore:false};return {items:[article],hasMore:false,enabled:true}};
   globalThis.__wikiAdminWrite=async(path,body)=>{writes.push({path,body});withdrawn=true;return {}};
   await mount(React.createElement(WikiModeration,{key:'approved-snapshot'}));await click(button('Проверить статью'));await fill(document.querySelector('textarea'),'Сохранённый комментарий');await click(button('Принятая версия · №2'));
   assert.match(text(),/Прежняя версия/);assert.doesNotMatch(text(),/Источники проверены/);assert.equal(buttons('Принять и опубликовать').length,0);assert.equal(document.querySelector('textarea'),null);await click(button('Новая заявка · №4'));assert.equal(document.querySelector('textarea').value,'Сохранённый комментарий');assert.match(text(),/Источники проверены/);
   fail=true;await click(button('Опубликованы'));await click(button('Управление публикацией'));assert.match(text(),/Не удалось загрузить принятую версию/);assert.equal(buttons('Снять с публикации').length,0);fail=false;revision=5;await click(button('Повторить'));assert.match(text(),/Запись изменилась/);assert.equal(buttons('Снять с публикации').length,0);assert.equal(writes.length,0);
   revision=4;await click(button('Обновить список'));await click(button('Управление публикацией'));assert.match(text(),/Прежняя версия/);await fill(document.querySelector('textarea'),'Причина снятия');await click(button('Снять с публикации'));await click(button('Подтвердить решение'));assert.equal(writes.length,1);assert.deepEqual(writes[0],{path:'/wiki/admin/article-a/withdraw',body:{revision:4,reason:'Причина снятия'}});assert.match(text(),/Статья снята с публикации/);
  });
  await t.test('Forum list and detail keys prevent stale actions; conflict refresh requires a new decision',async()=>{
   writes.length=0;const slow=deferred(),mutation=deferred();let fail=true,version=5;
   globalThis.__wikiAdminGet=async route=>{if(route.includes('/reports?page=0'))return {items:[report],hasMore:true};if(route.includes('/reports?page=1'))return slow.promise;if(route.includes('/threads/thread-a')){if(fail)throw Error('Сеть недоступна');return {thread:{...thread,version},posts:[],hasMore:false}}if(route.includes('/threads?page=0'))return {items:[thread],hasMore:false};return {items:[]}};
   globalThis.__wikiAdminWrite=async(path,body)=>{writes.push({path,body});return mutation.promise};
   await mount(React.createElement(WikiForumAdmin,{PageFrame}));await click(button('Далее'));assert.match(text(),/Загрузка/);assert.equal(buttons('Открыть обсуждение').length,0);await click(button('Назад'));assert.equal(buttons('Открыть обсуждение').length,1);await act(async()=>slow.resolve({items:[{...report,id:'late',thread:{...report.thread,title:'СТАРАЯ СТРАНИЦА'}}],hasMore:false}));assert.doesNotMatch(text(),/СТАРАЯ СТРАНИЦА/);
   await click(button('Открыть обсуждение'));assert.match(text(),/Не удалось загрузить обсуждение/);assert.equal(buttons('Открыть обсуждение').length,0);assert.equal(buttons('Закрыть тему').length,0);assert.equal(buttons('К списку').length,1);fail=false;await click(button('Повторить'));assert.match(text(),/Тема A/);assert.equal(buttons('Скрыть тему').length,1);
   await click(button('Скрыть тему'));assert.equal(button('К списку').disabled,true);assert.equal(button('Жалобы').disabled,true);await fill(document.querySelector('textarea'),'  ');assert.equal(button('Скрыть').disabled,true);await fill(document.querySelector('textarea'),' Проверка ');await click(button('Скрыть'));assert.equal(button('К списку').disabled,true);assert.equal(button('Жалобы').disabled,true);assert.equal(writes.length,1);assert.equal(writes[0].body.version,5);
   version=6;await act(async()=>mutation.reject(stale()));assert.match(text(),/Выберите актуальную запись/);assert.equal(buttons('Подтверждение модерации').length,0);assert.equal(document.querySelector('form[aria-label="Подтверждение модерации"]'),null);assert.equal(button('К списку').disabled,false);assert.equal(writes.length,1);
   const secondMutation=deferred();globalThis.__wikiAdminWrite=async(path,body)=>{writes.push({path,body});return secondMutation.promise};await click(button('Скрыть тему'));await fill(document.querySelector('textarea'),'Новая проверка');await click(button('Скрыть'));assert.equal(writes.length,2);assert.equal(writes[1].body.version,6);await act(async()=>secondMutation.resolve({ok:true}));assert.match(text(),/Тема скрыта/);assert.equal(button('К списку').disabled,false);await click(button('К списку'));assert.equal(buttons('Открыть обсуждение').length,1);assert.equal(buttons('Скрыть тему').length,0);
   await click(button('Скрыть'));await fill(document.querySelector('textarea'),'Причина жалобы');globalThis.__wikiAdminWrite=async(path,body)=>{writes.push({path,body});return {}};await click(button('Скрыть и закрыть жалобу'));assert.deepEqual(writes.at(-1),{path:'/wiki/forum/admin/reports/report-a',body:{action:'HIDE',version:1,targetVersion:5,note:'Причина жалобы'}});assert.match(text(),/Объект скрыт, жалоба закрыта/);
  });
 }finally{if(root)await act(async()=>root.unmount());dom.window.close();for(const [key,descriptor] of prev){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}await rm(scratch,{recursive:true,force:true})}
});
