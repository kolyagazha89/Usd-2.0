import { filterEmbeddedRussianRecords } from './record-series-provenance';
import { jest } from '@jest/globals';
import { RecordsService } from './records.service';

const fixture=(id:string,series:string|null=null,seasonSeries:string|null=null)=>{
 const season={id:'season-'+id,seriesCode:seasonSeries};
 const stage={id:'stage-'+id,seasonId:season.id,season};
 const registration={id:'reg-'+id,stage,car:{isPublic:true,isActive:true}};
 const result={id:'result-'+id,registrationId:registration.id,registrationClassId:'rc-'+id,registration,registrationClass:{id:'rc-'+id,registrationId:registration.id,classId:'shared',number:{id:'number-'+id,registrationId:registration.id,stageId:stage.id}}};
 return {id,resultId:result.id,seriesCode:series,classId:'shared',seasonId:season.id,stageId:stage.id,stage,result,class:{id:'shared',name:'SPL',direction:{name:'SPL'}}};
};
function setup(rows:any[]){
 const prisma:any={record:{findMany:jest.fn<any>(async()=>rows),findUnique:jest.fn<any>(async({where})=>rows.find(r=>r.id===where.id)??null)},
  class:{findUnique:jest.fn<any>(async()=>({id:'shared'}))},
  siteSettings:{findUnique:jest.fn<any>(async()=>({catalogs:{}}))}};
 return {service:new RecordsService(prisma),prisma};
}
it('hides foreign and contradictory provenance while preserving proven legacy RU and explicit RU',async()=>{
 const legacy=fixture('legacy'),ru=fixture('ru','RU','RU');
 const foreign=fixture('kz','KZ','KZ'),intHost=fixture('int','INT','INT');
 const mismatchSeries=fixture('mismatch-series','RU','KZ');
 const mismatchStage=fixture('mismatch-stage');mismatchStage.stageId='different-stage';
 const mismatchSeason=fixture('mismatch-season');mismatchSeason.seasonId='different-season';
 const mismatchClass=fixture('mismatch-class');mismatchClass.classId='wrong-class';
 const mismatchReg=fixture('mismatch-reg');mismatchReg.result.registrationClass.registrationId='other-reg';
 const detached={...fixture('detached'),result:null,resultId:null};
 const unproven={...fixture('unproven'),resultId:null};
 const {service,prisma}=setup([legacy,ru,foreign,intHost,mismatchSeries,mismatchStage,mismatchSeason,mismatchClass,mismatchReg,detached,unproven]);
 for(const rows of [await service.findAll(),await service.findCurrent(),await service.findByClass('shared')]){
  expect(rows.map(r=>r.id)).toEqual(['legacy','ru']);
 }
 expect(prisma.record.findMany).toHaveBeenLastCalledWith(expect.objectContaining({where:expect.objectContaining({
  OR:[{seriesCode:'RU'},{seriesCode:null}],
  result:expect.objectContaining({registration:{stage:expect.objectContaining({season:{OR:[{seriesCode:'RU'},{seriesCode:null}]}})}}),
 })}));
 for(const row of [foreign,intHost,mismatchSeries,mismatchStage,mismatchSeason,mismatchClass,mismatchReg,detached,unproven]){
  await expect(service.findOne(row.id)).rejects.toMatchObject({status:404});
 }
 expect((await service.findOne('ru')).id).toBe('ru');
});
it('season reader verifies actual source season and rejects explicit disabled scope before querying',async()=>{
 const {service,prisma}=setup([fixture('a'),fixture('b')]);
 expect((await service.findBySeason('season-a')).map(r=>r.id)).toEqual(['a']);
 prisma.record.findMany.mockClear();
 await expect((service.findAll as any)('KZ')).rejects.toMatchObject({status:404,response:{code:'SPORT_SCOPE_UNAVAILABLE'}});
 await expect((service.findCurrent as any)(undefined,['RU','RU'])).rejects.toMatchObject({status:400,response:{code:'SPORT_SCOPE_INVALID'}});
 expect(prisma.record.findMany).not.toHaveBeenCalled();
});

it('a public protocol cannot embed a foreign or contradictory record',()=>{
 const source={id:'result',registrationId:'reg',registrationClassId:'rc',registration:{id:'reg',stage:{id:'stage',seasonId:'season',season:{id:'season',seriesCode:null}}},registrationClass:{id:'rc',registrationId:'reg',number:{id:'number',registrationId:'reg',stageId:'stage'},class:{id:'shared'}},records:[
  {resultId:'result',seriesCode:null,stageId:'stage',seasonId:'season',classId:'shared'},
  {resultId:'result',seriesCode:'KZ',stageId:'stage',seasonId:'season',classId:'shared'},
  {resultId:'result',seriesCode:'RU',stageId:'different',seasonId:'season',classId:'shared'},
  {resultId:'result',seriesCode:'RU',stageId:'stage',seasonId:'different',classId:'shared'},
  {resultId:'different',seriesCode:'RU',stageId:'stage',seasonId:'season',classId:'shared'},
 ]};
 expect(filterEmbeddedRussianRecords(source)).toEqual([source.records[0]]);
 expect(filterEmbeddedRussianRecords({...source,registrationClass:{...source.registrationClass,registrationId:'foreign'}})).toEqual([]);
 expect(filterEmbeddedRussianRecords({...source,registrationId:'foreign'})).toEqual([]);
});
