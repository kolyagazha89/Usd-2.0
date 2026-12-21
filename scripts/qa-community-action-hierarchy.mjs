import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve,extname,sep} from 'node:path';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

// Built site, local and synthetic only. A baseline can be supplied for before/after screenshots.
const dist=resolve(process.env.USD_COMMUNITY_BUILD??'frontend/dist');
const baseline=process.env.USD_COMMUNITY_BASELINE==='1';
const out=process.env.USD_COMMUNITY_SCREENSHOTS;
const engine=process.env.USD_BROWSER_ENGINE??'chromium';
const {[engine]:type}=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(dist,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
  if(path!==dist&&!path.startsWith(dist+sep))return res.writeHead(403).end();
  const file=extname(path)?path:resolve(dist,'index.html');
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream'}).end(bytes);
 }catch{res.writeHead(404).end()}
});
const athlete={id:'pilot',firstName:'Андрей',lastName:'Тестовый',city:'Тюмень',cars:[],registrations:[]};
const team={id:'fixture-team',name:'Клуб автозвука',isActive:true,members:[],historicalMembers:[],posts:[],description:'Тестовая команда.'};
const car={id:'fixture-car',brand:'Lada',model:'Веста',participant:athlete,configurations:[]};
const story={id:'fixture-story',title:'Как мы построили повседневную систему',publishedAt:'2026-12-11T12:00:00Z',description:'Сборка акустики.',car};
const b=await type.launch(getBrowserLaunchOptions());
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
if(out)await mkdir(out,{recursive:true});
try{
 for(const width of getCandidateQaOptions().widths){
  const c=await b.newContext({viewport:{width,height:width<600?844:920},reducedMotion:'reduce',serviceWorkers:'block'});
  let signedIn=false;
  const user={id:'fixture-account',email:'account@example.invalid',role:'PARTICIPANT',participantId:athlete.id};
  await c.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   const p=url.pathname;
   if(p==='/auth/refresh')return signedIn?route.fulfill({json:{accessToken:'synthetic-fixture',user}}):route.fulfill({status:401,json:{}});
   if(p==='/auth/me')return route.fulfill({json:user});
   if(p.endsWith('/follow'))return route.fulfill({json:{following:route.request().method()==='PUT'}});
   const data=p==='/site-settings/public'?{settings:{features:{wiki:true,communityFollows:true},homepage:{blocks:[]},branding:{},news:[],partners:[],legal:{}}}:
    p==='/participants/pilot'?athlete:p==='/teams/public'?[team]:p==='/teams/mode'?{fullManagement:true}:
    p==='/cars/fixture-car'?car:p==='/garage-journal/public/feed'||p==='/garage-journal/cars/fixture-car/public'?{enabled:true,items:[story],hasMore:false}:[];
   return route.fulfill({json:data});
  });
  const page=await c.newPage();page.setDefaultTimeout(4500);
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  const inspect=async(loc,slug)=>{
   const boxes=await loc.evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return [Math.round(r.height),Math.round(r.width),r.left,r.right]}));
   assert.ok(boxes.length>0,slug+' missing controls');
   if(!baseline){for(const [h,w,left,right] of boxes){assert.ok(h>=44&&w>=44,slug+' small target '+[h,w]);assert.ok(left>=0&&right<=width+1,slug+' clipped: '+[left,right,width]);}
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflow '+slug);}
   if(out&&[390,1440].includes(width))await page.screenshot({path:resolve(out,engine+'-'+width+'-'+slug+'.png')});
  };
  await page.goto(base+'/news?feed=garage&view=following');
  const accept=page.getByRole('button',{name:'Только необходимые',exact:true});await accept.waitFor();await accept.click();
  const signIn=page.locator('.garage-feed-empty a');
  await signIn.waitFor();
  await inspect(page.locator('.garage-news-tabs a,.garage-feed-filter a,.garage-feed-empty a'),'feed');
  if(!baseline)assert.equal(await page.locator('.garage-news-tabs .u-primary,.garage-feed-filter .u-primary').count(),0);
  assert.match(await signIn.getAttribute('href'),/login\?next=/);
  await page.locator('.garage-news-tabs').getByRole('link',{name:'USD Wiki'}).click();
  const topic=page.locator('.usd-wiki-topics a').nth(1);await topic.click();
  assert.equal(await topic.getAttribute('aria-current'),'page');
  await inspect(page.locator('.garage-news-tabs a,.usd-wiki-topics a'),'wiki');
  await page.goto(base+'/news?feed=garage');
  await page.locator('.garage-news-card').waitFor();
  await inspect(page.locator('.garage-news-card a'),'populated-feed');
  await page.goto(base+'/cars/fixture-car?view=journal');
  await page.locator('.public-garage-journal article').waitFor();
  await inspect(page.locator('.public-garage-journal article a'),'car-journal');
  assert.match(await page.getByRole('link',{name:'Читать статью',exact:true}).getAttribute('href'),/journal=fixture-story/);
  await page.goto(base+'/teams');
  const sections=page.getByRole('group',{name:'Раздел команд'});
  await sections.getByRole('button',{name:'Каталог команд'}).waitFor();
  await inspect(sections.getByRole('button'),'team-directory');
  const standings=sections.getByRole('button',{name:'Результаты по этапам и сезонам'});
  await standings.click();assert.equal(await standings.getAttribute('aria-pressed'),'true');
  await sections.getByRole('button',{name:'Каталог команд'}).click();
  await page.getByRole('link',{name:/Открыть команду/}).click();
  const fav=page.getByRole('button',{name:'В избранное',exact:true});await fav.click();
  assert.equal(await page.getByRole('button',{name:'В избранном',exact:true}).getAttribute('aria-pressed'),'true');
  await inspect(page.locator('.passport-team-hero :is(button,a)'),'team');
  assert.match(await page.getByRole('link',{name:'Вступить в команду'}).getAttribute('href'),/teamId=fixture-team/);
  await page.goto(base+'/participants/pilot');
  await page.getByRole('link',{name:'Сравнить результаты',exact:true}).waitFor();
  await inspect(page.locator('.ath-profile-actions :is(a,button)'),'athlete');
  await page.getByRole('button',{name:'В избранное',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'В избранном',exact:true}).getAttribute('aria-pressed'),'true');
  if(!baseline){
   signedIn=true;
   await page.goto(base+'/teams/'+encodeURIComponent(team.name));
   const follow=page.getByRole('button',{name:'Подписка на команду',exact:true});await follow.waitFor();
   assert.ok(!(await follow.getAttribute('class')).includes('u-primary'));
   await follow.click();await page.locator('.garage-follow button[aria-pressed=true]').waitFor();
   assert.equal(await page.locator('.team-public .u-primary').count(),1);
  }
  assert.deepEqual(errors,[]);
  console.log(engine,width,'feed/guest, feed/populated, wiki, car journal, team, athlete: OK');
  await c.close();
 }
}finally{await b.close();await new Promise(r=>server.close(r))}
