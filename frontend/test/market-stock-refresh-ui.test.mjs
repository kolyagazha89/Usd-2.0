import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('stock report and journal refresh the same filters and do not present stale data as fresh',async t=>{
 const base=fileURLToPath(new URL('.',import.meta.url));
 const scratch=await mkdtemp(path.join(base,'.stock-refresh-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/admin/market'});
 const globals={window:dom.window,document:dom.window.document,location:dom.window.location,HTMLElement:dom.window.HTMLElement,
  HTMLInputElement:dom.window.HTMLInputElement,IS_REACT_ACT_ENVIRONMENT:true,__stockRefreshGet:null};
 const previous=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 Object.assign(globalThis,globals);
 let root,act;
 t.after(async()=>{
  if(root&&act)await act(async()=>root.unmount());
  dom.window.close();
  for(const [key,descriptor] of previous)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
  await rm(scratch,{recursive:true,force:true});
 });
 const outfile=path.join(scratch,'stock.mjs');
 await build({stdin:{contents:"export {default as StockReport} from './MarketStockReport'; export {default as StockJournal} from './MarketStockJournal';",resolveDir:path.join(base,'../src/market')},
  bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile,packages:'external',
  plugins:[{name:'stock-refresh-fixture',setup(build){
   build.onLoad({filter:/api\.ts$/},()=>({loader:'ts',contents:'export const apiGet=(...args)=>globalThis.__stockRefreshGet(...args);'}));
   build.onLoad({filter:/market-stock-context\.tsx?$/},()=>({loader:'ts',contents:"export const useStockBase=()=>'/stock'; export const useRealStock=()=>true;"}));
  }}]});
 const {StockReport,StockJournal}=await import(pathToFileURL(outfile).href);
 const React=await import('react');act=React.act;
 const {createRoot}=await import('react-dom/client');root=createRoot(document.querySelector('#root'));
 const calls=[];let balance=5,defer=false,next;
 function fixture(url){
  return url.includes('stock-journal')?{from:'2026-12-01',to:'2026-12-30',items:[{id:'movement',createdAt:'2026-12-30T00:00:00Z',label:'Приход',warehouse:'A',code:'SKU',variant:'M',title:'Товар',reason:'Тест',operator:null,onHandDelta:balance,reservedDelta:0,quarantineDelta:0,onHandAfter:balance,reservedAfter:0}],kinds:[],hasMore:false,simulation:false}:
   {items:[],summary:{onHand:balance,reserved:0,available:balance,quarantine:0,incoming:0,rows:1},hasMore:false,simulation:false};
 }
 globalThis.__stockRefreshGet=url=>{
  calls.push(url);
  assert.ok(!url.includes('/export'),'no export when stale');
  if(defer)return new Promise((resolve,reject)=>{next={resolve,reject,url}});
  return Promise.resolve(fixture(url));
 };
 const submit=async()=>await act(async()=>document.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true})));
 const exportButton=()=>[...document.querySelectorAll('button')].find(el=>/Скачать CSV/.test(el.textContent));
 const current=(journal,n)=>journal?document.body.textContent.includes('на полке '+n):document.querySelector('[aria-label="Итого по фильтрам"]')?.textContent.includes(String(n))??false;
 const assertNoStale=(journal)=>{
  assert.equal(current(journal,5),false,'retained old balance is not displayed');
  assert.ok(!exportButton()||exportButton().disabled,'export unavailable without fresh data');
 };
 for(const [name,Component,journal] of [['report',StockReport,false],['journal',StockJournal,true]]){
  await t.test(name,async()=>{
   calls.length=0;balance=5;defer=false;
   await act(async()=>root.render(React.createElement(Component,{key:name,points:[]})));
   // Journal's first submit adopts the explicit server-returned default dates;
   // subsequent submits use the exact same URL.
   if(journal)await submit();
   assert.equal(current(journal,5),true);
   const before=calls.length,oldUrl=calls.at(-1);
   balance=9;defer=true;next=undefined;
   await submit();
   assert.equal(calls.length,before+1,'same filters trigger one fresh GET');
   assert.equal(calls.at(-1),oldUrl);
   assertNoStale(journal);
   assert.ok(next);
   await act(async()=>next.reject(new Error('synthetic read failure')));
   assert.ok(document.querySelector('[role="alert"]'));
   assertNoStale(journal);
   defer=false;
   await submit();
   assert.equal(calls.length,before+2,'same-filter retry after failure');
   assert.equal(calls.at(-1),oldUrl);
   assert.equal(current(journal,9),true,'fresh server balance shown');
   assert.equal(exportButton().disabled,false);
  });
 }
});
