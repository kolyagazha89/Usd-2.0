import {jest} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {createRussianSeasonByYear,ensureRussianSeasonByYear,findRussianSeasonByYear} from '../src/common/season-year-scope';
import {HistoricalEmailReconciliationService} from '../src/auth/historical-email-reconciliation.service';
import {NameNormalizerService} from '../src/common/names/name-normalizer.service';
jest.setTimeout(30000);
const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('normalized season-year key expand, PostgreSQL 18',()=>{
 let db:PrismaService,safe=false;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  db=new PrismaService(); await db.$connect();
  const [v]=await db.$queryRaw<{version:string}[]>`SELECT current_setting('server_version_num') AS version`;
  if(!v.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count())throw Error('Empty PostgreSQL 18 fixture required');
  safe=true;
 });
 afterAll(async()=>{if(!db)return;try{if(safe)await db.season.deleteMany({where:{name:{startsWith:'Synthetic season-year'}}})}finally{await db.$disconnect()}});
 it('leaves old uniqueness active, creates RU only, and serializes concurrent legacy import ensures',async()=>{
  const seed={year:2190,name:'Synthetic season-year import'};
  const [a,b]=await Promise.all([ensureRussianSeasonByYear(db,seed),ensureRussianSeasonByYear(db,seed)]);
  expect(a.id).toBe(b.id);expect(a.seriesCode).toBe('RU');
  await expect(createRussianSeasonByYear(db,seed)).rejects.toMatchObject({status:400});
  const foreign=await db.season.create({data:{year:2191,seriesCode:'KZ',name:'Synthetic season-year foreign'}});
  expect(await findRussianSeasonByYear(db,2191)).toBeNull();
  await expect(ensureRussianSeasonByYear(db,{year:2191,name:'Synthetic season-year blocked'})).rejects.toMatchObject({status:409});
  expect(await db.season.findUniqueOrThrow({where:{id:foreign.id}})).toMatchObject({seriesCode:'KZ',year:2191});
  await db.season.create({data:{year:2192,name:'Synthetic season-year legacy'}});
  expect((await ensureRussianSeasonByYear(db,{year:2192,name:'Synthetic season-year legacy retry'})).seriesCode).toBeNull();
 });
 it('rehearses future contract by dropping ONLY the legacy index in a rolled-back disposable transaction',async()=>{
  const before=await db.season.findMany({orderBy:{id:'asc'}});
  const rollback=new Error('Synthetic contract rollback');
  try{
   await db.$transaction(async tx=>{
    const names=await tx.$queryRaw<{indexname:string}[]>`SELECT indexname FROM pg_indexes WHERE schemaname=current_schema() AND tablename='Season'`;
    expect(names.map(row=>row.indexname)).toEqual(expect.arrayContaining(['Season_year_key','Season_effectiveSeries_year_key']));
    await tx.$executeRaw`DROP INDEX "Season_year_key"`;
    const create=(seriesCode:string|null)=>tx.season.create({data:{year:2195,name:'Synthetic season-year contract',seriesCode}});
    const legacy=await create(null),kz=await create('KZ'),int=await create('INT');
    expect((await findRussianSeasonByYear(tx,2195))?.id).toBe(legacy.id);
    for(const seriesCode of ['RU',null,'KZ','INT']){
     await tx.$executeRaw`SAVEPOINT duplicate_series`;
     try{await expect(create(seriesCode)).rejects.toMatchObject({code:'P2002'});}
     finally{await tx.$executeRaw`ROLLBACK TO SAVEPOINT duplicate_series`;await tx.$executeRaw`RELEASE SAVEPOINT duplicate_series`;}
    }
    expect(await tx.season.count({where:{year:2195}})).toBe(3);
    // Real same-year/same technical-number archive rows in different series.
    // The global identity/collision domain persists; source contacts do not mix.
    const date=new Date('2195-06-01T10:00:00Z');
    for(const [key,season] of [['legacy',legacy],['kz',kz],['int',int]] as const){
     const id='season-year-email-'+key,stageId=id+'-stage';
     await tx.stage.create({data:{id:stageId,seasonId:season.id,stageNumber:key==='legacy'?9:1,name:'Synthetic historic stage',city:'Тюмень',date}});
     await tx.participant.create({data:{id,firstName:'Иван',lastName:'Тестов'}});
     await tx.car.create({data:{id,participantId:id,brand:'Synthetic',model:'Car',registrationNumber:'TEST-'+key}});
     await tx.carConfiguration.create({data:{id,carId:id,name:'Synthetic config'}});
     await tx.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
     await tx.registration.create({data:{id,stageId,participantId:id,carId:id,configurationVersionId:id,configurationSnapshot:{},participantNumber:22,source:'IMPORT'}});
     await tx.importJob.create({data:{id,stageId}});
     await tx.importRow.create({data:{importJobId:id,rowNumber:1,type:'REGISTRATION',rawData:{'Фамилия и имя':'Тестов Иван','Email':key+'@example.invalid','Номер участника':22}}});
    }
    await tx.historicalImportBatch.create({data:{sourceHash:'synthetic-country-email',status:'COMPLETED',plan:{version:1,stages:[{year:2195,number:1,name:'Synthetic historic stage',city:'Тюмень',date:'2195-06-01',registrations:[{'Фамилия и имя':'Тестов Иван','Email':'legacy@example.invalid','Номер участника':22}]}]},progress:{}}});
    await tx.stage.create({data:{id:'season-year-email-distractor',seasonId:legacy.id,stageNumber:1,name:'Synthetic other event',city:'Тюмень',date:new Date('2195-07-01T10:00:00Z')}});
    await tx.registration.create({data:{id:'season-year-email-wrong-reg',stageId:'season-year-email-distractor',participantId:'season-year-email-kz',carId:'season-year-email-kz',configurationVersionId:'season-year-email-kz',configurationSnapshot:{},participantNumber:22,source:'IMPORT'}});
    // Isolate archive manifest identity: direct RU ImportRow no longer masks renumbering.
    await tx.importRow.deleteMany({where:{importJobId:'season-year-email-legacy'}});
    const email=new HistoricalEmailReconciliationService(tx as unknown as PrismaService,new NameNormalizerService());
    expect(await email.preview()).toMatchObject({sourceRows:1,matchedRows:1,safeProfiles:1,applied:false});
    await tx.participantLegacyEmail.create({data:{participantId:'season-year-email-kz',email:'legacy@example.invalid'}});
    expect(await email.preview()).toMatchObject({sourceRows:1,matchedRows:1,safeProfiles:0,conflictingProfiles:1});

    throw rollback;
   });
   throw Error('Expected rollback');
  }catch(error){if(error!==rollback)throw error}
  expect(await db.season.findMany({orderBy:{id:'asc'}})).toEqual(before);
  const names=await db.$queryRaw<{indexname:string}[]>`SELECT indexname FROM pg_indexes WHERE schemaname=current_schema() AND tablename='Season'`;
  expect(names.map(row=>row.indexname)).toEqual(expect.arrayContaining(['Season_year_key','Season_effectiveSeries_year_key']));
 });
});
