import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import assert from 'node:assert/strict';
import CarMergePage from '../../src/admin/CarMergePage';

const owner={firstName:'Иван',lastName:'Тестов'};
const active=[
 {id:'a',participantId:'owner',participant:owner,brand:'Лада',model:'Калина',registrationNumber:'А111АА',isActive:true},
 {id:'b',participantId:'other',participant:{firstName:'Пётр',lastName:'Тестов'},brand:'ВАЗ',model:'2109',isActive:true},
 {id:'c',participantId:'third',participant:{firstName:'Олег',lastName:'Другой'},brand:'ГАЗ',model:'Волга',isActive:true}
];
const hidden=[{id:'old',participantId:'owner',participant:owner,brand:'Лада',model:'Приора',isActive:false}];
const requests=[{id:'request-1',participantId:'owner',participant:owner,sourceId:'old',targetId:'a',sourceLabel:'Лада Приора',targetLabel:'Лада Калина',createdAt:'2026-01-01T00:00:00Z'}];
export async function runCarMergeSearch(){
 (globalThis as any).__carMergeGet=(path:string)=>Promise.resolve(path.includes('visibility=active')?active:path.includes('visibility=hidden')?hidden:requests);
 const root=createRoot(document.getElementById('root')!);
 const input=()=>document.querySelector<HTMLInputElement>('input[type=search]')!;
 const results=()=>document.querySelector('.usd-admin-car-merge-search-results');
 const search=async(value:string)=>act(async()=>{
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value')!.set!.call(input(),value);
  input().dispatchEvent(new window.Event('input',{bubbles:true}));
 });
 const selects=()=>Array.from(document.querySelectorAll<HTMLSelectElement>('select'));
 const check=()=>Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent==='Проверить связанные данные')!;
 try{
  await act(async()=>root.render(<CarMergePage path="/admin/car-merges" go={()=>{}} PageFrame={({children}:any)=><main>{children}</main>}/>));
  assert.equal(results(),null);
  await search('  тестов   ');
  assert.match(results()?.textContent??'',/Тестов Иван/);
  assert.match(results()?.textContent??'',/Тестов Пётр/);
  assert.doesNotMatch(results()?.textContent??'',/Другой/);
  assert.equal(results()?.querySelectorAll('article').length,2,'same surname must not merge two profiles');
  assert.match(results()?.textContent??'',/Приора.*Скрыт/);
  const old=Array.from(results()!.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent?.includes('Приора'));
  assert.ok(old,'source can be chosen directly from search results');
  await act(async()=>old.click());
  assert.equal(selects()[0].value,'old');
  assert.deepEqual(Array.from(selects()[1].options).map(o=>o.value),['','a']);
  await act(async()=>{selects()[1].value='a';selects()[1].dispatchEvent(new window.Event('change',{bubbles:true}))});
  assert.equal(check().disabled,false,'a valid manual pair enables preview');
  await search('волга');
  assert.match(results()?.textContent??'',/Другой Олег/);
  assert.equal(selects()[0].value,'','new search must invalidate old source');
  assert.equal(selects()[1].value,'','new search must invalidate old target');
  assert.equal(check().disabled,true);
  await search('несуществующий');
  assert.match(results()?.textContent??'',/Ничего не найдено/);
  assert.equal(results()?.querySelectorAll('article').length,0);
  await search('');
  assert.equal(results(),null);
  const requestRow=document.querySelector('.usd-admin-car-merge-row')!;
  assert.match(requestRow.textContent??'',/Тестов Иван/);
  assert.match(requestRow.textContent??'',/Приора.*Калина/);
  await act(async()=>Array.from(requestRow.querySelectorAll('button')).find(b=>b.textContent==='Проверить')!.click());
  const summary=document.querySelector('.usd-admin-car-merge-request-summary')!;
  assert.ok(summary,'request shows immutable pair instead of disabled native selects');
  assert.match(summary.textContent??'',/Тестов Иван/);
  assert.match(summary.textContent??'',/Откуда перенести историю.*Приора.*Скрыт.*Какой автомобиль оставить.*Калина.*А111АА/);
  assert.equal(selects().length,0);
  assert.equal(check().disabled,false,'a valid requested pair enables preview');
  await act(async()=>Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent==='Вернуться к ручному выбору')!.click());
  assert.equal(document.querySelector('.usd-admin-car-merge-request-summary'),null,'request summary must disappear on return to manual selection');
  assert.equal(selects()[0].value,'');
  assert.equal(selects()[1].value,'');
  assert.equal(check().disabled,true);
 }finally{await act(async()=>root.unmount())}
}
