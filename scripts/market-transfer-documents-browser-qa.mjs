// Real built UI on loopback; the only API responses are synthetic. No external requests.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {getBrowserLaunchOptions} from './browser-qa-config.mjs';
import {isCandidateApiRequest} from './candidate-browser-qa-config.mjs';

const load=createRequire(join(process.env.USD_BROWSER_TOOLING,'package.json'));
const browserEngine=process.env.USD_BROWSER_ENGINE||'chromium';
const { [browserEngine]:chromium }=load('playwright');
const root=resolve('frontend/dist'),out=resolve('candidate-market-transfers');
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

const uuid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000000';
const api='/market/admin/sandbox/transfer-documents';
try{
 for(const width of (process.env.USD_CANDIDATE_QA_WIDTHS||'320,390,1440').split(',').map(Number)){
  const user={id:uuid(1),role:'ADMIN',email:'synthetic@example.invalid'}, points=[{id:'stock-main',name:'Основной склад',isActive:true},{id:'event-final',name:'Этап в Тюмени',isActive:true}];
  const skus=['M','L'].map((s,i)=>({id:'sku-'+s,code:'USD-'+s,variant:'Чёрный · '+s,title:'Футболка USD',isActive:true,inventory:[{warehouseId:points[0].id,onHand:9,reserved:2}]}));
  const product={id:uuid(4),title:'Футболка USD',description:'Синтетический товар',category:'CLOTHING',isActive:true,variants:skus.slice(0,1)};
  const docs=[],ops=[],calls=[],seen=new Map(),fail=new Set(['DISPATCH','RECEIVE']);
  let mode='legacy',reads=0,detailReads=0,modeRequests=0,legacyWrites=0;
  const ctx=await browser.newContext({viewport:{width,height:900},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'}), errors=[];
  try{
   await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),p=u.pathname,ok=json=>route.fulfill({json});
    if(u.origin===base)return route.continue();if(!isCandidateApiRequest(u))return route.abort();
    if(p==='/auth/refresh')return ok({user,accessToken:'test-token'});
    if(p==='/auth/me')return ok(user);
    if(p==='/site-settings/public')return ok({settings:{branding:{siteName:'USD'},features:{marketPilot:true,marketSandbox:true}}});
    if(p==='/market/status')return ok({enabled:true,sandbox:true,offline:false,storefrontOpen:true});
    if(p==='/market/admin')return ok({points,products:[product],hasMore:false});
    if(p==='/market/admin/sandbox/transfers'){
     if(req.method()!=='GET')legacyWrites++;
     return ok({items:[],hasMore:false,...mode==='legacy'?{}:{transferDocuments:{available:true,dispatchEnabled:mode==='enabled'}}});
    }
    if(p==='/market/admin/sandbox/receiving/skus')return ok({items:skus.filter(s=>s.code.includes((u.searchParams.get('q')??'').toUpperCase()))});
    if(p===api||p.startsWith(api+'/')){
     modeRequests++;assert.notEqual(mode,'legacy','legacy backend must never receive V2 requests');
     if(req.method()==='GET'){reads++;if(p===api)return ok({items:docs.filter(d=>u.searchParams.get('open')!=='1'||d.totals.remaining>0),hasMore:false,dispatchEnabled:mode==='enabled'});detailReads++;return ok({...docs[0],operations:ops,hasMore:false})}
     const b=req.postDataJSON(),kind=p===api?'DISPATCH':b.kind;if(b.reason==='Тестовый конфликт')return route.fulfill({status:409,json:{message:'Доступное количество изменилось.'}});calls.push({...b,path:p});
     if(seen.has(b.requestKey)){const previous=seen.get(b.requestKey);assert.deepEqual(previous.original,b);return ok(previous.result)}
     if(kind==='DISPATCH'){
      assert.equal(mode,'enabled');assert.equal(b.fromId,points[0].id);assert.deepEqual(b.lines,[{skuId:skus[0].id,quantity:4},{skuId:skus[1].id,quantity:2}]);
      docs.push({id:uuid(40),createdAt:new Date().toISOString(),fromId:b.fromId,toId:b.toId,from:points[0],to:points[1],lines:b.lines.map((l,i)=>({id:uuid(20+i),skuId:l.skuId,sentQuantity:l.quantity,sku:{...skus[i],product:{title:product.title}},received:0,returned:0,remaining:l.quantity})),state:'IN_TRANSIT',outcome:null,totals:{sent:6,remaining:6,received:0,returned:0}});
     }
     const d=docs[0],op={id:uuid(100+seen.size),documentId:d.id,kind,reason:b.reason,fromId:d.fromId,toId:d.toId,createdAt:new Date().toISOString(),sequence:ops.length,lines:b.lines.map((l,i)=>{
      const row=d.lines.find(s=>kind==='DISPATCH'?s.skuId===l.skuId:s.id===l.lineId);
      assert.ok(row);if(kind!=='DISPATCH'){assert.ok(row.remaining>=l.quantity);row.remaining-=l.quantity;row[kind==='RETURN'?'returned':'received']+=l.quantity;d.totals.remaining-=l.quantity;d.totals[kind==='RETURN'?'returned':'received']+=l.quantity;}
      return {lineId:row.id,skuId:row.skuId,quantity:l.quantity,remainingAfter:row.remaining,movementId:uuid(200+ops.length*10+i)};
     })};d.state=d.totals.remaining===0?'CLOSED':d.totals.remaining<d.totals.sent?'PARTIAL':'IN_TRANSIT';d.outcome=d.state==='CLOSED'?'MIXED':null;
     ops.unshift(op);seen.set(b.requestKey,{original:b,result:op});if(fail.delete(kind))return route.abort('failed');return ok(op);
    }return ok([]);
   });
   const a=await ctx.newPage();a.on('pageerror',e=>errors.push(String(e)));a.setDefaultTimeout(7500);
   await a.goto(base+'/admin/market');await a.getByRole('button',{name:'Только необходимые',exact:true}).click({timeout:1500}).catch(()=>{});
   await a.getByRole('button',{name:'Склад',exact:true}).click();await a.getByRole('button',{name:'Перемещения',exact:true}).click();
   await a.getByText('Перемещений пока нет.').waitFor();
   assert.equal(await a.getByRole('heading',{name:'Накладные на перемещение'}).count(),0);assert.equal(modeRequests,0);
   mode='enabled';await a.reload();await a.getByRole('button',{name:'Новая накладная'}).click();
   const form=a.getByRole('form',{name:'Новое перемещение по накладной'});
   await form.getByLabel('Со склада').selectOption(points[0].id);await form.getByLabel('На склад').selectOption(points[1].id);
   await form.getByRole('combobox',{name:'Товар, позиция 1'}).click();await form.getByRole('option',{name:/USD-M/}).click();
   await form.getByLabel('Отправить, позиция 1').fill('8');await form.getByLabel('Основание отправки').fill('Тестовый этап');
   assert.ok(await form.getByRole('button',{name:'Отправить в путь'}).isDisabled());await form.getByLabel('Отправить, позиция 1').fill('4');
   await form.getByRole('button',{name:'Добавить позицию'}).click();
   await form.getByRole('combobox',{name:'Товар, позиция 2'}).fill('USD-L');await form.getByRole('option',{name:/USD-L/}).click();await form.getByLabel('Отправить, позиция 2').fill('2');
   const fit=async()=>assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'Document overflows at '+width);
   await fit();await form.screenshot({path:join(out,'dispatch-'+width+'.png')});
   await form.getByRole('button',{name:'Отправить в путь'}).click();await a.getByRole('button',{name:'Проверить ту же операцию'}).waitFor();
   mode='close-only';await a.reload();await a.getByRole('button',{name:'Проверить ту же операцию'}).click();await a.getByText('Накладная отправлена.').waitFor();
   assert.deepEqual(calls[0],calls[1]);assert.equal(docs.length,1);assert.equal(ops.length,1);
   await a.getByRole('button',{name:'К накладным'}).click();assert.equal(await a.getByRole('button',{name:'Новая накладная'}).count(),0);
   await a.getByRole('button',{name:/Открыть накладную/}).click();await a.getByRole('button',{name:'Принять на складе'}).click();
   const recv=a.getByRole('form',{name:'Приёмка'});const detailBefore=detailReads;
   await recv.getByLabel('Приёмка, USD-M').fill('1');await recv.getByLabel('Основание',{exact:true}).fill('Тестовый конфликт');
   await recv.getByRole('button',{name:'Подтвердить приёмку'}).click();await a.getByText('Доступное количество изменилось.').waitFor();
   await a.getByRole('button',{name:'Принять на складе'}).click();assert.ok(detailReads>detailBefore);assert.equal(ops.length,1);
   await recv.getByLabel('Приёмка, USD-M').fill('3');await recv.getByLabel('Основание',{exact:true}).fill('Приняли три штуки');
   await recv.getByRole('button',{name:'Подтвердить приёмку'}).click();await a.getByRole('button',{name:'Проверить ту же операцию'}).waitFor();
   await a.reload();await a.getByRole('button',{name:'Проверить ту же операцию'}).click();await a.getByText('Приёмка подтверждена.').waitFor();
   assert.deepEqual(calls[2],calls[3]);assert.equal(ops.length,2);assert.equal(docs[0].totals.remaining,3);
   await a.getByRole('button',{name:'Оформить возврат'}).click();const ret=a.getByRole('form',{name:'Возврат отправителю'});
   await ret.getByLabel('Возврат отправителю, USD-M').fill('2');await ret.getByLabel('Основание',{exact:true}).fill('Фактически вернулись на основной склад');assert.ok(await ret.getByRole('button',{name:'Подтвердить возврат'}).isDisabled());
   await ret.getByLabel('Возврат отправителю, USD-M').fill('1');await ret.getByLabel('Возврат отправителю, USD-L').fill('2');await fit();
   await ret.screenshot({path:join(out,'return-'+width+'.png')});await ret.getByRole('button',{name:'Подтвердить возврат'}).click();await a.getByText('Возврат подтверждён.').waitFor();
   await a.getByText('Закрыто: приёмка и возврат',{exact:false}).first().waitFor();await fit();
   assert.deepEqual(docs[0].totals,{sent:6,received:3,returned:3,remaining:0});assert.equal(ops.length,3);assert.equal(legacyWrites,0);assert.ok(reads>0);assert.deepEqual(errors,[]);
   await a.locator('.usd-move-detail').screenshot({path:join(out,'ledger-'+width+'.png')});console.log('PASS',width,'legacy isolation, 2-SKU dispatch, retry after reload and flag-off, partial receipt, actual return, immutable ledger');
  }finally{await ctx.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
