import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';

/** Walk the production import graph instead of guessing hashed CSS filenames.
 * Static dependencies precede the importing chunk; dynamic routes are included
 * only when explicitly requested. Duplicate shared CSS is loaded once. */
export function routeCssFiles(manifest, entries) {
 const visited=new Set(),css=new Set();
 const walk=key=>{
  if(visited.has(key))return;
  visited.add(key);
  const chunk=manifest[key];
  if(!chunk)throw new Error('Missing built route: '+key);
  for(const dependency of chunk.imports??[])walk(dependency);
  for(const file of chunk.css??[])css.add(file);
  if(chunk.file?.endsWith('.css'))css.add(chunk.file);
 };
 for(const entry of entries){
  if(manifest[entry]){walk(entry);continue;}
  // Vite can assign a virtual facade to lazy chunks that have multiple
  // importers. Resolve that chunk by its unique emitted name, then walk imports.
  const name=entry.split('/').at(-1).replace(/\.[^.]+$/,'');
  const matches=Object.entries(manifest).filter(([key,chunk])=>
   chunk.name===name||chunk.src===entry||key.endsWith('/'+entry)||
   (chunk.file?.split('/').at(-1).startsWith(name+'-')&&chunk.file.endsWith('.js')));
  if(matches.length!==1)throw new Error('Cannot resolve built route '+entry+'; matches: '+matches.map(([key])=>key).join(', ')+'; entries: '+Object.keys(manifest).join(', '));
  walk(matches[0][0]);
 }
 return [...css];
}
export async function readBuiltRouteCss(entries,dist=resolve('frontend/dist')){
 const root=resolve(dist);
 const manifest=JSON.parse(await readFile(resolve(root,'.vite/manifest.json'),'utf8'));
 const files=routeCssFiles(manifest,entries);
 if(!files.length)throw new Error('No CSS emitted for '+entries.join(', '));
 return (await Promise.all(files.map(file=>{
  const target=resolve(root,file);
  if(!target.startsWith(root+sep))throw new Error('Invalid built asset: '+file);
  return readFile(target,'utf8');
 }))).join('\n');
}
