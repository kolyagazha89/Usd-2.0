import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('print batch survives new catalogue pages and follows focused SKU without remounting',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(base,'.print-labels-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/admin/market?tab=labels'}),previous=new Map();
 let root,act;
 try{
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true})){
   previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
   Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  let prints=0;dom.window.print=()=>prints++;
  const outfile=path.join(scratch,'labels.mjs');
  await build({entryPoints:[path.join(base,'../src/market/MarketLabels.tsx')],bundle:true,platform:'node',format:'esm',jsx:'automatic',packages:'external',loader:{'.css':'empty'},outfile});
  const {default:Labels}=await import(pathToFileURL(outfile).href),React=await import('react'),{createRoot}=await import('react-dom/client');
  act=React.act;
  root=createRoot(document.getElementById('root'));
  const mock=(id,code,title)=>({title,sku:{id,code,variant:id.toUpperCase(),barcode:null}});
  const m=mock('m','SHIRT-M','Футболка'),l=mock('l','SHIRT-L','Футболка'),s=mock('s','CAP-S','Кепка');
  const render=async(variants,initialSku,loading=false)=>act(async()=>root.render(React.createElement(Labels,{variants,initialSku,loading})));
  const select=()=>document.querySelector('select');
  const btn=(name)=>[...document.querySelectorAll('button')].find(b=>b.textContent===name);
  const stack=()=>[...document.querySelectorAll('.market-print-paper article code')].map(code=>code.textContent);
  const click=(name)=>act(async()=>btn(name).click());

  await render([m],'m');assert.equal(select().value,'m');await click('Добавить ещё вариант');
  assert.deepEqual(stack(),['SHIRT-M']);
  await render([],'l',true);assert.ok(select().disabled);assert.ok(btn('Печать этикеток').disabled);
  await click('Печать этикеток');assert.equal(prints,0);
  await render([l],'l');assert.equal(select().value,'l');assert.deepEqual(stack(),['SHIRT-M','SHIRT-L']);
  await click('Добавить ещё вариант');
  await render([s],'s');assert.equal(select().value,'s');assert.deepEqual(stack(),['SHIRT-M','SHIRT-L','CAP-S']);

  // Keep the intended selection through transient absence, but discard it once a different page settles.
  await render([],'s',true);assert.ok(select().disabled);await render([s],'s');assert.equal(select().value,'s');
  await render([],'s',true);await render([l],'s');assert.equal(select().value,'');assert.deepEqual(stack(),['SHIRT-M','SHIRT-L']);
  await click('Печать этикеток');assert.equal(prints,1);
  // A loaded SKU replaces its snapshot, including after leaving the updated page.
  await render([{...m,title:'Переименованная футболка'}],'s');
  assert.match(document.querySelector('.market-print-queue').textContent,/Переименованная футболка/);
  await render([],'s',true);await render([],'s');
  assert.match(document.querySelector('.market-print-queue').textContent,/Переименованная футболка/);
  assert.deepEqual(stack(),['SHIRT-M','SHIRT-L']);await click('Печать этикеток');assert.equal(prints,2);
 }finally{
  if(root)await act(async()=>root.unmount());
  dom.window.close();
  for(const [key,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}
  await rm(scratch,{recursive:true,force:true});
 }
});
