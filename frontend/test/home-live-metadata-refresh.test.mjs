import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
const React=require('react'),ts=require('typescript'),{JSDOM}=require('jsdom');
const source=readFileSync(new URL('../src/public/use-home-live-phase.ts',import.meta.url),'utf8');
const mod={exports:{}};
const output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS},reportDiagnostics:true});
assert.equal(output.diagnostics.length,0);
new Function('require','exports','module',output.outputText)(name=>name==='react'?React:{},mod.exports,mod);
const {useHomeLiveMetadataRefresh,HOME_LIVE_METADATA_REFRESH_MS}=mod.exports;

test('phase authority refresh is foreground-only when idle and bounded during live window',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{pretendToBeVisual:true,url:'https://test.invalid/'});
 const originals=new Map();const set=(key,value)=>{originals.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value})};
 for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,IS_REACT_ACT_ENVIRONMENT:true}))set(key,value);
 const {createRoot}=require('react-dom/client');const root=createRoot(document.querySelector('#root'));
 let now=1000,hidden=false,online=true,settingsReads=0,stagesReads=0,pending=false,serial=0;
 const realNow=Date.now;Date.now=()=>now;
 Object.defineProperty(document,'hidden',{get:()=>hidden});Object.defineProperty(navigator,'onLine',{get:()=>online});
 const intervals=new Map();window.setInterval=(callback,ms)=>{intervals.set(++serial,{callback,ms});return serial;};window.clearInterval=id=>intervals.delete(id);
 function Probe({enabled,live}){useHomeLiveMetadataRefresh(enabled,live,{loading:pending,retry:()=>settingsReads++},{loading:false,retry:()=>stagesReads++});return null;}
 const render=async(enabled,live)=>React.act(async()=>root.render(React.createElement(Probe,{enabled,live})));
 const focus=()=>window.dispatchEvent(new window.Event('focus'));
 try {
  await render(true,false);assert.equal(intervals.size,0,'archive must never poll metadata');
  focus();document.dispatchEvent(new window.Event('visibilitychange'));assert.deepEqual([settingsReads,stagesReads],[1,1],'coalesces paired foreground events');
  await render(true,true);assert.equal(intervals.size,1);const liveTimer=[...intervals.values()][0];assert.equal(liveTimer.ms,60_000);assert.equal(liveTimer.ms,HOME_LIVE_METADATA_REFRESH_MS);
  now+=60_000;liveTimer.callback();assert.deepEqual([settingsReads,stagesReads],[2,2],'publication/status/selection authority refreshes during a mounted live window');
  hidden=true;now+=60_000;liveTimer.callback();assert.deepEqual([settingsReads,stagesReads],[2,2]);hidden=false;online=false;liveTimer.callback();assert.deepEqual([settingsReads,stagesReads],[2,2]);
  online=true;pending=true;await render(true,true);liveTimer.callback();assert.deepEqual([settingsReads,stagesReads],[2,3],'do not replace in-flight reads');
  await render(true,false);assert.equal(intervals.size,0,'completion removes periodic metadata work');
  now+=60_000;pending=false;await render(true,false);focus();assert.deepEqual([settingsReads,stagesReads],[3,4]);
  await render(false,false);now+=60_000;focus();assert.deepEqual([settingsReads,stagesReads],[3,4],'non-home routes do not refresh this metadata');
 }finally{await React.act(async()=>root.unmount());Date.now=realNow;dom.window.close();for(const [key,value] of originals)value?Object.defineProperty(globalThis,key,value):delete globalThis[key];}
});
