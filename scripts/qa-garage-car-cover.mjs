import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {extname,resolve,sep} from 'node:path';
import {mkdir,readFile} from 'node:fs/promises';

const require=createRequire(resolve(process.env.USD_BROWSER_TOOLING??'node_modules','package.json'));
const {chromium}=require('playwright');
const dist=resolve('frontend/dist');
const screenshots=process.env.USD_CAR_COVER_SCREENSHOTS;
if(screenshots)await mkdir(screenshots,{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 const file=resolve(dist,'.'+decodeURIComponent(path));
 if(!file.startsWith(dist+sep)&&file!==dist)return res.writeHead(403).end();
 try{
  const fallback=!extname(path)||path==='/';
  res.setHeader('content-type',fallback?mime['.html']:mime[extname(path)]??'application/octet-stream');
  res.end(await readFile(fallback?resolve(dist,'index.html'):file));
 }catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const car={id:'fixture-car',brand:'USD',model:'Тестовый автомобиль',registrationNumber:'А001АА72',isActive:true,isPublic:true,configurations:[]};
const participant={id:'owner-fixture',firstName:'Участник',lastName:'Тестовый'};
const auth={id:'account-fixture',role:'PARTICIPANT',participantId:participant.id,firstName:'Участник',lastName:'Тестовый',name:'Участник',email:'fixture@example.invalid'};
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.USD_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 for(const width of [320,390,1440]){
  const context=await browser.newContext({viewport:{width,height:width===320?568:900},serviceWorkers:'block',reducedMotion:'reduce'});
  const writes=[];let fail=false,saved;
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),api=url.pathname.replace(/^\/api\//,'/');
   if(url.origin===base&&!url.pathname.startsWith('/api/'))return route.continue();
   if(url.hostname!=='api.usd-russia.ru'&&!url.pathname.startsWith('/api/'))return route.abort();
   const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true',
    'access-control-allow-methods':'GET,POST,PUT,OPTIONS','access-control-allow-headers':'authorization,content-type,x-upload-token'};
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   let body=[],status=200;
   if(api==='/auth/refresh')body={user:auth,accessToken:'synthetic-fixture'};
   else if(api==='/auth/me')body={sub:auth.id,role:auth.role,participantId:participant.id};
   else if(api==='/participants/me')body={hasProfile:true,participant};
   else if(api==='/participants/me/cars')body=[{...car,photoUrl:saved?'saved/cover.jpg':null}];
   else if(api==='/media/prepare'&&request.method()==='POST'){
    writes.push({step:'prepare',payload:request.postDataJSON()});body={uploadToken:'synthetic'};
   }else if(api==='/media/upload'&&request.method()==='PUT'){
    const bytes=request.postDataBuffer();
    writes.push({step:'upload',bytes:bytes.toString('base64')});
    if(fail){status=503;body={message:'Фото не загружено. Повторите попытку.'};}
    else {saved=bytes;body={success:true,targetType:'CAR_PHOTO',targetId:car.id,photoUrl:'saved/cover.jpg'};}
   }else if(api.includes('/media/')&&saved)return route.fulfill({status:200,headers,contentType:'image/jpeg',body:saved});
   else if(api.startsWith('/site-settings'))body={settings:{features:{}}};
   else if(!['GET','HEAD'].includes(request.method()))return route.abort();
   return route.fulfill({status,json:body,headers});
  });
  const page=await context.newPage();page.setDefaultTimeout(12000);
  await page.goto(base+'/participant/car?carId='+car.id);
  const input=page.getByLabel('Фотография автомобиля',{exact:true});
  await input.waitFor();
  const cookies=page.getByRole('button',{name:'Только необходимые',exact:true});
  if(await cookies.isVisible())await cookies.click();
  const uploadFixture=Buffer.from(await page.evaluate(()=>{
   const c=document.createElement('canvas');c.width=640;c.height=420;
   const ctx=c.getContext('2d');ctx.fillStyle='#192d45';ctx.fillRect(0,0,640,420);
   ctx.fillStyle='#8cbed7';ctx.fillRect(110,185,420,120);ctx.fillRect(208,122,232,63);
   ctx.fillStyle='#0a111c';for(const x of [200,450]){ctx.beginPath();ctx.arc(x,304,39,0,Math.PI*2);ctx.fill();}
   return c.toDataURL('image/png').split(',')[1];
  }),'base64');
  const choose=()=>input.setInputFiles({name:'source.png',mimeType:'image/png',buffer:uploadFixture});
  await choose();
  const crop=page.getByRole('region',{name:'Предпросмотр обложки автомобиля'});
  const confirm=crop.getByRole('button',{name:'Сохранить обложку',exact:true});
  await confirm.waitFor();
  assert.equal(writes.length,0,'opening a preview does not touch the live cover');
  await crop.getByRole('button',{name:'Отмена',exact:true}).click();
  await input.waitFor();
  assert.equal(writes.length,0,'cancel leaves the existing cover untouched');
  await choose();
  const frame=crop.getByRole('group',{name:'Выберите область фотографии'});
  const preview=crop.getByRole('img',{name:'Кадр обложки 4:3'});
  await preview.waitFor();
  await page.waitForFunction(()=>document.querySelector('.member-photo-crop-source')?.style.width);
  const b=await frame.boundingBox();
  assert.ok(Math.abs(b.width/b.height-4/3)<.03,'4:3 crop frame');
  assert.equal(await preview.getAttribute('width'),'320');
  assert.equal(await preview.getAttribute('height'),'240');
  await frame.focus();
  const atStart=await preview.evaluate(e=>e.toDataURL());
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('+');
  assert.notEqual(await preview.evaluate(e=>e.toDataURL()),atStart,'keyboard adjusts the actual preview pixels');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'cover crop fits the viewport');
  if(screenshots){
   await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0)});
   await page.screenshot({path:screenshots+'/'+width+'-car-cover.png',fullPage:true});
  }
  fail=true;
  await confirm.click();
  await crop.getByRole('alert').waitFor();
  assert.equal(writes.length,2,'a failed upload leaves the crop open');
  fail=false;
  await confirm.click();
  await page.getByText('Обложка автомобиля обновлена.',{exact:true}).waitFor();
  assert.equal(writes.length,4,'exactly one retry');
  assert.deepEqual(writes[2].payload,{targetType:'CAR_PHOTO',targetId:car.id,contentType:'image/jpeg'});
  const dimensions=await page.evaluate(async data=>{
   const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
   const img=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
   return [img.width,img.height];
  },writes[3].bytes);
  assert.deepEqual(dimensions,[1200,900],'the uploaded JPEG matches the 4:3 preview');
  await context.close();
  console.log('Garage 4:3 preview, no upload on cancel, retry and exact JPEG: '+width+'px');
 }
} finally {await browser?.close();server.close()}
