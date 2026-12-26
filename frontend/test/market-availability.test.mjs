import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

const site='/site-settings/public',status='/market/status',receiving='/market/receiving-options',orders='/market/orders/me';
const open={enabled:true,storefrontOpen:true},paused={enabled:true,storefrontOpen:false};
const cartKey='usd:market:pilot-cart-v1';
const pickup={warehouseId:'point',method:'PICKUP',label:'Тюмень'};
const cart=JSON.stringify({point:null,requestKey:null,receiving:pickup,lines:[
 {skuId:'red-l',variant:'Красный · L',quantity:1,available:2,priceMinor:210000,title:'Футболка USD'},
]});

test('public settings cannot activate Market before the live storefront confirms access',async t=>{
 const base=fileURLToPath(new URL('.',import.meta.url));
 const scratch=await mkdtemp(join(base,'.market-availability-'));
 const outfile=join(scratch,'market.mjs');
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/market/cart'});
 const globals={window:dom.window,document:dom.window.document,sessionStorage:dom.window.sessionStorage,
  location:dom.window.location,fetch:undefined,IS_REACT_ACT_ENVIRONMENT:true};
 const saved=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 Object.assign(globalThis,globals);
 t.after(async()=>{
  dom.window.close();
  for(const [key,descriptor] of saved)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
  await rm(scratch,{recursive:true,force:true});
 });
 await build({entryPoints:[join(base,'../src/market/MarketPage.tsx')],bundle:true,format:'esm',platform:'node',
  jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},define:{'import.meta.env':'{"VITE_API_URL":"https://api.usd.test"}'}});
 const {act,createElement}=await import('react');
 const {createRoot}=await import('react-dom/client');
 const {default:Market}=await import(pathToFileURL(outfile).href);
 const fixture=async(t,{path='/market/cart',pilot=true,sandbox=false,login,settingsPause=false,readStatus,historyEnabled=true}={})=>{
  const root=createRoot(document.querySelector('#root'));
  t.after(async()=>{await act(async()=>root.unmount())});
  sessionStorage.setItem(cartKey,cart);
  const calls=[];
  globalThis.fetch=async (url,init)=>{
   const {origin,pathname}=new URL(url);
   if(origin!=='https://api.usd.test'||(init.method??'GET')!=='GET')throw Error('unexpected write or origin');
   calls.push(pathname);
   if(pathname===site)return Response.json({settings:{features:{marketPilot:pilot,marketSandbox:sandbox},market:{storefrontPaused:settingsPause}}});
   if(pathname===status)return readStatus?readStatus():Response.json(open);
   if(pathname===orders)return Response.json({enabled:historyEnabled,items:[],hasMore:false});
   if(pathname===receiving)return Response.json({options:[pickup]});
   return Response.json({},{status:404});
  };
  const visit=async next=>act(async()=>root.render(createElement(Market,{path:next,login,go:()=>{},account:{id:'buyer',role:'PARTICIPANT'}})));
  await visit(path);
  return {calls,visit};
 };
 const main=()=>document.querySelector('main').textContent;
 const untouched=()=>{
  assert.equal(sessionStorage.getItem(cartKey),cart);
  assert.ok(!document.querySelector('.usd-retail-line,.usd-retail-method,.usd-retail-buy'));
 };
 await t.test('public off: do not contact any store endpoint',async t=>{
  const {calls}=await fixture(t,{pilot:false});
  assert.deepEqual(calls,[site]);untouched();assert.match(main(),/USD Market пока недоступен/);
 });
 await t.test('off while waiting: no early cart, warehouse read or false pause',async t=>{
  let finish;
  const response=new Promise(resolve=>{finish=resolve});
  const {calls}=await fixture(t,{sandbox:true,readStatus:()=>response});
  const pending=[...calls],showedCart=!!document.querySelector('.usd-retail-line');
  await act(async()=>finish(Response.json({enabled:false,storefrontOpen:false})));
  assert.deepEqual(pending,[site,status]);assert.equal(showedCart,false);
  assert.deepEqual(calls,[site,status]);untouched();
  assert.match(main(),/USD Market пока недоступен/);
  assert.doesNotMatch(main(),/Витрина|Мои заказы/);
  assert.equal(document.querySelector('a[href="/market/cart"]'),null);
 });
 await t.test('stock preparation closes even a bookmarked cart behind a stale CMS menu',async t=>{
  const {calls,visit}=await fixture(t,{settingsPause:false,readStatus:()=>Response.json({...paused,stockOperations:true,sandbox:false})});
  assert.deepEqual(calls,[site,status,'/market/commercial/status']);untouched();
  assert.match(main(),/Витрина USD Market временно закрыта/);
  await visit('/market/orders');assert.ok(calls.includes(orders));assert.ok(!calls.includes(receiving));
  assert.match(main(),/Витрина закрыта/);
 });
 await t.test('stale menu cannot expose a disabled shop login',async t=>{
  const {calls}=await fixture(t,{path:'/login',login:'Вход для покупателя',readStatus:()=>Response.json({enabled:false,storefrontOpen:false})});
  assert.deepEqual(calls,[site,status]);untouched();
  assert.match(main(),/Вход в магазин сейчас закрыт/);
  assert.doesNotMatch(main(),/Вход для покупателя/);
 });
 await t.test('explicit local pause still blocks new purchases while status disagrees',async t=>{
  const {calls}=await fixture(t,{settingsPause:true});
  assert.deepEqual(calls,[site,status]);untouched();
  assert.match(main(),/Витрина USD Market временно закрыта/);
 });
 await t.test('status can withdraw sandbox access while the public menu is stale',async t=>{
  const {calls}=await fixture(t,{path:'/market/desk',sandbox:true,readStatus:()=>Response.json({...open,sandbox:false})});
  assert.deepEqual(calls,[site,status]);untouched();
  assert.match(main(),/Тестовая выдача не открыта/);
 });
 const disabled={statusCode:404,code:'MARKET_RESERVATION_DISABLED',message:'USD Market пока недоступен'};
 const submit=async()=>act(async()=>document.querySelector('.usd-retail-total .usd-retail-cta').click());
 const stored=()=>JSON.parse(sessionStorage.getItem(cartKey));
 const reserveResponses=(...responses)=>{
  const reads=globalThis.fetch,requests=[];
  globalThis.fetch=async (url,init)=>{
   if(init.method!=='POST'||url!=='https://api.usd.test/market/orders')return reads(url,init);
   requests.push(JSON.parse(init.body));
   return responses.shift();
  };
  return requests;
 };
 await t.test('already-open cart: a fresh disabled rejection preserves an editable cart; only a manual read can reopen it',async t=>{
  let state=open;
  const {calls}=await fixture(t,{readStatus:()=>Response.json(state)});
  const requests=reserveResponses(Response.json(disabled,{status:404}));
  state={enabled:false,storefrontOpen:false};
  await submit();
  assert.deepEqual(stored(),JSON.parse(cart));
  assert.match(main(),/USD Market пока недоступен/);
  assert.match(main(),/Резерв не создан/);
  assert.doesNotMatch(main(),/не подтверждён|Проверить статус резерва/);
  assert.ok(!document.querySelector('.usd-retail-line-price button').disabled);
  assert.deepEqual(calls,[site,status,receiving]);
  await submit();
  assert.deepEqual(calls,[site,status,receiving,status]);
  assert.match(main(),/Проверить доступность/);
  state=open;
  await submit();
  assert.deepEqual(calls,[site,status,receiving,status,status,receiving]);
  assert.equal(requests.length,1);
  assert.deepEqual(stored(),JSON.parse(cart));
  assert.ok(document.querySelector('.usd-retail-method input').checked);
  assert.match(main(),/Оформить тестовый резерв/);
 });
 for(const [name,body,http] of [
  ['ordinary 404',{statusCode:404,message:disabled.message},404],
  ['unrelated code',{...disabled,code:'OTHER'},404],
  ['mismatched body',{...disabled,statusCode:409},404],
  ['mismatched HTTP status',{...disabled,statusCode:409},409],
  ['upstream failure',disabled,503],
 ]){
  await t.test(name+': a later disable cannot resolve a previously uncertain request',async t=>{
   const {calls}=await fixture(t);
   const requests=reserveResponses(Response.json(body,{status:http}),Response.json(disabled,{status:404}));
   await submit();
   const pending=stored();
   assert.ok(pending.requestKey);assert.equal(pending.requestOwner,'buyer');
   assert.match(main(),/Статус резерва не подтверждён/);
   await submit();
   assert.equal(requests.length,2);
   assert.equal(requests[0].requestKey,pending.requestKey);
   assert.deepEqual(requests[1],requests[0]);
   assert.deepEqual(stored(),pending);
   assert.match(main(),/Проверить доступность/);
   assert.match(main(),/Статус резерва не подтверждён/);
   assert.doesNotMatch(main(),/Резерв не создан/);
   assert.ok(document.querySelector('.usd-retail-line-price button').disabled);
   assert.deepEqual(calls,[site,status,receiving]);
  });
 }
 for(const failure of ['network','incomplete','invalid']){
  await t.test(failure+' status: require explicit retry; keep the exact cart and pickup',async t=>{
   let retry=false;
   const {calls}=await fixture(t,{readStatus:()=>retry?Response.json(open):failure==='network'?
    Response.json({},{status:503}):Response.json(failure==='incomplete'?{enabled:true}:{enabled:true,storefrontOpen:'yes'})});
   assert.deepEqual(calls,[site,status]);untouched();
   assert.match(main(),/Не удалось проверить доступность магазина/);
   retry=true;
   await act(async()=>document.querySelector('main button').click());
   assert.deepEqual(calls,[site,status,status,receiving]);
   assert.equal(sessionStorage.getItem(cartKey),cart);
   assert.ok(document.querySelector('.usd-retail-method input').checked);
  });
 }
 await t.test('pause: do not fetch receiving; retain existing orders link',async t=>{
  const {calls}=await fixture(t,{readStatus:()=>Response.json(paused)});
  assert.deepEqual(calls,[site,status]);untouched();
  assert.match(main(),/Витрина USD Market временно закрыта/);
  assert.ok(document.querySelector('main a[href="/market/orders"]'));
 });
 await t.test('pause: an enabled history may genuinely be empty',async t=>{
  const {calls}=await fixture(t,{path:'/market/orders',readStatus:()=>Response.json(paused)});
  assert.deepEqual(calls,[site,status,orders]);assert.match(main(),/У вас пока нет заказов/);
  assert.equal(document.querySelector('main a[href="/market"]'),null);
 });
 for(const result of ['off','pause','error']){
  await t.test('same document: recheck on cart entry only; '+result,async t=>{
   let checked=0,finish;
   const pending=new Promise(resolve=>{finish=resolve});
   const {calls,visit}=await fixture(t,{path:'/market/orders',readStatus:()=>++checked===2?pending:Response.json(open)});
   assert.deepEqual(calls,[site,status,orders]);
   await visit('/market/orders?page=1');
   assert.equal(checked,1);
   await visit('/market/cart');
   assert.deepEqual(calls,[site,status,orders,orders,status]);
   untouched();
   await act(async()=>finish(result==='error'?Response.json({},{status:503}):
    Response.json(result==='pause'?paused:{enabled:false,storefrontOpen:false})));
   untouched();
   assert.equal(checked,2);
   if(result==='off'){
    assert.match(main(),/USD Market пока недоступен/);
    assert.equal(document.querySelector('a[href="/market/cart"]'),null);
    assert.equal(document.querySelector('main a[href="/market/orders"]'),null);
   }else if(result==='pause'){
    assert.match(main(),/Витрина USD Market временно закрыта/);
    assert.ok(document.querySelector('main a[href="/market/orders"]'));
   }else{
    assert.match(main(),/Не удалось проверить доступность магазина/);
    await act(async()=>document.querySelector('main button').click());
    assert.deepEqual(calls.slice(-2),[status,receiving]);
    assert.ok(document.querySelector('.usd-retail-method input').checked);
    assert.equal(sessionStorage.getItem(cartKey),cart);
   }
  });
 }
 await t.test('direct checkout checks once, re-entry does not reuse the previous verdict',async t=>{
  let checked=0;
  const {calls,visit}=await fixture(t,{readStatus:()=>Response.json(++checked===2?paused:open)});
  assert.deepEqual(calls,[site,status,receiving]);
  await visit('/market/orders');await visit('/market/cart');
  untouched();assert.equal(checked,2);
  assert.match(main(),/Витрина USD Market временно закрыта/);
  await visit('/market/orders');
  assert.ok(!document.querySelector('main a[href="/market"]'),'a newly paused shop must not offer the catalog from order history');
  await visit('/market/cart');
  assert.deepEqual(calls,[site,status,receiving,orders,status,orders,status,receiving]);
  assert.ok(document.querySelector('.usd-retail-method input').checked);
  assert.equal(sessionStorage.getItem(cartKey),cart);
  await visit('/market/orders');
  assert.ok(document.querySelector('main a[href="/market"]'),'a fresh open verdict should restore catalog access');
  assert.equal(checked,3);
 });
 function assertPausedNavigation(){
  // Check the whole DOM, including the closed mobile menu and the brand link.
  const header=document.querySelector('.usd-storefront-header');
  assert.ok(header.querySelector('.usd-storefront-brand'));
  assert.ok(header.querySelector('a[href="/market/orders"]'));
  assert.ok(header.querySelector('a[href="/"]'));
  assert.ok(!header.querySelector('a[href="/market/cart"],a[href="/market"],.usd-storefront-nav-cart'));
  assert.equal(sessionStorage.getItem(cartKey),cart);
 }
 for(const path of ['/market','/market/cart','/market/orders','/login']){
  await t.test('paused header keeps history but no inactive shopping links: '+path,async t=>{
   const {calls}=await fixture(t,{path,login:path==='/login'?'Вход для покупателя':undefined,readStatus:()=>Response.json(paused)});
   assertPausedNavigation();
   assert.ok(!calls.includes(receiving));
   if(path==='/login')assert.match(main(),/Вход для покупателя/);
  });
 }
 await t.test('local pause hides shopping controls even if status still says open',async t=>{
  await fixture(t,{settingsPause:true});
  assertPausedNavigation();
 });
 await t.test('fresh cart verdict restores the same badge and pickup after history and pause',async t=>{
  let checked=0,finish;
  const waiting=new Promise(resolve=>{finish=resolve});
  const {calls,visit}=await fixture(t,{path:'/market/orders',readStatus:()=>{
   checked++;
   return checked===3?waiting:Response.json(checked===1?open:paused);
  }});
  const badge=()=>document.querySelector('header a[href="/market/cart"] b')?.textContent;
  assert.equal(badge(),'1');
  await visit('/market/cart');assertPausedNavigation();
  await visit('/market/orders');assertPausedNavigation();
  await visit('/market/cart');assertPausedNavigation();
  assert.ok(!calls.includes(receiving));
  await act(async()=>finish(Response.json(open)));
  assert.equal(badge(),'1');
  assert.ok(document.querySelector('header a[href="/market"]'));
  assert.ok(document.querySelector('.usd-retail-method input').checked);
  assert.equal(sessionStorage.getItem(cartKey),cart);
  assert.equal(checked,3);
  assert.equal(calls.filter(x=>x===receiving).length,1);
 });
 for(const initial of ['paused','disabled']){
  await t.test('Back after checkout '+initial+': wait for live status before reading product or showing links',async t=>{
   let count=0,resolve;
   const pending=new Promise(done=>{resolve=done});
   const closed=initial==='paused'?paused:{enabled:false,storefrontOpen:false};
   const {calls,visit}=await fixture(t,{path:'/market/orders',readStatus:()=>{
    count++;
    return count===3?pending:Response.json(count===2?closed:open);
   }});
   await visit('/market/cart');
   await visit('/market/product/shirt');
   const noSale=()=>{
    assert.ok(!document.querySelector('header a[href="/market/cart"],header a[href="/market"]'));
    assert.deepEqual(calls,[site,status,orders,status,status]);
    untouched();
   };
   noSale();
   await act(async()=>resolve(Response.json(closed)));noSale();
   if(initial==='paused')assertPausedNavigation();
   else assert.equal(document.querySelector('header a[href="/market/orders"]'),null);
   assert.doesNotMatch(main(),/выдача|возвраты|Товар недоступен/);
   const retry=Array.from(document.querySelectorAll('main button')).find(b=>b.textContent==='Проверить снова');
   assert.ok(retry);
   await act(async()=>retry.click());
   assert.deepEqual(calls,[site,status,orders,status,status,status,'/market/catalog/shirt']);
   assert.equal(document.querySelector('header a[href="/market/cart"] b')?.textContent,'1');
   assert.equal(sessionStorage.getItem(cartKey),cart);
  });
 }
 await t.test('Back from a paused checkout to catalog: no stale links or product queries on error',async t=>{
  let count=0;
  const {calls,visit}=await fixture(t,{path:'/market/orders',readStatus:()=>{
   count++;
   return count===3?Response.json({},{status:503}):Response.json(count===1?open:paused);
  }});
  await visit('/market/cart');await visit('/market');
  assertPausedNavigation();
  assert.match(main(),/Не удалось проверить доступность магазина/);
  assert.deepEqual(calls,[site,status,orders,status,status]);
  await act(async()=>document.querySelector('main button').click());
  assert.deepEqual(calls,[site,status,orders,status,status,status]);
  assertPausedNavigation();
  assert.match(main(),/Витрина USD Market временно закрыта/);
 });
 await t.test('disabled history is not an empty history',async t=>{
  await fixture(t,{path:'/market/orders',historyEnabled:false});
  assert.doesNotMatch(main(),/У вас пока нет заказов/);assert.match(main(),/недоступен|недоступна/);
  assert.equal(document.querySelector('main a[href="/market"]'),null);
 });
});
