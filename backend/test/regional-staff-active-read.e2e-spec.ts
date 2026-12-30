import {randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as bcrypt from 'bcrypt';
import {jest} from '@jest/globals';
import {INestApplication,ValidationPipe} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {PrismaService} from '../src/prisma/prisma.service';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {AuthController} from '../src/auth/auth.controller';
import {AuthService} from '../src/auth/auth.service';
import {RegionalStaffActiveReadController} from '../src/competition-contexts/regional-staff-active-read.controller';
import {RegionalStaffActivationHoldController} from '../src/competition-contexts/regional-staff-activation-hold.controller';
import {CompetitionContextsController} from '../src/competition-contexts/competition-contexts.controller';
import {CompetitionContextsService} from '../src/competition-contexts/competition-contexts.service';
import {EntryFeeAdminController} from '../src/entry-fees/entry-fee-admin.controller';
import {EntryFeeAdminService} from '../src/entry-fees/entry-fee-admin.service';
import {ResultsController} from '../src/results/results.controller';
import {ResultsService} from '../src/results/results.service';
import {ResultDeletionService} from '../src/results/result-deletion.service';
import {BassRaceTextImportService} from '../src/results/bassrace-text-import.service';
import {AdminDeletionService} from '../src/admin-deletion/admin-deletion.service';
import {RecordsService} from '../src/records/records.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {MediaService} from '../src/media/media.service';
import {REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_GATE_VALUE,REGIONAL_STAFF_READ_RELEASE,writeRegionalStaffCalendarAuthority} from '../src/competition-contexts/regional-staff-active-read';
import {REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_HOLD_GATE_VALUE} from '../src/competition-contexts/regional-staff-activation-hold';
import {regionalStaffPolicyDigest} from '../src/common/regional-staff-activation';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';

jest.setTimeout(30000);
const suite=process.env.USD_REGIONAL_STAFF_ACTIVE_READ_TEST==='1'?describe:describe.skip;
suite('active regional calendar read actual HTTP / auth / PG18',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService,deletion:AdminDeletionService;
 const admin='active-read-admin',admin2='active-read-admin2',partner='active-read-partner',judge='active-read-judge',outsider='active-read-outsider';
 const stage='active-read-stage-by',otherStage='active-read-stage-by-other',foreign='active-read-stage-ru',intStage='active-read-stage-int',misHost='active-read-stage-by-host',draftStage='active-read-stage-by-draft';
 const partnerRev=randomUUID(),judgeRev=randomUUID(),outsiderRev=randomUUID(),password='Fixture-password-2027!',release='c'.repeat(40),tokens:Record<string,string>={};
 const originalCwd=process.cwd();let metadataDir:string|undefined;
 const gateKeys=[REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_STAFF_HOLD_GATE] as const,oldEnv=Object.fromEntries(gateKeys.map(k=>[k,process.env[k]]));
 const path=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/calendar-authority`;
 const holdPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/activation-hold`;
 const calendarPath='/competition-contexts/regional-staff/read/calendar';
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=admin)=>r.set('Authorization','Bearer '+tokens[id]);
 const login=async(id:string)=>{const result=await req().post('/auth/login').send({email:id+'@example.invalid',password}).expect(201);tokens[id]=result.body.accessToken;return result.body;};
 const read=(id:string)=>auth(req().get(calendarPath),id);
 const hold=async(id:string,role:'PARTNER'|'JUDGE',stageId:string|null,rev:string)=>auth(req().post(holdPath(id))).send({kind:'PREPARED_HOLD',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,role,countryCode:'BY',seriesCode:'USD_BY',stageId,draftRevision:rev,policyDigest:regionalStaffPolicyDigest(role,stageId)}).expect(200);
 const prepareInput=async(id:string)=>{const {body}=await auth(req().get(path(id))).expect(200);expect(body.status).toBe('NONE');expect(body.preparation).not.toBeNull();const {holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}=body.preparation;return {kind:'ACTIVE_READ_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest};};
 const revokeInput=(row:any)=>({kind:'REVOKED_READ_ONLY',operationId:randomUUID(),expectedGeneration:1,previousOperationId:row.operationId,previousReceiptDigest:row.receiptDigest,holdOperationId:row.holdOperationId,holdReceiptDigest:row.holdReceiptDigest,draftRevision:row.draftRevision,readPolicyDigest:row.readPolicyDigest});
 const mark=async(id:string)=>(await db.$queryRaw<{marker:string|null}[]>`SELECT "regionalReadAuthorityRevision"::text AS marker FROM "User" WHERE id=${id}`)[0].marker;
 const count=async(id:string)=>(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "RegionalStaffReadAuthority" WHERE "userId"=${id}`)[0].count;
 const adminRequest={user:{sub:admin2,role:'ADMIN',sportAuthorityMode:'LEGACY_RU'},ip:'isolated-calendar-authority-fixture'} as AuthenticatedRequest;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_regional_staff_active_read'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;
  if(server.database!=='usd_regional_staff_active_read'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.country.count({where:{code:'BY'}})||(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "RegionalStaffReadAuthority"`)[0].count)throw Error('Verified dedicated empty PostgreSQL 18 database required');
  metadataDir=mkdtempSync(join(tmpdir(),'usd-read-authority-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));process.chdir(metadataDir);
  process.env[REGIONAL_STAFF_READ_GATE]=REGIONAL_STAFF_READ_GATE_VALUE;process.env[REGIONAL_STAFF_READ_RELEASE]=release;process.env[REGIONAL_STAFF_HOLD_GATE]=REGIONAL_STAFF_HOLD_GATE_VALUE;
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});
  for(const [id,seriesCode,year] of [['active-read-season-by','USD_BY',2091],['active-read-season-ru','RU',2092],['active-read-season-int','INT',2093]] as const)await db.season.create({data:{id,seriesCode,year,name:id,isActive:true,status:'ACTIVE'}});
  for(const [id,seasonId,n,status,hostCountryCode] of [[stage,'active-read-season-by',1,'PUBLISHED','BY'],[otherStage,'active-read-season-by',2,'COMPLETED','BY'],[foreign,'active-read-season-ru',1,'PUBLISHED','RU'],[intStage,'active-read-season-int',1,'PUBLISHED','BY'],[misHost,'active-read-season-by',3,'PUBLISHED','RU'],[draftStage,'active-read-season-by',4,'DRAFT','BY']] as const)
   await db.stage.create({data:{id,seasonId,stageNumber:n,name:id,date:new Date(`2091-02-0${n}T12:00:00Z`),status,hostCountryCode}});
  const passwordHash=await bcrypt.hash(password,4);for(const id of [admin,admin2,partner,judge,outsider])await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:[admin,admin2].includes(id)?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date()}});
  await db.role.create({data:{id:'active-read-legacy-role',key:'active-read-legacy-role',name:'Synthetic global role',permissions:{all:['*']}}});
  await db.regionalStaffAssignmentDraft.create({data:{userId:partner,role:'PARTNER',countryCode:'BY',seriesCode:'USD_BY',stageId:null,revision:partnerRev}});
  await db.regionalStaffAssignmentDraft.create({data:{userId:judge,role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:stage,revision:judgeRev}});
  await db.regionalStaffAssignmentDraft.create({data:{userId:outsider,role:'PARTNER',countryCode:'BY',seriesCode:'USD_BY',stageId:null,revision:outsiderRev}});
  jwt=new JwtService({secret:'disposable-regional-active-read-fixture'});
  const authService=new AuthService(db,jwt,{} as never),never=()=>{throw Error('unauthorized handler was invoked');};
  deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));
  const mod=await Test.createTestingModule({controllers:[RegionalStaffActiveReadController,RegionalStaffActivationHoldController,AuthController,CompetitionContextsController,EntryFeeAdminController,ResultsController],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService},{provide:CompetitionContextsService,useValue:{adminCatalog:never}},{provide:EntryFeeAdminService,useValue:{countries:never}},{provide:ResultsService,useValue:{findByStageAdmin:never,create:never}},{provide:ResultDeletionService,useValue:{}},{provide:BassRaceTextImportService,useValue:{preview:never}}]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();
  for(const id of [admin,admin2,partner,judge,outsider])await login(id);
 });
 afterAll(async()=>{for(const k of gateKeys){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k];}if(app)await app.close();else if(db)await db.$disconnect();process.chdir(originalCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});});
 let first:any,firstInput:Awaited<ReturnType<typeof prepareInput>>,second:any;
 it('requires explicit release pin + ADMIN and exact HOLD; nothing enabled automatically',async()=>{
  await read(outsider).expect(403);await read(partner).expect(403);await auth(req().get(path(partner)),outsider).expect(403);
  await hold(partner,'PARTNER',null,partnerRev);firstInput=await prepareInput(partner);
  const old=process.env[REGIONAL_STAFF_READ_RELEASE];process.env[REGIONAL_STAFF_READ_RELEASE]='d'.repeat(40);try{expect((await auth(req().post(path(partner))).send(firstInput).expect(503)).body.code).toBe('REGIONAL_STAFF_ACTIVE_READ_DISABLED');expect((await auth(req().get(path(partner))).expect(200)).body).toMatchObject({status:'NONE',releaseEnabled:false,preparation:null});}finally{process.env[REGIONAL_STAFF_READ_RELEASE]=old;}
  await auth(req().post(path(partner))).send({...firstInput,holdReceiptDigest:'f'.repeat(64)}).expect(409);expect(await count(partner)).toBe(0);expect(await mark(partner)).toBeNull();await auth(req().get('/auth/me'),partner).expect(200);
 });
 it('injected audit failure rolls back actual session revocation, ledger append and SCOPED mode/marker',async()=>{
  await hold(outsider,'PARTNER',null,outsiderRev);const input=await prepareInput(outsider),before=await db.refreshSession.findMany({where:{userId:outsider},orderBy:{id:'asc'}});
  await db.$executeRawUnsafe(`CREATE FUNCTION fixture_regional_read_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='REGIONAL_STAFF_READ_AUTHORITY_ACTIVATED' AND NEW."entityId"='active-read-outsider' THEN RAISE EXCEPTION 'fixture audit rejection'; END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe('CREATE TRIGGER fixture_regional_read_fail BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_regional_read_fail()');
  try{await auth(req().post(path(outsider))).send(input).expect(500);expect(await count(outsider)).toBe(0);expect(await mark(outsider)).toBeNull();expect((await db.user.findUniqueOrThrow({where:{id:outsider}})).sportAuthorityMode).toBe('LEGACY_RU');expect(await db.refreshSession.findMany({where:{userId:outsider},orderBy:{id:'asc'}})).toEqual(before);await auth(req().get('/auth/me'),outsider).expect(200);await read(outsider).expect(403);}finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_regional_read_fail ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_regional_read_fail()');}
 });
 it('real activation revokes old token; fresh SCOPED login retains self-service and only exact national calendar read',async()=>{
  first=(await auth(req().post(path(partner))).send(firstInput).expect(200)).body;expect(first).toMatchObject({status:'ACTIVE_READ_ONLY',generation:1,revokedSessionCount:1,writeAuthorized:false,globalAuthority:false});expect(await mark(partner)).toBe(first.operationId);expect((await auth(req().get(path(partner))).expect(200)).body.currentReadAuthority).toBe('ELIGIBLE');
  expect(await db.userSeriesRoleGrant.count()).toBe(0);expect(await db.userStageRoleGrant.count()).toBe(0);expect(await db.role.count({where:{key:{startsWith:'usd-regional-staff'}}})).toBe(0);
  await auth(req().get('/auth/me'),partner).expect(401);
  const logged=await login(partner);expect(logged.user).toMatchObject({role:'PARTICIPANT',sportAuthorityMode:'SCOPED',customRoleId:null});expect((await auth(req().get('/auth/me'),partner).expect(200)).body).toMatchObject({sub:partner,role:'PARTICIPANT',sportAuthorityMode:'SCOPED'});
  const cal=(await read(partner).expect(200)).body;expect(cal).toMatchObject({capability:'NATIONAL_CALENDAR_READ_ONLY_V1',role:'PARTNER',countryCode:'BY',seriesCode:'USD_BY',stageId:null,readAuthorized:true,writeAuthorized:false,globalAuthority:false});expect(cal.stages.map((s:any)=>s.id)).toEqual([stage,otherStage]);expect(cal.stages[0]).not.toHaveProperty('registrations');
  await auth(req().get(calendarPath+'?countryCode=RU'),partner).expect(400);await auth(req().get('/auth/admin/users'),partner).expect(403);await auth(req().get('/competition-contexts/admin/catalog'),partner).expect(403);await auth(req().get('/entry-fees/admin/countries'),partner).expect(403);await auth(req().get('/results/admin/stage/'+intStage+'?scope=INT'),partner).expect(403);await auth(req().post('/results'),partner).send({}).expect(403);
  const replay=(await auth(req().post(path(partner))).send(firstInput).expect(200)).body;expect(replay).toMatchObject({replayed:true,currentReadAuthority:'NOT_EVALUATED'});await read(partner).expect(200);expect(await count(partner)).toBe(1);
  await auth(req().patch('/auth/admin/users/'+partner+'/role')).send({role:'ADMIN'}).expect(409);await auth(req().patch('/auth/admin/users/'+partner+'/custom-role')).send({customRoleId:'active-read-legacy-role'}).expect(409);await read(partner).expect(200);
 });
 it('actual login waiting on User activation locks gets fresh SCOPED family; stage-only judge reads one exact stage',async()=>{
  await hold(judge,'JUDGE',stage,judgeRev);const input=await prepareInput(judge),oldJudge=tokens[judge];
  const actorToken=jwt.verify<{sub:string;fid:string;exp:number}>(tokens[admin]);const credential={user:{sub:actorToken.sub,role:'ADMIN' as const,sportAuthorityMode:'LEGACY_RU' as const},authenticatedSessionFamilyId:actorToken.fid,authenticatedAccessExpiresAt:actorToken.exp*1000};
  let entered!:()=>void,releaseTx!:()=>void;const enteredPromise=new Promise<void>(r=>entered=r),releasePromise=new Promise<void>(r=>releaseTx=r);
  const txPromise=db.$transaction(async tx=>{const enlisted={$transaction:async (run:(client:typeof tx)=>Promise<unknown>)=>run(tx)} as unknown as Pick<PrismaService,'$transaction'>;second=await writeRegionalStaffCalendarAuthority(enlisted,credential,judge,input);entered();await releasePromise;},{isolationLevel:'ReadCommitted',timeout:15000});
  await enteredPromise;const loginWait=login(judge);try{const deadline=Date.now()+2500;let waiting=false;while(Date.now()<deadline){const [row]=await db.$queryRaw<{waiting:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%FOR SHARE%') AS waiting`;if(row.waiting){waiting=true;break;}await new Promise(r=>setTimeout(r,25));}expect(waiting).toBe(true);}finally{releaseTx();await txPromise;}
  expect((await loginWait).user).toMatchObject({role:'PARTICIPANT',sportAuthorityMode:'SCOPED'});await req().get(calendarPath).set('Authorization','Bearer '+oldJudge).expect(401);
  const cal=(await read(judge).expect(200)).body;expect(cal).toMatchObject({role:'JUDGE',stageId:stage});expect(cal.stages.map((s:any)=>s.id)).toEqual([stage]);await auth(req().get('/auth/me'),judge).expect(200);
  // Terminal revocation invalidates fresh active session and leaves SCOPED.
  const revoke=revokeInput(second);const originalPin=process.env[REGIONAL_STAFF_READ_RELEASE];process.env[REGIONAL_STAFF_READ_RELEASE]='d'.repeat(40);try{await read(judge).expect(503);expect((await auth(req().get(path(judge))).expect(200)).body).toMatchObject({currentReadAuthority:'DISABLED',releaseEnabled:false});const receipt=(await auth(req().post(path(judge))).send(revoke).expect(200)).body;expect(receipt).toMatchObject({status:'REVOKED_READ_ONLY',generation:2,revokedSessionCount:1,releaseEnabled:false});expect((await auth(req().get(path(judge))).expect(200)).body.currentReadAuthority).toBe('REVOKED');expect(await mark(judge)).toBeNull();await read(judge).expect(401);}finally{process.env[REGIONAL_STAFF_READ_RELEASE]=originalPin;}expect((await login(judge)).user.sportAuthorityMode).toBe('SCOPED');await auth(req().get('/auth/me'),judge).expect(200);await read(judge).expect(403);await auth(req().post(path(judge))).send(input).expect(409);
 });
 it('legacy account status change cannot revive marker; old API and raw restore denied, terminal revoke still possible',async()=>{
  await auth(req().patch('/auth/admin/users/'+partner+'/active')).send({active:false}).expect(200);expect(await mark(partner)).toBeNull();await read(partner).expect(401);await auth(req().patch('/auth/admin/users/'+partner+'/active')).send({active:true}).expect(200);await login(partner);await read(partner).expect(403);await auth(req().get('/auth/me'),partner).expect(200);expect((await auth(req().get(path(partner))).expect(200)).body.currentReadAuthority).toBe('STALE');
  await expect(db.$executeRaw`UPDATE "User" SET "regionalReadAuthorityRevision"=${first.operationId}::uuid WHERE id=${partner}`).rejects.toThrow();
  // Synthetic direct mode downgrade/re-upgrade cannot reuse the old ledger's
  // one-shot activation marker in a later transaction.
  await expect(db.$executeRaw`UPDATE "User" SET "sportAuthorityMode"='LEGACY_RU' WHERE id=${partner}`).rejects.toThrow();
  await expect(db.$executeRaw`UPDATE "User" SET "customRoleId"='active-read-legacy-role' WHERE id=${partner}`).rejects.toThrow();
  await expect(db.$executeRaw`UPDATE "User" SET "sportAuthorityMode"='SCOPED',"regionalReadAuthorityRevision"=${first.operationId}::uuid WHERE id=${partner}`).rejects.toThrow();
  expect(await mark(partner)).toBeNull();
  const receipt=(await auth(req().post(path(partner))).send(revokeInput(first)).expect(200)).body;expect(receipt.status).toBe('REVOKED_READ_ONLY');expect((await db.user.findUniqueOrThrow({where:{id:partner}})).sportAuthorityMode).toBe('SCOPED');await read(partner).expect(401);
 });
 it('new deletion receipt fingerprint and distinct marker protect against previous-image erasure',async()=>{
  // Old 4S marker would permit HOLD erasure but not this newer authority ledger.
  await expect(db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('usd.regional_staff_hold_erase_user',${judge},true)`;await tx.auditLog.deleteMany({where:{entityId:judge}});await tx.user.delete({where:{id:judge}});})).rejects.toThrow();expect(await count(judge)).toBe(2);
  const preview=await deletion.preview('user',judge,adminRequest);expect(preview.counts.regionalStaffReadAuthorityReceipts).toBe(2);await deletion.remove('user',judge,{confirmation:preview.label,fingerprint:preview.fingerprint},adminRequest);expect(await count(judge)).toBe(0);
  const actor=await deletion.preview('user',admin,adminRequest);expect(actor.counts.regionalStaffReadAuthorityActs).toBe(2);await deletion.remove('user',admin,{confirmation:actor.label,fingerprint:actor.fingerprint},adminRequest);const rows=await db.$queryRaw<{actorId:string|null}[]>`SELECT "actorId" FROM "RegionalStaffReadAuthority" WHERE "userId"=${partner}`;expect(rows.length).toBe(2);expect(rows.every(r=>r.actorId===null)).toBe(true);
 });
});
