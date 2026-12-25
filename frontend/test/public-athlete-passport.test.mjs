import { test } from 'node:test';
import assert from 'node:assert/strict';
import { athleteSummary, athleteSeries, filterAthletes, athleteDirectoryLabel } from '../src/public/athlete-model.ts';
const cls=(id,name,direction,unit='DB')=>({id,name,direction:{name:direction},unit});
const row=(id,classInfo,value,place)=>({id,value,place,unit:classInfo.unit,registrationClass:{class:classInfo}});
const spl=cls('spl','SPL A','SPL'), other=cls('spl-b','SPL B','SPL'), race=cls('race','BassRace','BassRace'), wind=cls('wind','Hurricane','Hurricane','MPS');
const entries=[
 {id:'r2',stage:{id:'s2',date:'2026-09-01',season:{year:2026}},results:[row('3',spl,'157.25',1),row('4',other,'160',2),row('5',wind,'30',1)]},
 {id:'r1',stage:{id:'s1',date:'2026-05-01',season:{year:2026}},results:[row('1',spl,'151.1',3),row('2',race,'159',1)]},
 {id:'r0',stage:{id:'s0',date:'2026-04-01'},results:[]}
];
test('counts measured stages only and excludes BassRace from personal bests',()=>{
 const s=athleteSummary(entries);
 assert.equal(s.stages,2); assert.equal(s.performances,5); assert.equal(s.wins,3); assert.equal(s.podiums,5);
 assert.equal(s.bests.length,2);
 assert.equal(s.bests.find(x=>x.direction==='SPL').value,160);
 assert.equal(s.bests.find(x=>x.direction==='Hurricane').unit,'MPS');
});
test('series separates classes and units, sorts chronologically',()=>{
 const a=athleteSeries(entries);
 assert.deepEqual(a.find(x=>x.classId==='spl').points.map(p=>p.value),[151.1,157.25]);
 assert.equal(a.some(x=>x.classId==='race'),false);
 assert.equal(a.find(x=>x.classId==='spl-b').points.length,1);
});
test('empty or invalid measurements never create a fake achievement',()=>{
 const s=athleteSummary([{stage:{id:'s'},results:[row('x',spl,null,1)]}]);
 assert.equal(s.stages,0); assert.equal(s.wins,0); assert.deepEqual(s.bests,[]);
});
test('catalog searches only published fields, combines filters and preserves input order',()=>{
 const p=[{id:'a',firstName:'Иван',lastName:'Петров',city:'Тюмень',team:'Bass',cars:[{brand:'Lada',model:'2114'}]},{id:'b',firstName:'Иван',city:'Омск',cars:[]}];
 assert.deepEqual(filterAthletes(p,{query:'lada 2114',city:'Тюмень',team:'Bass'}).map(x=>x.id),['a']);
 assert.deepEqual(filterAthletes(p,{query:'иван',city:'Омск'}).map(x=>x.id),['b']);
 assert.equal(filterAthletes(p,{query:'hidden'}).length,0);
});
test('catalog status never implies a sport result when participation is absent or not public',()=>{
 assert.equal(athleteDirectoryLabel(true),'Выступает в USD');
 assert.equal(athleteDirectoryLabel(false),'Любитель автозвука');
 assert.equal(athleteDirectoryLabel(null),'Участник USD');
 assert.equal(athleteDirectoryLabel(undefined),'Участник USD');
});
