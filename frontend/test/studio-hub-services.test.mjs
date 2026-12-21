import test from 'node:test';
import assert from 'node:assert/strict';
import {studioFilter,studioServicePreview} from '../src/studios/studio-model.ts';

const services=['Акустика','Калибровка тыла','Настройка DSP','Корпуса','Изоляция стёкол'];
test('unfiltered studio rows keep their first three labels and report the remaining count',()=>{
 assert.deepEqual(studioServicePreview(services,'   '),{shown:services.slice(0,3).map(service=>({service,matched:false})),more:2});
});
test('a fifth service that matches search is surfaced with the same Russian normalization as filtering',()=>{
 const row={name:'Контур',studioProfile:{city:'Тюмень',services}};
 assert.deepEqual(studioFilter([row],'Тюмень','  СТЕКОЛ  '),[row]);
 assert.deepEqual(studioServicePreview(services,'  СТЕКОЛ  '),{
  shown:[{service:services[4],matched:true},...services.slice(0,2).map(service=>({service,matched:false}))],more:2,
 });
});
test('the initial quota never hides one of several matching services',()=>{
 const labels=['Замер SPL','Замер АЧХ','Замер импеданса','Замер фронта','Монтаж фронта'];
 assert.deepEqual(studioServicePreview(labels,'замер'),{shown:labels.slice(0,4).map(service=>({service,matched:true})),more:1});
});
