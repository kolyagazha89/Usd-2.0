/** Run from frontend with USD_BROWSER_TOOLING, USD_CHROMIUM_PATH and optional USD_WEBKIT_PATH. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'esbuild';
const require=createRequire(resolve(process.env.USD_BROWSER_TOOLING??'node_modules','package.json'));
const {chromium,webkit}=require('playwright');
const id='5a6fd0d1-7cae-4027-a464-a36a1caf0186';
const creation=new Set(),requests=[],photos=new Set();
let saved=null,published=null,draftRevision=0,legacyVersion=1,nonce='',dropConfirmation=false,failUpload=false,mineStatus=200;
const reset=()=>{creation.clear();requests.length=0;photos.clear();saved=published=null;draftRevision=0;legacyVersion=1;nonce='';dropConfirmation=false;failUpload=false;mineStatus=200};
const png=await readFile(new URL('../../scripts/qa-fixtures/garage-speaker.png',import.meta.url));
const end=(res,data,status=200)=>res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(data));
const getBody=async(req)=>{let input='';for await(const data of req)input+=data;return JSON.parse(input||'{}')};
let pack,css;
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname,method=req.method;
 if(path==='/test.js')return res.writeHead(200,{'content-type':'text/javascript'}).end(pack);
 if(path==='/test.css')return res.writeHead(200,{'content-type':'text/css'}).end(css);
 if(!path.startsWith('/api/'))return res.writeHead(200,{'content-type':'text/html;charset=utf-8'}).end(
  '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/test.css"><div id="root"></div><script src="/test.js"></script>');
 requests.push([method,path]);
 if(path==='/api/auth/refresh')return end(res,{accessToken:'test-token',user:{id:'author',email:'author@example.invalid',role:'PARTICIPANT'}});
 if(path==='/api/media/prepare'){const {targetId}=await getBody(req);return end(res,{uploadToken:targetId})}
 if(path==='/api/media/upload'){
  const targetId=req.headers['x-upload-token'];for await(const _ of req){void _;}
  if(failUpload){failUpload=false;return end(res,{message:'Сбой загрузки.'},503)}
  photos.add(targetId);return end(res,{success:true,targetId});
 }
 if(path.startsWith('/api/media/private-file/SITE_ASSET/')){
  const asset=path.split('/').at(-1);return photos.has(asset)?res.writeHead(200,{'content-type':'image/png'}).end(png):end(res,{message:'Нет фото'},404);
 }
 if(path.endsWith('/mine'))return mineStatus===200?
  end(res,{enabled:true,unifiedEditor:!path.includes('legacy-car'),canPrepareDraft:true,canSubmit:true,canPublishPhotos:true,items:[],hasMore:false}):
  end(res,{message:'Сервис временно недоступен'},mineStatus);
 if(path.endsWith('/entries')&&method==='POST'){
  const v=await getBody(req);assert.equal(v.body,'');creation.add(v.requestKey);return end(res,{id,title:v.title,status:'DRAFT',version:1});
 }
 if(path.endsWith('/document')&&method==='GET'){
  const source=saved??published??{title:'',blocks:[]};
  return end(res,{format:2,id,title:source.title,document:{format:2,blocks:source.blocks},draftRevision,legacyVersion,published:Boolean(published),hasDraft:Boolean(saved),conflict:false});
 }
 if(path.endsWith('/document')&&method==='PUT'){
  const v=await getBody(req);assert.equal(v.format,2);
  if(v.draftRevision!==draftRevision||v.legacyVersion!==legacyVersion)return end(res,{message:'Статья изменилась'},409);
  saved={title:v.title,blocks:v.blocks};draftRevision++;
  return end(res,{format:2,id,draftRevision,legacyVersion});
 }
 if(path.endsWith('/publication')&&method==='PUT'){
  const v=await getBody(req);assert.equal(v.format,2);
  if(v.requestKey===nonce&&legacyVersion===v.legacyVersion+1&&draftRevision===v.draftRevision)return end(res,{format:2,id,draftRevision,legacyVersion,published:true});
  if(v.draftRevision!==draftRevision||v.legacyVersion!==legacyVersion||!saved)return end(res,{message:'Статья изменилась'},409);
  assert.ok(saved.blocks.filter(b=>b.kind==='image').every(b=>photos.has(b.assetId)&&b.alt));
  published=saved;saved=null;legacyVersion++;nonce=v.requestKey;
  if(dropConfirmation){dropConfirmation=false;return end(res,{message:'Сервис временно недоступен'},502)}
  return end(res,{format:2,id,draftRevision,legacyVersion,published:true});
 }
 return end(res,{message:'Неизвестный маршрут'},404);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const out=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client';
import {JournalWriterPage} from './src/garage-journal/JournalWriterPage.tsx';
import {parseJournalWriter} from './src/garage-journal/journal-writer-route.ts';
const app=createRoot(document.querySelector('#root'));
app.render(<JournalWriterPage user={{id:'author',email:'author@example.invalid',role:'PARTICIPANT'}} target={parseJournalWriter(location.pathname+location.search)} sessionExpired={false} close={()=>app.unmount()}/>);
`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',outfile:'unified-browser-out.js',write:false,
define:{'import.meta.env.VITE_API_URL':JSON.stringify(origin+'/api')}});
pack=out.outputFiles.find(f=>f.path.endsWith('.js')).contents;css=out.outputFiles.find(f=>f.path.endsWith('.css')).contents;
const route='/participant/journal/write?carId=fixture-car';
try{
 for(const [browserType,application] of [[chromium,process.env.USD_CHROMIUM_PATH],...(process.env.USD_WEBKIT_PATH?[[webkit,process.env.USD_WEBKIT_PATH]]:[])]){
  const browser=await browserType.launch({executablePath:application||undefined,...(browserType===chromium?{args:['--no-sandbox']}:{})});
  try{for(const width of (process.env.USD_TEST_WIDTHS??'375,1440').split(',').map(Number)){
   reset();const page=await browser.newPage({viewport:{width,height:800}});
   page.setDefaultTimeout(4500);const errors=[];const outside=[];
   page.on('pageerror',e=>errors.push(String(e)));
   await page.route('**/*',r=>{if(r.request().url().startsWith(origin+'/')||r.request().url().startsWith('blob:'+origin+'/'))return r.continue();outside.push(r.request().url());return r.abort()});
   await page.goto(origin+route);
   const title=page.getByRole('textbox',{name:'Заголовок статьи'}),edit=page.getByRole('textbox',{name:'Текст статьи'});
   await title.fill('Звук в гараже');await edit.click();await page.keyboard.insertText('Фронт');
   await page.keyboard.press('Enter');await page.keyboard.insertText('Сцена');
   await page.getByText('Черновик сохранён.',{exact:true}).waitFor().catch(async e=>{
    console.error('writer',await page.locator('#root').innerText(),{requests,errors,saved,published});throw e;
   });
   assert.equal(creation.size,1);assert.equal(published,null);
   assert.deepEqual(saved.blocks,[{kind:'paragraph',text:'Фронт'},{kind:'paragraph',text:'Сцена'}]);
   await page.reload();await title.waitFor();assert.equal(await title.inputValue(),'Звук в гараже');
   const file={name:'студия.png',mimeType:'image/png',buffer:png};
   failUpload=true;
   await page.getByLabel('Выбрать фотографии',{exact:true}).setInputFiles(file);
   await page.getByText('Сбой загрузки.',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
   await page.getByText('Фото добавлено.',{exact:true}).waitFor();
   await page.getByText('Настройки фото',{exact:true}).click();
   await page.getByRole('textbox',{name:'Описание для тех, кто не видит фото'}).fill('Автомобиль в студии');
   await page.getByRole('button',{name:'Сохранить описание',exact:true}).click();
   await page.locator('figcaption').click();await page.keyboard.insertText('Первые замеры');
   await page.getByRole('button',{name:'Предпросмотр'}).click();
   await page.locator('.journal-rich-preview img[alt="Автомобиль в студии"]').waitFor().catch(async e=>{
    console.error(await page.locator('#root').innerHTML(),{requests,errors,saved,published,photos,outside});throw e;
   });
   assert.ok(await page.locator('.journal-rich-preview').getByText('Первые замеры').isVisible());
   dropConfirmation=true;
   await page.getByRole('button',{name:'Опубликовать',exact:true}).click();
   await page.getByRole('button',{name:'Проверить публикацию',exact:true}).waitFor();
   assert.equal(legacyVersion,2);const firstKey=nonce;
   await page.reload();
   await page.getByRole('button',{name:'Проверить публикацию',exact:true}).click();
   await page.getByText('Статья опубликована.',{exact:true}).waitFor();
   assert.equal(legacyVersion,2);assert.equal(nonce,firstKey);assert.equal(creation.size,1);
   assert.equal(await page.getByRole('button',{name:'Обновить статью',exact:true}).isEnabled(),false);
   await title.fill('Следующая редакция');
   await page.getByText('Черновик сохранён.',{exact:true}).waitFor().catch(async e=>{
    console.error('writer',await page.locator('#root').innerText(),{requests,errors,saved,published});throw e;
   });
   assert.equal(published.title,'Звук в гараже');assert.equal(saved.title,'Следующая редакция');
   // Recover the copy when /mine has a temporary failure and an authenticated
   // account is still present. This does not bypass the application login gate.
   mineStatus=503;const beforeOffline=requests.length;
   await page.reload();await title.waitFor();assert.equal(await title.inputValue(),'Следующая редакция');
   assert.equal(await page.getByRole('button',{name:/^(Обновить статью|Опубликовать)$/}).count(),0);
   await title.fill('Правка при сбое');
   assert.equal(requests.slice(beforeOffline).filter(([,path])=>path.startsWith('/api/garage-journal')&&!path.endsWith('/mine')).length,0);
   mineStatus=200;await page.getByRole('button',{name:'Проверить связь',exact:true}).click();
   await page.getByText('Черновик сохранён.',{exact:true}).waitFor();assert.equal(saved.title,'Правка при сбое');
   mineStatus=403;
   await page.reload();await page.getByText('Не удалось открыть редактор',{exact:true}).waitFor();
   assert.equal(await page.locator('.ProseMirror').count(),0);
   mineStatus=200;
   const beforeLegacy=requests.length;
   await page.goto(origin+'/participant/journal/write?carId=legacy-car');
   await page.locator('.garage-editor').waitFor();
   assert.equal(await page.locator('.ProseMirror').count(),0);
   const legacyOpen=requests.slice(beforeLegacy).filter(([,path])=>path.includes('/legacy-car/'));
   assert.deepEqual(legacyOpen,[['GET','/api/garage-journal/cars/legacy-car/mine']],
    'reuse the freshly verified permission on the direct legacy route without an extra read or a write');
   assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
   console.log(browserType.name(),width,'PASS actual route, flag fallback, autosave, reload, private photo/failure/retry, alt/caption/preview, idempotent publish after lost response and F5, private post-publication edit, 503 local recovery and reconnect, 403 denies recovery');
   await page.close();
  }}finally{await browser.close()}
 }
}finally{await new Promise(r=>server.close(r))}
