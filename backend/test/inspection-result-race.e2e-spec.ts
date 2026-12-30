import {jest} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {InspectionsService} from '../src/inspections/inspections.service';
import {ResultsService} from '../src/results/results.service';
import {lockPassedResultInspection} from '../src/common/inspection-concurrency';
import type {Prisma} from '../src/generated/prisma/client';

jest.setTimeout(30000);
const suite=process.env.USD_INSPECTION_RESULT_RACE_TEST==='1'?describe:describe.skip;
suite('vehicle/shared inspection versus result native PostgreSQL 18 races',()=>{
 let db:PrismaService,inspections:InspectionsService,results:ResultsService;
 const stageId='race-stage',seasonId='race-season',person='race-person',klass='race-class',bass='race-bass',actorId='race-actor';
 const actor={role:'ADMIN' as const,userId:actorId},request={user:{role:'ADMIN',sub:actorId},ip:'127.0.0.1'} as any;
 const date=new Date('2090-05-01T10:00:00Z');
 const sharedId='race-shared',lock=(tx:Prisma.TransactionClient,key:string)=>tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
 const registrationId=(suffix:string)=>'race-reg-'+suffix;
 const createRegistration=async(tx:Prisma.TransactionClient,suffix:string,n:number,shared:boolean,withInspection=false,classId=klass)=>{
  const id=registrationId(suffix);
  await tx.car.create({data:{id,participantId:person,brand:'Synthetic',model:'Fixture',registrationNumber:'RACE-'+n}});
  await tx.carConfiguration.create({data:{id,carId:id,name:'Synthetic config'}});
  await tx.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
  await tx.registration.create({data:{id,stageId,participantId:person,carId:id,participantNumber:n,configurationVersionId:id,configurationSnapshot:{},source:'PRE_REGISTRATION',participantStageInspectionId:shared?sharedId:null}});
  await tx.registrationNumber.create({data:{id,registrationId:id,stageId,number:n,isPrimary:true}});
  await tx.registrationClass.create({data:{id,registrationId:id,classId,numberId:id}});
  if(withInspection)await tx.inspection.create({data:{id,registrationId:id,status:'PASSED',createdByUserId:actorId,checkedByUserId:actorId}});
  return id;
 };
 const waitForBlockedAdvisory=async()=>{
  for(let n=0;n<100;n++){
   const [{count}]=await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM pg_locks WHERE locktype='advisory' AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`;
   if(count>0)return;
   await new Promise(resolve=>setTimeout(resolve,20));
  }
  throw Error('Expected waiting native advisory lock not observed');
 };
 const settled=<T>(p:Promise<T>)=>p.then(value=>({value,error:null}),error=>({value:null,error}));
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_inspection_result_race'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();
  const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;
  if(server.database!=='usd_inspection_result_race'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.registration.count())throw Error('Verified dedicated empty PostgreSQL 18 database required');
  await db.user.create({data:{id:actorId,email:'race@example.invalid',passwordHash:'fixture',role:'ADMIN',emailVerifiedAt:date}});
  await db.participant.create({data:{id:person,firstName:'Synthetic',lastName:'Fixture'}});
  await db.direction.create({data:{id:'race-direction',name:'Synthetic direction'}});
  await db.class.create({data:{id:klass,code:'RACE_CLASS',name:'Synthetic class',directionId:'race-direction'}});
  await db.direction.create({data:{id:'bass-direction',name:'BassRace'}});
  await db.class.create({data:{id:bass,code:'RACE_BASS',name:'BassRace 129.9',directionId:'bass-direction'}});
  await db.season.create({data:{id:seasonId,year:2090,name:'Synthetic season',status:'ACTIVE',isActive:true,seriesCode:'RU'}});
  await db.stage.create({data:{id:stageId,seasonId,name:'Synthetic stage',stageNumber:1,date,status:'PUBLISHED',hostCountryCode:'RU'}});
  await db.stageClass.create({data:{stageId,classId:klass}});
  await db.stageClass.create({data:{stageId,classId:bass}});
  await db.participantStageInspection.create({data:{id:sharedId,participantId:person,stageId,status:'PASSED',createdByUserId:actorId,checkedByUserId:actorId}});
  await createRegistration(db,'vehicle-first',1,false,true);
  await createRegistration(db,'result-first',2,false,true);
  await createRegistration(db,'shared-first',3,true);
  for(const [suffix,number,exists] of [['class-fail',5,true],['class-absent',6,false],['class-result',7,true]] as const){
   const id=await createRegistration(db,suffix,number,false,true,bass);
   if(exists)await db.registrationClassInspection.create({data:{id,registrationClassId:id,status:'PASSED',createdByUserId:actorId,checkedByUserId:actorId}});
  }

  inspections=new InspectionsService(db);
  results=new ResultsService(db,{lockRecordPair:async()=>undefined,createFromResultIfEligible:async()=>undefined} as any,{recalculateByStageClass:async()=>undefined} as any);
 });
 afterAll(async()=>{if(db)await db.$disconnect();});
 it('real result request waiting behind vehicle failure refuses stale PASSED after the inspection commits',async()=>{
  const id=registrationId('vehicle-first');let waiting:ReturnType<typeof settled<unknown>>|undefined;
  await db.$transaction(async tx=>{
   await lock(tx,id);await tx.inspection.update({where:{id},data:{status:'FAILED',notes:'Synthetic decline'}});
   waiting=settled(results.create({registrationId:id,registrationClassId:id,value:151,confirmed:true},request));
   await waitForBlockedAdvisory();
  },{isolationLevel:'Serializable',timeout:10000});
  expect((await waiting!).error).toMatchObject({status:409});
  expect(await db.result.count({where:{registrationId:id}})).toBe(0);
  expect((await db.inspection.findUniqueOrThrow({where:{id}})).status).toBe('FAILED');
 });
 it('real vehicle update waiting behind a result cannot fail admission after the score commits',async()=>{
  const id=registrationId('result-first');let waiting:ReturnType<typeof settled<unknown>>|undefined;
  await db.$transaction(async tx=>{
   await lock(tx,id);await lockPassedResultInspection(tx,id,stageId,false);
   waiting=settled(inspections.update(id,{status:'FAILED',notes:'Synthetic decline'},actor));
   await waitForBlockedAdvisory();
   await tx.result.create({data:{registrationId:id,registrationClassId:id,value:155,unit:'DB',createdByUserId:actorId}});
  },{isolationLevel:'Serializable',timeout:10000});
  expect((await waiting!).error).toMatchObject({status:409});
  expect(await db.result.count({where:{registrationId:id}})).toBe(1);
  expect((await db.inspection.findUniqueOrThrow({where:{id}})).status).toBe('PASSED');
 });
 it('real historical shared update detects a new member committed during stage-lock wait even though the old snapshot misses it',async()=>{
  let waiting:ReturnType<typeof settled<unknown>>|undefined;
  await db.$transaction(async tx=>{
   await lock(tx,stageId);
   waiting=settled(inspections.update(sharedId,{status:'FAILED',notes:'Synthetic decline'},actor));
   await waitForBlockedAdvisory();
   await createRegistration(tx,'shared-attached',4,true);
  },{isolationLevel:'ReadCommitted',timeout:10000});
  expect((await waiting!).error).toMatchObject({status:409,response:{code:'INSPECTION_STATE_CHANGED'}});
  const current=await db.participantStageInspection.findUniqueOrThrow({where:{id:sharedId},include:{registrations:true}});
  expect(current.status).toBe('PASSED');expect(current.registrations.map(r=>r.id).sort()).toEqual([registrationId('shared-attached'),registrationId('shared-first')]);
 });
 it('shared remove waits behind a registration result and cannot delete the governing inspection',async()=>{
  const id=registrationId('shared-first');let waiting:ReturnType<typeof settled<unknown>>|undefined;
  await db.$transaction(async tx=>{
   await lock(tx,id);await lockPassedResultInspection(tx,id,stageId,true);
   waiting=settled(inspections.remove(sharedId,actor));
   await waitForBlockedAdvisory();
   await tx.result.create({data:{registrationId:id,registrationClassId:id,value:159,unit:'DB',createdByUserId:actorId}});
  },{isolationLevel:'Serializable',timeout:10000});
  expect((await waiting!).error).toMatchObject({status:409});
  expect(await db.result.count({where:{registrationId:id}})).toBe(1);
  expect((await db.participantStageInspection.findUniqueOrThrow({where:{id:sharedId}})).status).toBe('PASSED');
 });
 it.each(['class-fail','class-absent'] as const)('real result request waiting behind BassRace class status change rejects stale %s',async suffix=>{
  const id=registrationId(suffix);let waiting:ReturnType<typeof settled<unknown>>|undefined;
  await db.$transaction(async tx=>{
   await lock(tx,id);
   if(suffix==='class-fail')await tx.registrationClassInspection.update({where:{id},data:{status:'FAILED',notes:'Synthetic decline'}});
   else await tx.registrationClassInspection.create({data:{id,registrationClassId:id,status:'FAILED',notes:'Synthetic decline',createdByUserId:actorId,checkedByUserId:actorId}});
   waiting=settled(results.create({registrationId:id,registrationClassId:id,value:129,confirmed:true},request));
   await waitForBlockedAdvisory();
  },{isolationLevel:'Serializable',timeout:10000});
  expect((await waiting!).error).toMatchObject({status:409});
  expect(await db.result.count({where:{registrationId:id}})).toBe(0);
  expect((await db.registrationClassInspection.findUniqueOrThrow({where:{id}})).status).toBe('FAILED');
 });
 it('real class inspection update waiting behind result refuses stale no-result evidence',async()=>{
  const id=registrationId('class-result');let waiting:ReturnType<typeof settled<unknown>>|undefined;
  await db.$transaction(async tx=>{
   await lock(tx,id);await lockPassedResultInspection(tx,id,stageId,false);
   waiting=settled(inspections.updateClassInspection(id,{status:'FAILED',notes:'Synthetic decline'},actor));
   await waitForBlockedAdvisory();
   await tx.result.create({data:{registrationId:id,registrationClassId:id,value:129,unit:'DB',createdByUserId:actorId}});
  },{isolationLevel:'Serializable',timeout:10000});
  expect((await waiting!).error).toMatchObject({status:409});
  expect(await db.result.count({where:{registrationId:id}})).toBe(1);
  expect((await db.registrationClassInspection.findUniqueOrThrow({where:{id}})).status).toBe('PASSED');
 });

});
