// Isolated PostgreSQL 18 rehearsal only; requires a dedicated fresh loopback
// database cloned from the complete migration rehearsal template.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {assertExactNativeMigrationHistory} from './fixtures/assert-native-migration-history';
import {PrismaService} from '../src/prisma/prisma.service';
import {preflightInternationalHost} from '../src/competition-contexts/international-host-preflight';
import {createScopedStageDraft} from '../src/competition-contexts/scoped-stage-draft';
const url=new URL(process.env.DATABASE_URL??'');
if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_int_host_preflight_test'||url.search||url.hash||process.env.USD_INT_HOST_NATIVE_TEST!=='1')throw Error('Explicit empty disposable loopback PG18 required');
const db=new PrismaService();
const raw=new Client({connectionString:url.toString(),statement_timeout:20000});
const actor={sub:'synthetic-host-admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'} as const;
const request={seasonId:'synthetic-int-season',seriesCode:'INT',year:2196,hostCountryCode:'RU',stageKind:'FINAL'} as const;
const isStatus=(status:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===status;
async function snapshot(){
 const rows=(await raw.query('SELECT (SELECT count(*) FROM "Stage")::int AS stages,(SELECT count(*) FROM "StageMetadata")::int AS metadata,(SELECT count(*) FROM "SeasonActiveFinal")::int AS pointers,(SELECT count(*) FROM "AuditLog")::int AS audits,(SELECT count(*) FROM "Registration")::int AS registrations,(SELECT count(*) FROM "EntryFeeParticipationCycle")::int AS cycles,(SELECT count(*) FROM "SeasonEligibleCountry")::int AS eligible,(SELECT count(*) FROM "Country" WHERE "isEnabled")::int AS enabled_countries,(SELECT count(*) FROM "CompetitionSeries" WHERE "isEnabled")::int AS enabled_series')).rows[0];
 return rows;
}
async function inspect(overrides:Record<string,unknown>={}){
 const before=await snapshot(),result=await preflightInternationalHost(db,actor,{...request,...overrides});
 assert.deepEqual(await snapshot(),before);
 assert.equal(result.createAuthorized,false);assert.equal(result.publishAuthorized,false);assert.equal(result.hostApproval.status,'TRUSTED_PROOF_MISSING');assert.equal(result.participation.authorizesHosting,false);assert.ok(result.blockingReasons.includes('INTERNATIONAL_HOST_APPROVAL_REQUIRED'));
 return result;
}
async function main(){
 await db.$connect();await raw.connect();
 const native=(await raw.query('SELECT current_setting(\'server_version_num\') AS version,(SELECT count(*) FROM "Season")::int AS seasons,(SELECT count(*) FROM "Stage")::int AS stages,(SELECT count(*) FROM "Participant")::int AS participants,(SELECT count(*) FROM "User")::int AS users,(SELECT count(*) FROM "AuditLog")::int AS audits,(SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS migrations,(SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS unfinished')).rows[0];
 assert.ok(String(native.version).startsWith('18'));assert.equal(native.seasons,0);assert.equal(native.stages,0);assert.equal(native.participants,0);assert.equal(native.users,0);assert.equal(native.audits,0);assert.equal(native.migrations,await assertExactNativeMigrationHistory(raw));assert.equal(native.unfinished,0);
 await db.user.create({data:{id:actor.sub,email:'synthetic-host-admin@example.invalid',passwordHash:'not-real',role:'ADMIN',emailVerifiedAt:new Date()}});
 await db.season.create({data:{id:request.seasonId,seriesCode:'INT',name:'Synthetic INT',year:request.year,status:'DRAFT',isActive:false}});
 await db.season.create({data:{id:'synthetic-ru-season',seriesCode:'RU',name:'Synthetic RU',year:2197,status:'DRAFT',isActive:false}});
 // Participate does not authorize hosting. RU can be listed or absent;
 // KZ remains disabled even with an explicit draft participation record.
 await db.seasonEligibleCountry.createMany({data:[{seasonId:request.seasonId,countryCode:'KZ'},{seasonId:'synthetic-ru-season',countryCode:'RU'}]});
 const ru=await inspect();assert.equal(ru.hostCountry.code,'RU');assert.equal(ru.hostCountry.isEnabled,true);assert.deepEqual(ru.participation.configuredCountries,[{code:'KZ',isEnabled:false}]);assert.equal(ru.participation.hostListedForParticipation,false);assert.equal(ru.finalSlot?.status,'FREE');
 const kz=await inspect({hostCountryCode:'KZ'});assert.equal(kz.participation.hostListedForParticipation,true);assert.ok(kz.blockingReasons.includes('HOST_COUNTRY_DISABLED'));
 await assert.rejects(preflightInternationalHost(db,actor,{...request,hostCountryCode:'BY'}),isStatus(404));
 await assert.rejects(preflightInternationalHost(db,actor,{...request,seasonId:'synthetic-ru-season',year:2197}),isStatus(409));
 assert.equal((await snapshot()).stages,0);assert.equal((await snapshot()).audits,0);
 console.log('PASS actual INT/host independence, exact isolated eligible countries, RU possible but unapproved, disabled KZ blocked, missing BY refused, no writes');
 const other=await db.stage.create({data:{id:'synthetic-foreign-final',seasonId:'synthetic-ru-season',stageNumber:1,name:'Foreign final',date:new Date('2197-01-01T12:00:00Z'),hostCountryCode:'RU',status:'PUBLISHED',metadata:{create:{kind:'FINAL'}}}});
 assert.equal((await inspect()).finalSlot?.status,'FREE');
 await db.seasonActiveFinal.create({data:{seasonId:request.seasonId,stageId:other.id}});
 const invalidPointer=await inspect();assert.equal(invalidPointer.finalSlot?.status,'REQUIRES_RECONCILIATION');assert.ok(!JSON.stringify(invalidPointer).includes(other.id));
 await db.seasonActiveFinal.delete({where:{seasonId:request.seasonId}});
 const own=await db.stage.create({data:{id:'synthetic-int-final',seasonId:request.seasonId,stageNumber:1,name:'Draft final',date:new Date('2196-01-01T12:00:00Z'),hostCountryCode:'RU',status:'DRAFT',metadata:{create:{kind:'FINAL'}}}});
 assert.equal((await inspect()).finalSlot?.status,'DRAFT_FINAL_PRESENT');
 assert.equal((await inspect({stageKind:'REGULAR'})).finalSlot,null);
 await db.stage.update({where:{id:own.id},data:{status:'PUBLISHED'}});
 assert.equal((await inspect()).finalSlot?.status,'REQUIRES_RECONCILIATION');
 await db.seasonActiveFinal.create({data:{seasonId:request.seasonId,stageId:own.id}});
 assert.equal((await inspect()).finalSlot?.status,'ACTIVE_FINAL_PRESENT');
 await db.stage.update({where:{id:own.id},data:{isDeleted:true}});
 assert.equal((await inspect()).finalSlot?.status,'REQUIRES_RECONCILIATION');
 console.log('PASS actual unrelated final exclusion, corrupt cross-season pointer no leak or repair, INT draft/active/deleted states, no writes');
 // Even toggling fixture DB flags or ordinary creation environment gates
 // cannot turn the diagnostic into actual INT stage admission.
 await db.competitionSeries.update({where:{code:'INT'},data:{isEnabled:true}});
 assert.ok((await inspect()).blockingReasons.includes('INTERNATIONAL_DRAFT_NOT_INACTIVE'));
 process.env.USD_FOREIGN_STAGE_DRAFT_RELEASE='POST_CONTRACT_ROLLBACK_RETIRED_V1';
 process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE='POST_CONTRACT_ROLLBACK_RETIRED_V1';
 await assert.rejects(createScopedStageDraft(db,actor,{operationId:randomUUID(),seasonId:request.seasonId,expectedSeriesCode:'INT',expectedSeasonYear:2196,hostCountryCode:'RU',name:'Must not create',city:null,calendarDate:'2196-02-29'}),isStatus(400));
 await db.user.update({where:{id:actor.sub},data:{isActive:false}});
 await assert.rejects(preflightInternationalHost(db,actor,request),isStatus(403));
 assert.equal((await snapshot()).stages,2);assert.equal((await snapshot()).audits,0);
 console.log('PASS enabled flags, ordinary write gates and stale actor never authorize INT creation');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await Promise.all([db.$disconnect(),raw.end()])});
