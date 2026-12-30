import {jest} from '@jest/globals';
import {PrismaService} from '../src/prisma/prisma.service';
import {sportPushEvents} from '../src/push/sport-push-events';

jest.setTimeout(30000);
const suite=process.env.USD_SPORT_SCOPE_TEST==='1'?describe:describe.skip;
suite('sport push isolation with native PostgreSQL 18',()=>{
 const p='sport-push-scope-fixture',actor=p+'-actor',cls=p+'-class';
 const seasonIds=['RU','KZ','INT','legacy'].map(code=>p+'-'+code);
 const stageIds=Array.from({length:8},(_,i)=>p+'-stage-'+i);
 const resultIds=stageIds.map(id=>id+'-result');
 const now=new Date('2097-01-08T12:00:00Z'),recent=new Date(+now-3600000),prior=new Date(+now-7*86400000);
 const stagesSeason=[0,1,2,0,3,1,0,0];
 const values=[140,199,200,156,155,201,198,202];
 let db:PrismaService,safe=false;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_scope_test'||url.search||url.hash)throw Error('Use an empty disposable loopback database');
  db=new PrismaService(); await db.$connect();
  const [v]=await db.$queryRaw<Array<{version:string}>>`SELECT current_setting('server_version_num') AS version`;
  if(!v.version.startsWith('18')||await db.season.count()||await db.stage.count()||await db.participant.count()||await db.pushMessage.count())throw Error('Empty PostgreSQL 18 fixture required');
  safe=true;
  await db.participant.create({data:{id:p,firstName:'Synthetic',lastName:'Push'}});
  await db.user.create({data:{id:actor,participantId:p,email:`${actor}@example.invalid`,passwordHash:'synthetic',role:'PARTICIPANT',emailVerifiedAt:prior}});
  await db.pushSubscription.create({data:{id:p,userId:actor,endpoint:'https://example.invalid/synthetic-device',p256dh:'synthetic',auth:'synthetic',consentVersion:'web-push-v1',announcements:true}});
  await db.direction.create({data:{id:p,name:'Synthetic SPL'}});
  await db.class.create({data:{id:cls,code:'SYNTHETIC_PUSH_SCOPE',name:'Synthetic push class',directionId:p}});
  await db.season.createMany({data:seasonIds.map((id,i)=>({id,name:id,year:2094+i,seriesCode:['RU','KZ','INT',null][i]}))});
  for(const [i,stageId] of stageIds.entries()){
   const id=resultIds[i],date=[0,1,6].includes(i)?prior:recent;
   await db.stage.create({data:{id:stageId,name:stageId,seasonId:seasonIds[stagesSeason[i]],stageNumber:i+1,date,status:'COMPLETED',resultsPublishedAt:date,hostCountryCode:i===3?'KZ':'RU'}});
   await db.car.create({data:{id,participantId:p,brand:'Synthetic',model:'Car',registrationNumber:'PUSH-'+i}});
   await db.carConfiguration.create({data:{id,carId:id,name:'Synthetic'}});
   await db.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
   await db.registration.create({data:{id,participantId:p,carId:id,stageId,participantNumber:1,configurationVersionId:id,configurationSnapshot:{},source:'PRE_REGISTRATION'}});
   await db.registrationNumber.create({data:{id,registrationId:id,stageId,number:1,isPrimary:true}});
   await db.registrationClass.create({data:{id,registrationId:id,classId:cls,numberId:i>=6?resultIds[1]:id}});
   await db.result.create({data:{id,registrationId:id,registrationClassId:id,value:values[i],unit:'DB',place:1,createdAt:date,updatedAt:date}});
  }
  await db.record.createMany({data:[
   {id:p+'-valid-record',seriesCode:'RU',classId:cls,resultId:resultIds[3],stageId:stageIds[3],seasonId:seasonIds[0],value:156,unit:'DB',achievedAt:recent,createdAt:recent},
   {id:p+'-foreign-record',seriesCode:'KZ',classId:cls,resultId:resultIds[0],stageId:stageIds[1],seasonId:seasonIds[1],value:140,unit:'DB',achievedAt:recent,createdAt:recent},
  ]});
  for(const id of seasonIds)await db.seasonClassification.create({data:{id:id+'-title',seasonId:id,classId:cls,protocolUrl:'https://example.invalid/protocol',publishedAt:recent,entries:{create:{participantId:p,place:1}}}});
  await db.externalAchievement.create({data:{id:p,userId:actor,fingerprint:p,format:'Outside USD',event:'External synthetic',direction:'SPL',className:'Class',year:2097,result:'150',evidenceUrl:'',status:'APPROVED',reviewedAt:recent}});
  await db.competitionSeries.updateMany({where:{code:{in:['KZ','INT']}},data:{isEnabled:true}});
 });
 afterAll(async()=>{
  if(!db)return;
  try{if(safe){
   await db.seasonClassification.deleteMany({where:{seasonId:{in:seasonIds}}});
   await db.record.deleteMany({where:{id:{startsWith:p}}});
   await db.registrationClass.deleteMany({where:{id:{in:resultIds}}});
   await db.registration.deleteMany({where:{id:{in:resultIds}}});
   await db.car.deleteMany({where:{id:{in:resultIds}}});
   await db.stage.deleteMany({where:{id:{in:stageIds}}});
   await db.season.deleteMany({where:{id:{in:seasonIds}}});
   await db.class.deleteMany({where:{id:cls}});
   await db.direction.deleteMany({where:{id:p}});
   await db.externalAchievement.deleteMany({where:{userId:actor}});
   await db.pushSubscription.deleteMany({where:{userId:actor}});
   await db.user.deleteMany({where:{id:actor}});
   await db.participant.deleteMany({where:{id:p}});
   await db.competitionSeries.updateMany({where:{code:{in:['KZ','INT']}},data:{isEnabled:false}});
  }}finally{await db.$disconnect();}
 });
 it('excludes foreign and malformed recent/prior sources, preserves RU abroad/legacy and external events',async()=>{
  const events=await sportPushEvents(db,now),keys=new Set(events.map(e=>e.eventKey));
  const stage=(i:number)=>`sport:stage:${stageIds[i]}:${actor}`;
  const personal=(i:number)=>`sport:personal:${resultIds[i]}`;
  const podium=(i:number)=>`sport:podium:${stageIds[i]}:${cls}:${p}`;
  const title=(i:number)=>`sport:season:${seasonIds[i]}:${cls}:${p}`;
  expect([...keys].sort()).toEqual([stage(3),stage(4),personal(3),personal(4),podium(3),podium(4),title(0),title(3),`sport:record:${resultIds[3]}`,`sport:review:${p}:${+recent}`].sort());
  expect(events.every(e=>e.userId===actor)).toBe(true);
  // Revalidation uses the same canonical source SQL. A stale record reference
  // must not be sent even though its event key already exists in the queue.
  for(const field of [{participantId:'wrong-owner'},{carId:'wrong-car'}]){
   await db.record.update({where:{id:p+'-valid-record'},data:field});
   expect(await sportPushEvents(db,now,{queuedKeys:[`sport:record:${resultIds[3]}`]})).toEqual([]);
   await db.record.update({where:{id:p+'-valid-record'},data:{participantId:null,carId:null}});
  }
  await db.record.update({where:{id:p+'-valid-record'},data:{stageId:stageIds[1]}});
  expect(await sportPushEvents(db,now,{queuedKeys:[`sport:record:${resultIds[3]}`]})).toEqual([]);
 });
});
