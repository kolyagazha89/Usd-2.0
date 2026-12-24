import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');

test('large filter groups reuse an initially closed disclosure with a meaningful count',()=>{
 for(const [file,count] of [['public/AthletePassport.tsx','directoryFilterCount'],['public/HallOfFame.tsx','hallFilterCount'],['PublicSite.tsx','calendarFilterCount'],['public/PublicScoreboard.tsx','scoreFilterCount'],['admin/AuditPage.tsx','auditFilterCount']]){
  assert.ok(source(file).includes('activeCount={'+count+'} compactGrid'),file);
 }
 assert.match(source('CollapsibleFilters.tsx'),/<details className=/);
 assert.match(source('CollapsibleFilters.tsx'),/aria-label=\{'Активных фильтров: '\+count\}/);
});

test('champions default does not count as an active filter',()=>{
 assert.match(source('public/HallOfFame.tsx'),/hallFilterCount=params\.size\+Number\(view==='titles'&&sportShowcase&&place!==1\)/);
});
