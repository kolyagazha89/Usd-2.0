import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {publicSeoMetadata, structuredDataForPage, isIndexablePublicRoute} from '../src/public/seo-model.ts';

test('public pages get a descriptive, distinct search title and summary',()=>{
 const stages=publicSeoMetadata('/stages',null);
 const news=publicSeoMetadata('/news',null);
 assert.match(stages.title,/Этапы|Календарь/);
 assert.match(stages.description,/автозвук/);
 assert.notEqual(stages.description,news.description);
 assert.match(news.title,/Новости/);
});

test('published stage metadata includes event name and city, not generic card text',()=>{
 const stage={id:'stage-1',name:'USD Winter Cup Краснодар',city:'Краснодар',date:'2026-11-28T10:00:00.000Z',venue:'FRESH Auto',address:'Дзержинского 231/1',status:'PUBLISHED'};
 const result=publicSeoMetadata('/stages/stage-1',stage);
 assert.match(result.title,/USD Winter Cup Краснодар/);
 assert.match(result.description,/Краснодар/);
 assert.equal(result.indexable,true);
 const schema=structuredDataForPage('/stages/stage-1',stage,'https://app.usd-russia.ru');
 assert.equal(schema['@type'],'SportsEvent');
 assert.equal(schema.name,stage.name);
 assert.equal(schema.location.address.addressLocality,'Краснодар');
 assert.equal(schema.startDate,stage.date);
});

test('private token pages and missing paths cannot be indexed',()=>{
 assert.equal(isIndexablePublicRoute('/usd-id/'+'a'.repeat(48)),false);
 assert.equal(isIndexablePublicRoute('/nonsense-404'),false);
 assert.equal(isIndexablePublicRoute('/stages/abc'),true);
 assert.equal(isIndexablePublicRoute('/teams/USD%20Team'),true);
 assert.equal(isIndexablePublicRoute('/teams/%E0%A4%A'),false);
 assert.equal(publicSeoMetadata('/stages/%E0%A4%A').title,'Страница не найдена — USD');
 assert.equal(isIndexablePublicRoute('/news'),true);
});

test('home page uses Organization structured data without private fields',()=>{
 const schema=structuredDataForPage('/',null,'https://app.usd-russia.ru');
 assert.equal(schema['@type'],'Organization');
 assert.equal(schema.url,'https://app.usd-russia.ru/');
 assert.equal(schema.name,'USD — Ultimate Sound Destruction');
 assert.equal(schema.email,undefined);
});

test('nginx serves robots as text, dynamic sitemap as XML and rejects unknown SPA paths',async()=>{
 const conf=await readFile(new URL('../nginx.conf',import.meta.url),'utf8');
 const robots=await readFile(new URL('../public/robots.txt',import.meta.url),'utf8');
 assert.match(conf,/location = \/sitemap\.xml/);
 assert.match(conf,/proxy_pass\s+http:/);
 assert.match(conf,/location = \/robots\.txt/);
 assert.match(conf,/return 404/);
 assert.match(conf,/X-Robots-Tag/);
 // $uri changes to /index.html after SPA rewrite. Only the immutable original
 // request URI can reliably keep private routes noindexed.
 assert.match(conf,/map \$request_uri \$usd_robots_tag/);
 assert.match(conf,/login\|verify-email/);
 assert.ok(conf.includes('~^/venue/live/?$ 1;'));
 const map=conf.split('map $uri $usd_spa_route {')[1].split('\n}')[0];
 const studioRoutes=map.split('\n').filter(line=>line.includes('~^/usd-pro')).map(line=>new RegExp(line.trim().replace(/^"?~/,'').replace(/"?\s+1;$/,'')));
 const canReach=path=>studioRoutes.some(route=>route.test(path));
 assert.equal(canReach('/usd-pro'),true);
 assert.equal(canReach('/usd-pro/studio-test/works/work-one'),true);
 for(const path of ['/usd-pro/private','/usd-pro/studio-test/works','/usd-pro/abc/works/x/extra','/usd-pro/abc/works/slug.with.dot','/usd-pro/'+'a'.repeat(129)+'/works/x']){
  assert.equal(canReach(path),false,path);
 }

 assert.ok(conf.includes('~^/venue/live([?]|$) "noindex, nofollow";'));
 assert.match(conf,/offline-event/);
 assert.match(robots,/Sitemap: https:\/\/app\.usd-russia\.ru\/sitemap\.xml/);
 assert.match(robots,/Disallow: \/admin/);
 assert.match(robots,/Disallow: \/participant/);
});


test('published legal document pages have the correct title rather than a 404 title',()=>{
 const titles={
  privacyPolicy:'Политика обработки персональных данных',
  personalDataConsent:'Согласие на обработку персональных данных',
  termsOfUse:'Пользовательское соглашение',
  cookiePolicy:'Политика cookie',
  newsletterConsent:'Согласие на рассылку',
  photoProfileConsent:'Согласие на публикацию профиля',
 };
 for(const [key,title] of Object.entries(titles)){
  const path='/documents/'+key;
  assert.equal(isIndexablePublicRoute(path),true,path);
  const metadata=publicSeoMetadata(path);
  assert.match(metadata.title,new RegExp(title,'i'),path);
  assert.doesNotMatch(metadata.title,/не найдена/i,path);
  assert.equal(metadata.indexable,true,path);
 }
 assert.equal(isIndexablePublicRoute('/documents/unknown-document'),false);
 assert.equal(publicSeoMetadata('/documents/unknown-document').indexable,false);
 assert.equal(isIndexablePublicRoute('/documents/%2Fsecret'),false);
});

test('USD Pro work uses only the visible public studio and exact work on reload',()=>{
 const path='/usd-pro/abc/works/demo';
 const studio={id:'abc',name:'Аудио',tier:'STUDIO',isActive:true,isPublished:true,studioPlacement:'USD_PRO',
  studioProfile:{contactUrl:'https://example.test/',works:[{id:'demo',title:'Проект 2107'}]}};
 const settings={features:{usdPro:true},partners:[studio]};
 assert.equal(publicSeoMetadata(path).title,'Студии автозвука');
 assert.equal(publicSeoMetadata(path+'?utm_source=share',null,settings).title,'Проект 2107 · Аудио — Студии автозвука');
 for(const query of ['cabinet=1','apply=1'])assert.equal(publicSeoMetadata(path+'?'+query,null,settings).title,'Студии автозвука');
 for(const patch of [{isActive:false},{isPublished:false},{studioPlacement:'PARTNERS'},{id:'other'},{studioProfile:{...studio.studioProfile,contactUrl:''}}]){
  const meta=publicSeoMetadata(path,null,{...settings,partners:[{...studio,...patch}]});
  assert.equal(meta.title,'Студии автозвука');
  assert.equal(meta.indexable,false);
 }
 assert.equal(publicSeoMetadata(path,null,{...settings,features:{usdPro:false}}).title,'Студии автозвука');
 assert.equal(publicSeoMetadata(path+'2',null,settings).title,'Студии автозвука');
 assert.doesNotMatch(publicSeoMetadata(path+'/extra',null,settings).title,/Проект 2107/);
});

test('feature-gated deep links and reloads match the exact SPA routes without indexing them',async()=>{
 const config=await readFile(new URL('../nginx.conf',import.meta.url),'utf8');
 const block=config.split('map $uri $usd_spa_route {')[1].split('\n}')[0];
 const routes=[...block.matchAll(/^\s*"?~(\*?)(.+?)"?\s+([01]);$/gm)].map(([,icase,re,value])=>[new RegExp(re,icase?'i':''),value==='1']);
 const allowed=path=>routes.find(([re])=>re.test(path))?.[1]??false;
 for(const pathname of ['/tools','/tools/']){
  for(const query of ['','?tool=energy','?tool=port&car=demo&calculation=mine']){
   const url=pathname+query;
   assert.ok(allowed(pathname),url);
   assert.equal(publicSeoMetadata(url).title,'Калькуляторы автозвука — USD');
   assert.equal(publicSeoMetadata(url).indexable,false);
  }
 }
 for(const path of ['/equipment','/equipment/','/equipment/model-1','/equipment/A_1/','/equipment/'+'a'.repeat(128)]){
  assert.ok(allowed(path),path);assert.equal(publicSeoMetadata(path+'?view=brands').title,'Справочник оборудования — USD');
  assert.equal(publicSeoMetadata(path).indexable,false);
 }
 for(const path of ['/tools/private','/tools/anything/nested','/tools-old','/toolset','/equipment-old','/equipment/brands','/equipment/BrAnDs/','/equipment/admin','/equipment/admin/reviews','/equipment/one/reviews','/equipment/_bad','/equipment/bad.id','/equipment/'+'a'.repeat(129)]){
  assert.ok(!allowed(path),path);
  assert.match(publicSeoMetadata(path).title,/не найдена/);
 }
 assert.ok(config.includes('~^/equipment(/|[?]|$) "noindex, nofollow";'));
 assert.ok(config.includes('~^/tools/?([?]|$) "noindex, nofollow";'));
});


test('standalone knowledge library metadata respects feature visibility and editor privacy',()=>{
 const enabled={features:{wiki:true}},disabled={features:{wiki:false}};
 for(const path of ['/wiki','/wiki?topic=INSTALLATION','/news?feed=wiki']){
  const meta=publicSeoMetadata(path,undefined,enabled);assert.equal(meta.title,'База знаний USD — статьи и инструкции по автозвуку');assert.equal(meta.indexable,true);
  assert.equal(publicSeoMetadata(path,undefined,disabled).indexable,false);assert.equal(publicSeoMetadata(path).indexable,false);
 }
 assert.equal(publicSeoMetadata('/wiki?view=write',undefined,enabled).indexable,false);
 assert.equal(publicSeoMetadata('/wiki/arbitrary-unpublished',undefined,enabled).indexable,false);
 assert.equal(publicSeoMetadata('/wiki/published',undefined,{...enabled,news:[{id:'published',wiki:{},isPublished:true}]}).indexable,true);
 assert.equal(publicSeoMetadata('/wiki?view=forum',undefined,enabled).title,'Форум автозвука — База знаний USD');
 assert.equal(publicSeoMetadata('/wiki?view=forum',undefined,enabled).indexable,true);
 assert.equal(publicSeoMetadata('/wiki?view=forum&thread=missing',undefined,enabled).indexable,false);
 assert.equal(publicSeoMetadata('/news/wiki-f0000001-aaaa-4bbb-8ccc-ddddeeeeeeee',undefined,enabled).title,'Статья — База знаний USD');
 assert.equal(publicSeoMetadata('/news?feed=garage').title,publicSeoMetadata('/news').title);
});

test('Wiki reload and deep links are bounded by the actual ingress map',async()=>{
 const config=await readFile(new URL('../nginx.conf',import.meta.url),'utf8');
 const block=config.split('map $uri $usd_spa_route {')[1].split('\n}')[0];
 const routes=[...block.matchAll(/^\s*"?~(\*?)(.+?)"?\s+([01]);$/gm)].map(([,icase,re,value])=>[new RegExp(re,icase?'i':''),value==='1']);
 const allowed=path=>routes.find(([re])=>re.test(path))?.[1]??false;
 for(const path of ['/wiki','/wiki/','/wiki/editorial-fixture','/wiki/wiki-12345678-aaaa-4bbb-8ccc-123456789012'])assert.equal(allowed(path),true,path);
 for(const path of ['/wiki-old','/wiki/one/two','/wiki/'+ 'a'.repeat(601)])assert.equal(allowed(path),false,path);
 assert.ok(config.includes('~^/wiki[?].*view=write'));
});
