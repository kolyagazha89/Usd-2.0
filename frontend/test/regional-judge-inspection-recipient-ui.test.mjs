import test from 'node:test';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
test('actual regional calendar judge workspace verifies separate capability, sticker, explicit decision, receipt and denial',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(base,'.regional-inspection-recipient-'));
 const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'https://usd.test/participant/regional-calendar',pretendToBeVisual:true});
 const originals=new Map();const initial={window:dom.window,document:dom.window.document,location:dom.window.location,history:dom.window.history,sessionStorage:dom.window.sessionStorage,HTMLElement:dom.window.HTMLElement,HTMLInputElement:dom.window.HTMLInputElement,HTMLTextAreaElement:dom.window.HTMLTextAreaElement,Event:dom.window.Event,IS_REACT_ACT_ENVIRONMENT:true,requestAnimationFrame:fn=>setTimeout(fn,0),cancelAnimationFrame:clearTimeout};
 try{
  for(const [key,value] of Object.entries(initial)){originals.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value})}
  const out=path.join(scratch,'inspection.mjs');
  await build({entryPoints:[path.join(base,'fixtures/regional-judge-inspection-recipient-ui.tsx')],bundle:true,format:'esm',platform:'node',jsx:'automatic',outfile:out,packages:'external',loader:{'.css':'empty'},define:{'import.meta.env':JSON.stringify({VITE_USD_REGIONAL_STAFF_ACTIVE_READ_RELEASE:'active-readonly-v1',VITE_USD_REGIONAL_JUDGE_INSPECTION_CREATE_RELEASE:'vehicle-inspection-create-v1'})},plugins:[{name:'mock-regional-api',setup(b){b.onLoad({filter:/[\\/]api\.ts$/},()=>({loader:'ts',contents:"export const apiGet=p=>globalThis.__inspectionRecipientRequest('GET',p);export const apiPostOnce=(p,b)=>globalThis.__inspectionRecipientRequest('POST',p,b);"}))}}]});
  const fixture=await import(pathToFileURL(out).href);await fixture.runInspectionRecipient();
 }finally{for(const [key,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}dom.window.close();await rm(scratch,{recursive:true,force:true})}
});
