import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

const point='test-pickup-warehouse',sku='red-l';
const pickup={warehouseId:point,method:'PICKUP',label:'Точка самовывоза'};
const courier={warehouseId:point,method:'COURIER',label:'Точка самовывоза'};
const basket={point:null,requestKey:null,lines:[{skuId:sku,title:'Футболка USD',variant:'Красный · L',color:'Красный',size:'L',priceMinor:210000,quantity:1,available:4}]};
const response=(goods=210000,fee=29000)=>({options:[pickup,courier],delivery:{warehouseId:point,goodsMinor:goods,currency:'RUB',
 lines:[{skuId:sku,priceMinor:goods}],choices:[
  {destination:'DEMO_CITY',label:'Тестовый город',feeMinor:fee,totalMinor:goods+fee},
  {destination:'DEMO_REGION',label:'Тестовый регион',feeMinor:49000,totalMinor:goods+49000},
 ]}});

test('buyer confirms a real server quote in the basket, never a pickup label or an assumed destination',async t=>{
 const base=fileURLToPath(new URL('.',import.meta.url));
 const scratch=await mkdtemp(join(base,'.market-courier-'));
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
 await build({entryPoints:[join(base,'../src/market/PublicMarket.tsx')],bundle:true,format:'esm',platform:'node',
  jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},define:{'import.meta.env':'{"VITE_API_URL":"https://api.usd.test"}'}});
 const {act,createElement}=await import('react');
 const {createRoot}=await import('react-dom/client');
 const {default:Market}=await import(pathToFileURL(outfile).href);
 const fixture=async(t,{data=response(),cart=basket,onReserve=()=>Response.json({id:'local-order'})}={})=>{
  const root=createRoot(document.querySelector('#root'));
  t.after(async()=>act(async()=>root.unmount()));
  sessionStorage.setItem('usd:market:pilot-cart-v1',JSON.stringify(cart));
  const posts=[],navigations=[],reads=[];
  globalThis.fetch=async (url,init)=>{
   const {origin,pathname}=new URL(url);
   assert.equal(origin,'https://api.usd.test');
   if(init.method==='POST'&&pathname==='/market/orders'){
    posts.push(JSON.parse(init.body));return onReserve(posts);
   }
   assert.equal(init.method??'GET','GET');
   reads.push(pathname);
   if(pathname==='/market/receiving-options')return Response.json(typeof data==='function'?data():data);
   if(pathname==='/market/sandbox/desk')return Response.json({enabled:false});
   if(pathname==='/auth/me')return Response.json({sub:'buyer',participantId:'example'});
   throw Error('unexpected '+pathname);
  };
  await act(async()=>root.render(createElement(Market,{account:{id:'buyer',role:'PARTICIPANT'},sandbox:true,enabled:true,path:'/market/cart',go:p=>navigations.push(p)})));
  const submit=()=>document.querySelector('.usd-retail-total .usd-retail-cta');
  const radios=()=>[...document.querySelectorAll('.usd-retail-receiving input[type=radio]')];
  const choose=async name=>{
   const field=radios().find(option=>option.labels[0].textContent.includes(name));
   assert.ok(field,'Missing '+name);await act(async()=>field.click());return field;
  };
  return {posts,reads,navigations,submit,radios,choose,click:async element=>act(async()=>element.click()),
   stored:()=>JSON.parse(sessionStorage.getItem('usd:market:pilot-cart-v1')),
   total:()=>document.querySelector('.usd-retail-total').textContent.replace(/\s+/g,'')};
 };
 await t.test('fresh quote: one explicit destination, subtotal + delivery + total, separate future simulation',async t=>{
  const {posts,submit,radios,choose,total,click,navigations}=await fixture(t);
  assert.equal(radios().length,3); assert.ok(radios().every(row=>!row.checked));assert.ok(submit().disabled);
  assert.doesNotMatch(total(),/Итоговсимуляции/);
  const city=await choose('Тестовый город');
  assert.match(city.labels[0].textContent,/290/);assert.doesNotMatch(city.labels[0].textContent,/Точка самовывоза/);
  assert.match(total(),/Товары2100₽Тестоваядоставка290₽Итоговсимуляции2390₽/);
  assert.equal(submit().textContent,'Подтвердить сумму и зарезервировать');assert.deepEqual(posts,[]);
  await choose('Тестовый регион');assert.match(total(),/Тестоваядоставка490₽Итоговсимуляции2590₽/);
  await click(submit());
  assert.deepEqual(posts,[{warehouseId:point,requestKey:posts[0].requestKey,quotedTotalMinor:210000,
   items:[{skuId:sku,quantity:1,expectedColor:'Красный',expectedSize:'L',expectedPriceMinor:210000}],
   receivingMethod:'COURIER',receivingDestination:'DEMO_REGION',expectedReceivingTotalMinor:259000}]);
  assert.deepEqual(navigations,['/market/orders/local-order']);
 });
 await t.test('old API: neutral delivery and goods subtotal only; no unsupported write fields',async t=>{
  const {posts,choose,submit,total,click}=await fixture(t,{data:{options:[pickup,courier]}});
  const option=await choose('Тестовая доставка');
  assert.doesNotMatch(option.labels[0].textContent,/Точка самовывоза/);
  assert.match(total(),/Товары2100₽/);
  assert.match(total(),/наследующемшаге/);
  assert.doesNotMatch(total(),/Итоговсимуляции|2390₽/);
  await click(submit());
  assert.equal(posts[0].receivingMethod,'COURIER');
  assert.equal(posts[0].receivingDestination,undefined);assert.equal(posts[0].expectedReceivingTotalMinor,undefined);
  assert.equal(posts[0].items[0].expectedPriceMinor,undefined);
 });
 await t.test('fresh price difference is visible and cannot be accepted by blindly reserving',async t=>{
  const {posts,choose,submit,radios,click,total,stored}=await fixture(t,{data:response(220000)});
  assert.ok(submit().disabled);assert.ok(radios().every(x=>x.disabled));
  assert.doesNotMatch(total(),/Итоговсимуляции/);
  const update=[...document.querySelectorAll('button')].find(x=>x.textContent==='Обновить цены');
  await click(update);assert.ok(submit().disabled);assert.equal(stored().lines[0].priceMinor,220000);
  await choose('Тестовый город');assert.equal(submit().disabled,false);
  assert.match(total(),/Итоговсимуляции2490₽/);assert.deepEqual(posts,[]);
 });
 await t.test('changed delivery explicitly resets selection; no second write or idempotency key before agreement',async t=>{
  let value=response();
  const {posts,choose,submit,radios,click,total,stored}=await fixture(t,{data:()=>value,onReserve:()=>{
   value=response(210000,31000);
   return Response.json({statusCode:409,code:'MARKET_DELIVERY_QUOTE_CHANGED',message:'Сумма изменилась. Выберите доставку заново.'},{status:409});
  }});
  await choose('Тестовый город');await click(submit());
  assert.equal(posts.length,1);assert.ok(radios().every(r=>!r.checked));assert.ok(submit().disabled);
  assert.equal(stored().lines.length,1);assert.equal(stored().requestKey,null);
  assert.doesNotMatch(total(),/Итоговсимуляции/);
  await choose('Тестовый город');assert.match(total(),/Итоговсимуляции2410₽/);
  assert.equal(posts.length,1);
 });
 await t.test('after a lost response, an older API schema error cannot declare the stored reservation absent',async t=>{
  const {posts,choose,submit,click,stored,total}=await fixture(t,{onReserve:posts=>posts.length===1?
   Response.json({message:'Нет ответа от сервера'},{status:503}):
   Response.json({message:['property receivingDestination should not exist','property expectedReceivingTotalMinor should not exist'],
    error:'Bad Request',statusCode:400},{status:400})});
  await choose('Тестовый город');await click(submit());
  const pending=stored();
  assert.ok(pending.requestKey);await click(submit());
  assert.deepEqual(posts,[posts[0],posts[0]]);assert.deepEqual(stored(),pending);
  assert.match(total(),/Моизаказы/);assert.doesNotMatch(total(),/shouldnotexist/);
 });
 await t.test('an unknown response must replay exactly the same quote and request key',async t=>{
  let value=response();
  const {posts,choose,submit,click,stored}=await fixture(t,{data:()=>value,onReserve:()=>{
   value=response(210000,31000);
   return Response.json({message:'Нет ответа от сервера'},{status:503});
  }});
  await choose('Тестовый город');await click(submit());
  assert.equal(stored().lines.length,1);assert.ok(stored().requestKey);
  await click(submit());assert.deepEqual(posts,[posts[0],posts[0]]);
  assert.ok(stored().requestKey);
 });
 await t.test('a confirmed local draft is removed before an uncertain reserve without replacing the in-tab replay key',async t=>{
  const slot='usd:market:draft-v1:buyer';
  const edit={...basket,lines:basket.lines.map(row=>({...row,productId:'example-shirt'}))};
  const {posts,choose,submit,click,stored}=await fixture(t,{cart:edit,onReserve:()=>{
   assert.equal(window.localStorage.getItem(slot),null);
   return Response.json({message:'Нет ответа от сервера'},{status:503});
  }});
  await choose('Тестовый город');
  const save=[...document.querySelectorAll('button')].find(x=>x.textContent==='Сохранить в этом браузере');
  assert.ok(save);
  await click(save);
  const known=JSON.parse(window.localStorage.getItem(slot));
  assert.deepEqual(Object.keys(known).sort(),['expiresAt','items']);
  assert.deepEqual(known.items[0],{productId:'example-shirt',skuId:sku,quantity:1,priceMinor:210000,color:'Красный',size:'L'});
  await click(submit());
  const pending=stored();
  assert.ok(pending.requestKey);
  assert.equal(pending.requestOwner,'buyer');
  assert.equal(window.localStorage.getItem(slot),null);
  assert.equal([...document.querySelectorAll('button')].some(x=>x.textContent==='Сохранить в этом браузере'),false);
  await click(submit());
  assert.deepEqual(posts,[posts[0],posts[0]]);
  assert.deepEqual(stored(),pending);
 });

});
