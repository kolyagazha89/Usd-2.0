import { buildPublicSeasonBoard, createPublicSeasonBoard } from './public-season-board';
const version='publication-v1@legal-document-photoProfileConsent-a';
const participant=(id:string,extra:Record<string,unknown>={})=>({id,firstName:'Иван',lastName:id,middleName:null,city:'Тюмень',team:'USD',isPublic:true,publicationConsent:{identity:true,results:true,city:true,team:false},publicationConsentAt:new Date(),publicationConsentVersion:version,publicationRestrictions:null,...extra});
const row=(p:ReturnType<typeof participant>,value:number,unit='DB',name='SPL 1',direction='SPL',code='SPL1')=>({id:p.id+'-'+value,unit,value,registration:{participant:p,stage:{id:'s',name:'Этап',date:new Date('2026-01-01')}},registrationClass:{class:{id:name,name,code,direction:{name:direction}}}});
describe('public season measurements',()=>{
 it('keeps only permitted personal results and one best per class and unit, with shared places',()=>{
 const rows=[row(participant('a'),140),row(participant('a'),145),row(participant('b'),145),row(participant('c'),143),row(participant('private',{isPublic:false}),180),row(participant('denied',{publicationConsent:{identity:true,results:false}}),190),row(participant('old',{publicationConsentVersion:'publication-v1@legal-document-photoProfileConsent-old'}),200),row(participant('race'),150,'DB','BassRace','BassRace'),row(participant('other'),10,'OTHER'),row(participant('wind'),20,'MPS','Hurricane','Hurricane')];
 const board=buildPublicSeasonBoard(rows,version);
 const spl=board.groups.find(g=>g.className==='SPL 1')!;
 expect(spl.rows.map(x=>[x.participantId,x.value,x.place])).toEqual([['a',145,1],['b',145,1],['c',143,3]]);
 expect(board.groups).toHaveLength(2);
 expect(board.statistics.participants).toBe(6);
 expect(board.statistics.teams).toBe(0);
 expect(JSON.stringify(board)).not.toMatch(/publicationConsent|private|denied|old/);
 });
 it('fails closed without an approved publication document',()=>expect(buildPublicSeasonBoard([row(participant('a'),140)],null).groups).toEqual([]));
 it('limits each group but counts all eligible athletes',()=>{
 const group=buildPublicSeasonBoard(Array.from({length:35},(_,i)=>row(participant('p'+i),140+i)),version).groups[0];
 expect(group.total).toBe(35);expect(group.rows).toHaveLength(30);
 });
});

describe('season geography consent and counting',()=>{
 it('counts unique published athletes by explicitly permitted city, not measurements',()=>{
  const a=participant('a'),b=participant('b',{city:' тюмень '}),c=participant('c',{city:'Омск',publicationConsent:{identity:true,results:true,city:false}});
  const board=buildPublicSeasonBoard([row(a,140),row(a,150),row(b,145),row(c,144)],version);
  expect(board.cityCounts).toEqual([{name:'Тюмень',participants:2}]);
  expect(board.statistics.cities).toBe(1);
 });
});

it('keeps global positions, including a tie across page boundaries', () => {
 const aggregate = createPublicSeasonBoard(version);
 const points = Array.from({length:35},(_,i)=>row(participant('athlete-'+i),150));
 aggregate.add(points.slice(0,20));
 aggregate.add(points.slice(20));
 const group=aggregate.finish('SPL 1|DB',30).groups[0];
 expect(group.total).toBe(35);
 expect(group.offset).toBe(30);
 expect(group.rows.map(result=>result.place)).toEqual([1,1,1,1,1]);
});

it('keeps similar-looking custom classes in SPL statistics and rejects explicit BassRace', () => {
 const board=buildPublicSeasonBoard([
  row(participant('en'),141,'DB','SPL Bass Racer','SPL','SPL_CUSTOM'),
  row(participant('ru'),140,'DB','Бас-рейсер','SPL','SPL_CUSTOM_RU'),
  row(participant('code'),139,'DB','129.9','SPL','USD_BASS-RACER_129'),
  row(participant('bass'),129,'DB','129.9','SPL','USD_BASS-RACE_129'),
 ],version);
 expect(board.groups.map(g=>g.rows[0].participantId).sort()).toEqual(['code','en','ru']);
});

it('excludes a previously frozen renamed class only for its protected stage',()=>{
 const first=row(participant('protected'),159,'DB','SPL Custom Racer');
 const ordinary=row(participant('ordinary'),120,'DB','SPL Custom Racer');
 const stored={...first,registration:{...first.registration,stage:{
  ...first.registration.stage,metadata:{protectedBassRaceClassIdsV2:[first.registrationClass.class.id]},
 }}};
 const board=buildPublicSeasonBoard([stored,ordinary],version);
 expect(board.groups[0].rows.map(r=>r.participantId)).toEqual(['ordinary']);
 expect(board.statistics.measurements).toBe(2);
 expect(JSON.stringify(board)).not.toContain('protectedBassRaceClassIdsV2');
});
