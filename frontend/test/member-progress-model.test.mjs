import test from 'node:test';
import assert from 'node:assert/strict';
import {memberProgressSeries,progressAxis,progressDate,progressDelta,progressLineSegments,progressSummary,progressWindow,progressSeriesLabel,measuredValue} from '../src/participant/member-progress-model.ts';
import {publicResultValue} from '../src/public-result-utils.ts';
const entry=(id,date,value,{direction='SPL',classId='a',className='A',unit='DB',rulesVersion='v1',car='car'}={})=>({id,rulesVersion,stage:{id:'stage-'+id,date,name:'Этап '+id,season:{year:2026}},car:{id:car,brand:'Lada'},results:[{id:'p-'+id,value,unit,registrationClass:{class:{id:classId,name:className,direction:{name:direction}}}}]});
test('member chart preserves class, direction, unit and rules boundaries, never compares BassRace',()=>{
 const groups=memberProgressSeries([entry('a','2026-01-01',150.123),entry('b','2026-02-01',151.124),entry('c','2026-03-01',152,{rulesVersion:'v2'}),entry('d','2026-04-01',30.123,{unit:'MPS',direction:'Hurrican'}),entry('e','2026-05-01',153,{direction:'BFSPL'}),entry('f','2026-06-01',154,{classId:'b'}),entry('g','2026-07-01',155,{direction:'BassRace'}),entry('h','2026-08-01',156,{className:'BassRace A'})]);
 assert.equal(groups.length,5);const first=groups.find(g=>g.points.length===2);assert.equal(progressSummary(first.points).delta,151.124-150.123);assert.equal(measuredValue(first.points[0]),'150,123 дБ');assert.match(progressSeriesLabel(first,groups),/регл\. v1/);assert.match(progressSeriesLabel(groups.find(g=>g.unit==='MPS'),groups),/м\/с/);
 assert.equal(memberProgressSeries([]).length,0);
});
test('single, tied dates, unknown dates, same measurement and negative change remain truthful',()=>{
 const groups=memberProgressSeries([entry('unknown','invalid',199),entry('a','2026-01-01',150.123),entry('b','2026-01-01T10:00:00Z',150.123)]);const s=progressSummary(groups[0].points);assert.equal(s.latest.value,150.123);assert.equal(s.best.value,199);assert.equal(s.delta,null);assert.equal(s.latestDateTied,true);assert.equal(progressDate('2026-02-30'),'Дата не указана');assert.equal(progressDate('2026-02-01T00:00:00Z',true),'01.02.26');
 const series=memberProgressSeries([entry('a','2026-01-01',150.123),entry('b','2026-02-01',150.123),entry('c','2026-03-01',149.999)])[0];assert.equal(progressSummary(series.points.slice(0,1)).delta,null);assert.equal(progressSummary(series.points.slice(0,2)).delta,0);assert.equal(progressDelta(progressSummary(series.points).delta),'-0,124');assert.equal(progressDelta(0),'0');
});
test('a tied previous day or undated result cannot establish an immediate predecessor',()=>{
 const known=[entry('a','2026-01-01',150),entry('b','2026-01-01',153),entry('c','2026-02-01',151)];const tied=progressSummary(memberProgressSeries(known)[0].points);assert.equal(tied.latest.value,151);assert.equal(tied.delta,null);assert.equal(tied.ambiguousOrder,true);
 const unknown=progressSummary(memberProgressSeries([entry('x','invalid',160),entry('a','2026-01-01',150),entry('c','2026-02-01',151)])[0].points);assert.equal(unknown.latest.value,151);assert.equal(unknown.best.value,160);assert.equal(unknown.unknownDates,true);assert.equal(unknown.delta,null);
});
test('lines break at missing or tied dates while all measured markers remain in the series',()=>{
 const points=memberProgressSeries([entry('unknown','invalid',160),entry('a','2026-01-01',150),entry('b','2026-01-01',152),entry('c','2026-02-01',151),entry('d','2026-03-01',153),entry('e','2026-04-01',154)])[0].points;
 assert.equal(points.length,6);assert.deepEqual(progressLineSegments(points,points).map(segment=>segment.map(p=>p.id)),[['p-c','p-d','p-e']]);assert.deepEqual(progressLineSegments(points.slice(0,3),points),[]);
});
test('axis ticks enclose exact values and distinct labels at Decimal(10,3) precision',()=>{
 for(const values of [[],[0],[153.4],[150.123,150.124],[150.123,150.129],[0,0.001],[30.123,37.234],[1,9999999.999]]){const axis=progressAxis(values);assert.ok(Number.isFinite(axis.min)&&Number.isFinite(axis.max)&&axis.max>axis.min);assert.ok(values.every(v=>v>=axis.min&&v<=axis.max));const labels=axis.ticks.map(publicResultValue);assert.equal(new Set(labels).size,labels.length,JSON.stringify({values,axis,labels}));assert.ok(axis.ticks.every((value,i)=>i===0||value>axis.ticks[i-1]));}
});
test('bounded responsive pages retain every real point with no overlapping or missing measurement intervals',()=>{
 const points=Array.from({length:27},(_,i)=>({id:String(i)}));for(const width of [260,326,390,768,1440]){const first=progressWindow(points,width,0);assert.equal(first.end,27);const seen=[];for(let page=0;page<=first.maxPage;page++){const visible=progressWindow(points,width,page);assert.ok(visible.points.length<=12);seen.push(...visible.points.map(p=>p.id));assert.ok(visible.points.length<=first.capacity)}assert.equal(seen.length,27);assert.equal(new Set(seen).size,27);}
});
