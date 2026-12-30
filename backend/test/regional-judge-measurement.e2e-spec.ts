import {RegionalJudgeMeasurementController} from '../src/competition-contexts/regional-judge-measurement.controller';
import {writeMeasurementAuthority} from '../src/competition-contexts/regional-judge-measurement-authority';
import {MEASUREMENT_GATE,MEASUREMENT_GATE_VALUE,MEASUREMENT_RELEASE} from '../src/competition-contexts/regional-judge-measurement-policy';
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
import {InspectionsController} from '../src/inspections/inspections.controller';
import {InspectionsService} from '../src/inspections/inspections.service';
import {ResultsController} from '../src/results/results.controller';
import {ResultsService} from '../src/results/results.service';
import {ResultDeletionService} from '../src/results/result-deletion.service';
import {BassRaceTextImportService} from '../src/results/bassrace-text-import.service';
import {EntryFeeAdminController} from '../src/entry-fees/entry-fee-admin.controller';
import {EntryFeeAdminService} from '../src/entry-fees/entry-fee-admin.service';
import {RegionalStaffActivationHoldController} from '../src/competition-contexts/regional-staff-activation-hold.controller';
import {RegionalStaffActiveReadController} from '../src/competition-contexts/regional-staff-active-read.controller';
import {RegionalJudgeInspectionController} from '../src/competition-contexts/regional-judge-inspection.controller';
import {REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_HOLD_GATE_VALUE} from '../src/competition-contexts/regional-staff-activation-hold';
import {REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_GATE_VALUE,REGIONAL_STAFF_READ_RELEASE} from '../src/competition-contexts/regional-staff-active-read';
import {REGIONAL_JUDGE_INSPECTION_GATE,REGIONAL_JUDGE_INSPECTION_GATE_VALUE,REGIONAL_JUDGE_INSPECTION_RELEASE,judgeInspectionPolicyDigest} from '../src/competition-contexts/regional-judge-inspection-policy';
import {regionalStaffPolicyDigest} from '../src/common/regional-staff-activation';
import {AdminDeletionService} from '../src/admin-deletion/admin-deletion.service';
import {RecordsService} from '../src/records/records.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {MediaService} from '../src/media/media.service';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';

jest.setTimeout(30000);
const suite=process.env.USD_REGIONAL_JUDGE_MEASUREMENT_TEST==='1'?describe:describe.skip;
suite('gated private pending measurement actual HTTP and PG18',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService,deletion:AdminDeletionService;
 const admin='judge-create-admin',admin2='judge-create-admin2',judge='judge-create-judge',judge2='judge-create-judge2',outsider='judge-create-other';
 const season='judge-create-season-by',stage='judge-create-stage-by',other='judge-create-stage-by-other',ru='judge-create-stage-ru',intStage='judge-create-stage-int',klass='judge-create-class',direction='judge-create-direction';
 const judgeRev=randomUUID(),judge2Rev=randomUUID(),password='Fixture-password-2027!',release='e'.repeat(40),tokens:Record<string,string>={};
 const legalVersion='fixture-legal-1',protocolVersion=legalVersion+'@legal-document-officialProtocolConsent-fixture',rulesRevision='fixture-rules-1';
 const policy={countryCode:'BY',seriesCode:'USD_BY',legalVersion,protocolVersion,rulesRevision,legalEvidenceDigest:'a'.repeat(64),notificationMode:'PRIVATE_RECORD_ONLY_NO_EXTERNAL_DELIVERY' as const};
 const doc={releaseRevision:release,countries:[policy]},rules={revisionId:rulesRevision,blocks:[{kind:'text',text:'Synthetic rules'}]};
 const originalCwd=process.cwd();let metadataDir:string|undefined;
 const keys=[REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_JUDGE_INSPECTION_GATE,REGIONAL_JUDGE_INSPECTION_RELEASE,MEASUREMENT_GATE,MEASUREMENT_RELEASE] as const,oldEnv=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=admin)=>r.set('Authorization','Bearer '+tokens[id]);
 const pathFor=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/inspection-create-authority`,holdPathFor=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/activation-hold`,calendarPathFor=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/calendar-authority`,path=pathFor(judge),holdPath=holdPathFor(judge),calendarPath=calendarPathFor(judge),writePath='/competition-contexts/regional-staff/judge/vehicle-inspections',capabilityPath='/competition-contexts/regional-staff/judge/inspection-create-capability';
 const login=async(id:string)=>{const response=await req().post('/auth/login').send({email:id+'@example.invalid',password}).expect(201);tokens[id]=response.body.accessToken;return response.body;};
 const write=(body:unknown,id=judge)=>auth(req().post(writePath),id).send(body as object);
 const input=(registrationId:string,status:'PASSED'|'FAILED'='PASSED',notes:string|null=null)=>({operationId:randomUUID(),registrationId,status,notes});
 const reg=(suffix:string)=>'judge-create-reg-'+suffix;
 const actorReq={user:{sub:admin2,role:'ADMIN',sportAuthorityMode:'LEGACY_RU'},ip:'isolated-judge-fixture'} as AuthenticatedRequest;
 let grant:any,grantInput:any;
 const createRegistration=async(suffix:string,n:number,stageId=stage,personOverride?:string,consent=true)=>{
  const id=reg(suffix),person=personOverride??'judge-create-person-'+suffix,owner='judge-create-owner-'+suffix,dt=new Date();
  if(!personOverride){await db.participant.create({data:{id:person,firstName:'Synthetic',lastName:'Fixture',birthDate:new Date('1990-01-01')}});await db.user.create({data:{id:owner,email:owner+'@example.invalid',passwordHash:'fixture',participantId:person,role:'PARTICIPANT',emailVerifiedAt:dt,privacyConsentAt:dt,privacyConsentVersion:'privacy-v'+legalVersion,termsAcceptedAt:dt,termsVersion:'terms-v'+legalVersion,protocolConsentAt:dt,protocolConsentVersion:'protocol-v'+protocolVersion}});}
  await db.car.create({data:{id,participantId:person,brand:'Synthetic',model:'Fixture',registrationNumber:'JI-'+n}});await db.carConfiguration.create({data:{id,carId:id,name:'Synthetic config'}});await db.carConfigurationVersion.create({data:{id,configurationId:id,version:1}});
  await db.registration.create({data:{id,stageId,participantId:person,carId:id,configurationVersionId:id,configurationSnapshot:{configurationId:id,version:1},participantNumber:n,source:'PRE_REGISTRATION',rulesAcceptedAt:dt,rulesVersion:rulesRevision,privacyConsentAt:dt,privacyConsentVersion:consent?'privacy-v'+legalVersion:'old',termsAcceptedAt:dt,termsVersion:'terms-v'+legalVersion,protocolConsentAt:dt,protocolConsentVersion:'protocol-v'+protocolVersion,consentCapturedByUserId:admin}});
  await db.registrationNumber.create({data:{id,stageId,registrationId:id,number:n,isPrimary:true}});await db.registrationClass.create({data:{id,registrationId:id,classId:klass,numberId:id}});return {id,person,owner};
 };
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_regional_judge_measurement'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;if(server.database!=='usd_regional_judge_measurement'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.registration.count()||await db.country.count({where:{code:'BY'}}))throw Error('Verified dedicated empty PostgreSQL 18 database required');
  metadataDir=mkdtempSync(join(tmpdir(),'usd-judge-inspection-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));writeFileSync(join(metadataDir,'usd-regional-judge-inspection-policy.json'),JSON.stringify(doc));process.chdir(metadataDir);
  process.env[REGIONAL_STAFF_HOLD_GATE]=REGIONAL_STAFF_HOLD_GATE_VALUE;process.env[REGIONAL_STAFF_READ_GATE]=REGIONAL_STAFF_READ_GATE_VALUE;process.env[REGIONAL_STAFF_READ_RELEASE]=release;process.env[REGIONAL_JUDGE_INSPECTION_GATE]=REGIONAL_JUDGE_INSPECTION_GATE_VALUE;process.env[REGIONAL_JUDGE_INSPECTION_RELEASE]=release;
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',currencyExponent:2,isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});
  for(const [id,seriesCode,year] of [[season,'USD_BY',2091],['judge-create-season-ru','RU',2092],['judge-create-season-int','INT',2093]] as const)await db.season.create({data:{id,seriesCode,year,name:id,isActive:true,status:'ACTIVE'}});
  for(const [id,seasonId,n,hostCountryCode] of [[stage,season,1,'BY'],[other,season,2,'BY'],[ru,'judge-create-season-ru',1,'RU'],[intStage,'judge-create-season-int',1,'BY']] as const)await db.stage.create({data:{id,seasonId,stageNumber:n,name:id,date:new Date('2091-02-01'),status:'PUBLISHED',hostCountryCode,rulesSnapshot:rules}});
  await db.direction.create({data:{id:direction,name:'Synthetic direction'}});await db.class.create({data:{id:klass,directionId:direction,code:'JUDGE_CREATE_FIXTURE',name:'Synthetic class'}});for(const stageId of [stage,other,ru,intStage])await db.stageClass.create({data:{stageId,classId:klass}});
  const legal={legalApproved:true,legalVersion,ipName:'Synthetic legal entity',privacyText:'Synthetic privacy',consentText:'Synthetic consent',termsText:'Synthetic terms',documents:{officialProtocolConsent:{targetId:'legal-document-officialProtocolConsent-fixture',url:'/fixture.docx'}}};
  await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{},contacts:{email:'fixture@example.invalid'},social:{},seo:{},legal,footer:{},registration:{rulesDocument:{published:{id:rulesRevision,blocks:rules.blocks}}}},update:{legal,contacts:{email:'fixture@example.invalid'},registration:{rulesDocument:{published:{id:rulesRevision,blocks:rules.blocks}}}}});
  const passwordHash=await bcrypt.hash(password,4);for(const id of [admin,admin2,judge,judge2,outsider])await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:[admin,admin2].includes(id)?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date()}});
  await db.regionalStaffAssignmentDraft.create({data:{userId:judge,role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:stage,revision:judgeRev}});await db.regionalStaffAssignmentDraft.create({data:{userId:judge2,role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:stage,revision:judge2Rev}});
  const first=await createRegistration('pass',1);await db.team.create({data:{id:'judge-create-team',name:'Synthetic team',nameKey:'synthetic team'}});await db.teamMembership.create({data:{teamId:'judge-create-team',participantId:first.person,status:'APPROVED'}});await createRegistration('pass2',2,stage,first.person);await createRegistration('fail',3);await createRegistration('race',4);await createRegistration('audit',5);await createRegistration('consent',6,stage,undefined,false);const banned=await createRegistration('sanction',7);await db.disqualification.create({data:{participantId:banned.person,scope:'FORMAT',status:'ACTIVE',reason:'Synthetic',issuedByUserId:admin}});await createRegistration('other',1,other);await createRegistration('ru',9,ru);await createRegistration('int',10,intStage);const existing=await createRegistration('result',11);await db.result.create({data:{registrationId:existing.id,registrationClassId:existing.id,value:150,unit:'DB'}});const shared=await createRegistration('shared',12);await db.participantStageInspection.create({data:{id:'judge-create-shared',participantId:shared.person,stageId:stage,status:'PASSED'}});await db.registration.update({where:{id:shared.id},data:{participantStageInspectionId:'judge-create-shared'}});await createRegistration('fee',13);await createRegistration('revoke-race',14);
  jwt=new JwtService({secret:'disposable-judge-inspection-fixture'});const authService=new AuthService(db,jwt,{} as never),never=()=>{throw Error('unauthorized legacy handler invoked');};deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));
  const mod=await Test.createTestingModule({controllers:[RegionalJudgeMeasurementController,RegionalJudgeInspectionController,RegionalStaffActiveReadController,RegionalStaffActivationHoldController,AuthController,InspectionsController,ResultsController,EntryFeeAdminController],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService},{provide:InspectionsService,useValue:{create:never}},{provide:ResultsService,useValue:{create:never}},{provide:ResultDeletionService,useValue:{}},{provide:BassRaceTextImportService,useValue:{}},{provide:EntryFeeAdminService,useValue:{countries:never}}]}).compile();app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();for(const id of [admin,admin2,judge,judge2,outsider])await login(id);
 });
 afterAll(async()=>{for(const k of keys){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k];}if(app)await app.close();else if(db)await db.$disconnect();process.chdir(originalCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});});
 it('read-only calendar receipt alone denies inspection; separate explicit grant/policy and fresh login required',async()=>{
  await write(input(reg('pass')),outsider).expect(403);
  await auth(req().post(holdPath)).send({kind:'PREPARED_HOLD',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,role:'JUDGE',countryCode:'BY',seriesCode:'USD_BY',stageId:stage,draftRevision:judgeRev,policyDigest:regionalStaffPolicyDigest('JUDGE',stage)}).expect(200);
  const prep=(await auth(req().get(calendarPath)).expect(200)).body.preparation;await auth(req().post(calendarPath)).send({kind:'ACTIVE_READ_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,holdOperationId:prep.holdOperationId,holdReceiptDigest:prep.holdReceiptDigest,draftRevision:prep.draftRevision,readPolicyDigest:prep.readPolicyDigest}).expect(200);await login(judge);
  await write(input(reg('pass'))).expect(403);await auth(req().get(capabilityPath),judge).expect(403);await auth(req().get(writePath+'/number/1'),judge).expect(403);await auth(req().get('/competition-contexts/regional-staff/read/calendar'),judge).expect(200);
  const candidate=(await auth(req().get(path)).expect(200)).body.preparation;expect(candidate.policyDigest).toBe(judgeInspectionPolicyDigest(policy));grantInput={kind:'ACTIVE_INSPECTION_CREATE',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId:candidate.calendarOperationId,calendarReceiptDigest:candidate.calendarReceiptDigest,draftRevision:candidate.draftRevision,policyDigest:candidate.policyDigest};
  const old=process.env[REGIONAL_JUDGE_INSPECTION_RELEASE];process.env[REGIONAL_JUDGE_INSPECTION_RELEASE]='d'.repeat(40);try{await auth(req().post(path)).send(grantInput).expect(503);}finally{process.env[REGIONAL_JUDGE_INSPECTION_RELEASE]=old;}
  writeFileSync(join(metadataDir!,'usd-regional-judge-inspection-policy.json'),JSON.stringify({releaseRevision:release,countries:[]}));try{await auth(req().post(path)).send(grantInput).expect(403);}finally{writeFileSync(join(metadataDir!,'usd-regional-judge-inspection-policy.json'),JSON.stringify(doc));}
  grant=(await auth(req().post(path)).send(grantInput).expect(200)).body;expect(grant).toMatchObject({status:'ACTIVE_INSPECTION_CREATE',generation:1,revokedSessionCount:1,globalAuthority:false,resultWriteAuthorized:false});await auth(req().get('/auth/me'),judge).expect(401);await login(judge);
  await auth(req().post('/inspections'),judge).send(input(reg('pass'))).expect(403);await auth(req().post('/results'),judge).send({}).expect(403);await auth(req().get('/entry-fees/admin/countries'),judge).expect(403);expect(await db.userSeriesRoleGrant.count()).toBe(0);expect(await db.userStageRoleGrant.count()).toBe(0);expect((await auth(req().get(capabilityPath),judge).expect(200)).body).toMatchObject({role:'JUDGE',countryCode:'BY',stageId:stage,inspectionCreateCapability:true,requiresExactTarget:true,resultWriteAuthorized:false});expect((await auth(req().get(path)).expect(200)).body.currentInspectionAuthority).toBe('ELIGIBLE');
 });

 const measurePath='/competition-contexts/regional-staff/judge/measurement-candidates',mCapability='/competition-contexts/regional-staff/judge/measurement-capture-capability',mGrantPath='/competition-contexts/admin/regional-staff/users/'+judge+'/measurement-capture-authority';
 const measurement=(suffix:string,operationId=randomUUID(),value='151.234')=>({operationId,registrationId:reg(suffix),registrationClassId:reg(suffix),value,confirmed:true});
 const capture=(body:unknown,actor=judge)=>auth(req().post(measurePath),actor).send(body as object);
 let mGrant:any,mInput:any;const countCandidates=async()=>Number((await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "RegionalJudgeMeasurementCandidate"`)[0].count);
 it('requires a separate release and positive authority; capture is private pending measurement only',async()=>{
  await write(input(reg('pass'))).expect(200);await capture(measurement('pass')).expect(503);
  process.env[MEASUREMENT_GATE]=MEASUREMENT_GATE_VALUE;process.env[MEASUREMENT_RELEASE]=release;
  expect((await auth(req().get(mGrantPath)).expect(200)).body.preparation).toBeNull();
  writeFileSync(join(metadataDir!,'usd-regional-judge-measurement-policy.json'),JSON.stringify({releaseRevision:release,countries:[{countryCode:'BY',seriesCode:'USD_BY',inspectionPolicyDigest:judgeInspectionPolicyDigest(policy),legalEvidenceDigest:'b'.repeat(64),mode:'PRIVATE_PENDING_NO_RESULT'}]}));
  await capture(measurement('pass')).expect(403);await auth(req().get(mCapability),judge).expect(403);await auth(req().get(measurePath+'/number/1'),judge).expect(403);const prep=(await auth(req().get(mGrantPath)).expect(200)).body.preparation;
  mInput={kind:'ACTIVE_MEASUREMENT_CAPTURE',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,inspectionOperationId:prep.inspectionOperationId,inspectionReceiptDigest:prep.inspectionReceiptDigest,policyDigest:prep.policyDigest};
  mGrant=(await auth(req().post(mGrantPath)).send(mInput).expect(200)).body;
  await capture(measurement('pass')).expect(401);await login(judge);
  expect((await auth(req().get(mCapability),judge).expect(200)).body).toMatchObject({stageId:stage,countryCode:'BY',measurementCaptureCapability:true,resultWriteAuthorized:false});
  const sticker=(await auth(req().get(measurePath+'/number/1'),judge).expect(200)).body;expect(sticker).toMatchObject({registrationId:reg('pass'),matchedNumber:1,classes:[{registrationClassId:reg('pass'),unit:'DB',canCapture:true,measurement:null}]});expect(sticker).not.toHaveProperty('participant');
  await auth(req().get(measurePath+'/number/01'),judge).expect(400);await auth(req().get(measurePath+'/number/8'),judge).expect(404);await auth(req().get(measurePath+'/number/1?countryCode=RU'),judge).expect(400);
  const missing=randomUUID();expect((await auth(req().get(measurePath+'/operations/'+missing),judge).expect(200)).body).toMatchObject({status:'NOT_FOUND',operationId:missing});await auth(req().get(measurePath+'/operations/'+missing),outsider).expect(403);
  const inputM=measurement('pass'),before=await db.result.count(),records=await db.record.count();
  const saved=(await capture(inputM).expect(200)).body;expect(saved).toMatchObject({status:'PENDING_MEASUREMENT',value:'151.234',unit:'DB',resultWriteAuthorized:false,recordWriteAuthorized:false,rankingAuthorized:false,publicationAuthorized:false,replayed:false});
  expect((await capture(inputM).expect(200)).body).toEqual({...saved,replayed:true});expect((await auth(req().get(measurePath+'/operations/'+inputM.operationId),judge).expect(200)).body).toMatchObject({status:'COMMITTED',measurement:{...saved,replayed:true}});expect((await auth(req().get(measurePath+'/number/1'),judge).expect(200)).body.classes[0]).toMatchObject({canCapture:false,blockedReason:'REGIONAL_JUDGE_MEASUREMENT_ALREADY_CAPTURED',measurement:{...saved,replayed:true}});await capture({...inputM,value:'152'}).expect(409);await capture(measurement('pass')).expect(409);
  expect(await countCandidates()).toBe(1);expect(await db.result.count()).toBe(before);expect(await db.record.count()).toBe(records);
 });
 it('denies foreign, mismatched class, failed or absent inspection; fresh legal and sanction evidence required',async()=>{
  for(const suffix of ['other','ru','int'])await capture(measurement(suffix)).expect(404);
  await capture({...measurement('pass'),registrationClassId:reg('pass2')}).expect(404);
  await capture(measurement('race')).expect(409);await write(input(reg('fail'),'FAILED','Synthetic')).expect(200);await capture(measurement('fail')).expect(409);
  await write(input(reg('pass2'))).expect(200);await db.user.update({where:{id:'judge-create-owner-pass'},data:{protocolConsentRevokedAt:new Date()}});await capture(measurement('pass2')).expect(409);await auth(req().get(measurePath+'/number/2'),judge).expect(409);
  await db.user.update({where:{id:'judge-create-owner-pass'},data:{protocolConsentRevokedAt:null}});await db.disqualification.create({data:{participantId:'judge-create-person-pass',scope:'FORMAT',status:'ACTIVE',reason:'Synthetic',issuedByUserId:admin}});await capture(measurement('pass2')).expect(409);
  expect(await countCandidates()).toBe(1);
 });
 it('same class concurrent capture gives one receipt; audit failure rolls back; fee history blocks',async()=>{
  await write(input(reg('race'))).expect(200);const a=await Promise.all([capture(measurement('race')),capture(measurement('race'))]);expect(a.map(r=>r.status).sort((a,b)=>a-b)).toEqual([200,409]);
  await write(input(reg('audit'))).expect(200);await db.$executeRawUnsafe(`CREATE FUNCTION fixture_measure_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='REGIONAL_JUDGE_PRIVATE_MEASUREMENT_CAPTURED' THEN RAISE EXCEPTION 'fixture audit rejection'; END IF; RETURN NEW; END $$`);
  await db.$executeRawUnsafe('CREATE TRIGGER fixture_measure_fail BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_measure_fail()');
  try{const failed=measurement('audit');await capture(failed).expect(500);expect((await auth(req().get(measurePath+'/operations/'+failed.operationId),judge).expect(200)).body.status).toBe('NOT_FOUND');expect(await countCandidates()).toBe(2);}finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_measure_fail ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_measure_fail()');}
  await write(input(reg('fee'))).expect(200);await db.countryEntryFeeTariffVersion.create({data:{id:randomUUID(),countryCode:'BY',revision:1,currencyCode:'BYN',currencyExponent:2,enabled:false,baseMinor:0,additionalClassMinor:0}});await capture(measurement('fee')).expect(409);
 });
 it('gate-off revoke is terminal; old deletion markers cannot erase new receipt; confirmed erasure removes pending records only',async()=>{
  delete process.env[MEASUREMENT_GATE];await capture(measurement('audit')).expect(503);
  const revoke={...mInput,kind:'REVOKED_MEASUREMENT_CAPTURE',operationId:randomUUID(),expectedGeneration:1,previousOperationId:mGrant.operationId,previousReceiptDigest:mGrant.receiptDigest};
  const claims=jwt.verify<{sub:string;fid:string;exp:number}>(tokens[admin]);const credential={user:{sub:claims.sub,role:'ADMIN' as const,sportAuthorityMode:'LEGACY_RU' as const},authenticatedSessionFamilyId:claims.fid,authenticatedAccessExpiresAt:claims.exp*1000};
  let entered!:()=>void,releaseTx!:()=>void;const enteredPromise=new Promise<void>(r=>entered=r),releasePromise=new Promise<void>(r=>releaseTx=r);
  const pending=db.$transaction(async tx=>{const enlisted={$transaction:async (run:(client:typeof tx)=>Promise<unknown>)=>run(tx)} as unknown as Pick<PrismaService,'$transaction'>;const receipt=await writeMeasurementAuthority(enlisted,credential,judge,revoke);expect(receipt.status).toBe('REVOKED_MEASUREMENT_CAPTURE');entered();await releasePromise;},{isolationLevel:'ReadCommitted',timeout:15000});
  await enteredPromise;process.env[MEASUREMENT_GATE]=MEASUREMENT_GATE_VALUE;
  try{const response=await capture(measurement('audit'));expect([401,403,409]).toContain(response.status);expect(response.body.code).not.toBe('REGIONAL_JUDGE_FEE_STAGE_UNSUPPORTED');}finally{releaseTx();await pending;}
  await login(judge);await capture(measurement('audit')).expect(403);await auth(req().get(mCapability),judge).expect(403);await auth(req().get(measurePath+'/operations/'+randomUUID()),judge).expect(403);
  await expect(db.$transaction(async tx=>{await tx.$executeRaw`DELETE FROM "RegionalJudgeMeasurementCandidate" WHERE "actorId"=${judge}`;})).rejects.toThrow();
  await expect(db.$executeRawUnsafe('TRUNCATE "RegionalJudgeMeasurementCandidate"')).rejects.toThrow();
  const preview=await deletion.preview('user',judge,actorReq);expect(preview.counts).toMatchObject({regionalMeasurementReceipts:2,regionalMeasurementCandidates:2});const resultCount=await db.result.count();
  await deletion.remove('user',judge,{confirmation:preview.label,fingerprint:preview.fingerprint},actorReq);
  expect(await countCandidates()).toBe(0);expect(await db.result.count()).toBe(resultCount);expect((await db.inspection.findUniqueOrThrow({where:{registrationId:reg('pass')}})).status).toBe('PASSED');
 });
});
