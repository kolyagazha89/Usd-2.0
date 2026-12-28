// Built admin and applicant routes; isolated API records, never production writes.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {getCandidateQaOptions,isCandidateApiRequest} from './candidate-browser-qa-config.mjs';
const engine=process.env.USD_BROWSER_ENGINE||'chromium',browser=await createRequire(resolve(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright')[engine].launch(getBrowserLaunchOptions());
const dist=resolve('frontend/dist'),out=resolve(process.env.USD_QA_SHOTS??'candidate-studio-registry-admin',engine);await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'};
const server=createServer(async(req,res)=>{try{const file=resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(dist+sep)&&file!==dist){res.writeHead(403).end();return}const ext=extname(file)||'.html',data=await readFile(extname(file)?file:resolve(dist,'index.html'));res.writeHead(200,{'Content-Type':types[ext]||'application/octet-stream'}).end(data)}catch{res.writeHead(404).end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const appId='a610630c-8e67-4314-a1cf-2d532c587244',id='studio-'+appId,path='/studio-applications/admin/registry';
const profile={city:'Тюмень',services:['Установка'],verifiedOn:'2026-12-24',contactUrl:'https://example.test/contact',works:[]};
const app={id:appId,name:'Учебная студия',profile,description:'Учебный проект',state:'PENDING',partnerId:null,decisionReason:null,createdAt:'2026-12-24T11:00:00Z',resolvedAt:null,submitter:{name:'Тестовый Отправитель',verifiedEmail:null,accountVerified:true,accountActive:true,participantId:'fixture-participant',hasPhoto:false}};
try{for(const width of getCandidateQaOptions().widths){const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});try{
 const user={id:'fixture-admin',email:'studio@example.invalid',role:'ADMIN'};let revision=1,approved=false,mutations=0,detailReads=0,lose=false;
 const row=()=>({id,name:app.name,city:profile.city,description:'Учебный проект',isPublished:published,isActive:true,ownerHidden:true,revision:String(revision).padStart(64,'0')});let published=true;
 await context.route('**/*',async r=>{
  const target=new URL(r.request().url()),p=target.pathname,method=r.request().method();if(target.origin===base)return r.continue();if(!isCandidateApiRequest(target))return r.abort();
  const headers={'access-control-allow-origin':base,'access-control-allow-credentials':'true','cache-control':'no-store','vary':'origin'};const reply=options=>r.fulfill({...options,headers:{...headers,...options.headers}});
  if(method==='OPTIONS')return reply({status:204,headers:{'access-control-allow-methods':'GET,PATCH,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'content-type,authorization'}});
  if(p==='/auth/refresh')return reply({json:{user,accessToken:'fixture-token'}});if(p==='/auth/me')return reply({json:user});if(p==='/auth/legal-consent')return reply({json:{legalReady:true}});
  if(p==='/site-settings'||p==='/site-settings/public')return reply({json:{settings:{branding:{siteName:'USD'},features:{usdPro:true},legal:{},homepage:{blocks:[]},partners:[],catalogs:{}}}});
  if(p==='/studio-applications/admin')return reply({json:{items:approved?[]:[app],hasMore:false}});
  if(p==='/studio-applications/admin/'+appId&&method==='PATCH'){assert.equal(r.request().postDataJSON().action,'ACCEPT');approved=true;return reply({json:{...app,state:'ACCEPTED',partnerId:id}})}
  if(p===path)return reply({json:{enabled:true,items:approved?[row()]:[],page:Number(target.searchParams.get('page')),hasMore:false}});
  if(p===path+'/'+id){detailReads++;return reply({json:row()})}
  if(p===path+'/'+id+'/visibility'&&method==='PATCH'){const body=r.request().postDataJSON();assert.equal(body.revision,row().revision);assert.equal(body.isActive,true);assert.ok(!('ownerHidden' in body));published=body.isPublished;revision++;mutations++;if(lose){lose=false;return r.abort('failed')}return reply({json:row()})}
  if(method!=='GET')throw Error('Unexpected mutation '+method+' '+p);return reply({json:[]});
 });
 const page=await context.newPage();page.setDefaultTimeout(15000);await page.goto(base+'/admin/partners?section=usd-pro');await page.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:1500}).catch(()=>{});
 const queue=page.getByRole('region',{name:'Заявки студий автозвука'});const submitterLink=queue.getByRole('link',{name:'Тестовый Отправитель'});await submitterLink.waitFor();assert.match(await submitterLink.getAttribute('href'),/^\/admin\/participants\?view=fixture-participant/);await queue.getByRole('button',{name:'Подтвердить и опубликовать'}).click();await queue.getByRole('textbox',{name:'Комментарий для студии'}).fill('Проверено');await queue.getByRole('button',{name:'Сохранить решение'}).click();await queue.getByRole('button',{name:'Открыть карточку студии'}).click();
 const registry=page.getByRole('region',{name:'Реестр самостоятельных студий'});await registry.getByRole('heading',{name:'Управление студией'}).waitFor();assert.equal(detailReads,1);await registry.getByText('Скрыта владельцем',{exact:true}).waitFor();assert.equal(await registry.getByRole('link',{name:'Открыть публичную карточку'}).count(),0);
 await registry.getByRole('checkbox',{name:'Разрешить публикацию'}).uncheck();await registry.getByRole('button',{name:'Сохранить видимость'}).click();await registry.getByText('Редакционная видимость сохранена.',{exact:true}).waitFor();assert.equal(mutations,1);assert.equal(published,false);
 lose=true;await registry.getByRole('checkbox',{name:'Разрешить публикацию'}).check();await registry.getByRole('button',{name:'Сохранить видимость'}).click();await registry.getByRole('alert').filter({hasText:'Получено актуальное состояние карточки'}).waitFor();assert.equal(mutations,2);assert.equal(detailReads,2);assert.equal(await registry.getByRole('checkbox',{name:'Разрешить публикацию'}).isChecked(),true);assert.equal(await registry.getByRole('button',{name:'Сохранить видимость'}).isDisabled(),true);
 await registry.getByRole('button',{name:'К списку студий'}).click();await registry.getByRole('heading',{name:'Самостоятельные студии'}).waitFor();await registry.getByText('Учебная студия',{exact:true}).waitFor();await page.getByText('Редакционных карточек студий пока нет',{exact:true}).waitFor();assert.equal(await page.getByText('Студий автозвука пока нет',{exact:true}).count(),0);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await registry.scrollIntoViewIfNeeded();await page.screenshot({path:resolve(out,`registry-admin-${width}.png`)});console.log(`${engine} ${width}: canonical approval/open without partner copy, independent visibility, owner hide preserved, uncertain write reconciled without replay, registry list.`);
 }finally{await context.close()}}}finally{await browser.close();await new Promise(r=>server.close(r))}
