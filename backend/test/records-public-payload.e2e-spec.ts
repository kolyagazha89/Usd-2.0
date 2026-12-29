import { randomUUID } from 'node:crypto';
import { ResultsRankingService } from '../src/results/results-ranking.service';
import { HistoricalResultsService } from '../src/historical-results/historical-results.service';
import { ResultsService } from '../src/results/results.service';
import { RecordsService } from '../src/records/records.service';
import { Prisma } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
const suite = process.env.USD_RECORDS_PAYLOAD_TEST === '1' ? describe : describe.skip;
suite('bounded public records on isolated PostgreSQL 18', () => {
 let db: PrismaService, service: RecordsService;
 let previousRegistration: string | undefined;
 let settingsPrepared = false;
 const ids = Object.fromEntries(['season','stage','direction','class','participant','car','configuration','version','registration','number','registrationClass','result','record'].map(key => [key, randomUUID()]));
 const snapshot = { revisionId:'synthetic-snapshot', blocks:[{type:'paragraph',text:'SYNTHETIC_RULES '.repeat(20000)}] };
 beforeAll(async () => {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['postgres:','postgresql:'].includes(url.protocol) || !['127.0.0.1','localhost'].includes(url.hostname) || !/^\/usd_(?:records_payload|identity_auth)_[a-z0-9_]+$/.test(url.pathname) || url.search || url.hash) throw new Error('Disposable loopback payload/auth database required');
  db = new PrismaService(); await db.$connect();
  const v = await db.$queryRawUnsafe<Array<{version:string}>>("SELECT current_setting('server_version_num') AS version");
  if (Number(v[0].version)<180000 || Number(v[0].version)>=190000) throw new Error('PostgreSQL18 required');
  if (await db.participant.count() || await db.record.count() || await db.season.count()) throw new Error('Refusing nonempty payload fixture');
  await db.season.create({data:{id:ids.season,name:'Synthetic season',year:2098}});
  await db.direction.create({data:{id:ids.direction,name:'SPL'}});
  await db.class.create({data:{id:ids.class,directionId:ids.direction,name:'Synthetic class',code:'PAYLOAD-'+ids.class,unit:'DB'}});
  await db.stage.create({data:{id:ids.stage,seasonId:ids.season,stageNumber:1,name:'Synthetic stage',date:new Date('2098-01-01'),status:'COMPLETED',resultsPublishedAt:new Date(),rulesSnapshot:snapshot}});
  await db.participant.create({data:{id:ids.participant,firstName:'Synthetic',lastName:'Payload',isPublic:true}});
  await db.car.create({data:{id:ids.car,participantId:ids.participant,brand:'Synthetic',model:'Car',registrationNumber:'A123AA72',isPublic:true}});
  await db.carConfiguration.create({data:{id:ids.configuration,carId:ids.car,name:'Synthetic configuration'}});
  await db.carConfigurationVersion.create({data:{id:ids.version,configurationId:ids.configuration,version:1}});
  await db.registration.create({data:{id:ids.registration,participantId:ids.participant,carId:ids.car,stageId:ids.stage,configurationVersionId:ids.version,configurationSnapshot:{},participantNumber:1,source:'PRE_REGISTRATION'}});
  await db.registrationNumber.create({data:{id:ids.number,registrationId:ids.registration,stageId:ids.stage,number:1,isPrimary:true}});
  await db.registrationClass.create({data:{id:ids.registrationClass,registrationId:ids.registration,classId:ids.class,numberId:ids.number}});
  await db.result.create({data:{id:ids.result,registrationId:ids.registration,registrationClassId:ids.registrationClass,value:155,unit:'DB'}});
  await db.record.create({data:{id:ids.record,classId:ids.class,seasonId:ids.season,stageId:ids.stage,resultId:ids.result,participantId:ids.participant,carId:ids.car,value:155,unit:'DB',achievedAt:new Date('2098-01-01'),isCurrent:true}});
  service = new RecordsService(db);
  const oldSettings = await db.siteSettings.findUnique({where:{id:'default'},select:{registration:true}});
  previousRegistration = oldSettings ? JSON.stringify(oldSettings.registration) : undefined;
  // Emulate the snapshot already admitted by the signed venue-package importer.
  // Never weaken the runtime fail-closed check just to exercise LIVE filtering.
  const registration = {venueDisqualificationSnapshot:{stageId:ids.stage,generatedAt:new Date().toISOString(),records:[]}};
  await db.siteSettings.upsert({where:{id:'default'},update:{registration},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{},contacts:{},social:{},seo:{},legal:{},footer:{},registration}});
  settingsPrepared = true;
 });
 afterAll(async () => {
  if (!db) return;
  await db.record.deleteMany({where:{id:ids.record}});
  await db.registration.deleteMany({where:{id:ids.registration}});
  await db.car.deleteMany({where:{id:ids.car}});
  await db.participant.deleteMany({where:{id:ids.participant}});
  await db.stage.deleteMany({where:{id:ids.stage}});
  await db.class.deleteMany({where:{id:ids.class}});
  await db.direction.deleteMany({where:{id:ids.direction}});
  await db.season.deleteMany({where:{id:ids.season}});
  if (settingsPrepared) {
   if (previousRegistration === undefined) await db.siteSettings.delete({where:{id:'default'}});
   else await db.$executeRaw`UPDATE "SiteSettings" SET registration = ${previousRegistration}::jsonb WHERE id = 'default'`;
  }
  await db.$disconnect();
 });
 it('keeps public metadata compact and preserves the full stored regulation', async () => {
  for (const rows of [await service.findCurrent(),await service.findAll(),await service.findByClass(ids.class),await service.findBySeason(ids.season)]) {
   expect(rows).toHaveLength(1);
   expect(rows[0].stage).toMatchObject({id:ids.stage,name:'Synthetic stage',season:{year:2098}});
   expect(rows[0].result?.registration?.stage).toMatchObject({id:ids.stage,name:'Synthetic stage'});
   expect('rulesSnapshot' in (rows[0].stage ?? {})).toBe(false);
   expect('rulesSnapshot' in (rows[0].result?.registration?.stage ?? {})).toBe(false);
   expect(Buffer.byteLength(JSON.stringify(rows))).toBeLessThan(64000);
  }
  expect((await db.stage.findUniqueOrThrow({where:{id:ids.stage}})).rulesSnapshot).toEqual(snapshot);
 });
 it('projects current independent consents on central sports and historical results without modifying official data',async()=>{
  const doc='legal-document-photoProfileConsent-payload';
  const legal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{url:'/doc',targetId:doc}}};
  const priorLegal=(await db.siteSettings.findUniqueOrThrow({where:{id:'default'}})).legal;
  const priorPerson=await db.participant.findUniqueOrThrow({where:{id:ids.participant}});
  const other=await db.participant.create({data:{firstName:'Other',lastName:'Synthetic'}});
  const resultService=new ResultsService(db,service,{} as never);
  const historical=new HistoricalResultsService(db,service,{} as never);
  try {
   await db.siteSettings.update({where:{id:'default'},data:{legal}});
   await db.participant.update({where:{id:ids.participant},data:{city:'Private City',team:'Public Team',photoUrl:'/private',publicationConsentAt:new Date(),publicationConsentVersion:'publication-v1@'+doc,publicationConsent:{identity:true,city:false,team:true,profilePhoto:false,car:true,carPhoto:false}}});
   await db.result.update({where:{id:ids.result},data:{isHistorical:true,verificationStatus:'VERIFIED'}});
   const readAll=async():Promise<any[]>=>[
    ...(await resultService.findByStage(ids.stage)),...(await resultService.findByRegistration(ids.registration)),...(await resultService.findByRegistrationClass(ids.registrationClass)),await resultService.findOne(ids.result),
    ...(await historical.findPublic()),...(await historical.findPublic(ids.stage)),await historical.findPublicOne(ids.result),
    ...[...(await service.findCurrent()),...(await service.findAll()),...(await service.findByClass(ids.class)),...(await service.findBySeason(ids.season)),await service.findOne(ids.record)].map(x=>x.result!),
   ];
   for(const item of await readAll()) {
    expect(item.registration.participant).toMatchObject({firstName:'Synthetic',city:null,team:'Public Team',photoUrl:null,publicProfileAvailable:true});
    expect(item.registration.car).toMatchObject({brand:'Synthetic',photoUrl:null,publicProfileAvailable:true});
    expect(item.value.toString()).toBe('155');
   }
   await db.car.update({where:{id:ids.car},data:{participantId:other.id}});
   for(const item of await readAll()) expect(item.registration.car).toMatchObject({brand:'Автомобиль скрыт',model:'',color:null,photoUrl:null,publicProfileAvailable:false});
   await db.car.update({where:{id:ids.car},data:{participantId:ids.participant}});
   await db.siteSettings.update({where:{id:'default'},data:{legal:{}}});
   for(const item of await readAll()) {
    expect(item.registration.participant).toMatchObject({firstName:'Synthetic',city:null,team:null,photoUrl:null,publicProfileAvailable:false});
    expect(item.registration.car).toMatchObject({brand:'Автомобиль скрыт',photoUrl:null});
   }
   expect((await db.participant.findUniqueOrThrow({where:{id:ids.participant}})).city).toBe('Private City');
  } finally {
   await db.result.update({where:{id:ids.result},data:{isHistorical:false,verificationStatus:'NOT_REQUIRED'}});
   await db.car.update({where:{id:ids.car},data:{participantId:ids.participant}});
   await db.participant.update({where:{id:ids.participant},data:{city:priorPerson.city,team:priorPerson.team,photoUrl:priorPerson.photoUrl,publicationConsent:priorPerson.publicationConsent === null ? Prisma.DbNull : priorPerson.publicationConsent as never,publicationConsentAt:priorPerson.publicationConsentAt,publicationConsentVersion:priorPerson.publicationConsentVersion}});
   await db.participant.delete({where:{id:other.id}});
   await db.siteSettings.update({where:{id:'default'},data:{legal:priorLegal as never}});
  }
 });
 it.each([
  ['Bass Race 129.9', 'IMPORTED-RANGE'],
  ['129.9', 'USD_BASS-RACE_129'],
  ['Басс-рейс 129.9', 'IMPORTED-BR'],
 ])('keeps imported BassRace out of the venue feed and official records: %s (%s)', async (name, code) => {
  const priorMode = process.env.USD_VENUE_LAN_MODE, priorStage = process.env.VENUE_STAGE_ID;
  const results = new ResultsService(db,service,{} as never);
  const original = await db.class.findUniqueOrThrow({where:{id:ids.class},select:{name:true,code:true}});
  try {
   process.env.USD_VENUE_LAN_MODE = 'true';
   process.env.VENUE_STAGE_ID = ids.stage;
   const control = await results.findVenueLive();
   expect(control.rows.map(row => row.id)).toEqual([ids.result]);
   expect(control.rows[0].class).not.toHaveProperty('code');
   await db.class.update({where:{id:ids.class},data:{name,code}});
   await expect(results.findVenueLive()).resolves.toMatchObject({rows:[]});
   await expect(service.findCurrent(ids.class)).resolves.toEqual([]);
   await expect(service.findManualCandidates(ids.class)).rejects.toMatchObject({status:409});
   await expect(service.updateManualRecord(ids.record,ids.result,'ignored',{user:{role:'ADMIN'}} as never)).rejects.toMatchObject({status:409});
   // The ordinary stage protocol remains available. Viewing it must not rewrite history.
   expect((await results.findByStage(ids.stage)).map(row=>row.id)).toEqual([ids.result]);
   expect(await db.record.findUniqueOrThrow({where:{id:ids.record}})).toMatchObject({isManualOverride:false,isCurrent:true});
  } finally {
   await db.class.update({where:{id:ids.class},data:original});
   if (priorMode === undefined) delete process.env.USD_VENUE_LAN_MODE; else process.env.USD_VENUE_LAN_MODE = priorMode;
   if (priorStage === undefined) delete process.env.VENUE_STAGE_ID; else process.env.VENUE_STAGE_ID = priorStage;
  }
 });
 it.each([
  ['Bass Race 129.9','HISTORICAL-RANGE','SPL'],
  ['129.9','USD_BASS-RACE_129','SPL'],
  ['129.9','HISTORICAL-RANGE','Bass Race'],
 ])('preserves imported elimination place, not dB order: %s (%s, %s)', async (name,code,direction) => {
  const original = await db.class.findUniqueOrThrow({where:{id:ids.class},select:{name:true,code:true}});
  const stageClass = await db.stageClass.create({data:{stageId:ids.stage,classId:ids.class}});
  try {
   await db.direction.update({where:{id:ids.direction},data:{name:direction}});
   await db.class.update({where:{id:ids.class},data:{name,code}});
   await db.result.update({where:{id:ids.result},data:{place:8,isHistorical:true,verificationStatus:'VERIFIED'}});
   const ranking = new ResultsRankingService(db);
   // A historic protocol can contain only the eighth finisher. Recalculation must
   // not promote the sole imported row to first, even on a repeated request.
   for (let attempt=0;attempt<2;attempt++) {
    await ranking.recalculateByStageClass(ids.stage,ids.class);
    expect(await db.result.findUniqueOrThrow({where:{id:ids.result}})).toMatchObject({place:8});
   }
  } finally {
   await db.result.update({where:{id:ids.result},data:{place:null,isHistorical:false,verificationStatus:'NOT_REQUIRED'}});
   await db.direction.update({where:{id:ids.direction},data:{name:'SPL'}});
   await db.class.update({where:{id:ids.class},data:original});
   await db.stageClass.delete({where:{id:stageClass.id}});
  }
 });
 it.each([
  ['SPL Bass Racer','SPL_CUSTOM'],
  ['Бас-рейсер','SPL_CUSTOM_RU'],
  ['129.9','USD_BASS-RACER_129'],
 ])('keeps ordinary custom SPL classes eligible for LIVE, records and ranking: %s (%s)', async (name,code) => {
  const priorMode = process.env.USD_VENUE_LAN_MODE, priorStage = process.env.VENUE_STAGE_ID;
  const results = new ResultsService(db,service,{} as never);
  const original = await db.class.findUniqueOrThrow({where:{id:ids.class},select:{name:true,code:true}});
  const stageClass = await db.stageClass.create({data:{stageId:ids.stage,classId:ids.class}});
  try {
   process.env.USD_VENUE_LAN_MODE = 'true';
   process.env.VENUE_STAGE_ID = ids.stage;
   await db.class.update({where:{id:ids.class},data:{name,code}});
   await db.result.update({where:{id:ids.result},data:{place:8,isHistorical:true,verificationStatus:'VERIFIED'}});
   expect((await results.findVenueLive()).rows.map(row=>row.id)).toEqual([ids.result]);
   expect((await service.findCurrent(ids.class)).map(row=>row.id)).toEqual([ids.record]);
   expect((await service.findManualCandidates(ids.class)).map(row=>row.id)).toEqual([ids.result]);
   await new ResultsRankingService(db).recalculateByStageClass(ids.stage,ids.class);
   expect(await db.result.findUniqueOrThrow({where:{id:ids.result}})).toMatchObject({place:1});
  } finally {
   await db.result.update({where:{id:ids.result},data:{place:null,isHistorical:false,verificationStatus:'NOT_REQUIRED'}});
   await db.class.update({where:{id:ids.class},data:original});
   await db.stageClass.delete({where:{id:stageClass.id}});
   if (priorMode === undefined) delete process.env.USD_VENUE_LAN_MODE; else process.env.USD_VENUE_LAN_MODE = priorMode;
   if (priorStage === undefined) delete process.env.VENUE_STAGE_ID; else process.env.VENUE_STAGE_ID = priorStage;
  }
 });
});
