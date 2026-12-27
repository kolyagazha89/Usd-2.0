import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('cancelling stock writeoff confirmation returns focus to the remounted review button',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(base,'.writeoff-focus-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/admin/market'}),originals=new Map();
 let posts=0;
 try{
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,sessionStorage:dom.window.sessionStorage,IS_REACT_ACT_ENVIRONMENT:true,__writeoffPost:()=>{posts++}})){
   originals.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  const outfile=path.join(scratch,'writeoff.mjs');
  await build({entryPoints:[path.join(base,'../src/market/MarketWriteoffs.tsx')],bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},plugins:[{name:'writeoff-fixture',setup(b){
   b.onLoad({filter:/[\\/]api\.ts$/},()=>({loader:'ts',contents:'export const apiGet=async()=>({});export const apiPost=async()=>globalThis.__writeoffPost();'}));
   b.onLoad({filter:/[\\/]use-public-resource\.ts$/},()=>({loader:'ts',contents:"export const usePublicResource=p=>({data:p.includes('/skus?')?{items:[{id:'sku-1',code:'USD-001',title:'Футболка',variant:'Чёрный · M',available:3}]}:{items:[],hasMore:false},retry:()=>{}})"}));
   b.onLoad({filter:/[\\/]market-stock-context\.ts$/},()=>({loader:'ts',contents:'export const useRealStock=()=>true;'}));
   b.onLoad({filter:/[\\/]FormComponents\.tsx$/},()=>({loader:'tsx',contents:'export const SearchableSelect=({options,onChange})=>options.length?<button type="button" onClick={()=>onChange(options[0].id)}>Выбрать SKU</button>:null;'}));
  }}]});
  const {default:MarketWriteoffs}=await import(pathToFileURL(outfile).href);
  const React=await import('react'),{createRoot}=await import('react-dom/client');
  const h=React.createElement,root=createRoot(document.getElementById('root'));
  const button=text=>[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===text);
  const click=target=>React.act(async()=>{assert.ok(target);target.focus();target.click()});
  try{
   await React.act(async()=>root.render(h(MarketWriteoffs,{operatorId:'operator',points:[{id:'warehouse',name:'Склад',isActive:true}],onChange:()=>{}})));
   await click(button('Новое списание'));
   const reason=document.querySelector('input[placeholder^="Например"]');
   await React.act(async()=>{
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(reason,'Повреждение');
    reason.dispatchEvent(new window.Event('input',{bubbles:true}));
   });
   await click(button('Выбрать SKU'));
   assert.ok(document.querySelector('[aria-label="Количество USD-001"]'));
   const review=button('Проверить списание');
   await click(review);
   const cancel=button('Отмена');
   assert.ok(document.activeElement===cancel,'confirmation is initially focused on cancel');
   assert.equal(review.isConnected,false);
   await click(cancel);
   assert.ok(document.activeElement===button('Проверить списание'),'cancel restores focus to the new submit button');
   await click(button('Проверить списание'));
   await React.act(async()=>document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
   assert.ok(document.activeElement===button('Проверить списание'),'Escape also restores focus');
   assert.equal(reason.value,'Повреждение');
   assert.equal(posts,0);
  }finally{await React.act(async()=>root.unmount())}
 }finally{
  dom.window.close();
  for(const [key,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}
  await rm(scratch,{recursive:true,force:true});
 }
});
