import test from 'node:test';
import assert from 'node:assert/strict';
import {groupSeasonTitles} from '../src/public/season-title-gallery.ts';

const title=(year,classId,id,place,firstName='Спортсмен')=>({year,classId,id,place,firstName});

test('gallery groups paginated titles by season and approved edition, then sorts actual places',()=>{
 const rows=[title(2025,'spl','old',2),title(2026,'bfspl','new',3),title(2025,'spl','old',1),title(2026,'bfspl','new',1)];
 const seasons=groupSeasonTitles(rows);
 assert.deepEqual(seasons.map(s=>s.year),[2026,2025]);
 assert.deepEqual(seasons.map(s=>s.groups[0].rows.map(r=>r.place)),[[1,3],[1,2]]);
});

test('overlapping pages do not duplicate a title or invent an unpublished place',()=>{
 const seasons=groupSeasonTitles([title(2026,'spl','one',3,'Old'),title(2026,'spl','one',3,'Updated')]);
 assert.deepEqual(seasons[0].groups[0].rows.map(r=>[r.place,r.firstName]),[[3,'Updated']]);
});

test('a later edition replaces the earlier group without merging places across editions',()=>{
 const seasons=groupSeasonTitles([title(2026,'spl','one',1),title(2026,'spl','two',2),title(2026,'bfspl','three',1)]);
 assert.equal(seasons[0].groups.length,2);
 assert.deepEqual(seasons[0].groups.flatMap(g=>g.rows.map(r=>r.id)),['three','two']);
});

test('an empty response contains no synthetic podiums',()=>{
 assert.deepEqual(groupSeasonTitles([]),[]);
});
