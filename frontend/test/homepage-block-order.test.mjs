import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import React from 'react';
import {renderToPipeableStream} from 'react-dom/server';
import {Writable} from 'node:stream';
import {MemoryRouter} from 'react-router-dom';

test('each CMS homepage dashboard and bottom block has its own order and visibility',async()=>{
 const base=path.dirname(fileURLToPath(import.meta.url));
 const scratch=await mkdtemp(path.join(base,'.homepage-block-order-'));
 try{
  const outfile=path.join(scratch,'home.mjs');
  await build({stdin:{contents:"export {default} from './src/public/PremiumHome'",resolveDir:path.join(base,'..'),loader:'tsx'},bundle:true,platform:'node',format:'esm',jsx:'automatic',packages:'external',loader:{'.css':'empty'},outfile});
  const {default:Home}=await import(pathToFileURL(outfile).href);
  const render=(blocks,results=[],partners=[])=>new Promise((resolve,reject)=>{
  const chunks=[];
  const stream=renderToPipeableStream(React.createElement(MemoryRouter,null,React.createElement(Home,{
   settings:{homepage:{blocks,valuesCards:[]},partners,news:[]},
   stages:[],results,records:[],participants:[],liveResults:[],loading:false,
  })),{onAllReady(){stream.pipe(new Writable({
   write(chunk,_enc,callback){chunks.push(Buffer.from(chunk));callback()},
   final(callback){resolve(Buffer.concat(chunks).toString('utf8'));callback()},
  }))},onError:reject,onShellError:reject});
 });
  const ids=['documents','records','teams','community','latest-results','live-results','live-stream'];
  const blocks=ids.map(id=>({id,enabled:true}));
  const html=await render(blocks);
  for(const [index,id] of ids.entries()){
   assert.match(html,new RegExp('data-home-block="'+id+'" style="order:'+index+'"'),id+' must have its own CSS order');
  }
  assert.equal((html.match(/data-home-block=/g)??[]).length,ids.length,'every block must be independently rendered');
  const hidden=await render(blocks.map(item=>item.id==='records'?{...item,enabled:false}:item));
  assert.doesNotMatch(hidden,/data-home-block="records"/,'CMS hidden records must not leave a blank card');
  assert.match(hidden,/data-home-block="teams" style="order:2"/,'hiding records must not remove the team block');
  const winners=Array.from({length:6},(_,index)=>({id:'winner-'+index,place:1,value:150+index,participant:{id:'p'+index,firstName:'Тест',lastName:'Участник'},registrationClass:{class:{id:'class-'+index,name:'Class '+index,direction:{name:index<3?'SPL':index<5?'BFSPL':'BDW'},unit:'DB'}},car:{brand:'Lada',model:'Vesta'}}));
  const winnersHtml=await render(blocks,winners);
  assert.equal((winnersHtml.match(/class="usd-score-row"/g)??[]).length,6,'all six selected winners must appear on the homepage');
  const withPartners=[...blocks,{id:'partners',enabled:true}];
  const draftOnly=await render(withPartners,[],[{id:'draft',name:'Draft partner',isActive:true,isPublished:false}]);
  assert.doesNotMatch(draftOnly,/u-home-partners/,'unpublished partners must not create an empty homepage section');
  const published=await render(withPartners,[],[{id:'published',name:'Published partner',isActive:true,isPublished:true,tier:'GENERAL'}]);
  assert.match(published,/u-home-partners/);
  assert.match(published,/Published partner/);
  const swapped=await render([...blocks].reverse());
  assert.match(swapped,/data-home-block="latest-results" style="order:2"/,'reversing the seven blocks puts latest-results at index two');
  assert.match(swapped,/data-home-block="documents" style="order:6"/);
 }finally{await rm(scratch,{recursive:true,force:true})}
});
