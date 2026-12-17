import test from 'node:test';
import assert from 'node:assert/strict';
import {resultAndSeasonCards} from '../src/public/result-poster-cards.ts';

const point=(id,extra={})=>({id,year:2026,stageId:'final',date:'2026-09-10',stage:'Финал',carId:'car-1',
 classId:'spl',className:'2x2',direction:'SPL',unit:'DB',value:149.2,place:1,...extra});

test('each published measurement gets a separate portrait/square source including non-podium places',()=>{
 const cards=resultAndSeasonCards([point('spl'),point('speed',{direction:'Hurrican',className:'Storm Wall',unit:'MPS',place:8,value:34.2}),point('bass',{direction:'BassRace',place:null}),point('spl')]);
 assert.deepEqual(cards.results.map(x=>x.id).sort(),['measurement-bass','measurement-speed','measurement-spl']);
 assert.equal(cards.results.find(x=>x.id==='measurement-speed').measure,'34,2 м/с');
 assert.ok(cards.results.find(x=>x.id==='measurement-speed').detail.some(x=>x==='8-е место'));
 assert.ok(!cards.results.find(x=>x.id==='measurement-bass').detail.some(x=>x.includes('место')));
 assert.equal(cards.results.find(x=>x.id==='measurement-spl').resultCarId,'car-1');
});

test('a season aggregate never leaks another season or invents an individual sports title',()=>{
 const {seasons}=resultAndSeasonCards([point('x'),point('y',{place:3}),point('z',{year:2025,place:1}),point('none',{year:undefined,place:null})]);
 assert.deepEqual(seasons.map(x=>x.title),['Итоги сезона 2026','Итоги сезона 2025']);
 assert.deepEqual(seasons[0].detail,['Этапов: 1','Результатов: 2','Побед: 1 · Подиумов: 1']);
 assert.deepEqual(seasons[1].detail,['Этапов: 1','Результатов: 1','Побед: 1 · Подиумов: 1']);
});
