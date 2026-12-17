import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

test('Market settings distinguish a saved stage from basket availability without rewriting the selection',async t=>{
 const base=fileURLToPath(new URL('.',import.meta.url));
 const scratch=await mkdtemp(join(base,'.market-readiness-'));
 const outfile=join(scratch,'settings.mjs');
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/admin/market?tab=settings'});
 const globals={window:dom.window,document:dom.window.document,sessionStorage:dom.window.sessionStorage,
  location:dom.window.location,fetch:undefined,IS_REACT_ACT_ENVIRONMENT:true};
 const saved=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 Object.assign(globalThis,globals);
 t.after(async()=>{
  dom.window.close();
  for(const [key,descriptor] of saved)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
  await rm(scratch,{recursive:true,force:true});
 });
 await build({entryPoints:[join(base,'../src/market/MarketEventPickupSettings.tsx')],bundle:true,format:'esm',platform:'node',
  jsx:'automatic',outfile,packages:'external',define:{'import.meta.env':'{"VITE_API_URL":"https://api.usd.test"}'}});
 const {act,createElement}=await import('react');
 const {createRoot}=await import('react-dom/client');
 const {default:Settings}=await import(pathToFileURL(outfile).href);
 const initial={stageId:'other',warehouseId:'wh'};
 const options={
  stages:[{id:'other',name:'Открытие',date:'2097-01-03',sandboxEligible:false},{id:'final',name:'Финал',date:'2097-03-10',sandboxEligible:true}],
  warehouses:[{id:'wh',name:'Точка выдачи'}],
 };
 const fixture=async(t,data=options,props={})=>{
  const root=createRoot(document.querySelector('#root'));
  t.after(async()=>act(async()=>root.unmount()));
  const changes=[],reads=[];
  globalThis.fetch=async (url,init)=>{
   reads.push([url,init.method??'GET']);
   return Response.json(data);
  };
  const render=async changesToProps=>act(async()=>root.render(createElement(Settings,{
   value:initial,savedPickup:initial,marketEnabled:true,paused:false,onChange:value=>changes.push(value),...props,...changesToProps,
  })));
  await render();
  assert.deepEqual(reads,[['https://api.usd.test/market/admin/event-pickup-options','GET']]);
  assert.deepEqual(changes,[]);
  assert.doesNotMatch(document.querySelector('fieldset').textContent,/Включено|USD_MARKET/);
  const [stage,warehouse]=document.querySelectorAll('select');
  return {stage,warehouse,changes,render,status:()=>document.querySelector('[role=status]')?.textContent??''};
 };
 await t.test('changing stages is explicit; no status-only fields leak into a save',async t=>{
  const {stage,warehouse,status,changes,render}=await fixture(t);
  assert.match(status(),/не появится/);assert.match(status(),/Финал/);
  assert.equal(stage.value,'other');assert.equal(warehouse.value,'wh');
  await act(async()=>{stage.value='final';stage.dispatchEvent(new window.Event('change',{bubbles:true}))});
  assert.deepEqual(changes,[{stageId:'final',warehouseId:'wh'}]);
  await render({value:changes[0]});
  assert.match(status(),/тестовой выдачи/);assert.match(status(),/все товары/i);
  assert.doesNotMatch(status(),/Включено|не появится/);
 });
 for(const flag of [undefined,null,'true']){
  await t.test('old or unknown eligibility: '+String(flag),async t=>{
   const data={...options,stages:[{...options.stages[0],sandboxEligible:flag}]};
   const {stage,warehouse,status}=await fixture(t,data);
   assert.match(status(),/не проверена/);assert.doesNotMatch(status(),/не появится|подходит|ошибка/i);
   assert.equal(stage.value,'other');assert.equal(warehouse.value,'wh');
  });
 }
 await t.test('paused or disabled storefront never promises the buyer a matching event',async t=>{
  const {status,render}=await fixture(t,options,{value:{stageId:'final',warehouseId:'wh'},paused:true});
  assert.match(status(),/паузе/);
  await render({paused:false,marketEnabled:false});
  assert.match(status(),/USD Market отключён/);assert.doesNotMatch(status(),/подходит/);
  await render({paused:false,marketEnabled:undefined});assert.match(status(),/не проверена/);
  await render({paused:undefined,marketEnabled:true});assert.match(status(),/не проверена/);
 });
 await t.test('unlisted persisted references remain selectable; no inference from a truncated stage list',async t=>{
  const {stage,warehouse,status}=await fixture(t,{stages:[],warehouses:[]});
  assert.equal(stage.value,'other');assert.equal(warehouse.value,'wh');
  assert.match(status(),/нет в списке/);
  assert.doesNotMatch(status(),/отменён|удалён|подходит/);
 });
 await t.test('new setup with no options explains the prerequisites without suggesting an impossible action',async t=>{
  const {status,changes}=await fixture(t,{stages:[],warehouses:[]},{value:{stageId:'',warehouseId:''},savedPickup:null});
  assert.match(status(),/опубликованный этап и активная точка/);
  assert.deepEqual(changes,[]);
 });
 await t.test('no eligible desk or incomplete pair is not a successful test configuration',async t=>{
  const {status,render}=await fixture(t,{...options,stages:[options.stages[0]]});
  assert.match(status(),/тестовая выдача недоступна/i);
  await render({value:{stageId:'other',warehouseId:''}});assert.match(status(),/Выберите/);
 });
 await t.test('an unsaved off/on switch can recover the original pair',async t=>{
  const {changes,render}=await fixture(t);
  const toggle=document.querySelector('input[type=checkbox]');
  await act(async()=>toggle.click());assert.deepEqual(changes,[null]);
  await render({value:null});
  await act(async()=>toggle.click());assert.deepEqual(changes,[null,initial]);
 });
});
