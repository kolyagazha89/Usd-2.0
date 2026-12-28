import test from 'node:test';
import assert from 'node:assert/strict';
import {newWikiEditorial,wikiFilter,wikiDate,wikiEditorialRows,wikiRelatedArticles} from '../src/wiki/wiki-model.ts';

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

test('editorial Wiki scope separates articles, matches an author and suggests related articles by topic',()=>{
 const wiki=newWikiEditorial();
 const rows=[
  {id:'active',title:'Короб',wiki:{...wiki,topic:'INSTALLATION',author:'Фёдор'}},
  {id:'other',title:'Питание',wiki:{...wiki,topic:'INSTALLATION',author:'Клуб'}},
  {id:'measure',title:'Частота',wiki:{...wiki,topic:'MEASUREMENTS',author:'Фёдор'}},
  {id:'general',title:'Новости',wiki:null}
 ];
 assert.deepEqual(wikiEditorialRows(rows,'wiki','Федор').map(x=>x.id),['active','measure']);
 assert.deepEqual(wikiEditorialRows(rows,'news','').map(x=>x.id),['general']);
 assert.deepEqual(wikiRelatedArticles(rows.filter(x=>x.wiki),rows[0]).map(x=>x.id),['other']);
});

test('legacy wiki search includes actual body, rich blocks and normalized spelling, not unpublished metadata',()=>{
 const wiki={...newWikiEditorial(),topic:'INSTALLATION'};
 const rows=[{id:'body',title:'Монтаж',body:'Ёмкость усилителя',wiki},{id:'blocks',title:'Настройка',blocks:[{kind:'list',items:['Частота среза']},{kind:'image',caption:'График измерений'}],wiki}];
 assert.deepEqual(wikiFilter(rows,'','ЕМКОСТЬ').map(r=>r.id),['body']);
 assert.deepEqual(wikiFilter(rows,'INSTALLATION','частота среза').map(r=>r.id),['blocks']);
 assert.deepEqual(wikiFilter(rows,'','график').map(r=>r.id),['blocks']);
});
