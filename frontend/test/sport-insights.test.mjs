import test from 'node:test';
import assert from 'node:assert/strict';
import {compareAthleteMeasurements,seasonPerformance,configurationTimeline} from '../src/public/sport-insights.ts';
const point=(id,year,value,classId='x',direction='SPL',unit='DB')=>({id,stageId:id,date:year+'-05-01',stage:id,year,carId:'car',car:'Lada',classId,className:classId,direction,unit,value,place:1});
test('comparison uses the same class and unit, excludes BassRace, separates seasons',()=>{
 const a=[point('a',2025,150),point('b',2026,152),point('race',2026,999,'r','BassRace')],b=[point('c',2026,151),point('different',2026,200,'x','SPL','W')];
 const rows=compareAthleteMeasurements(a,b,2026);
 assert.equal(rows.length,1);assert.equal(rows[0].delta,1);
 assert.deepEqual(seasonPerformance(a).map(x=>[x.year,x.performances]),[[2026,2],[2025,1]]);
});
test('configuration timeline compares only confirmed versions and identical class and unit',()=>{
 const entries=[{id:'a',configurationSnapshot:{configurationId:'cfg',version:1},results:[]},{id:'b',configurationSnapshot:{configurationId:'cfg',version:2},results:[]}];
 const points=[{...point('m1',2025,150),registrationId:'a'},{...point('m2',2026,152),registrationId:'b'}];
 assert.equal(configurationTimeline(entries,points)[0].delta,2);
 assert.equal(configurationTimeline([{...entries[0],configurationSnapshot:{configurationPending:true,version:1}},entries[1]],points).length,0);
});
