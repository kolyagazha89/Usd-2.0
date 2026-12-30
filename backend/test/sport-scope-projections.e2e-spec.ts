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
   expect((await titles.publicList({year:'2096'})).data.map(row=>row.sourceStageId)).toEqual([stages[2]]);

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
  expect(await readSeasonRetention(db,[{year:2097,participantIds:[marker]}])).toMatchObject([{year:2097,priorStageCount:1,priorStagesWithResults:1,returningAthletes:1}]);
  const history=await new HistoryService(db).getParticipantHistory(marker,'ADMIN');
  expect(JSON.stringify(history)).not.toContain('projection-stage-0');
  expect(JSON.stringify(history)).not.toContain('projection-stage-1');
  expect(JSON.stringify(history)).toContain('projection-stage-2');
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
