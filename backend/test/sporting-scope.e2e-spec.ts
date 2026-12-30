import pg from 'pg';
import {postgresFullVenueAdapter} from '../scripts/venue-sync/venue-full-adapter.mjs';
import {jest} from '@jest/globals';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ExpressAdapter } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { RegistrationsController } from '../src/registrations/registrations.controller';
import { RegistrationsService } from '../src/registrations/registrations.service';
import { InspectionsController } from '../src/inspections/inspections.controller';
import { InspectionsService } from '../src/inspections/inspections.service';
import { AuditService } from '../src/common/audit/audit.service';
import { ClassesController } from '../src/classes/classes.controller';
import { ClassesService } from '../src/classes/classes.service';
import { ResultsController } from '../src/results/results.controller';
import { ResultsService } from '../src/results/results.service';
import { ResultsRankingService } from '../src/results/results-ranking.service';
import { ResultDeletionService } from '../src/results/result-deletion.service';
import { BassRaceTextImportService } from '../src/results/bassrace-text-import.service';
import { RecordsController } from '../src/records/records.controller';
import { RecordsService } from '../src/records/records.service';
import { SeasonsController } from '../src/seasons/seasons.controller';
import { SeasonsService } from '../src/seasons/seasons.service';
import { StagesController } from '../src/stages/stages.controller';
import { StagesService } from '../src/stages/stages.service';
import { VenueStageService } from '../src/stages/venue-stage.service';
import { VenueAutoSyncService } from '../src/stages/venue-auto-sync.service';
import { VenueReturnReviewService } from '../src/stages/venue-return-review.service';
import { VenueCertificateService } from '../src/stages/venue-certificate.service';

jest.setTimeout(30000);
const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('sport scope isolation using real PostgreSQL 18 and HTTP query parsing',()=>{
 const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];
 const stageIds=ids.map((_,i)=>'scope-fixture-'+i);
 const audit={log:async()=>undefined};
 const sportRows=ids.map((_,i)=>'scope-sport-'+i);
 const classId='55555555-5555-4555-8555-555555555555', extraClassId='66666666-6666-4666-8666-666666666666';
 const directionId='scope-synthetic-direction';
 let db:PrismaService,app:INestApplication;
 let allowed=false;

 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
     url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  db=new PrismaService();
  const [version]=await db.$queryRaw<Array<{version:string}>>`SELECT current_setting('server_version_num') AS version`;
  if(!version.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count())throw Error('Empty PostgreSQL 18 database required');
  allowed=true;
  const scopes=[null,'RU','KZ','INT'];
  await db.season.createMany({data:ids.map((id,i)=>({id,year:2091+i,name:'Synthetic scope '+i,seriesCode:scopes[i],status:'ACTIVE'}))});
  await db.stage.createMany({data:stageIds.map((id,i)=>({id,seasonId:ids[i],stageNumber:1,name:'Synthetic stage '+i,date:new Date('2095-06-01'),status:'PUBLISHED',resultsPublishedAt:new Date('2095-06-02'),hostCountryCode:i%2===1?'KZ':'RU'}))});
  await db.direction.create({data:{id:directionId,name:'Synthetic SPL scope'}}); 
  await db.class.createMany({data:[{id:classId,code:'scope-test',name:'Synthetic scope',directionId},
   {id:extraClassId,code:'scope-test-extra',name:'Synthetic extra scope',directionId}]});
  for(const [i,id] of sportRows.entries()){
   const stageId=stageIds[i];
   await db.stageClass.create({data:{stageId,classId}});
   await db.participant.create({data:{id,firstName:'Synthetic',lastName:'Scope '+i,isPublic:false}});
   await db.car.create({data:{id,participantId:id,brand:'Fixture',model:'Auto',registrationNumber:'SCOPE-'+i}});
   await db.carConfiguration.create({data:{id,carId:id,name:'Fixture'}});
   await db.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
   await db.registration.create({data:{id,participantId:id,carId:id,stageId,participantNumber:1,configurationVersionId:id,configurationSnapshot:{},source:'PRE_REGISTRATION'}});
   await db.registrationNumber.create({data:{id,registrationId:id,stageId,number:1,isPrimary:true}});
   await db.registrationClass.create({data:{id,registrationId:id,classId,numberId:id}});
   await db.result.create({data:{id,registrationId:id,registrationClassId:id,value:150+i,unit:'DB',place:1}});
   await db.record.create({data:{id,seriesCode:scopes[i],classId,stageId,seasonId:ids[i],participantId:id,carId:id,resultId:id,value:150+i,unit:'DB',achievedAt:new Date('2095-06-01'),isCurrent:true}});
  }
  // Even erroneous future DB flags must not activate this phase.
  await db.competitionSeries.updateMany({where:{code:{in:['KZ','INT']}},data:{isEnabled:true}});
  const fixture=await Test.createTestingModule({
   controllers:[SeasonsController,StagesController,ClassesController,ResultsController,RecordsController,RegistrationsController,InspectionsController],
   providers:[
    SeasonsService,StagesService,ClassesService,ResultsService,RecordsService,RegistrationsService,InspectionsService,{provide:PrismaService,useValue:db},{provide:AuditService,useValue:audit},
    ...[VenueStageService,VenueAutoSyncService,VenueReturnReviewService,VenueCertificateService, ResultsRankingService, ResultDeletionService, BassRaceTextImportService].map(provide=>({provide,useValue:{}})),
   ],
  }).compile();
  app=fixture.createNestApplication(new ExpressAdapter());
  // Fixture admin actor; this test targets routing, parsing and actual scoped DB queries.
  app.use((req:any,_res:any,next:any)=>{req.user={sub:'scope-fixture',role:'ADMIN'};next()});
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.init();
 });
 afterAll(async()=>{
  try{
   if(allowed){
    await db.record.deleteMany({where:{id:{in:sportRows}}});
    await db.registration.deleteMany({where:{id:{in:sportRows}}});
    await db.car.deleteMany({where:{id:{in:sportRows}}});
    await db.participant.deleteMany({where:{id:{in:sportRows}}});
    await db.stage.deleteMany({where:{seasonId:{in:ids}}});
    await db.class.deleteMany({where:{id:{in:[classId,extraClassId]}}});
    await db.direction.deleteMany({where:{id:directionId}});
    await db.season.deleteMany({where:{OR:[{id:{in:ids}},{year:2096,name:'Synthetic new RU'}]}});
    await db.competitionSeries.updateMany({where:{code:{in:['KZ','INT']}},data:{isEnabled:false}});
   }
  }finally{if(app)await app.close();else if(db)await db.$disconnect();}
 });

 it('national list, details and calendar never include disabled series, even with enabled DB flags',async()=>{
  for(const scope of ['', '?scope=RU']){
   const seasons=await request(app.getHttpServer()).get('/seasons'+scope).expect('Cache-Control','no-store').expect(200);
   expect(seasons.body.map((s:any)=>s.id)).toEqual([ids[1],ids[0]]);
   const stages=await request(app.getHttpServer()).get('/stages/public'+scope).expect('Cache-Control','no-store').expect(200);
   expect(stages.body.map((s:any)=>s.id).sort()).toEqual(stageIds.slice(0,2).sort());
  }
  for(const i of [2,3]){
   await request(app.getHttpServer()).get('/seasons/'+ids[i]).expect(404);
   await request(app.getHttpServer()).get('/stages/public/'+stageIds[i]).expect(404);
   await request(app.getHttpServer()).get('/stages/'+stageIds[i]).expect(404);
  }
  const exact=await request(app.getHttpServer()).get('/stages/public?view=calendar&seasonId='+ids[1]).expect(200);
  expect(exact.body.data.map((s:any)=>s.id)).toEqual([stageIds[1]]);
  const foreign=await request(app.getHttpServer()).get('/stages/public?view=calendar&seasonId='+ids[2]).expect(200);
  expect(foreign.body.data).toEqual([]);
  await request(app.getHttpServer()).get('/stages/public?view=calendar&season=ALL&cursor='+stageIds[2]).expect(400);
  await request(app.getHttpServer()).get('/stages/public?view=calendar&season=2091&seasonId='+ids[1]).expect(400);
  await db.stage.createMany({data:Array.from({length:13},(_,i)=>({
   id:'scope-page-'+i,seasonId:ids[1],stageNumber:i+2,name:'Synthetic page '+i,
   date:new Date('2095-07-01'),status:'PUBLISHED',
  }))});
  try {
   const first=await request(app.getHttpServer()).get('/stages/public?view=calendar&seasonId='+ids[1]).expect(200);
   expect(first.body.data).toHaveLength(12);expect(first.body.nextCursor).toBeTruthy();
   const second=await request(app.getHttpServer()).get('/stages/public?view=calendar&seasonId='+ids[1]+'&cursor='+first.body.nextCursor).expect(200);
   expect(second.body.data).toHaveLength(2);expect(second.body.nextCursor).toBeNull();
   expect(new Set([...first.body.data,...second.body.data].map((s:any)=>s.id)).size).toBe(14);
  } finally {await db.stage.deleteMany({where:{seasonId:ids[1],id:{startsWith:'scope-page-'}}});}
 });
 it('registration, inspection and scanner HTTP routes cannot access another sporting series',async()=>{
  const server=app.getHttpServer();
  const token='b'.repeat(48);
  await db.participant.update({where:{id:sportRows[2]},data:{usdIdToken:token}});
  const inspectionIds=sportRows.map(id=>'inspection-'+id);
  await db.inspection.createMany({data:sportRows.map((id,i)=>({id:inspectionIds[i],registrationId:id,status:'PASSED'}))});
  try{
   const regs=await request(server).get('/registrations').expect(200);
   expect(regs.body.map((row:any)=>row.id).sort()).toEqual(sportRows.slice(0,2).sort());
   for(const i of [0,1]){
    await request(server).get('/registrations/'+sportRows[i]).expect(200);
    await request(server).get('/inspections/'+inspectionIds[i]).expect(200);
    await request(server).get('/inspections/registration/'+sportRows[i]).expect(200);
   }
   for(const i of [2,3]){
    const before=await db.inspection.findUnique({where:{id:inspectionIds[i]}});
    const regBefore=await db.registration.findUnique({where:{id:sportRows[i]}});
    await request(server).get('/registrations/'+sportRows[i]).expect(404);
    await request(server).delete('/registrations/'+sportRows[i]).expect(404);
    await request(server).get('/inspections/'+inspectionIds[i]).expect(404);
    await request(server).get('/inspections/registration/'+sportRows[i]).expect(404);
    await request(server).patch('/inspections/'+inspectionIds[i]).send({status:'FAILED',notes:'synthetic'}).expect(404);
    await request(server).delete('/inspections/'+inspectionIds[i]).expect(404);
    await request(server).post('/inspections/stage/'+stageIds[i]+'/pass-pending').expect(404);
    await request(server).get('/inspections/usd-id/'+token+'?stageId='+stageIds[i]).expect(404);
    expect(await db.inspection.findUnique({where:{id:inspectionIds[i]}})).toEqual(before);
    expect(await db.registration.findUnique({where:{id:sportRows[i]}})).toEqual(regBefore);
   }
   await request(server).get('/registrations?scope=KZ').expect(404);
   await request(server).get('/inspections/'+inspectionIds[0]+'?scope=INT').expect(404);
   await request(server).get('/inspections/'+inspectionIds[0]+'?scope=RU&scope=RU').expect(400);
   await request(server).patch('/inspections/'+inspectionIds[0]+'?scope=RU').send({scope:'RU',notes:'synthetic'}).expect(400);
   const scanned=await request(server).get('/inspections/usd-id/'+token).expect(200);
   expect(scanned.body.registrations).toEqual([]);
  }finally{
   await db.inspection.deleteMany({where:{id:{in:inspectionIds}}});
   await db.participant.update({where:{id:sportRows[2]},data:{usdIdToken:null}});
  }
 });
 it('rejects repeated, aliased, malformed and disabled explicit scopes before data access',async()=>{
  for(const q of ['scope=KZ','scope=INT']){
   const res=await request(app.getHttpServer()).get('/stages/public?'+q).expect(404);
   expect(res.body.code).toBe('SPORT_SCOPE_UNAVAILABLE');
  }
  for(const q of ['scope=RU&scope=RU','scope%5B%5D=KZ','scope%5Bx%5D=KZ','scope=','scope=ru','scope=USA']){
   const res=await request(app.getHttpServer()).get('/seasons?'+q).expect(400);
   expect(res.body.code).toBe('SPORT_SCOPE_INVALID');
  }
  await request(app.getHttpServer()).get('/stages/public?seasonId='+ids[2]).expect(400);
  for(const q of ['season%5B%5D=2095','season.foo=2095','cursor%5B%5D=scope-fixture-2','view=calendar']){
   await request(app.getHttpServer()).get('/stages/public?view=calendar&'+q).expect(400);
  }
 });
 it('explicit RU creates canonical provenance and mutations never cross scope',async()=>{
  await request(app.getHttpServer()).post('/seasons').send({year:2096,name:'Synthetic new RU',scope:'RU'}).expect(201);
  expect(await db.season.findFirst({where:{year:2096}})).toMatchObject({seriesCode:'RU'});
  for(const i of [0,1]){
   const created=await request(app.getHttpServer()).post('/stages').send({
    name:'Synthetic new stage',date:'2095-06-02',seasonId:ids[i],stageNumber:30,scope:'RU',
   }).expect(201);
   expect(created.body.seasonId).toBe(ids[i]);
   await request(app.getHttpServer()).patch('/stages/'+created.body.id+'?scope=RU').send({name:'Synthetic renamed stage'}).expect(200);
   expect(await db.stage.findUnique({where:{id:created.body.id}})).toMatchObject({name:'Synthetic renamed stage',seasonId:ids[i]});
   await request(app.getHttpServer()).patch('/seasons/'+ids[i]).send({name:'Synthetic renamed season '+i,scope:'RU'}).expect(200);
   expect(await db.season.findUnique({where:{id:ids[i]}})).toMatchObject({name:'Synthetic renamed season '+i,seriesCode:i===0?null:'RU'});
  }
  await request(app.getHttpServer()).post('/seasons?scope=RU').send({year:2097,name:'Invalid',scope:'RU'}).expect(400);
  await request(app.getHttpServer()).post('/seasons').send({year:2097,name:'Invalid',scope:null}).expect(400);
  await request(app.getHttpServer()).post('/stages').send({name:'Invalid',date:'2095-06-01',seasonId:ids[2]}).expect(404);
  await request(app.getHttpServer()).patch('/seasons/'+ids[2]).send({name:'Invalid'}).expect(404);
  await request(app.getHttpServer()).patch('/stages/'+stageIds[3]).send({name:'Invalid'}).expect(404);
  await request(app.getHttpServer()).delete('/stages/'+stageIds[2]).expect(404);
  expect(await db.season.findUnique({where:{id:ids[2]}})).toMatchObject({name:'Synthetic scope 2'});
  expect(await db.stage.findUnique({where:{id:stageIds[3]}})).toMatchObject({name:'Synthetic stage 3'});
  expect(await db.stage.findUnique({where:{id:stageIds[2]}})).toMatchObject({status:'PUBLISHED'});
  expect(await db.season.findFirst({where:{year:2097}})).toBeNull();
 });
 it('shared class, results and record projections use series rather than host country',async()=>{
  for(const i of [0,1]){
   const classes=await request(app.getHttpServer()).get('/stages/'+stageIds[i]+'/classes').expect('Cache-Control','no-store').expect(200);
   expect(classes.body.map((row:any)=>row.classId)).toEqual([classId]);
   const protocol=await request(app.getHttpServer()).get('/results/stage/'+stageIds[i]).expect('Cache-Control','no-store').expect(200);
   expect(protocol.body.map((row:any)=>row.id)).toEqual([sportRows[i]]);
   expect(protocol.body[0].records.map((row:any)=>row.id)).toEqual([sportRows[i]]);
   await request(app.getHttpServer()).get('/results/admin/stage/'+stageIds[i]).expect(200);
   await request(app.getHttpServer()).get('/results/registration/'+sportRows[i]).expect(200);
   await request(app.getHttpServer()).get('/results/registration-class/'+sportRows[i]).expect(200);
   await request(app.getHttpServer()).get('/results/'+sportRows[i]).expect(200);
  }
  for(const i of [2,3]){
   await request(app.getHttpServer()).get('/stages/'+stageIds[i]+'/classes').expect(404);
   await request(app.getHttpServer()).patch('/stages/'+stageIds[i]+'/classes/'+classId).send({sortOrder:5}).expect(404);
   await request(app.getHttpServer()).delete('/stages/'+stageIds[i]+'/classes/'+classId).expect(404);
   await request(app.getHttpServer()).post('/stages/'+stageIds[i]+'/classes').send({classId:extraClassId}).expect(404);
   await request(app.getHttpServer()).put('/stages/'+stageIds[i]+'/classes').send({classIds:[]}).expect(404);
   await request(app.getHttpServer()).get('/results/stage/'+stageIds[i]).expect(404);
   await request(app.getHttpServer()).get('/results/admin/stage/'+stageIds[i]).expect(404);
   await request(app.getHttpServer()).get('/results/registration/'+sportRows[i]).expect(404);
   await request(app.getHttpServer()).get('/results/registration-class/'+sportRows[i]).expect(404);
   await request(app.getHttpServer()).get('/results/'+sportRows[i]).expect(404);
   await request(app.getHttpServer()).get('/results/admin/'+sportRows[i]).expect(404);
   await request(app.getHttpServer()).get('/records/'+sportRows[i]).expect(404);
   expect(await db.stageClass.findUnique({where:{stageId_classId:{stageId:stageIds[i],classId}}})).toMatchObject({isActive:true,sortOrder:0});
  }
  await request(app.getHttpServer()).post('/stages/'+stageIds[1]+'/classes').send({classId:extraClassId,scope:'RU'}).expect(201);
  await request(app.getHttpServer()).patch('/stages/'+stageIds[1]+'/classes/'+extraClassId+'?scope=RU').send({sortOrder:9}).expect(200);
  await request(app.getHttpServer()).delete('/stages/'+stageIds[1]+'/classes/'+extraClassId).expect(200);
  const board=await request(app.getHttpServer()).get('/results/season-board').expect(200);
  expect(board.body).toMatchObject({year:2092,years:[2092,2091]});
  const records=await request(app.getHttpServer()).get('/records/current').expect('Cache-Control','no-store').expect(200);
  expect(records.body.map((row:any)=>row.id).sort()).toEqual(sportRows.slice(0,2).sort());
  const bySeason=await request(app.getHttpServer()).get('/records/season/'+ids[1]).expect(200);
  expect(bySeason.body.map((row:any)=>row.id)).toEqual([sportRows[1]]);
  await request(app.getHttpServer()).get('/records/current?scope=KZ').expect(404);
  // A contradictory denormalized link must not leak on either public projection.
  await db.record.update({where:{id:sportRows[1]},data:{stageId:stageIds[2]}});
  try {
   await request(app.getHttpServer()).get('/records/'+sportRows[1]).expect(404);
   const protocol=await request(app.getHttpServer()).get('/results/'+sportRows[1]).expect(200);
   expect(protocol.body.records).toEqual([]);
  } finally {await db.record.update({where:{id:sportRows[1]},data:{stageId:stageIds[1]}});}
  // A legacy-corrupted secondary class relation must never expose another series.
  const crossClass='scope-cross-registration-class';
  await db.registrationClass.create({data:{id:crossClass,registrationId:sportRows[2],numberId:sportRows[2],classId:extraClassId}});
  await db.result.update({where:{id:sportRows[1]},data:{registrationClassId:crossClass}});
  try {
   await request(app.getHttpServer()).get('/results/'+sportRows[1]).expect(404);
   await request(app.getHttpServer()).get('/results/admin/'+sportRows[1]).expect(404);
   await request(app.getHttpServer()).get('/records/'+sportRows[1]).expect(404);
   const protocol=await request(app.getHttpServer()).get('/results/stage/'+stageIds[1]).expect(200);
   expect(protocol.body).toEqual([]);
  } finally {
   await db.result.update({where:{id:sportRows[1]},data:{registrationClassId:sportRows[1]}});
   await db.registrationClass.delete({where:{id:crossClass}});
  }
  await db.registrationClass.update({where:{id:sportRows[1]},data:{numberId:sportRows[2]}});
  try {
   await request(app.getHttpServer()).get('/results/'+sportRows[1]).expect(404);
   await request(app.getHttpServer()).get('/records/'+sportRows[1]).expect(404);
  } finally {await db.registrationClass.update({where:{id:sportRows[1]},data:{numberId:sportRows[1]}});}
  await db.record.update({where:{id:sportRows[1]},data:{seriesCode:'KZ'}});
  try {
   await request(app.getHttpServer()).get('/records/'+sportRows[1]).expect(404);
   const protocol=await request(app.getHttpServer()).get('/results/'+sportRows[1]).expect(200);
   expect(protocol.body.records).toEqual([]);
  } finally {await db.record.update({where:{id:sportRows[1]},data:{seriesCode:'RU'}});}
 });

 it('serializes RU record writers per class and leaves foreign scores and records byte-for-byte unchanged',async()=>{
  const service=new RecordsService(db);
  const foreign=async()=>JSON.stringify({
   records:await db.record.findMany({where:{id:{in:sportRows.slice(2)}},orderBy:{id:'asc'}}),
   results:await db.result.findMany({where:{id:{in:sportRows.slice(2)}},orderBy:{id:'asc'}}),
  });
  const before=await foreign();
  await Promise.all([service.recalculateCurrentRecord('RU',classId),service.recalculateCurrentRecord('RU',classId)]);
  expect(await foreign()).toBe(before);
  expect(await db.record.findMany({where:{classId,isCurrent:true,seriesCode:'RU'}})).toMatchObject([{id:sportRows[1],resultId:sportRows[1]}]);
  expect(await db.result.findMany({where:{id:{in:sportRows.slice(0,2)},isBest:true}})).toMatchObject([{id:sportRows[1]}]);
  // A changed source measurement and its record are rebuilt atomically.
  await db.$transaction(async(tx)=>{
   await service.lockRecordPair(tx,'RU',classId);
   await tx.result.update({where:{id:sportRows[0]},data:{value:153}});
   await service.recalculateCurrentRecordForClass(tx,'RU',classId);
  });
  const changed=await db.record.findUniqueOrThrow({where:{id:sportRows[0]}});
  expect(changed.isCurrent).toBe(true);expect(Number(changed.value)).toBe(153);
  expect(await foreign()).toBe(before);
  await db.$transaction(async(tx)=>{
   await service.lockRecordPair(tx,'RU',classId);
   await tx.result.update({where:{id:sportRows[0]},data:{value:150}});
   await service.recalculateCurrentRecordForClass(tx,'RU',classId);
  });
  const actorId='scope-writer-admin';
  await db.user.create({data:{id:actorId,email:'scope-writer@example.invalid',passwordHash:'synthetic-fixture-only',role:'ADMIN'}});
  const actor:any={user:{sub:actorId,role:'ADMIN'}};
  try {
   await expect(service.updateManualRecord(sportRows[1],sportRows[2],null,actor)).rejects.toMatchObject({status:404});
   expect(await foreign()).toBe(before);
   await service.updateManualRecord(sportRows[1],sportRows[0],'Synthetic manual RU',actor);
   expect(await db.record.findUnique({where:{id:sportRows[0]}})).toMatchObject({seriesCode:'RU',isCurrent:true,isManualOverride:true,resultId:sportRows[0]});
   expect(await db.record.findUnique({where:{id:sportRows[1]}})).toMatchObject({isCurrent:false,resultId:sportRows[1]});
   await service.recalculateCurrentRecord('RU',classId);
   expect(await db.record.findUnique({where:{id:sportRows[0]}})).toMatchObject({isCurrent:true,isManualOverride:true});
   expect(await foreign()).toBe(before);
   await db.$transaction(async(tx)=>{
    await service.detachRecordForResult(tx,'RU',classId,sportRows[0]);
    await tx.result.delete({where:{id:sportRows[0]}});
   });
   await service.recalculateCurrentRecord('RU',classId);
   expect(await db.record.findUnique({where:{id:sportRows[0]}})).toMatchObject({seriesCode:'RU',isCurrent:false,isManualOverride:false,resultId:null});
   expect(await db.record.findUnique({where:{id:sportRows[1]}})).toMatchObject({seriesCode:'RU',isCurrent:true});
   expect(await foreign()).toBe(before);
  }finally {
   await db.auditLog.deleteMany({where:{userId:actorId}});
   await db.user.delete({where:{id:actorId}});
  }
 });

 it('venue stage lock waits on record pair before locking the Stage row needed by a record FK',async()=>{
  const service=new RecordsService(db),proofId='scope-venue-lock-proof';
  const client=new pg.Client({connectionString:process.env.DATABASE_URL,application_name:'usd_scope_venue_fixture'});
  await client.connect();
  let signalLocked!:()=>void,releaseWriter!:()=>void;
  const locked=new Promise<void>(resolve=>{signalLocked=resolve});
  const barrier=new Promise<void>(resolve=>{releaseWriter=resolve});
  const writer=db.$transaction(async(tx)=>{
   await service.lockRecordPair(tx,'RU',classId);
   signalLocked();
   await barrier;
   await tx.record.create({data:{id:proofId,classId,stageId:stageIds[1],seasonId:ids[1],
    seriesCode:'RU',value:100,unit:'DB',achievedAt:new Date('2095-06-01'),isCurrent:false}});
  },{timeout:15000});
  let venue:Promise<unknown>|undefined;
  try{
   await locked;
   venue=postgresFullVenueAdapter(client,stageIds[1]).transaction(async(tx:any)=>{
    expect((await tx.stage(stageIds[1]))?.id).toBe(stageIds[1]);
   },{readOnly:true});
   let waiting=false;
   for(let i=0;i<50;i++){
    const [row]=await db.$queryRaw<Array<{waiting:boolean}>>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='usd_scope_venue_fixture' AND wait_event_type='Lock' AND wait_event='advisory') AS waiting`;
    if(row.waiting){waiting=true;break;}
    await new Promise(resolve=>setTimeout(resolve,100));
   }
   expect(waiting).toBe(true);
   releaseWriter();
   await Promise.all([writer,venue]);
   expect(await db.record.findUnique({where:{id:proofId}})).toMatchObject({stageId:stageIds[1],seriesCode:'RU',isCurrent:false});
  }finally{
   releaseWriter();
   await Promise.allSettled([writer,...(venue?[venue]:[])]);
   await client.end();
   await db.record.deleteMany({where:{id:proofId}});
  }
 });

});
