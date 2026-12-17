import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

const quote=(method,locationLabel,eventId=null,destination=null,feeMinor=0)=>({
 method,locationLabel,warehouseId:'point',eventId,destination,goodsMinor:210000,feeMinor,totalMinor:210000+feeMinor,currency:'RUB',
});
const pickup=quote('PICKUP','Тестовая точка');
const event=quote('EVENT','Финал','selected-stage');
const city=quote('COURIER','Тестовый город',null,'DEMO_CITY',29000);
const region=quote('COURIER','Тестовый регион',null,'DEMO_REGION',49000);
const all=[pickup,event,city,region];
const form=()=>document.querySelector('form');
const submit=()=>form().querySelector('button[type="submit"]');
const radios=()=>[...document.querySelectorAll('input[type="radio"]')];
const terms=()=>document.querySelector('input[type="checkbox"]');

test('Market keeps the basket method in the held-order simulator, without assuming a destination or another stage',async t=>{
 const base=fileURLToPath(new URL('.',import.meta.url));
 const scratch=await mkdtemp(join(base,'.market-checkout-'));
 const outfile=join(scratch,'checkout.mjs');
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/market/orders/held'});
 const globals={window:dom.window,document:dom.window.document,sessionStorage:dom.window.sessionStorage,
  location:dom.window.location,fetch:undefined,IS_REACT_ACT_ENVIRONMENT:true};
 const saved=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 Object.assign(globalThis,globals);
 t.after(async()=>{
  dom.window.close();
  for(const [key,descriptor] of saved)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
  await rm(scratch,{recursive:true,force:true});
 });
 await build({entryPoints:[join(base,'../src/market/MarketSandboxCheckout.tsx')],bundle:true,format:'esm',platform:'node',
  jsx:'automatic',outfile,packages:'external',define:{'import.meta.env':'{"VITE_API_URL":"https://api.usd.test"}'}});
 const {act,createElement}=await import('react');
 const {createRoot}=await import('react-dom/client');
 const {MarketSandboxCheckout}=await import(pathToFileURL(outfile).href);
 const fixture=async(t,order,{options=all,plan=null,enabled=true}={})=>{
  const root=createRoot(document.querySelector('#root'));
  t.after(async()=>act(async()=>root.unmount()));
  const posted=[];
  globalThis.fetch=async (url,init)=>{
   const api='https://api.usd.test/market/sandbox/orders/held';
   if((init.method??'GET')==='GET'&&url===api)return Response.json({state:'HELD',enabled,options,plan});
   if(init.method!=='POST'||url!==api+'/plan')throw Error('unexpected write or origin');
   const body=JSON.parse(init.body);posted.push(body);
   const match=options.find(q=>q.method===body.method&&q.eventId===(body.expectedEventId??null)&&q.destination===(body.destination??null));
   assert.ok(match);
   return Response.json({...match,id:'saved',version:1});
  };
  await act(async()=>root.render(createElement(MarketSandboxCheckout,{
   order:{id:'held',state:'HELD',warehouse:{id:'point'},...order},onApproved:()=>assert.fail('never auto-pay'),
  })));
  assert.ok(!document.querySelector('select'),'intended method is not another dropdown');
  assert.deepEqual(posted,[],'no automatic write');
  return posted;
 };
 for(const saved of [pickup,event]){
  await t.test(saved.method+': no second method choice; exact quote still requires confirmation',async t=>{
   const posted=await fixture(t,{receivingMethod:saved.method,receivingStageId:saved.eventId});
   assert.equal(radios().length,0);
   assert.ok(form().textContent.includes(saved.locationLabel));
   assert.equal(submit().disabled,false);assert.ok(!terms());
   await act(async()=>submit().click());
   assert.deepEqual(posted,[{method:saved.method,expectedTotalMinor:210000,...(saved.eventId?{expectedEventId:saved.eventId}:{})}]);
   assert.equal(terms().checked,false);
  });
 }
 await t.test('courier: choose only the missing destination; preserve fee and refuse to auto-select',async t=>{
  const posted=await fixture(t,{receivingMethod:'COURIER'});
  assert.equal(radios().length,2);assert.ok(radios().every(x=>!x.checked));
  assert.equal(submit().disabled,true);assert.doesNotMatch(form().textContent,/Самовывоз|Финал/);
  const target=radios().find(x=>x.labels[0].textContent.includes('Тестовый регион'));
  assert.ok(target);await act(async()=>target.click());
  assert.equal(submit().disabled,false);assert.match(form().textContent.replace(/\s/g,''),/2590₽/);
  await act(async()=>submit().click());
  assert.deepEqual(posted,[{method:'COURIER',destination:'DEMO_REGION',expectedTotalMinor:259000}]);
  assert.equal(terms().checked,false);
 });
 await t.test('confirmed destination survives reload without pre-confirming the simulation',async t=>{
  await fixture(t,{receivingMethod:'COURIER'},{plan:{...city,id:'saved',version:2}});
  assert.ok(document.body.textContent.includes(city.locationLabel));
  assert.equal(terms().checked,false);
  assert.equal(radios().length,0);
  const edit=[...document.querySelectorAll('button')].find(x=>x.textContent==='Изменить направление');
  assert.ok(edit);await act(async()=>edit.click());
  assert.equal(radios().length,2);
  assert.ok(radios().every(x=>!x.checked||x.labels[0].textContent.includes(city.locationLabel)));
  assert.ok(!terms(),'changing a saved destination does not by itself approve the simulation');
  const stay=[...document.querySelectorAll('button')].find(x=>x.textContent==='Оставить направление');
  assert.ok(stay);await act(async()=>stay.click());assert.equal(radios().length,0);
  assert.equal(terms().checked,false);
 });
 for(const [label,order,options,plan] of [
  ['withdrawn event with replacement',{receivingMethod:'EVENT',receivingStageId:'gone'},all,null],
  ['withdrawn courier',{receivingMethod:'COURIER'},[pickup],null],
  ['unavailable saved destination',{receivingMethod:'COURIER'},[pickup,region],city],
  ['malformed legacy pair',{receivingNeedsReview:true},all,pickup],
  ['legacy order without intent',{},all,null],
 ]){
  await t.test(label+': only an explicit correction can continue',async t=>{
   const posted=await fixture(t,order,{options,plan:plan?{...plan,id:'old',version:1}:null});
   assert.ok(radios().length>0);assert.ok(radios().every(x=>!x.checked));
   assert.equal(submit().disabled,true);assert.ok(!terms());
   await act(async()=>radios().find(x=>x.labels[0].textContent.includes('Самовывоз')).click());
   assert.equal(submit().disabled,false);assert.deepEqual(posted,[]);
   await act(async()=>submit().click());
   assert.deepEqual(posted,[{method:'PICKUP',expectedTotalMinor:210000}]);
  });
 }
 await t.test('storefront pause: no controls or writes',async t=>{
  await fixture(t,{receivingMethod:'PICKUP'},{enabled:false});
  assert.ok(!form());assert.ok(!terms());
 });
});
