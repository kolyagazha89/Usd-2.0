import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {groupLiveDirections} from '../src/public/home-results-model.ts';
const cls=(id,name,direction,sortOrder=1)=>({id,name,sortOrder,direction:{name:direction}});
const make=(id,c,place=1)=>({id,place,value:140,registrationClass:{class:c}});
const spl=cls('s','Limited 2.0','SPL'),bf=cls('b','Gate 1','BF SPL'),bdw=cls('d','Rear','BDWSPL'),bass=cls('br','BassRace 139.9','BassRace'),h=cls('h','Storm Wall','Hurrican');
test('each direction has its own classes and all non-BassRace published rows remain available',()=>{
 const rows=[make('d1',bdw),make('s2',spl,2),make('b1',bf),make('br1',bass),make('s1',spl),make('h1',h),make('u1',cls('u','Custom','Custom'))];
 const groups=groupLiveDirections(rows,[]);
 assert.deepEqual(groups.map(g=>g.key),['spl','bfspl','bdwspl','hurrican','other:custom']);
 assert.deepEqual(groups[0].rows.map(r=>r.id),['s1','s2']);
 assert.equal(groups.reduce((n,g)=>n+g.rows.length,0),rows.length-1);
 assert.equal(groups.find(g=>g.key==='hurrican').label,'Hurrican');
});
test('open directions with no measurements are available; inactive and absent classes do not create tabs',()=>{
 const stageClasses=[{class:spl,isActive:true},{class:h,isActive:true},{class:bass,isActive:false},{class:{...bf,isActive:false},isActive:true},{class:bdw,isActive:true}];
 const groups=groupLiveDirections([make('s1',spl)],stageClasses);
 assert.deepEqual(groups.map(g=>g.key),['spl','bdwspl','hurrican']);
 assert.deepEqual(groups.find(g=>g.key==='hurrican').rows,[]);
 assert.equal(groups.find(g=>g.key==='hurrican').classCount,1);
 assert.deepEqual(groupLiveDirections([make('s1',spl)],[]).map(g=>g.key),['spl']);
 assert.deepEqual(groupLiveDirections([], [{class:h,isActive:false}]),[]);
});
test('legacy class identities do not mix BassRace, rear or Hurricane into SPL; aliases share a tab',()=>{
 const rows=[make('s',spl),make('h',cls('h2','SPL Hurricane','SPL')),make('storm',cls('h3','Storm Wall','Storm Wall')),make('race',cls('r2','SPL BassRace 129.9','SPL')),make('rear',cls('d2','DBW SPL 1','SPL')),make('front',cls('b2','BFSPL 1','SPL')),make('b',bf)];
 const groups=groupLiveDirections(rows,[]);
 assert.deepEqual(groups.map(g=>g.key),['spl','bfspl','bdwspl','hurrican']);
 assert.equal(groups.find(g=>g.key==='hurrican').classCount,2);
 assert.equal(groups.find(g=>g.key==='bfspl').classCount,2);
});
test('homepage direction selector receives the actual LIVE stage and uses separate class carousels',async()=>{
 const [app,home,board,css]=await Promise.all(['PublicSite.tsx','public/PremiumHome.tsx','public/HomeScoreboards.tsx','public/home-results.css'].map(p=>readFile(new URL('../src/'+p,import.meta.url),'utf8')));
 assert.match(app,/liveResultsStageId/);
 assert.match(home,/stageClasses=\{/);
 assert.match(board,/groupLiveDirections\(/);
 assert.match(board,/aria-pressed=\{/);
 assert.match(board,/<DirectionClassCarousel key=\{active.key\}/);
 assert.match(css,/usd-live-direction-picker/);
});

test('BassRace never enters LIVE, even if open or already published',()=>{
 assert.deepEqual(groupLiveDirections([make('race',bass)],[{class:bass,isActive:true}]),[]);
 assert.deepEqual(groupLiveDirections([make('legacy',cls('r','SPL BassRace 129.9','SPL'))],[]),[]);
});
