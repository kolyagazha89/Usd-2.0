import { StagesService } from './stages.service';
import { jest } from '@jest/globals';
describe('safe stage templates',()=>{
 const template={id:'old',stageClasses:[{classId:'spl',sortOrder:2,participantLimit:30,customName:null,description:null}]};
 const create=jest.fn<any>().mockImplementation(async ({data}:any)=>({id:'new',...data}));
 const prisma:any={season:{findUnique:jest.fn<any>().mockResolvedValue({id:'new-season',year:2027,status:'DRAFT'})},stage:{findUnique:jest.fn<any>(),findFirst:jest.fn<any>(),create,update:jest.fn()}};
 const audit:any={log:jest.fn()};
 const request:any={user:{sub:'admin',role:'ADMIN'}};
 const dto:any={stageNumber:5,seasonId:'new-season',templateStageId:'old',name:'New stage',date:'2027-06-05T12:00:00Z',status:'DRAFT',registrationOpen:false};
 beforeEach(()=>{jest.clearAllMocks();prisma.stage.findUnique.mockResolvedValue(null);prisma.stage.findFirst.mockResolvedValue(template)});
 it('copies only allowlisted active class settings in the same nested create, not old results or dates',async()=>{
  await new StagesService(prisma,audit).create(dto,request);
  expect(prisma.stage.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{id:'old',isDeleted:false,season:{OR:[{seriesCode:'RU'},{seriesCode:null}]}},select:{stageClasses:expect.objectContaining({where:{isActive:true,class:{isActive:true,direction:{isActive:true}}}})}}));
  const data=(create.mock.calls[0][0] as any).data;
  expect(data).toMatchObject({status:'DRAFT',registrationOpen:false,seasonId:'new-season',stageNumber:5,stageClasses:{create:[{classId:'spl',sortOrder:2,participantLimit:30,customName:null,description:null}]}});
  for(const field of ['registrations','resultsPublishedAt','rulesSnapshot','legacyId','registrationNumbers'])expect(data).not.toHaveProperty(field);
  expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({metadata:expect.objectContaining({templateStageId:'old'})}));
 });
 it('never restores a deleted historical stage when making a template copy',async()=>{
  prisma.stage.findUnique.mockResolvedValue({id:'old-deleted',isDeleted:true});
  await expect(new StagesService(prisma,audit).create(dto,request)).rejects.toThrow();
  expect(create).not.toHaveBeenCalled();expect(prisma.stage.update).not.toHaveBeenCalled();
 });
 it('requires a new closed draft and an existing source with active classes',async()=>{
  const service=new StagesService(prisma,audit);
  await expect(service.create({...dto,status:'PUBLISHED'},request)).rejects.toThrow();
  await expect(service.create({...dto,registrationOpen:true},request)).rejects.toThrow();
  prisma.stage.findFirst.mockResolvedValue(null);
  await expect(service.create(dto,request)).rejects.toThrow();
  prisma.stage.findFirst.mockResolvedValue({stageClasses:[]});
  await expect(service.create(dto,request)).rejects.toThrow();
  expect(create).not.toHaveBeenCalled();
 });
});
