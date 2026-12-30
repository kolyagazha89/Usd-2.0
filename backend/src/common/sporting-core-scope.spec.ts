import { jest } from '@jest/globals';
import { ClassesService } from '../classes/classes.service';
import { ResultsService } from '../results/results.service';

const actor:any={user:{sub:'fixture',role:'ADMIN'}};
const ru={OR:[{seriesCode:'RU'},{seriesCode:null}]};
const stageFilter={season:ru};

function setup(){
 const stage={id:'ru',status:'PUBLISHED',isDeleted:false,resultsPublishedAt:new Date()};
 const stageGet=jest.fn<any>(async({where})=>where.id==='ru'?stage:
  where.season||where.AND?null:{...stage,id:'foreign'});
 const classes:any={stage:{findFirst:stageGet},stageClass:{
  findMany:jest.fn<any>(async()=>[]),
  findUnique:jest.fn<any>(async({where})=>where.AND?null:{id:'foreign-class',isActive:true,class:{isActive:true,direction:{isActive:true}}}),
  create:jest.fn(),update:jest.fn(),updateMany:jest.fn(),
 },class:{findUnique:jest.fn(),findMany:jest.fn()},registrationClass:{count:jest.fn()}};
 classes.$executeRaw=jest.fn();classes.$transaction=jest.fn(async(fn:any)=>fn(classes));
 const results:any={stage:{findUnique:stageGet,findFirst:stageGet,count:jest.fn<any>(async()=>0)},season:{
  findMany:jest.fn<any>(async({where})=>where.OR?[{id:'ru',year:2026}]:[{id:'foreign',year:2027},{id:'ru',year:2026}]),
 },result:{findMany:jest.fn<any>(async()=>[]),findUnique:jest.fn<any>(async({where})=>where.AND?null:{id:'foreign'}),findFirst:jest.fn<any>(async({where})=>where.registration?.stage?.season?null:{id:'foreign',registration:{stage:{id:'foreign'}}})},
 registration:{findUnique:jest.fn<any>(async({where})=>where.AND?null:{id:'foreign',stageId:'foreign'})},
 registrationClass:{findUnique:jest.fn<any>(async({where})=>where.AND?null:{id:'foreign',registration:{stageId:'foreign'}})},
 siteSettings:{findUnique:jest.fn<any>(async()=>null)}};
 return {classes,results,classService:new ClassesService(classes,{log:jest.fn()} as any),resultService:new ResultsService(results,{} as never,{} as never)};
}
it('stage class read and writes reject a foreign direct stage before mutation',async()=>{
 const{classes,classService}=setup();
 await expect(classService.findStageClasses('foreign')).rejects.toMatchObject({status:404});
 await expect(classService.addClassToStage('foreign',{classId:'foreign'},actor)).rejects.toMatchObject({status:404});
 await expect(classService.updateStageClass('foreign','foreign',{isActive:true},actor)).rejects.toMatchObject({status:404});
 await expect(classService.removeClassFromStage('foreign','foreign',actor)).rejects.toMatchObject({status:404});
 await expect(classService.replaceStageClasses('foreign',{classIds:[]},actor)).rejects.toMatchObject({status:404});
 expect(classes.stageClass.create).not.toHaveBeenCalled();expect(classes.stageClass.update).not.toHaveBeenCalled();
});
it('explicit disabled scope cannot query stage class or result rows',async()=>{
 const{classes,results,classService,resultService}=setup();
 for(const scope of ['KZ','INT']){
  await expect((classService.findStageClasses as any)('ru',false,scope)).rejects.toMatchObject({status:404,response:{code:'SPORT_SCOPE_UNAVAILABLE'}});
  await expect((resultService.findByStage as any)('ru',scope)).rejects.toMatchObject({status:404,response:{code:'SPORT_SCOPE_UNAVAILABLE'}});
 }
 expect(classes.stage.findFirst).not.toHaveBeenCalled();expect(results.stage.findUnique).not.toHaveBeenCalled();
});
it('all result direct IDs and admin queries are scoped, not just public stage lookup',async()=>{
 const{resultService,results}=setup();
 await expect(resultService.findOne('foreign')).rejects.toMatchObject({status:404});
 await expect(resultService.findOneAdmin('foreign')).rejects.toMatchObject({status:404});
 await expect(resultService.findByStage('foreign')).rejects.toMatchObject({status:404});
 await expect(resultService.findByStageAdmin('foreign')).rejects.toMatchObject({status:404});
 await expect(resultService.findByRegistration('foreign')).rejects.toMatchObject({status:404});
 await expect(resultService.findByRegistrationClass('foreign')).rejects.toMatchObject({status:404});
 expect(results.result.findMany).not.toHaveBeenCalled();
});
it('Russian public and admin lists retain query-level scope and season board excludes foreign latest year',async()=>{
 const{results,resultService}=setup();
 await resultService.findByStage('ru');
 expect(results.result.findMany).toHaveBeenLastCalledWith(expect.objectContaining({where:{registrationClass:{registration:{stage:stageFilter},number:{stage:stageFilter,registration:{stage:stageFilter}}},registration:{stageId:'ru',stage:expect.objectContaining(stageFilter)}}}));
 await resultService.findByStageAdmin('ru');
 expect(results.result.findMany).toHaveBeenLastCalledWith(expect.objectContaining({where:{registrationClass:{registration:{stage:stageFilter},number:{stage:stageFilter,registration:{stage:stageFilter}}},registration:{stageId:'ru',stage:stageFilter}}}));
 expect(await resultService.publicSeasonBoard()).toMatchObject({year:2026,years:[2026]});
 expect(await resultService.publicSeasonBoard('2027')).toMatchObject({year:null,years:[2026],groups:[]});
});
