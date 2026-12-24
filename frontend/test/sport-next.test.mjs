import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {liveChanges,liveSnapshot,stageGeography,stageCoordinates,headToHead} from '../src/public/sport-next.ts';
const result=(id,place,value,cls='a',direction='SPL',unit='DB')=>({id,place,value,unit,registrationClass:{class:{id:cls,name:cls,direction:{name:direction}}}});
test('LIVE compares only existing published snapshots, with class and unit isolation',()=>{
 const first=liveSnapshot([result('a',2,150),result('b',1,151),result('r',1,140,'race','BassRace')]);
 assert.deepEqual(liveChanges(null,first),[]);
 const next=liveSnapshot([result('a',1,152),result('b',2,151),result('c',3,149),result('r',1,160,'race','BassRace')]);
 assert.deepEqual(liveChanges(first,next).map(x=>[x.id,x.kind,x.placeDelta]),[['a','updated',1],['b','updated',-1],['c','new',null]]);
 assert.deepEqual(liveChanges(next,next),[]);
 assert.deepEqual(liveChanges(next,liveSnapshot([result('a',1,160,'other')])),[]);
});
test('geography counts distinct published stages; never guesses coordinates',()=>{
 const stages=[{id:'a',city:' Тюмень ',status:'PUBLISHED',latitude:'57.15',longitude:'65.53'},{id:'b',city:'тюмень',status:'COMPLETED'},{id:'c',city:'Омск',status:'DRAFT',latitude:55,longitude:73},{id:'a',city:'Тюмень',status:'PUBLISHED'},{id:'d',city:'',status:'PUBLISHED',latitude:null,longitude:null}];
 const groups=stageGeography(stages);assert.equal(groups.length,1);assert.equal(groups[0].stages.length,2);
 assert.deepEqual(stageCoordinates(stages[0]),{lat:57.15,lon:65.53});
 assert.equal(stageCoordinates(stages[4]),null);assert.equal(stageCoordinates({latitude:'',longitude:60}),null);
 assert.equal(stageCoordinates({latitude:91,longitude:0}),null);
});
const point=(id,stageId,value,extra={})=>({id,stageId,value,classId:'a',className:'A',direction:'SPL',unit:'DB',stage:stageId,date:'2026-01-01',year:2026,carId:'car',car:'Car',place:null,...extra});
test('head to head uses only same event, class and unit, one best per athlete, with ties',()=>{
 const left=[point('a','s1',150),point('b','s1',152),point('c','s2',140),point('d','s3',155),point('e','s4',160,{direction:'BassRace'}),point('f','s5',150,{unit:'MPS'})];
 const right=[point('g','s1',151),point('h','s2',140),point('i','s4',162,{direction:'BassRace'}),point('j','s5',155)];
 const out=headToHead(left,right);
 assert.deepEqual(out.map(x=>[x.stageId,x.left.value,x.right.value,x.outcome]),[['s1',152,151,'left'],['s2',140,140,'tie']]);
 assert.equal(headToHead(left,right,2025).length,0);
});

test('public calendar keeps filters and cards without a duplicate geography panel',()=>{
 const source=readFileSync(new URL('../src/PublicSite.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(source,/\bStageGeography\b/);
 assert.ok(source.includes('className="public-stage-grid"'));
 assert.ok(source.includes('className="usd-filter-layout usd-calendar-filters"'));
});
