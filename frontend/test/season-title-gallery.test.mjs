import test from 'node:test';
import assert from 'node:assert/strict';
import {groupSeasonTitles,seasonClassCaption} from '../src/public/season-title-gallery.ts';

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

const automatic=(stage,place,cls='spl')=>({
 ...title(2026,cls,'final-'+stage+'-'+cls+'-'+place,place),sourceStageId:stage,
});

test('one final returns different award IDs for every place, not different editions',()=>{
 const rows=[automatic('tyumen',1),automatic('tyumen',2),automatic('tyumen',3)];
 const groups=groupSeasonTitles([...rows,rows[2],automatic('tyumen',1,'bfspl')])[0].groups;
 assert.deepEqual(groups.map(g=>g.rows.map(r=>r.place)),[[1],[1,2,3]]);
 assert.equal(new Set(groups.map(g=>g.id)).size,2,'class keys within one final must differ');
 assert.deepEqual(groups[1].rows.map(r=>r.id),rows.map(r=>r.id),'award IDs remain stable for the owner and posters');
});

test('private winner is not re-created; a new final or manual edition replaces the earlier group',()=>{
 const limited=[automatic('old',2),automatic('old',3)];
 const places=rows=>groupSeasonTitles(rows)[0].groups[0].rows.map(r=>r.place);
 assert.deepEqual(places(limited),[2,3]);
 assert.deepEqual(places([...limited,automatic('replacement',1)]),[1]);
 assert.deepEqual(places([...limited,{...title(2026,'spl','manual',1),sourceStageId:null}]),[1]);
});

test('official direction names are not printed twice or stripped from other classes',()=>{
 const label=(direction,className)=>seasonClassCaption({direction,className});
 assert.equal(label('BassRace','BassRace 129.9'),'BassRace 129.9');
 assert.equal(label('Bass Race','BassRace 139.9'),'BassRace 139.9');
 assert.equal(label('SPL','Limited 2.0'),'SPL · Limited 2.0');
 assert.equal(label('SPL','SPLX'),'SPL · SPLX');
});
