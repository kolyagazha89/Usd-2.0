import test from 'node:test';
import assert from 'node:assert/strict';
import {eventPhase,eventSummary,publicGarage,memberCars,medalCounts,carEntries} from '../src/public/passport-model.ts';
import {visiblePublicNavigationItems} from '../src/public/navigation-model.ts';
const start=Date.parse('2026-12-05T07:00:00Z');
const stage={id:'a',status:'PUBLISHED',date:'2026-12-05T00:00:00Z',startTimeMsk:'10:00'};
test('event phase uses Moscow start and explicit matching live stage, not a calendar guess',()=>{
 assert.equal(eventPhase(stage,{enabled:true,stageId:'a'},start-1),'upcoming');
 assert.equal(eventPhase(stage,{enabled:true,stageId:'b'},start+1),'waiting');
 assert.equal(eventPhase(stage,{enabled:true,stageId:'a'},start+1),'live');
 assert.equal(eventPhase({...stage,status:'COMPLETED'},{enabled:true,stageId:'a'},start+1),'completed');
 assert.equal(eventPhase({...stage,resultsPublishedAt:'2026-12-05T10:00:00Z'},{enabled:false,stageId:'a'},start+1),'published');
 assert.equal(eventPhase({...stage,date:'bad'},{enabled:true,stageId:'a'},start+1),'waiting');
});
const result=(id,person,cls,place,value)=>({id,place,value,unit:'DB',registration:{participant:{id:person,isPublic:true}},registrationClass:{class:{id:cls,name:cls,direction:{name:'SPL'},unit:'DB'}}});
test('event totals count measured published rows, winners are official class winners including ties',()=>{
 const rows=[result('r1','p1','A',1,150),result('r2','p2','A',1,150),result('r3','p1','B',2,159),result('r4','p3','B',null,null)];
 const s=eventSummary(rows);
 assert.equal(s.participants,2);assert.equal(s.results,3);assert.equal(s.classes,2);
 assert.deepEqual(s.winners.flatMap(x=>x.rows.map(r=>r.id)),['r1','r2']);
});
test('garage never links hidden or inactive cars; results match an exact public car id',()=>{
 const cars=[{id:'a'},{id:'b',isPublic:false},{id:'c',isActive:false},{}];
 assert.deepEqual(publicGarage(cars).map(c=>c.id),['a']);
 const rows=[{car:{id:'a'}},{car:{id:'b'}},{car:null},{car:{id:'a',isPublic:false}}];
 assert.deepEqual(carEntries(rows,'a'),[rows[0]]);
 assert.equal(carEntries(rows,'').length,0);
});
test('team garage is limited to current published member ids, never historical/name matches',()=>{
 const p=[{id:'a',cars:[{id:'c1'},{id:'c2',isActive:false}]},{id:'b',cars:[{id:'c3'}]},{id:'d',isPublic:false,cars:[{id:'c4'}]}];
 assert.deepEqual(memberCars(p,[{id:'a'},{id:'d'}]).map(x=>x.car.id),['c1']);
});
test('medals only count official places with valid measured values',()=>{
 assert.deepEqual(medalCounts([{place:1,value:'150'},{place:2,value:149},{place:3,value:148},{place:1,value:null},{place:0,value:151}]),{gold:1,silver:1,bronze:1});
});
test('garage gateway remains opt-in without adding a separate vehicle catalog',()=>{
 assert.equal(visiblePublicNavigationItems(undefined).some(([path])=>path==='/cars'),false);
 assert.deepEqual(visiblePublicNavigationItems({items:[{path:'/cars',enabled:true,label:'Автомобили'},{path:'/participants',enabled:true,label:'Участники'}]}),[['/cars','Автомобили'],['/participants','Участники']]);
});

test('public passport section labels use the same Russian language',async()=>{
 const {readFile}=await import('node:fs/promises');
 const files=['AthletePassport.tsx','AthleteGarage.tsx','PublicEventCenter.tsx','PublicTeamsPage.tsx','PublicScoreboard.tsx','PremiumUI.tsx'];
 for(const name of files){
  const text=await readFile(new URL('../src/public/'+name,import.meta.url),'utf8');
  assert.doesNotMatch(text,/USD \/ (ATHLETE|COMMUNITY|SPORT PASSPORT|CAR PASSPORT|OFFICIAL SCOREBOARD|TEAMS|NEXT|JOURNAL)\b/,name);
 }
});
