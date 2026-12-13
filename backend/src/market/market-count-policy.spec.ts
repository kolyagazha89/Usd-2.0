import {countVariance} from './market-count-policy';

describe('Market cycle count',()=>{
 it('changes only the physical shelf quantity, never reducing it below existing reserves',()=>{
  expect(countVariance(9,3,7,'Пересчёт полки')).toEqual({delta:-2,reason:'Пересчёт полки'});
  expect(countVariance(9,3,10,'  Доп. коробка   на полке  ')).toEqual({delta:1,reason:'Доп. коробка на полке'});
  expect(countVariance(9,3,9,'Контрольный подсчёт')).toEqual({delta:0,reason:'Контрольный подсчёт'});
  expect(()=>countVariance(9,3,2,'Меньше резерва')).toThrow('резерве');
 });
 it('requires a meaningful plain reason and bounded whole counts',()=>{
  expect(()=>countVariance(9,0,9,'   ')).toThrow('причину');
  expect(()=>countVariance(9,0,9,'one\x00two')).toThrow('причину');
  for(const qty of [-1,1.1,1000001,NaN])expect(()=>countVariance(9,0,qty,'Проверка полки')).toThrow('количество');
 });
});
