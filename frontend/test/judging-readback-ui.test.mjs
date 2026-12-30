import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('judging editors keep uncertain measurements until a read, not a second write',async t=>{
 const base=fileURLToPath(new URL('.',import.meta.url));
 const scratch=await mkdtemp(path.join(base,'.judging-readback-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/admin/results'});
 const globals={window:dom.window,document:dom.window.document,location:dom.window.location,HTMLElement:dom.window.HTMLElement,
  HTMLInputElement:dom.window.HTMLInputElement,IS_REACT_ACT_ENVIRONMENT:true,__judgingPost:null};
 const previous=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 t.after(async()=>{
  dom.window.close();
  for(const [key,descriptor] of previous)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
  await rm(scratch,{recursive:true,force:true});
 });
 Object.assign(globalThis,globals);
 const outfile=path.join(scratch,'editors.mjs');
 await build({stdin:{contents:"export {allowJudgingExit,allowJudgingHistoryChange,routeState} from '../navigation/judgingExit'; export {default as Pair} from './SplPairEditor'; export {ResultEditor as Single} from './ResultsPage';",resolveDir:path.join(base,'../src/admin')},
  bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},
  plugins:[{name:'readback-fixture',setup(build){
   build.onLoad({filter:/ResultsPage\.tsx$/},async({path})=>({loader:'tsx',contents:await readFile(path,'utf8')+'\nexport {ResultEditor};'}));
   build.onLoad({filter:/api\.ts$/},async({path})=>{
    const names=[...(await readFile(path,'utf8')).matchAll(/export (?:async )?function (\w+)/g)].map(m=>m[1]);
    return {loader:'ts',contents:names.map(name=>'export const '+name+'='+(name==='apiPost'?'(...args)=>globalThis.__judgingPost(...args)':'()=>{throw Error("unexpected API")}')+';').join('\n')};
   });
  }}]});
 const {Pair,Single,allowJudgingExit,allowJudgingHistoryChange,routeState}=await import(pathToFileURL(outfile).href);
 const {act,createElement:h,useState}=await import('react');
 const {createRoot}=await import('react-dom/client');
 const root=createRoot(document.querySelector('#root'));
 const reg=(id,name='SPL')=>({id,participantId:id,status:'ACTIVE',stageInspection:{status:'PASSED'},classes:[{id:id+'s',class:{name,direction:{name}}}]});
 const button=text=>[...document.querySelectorAll('button')].find(el=>text.test(el.textContent));
 const click=async text=>{const el=button(text);assert.ok(el,text.source);assert.equal(el.disabled,false);await act(async()=>el.click())};
 const slot=(registrationId,value)=>({registrationId,registrationClassId:registrationId+'s',value});
 const row=(attempt,actor='judge')=>({...attempt,id:'score-'+attempt.registrationId,createdByUserId:actor});
 const slots=[slot('a','151'),slot('b','152')];
 let closed=0,reads=0,protocol=null,locked=false;
 const trackGuard=value=>{locked=value};
 const writes=[],postProcessingWarnings=[];
 globalThis.__judgingPost=async(url,payload)=>{
  assert.equal(url,'/results');writes.push(payload.registrationId);
  if(writes.length<=2)throw Error('connection lost');
  protocol=[row(slots[0]),row(payload)];
  return {...row(payload),postProcessingWarnings:['Места не пересчитаны']};
 };
 function Fixture(){
  const [results,setResults]=useState([]);
  return h(Pair,{onPostProcessingWarnings:warnings=>postProcessingWarnings.push(...warnings),onGuardChange:trackGuard,registrations:[reg('a'),reg('b')],results,initialSlots:slots,actorId:'judge',onClose:()=>closed++,
   onSingle:()=>closed++,onInspection:()=>closed++,reload:async()=>{reads++;if(protocol)setResults(protocol);return protocol}});
 }
 const unloadBlocked=()=>!window.dispatchEvent(new window.Event('beforeunload',{cancelable:true}));
 let exitAllowed=false,prompts=0;
 window.confirm=message=>{
  assert.match(message,/Выйти без сверки/);
  prompts++;
  return exitAllowed;
 };
 const verifyPending=()=>{
  assert.equal(unloadBlocked(),true);
  assert.equal(allowJudgingExit(),false);
  exitAllowed=true;assert.equal(allowJudgingExit(),true);exitAllowed=false;
  assert.equal(document.activeElement,button(/Сверить протокол/));
 };
 const verifyReleased=()=>{
  const count=prompts;
  assert.equal(unloadBlocked(),false);
  assert.equal(allowJudgingExit(),true);
  assert.equal(prompts,count);
 };
 await t.test('both writes lose responses; back checks again; only missing lane is manually retried',async()=>{
  await act(async()=>root.render(h(Fixture)));
  verifyReleased();
  await click(/Сохранить оба/);
  assert.deepEqual(writes,['a','b']);
  assert.equal(locked,true);verifyPending();
  assert.ok(button(/Сменить направление/).disabled);
  assert.ok(button(/К инспекции/).matches(':disabled'));
  await click(/Сверить протокол|К протоколу/);
  assert.equal(closed,0);assert.equal(reads,2);
  assert.deepEqual([...document.querySelectorAll('.spl-pair-value')].map(e=>e.value),['151','152']);
  protocol=[row(slots[0])];
  await click(/Сверить протокол|К протоколу/);
  verifyReleased();
  assert.equal(reads,3);assert.equal(closed,0);assert.equal(locked,false);assert.deepEqual(writes,['a','b']);
  assert.match(document.body.textContent,/151 дБ — сохранено/);
  assert.equal(document.querySelector('.spl-pair-value').value,'152');
  await click(/Сохранить результат/);
  assert.deepEqual(writes,['a','b','b']);
  assert.deepEqual(postProcessingWarnings,['Места не пересчитаны']);
  assert.equal(document.querySelectorAll('.spl-pair-value').length,2);
  assert.ok([...document.querySelectorAll('.spl-pair-value')].every(e=>!e.value));
  await click(/К протоколу/);assert.equal(closed,1);
 });
 await t.test('foreign score is not mistaken for confirmation or overwritten',async()=>{
  writes.length=0;protocol=[row(slots[0]),row(slots[1],'another')];
  await act(async()=>root.render(h(Fixture,{key:'foreign'})));
  await click(/Сохранить оба/);
  assert.match(document.body.textContent,/другая запись/);
  assert.ok(button(/Сохранить результат/).disabled);
  assert.deepEqual(writes,['a','b']);
 });
 await t.test('single score remains read-only and the back action only requests a check while uncertain',async()=>{
  closed=0;reads=0;
  const props={value:{direction:'bfspl',registrationId:'a',value:153},registrations:[reg('a','BFSPL')],results:[],
   saving:false,error:'',onReload:async()=>{reads++},onClose:()=>closed++,onSubmit:async()=>assert.fail('automatic submission'),
   displayCarName:()=>'',enumLabel:()=>'',directionName:'BFSPL'};
  const history=window.history;
  history.replaceState({usdScrollY:42},'', '/admin/stages');
  history.pushState(routeState(),'', '/admin/results');
  const current=history.state;
  await act(async()=>root.render(h(Single,{...props,needsResultCheck:true,protocolReady:false})));
  verifyPending();
  const go=history.go,moves=[];
  history.go=delta=>moves.push(delta);
  try{
   history.replaceState({usdRoutePosition:0},'', '/admin/stages');
   assert.equal(allowJudgingHistoryChange(),false);
   history.replaceState(current,'','/admin/results');
   assert.equal(allowJudgingHistoryChange(),false);
   history.replaceState({usdRoutePosition:2},'', '/admin/inspections');
   assert.equal(allowJudgingHistoryChange(),false);
   assert.deepEqual(moves,[1,-1]);
   history.replaceState(current,'','/admin/results');
  }finally{history.go=go}

  await click(/Сверить протокол|К протоколу/);
  assert.equal(reads,1);assert.equal(closed,0);
  const score=document.querySelector('input[inputmode=decimal]');
  assert.equal(score.value,'153');assert.ok(score.matches(':disabled'));
  assert.ok(button(/^Назад$/).disabled);
  await act(async()=>root.render(h(Single,{...props,needsResultCheck:false,protocolReady:true})));
  verifyReleased();
  assert.equal(score.matches(':disabled'),false);
  await click(/К протоколу/);assert.equal(closed,1);
 });
 await act(async()=>root.unmount());
});
