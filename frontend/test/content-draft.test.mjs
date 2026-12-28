import test from 'node:test';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
test('content editors preserve news drafts and require saving before test email',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(base,'.compact-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/admin/participants'});
 const keys=['window','document','location','history','sessionStorage','HTMLElement','IS_REACT_ACT_ENVIRONMENT','__released','__photoFail','__auditCalls','requestAnimationFrame','cancelAnimationFrame','__roleWrites','__settingsFail','__settingsMalformed','__newsFail','__holdPartnerSave','__finishPartnerSave'];
 const saved=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 try{
  for(const k of keys.slice(0,6))globalThis[k]=dom.window[k];globalThis.IS_REACT_ACT_ENVIRONMENT=true;globalThis.__released=[];globalThis.__roleWrites=0;globalThis.__auditCalls=[];globalThis.requestAnimationFrame=fn=>{fn();return 0};globalThis.cancelAnimationFrame=()=>{};window.scrollTo=()=>{};
  const outfile=path.join(scratch,'fixture.mjs');
  await build({entryPoints:[path.join(base,'fixtures/content-draft.tsx')],bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},plugins:[{name:'mock-api',setup(b){b.onLoad({filter:/[\\/]api\.ts$/},()=>({loader:'ts',contents:`export const getSiteSettings=async()=>{if(globalThis.__newsFail)throw Error('fixture unavailable');return {settings:{news:[],registration:{}}}};export const apiGet=async p=>{if(p==='/site-settings'){if(globalThis.__settingsFail)throw Error('fixture unavailable');if(globalThis.__settingsMalformed)return {};return {settings:{registration:{}}}}return {items:[],pagination:{total:0,pages:1}}};export const apiReadStudioCatalog=async p=>{throw Error('Unexpected fresh GET '+p)};export const apiReadWiki=async p=>{throw Error('Unexpected Wiki GET '+p)}; export const uploadWikiContributionPhoto=async()=>{throw Error('No Wiki uploads in this test')}; export const getPrivateWikiContributionPhoto=async()=>{throw Error('No Wiki photo reads in this test')}; export const getPublicWikiContributionPhoto=()=>{throw Error('No public Wiki photo reads in this test')};export const apiPost=async()=>({});export const apiPatch=async p=>{throw Error('Unexpected PATCH '+p)};export const updateSiteSettings=async()=>{globalThis.__roleWrites++;if(globalThis.__holdPartnerSave)await new Promise(resolve=>globalThis.__finishPartnerSave=resolve);return {settings:{news:[],partners:[]}}};export const getPrivateMediaObjectUrl=async()=>{throw Error('No media reads in this test')}; export const getMediaUrl=getPrivateMediaObjectUrl; export const getPublicEntityPhotoUrl=()=>{throw Error('No public photo reads in this test')}; export const releasePrivateMediaUrl=()=>{}; export const getPublicGaragePhotoUrl=()=>''; export const uploadSiteAsset=async()=>({});`}))}}]});
  await (await import(pathToFileURL(outfile).href)).run();
 }finally{dom.window.close();for(const [k,v]of saved){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k]}await rm(scratch,{recursive:true,force:true})}
});
