import {jest} from '@jest/globals';
import {NotFoundException} from '@nestjs/common';
import {PrismaService} from '../src/prisma/prisma.service';
import {SportAchievementsService} from '../src/sport-achievements/sport-achievements.service';
import {SeasonClassificationsService} from '../src/sport-achievements/season-classifications.service';
import {StatisticsService} from '../src/statistics/statistics.service';
import {SeasonReportsService} from '../src/statistics/season-reports.service';
import {HistoryService} from '../src/history/history.service';
import {RecordsService} from '../src/records/records.service';
import {readSeasonRetention} from '../src/statistics/season-retention';

jest.setTimeout(30000);
const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('sport projection isolation with actual PostgreSQL 18',()=>{
 const seasons=['11111111-1230-4111-8111-111111111111','22222222-1230-4222-8222-222222222222','33333333-1230-4333-8333-333333333333','44444444-1230-4444-8444-444444444444'];
 const series=['KZ','INT','RU',null];
 const stages=seasons.map((_,i)=>`projection-stage-${i}`);
 const scores=seasons.map((_,i)=>`projection-result-${i}`);
 const marker='projection-person',classId='projection-class';
 const date=new Date('2097-01-01T10:00:00Z');
 const document='legal-document-photoProfileConsent-projection-fixture';
 const legal={legalVersion:'7',legalApproved:true,documents:{photoProfileConsent:{url:'/test/consent',targetId:document}}};
 let db:PrismaService, safe=false;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  db=new PrismaService(); await db.$connect();
  const [v]=await db.$queryRaw<Array<{version:string}>>`SELECT current_setting('server_version_num') AS version`;
  if(!v.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count())throw Error('Empty PostgreSQL 18 fixture required');
  safe=true;
  await db.siteSettings.upsert({where:{id:'default'},update:{legal,catalogs:{}},create:{id:'default',legal,branding:{},homepage:{},stream:{},liveResults:{},navigation:{},contacts:{},social:{},seo:{},footer:{},registration:{}}});
  await db.participant.create({data:{id:marker,firstName:'Synthetic',lastName:'Projection',isPublic:true,publicationConsent:{identity:true,results:true},publicationConsentAt:date,publicationConsentVersion:'publication-v6@'+document}});
  await db.direction.create({data:{id:marker,name:'Synthetic SPL'}});
  await db.class.create({data:{id:classId,code:'SYNTHETIC_PROJECTION',name:'Synthetic projection',directionId:marker}});
  await db.season.createMany({data:seasons.map((id,i)=>({id,name:'Synthetic provenance',year:2094+i,seriesCode:series[i]}))});
  await db.stage.createMany({data:stages.map((id,i)=>({id,seasonId:seasons[i],name:id,stageNumber:1,date,status:'COMPLETED',resultsPublishedAt:date,hostCountryCode:i===2?'KZ':'RU'}))});
  for(const [i,id] of scores.entries()){
   const stageId=stages[i],value=i<2?200:156;
   await db.car.create({data:{id,participantId:marker,brand:'Synthetic',model:'Car',registrationNumber:'PROJ-'+i}});
   await db.carConfiguration.create({data:{id,carId:id,name:'Synthetic configuration'}});
   await db.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
   await db.registration.create({data:{id,participantId:marker,carId:id,stageId,participantNumber:1,configurationVersionId:id,configurationSnapshot:{},source:'PRE_REGISTRATION'}});
   await db.registrationNumber.create({data:{id,registrationId:id,stageId,number:1,isPrimary:true}});
   await db.registrationClass.create({data:{id,registrationId:id,classId,numberId:id}});
   await db.result.create({data:{id,registrationId:id,registrationClassId:id,value,unit:'DB',place:1}});
   await db.record.create({data:{id:`projection-record-${i}`,seriesCode:series[i],classId,resultId:id,stageId,seasonId:seasons[i],value,unit:'DB',achievedAt:date,isCurrent:false}});
   await db.seasonClassification.create({data:{id:`projection-title-${i}`,seasonId:seasons[i],classId,protocolUrl:'https://example.invalid/protocol',publishedAt:date,entries:{create:{participantId:marker,place:1}}}});
  }
  await db.competitionSeries.updateMany({where:{code:{in:['KZ','INT']}},data:{isEnabled:true}});
 });
 afterAll(async()=>{
  if(!db)return;
  try{if(safe){
   await db.seasonClassification.deleteMany({where:{seasonId:{in:seasons}}});
   await db.record.deleteMany({where:{id:{startsWith:'projection-record-'}}});
   await db.registration.deleteMany({where:{id:{in:scores}}});
   await db.car.deleteMany({where:{id:{in:scores}}});
   await db.stage.deleteMany({where:{id:{in:stages}}});
   await db.season.deleteMany({where:{id:{in:seasons}}});
   await db.class.deleteMany({where:{id:classId}});
   await db.direction.deleteMany({where:{id:marker}});
   await db.participant.deleteMany({where:{id:marker}});
   await db.competitionSeries.updateMany({where:{code:{in:['KZ','INT']}},data:{isEnabled:false}});
  }}finally{await db.$disconnect();}
 });
 it('does not expose foreign podiums, record history or manual titles; includes RU abroad and legacy',async()=>{
  const awards=new SportAchievementsService(db),titles=new SeasonClassificationsService(db);
  for(const i of [0,1]){
   expect((await awards.list({year:String(2094+i)})).data).toEqual([]);
   expect((await awards.forOwner({role:'PARTICIPANT',participantId:marker} as any,{year:String(2094+i)})).data).toEqual([]);
   expect((await titles.publicList({year:String(2094+i)})).data).toEqual([]);
   await expect(titles.history({role:'ADMIN'} as any,`projection-title-${i}`)).rejects.toBeInstanceOf(NotFoundException);
  }
  expect((await awards.list({})).data.map(row=>row.sourceId).sort()).toEqual(['projection-record-2','projection-record-3','projection-result-2','projection-result-3']);
  expect((await awards.totals({metric:'wins'})).data).toMatchObject([{id:marker,total:2}]);
  expect((await titles.publicList({})).data.map(row=>row.id).sort()).toEqual(['projection-title-2','projection-title-3']);
  expect((await awards.filters()).years).toEqual([2097,2096]);
 });
 it('paginates exact immutable Russian season titles with same-year titles in three other series',async()=>{
  // The legacy year index remains deployed. Rehearse future duplicate-year
  // rows only inside an explicitly disposable PostgreSQL 18 rollback.
  if(!safe)throw Error('Disposable fixture required');
  const rollback=new Error('Synthetic same-year title rehearsal rollback');
  const exact=(classIndex:number)=>'projection-cursor-class-'+String(classIndex).padStart(2,'0');
  try{
   await db.$transaction(async tx=>{
    await tx.$executeRaw`DROP INDEX "Season_year_key"`;
    await tx.country.create({data:{code:'BY',name:'Synthetic fourth',currencyCode:'BYN',locales:['be-BY'],isEnabled:true}});
    await tx.competitionSeries.create({data:{code:'BY',name:'Synthetic fourth series',kind:'NATIONAL',countryCode:'BY',isEnabled:true}});
    for(let i=0;i<24;i++){
     const id=exact(i);
     await tx.class.create({data:{id,code:id,name:id,directionId:marker}});
     await tx.registrationClass.create({data:{id,registrationId:scores[2],numberId:scores[2],classId:id}});
     await tx.result.create({data:{id,registrationId:scores[2],registrationClassId:id,value:156,unit:'DB',place:1}});
     await tx.seasonClassification.create({data:{id,seasonId:seasons[2],classId:id,protocolUrl:'https://example.invalid/protocol',publishedAt:date,entries:{create:{participantId:marker,place:1}}}});
    }
    const foreignIds:string[]=[];
    for(const seriesCode of ['KZ','INT','BY']){
     const id='projection-title-same-year-'+seriesCode,stageId=id+'-stage';
     const season=await tx.season.create({data:{id,year:2096,name:'Synthetic same year',seriesCode}});
     foreignIds.push(season.id);
     await tx.stage.create({data:{id:stageId,seasonId:id,name:id,status:'COMPLETED',date,resultsPublishedAt:date,stageNumber:1,hostCountryCode:'RU'}});
     await tx.registration.create({data:{id,participantId:marker,carId:scores[2],stageId,participantNumber:1,configurationVersionId:scores[2],configurationSnapshot:{},source:'PRE_REGISTRATION'}});
     await tx.registrationNumber.create({data:{id,registrationId:id,stageId,number:1,isPrimary:true}});
     await tx.registrationClass.create({data:{id,registrationId:id,numberId:id,classId:exact(22)}});
     await tx.result.create({data:{id,registrationId:id,registrationClassId:id,value:190,unit:'DB',place:1}});
     await tx.seasonClassification.create({data:{id,seasonId:id,classId:exact(22),protocolUrl:'https://example.invalid/protocol',publishedAt:date,entries:{create:{participantId:marker,place:1}}}});
    }
    const titles=new SeasonClassificationsService(tx as unknown as PrismaService);
    const query={year:'2096',seasonId:seasons[2],directionId:marker};
    const first=await titles.publicList(query);
    expect(first.data).toHaveLength(24);expect(first.nextCursor).toBeTruthy();
    expect(first.data.every(row=>row.seasonId===seasons[2]&&row.seriesCode==='RU')).toBe(true);
    const second=await titles.publicList({...query,cursor:first.nextCursor});
    expect(second.data.map(row=>row.classId)).toEqual([exact(23)]);expect(second.nextCursor).toBeNull();
    expect(new Set([...first.data,...second.data].map(row=>row.classId)).size).toBe(25);
    const legacyRow=first.data.at(-1)!;
    const legacy=Buffer.from([legacyRow.year,legacyRow.classId,legacyRow.place].join('|')).toString('base64url');
    expect((await titles.publicList({...query,cursor:legacy})).data).toEqual(second.data);
    await expect(titles.publicList({...query,cursor:first.nextCursor,athleteId:marker})).rejects.toMatchObject({status:400});
    await expect(titles.publicList({...query,cursor:first.nextCursor},{participantId:marker,role:'PARTICIPANT'} as any)).rejects.toMatchObject({status:400});
    await expect(titles.publicList({...query,year:'2097'})).rejects.toMatchObject({status:400});
    for(const foreign of foreignIds){
     await expect(titles.publicList({seasonId:foreign})).rejects.toBeInstanceOf(NotFoundException);
     await expect(titles.editions({role:'ADMIN'} as any,{seasonId:foreign,classId:exact(22)})).rejects.toBeInstanceOf(NotFoundException);
    }
    const yearOnly=await titles.publicList({year:'2096'});
    expect(yearOnly.data.map(row=>row.id)).toEqual(first.data.map(row=>row.id));
    // Reproduce a genuine old-tuple tie in the local legacy season: an
    // approved ordinary class shares the reserved nomination's class ID.
    // 23 preceding title rows force the two identical (year,class,place)
    // tuples onto different pages. v2 ID breaks the tie; v1 fails closed.
    const bass='a-projection-bass',tieClass='king-of-bassrace';
    await tx.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{automaticSeasonChampions:true,sportShowcase:true}}}});
    await tx.direction.create({data:{id:bass,name:'BassRace'}});
    await tx.stageMetadata.create({data:{stageId:stages[3],kind:'FINAL',programPublishedAt:date,publishedBassRaceClasses:[bass]}});
    await tx.seasonActiveFinal.create({data:{seasonId:seasons[3],stageId:stages[3]}});
    for(const id of [bass,tieClass,...Array.from({length:22},(_,i)=>'a-projection-cursor-'+String(i).padStart(2,'0'))]){
     await tx.class.create({data:{id,code:id,name:id,directionId:id===bass?bass:marker}});
     await tx.registrationClass.create({data:{id,registrationId:scores[3],numberId:scores[3],classId:id}});
     await tx.result.create({data:{id,registrationId:scores[3],registrationClassId:id,value:156,unit:'DB',place:1}});
     if(id!==bass)await tx.seasonClassification.create({data:{id:'zzz-'+id,seasonId:seasons[3],classId:id,protocolUrl:'https://example.invalid/protocol',publishedAt:date,entries:{create:{participantId:marker,place:1}}}});
    }
    const tieFirst=await titles.publicList({seasonId:seasons[3]});
    expect(tieFirst.data).toHaveLength(24);
    expect(tieFirst.data.at(-1)).toMatchObject({classId:tieClass,id:'king-'+stages[3],nomination:'KING_OF_BASSRACE',seriesCode:'RU'});
    const tieNext=await titles.publicList({seasonId:seasons[3],cursor:tieFirst.nextCursor});
    expect(tieNext.data[0]).toMatchObject({classId:tieClass,id:'zzz-'+tieClass,nomination:null});
    await expect(titles.publicList({seasonId:seasons[3],cursor:Buffer.from('2097|king-of-bassrace|1').toString('base64url')})).rejects.toMatchObject({status:400});
    throw rollback;
   },{timeout:20000});
   throw Error('Expected rollback of synthetic title rehearsal');
  }catch(error){if(error!==rollback)throw error}
  const index=await db.$queryRaw<{indexname:string}[]>`SELECT indexname FROM pg_indexes WHERE schemaname=current_schema() AND tablename='Season'`;
  expect(index.map(row=>row.indexname)).toContain('Season_year_key');
  expect(await db.season.count()).toBe(4);
 });
 it('rejects foreign manual title drafts and mutation IDs without writes',async()=>{
  const titles=new SeasonClassificationsService(db),actor={role:'ADMIN'} as any;
  const before=await db.seasonClassification.findMany({where:{seasonId:{in:seasons}},orderBy:{id:'asc'}});
  for(const i of [0,1]){
   const id=`projection-title-${i}`;
   await expect(titles.preview(actor,{year:2094+i,classId,protocolUrl:'https://example.invalid/protocol',entries:[{participantId:marker,place:1}]})).rejects.toMatchObject({status:400});
   await expect(titles.publish(actor,id,{confirmed:true,currentId:id})).rejects.toBeInstanceOf(NotFoundException);
   await expect(titles.withdraw(actor,id,{reason:'Synthetic forbidden operation'})).rejects.toBeInstanceOf(NotFoundException);
  }
  expect(await db.seasonClassification.findMany({where:{seasonId:{in:seasons}},orderBy:{id:'asc'}})).toEqual(before);
 });
 it('scopes automatic final titles and rejects contradictory record provenance',async()=>{
  const titles=new SeasonClassificationsService(db),awards=new SportAchievementsService(db);
  await db.siteSettings.update({where:{id:'default'},data:{navigation:{featureControls:{automaticSeasonChampions:true}}}});
  await db.stageMetadata.createMany({data:stages.map(stageId=>({stageId,kind:'FINAL'}))});
  await db.seasonActiveFinal.createMany({data:seasons.map((seasonId,i)=>({seasonId,stageId:stages[i]}))});
  await db.seasonClassification.updateMany({where:{seasonId:{in:seasons}},data:{publishedAt:null}});
  try{
   expect((await titles.publicList({})).data.map(row=>row.sourceStageId).sort()).toEqual(stages.slice(2).sort());
   // A malformed duplicate winner cannot disappear from the official placement
   // count and thereby falsely certify the remaining winner.
   const duplicate='projection-malformed-winner';
   try{
    await db.registration.create({data:{id:duplicate,participantId:marker,carId:scores[0],stageId:stages[2],participantNumber:2,configurationVersionId:scores[0],configurationSnapshot:{},source:'PRE_REGISTRATION'}});
    await db.registrationClass.create({data:{id:duplicate,registrationId:duplicate,classId,numberId:scores[0]}});
    await db.result.create({data:{id:duplicate,registrationId:duplicate,registrationClassId:duplicate,value:150,unit:'DB',place:1}});
    expect((await titles.publicList({year:'2096'})).data).toEqual([]);
    expect((await awards.list({year:'2096'})).data.map(row=>row.sourceId)).not.toContain(duplicate);
   }finally{
    await db.registration.deleteMany({where:{id:duplicate}});
   }
   expect((await titles.publicList({year:'2096',seasonId:seasons[2]})).data).toMatchObject([{sourceStageId:stages[2],seasonId:seasons[2],seriesCode:'RU'}]);

   await db.record.update({where:{id:'projection-record-2'},data:{seriesCode:'KZ'}});
   expect((await awards.list({year:'2096'})).data.map(row=>row.sourceId)).toEqual(['projection-result-2']);
  }finally{
   await db.record.update({where:{id:'projection-record-2'},data:{seriesCode:'RU'}});
   await db.seasonClassification.updateMany({where:{seasonId:{in:seasons}},data:{publishedAt:date}});
   await db.seasonActiveFinal.deleteMany({where:{seasonId:{in:seasons}}});
   await db.stageMetadata.deleteMany({where:{stageId:{in:stages}}});
  }
 });
 it('scopes administrative statistics, history, comparison IDs, and earlier measured cohorts',async()=>{
  const stats=new StatisticsService(db),reports=new SeasonReportsService(db);
  for(const i of [0,1]){
   await expect(stats.getSeason(seasons[i])).rejects.toBeInstanceOf(NotFoundException);
   await expect(stats.getStage(stages[i])).rejects.toBeInstanceOf(NotFoundException);
   await expect(reports.getReport(seasons[2],seasons[i])).rejects.toBeInstanceOf(NotFoundException);
  }
  expect((await stats.getOverview()).stats).toMatchObject({participants:1,cars:4,seasons:2,stages:2,activeRegistrations:2,appearances:2});
  expect((await reports.getReport(seasons[2])).report.retention).toMatchObject({priorStageCount:0,priorStagesWithResults:0});
  expect(await readSeasonRetention(db,[
   {seasonId:seasons[3],seriesCode:'RU',year:2097,participantIds:[marker,marker]},
   {seasonId:seasons[0],seriesCode:'KZ',year:2094,participantIds:[marker]},
   {seasonId:seasons[1],seriesCode:'INT',year:2095,participantIds:[marker]},
  ])).toMatchObject([
   {seasonId:seasons[3],seriesCode:'RU',year:2097,priorStageCount:1,priorStagesWithResults:1,returningAthletes:1},
   {seasonId:seasons[0],seriesCode:'KZ',year:2094,priorStageCount:0,priorStagesWithResults:0,returningAthletes:0},
   {seasonId:seasons[1],seriesCode:'INT',year:2095,priorStageCount:0,priorStagesWithResults:0,returningAthletes:0},
  ]);
  await expect(readSeasonRetention(db,[{seasonId:seasons[0],seriesCode:'RU',year:2094,participantIds:[marker]}])).rejects.toMatchObject({status:409});
  const history=await new HistoryService(db).getParticipantHistory(marker,'ADMIN');
  expect(JSON.stringify(history)).not.toContain('projection-stage-0');
  expect(JSON.stringify(history)).not.toContain('projection-stage-1');
  expect(JSON.stringify(history)).toContain('projection-stage-2');
 });
 it('accepts a fourth configured series for internal cohort identity without activating its report route',async()=>{
  const current='55555555-1230-4555-8555-555555555555',prior='66666666-1230-4666-8666-666666666666';
  const stageId='projection-by-prior',regId='projection-by-reg';
  if(await db.country.findUnique({where:{code:'BY'}})||await db.competitionSeries.findUnique({where:{code:'BY'}}))throw Error('Synthetic fourth country fixture already exists');
  try{
   await db.country.create({data:{code:'BY',name:'Synthetic fourth country',currencyCode:'BYN',locales:['be-BY'],isEnabled:false}});
   await db.competitionSeries.create({data:{code:'BY',name:'Synthetic fourth series',kind:'NATIONAL',countryCode:'BY',isEnabled:false}});
   await db.season.createMany({data:[
    {id:current,year:2098,name:'Synthetic BY current',seriesCode:'BY'},
    {id:prior,year:2093,name:'Synthetic BY prior',seriesCode:'BY'},
   ]});
   await db.stage.create({data:{id:stageId,seasonId:prior,name:stageId,stageNumber:1,date,status:'COMPLETED',hostCountryCode:'RU'}});
   await db.registration.create({data:{id:regId,participantId:marker,carId:scores[2],stageId,participantNumber:1,configurationVersionId:scores[2],configurationSnapshot:{},source:'PRE_REGISTRATION'}});
   await db.registrationNumber.create({data:{id:regId,registrationId:regId,stageId,number:1,isPrimary:true}});
   await db.registrationClass.create({data:{id:regId,registrationId:regId,classId,numberId:regId}});
   await db.result.create({data:{id:regId,registrationId:regId,registrationClassId:regId,value:150,unit:'DB',place:1}});
   expect(await readSeasonRetention(db,[
    {seasonId:current,seriesCode:'BY',year:2098,participantIds:[marker,marker]},
   ])).toMatchObject([{seasonId:current,seriesCode:'BY',year:2098,priorStageCount:1,priorStagesWithResults:1,returningAthletes:1}]);
   // A prior result with a number (or class row) attached to another
   // registration/stage is not proof of an athlete's result in this series.
   await db.registrationClass.update({where:{id:regId},data:{numberId:scores[2]}});
   const byCohort={seasonId:current,seriesCode:'BY',year:2098,participantIds:[marker]};
   try{
    expect(await readSeasonRetention(db,[byCohort])).toMatchObject([{priorStageCount:1,priorStagesWithResults:0,returningAthletes:0}]);
   }finally{await db.registrationClass.update({where:{id:regId},data:{numberId:regId}});}
   // Use an otherwise unused class row in the RU registration: Result's
   // unique registrationClassId means the existing scored class cannot be reused.
   const distractor='projection-class-retention-distractor';
   await db.class.create({data:{id:distractor,code:'SYNTHETIC_PROJ_RETENTION_OTHER',name:'Synthetic foreign class',directionId:marker}});
   try{
    await db.registrationClass.create({data:{id:distractor,registrationId:scores[2],numberId:scores[2],classId:distractor}});
    await db.result.update({where:{id:regId},data:{registrationClassId:distractor}});
    try{
     expect(await readSeasonRetention(db,[byCohort])).toMatchObject([{priorStageCount:1,priorStagesWithResults:0,returningAthletes:0}]);
    }finally{await db.result.update({where:{id:regId},data:{registrationClassId:regId}});}
   }finally{
    await db.registrationClass.deleteMany({where:{id:distractor}});
    await db.class.deleteMany({where:{id:distractor}});
   }
   expect(await readSeasonRetention(db,[byCohort])).toMatchObject([{priorStageCount:1,priorStagesWithResults:1,returningAthletes:1}]);
   await expect(readSeasonRetention(db,[{seasonId:seasons[3],seriesCode:'BY',year:2097,participantIds:[marker]}])).rejects.toMatchObject({status:409});
   await expect(new SeasonReportsService(db).getReport(current)).rejects.toBeInstanceOf(NotFoundException);
  }finally{
   await db.registration.deleteMany({where:{id:regId}});
   await db.stage.deleteMany({where:{id:stageId}});
   await db.season.deleteMany({where:{id:{in:[current,prior]}}});
   await db.competitionSeries.deleteMany({where:{code:'BY'}});
   await db.country.deleteMany({where:{code:'BY'}});
  }
 });
 it('proves record source identity before counts, history, reports and admin projections',async()=>{
  const stats=new StatisticsService(db),reports=new SeasonReportsService(db),history=new HistoryService(db),records=new RecordsService(db),awards=new SportAchievementsService(db);
  const local='projection-record-2',legacy='projection-record-3';
  const base={seriesCode:'RU',stageId:stages[2],seasonId:seasons[2],classId,participantId:marker,carId:scores[2],isCurrent:true};
  const detachedIds=['projection-record-detached-stage','projection-record-detached-season','projection-record-detached-conflict','projection-record-detached-foreign','projection-record-detached-unknown'];
  try{
   for(let i=0;i<4;i++)await db.record.update({where:{id:`projection-record-${i}`},data:{isCurrent:true,participantId:marker,carId:scores[i]}});
   expect((await stats.getOverview()).stats.currentRecords).toBe(2);
   expect((await stats.getParticipant(marker)).stats.records).toBe(2);
   expect((await stats.getParticipants({page:1,limit:10})).items[0].stats.records).toBe(2);
   expect((await stats.getCar(scores[2])).stats.records).toBe(1);
   expect((await history.getParticipantHistory(marker,'ADMIN')).records.map(row=>row.id).sort()).toEqual([local,legacy]);
   expect((await reports.getReport(seasons[2])).report.totals.records).toBe(1);
   expect((await records.findCurrentAdmin()).map(row=>row.id).sort()).toEqual([local,legacy]);
   for(const patch of [{stageId:stages[3]},{stageId:stages[0]},{seasonId:seasons[3]},{seasonId:seasons[0]},{participantId:'wrong-owner'},{carId:scores[3]},{seriesCode:'KZ'}]){
    await db.record.update({where:{id:local},data:patch});
    expect((await stats.getOverview()).stats.currentRecords).toBe(1);
    expect((await records.findCurrentAdmin()).map(row=>row.id)).toEqual([legacy]);
    expect((await awards.list({year:'2096'})).data.map(row=>row.sourceId)).not.toContain(local);
    expect((await history.getParticipantHistory(marker,'ADMIN')).records.map(row=>row.id)).toEqual([legacy]);
    expect((await reports.getReport(seasons[2])).report.totals.records).toBe(0);
    await db.record.update({where:{id:local},data:base});
   }
   await db.registrationClass.update({where:{id:scores[2]},data:{numberId:scores[3]}});
   try{
    expect((await stats.getOverview()).stats.currentRecords).toBe(1);
    expect((await records.findCurrentAdmin()).map(row=>row.id)).toEqual([legacy]);
    expect((await reports.getReport(seasons[2])).report.totals.records).toBe(0);
   }finally{await db.registrationClass.update({where:{id:scores[2]},data:{numberId:scores[2]}});}
   const common={classId,participantId:marker,carId:scores[2],value:155,unit:'DB' as const,achievedAt:date,isCurrent:true,seriesCode:null};
   await db.record.createMany({data:[
    {...common,id:detachedIds[0],stageId:stages[2],seasonId:seasons[2]},
    {...common,id:detachedIds[1],stageId:null,seasonId:seasons[2]},
    {...common,id:detachedIds[2],stageId:stages[2],seasonId:seasons[3]},
    {...common,id:detachedIds[3],stageId:null,seasonId:seasons[0]},
    {...common,id:detachedIds[4],stageId:null,seasonId:null},
   ]});
   expect((await stats.getOverview()).stats.currentRecords).toBe(3);
   expect((await history.getParticipantHistory(marker,'ADMIN')).records.map(row=>row.id).sort()).toEqual([local,legacy,detachedIds[0]].sort());
   expect((await reports.getReport(seasons[2])).report.totals.records).toBe(3);
   expect((await reports.getReport(seasons[2],undefined,'1')).report.totals.records).toBe(2);
  }finally{
   await db.record.deleteMany({where:{id:{in:detachedIds}}});
   for(let i=0;i<4;i++)await db.record.update({where:{id:`projection-record-${i}`},data:{isCurrent:false,participantId:null,carId:null,stageId:stages[i],seasonId:seasons[i],seriesCode:series[i]}});
  }
 });

});
