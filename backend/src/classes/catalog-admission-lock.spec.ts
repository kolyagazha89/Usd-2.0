import {jest} from '@jest/globals';
import {ClassesService} from './classes.service';
import type {PrismaService} from '../prisma/prisma.service';
import type {AuditService} from '../common/audit/audit.service';

const actor={user:{sub:'fixture',role:'ADMIN'}} as any;
const stageId='stage',classId='class';
function setup(){
 const events:string[]=[];
 const row={id:'stage-class',isActive:true,class:{isActive:true,direction:{isActive:true}},participantLimit:10};
 const tx={
  $executeRaw:jest.fn<any>(async(parts:TemplateStringsArray)=>{events.push(parts.join('').includes('lock_shared')?'shared':'lock')}),
  stage:{findFirst:jest.fn<any>(async()=>({id:stageId}))},
  stageClass:{findUnique:jest.fn<any>(async()=>{events.push('fresh-class');return row}),findMany:jest.fn<any>(async()=>[row]),update:jest.fn<any>(async()=>row),updateMany:jest.fn<any>(async()=>({count:0})),create:jest.fn<any>(async()=>row)},
  registrationClass:{count:jest.fn<any>(async()=>{events.push('fresh-count');return 5})},
  result:{count:jest.fn<any>(async()=>0)},record:{count:jest.fn<any>(async()=>0)},
  direction:{findUnique:jest.fn<any>(async()=>({id:'direction',isActive:true})),update:jest.fn<any>(async()=>({id:'direction'}))},
  class:{findUnique:jest.fn<any>(async()=>({id:classId,isActive:true,direction:{isActive:true},directionId:'direction',unit:'DB'})),findMany:jest.fn<any>(async()=>[{id:classId}]),count:jest.fn<any>(async()=>1),update:jest.fn<any>(async()=>({id:classId}))},
 };
 const prisma={...tx,$transaction:jest.fn<any>(async(fn)=>fn(tx))};
 const svc=new ClassesService(prisma as unknown as PrismaService,{log:jest.fn()} as unknown as AuditService);
 return {svc,prisma,tx,row,events};
}
describe('catalog mutation admission protocol',()=>{
 it('checks participant cap after stage lock and shared catalog lock, rejects stale lower cap',async()=>{
  const {svc,tx,events}=setup();
  await expect(svc.updateStageClass(stageId,classId,{participantLimit:4},actor)).rejects.toMatchObject({status:400});
  expect(events).toEqual(['lock','shared','fresh-class','fresh-count']);
  expect(tx.stageClass.update).not.toHaveBeenCalled();
 });
 it('checks stage restore against active global catalog only after locks',async()=>{
  const {svc,tx,events}=setup();
  tx.class.findUnique.mockImplementationOnce(async()=>{events.push('fresh-global');return {isActive:false,direction:{isActive:true}}});
  await expect(svc.addClassToStage(stageId,{classId},actor)).rejects.toMatchObject({status:404});
  expect(events).toEqual(['lock','shared','fresh-global']);
  expect(tx.stageClass.create).not.toHaveBeenCalled();expect(tx.stageClass.update).not.toHaveBeenCalled();
 });
 it.each(['add','restore','update','remove','replace'])('holds stage and catalog lock before %s write',async mode=>{
  const {svc,tx,row,events}=setup();
  if(mode==='restore')row.isActive=false;
  if(mode==='add')tx.stageClass.findUnique.mockResolvedValueOnce(null);
  switch(mode){
   case 'add':case 'restore':await svc.addClassToStage(stageId,{classId},actor);break;
   case 'update':await svc.updateStageClass(stageId,classId,{sortOrder:1},actor);break;
   case 'remove':await svc.removeClassFromStage(stageId,classId,actor);break;
   case 'replace':await svc.replaceStageClasses(stageId,{classIds:[classId]},actor);break;
  }
  expect(events.slice(0,2)).toEqual(['lock','shared']);
  const write=mode==='add'?tx.stageClass.create:mode==='replace'?tx.stageClass.updateMany:tx.stageClass.update;
  expect(write).toHaveBeenCalled();
  expect(write.mock.invocationCallOrder[0]).toBeGreaterThan(tx.$executeRaw.mock.invocationCallOrder[1]);
 });
 it('global deactivation rechecks class population under exclusive catalog lock only',async()=>{
  const {svc,tx,events}=setup();
  tx.class.count.mockImplementationOnce(async()=>{events.push('fresh-classes');return 1});
  await expect(svc.deleteDirection('direction',actor)).rejects.toMatchObject({status:400});
  expect(events).toEqual(['lock','fresh-classes']);
  expect(String(tx.$executeRaw.mock.calls[0][0])).toContain('usd-catalog-admission-v1');
  expect(tx.direction.update).not.toHaveBeenCalled();
 });
 it('global class move checks historical data after exclusive lock',async()=>{
  const {svc,tx,events}=setup();
  await expect(svc.updateClass(classId,{directionId:'other'},actor)).rejects.toMatchObject({status:400});
  expect(events).toEqual(['lock','fresh-count']);
  expect(tx.class.update).not.toHaveBeenCalled();
 });
});
