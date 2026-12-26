// Built application, bounded synthetic public/owner API, zero network calls to production.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const engine=process.env.USD_BROWSER_ENGINE||'chromium',browser=await createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright')[engine].launch(getBrowserLaunchOptions());
const dist=resolve('frontend/dist'),out=resolve(process.env.USD_QA_SHOTS??'candidate-studio-social',engine);await mkdir(out,{recursive:true});
const media=await readFile(new URL('./qa-fixtures/garage-speaker.png',import.meta.url)),types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{try{const file=resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(dist+sep)&&file!==dist){res.writeHead(403).end();return}const ext=extname(file)||'.html',data=await readFile(extname(file)?file:resolve(dist,'index.html'));res.writeHead(200,{'Content-Type':types[ext]||'application/octet-stream'}).end(data)}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const studioId='studio-386047bd-452f-42ab-ad04-1f3915f3ac4b',photo='11f33333-aaaa-4bbb-8ccc-ddddeeeeeeee';
const workId=i=>String(i+1).padStart(8,'0')+'-aaaa-4bbb-8ccc-ddddeeeeeeee';
const source=Array.from({length:26},(_,i)=>({studioId,studioName:'Контур',city:'Тюмень',services:['Настройка DSP'],workId:workId(i),routeKey:workId(i),title:i===0?'Шумоизоляция дверей и настройка фронта':'Работа '+(i+1),coverPhotoId:i%3===0?photo:null,excerpt:'Профессиональная установка акустики. Настройка системы и проверка частотной характеристики.',publishedAt:'2026-12-23T09:00:00Z',likes:4,commentCount:2}));
const partner={id:studioId,name:'Контур',description:'Студия автозвука и профессиональной установки.',tier:'STUDIO',studioPlacement:'USD_PRO',sortOrder:0,isPublished:true,isActive:true,studioProfile:{city:'Тюмень',services:['Настройка DSP'],verifiedOn:'2026-12-24',contactUrl:'https://example.test/contact',works:[{id:workId(0),title:source[0].title,photos:[{id:photo}]}]}};
const url='/usd-pro?view=studios',feed=url+'&feed=works';
const legacyId='legacy-студия/Пермь %',legacy={...source[0],studioId:legacyId,studioName:'Историческая студия',title:'Историческая работа',coverPhotoId:null,likes:null,commentCount:null,publishedAt:null};
try{for(const width of getCandidateQaOptions().widths){
 const context=await browser.newContext({viewport:{width,height:width<=730?780:960},reducedMotion:'reduce',serviceWorkers:'block'});
 try{
 const owner={id:'fixture-studio-owner',email:'studio@example.invalid',role:'PARTICIPANT'};
 let authenticated=false,followed=false,legacyFollowed=false,enabled=true,feedFailure=false,malformed=false,mutations=0,reads=[];
 await context.addInitScript(()=>{localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2');localStorage.setItem('usd_traffic_analytics_consent_v1','no')});
 await context.route('**/*',async r=>{
  const target=new URL(r.request().url()),path=target.pathname,method=r.request().method();
  if(target.origin===base)return r.continue();if(!isCandidateApiRequest(target))return r.abort();
  const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true','cache-control':'no-store','vary':'origin'};
  const reply=options=>r.fulfill({...options,headers:{...headers,...options.headers}});
  if(method==='OPTIONS')return reply({status:204,headers:{'access-control-allow-methods':'GET,PUT,DELETE,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'content-type,authorization'}});
  if(path==='/auth/refresh')return reply(authenticated?{json:{user:owner,accessToken:'studio-social-test'}}:{status:401,json:{}});
  if(path==='/auth/me')return reply(authenticated?{json:owner}:{status:401,json:{}});
  if(path==='/site-settings/public')return reply({json:{settings:{features:{usdPro:true},homepage:{blocks:[]},branding:{},legal:{},partners:[],studioCatalog:{protocol:1}}}});
  if(path==='/studios/public'){
   const q=target.searchParams.get('q')??'',match=!q||partner.name.toLowerCase().includes(q.toLowerCase());
   return reply({json:{protocol:1,enabled:true,page:Number(target.searchParams.get('page')),pageSize:24,total:match?1:0,previousPage:null,nextPage:null,items:match?[partner]:[],cities:['Тюмень'],citiesTotal:1,nextCityPage:null}});
  }
  if(path==='/studios/public/'+encodeURIComponent(legacyId))return reply({json:{protocol:1,enabled:true,item:{...partner,id:legacyId,name:legacy.studioName,studioProfile:{...partner.studioProfile,works:[{id:legacy.workId,title:legacy.title,url:'https://example.test/legacy'}]}}}});
  if(path===`/studios/public/${studioId}/works/${workId(0)}`||path===`/studios/public/${studioId}`)return reply({json:{protocol:1,enabled:true,item:partner}});
  if(path.includes('/studio-discussions/studios/'))return reply({json:{enabled:true,items:[],hasMore:false,likes:4,liked:false}});
  if(path.endsWith('/photos/'+photo))return reply({contentType:'image/png',body:media});
  if(path==='/studio-applications/me/cabinet')return reply({json:{items:[]}});
  if(path==='/studio-social/status')return reply({json:{protocol:1,enabled}});
  if(path==='/studio-social/feed'||path==='/studio-social/feed/me'){
   const me=path.endsWith('/me');assert.ok(!me||authenticated);reads.push({path,params:target.searchParams.toString()});
   if(feedFailure)return reply({status:503,json:{}});
   const offset=target.searchParams.has('cursor')?24:0;
   const query=target.searchParams.get('q')??'',city=target.searchParams.get('city')??'',service=target.searchParams.get('service')??'',only=target.searchParams.get('following')==='1';
   const rows=enabled?(query==='Историческая'?[legacy]:source).filter(item=>(!query||item.title.toLowerCase().includes(query.toLowerCase()))&&(!city||item.city===city)&&(!service||item.services.includes(service))&&(!only||(item.studioId===legacyId?legacyFollowed:followed))):[];
   const items=rows.slice(offset,offset+24).map(row=>me?{...row,following:row.studioId===legacyId?legacyFollowed:followed,...(row.likes!==null?{liked:false}:{})}:row);
   return reply({json:{protocol:malformed?9:1,enabled,items,nextCursor:rows.length>offset+24?'next-24':null}});
  }
  if(path==='/studio-social/studios/'+encodeURIComponent(legacyId)+'/follow'){assert.ok(authenticated);if(method==='PUT'||method==='DELETE')legacyFollowed=method==='PUT';return reply({json:{following:legacyFollowed,followers:legacyFollowed?1:0}})}
  if(path===`/studio-social/studios/${studioId}/follow`){assert.ok(authenticated);if(method==='PUT'||method==='DELETE'){mutations++;followed=method==='PUT'}return reply({json:{following:followed,followers:followed?1:0}})}
  if(method!=='GET')throw Error('Unexpected mutation '+method+' '+path);return reply({json:[]});
 });
 const page=await context.newPage();page.setDefaultTimeout(12000);const main=page.locator('main#public-content');const listing=()=>main.getByRole('region',{name:'Лента работ студий'}),works=()=>listing().getByRole('list',{name:'Опубликованные работы'}).getByRole('listitem');
 const shown=async n=>listing().getByRole('status').filter({hasText:'Показано работ: '+n}).waitFor();
 const noOverflow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'width overflow '+width);
 const shot=async label=>{await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await page.screenshot({path:resolve(out,`${label}-${width}.png`)})};
 await page.goto(base+url);await main.getByRole('link',{name:'Работы студий',exact:true}).click();await shown(24);assert.equal(await works().count(),24);await noOverflow();await shot('feed-guest');
 await listing().getByRole('button',{name:'Загрузить ещё'}).click();await shown(26);assert.equal(await works().count(),26);assert.ok(reads.at(-1).params.includes('cursor=next-24'));
 await listing().getByRole('searchbox',{name:'Поиск',exact:true}).fill('Шумоизоляция');await listing().getByRole('button',{name:'Фильтры',exact:true}).click();await listing().getByRole('textbox',{name:'Город',exact:true}).fill('Тюмень');await listing().getByRole('textbox',{name:'Услуга',exact:true}).fill('Настройка DSP');await listing().getByRole('button',{name:'Найти',exact:true}).click();await shown(1);assert.equal(await works().count(),1);await noOverflow();
 await works().first().getByRole('link',{name:/Шумоизоляция дверей/}).click();await main.getByRole('heading',{name:source[0].title,exact:true}).waitFor();const back=main.getByRole('link',{name:/Все работы студии|К ленте работ/});await back.click();await shown(1);assert.equal(await works().count(),1);
 await listing().getByRole('button',{name:'Мои подписки'}).click();await listing().getByRole('heading',{name:'Войдите, чтобы видеть свои подписки'}).waitFor();assert.equal(mutations,0);
 authenticated=true;await page.goto(base+feed);await shown(24);await works().first().getByRole('button',{name:'Подписаться на студию: Контур'}).click();await works().first().getByRole('button',{name:'Отписаться от студии: Контур'}).waitFor();assert.equal(mutations,1);await noOverflow();await shot('feed-followed');
 await listing().getByRole('button',{name:'Мои подписки'}).click();await shown(24);assert.ok(reads.at(-1).params.includes('following=1'));
 await works().first().getByRole('button',{name:'Отписаться от студии: Контур'}).click();await listing().getByRole('heading',{name:'В подписках пока нет работ'}).waitFor();assert.equal(mutations,2);
 await page.goto(base+url+'&studio='+studioId);await main.getByRole('button',{name:'Подписаться на студию: Контур'}).click();await main.getByRole('button',{name:'Отписаться от студии: Контур'}).waitFor();assert.equal(mutations,3);await noOverflow();await shot('profile-follow');
 feedFailure=true;await page.goto(base+feed);await listing().getByRole('alert').filter({hasText:'Не удалось загрузить ленту работ'}).waitFor();assert.equal(await works().count(),0);feedFailure=false;await listing().getByRole('button',{name:'Повторить'}).click();await shown(24);
 if(width===390){await page.goto(base+feed+'&q='+encodeURIComponent('Историческая'));await shown(1);const card=works().first();await card.getByRole('button',{name:'Подписаться на студию: Историческая студия'}).click();await card.getByRole('button',{name:'Отписаться от студии: Историческая студия'}).waitFor();await card.getByRole('link',{name:/Историческая работа.*Открыть студию/}).click();await main.getByRole('article',{name:'Карточка студии'}).getByRole('heading',{name:'Историческая студия'}).waitFor();assert.equal(new URL(page.url()).searchParams.get('studio'),legacyId);assert.ok(legacyFollowed);await page.goto(base+feed);await shown(24);}
 malformed=true;await page.reload();await listing().getByRole('alert').filter({hasText:'Не удалось загрузить ленту работ'}).waitFor();assert.equal(await works().count(),0);malformed=false;
 enabled=false;await page.goto(base+feed);await main.getByText('Лента работ временно недоступна',{exact:true}).waitFor();assert.equal(await works().count(),0);await page.goto(base+url);await main.getByRole('region',{name:'Каталог студий автозвука',exact:true}).waitFor();assert.equal(await main.getByRole('link',{name:'Работы студий',exact:true}).count(),0);
 console.log(`${engine} ${width}: bounded feed/pagination/search/city/service, work reader/back, guest/auth and follow/unfollow/personal feed, profile follow, error/disabled authority, no overflow.`);
 }finally{await context.close()}
}}finally{await browser.close();await new Promise(r=>server.close(r))}
