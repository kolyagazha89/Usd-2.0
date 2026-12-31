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
import {CountryPartnerStagesController} from '../src/competition-contexts/country-partner-stages.controller';
import {COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_GATE_VALUE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA} from '../src/competition-contexts/country-partner-admin-authority';
import {PartnerEventDraftController} from '../src/competition-contexts/partner-event-draft.controller';
import {CompetitionContextsController} from '../src/competition-contexts/competition-contexts.controller';
import {CompetitionContextsService} from '../src/competition-contexts/competition-contexts.service';
import {EntryFeeAdminController} from '../src/entry-fees/entry-fee-admin.controller';
import {EntryFeeAdminService} from '../src/entry-fees/entry-fee-admin.service';
import {ResultsController} from '../src/results/results.controller';
import {ResultsService} from '../src/results/results.service';
import {ResultDeletionService} from '../src/results/result-deletion.service';
import {BassRaceTextImportService} from '../src/results/bassrace-text-import.service';
import {AdminDeletionService} from '../src/admin-deletion/admin-deletion.service';
import {AdminDeletionController} from '../src/admin-deletion/admin-deletion.controller';
import {RecordsService} from '../src/records/records.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {MediaService} from '../src/media/media.service';
import {REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_GATE_VALUE,REGIONAL_STAFF_READ_RELEASE} from '../src/competition-contexts/regional-staff-active-read';
import {REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_HOLD_GATE_VALUE} from '../src/competition-contexts/regional-staff-activation-hold';
import {regionalStaffPolicyDigest} from '../src/common/regional-staff-activation';
import {PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_GATE_VALUE,PARTNER_EVENT_DRAFT_RELEASE_SHA} from '../src/competition-contexts/partner-event-draft';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';

jest.setTimeout(30000);
const suite=process.env.USD_COUNTRY_PARTNER_ADMIN_TEST==='1'?describe:describe.skip;
suite('direct country-partner admin capability actual HTTP / auth / PG18',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService,deletion:AdminDeletionService;
 const admin='proposal-admin',admin2='proposal-admin2',a='proposal-partner-a',b='proposal-partner-b',judge='proposal-judge',outsider='proposal-outsider',kz='proposal-partner-kz';
 const season='proposal-season-by',foreign='proposal-season-kz',intSeason='proposal-season-int',stage='proposal-stage-by';
 const revA=randomUUID(),revB=randomUUID(),revJudge=randomUUID(),revKz=randomUUID(),password='Fixture-password-2027!',release='e'.repeat(40),tokens:Record<string,string>={};
 const previousCwd=process.cwd();let metadataDir:string|undefined;
 const gateKeys=[REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_STAFF_HOLD_GATE,PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_RELEASE_SHA,COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA,'USD_FOREIGN_SEASON_DRAFT_RELEASE'] as const,oldEnv=Object.fromEntries(gateKeys.map(k=>[k,process.env[k]]));
 const path=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/national-stage-admin-authority`,calendarPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/calendar-authority`,holdPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/activation-hold`,proposals='/competition-contexts/partner/event-drafts',stages='/competition-contexts/partner/stages';
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=admin)=>r.set('Authorization','Bearer '+tokens[id]);
 const login=async(id:string)=>{const response=await req().post('/auth/login').send({email:id+'@example.invalid',password}).expect(201);tokens[id]=response.body.accessToken;return response.body;};
 const grantInput=async(id:string)=>{const {body}=await auth(req().get(path(id))).expect(200);expect(body.status).toBe('NONE');expect(body.preparation).not.toBeNull();const {calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest}=body.preparation;return {kind:'ACTIVE_COUNTRY_ADMIN',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest};};
 const revokeInput=(row:any)=>({kind:'REVOKED_COUNTRY_ADMIN',operationId:randomUUID(),expectedGeneration:row.generation,previousOperationId:row.operationId,previousReceiptDigest:row.receiptDigest,calendarOperationId:row.calendarOperationId,calendarReceiptDigest:row.calendarReceiptDigest,draftRevision:row.draftRevision,policyDigest:row.policyDigest});
 const calendarActivate=async(id:string,role:'PARTNER'|'JUDGE',stageId:string|null,rev:string,countryCode='BY',seriesCode='USD_BY')=>{
  await auth(req().post(holdPath(id))).send({kind:'PREPARED_HOLD',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,role,countryCode,seriesCode,stageId,draftRevision:rev,policyDigest:regionalStaffPolicyDigest(role,stageId)}).expect(200);
  const {body}=await auth(req().get(calendarPath(id))).expect(200);const {holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}=body.preparation;
  await auth(req().post(calendarPath(id))).send({kind:'ACTIVE_READ_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}).expect(200);await login(id);
 };
 const createInput=(name='Synthetic event')=>({operationId:randomUUID(),seasonId:season,name,city:'Synthetic city',calendarDate:'2091-06-01'});
 const counts=async()=>({countryAuthorities:await db.countryPartnerAdminAuthority.count(),stageOperations:await db.countryPartnerStageOperation.count(),proposals:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftProposal"`)[0].count,operations:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftOperation"`)[0].count,authority:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftAuthority"`)[0].count,stage:await db.stage.count(),roles:await db.role.count(),seriesGrants:await db.userSeriesRoleGrant.count(),stageGrants:await db.userStageRoleGrant.count(),fees:await db.entryFeeParticipationCycle.count()});
 const adminRequest={user:{sub:admin2,role:'ADMIN',sportAuthorityMode:'LEGACY_RU'},ip:'isolated-proposal-fixture'} as AuthenticatedRequest;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_partner_admin'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;if(server.database!=='usd_country_partner_admin'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.country.count({where:{code:'BY'}})||(await counts()).proposals)throw Error('Verified dedicated empty PostgreSQL 18 database required');
  metadataDir=mkdtempSync(join(tmpdir(),'usd-partner-event-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));process.chdir(metadataDir);
  process.env[REGIONAL_STAFF_READ_GATE]=REGIONAL_STAFF_READ_GATE_VALUE;process.env[REGIONAL_STAFF_READ_RELEASE]=release;process.env[REGIONAL_STAFF_HOLD_GATE]=REGIONAL_STAFF_HOLD_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_GATE]=PARTNER_EVENT_DRAFT_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]=release;process.env[COUNTRY_PARTNER_ADMIN_RELEASE_SHA]=release;process.env[COUNTRY_PARTNER_ADMIN_GATE]=COUNTRY_PARTNER_ADMIN_GATE_VALUE;process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE='POST_CONTRACT_ROLLBACK_RETIRED_V1';
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
  for(const [id,seriesCode,year,status,isActive] of [[season,'USD_BY',2091,'ACTIVE',true],[foreign,'KZ',2092,'ACTIVE',true],[intSeason,'INT',2093,'ACTIVE',true],['proposal-season-draft','USD_BY',2094,'DRAFT',false]] as const)await db.season.create({data:{id,seriesCode,year,name:id,status,isActive}});
  await db.stage.create({data:{id:stage,seasonId:season,name:'Synthetic published stage',stageNumber:1,date:new Date('2091-02-01T12:00:00Z'),status:'PUBLISHED',hostCountryCode:'BY'}});
  const passwordHash=await bcrypt.hash(password,4);for(const id of [admin,admin2,a,b,judge,outsider,kz])await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:[admin,admin2].includes(id)?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date()}});
  for(const [userId,role,stageId,revision] of [[a,'PARTNER',null,revA],[b,'PARTNER',null,revB],[judge,'JUDGE',stage,revJudge]] as const)await db.regionalStaffAssignmentDraft.create({data:{userId,role,countryCode:'BY',seriesCode:'USD_BY',stageId,revision}});
  await db.regionalStaffAssignmentDraft.create({data:{userId:kz,role:'PARTNER',countryCode:'KZ',seriesCode:'KZ',stageId:null,revision:revKz}});
  jwt=new JwtService({secret:'disposable-partner-event-fixture-secret'});const authService=new AuthService(db,jwt,{} as never),never=()=>{throw Error('unauthorized handler was invoked');};
  deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));
  const mod=await Test.createTestingModule({controllers:[AdminDeletionController,CountryPartnerStagesController,PartnerEventDraftController,RegionalStaffActiveReadController,RegionalStaffActivationHoldController,AuthController,CompetitionContextsController,EntryFeeAdminController,ResultsController],providers:[{provide:AdminDeletionService,useValue:deletion},{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService},{provide:CompetitionContextsService,useValue:{adminCatalog:never,createScopedStageDraft:never}},{provide:EntryFeeAdminService,useValue:{countries:never}},{provide:ResultsService,useValue:{findByStageAdmin:never,create:never}},{provide:ResultDeletionService,useValue:{}},{provide:BassRaceTextImportService,useValue:{preview:never}}]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();await app.listen(0,'127.0.0.1');
  for(const id of [admin,admin2,a,b,judge,outsider,kz])await login(id);
 });
 afterAll(async()=>{for(const k of gateKeys){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k];}if(app)await app.close();else if(db)await db.$disconnect();process.chdir(previousCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});});

 let aGrant:any,bGrant:any,created:any,createBody:ReturnType<typeof createInput>;
 it('calendar or proposal authority alone cannot administer a stage; exact explicit assignment revokes old sessions',async()=>{
  delete process.env[COUNTRY_PARTNER_ADMIN_GATE];
  await auth(req().get(stages),a).expect(503);
  process.env[COUNTRY_PARTNER_ADMIN_GATE]=COUNTRY_PARTNER_ADMIN_GATE_VALUE;
  await auth(req().post(stages),outsider).send(createInput()).expect(403);
  await calendarActivate(a,'PARTNER',null,revA);await calendarActivate(b,'PARTNER',null,revB);await calendarActivate(judge,'JUDGE',stage,revJudge);await calendarActivate(kz,'PARTNER',null,revKz,'KZ','KZ');
  await auth(req().get(stages),a).expect(403);await auth(req().post(stages),judge).send(createInput()).expect(403);
  expect((await auth(req().get(path(judge))).expect(200)).body.preparation).toBeNull();
  const old=process.env[COUNTRY_PARTNER_ADMIN_RELEASE_SHA],grant=await grantInput(a);
  process.env[COUNTRY_PARTNER_ADMIN_RELEASE_SHA]='f'.repeat(40);
  try{await auth(req().post(path(a))).send(grant).expect(503);await auth(req().get(stages),a).expect(503);}finally{process.env[COUNTRY_PARTNER_ADMIN_RELEASE_SHA]=old;}
  await auth(req().post(path(a)),a).send(grant).expect(403);
  aGrant=(await auth(req().post(path(a))).send(grant).expect(200)).body;
  expect(aGrant).toMatchObject({status:'ACTIVE_COUNTRY_ADMIN',generation:1,publishAuthorized:false,financialAuthority:false,globalAuthority:false});
  expect((await auth(req().post(path(a))).send(grant).expect(200)).body.replayed).toBe(true);
  await auth(req().get('/auth/me'),a).expect(401);await login(a);
  expect((await auth(req().get(path(a))).expect(200)).body).toMatchObject({currentAuthority:'ELIGIBLE',stageCreationAuthorized:true});
  bGrant=(await auth(req().post(path(b))).send(await grantInput(b)).expect(200)).body;await login(b);
  await auth(req().post(path(kz))).send(await grantInput(kz)).expect(200);await login(kz);
  // A new release mode excludes the historic positive proposal gate, even if
  // both old environment values were accidentally left in the image.
  await auth(req().post(proposals),a).send(createInput()).expect(503);
  expect((await auth(req().get('/competition-contexts/admin/regional-staff/users/'+a+'/event-draft-authority')).expect(200)).body.releaseEnabled).toBe(false);
  const c=await counts();expect(c.countryAuthorities).toBe(3);expect(c.authority).toBe(0);expect(c.seriesGrants).toBe(0);expect(c.stageGrants).toBe(0);
 });
 it('global year index blocks writes; direct partner creates the real unpublished Stage with no proposal or central review',async()=>{
  createBody=createInput();
  const [index]=await db.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."Season_year_key"') IS NOT NULL AS present`;
  if(index.present){await auth(req().post(stages),a).send(createBody).expect(409);await db.$executeRawUnsafe('DROP INDEX public."Season_year_key"');}
  const before=await counts();
  await auth(req().post(stages),a).send({...createBody,seasonId:foreign,calendarDate:'2092-06-01'}).expect(404);
  await auth(req().post(stages),a).send({...createBody,seasonId:intSeason,calendarDate:'2093-06-01'}).expect(404);
  await auth(req().post(stages),a).send({...createBody,seasonId:'proposal-season-draft',calendarDate:'2094-06-01'}).expect(404);
  await auth(req().post(stages),a).send({...createBody,calendarDate:'2092-06-01'}).expect(400);
  for(const field of [{status:'PUBLISHED'},{hostCountryCode:'RU'},{seriesCode:'INT'},{entryFee:100},{registrationOpen:true}])await auth(req().post(stages),a).send({...createBody,...field}).expect(400);
  created=(await auth(req().post(stages),a).send(createBody).expect(200)).body;
  expect(created).toMatchObject({seasonId:season,stageNumber:2,name:createBody.name,city:createBody.city,calendarDate:createBody.calendarDate,status:'DRAFT',editable:true,operationId:createBody.operationId,replayed:false});
  expect((await auth(req().post(stages),a).send(createBody).expect(200)).body).toMatchObject({id:created.id,revision:created.revision,replayed:true});
  await auth(req().post(stages),a).send({...createBody,operationId:randomUUID()}).expect(409);
  await auth(req().post(stages),a).send({...createBody,name:'Different'}).expect(409);
  const actual=await db.stage.findUnique({where:{id:created.id}});expect(actual).toMatchObject({hostCountryCode:'BY',status:'DRAFT',registrationOpen:false,registrationStartsAt:null,registrationEndsAt:null,resultsPublishedAt:null,startTimeMsk:null,eventTimeZone:null,startsAt:null});
  const after=await counts();expect(after.stage).toBe(before.stage+1);expect(after.stageOperations).toBe(before.stageOperations+1);expect(after.proposals).toBe(before.proposals);expect(after.operations).toBe(before.operations);expect(after.fees).toBe(before.fees);
  expect((await auth(req().get(stages),a).expect(200)).body.stages.map((s:any)=>s.id)).toEqual([stage,created.id]);
  expect((await auth(req().get(stages),kz).expect(200)).body.stages).toEqual([]);
  await auth(req().get(stages+'/'+created.id),kz).expect(404);await auth(req().get(stages+'?countryCode=KZ'),a).expect(400);
  await auth(req().post(stages+'/'+created.id+'/publish'),a).send({operationId:randomUUID()}).expect(404);
 });
 it('same-country admin can edit another partner’s draft directly; stale, other-country and historical targets are denied',async()=>{
  const edit={operationId:randomUUID(),expectedRevision:created.revision,name:'Edited by another country admin',city:null,calendarDate:'2091-06-03'};
  await auth(req().patch(stages+'/'+created.id),kz).send(edit).expect(404);
  await auth(req().patch(stages+'/'+stage),a).send(edit).expect(409);
  const other=(await auth(req().patch(stages+'/'+created.id),b).send(edit).expect(200)).body;
  expect(other).toMatchObject({id:created.id,name:edit.name,city:null,calendarDate:edit.calendarDate,status:'DRAFT',editable:true,replayed:false,operationId:edit.operationId});
  expect(other.revision>created.revision).toBe(true);
  await auth(req().patch(stages+'/'+created.id),a).send({...edit,operationId:randomUUID()}).expect(409);
  expect((await auth(req().patch(stages+'/'+created.id),b).send(edit).expect(200)).body.replayed).toBe(true);
  await auth(req().post(stages),a).send(createBody).expect(409);
  const one={...edit,operationId:randomUUID(),expectedRevision:other.revision,name:'Race one'},two={...edit,operationId:randomUUID(),expectedRevision:other.revision,name:'Race two'};
  const result=await Promise.all([auth(req().patch(stages+'/'+created.id),a).send(one),auth(req().patch(stages+'/'+created.id),b).send(two)]);
  expect(result.map(r=>r.status).sort()).toEqual([200,409]);
  created=result.find(r=>r.status===200)!.body;
  await expect(db.$executeRaw`UPDATE "CountryPartnerStageOperation" SET name='Illegal' WHERE "stageId"=${created.id}`).rejects.toThrow();
  await expect(db.stage.delete({where:{id:created.id}})).rejects.toThrow();
  const deletionPath='/admin/permanent-deletion/stage/'+created.id;
  const originalGate=process.env[COUNTRY_PARTNER_ADMIN_GATE];
  try{
   for(const gate of [originalGate,undefined]){
    if(gate===undefined)delete process.env[COUNTRY_PARTNER_ADMIN_GATE];else process.env[COUNTRY_PARTNER_ADMIN_GATE]=gate;
    const blocked=await auth(req().get(deletionPath)).expect(409);
    expect(blocked.body.message).toContain('неизменяемым журналом');
   }
  }finally{if(originalGate===undefined)delete process.env[COUNTRY_PARTNER_ADMIN_GATE];else process.env[COUNTRY_PARTNER_ADMIN_GATE]=originalGate;}
  await auth(req().get(deletionPath),a).expect(403);
  expect(await db.stage.findUnique({where:{id:created.id}})).not.toBeNull();
 });
 it('audit failure rolls back the actual Stage and the command receipt; global role routes remain forbidden',async()=>{
  const before=await counts(),input=createInput('Audit rollback');
  await db.$executeRawUnsafe(`CREATE FUNCTION fixture_country_stage_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='COUNTRY_PARTNER_STAGE_CREATED' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe('CREATE TRIGGER fixture_country_stage_audit_failure BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_country_stage_audit_failure()');
  try{await auth(req().post(stages),a).send(input).expect(500);expect(await counts()).toEqual(before);}finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_country_stage_audit_failure ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_country_stage_audit_failure()');}
  await auth(req().get('/competition-contexts/admin/catalog'),a).expect(403);
  await auth(req().get('/auth/admin/users'),a).expect(403);
 });
 it('revocation survives closed feature gate, erasure anonymizes Stage commands without destroying their country lineage',async()=>{
  delete process.env[COUNTRY_PARTNER_ADMIN_GATE];
  const revoke=revokeInput(aGrant);
  expect((await auth(req().post(path(a))).send(revoke).expect(200)).body.status).toBe('REVOKED_COUNTRY_ADMIN');
  await auth(req().get('/auth/me'),a).expect(401);
  process.env[COUNTRY_PARTNER_ADMIN_GATE]=COUNTRY_PARTNER_ADMIN_GATE_VALUE;await login(a);
  await auth(req().get(stages),a).expect(403);
  const preview=await deletion.preview('user',a,adminRequest);
  expect(preview.counts).toMatchObject({countryPartnerAdminReceipts:2});
  expect(preview.counts.countryPartnerStageActs).toBeGreaterThanOrEqual(1);
  await deletion.remove('user',a,{confirmation:preview.label,fingerprint:preview.fingerprint},adminRequest);
  expect(await db.countryPartnerAdminAuthority.count({where:{userId:a}})).toBe(0);
  expect(await db.countryPartnerStageOperation.count({where:{stageId:created.id,actorId:null}})).toBeGreaterThanOrEqual(1);
  expect(await db.stage.findUnique({where:{id:created.id}})).not.toBeNull();
  const current=(await auth(req().get(stages+'/'+created.id),b).expect(200)).body;
  expect(current.editable).toBe(true);
  const updated=await auth(req().patch(stages+'/'+created.id),b).send({operationId:randomUUID(),expectedRevision:current.revision,name:'After actor erased',city:null,calendarDate:'2091-06-05'}).expect(200);
  expect(updated.body.name).toBe('After actor erased');
  await auth(req().post(path(b))).send(revokeInput(bGrant)).expect(200);await login(b);await auth(req().get(stages),b).expect(403);
  const state=(await auth(req().get(path(b))).expect(200)).body;expect(state.status).toBe('REVOKED_COUNTRY_ADMIN');expect(state.preparation).not.toBeNull();
  const {calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest}=state.preparation;
  await auth(req().post(path(b))).send({kind:'ACTIVE_COUNTRY_ADMIN',operationId:randomUUID(),expectedGeneration:state.generation,previousOperationId:state.operationId,previousReceiptDigest:state.receiptDigest,calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest}).expect(200);await login(b);
  await auth(req().get(stages),b).expect(200);
 });
});
