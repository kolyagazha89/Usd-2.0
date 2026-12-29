import {jest} from '@jest/globals';
import {Test} from '@nestjs/testing';
import {Reflector} from '@nestjs/core';
import {RolesGuard} from '../auth/roles.guard';
import {StagesController} from './stages.controller';
import {StagesService} from './stages.service';
import {VenueStageService} from './venue-stage.service';
import {VenueAutoSyncService} from './venue-auto-sync.service';
import {VenueReturnReviewService} from './venue-return-review.service';
import {VenueCertificateService} from './venue-certificate.service';

describe('permanent ADMIN stage mutation HTTP authority',()=>{
 it('denies delegated grants before official publication/final confirmation or email send, preserves ordinary stage permissions',async()=>{
  const service={
   sendCriticalNotice:jest.fn(()=>({success:true})),
   setResultsPublication:jest.fn(()=>({success:true})),
   confirmFinalProgramme:jest.fn(()=>({success:true})),
   findAll:jest.fn(()=>[]),
   create:jest.fn(()=>({id:'fixture-stage'})),
   update:jest.fn(()=>({id:'fixture-stage'})),
  };
  const roles:any={create:['create'],update:['update'],all:['*'],view:['view']};
  const prisma:any={role:{findUnique:jest.fn(async(args:any)=>({permissions:{stages:roles[args.where.id]??[]}}))}};
  const module=await Test.createTestingModule({controllers:[StagesController],providers:[
   {provide:StagesService,useValue:service},
   ...[VenueStageService,VenueAutoSyncService,VenueReturnReviewService,VenueCertificateService].map(provide=>({provide,useValue:{}})),
  ]}).compile();
  const app=module.createNestApplication({logger:false});
  // Synthetic identity admission only; the real RolesGuard and real route
  // handlers execute. No database or email provider is wired into this app.
  app.use((req:any,_res:any,next:()=>void)=>{
   const actor=String(req.headers['x-fixture-actor']??'guest');
   req.user=actor==='admin'?{sub:'fixture-admin',role:'ADMIN'}:
    {sub:'fixture-staff',role:'PARTICIPANT',...(actor==='guest'?{}:{customRoleId:actor})};
   next();
  });
  app.useGlobalGuards(new RolesGuard(new Reflector(),prisma));
  await app.listen(0,'127.0.0.1');
  const root=await app.getUrl();
  const send=(actor:string,method:string,path:string,body?:unknown)=>fetch(root+path,{method,headers:{'x-fixture-actor':actor,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const commands=[
   {path:'/stages/stage-1/results-publication',body:{published:true,confirmed:true}},
   {path:'/stages/stage-1/results-publication',body:{published:false,confirmed:true}},
   {path:'/stages/stage-1/results-publication',body:{programmeRevision:'a'.repeat(64),confirmed:true}},
   {path:'/stages/stage-1/critical-notice',body:{revision:1,confirmed:true}},
  ];
  try{
   for(const actor of ['create','update','all','view','guest'])for(const command of commands){
    // Express route matching is case-insensitive and allows trailing slash.
    for(const path of [command.path,command.path.toUpperCase()+'/']){
     const response=await send(actor,'POST',path,command.body);
     expect(response.status).toBe(403);
    }
   }
   expect(service.sendCriticalNotice).not.toHaveBeenCalled();
   expect(service.setResultsPublication).not.toHaveBeenCalled();
   expect(service.confirmFinalProgramme).not.toHaveBeenCalled();
   for(const command of commands)expect((await send('admin','POST',command.path,command.body)).status).toBe(201);
   expect(service.sendCriticalNotice).toHaveBeenCalledTimes(1);
   expect(service.setResultsPublication).toHaveBeenCalledTimes(2);
   expect(service.confirmFinalProgramme).toHaveBeenCalledTimes(1);
   expect((await send('view','GET','/stages')).status).toBe(200);
   expect((await send('create','POST','/stages',{})).status).toBe(201);
   expect((await send('update','PATCH','/stages/stage-1',{})).status).toBe(200);
   expect((await send('create','PATCH','/stages/stage-1',{})).status).toBe(403);
   expect(service.findAll).toHaveBeenCalledTimes(1);
   expect(service.create).toHaveBeenCalledTimes(1);
   expect(service.update).toHaveBeenCalledTimes(1);
  }finally{await app.close();}
 },30000);
});
