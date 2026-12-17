import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('a journal headline survives a hidden Garage tab and refits outside ResizeObserver delivery',async t=>{
 const base=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(base,'.journal-title-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/participant/car'});
 let width=310,height=58,notify,disconnected=false,next=0;
 const frames=new Map();
 const scope={window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true,
  requestAnimationFrame:cb=>{frames.set(++next,cb);return next},cancelAnimationFrame:id=>frames.delete(id),
  ResizeObserver:class{constructor(cb){notify=cb}observe(){}disconnect(){disconnected=true}}};
 const originals=new Map(Object.keys(scope).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 Object.assign(globalThis,scope);
 t.after(async()=>{
  dom.window.close();
  for(const [k,d] of originals)if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];
  await rm(scratch,{recursive:true,force:true});
 });
 Object.defineProperties(window.HTMLTextAreaElement.prototype,{
  clientWidth:{get:()=>width},scrollHeight:{get:()=>width?height:0},
 });
 const outfile=path.join(scratch,'composer.mjs');
 await build({entryPoints:[path.join(base,'../src/garage-journal/ArticleComposer.tsx')],bundle:true,format:'esm',platform:'node',jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},
  plugins:[{name:'no-media',setup:b=>{b.onLoad({filter:/ArticleBody\.tsx$/},()=>({contents:'export const JournalPhoto=()=>null'}))}}]});
 const {act,createElement}=await import('react'),{createRoot}=await import('react-dom/client');
 const {ArticleComposer}=await import(pathToFileURL(outfile).href);
 const root=createRoot(document.querySelector('#root'));
 try{
  await act(async()=>root.render(createElement(ArticleComposer,{wrapTitle:true,autoFocus:false,document:{title:'Собираю новый короб',blocks:[{kind:'paragraph',text:''}]}})));
  const field=document.querySelector('.garage-editor-title textarea');
  assert.equal(field.style.height,'58px');
  width=0;notify();
  assert.equal(field.style.height,'58px','the hidden tab must not collapse its title');
  width=240;height=91;notify();notify();
  assert.equal(field.style.height,'58px','layout writes must wait until after resize delivery');
  assert.equal(frames.size,1);
  const [fit]=frames.values();frames.clear();fit();
  assert.equal(field.style.height,'91px');notify();assert.equal(frames.size,0,'height changes alone must not trigger more writes');
  width=420;notify();assert.equal(frames.size,1);
 }finally{await act(async()=>root.unmount())}
 assert.equal(disconnected,true);assert.equal(frames.size,0,'unmount cancels queued resize');
});
