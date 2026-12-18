import test from 'node:test';
import assert from 'node:assert/strict';
import {groupSeasonTitles,seasonClassCaption,seasonDirectionMedalGroups,formatSeasonFinalMeasure} from '../src/public/season-title-gallery.ts';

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

test('season gallery nests published classes in the official catalog order with King separate',async()=>{
 const {groupSeasonTitlesByDirection}=await import('../src/public/season-title-gallery.ts');
 const spl={id:'dir-spl',name:'SPL'},bass={id:'dir-bass',name:'Bass Race'};
 const catalog=[{id:'z-spl',direction:spl},{id:'a-spl',direction:spl},{id:'b-bass',direction:bass}];
 const regular=(classId,className,direction,place=1)=>({...automatic('final',place,classId),className,direction});
 const king={...regular('king-of-bassrace','King of BassRace','BassRace'),nomination:'KING_OF_BASSRACE'};
 const [season]=groupSeasonTitlesByDirection([
  king,regular('a-spl','2x2','SPL'),regular('b-bass','BassRace 129.9','Bass Race'),
  regular('z-spl','Limited 2.0','SPL',3),regular('z-spl','Limited 2.0','SPL'),
 ],catalog);
 assert.deepEqual(season.directions.map(d=>[d.label,d.groups.map(g=>g.classId)]),[
  ['SPL',['z-spl','a-spl']],['Bass Race',['b-bass','king-of-bassrace']],
 ]);
 assert.deepEqual(season.directions[0].groups[0].rows.map(r=>r.place),[1,3]);
 assert.equal(season.directions[1].groups[1].rows[0].nomination,'KING_OF_BASSRACE');
});

test('missing filter catalog does not hide an award or mix different seasons',async()=>{
 const {groupSeasonTitlesByDirection}=await import('../src/public/season-title-gallery.ts');
 const historic={...title(2025,'historic','edition-a',2),className:'Архив',direction:'Историческое направление'};
 const current={...automatic('final',1,'spl'),className:'Limited',direction:'SPL'};
 const seasons=groupSeasonTitlesByDirection([historic,current],[]);
 assert.deepEqual(seasons.map(s=>[s.year,s.directions[0].label,s.directions[0].groups[0].rows[0].place]),[
  [2026,'SPL',1],[2025,'Историческое направление',2],
 ]);
});


test('direction results show all champions first without inventing places or merging the same athlete',()=>{
 const make=(classId,place,participantId,nomination)=>({year:2026,classId,id:classId+'-'+place,place,className:classId,direction:'SPL',participantId,nomination});
 const {places,nominations}=seasonDirectionMedalGroups([
  {id:'limited',classId:'limited',rows:[make('limited',1,'a'),make('limited',3,'b')]},
  {id:'2x2',classId:'2x2',rows:[make('2x2',1,'b'),make('2x2',2,'a')]},
  {id:'nomination',classId:'nomination',rows:[make('nomination',1,'a','KING_OF_BASSRACE')]},
 ]);
 assert.deepEqual(places.map(tier=>[tier.place,tier.rows.map(row=>[row.classId,row.participantId])]),[
  [1,[['limited','a'],['2x2','b']]],[2,[['2x2','a']]],[3,[['limited','b']]],
 ]);
 assert.deepEqual(nominations.map(row=>row.classId),['nomination']);
});

test('formats only a recorded final reading with a known unit; no surrogate for BassRace or manual awards',()=>{
 const final={sourceStageId:'final',className:'Стрит',direction:'SPL',finalMeasure:{value:152.375,unit:'DB'}};
 assert.equal(formatSeasonFinalMeasure(final),'152,375 дБ');
 assert.equal(formatSeasonFinalMeasure({...final,finalMeasure:{value:24.48,unit:'MPS'}}),'24,48 м/с');
 for(const change of [{sourceStageId:null},{finalMeasure:null},{finalMeasure:{value:null,unit:'DB'}},
   {finalMeasure:{value:NaN,unit:'MPS'}},{finalMeasure:{value:100,unit:'OTHER'}},
   {className:'Bass-Race 129.9'},{direction:'Bass Race'},{nomination:'KING_OF_BASSRACE'}]){
  assert.equal(formatSeasonFinalMeasure({...final,...change}),null);
 }
});
