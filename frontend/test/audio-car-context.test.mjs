import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

test('calculator destinations stay with the selected car and account',async t=>{
 const base=path.dirname(fileURLToPath(import.meta.url)),scratch=await mkdtemp(path.join(base,'.audio-car-'));
 const dom=new JSDOM('<div id="root"></div>',{url:'https://usd.test/tools'});
 const globals={window:dom.window,document:dom.window.document,sessionStorage:dom.window.sessionStorage,
  IS_REACT_ACT_ENVIRONMENT:true,__audioRead:null,__audioWrite:null};
 const previous=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const kalina={id:'a',brand:'Lada',model:'Kalina',registrationNumber:'А111АА72'};
 const second={...kalina,id:'b',registrationNumber:'В222ВВ72'};
 const url='/tools?tool=energy',forA=url+'&car=a',forB=url+'&car=b';
 try{
  Object.assign(globalThis,globals);
  const outfile=path.join(scratch,'calculator.mjs');
  await build({stdin:{resolveDir:base,loader:'tsx',contents:`
   import {createRoot} from 'react-dom/client';
   import {act} from 'react';
   import Tools from '../src/audio-tools/PublicAudioTools';
   export {act};
   export function mount(){
    const root=createRoot(document.getElementById('root'));
    return {show:(path,accountId)=>act(async()=>root.render(<Tools enabled path={path} accountId={accountId}/>)),
     close:()=>act(async()=>root.unmount())};
   }`},bundle:true,format:'esm',platform:'node',jsx:'automatic',outfile,packages:'external',loader:{'.css':'empty'},
   plugins:[{name:'mock-audio-api',setup(b){
    b.onLoad({filter:/[/\\]api\.ts$/},()=>({loader:'ts',contents:`
     export const listData=value=>value;
     export const apiGet=path=>globalThis.__audioRead(path);
     export const apiPost=(path,payload)=>globalThis.__audioWrite(path,payload);
     export const apiPatch=apiPost;
    `}));
   }}]});
  const {act,mount}=await import(pathToFileURL(outfile).href);
  const find=s=>document.querySelector(s),text=()=>document.body.textContent;
  const click=label=>act(async()=>[...document.querySelectorAll('button,a')].find(x=>x.textContent.trim()===label).click());
  const voltage=()=>document.querySelectorAll('form[aria-label="Энергопотребление"] input')[1];
  const scenario=(name,body)=>t.test(name,async()=>{
   sessionStorage.clear();
   const app=mount(),writes=[];
   globalThis.__audioRead=async path=>{assert.equal(path,'/participants/me/cars');return [kalina,second]};
   globalThis.__audioWrite=async(path,payload)=>{
    if(path!=='/audio-tools/calculate'){writes.push(path);return {}}
    return {...payload,formulaVersion:'usd-audio-v1',values:{currentAmps:100},assumption:'continuous-output'};
   };
   try{await body(app.show,writes)}finally{await app.close()}
  });
  await scenario('an archived car cannot be replaced by the only other car',async(show,writes)=>{
   globalThis.__audioRead=async()=>[second];
   await show(forA,'user');
   if(voltage())await click('Рассчитать');
   assert.ok(!find('form[aria-label="Сохранение расчёта"]'));
   assert.match(text(),/Автомобиль недоступен/);
   assert.doesNotMatch(text(),/В222ВВ72/);
   assert.deepEqual(writes,[]);
  });
  await scenario('an invalid or ambiguous car link never becomes a generic calculator',async show=>{
   for(const path of [url+'&car=',url+'&car=..',forA+'&car=b',forA+'&calculation=1&calculation=2']){
    await show(path,'user');
    assert.ok(!find('form'));
    assert.ok(find('a[href="/participant?tab=cars"]'));
   }
  });
  await scenario('guest inputs resume only on their original car after ordinary sign-in',async(show,writes)=>{
   await show(forA);
   await act(async()=>{
    const input=voltage();
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(input,'14,7');
    input.dispatchEvent(new window.Event('input',{bubbles:true}));
   });
   await click('Рассчитать');await click('Войти, чтобы сохранить');
   await show(forB,'user');
   assert.equal(voltage().value,'12,5');
   assert.ok(!find('form[aria-label="Сохранение расчёта"]'));
   await show(forA,'user');
   assert.equal(voltage().value,'14,7');
   assert.match(text(),/А111АА72/);
   assert.equal(find('select'),null);
   assert.deepEqual(writes,[]);
   await click('Сохранить в гараже');
   assert.deepEqual(writes,['/audio-tools/cars/a/saved']);
  });
  await scenario('two cars of the same model can be distinguished in private, not in the public calculator',async show=>{
   await show(url);
   await click('Рассчитать');
   assert.doesNotMatch(text(),/А111АА72|В222ВВ72/);
   await show(url,'user');await click('Рассчитать');
   assert.match(find('option[value="a"]').textContent,/А111АА72/);
   assert.match(find('option[value="b"]').textContent,/В222ВВ72/);
   assert.equal(find('select').value,'');
   assert.equal(find('.usd-tool-save button').disabled,true);
  });
  await scenario('late garage replies cannot replace another signed-in user’s car',async(show,writes)=>{
   let finish;
   globalThis.__audioRead=()=>new Promise(resolve=>{finish=resolve});
   await show(forA,'first');
   assert.ok(!find('form'));
   globalThis.__audioRead=async()=>[second];
   await show(forB,'second');
   await act(async()=>finish([kalina]));
   assert.doesNotMatch(text(),/А111АА72/);
   assert.match(text(),/В222ВВ72/);
   assert.deepEqual(writes,[]);
  });
  await scenario('a failed save can be retried on the exact same car without a second request key',async(show,writes)=>{
   await show(forA,'user');await click('Рассчитать');
   const attempts=[];
   globalThis.__audioWrite=async(path,payload)=>{
    writes.push(path);attempts.push(payload);
    if(writes.length===1)throw new TypeError('Failed to fetch');
    return {id:'receipt'};
   };
   await click('Сохранить в гараже');
   assert.match(text(),/Ответ не получен\. Повторите сохранение\./);
   assert.doesNotMatch(text(),/Failed to fetch/);
   await click('Сохранить в гараже');
   assert.deepEqual(writes,['/audio-tools/cars/a/saved','/audio-tools/cars/a/saved']);
   assert.deepEqual(attempts[1],attempts[0]);
   assert.match(text(),/Расчёт сохранён в гараже/);
  });
  const savedA={id:'rec-a',kind:'energy',editable:true,title:'Первый расчёт',revision:'r1',formulaVersion:'usd-audio-v1',
   input:{voltage:12.5,efficiencyPct:80,runHours:0.5,outputWatts:1000},output:{currentAmps:100},car:kalina};
  await scenario('unchanged inputs do not advertise a new save after recalculating the same values',async(show,writes)=>{
   globalThis.__audioRead=async()=>savedA;
   await show(forA+'&calculation=rec-a','user');
   assert.equal(find('.usd-tool-save button').disabled,true);
   await click('Рассчитать');
   assert.equal(find('.usd-tool-save button').disabled,true);
   assert.doesNotMatch(text(),/После пересчёта/);
   assert.deepEqual(writes,[]);
  });
  await scenario('wrong record or vehicle responses do not render previous parameters',async show=>{
   globalThis.__audioRead=async()=>({...savedA,car:second});
   await show(forA+'&calculation=rec-a','user');
   assert.ok(!find('form'));
   assert.doesNotMatch(text(),/Первый расчёт|В222ВВ72/);
   globalThis.__audioRead=async()=>savedA;
   await show(forA+'&calculation=rec-b','user');
   assert.ok(!find('form'));
   assert.doesNotMatch(text(),/Первый расчёт|А111АА72/);
  });
  await scenario('a missing vehicle at submit keeps the figures but closes the stale destination',async(show,writes)=>{
   await show(forA,'user');await click('Рассчитать');
   globalThis.__audioWrite=async path=>{writes.push(path);throw Object.assign(new Error('Автомобиль не найден'),{status:404})};
   await click('Сохранить в гараже');
   assert.equal(voltage().value,'12,5');
   assert.match(text(),/Автомобиль не найден/);
   assert.ok(find('a[href="/participant?tab=cars"]'));
   assert.ok(!find('form[aria-label="Сохранение расчёта"]'));
   assert.deepEqual(writes,['/audio-tools/cars/a/saved']);
  });
 }finally{
  dom.window.close();
  for(const [key,value] of previous){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key]}
  await rm(scratch,{recursive:true,force:true});
 }
});
