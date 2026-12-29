import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url),R=require('react'),ts=require('typescript'),{JSDOM}=require('jsdom');
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}};
const resourceReads=[],liveReads=[];
function load(file){const src=readFileSync(new URL('../src/public/'+file,import.meta.url),'utf8'),mod={exports:{}};const out=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS},reportDiagnostics:true});assert.equal(out.diagnostics.length,0);new Function('require','exports','module',out.outputText)(name=>name==='react'?R:{apiGet:()=>{const read=deferred();resourceReads.push(read);return read.promise}},mod.exports,mod);return mod.exports;}
const {usePublicResource}=load('use-public-resource.ts'),{usePublicLive}=load('use-public-live.ts');

test('live feed retains same selection only; a failed metadata retry cannot restore authority early',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{pretendToBeVisual:true,url:'https://test.invalid/'}),originals=new Map();
 for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,IS_REACT_ACT_ENVIRONMENT:true})){originals.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value})}
 const {createRoot}=require('react-dom/client');const root=createRoot(document.querySelector('#root'));
 let snapshot;
 function Probe({selection}){
  const metadata=usePublicResource('/metadata');
  const read=R.useCallback(()=>{const request={...deferred(),selection};liveReads.push(request);return request.promise},[selection]);
  const feed=usePublicLive(selection,0,read,true);
  snapshot={metadata,feed};return null;
 }
 const tick=fn=>R.act(async()=>{fn?.();await Promise.resolve()});
 const render=selection=>tick(()=>root.render(R.createElement(Probe,{selection})));
 try{
  await render('A');await tick(()=>resourceReads[0].resolve({stage:'A'}));await tick(()=>liveReads[0].resolve(['A-old']));
  await tick(()=>snapshot.metadata.retry());assert.equal(snapshot.metadata.authorityFailed??snapshot.metadata.failed,false,'routine pending metadata refresh is not a failure');
  await tick(()=>resourceReads[1].reject(Error('503')));assert.equal(snapshot.metadata.authorityFailed??snapshot.metadata.failed,true);
  await tick(()=>snapshot.metadata.retry());assert.equal(snapshot.metadata.loading,true);assert.deepEqual(snapshot.metadata.data,{stage:'A'});
  assert.equal(snapshot.metadata.authorityFailed??snapshot.metadata.failed,true,'retained failed metadata remains non-authoritative until the retry succeeds');
  await tick(()=>resourceReads[2].resolve({stage:'A'}));assert.equal(snapshot.metadata.authorityFailed??snapshot.metadata.failed,false);
  assert.deepEqual(snapshot.feed.data,['A-old']);
  await tick(()=>snapshot.feed.retry());assert.deepEqual(snapshot.feed.data,['A-old'],'ordinary same-scope refresh retains last successful rows');
  await tick(()=>liveReads[1].resolve(['A-old']));
  await render('B');assert.equal(snapshot.feed.data,undefined);assert.equal(snapshot.feed.loading,true);
  await render('A');assert.equal(snapshot.feed.data,undefined,'A→B→A must not revive the first A while second A read is pending');
  assert.equal(snapshot.feed.loading,true);
  await tick(()=>liveReads[2].resolve(['B-late']));assert.equal(snapshot.feed.data,undefined);
  await tick(()=>liveReads[3].resolve(['A-fresh']));assert.deepEqual(snapshot.feed.data,['A-fresh']);
  await render('');assert.equal(snapshot.feed.data,undefined);
  await render('A');assert.equal(snapshot.feed.data,undefined,'disable/re-enable cannot reuse an old feed snapshot');
  await tick(()=>liveReads[4].resolve(['A-reenabled']));assert.deepEqual(snapshot.feed.data,['A-reenabled']);

 }finally{await R.act(async()=>root.unmount());dom.window.close();for(const [key,value] of originals)value?Object.defineProperty(globalThis,key,value):delete globalThis[key];}
});
