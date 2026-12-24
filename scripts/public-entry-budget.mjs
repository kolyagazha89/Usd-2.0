import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {routeCssFiles} from './built-route-css.mjs';

const dist=resolve(process.argv[2]??'frontend/dist');
const manifest=JSON.parse(await readFile(resolve(dist,'.vite/manifest.json'),'utf8'));
const css=routeCssFiles(manifest,['index.html']);
const js=new Set();
function entryScripts(key){
 const item=manifest[key];
 if(js.has(item.file))return;
 js.add(item.file);
 for(const dependency of item.imports??[])entryScripts(dependency);
}
entryScripts('index.html');
async function transfer(files){
 const sizes=await Promise.all([...files].map(async file=>gzipSync(await readFile(resolve(dist,file))).length));
 return sizes.reduce((total,size)=>total+size,0);
}
const totals={css:await transfer(css),js:await transfer(js)};
console.log(JSON.stringify({gzipBytes:totals,styles:css,scripts:[...js]},null,2));
assert.ok(css.length,'the homepage ships a blocking stylesheet');
assert.ok(totals.css<=50*1024,'public entry stylesheet graph exceeds 50 KiB gzip');
assert.ok(totals.js<=200*1024,'public entry script graph exceeds 200 KiB gzip');
