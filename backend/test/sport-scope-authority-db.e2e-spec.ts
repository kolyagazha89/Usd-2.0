import {jest} from '@jest/globals';
import {Test} from '@nestjs/testing';
import {ExpressAdapter} from '@nestjs/platform-express';
import {Reflector} from '@nestjs/core';
import request from 'supertest';
import {RolesGuard} from '../src/auth/roles.guard';
import {AuditService} from '../src/common/audit/audit.service';
import {StagesController} from '../src/stages/stages.controller';
import {StagesService} from '../src/stages/stages.service';
import {VenueStageService} from '../src/stages/venue-stage.service';
import {VenueAutoSyncService} from '../src/stages/venue-auto-sync.service';
import {VenueReturnReviewService} from '../src/stages/venue-return-review.service';
import {VenueCertificateService} from '../src/stages/venue-certificate.service';
import {PrismaService} from '../src/prisma/prisma.service';
import {requireSportSeasonAuthority as seasonAuthority,requireSportStageAuthority as stageAuthority,
 requireSportRegistrationAuthority as registrationAuthority,requireSportRegistrationClassAuthority as classAuthority,
 requireSportResultAuthority as resultAuthority} from '../src/common/sport-authority-db';

jest.setTimeout(30000);
const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('canonical sport authority DB resolution on disposable PostgreSQL 18',()=>{
 const p='authority-db-fixture';
 const seasonIds=[p+'-ru',p+'-kz',p+'-legacy'];
 const stageIds=[p+'-stage-a',p+'-stage-b',p+'-stage-kz',p+'-stage-legacy'];
 const regIds=stageIds.slice(0,3).map((_,i)=>p+'-reg-'+i);
 const classIds=[p+'-class-a',p+'-class-b'];
 const roleId=p+'-role',actorId=p+'-user',participantId=p+'-participant',directionId=p+'-direction';
 const date=new Date('2097-01-01T10:00:00Z');
 const permission={stages:['view'],seasons:['view'],registrations:['update'],results:['view','create'],inspections:['view']};
 let db:PrismaService,safe=false;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  db=new PrismaService(); await db.$connect();
  const [version]=await db.$queryRaw<Array<{version:string}>>`SELECT current_setting('server_version_num') AS version`;
  if(!version.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count()||await db.userStageRoleGrant.count()||await db.userSeriesRoleGrant.count())throw Error('Empty PostgreSQL 18 authority fixture required');
  safe=true;
  await db.role.create({data:{id:roleId,key:roleId,name:'Synthetic authority judge',permissions:permission}});
  await db.user.create({data:{id:actorId,email:`${actorId}@example.invalid`,passwordHash:'synthetic',sportAuthorityMode:'SCOPED',emailVerifiedAt:date}});
  await db.season.createMany({data:seasonIds.map((id,i)=>({id,name:'Synthetic authority season',year:2094+i,seriesCode:['RU','KZ',null][i]}))});
  await db.stage.createMany({data:stageIds.map((id,i)=>({id,seasonId:seasonIds[i<2?0:i-1],stageNumber:i===1?2:1,name:id,date,status:'PUBLISHED',hostCountryCode:i===0?'KZ':'RU'}))});
  await db.participant.create({data:{id:participantId,firstName:'Synthetic',lastName:'Authority'}});
  await db.direction.create({data:{id:directionId,name:'Synthetic SPL'}});
  await db.class.createMany({data:classIds.map((id,i)=>({id,code:`AUTHORITY_DB_${i}`,name:id,directionId}))});
  for(const [i,id] of regIds.entries()){
   const stageId=stageIds[i];
   await db.car.create({data:{id,participantId,brand:'Synthetic',model:'Car',registrationNumber:'AUTH-'+i}});
   await db.carConfiguration.create({data:{id,carId:id,name:'Synthetic'}});
   await db.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
   await db.registration.create({data:{id,stageId,participantId,carId:id,participantNumber:1,configurationVersionId:id,configurationSnapshot:{},source:'PRE_REGISTRATION'}});
   await db.registrationNumber.create({data:{id,stageId,registrationId:id,number:1,isPrimary:true}});
   await db.registrationClass.create({data:{id,registrationId:id,classId:classIds[0],numberId:id}});
  }
  // Every individual FK is valid, but these cross-registration links are
  // logically invalid and would otherwise pass simple RU relational filters.
  await db.registrationClass.create({data:{id:p+'-broken-class',registrationId:regIds[0],classId:classIds[1],numberId:regIds[1]}});
  await db.result.create({data:{id:p+'-valid-result',registrationId:regIds[0],registrationClassId:regIds[0],value:155,unit:'DB',place:1}});
  await db.result.create({data:{id:p+'-broken-result',registrationId:regIds[0],registrationClassId:regIds[1],value:156,unit:'DB',place:1}});
  await db.result.create({data:{id:p+'-foreign-result',registrationId:regIds[2],registrationClassId:regIds[2],value:200,unit:'DB',place:1}});
 });
 afterAll(async()=>{
  if(!db)return;
  try{if(safe){
   await db.result.deleteMany({where:{id:{startsWith:p}}});
   await db.registrationClass.deleteMany({where:{id:{startsWith:p}}});
   await db.registration.deleteMany({where:{id:{in:regIds}}});
   await db.car.deleteMany({where:{id:{in:regIds}}});
   await db.stage.deleteMany({where:{id:{in:stageIds}}});
   await db.season.deleteMany({where:{id:{in:seasonIds}}});
   await db.class.deleteMany({where:{id:{in:classIds}}});
   await db.direction.deleteMany({where:{id:directionId}});
   await db.participant.deleteMany({where:{id:participantId}});
   await db.user.deleteMany({where:{id:actorId}});
   await db.role.deleteMany({where:{id:roleId}});
  }}finally{await db.$disconnect();}
 });
 it('authorizes exact RU stage hosted abroad, rejects adjacent and foreign stage even with its own grant',async()=>{
  await db.userStageRoleGrant.createMany({data:[{userId:actorId,roleId,stageId:stageIds[0]},{userId:actorId,roleId,stageId:stageIds[2]}]});
  try{
   await expect(stageAuthority(db,actorId,stageIds[0],'stages.view')).resolves.toEqual({seriesCode:'RU',stageId:stageIds[0]});
   await expect(stageAuthority(db,actorId,stageIds[1],'stages.view')).rejects.toMatchObject({status:403});
   await expect(stageAuthority(db,actorId,stageIds[2],'stages.view')).rejects.toMatchObject({status:404});
   await expect(seasonAuthority(db,actorId,seasonIds[0],'seasons.view')).rejects.toMatchObject({status:403});
  }finally{await db.userStageRoleGrant.deleteMany({where:{userId:actorId}});}
 });
 it('the actual guarded stage HTTP detail route permits only a matched current RU grant',async()=>{
  const module=await Test.createTestingModule({
   controllers:[StagesController],
   providers:[StagesService,RolesGuard,Reflector,PrismaService,{provide:AuditService,useValue:{}},
    ...[VenueStageService,VenueAutoSyncService,VenueReturnReviewService,VenueCertificateService].map(provide=>({provide,useValue:{}}))],
  }).compile();
  const app=module.createNestApplication(new ExpressAdapter());
  // Fixture substitutes a trusted authenticated principal; real RolesGuard and
  // service still must authorize the canonical stage against current DB grants.
  app.use((req:any,_res:any,next:any)=>{req.user={sub:actorId,role:'PARTICIPANT',sportAuthorityMode:'SCOPED'};next()});
  app.useGlobalGuards(app.get(RolesGuard));
  await app.init();
  try{
   await db.userStageRoleGrant.createMany({data:[{userId:actorId,roleId,stageId:stageIds[0]},{userId:actorId,roleId,stageId:stageIds[2]}]});
   const server=app.getHttpServer();
   await request(server).get('/stages/'+stageIds[0]).expect(200).expect('Cache-Control','private, no-store').expect(res=>{expect(res.body.id).toBe(stageIds[0])});
   await request(server).get('/stages/'+stageIds[1]).expect(403);
   await request(server).get('/stages/'+stageIds[2]).expect(404);
   await request(server).get('/stages').expect(403);
   await request(server).get('/stages/'+stageIds[0]+'?scope=RU&scope=RU').expect(400);
   await db.userStageRoleGrant.deleteMany({where:{userId:actorId}});
   await request(server).get('/stages/'+stageIds[0]).expect(403);
  }finally{await db.userStageRoleGrant.deleteMany({where:{userId:actorId}});await app.close();}
 });
 it('rejects same-series malformed FK number/class/result links and foreign targets inside actual transaction',async()=>{
  await db.userSeriesRoleGrant.create({data:{userId:actorId,roleId,seriesCode:'RU'}});
  try{
   await db.$transaction(async tx=>{
    await expect(registrationAuthority(tx,actorId,regIds[0],'registrations.update')).resolves.toMatchObject({stageId:stageIds[0]});
    await expect(classAuthority(tx,actorId,regIds[0],'results.create')).resolves.toMatchObject({stageId:stageIds[0]});
    await expect(classAuthority(tx,actorId,p+'-broken-class','results.create')).rejects.toMatchObject({status:404});
    await expect(resultAuthority(tx,actorId,p+'-valid-result','results.view')).resolves.toMatchObject({stageId:stageIds[0]});
    await expect(resultAuthority(tx,actorId,p+'-broken-result','results.view')).rejects.toMatchObject({status:404});
    await expect(resultAuthority(tx,actorId,p+'-foreign-result','results.view')).rejects.toMatchObject({status:404});
    await expect(stageAuthority(tx,actorId,stageIds[3],'stages.view')).resolves.toMatchObject({seriesCode:'RU'});
   });
   await db.role.update({where:{id:roleId},data:{permissions:{stages:[]}}});
   await expect(stageAuthority(db,actorId,stageIds[0],'stages.view')).rejects.toMatchObject({status:403});
   await db.role.update({where:{id:roleId},data:{permissions:permission}});
   await expect(stageAuthority(db,actorId,stageIds[0],'stages.view')).resolves.toMatchObject({stageId:stageIds[0]});
   await db.userSeriesRoleGrant.deleteMany({where:{userId:actorId}});
   await expect(stageAuthority(db,actorId,stageIds[0],'stages.view')).rejects.toMatchObject({status:403});
  }finally{
   await db.role.update({where:{id:roleId},data:{permissions:permission}});
   await db.userSeriesRoleGrant.deleteMany({where:{userId:actorId}});
  }
 });
});
