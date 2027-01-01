import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {selectHomepageResults} from '../src/public-result-utils.ts';
import {groupLiveByClass,otherHomepageRecords,recordHolderName,resultEntryNumber} from '../src/public/home-results-model.ts';

const sample=(id,cls,place,value,number)=>({
 id,place,value,
 registration:{participantNumber:number,participant:{firstName:'Иван',lastName:'Тестов',photoUrl:'/portrait.webp'}},
 registrationClass:{class:cls,number:{number}},
});
const gate={id:'gate',name:'Wicket 6-10',unit:'DB',sortOrder:3,direction:{name:'BFSPL',sortOrder:2}};
const limited={id:'limited',name:'Limited 2.0',unit:'DB',sortOrder:1,direction:{name:'SPL',sortOrder:1}};

test('LIVE groups every participant by actual class and ranks every result within that class',()=>{
 const entries=[
  sample('w2',gate,2,113,22),sample('s3',limited,3,139,33),
  sample('w1',gate,1,115.87,21),sample('s1',limited,1,160,11),
  sample('s2',limited,2,149,12),sample('s4',limited,4,132,34),
 ];
 const groups=groupLiveByClass(entries);
 assert.deepEqual(groups.map(g=>g.name),['Limited 2.0','Wicket 6-10']);
 assert.deepEqual(groups.map(g=>g.rows.map(r=>r.id)),[['s1','s2','s3','s4'],['w1','w2']]);
 assert.equal(groups.reduce((total,g)=>total+g.rows.length,0),entries.length,'no result may be truncated');
 assert.equal(resultEntryNumber(entries[2]),21);
 assert.equal(resultEntryNumber({registration:{participantNumber:5}}),5);
 assert.equal(resultEntryNumber({registration:{participantNumber:null}}),null);
});

test('record minis rotate only eligible dB records and never show the hero again',()=>{
 const record=(id,name,direction,value)=>({id,value,class:{id,name,unit:'DB',direction:{name:direction,sortOrder:1}}});
 const rows=[
  record('hero','Unlimited','SPL',180),
  record('one','Limited 2.0','SPL',165),
  record('two','Gate 1-6','BFSPL',164),
  record('three','Gate 6-10','BFSPL',163),
  record('four','Wicket 10+','BFSPL',162),
  record('bass','BassRace 139.9','BassRace',190),
  {...record('storm','Storm Wall','Storm Wall',191),unit:'MPS'},
 ];
 const others=otherHomepageRecords(rows,'hero');
 assert.deepEqual(new Set(others.map(r=>r.id)),new Set(['one','two','three','four']));
 assert.ok(!others.some(r=>r.id==='hero'));
});

test('homepage loads all stage results; class and record carousels have swipe, keyboard and explicit buttons',async()=>{
 const [app,home,scoreboards,member,css]=await Promise.all([
  readFile(new URL('../src/PublicSite.tsx',import.meta.url),'utf8'),
  readFile(new URL('../src/public/PremiumHome.tsx',import.meta.url),'utf8'),
  readFile(new URL('../src/public/HomeScoreboards.tsx',import.meta.url),'utf8'),
  readFile(new URL('../src/participant/MemberDashboard.tsx',import.meta.url),'utf8'),
  readFile(new URL('../src/public/home-results.css',import.meta.url),'utf8'),
 ]);
 assert.match(home,/<LiveClassCarousel rows=\{liveRows\}/);
 assert.match(home,/<RecordMinis rows=\{records\}/);
 assert.doesNotMatch(app,/results\/stage\/'\+encodeURIComponent\(stage.id\)\)\)\.slice\(0,8\)/);
 assert.match(scoreboards,/useCarouselSwipe/);
 assert.match(scoreboards,/onPointerDown/);
 assert.match(scoreboards,/onPointerUp/);
 assert.match(scoreboards,/onKeyDown=\{event=>/);
 assert.match(scoreboards,/aria-label="Следующий слайд"/);
 assert.match(scoreboards,/publicEntityPhotoSource\('PARTICIPANT_PHOTO',participant,getPublicEntityPhotoUrl\)/);
 assert.match(scoreboards,/resultEntryNumber\(row\)/);
 assert.match(scoreboards,/cls.name\|\|'Класс не указан'/);
 assert.match(member,/member-result-place/);
 assert.match(member,/publicResultValue\(r.value\)/);
 assert.match(css,/max-height:540px/);
});

test('the six latest-result cards render in responsive horizontal rows, without altering LIVE scoreboard',async()=>{
 const css=await readFile(new URL('../src/public/home-results.css',import.meta.url),'utf8');
 const page=await readFile(new URL('../src/public/PremiumHome.tsx',import.meta.url),'utf8');
 assert.match(page,/data-home-block="latest-results"/);
 assert.match(page,/latestWinners\.map\(/);
 assert.match(css,/data-home-block="latest-results"\] \.u-mini-results\s*\{\s*display:grid;\s*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(css,/@media\(max-width:900px\)[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/@media\(max-width:630px\)[\s\S]*?grid-template-columns:minmax\(0,1fr\)/);
 assert.match(css,/scoped|LIVE carousel|LIVE scoreboard/i);
});

const homepageWinner=(id,direction,{place=1,value=155,classId=id}={})=>({
 id,place,value,registrationClass:{class:{id:classId,name:id,direction:{name:direction}}},
});
const resultIds=rows=>selectHomepageResults(rows).map(row=>row.id);

test('homepage defaults to 3 SPL / 2 BFSPL / 1 BDW from measured first places',()=>{
 const rows=[homepageWinner('runner','SPL',{place:2}),
  ...Array.from({length:5},(_,i)=>homepageWinner('spl'+i,'SPL',{value:160-i})),
  ...Array.from({length:4},(_,i)=>homepageWinner('bfspl'+i,'BFSPL',{value:140-i})),
  homepageWinner('bdw','BDW'),homepageWinner('bass','BassRace')];
 assert.deepEqual(resultIds(rows),['spl0','spl1','spl2','bfspl0','bfspl1','bdw']);
});

test('homepage fills a missing direction with another measured winner from the same protocol',()=>{
 const spl=Array.from({length:5},(_,i)=>homepageWinner('spl'+i,'SPL',{value:160-i}));
 const rows=[...spl,homepageWinner('bfspl0','BFSPL'),homepageWinner('bfspl1','BFSPL'),
  homepageWinner('duplicate','SPL',{classId:'spl3',value:1}),homepageWinner('Storm','Hurrican')];
 assert.deepEqual(resultIds(rows),['spl0','spl1','spl2','bfspl0','bfspl1','spl3']);
});

test('homepage never invents podiums, duplicates classes or uses non-measurements',()=>{
 const first=homepageWinner('first','BDW SPL');
 const winners=[first,...Array.from({length:5},(_,i)=>homepageWinner('spl'+i,'SPL',{value:160-i}))];
 const disallowed=[homepageWinner('second','SPL',{place:2}),homepageWinner('unmeasured','BDW',{value:null}),homepageWinner('bass','BassRace')];
 for(let count=0;count<=6;count++)assert.equal(resultIds([...winners.slice(0,count),...disallowed]).length,count);
 assert.deepEqual(resultIds([first,first,homepageWinner('repeat','BDW',{classId:'first',value:150})]),['first']);
});

test('homepage records display the official name, not optional profile visibility',()=>{
 const participant=(props)=>({result:{registration:{participant:props}}});
 assert.equal(recordHolderName(participant({lastName:'Иванов',firstName:'Иван',middleName:'Иванович',isPublic:true})),'Иванов Иван Иванович');
 assert.equal(recordHolderName(participant({lastName:'Частный',firstName:'Профиль',isPublic:false})),'Частный Профиль');
 assert.equal(recordHolderName(participant({lastName:'',firstName:''})),'Участник USD');
 assert.equal(recordHolderName({participant:{lastName:'НЕ ПУБЛИКОВАТЬ',firstName:'Тайна'}}),'Участник USD');
 assert.equal(recordHolderName({}),'Участник USD');
});

test('home record podium has one luminous hero and adaptive three/two-card carousel',async()=>{
 const [home,scoreboards,css]=await Promise.all([
  readFile(new URL('../src/public/PremiumHome.tsx',import.meta.url),'utf8'),
  readFile(new URL('../src/public/HomeScoreboards.tsx',import.meta.url),'utf8'),
  readFile(new URL('../src/public/home-records-podium.css',import.meta.url),'utf8'),
 ]);
 assert.match(home,/usd-record-spotlight__value/);
 assert.match(home,/usd-record-spotlight__meta/);
 assert.match(home,/recordHolderName\(best\)/);
 assert.match(home,/home-records-podium\.css/);
 assert.match(scoreboards,/recordHolderName\(r\)/);
 assert.match(scoreboards,/records\.slice\(slide\*perPage,slide\*perPage\+perPage\)/);
 assert.match(scoreboards,/matchMedia\('\(max-width: 680px\)'\)/);
 assert.match(scoreboards,/setPerPage\(media\.matches\?2:3\)/);
 assert.match(scoreboards,/aria-hidden=\{slide!==current\} inert=\{slide!==current\}/);
 assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)!important/);
 assert.match(css,/@media\(max-width:680px\)[\s\S]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)!important/);
 assert.match(css,/prefers-reduced-motion:reduce/);
 assert.doesNotMatch(css,/grid-template-columns:minmax\(0,1fr\)!important/);
});

test('LIVE carousel uses intrinsic row heights and only the active class determines the viewport height',async()=>{
 const css=await readFile(new URL('../src/public/home-results.css',import.meta.url),'utf8');
 const track=css.match(/\.usd-live \.usd-carousel-track\s*\{([^}]+)\}/)?.[1]??'';
 const inactive=css.match(/\.usd-live \.usd-carousel-slide\[aria-hidden="true"\]\s*\{([^}]+)\}/)?.[1]??'';
 const entries=css.match(/\.usd-live \.usd-carousel-slide \.usd-live-class-entries\s*\{([^}]+)\}/)?.[1]??'';
 assert.match(track,/align-items:\s*flex-start/,'do not stretch short classes to match the longest class');
 assert.match(inactive,/\bheight:\s*0\s*;/,'inactive classes must not reserve vertical space');
 assert.match(entries,/align-content:\s*start/,'keep each result at its natural height');
 assert.doesNotMatch(entries,/\bheight:\s*100%/,'do not distribute unused height across results');
 assert.match(css,/\.usd-live-class-entries\{[^}]*max-height:540px;overflow-y:auto/,'long classes remain scrollable');
});
test('homepage winners and class labels use actual imported BassRace discipline, not generic SPL parent',()=>{
 const regular=homepageWinner('Bass Racer','SPL'),cyr=homepageWinner('Басс Рейс 139.9','SPL'),code=homepageWinner('129.9','SPL');
 code.registrationClass.class.code='BASS_RACE_129';
 assert.deepEqual(resultIds([regular,cyr,code]),['Bass Racer']);
 assert.deepEqual(groupLiveByClass([regular,cyr,code]).map(g=>[g.name,g.direction]).sort(),[['129.9','BassRace'],['Bass Racer','SPL'],['Басс Рейс 139.9','BassRace']].sort());
});
