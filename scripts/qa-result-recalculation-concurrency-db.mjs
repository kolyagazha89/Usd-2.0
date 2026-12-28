import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {PrismaClient} from '../backend/src/generated/prisma/client.ts';
import {ResultRecalculationService,lockResultPublication,hasPendingResultRecalculation} from '../backend/src/results/result-recalculation.service.ts';
// Deliberately isolated QA: only this specifically named local database.
// Real Prisma transactions/generation CAS/PG advisory locks; derived work
// below is a deterministic test adapter, not production competition data.
const url=new URL(process.env.USD_RESULT_RECALC_TEST_DATABASE_URL??'postgresql://invalid/');
assert.equal(url.protocol,'postgresql:');assert.equal(url.hostname,'127.0.0.1');assert.ok(['5432','55320'].includes(url.port));
assert.equal(url.pathname,'/usd_result_recalculation_test');assert.equal(url.search,'');
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {PrismaPg}=require('@prisma/adapter-pg');
const client=()=>new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
const a=client(),b=client();
const delayGate=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
try {
 const [identity]=await a.$queryRaw`SELECT current_database() AS name, current_setting('server_version_num') AS version, current_setting('server_encoding') AS encoding, current_setting('TimeZone') AS timezone`;
 assert.equal(identity.name,'usd_result_recalculation_test');assert.match(identity.version,/^18/);assert.equal(identity.encoding,'UTF8');
 if(process.env.USD_RESULT_RECALC_EXPECT_TIMEZONE)assert.equal(identity.timezone,process.env.USD_RESULT_RECALC_EXPECT_TIMEZONE);
 console.log('PG18 session timezone:',identity.timezone);
 const season=await a.season.create({data:{name:'Synthetic QA',year:2099}});
 const stage=await a.stage.create({data:{seasonId:season.id,stageNumber:1,name:'Synthetic stage',date:new Date('2099-01-01'),status:'PUBLISHED'}});
 const direction=await a.direction.create({data:{name:'Synthetic direction'}});
 const cls=await a.class.create({data:{directionId:direction.id,code:'synthetic-concurrency',name:'Synthetic class'}});
 await a.stageClass.create({data:{stageId:stage.id,classId:cls.id}});
 const pair={stageId:stage.id,classId:cls.id};
 await a.$executeRaw`CREATE TABLE "UsdRecalcFixture" (id TEXT PRIMARY KEY, value INTEGER NOT NULL)`;
 await a.$executeRaw`INSERT INTO "UsdRecalcFixture" VALUES ('source',1),('records',0),('ranking',0)`;
 const entered=delayGate(),resume=delayGate();let held=false;
 const records=(hold=false)=>({async recalculateCurrentRecordForClass(tx){
   const [source]=await tx.$queryRaw`SELECT value FROM "UsdRecalcFixture" WHERE id='source'`;
   await tx.$executeRaw`UPDATE "UsdRecalcFixture" SET value=${source.value} WHERE id='records'`;
   if(hold&&!held){held=true;entered.resolve();await resume.promise;}
 }});
 const rank={async lockStageClass(tx,s,c){await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-result-rank:'+s}),hashtext(${c}))`},async recalculateInTransaction(tx){
   const [source]=await tx.$queryRaw`SELECT value FROM "UsdRecalcFixture" WHERE id='source'`;
   await tx.$executeRaw`UPDATE "UsdRecalcFixture" SET value=${source.value} WHERE id='ranking'`;
 }};
 const first=new ResultRecalculationService(a,records(true),rank),second=new ResultRecalculationService(b,records(),rank);
 const getJob=()=>a.resultRecalculationJob.findUniqueOrThrow({where:{stageId_classId:pair}});
 const values=async()=>Object.fromEntries((await a.$queryRaw`SELECT id,value FROM "UsdRecalcFixture"`).map(v=>[v.id,v.value]));
 // The first worker has calculated and written an old record inside its tx,
 // but has not acknowledged it. A second independent Prisma client commits a
 // newer obligation/source. Old derived write must roll back, not ACK gen 2.
 await a.$transaction(tx=>first.enqueue(tx,pair));assert.equal((await getJob()).generation,1);
 const old=first.processPair(pair);
 await Promise.race([entered.promise,delay(8000).then(()=>{throw Error('old worker not reached')})]);
 try{
   await b.$transaction(async tx=>{await second.enqueue(tx,pair);await tx.$executeRaw`UPDATE "UsdRecalcFixture" SET value=2 WHERE id='source'`;});
 } finally {resume.resolve();}
 await old;
 let job=await getJob();assert.equal(job.generation,2);assert.ok(job.recordsGeneration<2);assert.equal((await values()).records,0);
 const current=await second.processPair(pair);assert.equal(current.postProcessingPending,false);job=await getJob();
 assert.equal(job.recordsGeneration,2);assert.equal(job.rankingGeneration,2);assert.deepEqual(await values(),{source:2,records:2,ranking:2});
 console.log('PASS real PG18 two clients: stale derived write rolled back, new generation acknowledged exactly');
 // Rollback of a failed raw-result transaction must not enqueue anything.
 await assert.rejects(a.$transaction(async tx=>{await first.enqueue(tx,pair);throw Error('synthetic failed raw write')}));
 assert.equal((await getJob()).generation,2);
 // The writer holds the shared stage-publication lock; the publication check
 // uses ReadCommitted and the exclusive lock, then sees the committed pending
 // obligation, not the snapshot before that writer. No actual publication.
 const writerEntered=delayGate(),releaseWriter=delayGate();
 const writer=a.$transaction(async tx=>{await first.enqueue(tx,pair);writerEntered.resolve();await releaseWriter.promise;await tx.$executeRaw`UPDATE "UsdRecalcFixture" SET value=3 WHERE id='source'`;});
 await writerEntered.promise;let publicationDone=false;
 const publication=b.$transaction(async tx=>{await lockResultPublication(tx,stage.id,false);return hasPendingResultRecalculation(tx,stage.id);},{isolationLevel:'ReadCommitted'}).then(v=>{publicationDone=true;return v});
 try{await delay(60);assert.equal(publicationDone,false);}finally{releaseWriter.resolve();}
 await writer;assert.equal(await publication,true);
 // New worker instance: scanner resumes durable pending state after restart.
 const restarted=new ResultRecalculationService(b,records(),rank);await restarted.scan();job=await getJob();
 assert.equal(job.generation,3);assert.equal(job.recordsGeneration,3);assert.equal(job.rankingGeneration,3);assert.deepEqual(await values(),{source:3,records:3,ranking:3});
 console.log('PASS result-obligation rollback, publication waits/sees pending, restarted worker finishes');
} finally {await Promise.all([a.$disconnect(),b.$disconnect()]);}
