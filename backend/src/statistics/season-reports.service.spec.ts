import {jest} from '@jest/globals';
import {BadRequestException} from '@nestjs/common';
import {SeasonReportsService} from './season-reports.service';

const ID='00000000-0000-4000-8000-000000000001';
describe('SeasonReportsService comparison safety',()=>{
 it('rejects a season compared with itself before any database reads',async()=>{
  const db:any={season:{findMany:jest.fn()},stage:{findMany:jest.fn()},registration:{findMany:jest.fn()},record:{findMany:jest.fn()}};
  const service=new SeasonReportsService(db);
  await expect(service.getReport(ID,ID)).rejects.toBeInstanceOf(BadRequestException);
  expect(db.season.findMany).not.toHaveBeenCalled();
  expect(db.stage.findMany).not.toHaveBeenCalled();
 });
 it('rejects invalid season keys before executing bulk report queries',async()=>{
  const db:any={season:{findMany:jest.fn()},stage:{findMany:jest.fn()},registration:{findMany:jest.fn()},record:{findMany:jest.fn()}};
  const service=new SeasonReportsService(db);
  await expect(service.getReport('invalid',undefined)).rejects.toBeInstanceOf(BadRequestException);
  await expect(service.getReport(ID,'../invalid')).rejects.toBeInstanceOf(BadRequestException);
  expect(db.season.findMany).not.toHaveBeenCalled();
 });
 it('scopes large batch reads to the correct stage season without duplicate person counts',async()=>{
  const old='00000000-0000-4000-8000-000000000002';
  const stage=(sid:string,id:string)=>({id,seasonId:sid,stageNumber:1,name:id,status:'COMPLETED',date:new Date('2026-05-01')});
  const registration=(id:string,stageId:string,participantId:string)=>({
   id,stageId,participantId,status:'ACTIVE',participantNumber:2,
   teamIdAtInspection:null,teamNameAtInspection:null,
   participant:{createdAt:new Date('2020-01-01'),city:null,team:null},classes:[],
  });
  const db:any={
   season:{findMany:jest.fn()},stage:{findMany:jest.fn()},
   registration:{findMany:jest.fn()},record:{findMany:jest.fn()},
   $queryRaw:jest.fn<any>().mockResolvedValue([{year:2026,priorStageCount:0,priorStagesWithResults:0,returningAthletes:0},{year:2025,priorStageCount:0,priorStagesWithResults:0,returningAthletes:0}]),
  };
  db.season.findMany.mockResolvedValue([
    {id:ID,name:'2026',year:2026},{id:old,name:'2025',year:2025},
  ]);
  db.stage.findMany.mockResolvedValue([stage(ID,'new-stage'),stage(old,'old-stage')]);
  db.registration.findMany.mockResolvedValue([
    registration('r1','new-stage','p1'),registration('r2','new-stage','p1'),
    registration('r3','old-stage','p2'),registration('r4','old-stage','p3'),
  ]);
  db.record.findMany.mockResolvedValue([]);
  db.$transaction=jest.fn<any>().mockImplementation(async fn=>fn({...db,$queryRaw:async()=>[]}));
  const data:any=await new SeasonReportsService(db).getReport(ID,old);
  expect(data.report.totals).toMatchObject({registered:1,registrations:2,stages:1});
  expect(data.comparison.baseline.totals).toMatchObject({registered:2,registrations:2,stages:1});
  expect(data.report.stages.map((s:any)=>s.id)).toEqual(['new-stage']);
  expect(data.comparison.baseline.stages.map((s:any)=>s.id)).toEqual(['old-stage']);
  for(const key of ['season','stage','registration','record']){
   expect(db[key].findMany).toHaveBeenCalledTimes(1);
  }
 });
});

describe('SeasonReportsService selected stages',()=>{
 const old='00000000-0000-4000-8000-000000000002';
 const stage=(seasonId:string,id:string,stageNumber:number)=>({id,seasonId,stageNumber,name:id,status:'COMPLETED',date:new Date('2026-05-01')});
 function fixture(){
  const stages=[stage(ID,'included',1),stage(ID,'excluded',2),stage(old,'baseline-one',1)];
  const db={
   $queryRaw:jest.fn<any>().mockResolvedValue([{year:2026,priorStageCount:0,priorStagesWithResults:0,returningAthletes:0},{year:2025,priorStageCount:0,priorStagesWithResults:0,returningAthletes:0}]),
   season:{findMany:jest.fn<any>().mockResolvedValue([{id:ID,year:2026},{id:old,year:2025}])},
   stage:{findMany:jest.fn<any>().mockResolvedValue(stages)},
   registration:{findMany:jest.fn<any>().mockResolvedValue(stages.map(s=>({
    id:'registration-'+s.id,stageId:s.id,participantId:'person-'+s.id,status:'ACTIVE',participantNumber:1,source:'ON_SITE',
    participant:{city:s.id},classes:[],
   })))},
   record:{findMany:jest.fn<any>().mockResolvedValue([...stages.map(s=>({
    id:'record-'+s.id,seasonId:s.seasonId,stageId:s.id,class:{direction:{name:'SPL'}},
   })),{id:'unattributed',stageId:null,seasonId:ID,class:{direction:{name:'SPL'}}}])},
   $transaction:jest.fn<any>(),
  };
  db.$transaction.mockImplementation(async fn=>fn({...db,$queryRaw:jest.fn<any>().mockResolvedValue([
   ...stages.map(s=>({id:'record-'+s.id})),{id:'unattributed'},
  ])}));
  return db;
 }
 it('uses the same stage selection for totals, tables, geography and the comparison',async()=>{
  const db=fixture();
  const data=await new SeasonReportsService(db as any).getReport(ID,old,'1');
  expect(data.availableStages.map(s=>s.id)).toEqual(['included','excluded']);
  expect(data.report.stages.map(s=>s.id)).toEqual(['included']);
  expect(data.report.totals).toMatchObject({stages:1,registered:1,records:1});
  expect(data.report.participation.cities).toEqual([{name:'included',participants:1}]);
  expect(data.comparison?.baseline.stages.map(s=>s.id)).toEqual(['baseline-one']);
  expect(db.record.findMany).toHaveBeenCalledTimes(1);
  expect(db.$transaction.mock.calls[0][1]).toEqual({isolationLevel:'RepeatableRead'});
  expect(db.record.findMany.mock.calls[0][0].where.id.in).toContain('record-included');
 });
 it('queries one history batch for the selected stages and uses unrestricted earlier results',async()=>{
  const db=fixture();
  const inputs=[
   {id:'active',stageId:'included',participantId:'kept',status:'ACTIVE',participant:{city:null},classes:[
    {classId:'same',numberId:'n1',class:{id:'same',name:'Limited',sortOrder:1,direction:{id:'dir',name:'SPL',sortOrder:1}},results:[{id:'one',place:1,verificationStatus:'NOT_REQUIRED'}]},
    {classId:'same',numberId:'n2',class:{id:'same',name:'Limited',sortOrder:1,direction:{id:'dir',name:'SPL',sortOrder:1}},results:[{id:'two',place:2,verificationStatus:'NOT_REQUIRED'}]},
   ]},
   {id:'excluded',stageId:'excluded',participantId:'other',status:'ACTIVE',participant:{city:null},classes:[]},
  ];
  db.registration.findMany.mockResolvedValue(inputs);
  db.$queryRaw.mockResolvedValue([{year:2026,priorStageCount:2,priorStagesWithResults:1,returningAthletes:1}]);
  const data=await new SeasonReportsService(db as any).getReport(ID,undefined,'1',{directionId:'dir'});
  expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  const [query,values]=db.$queryRaw.mock.calls[0];
  expect(query.join('')).toMatch(/s.year < \(SELECT max\(year\) FROM scope\)/);
  expect(query.join('')).not.toMatch(/teamIdAtInspection|classId|stageNumber/);
  expect(JSON.parse(values)).toEqual([{year:2026,participantIds:['kept']}]);
  expect(data.report.retention).toEqual({measuredAthletes:1,withPriorResult:1,withoutPriorResult:0,priorStageCount:2,priorStagesWithResults:1});
  expect(JSON.stringify(data.report.retention)).not.toContain('kept');
 });
 it('never compares against an incomplete baseline as if the missing stage had zero attendance',async()=>{
  const data=await new SeasonReportsService(fixture() as any).getReport(ID,old,'1,2');
  expect(data.comparison).toBeUndefined();
  expect(data.report.stages).toHaveLength(2);
  expect(data.comparisonUnavailable).toEqual({missingStageNumbers:[2]});
 });
 it('rejects invalid stage filters before reading data, and unknown stages instead of showing zeroes',async()=>{
  const db=fixture();
  const service=new SeasonReportsService(db as any);
  for(const value of ['1,','0','1,1','2.0',['1']]){
   await expect(service.getReport(ID,undefined,value)).rejects.toBeInstanceOf(BadRequestException);
  }
  expect(db.season.findMany).not.toHaveBeenCalled();
  await expect(service.getReport(ID,undefined,'3')).rejects.toBeInstanceOf(BadRequestException);
 });
});
