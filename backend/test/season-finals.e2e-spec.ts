import {ConflictException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';
import {Prisma} from '../src/generated/prisma/client';
import {PrismaService} from '../src/prisma/prisma.service';
import {SeasonClassificationsService} from '../src/sport-achievements/season-classifications.service';
import {StagesService} from '../src/stages/stages.service';
import {isBassRaceClass} from '../src/common/bassrace-class';
import {bassRaceClassSql} from '../src/common/bassrace-sql';

const suite=process.env.USD_SPORT_ACHIEVEMENTS_TEST==='1'?describe:describe.skip;
suite('season finals and stable calendar numbers on disposable PostgreSQL 18',()=>{
 const r='season-final-fixture';
 const day=(n:number)=>new Date(Date.UTC(2088,5,n,12));
 const actor={sub:r,role:'ADMIN'} as const;
 let db:PrismaService, titles:SeasonClassificationsService, stages:StagesService, allowed=false;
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
  }finally{await db.$disconnect()}
 });

 it('uses the publication flag and saved places, separates seasons and supplies a stable protocol link',async()=>{
  expect((await titles.publicList({year:2088})).data).toEqual([]);
  expect((await titles.publicList({year:2089})).data).toMatchObject([{participantId:r+'-athlete-4',place:1}]);
  await stages.setResultsPublication(r+'-final',true,true,request);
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
   await db.class.create({data:{id,code:id,name:id,directionId:bassId}});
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
  await stages.setResultsPublication(stageId,false,true,request);
  await stages.setResultsPublication(stageId,true,true,request);
  const publication=await db.stage.findUniqueOrThrow({where:{id:stageId}});
  expect(await db.stageMetadata.findUnique({where:{stageId}})).toMatchObject({
   publishedBassRaceClasses:classIds,programPublishedAt:publication.resultsPublishedAt,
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
  await stages.setResultsPublication(stageId,true,true,request);
  expect((await db.stageMetadata.findUnique({where:{stageId}}))?.programPublishedAt?.toISOString()).toBe(newer.toISOString());
  const finalKing=await king();
  expect((await titles.publicList({year:2088,directionId:bassId})).data.every(row=>row.finalMeasure===null)).toBe(true);
  expect(finalKing?.seasonCar?.id).toMatch(new RegExp(r+'-bass-row-'));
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
 });

 it('holds a King when the frozen programme omits a generic-direction Cyrillic BassRace result and freezes imported classes on republish',async()=>{
  const stageId=r+'-final',bassId=r+'-bass',id=r+'-imported-bass',regId=r+'-imported-bass-row',participantId=r+'-athlete-2';
  await db.result.update({where:{id:r+'-bass-row-14'},data:{isHistorical:false,verificationStatus:'NOT_REQUIRED'}});
  const king=async()=>(await titles.publicList({year:2088,directionId:bassId})).data.find(row=>row.nomination==='KING_OF_BASSRACE');
  expect(await king()).toBeDefined();
  await db.class.create({data:{id,code:'БАСС-РЕЙС 169.9',name:'169.9',directionId:r}});
  await db.stageClass.create({data:{classId:id,stageId}});
  await db.car.create({data:{id:regId,participantId,brand:'Fixture',model:'Auto',registrationNumber:'FINALS-BR-IMPORTED'}});
  await db.carConfiguration.create({data:{id:regId,carId:regId,name:'Fixture'}});
  await db.carConfigurationVersion.create({data:{id:regId,configurationId:regId,version:1}});
  await db.registration.create({data:{id:regId,participantId,carId:regId,stageId,participantNumber:16,
    configurationVersionId:regId,configurationSnapshot:{},source:'PRE_REGISTRATION'}});
  await db.registrationNumber.create({data:{id:regId,registrationId:regId,stageId,number:16,isPrimary:true}});
  await db.registrationClass.create({data:{id:regId,registrationId:regId,classId:id,numberId:regId}});
  await db.result.create({data:{id:regId,registrationId:regId,registrationClassId:regId,value:161,unit:'DB',place:1}});
  expect(await king()).toBeUndefined();
  expect((await titles.publicList({year:2088,classId:id})).data[0]).toMatchObject({place:1,finalMeasure:null});
  await stages.setResultsPublication(stageId,false,true,request);
  await stages.setResultsPublication(stageId,true,true,request);
  expect((await db.stageMetadata.findUnique({where:{stageId}}))?.publishedBassRaceClasses).toEqual(expect.arrayContaining([id]));
  expect(await king()).toBeUndefined();
  // Changing the frozen programme manually to a non-BassRace class must never grant a false title.
  const meta=await db.stageMetadata.findUniqueOrThrow({where:{stageId}});
  await db.stageMetadata.update({where:{stageId},data:{publishedBassRaceClasses:[r]}});
  expect((await titles.publicList({year:2088})).data.some(row=>row.nomination==='KING_OF_BASSRACE')).toBe(false);
  await db.stageMetadata.update({where:{stageId},data:{publishedBassRaceClasses:meta.publishedBassRaceClasses as Prisma.InputJsonValue}});
 });

 it('refuses a corrupted non-BassRace or non-string frozen programme even when its lone class is won',async()=>{
  const stageId=r+'-other-final',stage=await db.stage.findUniqueOrThrow({where:{id:stageId}}),meta=await db.stageMetadata.findUniqueOrThrow({where:{stageId}});
  expect(stage.resultsPublishedAt).toBeTruthy();
  for(const programme of [[r],[r,123]]){
   await db.stageMetadata.update({where:{stageId},data:{publishedBassRaceClasses:programme,programPublishedAt:stage.resultsPublishedAt}});
   expect((await titles.publicList({year:2089})).data.some(row=>row.nomination==='KING_OF_BASSRACE')).toBe(false);
   expect((await titles.publicList({year:2089,classId:r})).data[0]).toMatchObject({place:1});
  }
  await db.stageMetadata.update({where:{stageId},data:{publishedBassRaceClasses:meta.publishedBassRaceClasses===null?Prisma.DbNull:meta.publishedBassRaceClasses as Prisma.InputJsonValue,programPublishedAt:meta.programPublishedAt}});
 });

 it('matches shared BassRace classification in PostgreSQL 18 including Unicode label boundaries and generic directions',async()=>{
  const cases=[
   {direction:{name:'BassRace'},code:'129',name:'129'},
   {direction:{name:'SPL'},code:'БАСС-РЕЙС 169.9',name:'169.9'},
   {direction:{name:'SPL'},code:'129',name:'Bass_Race129.9'},
   {direction:{name:'SPL'},code:'129',name:'Бас Рейс129'},
   {direction:{name:'SPL'},code:'NotBassRace',name:'Bass Racer'},
   {direction:{name:'SPL'},code:'ЖBassRace',name:'Бас-рейсер'},
   {direction:{name:'SPL'},code:'ÅBassRace',name:'BassRacer'},
   {direction:{name:'Bass'},code:'Race',name:'129'},
  ];
  const rows=await db.$queryRaw<{index:number;matches:boolean}[]>(Prisma.sql`SELECT (ordinality-1)::int AS index, ${bassRaceClassSql(Prisma.sql`row->>'direction'`,Prisma.sql`row->>'name'`,Prisma.sql`row->>'code'`)} AS matches
    FROM jsonb_array_elements(${JSON.stringify(cases.map(c=>({direction:c.direction.name,name:c.name,code:c.code})))}::jsonb) WITH ORDINALITY t(row,ordinality) ORDER BY ordinality`);
  expect(rows.map(row=>row.matches)).toEqual(cases.map(isBassRaceClass));
 });

 it('refuses automatic titles for a season with an ambiguous second active FINAL despite an existing pointer',async()=>{
  expect((await titles.publicList({year:2088,classId:r})).data.length).toBeGreaterThan(0);
  const stageId=r+'-rogue-final';
  await db.stage.create({data:{id:stageId,seasonId:r,name:'Synthetic ambiguous final',date:day(30),stageNumber:991,status:'PUBLISHED',metadata:{create:{kind:'FINAL'}}}});
  try{expect((await titles.publicList({year:2088,classId:r})).data).toEqual([]);}finally{await db.stage.delete({where:{id:stageId}});}
  expect((await titles.publicList({year:2088,classId:r})).data.length).toBeGreaterThan(0);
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
  const first=(await review())!;
  expect(first).toMatchObject({classes:['BassRace 129.9'],revision:expect.stringMatching(/^[a-f0-9]{64}$/)});
  expect(await service.findPublishedOne(id)).not.toHaveProperty('pendingBassRaceProgramme');
  await db.stageClass.updateMany({where:{stageId:id},data:{customName:'BassRace 139.9'}});
  await expect(confirm(first.revision)).rejects.toThrow(ConflictException);
  const current=(await review())!;
  expect(current.classes).toEqual(['BassRace 139.9']);
  await db.stage.update({where:{id},data:{resultsPublishedAt:null}});
  await expect(confirm(current.revision)).rejects.toThrow(ConflictException);
  expect((await db.stage.findUniqueOrThrow({where:{id}})).resultsPublishedAt).toBeNull();
  await db.stage.update({where:{id},data:{resultsPublishedAt:original.resultsPublishedAt}});
  const before=await db.stage.findUniqueOrThrow({where:{id}});
  const revision=(await review())!.revision;
  const attempts=await Promise.allSettled([confirm(revision),confirm(revision)]);
  expect(attempts.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  expect(attempts.filter(x=>x.status==='rejected')).toMatchObject([{reason:expect.any(ConflictException)}]);
  expect(await review()).toBeUndefined();
  expect(await db.stage.findUniqueOrThrow({where:{id}})).toEqual(before);
  expect(await db.stageMetadata.findUnique({where:{stageId:id}})).toMatchObject({
   publishedBassRaceClasses:[classId],programPublishedAt:before.resultsPublishedAt,
  });
  expect(await db.auditLog.count({where:{entityId:id,action:'STAGE_BASSRACE_PROGRAMME_CONFIRMED'}})).toBe(1);
  expect(messages).toEqual([]);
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
