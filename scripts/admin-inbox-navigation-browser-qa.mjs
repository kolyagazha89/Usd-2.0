// Actual built admin UI against isolated synthetic API fixtures; no production writes.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
const engine=process.env.USD_BROWSER_ENGINE||'chromium';
const play=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const browser=await play[engine].launch(getBrowserLaunchOptions());
const dist=resolve('frontend/dist'),out=resolve(process.env.USD_QA_SHOTS??'admin-inbox-navigation-qa');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.woff':'font/woff','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.json':'application/json'};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(dist,'.'+decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname));
  if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();
  res.writeHead(200,{'Content-Type':mime[extname(path)||'.html']||'application/octet-stream'}).end(await readFile(extname(path)?path:resolve(dist,'index.html')));
 }catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const widths=(process.env.USD_QA_WIDTHS??'375,390,430,768,1024,1440,1920').split(',').map(Number);
const descriptions={
 CATALOG_REQUEST:'Участник предложил новое оборудование. Проверьте запрос в справочнике комплектующих.',
 STUDIO_APPLICATION:'Проверьте заявку студии и её профиль.',
 PROFILE_LINK_REQUEST:'Проверьте принадлежность исторического профиля участнику.',
 WIKI_REVIEW:'Проверьте текст и источники в редакции базы знаний.',
 WIKI_FORUM_REPORT:'Проверьте новую жалобу в разделе модерации форума.',
 PROFILE_LINKED:'Существующий профиль участника успешно привязан к аккаунту USD.',
 CAR_MERGE_REQUEST:'Проверьте обе карточки перед объединением истории автомобилей.',
};
const make=(index,kind,section,path,title)=>({id:'c526eaa9-c156-4d18-9685-'+String(index).padStart(12,'0'),
 kind,section,path,title,body:descriptions[kind]??'Событие из истории платформы.',
 createdAt:new Date(Date.UTC(2026,11,28,12,30-index)).toISOString(),completedAt:null});
const rows=[
 make(1,'CATALOG_REQUEST','/admin/components','/admin/components?tab=requests','Запрос оборудования'),
 make(2,'STUDIO_APPLICATION','/admin/partners?section=usd-pro','/admin/partners?section=usd-pro','Новая заявка студии'),
 make(3,'PROFILE_LINK_REQUEST','/admin/profile-links','/admin/profile-links','Привязка профиля'),
 make(4,'WIKI_REVIEW','/admin/wiki?tab=moderation','/admin/news?section=wiki','Статья на проверке'),
 make(5,'WIKI_FORUM_REPORT','/admin/wiki?tab=forum','/admin/wiki?tab=forum','Жалоба на форуме'),
 make(6,'CATALOG_REQUEST','/admin/components','/admin/components?tab=requests','Запрос нового усилителя'),
 make(7,'STUDIO_APPLICATION','/admin/partners?section=usd-pro','/admin/partners?section=usd-pro','Вторая студия'),
 make(8,'PROFILE_LINKED','/admin/participants','/admin/participants','Профиль присоединён'),
 make(9,'CAR_MERGE_REQUEST','/admin/car-merges','/admin/car-merges','Объединение автомобилей'),
 make(10,'UNRECOGNIZED',null,'https://evil.invalid','Историческое событие'),
 {...make(11,'CATALOG_REQUEST','/admin/components','/admin/components?tab=requests','Ранее обработанная заявка'),completedAt:'2026-12-28T13:00:00Z'},
 make(12,'PROFILE_LINK_REQUEST','/admin/profile-links','/admin/profile-links','Невидимая вначале заявка'),
];
const unreadBadge=locator=>locator.locator('.admin-nav-unread');
try{
 for(const width of widths){
  const read=new Set(),writes=[],singleWrites=[],errors=[];
  let summaryReads=0,holdRelease,failFirst=true,legacyWiki=false;
  const recording=process.env.USD_QA_RECORD==='1'&&engine==='chromium'&&width===1440;
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block',reducedMotion:'reduce',...(recording?{recordVideo:{dir:out,size:{width,height:844}}}:{})});
  const counts=()=>({unread:rows.filter(n=>!n.completedAt&&!read.has(n.id)).length,read:rows.filter(n=>!n.completedAt&&read.has(n.id)).length,done:rows.filter(n=>Boolean(n.completedAt)).length,total:rows.length});
  const wireRow=n=>!legacyWiki?n:n.kind==='WIKI_REVIEW'?{...n,section:'/admin/news',path:'/admin/news?section=wiki'}:n.kind==='WIKI_FORUM_REPORT'?{...n,section:'/admin/wiki-forum',path:'/admin/wiki-forum'}:n.kind==='UNRECOGNIZED'?{...n,path:'/admin/wiki?tab=forum'}:n;
  const summary=()=>{const bySection={};for(const source of rows){const n=wireRow(source);if(!n.completedAt&&!read.has(n.id)&&n.section)bySection[n.section]=(bySection[n.section]||0)+1}return {unread:counts().unread,bySection}};
  const user={id:'fixture-admin',email:'inbox@example.invalid',role:'ADMIN'};
  await context.route('**/*',async r=>{
   const request=r.request(),url=new URL(request.url()),p=url.pathname.replace(/^\/api\//,'/');
   if(url.origin===base&&!url.pathname.startsWith('/api/'))return r.continue();
   if(url.hostname!=='api.usd-russia.ru'&&!url.pathname.startsWith('/api/'))return r.abort();
   const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true','cache-control':'no-store'};
   if(request.method()==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET,POST,PATCH,OPTIONS','access-control-allow-headers':'content-type,authorization'}});
   const reply=(value,status=200)=>r.fulfill({status,headers,json:value});
   if(p==='/auth/refresh')return reply({user,accessToken:'synthetic-admin-token'});
   if(p==='/auth/me')return reply({...user,sub:user.id});
   if(p==='/site-settings'||p==='/site-settings/public')return reply({settings:{branding:{},features:{usdPro:true,wiki:false},homepage:{blocks:[]},catalogs:{},legal:{}}});
   if(p==='/wiki/admin'||p==='/wiki/admin/published')return reply({enabled:false,items:[],hasMore:false});
   if(p==='/wiki/forum/admin/reports'||p==='/wiki/forum/admin/threads'||p==='/wiki/forum/admin/categories')return reply({items:[],hasMore:false});
   if(p==='/studio-applications/admin')return reply({items:[],hasMore:false});
   if(p==='/studio-applications/admin/registry')return reply({enabled:false,items:[],page:0,hasMore:false});
   if(p==='/admin/inbox/summary'){summaryReads++;return reply(summary())}
   if(p==='/admin/inbox')return reply({items:rows.map(n=>({...wireRow(n),status:n.completedAt?'DONE':read.has(n.id)?'READ':'UNREAD'})),counts:counts(),nextCursor:null});
   if(p==='/admin/inbox/read'&&request.method()==='PATCH'){
    const {ids}=request.postDataJSON();writes.push(ids);
    assert.ok(Array.isArray(ids)&&ids.every(id=>rows.some(n=>n.id===id&&!n.completedAt)));
    if(failFirst){failFirst=false;await new Promise(r=>holdRelease=r);return reply({message:'Synthetic temporary failure'},503)}
    for(const id of ids)read.add(id);return reply({readIds:ids,counts:counts()});
   }
   if(p.startsWith('/admin/inbox/')&&request.method()==='PATCH'){
    const id=p.slice('/admin/inbox/'.length);
    assert.deepEqual(request.postDataJSON(),{status:'READ'});
    assert.ok(rows.some(n=>n.id===id&&!n.completedAt));
    singleWrites.push(id);read.add(id);return reply({success:true});
   }
   if(!['GET','HEAD'].includes(request.method()))return reply({message:'Unexpected write'},405);
   return reply([]);
  });
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.stack||error.message));page.setDefaultTimeout(15000);
  try{
   await page.goto(base+'/admin/participants');
   await page.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:1500}).catch(()=>{});
   await page.getByRole('link',{name:'Уведомления: 11 непросмотренных',exact:true}).waitFor();
   if(width<=800)await page.getByRole('button',{name:'Меню',exact:true}).click();
   const nav=page.getByRole('navigation',{name:'Основное меню'});
   const people=nav.getByRole('button',{name:'Комплектующие и запросы',exact:true});
   await people.waitFor();assert.equal(await unreadBadge(people).innerText(),'2');
   const group=nav.getByRole('button',{name:/Сменить направление: Участники/});
   assert.equal(await unreadBadge(group).innerText(),'6');
   const initialRequests=summaryReads;
   await group.click();
   assert.equal(await unreadBadge(nav.getByRole('button',{name:'Рабочий стол',exact:true})).innerText(),'11');
   assert.equal(await unreadBadge(nav.getByRole('button',{name:'Контент и студии',exact:true})).innerText(),'2');
   assert.equal(await unreadBadge(nav.getByRole('button',{name:'База знаний',exact:true})).innerText(),'2');
   if([390,1440].includes(width))await page.screenshot({path:resolve(out,engine+'-'+width+'-groups.png')});
   await nav.getByRole('button',{name:'Контент и студии',exact:true}).click();
   assert.equal(await unreadBadge(nav.getByRole('button',{name:'Студии автозвука',exact:true})).innerText(),'2');
   assert.equal(await unreadBadge(nav.getByRole('button',{name:'Партнёры',exact:true})).count(),0);
   assert.equal(await unreadBadge(nav.getByRole('button',{name:'Новости',exact:true})).count(),0);
   await nav.getByRole('button',{name:/Сменить направление: Контент/}).click();
   await nav.getByRole('button',{name:'База знаний',exact:true}).click();
   assert.equal(await unreadBadge(nav.getByRole('button',{name:'Статьи редакции',exact:true})).count(),0);
   assert.equal(await unreadBadge(nav.getByRole('button',{name:'Заявки и редакция',exact:true})).innerText(),'1');
   assert.equal(await unreadBadge(nav.getByRole('button',{name:'Форум',exact:true})).innerText(),'1');
   assert.equal(summaryReads,initialRequests,'showing workspace badges does not issue extra requests');
   assert.deepEqual(writes,[],'menu does not mark events');
   if([390,1440].includes(width))await page.screenshot({path:resolve(out,engine+'-'+width+'-sections.png')});
   if(recording)await page.waitForTimeout(1100);
   await nav.getByRole('button',{name:/Сменить направление: База знаний/}).click();
   await nav.getByRole('button',{name:'Рабочий стол',exact:true}).click();
   assert.equal(await unreadBadge(nav.getByRole('button',{name:'Уведомления',exact:true})).innerText(),'11');
   await nav.getByRole('button',{name:'Уведомления',exact:true}).click();
   await page.getByRole('heading',{name:rows[0].title,exact:true}).waitFor();
   for(let i=0;i<80&&!holdRelease;i++)await page.waitForTimeout(50);
   assert.ok(holdRelease,'opening the inbox requests a personal visible receipt');
   assert.ok(writes[0].includes(rows[0].id));
   assert.ok(!writes.flat().includes(rows.at(-1).id),'offscreen rows remain unread');
   assert.equal(await page.getByRole('button',{name:/Отметить просмотренным|Отметить выполненным|Открыть раздел|^Выполнено$|^Просмотрено$/}).count(),0);
   assert.equal(await page.getByRole('heading',{name:'Историческое событие'}).locator('..').getAttribute('href'),null,'unknown URL is never navigable');
   assert.equal(await page.locator('a.admin-inbox-card').filter({has:page.getByRole('heading',{name:rows[3].title,exact:true})}).getAttribute('href'),'/admin/wiki?tab=moderation');
   assert.equal(await page.locator('a.admin-inbox-card').filter({has:page.getByRole('heading',{name:rows[4].title,exact:true})}).getAttribute('href'),'/admin/wiki?tab=forum');
   if([390,1440].includes(width))await page.screenshot({path:resolve(out,engine+'-'+width+'-inbox.png')});
   holdRelease();holdRelease=null;
   await page.getByText('Не удалось сохранить просмотр.',{exact:false}).waitFor();
   assert.equal(read.size,0,'unsuccessful receipt must not change read status');
   await page.getByRole('button',{name:'Повторить отметку',exact:true}).click();
   await page.locator('a.admin-inbox-card.is-read').filter({has:page.getByRole('heading',{name:rows[0].title,exact:true})}).waitFor();
   await page.getByRole('link',{name:new RegExp('^Уведомления: (?:[0-9]|10) непросмотренных$')}).waitFor();
   assert.ok(await page.locator('a.admin-inbox-card.was-new').filter({has:page.getByRole('heading',{name:rows[0].title,exact:true})}).count(),'read item remains softly highlighted in this visit');
   if([390,1440].includes(width))await page.screenshot({path:resolve(out,engine+'-'+width+'-read.png')});
   if(recording)await page.waitForTimeout(1100);
   const last=page.getByRole('heading',{name:rows.at(-1).title,exact:true});await last.scrollIntoViewIfNeeded();
   await page.waitForFunction(title=>[...document.querySelectorAll('.admin-inbox-card.is-read h2')].some(el=>el.textContent===title),rows.at(-1).title);
   assert.ok(read.has(rows.at(-1).id),'scrolling into view records a receipt');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
   await page.locator('a.admin-inbox-card').filter({has:page.getByRole('heading',{name:rows[0].title,exact:true})}).focus();
   await page.keyboard.press('Enter');
   await page.waitForURL('**/admin/components?tab=requests');
   // A clicked notification must survive leaving during a held automatic read
   // even when that earlier batch subsequently fails.
   read.clear();failFirst=true;holdRelease=null;
   await page.goto(base+'/admin/inbox');
   await page.getByRole('heading',{name:rows[1].title,exact:true}).waitFor();
   for(let i=0;i<80&&!holdRelease;i++)await page.waitForTimeout(50);
   assert.ok(holdRelease,'automatic batch is still in flight');
   await page.locator('a.admin-inbox-card').filter({has:page.getByRole('heading',{name:rows[1].title,exact:true})}).click();
   await page.waitForURL('**/admin/partners?section=usd-pro');
   for(let i=0;i<80&&!read.has(rows[1].id);i++)await page.waitForTimeout(25);
   assert.ok(read.has(rows[1].id),'the clicked notice is read even when the background batch has not finished');
   assert.ok(singleWrites.includes(rows[1].id));
   holdRelease();holdRelease=null;
   // The rolling-deploy API may still return the historical section keys/URLs.
   // Both accepted legacy kinds must lead to their canonical staff workspace,
   // but an unrecognized event cannot smuggle a valid Wiki destination.
   legacyWiki=true;failFirst=false;read.clear();
   // Revalidate the legacy summary in the same authenticated document. A
   // full page load here could abort an unrelated in-flight summary in WebKit.
   await page.evaluate(()=>window.dispatchEvent(new Event('usd:admin-inbox-changed')));
   await page.getByRole('link',{name:'Уведомления: 11 непросмотренных',exact:true}).waitFor();
   if(width<=800)await page.getByRole('button',{name:'Меню',exact:true}).click();
   await nav.getByRole('button',{name:/Сменить направление: Контент/}).click();
   assert.equal(await unreadBadge(nav.getByRole('button',{name:'База знаний',exact:true})).innerText(),'2');
   if(width<=800)await page.getByRole('button',{name:'Закрыть меню',exact:true}).click();
   await page.locator('.admin-inbox-bell').click();await page.waitForURL(base+'/admin/inbox');
   for(const [index,destination] of [[3,'/admin/wiki?tab=moderation'],[4,'/admin/wiki?tab=forum']]){
    const notice=page.locator('a.admin-inbox-card').filter({has:page.getByRole('heading',{name:rows[index].title,exact:true})});
    await notice.waitFor();assert.equal(await notice.getAttribute('href'),destination);
    assert.equal(await page.getByRole('heading',{name:'Историческое событие'}).locator('..').getAttribute('href'),null,'unknown Wiki kind cannot navigate');
    await notice.click();await page.waitForURL(base+destination);
    await page.getByRole('navigation',{name:'Разделы базы знаний',exact:true}).waitFor();
    if(index===3){await page.locator('.admin-inbox-bell').click();await page.waitForURL(base+'/admin/inbox');}
   }
   assert.deepEqual(errors,[]);
   console.log(engine,width,'aggregate/menu/individual badges, failure/retry, only visible receipts, safe keyboard route: PASS');
  }finally{if(holdRelease)holdRelease();await context.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
