import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {fileURLToPath} from 'node:url';

const playwright=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const engine=process.env.USD_PARTNER_QA_ENGINE||'chromium';
const output=path.resolve(process.env.USD_PARTNER_QA_OUTPUT||'partner-image-browser-qa');
await mkdir(output,{recursive:true});
const dist=fileURLToPath(new URL('../frontend/dist',import.meta.url));
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2'};
const sample='<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="#08090d"/><text x="160" y="170" text-anchor="middle" fill="#ef1839" font-size="55" font-family="sans-serif" font-weight="bold">USD</text><text x="160" y="200" text-anchor="middle" fill="white" font-size="16">PARTNER</text></svg>';
const server=createServer(async(req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(pathname==='/qa-partner-image'){
   const local=process.env.USD_PARTNER_QA_IMAGE;
   res.writeHead(200,{'Content-Type':local?(types[path.extname(local)]||'image/png'):'image/svg+xml'}).end(local?await readFile(local):sample);return;
  }
  if(pathname==='/qa-broken-image'){res.writeHead(404).end();return}
  const file=path.resolve(dist,'.'+pathname);
  if(!file.startsWith(dist+path.sep)&&file!==dist){res.writeHead(403).end();return}
  let body,ext=path.extname(file);
  try{body=await readFile(file)}catch{body=await readFile(path.join(dist,'index.html'));ext='.html'}
  res.writeHead(200,{'Content-Type':types[ext]||'application/octet-stream'}).end(body);
 }catch{res.writeHead(500).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await playwright[engine].launch(getBrowserLaunchOptions());
const report={checks:[],blocked:[],failures:[]};
try{
 for(const width of (process.env.USD_PARTNER_QA_WIDTHS||'320,390,768,1440').split(',').map(Number)){
  const settings={branding:{siteName:'USD'},homepage:{blocks:[]},contacts:{},catalogs:{},legal:{},partners:[
   {id:'aura',name:'Aura Sound Equipment',tier:'PREMIUM',isActive:true,isPublished:true,photoUrl:'/qa-partner-image',imageLayout:{mode:'LOGO',aspectWidth:16,aspectHeight:9,scale:100,positionX:50,positionY:50}},
   {id:'broken',name:'Изображение недоступно',tier:'PREMIUM',isActive:true,isPublished:true,photoUrl:'/qa-broken-image',imageLayout:{mode:'LOGO',aspectWidth:1,aspectHeight:1}},
   {id:'general-visual',name:'Генеральный партнёр · тест',tier:'GENERAL',isActive:true,isPublished:true,photoUrl:'/qa-partner-image',imageLayout:{mode:'LOGO',aspectWidth:4,aspectHeight:3,positionX:62,positionY:48}},
   {id:'legacy',name:'Без настроек',tier:'REGULAR',isActive:true,isPublished:true,photoUrl:'/qa-partner-image',description:'Автомобильные технологии, звуковые системы и установка оборудования. '.repeat(10)},
   {id:'regular-b',name:'Второй партнёр',tier:'REGULAR',isActive:true,isPublished:true,photoUrl:'/qa-partner-image',imageLayout:{mode:'LOGO',aspectWidth:1,aspectHeight:1}},
   {id:'regular-c',name:'Третий партнёр',tier:'REGULAR',isActive:true,isPublished:true,photoUrl:'/qa-partner-image',imageLayout:{mode:'BANNER',aspectWidth:16,aspectHeight:9}},
   {id:'regular-d',name:'Четвёртый партнёр',tier:'REGULAR',isActive:true,isPublished:true,photoUrl:'/qa-partner-image'},
   {id:'studio-fixture',name:'Студия Тест',tier:'STUDIO',isActive:true,isPublished:true,photoUrl:'/qa-partner-image',description:'Профессиональная установка и настройка автозвука. '.repeat(12)},
   {id:'studio-2',name:'Студия Вторая',tier:'STUDIO',isActive:true,isPublished:true,photoUrl:'/qa-partner-image'},
   {id:'studio-3',name:'Студия Третья',tier:'STUDIO',isActive:true,isPublished:true,photoUrl:'/qa-partner-image'},
   {id:'studio-4',name:'Студия Четвёртая',tier:'STUDIO',isActive:true,isPublished:true,photoUrl:'/qa-partner-image'},
   {id:'studio-hidden',name:'Скрытая студия',tier:'STUDIO',isActive:true,isPublished:false,photoUrl:'/qa-partner-image'},
  ]};
  const context=await browser.newContext({viewport:{width,height:1000},reducedMotion:'reduce'});
  const errors=[];const saves=[];
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url()),method=request.method();
   if(url.origin===base)return route.continue();
   if(isCandidateApiRequest(url)){
    let data=[];
    if(url.pathname==='/auth/refresh'||url.pathname==='/auth/me'){
     const user={id:'qa-admin',email:'fixture@example.test',role:'ADMIN',participantId:null};
     data=url.pathname==='/auth/refresh'?{accessToken:'synthetic-partner-fixture',user}:user;
    }else if(url.pathname==='/site-settings'&&method==='PATCH'){
     const saved=request.postDataJSON();saves.push(saved);Object.assign(settings,saved);data={settings};
    }else if(url.pathname==='/site-settings'||url.pathname==='/site-settings/public')data={settings};
    else if(!['GET','HEAD','OPTIONS'].includes(method)){
     report.blocked.push({method,path:url.pathname});return route.abort('blockedbyclient');
    }
    return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
   }
   if(url.hostname==='fonts.googleapis.com')return route.fulfill({contentType:'text/css',body:''});
   if(request.resourceType()==='image')return route.fulfill({contentType:'image/svg+xml',body:sample});
   report.blocked.push({method,host:url.hostname,path:url.pathname});return route.abort('blockedbyclient');
  });
  const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  const assertViewport=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow at '+width);
  try{
   await page.goto(base+'/admin/partners',{waitUntil:'networkidle'});
   const cookies=page.getByRole('button',{name:'Только необходимые',exact:true});
   if(await cookies.isVisible())await cookies.click();
   const edit=()=>page.locator('tr').filter({hasText:'Aura Sound Equipment'}).getByTitle('Изменить').click();
   await edit();
   // Every available tier previews exactly the public card renderer; the current tier
   // is first, and changing the category must not mutate other CMS partners.
   const gallery=page.locator('.partner-image-preview-gallery');
   assert.equal(await gallery.locator('[data-preview-tier]').count(),3);
   for(const tier of ['GENERAL','PREMIUM','REGULAR']){
    const item=gallery.locator('[data-preview-tier="'+tier+'"]');
    assert.equal(await item.count(),1);
    assert.equal(await item.locator('.usd-partner-card--'+tier.toLowerCase()).count(),1);
    assert.equal(await item.locator('.partner-image-frame').count(),1);
   }
   assert.equal(await gallery.locator('[data-selected="true"]').getAttribute('data-preview-tier'),'PREMIUM');
   await page.locator('[name="imageAspect"]').selectOption('custom');
   await page.locator('[name="imageAspectWidth"]').fill('5');await page.locator('[name="imageAspectHeight"]').fill('2');
   await page.locator('[name="imageMode"]').selectOption('BANNER');
   await page.locator('[name="imageScale"]').focus();await page.keyboard.press('ArrowRight');
   assert.equal(await page.locator('[name="imageScale"]').inputValue(),'105');
   const previewFits=await gallery.locator('.partner-image-frame img').evaluateAll(imgs=>
    imgs.map(img=>({fit:getComputedStyle(img).objectFit,radius:getComputedStyle(img).borderTopLeftRadius})));
   assert.equal(previewFits.length,3);
   assert.ok(previewFits.every(v=>v.fit==='cover'&&v.radius!=='0px'),'all available previews share current banner/corner settings');
   await assertViewport();
   if([390,1440].includes(width)){
    await page.evaluate(()=>scrollTo(0,0));
    await page.screenshot({path:path.join(output,`editor-${width}.png`),fullPage:true});
   }
   await page.getByRole('button',{name:'Сохранить партнёра',exact:true}).click();
   await page.locator('.data-table').waitFor();assert.equal(saves.length,1);
   assert.deepEqual(saves[0].partners[0].imageLayout,{mode:'BANNER',aspectWidth:5,aspectHeight:2,scale:105,positionX:50,positionY:50});
   await edit();assert.equal(await page.locator('[name="imageAspectWidth"]').inputValue(),'5');
   await page.goto(base+'/partners',{waitUntil:'networkidle'});
   const card=page.locator('.usd-partner-card').filter({hasText:'Aura Sound Equipment'});
   const frame=card.locator('.partner-image-frame');
   const box=await frame.boundingBox();assert.ok(Math.abs(box.width/box.height-2.5)<0.03);
   const style=await frame.locator('img').evaluate(img=>{
    const css=getComputedStyle(img),matrix=new DOMMatrixReadOnly(css.transform);
    return {fit:css.objectFit,x:matrix.a,y:matrix.d,position:css.objectPosition};
   });
   assert.equal(style.fit,'cover');assert.equal(style.x,style.y);assert.ok(Math.abs(style.x-1.05)<.001);
   const unframed=await card.locator('.usd-partner-visual').evaluate(el=>{
    const frame=el.querySelector('.partner-image-frame');
    const image=frame?.querySelector('img');
    return {visual:getComputedStyle(el).backgroundColor,legacyFrame:frame?getComputedStyle(frame).backgroundColor:'',
      imageRadius:image?getComputedStyle(image).borderTopLeftRadius:''};
   });
   assert.equal(unframed.visual,'rgba(0, 0, 0, 0)','no dark plaque around public logo');
   assert.equal(unframed.legacyFrame,'rgba(0, 0, 0, 0)','transparent image frame');
   assert.notEqual(unframed.imageRadius,'0px','round the actual logo rather than only its container');
   await page.locator('.usd-partner-card').filter({hasText:'Изображение недоступно'}).locator('.p-photo-fallback').waitFor();
   assert.equal(await page.locator('.usd-partner-card').filter({hasText:'Без настроек'}).locator('.p-partner-logo').count(),1);
   const assertGeneralCentered=async()=>{
    const visual=page.locator('.usd-partner-tier--general .usd-partner-visual').first();
    const center=await visual.evaluate(el=>{
     const frame=el.querySelector('.partner-image-frame'),a=el.getBoundingClientRect(),b=frame.getBoundingClientRect();
     return {outer:a.left+a.width/2,inner:b.left+b.width/2,narrow:b.width<a.width-5,position:getComputedStyle(frame.querySelector('img')).objectPosition};
    });
    assert.ok(center.narrow&&Math.abs(center.inner-center.outer)<1,'general partner with a custom ratio is centered: '+JSON.stringify(center));
    assert.equal(center.position,'62% 48%','keep the artwork position set in admin');
   };
   await assertGeneralCentered();
   const gap=await page.locator('.usd-partnership-cta').evaluate(el=>{
    const showcase=el.previousElementSibling;
    return el.getBoundingClientRect().top-showcase.getBoundingClientRect().bottom;
   });
   assert.ok(gap>=20,'leave room between the directory cards and the partnership button: '+gap);
   // Directory: equal logo slots, one column at ALL viewports (not only phones),
   // accessible teaser expansion without sending the visitor away.
   const regular=page.locator('.usd-partner-tier--regular .usd-partner-card');
   assert.equal(await regular.count(),4);
   const heights=await regular.locator('.usd-partner-visual').evaluateAll(nodes=>
    nodes.map(n=>Math.round(n.getBoundingClientRect().height)));
   assert.ok(heights.every(h=>Math.abs(h-heights[0])<=1),'uniform directory visual slots at '+width);
   {
    const first=await regular.nth(0).boundingBox(),second=await regular.nth(1).boundingBox();
    assert.ok(Math.abs(first.x-second.x)<2&&second.y>first.y,'single-column directory at '+width);
   }
   const described=regular.filter({hasText:'Без настроек'});
   const teaser=await described.locator('.usd-partner-description p').innerText();
   const expand=described.getByRole('button',{name:/Читать далее/});
   assert.equal(await expand.getAttribute('aria-expanded'),'false');
   await expand.click();
   assert.ok((await described.locator('.usd-partner-description p').innerText()).length>teaser.length);
   await described.getByRole('button',{name:/Свернуть/}).click();
   assert.equal(await described.locator('.usd-partner-description p').innerText(),teaser);
   // Studio directory cards have the same in-card expand/collapse control.
   const studioDirectory=page.locator('.usd-partner-tier--studio .usd-partner-card');
   assert.equal(await studioDirectory.count(),4);
   assert.equal(await page.locator('.usd-partner-showcase--full .usd-partner-carousel').count(),0);
   const studioTeaser=studioDirectory.filter({hasText:'Студия Тест'});
   const summary=await studioTeaser.locator('.usd-partner-description p').innerText();
   await studioTeaser.getByRole('button',{name:/Читать далее/}).click();
   assert.ok((await studioTeaser.locator('.usd-partner-description p').innerText()).length>summary.length);
   await studioTeaser.getByRole('button',{name:/Свернуть/}).click();
   assert.equal(await studioTeaser.locator('.usd-partner-description p').innerText(),summary);
   {
    const a=await studioDirectory.nth(0).boundingBox();
    const b=await studioDirectory.nth(1).boundingBox();
    assert.ok(Math.abs(a.x-b.x)<2&&b.y>a.y,'studio directory is single column at '+width);
   }
   await assertViewport();
   if([390,1440].includes(width))await page.screenshot({path:path.join(output,`partners-${width}.png`),fullPage:true});
   await page.goto(base+'/admin/partners',{waitUntil:'networkidle'});await edit();
   await page.locator('[name="imageMode"]').selectOption('LOGO');
   await page.locator('[name="imageAspect"]').selectOption('16:9');
   await page.locator('[name="imagePositionX"]').focus();await page.keyboard.press('Home');
   await page.locator('[name="imagePositionY"]').focus();await page.keyboard.press('End');
   await page.getByRole('button',{name:'Сохранить партнёра',exact:true}).click();await page.locator('.data-table').waitFor();
   await page.goto(base+'/partners',{waitUntil:'networkidle'});
   const logoStyle=await page.locator('.usd-partner-card').filter({hasText:'Aura Sound Equipment'}).locator('.partner-image-frame img').evaluate(img=>({fit:getComputedStyle(img).objectFit,position:getComputedStyle(img).objectPosition}));
   assert.equal(logoStyle.fit,'contain');assert.equal(logoStyle.position,'0% 100%');
   await page.goto(base+'/admin/partners',{waitUntil:'networkidle'});await edit();
   await page.getByRole('button',{name:'Сбросить оформление',exact:true}).click();
   const imageGeometry=img=>{const s=getComputedStyle(img);return {height:s.height,paddingTop:s.paddingTop,paddingBottom:s.paddingBottom,fit:s.objectFit}};
   const resetPreview=await page.locator('.partner-image-preview-item[data-selected="true"] img').evaluate(imageGeometry);
   await page.getByRole('button',{name:'Сохранить партнёра',exact:true}).click();await page.locator('.data-table').waitFor();
   await page.goto(base+'/partners',{waitUntil:'networkidle'});
   const resetPublic=await page.locator('.usd-partner-card').filter({hasText:'Aura Sound Equipment'}).locator('img').evaluate(imageGeometry);
   assert.deepEqual(resetPreview,resetPublic,'reset preview must reproduce saved legacy image geometry');
   const studios=page.locator('.usd-partner-tier--studio');
   await studios.waitFor({state:'visible'});
   assert.equal(await studios.locator('.usd-partner-card').count(),4,'draft studio must not render');
   assert.equal(await studios.getByText('Скрытая студия').count(),0,'unpublished studio must remain hidden');
   assert.match(await studios.textContent(),/Студия Тест/);
   assert.doesNotMatch(await page.locator('.usd-partner-tier--regular').textContent(),/Студия Тест/);
   await page.goto(base+'/admin/partners',{waitUntil:'networkidle'});
   // Existing studio cards keep the studio preview; ordinary partners never
   // receive an unavailable category in either the dropdown or preview grid.
   await page.getByRole('button',{name:'Редактировать партнёра Студия Тест',exact:true}).click();
   assert.equal(await page.locator('.partner-image-preview-gallery [data-preview-tier]').count(),4);
   assert.equal(await page.locator('.partner-image-preview-gallery [data-preview-tier="STUDIO"][data-selected="true"]').count(),1);
   await page.getByRole('button',{name:'К списку',exact:true}).click();
   await page.getByRole('button',{name:'Добавить партнёра'}).click();
   await page.getByLabel('Название',{exact:true}).fill('Новый обычный партнёр');
   assert.equal(await page.locator('.resource-editor-page select').first().locator('option[value="STUDIO"]').count(),0);
   assert.equal(await page.getByRole('link',{name:'Перейти к заявкам студий'}).getAttribute('href'),'/admin/partners?section=usd-pro');
   assert.ok((await page.getByRole('link',{name:'Перейти к заявкам студий'}).getAttribute('class')).includes('secondary-button'));
   assert.equal(await page.locator('.partner-image-preview-gallery [data-preview-tier]').count(),3);
   assert.equal(await page.locator('.partner-image-preview-gallery [data-preview-tier="STUDIO"]').count(),0);
   if([390,1440].includes(width))await page.screenshot({path:path.join(output,`studio-admission-admin-${width}.png`),fullPage:true});
   await page.getByLabel('Опубликован на сайте').check();
   await page.getByRole('button',{name:'Сохранить партнёра',exact:true}).click();
   await page.locator('.data-table tr').filter({hasText:'Новый обычный партнёр'}).waitFor();
   assert.equal(settings.partners.find(item=>item.name==='Новый обычный партнёр')?.tier,'REGULAR');
   await page.getByRole('button',{name:'Редактировать партнёра Новый обычный партнёр',exact:true}).click();
   assert.equal(await page.locator('.resource-editor-page select').first().locator('option[value="STUDIO"]').count(),0);
   assert.equal(await page.locator('.partner-image-preview-gallery [data-preview-tier="STUDIO"]').count(),0);
   await page.getByRole('button',{name:'К списку',exact:true}).click();
   await page.goto(base+'/partners',{waitUntil:'networkidle'});
   assert.equal(await page.locator('.usd-partner-tier--studio .usd-partner-card').count(),4);
   await assertViewport();
   if([390,1440].includes(width))await page.screenshot({path:path.join(output,`studio-partners-${width}.png`),fullPage:true});

   // Homepage: independent swipeable rails for ordinary partners and studios.
   await page.goto(base+'/',{waitUntil:'networkidle'});
   const homeRail=page.locator('.u-home-partners .usd-partner-tier--regular .usd-partner-carousel');
   await homeRail.waitFor();
   await assertGeneralCentered();
   const railCard=homeRail.locator('.usd-partner-card').first();
   await railCard.scrollIntoViewIfNeeded();
   const hoverGeometry=()=>railCard.evaluate(card=>({
    top:card.getBoundingClientRect().top-card.parentElement.getBoundingClientRect().top,
    transform:getComputedStyle(card).transform,
   }));
   const priorHover=await hoverGeometry();
   await railCard.hover({position:{x:8,y:8}});
   const hover=await hoverGeometry();
   assert.equal(hover.transform,'none','carousel cards must not lift out of a clipped rail');
   assert.ok(hover.top>=1&&Math.abs(hover.top-priorHover.top)<.5,'hover must keep the top frame fully visible: '+JSON.stringify(hover));
   assert.equal(await page.locator('.u-home-partners .usd-partner-carousel').count(),2);
   assert.equal(await page.locator('.u-home-partners .usd-partner-tier--regular .usd-partner-carousel').count(),1);
   assert.equal(await page.locator('.u-home-partners .usd-partner-tier--studio .usd-partner-carousel').count(),1);
   assert.equal(await page.locator('.u-home-partners .usd-partner-tier--studio .usd-partner-carousel .usd-partner-card').count(),4);
   assert.equal(await page.locator('.u-home-partners .usd-partner-tier--premium .usd-partner-carousel').count(),0);
   assert.equal(await page.locator('.u-home-partners .usd-partner-tier--regular .usd-partner-carousel .usd-partner-card').count(),5);
   for(const tier of ['regular','studio']){
    const rail=page.locator('.u-home-partners .usd-partner-tier--'+tier+' .usd-partner-carousel');
    const railMetrics=await rail.evaluate(node=>({
     full:node.scrollWidth,visible:node.clientWidth,snap:getComputedStyle(node).scrollSnapType,
    }));
    assert.match(railMetrics.snap,/x mandatory/);
    if(width<=390)assert.ok(railMetrics.full>railMetrics.visible+10,
     tier+' phone carousel must be swipeable: '+JSON.stringify(railMetrics));
    const cardHeights=await rail.locator('.usd-partner-card').evaluateAll(nodes=>
     nodes.map(n=>Math.round(n.getBoundingClientRect().height)));
    assert.ok(cardHeights.every(h=>Math.abs(h-cardHeights[0])<=1),
     tier+' carousel cards have uniform height at '+width);
   }
    if([390,1440].includes(width))await page.screenshot({path:path.join(output,`home-partners-${width}.png`),fullPage:true});
   await assertViewport();
   assert.deepEqual(errors,[]);report.checks.push({width,saveReload:true,customRatio:'5:2',banner:'cover',logo:'contain',keyboardScale:true,uniformScale:true,legacy:true,brokenImage:true,expandableDescription:true,homeRegularCarousel:true,homeStudioCarousel:true,studioDescription:true,uniformSlots:true,generalCentered:true,partnershipButtonGap:true,railsHoverWithinFrame:true});
  }catch(e){report.failures.push({width,message:String(e)});await page.screenshot({path:path.join(output,`failure-${width}.png`),fullPage:true})}
  finally{await context.close()}
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2))}
console.log(JSON.stringify(report,null,2));assert.equal(report.failures.length,0);assert.equal(report.blocked.length,0);
