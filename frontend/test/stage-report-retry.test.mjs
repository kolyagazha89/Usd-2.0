import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('stage report retries a failed stage list and selects a recovered stage',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(base,'.stage-report-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/admin/stage-report'}),originals=new Map();
 let listCalls=0,navigation=[];
 try{
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true,__stageReportApi:async endpoint=>{
   assert.equal(endpoint,'/stages');
   if(++listCalls===1)throw new Error('Временно недоступно');
   return [{id:'finished',name:'Финал',stageNumber:1,status:'COMPLETED'}];
  }})){
   originals.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  const outfile=path.join(scratch,'report.mjs');
  await build({entryPoints:[path.join(base,'../src/admin/StageReportPage.tsx')],bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},plugins:[{name:'mock-api',setup(b){
   b.onLoad({filter:/[\\/]api\.ts$/},()=>({loader:'ts',contents:'export const apiGet=p=>globalThis.__stageReportApi(p);export const listData=x=>x;'}));
  }}]});
  const {default:StageReportPage}=await import(pathToFileURL(outfile).href);
  const React=await import('react'),{createRoot}=await import('react-dom/client');
  const h=React.createElement,root=createRoot(document.getElementById('root'));
  try{
   await React.act(async()=>root.render(h(StageReportPage,{
    path:'/admin/stage-report',go:url=>navigation.push(url),PageFrame:({action,children})=>h('main',null,action,children),
    LoadingPage:()=>h('p',null,'Загрузка'),Empty:({text})=>h('p',null,text),
    ErrorPanel:({message,retry})=>h('div',{role:'alert'},message,h('button',{onClick:retry},'Повторить'))
   })));
   assert.match(document.querySelector('[role=alert]').textContent,/Временно недоступно/);
   await React.act(async()=>document.querySelector('[role=alert] button').click());
   assert.equal(listCalls,2);
   assert.equal(document.querySelector('[role=alert]'),null);
   assert.match(document.querySelector('#usd-report-stage-select').textContent,/Финал/);
   assert.deepEqual(navigation,['/admin/stage-report?stageId=finished']);
  }finally{await React.act(async()=>root.unmount())}
 }finally{
  dom.window.close();
  for(const [key,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}
  await rm(scratch,{recursive:true,force:true});
 }
});
