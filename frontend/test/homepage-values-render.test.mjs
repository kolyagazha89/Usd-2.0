import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import React from 'react';
import {renderToString} from 'react-dom/server';
import {MemoryRouter} from 'react-router-dom';

test('homepage hides empty CMS values while keeping a direct participation guide',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url));
 const scratch=await mkdtemp(path.join(base,'.homepage-values-'));
 try{
  const outfile=path.join(scratch,'home.mjs');
  await build({stdin:{contents:"export {default} from './src/public/PremiumHome'",resolveDir:path.join(base,'..'),loader:'tsx'},bundle:true,platform:'node',format:'esm',jsx:'automatic',packages:'external',loader:{'.css':'empty'},outfile});
  const {default:Home}=await import(pathToFileURL(outfile).href);
  const render=homepage=>renderToString(React.createElement(MemoryRouter,null,React.createElement(Home,{settings:{homepage},stages:[],results:[],records:[],participants:[],liveResults:[],loading:false})));
  for(const valuesCards of [undefined,[],[{id:'people',enabled:false}], [null]]){
   const html=render({valuesCards});
   assert.doesNotMatch(html,/id="usd-values"/,'empty sections must not leave a blank frame');
   assert.match(html,/href="\/about"/);
  }
  const valuesCards=[{id:'people',enabled:true,heading:'Сообщество',subtitle:'USD',description:'Люди чемпионата',path:'/participants'}];
  const visible=render({valuesCards});
  assert.match(visible,/id="usd-values"/);
  assert.match(visible,/<a class="u-watch-button" href="\/about">Что такое USD<\/a>/,'fallback uses the server-default link label and still leads to the guide');
  assert.match(visible,/Люди чемпионата/);
  assert.match(visible,/href="\/participants"/);
  assert.doesNotMatch(render({valuesCards,blocks:[{id:'values',enabled:false}]}),/id="usd-values"/);
  const customTitle=render({heroTitle:'USD',heroSubtitle:'Тестовый подзаголовок',heroWatchLabel:'О формате и правилах',valuesCards:[]});
  assert.match(customTitle,/<p>Тестовый подзаголовок<\/p>/,'CMS subtitle still overrides the fallback');
  assert.match(customTitle,/<a class="u-watch-button" href="\/about">О формате и правилах<\/a>/,'CMS label still overrides the fallback without changing the guide route');
  assert.match(customTitle,/<h1 class="u-wordmark-title">USD<\/h1>/,'CMS must allow the organizer to set the exact USD brand headline');
  assert.doesNotMatch(customTitle,/Ultimate<br/,'custom hero title must replace the default cinematic heading');
 }finally{await rm(scratch,{recursive:true,force:true})}
});
