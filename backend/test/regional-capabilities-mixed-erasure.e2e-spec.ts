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
import {RegionalJudgeInspectionController} from '../src/competition-contexts/regional-judge-inspection.controller';
import {REGIONAL_JUDGE_INSPECTION_GATE,REGIONAL_JUDGE_INSPECTION_GATE_VALUE,REGIONAL_JUDGE_INSPECTION_RELEASE} from '../src/competition-contexts/regional-judge-inspection-policy';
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
import {RecordsService} from '../src/records/records.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {MediaService} from '../src/media/media.service';
import {REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_GATE_VALUE,REGIONAL_STAFF_READ_RELEASE} from '../src/competition-contexts/regional-staff-active-read';
import {REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_HOLD_GATE_VALUE} from '../src/competition-contexts/regional-staff-activation-hold';
import {regionalStaffPolicyDigest} from '../src/common/regional-staff-activation';
import {PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_GATE_VALUE,PARTNER_EVENT_DRAFT_RELEASE_SHA} from '../src/competition-contexts/partner-event-draft';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';

jest.setTimeout(30000);
const suite=process.env.USD_REGIONAL_CAPABILITIES_MIXED_TEST==='1'?describe:describe.skip;
suite('mixed independent regional capabilities and confirmed erasure PG18',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService,deletion:AdminDeletionService;
 const admin='proposal-admin',admin2='proposal-admin2',a='proposal-partner-a',b='proposal-partner-b',judge='proposal-judge',outsider='proposal-outsider';
 const season='proposal-season-by',foreign='proposal-season-kz',intSeason='proposal-season-int',stage='proposal-stage-by';
 const revA=randomUUID(),revB=randomUUID(),revJudge=randomUUID(),password='Fixture-password-2027!',release='e'.repeat(40),tokens:Record<string,string>={};
 const previousCwd=process.cwd();let metadataDir:string|undefined;
 const gateKeys=[REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_STAFF_HOLD_GATE,PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_RELEASE_SHA,REGIONAL_JUDGE_INSPECTION_GATE,REGIONAL_JUDGE_INSPECTION_RELEASE] as const,oldEnv=Object.fromEntries(gateKeys.map(k=>[k,process.env[k]]));
 const path=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/event-draft-authority`,calendarPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/calendar-authority`,holdPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/activation-hold`,proposals='/competition-contexts/partner/event-drafts';
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=admin)=>r.set('Authorization','Bearer '+tokens[id]);
 const login=async(id:string)=>{const response=await req().post('/auth/login').send({email:id+'@example.invalid',password}).expect(201);tokens[id]=response.body.accessToken;return response.body;};
 const grantInput=async(id:string)=>{const {body}=await auth(req().get(path(id))).expect(200);expect(body.status).toBe('NONE');expect(body.preparation).not.toBeNull();const {calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest}=body.preparation;return {kind:'ACTIVE_DRAFT_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest};};
 const calendarActivate=async(id:string,role:'PARTNER'|'JUDGE',stageId:string|null,rev:string)=>{
  await auth(req().post(holdPath(id))).send({kind:'PREPARED_HOLD',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,role,countryCode:'BY',seriesCode:'USD_BY',stageId,draftRevision:rev,policyDigest:regionalStaffPolicyDigest(role,stageId)}).expect(200);
  const {body}=await auth(req().get(calendarPath(id))).expect(200);const {holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}=body.preparation;
  await auth(req().post(calendarPath(id))).send({kind:'ACTIVE_READ_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}).expect(200);await login(id);
 };
 const createInput=(name='Synthetic event')=>({operationId:randomUUID(),seasonId:season,name,city:'Synthetic city',calendarDate:'2091-06-01'});
 const counts=async()=>({proposals:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftProposal"`)[0].count,operations:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftOperation"`)[0].count,authority:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftAuthority"`)[0].count,stage:await db.stage.count(),roles:await db.role.count(),seriesGrants:await db.userSeriesRoleGrant.count(),stageGrants:await db.userStageRoleGrant.count(),fees:await db.entryFeeParticipationCycle.count()});
 const adminRequest={user:{sub:admin2,role:'ADMIN',sportAuthorityMode:'LEGACY_RU'},ip:'isolated-proposal-fixture'} as AuthenticatedRequest;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_regional_capabilities_mixed'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;if(server.database!=='usd_regional_capabilities_mixed'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.country.count({where:{code:'BY'}})||(await counts()).proposals)throw Error('Verified dedicated empty PostgreSQL 18 database required');
  metadataDir=mkdtempSync(join(tmpdir(),'usd-partner-event-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));writeFileSync(join(metadataDir,'usd-regional-judge-inspection-policy.json'),JSON.stringify({releaseRevision:release,countries:[{countryCode:'BY',seriesCode:'USD_BY',legalVersion:'fixture-legal',protocolVersion:'fixture-protocol',rulesRevision:'fixture-rules',legalEvidenceDigest:'a'.repeat(64),notificationMode:'PRIVATE_RECORD_ONLY_NO_EXTERNAL_DELIVERY'}]}));process.chdir(metadataDir);
  process.env[REGIONAL_STAFF_READ_GATE]=REGIONAL_STAFF_READ_GATE_VALUE;process.env[REGIONAL_STAFF_READ_RELEASE]=release;process.env[REGIONAL_STAFF_HOLD_GATE]=REGIONAL_STAFF_HOLD_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_GATE]=PARTNER_EVENT_DRAFT_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]=release;process.env[REGIONAL_JUDGE_INSPECTION_GATE]=REGIONAL_JUDGE_INSPECTION_GATE_VALUE;process.env[REGIONAL_JUDGE_INSPECTION_RELEASE]=release;
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
  for(const [id,seriesCode,year,status,isActive] of [[season,'USD_BY',2091,'ACTIVE',true],[foreign,'KZ',2092,'ACTIVE',true],[intSeason,'INT',2093,'ACTIVE',true],['proposal-season-draft','USD_BY',2094,'DRAFT',false]] as const)await db.season.create({data:{id,seriesCode,year,name:id,status,isActive}});
  await db.stage.create({data:{id:stage,seasonId:season,name:'Synthetic published stage',stageNumber:1,date:new Date('2091-02-01T12:00:00Z'),status:'PUBLISHED',hostCountryCode:'BY'}});
  const passwordHash=await bcrypt.hash(password,4);for(const id of [admin,admin2,a,b,judge,outsider])await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:[admin,admin2].includes(id)?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date()}});
  for(const [userId,role,stageId,revision] of [[a,'PARTNER',null,revA],[b,'PARTNER',null,revB],[judge,'JUDGE',stage,revJudge]] as const)await db.regionalStaffAssignmentDraft.create({data:{userId,role,countryCode:'BY',seriesCode:'USD_BY',stageId,revision}});
  jwt=new JwtService({secret:'disposable-partner-event-fixture-secret'});const authService=new AuthService(db,jwt,{} as never),never=()=>{throw Error('unauthorized handler was invoked');};
  deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));
  const mod=await Test.createTestingModule({controllers:[RegionalJudgeInspectionController,PartnerEventDraftController,RegionalStaffActiveReadController,RegionalStaffActivationHoldController,AuthController,CompetitionContextsController,EntryFeeAdminController,ResultsController],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService},{provide:CompetitionContextsService,useValue:{adminCatalog:never,createScopedStageDraft:never}},{provide:EntryFeeAdminService,useValue:{countries:never}},{provide:ResultsService,useValue:{findByStageAdmin:never,create:never}},{provide:ResultDeletionService,useValue:{}},{provide:BassRaceTextImportService,useValue:{preview:never}}]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();await app.listen(0,'127.0.0.1');
  for(const id of [admin,admin2,a,b,judge,outsider])await login(id);
 });
 afterAll(async()=>{for(const k of gateKeys){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k];}if(app)await app.close();else if(db)await db.$disconnect();process.chdir(previousCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});});
 it('mixed actor owns all four receipt families: stale confirmation and injected failure roll back, exact actor and subject erasure preserve unrelated audit',async()=>{
  await calendarActivate(a,'PARTNER',null,revA);await calendarActivate(judge,'JUDGE',stage,revJudge);
  const partnerGrant=(await auth(req().post(path(a))).send(await grantInput(a)).expect(200)).body;await login(a);
  const proposal=(await auth(req().post(proposals),a).send(createInput()).expect(200)).body;
  const old=await deletion.preview('user',admin,adminRequest);
  const judgePath=`/competition-contexts/admin/regional-staff/users/${judge}/inspection-create-authority`,prep=(await auth(req().get(judgePath)).expect(200)).body.preparation;
  const judgeGrant=(await auth(req().post(judgePath)).send({kind:'ACTIVE_INSPECTION_CREATE',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId:prep.calendarOperationId,calendarReceiptDigest:prep.calendarReceiptDigest,draftRevision:prep.draftRevision,policyDigest:prep.policyDigest}).expect(200)).body;await login(judge);
  await auth(req().get(proposals),judge).expect(403);await auth(req().get('/competition-contexts/regional-staff/judge/inspection-create-capability'),a).expect(403);
  const actorRows=async()=>({
    hold:await db.$queryRaw<{actorId:string|null;operationId:string}[]>`SELECT "actorId","operationId"::text FROM "RegionalStaffActivationHold" ORDER BY "operationId"`,
    calendar:await db.$queryRaw<{actorId:string|null;operationId:string}[]>`SELECT "actorId","operationId"::text FROM "RegionalStaffReadAuthority" ORDER BY "operationId"`,
    judge:await db.$queryRaw<{actorId:string|null;operationId:string}[]>`SELECT "actorId","operationId"::text FROM "RegionalJudgeInspectionAuthority" ORDER BY "operationId"`,
    partner:await db.$queryRaw<{actorId:string|null;operationId:string}[]>`SELECT "actorId","operationId"::text FROM "PartnerEventDraftAuthority" ORDER BY "operationId"`
  });
  const rows=await actorRows();expect(Object.values(rows).map(r=>r.length)).toEqual([2,2,1,1]);expect(Object.values(rows).flat().every(r=>r.actorId===admin)).toBe(true);
  await expect(deletion.remove('user',admin,{confirmation:old.label,fingerprint:old.fingerprint},adminRequest)).rejects.toMatchObject({status:409});expect(await actorRows()).toEqual(rows);
  const exactAudit=await Promise.all([
   {action:'REGIONAL_STAFF_ACTIVATION_HOLD_PREPARED',operationId:rows.hold[0].operationId},
   {action:'REGIONAL_STAFF_READ_AUTHORITY_ACTIVATED',operationId:rows.calendar[0].operationId},
   {action:'REGIONAL_JUDGE_INSPECTION_AUTHORITY_ACTIVATED',operationId:judgeGrant.operationId},
   {action:'PARTNER_EVENT_PROPOSAL_AUTHORITY_GRANTED',operationId:partnerGrant.operationId}
  ].map(({action,operationId})=>db.auditLog.create({data:{userId:admin2,action,entity:'SyntheticReceipt',entityId:'mixed-unrelated-entity',metadata:{operationId}}})));
  const unrelated=await db.auditLog.create({data:{userId:admin2,action:'UNRELATED_MIXED_FIXTURE',entity:'SyntheticReceipt',entityId:'mixed-unrelated-entity',metadata:{operationId:judgeGrant.operationId}}});
  // Old/partial marker set cannot bypass the other independent grant guard.
  await expect(db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('usd.regional_staff_hold_erase_user',${admin},true)`;await tx.$queryRaw`SELECT set_config('usd.regional_staff_read_erase_user',${admin},true)`;await tx.$queryRaw`SELECT set_config('usd.regional_judge_inspection_erase_user',${admin},true)`;await tx.user.delete({where:{id:admin}});})).rejects.toThrow();expect(await actorRows()).toEqual(rows);
  const preview=await deletion.preview('user',admin,adminRequest);expect(preview.counts).toMatchObject({regionalStaffActivationActs:2,regionalStaffReadAuthorityActs:2,regionalJudgeInspectionActs:1,partnerEventDraftAuthorityActs:1});
  await db.$executeRawUnsafe(`CREATE FUNCTION fixture_mixed_erase_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.id='proposal-admin' THEN RAISE EXCEPTION 'fixture mixed erase rollback'; END IF; RETURN OLD; END $$`);await db.$executeRawUnsafe('CREATE TRIGGER fixture_mixed_erase_fail BEFORE DELETE ON "User" FOR EACH ROW EXECUTE FUNCTION fixture_mixed_erase_fail()');
  try{await expect(deletion.remove('user',admin,{confirmation:preview.label,fingerprint:preview.fingerprint},adminRequest)).rejects.toThrow();expect(await actorRows()).toEqual(rows);expect(await db.user.count({where:{id:admin}})).toBe(1);expect(await db.auditLog.count({where:{id:{in:exactAudit.map(r=>r.id)}}})).toBe(4);}finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_mixed_erase_fail ON "User"');await db.$executeRawUnsafe('DROP FUNCTION fixture_mixed_erase_fail()');}
  const confirmed=await deletion.preview('user',admin,adminRequest);await deletion.remove('user',admin,{confirmation:confirmed.label,fingerprint:confirmed.fingerprint},adminRequest);
  const anonymized=await actorRows();expect(Object.values(anonymized).map(r=>r.length)).toEqual([2,2,1,1]);expect(Object.values(anonymized).flat().every(r=>r.actorId===null)).toBe(true);expect(await db.auditLog.count({where:{id:{in:exactAudit.map(r=>r.id)}}})).toBe(0);expect(await db.auditLog.findUnique({where:{id:unrelated.id}})).not.toBeNull();
  expect((await auth(req().get(proposals+'/'+proposal.id),a).expect(200)).body.id).toBe(proposal.id);await auth(req().get('/competition-contexts/regional-staff/read/calendar'),judge).expect(200);
  const subjectA=await deletion.preview('user',a,adminRequest);expect(subjectA.counts).toMatchObject({regionalJudgeInspectionReceipts:0,partnerEventDraftAuthorityReceipts:1,partnerEventDraftProposals:1,partnerEventDraftOperations:1});await deletion.remove('user',a,{confirmation:subjectA.label,fingerprint:subjectA.fingerprint},adminRequest);
  const subjectJ=await deletion.preview('user',judge,adminRequest);expect(subjectJ.counts).toMatchObject({regionalJudgeInspectionReceipts:1,partnerEventDraftAuthorityReceipts:0,partnerEventDraftProposals:0});await deletion.remove('user',judge,{confirmation:subjectJ.label,fingerprint:subjectJ.fingerprint},adminRequest);
  expect(Object.values(await actorRows()).map(r=>r.length)).toEqual([0,0,0,0]);expect((await counts()).proposals).toBe(0);expect((await counts()).operations).toBe(0);expect(await db.auditLog.findUnique({where:{id:unrelated.id}})).not.toBeNull();expect(await db.stage.count()).toBe(1);
 });
});
