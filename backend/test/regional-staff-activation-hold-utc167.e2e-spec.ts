import {randomUUID,createHash} from 'node:crypto';
import {Client} from 'pg';
import {assertExactUtc167History} from './fixtures/assert-utc167-history.mjs';
import {jest} from '@jest/globals';
import {INestApplication,ValidationPipe} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {JwtService} from '@nestjs/jwt';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {PrismaService} from '../src/prisma/prisma.service';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {RegionalStaffActivationHoldController} from '../src/competition-contexts/regional-staff-activation-hold.controller';
import {REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_HOLD_GATE_VALUE,writeRegionalStaffActivationHold} from '../src/competition-contexts/regional-staff-activation-hold';
import {regionalStaffPolicyDigest} from '../src/common/regional-staff-activation';
import {AdminDeletionService} from '../src/admin-deletion/admin-deletion.service';
import {RecordsService} from '../src/records/records.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {MediaService} from '../src/media/media.service';
import {lockLegacyAuthority} from '../src/auth/legacy-authority-lock';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';
jest.setTimeout(30000);
const suite=process.env.USD_UTC167_HOLD_NATIVE_TEST==='1'?describe:describe.skip;
suite('exact167 UTC physical regional hold receipt and actual HTTP' ,()=>{
 let db:PrismaService,app:INestApplication,deletion:AdminDeletionService;
 const admin='hold-admin',admin2='hold-admin2',target='hold-target',other='hold-other',delegate='hold-delegate',raceTarget='hold-race';
 const stage='hold-stage-by',stageInt='hold-stage-int',rev=randomUUID(),otherRev=randomUUID(),raceRev=randomUUID();
 const gateBefore=process.env[REGIONAL_STAFF_HOLD_GATE];
 const tokens:Record<string,string>={};
 const adminRequest={user:{sub:admin2,role:'ADMIN',sportAuthorityMode:'LEGACY_RU'},ip:'isolated-hold-fixture'} as AuthenticatedRequest;
 const path=(id=target)=>`/competition-contexts/admin/regional-staff/users/${id}/activation-hold`;
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=admin)=>r.set('Authorization',tokens[id]);
 const read=(id=target,actor=admin)=>auth(req().get(path(id)),actor);
 const write=(body:unknown,id=target,actor=admin)=>auth(req().post(path(id)),actor).send(body as object);
 const input=(revision=rev,overrides:Record<string,unknown>={})=>({kind:'PREPARED_HOLD',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:stage,draftRevision:revision,policyDigest:regionalStaffPolicyDigest('JUDGE',stage),...overrides});
 const rawHash=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
 const physicalReceipt=async(r:{operationId:string;receiptDigest:string;createdAt:string},sentAt:number,receivedAt:number)=>{
  const raw=new Client({connectionString:process.env.DATABASE_URL!});await raw.connect();try{
   const actual=(await raw.query(`SELECT h.*,to_char(h."createdAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "physicalUtc" FROM "RegionalStaffActivationHold" h WHERE h."operationId"=$1::uuid`,[r.operationId])).rows;
   expect(actual).toHaveLength(1);const h=actual[0],scope=[h.role,h.countryCode,h.seriesCode,h.stageId,h.draftRevision,h.policyDigest];
   expect(h.physicalUtc).toBe(r.createdAt);expect(Date.parse(h.physicalUtc)).toBeGreaterThanOrEqual(sentAt);expect(Date.parse(h.physicalUtc)).toBeLessThanOrEqual(receivedAt);
   expect(h.requestDigest).toBe(rawHash(['usd-regional-staff-hold-request',1,h.actorId,h.userId,h.kind,h.operationId,h.generation-1,h.previousOperationId,h.previousReceiptDigest,scope]));
   expect(h.receiptDigest).toBe(rawHash(['usd-regional-staff-hold-receipt',1,h.userId,h.kind,h.operationId,h.generation,h.previousOperationId,h.previousReceiptDigest,scope,h.requestDigest,h.sessionObservationDigest,h.observedSessionCount,h.observedFamilyCount,h.physicalUtc]));
   expect(h.receiptDigest).toBe(r.receiptDigest);
   const audit=(await raw.query(`SELECT metadata->>'receiptDigest' AS receipt FROM "AuditLog" WHERE action=$1 AND "entityId"=$2 AND metadata->>'operationId'=$3`,[h.kind==='PREPARED_HOLD'?'REGIONAL_STAFF_ACTIVATION_HOLD_PREPARED':'REGIONAL_STAFF_ACTIVATION_HOLD_CANCELLED',h.userId,h.operationId])).rows;
   expect(audit).toEqual([{receipt:r.receiptDigest}]);
  }finally{await raw.end();}
 };
 const count=async(id=target)=>(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "RegionalStaffActivationHold" WHERE "userId"=${id}`)[0].count;
 const snapshot=async(id=target)=>({user:await db.user.findUniqueOrThrow({where:{id},select:{id:true,role:true,sportAuthorityMode:true,customRoleId:true,isActive:true,updatedAt:true}}),sessions:await db.refreshSession.findMany({where:{userId:id},orderBy:{id:'asc'}}),series:await db.userSeriesRoleGrant.findMany({where:{userId:id}}),stages:await db.userStageRoleGrant.findMany({where:{userId:id}}),roles:await db.role.findMany({orderBy:{id:'asc'}})});
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_regional_staff_hold_utc167'||url.port!=='45044'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  const raw=new Client({connectionString:process.env.DATABASE_URL!});await raw.connect();try{await assertExactUtc167History(raw);const [row]=(await raw.query("SELECT current_setting('TimeZone') AS zone")).rows;expect(row.zone).toBe(process.env.USD_UTC167_SERVER_ZONE);expect(['UTC','CET','Europe/Paris']).toContain(row.zone);}finally{await raw.end();}
  db=new PrismaService();deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;
  if(server.database!=='usd_regional_staff_hold_utc167'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.regionalStaffAssignmentDraft.count()||await db.country.count({where:{code:'BY'}})||(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "RegionalStaffActivationHold"`)[0].count)throw Error('Verified dedicated empty PostgreSQL 18 database required');
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',isEnabled:true}});
  await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});
  for(const [id,seriesCode,year] of [['hold-by-season','USD_BY',2091],['hold-int-season','INT',2092]] as const)await db.season.create({data:{id,seriesCode,year,name:id,isActive:true,status:'ACTIVE'}});
  await db.stage.create({data:{id:stage,seasonId:'hold-by-season',name:stage,stageNumber:1,date:new Date('2091-02-01'),status:'PUBLISHED',hostCountryCode:'BY'}});
  await db.stage.create({data:{id:stageInt,seasonId:'hold-int-season',name:stageInt,stageNumber:1,date:new Date('2092-02-01'),status:'PUBLISHED',hostCountryCode:'BY'}});
  const mod=await Test.createTestingModule({controllers:[RegionalStaffActivationHoldController],providers:[{provide:PrismaService,useValue:db}]}).compile();
  app=mod.createNestApplication();const jwt=new JwtService({secret:'disposable-regional-hold-fixture'}),reflector=mod.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();
  const legacy=await db.role.create({data:{key:'hold-legacy',name:'Legacy custom role',permissions:{competitioncontexts:['*']}}});
  for(const id of [admin,admin2,target,other,delegate,raceTarget]){
   await db.user.create({data:{id,email:id+'@example.invalid',passwordHash:'fixture',role:[admin,admin2].includes(id)?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date(),customRoleId:id===delegate?legacy.id:null}});
   const fid='family-'+id;await db.refreshSession.create({data:{userId:id,familyId:fid,tokenHash:'fixture-'+id,expiresAt:new Date(Date.now()+900000)}});
   tokens[id]='Bearer '+jwt.sign({sub:id,fid},{issuer:process.env.JWT_ISSUER??'usd-2.0-api',audience:process.env.JWT_AUDIENCE??'usd-2.0-client',expiresIn:'15m'});
  }
  for(const [userId,revision] of [[target,rev],[other,otherRev],[raceTarget,raceRev]])await db.regionalStaffAssignmentDraft.create({data:{userId,role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:stage,revision}});
 });
 afterAll(async()=>{if(gateBefore===undefined)delete process.env[REGIONAL_STAFF_HOLD_GATE];else process.env[REGIONAL_STAFF_HOLD_GATE]=gateBefore;if(app)await app.close();else if(db)await db.$disconnect();});
 it('gate off by default, denies non-admin / LAN / inactive or revoked actor and scope mismatch',async()=>{
  delete process.env[REGIONAL_STAFF_HOLD_GATE];expect((await read().expect(503)).body.code).toBe('REGIONAL_STAFF_DURABLE_HOLD_DISABLED');await write(input()).expect(503);
  process.env[REGIONAL_STAFF_HOLD_GATE]=REGIONAL_STAFF_HOLD_GATE_VALUE;
  await req().get(path()).expect(401);await read(target,delegate).expect(403);await write(input(),target,delegate).expect(403);await read(admin).expect(403);await read('missing').expect(404);await read().expect('Cache-Control','no-store').expect(200,{status:'NONE',preparationCandidate:{role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:stage,draftRevision:rev,policyDigest:regionalStaffPolicyDigest('JUDGE',stage)},activationAuthorized:false,readAuthorized:false,writeAuthorized:false,sessionRevocationPerformed:false});
  await write(input(rev,{draftRevision:randomUUID()})).expect(409);
  await db.season.update({where:{id:'hold-by-season'},data:{status:'ARCHIVED',isActive:false}});await write(input()).expect(409);await db.season.update({where:{id:'hold-by-season'},data:{status:'ACTIVE',isActive:true}});
  await db.stage.update({where:{id:stage},data:{hostCountryCode:'RU'}});await write(input()).expect(409);await db.stage.update({where:{id:stage},data:{hostCountryCode:'BY'}});await write(input(rev,{stageId:stageInt,policyDigest:regionalStaffPolicyDigest('JUDGE',stageInt)})).expect(409);await write(input(rev,{kind:'ACTIVE'})).expect(400);
  const old=process.env.USD_VENUE_LAN_MODE;process.env.USD_VENUE_LAN_MODE='true';try{await write(input()).expect(403);}finally{if(old===undefined)delete process.env.USD_VENUE_LAN_MODE;else process.env.USD_VENUE_LAN_MODE=old;}
  await db.user.update({where:{id:admin},data:{isActive:false}});try{await write(input()).expect(401);}finally{await db.user.update({where:{id:admin},data:{isActive:true}});}
  expect(await count()).toBe(0);
 });
 let prepared:any,requestBody:ReturnType<typeof input>;
 it('competing preparations append exactly one generation/audit; exact retry, no role or session mutation',async()=>{
  const before=await snapshot(),bodies=[input(),input()],sentAt=Date.now();const responses=await Promise.all(bodies.map(b=>write(b)));const receivedAt=Date.now();expect(responses.map(r=>r.status).sort((a,b)=>a-b)).toEqual([200,409]);const i=responses.findIndex(r=>r.status===200);prepared=responses[i].body;requestBody=bodies[i];await physicalReceipt(prepared,sentAt,receivedAt);
  expect(prepared).toMatchObject({status:'PREPARED_HOLD',generation:1,observedSessionCount:1,observedFamilyCount:1,activationAuthorized:false,readAuthorized:false,writeAuthorized:false,sessionRevocationPerformed:false,replayed:false});
  expect((await write(requestBody).expect(200)).body).toEqual({...prepared,replayed:true});await write(requestBody,target,admin2).expect(409);expect((await read().expect(200)).body).toEqual(prepared);
  expect(await count()).toBe(1);expect(await db.auditLog.count({where:{entityId:target,action:'REGIONAL_STAFF_ACTIVATION_HOLD_PREPARED'}})).toBe(1);expect(await snapshot()).toEqual(before);
  await expect(db.$executeRaw`UPDATE "RegionalStaffActivationHold" SET "generation"=2 WHERE "operationId"=${prepared.operationId}::uuid`).rejects.toThrow();
  await expect(db.$executeRaw`DELETE FROM "RegionalStaffActivationHold" WHERE "operationId"=${prepared.operationId}::uuid`).rejects.toThrow();
  await expect(db.$executeRaw`TRUNCATE TABLE "RegionalStaffActivationHold"`).rejects.toThrow(/cannot be truncated/);
  expect(await count()).toBe(1);expect((await read().expect(200)).body).toEqual(prepared);
  await expect(db.$executeRaw`INSERT INTO "RegionalStaffActivationHold" SELECT ${randomUUID()}::uuid,"userId","actorId",3,'CANCELLED_HOLD'::"RegionalStaffActivationHoldKind","operationId","receiptDigest","role","countryCode","seriesCode","stageId","draftRevision","policyDigest","requestDigest","sessionObservationDigest","observedSessionCount","observedFamilyCount","receiptDigest","createdAt" FROM "RegionalStaffActivationHold" WHERE "operationId"=${prepared.operationId}::uuid`).rejects.toThrow();
 });
 it('independently detects session/draft drift, cancels even after draft removal; superseded retry denied',async()=>{
  await db.refreshSession.create({data:{userId:target,familyId:'another-family',tokenHash:'another-hold-fixture',expiresAt:new Date(Date.now()+900000)}});
  expect((await read().expect(200)).body.status).toBe('STALE_HOLD');await write(requestBody).expect(409);
  // Terminal cancellation must not scan or depend on an oversized current inventory.
  await db.refreshSession.createMany({data:Array.from({length:1001},(_,i)=>({userId:target,familyId:'overflow-family-'+i,tokenHash:'overflow-hold-fixture-'+i,expiresAt:new Date(Date.now()+900000)}))});
  await db.regionalStaffAssignmentDraft.delete({where:{userId:target}});await db.user.update({where:{id:target},data:{isActive:false}});
  const before=await snapshot();const cancel=input(rev,{kind:'CANCELLED_HOLD',expectedGeneration:1,previousOperationId:prepared.operationId,previousReceiptDigest:prepared.receiptDigest});
  await write({...cancel,previousReceiptDigest:'a'.repeat(64)}).expect(409);
  const sentAt=Date.now(),cancelled=(await write(cancel,target,admin2).expect(200)).body;await physicalReceipt(cancelled,sentAt,Date.now());expect(cancelled).toMatchObject({status:'CANCELLED_HOLD',generation:2,activationAuthorized:false,sessionRevocationPerformed:false,sessionObservationDigest:prepared.sessionObservationDigest,observedSessionCount:prepared.observedSessionCount});
  expect((await write(cancel,target,admin2).expect(200)).body).toEqual({...cancelled,replayed:true});await write(requestBody).expect(409);expect(await count()).toBe(2);expect(await snapshot()).toEqual(before);
 });
 it('atomic audit failure rollback, privacy erasure actor-null and target cascade',async()=>{
  await db.$executeRawUnsafe(`CREATE FUNCTION fixture_regional_hold_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='REGIONAL_STAFF_ACTIVATION_HOLD_PREPARED' AND NEW."entityId"='hold-other' THEN RAISE EXCEPTION 'fixture audit rejection'; END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe('CREATE TRIGGER fixture_regional_hold_fail BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_regional_hold_fail()');
  const body=input(otherRev),before=await snapshot(other);try{await write(body,other).expect(500);expect(await count(other)).toBe(0);expect(await snapshot(other)).toEqual(before);}finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_regional_hold_fail ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_regional_hold_fail()');}
  const stalePreview=await deletion.preview('user',other,adminRequest);expect(stalePreview.counts.regionalStaffActivationHolds).toBe(0);
  await write(body,other).expect(200);expect(await count(other)).toBe(1);
  await expect(deletion.remove('user',other,{confirmation:stalePreview.label,fingerprint:stalePreview.fingerprint},adminRequest)).rejects.toMatchObject({status:409});
  // Old rollback image/direct delete cannot silently unlink actor receipts.
  await expect(db.$transaction(async tx=>{await tx.auditLog.deleteMany({where:{userId:admin}});await tx.user.delete({where:{id:admin}});})).rejects.toThrow();
  const actorPreview=await deletion.preview('user',admin,adminRequest);expect(actorPreview.counts.regionalStaffActivationActs).toBeGreaterThan(0);
  await deletion.remove('user',admin,{confirmation:actorPreview.label,fingerprint:actorPreview.fingerprint},adminRequest);
  const [actor]=await db.$queryRaw<{actorId:string|null}[]>`SELECT "actorId" FROM "RegionalStaffActivationHold" WHERE "userId"=${other}`;expect(actor.actorId).toBeNull();
  expect((await read(other,admin2).expect(200)).body.status).toBe('PREPARED_HOLD');
  // Old rollback image/direct delete cannot silently cascade target receipts.
  await expect(db.$transaction(async tx=>{await tx.auditLog.deleteMany({where:{entityId:other}});await tx.user.delete({where:{id:other}});})).rejects.toThrow();
  const targetPreview=await deletion.preview('user',other,adminRequest);expect(targetPreview.counts.regionalStaffActivationHolds).toBe(1);
  await deletion.remove('user',other,{confirmation:targetPreview.label,fingerprint:targetPreview.fingerprint},adminRequest);expect(await count(other)).toBe(0);expect(await db.auditLog.count({where:{entityId:other,action:{startsWith:'REGIONAL_STAFF_ACTIVATION_HOLD_'}}})).toBe(0);
 });
 it('fresh authority-gate deletion check refuses a hold committed after its outer snapshot',async()=>{
  const preview=await deletion.preview('user',raceTarget,adminRequest);expect(preview.counts.regionalStaffActivationHolds).toBe(0);
  let entered!:()=>void,release!:()=>void;const enteredPromise=new Promise<void>(r=>entered=r),releasePromise=new Promise<void>(r=>release=r);
  const holder=db.$transaction(async tx=>{
   await lockLegacyAuthority(tx);
   // Reuse the already-held transaction to construct the genuine new hold.
   const enlisted={$transaction:async (run:(client:typeof tx)=>Promise<unknown>)=>run(tx)} as unknown as Pick<PrismaService,'$transaction'>;
   await writeRegionalStaffActivationHold(enlisted,adminRequest.user,raceTarget,input(raceRev));entered();await releasePromise;
  },{isolationLevel:'ReadCommitted',timeout:15000});
  await enteredPromise;
  const removal=deletion.remove('user',raceTarget,{confirmation:preview.label,fingerprint:preview.fingerprint},adminRequest).then(ok=>({ok}),error=>({error}));
  try{const deadline=Date.now()+3000;let waiting=false;while(Date.now()<deadline){const [row]=await db.$queryRaw<{waiting:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%USD_LEGACY_AUTHORITY_V1%') AS waiting`;if(row.waiting){waiting=true;break;}await new Promise(r=>setTimeout(r,25));}expect(waiting).toBe(true);}finally{release();await holder;}
  expect(await removal).toMatchObject({error:{status:409}});expect(await count(raceTarget)).toBe(1);expect(await db.user.findUnique({where:{id:raceTarget}})).not.toBeNull();
 });
});
