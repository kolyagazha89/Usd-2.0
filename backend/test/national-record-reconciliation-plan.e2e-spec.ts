import {jest} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import type {Prisma} from '../src/generated/prisma/client';
import {planNationalRecordReconciliation,NATIONAL_RECORD_PLAN_GATE,NATIONAL_RECORD_PLAN_GATE_VALUE} from '../src/records/national-record-reconciliation-plan';
jest.setTimeout(30000);
const suite=process.env.USD_NATIONAL_RECORD_PLAN_TEST==='1'?describe:describe.skip;
suite('exact national record plan native PostgreSQL 18',()=>{
 let db:PrismaService;
 const adminId='record-plan-admin',klass='record-plan-class',bass='record-plan-bass',stage=(s:string)=>'record-plan-stage-'+s,season=(s:string)=>'record-plan-season-'+s;
 const admin={sub:adminId,role:'ADMIN' as const,sportAuthorityMode:'LEGACY_RU' as const},saved=process.env[NATIONAL_RECORD_PLAN_GATE];
 const date=new Date('2090-05-01T10:00:00Z');
 const id=(s:string)=>'record-plan-'+s;
 const plan=(scope='by',classId=klass)=>planNationalRecordReconciliation(db,admin,{stageId:stage(scope),classId});
 const snapshot=async()=>({records:await db.record.findMany({orderBy:{id:'asc'}}),results:await db.result.findMany({orderBy:{id:'asc'},select:{id:true,registrationId:true,registrationClassId:true,value:true,isBest:true,updatedAt:true}}),audit:await db.auditLog.count()});
 const fixture=async(tx:Prisma.TransactionClient,s:string,scope:string,num:number,value:number|null,extra:{active?:boolean;historical?:boolean;verified?:boolean;best?:boolean}={})=>{
  const key=id(s);await tx.participant.create({data:{id:key,firstName:'Synthetic',lastName:'Fixture'}});
  await tx.car.create({data:{id:key,participantId:key,brand:'Synthetic',model:'Fixture',registrationNumber:'RCP-'+num}});
  await tx.carConfiguration.create({data:{id:key,carId:key,name:'Synthetic config'}});await tx.carConfigurationVersion.create({data:{id:key,configurationId:key,version:1}});
  await tx.registration.create({data:{id:key,stageId:stage(scope),participantId:key,carId:key,configurationVersionId:key,configurationSnapshot:{},participantNumber:num,source:'PRE_REGISTRATION',status:extra.active===false?'CANCELLED':'ACTIVE'}});
  await tx.registrationNumber.create({data:{id:key,stageId:stage(scope),registrationId:key,number:num,isPrimary:true}});
  await tx.registrationClass.create({data:{id:key,registrationId:key,classId:klass,numberId:key}});
  if(value!==null)await tx.result.create({data:{id:key,registrationId:key,registrationClassId:key,value,unit:'DB',isBest:extra.best===true,isHistorical:extra.historical===true,verificationStatus:extra.historical?(extra.verified?'VERIFIED':'PENDING'):'NOT_REQUIRED'}});
  return key;
 };
 const createRecord=(tx:Prisma.TransactionClient,s:string,scope:string,seriesCode:string,value:number,manual=false)=>tx.record.create({data:{id:id('rec-'+s),resultId:id(s),classId:klass,seriesCode,stageId:stage(scope),seasonId:season(scope.startsWith('by')?'by':scope),participantId:id(s),carId:id(s),value,unit:'DB',achievedAt:date,isCurrent:true,isManualOverride:manual}});
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_national_record_plan'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;
  if(server.database!=='usd_national_record_plan'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.record.count()||await db.result.count()||await db.country.count({where:{code:'BY'}}))throw Error('Verified dedicated empty PostgreSQL 18 database required');
  process.env[NATIONAL_RECORD_PLAN_GATE]=NATIONAL_RECORD_PLAN_GATE_VALUE;
  await db.user.create({data:{id:adminId,email:'record-plan@example.invalid',passwordHash:'fixture',role:'ADMIN',emailVerifiedAt:date}});
  await db.country.create({data:{code:'BY',name:'Synthetic Belarus',currencyCode:'BYN',isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});
  await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
  await db.direction.create({data:{id:'record-plan-direction',name:'SPL Synthetic'}});await db.class.create({data:{id:klass,code:'RCP_CLASS',name:'Synthetic class',directionId:'record-plan-direction'}});await db.class.create({data:{id:bass,code:'RCP_BASS',name:'BassRace 129.9',directionId:'record-plan-direction'}});
  for(const [scope,seriesCode,year] of [['by','USD_BY',2090],['kz','KZ',2091],['ru','RU',2092],['int','INT',2093]] as const)await db.season.create({data:{id:season(scope),year,name:'Synthetic season',status:'ACTIVE',isActive:true,seriesCode}});
  await db.competitionSeries.update({where:{code:'INT'},data:{isEnabled:true}});
  for(const [scope,seasonScope,num,host,published] of [['by','by',1,'BY',true],['by-other','by',2,'RU',true],['by-unpublished','by',3,'BY',false],['kz','kz',1,'KZ',true],['ru','ru',1,'RU',true],['int','int',1,'BY',true]] as const){
   await db.stage.create({data:{id:stage(scope),seasonId:season(seasonScope),stageNumber:num,name:'Synthetic stage',date,status:'PUBLISHED',hostCountryCode:host,resultsPublishedAt:published?date:null}});await db.stageClass.create({data:{stageId:stage(scope),classId:klass}});
  }
  await db.stageClass.create({data:{stageId:stage('by'),classId:bass}});
  await fixture(db,'old','by',1,150,{best:true});await fixture(db,'published','by-other',2,160);await fixture(db,'unpublished','by-unpublished',3,170);await fixture(db,'ru','ru',4,190,{best:true});await fixture(db,'kz','kz',5,180,{best:true});await fixture(db,'int','int',6,250);
  await fixture(db,'banned','by',7,200);await db.disqualification.create({data:{participantId:id('banned'),scope:'FORMAT',status:'ACTIVE',reason:'Synthetic',issuedByUserId:adminId}});
  await fixture(db,'historical','by',8,210,{historical:true,verified:false});await fixture(db,'cancelled','by',9,220,{active:false});await fixture(db,'future','by-other',10,null);await fixture(db,'tie-later','by-other',11,160);await db.result.update({where:{id:id('published')},data:{createdAt:new Date('2090-05-01T10:01:00Z')}});await db.result.update({where:{id:id('tie-later')},data:{createdAt:new Date('2090-05-01T10:02:00Z')}});
  await createRecord(db,'old','by','USD_BY',150);await createRecord(db,'ru','ru','RU',190);await createRecord(db,'kz','kz','KZ',180);
 });
 afterAll(async()=>{if(saved===undefined)delete process.env[NATIONAL_RECORD_PLAN_GATE];else process.env[NATIONAL_RECORD_PLAN_GATE]=saved;if(db)await db.$disconnect();});
 it('computes all-time actual writer and published alternative; scope comes from real series not physical host, no RU/KZ/INT leakage or writes',async()=>{
  const before=await snapshot(),p=await plan();expect(p).toMatchObject({status:'HOLD',seriesCode:'USD_BY',countryCode:'BY',writeAuthorized:false,writerParity:{winner:{resultId:id('unpublished')},clearCurrentRecordIds:[id('rec-old')],clearBestResultIds:[id('old')],setBestResultId:id('unpublished')},publishedOnly:{winner:{resultId:id('published'),stageId:stage('by-other')}}});expect(p.blockers).toContain('PUBLICATION_ELIGIBILITY_CHANGES_WINNER');
  expect(JSON.stringify(p)).not.toContain(id('ru'));expect(JSON.stringify(p)).not.toContain(id('kz'));expect(JSON.stringify(p)).not.toContain(id('int'));
  expect(await snapshot()).toEqual(before);expect((await plan('kz')).writerParity?.winner?.resultId).toBe(id('kz'));
  await expect(plan('ru')).rejects.toMatchObject({status:404});await expect(plan('int')).rejects.toMatchObject({status:404});await expect(plan('by-unpublished')).rejects.toMatchObject({status:404});expect((await plan('by',bass)).blockers).toContain('BASSRACE_EXCLUDED');
 });
 it('preserves eligible manual override and refuses detached current or multiple manual ambiguity without any plan',async()=>{
  await db.record.update({where:{id:id('rec-old')},data:{isManualOverride:true}});
  try{const before=await snapshot();const p=await plan();expect(p.writerParity?.winner).toMatchObject({resultId:id('old'),manual:true});expect(p.publishedOnly?.winner?.resultId).toBe(id('old'));expect(await snapshot()).toEqual(before);
   await createRecord(db,'published','by-other','USD_BY',160,true);try{const p=await plan();expect(p.blockers).toContain('MULTIPLE_MANUAL_CURRENT_RECORDS');expect(p.writerParity).toBeNull();}finally{await db.record.delete({where:{id:id('rec-published')}});}
   await db.record.create({data:{id:id('detached'),classId:klass,seriesCode:'USD_BY',stageId:stage('by'),seasonId:season('by'),value:145,unit:'DB',achievedAt:date,isCurrent:true}});
   try{const p=await plan();expect(p.blockers).toContain('DETACHED_CURRENT_RECORD_REQUIRES_REVIEW');expect(p.writerParity).toBeNull();}finally{await db.record.delete({where:{id:id('detached')}});}
  }finally{await db.record.update({where:{id:id('rec-old')},data:{isManualOverride:false}});}
 });
 it('fails closed on actual FK-valid cross-registration/class/number lineage and wrong series on linked record, no foreign identifiers',async()=>{
  await db.result.update({where:{id:id('published')},data:{registrationId:id('ru')}});
  try{const p=await plan();expect(p.blockers).toContain('CONTRADICTORY_PROVENANCE');expect(p.writerParity).toBeNull();expect(JSON.stringify(p)).not.toContain(id('ru'));}finally{await db.result.update({where:{id:id('published')},data:{registrationId:id('published')}});}
  await db.registrationClass.update({where:{id:id('published')},data:{numberId:id('ru')}});
  try{const p=await plan();expect(p.blockers).toContain('CONTRADICTORY_PROVENANCE');expect(p.writerParity).toBeNull();}finally{await db.registrationClass.update({where:{id:id('published')},data:{numberId:id('published')}});}
  await createRecord(db,'published','by-other','KZ',160);
  try{const p=await plan();expect(p.blockers).toContain('CONTRADICTORY_PROVENANCE');expect(p.writerParity).toBeNull();}finally{await db.record.delete({where:{id:id('rec-published')}});}
 });
 it('waits on the same pair mutex and sees the result committed during wait; different series pair independent',async()=>{
  let pending:Promise<Awaited<ReturnType<typeof plan>>>|undefined;
  await db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-record:USD_BY'}),hashtext(${klass}))`;
   pending=plan();let waiting=false;for(let i=0;i<100;i++){const [row]=await db.$queryRaw<{waiting:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())) AS waiting`;if(row.waiting){waiting=true;break;}await new Promise(r=>setTimeout(r,20));}expect(waiting).toBe(true);
   expect((await plan('kz')).writerParity?.winner?.resultId).toBe(id('kz'));
   await tx.result.create({data:{id:id('future'),registrationId:id('future'),registrationClassId:id('future'),value:175,unit:'DB'}});
  },{isolationLevel:'ReadCommitted',timeout:10000});
  const p=await pending!;expect(p.writerParity?.winner?.resultId).toBe(id('future'));expect(p.publishedOnly?.winner?.resultId).toBe(id('future'));
 });
});
