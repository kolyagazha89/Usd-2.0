// Real Forum components and canonical editor in a bounded Vite harness; no production traffic.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const root=resolve('frontend'),engine=process.env.USD_BROWSER_ENGINE||'chromium';
const req=createRequire(resolve(root,'package.json'));
const {createServer}=await import(pathToFileURL(req.resolve('vite')).href);
const fixture=await mkdtemp(join(root,'.wiki-forum-qa-'));
const cache=await mkdtemp(join(tmpdir(),'usd-forum-vite-'));
const widths=(process.env.USD_CANDIDATE_QA_WIDTHS||'375,390,430,768,1024,1440,1920').split(',').map(Number);
const out=resolve(process.env.USD_QA_SHOTS??'wiki-forum-qa',engine);await mkdir(out,{recursive:true});
const id='f0000001-aaaa-4bbb-8ccc-ddddeeeeeeee',postId='f0000002-aaaa-4bbb-8ccc-ddddeeeeeeee',now='2026-12-28T09:00:00Z';
const category={id:'fixture-category',slug:'subwoofers',title:'Сабвуферы и корпуса',description:'Выбор и настройка',threads:1};
const topic={id,title:'Как настроить сабвуфер в закрытом корпусе?',excerpt:'Проверяем настройку усилителя и корпуса, выбираем частоту фильтра.',document:[{kind:'paragraph',text:'Проверяем настройку усилителя и корпуса.'}],tags:['dsp','корпус'],category:category.slug,categoryTitle:category.title,participantId:'fixture-author',author:'Алексей Иванов',createdAt:now,updatedAt:now,activityAt:now,answers:1,bestPostId:postId,locked:false,version:1};
const answer={id:postId,document:[{kind:'paragraph',text:'Начните с проверки полярности и фильтра.'}],participantId:'fixture-answer',author:'Дмитрий Петров',createdAt:now,updatedAt:now,replyToId:null,replyToAuthor:null,version:1};
let server,browser;
try{
 await writeFile(join(fixture,'index.html'),'<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="background:#0d131b!important;color:#f5f6f8!important"><div id="root"></div><script type="module" src="./main.tsx"></script></body></html>');
 await writeFile(join(fixture,'main.tsx'),`import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import '../src/styles.css';import '../src/ui-consistency.css';import '../src/premium-ui.css';import '../src/public/premium-base.css';import '../src/public/premium-public.css';import '../src/approved-public-refresh.css';import '../src/native-select.css';import '../src/dark-velocity-sitewide.css';import '../src/sitewide-finish.css';import '../src/sitewide-premium-2026.css';import {WikiForum} from '../src/wiki-forum/WikiForum';function Mount(){const [path,go]=useState('/news?feed=wiki&view=forum');const [member,setMember]=useState(false);return <main className="usd-live" style={{maxWidth:1320,margin:'0 auto',padding:16,minHeight:'100vh'}}><button type="button" onClick={()=>setMember(v=>!v)}>{member?'Гость':'Войти как участник'}</button><WikiForum path={path} accountId={member?'fixture-user':null} go={go}/></main>}createRoot(document.getElementById('root')!).render(<Mount/>);`);
 server=await createServer({root,cacheDir:cache,server:{host:'127.0.0.1',port:0},optimizeDeps:{entries:[join(fixture,'main.tsx')]}});await server.listen();
 const base='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright')[engine].launch(getBrowserLaunchOptions());
 for(const width of widths){const context=await browser.newContext({viewport:{width,height:width<768?844:980},serviceWorkers:'block'});try{
 let canWrite=true,filter='',subscribed=false,created=0;
 await context.route('**/*',async r=>{const target=new URL(r.request().url()),path=target.pathname,method=r.request().method();if(target.origin===base)return r.continue();if(!path.startsWith('/wiki/forum'))return r.abort();
 const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS','access-control-allow-headers':'content-type,authorization'};const reply=json=>r.fulfill({json,headers});
 if(method==='OPTIONS')return r.fulfill({status:204,headers});
 if(path.endsWith('/categories'))return reply({items:[category]});
 if(path.endsWith('/me/notifications'))return reply({items:[],unread:0,hasMore:false});if(path.endsWith('/me/subscriptions'))return reply({items:[],hasMore:false});
 if(path==='/wiki/forum/me')return reply({canWrite});
 if(path==='/wiki/forum/threads'&&method==='GET'){filter=target.searchParams.get('filter')||'all';return reply({items:filter==='unanswered'||target.searchParams.get('q')==='пусто'?[]:[topic],hasMore:false,page:0})}
 if(path==='/wiki/forum/threads'&&method==='POST'){created++;const data=r.request().postDataJSON();assert.equal(data.title,'Как подключить усилитель?');assert.equal(data.category,category.slug);assert.ok(data.document.length);return reply({id,version:1})}
 if(path.endsWith('/subscription')){subscribed=method==='PUT';return reply({subscribed})}
 if(path===`/wiki/forum/threads/${id}`||path===`/wiki/forum/threads/${id}/me`)return reply({thread:{...topic,mine:false},posts:[answer],bestAnswer:answer,hasMore:false,page:0,canWrite: path.endsWith('/me')&&canWrite,subscribed,canChooseBest:false});
 throw Error('Unexpected mocked forum route '+method+' '+path)});
 const page=await context.newPage();page.setDefaultTimeout(20000);
 const noOverflow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`width ${width} overflow`);
 const shot=async label=>{await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(out,`${label}-${width}.png`),fullPage:true})};
 await page.goto(base+'/'+fixture.split('/').at(-1)+'/index.html');await page.getByRole('heading',{name:topic.title}).waitFor();await noOverflow();await shot('list');
 await page.getByRole('button',{name:'Без ответа'}).click();await page.getByText('В этом разделе пока нет тем').waitFor();assert.equal(filter,'unanswered');await page.getByRole('button',{name:'Решено',exact:true}).click();await page.getByRole('heading',{name:topic.title}).waitFor();assert.equal(filter,'solved');
 await page.getByRole('link',{name:topic.title}).click();await page.getByText('Принятое решение',{exact:true}).waitFor();await page.getByText('Войдите в USD',{exact:true}).waitFor();await noOverflow();await shot('thread');
 await page.getByRole('button',{name:'Войти как участник'}).click();await page.getByRole('heading',{name:'Ваш ответ'}).waitFor();await page.getByRole('button',{name:'Подписаться'}).click();await page.getByRole('button',{name:'Отписаться'}).waitFor();await page.getByRole('button',{name:'Ответить',exact:true}).click();await page.locator('.forum-reply-target').filter({hasText:'В ответ: Дмитрий Петров'}).waitFor();await noOverflow();
 await page.getByRole('link',{name:'Все обсуждения'}).click();await page.getByRole('link',{name:'Новая тема'}).click();await page.getByRole('textbox',{name:'Заголовок'}).fill('Как подключить усилитель?');await page.getByLabel('Категория',{exact:true}).selectOption(category.slug);await page.locator('.wiki-forum-editor [contenteditable=true]').first().fill('Проверил проводку и питание.');await noOverflow();await shot('editor');await page.getByRole('button',{name:'Опубликовать'}).click();await page.getByRole('heading',{name:topic.title}).waitFor();assert.equal(created,1);
 await page.getByRole('button',{name:'Гость'}).click();await page.getByText('Войдите в USD',{exact:true}).waitFor();canWrite=false;await page.getByRole('button',{name:'Войти как участник'}).click();await page.getByText('Откройте публичный профиль',{exact:true}).waitFor();await noOverflow();console.log(`${engine} ${width}: filters, accepted answer, guest, subscription, reply target, real editor create, closed profile, no overflow`);
 }finally{await context.close()}}
}finally{await browser?.close();await server?.close();await rm(fixture,{recursive:true,force:true});await rm(cache,{recursive:true,force:true})}
