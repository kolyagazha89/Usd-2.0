import test from 'node:test';
import assert from 'node:assert/strict';
import {groupSeasonTitles,seasonClassCaption,seasonDirectionMedalGroups,formatSeasonFinalMeasure,seasonTitleResolver,mergeRawSeasonTitlePages,dedupeSeasonTitleRows,seasonTitleCompletion,seasonTitleSelectedClass,seasonTitleSelectionValue,seasonIdFromTitleSelection} from '../src/public/season-title-gallery.ts';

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


const exact=(seriesCode,seasonId,cls='same-class',place=1,id='same-award',year=2026)=>({...title(year,cls,id,place,seriesCode),seriesCode,seasonId,className:cls,direction:'SPL'});
test('same year, class, ID and place across dynamic RU/KZ/BY series never collide',()=>{
 const rows=[exact('RU','r1'),exact('KZ','k1'),exact('BY','b1'),exact('RU','r2')];
 const seasons=groupSeasonTitles(rows);
 assert.equal(seasons.length,4);assert.deepEqual(new Set(seasons.map(s=>s.key)),new Set(['season:r1','season:r2','season:k1','season:b1']));
 assert.equal(dedupeSeasonTitleRows(rows).length,4);assert.ok(seasons.every(s=>s.groups.length===1&&s.groups[0].rows.length===1));
 const ties=[exact('RU','r1','class-a',1),exact('RU','r1','class-b',1),exact('KZ','k1','class-a',1)];
 assert.equal(dedupeSeasonTitleRows(ties).length,3);assert.equal(groupSeasonTitles(ties).find(s=>s.seasonId==='r1').groups.length,2);
});
test('cached legacy identity is promoted only to unique exact season of same series and year, exact duplicate wins',()=>{
 const old={...title(2026,'same-class','same-award',1,'cached'),className:'same-class',direction:'SPL'};
 const oldSecond={...old,place:2,firstName:'cached second'};
 const ru=exact('RU','r1'),kz=exact('KZ','k1'),by=exact('BY','b1');
 const raw=mergeRawSeasonTitlePages([old,oldSecond],[kz,ru,by]);const resolve=seasonTitleResolver(raw);
 assert.equal(resolve(old).key,'season:r1');assert.equal(resolve({...old,seriesCode:'KZ'}).key,'season:k1');
 const visible=dedupeSeasonTitleRows(raw,resolve);assert.equal(visible.length,4);assert.ok(visible.includes(ru));assert.ok(!visible.includes(old));assert.ok(visible.includes(oldSecond));
 const group=groupSeasonTitles(raw).find(s=>s.seasonId==='r1');assert.deepEqual(group.groups[0].rows.map(r=>[r.place,r.firstName]),[[1,'RU'],[2,'cached second']]);
 assert.equal(seasonTitleResolver([kz,by])(old).key,'legacy:RU:2026','foreign exact season cannot claim legacy Russian row');
 assert.equal(seasonTitleResolver([exact('RU','r1','same-class',1,'same-award',2025)])(old).key,'legacy:RU:2026','year must match');
});
test('raw pages retain cached row, can undo prior promotion when a later exact season makes alias ambiguous',()=>{
 const old=title(2026,'same-class','same-award',1,'cached');const r1=exact('RU','r1'),r2=exact('RU','r2');
 const first=mergeRawSeasonTitlePages([old],[r1]);assert.equal(first.length,2);assert.equal(dedupeSeasonTitleRows(first).length,1);
 const later=mergeRawSeasonTitlePages(first,[r2]);const resolver=seasonTitleResolver(later);assert.equal(resolver(old).key,'legacy:RU:2026');
 assert.equal(dedupeSeasonTitleRows(later).length,3);assert.equal(groupSeasonTitles(later).length,3);
});
test('completion follows exact cursor tail and stops at another season even with equal year',()=>{
 const old=title(2026,'class-a','a',1),ru=exact('RU','r1','class-a',1,'a'),kz=exact('KZ','k1','class-a',1,'a'),sameCountry=exact('RU','r2');
 assert.deepEqual(seasonTitleCompletion([old,ru],ru,old,true),{tailKey:'season:r1',targetKey:'season:r1',partialSeasonKey:'season:r1',canComplete:true});
 assert.deepEqual(seasonTitleCompletion([old,ru,kz],kz,old,true),{tailKey:'season:k1',targetKey:'season:r1',partialSeasonKey:'season:k1',canComplete:false});
 assert.equal(seasonTitleCompletion([ru,sameCountry],sameCountry,ru,true).canComplete,false);
 assert.equal(seasonTitleCompletion([ru,kz],kz,kz,false).partialSeasonKey,undefined);
 assert.equal(seasonTitleCompletion([old,ru,sameCountry],sameCountry,old,true).targetKey,'legacy:RU:2026');
});
test('exact share links escape delimiters and old year links resolve only a unique RU season',()=>{
 const rows=[exact('RU','r:1','class:1'),exact('KZ','k1','class:1'),exact('BY','b1','class:1')];const resolve=seasonTitleResolver(rows),seasons=rows.map(resolve),[ru,kz,by]=seasons;
 const link=seasonTitleSelectionValue(ru,'class:1',seasons);assert.equal(link,'season:r%3A1:class%3A1');assert.equal(seasonTitleSelectedClass(link,ru,seasons),'class:1');
 assert.equal(seasonTitleSelectedClass(link,kz,seasons),undefined);assert.equal(seasonTitleSelectedClass('2026:class:1',ru,seasons),'class:1');assert.equal(seasonTitleSelectedClass('2026:class:1',kz,seasons),undefined);assert.equal(seasonTitleSelectedClass('2026:class:1',by,seasons),undefined);
 assert.equal(seasonTitleSelectedClass('season:r%3A1:%',ru,seasons),undefined);
 const ambiguous=resolve(exact('RU','r2'));assert.equal(seasonTitleSelectedClass('2026:class:1',ru,[...seasons,ambiguous]),undefined);
 const old=seasonTitleResolver([])(title(2026,'class:1','id',1));assert.equal(seasonTitleSelectionValue(old,'class:1',[old]),'2026:class:1');
 const explicitLegacy=seasonTitleSelectionValue(old,'class:1',[old,ru,ambiguous]);assert.equal(explicitLegacy,'legacy:RU:2026:class%3A1');assert.equal(seasonTitleSelectedClass(explicitLegacy,old,[old,ru,ambiguous]),'class:1');assert.equal(seasonTitleSelectedClass(explicitLegacy,ru,[ru,kz,by]),'class:1','explicit legacy alias survives unique exact promotion');assert.equal(seasonTitleSelectedClass(explicitLegacy,ru,[old,ru,ambiguous]),undefined,'ambiguous alias remains in legacy bucket');
});

test('malformed exact series never claims legacy RU and exact season filter parses encoded identifiers',()=>{
 const old=title(2026,'same-class','same-award',1);const missing={...exact('KZ','k1'),seriesCode:undefined},invalid={...exact('BY','b1'),seriesCode:'??'};
 const resolve=seasonTitleResolver([old,missing,invalid]);const identities=[old,missing,invalid].map(resolve);
 assert.equal(identities[0].key,'legacy:RU:2026');
 for(const identity of identities.slice(1)){assert.equal(identity.seriesCode,undefined);assert.equal(seasonTitleSelectedClass('2026:same-class',identity,identities),undefined);assert.equal(seasonTitleSelectedClass('legacy:RU:2026:same-class',identity,identities),undefined);}
 assert.equal(seasonIdFromTitleSelection('season:b%3A1:class%3A1'),'b:1');assert.equal(seasonIdFromTitleSelection('2026:class-a'),undefined);assert.equal(seasonIdFromTitleSelection('season:%:class-a'),undefined);assert.equal(seasonIdFromTitleSelection('season:b1:%'),undefined);
});

test('imported generic-direction race titles display and group by discipline without fabricating a reading',async()=>{
 const {groupSeasonTitlesByDirection}=await import('../src/public/season-title-gallery.ts');
 const plain={...automatic('final',1,'plain'),direction:'SPL',className:'Стрит'};
 const named={...automatic('final',1,'named'),direction:'SPL',className:'Басс-рейс 129.9'};
 const coded={...automatic('final',2,'coded'),direction:'SPL',className:'139.9',classCode:'BASS_RACE_139.9'};
 const king={...automatic('final',1,'king-of-bassrace'),direction:'BassRace',className:'King of BassRace',nomination:'KING_OF_BASSRACE'};
 const finalMeasure={value:171.9,unit:'DB'};
 assert.equal(formatSeasonFinalMeasure({...named,finalMeasure}),null);
 assert.equal(formatSeasonFinalMeasure({...coded,finalMeasure}),null);
 assert.equal(seasonClassCaption(coded),'BassRace · 139.9');
 assert.equal(seasonClassCaption(named),'Басс-рейс 129.9');
 const catalog=[{id:'plain',direction:{id:'spl',name:'SPL'}},{id:'named',name:named.className,direction:{id:'spl',name:'SPL'}},{id:'coded',name:coded.className,code:coded.classCode,direction:{id:'spl',name:'SPL'}}];
 for(const c of [catalog,[]]){
  const [season]=groupSeasonTitlesByDirection([plain,named,coded,king],c);
  const race=season.directions.find(d=>d.id==='bassrace');
  assert.deepEqual(new Set(race.groups.flatMap(g=>g.rows.map(r=>r.id))),new Set([named.id,coded.id,king.id]));
  assert.deepEqual(season.directions.find(d=>d.id==='spl').groups.flatMap(g=>g.rows.map(r=>r.id)),[plain.id]);
  assert.equal(race.groups.find(g=>g.classId==='coded').rows[0].place,2);
 }
});
