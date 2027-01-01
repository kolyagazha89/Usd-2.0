import test from 'node:test';
import assert from 'node:assert/strict';
import {comparisonCandidates,resolveComparisonSlots,groupComparisons,comparisonOverview} from '../src/public/athlete-group-comparison.ts';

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

test('shared historic ids resolve once to the canonical public identity in selection order',()=>{
 const first={id:'canonical',isPublic:true}, other={id:'other',isPublic:true};
 assert.deepEqual(resolveComparisonSlots(['old','other','canonical','old2'],[first,other,first,first]),
  [{id:'canonical',profile:first},{id:'other',profile:other}]);
});
test('failed or private reads do not disclose profiles, including through a duplicate alias',()=>{
 assert.deepEqual(resolveComparisonSlots(['old','canonical','denied','odd'],[
  {id:'canonical',isPublic:true},null,{id:'hidden',isPublic:false},{id:'a/b',isPublic:true}
 ]),[{id:'canonical',profile:null},{id:'denied',profile:null},{id:'odd',profile:null}]);
 assert.deepEqual(resolveComparisonSlots(['old'],[{id:'new'}]),[{id:'old',profile:null}]);
});

test('a later or earlier sports-privacy denial wins over duplicate results but leaves the identity selectable',()=>{
 const allowed={id:'canonical',isPublic:true,sportAwardsVisible:true,registrations:[{id:'sample'}]};
 const redacted={id:'canonical',isPublic:true,sportAwardsVisible:false,registrations:[]};
 for(const [ids,rows] of [[['old','canonical'],[allowed,redacted]],[['canonical','old'],[redacted,allowed]]]){
  const slots=resolveComparisonSlots(ids,rows);
  assert.deepEqual(slots,[{id:'canonical',profile:redacted}]);
 }
});

test('generic SPL parent does not make a code-only imported BassRace class comparable',()=>{
 const race={classId:'race',className:'129.9',classCode:'BASS_RACE_129.9'};
 assert.deepEqual(groupComparisons([[row(171,race)],[row(172,race)]],2026),[]);
 assert.deepEqual(comparisonOverview([row(171,race)],2026),{stages:0,measurements:0,firsts:0,podiums:0});
});
