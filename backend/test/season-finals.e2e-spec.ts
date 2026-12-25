import {ConflictException} from '@nestjs/common';
import {randomBytes} from 'node:crypto';
import pg from 'pg';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {assertProgrammeOfflineFloor,lockStageSeason,strictBassRaceProgrammeWriterEnabled,syncStageFinal} from '../src/stages/stage-final-state';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';
import {Prisma} from '../src/generated/prisma/client';
import {bassRaceClassSql,isBassRaceClass} from '../src/common/bassrace-class';
import {PrismaService} from '../src/prisma/prisma.service';
import {SeasonClassificationsService} from '../src/sport-achievements/season-classifications.service';
import {RecordsService} from '../src/records/records.service';
import {ResultsService} from '../src/results/results.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {StagesService} from '../src/stages/stages.service';

const suite=process.env.USD_SPORT_ACHIEVEMENTS_TEST==='1'?describe:describe.skip;
suite('season finals and stable calendar numbers on disposable PostgreSQL 18',()=>{
 const r='season-final-fixture';
 const day=(n:number)=>new Date(Date.UTC(2088,5,n,12));
 const actor={sub:r,role:'ADMIN'} as const;
 let db:PrismaService, titles:SeasonClassificationsService, stages:StagesService, allowed=false;
 const writerFlag='USD_BASSRACE_FINAL_STRICT_PROGRAMME_WRITER';
 const priorWriter=process.env[writerFlag];
 const pinFlag='USD_BASSRACE_FINAL_STRICT_PROGRAMME_WRITER_SHA',priorPin=process.env[pinFlag],revision='f'.repeat(40);
 const startDirectory=process.cwd();
 // Exercise the exact read-only query supplied by the release helper to the
 // currently running API container (here a separate Node process on test PG).
 const releaseState=(writer='false')=>{
  const shell=readFileSync(join(startDirectory,'../deploy/home-pc/release-approved.sh'),'utf8');
  const source=shell.split("<<'USD_SPORT_FLOOR_JS'\n")[1]?.split('\nUSD_SPORT_FLOOR_JS\n')[0];
  if(!source)throw Error('Release floor probe not found');
  return execFileSync(process.execPath,['--input-type=commonjs','-'],{cwd:startDirectory,
   input:source,env:{...process.env,[writerFlag]:writer},encoding:'utf8'}).trim();
 };
 let imageDirectory:string;
 const grantData=(stageId:string,overrides:{expiresAt?:Date;acceptedAt?:Date;revokedAt?:Date}={})=>({
  stageId,baselineSha256:randomBytes(32).toString('hex'),tokenHash:randomBytes(32).toString('hex'),
  expiresAt:new Date(Date.now()+3600_000),...overrides,
 });
 let settings:{legal:Prisma.JsonValue;navigation:Prisma.JsonValue}|null=null;
 const request={user:actor,ip:'127.0.0.1'} as AuthenticatedRequest;
 const consentTarget='legal-document-photoProfileConsent-final-fixture';
 const legal={legalVersion:'8',legalApproved:true,documents:{photoProfileConsent:{url:'/test/consent',targetId:consentTarget}}};

 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||
    !/^\/usd_(sport_test|identity_auth_ci)$/.test(url.pathname)||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  db=new PrismaService();
  const [version]=await db.$queryRaw<Array<{version:string}>>`SELECT current_setting('server_version_num') AS version`;
  if(!version.version.startsWith('18')||await db.season.count()||await db.participant.count())throw Error('Empty PostgreSQL 18 database required');
  allowed=true;
  imageDirectory=mkdtempSync(join(tmpdir(),'usd-synthetic-sport-image-'));
  writeFileSync(join(imageDirectory,'usd-release.json'),JSON.stringify({revision}));
  process.chdir(imageDirectory);
  process.env[pinFlag]=revision;
  process.env[writerFlag]='true';
  titles=new SeasonClassificationsService(db);
  stages=new StagesService(db,{log:async()=>undefined} as never);
  settings=await db.siteSettings.findUnique({where:{id:'default'},select:{legal:true,navigation:true}});
  await db.siteSettings.upsert({where:{id:'default'},update:{legal,navigation:{featureControls:{automaticSeasonChampions:true,sportShowcase:true}}},
   create:{id:'default',legal,navigation:{featureControls:{automaticSeasonChampions:true,sportShowcase:true}},branding:{},homepage:{},stream:{},liveResults:{},contacts:{},social:{},seo:{},footer:{},registration:{}}});
  await db.user.create({data:{id:r,email:'final-fixture@example.invalid',passwordHash:'synthetic-fixture-only',role:'ADMIN'}});
  await db.season.createMany({data:[
   {id:r,name:'Синтетический сезон А',year:2088,status:'ACTIVE'},
   {id:r+'-other',name:'Синтетический сезон Б',year:2089,status:'ACTIVE'},
  ]});
  await db.direction.create({data:{id:r,name:'SPL'}});
  await db.class.create({data:{id:r,code:r,name:'Класс QA',directionId:r}});
  await db.stage.createMany({data:[
   {id:r+'-final',seasonId:r,name:'Финал A',status:'COMPLETED',date:day(19),stageNumber:12},
   {id:r+'-open',seasonId:r,name:'Открытие A',status:'PUBLISHED',date:day(4),stageNumber:90},
   {id:r+'-late',seasonId:r,name:'Позднее обычное выступление: «Финал» в старом названии',status:'COMPLETED',date:day(23),resultsPublishedAt:day(23),stageNumber:91},
   {id:r+'-cup',seasonId:r,name:'Кубок A',status:'COMPLETED',date:day(1),stageNumber:78},
   {id:r+'-other-final',seasonId:r+'-other',name:'Финал Б',status:'COMPLETED',resultsPublishedAt:day(12),date:day(12),stageNumber:42},
  ]});
  await db.stageMetadata.createMany({data:[
   {stageId:r+'-final',kind:'FINAL'},{stageId:r+'-other-final',kind:'FINAL'},
   {stageId:r+'-open',kind:'OPENING'},{stageId:r+'-cup',kind:'WINTER_CUP'},
  ]});
  await db.seasonActiveFinal.createMany({data:[
   {seasonId:r,stageId:r+'-final'},{seasonId:r+'-other',stageId:r+'-other-final'},
  ]});
  await db.participant.createMany({data:[1,2,3,4].map(number=>({
   id:r+'-athlete-'+number,firstName:'Тестовый',lastName:String(number),isPublic:true,
   publicationConsent:{identity:true,results:true,car:true,carPhoto:true},publicationConsentAt:day(1),publicationConsentVersion:'publication-v6@'+consentTarget,
  }))});
  for(const [number,site,person,place] of [[1,'-final',1,1],[2,'-final',2,2],[3,'-final',3,3],[4,'-other-final',4,1],[5,'-late',1,1]] as const){
   const id=r+'-row-'+number,stageId=r+site,participantId=r+'-athlete-'+person;
   await db.car.create({data:{id,participantId,brand:'Fixture',model:'Auto',registrationNumber:'FINALS-'+number,photoUrl:'uploads/test-'+number}});
   await db.carConfiguration.create({data:{id,carId:id,name:'Fixture'}});
   await db.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
   await db.registration.create({data:{id,participantId,carId:id,stageId,participantNumber:number,
    configurationVersionId:id,configurationSnapshot:{},source:'PRE_REGISTRATION'}});
   await db.registrationNumber.create({data:{id,registrationId:id,stageId,number,isPrimary:true}});
   await db.registrationClass.create({data:{id,registrationId:id,classId:r,numberId:id}});
   await db.result.create({data:{id,registrationId:id,registrationClassId:id,value:100+number,unit:'DB',place}});
  }
 });

 afterAll(async()=>{
  if(!db)return;
  try{
   if(!allowed)return;
   await db.auditLog.deleteMany({where:{userId:r}});
   await db.seasonClassification.deleteMany({where:{seasonId:r}});
   await db.registration.deleteMany({where:{id:{startsWith:r}}});
   await db.car.deleteMany({where:{id:{startsWith:r}}});
   await db.participant.deleteMany({where:{id:{startsWith:r}}});
   await db.stage.deleteMany({where:{seasonId:{startsWith:r}}});
   await db.class.deleteMany({where:{id:{startsWith:r}}});
   await db.direction.deleteMany({where:{id:{startsWith:r}}});
   await db.season.deleteMany({where:{id:{startsWith:r}}});
   await db.user.deleteMany({where:{id:r}});
   if(settings)await db.siteSettings.update({where:{id:'default'},data:{
    legal:settings.legal===null?Prisma.JsonNull:settings.legal,navigation:settings.navigation===null?Prisma.JsonNull:settings.navigation,
   }});
   else await db.siteSettings.deleteMany({where:{id:'default'}});
  }finally{
   if(priorWriter===undefined)delete process.env[writerFlag];else process.env[writerFlag]=priorWriter;
   if(priorPin===undefined)delete process.env[pinFlag];else process.env[pinFlag]=priorPin;
   if(imageDirectory){process.chdir(startDirectory);rmSync(imageDirectory,{recursive:true,force:true})}
   await db.$disconnect();
  }
 });

 it('requires the exact approved central image, never a development, different or LAN writer',()=>{
  const priorLan=process.env.USD_VENUE_LAN_MODE;
  try{
   expect(releaseState()).toBe('clear');expect(releaseState('true')).toBe('protected');
   expect(strictBassRaceProgrammeWriterEnabled()).toBe(true);
   for(const candidate of [undefined,'development','A'.repeat(40),'a'.repeat(40)]){
    if(candidate===undefined)delete process.env[pinFlag];else process.env[pinFlag]=candidate;
    expect(strictBassRaceProgrammeWriterEnabled()).toBe(false);
   }
   process.env[pinFlag]=revision;
   writeFileSync(join(imageDirectory,'usd-release.json'),JSON.stringify({revision:'development'}));
   expect(strictBassRaceProgrammeWriterEnabled()).toBe(false);
   writeFileSync(join(imageDirectory,'usd-release.json'),JSON.stringify({revision}));
   process.env.USD_VENUE_LAN_MODE='true';
   expect(strictBassRaceProgrammeWriterEnabled()).toBe(false);
  }finally{process.env[pinFlag]=revision;if(priorLan===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=priorLan}
 });

 it('serializes the export-first race, accepted grants and unfinished reviews per stage',async()=>{
  const stageId=r+'-final',other=r+'-other-final';
  const inspect=()=>db.$transaction(async tx=>{await lockStageSeason(tx,r);await assertProgrammeOfflineFloor(tx,stageId)});
  // Hold the real exporter lock while issuing a grant that has not committed.
  let entered!:()=>void,release!:()=>void;
  const inside=new Promise<void>(ok=>entered=ok),resume=new Promise<void>(ok=>release=ok);
  const grantFirst=db.$transaction(async tx=>{
   await lockStageSeason(tx,r);const row=await tx.venueSyncAuthorization.create({data:grantData(stageId,{acceptedAt:new Date()})});
   entered();await resume;return row.id;
  });
  await inside;
  let waiter!:(pid:number)=>void;
  const pidReady=new Promise<number>(ok=>waiter=ok);
  const attempt=expect(db.$transaction(async tx=>{
   const [backend]=await tx.$queryRaw<Array<{pid:number}>>`SELECT pg_backend_pid() AS pid`;
   waiter(backend.pid);await lockStageSeason(tx,r);await assertProgrammeOfflineFloor(tx,stageId);
  })).rejects.toThrow(/действующий офлайн-пакет/);
  const pid=await pidReady;
  // Do not infer this race from a sleep. Confirm the second real connection
  // is waiting on the issuer before committing the earlier, still-hidden row.
  try{
   let waiting=false;
   for(let i=0;i<100&&!waiting;i++){
    const [row]=await db.$queryRaw<Array<{waiting:boolean}>>`SELECT cardinality(pg_blocking_pids(${pid}::int))>0 AS waiting`;
    waiting=row.waiting;if(!waiting)await new Promise(ok=>setTimeout(ok,5));
   }
   expect(waiting).toBe(true);
  }finally{release()}
  const id=await grantFirst;
  try{
   await attempt;
   await db.venueSyncAuthorization.update({where:{id},data:{expiresAt:new Date(0)}});
   await inspect();
   const review=await db.venueReturnReview.create({data:{authorizationId:id,stageId,journalEndHash:'a'.repeat(64),journalContentHash:'b'.repeat(64),conflicts:[]}});
   for(const status of ['PENDING','DEFERRED','APPROVED']){
    await db.venueReturnReview.update({where:{id:review.id},data:{status}});
    await expect(inspect()).rejects.toThrow(ConflictException);
   }
   await db.venueReturnReview.update({where:{id:review.id},data:{status:'APPLIED'}});
   await db.venueSyncAuthorization.update({where:{id},data:{expiresAt:new Date(Date.now()+3600_000),revokedAt:new Date()}});
   const elsewhere=await db.venueSyncAuthorization.create({data:grantData(other)});
   try{await inspect()}finally{await db.venueSyncAuthorization.delete({where:{id:elsewhere.id}})}
  }finally{await db.venueReturnReview.deleteMany({where:{authorizationId:id}});await db.venueSyncAuthorization.delete({where:{id}})}
 });

 it('re-reads a concurrently promoted metadata-free regular stage instead of publishing past its live grant',async()=>{
  const id=r+'-final';
  const original=await db.stage.findUniqueOrThrow({where:{id}});
  await db.seasonActiveFinal.delete({where:{seasonId:r}});
  await db.stageMetadata.delete({where:{stageId:id}});
  const grant=await db.venueSyncAuthorization.create({data:grantData(id)});
  let notify!:(pid:number)=>void,release!:()=>void;
  const entered=new Promise<number>(ok=>notify=ok),resume=new Promise<void>(ok=>release=ok);
  const promote=db.$transaction(async tx=>{
   await lockStageSeason(tx,r);
   await syncStageFinal(tx,original,'FINAL');
   const [backend]=await tx.$queryRaw<Array<{pid:number}>>`SELECT pg_backend_pid() AS pid`;
   notify(backend.pid);await resume;
  });
  const blocker=await entered;
  const outcome=stages.setResultsPublication(id,true,true,request).then(()=>null,e=>e as Error);
  try{
   let waiting=false;
   for(let i=0;i<100&&!waiting;i++){
    const [row]=await db.$queryRaw<Array<{waiting:boolean}>>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE
     datname=current_database() AND ${blocker}::int=ANY(pg_blocking_pids(pid))) AS waiting`;
    waiting=row.waiting;if(!waiting)await new Promise(ok=>setTimeout(ok,5));
   }
   expect(waiting).toBe(true);
  }finally{release();await promote}
  try{
   expect(await outcome).toBeInstanceOf(ConflictException);
   expect((await db.stage.findUniqueOrThrow({where:{id}})).resultsPublishedAt).toBeNull();
   expect((await db.stageMetadata.findUniqueOrThrow({where:{stageId:id}})).programPublishedAt).toBeNull();
  }finally{await db.venueSyncAuthorization.delete({where:{id:grant.id}})}
 });

 it('holds a real return lease through acknowledgement, and rejects a return admitted after expiry',async()=>{
  const stageId=r+'-final';
  const {admitLegacyProgrammeReturn}=await import('../scripts/venue-sync/programme-return-floor.mjs');
  const client=new pg.Client({connectionString:process.env.DATABASE_URL});await client.connect();
  const start=await db.venueSyncAuthorization.create({data:grantData(stageId)});
  const fresh=async()=>{
   const row=await db.venueSyncAuthorization.findUniqueOrThrow({where:{id:start.id}});
   return row.revokedAt===null&&row.expiresAt.getTime()>Date.now();
  };
  try{
   await admitLegacyProgrammeReturn(client,stageId,fresh);
   await db.venueSyncAuthorization.update({where:{id:start.id},data:{expiresAt:new Date(0)}});
   await expect(db.$transaction(tx=>assertProgrammeOfflineFloor(tx,stageId))).rejects.toThrow(/переносится журнал/);
   await expect(admitLegacyProgrammeReturn(client,stageId,fresh)).rejects.toMatchObject({code:'RETURN_AUTHORITY_INACTIVE'});
  }finally{await client.end();await db.venueSyncAuthorization.delete({where:{id:start.id}})}
  await db.$transaction(async tx=>{
   await assertProgrammeOfflineFloor(tx,stageId);
   const arriving=new pg.Client({connectionString:process.env.DATABASE_URL});await arriving.connect();
   try{await expect(admitLegacyProgrammeReturn(arriving,stageId)).rejects.toMatchObject({code:'RETURN_PROGRAMME_BUSY'})}
   finally{await arriving.end()}
  });
 });

 it('uses the same Unicode BassRace class boundaries in PostgreSQL and the writer',async()=>{
  for(const label of [
   'BassRace', 'Bass Race', 'SPL Bass-Race129.9', 'USD_BASS-RACE_129',
   'Бас рейс 169.9','БАС РЕЙС 169.9','Басс-рейс149.9','SPL Bass Racer','Бас-рейсер','БАСС-РЕЙСЕР',
   'НеБасс-рейс','СуперBassRace','BassRaceЭлит','BassRaceΔ','USD_BASS-RACER_129',
   'NotBassRace','BassRaceElite','129.9','SPL_CUSTOM',
  ]){
   for(const cls of [{name:label,code:'SPL_CUSTOM',direction:{name:'SPL'}},
    {name:'129.9',code:label,direction:{name:'SPL'}},
    {name:'129.9',code:'SPL_CUSTOM',direction:{name:label}}]){
    const [row]=await db.$queryRaw<Array<{race:boolean;fromC:boolean}>>`SELECT
       ${bassRaceClassSql(Prisma.sql`${cls.name}::text`,Prisma.sql`${cls.code}::text`,Prisma.sql`${cls.direction.name}::text`)} AS race,
       ${bassRaceClassSql(Prisma.sql`(${cls.name}::text COLLATE pg_catalog."C")`,Prisma.sql`(${cls.code}::text COLLATE pg_catalog."C")`,Prisma.sql`(${cls.direction.name}::text COLLATE pg_catalog."C")`)} AS "fromC"`;
    expect([row.race,row.fromC]).toEqual([isBassRaceClass(cls),isBassRaceClass(cls)]);
   }
  }
 });

 it('uses the publication flag and saved places, separates seasons and supplies a stable protocol link',async()=>{
  expect((await titles.publicList({year:2088})).data).toEqual([]);
  expect((await titles.publicList({year:2089})).data).toMatchObject([{participantId:r+'-athlete-4',place:1}]);
  // Reader-first/default-off: ordinary final results still publish, no new
  // King programme is frozen by a process that has not enabled the writer.
  delete process.env[writerFlag];
  try{
   await stages.setResultsPublication(r+'-final',true,true,request);
   expect(await db.stageMetadata.findUniqueOrThrow({where:{stageId:r+'-final'}})).toMatchObject({
    publishedBassRaceClasses:null,publishedBassRaceClassesV2:null,programPublishedAt:null,
   });
  }finally{process.env[writerFlag]='true'}
  const rows=(await titles.publicList({year:2088,classId:r,directionId:r})).data;
  expect(rows.map(row=>[row.participantId,row.place,row.protocolUrl])).toEqual([1,2,3].map(place=>[r+'-athlete-'+place,place,'/results?stageId='+r+'-final']));
  expect(rows[0].id).toBe('final-'+r+'-final-'+r+'-1');
  expect(rows.map(row=>row.finalMeasure)).toEqual([101,102,103].map(value=>({value,unit:'DB'}))); // later stage's 105 is not the final
  expect(rows[0].seasonCar).toMatchObject({id:r+'-row-1'});
  expect(rows[0].seasonCar?.id).not.toBe(r+'-row-5');
  await db.participant.update({where:{id:r+'-athlete-1'},data:{publicationConsent:{identity:true,results:true,car:true,carPhoto:false}}});
  expect((await titles.publicList({year:2088,classId:r})).data[0].seasonCar).toBeNull();
  await db.participant.update({where:{id:r+'-athlete-1'},data:{publicationConsent:{identity:true,results:true,car:true,carPhoto:true}}});
  await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{automaticSeasonChampions:true,sportShowcase:false}}}});
  expect((await titles.publicList({year:2088,classId:r})).data[0]).not.toHaveProperty('seasonCar');
  await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{automaticSeasonChampions:true,sportShowcase:true}}}});

  expect((await titles.publicList({athleteId:r+'-athlete-3'})).data).toMatchObject([{place:3}]);
  await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{automaticSeasonChampions:false}}}});
  expect((await titles.publicList({year:2088})).data).toEqual([]);
  await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{automaticSeasonChampions:true,sportShowcase:true}}}});
 });

 it('fails closed for missing place, duplicate places, or repeated athlete, without promoting another medal',async()=>{
  const winner={where:{id:r+'-row-1'}};
  await db.result.update({...winner,data:{place:null}});
  expect((await titles.publicList({year:2088})).data).toEqual([]);
  await db.result.update({...winner,data:{place:2}});
  expect((await titles.publicList({year:2088})).data).toEqual([]);
  await db.result.update({...winner,data:{place:1}});
  await db.registration.update({where:{id:r+'-row-2'},data:{participantId:r+'-athlete-1'}});
  expect((await titles.publicList({year:2088})).data).toEqual([]);
  await db.registration.update({where:{id:r+'-row-2'},data:{participantId:r+'-athlete-2'}});
  await db.participant.update({where:{id:r+'-athlete-1'},data:{publicationConsent:{identity:true,results:false}}});
  expect((await titles.publicList({year:2088})).data.map(row=>row.place)).toEqual([2,3]);
  await db.participant.update({where:{id:r+'-athlete-1'},data:{publicationConsent:{identity:true,results:true,car:true,carPhoto:true}}});
  await stages.update(r+'-final',{status:'CANCELLED'},request);
  expect((await titles.publicList({year:2088})).data).toEqual([]);
  await stages.update(r+'-final',{status:'COMPLETED'},request);
  expect((await titles.publicList({year:2088,classId:r})).data[0]).toMatchObject({participantId:r+'-athlete-1'});
 });

 it('selects one King only from the complete snapshotted BassRace finals programme',async()=>{
  const stageId=r+'-final', bassId=r+'-bass';
  const classIds=['129','139','149','159'].map(mark=>bassId+'-'+mark);
  await db.direction.create({data:{id:bassId,name:'Bass Race'}});
  for(const id of classIds){
   // Historical imports sometimes preserve specific BassRace class names under SPL.
   // The final programme must still include the fourth, not hand out King for 3/4.
   const legacy=id===classIds[2]||id===classIds[3];
   await db.class.create({data:{id,code:id,name:legacy?(id===classIds[3]?'Bass Race 159.9':'Bass Race 149.9'):id,directionId:legacy?r:bassId}});
   await db.stageClass.create({data:{classId:id,stageId}});
  }
  async function bassPlace(classIndex:number,regNo:number,person:number,place:number,verified=true){
   const id=r+'-bass-row-'+regNo,participantId=r+'-athlete-'+person;
   await db.car.create({data:{id,participantId,brand:'Fixture',model:'Auto',registrationNumber:'FINALS-BR-'+regNo,photoUrl:'uploads/bass-final-'+regNo}});
   await db.carConfiguration.create({data:{id,carId:id,name:'Fixture'}});
   await db.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
   await db.registration.create({data:{id,participantId,carId:id,stageId,participantNumber:regNo,
    configurationVersionId:id,configurationSnapshot:{},source:'PRE_REGISTRATION'}});
   await db.registrationNumber.create({data:{id,registrationId:id,stageId,number:regNo,isPrimary:true}});
   await db.registrationClass.create({data:{id,registrationId:id,classId:classIds[classIndex],numberId:id}});
   await db.result.create({data:{id,registrationId:id,registrationClassId:id,value:100,unit:'DB',place,
    isHistorical:!verified,verificationStatus:verified?'NOT_REQUIRED':'PENDING'}});
   return id;
  }
  const king=async()=>(await titles.publicList({year:2088,directionId:bassId})).data.find(row=>row.nomination==='KING_OF_BASSRACE');
  // The earlier publication has an empty BassRace programme; a class edit alone cannot create a title.
  for(let i=0;i<3;i++)await bassPlace(i,11+i,1,1);
  expect(await king()).toBeUndefined();
  // Simulate an existing V1 frozen programme from a previously deployed writer.
  // Read behavior/IDs and the stored array must not be retroactively changed.
  const legacyPublishedAt=(await db.stage.findUniqueOrThrow({where:{id:stageId}})).resultsPublishedAt!;
  await db.stageMetadata.update({where:{stageId},data:{
   publishedBassRaceClasses:classIds.slice(0,3),programPublishedAt:legacyPublishedAt,
  }});
  const oldKing=await king();
  expect(oldKing).toMatchObject({participantId:r+'-athlete-1'});
  const legacyMetadata=await db.stageMetadata.findUniqueOrThrow({where:{stageId}});
  await stages.setResultsPublication(stageId,true,true,request);
  expect(await db.stageMetadata.findUniqueOrThrow({where:{stageId}})).toEqual(legacyMetadata);
  expect(await king()).toEqual(oldKing);
  await stages.setResultsPublication(stageId,false,true,request);
  // A recorded-but-not-enrolled BassRace class needs review before freezing a new programme.
  await db.stageClass.updateMany({where:{stageId,classId:classIds[2]},data:{isActive:false}});
  await expect(stages.setResultsPublication(stageId,true,true,request)).rejects.toThrow(ConflictException);
  expect((await db.stage.findUniqueOrThrow({where:{id:stageId}})).resultsPublishedAt).toBeNull();
  await db.stageClass.updateMany({where:{stageId,classId:classIds[2]},data:{isActive:true}});
  const grant=await db.venueSyncAuthorization.create({data:grantData(stageId)});
  try{
   await expect(stages.setResultsPublication(stageId,true,true,request)).rejects.toThrow(/офлайн-пакет/);
   expect((await db.stage.findUniqueOrThrow({where:{id:stageId}})).resultsPublishedAt).toBeNull();
  }finally{await db.venueSyncAuthorization.delete({where:{id:grant.id}})}
  await stages.setResultsPublication(stageId,true,true,request);
  expect(releaseState()).toBe('protected');
  // A stale local package may now be presented to either the operator or HTTP return path.
  const cli=new pg.Client({connectionString:process.env.DATABASE_URL});await cli.connect();
  try{
   const {admitLegacyProgrammeReturn}=await import('../scripts/venue-sync/programme-return-floor.mjs');
   await expect(admitLegacyProgrammeReturn(cli,stageId)).rejects.toMatchObject({code:'RETURN_PROGRAMME_INCOMPATIBLE'});
  }finally{await cli.end()}
  const publication=await db.stage.findUniqueOrThrow({where:{id:stageId}});
  expect(await db.stageMetadata.findUnique({where:{stageId}})).toMatchObject({
   publishedBassRaceClasses:null,publishedBassRaceClassesV2:classIds,programPublishedAt:publication.resultsPublishedAt,
  });
  expect(await king()).toBeUndefined();
  // Removing the missing class from admin after publication cannot turn 3/4 into a win.
  await db.stageClass.updateMany({where:{stageId,classId:classIds[3]},data:{isActive:false}});
  expect(await king()).toBeUndefined();
  const last=await bassPlace(3,14,2,1);
  expect(await king()).toBeUndefined();
  await db.registration.update({where:{id:last},data:{participantId:r+'-athlete-1'}});
  expect(await king()).toMatchObject({participantId:r+'-athlete-1',sourceStageId:stageId,protocolUrl:'/results?stageId='+stageId});
  // A rollback image updates the Stage publication marker but cannot affirm
  // the new official programme. Keep the historical snapshot ineligible.
  const newer=new Date(publication.resultsPublishedAt!.getTime()+60_000);
  await db.stage.update({where:{id:stageId},data:{resultsPublishedAt:newer}});
  expect(await king()).toBeUndefined();
  await db.stageClass.updateMany({where:{stageId,classId:classIds[3]},data:{isActive:true}});
  const oldSnapshot=await db.stageMetadata.findUniqueOrThrow({where:{stageId}});
  delete process.env[writerFlag];
  try{
   await stages.setResultsPublication(stageId,true,true,request);
   expect(await db.stageMetadata.findUniqueOrThrow({where:{stageId}})).toEqual(oldSnapshot);
   expect(await king()).toBeUndefined();
  }finally{process.env[writerFlag]='true'}
  await stages.setResultsPublication(stageId,true,true,request);
  expect((await db.stageMetadata.findUnique({where:{stageId}}))?.programPublishedAt?.toISOString()).toBe(newer.toISOString());
  const finalKing=await king();
  expect((await titles.publicList({year:2088,directionId:bassId})).data.every(row=>row.finalMeasure===null)).toBe(true);
  expect(finalKing?.seasonCar?.id).toMatch(new RegExp(r+'-bass-row-'));
  // Exact older reader extraction: a V2 title must be hidden safely on rollback.
  const previousReader=await db.$queryRaw<Array<{classId:string}>>`
   SELECT program."classId" FROM "StageMetadata" meta JOIN "Stage" g ON g.id=meta."stageId"
   CROSS JOIN LATERAL jsonb_array_elements_text(
    CASE WHEN meta."programPublishedAt"=g."resultsPublishedAt" AND jsonb_typeof(meta."publishedBassRaceClasses")='array'
    THEN meta."publishedBassRaceClasses" ELSE '[]'::jsonb END
   ) program("classId") WHERE g.id=${stageId}
  `;
  expect(previousReader).toEqual([]);
  const strictMetadata=await db.stageMetadata.findUniqueOrThrow({where:{stageId}});
  // An old writer trying to reinsert a V1 array or reset the timestamp while
  // preserving V2 must fail the database invariant instead of downgrading safety.
  await expect(db.$executeRaw`UPDATE "StageMetadata" SET "publishedBassRaceClasses"='["old-writer"]'::jsonb,
    "programPublishedAt"=CURRENT_TIMESTAMP WHERE "stageId"=${stageId}`).rejects.toThrow(/StageMetadata_bassrace_programme_v2_isolation_check/);
  await expect(db.$executeRaw`UPDATE "StageMetadata" SET "programPublishedAt"=NULL
    WHERE "stageId"=${stageId}`).rejects.toThrow(/StageMetadata_bassrace_programme_v2_isolation_check/);
  expect(await db.stageMetadata.findUniqueOrThrow({where:{stageId}})).toEqual(strictMetadata);
  // No malformed or duplicated snapshot can award a V2 title.
  await db.stageMetadata.update({where:{stageId},data:{publishedBassRaceClassesV2:[...classIds,classIds[0]]}});
  expect(await king()).toBeUndefined();
  await expect(db.stageMetadata.update({where:{stageId},data:{publishedBassRaceClassesV2:[...classIds,42]}})).rejects.toThrow();
  expect(await king()).toBeUndefined();
  await db.stageMetadata.update({where:{stageId},data:{publishedBassRaceClassesV2:classIds}});
  expect(await king()).toMatchObject({participantId:r+'-athlete-1'});
  const lateLegacy=r+'-late-programme-class';
  classIds.push(lateLegacy);
  await db.class.create({data:{id:lateLegacy,code:lateLegacy,name:'SPL Bass Racer',directionId:r}});
  await db.stageClass.create({data:{stageId,classId:lateLegacy}});
  expect(await king()).toMatchObject({participantId:r+'-athlete-1'});
  // Class/direction metadata may be edited after freezing; the projection
  // must fail closed even with no later result, not only check original names.
  await db.class.update({where:{id:lateLegacy},data:{name:'Бас рейс 169.9'}});
  expect(await king()).toBeUndefined();
  await db.stageClass.updateMany({where:{stageId,classId:lateLegacy},data:{isActive:false}});
  expect(await king()).toMatchObject({participantId:r+'-athlete-1'});
  const late=await bassPlace(4,16,2,1);
  // A non-assigned but recorded BassRace class must still prevent the title.
  expect(await king()).toBeUndefined();
  expect((await titles.publicList({year:2088,athleteId:r+'-athlete-1'})).data.every(row=>row.nomination!=='KING_OF_BASSRACE')).toBe(true);
  await db.class.update({where:{id:lateLegacy},data:{name:'SPL Bass Racer',code:'USD_BASS-RACE_169'}});
  expect(await king()).toBeUndefined();
  await db.class.update({where:{id:lateLegacy},data:{code:'SPL_CUSTOM_BASS_RACER'}});
  expect(await king()).toMatchObject({participantId:r+'-athlete-1'});
  await db.registration.delete({where:{id:late}});
  await db.car.delete({where:{id:late}});
  await db.stageClass.deleteMany({where:{stageId,classId:lateLegacy}});
  await db.class.delete({where:{id:lateLegacy}});
  classIds.pop();
  expect(await db.stageMetadata.findUniqueOrThrow({where:{stageId}})).toEqual(strictMetadata);
  // An enrolled class that changes its discipline after the freeze is no
  // longer eligible for King, and its elimination place must not be reranked.
  const enrolledId=classIds[2];
  const enrolled=await db.class.findUniqueOrThrow({where:{id:enrolledId},select:{name:true,code:true,directionId:true}});
  await db.class.update({where:{id:enrolledId},data:{name:'SPL Custom Racer',code:'SPL_CUSTOM_RENAMED',directionId:r}});
  expect(await king()).toBeUndefined();
  expect((await stages.findOne(stageId)).bassRaceProgrammeReviewRequired).toMatchObject({
    frozen:true,invalidatedClasses:['SPL Custom Racer'],
  });
  const recordsService=new RecordsService(db), resultsService=new ResultsService(db,recordsService,new ResultsRankingService(db));
  const protocol=await resultsService.findByStage(stageId);
  const enrolledRow=protocol.find(row=>row.registrationClass.class.id===enrolledId)!;
  expect(enrolledRow.registrationClass.class).toMatchObject({frozenBassRace:true});
  expect(enrolledRow.registration.stage).not.toHaveProperty('metadata');
  const publicStage=await stages.findPublishedOne(stageId);
  expect(publicStage.stageClasses.find(row=>row.classId===enrolledId)?.class).toMatchObject({frozenBassRace:true});
  expect(publicStage).not.toHaveProperty('metadata');
  expect(await recordsService.findManualCandidates(enrolledId)).toEqual([]);
  expect(await recordsService.recalculateCurrentRecord(enrolledId)).toEqual([]);
  expect(await db.record.count({where:{classId:enrolledId}})).toBe(0);

  const historicResult=await db.result.findUniqueOrThrow({where:{id:r+'-bass-row-13'}});
  await db.result.update({where:{id:historicResult.id},data:{place:8}});
  await new ResultsRankingService(db).recalculateByStageClass(stageId,enrolledId);
  expect((await db.result.findUniqueOrThrow({where:{id:historicResult.id}})).place).toBe(8);
  expect((await titles.publicList({year:2088,classId:enrolledId})).data).toEqual([]);
  await db.result.update({where:{id:historicResult.id},data:{place:historicResult.place}});
  await db.class.update({where:{id:enrolledId},data:enrolled});
  expect(await king()).toMatchObject({participantId:r+'-athlete-1'});
  expect(await db.stageMetadata.findUniqueOrThrow({where:{stageId}})).toEqual(strictMetadata);


  expect((await titles.publicList({year:2088,directionId:bassId})).data.filter(row=>row.nomination==='KING_OF_BASSRACE')).toHaveLength(1);

  const tie=await bassPlace(3,15,2,1);
  expect(await king()).toBeUndefined();
  const podium=async()=>(await titles.publicList({year:2088,classId:classIds[3]})).data.map(row=>row.place);
  expect(await podium()).toEqual([]);
  // An active, recorded result without an official placing is unfinished.
  // Removing that row before checking the class would hand out King early.
  await db.result.update({where:{id:tie},data:{place:null}});
  const unfinished=await king();
  await db.result.update({where:{id:tie},data:{place:1,isHistorical:true,verificationStatus:'PENDING'}});
  const disputed=await podium();
  await db.result.update({where:{id:tie},data:{place:2,isHistorical:false,verificationStatus:'NOT_REQUIRED'}});
  expect({unfinished:!!unfinished,disputed}).toEqual({unfinished:false,disputed:[]});
  expect(await podium()).toEqual([1,2]);
  expect(await king()).toMatchObject({participantId:r+'-athlete-1'});
  await db.result.update({where:{id:last},data:{isHistorical:true,verificationStatus:'PENDING'}});
  expect(await king()).toBeUndefined();
  expect((await titles.publicList({year:2089})).data.every(row=>row.nomination!=='KING_OF_BASSRACE')).toBe(true);
  const beforeWithdrawal=await db.stageMetadata.findUniqueOrThrow({where:{stageId}});
  // Explicit withdrawal has no public title; protection against an old writer
  // remains sticky. This is only this prospective synthetic final.
  await stages.setResultsPublication(stageId,false,true,request);
  expect(await db.stageMetadata.findUniqueOrThrow({where:{stageId}})).toMatchObject({
    publishedBassRaceClasses:null,publishedBassRaceClassesV2:[],protectedBassRaceClassIdsV2:classIds,programPublishedAt:null,
  });
  expect(releaseState()).toBe('protected'); // withdrawal is not a downgrade licence
  // Even explicitly unpublishing a V2 final and later renaming the class
  // cannot erase the historical classification or let dB ranking rewrite it.
  await db.class.update({where:{id:enrolledId},data:{name:'SPL Custom Racer',code:'SPL_CUSTOM_RENAMED',directionId:r}});
  await db.result.update({where:{id:historicResult.id},data:{place:8}});
  await new ResultsRankingService(db).recalculateByStageClass(stageId,enrolledId);
  expect((await db.result.findUniqueOrThrow({where:{id:historicResult.id}})).place).toBe(8);
  await expect(stages.setResultsPublication(stageId,true,true,request)).rejects.toThrow(ConflictException);
  expect((await db.stage.findUniqueOrThrow({where:{id:stageId}})).resultsPublishedAt).toBeNull();
  await db.class.update({where:{id:enrolledId},data:enrolled});
  await db.result.update({where:{id:historicResult.id},data:{place:historicResult.place}});

  await expect(db.$executeRaw`UPDATE "StageMetadata" SET "publishedBassRaceClasses"='["old-writer"]'::jsonb,
    "programPublishedAt"=CURRENT_TIMESTAMP WHERE "stageId"=${stageId}`).rejects.toThrow(/StageMetadata_bassrace_programme_v2_isolation_check/);
  expect(await king()).toBeUndefined();
  // Restore the test fixture's current original publication for later tests.
  // This is synthetic test data only (no real database is touched).
  await db.stage.update({where:{id:stageId},data:{resultsPublishedAt:beforeWithdrawal.programPublishedAt}});
  await db.stageMetadata.update({where:{stageId},data:{
   publishedBassRaceClassesV2:classIds,programPublishedAt:beforeWithdrawal.programPublishedAt,
  }});

 });

 it('lets ADMIN confirm a previously published final without touching the publication or sending mail',async()=>{
  const id=r+'-other-final',classId=r+'-archive-bass', directionId=r+'-archive-bass';
  const original=await db.stage.findUniqueOrThrow({where:{id}});
  const messages:string[]=[];
  const service=new StagesService(db,{log:async()=>undefined} as never,undefined,
   {resultsPublished:async()=>messages.push('unexpected')} as never);
  const review=async()=>(await service.findOne(id)).pendingBassRaceProgramme;
  const confirm=(revision:string)=>service.confirmFinalProgramme(id,revision,request);
  expect(await review()).toBeUndefined();
  await db.direction.create({data:{id:directionId,name:'Bass-Race'}});
  await db.class.create({data:{id:classId,code:classId,name:'BassRace 129.9',directionId}});
  await db.stageClass.create({data:{stageId:id,classId}});
  const legacyId=r+'-archive-legacy',customId=r+'-archive-custom';
  await db.class.createMany({data:[
   {id:legacyId,code:legacyId,name:'Bass Race 149.9',directionId:r},
   {id:customId,code:customId,name:'SPL Bass Racer',directionId:r},
  ]});
  await db.stageClass.createMany({data:[{stageId:id,classId:legacyId},{stageId:id,classId:customId}]});
  delete process.env[writerFlag];
  try {
   const disabled=await service.findOne(id);
   expect(disabled.pendingBassRaceProgramme).toBeUndefined();
   expect(disabled.bassRaceProgrammeWriterDisabled).toBe(true);
   await expect(confirm('a'.repeat(64))).rejects.toThrow(ConflictException);
  }finally{process.env[writerFlag]='true'}
  const first=(await review())!;
  expect(first).toMatchObject({classes:['BassRace 129.9','Bass Race 149.9'],revision:expect.stringMatching(/^[a-f0-9]{64}$/)});
  expect(await service.findPublishedOne(id)).not.toHaveProperty('pendingBassRaceProgramme');
  // An extra result may arrive after an operator opened the confirmation.
  // The pending hash itself is unchanged: the writer must recheck the protocol.
  const unassigned=r+'-archive-unassigned',reg=r+'-row-4';
  await db.class.create({data:{id:unassigned,code:unassigned,name:'Бас рейс 169.9',directionId:r}});
  await db.registrationClass.create({data:{id:unassigned,registrationId:reg,classId:unassigned,numberId:reg}});
  await db.result.create({data:{id:unassigned,registrationId:reg,registrationClassId:unassigned,value:169,unit:'DB',place:1}});
  expect(await review()).toBeUndefined();
  expect((await service.findOne(id)).bassRaceProgrammeReviewRequired).toEqual({frozen:false,classes:['Бас рейс 169.9']});
  await expect(confirm(first.revision)).rejects.toThrow(ConflictException);
  expect((await db.stageMetadata.findUnique({where:{stageId:id}}))?.programPublishedAt).toBeNull();
  expect((await db.stage.findUniqueOrThrow({where:{id}})).resultsPublishedAt).toEqual(original.resultsPublishedAt);
  await db.result.delete({where:{id:unassigned}});
  await db.registrationClass.delete({where:{id:unassigned}});
  await db.class.delete({where:{id:unassigned}});
  await db.stageClass.updateMany({where:{stageId:id,classId},data:{customName:'BassRace 139.9'}});
  await expect(confirm(first.revision)).rejects.toThrow(ConflictException);
  const current=(await review())!;
  expect(current.classes).toEqual(['BassRace 139.9','Bass Race 149.9']);
  await db.stage.update({where:{id},data:{resultsPublishedAt:null}});
  await expect(confirm(current.revision)).rejects.toThrow(ConflictException);
  expect((await db.stage.findUniqueOrThrow({where:{id}})).resultsPublishedAt).toBeNull();
  await db.stage.update({where:{id},data:{resultsPublishedAt:original.resultsPublishedAt}});
  const before=await db.stage.findUniqueOrThrow({where:{id}});
  const revision=(await review())!.revision;
  const lateGrant=await db.venueSyncAuthorization.create({data:grantData(id,{acceptedAt:new Date()})});
  try{
   await expect(confirm(revision)).rejects.toThrow(/офлайн-пакет/);
   expect((await db.stageMetadata.findUniqueOrThrow({where:{stageId:id}})).programPublishedAt).toBeNull();
   expect(await db.auditLog.count({where:{entityId:id,action:'STAGE_BASSRACE_PROGRAMME_CONFIRMED'}})).toBe(0);
  }finally{await db.venueSyncAuthorization.delete({where:{id:lateGrant.id}})}
  const attempts=await Promise.allSettled([confirm(revision),confirm(revision)]);
  expect(attempts.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  expect(attempts.filter(x=>x.status==='rejected')).toMatchObject([{reason:expect.any(ConflictException)}]);
  expect(await review()).toBeUndefined();
  expect(await db.stage.findUniqueOrThrow({where:{id}})).toEqual(before);
  expect(await db.stageMetadata.findUnique({where:{stageId:id}})).toMatchObject({
   publishedBassRaceClasses:null,publishedBassRaceClassesV2:[classId,legacyId],programPublishedAt:before.resultsPublishedAt,
  });
  expect(await db.auditLog.count({where:{entityId:id,action:'STAGE_BASSRACE_PROGRAMME_CONFIRMED'}})).toBe(1);
  expect(messages).toEqual([]);
 });

 it('flags a frozen BassRace programme mismatch privately without rewriting published history',async()=>{
  const id=r+'-other-final',classId=r+'-late-legacy-bass';
  const metadata=await db.stageMetadata.findUniqueOrThrow({where:{stageId:id}});
  const stage=await db.stage.findUniqueOrThrow({where:{id}});
  const publicBefore=await titles.publicList({year:2089});
  await db.class.create({data:{id:classId,code:classId,name:'Бас-рейс 159.9',directionId:r}});
  await db.stageClass.create({data:{stageId:id,classId}});
  const detail=await stages.findOne(id);
  expect(detail.pendingBassRaceProgramme).toBeUndefined();
  expect(detail.bassRaceProgrammeReviewRequired).toEqual({frozen:true,classes:['Бас-рейс 159.9']});
  expect(await stages.findPublishedOne(id)).not.toHaveProperty('bassRaceProgrammeReviewRequired');
  expect(await db.stageMetadata.findUniqueOrThrow({where:{stageId:id}})).toEqual(metadata);
  expect(await db.stage.findUniqueOrThrow({where:{id}})).toEqual(stage);
  expect(await titles.publicList({year:2089})).toEqual(publicBefore);
 });

 it('keeps historically approved and withdrawn manual editions and respects approval changes',async()=>{
  const draft=await titles.preview(actor,{year:2088,classId:r,protocolUrl:'https://example.invalid/synthetic-historical.pdf',
   entries:[{participantId:r+'-athlete-2',place:1}]});
  expect((await titles.publicList({year:2088,classId:r})).data[0].participantId).toBe(r+'-athlete-1');
  await titles.publish(actor,draft.id,{confirmed:true,currentId:null});
  expect((await titles.publicList({year:2088,classId:r})).data).toMatchObject([{id:draft.id,participantId:r+'-athlete-2',sourceStageId:null,finalMeasure:null}]);
  await titles.withdraw(actor,draft.id,{reason:'Synthetic QA'});
  expect((await titles.publicList({year:2088,classId:r})).data).toEqual([]);
  await stages.setResultsPublication(r+'-other-final',false,true,request);
  expect((await titles.publicList({year:2089})).data).toEqual([]);
 });

 it('keeps one active final per season and renumbers around late, draft, cancelled and deleted stages without rewriting IDs',async()=>{
  const draft=await stages.create({seasonId:r,name:'Второй проект финала',stageKind:'FINAL',date:day(30).toISOString()},request);
  expect(draft.stageNumber).toBeGreaterThan(90);
  await expect(stages.update(draft.id,{status:'PUBLISHED'},request)).rejects.toThrow(ConflictException);
  const final=(await stages.findAll()).find(row=>row.id===r+'-final')!;
  expect(final.calendarNumber).toBe(2);
  const late=await stages.create({seasonId:r,name:'Добавлен задним числом',date:day(2).toISOString(),status:'PUBLISHED'},request);
  const number=async()=>((await stages.findPublishedOne(final.id)).calendarNumber);
  expect(await number()).toBe(3);
  const search=await stages.findPublishedCalendar({season:'2088',q:'Финал A'});
  expect(search.data).toMatchObject([{id:final.id,calendarNumber:3}]);
  await stages.update(late.id,{status:'CANCELLED'},request);
  expect(await number()).toBe(2);
  await stages.update(late.id,{status:'PUBLISHED'},request);
  await db.stage.update({where:{id:late.id},data:{isDeleted:true}});
  expect(await number()).toBe(2);
  expect(await db.stage.findUnique({where:{id:final.id}})).toMatchObject({stageNumber:12});
  await expect(stages.update(final.id,{stageNumber:8},request)).rejects.toThrow(/Технический номер/);
 });

 it('serializes competing finals and reclaims a stale pointer left by the rollback API without inferring names',async()=>{
  const existing=r+'-final';
  await db.stage.update({where:{id:existing},data:{status:'CANCELLED'}});
  expect((await db.seasonActiveFinal.findUnique({where:{seasonId:r}}))?.stageId).toBe(existing);
  const a=await stages.create({seasonId:r,name:'Новый финал 1',stageKind:'FINAL',date:day(26).toISOString()},request);
  const b=await stages.create({seasonId:r,name:'Новый финал 2',stageKind:'FINAL',date:day(27).toISOString()},request);
  const attempts=await Promise.allSettled([a,b].map(stage=>stages.update(stage.id,{status:'PUBLISHED'},request)));
  expect(attempts.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  expect(attempts.filter(x=>x.status==='rejected')).toMatchObject([{reason:expect.any(ConflictException)}]);
  const active=await db.seasonActiveFinal.findUniqueOrThrow({where:{seasonId:r}});
  expect([a.id,b.id]).toContain(active.stageId);
  expect(await db.stage.count({where:{id:{in:[a.id,b.id]},status:'PUBLISHED'}})).toBe(1);
  await stages.remove(active.stageId,request);
  expect(await db.seasonActiveFinal.findUnique({where:{seasonId:r}})).toBeNull();
  const legacy=await db.stage.findUniqueOrThrow({where:{id:r+'-late'},include:{metadata:true}});
  expect(legacy.metadata).toBeNull();
  expect((await stages.findAll()).find(row=>row.id===legacy.id)).toMatchObject({stageKind:'REGULAR'});
  expect((await titles.publicList({year:2088})).data).toEqual([]);
 });

});
