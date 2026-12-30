import test from 'node:test';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
test('regional HOLD UI explicitly records/cancels, always reconciles lost response and never activates',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(base,'.regional-planner-'));
 const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'https://usd.test/admin/users'});
 const originals=new Map();const initial={window:dom.window,document:dom.window.document,location:dom.window.location,history:dom.window.history,sessionStorage:dom.window.sessionStorage,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true,requestAnimationFrame:fn=>setTimeout(fn,0),cancelAnimationFrame:clearTimeout};
 try{
  for(const [key,value] of Object.entries(initial)){originals.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value})}
  const out=path.join(scratch,'planner.mjs');
  await build({entryPoints:[path.join(base,'fixtures/regional-staff-hold-panel.tsx')],bundle:true,format:'esm',platform:'node',jsx:'automatic',outfile:out,packages:'external',loader:{'.css':'empty'},plugins:[{name:'mock-regional-api',setup(b){b.onLoad({filter:/[\\/]api\.ts$/},()=>({loader:'ts',contents:"export const apiGet=p=>globalThis.__regionalRequest('GET',p);export const apiPostOnce=(p,b)=>globalThis.__regionalRequest('POST',p,b);export const apiPutOnce=(p,b)=>globalThis.__regionalRequest('PUT',p,b);"}))}}]});
  await (await import(pathToFileURL(out).href)).runRegionalHold();
 }finally{for(const [key,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}dom.window.close();await rm(scratch,{recursive:true,force:true})}
});
