// Local production bundle, anonymous fixtures; no requests or writes reach a live API.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const playwright=createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=resolve(process.env.DIST||'frontend/dist');
const files={'.css':'text/css','.js':'text/javascript','.html':'text/html','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  const disk=resolve(dist,'.'+(extname(path)?path:'/index.html'));
  if(!disk.startsWith(dist+sep))return void res.writeHead(404).end();
  const content=await readFile(disk);
  res.writeHead(200,{'Content-Type':files[extname(disk)]??'application/octet-stream'}).end(content);
 }catch{res.writeHead(404).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await playwright.chromium.launch(getBrowserLaunchOptions());
const out=resolve(process.env.DEST||'candidate-browser-qa/journal-recovery');
await mkdir(out,{recursive:true});
const user={id:'fixture-user',email:'fixture@example.invalid',role:'PARTICIPANT',participantId:'fixture-person'};
const date='2026-12-15T12:00:00Z';
const old={id:'a1230000-0000-4000-8000-000000000021',title:'Статья со второй страницы',version:7,status:'DRAFT',body:'Изначальный текст',updatedAt:date,publishedAt:null,
 blocks:[{kind:'paragraph',text:'Изначальный текст'},{kind:'image',assetId:'private-fixture-photo',alt:'Сабвуфер в машине',caption:'Старая подпись'}]};
const recent=Array.from({length:20},(_,i)=>({...old,id:'recent-'+i,title:'Свежая статья '+i,blocks:[]}));
const garage='/garage-journal/cars/fixture-car';
const component='/participant/car?carId=fixture-car&section=journal';
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect fill="#283041" width="100%" height="100%"/><text x="40" y="130" fill="white" font-size="32">USD · Synthetic photo</text></svg>';
try{
 for(const width of [390,1440]){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce',isMobile:width===390,hasTouch:width===390});
  let uploadTarget='',uploadFail=true;let lookup=200,version=7,writeFailure=true,lookupRequests=0;const writes=[],pageReads=[];
  try{
   await context.addInitScript(()=>localStorage.setItem('usd_cookie_notice_dismissed','2026-11-analytics-v2'));
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url()),method=route.request().method(),p=url.pathname;
    if(url.origin===base)return ['GET','HEAD'].includes(method)?route.continue():route.abort();
    if(!isCandidateApiRequest(url))return route.abort();
    if(method==='OPTIONS')return route.fulfill({status:204});
    if(p==='/media/prepare'&&method==='POST'){
     uploadTarget=route.request().postDataJSON().targetId;
     return route.fulfill({json:{uploadToken:'test-only'}});
    }
    if(p==='/media/upload'&&method==='PUT'){
     if(uploadFail){uploadFail=false;return route.fulfill({status:503,json:{message:'Загрузка недоступна'}});}
     return route.fulfill({json:{success:true,targetId:uploadTarget}});
    }
    if(p.startsWith('/media/private-file/SITE_ASSET/garage-journal-'))return route.fulfill({contentType:'image/svg+xml',body:svg});
    if(p===garage+'/entries/'+old.id&&method==='PATCH'){
     writes.push(route.request().postDataJSON());
     if(writeFailure)return route.fulfill({status:503,json:{message:'Связь прервалась'}});
     return route.fulfill({json:{...old,...writes.at(-1),version:version+1}});
    }
    if(method!=='GET'&&p!=='/auth/refresh')return route.abort();
    if(p===garage+'/mine/'+old.id){
     lookupRequests++;
     return route.fulfill(lookup===200?{json:{...old,version}}:{status:lookup,json:{message:'Недоступно'}});
    }
    if(p===garage+'/mine'){
     const listPage=url.searchParams.get('page');pageReads.push(listPage);
     return route.fulfill({json:{enabled:true,canSubmit:true,hasMore:listPage==='0',items:listPage==='0'?recent:[old]}});
    }
    if(p==='/media/private-file/SITE_ASSET/private-fixture-photo')return route.fulfill({contentType:'image/svg+xml',body:svg});
    assert.ok(!p.includes('private-fixture-photo'),'private image must never use a public URL');
    const data=p==='/auth/refresh'?{accessToken:'synthetic-only',user}:p==='/auth/me'?user:p==='/participants/me/cars'?
     [{id:'fixture-car',brand:'Lada',model:'2107',isPublic:true,isActive:true,configurations:[]}]:
     p==='/site-settings/public'?{settings:{features:{communityFollows:true},homepage:{blocks:[]},branding:{},legal:{}}}:[];
    return route.fulfill({json:data});
   });
   const page=await context.newPage(),journal=page.getByRole('region',{name:'Бортжурнал'});
   const button=name=>journal.getByRole('button',{name,exact:true});
   const caption=journal.getByLabel('Подпись к фото');
   const photo=journal.getByRole('img',{name:'Сабвуфер в машине'});
   const backup=()=>page.evaluate(()=>Object.keys(sessionStorage).filter(key=>key.startsWith('usd-journal-draft-v1:')).map(key=>sessionStorage.getItem(key)));
   await page.goto(base+component);
   await button('Дальше').click();
   await journal.getByRole('heading',{name:old.title}).waitFor();
   await button('Редактировать').click();
   await journal.getByRole('textbox',{name:'Абзац 1'}).fill('Новый текст со второй страницы');
   await caption.fill('Новая подпись в черновике');
   if(process.env.EDITOR_GAP==='1'){
    const png=await readFile(resolve('frontend/public/usd/usd-social-preview-v1.png'));
    const first=journal.getByRole('textbox',{name:'Абзац 1',exact:true});
    await first.focus();await first.press('End');
    await journal.getByLabel('Добавить фото').setInputFiles({name:'second.png',mimeType:'image/png',buffer:png});
    const pending=journal.getByRole('group',{name:'Незагруженное фото'});
    await pending.waitFor();
    assert.equal(await button('Опубликовать').isDisabled(),true);
    await first.focus();await first.press('End');await first.press('Enter');
    await journal.getByRole('textbox',{name:'Абзац 2',exact:true}).fill('Текст между исходным абзацем и фото.');
    assert.equal(await pending.evaluate(e=>e.previousElementSibling?.querySelector('textarea')?.value),'Текст между исходным абзацем и фото.');
    await pending.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
    await journal.locator('[data-composer-row="3"] input').first().waitFor();
    await journal.getByLabel('Подпись к фото').first().fill('Новая фотография');
    await button('Предпросмотр').click();
    assert.match(await journal.locator('.garage-editor-preview').innerText(),/Текст между исходным абзацем и фото[\s\S]*Новая фотография[\s\S]*Новая подпись в черновике/);
    await journal.locator('.garage-editor-preview').screenshot({path:resolve(out,`gap-preview-${width}.png`)});
    await button('К редактированию').click();
    await first.focus();await first.press('End');uploadFail=true;
    await journal.getByLabel('Добавить фото').setInputFiles({name:'pending-reload.png',mimeType:'image/png',buffer:png});
    await pending.waitFor();
    await page.reload();await button('Восстановить черновик').click();
    await journal.getByText('Черновик восстановлен. Незагруженные фото выберите заново.').waitFor();
    assert.equal(await journal.getByRole('textbox',{name:'Абзац 2',exact:true}).inputValue(),'Текст между исходным абзацем и фото.');
    assert.equal(await journal.getByLabel('Подпись к фото').first().inputValue(),'Новая фотография');
    console.log(width,'journal retry order, publication guard and F5 recovery passed');
    continue;
   }
   await page.reload();
   await journal.getByText('Есть несохранённый черновик',{exact:false}).waitFor();
   assert.equal(pageReads.at(-1),'0');
   if(process.env.BASELINE==='1'){
    await button('Открыть текст как новую статью').click();
    assert.equal(await caption.count(),0);
    assert.equal(await photo.count(),0);
    console.log(width+': baseline reproduced (invalid conflict, no photo or caption)');
    continue;
   }
   await button('Восстановить черновик').click();
   await photo.waitFor();
   assert.equal(await caption.inputValue(),'Новая подпись в черновике');
   assert.equal(await journal.getByRole('textbox',{name:'Абзац 1'}).inputValue(),'Новый текст со второй страницы');
   assert.equal((await backup()).length,1);
   await button('Сохранить черновик').click();
   await journal.getByText('Связь прервалась').waitFor();
   assert.equal((await backup()).length,1);
   await button('К списку статей').click();
   await button('Восстановить черновик').waitFor();
   lookup=503;
   await page.reload();
   await journal.getByText('Не удалось проверить версию статьи.',{exact:false}).waitFor();
   assert.equal(await button('Восстановить черновик').count(),0);
   assert.equal(JSON.parse((await backup())[0]).blocks[1].caption,'Новая подпись в черновике');
   lookup=200;version=8;
   await button('Проверить ещё раз').click();
   await journal.getByText('Статья изменилась на сервере.',{exact:false}).waitFor();
   assert.equal(await button('Восстановить черновик').count(),0);
   await button('Посмотреть локальную копию').click();
   await photo.waitFor();
   await journal.getByText('Новая подпись в черновике',{exact:true}).waitFor();
   assert.equal(writes.length,1);
   assert.equal(JSON.parse((await backup())[0]).article.version,7);
   await journal.screenshot({path:resolve(out,width+'-conflict.png')});
   version=7;writeFailure=false;
   await page.reload();
   await button('Восстановить черновик').click();
   await button('Сохранить черновик').click();
   await journal.getByText('Черновик сохранён.',{exact:true}).waitFor();
   assert.equal(lookupRequests>=4,true);
   assert.equal(writes.length,2);
   assert.equal(writes[1].version,7);
   assert.equal(writes[1].blocks[1].assetId,'private-fixture-photo');
   assert.equal(writes[1].blocks[1].caption,'Новая подпись в черновике');
   assert.deepEqual(await backup(),[]);
   console.log(width+': same article + photo and caption; failed save + close retain backup; failed lookup + retry; conflict read-only; confirmed save clears backup');
  }finally{await context.close()}
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
