// Native CI rehearsal ONLY. SQL is an immutable fixture under test/fixtures, never a Prisma migration or production runner.
// The dedicated disposable database is destroyed by the CI step after this process exits.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {Client} from 'pg';
import {assertExactNativeMigrationHistory} from './fixtures/assert-native-migration-history';
import {PrismaService} from '../src/prisma/prisma.service';
import {createScopedSeasonDraft} from '../src/competition-contexts/scoped-season-draft';
import {regionalDraftReadiness} from '../src/competition-contexts/regional-draft-readiness';
import {inspectSeasonYearIndexes} from '../src/competition-contexts/season-year-preflight';
import {CompetitionContextsController} from '../src/competition-contexts/competition-contexts.controller';
import {CompetitionContextsService} from '../src/competition-contexts/competition-contexts.service';
const url=new URL(process.env.DATABASE_URL??'');
if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_scoped_season_draft_test'||url.search||url.hash||process.env.USD_SCOPED_SEASON_NATIVE_TEST!=='1')throw Error('Explicit empty disposable loopback PG18 required');
const sql=readFileSync(resolve('test/fixtures/scoped-season-year-contract-rehearsal.sql'),'utf8');
assert.equal(createHash('sha256').update(sql).digest('hex'),'1af8518409cb70eae627cbe707ca7e6e04da5b8c76b98bd374205d5c50db5bdc');
const gate='USD_FOREIGN_SEASON_DRAFT_RELEASE';
const db=new PrismaService();const raw=new Client({connectionString:url.toString(),statement_timeout:20000});
const actor={sub:'synthetic-admin',role:'ADMIN',sportAuthorityMode:'LEGACY_RU'} as const;
const ru={id:'legacy-russian',name:'Legacy RU season',year:2195,status:'DRAFT' as const,isActive:false};
const input={seriesCode:'KZ',year:2195,expectedKind:'NATIONAL',expectedCountryCode:'KZ',name:'Synthetic KZ'};
const code=(target:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'response' in e&&(e as any).response?.code===target;
async function main(){
 await db.$connect();await raw.connect();
 const native=(await raw.query('SELECT current_setting(\'server_version_num\') AS version,(SELECT count(*) FROM "Season")::int AS seasons,(SELECT count(*) FROM "Stage")::int AS stages,(SELECT count(*) FROM "Participant")::int AS participants,(SELECT count(*) FROM "User")::int AS users,(SELECT count(*) FROM "AuditLog")::int AS audits,(SELECT count(*) FROM "SeasonEligibleCountry")::int AS eligibility,(SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS migrations,(SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS unfinished')).rows[0];
 assert.ok(String(native.version).startsWith('18'));assert.equal(native.seasons,0);assert.equal(native.stages,0);assert.equal(native.participants,0);assert.equal(native.users,0);assert.equal(native.audits,0);assert.equal(native.eligibility,0);assert.equal(native.migrations,await assertExactNativeMigrationHistory(raw));assert.equal(native.unfinished,0);
 await db.user.create({data:{id:actor.sub,email:'scoped-season-native@example.invalid',passwordHash:'not-real',role:'ADMIN',emailVerifiedAt:new Date()}});
 await db.season.create({data:ru});
 const controller=new CompetitionContextsController(new CompetitionContextsService(db));
 const query={seriesCode:'KZ',year:'2195'};const principal={user:actor} as any;
 const pre=await controller.seasonYearPreflight(principal,query);assert.equal(pre.status,'GLOBAL_YEAR_CONTRACT_REQUIRED');assert.equal(pre.createAuthorized,false);assert.equal(pre.foreignDraftWritesEnabled,false);assert.equal(pre.readOnly,true);assert.equal(pre.occupiedByOtherSeries,true);assert.equal(pre.exactSeason,null);
 assert.equal(await db.auditLog.count({where:{action:'SCOPED_SEASON_DRAFT_CREATED'}}),0);
 console.log('PASS actual controller GET preflight before contract, conservative and zero audit/write');
 const readinessInput={kind:'SEASON',seriesCode:'KZ',year:2195};
 delete process.env[gate];const disabled=await regionalDraftReadiness(db,actor,readinessInput);assert.equal(disabled.createAuthorized,false);assert.equal(disabled.writePreflightReady,false);assert.ok(disabled.blockers.includes('SEASON_DRAFT_GATE_CLOSED'));assert.ok(disabled.blockers.includes('GLOBAL_YEAR_CONTRACT_REQUIRED'));await assert.rejects(createScopedSeasonDraft(db,actor,input),code('FOREIGN_SEASON_DRAFT_WRITES_NOT_ENABLED'));
 process.env[gate]='POST_CONTRACT_ROLLBACK_RETIRED_V1';await assert.rejects(createScopedSeasonDraft(db,actor,input),code('GLOBAL_YEAR_CONTRACT_REQUIRED'));
 assert.equal(await db.season.count(),1);assert.equal(await db.auditLog.count({where:{action:'SCOPED_SEASON_DRAFT_CREATED'}}),0);
 console.log('PASS default off, explicit gate alone cannot bypass real old global key');
 // Fake temp catalog table must not provide positive shared index evidence.
 await db.$transaction(async tx=>{await tx.$executeRaw`CREATE TEMP TABLE pg_index(fake boolean) ON COMMIT DROP`;assert.deepEqual(await inspectSeasonYearIndexes(tx),{globalKey:true,normalizedKey:true});});
 const shadowWrapped={$transaction:(work:any,settings:any)=>db.$transaction(async tx=>{await tx.$executeRaw`CREATE TEMP TABLE "Season" (id text) ON COMMIT DROP`;return work(tx)},settings)};
 await assert.rejects(createScopedSeasonDraft(shadowWrapped as any,actor,input),code('SPORT_SEASON_YEAR_SCHEMA_NOT_READY'));
 assert.equal(await db.season.count(),1);
 await raw.query(sql);
 const readiness=await regionalDraftReadiness(db,actor,readinessInput);assert.equal(readiness.createAuthorized,false);assert.equal(readiness.writePreflightReady,true);assert.deepEqual(readiness.blockers,[]);
 const post=await controller.seasonYearPreflight(principal,query);assert.equal(post.status,'FOREIGN_DRAFT_WRITES_NOT_ENABLED');assert.equal(post.createAuthorized,false);assert.equal(post.foreignDraftWritesEnabled,false);assert.equal(post.globalYearKeyPresent,false);
 console.log('PASS actual postcontract read-only preflight still conservative and shadowed Season denied');
 await raw.query('BEGIN');await raw.query('LOCK TABLE public."Season" IN ROW EXCLUSIVE MODE');
 try{await assert.rejects(createScopedSeasonDraft(db,actor,input),code('SPORT_SEASON_DRAFT_BUSY'))}finally{await raw.query('ROLLBACK')}
 assert.equal(await db.season.count(),1);console.log('PASS actual lock_timeout mapped and pg_catalog temp shadow ignored');
 await db.country.create({data:{code:'BY',name:'Synthetic Belarus',currencyCode:'BYN',locales:['be-BY'],isEnabled:false}});
 await db.competitionSeries.create({data:{code:'USD_BY',name:'Synthetic generic',kind:'NATIONAL',countryCode:'BY',isEnabled:false}});
 const by={...input,seriesCode:'USD_BY',expectedCountryCode:'BY',name:'Synthetic BY'};
 const int={...input,seriesCode:'INT',expectedKind:'INTERNATIONAL',expectedCountryCode:null,name:'Synthetic INT'};
 const results=await Promise.all([input,by,int].map(body=>createScopedSeasonDraft(db,actor,body,'127.0.0.1')));
 assert.equal(new Set(results.map(r=>r.id)).size,3);assert.ok(results.every(r=>r.status==='DRAFT'&&!r.isActive));
 const used=await regionalDraftReadiness(db,actor,readinessInput);assert.equal(used.writePreflightReady,false);assert.ok(used.blockers.includes('SEASON_ALREADY_EXISTS'));
 assert.equal(await db.season.count({where:{year:2195}}),4);assert.equal((await db.season.findUniqueOrThrow({where:{id:ru.id}})).seriesCode,null);
 assert.equal(await db.seasonEligibleCountry.count(),0);assert.equal(await db.stage.count(),0);
 assert.equal(await db.competitionSeries.count({where:{code:{in:['KZ','USD_BY','INT']},isEnabled:true}}),0);
 assert.equal(await db.auditLog.count({where:{action:'SCOPED_SEASON_DRAFT_CREATED'}}),3);
 console.log('PASS RU legacy and 3 concurrent exact foreign/INT scopes, disabled only, audit rows');
 const racing=await Promise.allSettled([createScopedSeasonDraft(db,actor,{...input,year:2196}),createScopedSeasonDraft(db,actor,{...input,year:2196,name:'Race second'})]);
 assert.equal(racing.filter(r=>r.status==='fulfilled').length,1);const rejected=racing.find(r=>r.status==='rejected') as PromiseRejectedResult;assert.ok(code('SPORT_SEASON_SCOPE_YEAR_CONFLICT')(rejected.reason));assert.equal(await db.season.count({where:{seriesCode:'KZ',year:2196}}),1);
 assert.equal(await db.auditLog.count({where:{action:'SCOPED_SEASON_DRAFT_CREATED'}}),4);
 console.log('PASS concurrent same scope/year creates exactly one draft and audit');
 // Deliberate audit failure is in real transaction, not mocked create outcome.
 const wrapped={$transaction:(work:any,settings:any)=>db.$transaction(async tx=>work(new Proxy(tx as any,{get(target,key){if(key==='auditLog')return {create:()=>Promise.reject(Error('synthetic audit failure'))};return Reflect.get(target,key,target)}})),settings)};
 await assert.rejects(createScopedSeasonDraft(wrapped as any,actor,{...input,year:2197}),/synthetic audit failure/);assert.equal(await db.season.count({where:{seriesCode:'KZ',year:2197}}),0);
 await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await assert.rejects(createScopedSeasonDraft(db,actor,{...input,year:2197}),code('SPORT_SEASON_SERIES_INVALID'));await db.country.update({where:{code:'KZ'},data:{isEnabled:false}});
 await db.user.update({where:{id:actor.sub},data:{isActive:false}});await assert.rejects(createScopedSeasonDraft(db,actor,{...input,year:2197}),e=>(e as any).status===403);assert.equal(await db.auditLog.count({where:{action:'SCOPED_SEASON_DRAFT_CREATED'}}),4);
 console.log('PASS transaction rollback on audit failure, enabled country denied, fresh disabled actor denied');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await Promise.all([db.$disconnect(),raw.end()])});
