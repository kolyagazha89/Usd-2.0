import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const browsers=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const engine=process.env.USD_BROWSER_ENGINE||'chromium';
if(engine!=='chromium'&&engine!=='webkit')throw new Error('Unsupported browser engine');
const output=path.resolve('candidate-browser-qa','studio-composer-reader'+(engine==='chromium'?'':'-'+engine));
await mkdir(output,{recursive:true});
const dist=path.resolve('frontend/dist');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  const file=path.resolve(dist,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(dist+path.sep))throw Error();
  const data=await readFile(file).catch(()=>readFile(path.join(dist,'index.html')));
  const contentType=types[path.extname(file)]??'text/html';
  res.writeHead(200,{'Content-Type':contentType});res.end(data);
 }catch{res.writeHead(404).end()}
});

const studioPng=await readFile(new URL('./qa-fixtures/garage-speaker.png',import.meta.url));
const browser=await browsers[engine].launch(getBrowserLaunchOptions());
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const id='studio-reader',rich='rich-article',legacy='project-2';
const studio={id,name:'Студия синтетической проверки',description:'Студия для чтения',tier:'STUDIO',isActive:true,isPublished:true,studioPlacement:'USD_PRO',
 studioProfile:{city:'Тюмень',verifiedOn:'2026-01-01',services:['Настройка DSP'],contactUrl:'https://example.test/contact',
 works:[
  {id:rich,title:'Статья с фотографией внутри',description:'Старое краткое описание',photos:[{id:'bound-photo',caption:'Подпись'}],articleBlocks:[
   {kind:'heading',text:'Задача'},{kind:'paragraph',text:'Первый шаг'},{kind:'image',assetId:'bound-photo',alt:'Синтетическое фото',caption:'Подпись'},
   {kind:'paragraph',text:'Второй шаг'}]},
  {title:'Прежняя работа',description:'Архивный абзац',url:'https://example.test/archive',photos:[{id:'archive-photo',caption:'Архивное фото'}]},
 ]}};
try{
 for(const width of getCandidateQaOptions().widths){
  const context=await browser.newContext({viewport:{width,height:960},serviceWorkers:'block',reducedMotion:'reduce'});
  const reads=[];
  let richProjection=false,failNextImage=false,discussionAvailable=false;
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin===base)return route.continue();
   if(!isCandidateApiRequest(url))return route.abort();
   if(url.pathname==='/site-settings/public'){
    const [main,...legacyWorks]=studio.studioProfile.works;
    const {articleBlocks:_,...gallery}=main;
    return route.fulfill({json:{settings:{partners:[{...studio,studioProfile:{...studio.studioProfile,
     works:[richProjection?main:gallery,...legacyWorks]}}],features:{usdPro:true},homepage:{blocks:[]}}}});
   }
   if(url.pathname.includes('/studio-discussions/')&&url.pathname.endsWith('/discussion'))return route.fulfill({json:discussionAvailable?{enabled:true,items:[],likes:0,hasMore:false}:[]});
   if(url.pathname.includes('/photos/')){
    reads.push(url.pathname);
    if(failNextImage&&url.pathname==='/studio-applications/public/'+id+'/photos/bound-photo'&&!url.searchParams.has('retry')){failNextImage=false;return route.fulfill({status:503,headers:{'Cache-Control':'no-store'},body:''})}
    if(url.pathname.startsWith('/studio-applications/public/'+id+'/photos/'))return route.fulfill({contentType:'image/png',headers:{'Cache-Control':'no-store'},body:studioPng});
    return route.fulfill({status:404,json:{}});
   }
   if(url.pathname.startsWith('/auth/'))return route.fulfill({status:401,json:{}});
   return route.fulfill({json:[]});
  });
  const page=await context.newPage();page.setDefaultTimeout(7500);
  await page.goto(base+'/usd-pro/'+id+'/works/'+rich);
  const consent=page.getByRole('button',{name:'Только необходимые',exact:true});if(await consent.isVisible())await consent.click();
  const article=page.getByRole('article',{name:'Работа студии: Статья с фотографией внутри'});
  await article.getByText('Старое краткое описание').waitFor();
  assert.equal(await article.locator('.garage-article-body').count(),0);
  const discussion=page.getByRole('region',{name:'Обсуждение'});
  await discussion.getByRole('alert').filter({hasText:'Не удалось загрузить обсуждение.'}).waitFor();
  discussionAvailable=true;await discussion.getByRole('button',{name:'Повторить',exact:true}).click();
  await discussion.getByText('Комментариев пока нет.',{exact:true}).waitFor();
  assert.ok(await discussion.getByRole('link',{name:/Войти и оценить/}).isVisible());
  assert.equal(await discussion.getByRole('form',{name:'Новый комментарий'}).count(),0);
  assert.ok(await article.getByText('Старое краткое описание').isVisible());
  const oldCanonical=page.url();
  richProjection=true;
  await page.reload();
  const photo=article.getByRole('img',{name:'Синтетическое фото'});
  await photo.waitFor();await photo.evaluate(img=>img.decode());
  assert.equal(await article.locator('.garage-article-body').evaluate(el=>Array.from(el.children).map(child=>child.textContent?.trim()).join('|')),'Задача|Первый шаг|Подпись|Второй шаг');
  assert.equal(await article.getByText('Старое краткое описание').count(),0);
  assert.equal(await article.getByRole('img').count(),1);
  assert.equal(page.url(),oldCanonical);
  const back=article.getByRole('link',{name:'Все работы студии'});
  const plainCard='/usd-pro?view=studios&studio='+id;
  assert.equal(await back.getAttribute('href'),plainCard);
  assert.deepEqual(await article.locator('h1,h2,h3,h4').evaluateAll(nodes=>nodes.map(el=>el.localName)),['h1','h2']);
  assert.ok(await article.evaluate(el=>el.clientWidth<=Math.min(innerWidth,788)));
  const naturalSize=img=>img.clientWidth<=img.naturalWidth&&img.clientHeight<=img.naturalHeight
    &&Math.abs(img.clientHeight-img.clientWidth*img.naturalHeight/img.naturalWidth)<1.5;
  assert.ok(await photo.evaluate(naturalSize));
  assert.equal(await article.locator('.garage-article-body').evaluate(el=>getComputedStyle(el).display),'grid');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:path.join(output,`structured-${width}.png`),fullPage:true});
  // A project is still readable when its media request fails. Retry just the
  // affected public asset, not the page, session or other images.
  failNextImage=true;
  const failedPhoto=page.waitForResponse(response=>new URL(response.url()).pathname==='/studio-applications/public/'+id+'/photos/bound-photo'&&response.status()===503);
  await page.reload();
  // The actual article image is lazy-loaded. At 320px WebKit may not
  // request it until the reader scrolls. Its caption survives media failure.
  await article.locator('figcaption').scrollIntoViewIfNeeded();
  await failedPhoto;
  assert.equal(failNextImage,false,'fail the actual structured photo, not an unrelated image');
  const retry=article.getByRole('button',{name:'Повторить загрузку фотографии'});
  await retry.waitFor();await article.getByText('Второй шаг').waitFor();
  assert.equal(await article.locator('figcaption').textContent(),'Подпись');
  const beforeRetry=reads.length,docs=await page.evaluate(()=>performance.timeOrigin);
  await retry.focus();await retry.press('Enter');
  const original=article.getByRole('link',{name:/Открыть фотографию: Синтетическое фото/});
  await original.waitFor();await photo.evaluate(img=>img.decode());
  assert.equal(await original.getAttribute('target'),'_blank');
  assert.match(await original.getAttribute('href'),/\/studio-applications\/public\/studio-reader\/photos\/bound-photo$/);
  assert.equal(await original.evaluate(el=>document.activeElement===el),true);
  assert.equal(await page.evaluate(()=>performance.timeOrigin),docs);
  assert.equal(reads.length,beforeRetry+1);
  assert.equal(await article.getByRole('link',{name:'Связаться со студией'}).getAttribute('href'),studio.studioProfile.contactUrl);
  // A real portfolio click retains the result set; a copied URL cannot borrow it.
  // This route immediately canonicalizes to /usd-pro. Verify the destination UI below, not the outgoing document's load event.
  await page.goto(base+'/partners?view=studios',{waitUntil:'domcontentloaded'});
  const search=page.getByRole('search',{name:'Поиск студий автозвука'});
  await search.getByRole('searchbox').fill('настройка DSP');
  await search.getByRole('combobox').selectOption({label:'Тюмень'});
  await search.getByRole('button',{name:'Найти студию'}).click();
  await page.waitForURL(url=>url.searchParams.get('q')==='настройка DSP');
  const results=page.url();
  await page.getByRole('link',{name:'Открыть карточку'}).click();
  const open=page.getByRole('link',{name:'Открыть работу: Статья с фотографией внутри'});
  await open.waitFor();
  const card=page.url();
  assert.equal(await open.getAttribute('href'),new URL(oldCanonical).pathname);
  await open.click();
  await back.waitFor();
  assert.equal(page.url(),oldCanonical);
  assert.equal(await article.getByRole('link',{name:studio.name}).getAttribute('href'),card.slice(base.length));
  await back.click();
  await page.getByRole('link',{name:'Все студии автозвука'}).click();
  await search.waitFor();
  assert.equal(page.url(),results);
  assert.equal(await search.getByRole('searchbox').inputValue(),'настройка DSP');
  assert.equal(await search.getByRole('combobox').inputValue(),'Тюмень');
  await page.goto(oldCanonical);
  assert.equal(await back.getAttribute('href'),plainCard);
  await page.goto(base+'/usd-pro/'+id+'/works/'+legacy);
  const old=page.getByRole('article',{name:'Работа студии: Прежняя работа'});
  await old.getByText('Архивный абзац').waitFor();
  assert.equal(await old.getByRole('link',{name:'Связаться со студией'}).getAttribute('href'),studio.studioProfile.contactUrl);
  assert.equal(await old.getByRole('link',{name:/Проект на другом сайте/}).getAttribute('href'),'https://example.test/archive');
  await old.getByRole('img',{name:'Архивное фото'}).evaluate(img=>img.decode());
  assert.equal(await old.locator('.garage-article-body').count(),0);
  assert.ok(await old.getByRole('img',{name:'Архивное фото'}).evaluate(naturalSize));
  assert.equal(await old.getByRole('link',{name:'Все работы студии'}).getAttribute('href'),plainCard);
  assert.ok(reads.every(url=>url.startsWith('/studio-applications/public/'+id+'/photos/')));
  await page.screenshot({path:path.join(output,`legacy-${width}.png`),fullPage:true});
  await context.close();console.log(width+' ordered rich blocks, legacy URL/body/photo and no private photo route: PASS');
 }
} finally {await browser.close();server.close();}
