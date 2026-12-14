import test from 'node:test';
import assert from 'node:assert/strict';
import {newWikiEditorial,wikiFilter,wikiDate} from '../src/wiki/wiki-model.ts';

test('Wiki starts as an empty editorial entry, filters by topic and normalizes Russian spelling in author/title',()=>{
 const wiki=newWikiEditorial();
 assert.equal(wiki.author,'');
 assert.equal(wiki.reviewedOn,'');
 const items=[{id:'one',title:'Расчёт объёма короба',wiki:{...wiki,topic:'INSTALLATION',author:'Редакция USD'}},
  {id:'two',title:'Замеры',wiki:{...wiki,topic:'MEASUREMENTS',author:'Фёдор'}}];
 assert.deepEqual(wikiFilter(items,'','ОБЪЕМА').map(x=>x.id),['one']);
 assert.deepEqual(wikiFilter(items,'MEASUREMENTS','Федор').map(x=>x.id),['two']);
 assert.deepEqual(wikiFilter(items,'INSTALLATION','Федор'),[]);
 assert.match(wikiDate('2026-11-23'),/23 ноября 2026/);
});
