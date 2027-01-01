import {writeNationalCorrectionDossier,CORRECTION_REVISION_GATE,CORRECTION_REVISION_GATE_VALUE,CORRECTION_REVISION_RELEASE_SHA} from '../src/competition-contexts/country-official-correction-revision';
import {previewNationalOfficialCorrection,CORRECTION_PREVIEW_GATE,CORRECTION_PREVIEW_GATE_VALUE,CORRECTION_PREVIEW_RELEASE_SHA} from '../src/competition-contexts/country-official-correction-preview';
import {assertNationalSanctionImpactNative} from './national-sanction-impact-native';
import {readNationalOfficialChainEvidence} from '../src/competition-contexts/country-official-protocol-chain-evidence';
import {verifyNationalOfficialChain} from '../src/competition-contexts/country-official-protocol-chain';
import {readSecondProtocolPublication} from '../src/competition-contexts/country-second-official-protocol-receipt';
import {readSubsequentProtocolPublication} from '../src/competition-contexts/country-subsequent-official-protocol-receipt';
import {previewNextOfficialProtocol,writeNextOfficialProtocol,reviewHistoricalNationalProtocol,NEXT_PROTOCOL_GATE,NEXT_PROTOCOL_GATE_VALUE,NEXT_PROTOCOL_RELEASE_SHA} from '../src/competition-contexts/country-subsequent-official-preparation';
import {previewSecondOfficialProtocol,writeSecondOfficialProtocol,REPEAT_PROTOCOL_GATE,REPEAT_PROTOCOL_GATE_VALUE,REPEAT_PROTOCOL_RELEASE_SHA} from '../src/competition-contexts/country-repeat-official-preparation';
import {readSecondNationalPriorEvidence} from '../src/competition-contexts/country-repeat-official-prior-evidence';
import {publishWithStaleSanctionProbe,assertCountryOfficialRetentionNative} from './country-official-retention-native';
import {NationalIntakeV2Controller} from '../src/competition-contexts/national-intake-v2.controller';
import {readCountryNationalAdmissionWitness} from '../src/competition-contexts/country-national-admission-witness';
import {countryStageTerminalProof,assertCountryStageIntakeConfigured} from '../src/competition-contexts/country-partner-stage-registration-proof';
import {readCountryFirstOfficialProtocolPublication} from '../src/competition-contexts/country-first-official-protocol-receipt';
import {previewFirstOfficialProtocol,writeFirstOfficialProtocol,FIRST_PROTOCOL_GATE,FIRST_PROTOCOL_GATE_VALUE,FIRST_PROTOCOL_RELEASE_SHA} from '../src/competition-contexts/country-first-official-protocol';
import {CountryJudgeOperationsV2Controller} from '../src/competition-contexts/country-judge-operations-v2.controller';
import {CountryJudgeAssignmentV2Controller} from '../src/competition-contexts/country-judge-assignment-v2.controller';
import {validateCountryJudgeMeasurementForPublication} from '../src/competition-contexts/country-judge-measurement-v2';
import {countryJudgeInspectionPolicyDigest} from '../src/competition-contexts/country-judge-operations-v2-authority';
import {writeCountryStageRegistration} from '../src/competition-contexts/country-partner-stage-registration';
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
import type {Prisma} from '../src/generated/prisma/client';
import {JwtAuthGuard} from '../src/auth/jwt-auth.guard';
import {RolesGuard} from '../src/auth/roles.guard';
import {AuthController} from '../src/auth/auth.controller';
import {AuthService} from '../src/auth/auth.service';
import {RegionalStaffActiveReadController} from '../src/competition-contexts/regional-staff-active-read.controller';
import {RegionalStaffActivationHoldController} from '../src/competition-contexts/regional-staff-activation-hold.controller';
import {CountryPartnerCalendarPublicationController} from '../src/competition-contexts/country-partner-calendar-publication.controller';
import {PublicCalendarV1Controller} from '../src/competition-contexts/public-calendar-v1.controller';
import {COUNTRY_ZONE_POLICY_GATE,COUNTRY_ZONE_POLICY_VALUE,COUNTRY_ZONE_POLICY_SHA,COUNTRY_CALENDAR_PUBLICATION_GATE,COUNTRY_CALENDAR_PUBLICATION_VALUE,COUNTRY_CALENDAR_PUBLICATION_SHA} from '../src/competition-contexts/country-partner-calendar-zone-policy';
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
import {RecordsService} from '../src/records/records.service';
import {ResultsRankingService} from '../src/results/results-ranking.service';
import {MediaService} from '../src/media/media.service';
import {REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_GATE_VALUE,REGIONAL_STAFF_READ_RELEASE} from '../src/competition-contexts/regional-staff-active-read';
import {REGIONAL_STAFF_HOLD_GATE,REGIONAL_STAFF_HOLD_GATE_VALUE} from '../src/competition-contexts/regional-staff-activation-hold';
import {regionalStaffPolicyDigest} from '../src/common/regional-staff-activation';
import {PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_GATE_VALUE,PARTNER_EVENT_DRAFT_RELEASE_SHA} from '../src/competition-contexts/partner-event-draft';
import type {AuthenticatedRequest} from '../src/auth/authenticated-request';

// Only the fully opted-in synthetic combined fixture has additional read-only proofs.
jest.setTimeout(process.env.USD_COUNTRY_OFFICIAL_CORRECTION_REVISION_TEST==='1'||process.env.USD_COUNTRY_GENERAL_SANCTION_ALIAS_PUBLICATION_TEST==='1'?90000:process.env.USD_COUNTRY_OFFICIAL_CORRECTION_TEST==='1'&&process.env.USD_NATIONAL_SANCTION_IMPACT_NATIVE_TEST==='1'?60000:30000);
const suite=process.env.USD_COUNTRY_FIRST_OFFICIAL_PROTOCOL_TEST==='1'?describe:describe.skip;
suite('first official national protocol internal writer / actual PG18',()=>{
 let db:PrismaService,app:INestApplication,jwt:JwtService,deletion:AdminDeletionService;
 const admin='proposal-admin',admin2='proposal-admin2',a='proposal-partner-a',b='proposal-partner-b',judge='proposal-judge',outsider='proposal-outsider',kz='proposal-partner-kz';
 const season='proposal-season-by',foreign='proposal-season-kz',intSeason='proposal-season-int',stage='proposal-stage-by';
 const revA=randomUUID(),revB=randomUUID(),revJudge=randomUUID(),revKz=randomUUID(),password='Fixture-password-2027!',release='e'.repeat(40),tokens:Record<string,string>={};
 const previousCwd=process.cwd();let metadataDir:string|undefined;
 const gateKeys=['USD_ENTRY_FEES_ENABLED','USD_NATIONAL_INTAKE_V2','USD_NATIONAL_INTAKE_V2_RELEASE_SHA',FIRST_PROTOCOL_GATE,FIRST_PROTOCOL_RELEASE_SHA,REPEAT_PROTOCOL_GATE,REPEAT_PROTOCOL_RELEASE_SHA,NEXT_PROTOCOL_GATE,NEXT_PROTOCOL_RELEASE_SHA,REGIONAL_STAFF_READ_GATE,REGIONAL_STAFF_READ_RELEASE,REGIONAL_STAFF_HOLD_GATE,PARTNER_EVENT_DRAFT_GATE,PARTNER_EVENT_DRAFT_RELEASE_SHA,COUNTRY_PARTNER_ADMIN_GATE,COUNTRY_PARTNER_ADMIN_RELEASE_SHA,'USD_FOREIGN_SEASON_DRAFT_RELEASE',COUNTRY_ZONE_POLICY_GATE,COUNTRY_ZONE_POLICY_SHA,COUNTRY_CALENDAR_PUBLICATION_GATE,COUNTRY_CALENDAR_PUBLICATION_SHA,'USD_PUBLIC_CALENDAR_RELEASE','USD_PUBLIC_CALENDAR_SERIES_CODES','USD_COUNTRY_STAGE_REGISTRATION','USD_COUNTRY_STAGE_REGISTRATION_RELEASE_SHA','USD_COUNTRY_JUDGE_ASSIGNMENTS_RELEASE','USD_COUNTRY_JUDGE_ASSIGNMENTS_RELEASE_SHA','USD_COUNTRY_JUDGE_OPERATIONS_RELEASE','USD_COUNTRY_JUDGE_OPERATIONS_RELEASE_SHA'] as const,oldEnv=Object.fromEntries(gateKeys.map(k=>[k,process.env[k]]));
 const path=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/national-stage-admin-authority`,calendarPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/calendar-authority`,holdPath=(id:string)=>`/competition-contexts/admin/regional-staff/users/${id}/activation-hold`,stages='/competition-contexts/partner/stages';
 const req=()=>request(app.getHttpServer());const auth=(r:request.Test,id=admin)=>r.set('Authorization','Bearer '+tokens[id]);
 const login=async(id:string)=>{const response=await req().post('/auth/login').send({email:id+'@example.invalid',password}).expect(201);tokens[id]=response.body.accessToken;return response.body;};
 const grantInput=async(id:string)=>{const {body}=await auth(req().get(path(id))).expect(200);expect(body.status).toBe('NONE');expect(body.preparation).not.toBeNull();const {calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest}=body.preparation;return {kind:'ACTIVE_COUNTRY_ADMIN',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,calendarOperationId,calendarReceiptDigest,draftRevision,policyDigest};};
 const calendarActivate=async(id:string,role:'PARTNER'|'JUDGE',stageId:string|null,rev:string,countryCode='BY',seriesCode='USD_BY')=>{
  await auth(req().post(holdPath(id))).send({kind:'PREPARED_HOLD',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,role,countryCode,seriesCode,stageId,draftRevision:rev,policyDigest:regionalStaffPolicyDigest(role,stageId)}).expect(200);
  const {body}=await auth(req().get(calendarPath(id))).expect(200);const {holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}=body.preparation;
  await auth(req().post(calendarPath(id))).send({kind:'ACTIVE_READ_ONLY',operationId:randomUUID(),expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,holdOperationId,holdReceiptDigest,draftRevision,readPolicyDigest}).expect(200);await login(id);
 };
 const localDate=new Date(Date.now()+3*3600000).toISOString().slice(0,10),localYear=Number(localDate.slice(0,4));
 const createInput=(name='Synthetic event')=>({operationId:randomUUID(),seasonId:season,name,city:'Synthetic city',calendarDate:localDate});
 const counts=async()=>({countryAuthorities:await db.countryPartnerAdminAuthority.count(),stageOperations:await db.countryPartnerStageOperation.count(),calendarPublications:await db.countryPartnerStageCalendarPublication.count(),zonePolicies:await db.countryPartnerCalendarZonePolicy.count(),proposals:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftProposal"`)[0].count,operations:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftOperation"`)[0].count,authority:(await db.$queryRaw<{count:number}[]>`SELECT count(*)::int AS count FROM "PartnerEventDraftAuthority"`)[0].count,stage:await db.stage.count(),roles:await db.role.count(),seriesGrants:await db.userSeriesRoleGrant.count(),stageGrants:await db.userStageRoleGrant.count(),fees:await db.entryFeeParticipationCycle.count()});
 const adminRequest={user:{sub:admin2,role:'ADMIN',sportAuthorityMode:'LEGACY_RU'},ip:'isolated-proposal-fixture'} as AuthenticatedRequest;
 beforeAll(async()=>{
  const url=new URL(process.env.DATABASE_URL??'postgresql://invalid');if(!['postgresql:','postgres:'].includes(url.protocol)||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/usd_country_first_official_proto_test'||url.search||url.hash||process.env.USD_VENUE_LAN_MODE==='true')throw Error('Use an empty disposable central loopback database');
  db=new PrismaService();const [server]=await db.$queryRaw<{database:string;version:number}[]>`SELECT current_database() AS database,current_setting('server_version_num')::int AS version`;if(server.database!=='usd_country_first_official_proto_test'||server.version<180000||server.version>=190000||await db.user.count()||await db.stage.count()||await db.season.count()||await db.country.count({where:{code:'BY'}})||(await counts()).proposals||await db.countryPartnerStageCalendarPublication.count()||await db.countryPartnerCalendarZonePolicy.count())throw Error('Verified dedicated empty PostgreSQL 18 database required');
  metadataDir=mkdtempSync(join(tmpdir(),'usd-partner-event-release-'));writeFileSync(join(metadataDir,'usd-release.json'),JSON.stringify({revision:release}));process.chdir(metadataDir);
  process.env[REGIONAL_STAFF_READ_GATE]=REGIONAL_STAFF_READ_GATE_VALUE;process.env[REGIONAL_STAFF_READ_RELEASE]=release;process.env[REGIONAL_STAFF_HOLD_GATE]=REGIONAL_STAFF_HOLD_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_GATE]=PARTNER_EVENT_DRAFT_GATE_VALUE;process.env[PARTNER_EVENT_DRAFT_RELEASE_SHA]=release;process.env[COUNTRY_PARTNER_ADMIN_RELEASE_SHA]=release;process.env[COUNTRY_PARTNER_ADMIN_GATE]=COUNTRY_PARTNER_ADMIN_GATE_VALUE;process.env.USD_FOREIGN_SEASON_DRAFT_RELEASE='POST_CONTRACT_ROLLBACK_RETIRED_V1';process.env[COUNTRY_ZONE_POLICY_SHA]=release;process.env[COUNTRY_CALENDAR_PUBLICATION_SHA]=release;delete process.env[COUNTRY_ZONE_POLICY_GATE];delete process.env[COUNTRY_CALENDAR_PUBLICATION_GATE];delete process.env.USD_PUBLIC_CALENDAR_RELEASE;delete process.env.USD_PUBLIC_CALENDAR_SERIES_CODES;
  await db.country.create({data:{code:'BY',name:'Synthetic BY',currencyCode:'BYN',isEnabled:true}});await db.competitionSeries.create({data:{code:'USD_BY',countryCode:'BY',name:'Synthetic BY',kind:'NATIONAL',isEnabled:true}});await db.country.update({where:{code:'KZ'},data:{isEnabled:true}});await db.competitionSeries.update({where:{code:'KZ'},data:{isEnabled:true}});
  for(const [id,seriesCode,year,status,isActive] of [[season,'USD_BY',localYear,'ACTIVE',true],[foreign,'KZ',2092,'ACTIVE',true],[intSeason,'INT',2093,'ACTIVE',true],['proposal-season-draft','USD_BY',2094,'DRAFT',false]] as const)await db.season.create({data:{id,seriesCode,year,name:id,status,isActive}});
  await db.stage.create({data:{id:stage,seasonId:season,name:'Synthetic published stage',stageNumber:1,date:new Date(localDate+'T12:00:00Z'),status:'PUBLISHED',hostCountryCode:'BY'}});
  const passwordHash=await bcrypt.hash(password,4);for(const id of [admin,admin2,a,b,judge,outsider,kz])await db.user.create({data:{id,email:id+'@example.invalid',passwordHash,role:[admin,admin2].includes(id)?'ADMIN':'PARTICIPANT',emailVerifiedAt:new Date()}});
  for(const [userId,role,stageId,revision] of [[a,'PARTNER',null,revA],[b,'PARTNER',null,revB],[judge,'JUDGE',stage,revJudge]] as const)await db.regionalStaffAssignmentDraft.create({data:{userId,role,countryCode:'BY',seriesCode:'USD_BY',stageId,revision}});
  await db.regionalStaffAssignmentDraft.create({data:{userId:kz,role:'PARTNER',countryCode:'KZ',seriesCode:'KZ',stageId:null,revision:revKz}});
  jwt=new JwtService({secret:'disposable-partner-event-fixture-secret'});const authService=new AuthService(db,jwt,{} as never),never=()=>{throw Error('unauthorized handler was invoked');};
  deletion=new AdminDeletionService(db,new RecordsService(db),new ResultsRankingService(db),new MediaService(db));
  const mod=await Test.createTestingModule({controllers:[NationalIntakeV2Controller,CountryJudgeOperationsV2Controller,CountryJudgeAssignmentV2Controller,CountryPartnerCalendarPublicationController,PublicCalendarV1Controller,CountryPartnerStagesController,PartnerEventDraftController,RegionalStaffActiveReadController,RegionalStaffActivationHoldController,AuthController,CompetitionContextsController,EntryFeeAdminController,ResultsController],providers:[{provide:PrismaService,useValue:db},{provide:AuthService,useValue:authService},{provide:CompetitionContextsService,useValue:{adminCatalog:never,createScopedStageDraft:never}},{provide:EntryFeeAdminService,useValue:{countries:never}},{provide:ResultsService,useValue:{findByStageAdmin:never,create:never}},{provide:ResultDeletionService,useValue:{}},{provide:BassRaceTextImportService,useValue:{preview:never}}]}).compile();
  app=mod.createNestApplication();const reflector=mod.get(Reflector);app.useGlobalGuards(new JwtAuthGuard(jwt,reflector,db),new RolesGuard(reflector,db));app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.init();await app.listen(0,'127.0.0.1');
  for(const id of [admin,admin2,a,b,judge,outsider,kz])await login(id);
 });
 afterAll(async()=>{for(const k of gateKeys){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k];}if(app)await app.close();else if(db)await db.$disconnect();process.chdir(previousCwd);if(metadataDir)rmSync(metadataDir,{recursive:true,force:true});});


 const policyPath=(country='BY')=>'/competition-contexts/admin/countries/'+country+'/partner-calendar-zone-policy';
 const publishPath=(id:string)=>stages+'/'+id+'/calendar-publication';
 const publicPath='/competition-contexts/public/calendar-v1/stages?seriesCode=USD_BY&seasonId='+season;
 const zoneInput=(zones:string[],expectedRevision:string|null=null,expectedReceiptDigest:string|null=null)=>({operationId:randomUUID(),expectedRevision,expectedReceiptDigest,zones});
 const publishInput=(target:any,policy:any)=>({operationId:randomUUID(),expectedRevision:target.revision,zonePolicyRevision:policy.revision,timeZone:'Europe/Minsk',localTime:'00:00',startsAt:target.calendarDate+'T00:00:00+03:00'});
 let policy:any,draft:any,published:any,publishBody:any;
 it('central country policy is explicit, versioned and independent of a direct stage; no partner may administer it',async()=>{
  for(const [actor,role,stageId,revision,countryCode,seriesCode] of [[a,'PARTNER',null,revA,'BY','USD_BY'],[b,'PARTNER',null,revB,'BY','USD_BY'],[kz,'PARTNER',null,revKz,'KZ','KZ']] as const){
   await calendarActivate(actor,role,stageId,revision,countryCode,seriesCode);await auth(req().post(path(actor))).send(await grantInput(actor)).expect(200);await login(actor);
  }
  const [index]=await db.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."Season_year_key"') IS NOT NULL AS present`;
  if(index.present)await db.$executeRawUnsafe('DROP INDEX public."Season_year_key"');
  draft=(await auth(req().post(stages),a).send(createInput('Calendar only')).expect(200)).body;
  expect((await auth(req().get(publishPath(draft.id)),a).expect(200)).body).toMatchObject({publishAuthorized:false,blocker:'RELEASE_DISABLED',calendarOnly:true,registrationAuthorized:false});
  const first=zoneInput(['Europe/Minsk','Europe/Berlin']);
  await auth(req().post(policyPath())).send(first).expect(503);
  process.env[COUNTRY_ZONE_POLICY_GATE]=COUNTRY_ZONE_POLICY_VALUE;
  await auth(req().post(policyPath()),a).send(first).expect(403);
  await auth(req().post(policyPath('RU'))).send(first).expect(400);
  await auth(req().post(policyPath())).send(zoneInput(['Europe/NoSuchCity'])).expect(400);
  await auth(req().post(policyPath())).send(zoneInput(['Europe/Minsk','Europe/Minsk'])).expect(400);
  await auth(req().post(policyPath())).send({...first,seriesCode:'INT'}).expect(400);
  policy=(await auth(req().post(policyPath())).send(first).expect(200)).body;
  expect(policy).toMatchObject({countryCode:'BY',seriesCode:'USD_BY',revision:first.operationId,zones:['Europe/Berlin','Europe/Minsk'],generation:1,replayed:false});
  expect((await auth(req().post(policyPath())).send(first).expect(200)).body.replayed).toBe(true);
  await auth(req().post(policyPath())).send(zoneInput(['Europe/Minsk','UTC'])).expect(409);
  expect((await auth(req().get(policyPath('KZ'))).expect(200)).body.zones).toEqual([]);
  await auth(req().post(publishPath(draft.id)),a).send(publishInput(draft,policy)).expect(503);
 });
 it('direct assignment, exact configured stage, in-person payment, inspection and pending measurement, replay and revocation',async()=>{
   process.env[COUNTRY_CALENDAR_PUBLICATION_GATE]=COUNTRY_CALENDAR_PUBLICATION_VALUE;
   published=(await auth(req().post(publishPath(draft.id)),a).send(publishInput(draft,policy)).expect(200)).body;
   const targetId='legal-document-officialProtocolConsent-fixture',pubId='legal-document-photoProfileConsent-fixture',legalVersion='fixture-v1',protocolVersion=legalVersion+'@'+targetId,rulesRevision='fixture-rules';
   const legal={legalApproved:true,legalVersion,ipName:'Synthetic owner',privacyText:'Synthetic privacy',consentText:'Synthetic consent',termsText:'Synthetic terms',documents:{officialProtocolConsent:{targetId,url:'/synthetic.docx'},photoProfileConsent:{targetId:pubId,url:'/synthetic-photo.docx'}}};
   const dt=new Date(),blocks=[{type:'text',text:'Synthetic rules'}];
   await db.siteSettings.upsert({where:{id:'default'},create:{id:'default',branding:{},homepage:{},stream:{},liveResults:{},navigation:{},contacts:{email:'test@example.invalid'},social:{},seo:{},legal,footer:{},registration:{rulesDocument:{published:{id:rulesRevision,blocks}}}},update:{legal,contacts:{email:'test@example.invalid'},registration:{rulesDocument:{published:{id:rulesRevision,blocks}}}}});
   const intakePolicy={countryCode:'BY',seriesCode:'USD_BY',legalVersion,protocolVersion,rulesRevision,legalEvidenceDigest:'a'.repeat(64)};
   const inspectionPolicy={...intakePolicy,notificationMode:'PRIVATE_RECORD_ONLY_NO_EXTERNAL_DELIVERY' as const};
   writeFileSync(join(metadataDir!,'usd-national-intake-preview-policy.json'),JSON.stringify({releaseRevision:release,countries:[intakePolicy]}));
   writeFileSync(join(metadataDir!,'usd-regional-judge-inspection-policy.json'),JSON.stringify({releaseRevision:release,countries:[inspectionPolicy]}));
   writeFileSync(join(metadataDir!,'usd-regional-judge-measurement-policy.json'),JSON.stringify({releaseRevision:release,countries:[{countryCode:'BY',seriesCode:'USD_BY',inspectionPolicyDigest:countryJudgeInspectionPolicyDigest(inspectionPolicy),legalEvidenceDigest:'b'.repeat(64),mode:'PRIVATE_PENDING_NO_RESULT'}]}));
   process.env.USD_COUNTRY_STAGE_REGISTRATION='country-stage-registration-v1';process.env.USD_COUNTRY_STAGE_REGISTRATION_RELEASE_SHA=release;
   const d=await db.direction.create({data:{name:'Synthetic direction'}}),c=await db.class.create({data:{name:'Synthetic class',code:'JUDGE_OP_TEST',directionId:d.id,unit:'DB'}});
   const token=jwt.verify<{sub:string;fid:string;exp:number}>(tokens[a]);
   const credential={user:{sub:token.sub,role:'PARTICIPANT' as const,sportAuthorityMode:'SCOPED' as const},authenticatedSessionFamilyId:token.fid,authenticatedAccessExpiresAt:token.exp*1000};
   const opened=await writeCountryStageRegistration(db,credential,draft.id,{operationId:randomUUID(),expectedRevision:published.revision,action:'OPEN',classes:[{classId:c.id,participantLimit:12}],registrationStartsAt:new Date(Date.parse(localDate+'T00:00:00+03:00')-86400000).toISOString(),registrationEndsAt:new Date(Date.parse(localDate+'T00:00:00+03:00')+86399999).toISOString()});
   const profile=await db.participant.create({data:{id:'judge-ops-public',firstName:'Synthetic',lastName:'Judge',isPublic:true,publicationConsent:{identity:true},publicationConsentAt:dt,publicationConsentVersion:'publication-v'+legalVersion+'@'+pubId}});
   await db.user.update({where:{id:outsider},data:{participantId:profile.id}});
   process.env.USD_COUNTRY_JUDGE_ASSIGNMENTS_RELEASE='country-judge-assignments-v2';process.env.USD_COUNTRY_JUDGE_ASSIGNMENTS_RELEASE_SHA=release;
   const grantInput={operationId:randomUUID(),participantId:profile.id,stageId:draft.id,expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null};
   const grant=(await auth(req().post('/competition-contexts/partner/judges/assignments'),a).send(grantInput).expect(200)).body;
   await login(outsider);
   const base='/competition-contexts/judges/me/assignments/'+grant.assignmentId+'/stages/'+draft.id;
   await auth(req().get(base+'/inspection/capability'),outsider).expect(503);
   process.env.USD_COUNTRY_JUDGE_OPERATIONS_RELEASE='country-judge-operations-v2';process.env.USD_COUNTRY_JUDGE_OPERATIONS_RELEASE_SHA=release;
   await auth(req().get(base+'/inspection/capability'),a).expect(403);
   await auth(req().get(base.replace(draft.id,stage)+'/inspection/capability'),outsider).expect(403);
   await auth(req().get(base+'/inspection/capability'),outsider).expect(200);
   const reg=randomUUID(),owner='judge-ops-owner',person='judge-ops-person';
   await db.participant.create({data:{id:person,firstName:'Synthetic',lastName:'Participant',birthDate:new Date('1990-01-01')}});
   await db.user.create({data:{id:owner,email:'judge-ops-owner@example.invalid',passwordHash:'fixture',participantId:person,role:'PARTICIPANT',emailVerifiedAt:dt,privacyConsentAt:dt,privacyConsentVersion:'privacy-v'+legalVersion,termsAcceptedAt:dt,termsVersion:'terms-v'+legalVersion,protocolConsentAt:dt,protocolConsentVersion:'protocol-v'+protocolVersion}});
   await db.car.create({data:{id:reg,participantId:person,brand:'Synthetic',model:'Fixture',registrationNumber:'SYNTH-OPS'}});
   await db.carConfiguration.create({data:{id:reg,carId:reg,name:'Synthetic'}});
   await db.carConfigurationVersion.create({data:{id:reg,configurationId:reg,version:1}});
   await db.country.update({where:{code:'BY'},data:{currencyExponent:2}});
   await db.countryEntryFeeTariffVersion.create({data:{id:reg,countryCode:'BY',revision:1,currencyCode:'BYN',currencyExponent:2,enabled:true,baseMinor:500n,additionalClassMinor:100n}});
   await db.countryEntryFeeTariffCurrent.create({data:{countryCode:'BY',versionId:reg,currencyCode:'BYN',currencyExponent:2}});
   process.env.USD_ENTRY_FEES_ENABLED='1';process.env.USD_NATIONAL_INTAKE_V2='national-intake-v2';process.env.USD_NATIONAL_INTAKE_V2_RELEASE_SHA=release;
   const intake='/competition-contexts/partner/national-intake',registerInput={stageId:draft.id,participantId:person,carId:reg,classIds:[c.id],configurationVersionId:reg};
   const quote=(await auth(req().post(intake+'/quote'),a).send(registerInput).expect(200)).body;
   const registered=(await auth(req().post(intake+'/register'),a).send({...registerInput,operationId:reg,quoteDigest:quote.quoteDigest,rulesAccepted:true}).expect(200)).body;
   const rc=(await db.registrationClass.findFirst({where:{registrationId:reg}}))!;
   const admission=await db.$transaction(tx=>readCountryNationalAdmissionWitness(tx,reg));expect(admission?.safe).toBe(true);
   const input={operationId:randomUUID(),registrationId:reg,status:'PASSED',notes:null};
   await auth(req().post(base+'/inspection'),outsider).send(input).expect(409);
   await auth(req().post(intake+'/payment'),a).send({stageId:draft.id,registrationId:reg,operationId:randomUUID(),assessmentRevision:registered.assessmentRevision,quoteDigest:registered.quoteDigest,tender:'CASH',amountMinor:'500',confirmed:true}).expect(200);
   await writeCountryStageRegistration(db,credential,draft.id,{operationId:randomUUID(),expectedRevision:opened.revision,action:'CLOSE'});
   const inspected=(await auth(req().post(base+'/inspection'),outsider).send(input).expect(200)).body;
   expect(inspected).toMatchObject({status:'PASSED',replayed:false,resultWriteAuthorized:false});
   expect((await auth(req().post(base+'/inspection'),outsider).send(input).expect(200)).body.replayed).toBe(true);
   const m={operationId:randomUUID(),registrationId:reg,registrationClassId:rc.id,value:'151.234',confirmed:true};
   expect((await auth(req().get(base+'/measurements/number/1'),outsider).expect(200)).body.classes[0]).toMatchObject({canCapture:true,measurement:null});
   const attempts=await Promise.all([auth(req().post(base+'/measurements'),outsider).send(m),auth(req().post(base+'/measurements'),outsider).send({...m,operationId:randomUUID()})]);
   expect(attempts.map(r=>r.status).sort()).toEqual([200,409]);
   const measured=attempts.find(r=>r.status===200)!.body;m.operationId=measured.operationId;
   expect(measured).toMatchObject({status:'PENDING_MEASUREMENT',value:'151.234',resultWriteAuthorized:false,publicationAuthorized:false});
   expect((await auth(req().post(base+'/measurements'),outsider).send(m).expect(200)).body.replayed).toBe(true);
   await auth(req().post(base+'/measurements'),outsider).send({...m,operationId:randomUUID()}).expect(409);
   expect(await db.result.count()).toBe(0);
   await expect(db.$executeRaw`UPDATE "CountryJudgeMeasurementCandidateV2" SET value=1 WHERE "operationId"=${m.operationId}::uuid`).rejects.toThrow();
   await auth(req().post('/competition-contexts/partner/judges/assignments/'+grant.assignmentId+'/revoke'),a).send({operationId:randomUUID(),expectedGeneration:grant.generation,previousOperationId:grant.operationId,previousReceiptDigest:grant.receiptDigest}).expect(200);
   await auth(req().get(base+'/measurements/operations/'+m.operationId),outsider).expect(401);
   await login(outsider);
   await auth(req().get(base+'/measurements/operations/'+m.operationId),outsider).expect(403);
   const witness=await db.$transaction(async tx=>{await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${draft.id}))`;return validateCountryJudgeMeasurementForPublication(tx,m.operationId,draft.id,'BY','USD_BY');});expect(witness.receiptDigest).toBe(measured.receiptDigest);
   delete process.env[FIRST_PROTOCOL_GATE];delete process.env[FIRST_PROTOCOL_RELEASE_SHA];
   await expect(previewFirstOfficialProtocol(db,credential,draft.id)).rejects.toThrow();
   process.env[FIRST_PROTOCOL_GATE]=FIRST_PROTOCOL_GATE_VALUE;process.env[FIRST_PROTOCOL_RELEASE_SHA]=release;
   await expect(previewFirstOfficialProtocol(db,credential,draft.id)).rejects.toThrow();
   const officialPolicy={countryCode:'BY',seriesCode:'USD_BY',rulesRevision,legalEvidenceDigest:'a'.repeat(64),reconciliationEvidenceDigest:'b'.repeat(64),mode:'FIRST_EVER_NON_TIED_DB_MPS_ONLY'};
   writeFileSync(join(metadataDir!,'usd-first-official-protocol-policy.json'),JSON.stringify({releaseRevision:release,countries:[{...officialPolicy,legalEvidenceDigest:'c'.repeat(64)}]}));
   await expect(previewFirstOfficialProtocol(db,credential,draft.id)).rejects.toThrow();
   writeFileSync(join(metadataDir!,'usd-first-official-protocol-policy.json'),JSON.stringify({releaseRevision:release,countries:[officialPolicy]}));
   const wrong=jwt.verify<{sub:string;fid:string;exp:number}>(tokens[kz]);const wrongCred={user:{sub:wrong.sub,role:'PARTICIPANT' as const,sportAuthorityMode:'SCOPED' as const},authenticatedSessionFamilyId:wrong.fid,authenticatedAccessExpiresAt:wrong.exp*1000};
   await expect(previewFirstOfficialProtocol(db,wrongCred,draft.id)).rejects.toThrow();
   await db.stageMetadata.create({data:{stageId:draft.id,kind:'OPENING'}});
   await expect(previewFirstOfficialProtocol(db,credential,draft.id)).rejects.toMatchObject({status:409});
   await db.stageMetadata.update({where:{stageId:draft.id},data:{kind:'WINTER_CUP'}});
   await expect(previewFirstOfficialProtocol(db,credential,draft.id)).rejects.toMatchObject({status:409});
   await db.stageMetadata.update({where:{stageId:draft.id},data:{kind:'REGULAR'}});
   const plan=await previewFirstOfficialProtocol(db,credential,draft.id);
   expect(plan).toMatchObject({stageId:draft.id,publicationAuthorized:false,entries:[{number:1,classId:c.id,value:'151.234',unit:'DB',place:1}]});
   const command={operationId:randomUUID(),expectedRevision:plan.revision,expectedPlanDigest:plan.planDigest,confirmed:true};
   // Exact189-only: actual candidate and SQL receipt stages, not forged
   // result rows. Keep 188 regression on its pinned prior source/database.
   const proveProspectiveAliasHold=async(stageId:string,preview:()=>Promise<unknown>,write:(candidateDb:Pick<PrismaService,'$transaction'>)=>Promise<unknown>)=>{
    const aliasId='prospective-alias-'+stageId;
    await db.participant.create({data:{id:aliasId,firstName:'Synthetic',lastName:'Prospective alias'}});
    await db.participantMergeRedirect.create({data:{sourceId:aliasId,targetId:person,mergedByUserId:admin,recovery:{fixture:true}}});
    const ban=await db.disqualification.create({data:{participantId:aliasId,scope:'STAGE',stageId,reason:'Synthetic previous alias sanction',issuedByUserId:admin}});
    const r=await db.result.findMany({orderBy:{id:'asc'}}),rec=await db.record.findMany({orderBy:{id:'asc'}}),audit=await db.auditLog.count();
    try{
     await expect(preview()).rejects.toMatchObject({status:409});
     await expect(write(db)).rejects.toMatchObject({status:409});
     // Deliberately forge ONLY the app's newly added prospective boolean
     // in a test proxy; the real SQL receipt must still refuse it.
     let bypassed=false;
     const bypass={$transaction:(fn:(tx:Prisma.TransactionClient)=>Promise<unknown>,opts:Parameters<PrismaService['$transaction']>[1])=>db.$transaction(tx=>fn(new Proxy(tx,{
      get(target,key,receiver){if(key!=='$queryRaw')return Reflect.get(target,key,receiver);const raw=target.$queryRaw.bind(target) as (...args:unknown[])=>Promise<unknown>;return async(...args:unknown[])=>{
       if(Array.isArray(args[0])&&args[0].join('').includes('SELECT usd_country_official_alias_scope_safe(')){bypassed=true;return [{safe:true}];}
       return raw(...args);
      };}
     })),opts)};
     await expect(write(bypass as never)).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'23514',originalMessage:expect.stringContaining('NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED')}}}});
     expect(bypassed).toBe(true);
     expect(await db.result.findMany({orderBy:{id:'asc'}})).toEqual(r);expect(await db.record.findMany({orderBy:{id:'asc'}})).toEqual(rec);expect(await db.auditLog.count()).toBe(audit);expect((await db.stage.findUnique({where:{id:stageId}}))?.resultsPublishedAt).toBeNull();
    }finally{
     await db.disqualification.delete({where:{id:ban.id}});
     await db.participantMergeRedirect.delete({where:{sourceId:aliasId}});
     await db.participant.delete({where:{id:aliasId}});
    }
   };
   const generalAlias=process.env.USD_COUNTRY_GENERAL_SANCTION_ALIAS_PUBLICATION_TEST==='1';
   if(generalAlias)await proveProspectiveAliasHold(draft.id,()=>previewFirstOfficialProtocol(db,credential,draft.id),candidateDb=>writeFirstOfficialProtocol(candidateDb,credential,draft.id,command));

   await expect(writeFirstOfficialProtocol(db,credential,draft.id,{...command,expectedPlanDigest:'0'.repeat(64)})).rejects.toThrow();
   expect(await db.result.count()).toBe(0);expect(await db.record.count()).toBe(0);
   await expect(db.$executeRaw`UPDATE "Stage" SET status='COMPLETED',"resultsPublishedAt"=CURRENT_TIMESTAMP WHERE id=${draft.id}`).rejects.toThrow();
   await expect(db.result.create({data:{registrationId:reg,registrationClassId:rc.id,value:'151.234',unit:'DB',place:1,createdByUserId:outsider}})).rejects.toThrow();
   expect(await db.result.count()).toBe(0);
   await db.$executeRawUnsafe(`CREATE FUNCTION first_protocol_test_abort() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='COUNTRY_FIRST_OFFICIAL_PROTOCOL_PUBLISHED' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END $$`);
   await db.$executeRawUnsafe(`CREATE TRIGGER first_protocol_test_abort BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION first_protocol_test_abort()`);
   await expect(writeFirstOfficialProtocol(db,credential,draft.id,command)).rejects.toThrow();
   expect(await db.result.count()).toBe(0);expect(await db.record.count()).toBe(0);expect((await db.stage.findUnique({where:{id:draft.id}}))?.resultsPublishedAt).toBeNull();
   await db.$executeRawUnsafe(`DROP TRIGGER first_protocol_test_abort ON "AuditLog"`);await db.$executeRawUnsafe(`DROP FUNCTION first_protocol_test_abort()`);
   let releaseStaleTruncate:()=>void=()=>undefined;
   let staleTruncate:Promise<unknown>|undefined;
   // 183 cancellation graph's alphabetically earlier BEFORE TRUNCATE guard
   // rejects stale isolation in its own domain with 55P03 before the official
   // guard runs. The fresh RC attempt below must still reach official 23514.
   let expectedStaleTruncateCode='23514';
   if(process.env.USD_COUNTRY_NEXT_OFFICIAL_WRITER_TEST==='1'){
    const [guard]=await db.$queryRaw<{installed:boolean}[]>`SELECT to_regprocedure('public.usd_country_cancelled_graph_no_truncate()') IS NOT NULL AS installed`;
    if(guard?.installed)expectedStaleTruncateCode='55P03';
    let snapshotReady!:()=>void;
    const ready=new Promise<void>(resolve=>{snapshotReady=resolve});
    const released=new Promise<void>(resolve=>{releaseStaleTruncate=resolve});
    staleTruncate=db.$transaction(async tx=>{
     expect(await tx.$queryRaw`SELECT count(*)::int AS n FROM "CountryFirstOfficialProtocolPublication"`).toEqual([{n:0}]);
     snapshotReady();await released;
     await tx.$executeRaw`TRUNCATE "RegistrationClassInspection"`;
    },{isolationLevel:'RepeatableRead',timeout:12000});
    void staleTruncate.catch(()=>undefined);
    await ready;
   }
   const complete=await publishWithStaleSanctionProbe(db,person,admin,()=>writeFirstOfficialProtocol(db,credential,draft.id,command)).finally(releaseStaleTruncate);
   if(staleTruncate){
    await expect(staleTruncate).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:expectedStaleTruncateCode}}}});
    await expect(db.$executeRaw`TRUNCATE "RegistrationClassInspection"`).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'23514'}}}});
   }
   expect(complete).toMatchObject({status:'COMPLETED',resultCount:1,recordCount:1,publicationAuthorized:true});
   expect((await db.result.findFirst())!).toMatchObject({registrationId:reg,registrationClassId:rc.id,unit:'DB',place:1,isBest:true});expect((await db.record.findFirst())!).toMatchObject({seriesCode:'USD_BY',seasonId:season,stageId:draft.id,classId:c.id,isCurrent:true});
   expect((await db.stage.findUnique({where:{id:draft.id}}))!).toMatchObject({status:'COMPLETED',registrationOpen:false});
   const receipt=await db.$transaction(tx=>readCountryFirstOfficialProtocolPublication(tx,draft.id));expect(receipt?.results).toEqual([expect.objectContaining({registrationClassId:rc.id,measurementOperationId:m.operationId,admissionReceiptDigest:admission!.receiptDigest,place:1})]);
   const terminal=await db.$transaction(tx=>countryStageTerminalProof(tx,draft.id));expect(terminal).toMatchObject({action:'CLOSE',safe:true,revision:receipt!.revision});
   const priorScope={countryCode:'BY',seriesCode:'USD_BY'};
   await expect(db.$transaction(tx=>readSecondNationalPriorEvidence(tx,priorScope))).rejects.toThrow();
   const priorRead=()=>db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readSecondNationalPriorEvidence(tx,priorScope)},{isolationLevel:'RepeatableRead'});
   const priorEvidence=await priorRead();
   expect(priorEvidence).toMatchObject({priorPublicationCount:1,priorReceipt:{receiptDigest:receipt!.receiptDigest},priorStage:{stageId:draft.id,seasonId:season,seriesCode:'USD_BY'},priorResults:[{registrationClassId:rc.id,receiptDigest:receipt!.results[0].receiptDigest,verified:true,eligible:true}],priorMeasurements:[{receiptDigest:receipt!.results[0].receiptDigest}],records:[{seriesCode:'USD_BY',isCurrent:true,isManualOverride:false}]});
   expect(await priorRead()).toEqual(priorEvidence);
   await expect(db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readSecondNationalPriorEvidence(tx,{countryCode:'KZ',seriesCode:'USD_BY'});},{isolationLevel:'RepeatableRead'})).rejects.toThrow();
   await expect(db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readSecondNationalPriorEvidence(tx,{countryCode:'KZ',seriesCode:'KZ'});},{isolationLevel:'RepeatableRead'})).rejects.toThrow();
   if(process.env.USD_COUNTRY_SECOND_OFFICIAL_PREPARATION_TEST==='1'){
   // Real independent second-stage preparation: no fabricated prior/candidate projections.
   // Preserve the first retention suite's subsequent erasure/rollback checks;
   // this preview may never write a Result/Record or terminal stage.
   const retainCreate=process.env.USD_COUNTRY_SECOND_OFFICIAL_RETAIN_CREATE_TEST==='1';
   const extraDirection=retainCreate?await db.direction.create({data:{name:'Synthetic new direction'}}):null;
   const extra=extraDirection?await db.class.create({data:{name:'Synthetic new record class',code:'JUDGE_OP_NEW_CLASS',directionId:extraDirection.id,unit:'DB'}}):null;
   const candidateClassIds=extra?[c.id,extra.id]:[c.id],candidateValue=retainCreate?'150.000':'152.000';
   const second=(await auth(req().post(stages),a).send(createInput('Second independent competition')).expect(200)).body;
   const secondCalendar=(await auth(req().post(publishPath(second.id)),a).send({...publishInput(second,policy),localTime:'00:30',startsAt:second.calendarDate+'T00:30:00+03:00'}).expect(200)).body;
   const secondOpen=await writeCountryStageRegistration(db,credential,second.id,{operationId:randomUUID(),expectedRevision:secondCalendar.revision,action:'OPEN',classes:candidateClassIds.map(classId=>({classId,participantLimit:12})),registrationStartsAt:new Date(Date.parse(localDate+'T00:30:00+03:00')-86400000).toISOString(),registrationEndsAt:new Date(Date.parse(localDate+'T00:30:00+03:00')+86399999).toISOString()});
   const secondReg=randomUUID(),secondRegistration={...registerInput,stageId:second.id,classIds:candidateClassIds};
   const secondQuote=(await auth(req().post(intake+'/quote'),a).send(secondRegistration).expect(200)).body;
   const secondRegistered=(await auth(req().post(intake+'/register'),a).send({...secondRegistration,operationId:secondReg,quoteDigest:secondQuote.quoteDigest,rulesAccepted:true}).expect(200)).body;
   const secondRc=(await db.registrationClass.findFirst({where:{registrationId:secondReg,classId:c.id}}))!;
   await auth(req().post(intake+'/payment'),a).send({stageId:second.id,registrationId:secondReg,operationId:randomUUID(),assessmentRevision:secondRegistered.assessmentRevision,quoteDigest:secondRegistered.quoteDigest,tender:'BANK_TRANSFER',amountMinor:retainCreate?'600':'500',confirmed:true}).expect(200);
   await writeCountryStageRegistration(db,credential,second.id,{operationId:randomUUID(),expectedRevision:secondOpen.revision,action:'CLOSE'});
   const secondGrant=(await auth(req().post('/competition-contexts/partner/judges/assignments'),a).send({operationId:randomUUID(),participantId:profile.id,stageId:second.id,expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null}).expect(200)).body;
   await login(outsider);
   const secondBase='/competition-contexts/judges/me/assignments/'+secondGrant.assignmentId+'/stages/'+second.id;
   await auth(req().post(secondBase+'/inspection'),outsider).send({operationId:randomUUID(),registrationId:secondReg,status:'PASSED',notes:null}).expect(200);
   await auth(req().post(secondBase+'/measurements'),outsider).send({operationId:randomUUID(),registrationId:secondReg,registrationClassId:secondRc.id,value:candidateValue,confirmed:true}).expect(200);
   if(extra){const extraRc=await db.registrationClass.findFirstOrThrow({where:{registrationId:secondReg,classId:extra.id}});await auth(req().post(secondBase+'/measurements'),outsider).send({operationId:randomUUID(),registrationId:secondReg,registrationClassId:extraRc.id,value:'145.000',confirmed:true}).expect(200);}
   delete process.env[REPEAT_PROTOCOL_GATE];delete process.env[REPEAT_PROTOCOL_RELEASE_SHA];
   await expect(previewSecondOfficialProtocol(db,credential,second.id)).rejects.toMatchObject({status:503});
   process.env[REPEAT_PROTOCOL_GATE]=REPEAT_PROTOCOL_GATE_VALUE;process.env[REPEAT_PROTOCOL_RELEASE_SHA]=release;
   await expect(previewSecondOfficialProtocol(db,credential,second.id)).rejects.toMatchObject({status:503});
   const repeatPolicy={countryCode:'BY',seriesCode:'USD_BY',rulesRevision,legalEvidenceDigest:'a'.repeat(64),priorPolicyDigest:receipt!.policyDigest,reconciliationEvidenceDigest:'d'.repeat(64),mode:'SECOND_REGULAR_NON_TIED_DB_MPS_ONLY'};
   writeFileSync(join(metadataDir!,'usd-second-official-protocol-policy.json'),JSON.stringify({releaseRevision:release,countries:[{...repeatPolicy,priorPolicyDigest:'0'.repeat(64)}]}));
   await expect(previewSecondOfficialProtocol(db,credential,second.id)).rejects.toThrow();
   writeFileSync(join(metadataDir!,'usd-second-official-protocol-policy.json'),JSON.stringify({releaseRevision:release,countries:[repeatPolicy]}));
   await expect(previewSecondOfficialProtocol(db,wrongCred,second.id)).rejects.toThrow();
   await db.stageMetadata.create({data:{stageId:second.id,kind:'OPENING'}});
   await expect(previewSecondOfficialProtocol(db,credential,second.id)).rejects.toMatchObject({status:409});
   await db.stageMetadata.update({where:{stageId:second.id},data:{kind:'WINTER_CUP'}});
   await expect(previewSecondOfficialProtocol(db,credential,second.id)).rejects.toMatchObject({status:409});
   await db.stageMetadata.update({where:{stageId:second.id},data:{kind:'REGULAR'}});
   const repeatPreview=await previewSecondOfficialProtocol(db,credential,second.id);
   expect(repeatPreview).toMatchObject({status:'READY_FOR_REVIEW',stageId:second.id,expectedPriorReceiptDigest:receipt!.receiptDigest,entries:expect.arrayContaining([{classId:c.id,number:1,value:candidateValue,unit:'DB',place:1}]),recordActions:expect.arrayContaining([{classId:c.id,kind:retainCreate?'RETAIN':'SUPERSEDE'}]),publicationAuthorized:false});
   expect(await previewSecondOfficialProtocol(db,credential,second.id)).toEqual(repeatPreview);
   if(extra)expect(repeatPreview.recordActions).toContainEqual({classId:extra.id,kind:'CREATE'});
   // Existing StageMetadata kind can change without incrementing Stage.updatedAt.
   // Commit that exact race between the first stage projection and the broad
   // metadata fence. The refreshed projection must refuse to publish any final.
   let changedFinal=false,blockedFinalChange=false;
   const racingDb={$transaction:(fn:(tx:Prisma.TransactionClient)=>Promise<unknown>,opts:Parameters<PrismaService['$transaction']>[1])=>db.$transaction(tx=>fn(new Proxy(tx,{
     get(target,key,receiver){
       if(key!=='$queryRaw')return Reflect.get(target,key,receiver);
       const raw=target.$queryRaw.bind(target) as (...args:unknown[])=>Promise<unknown>;
       return async(...args:unknown[])=>{
         const rows=await raw(...args);
         if(!changedFinal&&Array.isArray(args[0])&&args[0].join('').includes('AS "isFinal" FROM "Stage"')){
           try{await db.stageMetadata.update({where:{stageId:second.id},data:{kind:'FINAL'}});changedFinal=true;}catch(e){blockedFinalChange=true;throw e;}
         }
         return rows;
       };
     }
   })),opts)};
   await expect(previewSecondOfficialProtocol(racingDb as never,credential,second.id)).rejects.toThrow();
   expect(changedFinal||blockedFinalChange).toBe(true);
   await db.stageMetadata.update({where:{stageId:second.id},data:{kind:'REGULAR'}});
   expect(await previewSecondOfficialProtocol(db,credential,second.id)).toEqual(repeatPreview);
   // No indefinite blocking on another audit writer.
   let lockedAudit!:()=>void,unlockAudit!:()=>void;
   const auditLocked=new Promise<void>(r=>{lockedAudit=r;}),auditRelease=new Promise<void>(r=>{unlockAudit=r;});
   const auditHolder=db.$transaction(async tx=>{await tx.$executeRaw`LOCK TABLE "AuditLog" IN ROW EXCLUSIVE MODE`;lockedAudit();await auditRelease;});
   await auditLocked;try{await expect(previewSecondOfficialProtocol(db,credential,second.id)).rejects.toMatchObject({status:409});}finally{unlockAudit();await auditHolder;}

   expect(await db.result.count()).toBe(1);expect(await db.record.count()).toBe(1);expect((await db.stage.findUnique({where:{id:second.id}}))?.resultsPublishedAt).toBeNull();
   await expect(previewFirstOfficialProtocol(db,credential,second.id)).rejects.toThrow();

   if(process.env.USD_COUNTRY_SECOND_OFFICIAL_WRITER_TEST==='1'){
     const secondCommand={operationId:randomUUID(),expectedRevision:repeatPreview.revision,expectedPriorReceiptDigest:repeatPreview.expectedPriorReceiptDigest,expectedPlanDigest:repeatPreview.planDigest,confirmed:true};
     if(generalAlias)await proveProspectiveAliasHold(second.id,()=>previewSecondOfficialProtocol(db,credential,second.id),candidateDb=>writeSecondOfficialProtocol(candidateDb,credential,second.id,secondCommand));

     await expect(writeSecondOfficialProtocol(db,credential,second.id,{...secondCommand,expectedPlanDigest:'0'.repeat(64)})).rejects.toThrow();
     await expect(writeSecondOfficialProtocol(db,wrongCred,second.id,secondCommand)).rejects.toThrow();
     const oldResult=await db.result.findFirstOrThrow({where:{registrationId:reg}}),oldRecord=await db.record.findFirstOrThrow({where:{resultId:oldResult.id}});
     await db.$executeRawUnsafe(`CREATE FUNCTION second_protocol_test_abort() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='COUNTRY_SECOND_OFFICIAL_PROTOCOL_PUBLISHED' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END $$`);
     await db.$executeRawUnsafe(`CREATE TRIGGER second_protocol_test_abort BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION second_protocol_test_abort()`);
     await expect(writeSecondOfficialProtocol(db,credential,second.id,secondCommand)).rejects.toThrow();
     expect(await db.result.count()).toBe(1);expect(await db.record.count()).toBe(1);expect(await db.result.findUnique({where:{id:oldResult.id}})).toEqual(oldResult);expect(await db.record.findUnique({where:{id:oldRecord.id}})).toEqual(oldRecord);
     await db.$executeRawUnsafe(`DROP TRIGGER second_protocol_test_abort ON "AuditLog"`);await db.$executeRawUnsafe(`DROP FUNCTION second_protocol_test_abort()`);
     // Independent RR metadata snapshot starts while the stage is still
     // pending; a committed second protocol must fence its later update.
     let metaReady!:()=>void,metaContinue!:()=>void;
     const metaSnapshot=new Promise<void>(r=>{metaReady=r;}),metaRelease=new Promise<void>(r=>{metaContinue=r;});
     const staleMetadata=db.$transaction(async tx=>{
       await tx.$queryRaw`SELECT kind FROM "StageMetadata" WHERE "stageId"=${second.id}`;
       metaReady();await metaRelease;
       await tx.$executeRaw`UPDATE "StageMetadata" SET kind='FINAL' WHERE "stageId"=${second.id}`;
     },{isolationLevel:'RepeatableRead',timeout:12000});
     await metaSnapshot;
     let success:Awaited<ReturnType<typeof writeSecondOfficialProtocol>>;
     try{success=await writeSecondOfficialProtocol(db,credential,second.id,secondCommand);}
     finally{metaContinue();}
     await expect(staleMetadata).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'40001'}}}});
     expect((await db.stageMetadata.findUnique({where:{stageId:second.id}}))?.kind).toBe('REGULAR');
     expect(success).toMatchObject({status:'COMPLETED',resultCount:retainCreate?2:1,recordCount:1,replayed:false});
     expect(await db.result.count()).toBe(retainCreate?3:2);expect(await db.record.count()).toBe(2);
     expect(await db.result.findUnique({where:{id:oldResult.id}})).toMatchObject({isBest:retainCreate,value:oldResult.value});
     expect(await db.record.findUnique({where:{id:oldRecord.id}})).toMatchObject({isCurrent:retainCreate,value:oldRecord.value});
     expect(await db.result.findFirst({where:{registrationId:secondReg,registrationClassId:secondRc.id}})).toMatchObject({isBest:!retainCreate,place:1});
     expect(await db.record.findFirst({where:{stageId:second.id}})).toMatchObject({isCurrent:true,seriesCode:'USD_BY'});
     expect(await writeSecondOfficialProtocol(db,credential,second.id,secondCommand)).toMatchObject({replayed:true});
     // Historical first receipt remains readable, but the superseded first
     // command intentionally returns HOLD, not a reconstruction of old bests.
     await expect(writeFirstOfficialProtocol(db,credential,draft.id,command)).rejects.toMatchObject({status:409});
     await expect(db.$executeRaw`INSERT INTO "CountryFirstOfficialProtocolPublication" SELECT (jsonb_populate_record(NULL::"CountryFirstOfficialProtocolPublication",to_jsonb(p)||jsonb_build_object('operationId',${secondCommand.operationId}::uuid))).* FROM "CountryFirstOfficialProtocolPublication" p WHERE p."stageId"=${draft.id}`).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'23514'}}}});

     await expect(writeSecondOfficialProtocol(db,credential,second.id,{...secondCommand,operationId:randomUUID()})).rejects.toThrow();
     await expect(db.$executeRaw`UPDATE "Record" SET "isCurrent"=NOT "isCurrent" WHERE id=${oldRecord.id}`).rejects.toThrow();
     await expect(db.$executeRaw`UPDATE "Result" SET value=1 WHERE "registrationId"=${secondReg}`).rejects.toThrow();
     await expect(db.$executeRaw`UPDATE "Stage" SET status='PUBLISHED' WHERE id=${second.id}`).rejects.toThrow();
     await expect(previewSecondOfficialProtocol(db,credential,second.id)).rejects.toThrow();
     const secondTerminal=await db.$transaction(tx=>countryStageTerminalProof(tx,second.id));
     expect(secondTerminal).toMatchObject({safe:true,action:'CLOSE',revision:success.resultsPublishedAt});
     expect(await db.$transaction(tx=>countryStageTerminalProof(tx,draft.id))).toMatchObject({safe:true,action:'CLOSE',revision:receipt!.revision});
     await expect(db.$transaction(tx=>assertCountryStageIntakeConfigured(tx,second.id))).rejects.toThrow();
     await expect(deletion.preview('user',a,adminRequest)).rejects.toMatchObject({status:409,response:{code:'NATIONAL_SECOND_OFFICIAL_ACTOR_ERASURE_HOLD'}});
     await expect(deletion.preview('user',outsider,adminRequest)).rejects.toMatchObject({status:409,response:{code:'NATIONAL_OFFICIAL_MEASUREMENT_ERASURE_HOLD'}});
     await expect(db.stageMetadata.update({where:{stageId:second.id},data:{kind:'FINAL'}})).rejects.toThrow();
     await expect(db.$transaction(async tx=>{await tx.$executeRaw`INSERT INTO "CountrySecondOfficialProtocolPublication" SELECT * FROM "CountrySecondOfficialProtocolPublication" WHERE "stageId"=${second.id}`;},{isolationLevel:'RepeatableRead'})).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'23514'}}}});
     let signalLock!:()=>void,signalRelease!:()=>void;
     const actorLock=new Promise<void>(r=>{signalLock=r;}),actorRelease=new Promise<void>(r=>{signalRelease=r;});
     const actorHolder=db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM "User" WHERE id=${a} FOR UPDATE`;signalLock();await actorRelease;});
     await actorLock;try{await expect(db.$executeRaw`INSERT INTO "CountrySecondOfficialProtocolPublication" SELECT * FROM "CountrySecondOfficialProtocolPublication" WHERE "stageId"=${second.id}`).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'55P03'}}}});}finally{signalRelease();await actorHolder;}

     if(process.env.USD_COUNTRY_NEXT_OFFICIAL_PREPARATION_TEST==='1'){
      const secondReceipt=await db.$transaction(tx=>readSecondProtocolPublication(tx,second.id));expect(secondReceipt).not.toBeNull();
      const readChain=()=>db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readNationalOfficialChainEvidence(tx,{countryCode:'BY',seriesCode:'USD_BY'});},{isolationLevel:'RepeatableRead'});
      await expect(db.$transaction(tx=>readNationalOfficialChainEvidence(tx,{countryCode:'BY',seriesCode:'USD_BY'}))).rejects.toThrow();
      const history=await readChain(),verified=verifyNationalOfficialChain(history);
      expect(history.publicationCount).toBe(2);expect(verified.head.receipt.receiptDigest).toBe(secondReceipt!.receiptDigest);
      expect(verified.current.get(c.id)?.stageId).toBe(retainCreate?draft.id:second.id);
      expect(await readChain()).toEqual(history);
      await expect(db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return readNationalOfficialChainEvidence(tx,{countryCode:'KZ',seriesCode:'USD_BY'});},{isolationLevel:'RepeatableRead'})).rejects.toThrow();
      const third=(await auth(req().post(stages),a).send(createInput('Third independent competition')).expect(200)).body;
      const thirdCalendar=(await auth(req().post(publishPath(third.id)),a).send({...publishInput(third,policy),localTime:'01:00',startsAt:third.calendarDate+'T01:00:00+03:00'}).expect(200)).body;
      const thirdOpen=await writeCountryStageRegistration(db,credential,third.id,{operationId:randomUUID(),expectedRevision:thirdCalendar.revision,action:'OPEN',classes:[{classId:c.id,participantLimit:12}],registrationStartsAt:new Date(Date.parse(localDate+'T01:00:00+03:00')-86400000).toISOString(),registrationEndsAt:new Date(Date.parse(localDate+'T01:00:00+03:00')+86399999).toISOString()});
      const thirdReg=randomUUID(),thirdRegistration={...registerInput,stageId:third.id};
      const thirdQuote=(await auth(req().post(intake+'/quote'),a).send(thirdRegistration).expect(200)).body;
      const thirdRegistered=(await auth(req().post(intake+'/register'),a).send({...thirdRegistration,operationId:thirdReg,quoteDigest:thirdQuote.quoteDigest,rulesAccepted:true}).expect(200)).body;
      const thirdRc=await db.registrationClass.findFirstOrThrow({where:{registrationId:thirdReg,classId:c.id}});
      await auth(req().post(intake+'/payment'),a).send({stageId:third.id,registrationId:thirdReg,operationId:randomUUID(),assessmentRevision:thirdRegistered.assessmentRevision,quoteDigest:thirdRegistered.quoteDigest,tender:'CASH',amountMinor:'500',confirmed:true}).expect(200);
      await writeCountryStageRegistration(db,credential,third.id,{operationId:randomUUID(),expectedRevision:thirdOpen.revision,action:'CLOSE'});
      const thirdGrant=(await auth(req().post('/competition-contexts/partner/judges/assignments'),a).send({operationId:randomUUID(),participantId:profile.id,stageId:third.id,expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null}).expect(200)).body;
      await login(outsider);const thirdBase='/competition-contexts/judges/me/assignments/'+thirdGrant.assignmentId+'/stages/'+third.id;
      await auth(req().post(thirdBase+'/inspection'),outsider).send({operationId:randomUUID(),registrationId:thirdReg,status:'PASSED',notes:null}).expect(200);
      const thirdScore=retainCreate?'151.500':'153.000';
      await auth(req().post(thirdBase+'/measurements'),outsider).send({operationId:randomUUID(),registrationId:thirdReg,registrationClassId:thirdRc.id,value:thirdScore,confirmed:true}).expect(200);
      delete process.env[NEXT_PROTOCOL_GATE];delete process.env[NEXT_PROTOCOL_RELEASE_SHA];
      await expect(async()=>previewNextOfficialProtocol(db,credential,third.id)).rejects.toMatchObject({status:503});
      process.env[NEXT_PROTOCOL_GATE]=NEXT_PROTOCOL_GATE_VALUE;process.env[NEXT_PROTOCOL_RELEASE_SHA]=release;
      await expect(previewNextOfficialProtocol(db,credential,third.id)).rejects.toMatchObject({status:503});
      const nextPolicy={countryCode:'BY',seriesCode:'USD_BY',rulesRevision,legalEvidenceDigest:'a'.repeat(64),priorPolicyDigest:secondReceipt!.policyDigest,reconciliationEvidenceDigest:'e'.repeat(64),mode:'SUBSEQUENT_REGULAR_NON_TIED_DB_MPS_ONLY'};
      writeFileSync(join(metadataDir!,'usd-subsequent-official-protocol-policy.json'),JSON.stringify({releaseRevision:release,countries:[{...nextPolicy,priorPolicyDigest:'0'.repeat(64)}]}));
      await expect(previewNextOfficialProtocol(db,credential,third.id)).rejects.toThrow();
      writeFileSync(join(metadataDir!,'usd-subsequent-official-protocol-policy.json'),JSON.stringify({releaseRevision:release,countries:[nextPolicy]}));
      await expect(previewNextOfficialProtocol(db,wrongCred,third.id)).rejects.toThrow();
      await db.stageMetadata.create({data:{stageId:third.id,kind:'OPENING'}});
      await expect(previewNextOfficialProtocol(db,credential,third.id)).rejects.toMatchObject({status:409});
      await db.stageMetadata.update({where:{stageId:third.id},data:{kind:'WINTER_CUP'}});
      await expect(previewNextOfficialProtocol(db,credential,third.id)).rejects.toMatchObject({status:409});
      await db.stageMetadata.update({where:{stageId:third.id},data:{kind:'REGULAR'}});
      const recordsBefore=await db.record.findMany({orderBy:{id:'asc'}}),resultsBefore=await db.result.findMany({orderBy:{id:'asc'}});
      const thirdPreview=await previewNextOfficialProtocol(db,credential,third.id);
      expect(thirdPreview).toMatchObject({status:'READY_FOR_REVIEW',ordinal:3,stageId:third.id,expectedHeadDigest:secondReceipt!.receiptDigest,expectedHistoryDigest:verified.historyDigest,entries:[{classId:c.id,number:1,value:thirdScore,unit:'DB',place:1}],recordActions:expect.arrayContaining([{classId:c.id,kind:'SUPERSEDE'}]),publicationAuthorized:false});
      if(extra)expect(thirdPreview.recordActions).toContainEqual({classId:extra.id,kind:'RETAIN'});
      expect(await previewNextOfficialProtocol(db,credential,third.id)).toEqual(thirdPreview);
      // Exact historical acknowledgement, no claim of old record current flags.
      const historic=await reviewHistoricalNationalProtocol(db,credential,draft.id,{operationId:command.operationId,expectedPlanDigest:command.expectedPlanDigest,expectedReceiptDigest:receipt!.receiptDigest});
      expect(historic).toMatchObject({ordinal:1,receiptDigest:receipt!.receiptDigest,headReceiptDigest:secondReceipt!.receiptDigest,historicalOnly:true,publicationAuthorized:false});
      const historicalSecond=await reviewHistoricalNationalProtocol(db,credential,second.id,{operationId:secondCommand.operationId,expectedPlanDigest:secondCommand.expectedPlanDigest,expectedReceiptDigest:secondReceipt!.receiptDigest});
      expect(historicalSecond).toMatchObject({ordinal:2,receiptDigest:secondReceipt!.receiptDigest,historicalOnly:true,publicationAuthorized:false});
      await expect(reviewHistoricalNationalProtocol(db,credential,draft.id,{operationId:command.operationId,expectedPlanDigest:'0'.repeat(64),expectedReceiptDigest:receipt!.receiptDigest})).rejects.toThrow();
      await expect(reviewHistoricalNationalProtocol(db,wrongCred,draft.id,{operationId:command.operationId,expectedPlanDigest:command.expectedPlanDigest,expectedReceiptDigest:receipt!.receiptDigest})).rejects.toThrow();
      expect(await db.result.findMany({orderBy:{id:'asc'}})).toEqual(resultsBefore);expect(await db.record.findMany({orderBy:{id:'asc'}})).toEqual(recordsBefore);expect((await db.stage.findUnique({where:{id:third.id}}))?.resultsPublishedAt).toBeNull();
      await expect(previewSecondOfficialProtocol(db,credential,third.id)).rejects.toThrow();
      if(process.env.USD_COUNTRY_NEXT_OFFICIAL_WRITER_TEST==='1'){
       const thirdCommand={operationId:randomUUID(),expectedOrdinal:thirdPreview.ordinal,expectedStageRevision:thirdPreview.revision,expectedHeadDigest:thirdPreview.expectedHeadDigest,expectedHistoryDigest:thirdPreview.expectedHistoryDigest,expectedPlanDigest:thirdPreview.planDigest,confirmed:true};
       if(generalAlias){
        await proveProspectiveAliasHold(third.id,()=>previewNextOfficialProtocol(db,credential,third.id),candidateDb=>writeNextOfficialProtocol(candidateDb,credential,third.id,thirdCommand));
        // A subsequent raw receipt precedes its Result inserts. Connect a
        // preexisting stage-only alias sanction AFTER receipt insertion,
        // when there is still no affected Result in the new stage. Only
        // deferred proof should detect this completed candidate conflict.
        const lateAlias='fixture-deferred-official-alias';
        await db.participant.create({data:{id:lateAlias,firstName:'Synthetic',lastName:'Late alias'}});
        const lateBan=await db.disqualification.create({data:{participantId:lateAlias,scope:'STAGE',stageId:third.id,reason:'Synthetic late alias sanction',issuedByUserId:admin}});
        await db.$executeRawUnsafe(`CREATE FUNCTION fixture_late_official_alias() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO "ParticipantMergeRedirect"("sourceId","targetId","mergedByUserId",recovery) VALUES('fixture-deferred-official-alias','judge-ops-person','proposal-admin','{}'::jsonb); RETURN NEW; END $$`);
        await db.$executeRawUnsafe(`CREATE TRIGGER "00_fixture_late_official_alias" AFTER INSERT ON "CountrySubsequentOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION fixture_late_official_alias()`);
        try{
         await expect(writeNextOfficialProtocol(db,credential,third.id,thirdCommand)).rejects.toThrow();
         expect(await db.participantMergeRedirect.findUnique({where:{sourceId:lateAlias}})).toBeNull();
         expect(await db.result.findMany({orderBy:{id:'asc'}})).toEqual(resultsBefore);expect(await db.record.findMany({orderBy:{id:'asc'}})).toEqual(recordsBefore);expect((await db.stage.findUnique({where:{id:third.id}}))?.resultsPublishedAt).toBeNull();
        }finally{
         await db.$executeRawUnsafe('DROP TRIGGER "00_fixture_late_official_alias" ON "CountrySubsequentOfficialProtocolPublication"');await db.$executeRawUnsafe('DROP FUNCTION fixture_late_official_alias()');
         await db.disqualification.delete({where:{id:lateBan.id}});await db.participant.delete({where:{id:lateAlias}});
        }
       }

       const prefix=await db.$queryRaw<{digest:string}[]>`SELECT usd_country_official_prefix_digest('BY','USD_BY',2) AS digest`;
       expect(prefix[0].digest).toBe(thirdPreview.expectedHistoryDigest);
       await expect(writeNextOfficialProtocol(db,credential,third.id,{...thirdCommand,expectedHistoryDigest:'0'.repeat(64)})).rejects.toThrow();
       await expect(writeNextOfficialProtocol(db,wrongCred,third.id,thirdCommand)).rejects.toThrow();
       // Even a structurally rehashed raw non-v4 receipt must fail DB shape
       // validation, rather than become a later unreadable chain operation.
       await db.$executeRawUnsafe(`CREATE FUNCTION next_protocol_bad_uuid() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW."operationId":='00000000-0000-0000-0000-000000000001'::uuid; NEW."receiptDigest":=usd_country_subsequent_official_protocol_receipt_hash(NEW); RETURN NEW; END $$`);
       await db.$executeRawUnsafe(`CREATE TRIGGER "00_next_protocol_bad_uuid" BEFORE INSERT ON "CountrySubsequentOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION next_protocol_bad_uuid()`);
       await expect(writeNextOfficialProtocol(db,credential,third.id,thirdCommand)).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'23514'}}}});
       await db.$executeRawUnsafe(`DROP TRIGGER "00_next_protocol_bad_uuid" ON "CountrySubsequentOfficialProtocolPublication"`);await db.$executeRawUnsafe(`DROP FUNCTION next_protocol_bad_uuid()`);
       expect(await db.result.findMany({orderBy:{id:'asc'}})).toEqual(resultsBefore);expect(await db.record.findMany({orderBy:{id:'asc'}})).toEqual(recordsBefore);

       await db.$executeRawUnsafe(`CREATE FUNCTION next_protocol_test_abort() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='COUNTRY_SUBSEQUENT_OFFICIAL_PROTOCOL_PUBLISHED' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END $$`);
       await db.$executeRawUnsafe(`CREATE TRIGGER next_protocol_test_abort BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION next_protocol_test_abort()`);
       await expect(writeNextOfficialProtocol(db,credential,third.id,thirdCommand)).rejects.toThrow();
       expect(await db.result.findMany({orderBy:{id:'asc'}})).toEqual(resultsBefore);expect(await db.record.findMany({orderBy:{id:'asc'}})).toEqual(recordsBefore);
       expect(await db.$transaction(tx=>readSubsequentProtocolPublication(tx,third.id,null,true))).toBeNull();
       await db.$executeRawUnsafe(`DROP TRIGGER next_protocol_test_abort ON "AuditLog"`);await db.$executeRawUnsafe(`DROP FUNCTION next_protocol_test_abort()`);
       const thirdPublished=await writeNextOfficialProtocol(db,credential,third.id,thirdCommand);
       expect(thirdPublished).toMatchObject({status:'COMPLETED',ordinal:3,resultCount:1,recordCount:1,replayed:false});
       const thirdReceipt=await db.$transaction(tx=>readSubsequentProtocolPublication(tx,third.id,null,true));expect(thirdReceipt).not.toBeNull();
       expect(await writeNextOfficialProtocol(db,credential,third.id,thirdCommand)).toMatchObject({replayed:true});
       await expect(writeNextOfficialProtocol(db,credential,third.id,{...thirdCommand,expectedHistoryDigest:'0'.repeat(64)})).rejects.toThrow();
       expect(await db.$transaction(tx=>countryStageTerminalProof(tx,third.id))).toMatchObject({safe:true,revision:thirdReceipt!.revision});
       const afterThird=await readChain(),thirdHistory=verifyNationalOfficialChain(afterThird);
       expect(afterThird.publicationCount).toBe(3);expect(thirdHistory.current.get(c.id)).toMatchObject({stageId:third.id,value:thirdScore});
       expect(await db.record.findUnique({where:{id:verified.current.get(c.id)!.recordId!}})).toMatchObject({isCurrent:false});
       expect(await db.result.findUnique({where:{id:verified.current.get(c.id)!.resultId}})).toMatchObject({isBest:false});
       await expect(db.$executeRaw`UPDATE "Result" SET value=1 WHERE "registrationId"=${thirdReg}`).rejects.toThrow();
       await expect(db.$executeRaw`UPDATE "CountrySubsequentOfficialProtocolPublication" SET "priorHistoryDigest"=repeat('0',64) WHERE "stageId"=${third.id}`).rejects.toThrow();
       await expect(db.stageMetadata.update({where:{stageId:third.id},data:{kind:'FINAL'}})).rejects.toThrow();
       const newDirection=await db.direction.create({data:{name:'Synthetic fourth direction'}}),newClass=await db.class.create({data:{name:'Synthetic fourth class',code:'JUDGE_OP_FOURTH',directionId:newDirection.id,unit:'DB'}});
      const fourth=(await auth(req().post(stages),a).send(createInput('Fourth independent competition')).expect(200)).body;
      const fourthCalendar=(await auth(req().post(publishPath(fourth.id)),a).send({...publishInput(fourth,policy),localTime:'01:30',startsAt:fourth.calendarDate+'T01:30:00+03:00'}).expect(200)).body;
      const fourthOpen=await writeCountryStageRegistration(db,credential,fourth.id,{operationId:randomUUID(),expectedRevision:fourthCalendar.revision,action:'OPEN',classes:[{classId:c.id,participantLimit:12},{classId:newClass.id,participantLimit:12}],registrationStartsAt:new Date(Date.parse(localDate+'T01:30:00+03:00')-86400000).toISOString(),registrationEndsAt:new Date(Date.parse(localDate+'T01:30:00+03:00')+86399999).toISOString()});
      const fourthReg=randomUUID(),fourthRegistration={...registerInput,stageId:fourth.id,classIds:[c.id,newClass.id]};
      const fourthQuote=(await auth(req().post(intake+'/quote'),a).send(fourthRegistration).expect(200)).body;
      const fourthRegistered=(await auth(req().post(intake+'/register'),a).send({...fourthRegistration,operationId:fourthReg,quoteDigest:fourthQuote.quoteDigest,rulesAccepted:true}).expect(200)).body;
      const fourthRc=await db.registrationClass.findFirstOrThrow({where:{registrationId:fourthReg,classId:c.id}});
      await auth(req().post(intake+'/payment'),a).send({stageId:fourth.id,registrationId:fourthReg,operationId:randomUUID(),assessmentRevision:fourthRegistered.assessmentRevision,quoteDigest:fourthRegistered.quoteDigest,tender:'BANK_TRANSFER',amountMinor:'600',confirmed:true}).expect(200);
      await writeCountryStageRegistration(db,credential,fourth.id,{operationId:randomUUID(),expectedRevision:fourthOpen.revision,action:'CLOSE'});
      const fourthGrant=(await auth(req().post('/competition-contexts/partner/judges/assignments'),a).send({operationId:randomUUID(),participantId:profile.id,stageId:fourth.id,expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null}).expect(200)).body;
      await login(outsider);const fourthBase='/competition-contexts/judges/me/assignments/'+fourthGrant.assignmentId+'/stages/'+fourth.id;
      await auth(req().post(fourthBase+'/inspection'),outsider).send({operationId:randomUUID(),registrationId:fourthReg,status:'PASSED',notes:null}).expect(200);
      const fourthScore='150.000';
      await auth(req().post(fourthBase+'/measurements'),outsider).send({operationId:randomUUID(),registrationId:fourthReg,registrationClassId:fourthRc.id,value:fourthScore,confirmed:true}).expect(200);
      const newRc=await db.registrationClass.findFirstOrThrow({where:{registrationId:fourthReg,classId:newClass.id}});
      await auth(req().post(fourthBase+'/measurements'),outsider).send({operationId:randomUUID(),registrationId:fourthReg,registrationClassId:newRc.id,value:'140.000',confirmed:true}).expect(200);

       const fourthPolicy={...nextPolicy,priorPolicyDigest:thirdReceipt!.policyDigest};
       writeFileSync(join(metadataDir!,'usd-subsequent-official-protocol-policy.json'),JSON.stringify({releaseRevision:release,countries:[fourthPolicy]}));
       const tokenB=jwt.verify<{sub:string;fid:string;exp:number}>(tokens[b]),credB={user:{sub:tokenB.sub,role:'PARTICIPANT' as const,sportAuthorityMode:'SCOPED' as const},authenticatedSessionFamilyId:tokenB.fid,authenticatedAccessExpiresAt:tokenB.exp*1000};
       const fourthPreview=await previewNextOfficialProtocol(db,credB,fourth.id);
       expect(fourthPreview).toMatchObject({ordinal:4,expectedHeadDigest:thirdReceipt!.receiptDigest,expectedHistoryDigest:thirdHistory.historyDigest,recordActions:expect.arrayContaining([{classId:c.id,kind:'RETAIN'},{classId:newClass.id,kind:'CREATE'}])});
       const fourthCommand={operationId:randomUUID(),expectedOrdinal:fourthPreview.ordinal,expectedStageRevision:fourthPreview.revision,expectedHeadDigest:fourthPreview.expectedHeadDigest,expectedHistoryDigest:fourthPreview.expectedHistoryDigest,expectedPlanDigest:fourthPreview.planDigest,confirmed:true};
       await expect(writeNextOfficialProtocol(db,credential,fourth.id,fourthCommand)).rejects.toThrow();
       await db.stageMetadata.create({data:{stageId:fourth.id,kind:'REGULAR'}});
       let oldMetaReady!:()=>void,oldMetaContinue!:()=>void;
       const oldMetaSnapshot=new Promise<void>(r=>{oldMetaReady=r;}),oldMetaRelease=new Promise<void>(r=>{oldMetaContinue=r;});
       const oldMeta=db.$transaction(async tx=>{await tx.$queryRaw`SELECT kind FROM "StageMetadata" WHERE "stageId"=${fourth.id}`;oldMetaReady();await oldMetaRelease;await tx.$executeRaw`UPDATE "StageMetadata" SET kind='FINAL' WHERE "stageId"=${fourth.id}`;},{isolationLevel:'RepeatableRead',timeout:12000});
       await oldMetaSnapshot;
       let fourthPublished:Awaited<ReturnType<typeof writeNextOfficialProtocol>>;
       try{fourthPublished=await writeNextOfficialProtocol(db,credB,fourth.id,fourthCommand);}finally{oldMetaContinue();}
       await expect(oldMeta).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'40001'}}}});
       expect((await db.stageMetadata.findUnique({where:{stageId:fourth.id}}))?.kind).toBe('REGULAR');
       expect(fourthPublished).toMatchObject({status:'COMPLETED',ordinal:4,resultCount:2,recordCount:1,replayed:false});
       expect(await writeNextOfficialProtocol(db,credB,fourth.id,fourthCommand)).toMatchObject({replayed:true});
       const fourthReceipt=await db.$transaction(tx=>readSubsequentProtocolPublication(tx,fourth.id,null,true));expect(fourthReceipt).not.toBeNull();
       await expect(db.$transaction(async tx=>{await tx.$executeRaw`INSERT INTO "CountrySubsequentOfficialProtocolPublication" SELECT * FROM "CountrySubsequentOfficialProtocolPublication" WHERE "stageId"=${fourth.id}`;},{isolationLevel:'RepeatableRead'})).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'23514'}}}});
       await expect(db.$executeRaw`INSERT INTO "CountryFirstOfficialProtocolPublication" SELECT (jsonb_populate_record(NULL::"CountryFirstOfficialProtocolPublication",to_jsonb(p)||jsonb_build_object('operationId',${fourthCommand.operationId}::uuid))).* FROM "CountryFirstOfficialProtocolPublication" p WHERE p."stageId"=${draft.id}`).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'23514'}}}});
       const afterFourth=await readChain(),fourthHistory=verifyNationalOfficialChain(afterFourth);
       expect(afterFourth.publicationCount).toBe(4);expect(fourthHistory.current.get(c.id)).toMatchObject({stageId:third.id,value:thirdScore});expect(fourthHistory.current.get(newClass.id)).toMatchObject({stageId:fourth.id,value:'140.000'});
       if(process.env.USD_COUNTRY_OFFICIAL_CORRECTION_TEST==='1'){
        const original=afterFourth.publications[0],selected=original.results[0];
        const hypothesis={resultId:selected.resultId,expectedPublicationDigest:original.receipt.receiptDigest,expectedHeadDigest:fourthReceipt!.receiptDigest,expectedHistoryDigest:fourthHistory.historyDigest,expectedMeasurementDigest:selected.receiptDigest,proposedValue:'199.000',proposalEvidenceDigest:'a'.repeat(64)};
        const beforeResult=await db.result.findMany({orderBy:{id:'asc'}}),beforeRecord=await db.record.findMany({orderBy:{id:'asc'}}),beforeAudit=await db.auditLog.count();
        const oldCorrectionGate=process.env[CORRECTION_PREVIEW_GATE],oldCorrectionRelease=process.env[CORRECTION_PREVIEW_RELEASE_SHA];
        try{
         delete process.env[CORRECTION_PREVIEW_GATE];
         expect(()=>previewNationalOfficialCorrection(db,credential,draft.id,hypothesis)).toThrow();
         process.env[CORRECTION_PREVIEW_GATE]=CORRECTION_PREVIEW_GATE_VALUE;
         process.env[CORRECTION_PREVIEW_RELEASE_SHA]='0'.repeat(40);
         expect(()=>previewNationalOfficialCorrection(db,credential,draft.id,hypothesis)).toThrow();
         process.env[CORRECTION_PREVIEW_RELEASE_SHA]=release;
         const projected=await previewNationalOfficialCorrection(db,credential,draft.id,hypothesis);
         expect(projected).toMatchObject({status:'HYPOTHETICAL_ONLY',readOnly:true,publicationAuthorized:false,writeAuthorized:false,proposalEvidenceVerified:false,correctionPolicyApproved:false,ordinal:1,projectedCurrentRecord:{resultId:selected.resultId,value:'199.000'}});
         expect(await previewNationalOfficialCorrection(db,credential,draft.id,hypothesis)).toEqual(projected);
         expect((await previewNationalOfficialCorrection(db,credB,draft.id,hypothesis)).planDigest).not.toBe(projected.planDigest);
         await expect(previewNationalOfficialCorrection(db,wrongCred,draft.id,hypothesis)).rejects.toThrow();
         await expect(previewNationalOfficialCorrection(db,credential,third.id,hypothesis)).rejects.toThrow();
         await expect(previewNationalOfficialCorrection(db,credential,draft.id,{...hypothesis,expectedHistoryDigest:'0'.repeat(64)})).rejects.toThrow();
         await expect(previewNationalOfficialCorrection(db,credential,draft.id,{...hypothesis,proposedValue:thirdScore})).rejects.toThrow();
         let lockReady!:()=>void,lockRelease!:()=>void;
         const held=new Promise<void>(r=>{lockReady=r;}),released=new Promise<void>(r=>{lockRelease=r;});
         const concurrent=db.$transaction(async tx=>{await tx.$executeRaw`LOCK TABLE "Result" IN ROW EXCLUSIVE MODE`;lockReady();await released;},{timeout:12000});
         await held;try{await expect(previewNationalOfficialCorrection(db,credential,draft.id,hypothesis)).rejects.toMatchObject({status:409});}finally{lockRelease();await concurrent;}
         expect(await db.result.findMany({orderBy:{id:'asc'}})).toEqual(beforeResult);
         expect(await db.record.findMany({orderBy:{id:'asc'}})).toEqual(beforeRecord);
         expect(await db.auditLog.count()).toBe(beforeAudit);
         expect(verifyNationalOfficialChain(await readChain()).historyDigest).toBe(fourthHistory.historyDigest);
        }finally{
         if(oldCorrectionGate===undefined)delete process.env[CORRECTION_PREVIEW_GATE];else process.env[CORRECTION_PREVIEW_GATE]=oldCorrectionGate;
         if(oldCorrectionRelease===undefined)delete process.env[CORRECTION_PREVIEW_RELEASE_SHA];else process.env[CORRECTION_PREVIEW_RELEASE_SHA]=oldCorrectionRelease;
        }
       }

       expect(await db.$transaction(tx=>countryStageTerminalProof(tx,fourth.id))).toMatchObject({safe:true,revision:fourthReceipt!.revision});
       await expect(deletion.preview('user',b,adminRequest)).rejects.toMatchObject({status:409,response:{code:'NATIONAL_SUBSEQUENT_OFFICIAL_ACTOR_ERASURE_HOLD'}});
       await expect(writeNextOfficialProtocol(db,credential,third.id,thirdCommand)).rejects.toThrow();
       writeFileSync(join(metadataDir!,'usd-subsequent-official-protocol-policy.json'),JSON.stringify({releaseRevision:release,countries:[{...nextPolicy,priorPolicyDigest:fourthReceipt!.policyDigest}]}));
       const thirdHistoric=await reviewHistoricalNationalProtocol(db,credential,third.id,{operationId:thirdCommand.operationId,expectedPlanDigest:thirdCommand.expectedPlanDigest,expectedReceiptDigest:thirdReceipt!.receiptDigest});
       expect(thirdHistoric).toMatchObject({ordinal:3,headReceiptDigest:fourthReceipt!.receiptDigest,historicalOnly:true,publicationAuthorized:false});
       const firstHistoric=await reviewHistoricalNationalProtocol(db,credential,draft.id,{operationId:command.operationId,expectedPlanDigest:command.expectedPlanDigest,expectedReceiptDigest:receipt!.receiptDigest});
       expect(firstHistoric).toMatchObject({ordinal:1,headReceiptDigest:fourthReceipt!.receiptDigest,historicalOnly:true});
       if(process.env.USD_COUNTRY_OFFICIAL_CORRECTION_REVISION_TEST==='1'){
        const original=afterFourth.publications[0],selected=original.results[0];
        const hypothesis={resultId:selected.resultId,expectedPublicationDigest:original.receipt.receiptDigest,expectedHeadDigest:fourthReceipt!.receiptDigest,expectedHistoryDigest:fourthHistory.historyDigest,expectedMeasurementDigest:selected.receiptDigest,proposedValue:'199.000',proposalEvidenceDigest:'a'.repeat(64)};
        const beforeResult=await db.result.findMany({orderBy:{id:'asc'}}),beforeRecord=await db.record.findMany({orderBy:{id:'asc'}});
        const keys=[CORRECTION_PREVIEW_GATE,CORRECTION_PREVIEW_RELEASE_SHA,CORRECTION_REVISION_GATE,CORRECTION_REVISION_RELEASE_SHA],saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
        const count=async()=>Number((await db.$queryRaw<{count:bigint}[]>`SELECT count(*) FROM "CountryOfficialCorrectionRevision"`)[0].count);
        try{
         process.env[CORRECTION_PREVIEW_GATE]=CORRECTION_PREVIEW_GATE_VALUE;process.env[CORRECTION_PREVIEW_RELEASE_SHA]=release;
         const previewA=await previewNationalOfficialCorrection(db,credential,draft.id,hypothesis),previewB=await previewNationalOfficialCorrection(db,credB,draft.id,hypothesis);
         const distinctMode=process.env.USD_COUNTRY_SECOND_OFFICIAL_RETAIN_CREATE_TEST==='1';
         const correctionPolicy={countryCode:'BY',seriesCode:'USD_BY',rulesRevision,legalEvidenceDigest:intakePolicy.legalEvidenceDigest,policyEvidenceDigest:'f'.repeat(64),approvalMode:distinctMode?'DISTINCT_COUNTRY_PARTNER':'SAME_COUNTRY_PARTNER'};
         const propose={operationId:randomUUID(),action:'PROPOSE',expectedGeneration:0,previousOperationId:null,previousReceiptDigest:null,proposalOperationId:null,reason:'Синтетическое уточнение',expectedPlanDigest:previewA.planDigest,hypothesis};
         delete process.env[CORRECTION_REVISION_GATE];
         expect(()=>writeNationalCorrectionDossier(db,credential,draft.id,propose)).toThrow();
         process.env[CORRECTION_REVISION_GATE]=CORRECTION_REVISION_GATE_VALUE;process.env[CORRECTION_REVISION_RELEASE_SHA]=release;
         await expect(writeNationalCorrectionDossier(db,credential,draft.id,propose)).rejects.toThrow();
         writeFileSync(join(metadataDir!,'usd-official-correction-revision-policy.json'),JSON.stringify({releaseRevision:release,countries:[correctionPolicy]}));
         await expect(writeNationalCorrectionDossier(db,wrongCred,draft.id,propose)).rejects.toThrow();
         await expect(writeNationalCorrectionDossier(db,credential,draft.id,{...propose,expectedPlanDigest:'0'.repeat(64)})).rejects.toThrow();
         if(generalAlias){
          // Exact189 moves the refusal earlier. The original complete 188
          // matrix below remains mandatory against pinned 188 source/schema.
          const alias189='correction-alias-after-publication';
          await db.participant.create({data:{id:alias189,firstName:'Synthetic',lastName:'Post-publication alias'}});
          await db.participantMergeRedirect.create({data:{sourceId:alias189,targetId:selected.participantId,mergedByUserId:admin,recovery:{fixture:true}}});
          try{
           for(const [scope,sid,seid] of [['FORMAT',null,null],['STAGE',draft.id,null],['SEASON',null,original.stage.seasonId]] as const){
            await expect(db.$executeRaw`INSERT INTO "Disqualification"(id,"participantId",scope,"stageId","seasonId",reason,"issuedByUserId","updatedAt") VALUES (${randomUUID()},${alias189},${scope}::"DisqualificationScope",${sid},${seid},'Synthetic postpublication alias attempt',${admin},CURRENT_TIMESTAMP)`).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'23514',originalMessage:expect.stringContaining('NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED')}}}});
           }
           expect(await db.disqualification.count({where:{participantId:alias189}})).toBe(0);
           expect(await previewNationalOfficialCorrection(db,credential,draft.id,hypothesis)).toEqual(previewA);
          }finally{await db.participantMergeRedirect.delete({where:{sourceId:alias189}});await db.participant.delete({where:{id:alias189}});}
         }else{
         // Historic registration remains on the original person. A current
         // alias can carry a sanction without a direct result or title row.
         const aliasNear='correction-alias-near',aliasRoot='correction-alias-root';
         await db.participant.createMany({data:[aliasNear,aliasRoot].map(id=>({id,firstName:'Synthetic',lastName:'Correction alias'}))});
         // Opposite orientations form one connected two-hop identity graph.
         await db.participantMergeRedirect.create({data:{sourceId:selected.participantId,targetId:aliasNear,mergedByUserId:admin,recovery:{fixture:true}}});
         await db.participantMergeRedirect.create({data:{sourceId:aliasRoot,targetId:aliasNear,mergedByUserId:admin,recovery:{fixture:true}}});
         const aliasSourceIds=[selected.participantId,aliasRoot];
         const createAliasSanction=(data:{scope:'FORMAT'|'STAGE'|'SEASON';stageId?:string;seasonId?:string})=>db.disqualification.create({data:{...data,participantId:aliasRoot,reason:'Synthetic historic alias sanction',issuedByUserId:admin}});
         try{
          expect(afterFourth.publications.some(p=>p.stage.stageId===stage)).toBe(false);
          // Exact scoped sanctions elsewhere must not contaminate this graph.
          for(const data of [{scope:'STAGE',stageId:stage},{scope:'SEASON',seasonId:foreign}] as const){
           const other=await createAliasSanction(data);
           try{expect(await previewNationalOfficialCorrection(db,credential,draft.id,hypothesis)).toEqual(previewA);}
           finally{await db.disqualification.delete({where:{id:other.id}});}
          }
          for(const data of [{scope:'FORMAT'},{scope:'STAGE',stageId:draft.id},{scope:'SEASON',seasonId:original.stage.seasonId}] as const){
           const aliasBan=await createAliasSanction(data);
           try{
            await expect(previewNationalOfficialCorrection(db,credential,draft.id,hypothesis)).rejects.toMatchObject({status:409,response:{code:'COUNTRY_OFFICIAL_CORRECTION_REVIEW_HOLD'}});
            await expect(writeNationalCorrectionDossier(db,credential,draft.id,propose)).rejects.toMatchObject({status:409});
            expect(await count()).toBe(0);
            expect((await db.$queryRaw<{safe:boolean}[]>`SELECT usd_country_correction_sanction_graph_safe('BY','USD_BY') AS safe`)[0].safe).toBe(false);
            // Revocation is an existing real fixture operation, not a new
            // automatic rule: the diagnosis only checks ACTIVE rows.
            await db.disqualification.update({where:{id:aliasBan.id},data:{status:'REVOKED',revokedAt:new Date(),revokedByUserId:admin,revokeReason:'Synthetic revocation'}});
            expect(await previewNationalOfficialCorrection(db,credential,draft.id,hypothesis)).toEqual(previewA);
           }finally{await db.disqualification.delete({where:{id:aliasBan.id}});}
          }
          // Independent SQL gate: after application preflight, manufacture
          // an applicable alias sanction in the same INSERT transaction.
          // Its rollback proves the actual trigger, not UI/request masking.
          await db.$executeRawUnsafe(`CREATE FUNCTION fixture_dossier_alias_sanction() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO "Disqualification"(id,"participantId",scope,reason,"issuedByUserId","updatedAt") VALUES('correction-alias-sql-ban','correction-alias-root','FORMAT','Synthetic raw alias sanction','proposal-admin',CURRENT_TIMESTAMP); RETURN NEW; END $$`);
          await db.$executeRawUnsafe(`CREATE TRIGGER "00_fixture_dossier_alias_sanction" BEFORE INSERT ON "CountryOfficialCorrectionRevision" FOR EACH ROW EXECUTE FUNCTION fixture_dossier_alias_sanction()`);
          try{
           await expect(writeNationalCorrectionDossier(db,credential,draft.id,propose)).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'23514'}}}});
           expect(await count()).toBe(0);expect(await db.disqualification.findUnique({where:{id:'correction-alias-sql-ban'}})).toBeNull();
          }finally{await db.$executeRawUnsafe('DROP TRIGGER "00_fixture_dossier_alias_sanction" ON "CountryOfficialCorrectionRevision"');}
          // Same proof at deferred completion, after the dossier row and
          // audit have been written, without allowing partial acceptance.
          await db.$executeRawUnsafe(`CREATE CONSTRAINT TRIGGER "00_fixture_dossier_alias_sanction" AFTER INSERT ON "CountryOfficialCorrectionRevision" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fixture_dossier_alias_sanction()`);
          try{
           await expect(writeNationalCorrectionDossier(db,credential,draft.id,propose)).rejects.toThrow();
           expect(await count()).toBe(0);expect(await db.disqualification.findUnique({where:{id:'correction-alias-sql-ban'}})).toBeNull();
           expect(await db.auditLog.count({where:{entity:'CountryOfficialCorrectionRevision'}})).toBe(0);
          }finally{
           await db.$executeRawUnsafe('DROP TRIGGER "00_fixture_dossier_alias_sanction" ON "CountryOfficialCorrectionRevision"');
           await db.$executeRawUnsafe('DROP FUNCTION fixture_dossier_alias_sanction()');
          }
          // A concurrent alias edit cannot complete while the same graph is
          // being checked. NOWAIT refuses rather than serving a stale plan.
          let aliasReady!:()=>void,aliasRelease!:()=>void;
          const ready=new Promise<void>(r=>{aliasReady=r;}),released=new Promise<void>(r=>{aliasRelease=r;});
          const heldAlias=db.$transaction(async tx=>{await tx.$executeRaw`LOCK TABLE "ParticipantMergeRedirect" IN ROW EXCLUSIVE MODE`;aliasReady();await released;},{timeout:12000});
          await ready;try{await expect(previewNationalOfficialCorrection(db,credential,draft.id,hypothesis)).rejects.toMatchObject({status:409});}
          finally{aliasRelease();await heldAlias;}
          // Unknown coverage is HOLD even if no sanction is observed. Use a
          // deliberately aborted native transaction so the oversized
          // provenance graph is never committed or destructively cleaned.
          const aborted=new Error('Synthetic alias bound rollback');
          await expect(db.$transaction(async tx=>{
           const ids=Array.from({length:254},(_,i)=>'correction-alias-bound-'+i);
           await tx.participant.createMany({data:ids.map(id=>({id,firstName:'Synthetic',lastName:'Bound'}))});
           await tx.participantMergeRedirect.createMany({data:ids.slice(0,253).map(sourceId=>({sourceId,targetId:aliasNear,mergedByUserId:admin,recovery:{fixture:true}}))});
           expect((await tx.$queryRaw<{safe:boolean}[]>`SELECT usd_country_correction_sanction_graph_safe('BY','USD_BY') AS safe`)[0].safe).toBe(true);
           await tx.participantMergeRedirect.create({data:{sourceId:ids[253],targetId:aliasNear,mergedByUserId:admin,recovery:{fixture:true}}});
           expect((await tx.$queryRaw<{safe:boolean}[]>`SELECT usd_country_correction_sanction_graph_safe('BY','USD_BY') AS safe`)[0].safe).toBe(false);
           throw aborted;
          },{timeout:15000})).rejects.toBe(aborted);
          expect(await db.participant.count({where:{id:{startsWith:'correction-alias-bound-'}}})).toBe(0);
          expect(await previewNationalOfficialCorrection(db,credential,draft.id,hypothesis)).toEqual(previewA);
         }finally{
          await db.participantMergeRedirect.deleteMany({where:{sourceId:{in:aliasSourceIds}}});
          await db.participant.deleteMany({where:{id:{in:[aliasNear,aliasRoot]}}});
         }
         }
         await db.$executeRawUnsafe(`CREATE FUNCTION fixture_dossier_abort_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.entity='CountryOfficialCorrectionRevision' THEN RAISE EXCEPTION 'fixture audit rollback'; END IF; RETURN NEW; END $$`);
         await db.$executeRawUnsafe(`CREATE TRIGGER fixture_dossier_abort_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_dossier_abort_audit()`);
         try{await expect(writeNationalCorrectionDossier(db,credential,draft.id,propose)).rejects.toThrow();expect(await count()).toBe(0);}finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_dossier_abort_audit ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_dossier_abort_audit()');}
         await db.$executeRawUnsafe(`CREATE FUNCTION fixture_dossier_projection() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.projection=jsonb_build_array('bad','bad','bad','bad'); NEW."projectionDigest"=encode(sha256(convert_to(replace(NEW.projection::text,' ',''),'UTF8')),'hex'); NEW."requestDigest"=usd_country_correction_request_digest(NEW); NEW."receiptDigest"=usd_country_correction_receipt_digest(NEW); RETURN NEW; END $$`);
         await db.$executeRawUnsafe(`CREATE TRIGGER "00_fixture_dossier_projection" BEFORE INSERT ON "CountryOfficialCorrectionRevision" FOR EACH ROW EXECUTE FUNCTION fixture_dossier_projection()`);
         try{await expect(writeNationalCorrectionDossier(db,credential,draft.id,propose)).rejects.toThrow();expect(await count()).toBe(0);}finally{await db.$executeRawUnsafe('DROP TRIGGER "00_fixture_dossier_projection" ON "CountryOfficialCorrectionRevision"');await db.$executeRawUnsafe('DROP FUNCTION fixture_dossier_projection()');}
         await db.$executeRawUnsafe(`CREATE FUNCTION fixture_dossier_deferred_actor() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN UPDATE "User" SET "isActive"=false WHERE id=NEW."actorId"; RETURN NEW; END $$`);
         await db.$executeRawUnsafe(`CREATE CONSTRAINT TRIGGER "00_fixture_dossier_deferred_actor" AFTER INSERT ON "CountryOfficialCorrectionRevision" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fixture_dossier_deferred_actor()`);
         try{await expect(writeNationalCorrectionDossier(db,credential,draft.id,propose)).rejects.toThrow();expect(await count()).toBe(0);expect((await db.user.findUnique({where:{id:a}}))?.isActive).toBe(true);}finally{await db.$executeRawUnsafe('DROP TRIGGER "00_fixture_dossier_deferred_actor" ON "CountryOfficialCorrectionRevision"');await db.$executeRawUnsafe('DROP FUNCTION fixture_dossier_deferred_actor()');}
         await db.$executeRawUnsafe(`CREATE FUNCTION fixture_dossier_audit_claim() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.entity='CountryOfficialCorrectionRevision' THEN NEW.metadata=jsonb_set(NEW.metadata,'{publicationAuthorized}','true'::jsonb); END IF; RETURN NEW; END $$`);
         await db.$executeRawUnsafe(`CREATE TRIGGER fixture_dossier_audit_claim BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION fixture_dossier_audit_claim()`);
         try{await expect(writeNationalCorrectionDossier(db,credential,draft.id,propose)).rejects.toThrow();expect(await count()).toBe(0);}finally{await db.$executeRawUnsafe('DROP TRIGGER fixture_dossier_audit_claim ON "AuditLog"');await db.$executeRawUnsafe('DROP FUNCTION fixture_dossier_audit_claim()');}
         const commands=[propose,{...propose,operationId:randomUUID()}];
         const settled=await Promise.allSettled(commands.map(cmd=>writeNationalCorrectionDossier(db,credential,draft.id,cmd)));
         const winner=settled.findIndex(s=>s.status==='fulfilled');
         expect(settled.filter(s=>s.status==='fulfilled')).toHaveLength(1);
         const command=commands[winner],proposal=(settled[winner] as PromiseFulfilledResult<Awaited<ReturnType<typeof writeNationalCorrectionDossier>>>).value;
         expect(proposal).toMatchObject({status:'PROPOSED_DOSSIER',generation:1,prospectiveOnly:true,publicationAuthorized:false,officialProjectionApplied:false,correctionAuthorized:false,measurementEvidenceVerified:false,replayed:false});
         expect(await writeNationalCorrectionDossier(db,credential,draft.id,command)).toMatchObject({receiptDigest:proposal.receiptDigest,replayed:true});
         await expect(writeNationalCorrectionDossier(db,credential,draft.id,{...command,reason:'Другая причина'})).rejects.toThrow();
         await expect(writeNationalCorrectionDossier(db,credB,draft.id,{...command,expectedPlanDigest:previewB.planDigest})).rejects.toThrow();
         const approve={...command,operationId:randomUUID(),action:'APPROVE',expectedGeneration:1,previousOperationId:proposal.operationId,previousReceiptDigest:proposal.receiptDigest,proposalOperationId:proposal.operationId,expectedPlanDigest:distinctMode?previewB.planDigest:previewA.planDigest};
         if(distinctMode)await expect(writeNationalCorrectionDossier(db,credential,draft.id,{...approve,expectedPlanDigest:previewA.planDigest})).rejects.toThrow();
         const approved=await writeNationalCorrectionDossier(db,distinctMode?credB:credential,draft.id,approve);
         expect(approved).toMatchObject({status:'APPROVED_DOSSIER',generation:2,prospectiveOnly:true,publicationAuthorized:false,officialProjectionApplied:false,correctionAuthorized:false,measurementEvidenceVerified:false,replayed:false});
         expect(await writeNationalCorrectionDossier(db,credential,draft.id,command)).toMatchObject({receiptDigest:proposal.receiptDigest,replayed:true,historicalOnly:true});
         expect(await count()).toBe(2);
         expect(await db.auditLog.count({where:{entity:'CountryOfficialCorrectionRevision'}})).toBe(2);
         await expect(db.$executeRaw`UPDATE "CountryOfficialCorrectionRevision" SET reason='rewritten'`).rejects.toThrow();
         await expect(db.$executeRaw`DELETE FROM "CountryOfficialCorrectionRevision"`).rejects.toThrow();
         await expect(db.$executeRaw`TRUNCATE "CountryOfficialCorrectionRevision"`).rejects.toThrow();
         await expect(db.$executeRaw`DELETE FROM "AuditLog" WHERE entity='CountryOfficialCorrectionRevision'`).rejects.toThrow();
         await expect(db.$transaction(async tx=>{ await tx.$executeRaw`INSERT INTO "CountryOfficialCorrectionRevision" SELECT * FROM "CountryOfficialCorrectionRevision" WHERE generation=1`;},{isolationLevel:'RepeatableRead'})).rejects.toThrow();
         await expect(deletion.preview('user',a,adminRequest)).rejects.toMatchObject({status:409,response:{code:'NATIONAL_CORRECTION_DOSSIER_ACTOR_ERASURE_HOLD'}});
         expect(await db.result.findMany({orderBy:{id:'asc'}})).toEqual(beforeResult);expect(await db.record.findMany({orderBy:{id:'asc'}})).toEqual(beforeRecord);
         expect(verifyNationalOfficialChain(await readChain()).historyDigest).toBe(fourthHistory.historyDigest);
        }finally{for(const key of keys){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}}
       }
       if(process.env.USD_NATIONAL_SANCTION_IMPACT_NATIVE_TEST==='1')await assertNationalSanctionImpactNative(db,person,admin,foreign,c.id);

      }

     }
     return;
   }

   }
   await expect(db.$transaction(tx=>assertCountryStageIntakeConfigured(tx,draft.id))).rejects.toThrow();
   await expect(db.$executeRaw`UPDATE "CountryFirstOfficialProtocolPublication" SET "receiptDigest"=repeat('0',64) WHERE "stageId"=${draft.id}`).rejects.toThrow();
   await expect(db.$executeRaw`UPDATE "CountryFirstOfficialProtocolPublication" SET "actorId"=NULL WHERE "stageId"=${draft.id}`).rejects.toThrow();
   await expect(db.$executeRaw`UPDATE "Result" SET value=1 WHERE "registrationId"=${reg}`).rejects.toThrow();
   await expect(db.$executeRaw`UPDATE "Stage" SET status='PUBLISHED' WHERE id=${draft.id}`).rejects.toThrow();

   expect((await writeFirstOfficialProtocol(db,credential,draft.id,command)).replayed).toBe(true);
   await expect(writeFirstOfficialProtocol(db,credential,draft.id,{...command,expectedPlanDigest:'0'.repeat(64)})).rejects.toThrow();
   await expect(writeFirstOfficialProtocol(db,wrongCred,draft.id,command)).rejects.toThrow();
   expect(await db.result.count()).toBe(1);expect(await db.record.count()).toBe(1);
   const [appendGuard]=await db.$queryRaw<{present:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='CountryFirstOfficialProtocolPublication_00_authority_lock') AS present`;
   if(appendGuard.present){
    // Raw older snapshots may not append even if prior authority locks have been released.
    await expect(db.$transaction(async tx=>{await tx.$executeRaw`INSERT INTO "CountryFirstOfficialProtocolPublication" SELECT * FROM "CountryFirstOfficialProtocolPublication" WHERE "stageId"=${draft.id}`;},{isolationLevel:'RepeatableRead'})).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'23514'}}}});
    let releaseActor!:()=>void,actorLocked!:()=>void;
    const lockedActor=new Promise<void>(r=>{actorLocked=r;}),releaseLock=new Promise<void>(r=>{releaseActor=r;});
    const holdActor=db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM "User" WHERE id=${a} FOR UPDATE`;actorLocked();await releaseLock;});
    await lockedActor;try{
     await expect(db.$executeRaw`INSERT INTO "CountryFirstOfficialProtocolPublication" SELECT * FROM "CountryFirstOfficialProtocolPublication" WHERE "stageId"=${draft.id}`).rejects.toMatchObject({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'55P03'}}}});
    }finally{releaseActor();await holdActor;}
   }
   const erase=await deletion.preview('user',a,adminRequest);expect(erase.counts.countryFirstOfficialProtocolActs).toBe(1);
   await deletion.remove('user',a,{confirmation:erase.label,fingerprint:erase.fingerprint},adminRequest);
   const erased=await db.$transaction(tx=>readCountryFirstOfficialProtocolPublication(tx,draft.id));expect(erased).toMatchObject({actorId:null,receiptDigest:receipt!.receiptDigest});
   expect(await db.auditLog.count({where:{action:'COUNTRY_FIRST_OFFICIAL_PROTOCOL_PUBLISHED',entityId:draft.id}})).toBe(0);
   expect((await db.$transaction(tx=>countryStageTerminalProof(tx,draft.id)))?.safe).toBe(true);
   expect(await db.result.count()).toBe(1);expect(await db.record.count()).toBe(1);
   await assertCountryOfficialRetentionNative(db,draft.id,admin);
   const [epoch]=await db.$queryRaw<{present:boolean}[]>`SELECT to_regclass('public."CountryOfficialSanctionEpoch"') IS NOT NULL AS present`;
   if(epoch.present){
    const beforeResult=await db.result.findFirstOrThrow({where:{registrationId:reg}}),beforeRecord=await db.record.findFirstOrThrow({where:{resultId:beforeResult.id}});
    await expect(deletion.preview('user',outsider,adminRequest)).rejects.toMatchObject({status:409,response:{code:'NATIONAL_OFFICIAL_MEASUREMENT_ERASURE_HOLD'}});
    await expect(deletion.remove('user',outsider,{confirmation:outsider+'@example.invalid',fingerprint:'stale'},adminRequest)).rejects.toMatchObject({status:409,response:{code:'NATIONAL_OFFICIAL_MEASUREMENT_ERASURE_HOLD'}});
    await expect(db.$transaction(async tx=>{await tx.$queryRaw`SELECT set_config('usd.regional_measurement_erase_kind','user',true),set_config('usd.regional_measurement_erase_id',${outsider},true)`;await tx.$executeRaw`DELETE FROM "CountryJudgeMeasurementCandidateV2" WHERE "operationId"=${m.operationId}::uuid`;})).rejects.toThrow();
    expect(await db.user.count({where:{id:outsider}})).toBe(1);
    expect(await db.countryJudgeMeasurementCandidateV2.count({where:{operationId:m.operationId}})).toBe(1);
    expect(await db.result.findUnique({where:{id:beforeResult.id}})).toEqual(beforeResult);
    expect(await db.record.findUnique({where:{id:beforeRecord.id}})).toEqual(beforeRecord);
    expect(await db.$transaction(tx=>readCountryFirstOfficialProtocolPublication(tx,draft.id))).toEqual(erased);
    expect((await db.$transaction(tx=>countryStageTerminalProof(tx,draft.id)))?.safe).toBe(true);
   }


 });
});
