// Build the actual MarketPage fixture in isolation and serve locally with SPA route fallback.
// This does not change the production bundle, mount API routes, or use live data.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join,resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('.');
const work=await mkdtemp(join(resolve(process.env.USD_COMMERCIAL_QA_TMPDIR??root),'.commercial-storefront-qa-'));
const out=join(work,'test','fixtures');await mkdir(out,{recursive:true});
const {build}=createRequire(join(root,'frontend','package.json'))('esbuild');
const mime={'.html':'text/html;charset=utf-8','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
let server;
try{
 await build({entryPoints:[join(root,'frontend/test/fixtures/market-commercial-storefront.tsx')],bundle:true,format:'esm',platform:'browser',target:'es2022',jsx:'automatic',minify:true,external:['/usd/*'],loader:{'.woff2':'file','.woff':'file','.ttf':'file'},outdir:out,define:{'import.meta.env':'{"VITE_API_URL":"https://api.usd-russia.ru"}','process.env.NODE_ENV':'"production"'}});
 await writeFile(join(work,'index.html'),'<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/test/fixtures/market-commercial-storefront.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="/test/fixtures/market-commercial-storefront.js"></script></body></html>');
 const assets=join(root,'frontend','public');
 server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  const route=path==='/market'||path.startsWith('/market/');const directory=path.startsWith('/usd/')?assets:work;
  const file=resolve(directory,route?'index.html':'.'+path);
  if(file!==directory&&!file.startsWith(directory+sep))return res.writeHead(403).end();
  try{const body=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream','Cache-Control':'no-store'}).end(body);}catch{res.writeHead(404).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 const processResult=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['scripts/market-commercial-storefront-browser-qa.mjs'],{cwd:root,env:{...process.env,USD_COMMERCIAL_STOREFRONT_FIXTURE_URL:url},stdio:'inherit'});child.on('error',reject);child.on('exit',(code,signal)=>resolve({code,signal}));});
 assert.equal(processResult.signal,null);assert.equal(processResult.code,0);
}finally{
 if(server)await new Promise(resolve=>server.close(resolve));
 await rm(work,{recursive:true,force:true});
}
