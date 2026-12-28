// Real built UI. A 263-studio synthetic catalogue is served locally, never the production API.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const engine=process.env.USD_BROWSER_ENGINE||'chromium',browser=await createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright')[engine].launch(getBrowserLaunchOptions());
const dist=resolve('frontend/dist'),out=process.env.USD_QA_SHOTS?resolve(process.env.USD_QA_SHOTS,engine):resolve('candidate-studio-catalog-scale-'+engine);await mkdir(out,{recursive:true});
const media=await readFile(new URL('./qa-fixtures/garage-speaker.png',import.meta.url)),types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{try{const file=resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(dist+sep)&&file!==dist){res.writeHead(403).end();return}const ext=extname(file)||'.html',data=await readFile(extname(file)?file:resolve(dist,'index.html'));res.writeHead(200,{'Content-Type':types[ext]||'application/octet-stream'}).end(data)}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const workId='44f33333-aaaa-4bbb-8ccc-ddddeeeeeeee',photo='11f33333-aaaa-4bbb-8ccc-ddddeeeeeeee',targetPosition=240,rare='Редкая калибровка RTA',targetCity='Ясный';
const localized=process.env.USD_STUDIO_LOCALE_QA==='1',legacyIds=['legacy-студия','legacy-'+ 'x'.repeat(130)];
const city=(i)=>i===0?'Тюмень':i===1?'Ёлки':localized&&i===2?'Өфө':localized&&i===3?'өфө':i===targetPosition?targetCity:'Город '+String(i%128).padStart(3,'0');
const studio=(i)=>({id:localized&&i>=241&&i<=242?legacyIds[i-241]:'studio-'+String(i).padStart(8,'0')+'-aaaa-4bbb-8ccc-ddddeeeeeeee',name:'Студия '+String(i).padStart(3,'0'),description:'Настройка автозвука и профессиональная установка.',tier:'STUDIO',studioPlacement:'USD_PRO',sortOrder:i,isPublished:true,isActive:true,ownerVisibilityVersion:1,studioProfile:{city:city(i),verifiedOn:'2026-12-24',services:i===targetPosition?[rare,'Диагностика']:['Настройка DSP','Установка акустики'],contactUrl:'https://example.test/contact',...(i%24===0||localized&&i>=241&&i<=242?{works:[{id:localized&&i>=241&&i<=242?'project-1':workId,title:'Проект '+i,description:'Только точное чтение проекта.',photos:[{id:photo,caption:'Фронт'}]}]}:{})}});
const source=Array.from({length:263},(_,i)=>studio(i)),target=source[targetPosition],official={id:'official-1',name:'Официальный партнёр UTC',description:'Партнёр чемпионата',tier:'STUDIO',studioPlacement:'PARTNERS',isPublished:true,isActive:true};
const normalize=v=>v.normalize('NFKC').trim().replace(/\s+/g,' ').replace(/[A-ZА-ЯЁ]/g,c=>c.toLowerCase()).replaceAll('ё','е');
const pageMeta=(page,size,total)=>({protocol:1,enabled:true,page,pageSize:size,total,previousPage:page>0?Math.min(page-1,Math.max(0,Math.ceil(total/size)-1)):null,nextPage:page<Math.ceil(total/size)-1?page+1:null});
function compact(row){const {works,...profile}=row.studioProfile;return {...row,studioProfile:{...profile,...(works?.length?{works:[{id:works[0].id,title:works[0].title,photos:[works[0].photos[0]]}]}:{})}};}
try{for(const width of getCandidateQaOptions().widths){
 const ctx=await browser.newContext({viewport:{width,height:width<=740?780:960},reducedMotion:'reduce',serviceWorkers:'block'});
 try{
 let newer=true,feature=true,malformed=false,markerInvalid=false,activeRows=source,hold=null,release,owner=false,detailMissing=false;
 const requests={settings:[],list:[],cities:[],details:[],work:[],discussion:[]},calls=()=>[requests.list.length,requests.details.length,requests.work.length,requests.cities.length];
 const person={id:'fixture-studio-owner',email:'studio-owner@example.invalid',role:'PARTICIPANT'};
 await ctx.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 await ctx.route('**/*',async r=>{
  const url=new URL(r.request().url()),path=url.pathname;if(url.origin===base)return r.continue();if(!isCandidateApiRequest(url))return r.abort();
  if(path==='/auth/refresh')return r.fulfill(owner?{json:{user:person,accessToken:'test-token'}}:{status:401,json:{}});
  if(path==='/auth/me')return r.fulfill(owner?{json:person}:{status:401,json:{}});
  if(path==='/site-settings/public'){
   const view=url.searchParams.get('view');requests.settings.push(view);
   const settings={features:{usdPro:feature},homepage:{blocks:[]},branding:{},legal:{},partners:newer?[official]:[...source.slice(0,3),official],...(newer?{studioCatalog:{protocol:markerInvalid?99:1}}:{})};
   return r.fulfill({json:{settings}});
  }
  if(path==='/studios/public'){
   assert.ok(newer);const page=Number(url.searchParams.get('page')),q=url.searchParams.get('q')??'',selected=url.searchParams.get('city')??'';requests.list.push({page,q,city:selected});if(hold)await hold;
   const cities=[...new Map(activeRows.map(row=>[normalize(row.studioProfile.city),row.studioProfile.city])).values()].sort((a,b)=>normalize(a).localeCompare(normalize(b),'ru'));
   const matching=feature?activeRows.filter(row=>(!selected||normalize(selected)===normalize(row.studioProfile.city))&&(!q||[row.name,...row.studioProfile.services].some(value=>normalize(value).includes(normalize(q))))):[];
   const items=matching.slice(page*24,page*24+24).map(compact),meta=pageMeta(page,24,matching.length);
   return r.fulfill({json:malformed?{...meta,enabled:feature,items:[...items,items[0]],cities:cities.slice(0,100),citiesTotal:cities.length,nextCityPage:cities.length>100?1:null}:{...meta,enabled:feature,items,cities:feature?cities.slice(0,100):[],citiesTotal:feature?cities.length:0,nextCityPage:feature&&cities.length>100?1:null}});
  }
  if(path==='/studios/public/cities'){
   const page=Number(url.searchParams.get('page')),q=url.searchParams.get('q')??'';requests.cities.push({page,q});
   const items=feature?[...new Map(activeRows.map(row=>[normalize(row.studioProfile.city),row.studioProfile.city])).values()].filter(c=>normalize(c).includes(normalize(q))).sort((a,b)=>normalize(a).localeCompare(normalize(b),'ru')):[];
   return r.fulfill({json:{...pageMeta(page,100,items.length),enabled:feature,items:items.slice(page*100,page*100+100)}});
  }
  const project=path.match(/^\/studios\/public\/([^/]+)\/works\/([^/]+)$/);if(project){const id=decodeURIComponent(project[1]),key=decodeURIComponent(project[2]);requests.work.push([id,key]);const row=activeRows.find(row=>row.id===id),work=row?.studioProfile.works?.find(w=>w.id===key);return r.fulfill({json:{protocol:1,enabled:feature,item:feature&&work?{...row,studioProfile:{...row.studioProfile,works:[work]}}:null}})}
  const detail=path.match(/^\/studios\/public\/([^/]+)$/);if(detail){const id=decodeURIComponent(detail[1]);requests.details.push(id);return r.fulfill({json:{protocol:1,enabled:feature,item:feature&&!detailMissing?activeRows.find(row=>row.id===id)??null:null}})}
  if(path==='/studio-applications/me')return r.fulfill({json:{items:[{id:'my-studio-application',name:target.name,city:targetCity,state:'ACCEPTED',partnerId:target.id}]}});
  if(path==='/studio-applications/me/cabinet')return r.fulfill({json:{items:[]}});
  if(path.endsWith('/photos/'+photo))return r.fulfill({contentType:'image/png',body:media});
  if(path.includes('/studio-discussions/studios/')){requests.discussion.push(path);return r.fulfill({json:{enabled:true,items:[],hasMore:false,likes:0}});}
  if(r.request().method()!=='GET')throw Error('Unexpected mutation '+path);return r.fulfill({json:[]});
 });
 const page=await ctx.newPage();page.setDefaultTimeout(10000);const main=page.locator('main#public-content');const area=()=>main.getByRole('region',{name:'Каталог студий автозвука',exact:true});
 const cards=()=>area().getByRole('link',{name:/Открыть карточку/});const found=n=>area().getByRole('status').filter({hasText:'Найдено: '+n});
 const catalog='/usd-pro?view=studios';const capture=async name=>{await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await page.screenshot({path:resolve(out,engine+'-'+name+'-'+width+'.png')});};
 await page.goto(base+catalog);await found(263).waitFor();assert.equal(await cards().count(),24);assert.deepEqual(calls(),[1,0,0,0]);assert.deepEqual(requests.settings,['compact']);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await capture('first');
 const pagination=()=>area().getByRole('navigation',{name:'Страницы каталога студий'});await pagination().getByRole('link',{name:'Дальше'}).click();await page.waitForURL(u=>u.searchParams.get('page')==='1');await found(263).waitFor();assert.equal(await cards().count(),24);await cards().first().getByText('Студия 024',{exact:true}).waitFor();assert.deepEqual(calls(),[2,0,0,0]);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));assert.ok(await found(263).evaluate(el=>document.activeElement===el),'page link returns keyboard focus to results');
 await pagination().getByRole('link',{name:'Назад'}).click();await cards().first().getByText('Студия 000',{exact:true}).waitFor();assert.deepEqual(calls(),[3,0,0,0]);
 // A deep page beyond the former 200 cap is one direct page, not 10 sequential fetches.
 await page.goto(base+catalog+'&page=10');await found(263).waitFor();assert.equal(await cards().count(),23);await cards().first().getByText(target.name,{exact:true}).waitFor();assert.equal(requests.list.at(-1).page,10);assert.equal(requests.list.length,4);await capture('last-page');
 const targetLink=area().getByRole('link',{name:'Открыть карточку: '+target.name});await targetLink.click();await main.getByRole('article',{name:'Карточка студии'}).waitFor();assert.equal(requests.details.at(-1),target.id);assert.equal(requests.list.length,4);
 // The lazy canonical discussion mounts after the article heading; settle its exact request before measuring legacy ACL traffic.
 const canonicalDiscussion='/studio-discussions/studios/'+encodeURIComponent(target.id)+'/works/'+encodeURIComponent(workId)+'/discussion';
 const awaitCanonicalDiscussion=()=>page.waitForResponse(response=>new URL(response.url()).pathname===canonicalDiscussion&&response.status()===200);
 const workLink=main.getByRole('link',{name:/Проект 240/}).first();await Promise.all([awaitCanonicalDiscussion(),workLink.click()]);await main.getByRole('heading',{name:'Проект 240',exact:true}).waitFor();assert.deepEqual(requests.work.at(-1),[target.id,workId]);assert.equal(requests.details.length,1);assert.equal(requests.list.length,4);assert.match(await main.getByRole('link',{name:'Все работы студии',exact:true}).getAttribute('href'),/page=10&studio=/);
 await Promise.all([awaitCanonicalDiscussion(),page.goto(base+`/usd-pro/${target.id}/works/${workId}`)]);await main.getByRole('heading',{name:'Проект 240',exact:true}).waitFor();assert.equal(requests.work.length,2);assert.equal(requests.details.length,1);assert.equal(requests.list.length,4);assert.equal(await main.getByRole('link',{name:'Все работы студии',exact:true}).getAttribute('href'),catalog+'&studio='+target.id);
 if(localized){
  for(const [index,id] of legacyIds.entries()){
   const before=[requests.list.length,requests.discussion.length],title='Проект '+(241+index),profile=catalog+'&studio='+encodeURIComponent(id),direct='/usd-pro?'+new URLSearchParams({view:'studios',studio:id,work:'project-1'});
   await page.goto(base+profile);await main.getByRole('article',{name:'Карточка студии'}).waitFor();assert.equal(requests.details.at(-1),id);
   const link=main.getByRole('link',{name:'Открыть работу: '+title,exact:true});assert.equal(await link.getAttribute('href'),direct);await link.click();await main.getByRole('heading',{name:title,exact:true}).waitFor();assert.deepEqual(requests.work.at(-1),[id,'project-1']);
   assert.equal(await main.getByRole('link',{name:'Все работы студии',exact:true}).getAttribute('href'),profile);
   await page.goto(base+direct);await main.getByRole('heading',{name:title,exact:true}).waitFor();assert.deepEqual(requests.work.at(-1),[id,'project-1']);
   await main.getByRole('link',{name:'Все работы студии',exact:true}).click();await main.getByRole('article',{name:'Карточка студии'}).waitFor();assert.equal(requests.details.at(-1),id);assert.deepEqual([requests.list.length,requests.discussion.length],before,'legacy work must never fan out catalogue or broaden discussion ACL: '+JSON.stringify(requests.discussion));
   const reads=[requests.list.length,requests.details.length,requests.work.length];await page.goto(base+direct+'&studio=other');await main.getByRole('alert').filter({hasText:'Не удалось проверить публикацию студий.'}).waitFor();assert.deepEqual([requests.list.length,requests.details.length,requests.work.length],reads,'ambiguous legacy query must not fall through to any read');
  }
 }
 await page.goto(base+catalog+'&page=10');await area().waitFor();const beforeSearch=requests.list.length;const search=area().getByRole('searchbox',{name:'Название или услуга'});await search.fill(rare);await search.press('Enter');await found(1).waitFor();assert.equal(await cards().count(),1);assert.equal(requests.list.length,beforeSearch+1);assert.deepEqual(requests.list.at(-1),{page:0,q:rare,city:''});
 // Search city outside the initial 100; no automatic city page traversal.
 const chooser=area().getByRole('button',{name:'Город: Все города'});await chooser.click();const picker=area().getByRole('region',{name:'Выбор города'});await picker.waitFor();assert.equal(requests.cities.length,0);await capture('cities');
 const choices=picker.getByRole('list',{name:'Города студий'}),firstCity=choices.getByRole('button').first();await firstCity.focus();
 for(let i=0;i<12;i++)await page.keyboard.press('Tab');
 const visibleCity=()=>choices.evaluate(el=>{const focused=document.activeElement,box=el.getBoundingClientRect(),item=focused?.getBoundingClientRect(),footer=el.parentElement.querySelector('nav')?.getBoundingClientRect();return {inside:el.contains(focused),visible:!!item&&item.top>=box.top-2&&item.bottom<=Math.min(box.bottom,footer?.top??box.bottom)+2,scroll:el.scrollTop,overflow:el.scrollHeight>el.clientHeight};});
 let focus=await visibleCity();assert.ok(focus.inside&&focus.visible,JSON.stringify({width,focus}));
 await choices.getByRole('button').last().focus();focus=await visibleCity();assert.ok(focus.inside&&focus.visible&&focus.scroll>0&&focus.overflow,JSON.stringify({width,focus}));
 await picker.getByRole('navigation',{name:'Страницы городов'}).getByRole('button',{name:'Дальше'}).click();await picker.getByRole('button',{name:targetCity,exact:true}).waitFor();assert.deepEqual(requests.cities.at(-1),{page:1,q:''});await picker.getByRole('button',{name:targetCity,exact:true}).click();await area().getByRole('button',{name:'Найти студию'}).click();await found(1).waitFor();assert.equal(requests.list.at(-1).city,targetCity);assert.equal(requests.list.at(-1).q,rare);
 await area().getByRole('button',{name:'Город: '+targetCity}).click();
 if(localized){await picker.getByRole('searchbox',{name:'Найти город'}).fill('фө');await picker.getByRole('button',{name:'Өфө',exact:true}).waitFor();await picker.getByRole('button',{name:'өфө',exact:true}).waitFor();assert.deepEqual(requests.cities.at(-1),{page:0,q:'фө'});}
 await picker.getByRole('searchbox',{name:'Найти город'}).fill('елки');await picker.getByRole('button',{name:'Ёлки',exact:true}).waitFor();assert.deepEqual(requests.cities.at(-1),{page:0,q:'елки'});await picker.getByRole('button',{name:'Ёлки',exact:true}).click();await area().getByRole('button',{name:'Найти студию'}).click();await found(0).waitFor();assert.equal(await cards().count(),0);await area().getByRole('link',{name:'Показать все студии'}).click();await found(263).waitFor();
 // A newly entered route never paints preceding results while the real page is pending.
 hold=new Promise(r=>release=r);await area().getByRole('searchbox',{name:'Название или услуга'}).fill(rare);await area().getByRole('button',{name:'Найти студию'}).click();await main.getByRole('status',{name:'Проверяем публикацию студий'}).waitFor();assert.equal(await main.getByRole('link',{name:/Открыть карточку/}).count(),0);hold=null;release();await found(1).waitFor();
 malformed=true;await page.goto(base+catalog);await main.getByRole('alert').filter({hasText:'Не удалось проверить публикацию студий.'}).waitFor();assert.equal(await cards().count(),0);assert.ok(requests.settings.every(view=>view==='compact'),'malformed new responses must never request the full legacy publisher');malformed=false;await main.getByRole('button',{name:'Повторить загрузку'}).click();await found(263).waitFor();
 // Owner hide floor also rejects a stale new API row, then a confirmed retry excludes it.
 await page.evaluate(id=>window.dispatchEvent(new CustomEvent('usd:studio-visibility-changed',{detail:{id,visible:false,ownerHidden:true,version:2}})),source[0].id);await main.getByRole('alert').filter({hasText:'Не удалось проверить публикацию студий.'}).waitFor();assert.equal(await main.getByRole('link',{name:'Открыть карточку: Студия 000'}).count(),0);
 activeRows=source.slice(1);await main.getByRole('button',{name:'Повторить загрузку'}).click();await found(262).waitFor();assert.equal(await main.getByRole('link',{name:'Открыть карточку: Студия 000'}).count(),0);
 feature=false;await page.goto(base+`/usd-pro?view=studios&studio=${target.id}`);await main.getByText('Каталог студий автозвука пока недоступен',{exact:true}).waitFor();assert.equal(await main.getByRole('heading',{name:target.name,exact:true}).count(),0);feature=true;
 // A current compact site still renders a regular/dual official partner without pulling studio works.
 const listBefore=requests.list.length;await page.goto(base+'/partners');await main.getByRole('heading',{name:official.name,exact:true}).waitFor();assert.equal(requests.list.length,listBefore);assert.ok(requests.settings.every(view=>view==='compact'));
 // Accepted owner's application checks its own exact public detail, not the current catalogue page.
 owner=true;await page.goto(base+catalog+'&apply=1');await main.getByText('Мои заявки',{exact:true}).waitFor();await main.getByRole('link',{name:'Открыть карточку студии',exact:true}).waitFor();assert.equal(requests.details.at(-1),target.id);assert.equal(requests.list.length,listBefore);detailMissing=true;await page.reload();await main.getByText('Мои заявки',{exact:true}).waitFor();assert.equal(await main.getByRole('link',{name:'Открыть карточку студии',exact:true}).count(),0);detailMissing=false;owner=false;
 // Explicit malformed protocol is not legacy; a valid old compact response without marker is.
 markerInvalid=true;await page.goto(base+catalog);await main.getByRole('alert').filter({hasText:'Не удалось проверить публикацию студий.'}).waitFor();assert.ok(requests.settings.every(view=>view==='compact'));markerInvalid=false;newer=false;
 const beforeLegacy=requests.list.length;await page.goto(base+catalog);await found(3).waitFor();assert.equal(await cards().count(),3);assert.equal(requests.list.length,beforeLegacy);assert.equal(requests.settings.at(-1),'site');
 assert.ok(requests.discussion.every(path=>path===canonicalDiscussion),'only canonical work may request discussion: '+JSON.stringify(requests.discussion));
 console.log(`${engine} ${width}: 263 studios/24-card pages, exact search and cities >100, direct profile/project, bounded API-only reads, stale/error/disabled/owner-hide protection, private application, partner page and old-server fallback${localized?', distinct regional labels':''}.`);
 }finally{await ctx.close()}
}}finally{await browser.close();await new Promise(r=>server.close(r))}
