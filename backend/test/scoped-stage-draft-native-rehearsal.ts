// Native CI rehearsal ONLY. SQL is an immutable fixture under test/fixtures,
// never a Prisma migration or production runner. Dedicated DB is dropped by test step.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {assertExactNativeMigrationHistory} from './fixtures/assert-native-migration-history';
import {PrismaService} from '../src/prisma/prisma.service';
import {createScopedSeasonDraft} from '../src/competition-contexts/scoped-season-draft';
import {regionalDraftReadiness} from '../src/competition-contexts/regional-draft-readiness';
import {createScopedStageDraft} from '../src/competition-contexts/scoped-stage-draft';
import {listScopedStages} from '../src/competition-contexts/scoped-stage-catalog-read';
import {listScopedSeasons} from '../src/competition-contexts/scoped-season-catalog-read';
import {resolveStageSchedule} from '../src/stages/stage-schedule';
const url=new URL(process.env.DATABASE_URL??'');
if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_scoped_stage_draft_test'||url.search||url.hash||process.env.USD_SCOPED_STAGE_NATIVE_TEST!=='1')throw Error('Explicit empty disposable loopback PG18 required');
const sql=readFileSync(resolve('test/fixtures/scoped-season-year-contract-rehearsal.sql'),'utf8');
assert.equal(createHash('sha256').update(sql).digest('hex'),'1af8518409cb70eae627cbe707ca7e6e04da5b8c76b98bd374205d5c50db5bdc');
const db=new PrismaService();const raw=new Client({connectionString:url.toString(),statement_timeout:20000});
const actor={sub:'synthetic-stage-admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'} as const;
const gate='USD_FOREIGN_STAGE_DRAFT_RELEASE',seasonGate='USD_FOREIGN_SEASON_DRAFT_RELEASE',enable='POST_CONTRACT_ROLLBACK_RETIRED_V1';
const body={operationId:randomUUID(),seasonId:'synthetic-kz-season',expectedSeriesCode:'KZ',expectedSeasonYear:2196,hostCountryCode:'KZ',name:'Synthetic stage',city:'Алматы',calendarDate:'2196-02-29'};
const code=(target:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'response' in e&&(e as any).response?.code===target;
async function main(){
 await db.$connect();await raw.connect();
 const native=(await raw.query('SELECT current_setting(\'server_version_num\') AS version,(SELECT count(*) FROM "Season")::int AS seasons,(SELECT count(*) FROM "Stage")::int AS stages,(SELECT count(*) FROM "Participant")::int AS participants,(SELECT count(*) FROM "User")::int AS users,(SELECT count(*) FROM "AuditLog")::int AS audits,(SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS migrations,(SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS unfinished')).rows[0];
 assert.ok(String(native.version).startsWith('18'));assert.equal(native.seasons,0);assert.equal(native.stages,0);assert.equal(native.participants,0);assert.equal(native.users,0);assert.equal(native.audits,0);assert.equal(native.migrations,await assertExactNativeMigrationHistory(raw));assert.equal(native.unfinished,0);
 await db.user.create({data:{id:actor.sub,email:'scoped-stage-native@example.invalid',passwordHash:'not-real',role:'ADMIN',emailVerifiedAt:new Date()}});
 await db.season.create({data:{id:body.seasonId,seriesCode:'KZ',name:'Synthetic KZ season',year:2196,status:'DRAFT',isActive:false}});
 const readinessInput={kind:'STAGE',seriesCode:'KZ',year:2196,seasonId:body.seasonId};
 delete process.env[gate];process.env[seasonGate]=enable;const disabled=await regionalDraftReadiness(db,actor,readinessInput);assert.equal(disabled.createAuthorized,false);assert.equal(disabled.writePreflightReady,false);assert.ok(disabled.blockers.includes('STAGE_DRAFT_GATE_CLOSED'));assert.ok(disabled.blockers.includes('GLOBAL_YEAR_CONTRACT_REQUIRED'));await assert.rejects(createScopedStageDraft(db,actor,body),code('FOREIGN_STAGE_DRAFT_WRITES_NOT_ENABLED'));
 process.env[gate]=enable;delete process.env[seasonGate];await assert.rejects(createScopedStageDraft(db,actor,body),code('FOREIGN_STAGE_DRAFT_WRITES_NOT_ENABLED'));
 process.env[seasonGate]=enable;await assert.rejects(createScopedStageDraft(db,actor,body),code('GLOBAL_YEAR_CONTRACT_REQUIRED'));
 assert.equal(await db.stage.count(),0);assert.equal(await db.auditLog.count(),0);console.log('PASS both independent gates + actual global old year key block any stage');
 await raw.query(sql);
 const readiness=await regionalDraftReadiness(db,actor,readinessInput);assert.equal(readiness.createAuthorized,false);assert.equal(readiness.writePreflightReady,true);assert.deepEqual(readiness.blockers,[]);
 const by=await db.country.create({data:{code:'BY',name:'Synthetic Belarus',currencyCode:'BYN',locales:['be-BY'],isEnabled:false}});
 await db.competitionSeries.create({data:{code:'USD_BY',name:'Synthetic generic',kind:'NATIONAL',countryCode:by.code,isEnabled:false}});
 const bySeason=await createScopedSeasonDraft(db,actor,{seriesCode:'USD_BY',year:2196,expectedKind:'NATIONAL',expectedCountryCode:'BY',name:'Synthetic BY 2196'});
 const int=await createScopedSeasonDraft(db,actor,{seriesCode:'INT',year:2196,expectedKind:'INTERNATIONAL',expectedCountryCode:null,name:'Synthetic INT 2196'});
 await assert.rejects(createScopedStageDraft(db,actor,{...body,seasonId:int.id,expectedSeriesCode:'INT'}),e=>(e as any).status===400);
 await assert.rejects(createScopedStageDraft(db,actor,{...body,seasonId:int.id,expectedSeriesCode:'KZ'}),code('SCOPED_STAGE_SEASON_INVALID'));
 await assert.rejects(createScopedStageDraft(db,actor,{...body,hostCountryCode:'BY'}),code('SCOPED_STAGE_HOST_INVALID'));
 // A tombstone consumes its technical number and isn't resurrected.
 await db.stage.create({data:{id:'synthetic-old-deleted',seasonId:body.seasonId,stageNumber:7,name:'Archive',city:'Алматы',date:new Date('2196-01-02T00:00:00Z'),hostCountryCode:'KZ',status:'CANCELLED',isDeleted:true}});
 await assert.rejects(createScopedStageDraft(db,actor,{...body,operationId:randomUUID(),name:'Archive',calendarDate:'2196-01-02'}),code('SCOPED_STAGE_DRAFT_DUPLICATE'));
 await raw.query('BEGIN');await raw.query('SELECT pg_advisory_xact_lock(hashtext(\'usd-stage-number\'),hashtext($1))',[body.seasonId]);try{await assert.rejects(createScopedStageDraft(db,actor,body),code('SCOPED_STAGE_DRAFT_BUSY'))}finally{await raw.query('ROLLBACK')}
 console.log('PASS national/host exact, INT refused, deleted duplicate refused, actual Season number mutex timeout');
 const concurrent=await Promise.all([createScopedStageDraft(db,actor,body),createScopedStageDraft(db,actor,body),createScopedStageDraft(db,actor,{...body,operationId:randomUUID(),name:'Second stage'})]);
 assert.equal(concurrent.filter(x=>x.replayed).length,1);assert.equal(concurrent[0].id,concurrent[1].id);assert.deepEqual([...new Set(concurrent.map(x=>x.stageNumber))].sort(),[8,9]);
 assert.equal(await db.auditLog.count({where:{action:'SCOPED_STAGE_DRAFT_CREATED'}}),2);
 const saved=await db.stage.findUniqueOrThrow({where:{id:concurrent[0].id}});assert.equal(saved.date.toISOString(),'2196-02-29T12:00:00.000Z');assert.deepEqual(resolveStageSchedule(saved),{status:'UNAVAILABLE',calendarDate:'2196-02-29',reason:'ZONE_REQUIRED',timeZone:null,localTime:null,startsAt:null});
 assert.equal(saved.startTimeMsk,null);assert.equal(saved.eventTimeZone,null);assert.equal(saved.startsAt,null);assert.equal(saved.registrationOpen,false);assert.equal(saved.resultsPublishedAt,null);
 assert.equal(await db.stageClass.count(),0);assert.equal(await db.stageMetadata.count(),0);assert.equal(await db.registration.count(),0);assert.equal(await db.entryFeeParticipationCycle.count(),0);assert.equal(await db.stageEntryFeeTariffVersion.count(),0);
 console.log('PASS concurrent exact retry one audit/ID, distinct operation next numbers, no time inference/classes/registration/fees');
 const kzRows=await listScopedSeasons(db,actor,{seriesCode:'KZ',page:1});const byRows=await listScopedSeasons(db,actor,{seriesCode:'USD_BY',page:1});const intRows=await listScopedSeasons(db,actor,{seriesCode:'INT',page:1});
 assert.deepEqual(kzRows.items.map(x=>[x.id,x.seriesCode,x.stageCount]),[[body.seasonId,'KZ',2]]);assert.deepEqual(byRows.items.map(x=>[x.id,x.seriesCode,x.stageCount]),[[bySeason.id,'USD_BY',0]]);assert.deepEqual(intRows.items.map(x=>[x.id,x.seriesCode,x.stageCount]),[[int.id,'INT',0]]);
 console.log('PASS actual read-only per-series season catalog, same-year scopes separate, deleted stage excluded');
 await db.stage.create({data:{id:'synthetic-int-host-stage',seasonId:int.id,stageNumber:8,name:'Synthetic international hosted KZ',city:'Алматы',date:new Date('2196-02-29T12:00:00Z'),hostCountryCode:'KZ',eventTimeZone:'Asia/Almaty',startsAt:null,status:'DRAFT',registrationOpen:false}});
 // Store and independently read an exact timestamptz using raw SQL, so a
 // write/read pair with offset-losing PrismaPg cannot hide a shifted instant.
 await raw.query(`UPDATE "Stage" SET "startsAt"='2196-02-29T05:00:00Z'::timestamptz WHERE id='synthetic-int-host-stage'`);
 assert.equal((await raw.query(`SELECT to_char("startsAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS instant FROM "Stage" WHERE id='synthetic-int-host-stage'`)).rows[0].instant,'2196-02-29T05:00:00.000Z');
 await db.stageMetadata.create({data:{stageId:'synthetic-int-host-stage',kind:'FINAL'}});
 const kzStages=await listScopedStages(db,actor,{seriesCode:'KZ',seasonId:body.seasonId,page:1});
 const intStages=await listScopedStages(db,actor,{seriesCode:'INT',seasonId:int.id,page:1});
 assert.deepEqual(kzStages.items.map(row=>[row.stageNumber,row.seriesCode,row.hostCountryCode,row.schedule.status]),[[8,'KZ','KZ','UNAVAILABLE'],[9,'KZ','KZ','UNAVAILABLE']]);
 assert.deepEqual(intStages.items.map(row=>[row.stageNumber,row.seriesCode,row.hostCountryCode,row.kind,row.isActiveFinal,row.schedule.status]),[[8,'INT','KZ','FINAL',false,'ZONED']]);
 assert.deepEqual(intStages.items[0].schedule,{status:'ZONED',calendarDate:'2196-02-29',timeZone:'Asia/Almaty',localTime:'10:00',startsAt:'2196-02-29T05:00:00.000Z',utcOffsetSeconds:18000});
 await assert.rejects(listScopedStages(db,actor,{seriesCode:'KZ',seasonId:int.id,page:1}),e=>(e as any).status===404);
 assert.equal((await listScopedStages(db,actor,{seriesCode:'USD_BY',seasonId:bySeason.id,page:1})).pagination.total,0);
 await db.seasonActiveFinal.create({data:{seasonId:int.id,stageId:'synthetic-int-host-stage'}});
 await assert.rejects(listScopedStages(db,actor,{seriesCode:'INT',seasonId:int.id,page:1}),e=>(e as any).status===409);
 await db.stage.update({where:{id:'synthetic-int-host-stage'},data:{status:'PUBLISHED'}});
 assert.equal((await listScopedStages(db,actor,{seriesCode:'INT',seasonId:int.id,page:1})).items[0].isActiveFinal,true);
 await db.seasonActiveFinal.delete({where:{seasonId:int.id}});

 console.log('PASS exact stage catalog same stage number and host country across national/INT series; tombstone excluded; exact cross-series ID rejected');

 await assert.rejects(createScopedStageDraft(db,actor,{...body,name:'Changed request'}),code('SCOPED_STAGE_DRAFT_OPERATION_CONFLICT'));
 await assert.rejects(createScopedStageDraft(db,actor,{...body,operationId:randomUUID()}),code('SCOPED_STAGE_DRAFT_DUPLICATE'));
 await assert.rejects(createScopedStageDraft(db,actor,{...body,seasonId:bySeason.id,expectedSeriesCode:'USD_BY',hostCountryCode:'BY'}),code('SCOPED_STAGE_DRAFT_OPERATION_CONFLICT'));
 await db.stage.update({where:{id:saved.id},data:{name:'Synthetic changed after creation'}});
 await assert.rejects(createScopedStageDraft(db,actor,body),code('SCOPED_STAGE_DRAFT_REPLAY_STALE'));
 const wrapped={$transaction:(work:any,settings:any)=>db.$transaction(async tx=>work(new Proxy(tx as any,{get(target,key){if(key==='auditLog')return {findUnique:(args:unknown)=>(tx.auditLog.findUnique as any)(args),create:()=>Promise.reject(Error('synthetic audit failure'))};return Reflect.get(target,key,target)}})),settings)};
 await assert.rejects(createScopedStageDraft(wrapped as any,actor,{...body,operationId:randomUUID(),name:'Audit rollback'}),/synthetic audit failure/);assert.equal(await db.stage.count({where:{name:'Audit rollback'}}),0);
 await db.user.update({where:{id:actor.sub},data:{isActive:false}});await assert.rejects(listScopedSeasons(db,actor,{seriesCode:'KZ',page:1}),e=>(e as any).status===403);await assert.rejects(listScopedStages(db,actor,{seriesCode:'KZ',seasonId:body.seasonId,page:1}),e=>(e as any).status===403);await assert.rejects(createScopedStageDraft(db,actor,{...body,operationId:randomUUID(),name:'Stale actor'}),e=>(e as any).status===403);assert.equal(await db.auditLog.count({where:{action:'SCOPED_STAGE_DRAFT_CREATED'}}),2);
 console.log('PASS conflicting operation payload/cross-season duplicate/stale replay refused, atomic audit rollback, fresh actor denied');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await Promise.all([db.$disconnect(),raw.end()])});
