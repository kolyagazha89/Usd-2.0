import { jest } from '@jest/globals';
import { SeasonsService } from '../seasons/seasons.service';
import { StagesService } from '../stages/stages.service';
import { StagesController } from '../stages/stages.controller';
import { SeasonsController } from '../seasons/seasons.controller';

const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];
const seasons=[null,'RU','KZ','INT'].map((seriesCode,i)=>({id:ids[i],year:2024+i,seriesCode,status:'ACTIVE',name:'season'+i}));
const stages=seasons.map((season,i)=>({id:'stage-'+i,seasonId:season.id,season,stageNumber:1,name:season.name,city:'City',date:new Date('2027-01-01'),status:'PUBLISHED',isDeleted:false,registrationOpen:true,resultsPublishedAt:null}));
function matchesSeason(row:any,where:any):boolean{
 return !where||(!where.id||where.id===row.id)&&(where.year===undefined||where.year===row.year)&&
 (!where.OR||where.OR.some((part:any)=>part.seriesCode===row.seriesCode))&&
 (!where.AND||where.AND.every((part:any)=>matchesSeason(row,part)));
}
function matchesStage(row:any,where:any):boolean{
 return !where||(!where.id||where.id===row.id)&&matchesSeason(row.season,where.season)&&
 (!where.AND||where.AND.every((part:any)=>matchesStage(row,part)));
}
function setup(){
 const prisma:any={season:{
  findMany:jest.fn<any>(async({where})=>seasons.filter(s=>matchesSeason(s,where)).sort((a,b)=>b.year-a.year)),
  findUnique:jest.fn<any>(async({where})=>seasons.find(s=>matchesSeason(s,where))??null),
  create:jest.fn<any>(async({data})=>({id:'new',...data})),
 },stage:{
  findMany:jest.fn<any>(async({where})=>stages.filter(s=>matchesStage(s,where))),
  findFirst:jest.fn<any>(async({where})=>stages.find(s=>matchesStage(s,where))??null),
  findUnique:jest.fn(),create:jest.fn(),update:jest.fn(),updateMany:jest.fn(),
 },competitionSeries:{findUnique:jest.fn<any>(async()=>({isEnabled:true}))}};
 prisma.$executeRaw=jest.fn<any>().mockResolvedValue(1);
 prisma.$transaction=jest.fn<any>().mockImplementation(async fn=>fn(prisma));
 const audit:any={log:jest.fn()};
 const seasonService=new SeasonsService(prisma,audit),stageService=new StagesService(prisma,audit);
 return {prisma,seasonService,stageService,
  seasonsController:new SeasonsController(seasonService),stagesController:new StagesController(stageService,{} as never,{} as never,{} as never,{} as never)};
}
it.each(['KZ','INT','US','ru','',null,['RU','RU'],['RU','KZ']])('rejects explicit unsupported/invalid scope %p before querying',async scope=>{
 const {prisma,seasonService,stageService}=setup();
 const outcome=scope==='KZ'||scope==='INT'?{status:404,response:{code:'SPORT_SCOPE_UNAVAILABLE'}}:{status:400,response:{code:'SPORT_SCOPE_INVALID'}};
 await expect((seasonService.findAll as any)(scope)).rejects.toMatchObject(outcome);
 await expect((stageService.findPublished as any)(scope)).rejects.toMatchObject(outcome);
 await expect(stageService.findPublishedCalendar({scope} as any)).rejects.toMatchObject(outcome);
 expect(prisma.season.findMany).not.toHaveBeenCalled();expect(prisma.stage.findMany).not.toHaveBeenCalled();
 expect(prisma.competitionSeries.findUnique).not.toHaveBeenCalled();
});
it('keeps RU and null legacy together and never returns disabled direct IDs',async()=>{
 const{seasonService,stageService}=setup();
 expect((await seasonService.findAll()).map(s=>s.id)).toEqual([ids[1],ids[0]]);
 expect((await (stageService.findPublished as any)('RU')).map((s:any)=>s.id)).toEqual(['stage-0','stage-1']);
 await expect(seasonService.findOne(ids[2])).rejects.toThrow();
 await expect(stageService.findPublishedOne('stage-2')).rejects.toThrow();
 expect((await seasonService.findOne(ids[0])).id).toBe(ids[0]);
});
it('uses exact season identity and rejects foreign cursor',async()=>{
 const{stageService}=setup();
 expect((await stageService.findPublishedCalendar({season:'ALL'})).data.map(s=>s.id)).toEqual(['stage-0','stage-1']);
 expect((await stageService.findPublishedCalendar({seasonId:ids[1]} as any)).data.map(s=>s.id)).toEqual(['stage-1']);
 expect((await stageService.findPublishedCalendar({seasonId:ids[2]} as any)).data).toEqual([]);
 await expect(stageService.findPublishedCalendar({season:'ALL',cursor:'stage-2'})).rejects.toMatchObject({status:400,response:{code:'SPORT_CURSOR_INVALID'}});
});
it('new RU season writes explicit scope and rejects ambiguous or foreign writes',async()=>{
 const{prisma,seasonService,stageService}=setup();
 const actor:any={user:{sub:'admin',role:'ADMIN'}};
 await seasonService.create({year:2030,name:'Новое',scope:'RU'} as any,actor);
 expect(prisma.season.create).toHaveBeenCalledWith({data:expect.objectContaining({seriesCode:'RU'})});
 await expect(seasonService.create({year:2031,name:'Wrong',scope:'KZ'} as any,actor)).rejects.toThrow();
 await expect((seasonService.create as any)({year:2031,name:'Wrong',scope:'RU'},actor,'RU')).rejects.toThrow();
 await expect(stageService.create({name:'Wrong',date:'2027-01-01',seasonId:ids[2]},actor)).rejects.toThrow();
 await expect(stageService.update('stage-2',{name:'Wrong'},actor)).rejects.toThrow();
 await expect(stageService.remove('stage-2',actor)).rejects.toThrow();
 expect(prisma.stage.create).not.toHaveBeenCalled();expect(prisma.stage.update).not.toHaveBeenCalled();expect(prisma.season.create).toHaveBeenCalledTimes(1);
});
it('controller cannot accept bracket aliases or silently drop a season filter outside calendar',async()=>{
 const{prisma,stagesController,seasonsController}=setup();
 await expect(async()=>stagesController.findPublished({'scope[]':'KZ'} as any)).rejects.toMatchObject({status:400});
 await expect(async()=>stagesController.findPublished({seasonId:ids[2]} as any)).rejects.toMatchObject({status:400});
 await expect(async()=>(seasonsController.findAll as any)({'scope[x]':'INT'})).rejects.toMatchObject({status:400});
 for(const key of ['season[]','season.foo','seasonId[x]','cursor[]','VIEW']){
  await expect(async()=>stagesController.findPublished({view:'calendar',[key]:'2095'} as any)).rejects.toMatchObject({status:400});
 }
 expect(prisma.stage.findMany).not.toHaveBeenCalled();expect(prisma.season.findMany).not.toHaveBeenCalled();
});
