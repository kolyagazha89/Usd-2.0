import {jest} from '@jest/globals';
import {ClassesService} from './classes.service';
import type {PrismaService} from '../prisma/prisma.service';
import type {AuditService} from '../common/audit/audit.service';

describe('walk-in class equipment preview',()=>{
 it('shows requirement from imported codes under the legacy SPL parent',async()=>{
  const rows=[
   {classId:'front',class:{name:'Gate 1–6',code:'BFSPL-1',direction:{name:'SPL'}}},
   {classId:'rear',class:{name:'Gate 1–6',code:'BDW-1',direction:{name:'SPL'}}},
   {classId:'sub',class:{name:'Gate 1–6',code:'SPL-1',direction:{name:'SPL'}}},
  ];
  const prisma={stage:{findFirst:jest.fn(async()=>({id:'stage'}))},
   stageClass:{findMany:jest.fn(async()=>rows)}} as unknown as PrismaService;
  const service=new ClassesService(prisma,{} as AuditService);
  await expect(service.findStageClasses('stage')).resolves.toEqual(rows.map((row,i)=>({
   ...row,registrationEquipmentZone:['FRONT','REAR','SUB'][i],
  })));
 });
});
