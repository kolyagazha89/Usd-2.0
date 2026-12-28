import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {PrismaService} from '../backend/src/prisma/prisma.service.ts';
import {ResultsService} from '../backend/src/results/results.service.ts';
import {ResultsRankingService} from '../backend/src/results/results-ranking.service.ts';
import {RecordsService} from '../backend/src/records/records.service.ts';
import {ResultRecalculationService} from '../backend/src/results/result-recalculation.service.ts';
// Only the dedicated disposable PG18 concurrency database is permitted.
// Every athlete, judge and result is synthetic; no production API or provider.
const url=new URL(process.env.USD_RESULT_RECALC_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');assert.equal(url.hostname,'127.0.0.1');
assert.ok(['5432','55320'].includes(url.port));assert.equal(url.pathname,'/usd_result_recalculation_test');
assert.equal(url.search,'');assert.equal(url.hash,'');
assert.equal(new URL(process.env.DATABASE_URL??'postgresql://invalid/').href,url.href);
assert.notEqual(process.env.USD_VENUE_LAN_MODE,'true');
const a=new PrismaService(),b=new PrismaService();
await Promise.all([a.$connect(),b.$connect()]);
const gate=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {resolve,promise}};
try {
 const [identity]=await a.$queryRaw`SELECT current_database() AS name,current_setting('server_version_num') AS version,current_setting('server_encoding') AS encoding,current_setting('TimeZone') AS timezone`;
 assert.equal(identity.name,'usd_result_recalculation_test');assert.match(identity.version,/^18/);assert.equal(identity.encoding,'UTF8');
 if(process.env.USD_RESULT_RECALC_EXPECT_TIMEZONE)assert.equal(identity.timezone,process.env.USD_RESULT_RECALC_EXPECT_TIMEZONE);
 // The earlier generation-fencing fixture may create a season/class and a
 // test-only derived table; no actual competition entities/results may exist.
 assert.equal(await a.result.count(),0);assert.equal(await a.participant.count(),0);assert.equal(await a.user.count(),0);
 const season=await a.season.create({data:{name:'Synthetic direct judge',year:2097}});
 const stage=await a.stage.create({data:{seasonId:season.id,stageNumber:1,name:'Synthetic stage',date:new Date('2097-01-01'),status:'PUBLISHED'}});
 const direction=await a.direction.create({data:{name:'SPL'}});
 const cls=await a.class.create({data:{directionId:direction.id,code:'synthetic-direct-judge',name:'Synthetic class',unit:'DB'}});
 await a.stageClass.create({data:{stageId:stage.id,classId:cls.id}});
 const judgeRole=await a.role.create({data:{key:'synthetic-concurrency-judge',name:'Synthetic stage judge',permissions:{results:['create']}}});
 const judges=await Promise.all([1,2].map(n=>a.user.create({data:{
  email:'fixture-judge-'+n+'@example.invalid',passwordHash:'not-a-password',role:'PARTICIPANT',customRoleId:judgeRole.id,
 }})));
 const requests=judges.map(actor=>({user:{role:'PARTICIPANT',sub:actor.id,customRoleId:judgeRole.id},ip:'127.0.0.1'}));
 const reg=[];
 for(let i=1;i<=2;i++){
  const p=await a.participant.create({data:{firstName:'Synthetic',lastName:'Entrant'+i}});
  const car=await a.car.create({data:{participantId:p.id,brand:'Synthetic',model:'Car',registrationNumber:'A12'+i+'AA72'}});
  const config=await a.carConfiguration.create({data:{carId:car.id,name:'Synthetic configuration'}});
  const version=await a.carConfigurationVersion.create({data:{configurationId:config.id,version:1}});
  const registration=await a.registration.create({data:{stageId:stage.id,participantId:p.id,carId:car.id,configurationVersionId:version.id,configurationSnapshot:{},participantNumber:i,source:'PRE_REGISTRATION'}});
  const number=await a.registrationNumber.create({data:{registrationId:registration.id,stageId:stage.id,number:i,isPrimary:true}});
  const rc=await a.registrationClass.create({data:{registrationId:registration.id,classId:cls.id,numberId:number.id}});
  await a.inspection.create({data:{registrationId:registration.id,status:'PASSED'}});
  reg.push({registrationId:registration.id,registrationClassId:rc.id});
 }
 const rca=new ResultRecalculationService(a,new RecordsService(a),new ResultsRankingService(a));
 const rcb=new ResultRecalculationService(b,new RecordsService(b),new ResultsRankingService(b));
 // Pause the first *real* enqueue after its INSERT, then let the second
 // real Serializable writer reach the conflicting INSERT. All reads and
 // writes, including derived records/rank calculations, use production code.
 const enteredA=gate(),enteredB=gate(),releaseA=gate();
 let callsA=0,callsB=0;
 const enqueueA=rca.enqueue.bind(rca),enqueueB=rcb.enqueue.bind(rcb);
 rca.enqueue=async (tx,pair)=>{++callsA;await enqueueA(tx,pair);if(callsA===1){enteredA.resolve();await releaseA.promise}};
 rcb.enqueue=async (tx,pair)=>{++callsB;if(callsB===1)enteredB.resolve();await enqueueB(tx,pair)};
 const sa=new ResultsService(a,rca),sb=new ResultsService(b,rcb);
 const p1=sa.create({...reg[0],value:150,confirmed:true},requests[0]);
 await Promise.race([enteredA.promise,delay(2500).then(()=>{throw Error('first judge did not reach enqueue')})]);
 const p2=sb.create({...reg[1],value:153,confirmed:true},requests[1]);
 try {await Promise.race([enteredB.promise,delay(2500).then(()=>{throw Error('second judge did not reach enqueue')})]);await delay(60)}finally{releaseA.resolve()}
 const results=await Promise.allSettled([p1,p2]);
 for(let i=0;i<results.length;i++){
  let r=results[i];
  if(r.status==='rejected'){console.log('judge',i+1,'rejected code',r.reason.code,'meta',JSON.stringify(r.reason.meta));}
  else {console.log('judge',i+1,'receipt',r.value.id,'pending',r.value.postProcessingPending);}
 }
 console.log('enqueue counts',callsA,callsB,'persisted results',await a.result.count());
 assert.deepEqual(results.map(r=>r.status),['fulfilled','fulfilled'],'both independent eligible judges should succeed with bounded definitive rollback retry');
 assert.equal(callsA,1,'first transaction is not replayed');
 assert.ok(callsB>=2&&callsB<=3,'only the definitely aborted competing transaction is retried');
 assert.equal(await a.result.count(),2,'both measurements persisted exactly once');
 const auditAuthors=(await a.auditLog.findMany({where:{action:'RESULT_CREATED'},select:{userId:true}})).map(row=>row.userId).sort();
 assert.deepEqual(auditAuthors,judges.map(actor=>actor.id).sort(),'each authorized judge has exactly one committed audit entry');
 const pair={stageId:stage.id,classId:cls.id};
 // If records/ranking legitimately backed off under contention, allow the
 // durable recovery scanner its bounded normal due window without altering
 // timestamps, retrying user input, or bypassing the real derivation.
 const deadline=Date.now()+65000;
 let job;
 do {
  await rca.scan();
  job=await a.resultRecalculationJob.findUniqueOrThrow({where:{stageId_classId:pair}});
  if(job.recordsGeneration===job.generation&&job.rankingGeneration===job.generation) break;
  await delay(500);
 } while(Date.now()<deadline);
 console.log('job',job.generation,job.recordsGeneration,job.rankingGeneration);
 const rows=await a.result.findMany({orderBy:{value:'desc'},select:{value:true,place:true,isBest:true}});
 console.log('actual derived rows',rows.map(r=>[Number(r.value),r.place,r.isBest]));
 assert.deepEqual(rows.map(r=>[Number(r.value),r.place,r.isBest]),[[153,1,true],[150,2,false]]);
 assert.equal(await a.record.count({where:{classId:cls.id,isCurrent:true,value:153}}),1);
 assert.equal(job.generation,2);assert.equal(job.recordsGeneration,2);assert.equal(job.rankingGeneration,2);
 console.log('PASS actual simultaneous judge writes and records/ranking converge');
} finally {await Promise.all([a.$disconnect(),b.$disconnect()]);}
