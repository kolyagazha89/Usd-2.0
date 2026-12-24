import test from 'node:test';
import assert from 'node:assert/strict';
import {comparisonCandidates,groupComparisons,comparisonOverview} from '../src/public/athlete-group-comparison.ts';

const row=(value,changes={})=>({id:'m'+value,stageId:'stage',date:'2026-11-20',stage:'Кубок USD',year:2026,
 carId:'car',car:'Car',classId:'spl-a',className:'A',direction:'SPL',unit:'DB',value,place:1,rulesVersion:'2026:v1',...changes});
test('comparison keeps up to four distinct public ids and never accepts path controls',()=>{
 assert.deepEqual(comparisonCandidates(['one','two','one','third','a/../../b','fourth','fifth']),['one','two','third','fourth']);
});
test('requires two athletes in the same class, unit and rules; gaps are missing and not zeros',()=>{
 const groups=groupComparisons([
  [row(154),row(152,{stageId:'prior'}),row(8,{classId:'wind',unit:'MPS',direction:'Ветер'})],
  [row(153),row(166,{rulesVersion:'2025:v3'}),row(9,{classId:'wind',unit:'MPS',direction:'Ветер'})],
  [row(160,{classId:'different'}),row(167,{unit:'MPS'})],
  [row(0),row(155,{direction:'BassRace'}),row(164,{rulesVersion:null})],
 ],2026);
 assert.equal(groups.length,2);
 assert.deepEqual(groups.find(group=>group.unit==='DB').values.map(point=>point?.value??null),[154,153,null,0]);
 assert.deepEqual(groups.find(group=>group.unit==='MPS').values.map(point=>point?.value??null),[8,9,null,null]);
});
test('an undocumented edition never joins another year or unknown stage',()=>{
 assert.deepEqual(groupComparisons([[row(151,{rulesVersion:null,year:2026})],[row(152,{rulesVersion:null,year:2025})]],undefined),[]);
 assert.deepEqual(groupComparisons([[row(151,{rulesVersion:null,year:undefined})],
  [row(152,{rulesVersion:null,year:undefined,stageId:'other'})]],undefined),[]);
 assert.equal(groupComparisons([[row(151,{rulesVersion:null})],[row(152,{rulesVersion:null})]],undefined).length,1);
});
test('season overview groups actual stages and excludes BassRace from comparisons',()=>{
 const overview=comparisonOverview([row(154),row(155,{place:3}),row(156,{direction:'BassRace'}),row(130,{year:2025,stageId:'past'})],2026);
 assert.deepEqual(overview,{stages:1,measurements:2,firsts:1,podiums:2});
});
