import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';

const {chromium,webkit}=createRequire(path.join(process.env.USD_BROWSER_TOOLING,'package.json'))('playwright');
const dist=path.resolve('frontend/dist');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{
 try{const pathname=new URL(req.url,'http://localhost').pathname,file=path.resolve(dist,'.'+pathname);if(!file.startsWith(dist+path.sep))return res.writeHead(403).end();let body,ext=path.extname(file);try{body=await readFile(file)}catch{body=await readFile(path.join(dist,'index.html'));ext='.html'}res.writeHead(200,{'Content-Type':types[ext]??'application/octet-stream'}).end(body)}catch{res.writeHead(500).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const owner={id:'synthetic-owner',lastName:'Тестовый-Длиннофамильный',firstName:'Владислав',middleName:'Владимирович'};
const source={id:'old',participantId:owner.id,participant:owner,brand:'Не указано',model:'Не указано',isActive:false};
const target={id:'new',participantId:owner.id,participant:owner,brand:'Mazda',model:'Mazda3',isActive:true};
const request={id:'synthetic-request',participantId:owner.id,participant:owner,sourceId:source.id,targetId:target.id,sourceLabel:'Не указано Не указано',targetLabel:'Mazda Mazda3',createdAt:'2026-12-17T15:00:00Z'};
const grant={id:'synthetic-grant',stageId:'synthetic-stage',stageLabel:'Проверочный этап (28.11.2026)',expiresAt:'2026-12-28T15:00:00Z'};
const preview={source:{id:source.id,label:request.sourceLabel},target:{id:target.id,label:request.targetLabel},counts:{registrations:2,results:5,records:0,photo:0},conflicts:['Проверочный этап: действующий офлайн-пакет'],fingerprint:'synthetic-fingerprint',closableVenueGrants:[grant]};
const user={id:'qa-admin',email:'admin@example.test',role:'ADMIN'};
try{
 for(const [engine,browserType] of [['chromium',chromium],['webkit',webkit]]){
  const browser=await browserType.launch(engine==='chromium'?getBrowserLaunchOptions():{headless:true});
  try{
   for(const width of [320,390,402]){
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});const writes=[];
    try{
     await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin===base)return route.continue();
      if(url.origin!=='https://api.usd-russia.ru')return route.abort('blockedbyclient');
      let data=[];
      if(url.pathname==='/auth/refresh')data={accessToken:'qa-only',user};
      else if(url.pathname==='/auth/me')data=user;
      else if(url.pathname==='/cars')data=url.searchParams.get('visibility')==='hidden'?[source]:[target];
      else if(url.pathname==='/admin/car-merges/requests')data=[request];
      else if(url.pathname==='/admin/car-merges/preview'&&req.method()==='POST')data=preview;
      else if(url.pathname==='/admin/car-merges/close-unused-venue-grant'&&req.method()==='POST'){
       writes.push(req.postDataJSON());data={...preview,conflicts:[],closableVenueGrants:[],fingerprint:'fresh-fingerprint'};
      }
      else if(!['GET','HEAD','OPTIONS'].includes(req.method()))return route.fulfill({status:403,contentType:'application/json',body:'{}'});
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
     });
     const page=await context.newPage();page.setDefaultTimeout(15000);
     await page.goto(base+'/admin/car-merges',{waitUntil:'networkidle'});
     const cookie=page.getByRole('button',{name:'Только необходимые',exact:true});if(await cookie.isVisible())await cookie.click();
     const row=page.locator('.usd-admin-car-merge-row').first();await row.waitFor();
     assert.match(await row.textContent(),/Автомобиль из исторического импорта/);
     const geometry=await row.evaluate(el=>{const info=el.firstElementChild,actions=el.querySelector('.usd-admin-car-merge-row-actions'),r=el.getBoundingClientRect(),i=info.getBoundingClientRect(),a=actions.getBoundingClientRect();return {width:r.width,infoWidth:i.width,infoBottom:i.bottom,actionsTop:a.top,scroll:el.scrollWidth,client:el.clientWidth}});
     assert.ok(geometry.infoWidth>=geometry.width-2,'owner information takes full row: '+JSON.stringify(geometry));
     assert.ok(geometry.actionsTop>=geometry.infoBottom,'actions below owner, not squeezing name');
     assert.ok(geometry.scroll<=geometry.client+2,'request does not overflow');
     await row.getByRole('button',{name:'Проверить',exact:true}).click();
     await page.getByRole('button',{name:'Проверить связанные данные'}).click();
     const result=page.locator('.usd-admin-car-merge-preview');await result.waitFor();
     assert.equal(await result.locator('details').getAttribute('open'),null);
     await result.getByRole('button',{name:'Закрыть неиспользованный допуск'}).click();
     const confirm=result.getByRole('button',{name:'Подтвердить закрытие'});
     assert.equal(await confirm.isDisabled(),true);
     await result.getByLabel('Для подтверждения введите ЗАКРЫТЬ').fill('ЗАКРЫТЬ');
     assert.equal(await confirm.isDisabled(),true);
     await result.getByRole('checkbox').check();
     assert.equal(await confirm.isEnabled(),true);
     await confirm.click();
     await result.getByRole('button',{name:'Перенести и удалить исходную карточку'}).waitFor();
     assert.equal(writes.length,1);
     assert.deepEqual(writes[0],{sourceId:'old',targetId:'new',requestId:'synthetic-request',grantId:grant.id,fingerprint:preview.fingerprint,confirmation:'ЗАКРЫТЬ',noLocalDataConfirmed:true});
     assert.equal(await result.getByRole('button',{name:'Перенести и удалить исходную карточку'}).isDisabled(),true);
     console.log(engine,width,'passed');
    }finally{await context.close()}
   }
  }finally{await browser.close()}
 }
}finally{await new Promise(resolve=>server.close(resolve))}
