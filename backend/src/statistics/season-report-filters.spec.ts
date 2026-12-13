import {appliedSeasonFilters,seasonReportFacets,scopeSeasonEntries,type ScopedSeasonRecord} from './season-report-filters';
import type {SeasonRegistration} from './season-summary';

const option=(id:string,name=id)=>({id,name,sortOrder:1});
const spl=option('spl','SPL'),bass=option('bass','BassRace');
const cls=(id:string,direction=spl)=>({...option(id),direction});
const entry=(id:string,klass=cls('limited'))=>({
 id,classId:klass.id,numberId:id,class:klass,results:[{id:'result-'+id,place:1}],
});
const reg=(id:string,teamId:string|null,classes:SeasonRegistration['classes'],extra:Partial<SeasonRegistration>={}):SeasonRegistration=>({
 id,stageId:'stage',participantId:'person-'+id,status:'ACTIVE',participantNumber:1,source:'ON_SITE',
 teamIdAtInspection:teamId,teamNameAtInspection:teamId==='t1'?'USD Team':null,
 participant:{city:'Tyumen',createdAt:new Date(),team:'USD Team'},classes,...extra,
});
const rows=[
 reg('a','t1',[entry('a'),entry('a2',cls('br',bass))]),
 reg('b',null,[entry('b')]),
 reg('c','t2',[entry('c',cls('unlimited'))]),
 reg('d','t1',[entry('d')],{status:'CANCELLED'}),
];
const records=rows.flatMap(row=>row.classes.map<ScopedSeasonRecord>(choice=>({
 id:'record-'+choice.id,seasonId:'season',stageId:'stage',resultId:choice.results[0].id,
 classId:choice.classId,class:{direction:choice.class.direction},
}))).concat({
 id:'unlinked',seasonId:'season',stageId:'stage',resultId:null,classId:'limited',class:{direction:spl},
});
describe('season report discipline, class and historical team filters',()=>{
 it('lists in-scope catalogue options and only teams actually recorded at inspection',()=>{
  const facets=seasonReportFacets(rows);
  expect(facets.directions.map(x=>x.id)).toEqual(['bass','spl']);
  expect(facets.classes.map(x=>[x.directionId,x.id])).toEqual([['bass','br'],['spl','limited'],['spl','unlimited']]);
  expect(facets.teams).toEqual([{id:'t1',name:'USD Team'}]);
 });
 it('intersects filters without crediting unrelated class results or a present-day team',()=>{
  const f={directionId:'spl',classId:'limited',teamId:'t1'};
  const scoped=scopeSeasonEntries(rows,records,f);
  expect(scoped.registrations.map(r=>[r.id,r.classes.map(c=>c.id)])).toEqual([['a',['a']],['d',['d']]]);
  expect(scoped.records.map(r=>r.id)).toEqual(['record-a']);
 });
 it('allows class alone, rejects direction/class mismatches and never attributes an unlinked record to a team',()=>{
  const facets=seasonReportFacets(rows);
  expect(appliedSeasonFilters(facets,{classId:'limited'})).toMatchObject({class:{id:'limited',name:'limited'}});
  expect(appliedSeasonFilters(facets,{directionId:'bass',classId:'limited'})).toBeNull();
  expect(appliedSeasonFilters(facets,{teamId:'t2'})).toBeNull();
  expect(scopeSeasonEntries(rows,records,{classId:'limited'}).records.map(r=>r.id)).toContain('unlinked');
 });
});
