import {VenueStageService} from '../src/stages/venue-stage.service';
import { randomUUID } from 'node:crypto';
import { ResultsRankingService } from '../src/results/results-ranking.service';
import { ResultsService } from '../src/results/results.service';
import { RecordsService } from '../src/records/records.service';
import { PrismaService } from '../src/prisma/prisma.service';
const suite = process.env.USD_RECORDS_PAYLOAD_TEST === '1' ? describe : describe.skip;
suite('bounded public records on isolated PostgreSQL 18', () => {
 let db: PrismaService, service: RecordsService;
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
 it('retains the V2 discipline guard after withdrawal and a catalogue rename of a protected SPL-labelled class',async()=>{
  const priorMode = process.env.USD_VENUE_LAN_MODE, priorStage = process.env.VENUE_STAGE_ID;
  const results=new ResultsService(db,service,new ResultsRankingService(db));
  // An explicit withdrawal invalidates the current title programme but leaves
  // its cumulative discipline membership intact. The catalogue currently says SPL.
  await db.stageMetadata.create({data:{stageId:ids.stage,kind:'FINAL',
   publishedBassRaceClassesV2:[],protectedBassRaceClassIdsV2:[ids.class],
  }});
  const stageClass=await db.stageClass.create({data:{stageId:ids.stage,classId:ids.class}});
  try{
   process.env.USD_VENUE_LAN_MODE='true';process.env.VENUE_STAGE_ID=ids.stage;
   const signing=process.env.VENUE_STAGE_SIGNING_KEY_B64;
   process.env.VENUE_STAGE_SIGNING_KEY_B64='not-used-by-the-protection-guard';
   try{
    await expect(new VenueStageService(db).exportStage(ids.stage,{user:{role:'ADMIN'}} as never)).rejects.toMatchObject({status:409});
    expect(await db.venueSyncAuthorization.count({where:{stageId:ids.stage}})).toBe(0);
   }finally{if(signing===undefined)delete process.env.VENUE_STAGE_SIGNING_KEY_B64;else process.env.VENUE_STAGE_SIGNING_KEY_B64=signing}
   const live=await results.findVenueLive();
   expect(live.rows).toEqual([]);expect(live.stage).not.toHaveProperty('metadata');
   const [protocol]=await results.findByStage(ids.stage);
   expect(protocol.registrationClass.class).toMatchObject({frozenBassRace:true});
   expect(protocol).toMatchObject({records:[],isBest:false});
   expect(protocol.registration.stage).not.toHaveProperty('metadata');
   expect(await service.findCurrent(ids.class)).toEqual([]);
   expect(await service.findAll()).toEqual([]);
   await expect(service.findOne(ids.record)).rejects.toMatchObject({status:404});
   expect(await service.findManualCandidates(ids.class)).toEqual([]);
   await expect(service.updateManualRecord(ids.record,ids.result,'ignored',{user:{role:'ADMIN'}} as never)).rejects.toMatchObject({status:409});
   expect(await service.recalculateCurrentRecord(ids.class)).toEqual([]);
   expect(await db.record.findUniqueOrThrow({where:{id:ids.record}})).toMatchObject({isCurrent:false});
   await db.result.update({where:{id:ids.result},data:{place:8}});
   await new ResultsRankingService(db).recalculateByStageClass(ids.stage,ids.class);
   expect(await db.result.findUniqueOrThrow({where:{id:ids.result}})).toMatchObject({place:8,isBest:false});
  }finally{
   await db.stageClass.delete({where:{id:stageClass.id}});
   if(priorMode===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=priorMode;
   if(priorStage===undefined)delete process.env.VENUE_STAGE_ID;else process.env.VENUE_STAGE_ID=priorStage;
  }
 });

});
