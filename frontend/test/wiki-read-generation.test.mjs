import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

test('Wiki read cannot revive a previous public snapshot after A→B→A while B is pending',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(base,'.wiki-read-generation-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/news?feed=wiki'});
 const globals={window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true};
 const saved=Object.fromEntries(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));Object.assign(globalThis,globals);
 try{
  const outfile=path.join(scratch,'fixture.mjs');
  await build({stdin:{resolveDir:base,loader:'tsx',contents:`import {createRoot} from 'react-dom/client';import {act} from 'react';import {useWikiRead} from '../src/wiki/use-wiki-read';import {respond,pending} from '../src/api';
  const root=createRoot(document.getElementById('root'));function Test({path}){const r=useWikiRead(path);return <p>{r.loading?'loading':r.failed?'failed':r.data?.value??'empty'}</p>};
  export async function render(path){await act(async()=>root.render(<Test path={path}/>))};export async function resolve(path,value){await act(async()=>respond(path,value))};export async function remove(){await act(async()=>root.unmount())};export {pending};`},bundle:true,format:'esm',platform:'node',jsx:'automatic',outfile,packages:'external',plugins:[{name:'mock-wiki-read',setup(b){b.onResolve({filter:/[/\\]api$/},()=>({path:'test-api',namespace:'wiki-api'}));b.onLoad({filter:/.*/,namespace:'wiki-api'},()=>({loader:'js',contents:`const requests=[];export const pending=()=>requests.map(r=>r.path);export const apiReadWiki=path=>new Promise((resolve,reject)=>requests.push({path,resolve,reject}));export function respond(path,value){const i=requests.findIndex(r=>r.path===path);const [row]=requests.splice(i,1);value===null?row.reject({status:404}):row.resolve({value})}`}));}}]});
  const fixture=await import(pathToFileURL(outfile).href),a='/wiki/public/a',b='/wiki/public/b';
  await fixture.render(a);await fixture.resolve(a,'public author');assert.equal(document.body.textContent,'public author');
  await fixture.render(b);assert.equal(document.body.textContent,'loading');await fixture.render(a);assert.equal(document.body.textContent,'loading');assert.deepEqual(fixture.pending(),[b,a]);
  await fixture.resolve(b,'old other data');assert.equal(document.body.textContent,'loading');await fixture.resolve(a,null);assert.equal(document.body.textContent,'failed');await fixture.remove();
 }finally{dom.window.close();for(const key of Object.keys(saved))if(saved[key])Object.defineProperty(globalThis,key,saved[key]);else delete globalThis[key];await rm(scratch,{recursive:true,force:true})}
});
