// Real built UI on loopback; the only API responses are synthetic. No external requests.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const engine=process.env.USD_BROWSER_ENGINE==='webkit'?'webkit':'chromium';
const playwright=load('playwright');
const root=resolve('frontend/dist'),out=resolve('candidate-auto-articles-'+engine);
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
const browser=await playwright[engine].launch(getBrowserLaunchOptions());
try{

 for(const width of (process.env.USD_ARTICLE_WIDTHS??'320,375,390,430,768,1024,1440,1920').split(',').map(Number)){
  const user={id:'fixture-admin',role:'ADMIN',email:'synthetic@example.invalid',participantId:null};
  const item={id:'acdf0001',title:'Учебный мерч',description:'',category:'CLOTHING',isActive:false,variants:[]};
  const ops=[],previewCodes=['MANUAL-M','USD-ACDF0001-002'];let lost=false;
  const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  const a=await ctx.newPage();a.setDefaultTimeout(7500);
  await ctx.route('**/*',async r=>{
   const req=r.request(),url=new URL(req.url()),p=url.pathname;
   if(url.origin===base)return r.continue();
   if(!isCandidateApiRequest(url))return r.abort();
   if(p==='/auth/refresh')return r.fulfill({json:{user,accessToken:'fixed-synthetic-token'}});
   if(p==='/auth/me')return r.fulfill({json:user});
   if(p==='/site-settings/public')return r.fulfill({json:{settings:{branding:{siteName:'USD'},features:{marketPilot:true}}}});
   if(p==='/market/status')return r.fulfill({json:{enabled:true,sandbox:false,offline:false,storefrontOpen:true}});
   if(p==='/market/admin')return r.fulfill({json:{products:[item],points:[],hasMore:false}});
   if(p.endsWith('/variants')){
    const data=req.postDataJSON();ops.push(data);
    assert.match(data.requestKey,/^[a-f0-9-]{36}$/i);
    if(!lost){assert.equal(data.code,undefined);lost=true;return r.abort('failed')}
    assert.equal(data.requestKey,ops[0].requestKey);
    if(data.code){assert.equal(data.code,'FIXTURE-NEW');return r.fulfill({status:409,json:{message:'Вариант уже сохранён с другими данными.'}})}
    item.variants=[{id:data.requestKey,code:'USD-ACDF0001-001',variant:data.variant,priceMinor:data.priceMinor,barcode:null,color:null,size:null,inventory:[],isActive:true}];
    return r.fulfill({json:{id:data.requestKey,code:'USD-ACDF0001-001'}});
   }
   if(p.endsWith('/size-run/preview')){
    const data=req.postDataJSON();assert.equal(data.prefix,undefined);assert.deepEqual(data.sizes,['M','L']);
    const items=data.sizes.map((size,i)=>({row:{code:previewCodes[i],color:data.color,size,variant:data.color+' · '+size,priceMinor:data.priceMinor},action:i?'create':'same'}));
    return r.fulfill({json:{items,summary:{create:1,update:0},revision:'a'.repeat(64)}});
   }
   if(p.endsWith('/size-run')){
    const data=req.postDataJSON();assert.equal(data.prefix,undefined);assert.equal(data.revision,'a'.repeat(64));
    return r.fulfill({json:{summary:{create:1,update:0}}});
   }
   return r.fulfill({json:[]});
  });
  await a.goto(base+'/admin/market?tab=catalog');
  await a.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:400}).catch(()=>{});
  await a.getByRole('button',{name:'Открыть товар: '+item.title,exact:true}).click();
  await a.getByRole('button',{name:'Один вариант',exact:true}).click();
  const single=a.getByRole('form',{name:'Редактор магазина'});
  assert.equal(await single.getByRole('textbox',{name:'Артикул SKU'}).count(),0);
  await single.getByText('Указать свой артикул',{exact:true}).click();
  assert.equal(await single.getByRole('textbox',{name:'Артикул SKU'}).isVisible(),true);
  await single.getByText('Указать свой артикул',{exact:true}).click();
  await single.getByLabel('Название варианта').fill('Классика');
  await single.getByLabel('Цена, ₽',{exact:true}).fill('1200');
  await single.getByRole('button',{name:'Сохранить',exact:true}).click();
  await a.getByRole('alert').first().waitFor();
  await single.getByText('Указать свой артикул',{exact:true}).click();
  const code=single.getByRole('textbox',{name:'Артикул SKU'});await code.fill('FIXTURE-NEW');
  await single.getByRole('button',{name:'Сохранить',exact:true}).click();
  await a.getByText('Вариант уже сохранён с другими данными.',{exact:true}).waitFor();
  await code.fill('');
  await single.getByRole('button',{name:'Сохранить',exact:true}).click();
  await a.getByText('Вариант сохранён.',{exact:true}).waitFor();assert.equal(ops.length,3);
  await a.getByRole('button',{name:'Добавить размеры',exact:true}).click();
  const bulk=a.getByRole('form',{name:'Добавить несколько вариантов'});
  assert.equal(await bulk.getByRole('textbox',{name:'Префикс артикулов'}).count(),0);
  await bulk.getByLabel('Цвет',{exact:true}).fill('Чёрный');await bulk.getByLabel('Размеры',{exact:true}).fill('M,L');
  await bulk.getByLabel('Цена за штуку, ₽').fill('900');await bulk.getByRole('button',{name:'Проверить варианты'}).click();
  await bulk.getByText('MANUAL-M · Уже сохранён',{exact:true}).waitFor();
  await bulk.getByText('USD-ACDF0001-002 · Будет добавлен',{exact:true}).waitFor();
  assert(await a.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
  if([390,1440].includes(width))await bulk.screenshot({path:join(out,'PREVIEW-'+width+'.png')});
  await bulk.getByRole('button',{name:'Добавить варианты',exact:true}).click();
  await a.getByText('Вариантов добавлено: 1.',{exact:true}).waitFor();
  // A server-assigned article must remain usable unchanged from editing through label selection.
  await a.getByRole('button',{name:'Изменить вариант: USD-ACDF0001-001',exact:true}).click();
  const issued=single.getByRole('textbox',{name:'Артикул SKU'});
  assert.equal(await issued.inputValue(),'USD-ACDF0001-001');
  assert.equal(await issued.isEditable(),false);
  await single.getByRole('button',{name:'Отмена',exact:true}).click();
  await a.locator('summary[aria-label="Действия: USD-ACDF0001-001"]').click();
  await a.getByRole('button',{name:'Этикетка: USD-ACDF0001-001',exact:true}).click();
  await a.getByRole('form',{name:'Параметры этикетки'}).getByRole('img',{name:'Внутренний штрихкод USD:USD-ACDF0001-001',exact:true}).waitFor();
  await ctx.close();console.log(engine,width,'single+lost-response retry, manual override, structured auto forecast and commit');
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
