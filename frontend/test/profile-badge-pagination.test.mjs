import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('badge reads recheck every visible profile on append, discard obsolete snapshots and stay within the server limit',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(base,'.badge-pagination-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/participants',pretendToBeVisual:true});
 const prior=new Map();let root;
 try{
  for(const [key,value] of Object.entries({window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true})){
   prior.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  const outfile=path.join(scratch,'hook.mjs');
  await build({stdin:{contents:"export {useProfileBadges} from './src/public/use-sport-highlights';",resolveDir:path.join(base,'..'),loader:'ts'},bundle:true,format:'esm',platform:'node',packages:'external',outfile,plugins:[{name:'synthetic directory',setup(b){
   b.onLoad({filter:/[/\\]api\.ts$/},()=>({loader:'ts',contents:"export const apiGet=(path)=>globalThis.__usdBadgeRead(path);"}));
  }}]});
  const React=await import('react'),{createRoot}=await import('react-dom/client'),{useProfileBadges}=await import(pathToFileURL(outfile).href);
  const calls=[],pending=[];let withdrawn=new Set(),hold=false,fail=false;
  const badgesFor=ids=>ids.filter(id=>!withdrawn.has(id)).map(id=>({id,kind:'STAGE_WINNER'}));
  globalThis.__usdBadgeRead=async p=>{
   const ids=new URLSearchParams(p.split('?')[1]).get('people').split(',');calls.push(ids);
   if(hold)return new Promise(resolve=>pending.push({ids,resolve}));
   if(fail){fail=false;throw new Error('temporary');}
   return badgesFor(ids);
  };
  function Harness({ids}){const data=useProfileBadges(ids);return React.createElement('output',null,[...data.keys()].join(','));}
  root=createRoot(document.getElementById('root'));
  const render=async ids=>React.act(async()=>{root.render(React.createElement(Harness,{ids}));});
  const dispatch=async type=>React.act(async()=>window.dispatchEvent(new window.Event(type)));
  const all=Array.from({length:96},(_,i)=>'p'+i),out=()=>document.querySelector('output').textContent.split(',').filter(Boolean);

  for(let n=1;n<=4;n++){
   const visible=all.slice(0,n*24);
   if(n===2)withdrawn.add('p0');
   await render([...visible,visible.at(-1)]);
   assert.equal(calls.length,n*(n+1)/2,'fresh full coverage on every append');
   assert.deepEqual(out(),visible.filter(id=>!withdrawn.has(id)));
  }
  assert(calls.every(ids=>ids.length<=24&&new Set(ids).size===ids.length),'at most 24 unique IDs per request');

  // Do not display an old result while new pages are pending, even for the same
  // ID; the server may have withdrawn that person's publication consent.
  await render(['old']);hold=true;await render(['old','next']);
  assert.deepEqual(out(),[]);
  const older=pending.shift();
  hold=false;withdrawn.add('old');
  await dispatch('usd:auth-context-changed');
  assert.deepEqual(out(),['next']);
  await React.act(async()=>older.resolve([{id:'old',kind:'STAGE_WINNER'}]));
  assert.deepEqual(out(),['next'],'obsolete pre-revocation result is ignored');

  fail=true;await render(['retry']);assert.deepEqual(out(),[]);
  await render(['retry','another']);assert.deepEqual(out(),['retry','another']);

  const count=calls.length;
  await render([]);assert.deepEqual(out(),[]);assert.equal(calls.length,count);
  hold=true;await render(['retry','another']);assert.deepEqual(out(),[],'reenabling a selection never resurrects its old badges');
  const late=pending.shift();await render([]);hold=false;
  await React.act(async()=>late.resolve(badgesFor(late.ids)));assert.deepEqual(out(),[]);
  await render(['active']);assert.deepEqual(out(),['active']);
 }finally{
  if(root){const React=await import('react');await React.act(async()=>root.unmount())}
  delete globalThis.__usdBadgeRead;
  for(const [key,descriptor] of prior){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}
  dom.window.close();await rm(scratch,{recursive:true,force:true});
 }
});
