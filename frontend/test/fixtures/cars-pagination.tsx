import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import assert from 'node:assert/strict';
import App from '../../src/App';
const state=globalThis as any;
const flush=async()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,35))});
const click=async(element:HTMLElement)=>{assert.ok(element);await act(async()=>element.click());await flush()};
const rows=()=>[...document.querySelectorAll<HTMLTableRowElement>('.data-table tbody tr')];
const next=()=>document.querySelector<HTMLButtonElement>('[aria-label="Загрузить ещё: автомобилей"]')!;
const type=async(value:string)=>{await act(async()=>{const input=document.querySelector<HTMLInputElement>('[aria-label="Поиск автомобилей"]')!;Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new window.Event('input',{bubbles:true}))});await flush()};
export async function runCarsPagination(){
 let cars=Array.from({length:63},(_,index)=>({id:'car-'+(index+1),brand:'Lada',model:'Модель '+String(index+1).padStart(2,'0'),isActive:true,configurations:[],participant:{firstName:'Тест',lastName:'Участник'}}));
 state.__getPublic=async(path:string)=>path==='/cars?visibility=active'?cars:[];
 history.replaceState({},'','/admin/cars');
 sessionStorage.setItem('usd:view:cars:page','2');
 sessionStorage.setItem('usd:view:cars:pageSize','25');
 const root=createRoot(document.getElementById('root')!);
 try{
  await act(async()=>root.render(<App/>));await flush();
  assert.equal(rows().length,10,'old page preferences must not hide initial cars');
  assert.match(rows()[0].textContent??'',/Модель 01/);
  await click(next());assert.equal(rows().length,20);assert.match(rows()[0].textContent??'',/Модель 01/);
  assert.match(rows()[19].textContent??'',/Модель 20/);
  await click(rows()[19].querySelector<HTMLButtonElement>('.car-name-button')!);
  assert.match(document.querySelector('.detail-grid')?.textContent??'',/Модель 20/);
  await click([...document.querySelectorAll<HTMLButtonElement>('button')].find(button=>button.textContent==='Назад')!);
  assert.equal(rows().length,20);assert.match(rows()[19].textContent??'',/Модель 20/);
  await type('Модель 63');assert.equal(rows().length,1);assert.match(rows()[0].textContent??'',/Модель 63/);assert.equal(next(),null);
  await type('неизвестный автомобиль');assert.equal(rows().length,0);assert.match(document.querySelector('.empty-state')?.textContent??'',/По запросу ничего не найдено/);
  await type('');assert.equal(rows().length,10);
  await click(next());cars=cars.slice(0,12);
  await click(document.querySelector<HTMLButtonElement>('[aria-label="Обновить список автомобилей"]')!);
  assert.equal(rows().length,12);assert.equal(next(),null);
  assert.equal(document.querySelector('.usd-universal-pagination'),null);
 }finally{await act(async()=>root.unmount())}
}
