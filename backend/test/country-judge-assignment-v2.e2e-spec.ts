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
import {AdminDeletionService} from '../src/admin-deletion/admin-deletion.service';
import {RecordsService} from '../src/records/records.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {MediaService} from '../src/media/media.service';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';
import {CountryJudgeAssignmentV2Controller} from '../src/competition-contexts/country-judge-assignment-v2.controller';
import {COUNTRY_JUDGE_V2_GATE,COUNTRY_JUDGE_V2_GATE_VALUE,COUNTRY_JUDGE_V2_RELEASE_SHA} from '../src/competition-contexts/country-judge-assignment-v2';
import {REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_GATE_VALUE,REGIONAL_STAFF_READ_RELEASE,readRegionalStaffCalendarAuthority,writeRegionalStaffCalendarAuthority} from '../src/competition-contexts/regional-staff-active-read';
import {REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_HOLD_GATE_VALUE,writeRegionalStaffActivationHold} from '../src/competition-contexts/regional-staff-activation-hold';
import {regionalStaffPolicyDigest} from '../src/common/regional-staff-activation';
import {COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_GATE_VALUE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA,readCountryPartnerAdminAuthority,writeCountryPartnerAdminAuthority} from '../src/competition-contexts/country-partner-admin-authority';
import {putRegionalStaffDraft} from '../src/competition-contexts/regional-staff-draft';

jest.setTimeout(30000);
const suite=process.env.USD_COUNTRY_JUDGE_V2_TEST==='1'?describe:describe.skip;
suite('direct country partner judges V2 actual HTTP/auth/PG18',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService,deletion:AdminDeletionService;
 const admin='v2-central',kzAdmin='v2-kz-partner',byAdmin='v2-by-partner',judge='v2-judge',hidden='v2-hidden',legacy='v2-legacy',second='v2-second-judge';
 const kz='v2-kz-season',by='v2-by-season',international='v2-int-season',kzStage='v2-kz-stage',kzStage2='v2-kz-stage2',byStage='v2-by-stage',byStage2='v2-by-stage2',intStage='v2-int-stage';
 const password='Fixture-password-2027!',release='e'.repeat(40),tokens:Record<string,string>={},draftRevisions:Record<string,string>={};
 const legalVersion='publication-v1@legal-document-photoProfileConsent-v2fixture';
 const previousCwd=process.cwd();let metadataDir:string|undefined;
 const gateKeys=[REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_STAFF_HOLD_GATE,COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA,COUNTRY_JUDGE_V2_GATE,COUNTRY_JUDGE_V2_RELEASE_SHA] as const;
 const oldEnv=Object.fromEntries(gateKeys.map(k=>[k,process.env[k]]));
 const partner='/competition-contexts/partner/judges',own='/competition-contexts/judges/me/assignments',central='/competition-contexts/admin/judges/assignments';
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=kzAdmin)=>r.set('Authorization','Bearer '+tokens[id]);
 const login=async(id:string)=>{const response=await req().post('/auth/login').send({email:id+'@example.invalid',password}).expect(201);tokens[id]=response.body.accessToken;};
 const centralCredential=()=>{const token=jwt.verify<{sub:string;fid:string;exp:number}>(tokens[admin]);return {user:{sub:token.sub,role:'ADMIN' as const,sportAuthorityMode:'LEGACY_RU' as const},authenticatedSessionFamilyId:token.fid,authenticatedAccessExpiresAt:token.exp*1000};};
 const grant=(participantId:string,stageId:string|null,patch:Record<string,unknown>={})=>({operationId:randomUUID(),participantId,stageId,expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,...patch});
 const revoke=(r:any)=>({operationId:randomUUID(),expectedGeneration:r.generation,previousOperationId:r.operationId,previousReceiptDigest:r.receiptDigest});
 const counts=async()=>({operations:await db.countryJudgeAssignmentOperation.count(),legacyAuthority:await db.regionalJudgeInspectionAuthority.count(),registrations:await db.registration.count(),results:await db.result.count(),fees:await db.entryFeeParticipationCycle.count()});
 const activatePartner=async(id:string,countryCode:string,seriesCode:string)=>{
  const draftRevision=draftRevisions[id],central=centralCredential();
  await writeRegionalStaffActivationHold(db,central.user,id,{kind:'PREPARED_HOLD',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,role:'PARTNER',countryCode,seriesCode,stageId:null,draftRevision,policyDigest:regionalStaffPolicyDigest('PARTNER',null)});
  const cal=await readRegionalStaffCalendarAuthority(db,central,id);if(!cal.preparation)throw Error('Missing fixture calendar preparation');
  const {holdOperationId,holdReceiptDigest,readPolicyDigest}=cal.preparation;
  await writeRegionalStaffCalendarAuthority(db,central,id,{kind:'ACTIVE_READ_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest});await login(id);
  const a=await readCountryPartnerAdminAuthority(db,central,id);if(!a.preparation)throw Error('Missing fixture partner preparation');
  const {calendarOperationId,calendarReceiptDigest,policyDigest}=a.preparation;
  await writeCountryPartnerAdminAuthority(db,central,id,{kind:'ACTIVE_COUNTRY_ADMIN',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest});await login(id);
 };
 let kzGrant:any,byGrant:any,kzRegrant:any;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');
  if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_judge_v2_test'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;
  if(server.database!=='usd_country_judge_v2_test'||server.version<180000||server.version>=190000||await db.user.count()||await db.season.count()||await db.stage.count()||await db.countryJudgeAssignmentOperation.count())throw Error('Verified dedicated empty PostgreSQL 18 database required');
  metadataDir=mkdtempSync(join(tmpdir(),'usd-judge-v2-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));process.chdir(metadataDir);
  Object.assign(process.env,{[REGIONAL_STAFF_READ_GATE]:REGIONAL_STAFF_READ_GATE_VALUE,[REGIONAL_STAFF_READ_RELEASE]:release,[REGIONAL_STAFF_HOLD_GATE]:REGIONAL_STAFF_HOLD_GATE_VALUE,[COUNTRY_PARTNER_ADMIN_GATE]:COUNTRY_PARTNER_ADMIN_GATE_VALUE,[COUNTRY_PARTNER_ADMIN_RELEASE_SHA]:release,[COUNTRY_JUDGE_V2_GATE]:COUNTRY_JUDGE_V2_GATE_VALUE,[COUNTRY_JUDGE_V2_RELEASE_SHA]:release});
  await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});
  for(const [id,seriesCode,year] of [[kz,'KZ',2195],[by,'USD_BY',2195],[international,'INT',2195]] as const)await db.season.create({data:{id,seriesCode,year,name:id,status:'ACTIVE',isActive:true}});
  for(const [id,seasonId,stageNumber,hostCountryCode] of [[kzStage,kz,1,'KZ'],[kzStage2,kz,2,'KZ'],[byStage,by,1,'BY'],[byStage2,by,2,'BY'],[intStage,international,1,'KZ']] as const)await db.stage.create({data:{id,seasonId,stageNumber,name:id,hostCountryCode,date:new Date('2195-06-01T12:00:00Z'),status:'PUBLISHED'}});
  const legal={legalApproved:true,legalVersion:'1',documents:{photoProfileConsent:{url:'/fixture',targetId:'legal-document-photoProfileConsent-v2fixture'}}};
  await db.siteSettings.upsert({where:{id:'default'},update:{legal},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{},contacts:{},social:{},seo:{},legal,footer:{},registration:{}}});
  const passwordHash=await bcrypt.hash(password,4);
  for(const id of [admin,kzAdmin,byAdmin,judge,hidden,legacy,second]){
   const participantId=id+'-profile';
   await db.participant.create({data:{id:participantId,firstName:'Synthetic',lastName:id,isPublic:id!==hidden,publicationConsent:{identity:true},publicationConsentAt:new Date(),publicationConsentVersion:legalVersion}});
   await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:id===admin?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date(),participantId}});
  }
  for(const [userId,countryCode,seriesCode,role,stageId] of [[kzAdmin,'KZ','KZ','PARTNER',null],[byAdmin,'BY','USD_BY','PARTNER',null],[legacy,'KZ','KZ','JUDGE',kzStage]] as const){
    const revision=draftRevisions[userId]=randomUUID();await db.regionalStaffAssignmentDraft.create({data:{userId,role,countryCode,seriesCode,stageId,revision}});
  }
  jwt=new JwtService({secret:'disposable-country-judge-v2-fixture-secret'});const authService=new AuthService(db,jwt,{} as never);
  deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));
  const mod=await Test.createTestingModule({controllers:[AuthController,CountryJudgeAssignmentV2Controller],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService}]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();await app.listen(0,'127.0.0.1');
  for(const id of [admin,kzAdmin,byAdmin,judge,hidden,legacy,second])await login(id);
  await activatePartner(kzAdmin,'KZ','KZ');await activatePartner(byAdmin,'BY','USD_BY');
 });
 afterAll(async()=>{
   for(const k of gateKeys){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k];}
   if(app)await app.close();else if(db)await db.$disconnect();process.chdir(previousCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});
 });
 it('only a current partner sees exact currently public eligible candidates; default gate and foreign targets denied',async()=>{
   await req().get(partner+'/assignments').expect(401);
   for(const id of [admin,judge,legacy])await auth(req().get(partner+'/assignments'),id).expect(403);
   await auth(req().get(own),judge).expect(403);
   process.env[COUNTRY_JUDGE_V2_RELEASE_SHA]='f'.repeat(40);
   try{await auth(req().get(partner+'/assignments')).expect(503);}finally{process.env[COUNTRY_JUDGE_V2_RELEASE_SHA]=release;}
   expect((await auth(req().get(partner+'/candidates/'+judge+'-profile')).expect(200)).body).toEqual({participantId:judge+'-profile',displayName:'Synthetic '+judge});
   for(const id of [hidden,legacy,admin,kzAdmin,byAdmin,'absent'])await auth(req().get(partner+'/candidates/'+id+'-profile')).expect(404);
   await db.participant.update({where:{id:second+'-profile'},data:{publicationConsentAt:new Date('2195-01-01')}});
   await auth(req().get(partner+'/candidates/'+second+'-profile')).expect(404);
   await db.participant.update({where:{id:second+'-profile'},data:{publicationConsentAt:new Date()}});
   for(const stageId of [byStage,intStage])await auth(req().post(partner+'/assignments')).send(grant(judge+'-profile',stageId)).expect(404);
   await auth(req().post(partner+'/assignments')).send({...grant(judge+'-profile',null),countryCode:'BY'}).expect(400);
   expect((await counts()).operations).toBe(0);
 });
 it('audit failure rolls back real role conversion, assignment, and session revocation together',async()=>{
   const before=await counts();
   await db.$executeRawUnsafe(`CREATE FUNCTION fixture_fail_country_judge_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='COUNTRY_JUDGE_V2_GRANTED' THEN RAISE EXCEPTION 'fixture audit rejection'; END IF; RETURN NEW; END $$`);
   await db.$executeRawUnsafe('CREATE TRIGGER fixture_fail_country_judge_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_fail_country_judge_audit()');
   try{await auth(req().post(partner+'/assignments')).send(grant(second+'-profile',null)).expect(500);}
   finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_fail_country_judge_audit ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_fail_country_judge_audit()');}
   expect(await counts()).toEqual(before);expect((await db.user.findUniqueOrThrow({where:{id:second}})).sportAuthorityMode).toBe('LEGACY_RU');
   expect(await db.refreshSession.count({where:{userId:second,revokedAt:null}})).toBe(1);
 });
 it('direct country grant, no central approval, fresh login and exact calendar without other countries or INT',async()=>{
   const body=grant(judge+'-profile',null);
   kzGrant=(await auth(req().post(partner+'/assignments')).send(body).expect(200)).body;
   expect(kzGrant).toMatchObject({status:'ACTIVE_JUDGE_CALENDAR',countryCode:'KZ',seriesCode:'KZ',seasonId:null,stageId:null,inspectionAuthorized:false,resultWriteAuthorized:false,globalAuthority:false});
   expect((await db.user.findUniqueOrThrow({where:{id:judge}}))).toMatchObject({role:'PARTICIPANT',sportAuthorityMode:'SCOPED',customRoleId:null,regionalReadAuthorityRevision:null});
   await auth(req().get(own),judge).expect(401);await login(judge);
   expect((await auth(req().post(partner+'/assignments')).send(body).expect(200)).body).toMatchObject({replayed:true,assignmentId:kzGrant.assignmentId});
   expect((await auth(req().get(own),judge).expect(200)).body.items.map((r:any)=>r.assignmentId)).toEqual([kzGrant.assignmentId]);
   const calendar=(await auth(req().get(own+'/'+kzGrant.assignmentId+'/calendar'),judge).expect(200)).body;
   expect(calendar.stages.map((s:any)=>s.id)).toEqual([kzStage,kzStage2]);expect(calendar).toMatchObject({calendarReadAuthorized:true,inspectionAuthorized:false,resultWriteAuthorized:false});
   await auth(req().get(own+'/'+kzGrant.assignmentId+'/calendar?countryCode=BY'),judge).expect(400);
   await expect(putRegionalStaffDraft(db,centralCredential().user,judge,{expectedRevision:null,role:'PARTNER',countryCode:'KZ',stageId:null})).rejects.toMatchObject({status:409});
   expect(await db.regionalStaffAssignmentDraft.findUnique({where:{userId:judge}})).toBeNull();
   await expect(db.regionalStaffAssignmentDraft.create({data:{userId:judge,role:'PARTNER',countryCode:'KZ',seriesCode:'KZ',revision:randomUUID()}})).rejects.toThrow();
 });
 it('second country independent assignment and exact stage selection, cross-partner revocation denied',async()=>{
   const body=grant(judge+'-profile',byStage);
   byGrant=(await auth(req().post(partner+'/assignments'),byAdmin).send(body).expect(200)).body;
   expect(byGrant).toMatchObject({countryCode:'BY',seriesCode:'USD_BY',stageId:byStage,seasonId:by});
   await auth(req().get(own),judge).expect(401);await login(judge);
   expect((await auth(req().get(own),judge).expect(200)).body.items.map((r:any)=>r.assignmentId)).toEqual([byGrant.assignmentId,kzGrant.assignmentId]);
   expect((await auth(req().get(own+'/'+byGrant.assignmentId+'/calendar'),judge).expect(200)).body.stages.map((s:any)=>s.id)).toEqual([byStage]);
   // A selected grant is never a host or country fallback if its stage moves.
   await db.$executeRaw`UPDATE "Stage" SET "hostCountryCode"='KZ' WHERE id=${byStage}`;
   expect((await auth(req().get(own),judge).expect(200)).body.items.map((r:any)=>r.assignmentId)).toEqual([kzGrant.assignmentId]);
   await auth(req().get(own+'/'+byGrant.assignmentId+'/calendar'),judge).expect(403);
   await db.$executeRaw`UPDATE "Stage" SET "hostCountryCode"='BY' WHERE id=${byStage}`;
   expect((await auth(req().get(partner+'/assignments')).expect(200)).body.items.map((r:any)=>r.assignmentId)).toEqual([kzGrant.assignmentId]);
   expect((await auth(req().get(partner+'/assignments'),byAdmin).expect(200)).body.items.map((r:any)=>r.assignmentId)).toEqual([byGrant.assignmentId]);
   await auth(req().post(partner+'/assignments/'+byGrant.assignmentId+'/revoke')).send(revoke(byGrant)).expect(404);
   await auth(req().get(own+'/'+byGrant.assignmentId+'/calendar'),second).expect(403);
   await db.participant.update({where:{id:judge+'-profile'},data:{isPublic:false}});
   const roster=(await auth(req().get(partner+'/assignments')).expect(200)).body.items[0];
   expect(roster).toMatchObject({participantId:null,displayName:null,assignmentId:kzGrant.assignmentId});
   expect(roster).not.toHaveProperty('email');expect(roster).not.toHaveProperty('userId');
   await auth(req().get(partner+'/candidates/'+judge+'-profile')).expect(404);
 });
 it('partner can revoke a closed-profile judge while V2 gate off; central emergency revoke independent of partner gate',async()=>{
   const input=revoke(kzGrant);delete process.env[COUNTRY_JUDGE_V2_GATE];
   try{kzGrant=(await auth(req().post(partner+'/assignments/'+kzGrant.assignmentId+'/revoke')).send(input).expect(200)).body;expect(kzGrant.status).toBe('REVOKED_JUDGE_CALENDAR');}
   finally{process.env[COUNTRY_JUDGE_V2_GATE]=COUNTRY_JUDGE_V2_GATE_VALUE;}
   await login(judge);expect((await auth(req().get(own),judge).expect(200)).body.items.map((r:any)=>r.assignmentId)).toEqual([byGrant.assignmentId]);
   const revokeBy=revoke(byGrant);delete process.env[COUNTRY_PARTNER_ADMIN_GATE];delete process.env[COUNTRY_JUDGE_V2_GATE];
   try{const review=(await auth(req().get(central+'?countryCode=BY'),admin).expect(200)).body;expect(review.release).toBeNull();expect(review.items.map((row:any)=>row.assignmentId)).toEqual([byGrant.assignmentId]);await auth(req().get(central+'?countryCode=BY'),byAdmin).expect(403);byGrant=(await auth(req().post(central+'/'+byGrant.assignmentId+'/revoke'),admin).send(revokeBy).expect(200)).body;expect(byGrant.status).toBe('REVOKED_JUDGE_CALENDAR');}
   finally{process.env[COUNTRY_PARTNER_ADMIN_GATE]=COUNTRY_PARTNER_ADMIN_GATE_VALUE;process.env[COUNTRY_JUDGE_V2_GATE]=COUNTRY_JUDGE_V2_GATE_VALUE;}
   await login(judge);expect((await auth(req().get(own),judge).expect(200)).body.items).toEqual([]);
   expect((await db.user.findUniqueOrThrow({where:{id:judge}})).sportAuthorityMode).toBe('SCOPED');
   await auth(req().get(own+'/'+byGrant.assignmentId+'/calendar'),judge).expect(403);
 });
 it('real competing CAS and explicit regrant; V1 and global authority remain uncreated',async()=>{
   await db.participant.update({where:{id:judge+'-profile'},data:{isPublic:true}});
   const expected={expectedGeneration:kzGrant.generation,previousOperationId:kzGrant.operationId,previousReceiptDigest:kzGrant.receiptDigest};
   const requests=[grant(judge+'-profile',null,expected),grant(judge+'-profile',null,expected)];
   const responses=await Promise.all(requests.map(body=>auth(req().post(partner+'/assignments')).send(body)));
   expect(responses.map(r=>r.status).sort((a,b)=>a-b)).toEqual([200,409]);kzRegrant=responses.find(r=>r.status===200)!.body;
   expect(kzRegrant).toMatchObject({assignmentId:kzGrant.assignmentId,generation:3,status:'ACTIVE_JUDGE_CALENDAR'});
   expect((await counts())).toEqual({operations:5,legacyAuthority:0,registrations:0,results:0,fees:0});
   await expect(db.$executeRaw`UPDATE "CountryJudgeAssignmentOperation" SET generation=9 WHERE "operationId"=${kzRegrant.operationId}::uuid`).rejects.toThrow();
   await expect(db.$executeRawUnsafe('TRUNCATE "CountryJudgeAssignmentOperation"')).rejects.toThrow();
   const role=(await db.user.findUniqueOrThrow({where:{id:judge}}));expect(role.role).toBe('PARTICIPANT');
 });
 it('guarded actor erasure preserves judge assignment and anonymizes attribution; later subject erasure removes only its history',async()=>{
   const requestAdmin={user:centralCredential().user,ip:'fixture'} as AuthenticatedRequest;
   // An older deletion path cannot silently null/delete the new receipts.
   await expect(db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('usd.regional_staff_hold_erase_user',${kzAdmin},true)`;await tx.$queryRaw`SELECT set_config('usd.regional_staff_read_erase_user',${kzAdmin},true)`;await tx.$queryRaw`SELECT set_config('usd.country_partner_admin_erase_user',${kzAdmin},true)`;await tx.user.delete({where:{id:kzAdmin}});})).rejects.toThrow();
   const p=await deletion.preview('user',kzAdmin,requestAdmin);expect(p.counts.countryJudgeV2Acts).toBe(3);
   await deletion.remove('user',kzAdmin,{confirmation:p.label,fingerprint:p.fingerprint},requestAdmin);
   const historical=await db.countryJudgeAssignmentOperation.findMany({where:{countryCode:'KZ'}});expect(historical).toHaveLength(3);expect(historical.every(r=>r.actorId===null)).toBe(true);
   await login(judge);expect((await auth(req().get(own),judge).expect(200)).body.items.map((r:any)=>r.assignmentId)).toEqual([kzRegrant.assignmentId]);
   const subject=await deletion.preview('user',judge,requestAdmin);expect(subject.counts.countryJudgeV2Assignments).toBe(5);
   await deletion.remove('user',judge,{confirmation:subject.label,fingerprint:subject.fingerprint},requestAdmin);
   expect(await db.countryJudgeAssignmentOperation.count()).toBe(0);
 });
});
