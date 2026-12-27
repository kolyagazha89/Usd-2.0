// Real built UI on loopback; the only API responses are synthetic. No external requests.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const {chromium}=load('playwright'),{AxeBuilder}=load('@axe-core/playwright');
const root=resolve('frontend/dist'),out=resolve('candidate-navigation-cms');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return}
 try{
  let body,type;
  try{body=await readFile(file);type=mime[extname(file)];}
  catch{body=await readFile(join(root,'index.html'));type=mime['.html'];}
  res.writeHead(200,{'Content-Type':type??'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch(getBrowserLaunchOptions());
try{
 for(const width of [320,390,1440]){


  const features={marketPilot:true,audioTools:true,publicEquipment:true};
  const user={id:'fixture-admin',role:'ADMIN',email:'synthetic@example.invalid',participantId:null};
  const settings={branding:{siteName:'USD'},homepage:{blocks:[]},catalogs:{},market:{storefrontPaused:false},legal:{},footer:{},
   navigation:{items:[{id:'news',label:'Новости',enabled:true,path:'/news',sortOrder:0}]}};
  let loggedIn=true,writes=0;
  const ctx=await browser.newContext({viewport:{width,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
  await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname;
   if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   if(p.startsWith('/auth/')&&!loggedIn)return route.fulfill({status:401,json:{}});
   if(p==='/auth/refresh')return route.fulfill({json:{user,accessToken:'fixed-synthetic-token'}});
   if(p==='/auth/me')return route.fulfill({json:user});
   if(p==='/site-settings/public')return route.fulfill({json:{settings:{...settings,features}}});
   if(p==='/site-settings'){
    if(req.method()==='PATCH'){
     const input=req.postDataJSON();
     assert.deepEqual(Object.keys(input),['navigation']);
     settings.navigation=input.navigation;writes++;
    }
    return route.fulfill({json:{settings}});
   }
   return route.fulfill({json:[]});
  });
  const a=await ctx.newPage();
  a.setDefaultTimeout(5000);
  const admin='/admin/site-settings?section=navigation';
  async function visit(path){
   await a.goto(base+path);
   await a.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:600}).catch(()=>{});
  }
  async function shot(name,scope,el){
   if(el)await el.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
   await a.screenshot({path:join(out,name+'-'+width+'.png')});
   assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
   const errors=(await new AxeBuilder({page:a}).include(scope).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations;
   assert.deepEqual(errors.map(e=>e.id),[]);
  }
  const input=path=>a.getByRole('textbox',{name:'Название пункта '+path,exact:true});
  const placement=path=>a.getByRole('combobox',{name:'Размещение '+path,exact:true});
  const preview=a.getByRole('navigation',{name:'Предпросмотр меню',exact:true});
  const save=async()=>{
   await a.getByRole('button',{name:'Сохранить изменения',exact:true}).click();
   await a.locator('.save-ok').waitFor();
  };
  await visit(admin);
  await input('/news').fill('Лента');
  await save();
  assert.ok(!settings.navigation.items.some(item=>['/market','/tools','/equipment'].includes(item.path)));
  await a.getByRole('checkbox',{name:'Показывать /cars'}).check();
  await input('/cars').fill('Гаражи');
  await shot('CARS','.settings-navigation-list',input('/cars'));
  const box=await input('/cars').boundingBox();
  assert.ok(box.width>155,'car label input too narrow');
  await placement('/market').selectOption('menu');
  await input('/market').fill('');
  await input('/market').pressSequentially('Наш мерч');
  await a.getByRole('button',{name:'Поднять Наш мерч'}).click();
  await placement('/tools').selectOption('hidden');
  await placement('/equipment').selectOption('menu');
  await input('/equipment').fill('Компоненты');
  await shot('PLACEMENT','.settings-navigation-list',placement('/market'));
  await save();
  assert.equal(writes,2);
  assert.equal(settings.navigation.items.length,17);
  assert.equal(settings.navigation.items[13].path,'/market');
  await a.reload();
  await preview.getByText('Компоненты').waitFor();
  const expected=['Лента','Гаражи','Наш мерч','Компоненты'];
  assert.deepEqual(await preview.locator('span').allTextContents(),expected);
  assert.equal(await placement('/tools').inputValue(),'hidden');
  await shot('PREVIEW','.settings-navigation-preview',preview);
  loggedIn=false;
  async function verify(names){
   await visit('/cars');
   const header=a.locator('.public-nav-links');
   const toggle=a.getByRole('button',{name:'Открыть меню',exact:true});
   await a.locator('.u-footer a[href="/cars"]').waitFor({state:'attached'});
   if(await toggle.isVisible())await toggle.click();
   const links='a:is([href="/news"],[href="/cars"],[href="/market"],[href="/tools"],[href="/equipment"])';
   assert.deepEqual(await header.locator(links).allTextContents(),names);
   assert.deepEqual(await a.locator('.u-footer').locator(links).allTextContents(),names);
   assert.deepEqual(await a.locator('.u-mobile-dock').locator(links).allTextContents(),names.slice(0,3));
   for(const legal of ['/privacy','/terms','/consent'])assert.equal(await a.locator('.u-footer a[href="'+legal+'"]').count(),1);
  }
  await verify(expected);
  await shot('HEADER','.public-nav');
  settings.market.storefrontPaused=true;
  await verify(['Лента','Гаражи','Компоненты']);
  features.publicEquipment=false;
  await verify(['Лента','Гаражи']);
  settings.navigation.items.forEach(row=>row.enabled=true);
  settings.market.storefrontPaused=false;features.publicEquipment=true;
  await visit('/cars');
  await a.locator('.public-nav-links a[href="/market"]').waitFor({state:'attached'});
  const open=a.getByRole('button',{name:'Открыть меню',exact:true});
  if(await open.isVisible())await open.click();
  await shot('FULL','.public-nav');
  assert.ok(await a.locator('.public-nav-links').evaluate(nav=>{
   const bounds=nav.getBoundingClientRect();
   return [...nav.querySelectorAll('a')].filter(link=>link.getClientRects().length>0).every(link=>{
    const rect=link.getBoundingClientRect();
    return rect.left>=bounds.left-1&&rect.right<=bounds.right+1;
   });
  }),'all links must remain inside the navigation without covering the logo');
  assert.equal(await a.locator('.public-nav-links a').count(),19);
  await ctx.close();console.log(width+': CMS save/reload, legacy, explicit visibility, order, preview, header, dock, footer, pause, controls, scoped WCAG passed');
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
