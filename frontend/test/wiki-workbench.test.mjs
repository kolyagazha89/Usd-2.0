import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('Wiki workbench opens directly, retains ordinary news, and starts an unpublished Wiki draft',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url));
 const scratch=await mkdtemp(path.join(base,'.wiki-workbench-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/admin/news?section=wiki'});
 const values={window:dom.window,document:dom.window.document,File:dom.window.File,scrollTo:()=>{},requestAnimationFrame:fn=>setTimeout(fn,0),cancelAnimationFrame:clearTimeout,IS_REACT_ACT_ENVIRONMENT:true};
 const saved=Object.fromEntries(Object.keys(values).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 Object.assign(globalThis,values);
 dom.window.scrollTo=()=>{};
 try{
  const outfile=path.join(scratch,'workbench.mjs');
  await build({
   stdin:{resolveDir:base,loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {act} from 'react';
    import NewsPage from '../src/admin/NewsPage.tsx';
    export async function render(){
     const root=createRoot(document.getElementById('root'));
     await act(async()=>root.render(<NewsPage PageFrame={({action,children})=><main>{action}{children}</main>}
        PanelTitle={({title})=><h2>{title}</h2>} LoadingPage={()=>null} Empty={({text})=><p>{text}</p>}
        formatDate={value=>value} initialScope="wiki"/>));
     return async()=>act(async()=>root.unmount());
    }
    export async function click(element){await act(async()=>element.click());}`},
   bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},
   plugins:[{name:'mock-wiki-api',setup(b){
    b.onLoad({filter:/[/\\]api\.ts$/},()=>({loader:'ts',contents:`
     export const getSiteSettings=async()=>({settings:{featureControls:{wiki:false},news:[
      {id:'public',title:'Тестовая новость соревнований',isPublished:true},
      {id:'wiki',title:'Тестовая статья об установке',wiki:{topic:'INSTALLATION',author:'Редакция',reviewedOn:'2026-12-14',sources:[]},isPublished:true}
     ]}});
     export const updateSiteSettings=async()=>{throw Error('No writes in this test')};
     export const apiReadWiki=async p=>{throw Error('Unexpected Wiki GET '+p)}; export const uploadWikiContributionPhoto=async()=>{throw Error('No Wiki uploads in this test')}; export const getPrivateWikiContributionPhoto=async()=>{throw Error('No Wiki photo reads in this test')}; export const getPublicWikiContributionPhoto=()=>{throw Error('No public Wiki photo reads in this test')}; export const apiPatch=async()=>{throw Error('No Wiki writes in this test')}; export const apiPost=apiPatch;
     export const getPrivateMediaObjectUrl=async()=>{throw Error('No media reads in this test')}; export const releasePrivateMediaUrl=()=>{}; export const getPublicGaragePhotoUrl=()=>''; export const uploadSiteAsset=async()=>{throw Error('No uploads in this test')};
    `}));
   }}],
  });
  const {render,click}=await import(pathToFileURL(outfile).href);
  const unmount=await render();
  const button=text=>[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===text);
  const body=()=>document.body.textContent;
  assert.match(body(),/Тестовая статья об установке/);
  assert.match(body(),/База знаний скрыта для посетителей/);
  assert.match(body(),/Опубликована · раздел скрыт/);
  assert.doesNotMatch(body(),/Тестовая новость соревнований/);
  await click(button('Создать статью'));
  assert.match(body(),/Новая статья Wiki · черновик/);
  assert.ok(button('Сохранить черновик'));
  assert.equal(document.querySelector('select').value,'wiki');
  await click(button('Новости USD'));
  assert.match(body(),/Тестовая новость соревнований/);
  assert.ok(button('Сохранить черновик'),'switching the list does not discard the editor');
  await unmount();
 }finally{
  dom.window.close();
  for(const key of Object.keys(saved))if(saved[key])Object.defineProperty(globalThis,key,saved[key]);else delete globalThis[key];
  await rm(scratch,{recursive:true,force:true});
 }
});
